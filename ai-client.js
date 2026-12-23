// 지원서 AI 요청 만들기 → 중간 서버에 보내기 → 받은 글 검사 → 초안(draft)에 넣기. 화면은 assist-view.js, 지시문은 ai-rules.js가 맡는다.
// 주소가 없으면(ai-config.js) 보내지 않는다. 본문(items[].text)은 여기서 절대 바꾸지 않는다.
//
// 요청 { v, rules, id, appId, mode, notice{ title, agency }, request{ action, style[], note },
//        items[{ id, title, q?, guide?, kind, need, limit, min, by, pages?, table?{ head, rows }, crit?, base?, baseFrom?('text'|'draft'), sentence?(한 문장만) }],
//        sources[{ id:'s1', type, label, text }], unknown[] }
// 응답 { v, id, appId, items[{ id, parts[{ text, kind:'fact'|'plan'|'idea', basis[{ src, quote }], check?, note? }], missing[], tips[] }], questions[{ q, itemId, eg? }], warnings[] }
import { AI_SERVER } from './ai-config.js';
import { RULES_V, ACTIONS, calcFor } from './ai-rules.js';
import { isBasicInfo } from './apps.js';
import { pieces, targets, unknowns, measure, byOf, draftOf, usable, keepDraft, isPlan, fieldList, addQuestions, cutsOf } from './assist.js';

export const LIMITS = { items: 8, input: 60000, reply: 400000, parts: 40, text: 5000 };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), str = (v) => (typeof v === 'string' ? v : ''), flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim();
const SAY = {
  off: 'AI가 아직 연결되지 않아 보내지 않았습니다.', trial: '무료 체험용 AI에는 가상 자료만 보낼 수 있습니다. 실제 지원서는 보내지 않았습니다.', consent: '동의하지 않아 보내지 않았습니다.',
  busy: '이미 초안을 만드는 중입니다. 끝난 뒤 다시 눌러 주세요.', none: '작성할 항목이 없습니다. 4단계에서 항목을 골라 주세요.', base: '이미 쓴 글이 있는 항목이 없습니다. 글을 먼저 쓰거나 다른 작성 방식을 골라 주세요.', note: '강조할 내용을 4단계의 추가 요청사항에 적어 주세요.',
  big: '보낼 내용이 너무 많습니다. 작성할 항목이나 정보를 줄여 주세요.', offline: '인터넷 연결을 확인해 주세요. 보내지 못했습니다.', timeout: '응답이 너무 늦어 멈췄습니다. 잠시 뒤 다시 시도해 주세요.', limit: '오늘 쓸 수 있는 AI 사용량을 모두 썼습니다. 내일 다시 시도하거나 직접 작성해 주세요.',
  auth: 'AI 서버가 요청을 받지 않았습니다. 관리자에게 알려 주세요.', server: 'AI 서버에 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.', shape: 'AI가 알아볼 수 없는 답을 보내 쓰지 않았습니다. 다시 시도해 주세요.', stop: '초안 만들기를 멈췄습니다.', moved: '다른 지원서로 이동해 초안 만들기를 멈췄습니다.',
  // 가상 자료로 하는 실제 AI 체험(liveSend)
  setup: 'AI 서버 설정이 아직 끝나지 않아 쓸 수 없습니다. 관리자가 설정을 마치면 쓸 수 있습니다.', closed: '지금은 실제 AI 체험을 꺼 두었습니다. 직접 작성과 미리 준비된 가상 체험은 그대로 쓸 수 있습니다.', key: 'AI 인증키 설정에 문제가 있어 쓸 수 없습니다. 관리자에게 알려 주세요.',
  gate: 'AI 서버의 앞단 설정(Verify JWT)이 요청을 막았습니다. 관리자에게 알려 주세요.', origin: '허용되지 않은 주소에서 연 화면이라 AI 서버가 거절했습니다.', code: '시연용 접근 코드가 맞지 않습니다. 코드를 다시 확인해 주세요.', bad: 'AI 서버가 허용하지 않는 요청이라 거절했습니다. 고른 내용을 확인한 뒤 다시 시도해 주세요.', old: '화면과 AI 서버의 가상 자료가 서로 달라 보내지 않았습니다. 새로고침해도 같으면 관리자에게 알려 주세요.',
  user: '오늘 쓸 수 있는 횟수를 모두 썼습니다. 아래 시각이 지나면 다시 쓸 수 있습니다.', total: '오늘 전체 이용 횟수가 모두 찼습니다. 아래 시각이 지나면 다시 쓸 수 있습니다.', minute: '지금 이용이 몰려 잠시 멈췄습니다. 횟수는 줄지 않았습니다. 1분 뒤 다시 시도해 주세요.', running: '앞서 보낸 요청을 AI 서버가 아직 처리하고 있습니다. 1~2분 뒤 다시 시도해 주세요.', count: '이용 횟수를 확인하지 못해 AI를 부르지 않았습니다. 잠시 뒤 다시 시도해 주세요.',
  free: 'Gemini의 무료 한도를 넘어 답을 받지 못했습니다. 유료로 바꾸지 않고 멈췄습니다. 나중에 다시 시도해 주세요.', gemini: 'Gemini 서버에 문제가 생겨 답을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.', blocked: 'Gemini가 안전 규칙에 따라 답하지 않았습니다. 다른 작성 방식을 골라 주세요.', cut: 'AI의 답이 중간에 끊겨 쓰지 않았습니다. 항목 수를 줄여 다시 시도해 주세요.', nobase: 'AI의 답에 확인되는 근거가 하나도 없어 쓰지 않았습니다. 다시 시도해 주세요.',
};
export const SAID = (code) => (Object.hasOwn(SAY, code) ? code : 'server'); // 서버가 보낸 오류 이름은 아는 것만 쓴다
export class AiError extends Error { constructor(code) { super(SAY[code] ?? SAY.server); this.code = code; } }

