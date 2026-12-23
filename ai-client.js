// 지원서 AI 요청 만들기 → 중간 서버에 보내기 → 받은 글 검사 → 초안(draft)에 넣기. 화면은 assist-view.js, 지시문은 ai-rules.js가 맡는다.
// 주소가 없으면(ai-config.js) 보내지 않는다. 본문(items[].text)은 여기서 절대 바꾸지 않는다.
//
// 요청 { v, rules, id, appId, mode, notice{ title, agency }, request{ action, style[], note },
//        items[{ id, title, q?, guide?, kind, need, limit, min, by, pages?, table?{ head, rows }, crit?, base?, baseFrom?('text'|'draft') }],
//        sources[{ id:'s1', type, label, text }], unknown[] }
// 응답 { v, id, appId, items[{ id, parts[{ text, kind:'fact'|'plan'|'idea', basis[{ src, quote }], check?, note? }], missing[], tips[] }], questions[{ q, itemId, eg? }], warnings[] }
import { AI_SERVER } from './ai-config.js';
import { RULES_V, ACTIONS } from './ai-rules.js';
import { isBasicInfo } from './apps.js';
import { pieces, targets, unknowns, measure, byOf, draftOf, usable, keepDraft, isPlan, addQuestions } from './assist.js';

export const LIMITS = { items: 8, input: 60000, reply: 400000, parts: 40, text: 5000 };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), str = (v) => (typeof v === 'string' ? v : ''), flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim();
const SAY = {
  off: 'AI가 아직 연결되지 않아 보내지 않았습니다.', trial: '무료 체험용 AI에는 가상 자료만 보낼 수 있습니다. 실제 지원서는 보내지 않았습니다.', consent: '동의하지 않아 보내지 않았습니다.',
  busy: '이미 초안을 만드는 중입니다. 끝난 뒤 다시 눌러 주세요.', none: '작성할 항목이 없습니다. 4단계에서 항목을 골라 주세요.', base: '이미 쓴 글이 있는 항목이 없습니다. 글을 먼저 쓰거나 다른 작성 방식을 골라 주세요.', note: '강조할 내용을 4단계의 추가 요청사항에 적어 주세요.',
  big: '보낼 내용이 너무 많습니다. 작성할 항목이나 정보를 줄여 주세요.', offline: '인터넷 연결을 확인해 주세요. 보내지 못했습니다.', timeout: '응답이 너무 늦어 멈췄습니다. 잠시 뒤 다시 시도해 주세요.', limit: '오늘 쓸 수 있는 AI 사용량을 모두 썼습니다. 내일 다시 시도하거나 직접 작성해 주세요.',
  auth: 'AI 서버가 요청을 받지 않았습니다. 관리자에게 알려 주세요.', server: 'AI 서버에 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.', shape: 'AI가 알아볼 수 없는 답을 보내 쓰지 않았습니다. 다시 시도해 주세요.', stop: '초안 만들기를 멈췄습니다.', moved: '다른 지원서로 이동해 초안 만들기를 멈췄습니다.',
};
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
  const ctl = new AbortController(), stop = () => ctl.abort(); let late = false;
  const timer = setTimeout(() => { late = true; ctl.abort(); }, s.timeout);
  signal?.addEventListener('abort', stop);
  try {
    if (signal?.aborted) throw new AiError('stop');
    const r = await fetch(s.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req), signal: ctl.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!r.ok) throw new AiError(r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 ? 'auth' : r.status === 408 || r.status === 504 ? 'timeout' : r.status === 413 ? 'big' : 'server');
    const t = await r.text();
    if (t.length > LIMITS.reply) throw new AiError('shape');
    try { return JSON.parse(t); } catch { throw new AiError('shape'); }
  } catch (e) { throw e instanceof AiError ? e : new AiError(late ? 'timeout' : signal?.aborted ? 'stop' : 'offline'); } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

