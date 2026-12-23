// 다른 곳에서 쓴 지원서 ↔ 연결한 공고: 받아온 공고 글에서 확인되는 것만 견준다. AI·서버를 쓰지 않는다. 자격 판정은 하지 않는다(judge.js의 일).
// 공고에 없거나 규칙으로 알 수 없는 것은 '확인 필요'로 둔다. 지어내지 않는다. 공고 문장은 글자 그대로 보여 준다.
//   checkNotice(items, u(snapOf로 만든 공고 정보), 오늘 'YYYY-MM-DD') → [{ k, label, st:'ok'(확인됨)|'ask'(확인 필요)|'bad'(어긋남), quotes[공고 문장], mine[{ title, quote }], why }]
import { sentences } from './review-ai.js';

const str = (v) => (typeof v === 'string' ? v : ''), uniq = (l) => [...new Set(l)];
const lines = (t) => str(t).replace(/\r/g, '').split(/\n|☞/).map((x) => x.trim()).filter(Boolean);
const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(str(d)) ? d.slice(0, 10) : null), say = (d) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
const WON = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }, AMT = '\\d[\\d,.]*\\s*(?:억|천만|백만|만|천)?(?:\\s*\\d[\\d,.]*\\s*(?:천만|백만|만|천))?\\s*원';
const won = (t) => Math.round([...t.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/g)].reduce((n, m) => n + +m[1] * (WON[m[2]] ?? 1), 0));
const CAP = new RegExp(`(?:최대|한도)[^\\d\\n]{0,8}(${AMT})|(${AMT})\\s*(?:이내|한도|까지)`, 'g'), ASKED = new RegExp(`(?:지원금|신청\\s?금액|신청액)(?:은|을|이|으로)?\\s*(?:총|약|최대)?\\s*[:：]?\\s*(${AMT})`, 'g');
const PER = /(?:1\s?인|인|명|대|건|회|월|개월|매|점|㎡|톤)\s?당|매월|월\s?(?:최대|\d)|매출|자본금|총\s?사업비|예산/; // 신청 금액과 바로 견줄 수 없는 금액이 섞인 문장
const OWN = /자부담|자기\s?부담|기업\s?부담|민간\s?부담|매칭/, DOCS = /제출\s?서류|구비\s?서류|신청\s?서류|첨부\s?서류/, CRIT = /(?:평가|심사|선정)\s?(?:기준|항목)|배점/;
const LOOK = '공고 원문에서 확인해 주세요.', NOT = '받아온 공고 정보에 없습니다.';

