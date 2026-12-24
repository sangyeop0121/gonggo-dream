// 회원 기능: 구글 로그인, 필수 동의, 로그아웃, 회원 탈퇴. 설정은 account-config.js, 약관·개인정보 안내의 글은 account-docs.js
// - 로그인 페이지는 index.html의 첫 화면(gonggoGate)이다. 필수 동의를 확인하기 전에는 로그인된 상태로 본페이지에 들어가지 않는다.
// - 로그인을 누르거나 이미 로그인한 브라우저에서만 라이브러리를 불러오고 서버에 접속한다. 실패해도 다른 기능에는 영향이 없다.
// - 사용자 자료는 이 파일에서 다루지 않는다. 로그인·로그아웃을 sync.js에 알려 주기만 한다(sync가 없어도 로그인은 작동한다).
import { MEMBER as M } from './account-config.js';
import { DOCS, esc, mail } from './account-docs.js';

const KEY = 'gonggo.member.session';  // 로그인을 유지하는 값(라이브러리가 읽고 씀)
const GOING = 'gonggo.member.going';  // 구글에 다녀오는 동안 이 탭에만 두는 표시(가입인지, 어느 판에 동의했는지)
const OK = 'gonggo.member.ok';          // 지금 로그인한 사람의 필수 동의를 확인했다는 표시. 없으면 로그인된 화면으로 들어가지 않는다
const BEFORE = 'gonggo.member.before';  // 이 브라우저에서 로그인한 적 있음. '1'만 적고 이메일·이름은 남기지 않는다
const WAIT = 12000;
const CSS = `
  dialog.acct { width: 92vw; max-width: min(460px, 94vw); max-height: 88vh; overflow-y: auto; }
  .acct .ac-h { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .acct h2 { outline: none; } .acct h3 { margin: 16px 0 4px; font-size: var(--fs-m); color: var(--color-text); }
  .acct ul { margin: 0 0 8px; padding-left: 20px; } .acct li { margin: 4px 0; }
  .acct .ac-btns { display: grid; gap: 8px; margin: 12px 0 0; } .acct .ac-btns .btn { width: 100%; min-height: 48px; }
  .acct .btn:disabled { background: var(--color-disabled-bg); color: var(--color-disabled-text); border-color: var(--color-disabled-bg); cursor: not-allowed; }
  .acct .ac-agree { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--color-border); }
  .acct .ac-agree label { flex: 1; display: flex; align-items: center; gap: 10px; min-height: 48px; cursor: pointer; } .acct .ac-agree input { flex: none; width: 20px; height: 20px; accent-color: var(--color-button); }
  .acct .ac-link { flex: none; min-height: 44px; padding: 0 8px; border: 0; background: none; color: var(--color-sub-text); text-decoration: underline; font-size: var(--fs-s); }
  .acct .ac-who { padding: 12px 14px; border-radius: 10px; background: var(--color-page); } .acct .ac-who b { display: block; color: var(--color-text); }
  .acct .ac-out { margin-top: 24px; padding-top: 8px; border-top: 1px solid var(--color-border); text-align: right; } .acct .ac-out .ac-link { color: var(--color-error); }
  #btnUser.acct-on { width: auto; padding: 0 10px; gap: 6px; color: var(--color-button); } #btnUser .ac-name { max-width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); font-weight: 700; font-size: var(--fs-s); }
  @media (max-width: 720px) { #btnUser.acct-on { width: 44px; padding: 0; } #btnUser .ac-name { display: none; } }`;

// 시간이 지나도 답이 없으면 실패로 본다
const within = (p, ms = WAIT) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); })]).finally(() => clearTimeout(t)); };
const peek = (box, k) => { try { return JSON.parse(box().getItem(k)); } catch { return null; } };
const kept = () => peek(() => localStorage, KEY);
const has = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const mark = (k, on) => { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch { /* 저장이 막힌 브라우저 */ } };
const here = () => M.pages.find((p) => new URL(p).origin === location.origin);
const nameOf = (u) => { const m = u?.user_metadata ?? {}; return String(m.full_name || m.name || u?.email?.split('@')[0] || '회원').slice(0, 40); };
const dayOf = (iso) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'long', timeStyle: 'short' });
// 로그인 자체가 끝났거나 계정이 없는 경우(연결 문제와 구분한다)
const isGone = (e) => e?.name === 'AuthSessionMissingError' || (e?.name !== 'AuthRetryableFetchError' && [400, 401, 403, 404].includes(e?.status));