// ── 보내도 되는가. 실제 지원서는 'real' 서버이고 받는 회사와 보관 기간이 정해져 있을 때만
export function serverState(s = AI_SERVER) {
  const ok = /^https:\/\/[^\s]+$/.test(s.url) || /^http:\/\/localhost[:/]/.test(s.url);
  return !ok || s.plan === 'off' ? 'off' : s.plan !== 'real' ? 'trial' : s.company && s.keep ? 'on' : 'off';
}
export async function serverSend(req, { signal, consent } = {}, s = AI_SERVER) {
  const st = serverState(s);
  if (st !== 'on') throw new AiError(st);
  if (consent !== true) throw new AiError('consent');
  return post(s, req, signal, (r) => (r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 ? 'auth' : r.status === 408 || r.status === 504 ? 'timeout' : r.status === 413 ? 'big' : 'server'));
}
async function post(s, data, signal, why) { // 한 번만 보낸다. 저절로 다시 보내지 않는다
  const ctl = new AbortController(), stop = () => ctl.abort(); let late = false;
  const timer = setTimeout(() => { late = true; ctl.abort(); }, s.timeout);
  signal?.addEventListener('abort', stop);
  try {
    if (signal?.aborted) throw new AiError('stop');
    const r = await fetch(s.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: ctl.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!r.ok) { const w = await why(r); throw Object.assign(new AiError(w.code ?? w), w.left ? { left: w.left } : {}); }
    const t = await r.text();
    if (t.length > LIMITS.reply) throw new AiError('shape');
    try { return JSON.parse(t); } catch { throw new AiError('shape'); }
  } catch (e) { throw e instanceof AiError ? e : new AiError(late ? 'timeout' : signal?.aborted ? 'stop' : 'offline'); } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}
