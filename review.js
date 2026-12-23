// 모의 심사위원의 규칙 기반 점검: 평가 기준 고르기 · 글에서 찾은 문제 · 기준별로 살펴볼 곳 · 연습 질문 · 지난 결과와 견주기. AI를 쓰지 않고 이 브라우저 안에서만 계산한다.
// 글자와 숫자로 찾는 것이라 글의 뜻은 평가하지 못한다. 그래서 점수를 매기지 않고, 확인할 수 없는 것은 '평가 보류'로 둔다.
//
// 저장(없어도 되는 항목): reviews[] { id, mode, appId | null, title, at, items[](바깥에서 쓴 글만. 지원서는 apps에서 읽는다), crits(사용자가 적은 기준 글), extra[](기준 파일에서 찾은 줄), runs[](최근 것부터 RUN_MAX개) }
//   지원서(apps)와 따로 두며, 여기에 무엇을 적어도 지원서 본문은 바뀌지 않는다.
// 결과(run) { id, at, by:'rule'|'ai'|'sample', key(기준이 같은지), crits{ kind, label, list[{ id, name, score, text }], skipped[], notes[] }, score{ got, max } | null, hold, say, best, first[], empty[], rows[], finds[], qs[], docs, texts{ 항목 → 글 } }
import { pairs, keepPast, undoDraft } from './assist.js';
import { review as formal, diffText } from './assist-final.js';
import { isBasicInfo } from './apps.js';
import { OWN } from './review-ai.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), str = (v) => (typeof v === 'string' ? v : ''), arr = (v) => (Array.isArray(v) ? v : []), flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim();
const josa = (w, a, b) => { const c = w.trim().replace(/['”’)\]]+$/, '').at(-1)?.charCodeAt(0) ?? 0; return `${w}${c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b}`; }; // 받침에 맞춘 조사
const clip = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t), uniq = (l) => [...new Set(l)];
export const RUN_MAX = 6;
export const sentences = (t) => str(t).split(/(?<=[.?!])\s+|\n/).map((x) => x.trim()).filter(Boolean);
export const alike = (a, b) => { const x = pairs(a), y = pairs(b); let n = 0; for (const g of x) if (y.has(g)) n++; return x.size + y.size ? 2 * n / (x.size + y.size) : 0; };
const cover = (a, b) => { const x = pairs(a), y = pairs(b); let n = 0; for (const g of x) if (y.has(g)) n++; return x.size ? n / x.size : 0; };

// ── 저장본 읽기·쓰기. 모양이 다른 것은 화면에 쓰지 않고 저장본에 그대로 둔다
const okItem = (it) => isObj(it) && typeof it.id === 'string' && !!it.id && typeof it.title === 'string' && typeof it.text === 'string';
const okRun = (r) => isObj(r) && typeof r.id === 'string' && typeof r.key === 'string' && isObj(r.crits) && Array.isArray(r.crits.list) && Array.isArray(r.rows) && Array.isArray(r.finds) && Array.isArray(r.qs) && isObj(r.texts);
export const isReview = (r) => isObj(r) && typeof r.id === 'string' && !!r.id && ['기업', '청년'].includes(r.mode) && typeof r.title === 'string' && (r.appId == null ? Array.isArray(r.items) && r.items.every(okItem) : typeof r.appId === 'string');
export const reviewsOf = (d) => arr(d?.reviews).filter(isReview);
export const runsOf = (r) => arr(r?.runs).filter(okRun);
export function putReview(d, r) { if (!Array.isArray(d.reviews)) { if (d.reviews != null) d.unknown = { ...d.unknown, reviews: d.reviews }; d.reviews = []; } const i = d.reviews.findIndex((x) => x?.id === r.id), c = JSON.parse(JSON.stringify(r)); if (i < 0) d.reviews.push(c); else d.reviews[i] = { ...d.reviews[i], ...c }; }
export const dropReview = (d, f) => { if (Array.isArray(d.reviews)) d.reviews = d.reviews.filter((x) => !(isObj(x) && f(x))); };

// ── 평가 기준: ① 불러온 공고·양식에 적힌 기준 ② 사용자가 적은 기준 ③ 공고드림 자체 기준(배점 없음)
const ETC = /합\s?계|총\s?점|총\s?계|소\s?계|^계(?:\s|$)|가\s?점|감\s?점|우대|과락|제외|동점|평균|미만|최저|이상\s?(?:득점|획득)/;
const scoreOf = (t) => { const m = str(t).match(/(\d{1,3})\s*점/); return m && +m[1] > 0 && +m[1] <= 100 ? +m[1] : null; };
export function parseCrits(text) { // 사용자가 적거나 붙여넣은 기준: 한 줄에 하나. '사업 필요성 30점: 문제를 …'
  let l = str(text).split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (l.length === 1 && (l[0].match(/\d{1,3}\s*점/g) ?? []).length > 1) l = l[0].split(/(?<=점\s?[)）]?)\s*[,;·/]\s*|[,;]\s*(?=[가-힣])/).map((x) => x.trim()).filter(Boolean);
  return l.slice(0, 20).map((x) => { const score = scoreOf(x), s = x.replace(/^\s*(?:\d{1,2}[.)]|[-·•○●①-⑳])\s*/, '').replace(/[(（[]?\s*(?:배점\s*[:：]?)?\s*\d{1,3}\s*점\s*[)）\]]?/, ' ').replace(/\t/g, ' ').trim(), m = s.match(/^(.{2,40}?)\s*(?:[:：]|\s[-–]\s)\s*(.+)$/); return { name: (m ? m[1] : s).trim().slice(0, 120), score, text: m ? m[2].trim().slice(0, 600) : '' }; }).filter((x) => /[가-힣A-Za-z]{2}/.test(x.name));
}
function fromForm(extra) { // 양식에서 찾은 줄 → 기준과 참고(합계·가점 등). 같은 큰 항목은 하나로 묶는다
  const list = [], notes = [];
  for (const x of extra) {
    const t = flat(x.text), name = flat(str(x.text).split(/\n| – | > /)[0]).replace(/[(（]?\s*(?:배점\s*[:：]?\s*)?\d{1,3}\s*점\s*[)）]?/, '').replace(/^\s*(?:\d{1,2}[.)]|[-·•○●①-⑳□■])\s*/, '').trim(), score = Number.isInteger(x.score) ? x.score : scoreOf(t);
    if (!t) continue;
    if (ETC.test(name || t) || (!score && /[다요음함]\.?$/.test(t) && t.length > 30) || name.length < 2) { notes.push(clip(t, 200)); continue; }
    const old = list.find((y) => y.name === name), rest = flat(t.replace(name, '').replace(/^\s*[–>·:-]\s*/, '')).slice(0, 400);
    if (old) { old.score = old.score != null && score != null ? old.score + score : old.score ?? score; if (rest) old.text = clip(`${old.text}\n${rest}`.trim(), 900); } else list.push({ name: clip(name, 120), score: score ?? null, text: rest });
  }
  return { list: list.slice(0, 20), notes: [...notes, ...(list.length > 20 ? [`기준이 많아 앞의 20개만 살펴봅니다(모두 ${list.length}개).`] : [])].slice(0, 12) };
}
const LABEL = { form: '불러온 문서에 적힌 평가 기준', user: '내가 적은 평가 기준', own: '공고드림 자체 기준(공식 기준 아님)' };
export const CRIT_NOTE = { form: '사용자가 불러온 공고·양식에서 찾은 내용입니다. 공식 문서인지는 앱이 확인하지 않았으니 공고 원문과 비교해 주세요.', user: '사용자가 공고를 보고 적은 내용입니다. 공고 원문과 같은지 확인해 주세요.', own: '공고에서 평가 기준을 찾지 못해 공고드림이 정한 기준으로 살펴봅니다. 실제 심사 기준이나 배점이 아니므로 점수를 표시하지 않습니다.' };
// use: 'auto' | 'form' | 'user' | 'own'
export function criteriaOf(app, ctx = {}, { text = '', extra = [], use = 'auto' } = {}) {
  const form = fromForm([...arr(app.form?.extra), ...arr(extra)].filter((x) => isObj(x) && x.k === 'crit' && typeof x.text === 'string')), user = parseCrits([str(text), str(text).trim() ? '' : str(app.assist?.notice?.criteria)].filter(Boolean).join('\n')), can = { form: form.list.length > 0, user: user.length > 0, own: true };
  const kind = use !== 'auto' && can[use] ? use : can.form ? 'form' : can.user ? 'user' : 'own', out = { kind, label: LABEL[kind], can, skipped: [], notes: kind === 'form' ? form.notes : [], list: [] };
  if (kind !== 'own') { out.list = (kind === 'form' ? form.list : user).map((c, i) => ({ id: `c${i + 1}`, ...c })); const s = out.list.map((c) => c.score); out.sum = s.every((x) => x != null) ? s.reduce((a, b) => a + b, 0) : null; return out; }
  const all = app.items.map((it) => `${it.title} ${str(it.q)}`).join('\n'), said = arr(ctx.notice).map((n) => n.text).join('\n'), out1 = (id) => (id === 'budget' && !TOPIC.budget.re.test(all) && !/지원금|사업비|보조금|예산/.test(said) ? '지원금 계획을 묻는 항목이 없고 공고 정보에도 지원금 이야기가 없습니다' : id === 'fit' && !said.trim() ? '견주어 볼 공고 정보가 없습니다' : id === 'exp' && !TOPIC.exp.re.test(all) ? '경험이나 역량을 묻는 항목이 없습니다' : id === 'prod' && !TOPIC.prod.re.test(all) ? '제품·서비스를 묻는 항목이 없습니다' : id === 'effect' && !TOPIC.effect.re.test(all) ? '기대 효과나 목표를 묻는 항목이 없습니다' : '');
  for (const [id, name, t] of OWN[app.mode]) { const why = out1(id); if (why) out.skipped.push({ name, why }); else out.list.push({ id, name, score: null, text: t }); }
  return out;
}
export const critKey = (c) => `${c.kind}|${c.list.map((x) => `${flat(x.name)}:${x.score ?? ''}`).join('|')}`;

