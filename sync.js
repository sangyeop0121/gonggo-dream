// 회원 자료를 계정과 맞춘다: 이 브라우저에 먼저 저장 → 계정에 저장 → 서버가 돌려준 내용이 같은지 확인한 뒤에만 '저장됨'.
// 규칙(무엇을 올릴지, 충돌 판단)은 sync-rules.js, 창과 문구는 sync-view.js. 서버의 표는 supabase/member-data.sql.
//
// 회원 자료는 비회원 저장본(gonggo.data.v2)과 다른 칸에 둔다. v2는 읽기만 하고, 로그인한 동안 고치거나 지우지 않는다.
//   gonggo.member.box.회원번호   회원의 저장본(모양은 v2와 같음). safety·undo·unread·notice도 회원마다 따로
//   gonggo.member.sync.회원번호  { base{ 이름표: { ver, hash, gone? } }, clash{}, bad{}, off?, at? }  마지막으로 서버와 같았던 때. 글 내용은 clash에만 있다
//   gonggo.member.sent.회원번호  { items{ 이름표: 지문 }, seen, later? }  비회원 자료 가운데 이미 옮긴 것(내용 없음). 두 벌로 올라가지 않게 한다
import { MEMBER as M } from './account-config.js';
import { collect, plan, waiting, putBody, dropKey, okBody, hashBody, rawHash, finger, kindOf, idOf, countKeys, sayCount, countLocal, bringLocal } from './sync-rules.js';
import { makeSyncView } from './sync-view.js';

const HEAD = 'gonggo.member.', TABLE = 'member_items', PAGE = 500, WAITS = [4000, 15000, 30000, 60000, 120000], EVERY = 60000;
export const boxNames = (uid) => ({ data: `${HEAD}box.${uid}`, safety: `${HEAD}safety.${uid}`, before: `${HEAD}undo.${uid}`, unread: `${HEAD}unread.${uid}`, notice: `${HEAD}notice.${uid}`, user: `${HEAD}none`, company: `${HEAD}none`, my: `${HEAD}none` }); // 옛 형식은 비회원 자료에만 있다
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { const t = JSON.stringify(v); localStorage.setItem(k, t); return localStorage.getItem(k) === t; } catch { return false; } };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const later = (ms) => new Promise((ok) => setTimeout(ok, ms));
// 지금 공개된 안내(2026-12-24)에는 '서버에 저장하지 않는다'고 적혀 있다. 판의 날짜를 바꾸기 전에는 내 컴퓨터에서만 켜진다
export const syncReady = () => M.docVersion > '2026-12-24' || ['127.0.0.1', 'localhost'].includes(location.hostname);