// 가상 자료로 하는 실제 AI 체험: 고른 ID만 보낸다. 지원서·프로필·답변·파일은 이 함수에 넘기지도 않는다
//   보내는 것 { v, do:'write'|'check', visitor(이 브라우저의 무작위 번호), code(시연용 접근 코드), adult, consent, sum, choice } → { v, sum, reply?, left:{ user, total, user_max, total_max, reset } }
export async function liveSend(ask, { signal } = {}, s = AI_SERVER) {
  if (serverState(s) !== 'trial') throw new AiError('setup');
  const judge = ask.do === 'judge' || ask.do === 'judge-check', run = ask.do === 'write' || ask.do === 'judge';
  if (run && (ask.consent !== true || ask.adult !== true)) throw new AiError('consent');
  const { choice: c } = ask, x = await post(s, { v: 1, do: ask.do, visitor: ask.visitor, code: ask.code, adult: ask.adult === true, consent: ask.consent === true, sum: ask.sum, choice: judge ? { demo: c.demo, crit: c.crit, fixes: c.fixes } : { demo: c.demo, action: c.action, items: c.items, style: c.style, length: c.length, focus: c.focus, more: c.more } }, signal, async (r) => {
    let e; try { e = JSON.parse((await r.text()).slice(0, 2000)); } catch { /* 앱의 서버가 아닌 앞단의 답 */ }
    return e?.v === 1 && typeof e.error === 'string' ? { code: SAID(e.error), left: isObj(e.left) ? e.left : null } : r.status === 401 ? 'gate' : r.status === 404 ? 'setup' : r.status === 504 || r.status === 546 ? 'timeout' : 'server';
  });
  if (x?.v !== 1 || x.sum !== ask.sum || !isObj(x.left) || (run && !isObj(x.reply))) throw new AiError('shape');
  return x;
}