// ── 무엇을 적어야 하는 내용인가: 항목·기준의 이름으로 짐작한다. needs: 글에 있는지 볼 것
const HAS = {
  when: ['시기', /\d{1,2}\s*월|\d{4}\s*년|[1-4]\s*분기|상반기|하반기|\d+\s*(?:주|개월)(?![가-힣]*\s*수당)/, "언제부터 언제까지 무엇을 할지 달로 적어 주세요(예: '3~5월 보완, 6~9월 시험')"],
  money: ['금액', /\d[\d,.]*\s*(?:억|천만|백만|만|천)?\s*원/, '쓸 곳마다 금액을 나누어 적고 합계를 맞춰 주세요'],
  num: ['크기를 보여 주는 숫자', /\d[\d,.]*\s*(?:%|퍼센트|명|곳|개|건|회|시간|분|일|배|편|원|만|억|kg|대)/, '얼마나 되는지 알 수 있는 숫자를 확인한 만큼만 적어 주세요. 숫자를 모르면 어떻게 확인할지 적어 주세요'],
  who: ['맡을 사람', /직원|담당|대표|팀장|팀원|인력|개발자|전문가|\d\s*명|저는|제가|혼자/, '누가 무엇을 맡는지와 그 사람이 해 본 일을 적어 주세요'],
  pain: ['겪는 문제', /불편|문제|어려|부족|오래|낭비|못\s?하|막혔|막힌|번거|힘들|걸립|걸리|빠뜨|어색/, '누가 어떤 일로 불편을 겪는지 한 장면으로 적어 주세요'],
  how: ['하는 방법', /개발|제작|운영|시험|구축|만들|배우|배워|수강|진행|보완|설치|교육|연습/, '무엇을 어떤 순서로 할지 적어 주세요'],
  cmp: ['다른 방법과의 비교', /기존|다른|비교|보다|차별|달리|경쟁|대신|없이|않아도|처음/, '지금 쓰는 방법이나 비슷한 제품과 무엇이 다른지 하나만 골라 비교해 주세요'],
  now: ['지금까지 해 온 일', /(?:했|하였|였|었|혔|았|졌|왔|됐)(?:습니다|고|으며|지만)|하고\s?있|시제품|근무|경험/, '지금까지 실제로 해 본 일과 지금 상태를 적어 주세요. 아직 없으면 없다고 적고 준비 방법을 써 주세요'],
  after: ['끝난 뒤의 모습', /목표|이후|앞으로|취업|성장|기대|줄이|줄일|늘리|늘릴|높이|높일|달라/, '끝나면 누구에게 무엇이 달라지는지 적어 주세요'],
  test: ['확인하는 방법', /비교|재어|측정|조사|확인|설문|기록|점검|평가/, '달라진 것을 무엇으로 확인할지 적어 주세요(예: 전과 후의 시간을 재어 비교)'],
  src: ['근거·출처', /출처|조사|통계|따르면|인터뷰|설문|자료|기록|물어|시험|직접/, '숫자나 주장을 어떻게 알게 됐는지(조사, 기록, 시험) 적어 주세요'],
};
const TOPIC = {
  need: { re: /문제|배경|필요|동기|애로|이유|사유|계기/, needs: ['pain', 'num', 'src'], young: ['pain', 'now'] },
  fit: { re: /개요|목적|배경|필요|활용|내용|소개|동기|이유|부합|취지|목표/, needs: [], young: [] },
  prod: { re: /제품|서비스|기술|경쟁|차별|아이템|아이디어|솔루션|독창|혁신/, needs: ['cmp', 'now', 'how'], young: ['cmp', 'how'] },
  plan: { re: /계획|전략|일정|추진|방법|로드맵|절차|구체/, needs: ['when', 'how'], young: ['when', 'how'] },
  real: { re: /인력|역량|실적|현황|추진|일정|팀|조직|준비|실현|실행|수행|가능|사업화/, needs: ['who', 'now', 'when'], young: ['now', 'when'] },
  budget: { re: /지원금|예산|사업비|자금|비용|자부담|소요|집행/, needs: ['money'], young: ['money'] },
  effect: { re: /효과|성과|목표|성장|기대|진로|향후|파급|고용|확산/, needs: ['num', 'after', 'test'], young: ['after'] },
  exp: { re: /경험|경력|활동(?!\s*(?:계획|목표|내용))|역량|실적|이력|수상|자기\s?소개/, needs: ['now', 'when', 'num'], young: ['now', 'when', 'num'] },
  base: { re: /근거|일관|논리|명확|충실|완성/, needs: [], young: [] },
};
const ORDER = ['budget', 'effect', 'exp', 'prod', 'real', 'need', 'plan', 'fit', 'base'];
function topicsOf(c, kind) { // 기준 → 내용 갈래. 자체 기준은 정해져 있고, 공고의 기준은 이름으로 짐작한다
  if (kind === 'own') return [c.id];
  const by = (t) => ORDER.filter((k) => TOPIC[k].re.test(t)), a = by(c.name); return (a.length ? a : by(c.text)).slice(0, 2);
}
const nameOf = (it) => `${it.title} ${str(it.q)}`;
function itemsFor(c, topics, items) {
  if (topics.includes('base')) return items;
  const hit = items.filter((it) => topics.some((k) => TOPIC[k].re.test(it.title)) || cover(c.name, it.title) >= 0.4), more = hit.length ? hit : items.filter((it) => topics.some((k) => TOPIC[k].re.test(str(it.q))));
  const only = topics.includes('plan') && !topics.includes('budget') ? more.filter((it) => !TOPIC.budget.re.test(it.title)) : more; // 지원금 계획은 '사업 계획'과 따로 본다
  return only.length ? only : more;
}