// ── 요청 만들기. opts { action, ids }: 한 항목만 다시 요청할 때. 저장된 작성 방향은 바꾸지 않는다
export const scoped = (app, o = {}) => (o.action ? { ...app, assist: { ...app.assist, dir: { ...app.assist.dir, scope: o.action, picks: o.ids ?? [] } } } : app);
export const toWrite = (app) => targets(app).filter((it) => !isBasicInfo(it)); // 기업명 같은 기본정보는 프로필에서 옮긴다
const TYPE = { notice: 'notice', profile: 'profile', extra: 'fact', answer: 'answer', mine: 'mine', typed: 'typed', file: 'form', draft: 'draft' };
export function buildRequests(app, ctx, newId) { // → [{ req, map: { s1: 자료 }, was: { 항목: 보낼 때의 글 } }]. 항목이 많으면 나눠 보낸다
  const act = app.assist.dir.scope, on = pieces(app, ctx).filter((p) => p.on), has = new Map(on.map((p) => [p.id, p])), base = ACTIONS[act]?.[2];
  let list = toWrite(app);
  if (!list.length) throw new AiError(base ? 'base' : 'none');
  if (act === 'focus' && !has.get('dir:note')) throw new AiError('note');
  const baseOf = (it) => (it.text.trim() ? (has.has(`it:${it.id}`) ? ['text', it.text] : null) : has.has(`dr:${it.id}`) ? ['draft', has.get(`dr:${it.id}`).text] : null);
  if (base) list = list.filter(baseOf);
  if (!list.length) throw new AiError('base');
  const mine = new Set(list.flatMap((it) => [`it:${it.id}`, `fq:${it.id}`])), out = [];
  for (let i = 0; i < list.length; i += LIMITS.items) {
    const part = list.slice(i, i + LIMITS.items), ids = new Set(part.flatMap((it) => [`it:${it.id}`, `fq:${it.id}`])), map = {};
    const src = on.filter((p) => p.id !== 'dir:note' && p.type !== 'draft' && (!mine.has(p.id) || ids.has(p.id)));
    src.forEach((p, n) => { map[`s${n + 1}`] = p; });
    const req = { v: 1, rules: RULES_V, id: newId('q:'), appId: app.id, mode: app.mode, notice: { title: str(app.notice?.title), agency: str(app.notice?.agency) },
      request: { action: act, style: [...app.assist.dir.style], note: has.get('dir:note')?.text ?? '' },
      items: part.map((it) => { const b = baseOf(it), q = has.has(`fq:${it.id}`); return { id: it.id, title: it.title, ...(q && it.q ? { q: it.q } : {}), ...(q && it.guide ? { guide: it.guide } : {}), kind: it.kind === 'table' ? 'table' : 'write', need: it.need === true, limit: it.limit ?? null, min: it.min ?? null, by: byOf(it), ...(it.pages?.text ? { pages: it.pages.text } : {}), ...(it.kind === 'table' && it.tb ? { table: { head: it.tb.head, rows: it.tb.rows ?? [] } } : {}), ...(it.crit ? { crit: it.crit } : {}), ...(b && act !== 'all' && act !== 'pick' ? { base: b[1], baseFrom: b[0] } : {}) }; }),
      sources: src.map((p, n) => ({ id: `s${n + 1}`, type: isPlan(p.id) ? 'plan' : TYPE[p.type] ?? 'fact', label: p.label, text: p.text })),
      unknown: unknowns(app, ctx).map((x) => x.q) };
    if (JSON.stringify(req).length > LIMITS.input) throw new AiError('big');
    out.push({ req, map, was: Object.fromEntries(part.map((it) => [it.id, it.text])) });
  }
  return out;
}

// ── 받은 글 검사. 모양이 틀리면 통째로 버리고, 요청하지 않은 항목과 확인되지 않는 근거는 그 부분만 버린다
const strs = (v, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 500)).slice(0, n) : []);
export function readReply(raw, { req, map }, newId, known = () => false) {
  if (!isObj(raw) || raw.v !== 1 || raw.id !== req.id || raw.appId !== req.appId || !Array.isArray(raw.items)) throw new AiError('shape');
  const want = new Map(req.items.map((it) => [it.id, it])), items = [], odd = [], seen = new Set();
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
    for (const t of strs(x.missing, 10)) parts.push({ id: newId('p:'), kind: 'missing', text: t, basis: [] });
    if (!parts.length) parts.push({ id: newId('p:'), kind: 'missing', text: 'AI가 쓸 수 있는 정보가 모자라 비워 두었습니다. 추가 정보를 적은 뒤 다시 요청해 주세요.', basis: [] });
    items.push({ id, parts, tips: strs(x.tips, 5) });
  }
  for (const it of req.items) if (!seen.has(it.id)) odd.push(`'${it.title}'의 글이 오지 않았습니다.`);
  const qs = (Array.isArray(raw.questions) ? raw.questions : []).filter((q) => isObj(q) && str(q.q).trim() && want.has(q.itemId)).map((q) => ({ q: q.q.trim().slice(0, 300), eg: str(q.eg).slice(0, 300), from: want.get(q.itemId).title }));
  return { items, questions: qs, warnings: strs(raw.warnings, 10), odd: [...new Set(odd)] };
}
// 두 문장이 얼마나 비슷한가(글자 두 개씩 견줌). 다른 항목에 같은 말을 되풀이하는지 본다
const grams = (t) => { const s = t.replace(/[\s.,·]/g, ''); return new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))); };
export function alike(a, b) { const x = grams(a), y = grams(b); if (x.size < 12 || y.size < 12) return 0; let n = 0; for (const g of x) if (y.has(g)) n++; return 2 * n / (x.size + y.size); }
const lines = (t) => str(t).split(/(?<=[.?!])\s+|\n/).map((x) => x.trim()).filter((x) => x.length >= 15);
export const draftText = (d) => (d?.parts ?? []).filter(usable).map((p) => p.text.trim()).join('\n');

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