// ── 요청 만들기. opts { action, ids, part?, note?, style? }: 한 항목(part가 있으면 한 문장)만 다시 요청할 때. 저장된 작성 방향은 바꾸지 않는다
// 한 문장만 보낼 때는 그 문장만 든 사본을 만든다: 항목의 나머지 글과 분량 제한은 보내지 않는다
export const scoped = (app, o = {}) => (o.part ? { ...app, items: app.items.map((it) => (o.ids.includes(it.id) ? { ...it, text: '', limit: null, min: null, pages: null, kind: 'write', draft: { ...it.draft, parts: (it.draft?.parts ?? []).filter((p) => p.id === o.part) } } : it)), assist: { ...app.assist, dir: { ...app.assist.dir, scope: o.action, picks: o.ids, style: o.style ?? [], note: o.note ?? '' } } } : o.action ? { ...app, assist: { ...app.assist, dir: { ...app.assist.dir, scope: o.action, picks: o.ids ?? [] } } } : app);
export const toWrite = (app) => targets(app).filter((it) => !isBasicInfo(it)); // 기업명 같은 기본정보는 프로필에서 옮긴다
const TYPE = { notice: 'notice', profile: 'profile', extra: 'fact', answer: 'answer', mine: 'mine', typed: 'typed', file: 'form', draft: 'draft' };
export function buildRequests(app, ctx, newId, sentence = false) { // → [{ req, map: { s1: 자료 }, was: { 항목: 보낼 때의 글 } }]. 항목이 많으면 나눠 보낸다
  const act = app.assist.dir.scope, on = pieces(app, ctx).filter((p) => p.on), has = new Map(on.map((p) => [p.id, p])), base = ACTIONS[act]?.[2];
  let list = toWrite(app);
  if (!list.length) throw new AiError(base ? 'base' : 'none');
  if (act === 'focus' && !has.get('dir:note')) throw new AiError('note');
  const baseOf = (it) => (it.text.trim() ? (has.has(`it:${it.id}`) ? ['text', it.text] : null) : has.has(`dr:${it.id}`) ? ['draft', has.get(`dr:${it.id}`).text] : null);
  if (base) list = list.filter(baseOf);
  if (!list.length) throw new AiError('base');
  // 아직 답하지 않은 질문이라도 같은 항목에 쓰이는 다른 칸을 이미 적었으면 '모름'으로 보내지 않는다(다 쓴 글에 정보 부족이 붙지 않게). 직접 '미정'이라고 한 것과 실적은 그대로 알린다
  const sent = fieldList(app.mode).filter((f) => has.has(`ex:${f.key}`)), told = (x) => !x.st && x.field && x.field.group !== '기업 실적' && x.field.to.every((k) => sent.some((f) => f.to.includes(k)));
  const mine = new Set(list.flatMap((it) => [`it:${it.id}`, `fq:${it.id}`])), out = [];
  for (let i = 0; i < list.length; i += LIMITS.items) {
    const part = list.slice(i, i + LIMITS.items), ids = new Set(part.flatMap((it) => [`it:${it.id}`, `fq:${it.id}`])), map = {};
    const src = on.filter((p) => p.id !== 'dir:note' && p.type !== 'draft' && (!mine.has(p.id) || ids.has(p.id)));
    src.forEach((p, n) => { map[`s${n + 1}`] = p; });
    const req = { v: 1, rules: RULES_V, id: newId('q:'), appId: app.id, mode: app.mode, notice: { title: str(app.notice?.title), agency: str(app.notice?.agency) },
      request: { action: act, style: [...app.assist.dir.style], note: has.get('dir:note')?.text ?? '' },
      items: part.map((it) => { const b = baseOf(it), q = has.has(`fq:${it.id}`); return { id: it.id, title: it.title, ...(sentence ? { sentence: true } : {}), ...(q && it.q ? { q: it.q } : {}), ...(q && it.guide ? { guide: it.guide } : {}), kind: it.kind === 'table' ? 'table' : 'write', need: it.need === true, limit: it.limit ?? null, min: it.min ?? null, by: byOf(it), ...(it.pages?.text ? { pages: it.pages.text } : {}), ...(it.kind === 'table' && it.tb ? { table: { head: it.tb.head, rows: it.tb.rows ?? [] } } : {}), ...(it.crit ? { crit: it.crit } : {}), ...(b && act !== 'all' && act !== 'pick' ? { base: b[1], baseFrom: b[0] } : {}) }; }),
      sources: src.map((p, n) => ({ id: `s${n + 1}`, type: p.type === 'calc' ? 'calc' : isPlan(p.id) ? 'plan' : TYPE[p.type] ?? 'fact', label: p.label, text: p.text })),
      unknown: unknowns(app, ctx).filter((x) => !told(x)).map((x) => x.q) };
    if (JSON.stringify(req).length > LIMITS.input) throw new AiError('big');
    out.push({ req, map, was: Object.fromEntries(part.map((it) => [it.id, it.text])) });
  }
  return out;
}