// ── 글에서 찾은 문제. level: 'bad'(분명히 어긋남) | 'ask'(확인 필요)
export const KIND = { empty: '필수 항목 누락', over: '글자 수 초과', under: '최소 분량 미달', num: '항목 사이 숫자 불일치', sum: '지원금 합계와 나눈 금액 불일치', goal: '목표와 실적 혼동', brag: '근거 없는 표현', base: '근거 확인 필요', off: '질문과 답변 불일치', dup: '반복 문장', when: '불명확한 일정', vague: '막연한 문장', secret: '개인정보로 보이는 글' };
const RANK = Object.keys(KIND);
const WON = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }, won = (t) => { let s = 0; for (const m of t.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/g)) s += +m[1] * (WON[m[2]] ?? 1); return Math.round(s); };
const MONEY = /\d[\d,.]*\s*(?:억|천만|백만|만|천)?(?:\s*\d[\d,.]*\s*(?:천만|백만|만|천))?\s*원/g, say = (n) => (n >= 1e8 && n % 1e8 ? `${Math.floor(n / 1e8).toLocaleString()}억 ${Math.round((n % 1e8) / 1e4).toLocaleString()}만 원` : n >= 1e8 ? `${(n / 1e8).toLocaleString()}억 원` : n >= 1e4 && n % 1e4 === 0 ? `${(n / 1e4).toLocaleString()}만 원` : `${n.toLocaleString()}원`);
const amounts = (s) => [...s.matchAll(MONEY)].map((m) => ({ v: won(m[0]), raw: m[0], pre: s.slice(Math.max(0, m.index - 14), m.index), own: /자부담|부담금|자기\s?부담|현금|현물/.test(s.slice(Math.max(0, m.index - 16), m.index)) })).filter((x) => x.v >= 1000);
const BRAG = /(?:국내|업계|세계|전국|지역)\s?(?:최고|최초|유일|1위)(?:의|로|인)?|최고\s?(?:수준|의)|독보적(?:인|으로)?|압도적(?:인|으로)?|획기적(?:인|으로)?|완벽(?:한|하게)|유일(?:한|하게)|누구에게도\s?뒤지지|100\s?%\s?(?:보장|만족)|모든\s(?:매장|기업|사람|고객|청년)(?:이|가|에게)/;
const VAGUE_T = /빠른\s?시일|조만간|추후|차차|차례로|순차적으로|가능한\s?한\s?빨리|선정되는\s?대로|최대한\s?빨리|적절한\s?시기/, VAGUE = /최선을\s?다|열심히|꾸준히|노력하겠|적극적으로|다양한\s(?:방법|분야|활동)|크게\s?(?:늘|줄|높|향상|기여)|많은\s?(?:도움|기여|성과)|좋은\s?결과/;
const DONE = /(?:달성|확보|기록|체결|수주|획득|유치|출시|채용|완료|돌파|완성|취득|합격)(?:하였|했|됐|되었)습니다/, FUTURE = /목표|예정|향후|앞으로|내년|계획/;
const COUNT = /(?:([가-힣]{2,6})\s)?([가-힣]{2,6})\s?(\d[\d,]*)\s*(곳|편|명|개|건|회|대)(?!\s*(?:월|이하|이상|미만|까지|이내))/g;
export function findProblems(app, ctx = {}, { now = new Date().getFullYear() } = {}) {
  const out = [], items = app.items, put = (kind, it, quote, why, how, x = {}) => { const q = flat(quote), key = `${kind}|${it?.id ?? ''}|${x.k ?? q.slice(0, 80)}`; if (out.some((f) => f.key === key || (q && f.itemId === it?.id && flat(f.quote) === q && f.kind === kind))) return; out.push({ key, kind, level: x.level ?? 'ask', itemId: it?.id ?? null, title: it?.title || '제목 없음', quote: str(quote), why, how, ...(x.to !== undefined ? { to: x.to } : {}) }); };
  const r = formal(app, ctx), body = items.filter((it) => it.text.trim() && !isBasicInfo(it)), real = Object.values(app.assist?.extra ?? {}).some((x) => str(x).trim()); // 견주어 볼 정보를 적어 둔 지원서인가
  for (const { it } of r.empty) put('empty', it, '', '필수 항목인데 비어 있습니다.', '이 항목을 먼저 써 주세요. 쓸 정보가 없으면 무엇을 확인할지부터 정해 주세요.', { level: 'bad', k: '-' });
  for (const { it, why } of r.over) put('over', it, '', why, '되풀이되는 말과 꾸미는 말부터 줄여 주세요. 글은 저절로 자르지 않습니다.', { level: 'bad', k: '-' });
  for (const { it, why } of r.under) put('under', it, '', why, '질문이 묻는 내용 가운데 아직 쓰지 않은 것을 더해 주세요.', { level: 'bad', k: '-' });
  // 문장마다
  const seen = [];
  for (const it of body) for (const s of sentences(it.text)) {
    const brag = s.match(BRAG), fut = [...s.matchAll(/(\d{4})\s*년/g)].some((m) => +m[1] > now);
    if (brag) { const cut = s.replace(BRAG, '').replace(/\s{2,}/g, ' ').trim(), whole = /^(?:의|을|를|이|가|은|는|에|로|수준|입니다|으로)/.test(cut) || cut.length < s.length * 0.6 || /최고|뒤지지|모든/.test(brag[0]); put('brag', it, s, `${josa(`'${brag[0].trim()}'`, '은', '는')} 확인할 근거가 있어야 하는 표현입니다.`, '근거 자료가 있으면 출처를 적고, 없으면 실제로 확인한 사실로 바꿔 주세요.', whole ? {} : { to: cut }); }
    if (DONE.test(s) && (fut || FUTURE.test(s))) put('goal', it, s, '앞으로의 일이나 목표를 이미 이룬 것처럼 읽힐 수 있습니다.', '이미 이룬 일과 앞으로의 목표를 두 문장으로 나누어 적어 주세요.', fut && !FUTURE.test(s) ? { to: s.replace(/(하였|했|됐|되었)습니다/, (m, a) => (/됐|되었/.test(a) ? '될 예정입니다' : '할 계획입니다')) } : {});
    if (/이미 이룬 실적/.test(str(it.guide)) && FUTURE.test(s) && !/했|하였/.test(s)) put('goal', it, s, '실적·현황을 적는 칸에 앞으로의 계획이 들어 있습니다.', '이 문장은 계획을 묻는 항목으로 옮겨 주세요.');
    if (VAGUE_T.test(s) && !HAS.when[1].test(s)) put('when', it, s, `'${s.match(VAGUE_T)[0]}'처럼 때를 알 수 없는 말입니다.`, HAS.when[2]);
    else if (VAGUE.test(s) && !/\d/.test(s)) put('vague', it, s, `'${s.match(VAGUE)[0]}'만으로는 무엇을 얼마나 하는지 알 수 없습니다.`, '무엇을, 언제, 얼마나 할지 하나만이라도 적어 주세요.');
    const same = seen.find((x) => flat(s).length >= 12 && (flat(x.s) === flat(s) || alike(x.s, s) >= 0.88)); if (same) put('dup', it, s, `'${same.it.title}' 항목의 문장과 거의 같습니다: “${clip(flat(same.s), 60)}”`, '한쪽을 지우거나 그 항목이 묻는 내용으로 바꿔 주세요.', { to: '' }); else seen.push({ it, s });
  }
  // 항목 사이의 숫자: 같은 말 뒤의 수가 다르면 알린다
  const count = new Map();
  for (const it of body) for (const s of sentences(it.text)) for (const m of s.matchAll(COUNT)) { if (/늘|추가|확대|새로|더\s|까지/.test(s)) continue; const k = `${m[2]}|${m[4]}`; (count.get(k) ?? count.set(k, []).get(k)).push({ it, s, w: m[1] ?? '', n: +m[3].replace(/,/g, ''), raw: `${m[1] ? `${m[1]} ` : ''}${m[2]} ${m[3]}${m[4]}` }); }
  for (const l of count.values()) for (const x of l) { const y = l.find((z) => z !== x && z.n !== x.n && (!z.w || !x.w || z.w === x.w)); if (y && l.indexOf(y) < l.indexOf(x)) put('num', x.it, x.s, `여기는 '${x.raw}', '${y.it.title}' 항목은 '${y.raw}'입니다.`, '어느 쪽이 맞는지 확인하고 숫자를 맞춰 주세요. 기준이 다르면 무엇의 수인지 적어 주세요.', { level: 'ask' }); }
  const labels = [['지원금', /(?:지원금|신청\s?금액|신청액)(?:은|을|이|으로)?\s*(?:총|약|최대)?\s*$/], ['자부담', /(?:자부담|부담금|자기\s?부담금?)(?:은|을|이|으로)?\s*(?:현금|총|약)?\s*$/], ['총사업비', /총\s?사업비(?:는|은|를|가)?\s*(?:약)?\s*$/]], money = {};
  for (const it of body) for (const s of sentences(it.text)) for (const a of amounts(s)) for (const [n, re] of labels) if (re.test(a.pre)) (money[n] ??= []).push({ it, s, ...a });
  for (const [n, l] of Object.entries(money)) for (const x of l.slice(1)) if (x.v !== l[0].v) put('num', x.it, x.s, `${n}이 여기는 ${say(x.v)}, '${l[0].it.title}' 항목은 ${say(l[0].v)}입니다.`, '금액이 다른 까닭이 없다면 같은 금액으로 맞춰 주세요.', { k: `${n}|${x.v}` });
  // 지원금 합계
  for (const it of body.filter((x) => TOPIC.budget.re.test(nameOf(x)) || /지원금/.test(x.text))) {
    const l = sentences(it.text).flatMap((s) => amounts(s).map((a) => ({ ...a, s }))).filter((a) => !a.own), t = l.find((a) => /총|합계|전체|모두|지원금|신청/.test(a.pre)), parts = l.filter((a) => a !== t && a.v !== t?.v), sum = parts.reduce((n, a) => n + a.v, 0);
    if (t && parts.length >= 2 && sum !== t.v) put('sum', it, t.s, `나눈 금액을 더하면 ${say(sum)}인데 전체는 ${say(t.v)}입니다(${say(Math.abs(t.v - sum))} 차이).`, '빠진 쓸 곳이 있는지 확인하고 합계를 맞춰 주세요.', { level: 'bad', k: 'sum' });
    const cap = str(arr(ctx.notice).find((n) => n.id === 'notice:amount')?.text).match(/최대\s*([\d,.]+\s*(?:억|천만|백만|만)?\s*원)/), top = cap ? won(cap[1]) : 0;
    if (top && t && t.v > top) put('sum', it, t.s, `공고 정보의 최대 금액(${say(top)})보다 큰 ${say(t.v)}을 적었습니다.`, '공고 원문에서 한도를 확인해 주세요.', { k: 'cap' });
  }
  const share = arr(ctx.notice).map((n) => n.text).join('\n').match(/(\d{1,2})\s*%\s*이상[^.\n]{0,16}부담/), A = money['지원금']?.[0], B = money['자부담']?.[0];
  if (share && A && B && B.v / (A.v + B.v) + 1e-9 < +share[1] / 100) put('sum', B.it, B.s, `지원금 ${say(A.v)}에 자부담 ${say(B.v)}이면 자부담이 ${Math.floor(B.v / (A.v + B.v) * 1000) / 10}%로, 공고 정보의 ${share[1]}%보다 적습니다.`, '총사업비 기준으로 자부담 비율을 다시 계산하고 공고 원문을 확인해 주세요.', { k: 'share' });
  // 질문과 답: 질문이 묻는 것이 답에 있는가
  for (const it of body) { const q = nameOf(it), lack = [[/일정|언제|기간|로드맵/, 'when'], [/예산|지원금|사업비|자부담|소요\s?자금/, 'money'], [/인력|조직|팀\s?구성|수행\s?인원/, 'who'], [/차별|경쟁력|비교/, 'cmp'], [/경험|경력|활동\s?내역/, 'now']].filter(([re, k]) => re.test(q) && !HAS[k][1].test(it.text)); for (const [, k] of lack) if (!out.some((f) => f.itemId === it.id && ((k === 'when' && f.kind === 'when')))) put('off', it, '', `질문은 ${josa(HAS[k][0], '을', '를')} 묻는데 답에서 찾지 못했습니다.`, HAS[k][2], { k }); }
  for (const x of [...r.check, ...r.mine]) { const why = x.c.why.filter((t) => real || x.c.ai || !/찾지 못한 숫자/.test(t)); if (!x.c.ok && why.length) put('base', x.it, x.s.text, why.join(' · '), '사실인지 확인하고, 맞으면 [제출 전 점검]에서 직접 확인했음을 눌러 주세요.'); }
  if (!real && body.some((it) => /\d/.test(it.text))) r.unknown.push('숫자의 근거: 견주어 볼 자료를 적어 두지 않아, 숫자가 사실인지는 확인하지 못했습니다.');
  return { finds: out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'bad' ? -1 : 1) || RANK.indexOf(a.kind) - RANK.indexOf(b.kind)), formal: r };
}

