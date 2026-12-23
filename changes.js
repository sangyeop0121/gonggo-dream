// 공고 변경 감지와 지원서 수정 안내(화면과 떨어진 계산만). 규칙으로만 찾고 AI·서버를 쓰지 않는다. index.html과 changes-view.js가 쓴다.
// 견주는 자료 두 가지
//   ① 지원서에 저장한 '작성 당시 공고'(app.notice) ↔ 지금 받아온 공고
//   ② data/changes/YYYY-MM.json(수집기가 남긴 변경 이력): 첨부파일·문의처처럼 ①에 없는 항목과, 목록에서 빠진 공고
// 저장본에 더하는 것 (없어도 되는 항목. 예전 저장본·백업에는 없다). app.notice와 지원서 글은 고치지 않는다
//   app.chg { base, marks{ sig, done[] }, log[] } : base = 사용자가 '확인함'을 누른 때의 공고 정보, done = 확인 표시한 안내, log = 확인한 변경 기록(최근 10번)

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), arr = (v) => (Array.isArray(v) ? v : []), str = (v) => (v == null ? '' : String(v));
const cut = (s, n) => (str(s).length > n ? `${str(s).slice(0, n - 1)}…` : str(s));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const LOG_MAX = 10;
export const NAMES = { title: '공고명', start: '신청 시작일', end: '신청 마감일', period: '신청기간', target: '지원 대상', conditions: '신청 조건', support: '지원 내용', amount: '지원 금액', summary: '공고 개요', documents: '제출 서류', howToApply: '신청 방법', agency: '주관기관',
  operator: '수행기관', regionTags: '지역 태그', field: '지원 분야', contact: '문의처', url: '원문 링크', applyUrl: '신청 링크', attachments: '첨부파일', bracketText: '공고문 속 표시 글' };
const SNAP = ['title', 'start', 'end', 'period', 'target', 'conditions', 'support', 'amount', 'summary', 'documents', 'howToApply', 'agency']; // ①에서 견주는 항목
const FROM_HIST = { applyStart: 'start', applyEnd: 'end', applyText: 'period' };

// 뜻과 상관없는 모양 차이(띄어쓰기·줄바꿈·따옴표 모양)는 변경으로 보지 않는다. 숫자·부호는 그대로 견준다
export const flat = (v) => str(v).normalize('NFC').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[ㆍ・･]/g, '·').replace(/[～〜∼]/g, '~').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/(\d)\s+(?=\d)/g, '$1\u0001').replace(/\s+/g, '');
export const same = (a, b) => flat(a) === flat(b);
const lines = (v) => str(v).replace(/\s*([☞※])\s*/g, '\n$1 ').split(/\n+/).map((s) => s.trim()).filter(Boolean);
function lineDiff(a, b) {
  const A = lines(a), B = lines(b), inA = new Set(A.map(flat)), inB = new Set(B.map(flat));
  return { removed: A.filter((l) => !inB.has(flat(l))), added: B.filter((l) => !inA.has(flat(l))) };
}

/** 수집기가 남긴 이력 가운데 이 공고의, base 뒤에 생긴 것만(오래된 것부터) */
export function histSince(list, key, base) {
  const t0 = Date.parse(base?.asOf ?? ''), v0 = Number.isInteger(base?.version) ? base.version : null;
  return arr(list).filter((c) => isObj(c) && c.key === key && Array.isArray(c.items) && (v0 !== null && Number.isInteger(c.toVersion) ? c.toVersion > v0 : Number.isFinite(t0) && Date.parse(c.detectedAt) > t0))
    .sort((a, b) => Date.parse(a.detectedAt) - Date.parse(b.detectedAt));
}
/**
 * 바뀐 항목. base: 견줄 옛 공고, now: 지금 공고(목록에 없으면 null), hist: histSince 결과
 * 돌려주는 값: [{ k, label, before, after, removed[], added[], gone }]  gone: 지금 받아온 정보에 그 칸이 비어 있음(빠졌는지 못 받은 것인지 모름)
 */