// ── 받은 글 검사. 모양이 틀리면 통째로 버리고, 요청하지 않은 항목과 확인되지 않는 근거는 그 부분만 버린다
const strs = (v, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 500)).slice(0, n) : []);
// 질문에 답한 글인가. 답했다면 AI가 더 있으면 좋다고 한 정보는 '필수 부족'이 아니라 선택 보완으로 본다
// 일정은 시기가, 돈은 금액이 글에 있어야 하고, 그 밖에는 근거가 있는 두 문장(또는 60자) 이상이어야 한다. 표와 최소 분량에 못 미친 글은 AI의 판단을 그대로 둔다
export function answered(it, parts) {
  const l = parts.filter((p) => usable(p) && !p.idea && p.basis.length), text = l.map((p) => p.text).join(' '), t = str(it.title);
  if (!l.length || it.kind === 'table' || (it.min && measure(it, parts.filter(usable).map((p) => p.text).join('\n')).n < it.min)) return false;
  if (/지원금|사업비|예산|자부담|부담금/.test(t)) return /\d[\d,.]*\s*(?:억|천|백|만)?\s*원/.test(text);
  if (/일정|기간|시기/.test(t)) return /\d{1,2}\s*월|\d{4}\s*년|\d\s*(?:분기|개월|주차|주)|상반기|하반기/.test(text);
  return text.length >= 60 || (text.match(/[.?!](?:\s|$)/g) ?? []).length >= 2;
}
export function readReply(raw, { req, map }, newId, known = () => false) {
  if (!isObj(raw) || raw.v !== 1 || raw.id !== req.id || raw.appId !== req.appId || !Array.isArray(raw.items)) throw new AiError('shape');
  const calcs = calcFor(req), want = new Map(req.items.map((it) => [it.id, it])), items = [], odd = [], seen = new Set();
  for (const x of raw.items) {
    const id = isObj(x) ? str(x.id) : '';
    if (!want.has(id)) { odd.push(known(id) ? '요청하지 않은 항목의 글이 와서 버렸습니다.' : '이 지원서에 없는 항목의 글이 와서 버렸습니다.'); continue; }
    if (seen.has(id)) { odd.push(`'${want.get(id).title}'의 글이 두 번 와서 첫 번째만 썼습니다.`); continue; }
    if (!Array.isArray(x.parts)) { odd.push(`'${want.get(id).title}'의 글을 알아볼 수 없어 버렸습니다.`); continue; }
    seen.add(id);
    const parts = [];
    for (const p of x.parts.slice(0, LIMITS.parts)) {
      const text = isObj(p) ? str(p.text).trim() : '';
      if (!text || text.length > LIMITS.text) { if (text) odd.push(`'${want.get(id).title}'에 지나치게 긴 문단이 있어 버렸습니다.`); continue; }
      const given = Array.isArray(p.basis) ? p.basis : [], basis = [], idea = p.kind === 'idea'; let bad = 0;
      for (const b of given) {
        const s = isObj(b) && Object.hasOwn(map, str(b.src)) ? map[b.src] : null, quote = flat(b?.quote);
        if (!s || !quote || !flat(s.text).includes(quote)) { bad++; continue; } // 없는 번호이거나, 자료에 없는 문장
        if (!basis.some((y) => y.ref === s.id && y.quote === quote)) basis.push({ ref: s.id, id: b.src, type: s.type, label: s.label, quote, ...(s.where ? { where: s.where } : {}), ...(s.url ? { url: s.url } : {}), ...(s.at ? { at: s.at } : {}) });
      }
      const note = [bad ? `AI가 댄 근거 ${bad}개를 보낸 자료에서 찾지 못해 지웠습니다.` : '', idea ? 'AI가 제안한 내용입니다. 사실인지, 실제로 할 일인지 확인해 주세요.' : '', p.check === true || str(p.note).trim() ? str(p.note).trim().slice(0, 300) || 'AI가 확인이 필요하다고 표시했습니다.' : ''].filter(Boolean).join(' ');
      parts.push({ id: newId('p:'), kind: note ? 'check' : 'ai', text, ...(note ? { note } : {}), ...(idea ? { idea: true } : {}), basis });
    }
    const it = want.get(id), full = answered(it, parts), lack = strs(x.missing, 10), tips = strs(x.tips, 5);
    if (full) tips.unshift(...lack); else for (const t of lack) parts.push({ id: newId('p:'), kind: 'missing', text: t, basis: [] });
    if (!it.sentence && ['all', 'pick', 'improve', 'longer'].includes(req.request?.action)) { const text = parts.map((p) => p.text).join(' '), c = (calcs[id] ?? []).filter((s) => /%|배/.test(s.text)).map((s) => s.text.match(/=\s*(?:약\s*)?([\d.]+(?:%|배))|비율은\s*(?:약\s*)?([\d.]+%)|([\d.]+배)/)).map((m) => m && (m[1] ?? m[2] ?? m[3])).filter(Boolean); if (c.length && parts.length && !c.some((v) => text.includes(v))) tips.push(`입력값으로 계산한 값(${c[0]})이 이 글에 쓰이지 않았습니다. 필요하면 [AI 재작성]을 누르거나 직접 넣어 주세요.`); }
    if (!parts.length) parts.push({ id: newId('p:'), kind: 'missing', text: 'AI가 쓸 수 있는 정보가 모자라 비워 두었습니다. 추가 정보를 적은 뒤 다시 요청해 주세요.', basis: [] });
    items.push({ id, parts, tips: [...new Set(tips)].slice(0, 8) });
  }
  for (const it of req.items) if (!seen.has(it.id)) odd.push(`'${it.title}'의 글이 오지 않았습니다.`);
  const qs = (Array.isArray(raw.questions) ? raw.questions : []).filter((q) => isObj(q) && str(q.q).trim() && want.has(q.itemId)).map((q) => ({ q: q.q.trim().slice(0, 300), eg: str(q.eg).slice(0, 300), from: want.get(q.itemId).title }));
  return { items, questions: qs, warnings: strs(raw.warnings, 10), odd: [...new Set(odd)] };
}
// 두 문장이 얼마나 비슷한가(글자 두 개씩 견줌). 다른 항목에 같은 말을 되풀이하는지 본다
const grams = (t) => { const s = t.replace(/[\s.,·]/g, ''); return new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))); };
export function alike(a, b) { const x = grams(a), y = grams(b); if (x.size < 12 || y.size < 12) return 0; let n = 0; for (const g of x) if (y.has(g)) n++; return 2 * n / (x.size + y.size); }
const lines = (t) => str(t).split(/(?<=[.?!])\s+|\n/).map((x) => x.trim()).filter((x) => x.length >= 15);
// 받은 초안이 쓸모 있는 글인지 글자로 살펴본다: 자료를 그대로 옮긴 문장, 뜻 없는 다짐, 너무 짧은 답. 뜻까지 평가하지는 못하므로 안내만 한다
const HOLLOW = /최선을\s?다|열심히|좋은\s?기회|훌륭한\s?인재|이바지|기여하겠습니다|큰\s?도움이\s?될\s?것|적극\s?활용하|경쟁력을\s?(?:강화|높)|시너지|극대화|만전을\s?기/;
export function useful(it, parts, action = 'all') {
  const l = parts.filter((p) => usable(p) && !p.mine), out = [], copy = l.filter((p) => p.basis?.length === 1 && alike(p.text, p.basis[0].quote) >= 0.88), empty = l.filter((p) => HOLLOW.test(p.text) && !p.basis?.some((b) => HOLLOW.test(b.quote))), text = l.map((p) => p.text).join(' ');
  if (['all', 'pick', 'improve', 'longer'].includes(action) && copy.length && copy.length * 2 >= l.length) out.push(`적어 주신 문장을 거의 그대로 옮긴 문장이 ${copy.length}개입니다. 왜 필요한지, 공고와 어떻게 이어지는지를 추가 정보에 적으면 더 설득력 있게 쓸 수 있습니다.`);
  if (empty.length) out.push(`내용 없이 다짐만 하는 표현이 있습니다: '${empty[0].text.match(HOLLOW)[0]}'. 실제로 할 일이나 확인한 사실로 바꿔 주세요.`);
  if (['all', 'pick', 'longer'].includes(action) && it.kind !== 'table' && it.limit >= 200 && text && text.length < it.limit * 0.25 && !parts.some((p) => p.kind === 'missing')) out.push(`답이 제한(${it.limit.toLocaleString()}자)에 비해 많이 짧습니다. 이 항목과 관련된 사실을 추가 정보에 더 적은 뒤 다시 요청해 보세요.`);
  return out;
}
export const draftText = (d) => (d?.parts ?? []).filter(usable).map((p) => p.text.trim()).join('\n');