// ── 규칙 기반 점검 한 번
export function ruleReview(app, ctx, crits, { id, now, year } = {}) {
  const { finds, formal: f } = findProblems(app, ctx, { now: year }), young = app.mode === '청년', body = app.items.filter((it) => it.text.trim() && !isBasicInfo(it)), said = arr(ctx.notice).filter((n) => /support|summary|target|title/.test(n.id)).map((n) => n.text).join(' ');
  const words = uniq((said.match(/[가-힣]{2,}/g) ?? []).map((w) => w.replace(/(?:합니다|하는|하여|에서|으로|에게|까지|부터|이며|은|는|이|가|을|를|의|에|와|과|로|도)$/, '')).filter((w) => w.length >= 2 && !/지원|사업|대상|기업|신청|공고|통해|위해|이상|이하|가상|최대|관련|청년/.test(w)));
  const rows = crits.list.map((c) => {
    const topics = topicsOf(c, crits.kind), its = itemsFor(c, topics, body), row = { id: c.id, name: c.name, max: c.score ?? null, score: null, quotes: [], good: [], bad: [], how: [] };
    if (!topics.length || !its.length) return { ...row, state: 'hold', hold: !topics.length ? '규칙으로는 이 기준이 무엇을 묻는지 알 수 없습니다. 지원서와 직접 비교해 주세요.' : '이 기준과 이어지는 항목의 글을 찾지 못했습니다.', how: topics.length ? uniq(topics.flatMap((k) => TOPIC[k][young ? 'young' : 'needs'].map((n) => HAS[n][2]))).slice(0, 3) : [] };
    const text = its.map((it) => it.text).join('\n'), needs = uniq(topics.flatMap((k) => TOPIC[k][young ? 'young' : 'needs'])), ss = its.flatMap((it) => sentences(it.text).map((s) => ({ it, s }))), take = (s) => { if (s && row.quotes.length < 4 && !row.quotes.some((q) => q.quote === s.s)) row.quotes.push({ itemId: s.it.id, title: s.it.title, quote: s.s }); };
    for (const n of needs) { const hit = ss.find((x) => HAS[n][1].test(x.s)); if (hit) { take(hit); row.good.push(`${josa(HAS[n][0], '이', '가')} 적혀 있습니다.`); } else { row.bad.push(`${josa(HAS[n][0], '을', '를')} 찾지 못했습니다.`); row.how.push(HAS[n][2]); } }
    if (topics.includes('fit')) { const got = words.filter((w) => text.includes(w)); if (got.length >= 2) { row.good.push(`공고 정보에 있는 말과 이어집니다: ${got.slice(0, 5).join(', ')}`); take(ss.find((x) => got.some((w) => x.s.includes(w)))); } else if (words.length) { row.bad.push('공고가 지원하려는 일과 이어지는 말을 거의 찾지 못했습니다.'); row.how.push(`공고 정보의 내용(${clip(words.slice(0, 4).join(', '), 60)}) 가운데 이 지원서와 이어지는 것을 골라, 어떻게 이어지는지 적어 주세요.`); } }
    const mine = finds.filter((x) => its.some((it) => it.id === x.itemId) && (topics.includes('base') ? ['num', 'sum', 'brag', 'base', 'dup', 'goal'].includes(x.kind) : x.kind !== 'dup'));
    for (const x of mine.slice(0, 4)) { row.bad.push(`${KIND[x.kind]}: ${x.why}`); if (!row.how.includes(x.how)) row.how.push(x.how); }
    if (topics.includes('base')) { const hit = ss.find((x) => HAS.src[1].test(x.s)); if (hit) { take(hit); row.good.push('어떻게 알게 됐는지 짐작할 수 있는 문장이 있습니다.'); } else { row.bad.push('숫자나 주장의 출처를 적은 문장을 찾지 못했습니다.'); row.how.push(HAS.src[2]); } }
    if (!row.quotes.length) take(ss[0]);
    return { ...row, good: uniq(row.good), bad: uniq(row.bad), how: uniq(row.how).slice(0, 4), state: row.bad.length ? 'fix' : 'ok' };
  });
  const rich = body.map((it) => ({ it, got: ['when', 'money', 'num', 'src'].filter((k) => HAS[k][1].test(it.text)), bad: finds.filter((x) => x.itemId === it.id).length })).filter((x) => x.got.length && !x.bad).sort((a, b) => b.got.length - a.got.length)[0];
  const first = []; for (const x of finds) { if (first.length >= 3) break; if (!first.some((y) => y.itemId === x.itemId && y.kind === x.kind)) first.push({ itemId: x.itemId, title: x.title, kind: x.kind, what: `${KIND[x.kind]}: ${x.why}`, how: x.how }); }
  const bad = finds.filter((x) => x.level === 'bad').length;
  return { id, at: now, by: 'rule', key: critKey(crits), crits, score: null, hold: '규칙 점검은 글의 뜻을 평가하지 못해 점수를 매기지 않습니다.',
    say: !body.length ? '아직 쓴 글이 없어 점검하지 못했습니다.' : `쓴 항목 ${body.length}개를 살펴봤습니다. 분명히 어긋난 곳 ${bad}곳, 확인이 필요한 곳 ${finds.length - bad}곳을 찾았습니다.${finds.length ? '' : ' 규칙에 걸린 곳이 없다는 뜻이며, 잘 쓴 글이라는 뜻은 아닙니다.'}`,
    best: rich ? { itemId: rich.it.id, title: rich.it.title, quote: sentences(rich.it.text).find((s) => HAS[rich.got[0]][1].test(s)) ?? '', why: `${josa(rich.got.map((k) => HAS[k][0]).join('·'), '이', '가')} 적혀 있고 규칙에 걸린 곳이 없습니다.` } : null,
    first, empty: f.empty.map((x) => x.it.title || '제목 없음'), rows, finds, qs: practice(app, finds, body, ctx), docs: { sign: f.sign, consent: f.consent, list: f.docs, unknown: f.unknown, pages: f.pages.map((x) => ({ title: x.it.title, why: x.why })) }, texts: Object.fromEntries(app.items.filter((it) => it.text.trim()).map((it) => [it.id, it.text])) };
}
// 연습 질문: 지원서에 있는 문장과 빠진 곳에서 고른다. 실제 면접 질문이 아니다
function practice(app, finds, body, ctx) {
  const out = [], add = (q, why, include, prepare) => { if (out.length < 5 && !out.some((x) => x.q === q)) out.push({ q, why, include, prepare }); }, all = body.flatMap((it) => sentences(it.text).map((s) => ({ it, s }))), young = app.mode === '청년';
  const n = finds.find((x) => x.kind === 'num'); if (n) add(`“${clip(flat(n.quote), 60)}”라고 했는데, 다른 항목의 숫자와 왜 다른가요?`, `항목 사이의 숫자가 달라 되물을 수 있습니다. ${n.why}`, ['어느 숫자가 맞는지', '기준이 다르다면 무엇의 수인지'], ['숫자를 확인할 수 있는 기록']);
  const b = finds.find((x) => x.kind === 'brag'); if (b) add(`“${clip(flat(b.quote), 60)}”의 근거는 무엇인가요?`, '확인할 근거를 되물을 수 있는 표현입니다.', ['누가 어떻게 확인했는지', '확인하지 못했다면 지금 아는 사실'], ['시험 결과, 비교 자료']);
  const m = all.find((x) => /\d[\d,.]*\s*(?:분|시간|%|명|곳|편|개)/.test(x.s) && x.it.id !== n?.itemId); if (m) add(`“${clip(flat(m.s), 60)}” 이 내용은 어떻게 확인했나요?`, '숫자가 들어 있어 출처를 물을 수 있습니다.', ['언제 누구에게 확인했는지', '몇 번 확인했는지'], ['조사 기록이나 사진, 메모']);
  const w = body.find((it) => /일정|계획/.test(it.title)); if (w) add(young ? '계획대로 되지 않으면 어떻게 할 건가요?' : '일정이 늦어지면 무엇부터 줄이거나 바꾸겠습니까?', HAS.when[1].test(w.text) ? '일정이 있어 늦어질 때의 대비를 물을 수 있습니다.' : '일정이 분명하지 않아 되물을 수 있습니다.', ['꼭 지킬 일 한 가지', '늦어질 때의 다음 방법'], ['달마다 할 일을 적은 표']);
  const g = body.find((it) => /지원금|예산|사업비/.test(it.title)); if (g) add('지원금을 이렇게 나눈 까닭은 무엇인가요?', '금액을 나눈 기준을 물을 수 있습니다.', ['쓸 곳마다 필요한 까닭', '금액을 계산한 방법'], ['견적서나 가격 자료']);
  if (young) { add('이 사업이 끝난 뒤 가장 먼저 할 일은 무엇인가요?', '참여 목적과 앞으로의 계획이 이어지는지 볼 수 있습니다.', ['끝난 뒤 한 달 안에 할 일', '지금 목표와 이어지는 점'], ['관심 있는 회사나 과정의 정보']); add('지금까지 해 본 일 가운데 이 지원과 가장 가까운 것은 무엇인가요?', '경험과 지원 동기가 이어지는지 볼 수 있습니다.', ['맡은 일과 결과', '부족했던 점'], ['결과물이나 활동 기록']); } else { add('지금 쓰는 방법이나 비슷한 제품과 무엇이 다른가요?', '제품을 고를 까닭을 물을 수 있습니다.', ['비교 대상 하나', '사용자가 느끼는 차이'], ['비교표, 시험 결과']); add('지원이 끝난 뒤에는 어떻게 이어 갈 계획인가요?', '지원이 끝난 뒤에도 이어지는지 볼 수 있습니다.', ['다음 단계의 할 일', '필요한 돈을 마련할 방법'], ['다음 해 계획']); }
  return out;
}
export const talkOf = (ctx) => { const t = arr(ctx.notice).map((n) => n.text).join('\n'), m = t.match(/발표\s?(?:평가|심사)|대면\s?(?:평가|심사)|면접\s?(?:평가|심사|전형)?|PT\s?(?:평가|심사)/i); return m ? m[0] : null; };