export function diffNotice(base, now, hist = []) {
  const b = isObj(base) ? base : {}, got = new Map();
  const put = (k, before, after) => { if (NAMES[k] && !same(before, after)) got.set(k, { k, label: NAMES[k], before: str(before).trim(), after: str(after).trim(), ...lineDiff(before, after), gone: !str(after).trim() }); };
  if (now) for (const k of SNAP) put(k, b[k], now[k]);
  const span = new Map(); // 여러 번 바뀌었으면 처음 값 → 마지막 값으로 모은다
  for (const c of hist) for (const it of c.items) { if (!isObj(it)) continue; const k = FROM_HIST[it.field] ?? it.field; if (now && SNAP.includes(k)) continue; span.set(k, { before: span.has(k) ? span.get(k).before : it.before, after: it.after }); }
  for (const [k, x] of span) put(k, x.before, x.after);
  if (got.has('start') || got.has('end')) { const p = got.get('period'); if (p && got.size > 1 && !timeMoved(p)) got.delete('period'); } // 날짜로 이미 보여 준 것은 겹쳐 적지 않는다
  return Object.keys(NAMES).filter((k) => got.has(k)).map((k) => got.get(k));
}
const clock = (s) => (str(s).match(/\d{1,2}\s*(?::\s*\d{2}|시(?!\s*간)(?:\s*\d{1,2}\s*분)?)/g) ?? []).map((x) => x.replace(/\s/g, '')).join();
const timeMoved = (p) => clock(p.before) !== clock(p.after); // 날짜와 함께 마감 시각도 바뀌었으면 원문을 보여 준다
/** 같은 변경인지 알아보는 표(내용 지문). 알림과 확인 표시가 겹치지 않게 한다 */
export function sigOf(items) {
  let h = 5381; const s = items.map((x) => `${x.k}|${flat(x.before)}>${flat(x.after)}`).join('\n');
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return items.length ? `${items.length}-${h.toString(36)}` : '';
}