// 한 문장만 바꾸기: 다른 문장은 그대로 두고, 바꾸기 전 문장은 draft.cut에 남긴다 → { n, warnings[], ids[] }
export function acceptPart(app, { req }, got, { now, part }) {
  const it = app.items.find((x) => x.id === req.items[0].id), d = it && draftOf(it), i = d ? d.parts.findIndex((p) => p.id === part) : -1, add = (got.items[0]?.parts ?? []).filter(usable);
  const lack = (got.items[0]?.parts ?? []).filter((p) => !usable(p)).map((p) => p.text), say = [...got.warnings, ...got.odd, ...(got.items[0]?.tips ?? []), ...lack];
  if (i < 0 || d.parts[i].text.trim() !== req.items[0].base) return { n: 0, ids: [], warnings: ['요청한 뒤 그 문장이 바뀌거나 없어져, 받은 글을 쓰지 않았습니다.', ...say] };
  if (!add.length) return { n: 0, ids: [], warnings: ['다시 쓴 문장을 받지 못해 그대로 두었습니다.', ...say] };
  const { want, ...was } = d.parts[i];
  d.cut = [{ ...was, cutAt: now, why: '다시 쓰기 전', no: i }, ...cutsOf(d)].slice(0, 30); d.parts.splice(i, 1, ...add);
  return { n: 1, ids: add.map((p) => p.id), warnings: say };
}

