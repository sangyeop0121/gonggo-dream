// 계정에 저장하는 규칙(화면·서버와 떨어진 계산만). 무엇을 올리고 무엇을 이 기기에만 두는지, 두 기기의 내용이 다를 때 어떻게 할지 정한다.
// 서버와 주고받는 일은 sync.js, 화면은 sync-view.js가 맡는다. 시험: node scripts/check-sync.mjs
//
// 자료 하나(item)마다 이름표(key)가 있다: 'profile:번호' | 'app:번호' | 'scrap:공고번호|프로필번호'
//   올리는 것: 기업 프로필, 실제 공고 스크랩, 기업 지원서(작성 상태 포함)
//   이 기기에만 두는 것(held): 청년 자료, 샘플·가상 회사·예시 공고, 장애·소득 줄이나 주민등록번호가 있는 지원서
//   빼고 올리는 것: 장애인 기업 여부, 여성 대표 여부, 불러온 파일의 이름, 장애·소득 줄이 든 '이전 내용'
//   바꿔서 올리는 것: 지원서의 질문·이름표에 장애인 기업·여성 대표 입력값이 드러나는 문장 → 공고의 조건만 말하는 문장(cleanApp)
//   점검표·알림·모의 심사 결과는 이 파일이 다루지 않는다(올라가지 않는다)
// 청년 자료를 나중에 올리려면 UP_MODES에 '청년'을 더하고, 소득·주거 칸을 빼는 규칙(PRIVATE)을 시험으로 확인한 뒤, 개인정보 안내도 고친다
import { isApp } from './apps.js';
import { noticeOnly } from './judge.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const copyOf = (v) => JSON.parse(JSON.stringify(v));
export const UP_MODES = ['기업'];
export const PRIVATE = ['disabledOwned', 'ceoWoman', 'income', 'median', 'members', 'home', 'homeEtc', 'house', 'indep']; // 프로필에서 늘 빼는 칸
export const MAX_BODY = 1900000; // 서버의 한도(2,000,000바이트)보다 조금 작게
export const FILE_NAME = '파일 이름은 처음 불러온 기기에만 있음';