// ───────── 글 속의 금액·날짜·수량 찾기
const UNIT = [['조', 1e12], ['억', 1e8], ['천만', 1e7], ['백만', 1e6], ['십만', 1e5], ['만', 1e4], ['천', 1e3], ['백', 1e2]];
function money(s) { // '1억 5천만원' '70백만원' '5,000만 원' '50,000,000원' → 원
  let v = 0, m; const re = /(\d[\d,]*(?:\.\d+)?)\s*(조|억|천만|백만|십만|만|천|백)?/g;
  while ((m = re.exec(s))) v += Number(m[1].replace(/,/g, '')) * (UNIT.find(([u]) => u === m[2])?.[1] ?? 1);
  return Math.round(v);
}
export function marksIn(text) { // [{ kind: 'money'|'date'|'count', v: 견줄 값, raw, i }]
  const s = str(text).normalize('NFC'), out = [], hit = (re, f) => { for (const m of s.matchAll(re)) { const x = f(m); if (x) out.push({ raw: m[0].trim(), i: m.index, ...x }); } };
  hit(/(?:\d[\d,]*(?:\.\d+)?\s*(?:조|억|천만|백만|십만|만|천|백)?\s*)+원/g, (m) => ({ kind: 'money', v: `원${money(m[0])}` }));
  hit(/(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*(?:[-/]|\.|월)\s*(\d{1,2})(?:\s*일)?(?!\d|[.,]\d|%|\s*(?:개|명|억|만|천|원|배|점))/g, (m) => { const sure = m[1] || /월|\//.test(m[0]) && /월/.test(m[0]); return sure && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? { kind: 'date', v: `${+m[2]}/${+m[3]}`, y: m[1] ?? null } : null; });
  hit(/(\d[\d,]*(?:\.\d+)?)\s*(%|퍼센트|개사|개월|개소|년|명|회|건|곳|세|주)(?![가-힣]*원)/g, (m) => (m[2] === '년' && /^\d{4}$/.test(m[1]) ? null : { kind: 'count', unit: m[2] === '퍼센트' ? '%' : m[2], v: `${Number(m[1].replace(/,/g, ''))}${m[2] === '퍼센트' ? '%' : m[2]}` }));
  return out;
}
const dayRaw = (d) => (DATE.test(d) ? `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8)}일` : '');
function swapped(items) { // 변경 전에만 있던 값 → 변경 후에 새로 생긴 같은 종류의 값
  const out = [];
  for (const it of items) {
    if (['url', 'applyUrl', 'attachments', 'contact', 'regionTags'].includes(it.k)) continue;
    const f = (s) => marksIn(it.k === 'start' || it.k === 'end' ? dayRaw(s) : s), A = f(it.before), B = f(it.after), had = new Set(A.map((x) => x.v)), has = new Set(B.map((x) => x.v));
    for (const x of A) if (!has.has(x.v) && !out.some((o) => o.v === x.v)) out.push({ ...x, from: it, to: [...new Map(B.filter((y) => !had.has(y.v) && y.kind === x.kind && y.unit === x.unit).map((y) => [y.v, y.raw])).values()].slice(0, 3) });
  }
  return out;
}
const sentences = (t) => str(t).split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

// ───────── 바뀐 내용 → 무엇을 봐야 하는지
const LINE = [['money', /\d\s*[조억만천백]*\s*원|자부담|보조율|융자|지원\s?금|한도|사업비/], ['who', /대상|자격|업력|이내의?\s?(?:기업|창업)|창업자|중소기업|소상공인|만\s?\d+\s?세|거주|소재/], ['crit', /평가|심사|가점|우대|배점/], ['docs', /서류|제출|양식|서식/], ['when', /기간|일정|마감|접수|개월|\d\s*월/], ['goal', /목적|분야|과제|주제|위해|위하여|프로그램|교육|멘토링/]];
const BY_KEY = { title: ['title'], start: ['when'], end: ['when'], period: ['when'], target: ['who'], conditions: ['who'], amount: ['money'], documents: ['docs'], howToApply: ['how'], regionTags: ['who'], attachments: ['form'], agency: ['info'], operator: ['info'], contact: ['info'], url: ['info'], applyUrl: ['how'] };
const topicsOf = (it) => { if (BY_KEY[it.k]) return BY_KEY[it.k]; const ls = [...it.removed, ...it.added], got = LINE.filter(([, re]) => ls.some((l) => re.test(l))).map(([t]) => t); return got.length ? got : ['goal']; };
const ITEM = { // 지원서의 어느 항목과 이어지는가(제목으로 찾는다. 불러온 양식·붙여넣은 질문에도 같은 규칙)
  when: /일정|추진\s?계획|활동\s?계획|수행\s?계획|로드맵|사업\s?기간/, money: /예산|사업비|지원금|자금|자부담|부담금|소요|비용|금액/, who: /자격|지원\s?대상|기업\s?현황|일반\s?현황|현재\s?상황|기업\s?규모|설립|업력|업종/,
  goal: /개요|목적|목표|필요성|필요한|배경|지원\s?동기|제품|서비스|사업\s?내용|활동\s?계획/, title: /^사업명$|공고명|지원\s?사업명|과제명/ };
const HOW = {
  when: '추진 일정과 완료 시점이 바뀐 기간 안에 들어오는지 보고, 벗어나는 단계는 날짜를 다시 적어 주세요.',
  money: '신청 금액과 쓸 곳별 금액, 자부담 비율이 새 기준을 넘지 않는지 보고 합계가 맞게 다시 적어 주세요.',
  who: '바뀐 자격에 우리 회사(본인)가 그대로 맞는지 확인하고, 근거가 되는 사실(설립일·규모·소재지 등)을 새 기준에 맞춰 적어 주세요.',
  goal: '바뀐 사업 목적과 지원 내용에 지금 쓴 글이 이어지는지 읽어 보고, 새로 강조된 내용은 실제로 할 수 있는 것만 더해 주세요.',
  title: '공고명을 옮겨 적은 곳이 있으면 새 이름으로 고쳐 주세요.' };
const TASK = { // 지원서 항목이 아니라 따로 챙길 일
  when: ['신청 일정 다시 잡기', '새 신청기간을 확인하고 제출 준비 일정을 다시 잡아 주세요.'], who: ['신청 자격 다시 확인', '바뀐 자격을 원문에서 확인해 주세요. 자격이 달라졌으면 지원서를 고치기 전에 신청할 수 있는지부터 보세요.'],
  crit: ['평가·우대 기준 확인', '바뀐 평가 기준에 맞는 근거를 지원서에 적었는지 확인해 주세요.'], docs: ['제출 서류 다시 챙기기', '더해지거나 빠진 서류를 원문에서 확인하고 준비 목록을 고쳐 주세요.'],
  how: ['신청 방법 확인', '접수처와 신청 방법이 바뀌었습니다. 제출하기 전에 원문에서 다시 확인해 주세요.'], form: ['신청 양식 다시 확인', '첨부파일의 이름이나 번호가 바뀌었습니다. 신청 양식이 새로 올라왔을 수 있으니 원문에서 새 파일을 받아, 질문과 글자 수가 그대로인지 확인해 주세요. 이 앱은 첨부파일의 내용을 읽지 않습니다.'],
  info: ['기관·문의처 정보 확인', '기관이나 문의처 정보가 바뀌었습니다. 문의하거나 제출할 때 새 정보를 쓰세요.'], money: ['지원 금액 확인', '바뀐 금액 기준을 원문에서 확인해 주세요.'], goal: ['사업 내용 확인', '바뀐 사업 내용을 원문에서 읽어 보세요.'], title: ['공고명 확인', '공고명이 바뀌었습니다. 같은 사업인지 원문에서 확인해 주세요.'] };
const ORDER = ['who', 'when', 'money', 'form', 'docs', 'how', 'crit', 'goal', 'title', 'info'], LEVEL = { fix: 0, see: 1, do: 2 };

/**
 * 지원서에서 살펴볼 곳. 글은 고치지 않고 안내만 만든다.
 * [{ id, level: 'fix'(예전 공고 값과 같은 값이 글에 있음)|'see'(이어지는 항목)|'do'(따로 할 일), item?{ id, title, empty }, title, why[]: 근거(바뀐 항목 이름), hits[{ sent, raw, to[], label }], how }]
 */
export function adviceOf(app, items) {
  const at = new Map(), list = arr(app?.items), old = swapped(items), out = [];
  for (const it of items) for (const t of topicsOf(it)) at.set(t, [...(at.get(t) ?? []), it]);
  const title = items.find((x) => x.k === 'title');
  for (const q of list) {
    const name = str(q.title), topics = Object.keys(ITEM).filter((t) => at.has(t) && ITEM[t].test(name)), hits = [];
    for (const s of sentences(q.text)) {
      const here = marksIn(s);
      for (const o of old) {
        const m = here.find((x) => x.kind === o.kind && x.v === o.v && !(x.kind === 'date' && x.y && o.y && x.y !== o.y));
        // 사람 수·개수는 우리 회사 이야기일 때가 많다. 이어지는 항목이거나 공고 이야기를 하는 문장일 때만 짚는다
        if (m && !(o.kind === 'count' && !topics.length && !/공고|지원|대상|자격|선정|자부담|사업\s?기간/.test(s)) && !hits.some((h) => h.sent === s && h.raw === m.raw)) hits.push({ sent: cut(s, 200), raw: m.raw, to: o.to, label: o.from.label, k: o.from.k });
      }
      if (title?.before && title.after && flat(s).includes(flat(title.before))) hits.push({ sent: cut(s, 200), raw: title.before, to: [title.after], label: title.label, k: 'title' });
    }
    if (!hits.length && !topics.length) continue;
    const why = [...new Set([...hits.map((h) => h.label), ...topics.flatMap((t) => at.get(t).map((x) => x.label))])], how = topics.map((t) => HOW[t]);
    out.push({ id: `i|${q.id}`, level: hits.length ? 'fix' : 'see', item: { id: q.id, title: name || '제목 없음', empty: !str(q.text).trim() }, title: name || '제목 없음', why, hits: hits.slice(0, 6), order: Math.min(...topics.map((t) => ORDER.indexOf(t)), 9),
      how: [hits.length ? '바뀌기 전 공고에 있던 값과 같은 값이 적혀 있습니다. 공고의 조건을 옮겨 적은 것이면 새 값으로 고치고, 우리 이야기를 적은 것이면 그대로 두세요.' : '', ...(!str(q.text).trim() ? ['아직 비어 있는 항목입니다. 쓸 때 바뀐 내용을 기준으로 적어 주세요.'] : how)].filter(Boolean) });
  }
  const covered = (t) => ITEM[t] && list.some((q) => ITEM[t].test(str(q.title)));
  for (const t of ORDER) if (at.has(t) && !(['money', 'goal'].includes(t) && covered(t))) out.push({ id: `t|${t}`, level: 'do', title: TASK[t][0], why: [...new Set(at.get(t).map((x) => x.label))], hits: [], how: [TASK[t][1], ...(t === 'when' ? [whenSay(items)] : [])].filter(Boolean), order: ORDER.indexOf(t) });
  return out.sort((a, b) => LEVEL[a.level] - LEVEL[b.level] || a.order - b.order);
}
function whenSay(items) {
  const e = items.find((x) => x.k === 'end'); if (!e) return '';
  return DATE.test(e.before) && DATE.test(e.after) ? (e.after < e.before ? '마감이 앞당겨졌으니 먼저 확인해 주세요.' : '마감이 늦춰졌습니다.') : e.gone ? '신청 마감일이 보이지 않습니다. 취소나 상시 접수로 바뀌었을 수 있으니 원문을 확인해 주세요.' : '';
}

// ───────── 저장: 지원서 글과 작성 당시 공고(app.notice)는 건드리지 않는다
export const chgOf = (app) => (isObj(app?.chg) ? app.chg : {});
export const baseOf = (app) => (isObj(chgOf(app).base) ? chgOf(app).base : isObj(app?.notice) ? app.notice : {});
export const logOf = (app) => arr(chgOf(app).log).filter((x) => isObj(x) && Array.isArray(x.items)).map((x) => ({ ...x, items: x.items.filter((y) => isObj(y) && typeof y.label === 'string') }));
export const doneOf = (app, sig) => (chgOf(app).marks?.sig === sig ? arr(chgOf(app).marks.done).filter((x) => typeof x === 'string') : []);
const own = (app) => { if (!isObj(app.chg)) app.chg = {}; return app.chg; };
export function markAdvice(app, sig, id, on) { const done = doneOf(app, sig).filter((x) => x !== id); own(app).marks = { sig, done: on ? [...done, id] : done }; }
/** 사용자가 '변경 내용을 확인했습니다'를 누름: 다음부터는 지금 공고를 기준으로 견준다. next: 지금 공고 정보(목록에 없으면 null) */
export function confirmChange(app, { items, next, hist = [], left = 0, at }) {
  const c = own(app), last = hist.at(-1);
  const base = next ?? { ...baseOf(app), ...Object.fromEntries(items.map((x) => [x.k, x.after])), asOf: last?.detectedAt ?? at };
  if (Number.isInteger(last?.toVersion) && !(base.version >= last.toVersion)) base.version = last.toVersion;
  c.log = [...logOf(app), { at, asOf: base.asOf ?? null, left, items: items.map((x) => ({ k: x.k, label: x.label, before: cut(x.before, 1500), after: cut(x.after, 1500) })) }].slice(-LOG_MAX);
  c.base = JSON.parse(JSON.stringify(base)); delete c.marks;
}

// ───────── 가상 변경 예시(저장하지 않는다)
export function demoChange() {
  const was = { title: '(가상) 창업기업 시제품 제작 지원사업 참여기업 모집 공고', agency: '(가상) 새싹창업진흥원', start: '2027-01-04', end: '2027-01-29', period: '2027-01-04 ~ 2027-01-29', target: '창업 7년 이내 중소기업', support: '시제품 제작비 최대 5천만원 지원 (자부담 20% 이상)', summary: '창업기업의 시제품 제작과 시험 인증을 지원합니다.\n☞ 사업기간: 협약일부터 8개월', documents: '사업신청서, 사업자등록증', howToApply: '온라인 접수', asOf: '2026-12-21T10:00:00+09:00', version: 1 };
  const now = { ...was, end: '2027-01-22', period: '2027-01-04 ~ 2027-01-22', target: '창업 3년 이내 중소기업', support: '시제품 제작비 최대 3천만원 지원 (자부담 30% 이상)', summary: '창업기업의 시제품 제작과 시험 인증을 지원합니다.\n☞ 사업기간: 협약일부터 6개월', documents: '사업신청서, 사업자등록증, 재무제표', asOf: '2026-12-23T10:00:00+09:00', version: 2 };
  const it = (id, title, text) => ({ id, title, text });
  return { now, hist: [{ key: 'demo', toVersion: 2, detectedAt: '2026-12-23T10:00:00+09:00', items: [{ field: 'attachments', before: '사업신청서 양식.hwp', after: '(수정) 사업신청서 양식.hwp' }] }],
    app: { id: 'demo', title: '(가상) 시제품 제작 지원서', mode: '기업', noticeKey: 'demo', notice: was, items: [it('d1', '사업 개요', '동네 매장의 재고를 사진으로 세는 앱을 시제품으로 만듭니다.'), it('d2', '추진 일정', '1~3개월: 설계\n4~6개월: 제작\n7~8개월: 매장 3곳에서 시험합니다. 사업기간 8개월 안에 마칩니다.'), it('d3', '지원금 활용 계획', '지원금 5천만원은 제작비 3,500만원, 시험비 1,500만원으로 씁니다.'), it('d4', '자부담 계획', '총 사업비의 20%를 현금으로 부담합니다.'), it('d5', '수행 인력 및 보유 역량', '개발자 3명이 참여합니다.')] } };
}
