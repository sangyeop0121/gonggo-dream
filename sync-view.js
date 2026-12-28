// 계정 저장의 화면: 처음 묻는 창, 상태 표시, 두 내용 가운데 고르는 창, 안내 줄, 로그아웃 창의 글. 저장과 판단은 sync.js가 한다.
import { kindOf, sayCount } from './sync-rules.js';

const CSS = `
  .sy-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 16px; padding: 10px 14px; border-radius: 10px; background: var(--color-sub-bg); color: var(--color-text); } .sy-bar[hidden] { display: none; }
  .sy-bar span { flex: 1 1 240px; } .sy-bar.warn { background: var(--color-check-bg); } .sy-bar .btn { min-height: 44px; }
  .sy-why { margin: 6px 0 0; padding: 8px 12px; border-left: 3px solid var(--color-check-border); background: var(--color-check-bg); border-radius: 0 8px 8px 0; font-size: var(--fs-s); overflow-wrap: anywhere; } .sy-why b { display: block; }
  dialog.sy { width: 92vw; max-width: min(520px, 94vw); max-height: 88vh; overflow-y: auto; } .sy h2 { outline: none; } .sy h3 { margin: 14px 0 4px; font-size: var(--fs-m); color: var(--color-text); } .sy ul { margin: 0 0 8px; padding-left: 20px; } .sy li { margin: 4px 0; }
  .sy .sy-btns { display: grid; gap: 8px; margin: 14px 0 0; } .sy .sy-btns .btn { width: 100%; min-height: 48px; }
  .sy .sy-two { display: grid; gap: 10px; } .sy .sy-two > div { padding: 10px 12px; border: 1px solid var(--color-border); border-radius: 10px; overflow-wrap: anywhere; } .sy .sy-two b { display: block; color: var(--color-text); } .sy .sy-txt { max-height: 8em; overflow-y: auto; white-space: pre-line; font-size: var(--fs-s); }
  .sy-pick { display: flex; align-items: flex-start; gap: 10px; min-height: 48px; padding: 10px 0; cursor: pointer; } .sy-pick input { flex: none; width: 20px; height: 20px; margin-top: 2px; accent-color: var(--color-button); }
  @media (min-width: 720px) { .sy .sy-two { grid-template-columns: 1fr 1fr; } dialog.sy:has(.sy-two) { max-width: min(760px, 94vw); } }`;