// ── 가상 지원서의 AI 답(또는 준비된 예시)을 같은 결과 모양으로
export function aiResult(reply, pack, { id, now, by }) {
  const title = (k) => pack.doc.items.find((it) => it.id === k)?.title ?? '', crits = { kind: pack.crits.some((c) => c.score) ? 'demo' : 'own', label: pack.crits.some((c) => c.score) ? '가상 공고의 평가 기준·배점(가상)' : LABEL.own, list: pack.crits, skipped: [], notes: [], sum: pack.crits.some((c) => c.score) ? pack.crits.reduce((n, c) => n + c.score, 0) : null };
  const rows = reply.criteria.map((r, i) => ({ ...r, name: pack.crits[i].name, max: pack.crits[i].score, quotes: r.quotes.map((q) => ({ ...q, title: title(q.itemId) })) })), done = rows.filter((r) => r.score != null), all = crits.sum && done.length === rows.length;
  const finds = [...reply.fixes.map((f) => ({ key: `fix|${f.itemId}|${f.quote.slice(0, 80)}`, kind: 'ai', level: 'ask', itemId: f.itemId, title: title(f.itemId), quote: f.quote, why: f.why, how: '', to: f.to || undefined })), ...reply.checks.filter((c) => !reply.fixes.some((f) => f.itemId === c.itemId && f.quote === c.quote)).map((c) => ({ key: `check|${c.itemId}|${c.quote.slice(0, 80)}`, kind: 'ai', level: 'ask', itemId: c.itemId, title: title(c.itemId), quote: c.quote, why: c.why, how: '' }))];
  return { id, at: now, by, key: critKey(crits), crits, score: all ? { got: done.reduce((n, r) => n + r.score, 0), max: crits.sum } : null, hold: all ? '' : crits.sum ? `평가하지 못한 기준이 ${rows.length - done.length}개 있어 합계를 내지 않았습니다.` : '공식 배점이 없는 기준이라 점수를 매기지 않습니다.', say: reply.say, best: reply.best ? { ...reply.best, title: title(reply.best.itemId) } : null, first: reply.first.map((x) => ({ ...x, title: title(x.itemId) })), empty: pack.doc.items.filter((it) => it.need && !it.text.trim()).map((it) => it.title), rows, finds, qs: reply.questions, docs: null, cut: reply.cut, texts: Object.fromEntries(pack.doc.items.map((it) => [it.id, it.text])) };
}