/** 화면이 열린 뒤 한 번 부른다. leave: 입력하던 내용이 있으면 묻고, 떠나도 되면 true */
export function startAccount({ button, toast, leave = async () => true, sync = null }) {
  // st: out 비회원 | wait 확인 중 | in 회원 | agree 동의 필요 | unsure 서버에 닿지 않음
  const A = { st: 'out', user: null, at: null, db: null, store: null, busy: false, view: null, any: false, run: 0, going: false, leaving: false };
  const gate = window.gonggoGate; // 로그인 페이지(index.html)
  const ready = () => !!(M.key && M.region);

  const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
  const box = document.createElement('dialog'); box.className = 'ask acct'; box.id = 'acct'; box.setAttribute('aria-labelledby', 'acctTitle'); document.body.append(box);
  const name = document.createElement('span'); name.className = 'ac-name'; button.append(name);

  // ───────── 서버 연결(필요할 때만)
  let lib = null;
  const loadLib = () => lib ??= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = './vendor/supabase/supabase.js?v=2.121.0';
    s.onload = () => (window.supabase?.createClient ? ok(window.supabase) : no(new Error('lib'))); s.onerror = () => no(new Error('lib'));
    document.head.append(s);
  }).catch((e) => { lib = null; throw e; });
  async function connect() {
    if (A.db) return A.db;
    const { createClient } = await within(loadLib());
    if (A.db) return A.db;
    // 로그아웃한 뒤 늦게 도착한 답이 로그인 값을 되살리지 못하게, 끝난 연결은 쓰지 못하게 한다
    const store = { off: false, getItem: (k) => (store.off ? null : localStorage.getItem(k)), setItem: (k, v) => { if (!store.off) localStorage.setItem(k, v); }, removeItem: (k) => { if (!store.off) localStorage.removeItem(k); } };
    const db = createClient(M.url, M.key, {
      auth: { flowType: 'pkce', detectSessionInUrl: false, storageKey: KEY, storage: store, persistSession: true, autoRefreshToken: true },
      global: { fetch: (u, o = {}) => fetch(u, { ...o, signal: o.signal ?? AbortSignal.timeout(WAIT) }) },
    });
    db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && !store.off && !A.busy) setTimeout(() => { if (!store.off && !kept()) forget(); }); });
    A.store = store;
    return (A.db = db);
  }
  // 이 브라우저의 로그인 값만 치운다. 사용자 자료는 건드리지 않는다
  function forget(o) {
    try { sync?.exit(o); } catch (e) { console.warn('회원 저장 닫기 오류', e); } // 회원 자료를 화면에서 치운다
    if (A.store) A.store.off = true;
    A.db?.auth.stopAutoRefresh?.();
    try { mark(OK, false); for (const k of Object.keys(localStorage)) if (k === KEY || k.startsWith(`${KEY}-`)) localStorage.removeItem(k); } catch { /* 저장이 막힌 브라우저 */ }
    Object.assign(A, { st: 'out', user: null, at: null, db: null, store: null }); paint();
  }
  async function signOut() {
    const db = A.db ?? (kept() ? await connect().catch(() => null) : null);
    try { if (db) await within(db.auth.signOut({ scope: 'local' }), 6000); } catch { /* 서버에 닿지 않아도 이 브라우저에서는 로그아웃한다 */ }
    forget();
  }
  // 다른 탭에서 계정을 바꿨을 수 있으므로, 쓰거나 지우기 직전에 화면의 사람과 같은지 본다
  async function sameUser(db) { const { data } = await within(db.auth.getSession()); return !!A.user && data?.session?.user?.id === A.user.id; }

  // ───────── 동의 기록(본인 줄만 보인다)
  async function readAgree(db, id) {
    const { data, error } = await within(db.from('member_consents').select('doc_version, agreed_at').eq('user_id', id).order('agreed_at', { ascending: false }).limit(20));
    if (error) throw error;
    return { now: data.find((r) => r.doc_version === M.docVersion) ?? null, any: data.length > 0 };
  }
  async function writeAgree(db) {
    if (!await sameUser(db)) throw new Error('changed');
    const { error } = await within(db.from('member_consents').insert({ doc_version: M.docVersion, terms: true, privacy: true, age14: true }));
    if (error && error.code !== '23505') throw error; // 23505: 이미 기록됨(두 번 누름)
    const got = await readAgree(db, A.user.id);
    if (!got.now) throw new Error('not saved');
    return got.now;
  }

  // 동의까지 확인된 회원만 계정에 저장한다. 확인되지 않은 사람에게는 회원 자료를 보여 주지 않는다
  const tellSync = () => { try { if (A.st === 'in') { const db = A.db; sync?.enter({ id: A.user.id, db, same: async () => A.db === db && await sameUser(db) })?.catch?.((e) => console.warn('회원 저장 오류', e)); } else if (A.st === 'agree') sync?.exit(); } catch (e) { console.warn('회원 저장을 켜지 못함', e); } };
  function welcome(row) { A.at = row.agreed_at; A.st = 'in'; mark(OK, true); mark(BEFORE, true); }

  // 로그인한 사람을 서버에서 확인하고 상태를 정한다. joined: 방금 가입 화면에서 지금 판에 동의하고 왔는지
  async function check(joined = false) {
    if (!ready()) return;
    A.user ??= kept()?.user ?? null; A.st = 'wait'; paint();
    let db;
    try {
      db = await connect();
      const { data, error } = await within(db.auth.getUser(), 35000);
      if (db !== A.db) return;
      if (error) { if (isGone(error)) { forget(); return; } throw error; }
      A.user = data.user;
      const got = await readAgree(db, A.user.id);
      if (db !== A.db) return;
      A.any = got.any;
      if (got.now) welcome(got.now); else if (!M.openSignup && !got.any) { await signOut(); gate.show({ fresh: true }); show('closed', { left: true }); return; } else if (joined && M.openSignup) { const row = await writeAgree(db); if (db !== A.db) return; welcome(row); } else { mark(OK, false); A.st = 'agree'; }
    } catch (e) { if (db && db !== A.db) return; console.warn('회원 확인 실패', e?.message); A.st = 'unsure'; }
    paint(); tellSync();
  }

  // 확인한 뒤 어느 화면을 보일지. force: 둘러보는 중이 아니면 본페이지에서도 로그인 페이지로 되돌린다
  function land(force = false) {
    if (!gate.on && !force) return;
    if (A.st === 'in' || (A.st === 'unsure' && has(OK))) gate.enter();
    else if (A.st === 'agree') { gate.show({ say: '필수 동의를 마치면 로그인됩니다.' }); A.ticks = {}; show('agree'); }
    else if (A.st === 'unsure') gate.show({ say: '회원 서버에 닿지 않아 로그인을 확인하지 못했습니다. 다시 시도하거나 로그인 없이 둘러볼 수 있습니다.', bad: true });
    else if (!box.open) gate.show({ say: '로그인이 끝났습니다. 다시 로그인해 주세요.' });
  }
  const SAY = {
    fail: '로그인하지 못했습니다. 회원 서버에 연결하지 못했거나 로그인 시간이 지났습니다. 잠시 뒤 다시 시도해 주세요.',
    cancel: '로그인을 취소했습니다.',
  };
  const sorry = (k) => { if (gate.on) gate.show({ say: SAY[k], bad: k === 'fail' }); else toast(SAY[k], true); }; // 둘러보기로 이미 들어갔으면 화면을 덮지 않는다

  // ───────── 로그인 페이지의 [Google로 시작하기]
  async function start() {
    if (A.busy) return;
    if (!ready()) { gate.show(); show('off'); return; }
    if (!here()) { gate.show(); show('where'); return; }
    if (A.st === 'agree' || (kept() && A.st !== 'out')) {
      if (A.st === 'unsure') { gate.show({ busy: '로그인 상태를 확인하고 있어요' }); await check(); }
      if (A.st !== 'wait') land(); return;
    }
    if (has(BEFORE) || !M.openSignup) go('login'); else { A.ticks = {}; gate.show(); show('join'); } // 이 브라우저에서 처음이면 구글로 가기 전에 동의부터
  }

  // ───────── 구글에 다녀오기
  async function go(mode) {
    if (A.busy) return;
    const run = ++A.run, gone = () => run !== A.run; // 기다리는 동안 [둘러보기]를 고르면 그만둔다
    A.busy = A.going = true; box.close(); gate.show({ busy: '구글 로그인으로 이동하고 있어요' });
    try {
      // 서버가 멈춰 있으면 오류 화면으로 보내지 않고 여기서 알린다
      const r = await fetch(`${M.url}/auth/v1/settings`, { headers: { apikey: M.key }, signal: AbortSignal.timeout(WAIT) });
      if (!r.ok) throw new Error(`settings ${r.status}`);
      const set = await r.json();
      if (gone()) return;
      if (mode === 'join' && set.disable_signup) { gate.show(); show('closed'); return; }
      const db = await connect();
      if (gone()) return;
      if (!await leave()) { if (!gone()) gate.show(); return; }
      const { data, error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here(), queryParams: { prompt: 'select_account' }, skipBrowserRedirect: true } });
      if (error) throw error;
      if (gone()) return;
      sessionStorage.setItem(GOING, JSON.stringify({ mode, v: M.docVersion }));
      A.leaving = true; location.assign(data.url);
      setTimeout(() => { if (!gone() && gate.on) { A.leaving = false; sorry('fail'); } }, 20000);
    } catch (e) { console.warn('로그인 시작 실패', e?.message); if (!gone()) sorry('fail'); } finally { if (!gone()) A.busy = A.going = false; }
  }
  async function comeBack(q) {
    const going = peek(() => sessionStorage, GOING); try { sessionStorage.removeItem(GOING); } catch { /* 무시 */ }
    if (!ready()) { gate.show(); return; }
    if (!q.code) { if (q.error_code === 'signup_disabled') { gate.show(); show('closed'); } else sorry(q.error === 'access_denied' ? 'cancel' : 'fail'); return; }
    A.busy = true;
    try {
      const db = await connect(), { data, error } = await within(db.auth.exchangeCodeForSession(q.code), 20000);
      if (error) throw error;
      mark(OK, false); A.user = data.user; // 다른 사람이 동의한 표시가 이어지지 않게
      await check(going?.mode === 'join' && going.v === M.docVersion);
    } catch (e) { console.warn('로그인 마무리 실패', e?.message); A.st = kept() ? 'unsure' : 'out'; paint(); sorry('fail'); return; } finally { A.busy = false; }
    land();
    if (A.st === 'in') toast(`${nameOf(A.user)}님, 로그인했습니다.`);
  }

  // ───────── 탈퇴: 서버가 로그인 정보로 본인을 확인하고, 화면에 보이던 사람과 같을 때만 지운다
  async function erase(db) {
    if (!await sameUser(db)) throw new Error('changed');
    const { data, error } = await within(db.rpc('delete_my_account', { p_me: A.user.id }));
    if (error) throw error;
    if (data !== 'deleted') throw new Error('unexpected');
  }
  // 동의 거절: 동의한 적이 한 번도 없는 계정만 지운다. 전에 동의한 회원(약관이 바뀐 경우)은 로그아웃만 한다
  async function refuse() {
    if (A.busy) return;
    A.busy = true; show('busy', { say: '처리하고 있습니다…' });
    let how = 'fail';
    try {
      const db = await connect();
      if (!await sameUser(db)) how = 'changed';
      else if ((await readAgree(db, A.user.id)).any) how = 'kept';
      else { await erase(db); how = 'gone'; }
    } catch (e) { console.warn('거절한 계정을 지우지 못함', e?.message); }
    if (how === 'changed') { A.busy = false; A.user = null; box.close(); await check(); land(true); return; } // 다른 탭에서 계정이 바뀜: 아무것도 지우지 않는다
    if (how === 'gone') forget(); else await signOut();
    A.busy = false; A.ticks = {};
    gate.show({ fresh: true, say: how === 'gone' ? '동의하지 않아 방금 만든 계정을 지웠습니다.' : '동의하지 않아 로그아웃했습니다.' });
    if (how === 'fail') show('refuseFail'); else box.close();
  }
  async function withdraw() {
    if (A.busy) return;
    A.busy = true; show('busy', { say: '탈퇴를 처리하고 있습니다…' });
    try {
      const db = await connect();
      await erase(db);
      const had = sync?.inBox(); mark(BEFORE, false); forget({ erase: true, all: true }); gate.show({ fresh: true }); show('left', { had });
    } catch (e) { console.warn('탈퇴 실패', e?.message); show('leftFail'); } finally { A.busy = false; }
  }

  // ───────── 화면
  function paint() {
    const inn = A.st === 'in' || (A.st === 'unsure' && !!A.user && has(OK)); // 동의를 확인하지 못한 사람은 회원으로 보이지 않는다
    button.classList.toggle('acct-on', inn); name.textContent = inn ? nameOf(A.user) : '';
    button.setAttribute('aria-label', inn ? `계정: ${nameOf(A.user)}` : A.st === 'agree' ? '계정: 동의가 필요합니다' : '로그인');
    if (box.open && !A.busy && ['member', 'agree', 'unsure', 'wait'].includes(A.view)) { if (A.st === 'out') box.close(); else show(); } // 열려 있는 창도 상태에 맞춘다
  }
  const btn = (act, label, cls = 'ghost') => `<button type="button" class="btn ${cls}" data-ac="${act}">${label}</button>`;
  const btns = (...b) => `<div class="ac-btns">${b.join('')}</div>`;
  const links = '<p class="small"><button type="button" class="ac-link" data-doc="terms">이용약관</button><button type="button" class="ac-link" data-doc="privacy">개인정보 안내</button></p>';
  const agreeRow = (id, label, doc) => `<div class="ac-agree"><label><input type="checkbox" data-agree="${id}"${A.ticks?.[id] ? ' checked' : ''}> <span>(필수) ${label}</span></label>${doc ? `<button type="button" class="ac-link" data-doc="${doc}">내용 보기</button>` : ''}</div>`;
  const agreeRows = () => agreeRow('terms', '이용약관에 동의합니다', 'terms') + agreeRow('privacy', '개인정보 수집·이용에 동의합니다', 'privacy') + agreeRow('age14', '만 14세 이상입니다');
  const remain = () => `<p>구글 로그인을 이미 마쳤다면 Supabase에 <b>계정 정보(이메일·이름 등)가 남아 있을 수 있습니다.</b> 삭제를 원하면 ${mail()}로 연락해 주세요.</p>`;
  const VIEWS = {
    off: () => ['로그인', '<p>로그인 기능을 아직 연결하지 않았습니다. 로그인하지 않아도 공고 찾기와 지원서 작성을 쓸 수 있습니다. 실제 AI 체험에는 시연용 접근 코드가 필요합니다.</p>' + links],
    join: () => ['처음이신가요?', `<p>아래 세 가지에 모두 동의하면 구글 계정으로 가입할 수 있습니다.</p>${agreeRows()}${btns(btn('joinGo', '동의하고 Google로 계속', 'primary'))}<p class="small" style="margin:12px 0 0">가입한 적이 있다면 <button type="button" class="ac-link" data-ac="already">이미 가입했어요</button></p>`],
    agree: () => ['동의가 필요합니다', `<p>${esc(nameOf(A.user))}님, ${A.any ? '약관이나 개인정보 안내가 바뀌었습니다. 다시' : '아직 동의 기록이 없습니다. 로그인하려면'} 아래 세 가지에 동의해 주세요.</p>${agreeRows()}${btns(btn('agreeGo', '동의하고 시작', 'primary'), btn('refuse', A.any ? '동의하지 않고 로그아웃' : '동의하지 않고 계정 지우기'))}${A.any ? '' : '<p class="small muted" style="margin:12px 0 0">동의하지 않으면 방금 구글로 만든 공고드림 계정을 지웁니다. 구글 계정과 이 브라우저의 자료는 그대로입니다.</p>'}<p class="small" style="margin:4px 0 0"><button type="button" class="ac-link" style="padding:0" data-ac="guest">로그인 없이 둘러보기</button></p>`],
    refuseFail: () => ['계정을 지웠는지 확인하지 못했습니다', `<p>동의하지 않아 로그아웃했지만, <b>방금 만든 계정(이메일·이름 등)이 남아 있을 수 있습니다.</b></p><p>삭제를 원하면 ${mail()}로 연락해 주세요. 나중에 다시 로그인해 [동의하지 않고 계정 지우기]를 눌러도 됩니다.</p>${btns(btn('close', '확인', 'primary'))}`],
    member: () => ['내 계정', `<div class="ac-who"><b>${esc(nameOf(A.user))}</b>${esc(A.user?.email)}${A.at ? `<br><span class="muted small">필수 동의: ${esc(dayOf(A.at))}</span>` : ''}</div>
      <p class="small muted" style="margin-top:12px">${sync?.about() ? '' : '프로필·스크랩·지원서는 이 브라우저에만 저장됩니다. 다른 기기에서는 보이지 않습니다.'}</p>${sync?.about() ? `<div style="display:grid;gap:8px">${sync.about()}</div>` : ''}${btns(btn('logout', '로그아웃'))}${links}<div class="ac-out"><button type="button" class="ac-link" data-ac="leave1">회원 탈퇴</button></div>`],
    wait: () => ['내 계정', `<p>로그인 상태를 확인하고 있습니다…</p>${btns(btn('logout', '로그아웃'))}`],
    unsure: () => ['연결을 확인하지 못했습니다', `<p>회원 서버에 닿지 않아 로그인 상태를 확인하지 못했습니다. 공고 찾기와 지원서 작성은 그대로 쓸 수 있습니다.</p>${btns(btn('again', '다시 확인', 'primary'), btn('logout', '로그아웃'))}`],
    bye: (o) => ['로그아웃할까요?', `${sync.bye(o.rest)}${btns(btn('byeGo', '로그아웃', 'primary'), btn('home', '취소'))}`],
    byeSure: (o) => ['이 기기에서도 지울까요?', `${byeText(o.rest)}${btns(btn('byeKeep', '지우지 않고 로그아웃', 'primary'), btn('byeErase', '지우고 로그아웃', 'danger'), btn('home', '취소'))}`],
    leave1: () => ['회원 탈퇴', `<h3>지워지는 것</h3><ul><li>공고드림 계정: 이메일, 이름, 프로필 사진 주소, 로그인 정보</li><li>약관·개인정보·나이 동의 기록</li>${sync?.member() ? '<li><b>계정에 저장한 기업 프로필·스크랩·지원서</b>(다른 기기에서도 볼 수 없게 됩니다)</li>' : ''}${sync?.inBox() ? '<li>로그인한 동안 이 브라우저에 쓴 자료(이 기기에만 저장된 것 포함). 필요하면 먼저 [설정 및 데이터 관리]에서 백업해 두세요</li>' : ''}</ul><h3>남는 것</h3><ul><li>${sync?.inBox() ? '로그인하기 전에 이 브라우저에 저장한 원본' : '이 브라우저의 프로필·스크랩·지원서'}</li><li>구글 계정(공고드림과 별개입니다)</li></ul><p>지운 계정은 되돌릴 수 없습니다.</p>${btns(btn('home', '취소', 'primary'), btn('leave2', '계속'))}`],
    leave2: () => ['정말 탈퇴할까요?', `<p><b>${esc(A.user?.email)}</b> 계정과 동의 기록${sync?.member() ? ', 계정에 저장한 자료를' : '을'} 지웁니다. 되돌릴 수 없습니다.</p>${btns(btn('home', '취소', 'primary'), btn('leaveGo', '탈퇴하기', 'danger'))}`],
    left: (o) => ['탈퇴했습니다', `<p>계정과 동의 기록${o.had ? ', 계정에 저장한 자료를' : '을'} 지우고 로그아웃했습니다.</p><p>${o.had ? '로그인하기 전에 ' : ''}이 브라우저${o.had ? '에 저장한' : '의'} 프로필·스크랩·지원서는 <b>지우지 않고 그대로 남아 있습니다.</b> 지우려면 [설정 및 데이터 관리]의 [전체 삭제]를 이용해 주세요.</p>${btns(btn('close', '확인', 'primary'))}`],
    leftFail: () => ['탈퇴를 확인하지 못했습니다', `<p>계정이 아직 남아 있을 수 있습니다. 잠시 뒤 다시 시도해 주세요. 계속 안 되면 ${mail()}로 연락해 주세요.</p>${btns(btn('leave2', '다시 시도', 'primary'), btn('home', '닫기'))}`],
    closed: (o) => ['지금은 새 가입을 받지 않습니다', `<p>이미 가입한 분은 로그인할 수 있습니다. 비회원으로도 공고 찾기와 지원서 작성을 쓸 수 있습니다. 실제 AI 체험에는 시연용 접근 코드가 필요합니다.</p>${o.left ? remain() : ''}${btns(btn('close', '확인', 'primary'))}`],
    agreeFail: () => ['동의를 저장하지 못했습니다', `<p>아직 회원 이용이 시작되지 않았습니다. 잠시 뒤 다시 시도해 주세요.</p>${btns(btn('again', '다시 시도', 'primary'), btn('logout', '로그아웃'))}`],
    where: () => ['이 주소에서는 로그인할 수 없습니다', `<p>로그인은 공식 주소에서만 됩니다. 이 주소에 저장한 프로필과 지원서는 공식 주소에서 보이지 않습니다.</p><p><a href="${esc(M.pages[0])}">${esc(M.pages[0])}</a></p>${btns(btn('close', '확인', 'primary'))}`],
    busy: (o) => ['잠시만 기다려 주세요', `<p role="status">${esc(o.say)}</p>`],
    doc: (o) => [DOCS[o.doc].title, `${DOCS[o.doc].html()}${btns(btn(o.back ? 'back' : 'close', o.back ? '뒤로' : '닫기', 'primary'))}`],
  };
  const homeView = () => (!ready() ? 'off' : { out: 'wait', wait: 'wait', in: 'member', agree: 'agree', unsure: 'unsure' }[A.st]);
  const byeText = (rest) => sync.bye(rest, true);
  let opts = {};
  function show(view = homeView(), o = {}) {
    A.view = view; opts = o;
    const [title, html] = VIEWS[view](o);
    box.innerHTML = `<div class="ac-h"><h2 id="acctTitle" tabindex="-1">${title}</h2>${view === 'busy' ? '' : '<button type="button" class="x" data-ac="close" aria-label="닫기">✕</button>'}</div>${html}`;
    tickGate();
    if (!box.open) box.showModal();
    box.scrollTop = 0; box.querySelector('#acctTitle').focus();
  }
  // 세 가지를 모두 체크해야 다음 단추가 눌린다
  const allTicked = () => ['terms', 'privacy', 'age14'].every((k) => A.ticks?.[k] === true);
  function tickGate() { const b = box.querySelector('[data-ac="joinGo"], [data-ac="agreeGo"]'); if (b) b.disabled = !allTicked(); }

  async function out(erase = false) {
    if (A.busy) return; A.busy = true; const had = sync?.inBox(); show('busy', { say: '로그아웃하고 있습니다…' });
    if (erase) sync.exit({ erase }); // 회원 번호를 아는 동안 먼저 지운다
    await signOut(); A.busy = false; box.close();
    gate.show({ fresh: true, say: erase ? '로그아웃하고 이 기기의 회원 자료를 지웠습니다. 계정에 저장된 자료는 그대로 있습니다.' : had ? '로그아웃했습니다. 이 계정의 자료는 숨겨 두었고, 다시 로그인하면 이어 쓸 수 있습니다.' : '로그아웃했습니다. 이 브라우저의 자료는 그대로 있습니다.' });
  }
  const DO = {
    close: () => box.close(), home: () => show(), already: () => go('login'), refuse,
    guest: () => { box.close(); gate.guest(); }, joinGo: () => { if (allTicked()) go('join'); },
    back: () => show(opts.back, opts.backOpts),
    async agreeGo() {
      if (!allTicked() || A.busy) return;
      A.busy = true; show('busy', { say: '동의를 저장하고 있습니다…' });
      try { welcome(await writeAgree(await connect())); A.ticks = {}; paint(); tellSync(); box.close(); gate.enter(); toast(`${nameOf(A.user)}님, 가입을 마쳤습니다.`); } catch (e) { console.warn('동의 저장 실패', e?.message); show('agreeFail'); } finally { A.busy = false; }
    },
    async logout() {
      if (A.busy) return;
      if (!sync?.inBox()) { out(); return; }
      A.busy = true; show('busy', { say: '저장하지 못한 글이 있는지 확인하고 있습니다…' });
      let rest = null; try { rest = await sync.rest(); } catch (e) { console.warn('저장 상태 확인 실패', e?.message); } finally { A.busy = false; }
      if (rest) show('bye', { rest }); else if (sync.inBox()) show(); else box.close();
    },
    byeGo() { const { rest } = opts; if (!box.querySelector('#syErase')?.checked) out(); else if (rest.n || rest.stuck || Object.values(rest.local).some(Boolean)) show('byeSure', { rest }); else out(true); },
    byeKeep: () => out(), byeErase: () => out(true),
    async again() { show('wait'); await check(); if (A.st === 'agree' || gate.on) { if (A.st !== 'agree') box.close(); land(true); } else if (box.open && A.view === 'wait') { if (A.st === 'out') box.close(); else show(); } },
    leave1: () => show('leave1'), leave2: () => show('leave2'), leaveGo: withdraw,
  };
  box.addEventListener('click', (e) => {
    const d = e.target.closest('[data-doc]'), a = e.target.closest('[data-ac]');
    if (d) show('doc', { doc: d.dataset.doc, back: A.view, backOpts: opts }); else if (a) DO[a.dataset.ac]();
  });
  box.addEventListener('change', (e) => { const k = e.target.dataset?.agree; if (!k) return; (A.ticks ??= {})[k] = e.target.checked; tickGate(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); }); // 뒤에 있는 창까지 닫히지 않게
  box.addEventListener('cancel', (e) => { if (A.view === 'busy') e.preventDefault(); });
  button.addEventListener('click', () => { if (A.busy) gate.show({ busy: '로그인하고 있어요' }); else if (A.st === 'out') gate.show(); else if (A.st === 'agree') land(true); else if (A.st === 'unsure' && !has(OK)) land(true); else show(); });
  // 다른 탭에서 로그인·로그아웃·계정 바꾸기를 했을 때 따라간다
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || A.busy || !ready()) return;
    const id = kept()?.user?.id;
    if (!id) { if (A.st !== 'out') forget(); if (box.open && A.view !== 'doc') box.close(); } else if (id !== A.user?.id) { A.user = null; if (box.open) box.close(); check().then(() => { if (A.st === 'in') land(); }); }
  });

  // ───────── 시작
  gate.start = start; gate.doc = (d) => show('doc', { doc: d });
  gate.onGuest = () => { A.run++; if (A.leaving) { A.leaving = false; window.stop(); } if (A.going) A.busy = A.going = false; };
  window.addEventListener('pageshow', (e) => { if (e.persisted) { A.leaving = false; A.busy = false; if (gate.on) gate.show(); } }); // 구글 화면에서 [뒤로]를 누른 경우
  paint();
  const url = new URL(location.href), NAMES = ['code', 'error', 'error_code', 'error_description', 'sb'];
  const q = Object.fromEntries(NAMES.map((k) => [k, url.searchParams.get(k)]));
  if (q.code || q.error) { // 구글에서 돌아옴: 주소에 남은 한 번용 값을 바로 치운다
    NAMES.forEach((k) => url.searchParams.delete(k));
    history.replaceState(history.state, '', url.pathname + url.search);
    return comeBack(q);
  }
  if (location.hash === '#terms' || location.hash === '#privacy') show('doc', { doc: location.hash.slice(1) }); // 안내 글로 바로 가는 주소
  const want = gate.want; gate.want = null;
  if (ready() && kept()) return check().then(() => land(!gate.isGuest()));
  if (want === 'start') return start();
  if (gate.on) gate.show();
  if (want) gate.doc(want);
  return Promise.resolve();
}