// 초안으로 넣기. 본문은 그대로 두고, 앞선 초안은 olds에 남긴다. → { n, warnings[], lack[] }
export function acceptReply(app, { req, was }, got, { newId, now, by = 'ai', ctx = {} }) {
  let n = 0; const gone = [];
  for (const x of got.items) {
    const it = app.items.find((y) => y.id === x.id), t = req.items.find((y) => y.id === x.id);
    if (!it) { gone.push(t.title); continue; } // 요청한 뒤 지운 항목
    const warn = [], text = draftText(x), m = measure(it, text), name = m.unit;
    if (m.over) warn.push(`초안이 제한보다 ${m.over.toLocaleString()}${name} 깁니다. 자르지 않고 그대로 두었습니다. 필요한 문장만 고르거나 분량 줄이기를 요청해 주세요.`);
    if (it.min && text && m.n < it.min) warn.push(`초안이 최소 분량보다 ${(it.min - m.n).toLocaleString()}${name} 짧습니다.`);
    if (m.by === 'byte' && it.limit) warn.push('바이트는 한글을 2바이트로 센 참고값입니다. 제출 사이트에서 다시 확인해 주세요.');
    if (it.pages?.text) warn.push(`쪽수 제한(${it.pages.text})은 글꼴과 여백에 따라 달라 이 앱에서 확인할 수 없습니다.`);
    if (it.kind === 'table' && it.tb?.head?.length && text) { const rows = text.split('\n').filter((r) => r.trim()), bad = rows.filter((r) => r.split('|').length !== it.tb.head.length).length; if (bad) warn.push(`표의 칸 수가 맞지 않는 줄이 ${bad}개 있습니다. 양식의 칸은 ${it.tb.head.length}개입니다.`); }
    if (it.text !== was[it.id]) warn.push('요청한 뒤 이 항목의 글을 고쳤습니다. 초안은 고치기 전 글을 보고 쓴 것입니다.');
    if (it.need && !text) warn.push('꼭 써야 하는 항목인데 초안이 비어 있습니다.');
    warn.push(...useful(it, x.parts, req.request.action));
    keepDraft(it);
    it.draft = { id: newId('d:'), by, at: now, action: req.request.action, parts: x.parts, ...(warn.length ? { warn } : {}), ...(x.tips.length ? { tips: x.tips } : {}) };
    n++;
  }
  const mine = new Set(got.items.map((x) => x.id)); // 다른 항목과 거의 같은 문장
  for (const it of app.items.filter((y) => mine.has(y.id) && draftOf(y))) {
    const same = app.items.find((o) => o !== it && lines(draftOf(o) ? draftText(draftOf(o)) : o.text).some((a) => lines(draftText(it.draft)).some((b) => alike(a, b) >= 0.8)));
    if (same) it.draft.warn = [...(it.draft.warn ?? []), `'${same.title}' 항목과 거의 같은 문장이 있습니다. 한쪽을 다르게 써 주세요.`];
  }
  addQuestions(app, got.questions, ctx);
  return { n, warnings: [...got.warnings, ...got.odd, ...(gone.length ? [`요청한 뒤 지운 항목 ${gone.length}개의 글은 버렸습니다.`] : [])] };
}