export function checkNotice(items, u, today) {
  const all = uniq([u.support, u.amount, u.conditions, u.summary, u.documents, u.howToApply].flatMap(lines)), body = items.filter((it) => str(it.text).trim()), said = body.flatMap((it) => sentences(it.text).map((quote) => ({ title: it.title || '제목 없음', quote })));
  const out = [], put = (k, label, st, quotes, why, mine = []) => out.push({ k, label, st, quotes: uniq(quotes.map((x) => str(x).trim()).filter(Boolean)), mine: mine.slice(0, 3), why });
  // 신청 기간
  const from = day(u.start), to = day(u.end), when = str(u.period) || [from, to].filter(Boolean).join(' ~ ');
  if (to && to < today) put('due', '신청 기간', 'bad', [when], `${say(to)}에 신청이 끝난 공고입니다.`);
  else if (from && from > today) put('due', '신청 기간', 'ask', [when], `아직 접수 전입니다. ${say(from)}에 시작합니다.`);
  else if (to) put('due', '신청 기간', 'ok', [when], `${say(to)}까지입니다. 마감 시각은 ${LOOK}`);
  else put('due', '신청 기간', 'ask', [when], when ? `마감일이 날짜로 정해져 있지 않습니다. ${LOOK}` : `${NOT} ${LOOK}`);
  // 지원 대상: 보여 주기만 한다
  const who = [str(u.target), ...lines(u.conditions), lines(u.summary).find((x) => !/공고\s?(?:합니다|하오니|하니)|안내(?:합니다|드립니다)|바랍니다/.test(x) && /사업장|소재|업력|기업|소상공인|창업|거주|청년|대상/.test(x)) ?? ''].filter(Boolean);
  put('who', '지원 대상', 'ask', who, who.length ? '지원 대상에 해당하는지는 이 점검에서 판정하지 않습니다. 공고 문장과 직접 견주어 주세요.' : `${NOT} ${LOOK}`);
  // 지원 금액: 공고에 한도가 하나만 있고, 지원서에 지원금이라고 적은 금액이 있을 때만 견준다
  const money = all.filter((x) => new RegExp(AMT).test(x)), caps = uniq(money.flatMap((x) => [...x.matchAll(CAP)].map((m) => won(m[1] ?? m[2])))).filter((n) => n >= 1e4), mine = said.flatMap((s) => [...s.quote.matchAll(ASKED)].map((m) => ({ ...s, raw: m[1].trim(), v: won(m[1]) }))), top = mine.reduce((a, b) => (!a || b.v > a.v ? b : a), null);
  const big = money.flatMap((x) => [...x.matchAll(new RegExp(AMT, 'g'))].map((m) => won(m[0]))).some((v) => v > caps[0]), sure = caps.length === 1 && !big && !money.some((x) => PER.test(x));
  if (!money.length) put('money', '지원 금액', 'ask', [], `${NOT} ${LOOK}`, mine);
  else if (!sure) put('money', '지원 금액', 'ask', money, `${caps.length ? '공고의 금액이 여러 개이거나 한 사람·한 건처럼 단위가 달라' : '공고에서 한도를 하나로 정할 수 없어'} 견주지 않았습니다. 내게 해당하는 금액을 ${LOOK}`, mine);
  else if (!top) put('money', '지원 금액', 'ask', money, "지원서에서 '지원금 ○○원'처럼 적은 금액을 찾지 못했습니다. 신청할 금액이 한도 안인지 확인해 주세요.");
  else put('money', '지원 금액', top.v > caps[0] ? 'ask' : 'ok', money, top.v > caps[0] ? `지원서의 지원금(${top.raw})이 공고에 적힌 한도보다 커 보입니다. 내게 해당하는 한도인지 ${LOOK}` : `지원서의 지원금(${top.raw})은 공고에 적힌 한도를 넘지 않습니다.`, [top]);
  // 자부담
  const own = all.filter((x) => OWN.test(x)), ownMine = said.filter((s) => OWN.test(s.quote));
  put('own', '자부담', 'ask', own, !own.length ? `${NOT} 자부담이 없다는 뜻은 아닙니다. ${LOOK}` : ownMine.length ? '공고와 지원서에 모두 자부담 이야기가 있습니다. 비율과 금액이 맞는지 직접 확인해 주세요.' : '공고에는 자부담 이야기가 있는데 지원서에서는 찾지 못했습니다.', own.length ? ownMine : []);
  // 제출 서류·신청 방법
  const docs = uniq([...lines(u.documents), ...all.filter((x) => DOCS.test(x))]);
  put('docs', '제출 서류', 'ask', docs, docs.length ? '서류를 준비했는지는 앱이 알 수 없습니다. 빠진 것이 없는지 확인해 주세요.' : `${NOT} ${LOOK}`);
  put('how', '신청 방법', str(u.howToApply).trim() ? 'ok' : 'ask', lines(u.howToApply), str(u.howToApply).trim() ? '공고에 적힌 신청 방법입니다.' : `${NOT} ${LOOK}`);
  // 평가 기준: 비슷한 말이 있어도 기준으로 삼지 않고 문장만 보여 준다(보증 심사 기준처럼 다른 뜻일 수 있다)
  const crit = all.filter((x) => CRIT.test(x));
  put('crit', '평가 기준', 'ask', crit, crit.length ? `비슷한 말이 있지만 이 사업의 평가 기준인지 알 수 없습니다. ${LOOK}` : `${NOT} 지어내지 않고 비워 둡니다. ${LOOK}`);
  return out;
}