export function makeSyncView(H) {
  const { esc, stamp, clip, Y } = H, API = () => H.api();
  const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
  const box = document.createElement('dialog'); box.className = 'ask sy'; box.id = 'syBox'; box.setAttribute('aria-labelledby', 'syTitle'); document.body.append(box);
  let done = null;
  const finish = (v) => { const f = done; done = null; if (box.open) box.close(); f?.(v); };
  box.addEventListener('close', () => finish('later')); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
  const btn = (act, label, cls = 'ghost') => `<button type="button" class="btn ${cls}" data-sy-pick="${esc(act)}">${label}</button>`;
  function open(title, html) {
    box.innerHTML = `<h2 id="syTitle" tabindex="-1">${title}</h2>${html}`;
    if (!box.open) box.showModal(); box.scrollTop = 0; box.querySelector('#syTitle').focus();
    return new Promise((ok) => { done = ok; });
  }
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-sy-pick]'); if (b) finish(b.dataset.syPick); });
  const quiet = async () => { await window.gonggoGate?.opened; for (let i = 0; i < 1200 && (window.gonggoGate?.on || document.querySelector('dialog[open]')); i++) await new Promise((ok) => setTimeout(ok, 250)); }; // 다른 창이 떠 있으면 닫힐 때까지 기다린다

  function localList(n, short = false) { // 이 기기에만 남는 것
    const youth = [n.youthProfile ? `프로필 ${n.youthProfile}개` : '', n.youthApp ? `지원서 ${n.youthApp}개` : '', n.youthScrap ? `스크랩 ${n.youthScrap}개` : ''].filter(Boolean).join(' · ');
    return [n.disabled ? `장애인 기업 여부 ${n.disabled}건` : '', n.ceoWoman ? `여성 대표 여부 ${n.ceoWoman}건` : '', n.sens ? `장애·소득 줄이나 주민등록번호가 있거나 너무 큰 자료 ${n.sens}개${short ? '' : ' (목록에서 이유를 볼 수 있어요)'}` : '', youth ? `청년 ${youth}` : '', n.sample ? `샘플·가상 회사·예시 공고의 자료 ${n.sample}개` : '', n.checks ? `점검표 체크 ${n.checks}개` : '', n.reviews ? `모의 심사 결과 ${n.reviews}개` : ''].filter(Boolean);
  }
  const ul = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;

  async function askUpload({ up, local, started }) {
    await quiet(); if (!Y.logged) return 'gone';
    const say = [`기업 프로필 ${up.profile}개`, `스크랩 ${up.scrap}개`, `지원서 ${up.app}개(작성 상태 포함)`], stay = localList(local), none = !up.profile && !up.scrap && !up.app;
    if (started && none) return open('로그인 전에 쓰던 자료를 가져올까요?', `<p>계정에 올릴 새 자료는 없어요. 아래 자료를 로그인한 화면에서도 볼 수 있게 <b>이 기기 안에서만</b> 옮깁니다. 계정에는 보내지 않아요.</p>${ul(stay)}
      <p class="small muted">로그인 전에 저장된 원본은 그대로 남습니다.</p><div class="sy-btns">${btn('yes', '가져오기', 'primary')}${btn('later', '나중에')}</div>`);
    return open('이 브라우저의 자료를 내 계정에 저장할까요?', `<p>저장하면 휴대폰 같은 다른 기기에서도 로그인해 이어 쓸 수 있어요.${started ? ' 계정에 이미 있는 자료는 그대로 두고 더합니다.' : ''}</p>
      <h3>계정에 저장하는 것</h3>${none ? '<p>지금 올릴 자료는 없어요. 앞으로 쓰는 기업 프로필·스크랩·지원서를 저장합니다.</p>' : ul(say)}
      ${stay.length ? `<h3>이 기기에만 남는 것</h3>${ul(stay)}` : ''}
      <p class="small muted">지원서에 직접 쓴 글은 그대로 저장됩니다. 건강이나 소득처럼 알리고 싶지 않은 내용이 있는지 확인해 주세요. 로그인 전에 저장된 원본은 이 브라우저에 그대로 남습니다.</p>
      <div class="sy-btns">${btn('yes', '내 계정에 저장', 'primary')}${btn('later', '나중에')}</div>`);
  }

  // ───────── 두 기기에서 다르게 고친 자료
  const nameOf = (key, b) => (kindOf(key) === 'app' ? b?.title || '제목 없는 지원서' : String(b?.info?.name ?? '').replace(/^\(가상\)\s*/, '') || '이름 없는 기업');
  const INFO = { name: '이름', sido: '시·도', sigungu: '시·군', foundedYear: '설립연도', stage: '창업 단계', industry: '업종', keywords: '키워드', revenue: '매출(억)', employees: '직원 수', ceoAge: '대표 나이', restart: '재창업', companySize: '기업 규모' };
  const plain = (v) => (v == null || v === '' ? '비어 있음' : v === true ? '예' : v === false ? '아니오' : Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : typeof v === 'object' ? '내용 있음' : String(v));
  function parts(key, b) {
    if (kindOf(key) === 'app') return [['제목', b.title], ['작성 상태', b.status], ...b.items.map((it) => [it.title || '제목 없음', it.text, it.id])];
    return [...Object.entries(INFO).map(([k, t]) => [t, plain(b.info[k])]), ...Object.values(b.detail ?? {}).map((x, i) => [`상세정보 ${i + 1}`, plain(x?.text ?? x)])];
  }
  function sides(key, mine, theirs) {
    const id = (x) => x[2] ?? x[0], a = parts(key, mine), b = parts(key, theirs), all = [...new Map([...a, ...b].map((x) => [id(x), x[0]]))];
    const text = (l, k) => l.find((x) => id(x) === k)?.[1] ?? null, diff = all.map(([k, t]) => [t, text(a, k), text(b, k)]).filter(([, x, y]) => x !== y), col = (i) => diff.slice(0, 12).map((d) => `<b>${esc(clip(d[0], 60))}</b><div class="sy-txt">${d[i] == null ? '없는 항목' : d[i] === '' ? '비어 있음' : esc(d[i])}</div>`).join('') || '<p class="small">본문은 같고, 초안이나 작성 기록만 다릅니다.</p>';
    return `<div class="sy-two"><div><h3>이 기기</h3>${mine.updatedAt ? `<p class="small muted">${esc(stamp(mine.updatedAt))} 수정</p>` : ''}${col(1)}</div><div><h3>다른 기기</h3>${theirs.updatedAt ? `<p class="small muted">${esc(stamp(theirs.updatedAt))} 수정</p>` : ''}${col(2)}</div></div>${diff.length > 12 ? `<p class="small muted">다른 곳이 ${diff.length - 12}개 더 있어요.</p>` : ''}`;
  }
  async function openClash(only = null) {
    const x = API().clashes().find((c) => !only || c.key === only); if (!x) { H.toast('지금 고를 것이 없습니다.'); return; }
    const app = kindOf(x.key) === 'app', what = app ? '지원서' : '프로필', name = esc(clip(nameOf(x.key, x.mine ?? x.body), 80)); let how;
    if (x.mine && x.body) how = await open(`두 기기에서 다르게 고친 ${what}예요`, `<p><b>${name}</b><br>어느 쪽도 덮어쓰지 않았어요. 다른 부분만 보여 드려요.</p>${sides(x.key, x.mine, x.body)}<div class="sy-btns">${btn('both', '둘 다 남기기', 'primary')}${btn('mine', '이 기기 것 쓰기')}${btn('theirs', '다른 기기 것 쓰기')}${btn('later', '나중에')}</div><p class="small muted">한쪽만 고르면 다른 쪽 내용은 사라집니다.</p>`);
    else if (x.mine) how = await open(`다른 기기에서 지운 ${what}예요`, `<p><b>${name}</b><br>다른 기기에서 지웠지만, 이 기기에서 고친 내용이 있어 남겨 두었어요.</p><div class="sy-btns">${btn(app ? 'both' : 'mine', app ? '새 지원서로 남기기' : '프로필 남기기', 'primary')}${btn('theirs', '이 기기에서도 지우기', 'danger')}${btn('later', '나중에')}</div>`);
    else how = await open(`이 기기에서 지운 ${what}예요`, `<p><b>${name}</b><br>이 기기에서 지웠지만, 그사이 다른 기기에서 고쳤어요. 저절로 되살리거나 지우지 않았어요.</p><div class="sy-btns">${btn('theirs', '다른 기기의 내용 남기기', 'primary')}${btn('mine', '모두 지우기', 'danger')}${btn('later', '나중에')}</div>`);
    if (!['mine', 'theirs', 'both'].includes(how)) return;
    H.toast(await API().choose(x.key, how) ? '고른 대로 이 기기에 반영했습니다.' : '반영하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }

  // ───────── 목록 카드의 표시
  const WHY = {
    sens: (s) => [`${s.where ? `'${s.where}'에 ` : ''}장애·소득 관련 줄이 있어 계정으로 보내지 않았어요.${s.line ? ` (“${s.line}”)` : ''}`, '그 줄을 지우면 이 지원서도 계정에 저장됩니다.'],
    rrn: (s) => [`${s.where ? `'${s.where}'에 ` : ''}주민등록번호로 보이는 숫자가 있어 계정으로 보내지 않았어요.`, '그 숫자를 지우면 계정에 저장됩니다.'],
    youth: () => ['청년 지원서는 아직 계정에 저장하지 않아요.', '다른 기기로 옮기려면 [설정 및 데이터 관리]의 백업 파일을 이용해 주세요.'],
    sample: () => ['샘플 프로필이나 가상 회사, 예시 공고로 쓴 지원서예요.', '내 기업 프로필과 실제 공고로 만든 지원서는 계정에 저장됩니다.'],
    big: () => ['지원서가 너무 커서 계정에 저장하지 못했어요.', 'AI 초안이나 이전 내용을 정리하면 저장됩니다.'],
    bad: () => ['계정이 이 자료를 받지 않았어요. 계정의 저장 공간이 가득 찼을 수 있어요.', '쓰지 않는 지원서를 지운 뒤 다시 고쳐 저장해 주세요. 백업도 받아 두세요.'],
    odd: () => ['계정에 있는 내용을 읽지 못해 그대로 두었어요.', '화면을 새로 고쳐 보세요. 계속되면 문의해 주세요.'],
    off: () => ['이 기기만 따로 쓰고 있어요.', '[설정 및 데이터 관리]에서 [계정과 다시 맞추기]를 누르세요.'],
    later: () => ['아직 계정에 저장하기를 시작하지 않았어요.', '[설정 및 데이터 관리]에서 [계정에 저장하기]를 누르세요.'],
    wait: () => ['아직 계정에 연결하지 못했어요.', '글은 이 기기에 있어요. 인터넷이 연결되면 저절로 저장합니다.'],
  };
  function cardHtml(id) {
    const s = API().appState(id); if (!s) return { badge: '', why: '' };
    if (s.k !== 'local') return { badge: `<span class="md">${API().label(s.k)}</span>`, why: '' };
    if (s.why === 'clash') return { badge: '<span class="md v">이 기기에만 저장됨</span>', why: `<div class="sy-why"><b>다른 기기에서도 이 지원서를 고쳤어요.</b>둘 다 남겨 두었어요. <button type="button" class="lnk" data-sy-do="clash" data-key="app:${esc(id)}">어느 쪽을 쓸지 고르기</button></div>` };
    const [why, fix] = (WHY[s.why] ?? WHY.wait)(s);
    return { badge: '<span class="md v">이 기기에만 저장됨</span>', why: `<div class="sy-why"><b>${esc(why)}</b>${esc(fix)}</div>` };
  }

  // ───────── 화면 곳곳의 안내 글. 비회원에게는 원래 글을 그대로 둔다
  const was = new WeakMap(), say = () => (Y.st === 'on' ? {
    profile: '🔒 기업 프로필은 내 계정에도 저장됩니다. <b>장애인 기업 여부와 여성 대표 여부는 이 기기에만</b> 저장하며 계정으로 보내지 않습니다.<br>대회 시연에서는 실제 회사가 아닌 가상 정보를 넣어 주세요.',
    youth: '🔒 <b>청년 프로필과 청년 지원서는 로그인해도 이 기기에만 저장됩니다.</b> 다른 기기에서는 보이지 않습니다.<br>주민등록번호·실명·상세 주소·전화번호는 적지 마세요.',
    scrap: '판정과 마감 정보는 참고용입니다. 신청 전에 반드시 원문에서 확인하세요. 기업 공고의 스크랩은 내 계정에도 저장되고, 청년 공고의 스크랩은 이 기기에만 저장됩니다.',
    app: '기업 지원서는 내 계정에도 저장되고, 청년 지원서는 이 기기에만 저장됩니다. 작성 상태는 직접 표시한 것이며, 실제로 제출됐는지는 확인하지 않습니다.',
    set: '기업 프로필·스크랩·지원서는 이 기기에 먼저 저장한 뒤 내 계정에도 저장합니다. 점검표·알림·모의 심사 결과, 청년 자료, 장애인 기업 여부, 여성 대표 여부는 이 기기에만 있습니다.',
    reset: '이 기기에 저장된 회원 자료를 지웁니다. 계정의 자료까지 지울지는 다음 창에서 고릅니다.',
    edit: '쓴 내용은 이 기기에 먼저 저장하고, 기업 지원서는 내 계정에도 저장합니다. 장애·소득 관련 줄이 있는 지원서와 청년 지원서는 이 기기에만 둡니다.',
  } : Y.logged ? {
    youth: '🔒 <b>청년 프로필과 청년 지원서는 로그인해도 이 기기에만 저장됩니다.</b><br>주민등록번호·실명·상세 주소·전화번호는 적지 마세요.',
    set: `${Y.st === 'off' ? '이 기기만 따로 쓰고 있습니다.' : '아직 계정에 저장하지 않고 있습니다.'} 쓴 자료는 이 기기에만 저장됩니다. 바뀔 때마다 자동으로 저장합니다.`,
  } : {});
  const at = () => { const t = API().at(); return t ? ` · 마지막 확인 ${esc(stamp(t))}` : ''; };
  function aboutHtml(inSet = false) {
    if (!Y.logged) return '';
    const n = API().clashes().length, k = API().state(), missing = ['42P01', 'PGRST205'].includes(API().trouble);
    const go = (act, label, cls = 'ghost') => `<button type="button" class="btn ${cls}" data-sy-do="${act}">${label}</button>`;
    const line = Y.st === 'on' ? { ok: `기업 자료가 내 계정에 저장되어 있어요${at()}`, busy: '내 계정에 저장하고 있어요.', local: missing ? '계정 저장 기능이 아직 준비되지 않았어요. 글은 이 기기에 있어요.' : n ? '고를 것이 남아 있어요. 고르기 전까지 둘 다 남겨 둡니다.' : API().trouble ? '아직 계정에 저장되지 않은 것이 있어요. 연결되면 다시 저장합니다.' : '방금 바꾼 것은 이 기기에만 저장돼요.' }[k] : Y.st === 'off' ? '이 기기만 따로 쓰고 있어요. 계정의 자료는 그대로 있어요.' : '이 브라우저의 자료는 아직 계정에 저장하지 않았어요.';
    return `<p class="small" style="margin:0"><b>${API().label(k)}</b> · ${line}</p>${n ? go('clash', `다르게 고친 자료 ${n}건 고르기`, 'primary') : ''}${Y.st === 'off' ? go('resume', '계정과 다시 맞추기', 'primary') : Y.st === 'later' ? go('start', '계정에 저장하기', 'primary') : `${API().hasOffer() ? go('start', '로그인 전 자료 가져오기') : ''}${inSet ? go('now', '지금 맞추기') : ''}`}`;
  }
  function paint() {
    const t = say();
    for (const el of document.querySelectorAll('[data-sy]')) { if (!was.has(el)) was.set(el, el.innerHTML); const h = t[el.dataset.sy] ?? was.get(el); if (el.innerHTML0 !== h) { el.innerHTML = h; el.innerHTML0 = h; } }
    const bar = document.getElementById('syBar'), n = Y.logged ? API().clashes().length : 0, left = !n && API().guestLeft();
    if (bar) { bar.hidden = !n && !left; bar.classList.toggle('warn', !!n); const h = n ? `<span role="status">두 기기에서 다르게 고친 자료 ${n}건이 있어요. 덮어쓰지 않고 둘 다 남겨 두었어요.</span><button type="button" class="btn primary" data-sy-do="clash">고르기</button>` : left ? '<span>로그인 전에 이 브라우저에 저장된 자료예요. 로그인하면 계정의 최신 내용이 보여요.</span><button type="button" class="btn ghost" data-sy-do="login">로그인</button>' : ''; if (bar.innerHTML0 !== h) { bar.innerHTML = h; bar.innerHTML0 = h; } }
    const set = document.getElementById('sySet'); if (set) { set.hidden = !Y.logged; const h = Y.logged ? `<b>내 계정에 저장</b>${aboutHtml(true)}` : ''; if (set.innerHTML0 !== h) { set.innerHTML = h; set.innerHTML0 = h; } }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sy-do]'); if (!b) return; e.stopPropagation(); // 카드의 다른 단추로 이어지지 않게
    const act = b.dataset.syDo; b.closest('dialog')?.close();
    if (act === 'clash') openClash(b.dataset.key ?? null); else if (act === 'login') window.gonggoGate?.show(); else if (act === 'start') API().startNow(); else if (act === 'resume') API().resume(); else if (act === 'now') API().now();
  }, true);

  // ───────── 로그아웃 창의 글(account.js가 보여 준다)
  function byeHtml(r, sure = false) {
    const stay = localList(r.local, true), wait = sayCount(r.wait) || (r.n ? `${r.n}건` : '');
    const warn = r.n || r.stuck ? `<div class="sy-why" style="margin-bottom:8px"><b>아직 계정에 저장되지 않은 것이 있어요${wait ? `: ${wait}` : ''}</b>${r.stuck ? '지금 쓰던 글은 이 브라우저에도 저장하지 못했어요. 내용을 복사해 둔 뒤 로그아웃해 주세요.' : '이 기기에 남겨 두면 다음에 같은 계정으로 로그인할 때 이어서 저장합니다.'}</div>` : '';
    if (sure) return `${warn}${stay.length ? `<p>이 기기에만 있는 것도 함께 지워집니다.</p>${ul(stay)}` : ''}<p>지우면 되돌릴 수 없습니다. 필요하면 먼저 백업해 주세요.</p>`;
    return `${warn}<p>로그아웃하면 이 계정의 자료는 이 브라우저 화면에서 보이지 않습니다. 저장된 자료는 기본으로 이 기기에 숨겨서 남겨 둡니다.</p><label class="sy-pick"><input type="checkbox" id="syErase"><span><b>이 기기에서도 지우기</b><br><span class="small muted">공용 컴퓨터라면 고르세요. 계정에 저장된 자료와 로그인 전 원본은 지우지 않습니다.</span></span></label>`;
  }
  return { paint, askUpload, cardHtml, aboutHtml, byeHtml, close: () => { if (box.open) finish('gone'); } };
}