// ── 지난 결과와 견주기: 점수는 같은 기준·같은 방식일 때만. 글이 길어진 것은 좋아진 것으로 세지 않는다
export function compare(was, now) {
  const same = was.key === now.key && was.by === now.by, has = (r, k) => r.finds.some((x) => x.key === k), ids = uniq([...Object.keys(was.texts), ...Object.keys(now.texts)]);
  return { same, solved: was.finds.filter((x) => !has(now, x.key)), left: now.finds.filter((x) => has(was, x.key)), fresh: now.finds.filter((x) => !has(was, x.key)), changed: ids.filter((k) => str(was.texts[k]) !== str(now.texts[k])).map((k) => ({ id: k, a: str(was.texts[k]), b: str(now.texts[k]) })), rows: same ? now.rows.map((r) => ({ name: r.name, a: was.rows.find((x) => x.id === r.id), b: r })).filter((x) => x.a) : [], score: same && was.score && now.score ? [was.score, now.score] : null };
}
export const changedHtmlParts = diffText;

// ── 고친 문장 넣기·되돌리기: 이전 내용을 남긴 뒤 그 문장만 바꾼다. 문장이 그대로 있을 때만
export function swapSentence(it, quote, to, newId, now) {
  const at = it.text.indexOf(quote); if (at < 0 || !quote || quote === to) return false;
  const was = it.text, links = Array.isArray(it.links) ? it.links : null, head = was.slice(0, at), tail = was.slice(at + quote.length), next = to.trim() ? head + to.trim() + tail : (head.trimEnd() + (head.trim() && tail.trim() ? (/\n/.test(head.slice(head.trimEnd().length) + tail.slice(0, tail.length - tail.trimStart().length)) ? '\n' : ' ') : '') + tail.trimStart());
  keepPast(it, '모의 심사 제안 반영 전', newId, now); it.text = next; it.undo = { text: was, after: next, at: now, ...(links ? { links } : {}) };
  return true;
}
export const undoSwap = undoDraft;