// ── 글의 지문. 항목의 순서가 달라도 내용이 같으면 같다(서버가 순서를 바꿔 돌려준다)
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export function finger(v) {
  const s = JSON.stringify(sorted(v)) ?? ''; let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); a ^= a >>> 13; b ^= b >>> 16; }
  return `${s.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
// 서버가 받지 못하는 글자(빈 글자, 반쪽 글자)를 정리한다
const clean = (v) => (typeof v === 'string' ? v.replace(/\u0000/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�')
  : Array.isArray(v) ? v.map(clean) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);

// ── 민감한 줄 찾기. 앱이 프로필에서 넣은 줄과, 같은 뜻이 분명한 줄만 찾는다. 돌려 말한 글까지 찾지는 못한다
const SENS = /^.*장애인\s?(?:기업|등록).*$|^\s*(?:(?:개인|가구|월|연)\s?)?소득(?:\s?(?:구간|금액|수준))?\s*(?:\([^)]*\))?\s*[:：].*$|^\s*(?:기준\s?)?중위소득.*[:：].*$|^\s*(?:가구원 수|주거 형태|무주택 여부|독립 거주 여부)[^:：\n]*[:：].*$/m;
const RRN = /(?<!\d)\d{6}\s?-?\s?[1-8]\d{6}(?!\d)/;
export const hitOf = (text) => { const t = String(text ?? ''); if (RRN.test(t)) return { why: 'rrn', line: '' }; const m = SENS.exec(t); return m ? { why: 'sens', line: m[0].trim().slice(0, 60) } : null; };
// 공고·양식에서 온 글은 내 정보가 아니므로 보지 않는다. 모르는 칸은 일단 본다
const NOT_MINE = new Set(['notice', 'noticeKey', 'form', 'chg', 'guide', 'crit', 'q', 'eg', 'tb', 'from', 'cond', 'near', 'pages', 'group', 'need', 'warn', 'tips', 'id', 'key', 'pk', 'at', 'rev', 'label', 'why']);
// 앱이 만든 '공고의 조건' 문장은 공고 이야기라 내 정보로 보지 않는다
const NOTICE_SAY = /(?:장애인 기업|여성 대표) 조건이 있어요\. 원문에서 확인하세요\.|(?:공고|기업마당)[^.\n]*다(?:\([^)\n]*\))?\. 원문에서 확인하세요\./g;
function look(v, place, isItem = false) {
  if (typeof v === 'string') { const h = hitOf(v.replace(NOTICE_SAY, '')); return h && { ...h, where: place }; }
  if (Array.isArray(v)) { for (const x of v) { const h = look(x, place); if (h) return h; } return null; }
  if (!isObj(v)) return null;
  for (const [k, x] of Object.entries(v)) {
    if (NOT_MINE.has(k) || (isItem && k === 'title') || (k === 'note' && 'basis' in v)) continue; // 항목 제목은 공고의 질문이다
    const list = k === 'basis' ? arr(x).filter((b) => !['notice', 'file', 'typed'].includes(b?.type)) : x;
    const at = { draft: 'AI 초안', extra: '추가 정보', qa: '질문에 대한 답변', dir: '작성 방향' }[k];
    const h = look(list, at ? (place ? `${place}의 ${at}` : at) : place);
    if (h) return h;
  }
  return null;
}
// 지원서 제목은 공고 제목으로 시작한다. 공고 제목(길면 '…'으로 줄인 것)에 적힌 말은 내 정보가 아니므로 떼고, 내가 덧붙인 말만 본다
function ownTitle(title, notice) {
  const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim(), t = flat(title), n = flat(notice?.title), cut = t.split('…')[0].trim();
  if (!n) return t;
  if (t.includes(n)) return t.replace(n, ' ');
  return t.includes('…') && cut.length >= 20 && n.startsWith(cut) ? t.slice(t.indexOf('…') + 1) : t;
}
export function sensitiveIn(app) {
  const items = (list, tail = '') => { for (const it of arr(list)) { const h = look(it, `${it?.title || '제목 없음'}${tail}`, true); if (h) return h; } return null; };
  const { items: list, before, title, copiedFrom, ...rest } = app; // copiedFrom: 원본 지원서의 제목. 민감하면 trimApp이 비운다
  return look(ownTitle(title, app.notice), '지원서 제목') ?? items(list) ?? items(before?.items, ' (양식을 바꾸기 전 내용)') ?? look(rest, '작성 자료');
}

// ── 이 기기의 자료 → 올릴 것과 이 기기에만 둘 것
const sampleOf = (d) => new Set(arr(d.profiles).filter((p) => isObj(p) && (p.sample === true || (d.sample === true && p.mode === '기업'))).map((p) => p.id));
const realNotice = (k) => /^bizinfo:[A-Za-z0-9_-]{1,60}$/.test(k ?? '');
const modeOfKey = (k) => (/^youth/.test(k ?? '') ? '청년' : '기업');
const keepSafe = (list) => arr(list).filter((x) => !look(x, ''));
const bare = (files, name) => (Array.isArray(files) ? files.map((f) => (isObj(f) ? { ...f, name: name(f) } : f)) : files);
const trimItem = (it) => { if (!isObj(it)) return it; const o = { ...it }; for (const k of ['past', 'olds']) if (Array.isArray(o[k])) { o[k] = keepSafe(o[k]); if (!o[k].length) delete o[k]; } return o; };
function trimApp(a) {
  const o = clean(copyOf(a));
  o.items = o.items.map(trimItem);
  if (isObj(o.before) && Array.isArray(o.before.items)) o.before.items = o.before.items.map(trimItem);
  for (const f of [o.form, o.before?.form]) if (isObj(f) && f.files) f.files = bare(f.files, () => FILE_NAME);
  if (isObj(o.copiedFrom) && look(ownTitle(o.copiedFrom.title, o.notice), '')) o.copiedFrom.title = '';
  return o;
}
// ── 지원서 속의 '앱이 만든 말'(질문·이름표·안내)에서 장애인 기업·여성 대표 입력값을 뺀다. 내가 쓴 글과 답은 건드리지 않는다
// 질문 번호는 문장으로 만든 것이라 번호에도 값의 흔적이 남는다. 문장을 바꾼 질문은 번호도 새로 붙이고, 그 번호를 가리키는 곳도 함께 고친다
const SAY_KEYS = new Set(['q', 'label', 'eg', 'from', 'why', 'warn', 'tips']);
const sayClean = (v) => (typeof v === 'string' ? noticeOnly(v) : Array.isArray(v) ? v.map(sayClean) : walkClean(v));
const isSay = (v, k) => (k === 'note' ? 'basis' in v : SAY_KEYS.has(k) || (k === 'text' && v.kind === 'missing')); // 근거(basis)가 없는 note는 내가 적은 요청이다
const walkClean = (v) => (Array.isArray(v) ? v.map(walkClean) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, isSay(v, k) ? sayClean(x) : walkClean(x)])) : v);
export const condId = (say) => `cond:${finger(`why${say}`)}`;
export function cleanApp(a) {
  const o = walkClean(a), qa = isObj(a?.assist?.qa) ? a.assist.qa : {}, taken = new Set(Object.keys(qa)), moved = [];
  for (const [id, x] of Object.entries(qa)) {
    const q = typeof x?.q === 'string' && id.startsWith('cond:') ? noticeOnly(x.q) : null;
    if (q === null || q === x.q) continue;
    let to = condId(q.match(/^앱이 확인하지 못한 조건이 있습니다\. "([\s\S]*)" 여기에 해당하나요\?$/)?.[1] ?? q);
    while (taken.has(to)) to += '+'; // 같은 질문의 다른 답이 이미 있으면 둘 다 남긴다
    taken.add(to); moved.push([id, to]);
  }
  if (!moved.length) return o;
  let s = JSON.stringify(o); for (const [id, to] of moved) for (const p of ['', 'qa:']) s = s.replaceAll(JSON.stringify(p + id), JSON.stringify(p + to));
  return JSON.parse(s);
}
function trimProfile(p) {
  const o = clean(copyOf(p));
  for (const k of PRIVATE) delete o.info[k];
  if (Array.isArray(o.info.keywords)) o.info.keywords = o.info.keywords.filter((w) => !hitOf(w));
  if (isObj(o.detail)) o.detail = Object.fromEntries(Object.entries(o.detail).filter(([, v]) => !look(v, '')));
  return o;
}
const hashOf = (kind, body) => finger(kind === 'scrap' ? body.save : kind === 'app' ? { ...body, rev: 0, updatedAt: 0 } : body); // 저장할 때마다 바뀌는 표는 견주지 않는다
export const kindOf = (key) => key.slice(0, key.indexOf(':'));
export const idOf = (key) => key.slice(key.indexOf(':') + 1);
export const rawHash = (key, body) => (body ? hashOf(kindOf(key), body) : null); // 계정에 있는 글자 그대로의 지문
export const hashBody = (key, body) => rawHash(key, body && kindOf(key) === 'app' ? cleanApp(body) : body); // 값을 뺀 뒤의 지문. 올릴 것(collect)과 견줄 때 쓴다
const scrapKey = (k, pid) => `scrap:${k}|${pid ?? ''}`;

/** → { up: Map(key → { hash, raw(값을 빼기 전의 지문. 예전 버전이 적어 둔 base와 견줄 때만), body }), held: Map(key → { why, where?, line? }) } */
export function collect(d) {
  const up = new Map(), held = new Map(), sample = sampleOf(d);
  const add = (key, body, raw = body) => { const kind = kindOf(key); if (new TextEncoder().encode(JSON.stringify(body)).length > MAX_BODY) held.set(key, { why: 'big' }); else { const hash = hashOf(kind, body); up.set(key, { hash, raw: raw === body ? hash : hashOf(kind, raw), body }); } };
  for (const p of arr(d.profiles)) {
    if (!isObj(p) || typeof p.id !== 'string' || !p.id || !isObj(p.info)) continue;
    const key = `profile:${p.id}`;
    if (sample.has(p.id)) held.set(key, { why: 'sample' });
    else if (!UP_MODES.includes(p.mode)) held.set(key, { why: 'youth' });
    else { const body = trimProfile(p), h = hitOf(JSON.stringify([body.info, body.nameNo])) ?? look(body.info, '프로필'); if (h) held.set(key, { where: '프로필', ...h }); else add(key, body); }
  }
  for (const a of arr(d.apps)) {
    if (!isApp(a)) continue;
    const key = `app:${a.id}`;
    if (!UP_MODES.includes(a.mode)) held.set(key, { why: 'youth' });
    else if (a.demoId || sample.has(a.profileId) || !realNotice(a.noticeKey)) held.set(key, { why: 'sample' });
    else { const full = trimApp(a), body = cleanApp(full), h = sensitiveIn(body); if (h) held.set(key, h); else add(key, body, full); }
  }
  for (const x of arr(d.scraps)) {
    if (!isObj(x) || typeof x.noticeKey !== 'string' || !Array.isArray(x.saves)) continue;
    for (const s of x.saves) {
      if (!isObj(s)) continue;
      const key = scrapKey(x.noticeKey, s.profileId ?? (s.demoId ? `demo:${s.demoId}` : null));
      if (!UP_MODES.includes(modeOfKey(x.noticeKey))) held.set(key, { why: 'youth' });
      else if (s.demoId || sample.has(s.profileId) || !realNotice(x.noticeKey)) held.set(key, { why: 'sample' });
      else add(key, clean(copyOf({ noticeKey: x.noticeKey, save: s, ...(isObj(x.notice) ? { notice: x.notice } : {}) })));
    }
  }
  return { up, held };
}

// ── 서버에서 온 내용이 쓸 수 있는 모양인지
export function okBody(key, b) {
  const id = idOf(key);
  if (!isObj(b)) return false;
  if (kindOf(key) === 'profile') return b.id === id && UP_MODES.includes(b.mode) && isObj(b.info);
  if (kindOf(key) === 'app') return b.id === id && isApp(b);
  return kindOf(key) === 'scrap' && isObj(b.save) && scrapKey(b.noticeKey, b.save.profileId) === key;
}
// ── 이 기기의 저장본(d)에 넣기·빼기. 이 기기에만 있는 민감한 정보와 파일 이름은 그대로 둔다
export function putBody(d, key, body) {
  const b = kindOf(key) === 'app' ? cleanApp(copyOf(body)) : copyOf(body), id = idOf(key);
  if (kindOf(key) === 'scrap') {
    let x = arr(d.scraps).find((v) => v?.noticeKey === b.noticeKey && Array.isArray(v.saves));
    if (!x) { x = { noticeKey: b.noticeKey, saves: [], ...(b.notice ? { notice: b.notice } : {}) }; d.scraps.push(x); } else if (b.notice) x.notice ??= b.notice;
    const i = x.saves.findIndex((s) => scrapKey(b.noticeKey, s?.profileId) === key && !s?.demoId);
    if (i < 0) x.saves.push(b.save); else x.saves[i] = b.save;
    return;
  }
  const box = kindOf(key) === 'app' ? 'apps' : 'profiles'; if (!Array.isArray(d[box])) d[box] = [];
  const i = d[box].findIndex((x) => x?.id === id), was = i < 0 ? null : d[box][i];
  if (box === 'profiles') {
    // 여부를 모르는 기기에서는 '아니오'가 아니라 null(모름)로 둔다. 판정은 '확인 필요'가 된다
    b.info.disabledOwned = typeof was?.info?.disabledOwned === 'boolean' ? was.info.disabledOwned : null;
    // 여성 대표 여부는 칸이 없으면 '미입력'이다. 이 기기에 적어 둔 값만 지키고, 서버에서 온 값은 쓰지 않는다
    delete b.info.ceoWoman; if (typeof was?.info?.ceoWoman === 'boolean') b.info.ceoWoman = was.info.ceoWoman;
    const words = arr(was?.info?.keywords).filter((w) => hitOf(w)); if (words.length) b.info.keywords = [...arr(b.info.keywords), ...words];
    const mine = Object.entries(isObj(was?.detail) ? was.detail : {}).filter(([, v]) => look(v, '')); if (mine.length) b.detail = { ...b.detail, ...Object.fromEntries(mine) };
  } else if (was) {
    if (b.copiedFrom?.title === '' && was.copiedFrom?.id === b.copiedFrom.id) b.copiedFrom.title = was.copiedFrom.title;
    const files = [...arr(was.form?.files), ...arr(was.before?.form?.files)].filter((f) => f?.name && f.name !== FILE_NAME);
    for (const f of [b.form, b.before?.form]) if (isObj(f) && f.files) f.files = bare(f.files, (x) => files.find((y) => y.hash && y.hash === x.hash)?.name ?? x.name);
    for (const it of b.items) { const old = arr(was.items).find((x) => x.id === it.id); for (const k of ['past', 'olds']) { const mine = arr(old?.[k]).filter((x) => look(x, '')); if (mine.length) it[k] = [...arr(it[k]), ...mine]; } }
  }
  if (i < 0) d[box].push(b); else d[box][i] = b;
}
export function dropKey(d, key) {
  const id = idOf(key);
  if (kindOf(key) === 'scrap') {
    for (const x of arr(d.scraps)) if (Array.isArray(x?.saves)) x.saves = x.saves.filter((s) => s?.demoId || scrapKey(x.noticeKey, s?.profileId) !== key);
    d.scraps = arr(d.scraps).filter((x) => !(Array.isArray(x?.saves) && !x.saves.length)); return;
  }
  const box = kindOf(key) === 'app' ? 'apps' : 'profiles';
  d[box] = arr(d[box]).filter((x) => x?.id !== id);
  if (box === 'apps' && Array.isArray(d.reviews)) d.reviews = d.reviews.filter((r) => r?.appId !== id);
}

// ── 할 일 정하기
// up·held: 이 기기의 지금 내용(collect). base: 마지막으로 서버와 같았던 때 { key: { ver, hash, gone? } }. rows: 서버의 지금 목록 { key: { ver, deleted, at, body? } }
// → { need[](내용을 받아 와야 함), push[{ key, ver|null, body|null }], pull[{ key, was, body|null, ver }], clash{ key: { ver, body, at, gone? } }, base{ 고칠 것 } }
//   서버의 저장 번호(ver)가 내가 아는 번호와 다르면 절대로 덮어쓰지 않는다
//   base의 hash는 서버에 있는 글자 그대로의 지문이다. 예전에 값이 든 채 올라간 지원서는 올릴 것과 지문이 달라, 값을 뺀 내용으로 다시 저장된다
export function plan({ up, held, base, rows }) {
  const out = { need: [], push: [], pull: [], clash: {}, base: {}, forget: [] };
  for (const key of new Set([...up.keys(), ...Object.keys(base), ...Object.keys(rows)])) {
    if (held.has(key)) continue; // 이 기기에만 두는 동안에는 서버의 것도 건드리지 않는다
    const l = up.get(key), b = base[key], r = rows[key], scrap = kindOf(key) === 'scrap', still = !!l && !!b && (l.hash === b.hash || l.raw === b.hash); // still: 여기서는 고치지 않음
    if (!r) { if (l) out.push.push({ key, ver: null, body: l.body, hash: l.hash }); else if (b) out.forget.push(key); continue; }
    if (b && b.ver === r.ver) {
      if (l && l.hash !== b.hash) out.push.push({ key, ver: r.ver, body: l.body, hash: l.hash });
      else if (!l && !b.gone) out.push.push({ key, ver: r.ver, body: null, hash: null });
      continue;
    }
    if (r.deleted) {
      if (!l) out.base[key] = { ver: r.ver, gone: true };
      else if (scrap ? !(Date.parse(l.body.save.savedAt) > Date.parse(r.at)) : b && !b.gone && still) out.pull.push({ key, was: l.hash, body: null, ver: r.ver });
      else if (scrap) out.push.push({ key, ver: r.ver, body: l.body, hash: l.hash }); // 지운 뒤에 다시 스크랩함
      else out.clash[key] = { ver: r.ver, body: null, at: r.at };
      continue;
    }
    if (r.body === undefined) { out.need.push(key); continue; }
    const rh = hashBody(key, r.body);
    if (l && l.hash === rh) out.base[key] = { ver: r.ver, hash: rawHash(key, r.body) };
    else if (!l && b && !b.gone) { if (scrap) out.push.push({ key, ver: r.ver, body: null, hash: null }); else out.clash[key] = { ver: r.ver, body: r.body, at: r.at, gone: true }; }
    else if (!l || scrap || still) out.pull.push({ key, was: l?.hash ?? null, body: r.body, ver: r.ver });
    else out.clash[key] = { ver: r.ver, body: r.body, at: r.at };
  }
  return out;
}
/** 아직 계정에 저장되지 않은 것의 이름표 */
export const waiting = ({ up, held }, base) => [...[...up].filter(([k, x]) => base[k]?.gone || base[k]?.hash !== x.hash).map(([k]) => k), ...Object.keys(base).filter((k) => !base[k].gone && !up.has(k) && !held.has(k))];

// ── 세기와 비회원 자료 옮기기
const NAMES = { profile: '기업 프로필', scrap: '스크랩', app: '지원서' };
export const countKeys = (keys) => { const n = { profile: 0, scrap: 0, app: 0 }; for (const k of keys) n[kindOf(k)]++; return n; };
export const sayCount = (n) => Object.entries(NAMES).filter(([k]) => n[k]).map(([k, t]) => `${t} ${n[k]}개`).join(' · ');
export function countLocal(d) { // 이 기기에만 남는 것
  const { held } = collect(d), of = (why, kind) => [...held].filter(([k, h]) => why.includes(h.why) && (!kind || kindOf(k) === kind)).length;
  const ceo = arr(d.profiles).filter((p) => p?.mode === '기업' && p.sample !== true && d.sample !== true && typeof p.info?.ceoWoman === 'boolean').length;
  return { sens: of(['sens', 'rrn', 'big']), youthProfile: of(['youth'], 'profile'), youthApp: of(['youth'], 'app'), youthScrap: of(['youth'], 'scrap'), sample: of(['sample']), checks: arr(d.checks).filter((x) => x?.done === true).length, reviews: arr(d.reviews).length,
    disabled: arr(d.profiles).filter((p) => p?.mode === '기업' && p.sample !== true && d.sample !== true && typeof p.info?.disabledOwned === 'boolean').length,
    ...(ceo ? { ceoWoman: ceo } : {}) }; // 0이면 칸을 두지 않는다: 예전에 '이미 물어봄'으로 적은 표시(sync.js의 seen)가 달라지지 않게
}
/** 비회원 자료(g)에서 이 기기에만 두는 것을 회원 칸(d)에 옮겨 적는다. 이미 있는 것은 건드리지 않는다 */
export function bringLocal(d, g) {
  const { held } = collect(g);
  for (const box of ['profiles', 'apps']) for (const x of arr(g[box])) if (held.has(`${box === 'apps' ? 'app' : 'profile'}:${x?.id}`) && !arr(d[box]).some((y) => y?.id === x.id)) (d[box] ??= []).push(copyOf(x));
  for (const r of arr(g.reviews)) if (isObj(r) && !arr(d.reviews).some((y) => y?.id === r.id)) (d.reviews ??= []).push(copyOf(r));
  for (const c of arr(g.checks)) if (!arr(d.checks).some((y) => finger(y) === finger(c))) d.checks.push(copyOf(c));
  for (const x of arr(g.scraps)) for (const s of arr(x?.saves)) {
    if (!held.has(scrapKey(x.noticeKey, s?.profileId ?? (s?.demoId ? `demo:${s.demoId}` : null)))) continue;
    let y = d.scraps.find((v) => v?.noticeKey === x.noticeKey); if (!y) { y = { ...copyOf(x), saves: [] }; d.scraps.push(y); }
    if (!y.saves.some((v) => finger(v) === finger(s))) y.saves.push(copyOf(s));
  }
  for (const p of arr(g.profiles)) {
    const q = arr(d.profiles).find((y) => y?.id === p?.id); if (!isObj(q?.info)) continue;
    if (q.info.disabledOwned === null && typeof p.info?.disabledOwned === 'boolean') q.info.disabledOwned = p.info.disabledOwned;
    if (q.info.ceoWoman === undefined && typeof p.info?.ceoWoman === 'boolean') q.info.ceoWoman = p.info.ceoWoman;
  }
}