/** H: index.html이 넘기는 것 { LS, doc, readDoc, saveUser, saveEd, edOpen, emptyDoc, useBox, refresh, paintSaved, toast, leave, newId, esc, stamp, clip } */
export function makeSync(H) {
  const GUEST = { ...H.LS };
  // st: guest(비회원) | later(로그인했지만 계정에 저장하지 않음) | on(맞추는 중) | off(이 기기만 따로 씀)
  const Y = { st: 'guest', uid: null, conn: null, run: 0, busy: false, again: false, fails: 0, timer: null, ok: false, only: false, asking: false, done: null, trouble: '' };
  const metaKey = (id = Y.uid) => `${HEAD}sync.${id}`, sentKey = (id = Y.uid) => `${HEAD}sent.${id}`;
  const meta = () => { const m = read(metaKey()); return { base: {}, clash: {}, bad: {}, ...(isObj(m) ? m : {}) }; };
  const inBox = () => Y.st === 'on' || Y.st === 'off';
  const memo = new WeakMap(), pack = (d) => { let c = memo.get(d); if (!c) { c = collect(d); memo.set(d, c); } return c; };
  const V = makeSyncView({ ...H, Y: { get st() { return Y.st; }, get logged() { return !!Y.uid; } }, api: () => api });

  // ───────── 지금 상태
  function look() { // 화면에 보일 상태. 서버가 확인해 주기 전에는 절대로 '저장됨'이 되지 않는다
    const d = H.doc(), m = meta(), c = pack(d), wait = waiting(c, m.base).filter((k) => m.bad[k] !== (c.up.get(k)?.hash ?? '')), clash = Object.keys(m.clash).filter((k) => !c.held.has(k));
    const bad = [...c.up].filter(([k, x]) => m.bad[k] && m.bad[k] === x.hash).map(([k]) => k);
    return { m, c, wait, clash, bad, open: wait.filter((k) => !clash.includes(k)) };
  }
  function state() {
    if (!Y.uid) return null;
    if (Y.st !== 'on') return 'local';
    const s = look();
    if (s.open.length) return Y.conn && !Y.fails ? 'busy' : 'local';
    if (s.clash.length || s.bad.length || !Y.ok || Y.only) return Y.ok || Y.fails || !Y.conn ? 'local' : 'busy';
    return 'ok';
  }
  function appState(id) { // 지원서 하나의 상태 → { k, why?, where?, line? }
    if (!Y.uid) return null;
    const key = `app:${id}`;
    if (Y.st !== 'on') return { k: 'local', why: Y.st === 'off' ? 'off' : 'later' };
    const { m, c } = look(), h = c.held.get(key), x = c.up.get(key);
    if (h) return { k: 'local', ...h };
    if (m.clash[key]) return { k: 'local', why: 'clash' };
    if (x && m.bad[key] === x.hash) return { k: 'local', why: 'bad' };
    if (x && m.base[key] && !m.base[key].gone && m.base[key].hash === x.hash) return { k: 'ok' };
    return { k: Y.conn && !Y.fails ? 'busy' : 'local', why: 'wait' };
  }
  const paint = () => { try { V.paint(); H.paintSaved(); } catch (e) { console.warn('저장 상태 표시 오류', e); } };

  // ───────── 저장 칸 바꾸기
  function toGuest() { if (H.LS.data !== GUEST.data) H.useBox({ ...GUEST }); }
  function toBox(uid) { if (H.LS.data !== boxNames(uid).data) H.useBox(boxNames(uid)); }

  // ───────── 서버
  const table = () => Y.conn.db.from(TABLE);
  const must = ({ data, error }) => { if (error) throw error; return data; };
  // retry(false): 연결 도구가 몰래 다시 시도하는 동안 '저장 중'으로 보이지 않게 한다. 다시 시도는 아래 go가 한다
  async function heads(uid) { // 저장 번호 목록만 먼저 받는다. 끝까지 받지 못하면 실패로 본다
    const rows = {};
    for (let i = 0; ; i += PAGE) {
      const got = must(await table().select('kind, item_id, ver, deleted, updated_at').eq('user_id', uid).order('kind').order('item_id').range(i, i + PAGE - 1).retry(false));
      for (const r of got) rows[`${r.kind}:${r.item_id}`] = { ver: r.ver, deleted: r.deleted, at: r.updated_at };
      if (got.length < PAGE) return rows;
    }
  }
  async function bodies(uid, keys, rows) {
    for (const kind of ['profile', 'scrap', 'app']) {
      const ids = keys.filter((k) => kindOf(k) === kind).map(idOf);
      for (let i = 0; i < ids.length; i += 20) for (const r of must(await table().select('item_id, ver, deleted, updated_at, body').eq('user_id', uid).eq('kind', kind).in('item_id', ids.slice(i, i + 20)).retry(false))) rows[`${kind}:${r.item_id}`] = { ver: r.ver, deleted: r.deleted, at: r.updated_at, body: r.body };
    }
  }
  // 한 건 보내기. 내가 아는 저장 번호와 같을 때만 바뀐다 → 새 저장 번호 | null(그사이 다른 기기가 바꿈)
  async function send(uid, x) {
    const back = 'ver, deleted, body', what = { body: x.body, deleted: !x.body };
    const { data, error } = x.ver == null ? await table().insert({ user_id: uid, kind: kindOf(x.key), item_id: idOf(x.key), ...what }).select(back)
      : await table().update(what).eq('user_id', uid).eq('kind', kindOf(x.key)).eq('item_id', idOf(x.key)).eq('ver', x.ver).select(back);
    if (error) { if (error.code === '23505') return null; throw error; }
    const r = data?.[0]; if (!r) return null;
    if (r.deleted !== !x.body || (x.body && hashBody(x.key, r.body) !== x.hash)) throw new Error('다시 읽은 내용이 다름');
    return r.ver;
  }

  // ───────── 맞추기
  async function once(uid) {
    const run = Y.run, alive = () => { if (run !== Y.run || Y.uid !== uid || Y.st !== 'on' || !Y.conn) throw new Error('stopped'); };
    if (!await Y.conn.same()) throw new Error('changed');
    alive();
    const rows = await heads(uid); alive();
    H.saveEd(); // 쓰던 글부터 이 브라우저에 저장한다
    const cur = H.readDoc(); let m = meta();
    if (cur.state === 'none') { if (Object.keys(m.base).length) { m = { ...m, base: {}, clash: {}, bad: {} }; write(metaKey(), m); } } // 브라우저가 저장본을 잃음: '지웠다'로 보지 않고 계정에서 다시 받는다
    else if (cur.state !== 'ok') throw new Error('저장본을 읽지 못함');
    const doc = cur.state === 'ok' ? cur.doc : H.emptyDoc(), first = cur.state === 'none' || !doc.profiles.length;
    let c = collect(doc), p = plan({ ...c, base: m.base, rows });
    if (p.need.length) {
      for (const k of p.need) { const x = m.clash[k]; if (x?.body && x.ver === rows[k].ver) rows[k].body = x.body; }
      await bodies(uid, p.need.filter((k) => rows[k].body === undefined), rows); alive();
      for (const k of p.need) if (rows[k].body === undefined || (!rows[k].deleted && !okBody(k, rows[k].body))) { console.warn('읽을 수 없는 계정 자료', k); delete rows[k]; c.held.set(k, { why: 'odd' }); }
      p = plan({ ...c, base: m.base, rows });
    }
    // ① 다른 기기에서 바뀐 것을 이 브라우저에 넣는다. 그사이 여기서 고쳤으면 넣지 않고 다음 차례에 다시 본다
    if (p.pull.length) {
      const change = (d) => { const now = collect(d); for (const x of p.pull) if ((now.up.get(x.key)?.hash ?? null) === x.was && !now.held.has(x.key)) { if (x.body) putBody(d, x.key, x.body); else dropKey(d, x.key); }
        if (first && d.active?.type !== 'profile') { const q = d.profiles.find((y) => y?.mode === '기업' && y.sample !== true); if (q) d.active = { type: 'profile', id: q.id }; } };
      if (!H.saveUser(change, true)) throw new Error('이 브라우저에 저장하지 못함');
      const now = collect(H.doc());
      for (const x of p.pull) if ((now.up.get(x.key)?.hash ?? null) === hashBody(x.key, x.body)) p.base[x.key] = x.body ? { ver: x.ver, hash: rawHash(x.key, x.body) } : { ver: x.ver, gone: true };
      H.refresh(first);
    }
    const keep = (f) => { const n = meta(); f(n); if (!write(metaKey(), n)) throw new Error('이 브라우저에 저장하지 못함'); };
    keep((n) => { Object.assign(n.base, p.base); for (const k of p.forget) delete n.base[k]; n.clash = p.clash; });
    // ② 이 브라우저에서 바뀐 것을 계정에 보낸다
    let moved = false; const bad = meta().bad, list = p.push.filter((x) => !x.hash || bad[x.key] !== x.hash).sort((a, b) => (kindOf(b.key) === 'profile') - (kindOf(a.key) === 'profile'));
    for (let i = 0; i < list.length; i += 4) {
      const part = list.slice(i, i + 4), got = await Promise.allSettled(part.map((x) => send(uid, x)));
      alive();
      let err = null;
      keep((n) => got.forEach((g, j) => {
        const x = part[j];
        if (g.status === 'fulfilled') { if (g.value == null) moved = true; else { n.base[x.key] = x.body ? { ver: g.value, hash: x.hash } : { ver: g.value, gone: true }; delete n.bad[x.key]; } }
        else if (['23514', '54000', '22P05'].includes(g.reason?.code) && x.hash) { n.bad[x.key] = x.hash; console.warn('계정이 받지 않은 자료', x.key, g.reason?.message); } // 너무 크거나 한도를 넘음: 되풀이해 보내지 않는다
        else err ??= g.reason;
      }));
      if (err) throw err;
      paint();
    }
    keep((n) => { n.at = new Date().toISOString(); });
    return moved;
  }
  function plant(ms) { clearTimeout(Y.timer); Y.due = Date.now() + ms; if (Y.st === 'on' && Y.uid) Y.timer = setTimeout(() => go(), ms); }
  async function go() {
    if (Y.st !== 'on' || !Y.conn) return;
    if (Y.busy) { Y.again = true; return Y.done; }
    Y.busy = true; clearTimeout(Y.timer);
    const uid = Y.uid, run = Y.run;
    Y.done = (async () => {
      let next = EVERY;
      try {
        const work = async (lock) => { if (lock === null) { next = 2000; return; } for (let i = 0; i < 3 && await once(uid); i++) await later(200); Y.ok = true; Y.fails = 0; Y.trouble = ''; }; // 다른 탭이 맞추는 중이면 잠시 뒤에
        if (navigator.locks) await navigator.locks.request(`gonggo-sync-${uid}`, { ifAvailable: true }, work); else await work();
      } catch (e) {
        if (run === Y.run) { Y.trouble = String(e?.code ?? e?.message ?? e); next = WAITS[Math.min(Y.fails, WAITS.length - 1)]; Y.fails++; if (e?.message !== 'stopped') console.warn('계정과 맞추지 못함', e?.code ?? '', e?.message ?? e); }
      } finally {
        Y.busy = false;
        if (run === Y.run) { const more = Y.again || (!Y.fails && look().open.length > 0); Y.again = false; plant(more && !Y.fails ? 1200 : next); paint(); }
      }
    })();
    return Y.done;
  }
  const nudge = () => { if (document.hidden) return; if (Y.st === 'on') { if (Date.now() - (Y.last ?? 0) > 3000) { Y.last = Date.now(); go(); } } else if (Y.st === 'later' && Y.start && Y.conn) begin(); };
  window.addEventListener('online', () => { Y.last = 0; nudge(); }); window.addEventListener('offline', () => { if (Y.st === 'on') { Y.fails ||= 1; paint(); } });
  window.addEventListener('focus', nudge); document.addEventListener('visibilitychange', nudge);
  // 다른 탭에서 저장하거나, 계정에 저장하기를 시작했을 때
  window.addEventListener('storage', (e) => {
    if (!Y.uid || !e.key) return;
    if (e.key === metaKey()) { if (!inBox() && e.newValue && !Y.asking) { Y.st = read(metaKey())?.off ? 'off' : 'on'; toBox(Y.uid); go(); } else if (inBox()) Y.st = read(metaKey())?.off ? 'off' : 'on'; paint(); } else if (e.key === H.LS.data) { Y.only = false; paint(); }
  });

  // ───────── 비회원 자료 옮기기
  const guestDoc = () => { const d = read(GUEST.data); return isObj(d) && d.version === 2 && !d.migrating && Array.isArray(d.profiles) && Array.isArray(d.scraps) && Array.isArray(d.checks) ? d : null; };
  function offer() { // 물어볼 것이 있으면 { doc, keys, seen }
    const d = guestDoc(); if (!d) return null;
    const c = collect(d), s = { items: {}, ...(read(sentKey()) ?? {}) }, base = inBox() ? meta().base : {};
    const keys = [...c.up].filter(([k, x]) => ![x.hash, x.raw].includes(s.items[k]) && !(base[k] && !base[k].gone && [x.hash, x.raw].includes(base[k].hash))).map(([k]) => k), n = countLocal(d);
    const seen = finger([[...c.up].map(([k, x]) => [k, x.raw]).sort(), [...c.held.keys()].sort(), n]);
    return keys.length || (s.seen !== seen && Object.values(n).some(Boolean)) ? { doc: d, c, keys, seen, n, asked: s.seen === seen || !!s.later } : null;
  }
  function accept(o) { // 동의함: 회원 칸에 옮긴다. v2는 읽기만 했다
    const fresh = { v: 1, base: {}, clash: {}, bad: {} };
    if (!inBox() && get(boxNames(Y.uid).data) == null) {
      const d = JSON.parse(JSON.stringify(o.doc)); for (const k of ['legacy', 'migrating', 'recent']) delete d[k];
      if (!write(boxNames(Y.uid).data, d) || !write(metaKey(), fresh)) { try { localStorage.removeItem(boxNames(Y.uid).data); } catch { /* 방금 만든 사본만 치운다 */ } return false; }
      Y.st = 'on'; toBox(Y.uid);
    } else {
      if (!inBox()) { if (!write(metaKey(), fresh)) return false; Y.st = 'on'; toBox(Y.uid); }
      const m = meta(), had = collect(H.doc()).up;
      if (!H.saveUser((d) => { for (const k of o.keys) { const now = collect(d).up.get(k); if (!now || now.hash !== o.c.up.get(k).hash) putBody(d, k, o.c.up.get(k).body); } bringLocal(d, o.doc); }, true)) return false;
      for (const k of o.keys) if (had.has(k) && m.base[k] && !m.base[k].gone) m.base[k] = { ver: 0, hash: '' }; // 계정에 다른 내용이 있으면 덮어쓰지 않고 고르게 한다
      write(metaKey(), m); H.refresh(false);
    }
    const s = read(sentKey()) ?? {}; write(sentKey(), { items: { ...s.items, ...Object.fromEntries([...o.c.up].map(([k, x]) => [k, x.hash])) }, seen: o.seen });
    return true;
  }
  async function askOffer(o) {
    if (Y.asking) return; Y.asking = true;
    const run = Y.run, had = inBox();
    try {
      const how = await V.askUpload({ up: countKeys(o.keys), local: o.n, started: inBox() });
      if (run !== Y.run) return;
      if (how !== 'yes') { const s = read(sentKey()) ?? {}; write(sentKey(), { items: {}, ...s, seen: o.seen, later: true }); paint(); return; }
      if (!await H.leave() || run !== Y.run) return;
      if (!accept(offer() ?? o)) { H.toast('이 브라우저의 저장 공간이 부족해 시작하지 못했습니다. 자료는 그대로 있습니다.', true); return; }
      Y.start = false; paint(); await go();
      if (run !== Y.run) return;
      if (state() === 'ok') { const n = sayCount(countKeys(o.keys)); H.toast(n ? `계정에 저장하고 다시 읽어 확인했습니다. ${n}` : had ? '이 기기 안에서 가져왔습니다.' : '이제 쓰는 자료를 계정에도 저장합니다.'); } else if (look().clash.length) H.toast('계정에 다른 내용이 있는 자료가 있어요. 어느 쪽을 쓸지 골라 주세요.', true); else H.toast('이 기기에 저장했습니다. 계정에는 연결되는 대로 저장합니다.', true);
    } finally { Y.asking = false; paint(); }
  }
  async function begin() { // 이 브라우저에서 이 계정을 처음 쓸 때
    const run = Y.run, uid = Y.uid; let rows;
    if (Y.busy) return; Y.busy = true;
    try { rows = await heads(uid); } catch (e) { console.warn('계정 자료를 확인하지 못함', e?.code ?? '', e?.message); Y.start = true; Y.trouble = String(e?.code ?? ''); clearTimeout(Y.timer); Y.timer = setTimeout(nudge, 30000); } finally { Y.busy = false; }
    if (run !== Y.run) return;
    if (!rows) { paint(); return; }
    Y.start = false;
    const some = Object.values(rows).some((r) => !r.deleted), o = offer();
    if (some || !o) { // 계정에 자료가 있거나, 이 브라우저에 옮길 것이 없음: 내 계정 자료를 바로 쓴다
      if (!await H.leave() || run !== Y.run) return;
      if (!write(metaKey(), { v: 1, base: {}, clash: {}, bad: {} })) return;
      Y.st = 'on'; toBox(uid); paint(); await go();
      if (run !== Y.run) return;
      if (some && Y.ok) H.toast('계정에 저장된 자료를 불러왔습니다.');
    }
    const x = offer(); if (x && !x.asked) askOffer(x); else paint();
  }

  // ───────── 바깥에서 부르는 것
  const api = {
    /** 첫 화면을 그리기 전: 이미 로그인해 쓰던 브라우저면 인터넷이 없어도 회원 칸을 연다 */
    boot(uid) { if (!uid || !syncReady() || !read(metaKey(uid))) return; Y.uid = uid; Y.st = read(metaKey(uid)).off ? 'off' : 'on'; Object.assign(H.LS, boxNames(uid)); },
    /** 로그인과 동의가 확인됨 */
    async enter({ id, db, same }) {
      if (!syncReady()) return;
      if (Y.uid && Y.uid !== id) api.exit();
      if (Y.conn && Y.uid === id) { Y.conn = { db, same }; go(); return; }
      Y.uid = id; Y.conn = { db, same }; Y.run++; Y.fails = 0;
      if (!read(metaKey())) { Y.st = 'later'; paint(); return begin(); }
      Y.st = read(metaKey()).off ? 'off' : 'on'; toBox(id); paint(); await go();
      const o = Y.uid === id && Y.st === 'on' ? offer() : null; if (o && !o.asked) askOffer(o);
    },
    /** 로그아웃·탈퇴·다른 탭의 로그아웃. erase: 이 기기의 회원 자료도 지운다. 비회원 원본은 건드리지 않는다 */
    exit({ erase = false, all = false } = {}) {
      const uid = Y.uid; if (!uid) return;
      if (inBox()) H.saveEd();
      Y.run++; clearTimeout(Y.timer); Object.assign(Y, { conn: null, ok: false, fails: 0, only: false, start: false, busy: false, again: false });
      V.close();
      Y.uid = null; Y.st = 'guest'; toGuest();
      if (erase) try {
        const n = boxNames(uid), mine = (k) => [n.data, n.before, n.notice, metaKey(uid)].includes(k) || [n.safety, n.unread].some((x) => k === x || k.startsWith(`${x}.`)) || (all && k === sentKey(uid));
        for (const k of Object.keys(localStorage).filter(mine)) localStorage.removeItem(k);
      } catch { /* 저장이 막힌 브라우저 */ }
      paint();
    },
    /** 저장할 때마다. 바뀐 것이 이 기기에만 두는 것이면 '저장됨'이라고 하지 않는다 */
    changed() { if (!Y.uid) return; if (Y.st === 'on') { const n = look().open.length; Y.only = !n; if (n) { if (!Y.fails) plant(1200); else if (!(Y.due > Date.now())) plant(WAITS[0]); } else setTimeout(() => { Y.only = false; paint(); }, 4000); } paint(); },
    state, appState, inBox, on: () => Y.st === 'on', member: () => !!Y.uid,
    label: (k = state()) => ({ ok: '저장됨', busy: '저장 중', local: '이 기기에만 저장됨' })[k] ?? null,
    at: () => meta().at,
    clashes: () => (inBox() ? Object.entries(look().m.clash).map(([key, x]) => ({ key, ...x, mine: pack(H.doc()).up.get(key)?.body ?? null })) : []),
    /** 로그아웃하기 전: 계정에 아직 저장되지 않은 것과 이 기기에만 있는 것 */
    async rest() {
      if (!inBox()) return null;
      H.saveEd(); if (Y.st === 'on' && Y.conn && look().open.length) await Promise.race([go(), later(6000)]);
      const s = look(), off = Y.st === 'off', keys = off ? [...s.c.up.keys()] : [...new Set([...s.wait, ...s.clash, ...s.bad])];
      return { wait: countKeys(keys), n: keys.length, local: countLocal(H.doc()), stuck: !H.saveEd() };
    },
    /** 두 기기의 내용이 다를 때 고른 것. how: mine | theirs | both */
    async choose(key, how) {
      const x = meta().clash[key]; if (!x || Y.st !== 'on') return false;
      if (!H.saveEd()) return false;
      const m = meta(), mine = pack(H.doc()).up.get(key)?.body ?? null, base = x.body ? { ver: x.ver, hash: rawHash(key, x.body) } : { ver: x.ver, gone: true };
      const copy = () => { const now = new Date().toISOString(); return kindOf(key) === 'app' ? { ...mine, id: H.newId('a:'), rev: H.newId('r:'), title: `${mine.title.slice(0, 180)} (이 기기)`, createdAt: now, updatedAt: now, copiedFrom: { id: idOf(key), title: mine.title, at: now } } : { ...mine, id: H.newId('p:'), order: (Number(mine.order) || 0) + 0.5, info: { ...mine.info, name: `${String(mine.info.name ?? '').slice(0, 24)} (이 기기)` } }; };
      let ok = true;
      if (how === 'mine') m.base[key] = mine ? { ...base, hash: '' } : base; // 서버의 지금 번호를 알고 있으므로 다음 차례에 내 것이 저장된다
      else { const c = how === 'both' && mine ? copy() : null; ok = H.saveUser((d) => { if (c) putBody(d, `${kindOf(key)}:${c.id}`, c); if (x.body) putBody(d, key, x.body); else dropKey(d, key); }, true); m.base[key] = base; }
      if (!ok) return false;
      delete m.clash[key]; write(metaKey(), m); H.refresh(false); paint(); go();
      return true;
    },
    // ── 설정: 다시 묻기, 이 기기만 따로 쓰기, 다시 맞추기, 계정 비우기
    async startNow() { if (Y.st === 'later' && Y.start) await begin(); const o = offer(); if (o) return askOffer(o); if (Y.st === 'later') { if (write(metaKey(), { v: 1, base: {}, clash: {}, bad: {} })) { Y.st = 'on'; toBox(Y.uid); await go(); } } else H.toast('새로 옮길 자료가 없습니다.'); },
    hasOffer: () => !!Y.uid && !!offer()?.keys.length,
    pause(why) { if (Y.st !== 'on') return; Y.run++; clearTimeout(Y.timer); Y.st = 'off'; Y.busy = false; write(metaKey(), { ...meta(), off: why }); paint(); },
    async resume(fresh = true) { if (Y.st !== 'off') return; const m = meta(); delete m.off; if (fresh) Object.assign(m, { base: {}, clash: {}, bad: {} }); write(metaKey(), m); Y.st = 'on'; Y.run++; Y.ok = false; paint(); await go(); },
    /** 복원한 내용을 계정에도: 백업에 있는 것은 백업 내용으로 바꾸고, 없는 것은 계정에 그대로 둔다 */
    async force() { if (!inBox()) return; Y.run++; clearTimeout(Y.timer); Y.busy = false; const m = meta(), up = collect(H.doc()).up; for (const k of Object.keys(m.base)) if (up.has(k)) m.base[k] = { ...m.base[k], hash: '' }; else if (!m.base[k].gone) delete m.base[k]; m.clash = {}; delete m.off; write(metaKey(), m); Y.st = 'on'; Y.ok = false; paint(); await go(); },
    /** 계정에서도 모두 지우기. 다른 기기에서 되살아나지 않게 '지웠음' 표시를 남긴다. 하나라도 확인되지 않으면 false */
    async wipe() {
      if (!Y.uid || !Y.conn) return false; const uid = Y.uid, was = Y.st;
      if (Y.busy) await Y.done;
      try {
        if (!await Y.conn.same()) return false;
        Y.st = 'off'; const rows = await heads(uid);
        for (const [key, r] of Object.entries(rows)) if (!r.deleted && await send(uid, { key, ver: r.ver, body: null }) == null) throw new Error('다른 기기가 고치는 중');
        if (Object.values(await heads(uid)).some((r) => !r.deleted)) throw new Error('남은 것이 있음');
        write(metaKey(), { v: 1, base: {}, clash: {}, bad: {} }); return true;
      } catch (e) { console.warn('계정 자료를 지우지 못함', e?.message); return false; } finally { Y.st = was === 'off' ? 'off' : 'on'; if (Y.st === 'on') plant(1500); }
    },
    guestLeft: () => !Y.uid && syncReady() && !!guestDoc() && (() => { try { return Object.keys(localStorage).some((k) => k.startsWith(`${HEAD}sent.`) && Object.keys(read(k)?.items ?? {}).length); } catch { return false; } })(), // 계정으로 옮긴 적 있는 원본이 보이는 중
    bye: (o, sure) => V.byeHtml(o, sure), about: () => V.aboutHtml(), card: (id) => V.cardHtml(id), texts: () => V.paint(), now: go,
    get trouble() { return Y.trouble; },
  };
  return api;
}
