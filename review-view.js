// AI 모의 심사위원 화면. 두 가지를 분명히 나눈다.
//   ① 내 지원서(공고드림 지원서·파일·붙여넣은 글): 규칙 기반 점검. 이 브라우저 안에서만 계산하고 아무것도 보내지 않는다.
//   ② 가상 지원서 체험: 실제 Gemini. 서버에 준비된 가상 지원서와 고른 ID만 쓴다. 이 화면의 글은 보내지 않는다.
// 결과는 지원서와 따로 저장한다(doc.reviews). 지원서 본문은 사용자가 [반영]을 누른 문장만, 이전 내용을 남긴 뒤 바꾼다.
import { readForm, textBlocks, FormError, MAX, sizeText } from './form-read.js';
import { extract, extraOfForm } from './form-items.js';
import { diffText } from './assist-final.js';
import { measure, BY_NAME, keepPast, noticePieces } from './assist.js';
import { serverState, liveSend, AiError } from './ai-client.js';
import { visitor, access } from './assist-live-view.js';
import { DEMO_MODE, fixesOf, readReview, reviewRequest, reviewPrompt, tidyReview } from './review-ai.js';
import { sampleReview, SAMPLE_NOTE } from './review-demo.js';
import { answers } from './review-read.js';
import { checkNotice } from './notice-check.js';
import { criteriaOf, CRIT_NOTE, ruleReview, aiResult, compare, talkOf, swapSentence, reviewsOf, runsOf, putReview, dropReview, RUN_MAX, KIND } from './review.js';

const FAKE = '합격 여부나 실제 심사 결과를 예측하지 않습니다.', RULE = '지원서 기본 점검(규칙 기반)', ST = { ok: ['규칙에 걸린 곳 없음', 'fit'], fix: ['보완 필요', 'check'], hold: ['평가 보류', 'info'], good: ['잘 드러남', 'fit'], mid: ['일부 보완', 'check'], weak: ['보완 필요', 'bad'] };
const BY = { rule: RULE, ai: '실제 Gemini 모의 평가', sample: '준비된 예시 결과(실시간 AI 아님)' };
const copyOf = (x) => JSON.parse(JSON.stringify(x));

// H: { $, esc, clip, toast, ask, CANCEL, openSheet, closeSheet, newId, stamp, doc(), apps() → [{ id, title, mode, who, n }], app(id) → 지원서 사본 | null, ctx(지원서) → Promise, save(fn) → 저장됨, edit(id, items) → 저장됨, go(할 일, 값),
//      notices(모드) → Promise<{ items[{ id, title, sub, due(화면 글), key(찾을 글) }], basis, warn, virtual }>, notice(모드, id) → { id, title, url, when, virtual, u } | null, today() }
export function makeReviewView(H, root) {
  const { $, esc, clip, toast, ask } = H, tag = (t, c = '') => `<span class="md ${c}">${esc(t)}</span>`, now = () => new Date().toISOString();
  let V = { p: 'home' }, job = null, D = null;
  const q = (s) => root.querySelector(s), li = (l) => `<ul class="as-ul">${l.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const NONE = { facts: [], notice: [], conds: [] };
  const btn = (k, t, c = 'ghost', x = '') => `<button type="button" class="btn ${c}" data-rv="${k}"${x}>${t}</button>`, nav = (...b) => `<div class="as-nav">${b.join('')}</div>`;
  const h3 = (t) => `<h3 tabindex="-1">${t}</h3>`;

  function draw(top = false) {
    const y = window.scrollY, open = top ? null : [...root.querySelectorAll('details[data-k]')].filter((d) => d.open).map((d) => d.dataset.k), typed = top ? [] : [...root.querySelectorAll('textarea[data-to]')].filter((t) => t.value !== t.defaultValue).map((t) => [t.dataset.to, t.value]);
    root.innerHTML = ({ home, read, text, pick, crit, result, demo }[V.p] ?? home)();
    for (const d of root.querySelectorAll('details[data-k]')) if (open?.includes(d.dataset.k)) d.open = true;
    for (const [k, v] of typed) { const t = [...root.querySelectorAll('textarea[data-to]')].find((x) => x.dataset.to === k); if (t) t.value = v; }
    if (top) { window.scrollTo({ top: 0 }); q('h3')?.focus({ preventScroll: true }); } else window.scrollTo({ top: y });
  }
  const to = (p, x = {}) => { V = { ...V, ...x, p }; draw(true); };

  // ── 첫 화면
  function home() {
    const apps = H.apps(), old = reviewsOf(H.doc()).filter((r) => runsOf(r).length && (r.appId == null || apps.some((a) => a.id === r.appId))), on = serverState() === 'trial';
    return `<section class="box">${h3('무엇을 살펴볼까요')}<p>공고의 평가 기준에 맞춰 지원서를 살펴보고, 먼저 고칠 곳을 문장과 함께 알려 드립니다. ${FAKE}</p>
        <h4>내 지원서 점검 ${tag('규칙 기반 · AI 아님')}</h4><p class="hint">글자와 숫자로 찾을 수 있는 문제를 이 브라우저 안에서만 살펴봅니다. 지원서와 파일은 어디로도 보내지 않습니다. 글의 뜻을 평가하지는 못해 점수는 매기지 않습니다.</p>
        ${apps.length ? `<div class="field"><label for="rvApp">공고드림에서 쓴 지원서</label><div class="ed-re"><select id="rvApp">${apps.map((a) => `<option value="${esc(a.id)}">${esc(clip(a.title || '제목 없는 지원서', 50))} · ${esc(a.mode)} · 쓴 항목 ${a.n}개</option>`).join('')}</select>${btn('app', '이 지원서 점검', 'primary')}</div></div>` : '<p class="none">아직 공고드림에서 쓴 지원서가 없습니다. 다른 곳에서 쓴 글도 점검할 수 있습니다.</p>'}
        <div class="btn-row">${btn('out', '다른 곳에서 쓴 지원서 불러오기')}</div></section>
      <section class="box"><h3>가상 지원서로 AI 모의 심사 체험 ${tag('가상 자료만', 'v')}</h3><p class="hint">미리 준비한 가상 지원서를 실제 Gemini가 심사합니다. 내가 쓴 글은 쓰지 않습니다.${on ? '' : ' 지금은 AI 서버가 연결되지 않아 준비된 예시 결과만 볼 수 있습니다.'}</p><div class="btn-row">${btn('demo', '가상 기업', 'ghost', ' data-v="biz"')}${btn('demo', '가상 청년', 'ghost', ' data-v="youth"')}</div></section>
      ${old.length ? `<section class="box"><h3>지난 점검</h3><ul class="as-done">${old.map((r) => { const x = runsOf(r)[0]; return `<li data-r="${esc(r.id)}"><span><b>${esc(clip((r.appId ? apps.find((a) => a.id === r.appId)?.title : r.title) || '제목 없음', 60))}</b> ${tag(r.mode)} ${r.appId ? '' : tag('다른 곳에서 쓴 글')}<br><span class="none">${esc(H.stamp(x.at))} · ${runsOf(r).length}번 점검 · 찾은 곳 ${x.finds.length}곳</span></span><span>${btn('past', '결과 보기')} <button type="button" class="lnk red" data-rv="drop">기록 삭제</button></span></li>`; }).join('')}</ul></section>` : ''}`;
  }

  // ── 다른 곳에서 쓴 지원서: 파일·붙여넣기 → 질문과 답 확인
  function read() {
    return `<section class="box">${h3('다른 곳에서 쓴 지원서 불러오기')}<div class="as-opts" role="radiogroup" aria-label="지원서 종류">${['기업', '청년'].map((m) => `<label><input type="radio" name="rv-mode" data-in="mode" value="${m}"${V.mode === m ? ' checked' : ''}> ${m} 지원서</label>`).join('')}</div>
        <p class="hint">이미 답을 쓴 지원서를 불러오는 곳입니다. 답이 비어 있는 신청 양식은 [지원서 작성]의 [신청 양식 불러오기]를 써 주세요.</p>
        <h4>파일로 불러오기</h4><label class="btn primary fm-pick">파일 선택<input type="file" id="rvFile" class="sr" accept=".hwpx,.hwp,.docx,.pdf,.txt"${job ? ' disabled' : ''}></label><p class="hint">HWPX · HWP · DOCX · PDF(글자가 있는 것) · TXT, ${sizeText(MAX.file).replace('.0', '')}까지</p>
        <div data-state>${job ? `<p class="fm-state" role="status"><span class="fm-spin" aria-hidden="true"></span><span id="rvStep">${esc(job.say)}</span></p>${btn('stop', '읽기 취소')}` : V.err ? `<p class="as-warn" role="alert">${esc(V.err)}</p>` : ''}</div>
        <h4>글 붙여넣기</h4><div class="field"><label for="rvText">질문과 답이 함께 있는 글</label><textarea id="rvText" rows="9" maxlength="200000" spellcheck="false" placeholder="예)&#10;1. 지원 동기 (500자 이내)&#10;저는 …&#10;2. 활동 계획&#10;3월에 …">${esc(V.raw ?? '')}</textarea></div><div class="btn-row">${btn('paste', '붙여넣은 글에서 답변 찾기')}</div>
        <p class="privacy">파일과 글은 이 브라우저 안에서만 읽습니다. 원본 파일은 저장하거나 보내지 않습니다.</p></section>${nav(btn('home', '처음으로'))}`;
  }
  function took(blocks, name) {
    const r = answers(blocks); if (!r.items.length) { V.err = '읽을 수 있는 질문과 답을 찾지 못했습니다. 글을 직접 붙여넣어 주세요.'; draw(); return; }
    const all = extraOfForm(extract(blocks));
    to('text', { err: '', rid: null, appId: null, notice: null, skip: false, again: '', title: name.replace(/\.[^.]+$/, '').slice(0, 100) || '불러온 지원서', blank: r.blank, about: r.about, odd: r.odd, extra: all, items: r.items.map((x) => ({ id: H.newId('ri:'), key: null, ...x })), text: '', use: 'auto' });
  }
  function text() { // 찾은 질문과 답을 사용자가 확인·수정
    const on = V.items.filter((x) => x.on).length;
    return `<section class="box">${h3('질문과 답이 맞는지 확인해 주세요')}<p class="hint">정해진 규칙으로 나눈 것이라 틀릴 수 있습니다. 체크한 항목만 점검합니다. 이름·연락처 같은 기본정보는 처음부터 빼 두었습니다.</p>
        ${V.blank ? `<p class="as-warn" role="alert">답이 거의 없는 빈 양식으로 보입니다. 새로 쓰려면 [신청 양식 불러오기]를 이용해 주세요.</p><div class="btn-row">${btn('toform', '지원서 작성으로 가기')}</div>` : ''}${V.about ? '<p class="as-warn" role="alert">지원서가 아니라 공고문으로 보입니다. 파일이 맞는지 확인해 주세요.</p>' : ''}${V.odd ? '<p class="as-warn">항목 제목을 찾지 못해 전체를 한 항목으로 두었습니다. 필요하면 항목을 더해 나누어 주세요.</p>' : ''}
        <div class="field"><label for="rvTitle">점검 이름</label><input type="text" id="rvTitle" maxlength="100" autocomplete="off" data-in="title" value="${esc(V.title)}"></div></section>
      ${V.items.map((x, i) => `<section class="box rv-it" data-i="${i}"><label class="rv-on"><input type="checkbox" data-in="on"${x.on ? ' checked' : ''}> 점검하기 ${x.why ? tag(x.why === '기본정보' || /안내/.test(x.why) ? x.why : `개인정보로 보임: ${x.why}`) : ''}</label>
        <div class="field"><label>질문·항목 제목<input type="text" data-in="t" maxlength="500" autocomplete="off" value="${esc(x.title)}"></label></div><div class="field"><label>내가 쓴 답<textarea data-in="a" rows="${Math.min(8, Math.max(2, Math.ceil(x.text.length / 60)))}" maxlength="20000" spellcheck="false">${esc(x.text)}</textarea></label></div>
        <div class="row2"><div class="field"><label>분량 제한(${esc(BY_NAME[x.by] ?? BY_NAME.char)})<input type="text" inputmode="numeric" maxlength="6" data-in="limit" value="${x.limit ?? ''}" placeholder="없으면 비워 두기" autocomplete="off"></label></div><div class="field"><label class="rv-on"><input type="checkbox" data-in="need"${x.need ? ' checked' : ''}> 필수 항목</label></div></div>
        <div class="fm-acts">${i ? '<button type="button" class="lnk" data-rv="join">위 항목의 답에 붙이기</button>' : ''}<button type="button" class="lnk red" data-rv="cut">빼기</button></div></section>`).join('')}
      <div class="btn-row">${btn('add', '항목 더하기')}</div>${nav(btn('out', '이전'), btn('next', V.notice ? '다음: 평가 기준 확인' : '다음: 공고 연결', 'primary', on ? '' : ' disabled'))}`;
  }

  // ── 공고 연결(다른 곳에서 쓴 지원서만). 고른 공고는 이 화면에서만 기억하고 저장하지 않는다. 결과의 기준 이름에 공고명만 남긴다
  const LINK = ' · 연결한 공고: ', linkedOf = (r) => { const t = String(r?.crits?.label ?? ''), i = t.indexOf(LINK); return i < 0 ? '' : t.slice(i + LINK.length); };
  const ctxOut = () => (V.notice ? { ...NONE, notice: noticePieces(V.notice.u), docs: String(V.notice.u.documents ?? ''), url: V.notice.url } : NONE);
  const flatQ = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, '');
  const lost = () => (V.appId || V.notice || V.skip ? '' : linkedOf(V.runs?.[0])); // 지난 점검에 공고를 연결했는데 지금은 고르지 않은 상태
  function pick() {
    const L = V.pool;
    return `<section class="box">${h3('어느 공고에 낼 지원서인가요')}${V.again ? `<p class="as-warn" role="alert" data-again><b>공고를 다시 골라 주세요.</b> 연결한 공고는 저장하지 않아, 다시 점검하려면 한 번 더 골라야 합니다.<br>지난 점검의 공고: ${esc(V.again)}</p>` : ''}
        <p class="hint">공고를 고르면 신청 기간·지원 금액·제출 서류처럼 공고에서 확인되는 내용과 견주어 봅니다. 첨부파일은 읽지 않습니다.</p>
        ${!L ? '<p class="fm-state" role="status"><span class="fm-spin" aria-hidden="true"></span><span>공고를 불러오는 중…</span></p>' : `${L.warn ? `<p class="as-warn">${esc(L.warn)}</p>` : ''}<div class="field"><label for="rvQ">공고 찾기</label><input type="search" id="rvQ" maxlength="200" autocomplete="off" placeholder="공고명·기관·분야 검색" value="${esc(V.q ?? '')}"></div><p class="none">${esc(L.basis)}</p><div data-picks>${picks()}</div>`}</section>
      ${nav(btn(V.rid ? 'toresult' : 'totext', '이전'), btn('skip', '공고 없이 점검하기'))}`;
  }
  function picks() {
    const words = (V.q ?? '').trim().split(/\s+/).filter(Boolean).map(flatQ), l = V.pool.items.filter((x) => words.every((w) => x.key.includes(w))), n = V.max ?? 10;
    return `<p class="none" role="status">${l.length.toLocaleString()}건</p>${l.length ? `<div class="pk-go">${l.slice(0, n).map((x) => `<button type="button" class="btn ghost" data-rv="link" data-v="${esc(x.id)}"><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><span>${esc(x.due)}</span></button>`).join('')}</div>${l.length > n ? `<div class="btn-row">${btn('more', `공고 더 보기 (${(l.length - n).toLocaleString()}건 남음)`)}</div>` : ''}` : '<p class="none">찾는 말이 들어 있는 공고가 없습니다. 낱말을 줄이거나 바꿔 보세요. 신청이 끝나 목록에서 빠진 공고는 찾을 수 없습니다.</p>'}`;
  }
  async function toPick(again = '') {
    to('pick', { err: '', again, q: again ? again.replace(/^「|」$/g, '') : '', max: 10, pool: null });
    const mode = V.mode, L = await H.notices(mode); if (V.p !== 'pick' || V.mode !== mode) return;
    V.pool = { ...L, items: L.items.map((x) => ({ ...x, key: flatQ(x.key) })) }; if (V.q && !V.pool.items.some((x) => V.q.trim().split(/\s+/).map(flatQ).every((w) => x.key.includes(w)))) V.q = ''; draw(); // 지난 공고가 목록에 없으면 처음부터 찾게 한다
  }
  const noticeLine = (n) => `<b>${esc(n.title)}</b>${n.virtual ? ` ${tag('가상 공고', 'v')}` : ''}${n.url ? ` <a class="lnk" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">공고 원문 ↗</a>` : ''}`;
  const NST = { ok: ['확인됨', 's2'], ask: ['확인 필요', ''], bad: ['어긋남', 'v'] };
  function noticeHtml(r) { // 공고와 견주기: 점검한 글과 지금 고른 공고로 그때그때 계산한다(저장하지 않는다)
    const rows = checkNotice(itemsNow().map((it) => ({ ...it, text: r.texts[it.id] ?? '' })), V.notice.u, H.today()), n = (k) => rows.filter((x) => x.st === k).length;
    return `<section class="box" data-notice><h3>공고와 견주기 ${tag('규칙 기반 · AI 아님')}</h3><p>${noticeLine(V.notice)}</p><p class="none">${esc(V.notice.when)} · 첨부파일은 읽지 않았습니다. 확인됨 ${n('ok')} · 확인 필요 ${n('ask')} · 어긋남 ${n('bad')}</p>
      <dl class="as-dl">${rows.map((x) => `<div class="as-row" data-nk="${x.k}"><dt>${esc(x.label)}</dt><dd>${tag(...NST[x.st])} ${esc(x.why)}${x.quotes.length ? `<blockquote class="rv-q">${x.quotes.slice(0, 5).map((t) => esc(clip(t, 400))).join('<br>')} <span class="none">공고에 적힌 글</span></blockquote>` : ''}${x.mine.map((m) => `<blockquote class="rv-q">“${esc(clip(m.quote, 200))}” <span class="none">지원서 · ${esc(clip(m.title, 40))}</span></blockquote>`).join('')}</dd></div>`).join('')}</dl></section>`;
  }

  // ── 평가 기준 확인
  const target = () => (V.appId ? H.app(V.appId) : { mode: V.mode, items: V.items.filter((x) => x.on && (x.title.trim() || x.text.trim())), form: { extra: [] } });
  const critNow = (app = V.app) => criteriaOf(app, V.ctx, { text: V.text, extra: V.extra, use: V.use, linked: !V.appId && !!V.notice });
  function crit() {
    const c = critNow(), full = c.list.reduce((n, x) => n + (x.score ?? 0), 0);
    return `<section class="box">${h3('어떤 기준으로 볼까요')}<p class="hint">점검할 지원서: <b>${esc(clip(V.title, 80))}</b></p>${V.appId ? '' : `<p data-linked>연결한 공고: ${V.notice ? noticeLine(V.notice) : '없음'} <button type="button" class="lnk" data-rv="relink">${V.notice ? '공고 바꾸기' : '공고 고르기'}</button></p>`}<div class="as-opts" role="radiogroup" aria-label="평가 기준">${[['form', '불러온 문서의 기준'], ['user', '내가 적은 기준'], ['own', '공고드림 자체 기준'], ...(c.can.none ? [['none', '확인 필요로 두기']] : [])].map(([k, t]) => `<label><input type="radio" name="rv-use" data-in="use" value="${k}"${c.kind === k ? ' checked' : ''}${c.can[k] ? '' : ' disabled'}> ${t}${c.can[k] ? '' : ' (없음)'}</label>`).join('')}</div>
        <p class="${['own', 'none'].includes(c.kind) ? 'as-warn' : 'hint'}" data-critnote><b>${esc(c.label)}</b> · ${esc(CRIT_NOTE[c.kind])}</p>${critList(c)}
        ${c.kind !== 'own' && c.sum != null && c.sum !== 100 ? `<p class="as-warn">적힌 배점을 더하면 ${full}점입니다. 빠진 기준이 없는지 확인해 주세요.</p>` : ''}${c.skipped.length ? `<p class="none">이 지원서와 관련이 없어 뺀 기준: ${esc(c.skipped.map((s) => `${s.name}(${s.why})`).join(', '))}</p>` : ''}${c.notes.length ? `<p class="none">함께 적혀 있던 내용(합계·가점 등): ${esc(clip(c.notes.join(' / '), 400))}</p>` : ''}</section>
      <section class="box"><h3>공고의 평가 기준 넣기<span class="opt">선택</span></h3><div class="field"><label for="rvCrit">공고에 적힌 기준을 한 줄에 하나씩</label><textarea id="rvCrit" rows="4" maxlength="6000" spellcheck="false" placeholder="예) 사업의 필요성 30점: 해결하려는 문제가 분명한가">${esc(V.text)}</textarea></div><div class="btn-row">${btn('usetext', '적은 기준 쓰기')}<label class="btn ghost fm-pick">공고 파일에서 찾기<input type="file" id="rvCritFile" class="sr" accept=".hwpx,.hwp,.docx,.pdf,.txt"${job ? ' disabled' : ''}></label></div><div data-state>${job ? `<p class="fm-state" role="status"><span class="fm-spin" aria-hidden="true"></span><span id="rvStep">${esc(job.say)}</span></p>` : V.err ? `<p class="as-warn" role="alert">${esc(V.err)}</p>` : ''}</div></section>
      ${nav(btn(V.appId || V.rid ? 'home' : 'totext', '이전'), btn('run', '지원서 기본 점검하기', 'primary'))}`;
  }
  const critList = (c) => `<ul class="as-ul rv-crit">${c.list.map((x) => `<li><b>${esc(x.name)}</b>${x.score != null ? ` · 배점 ${x.score}점` : c.kind === 'own' ? '' : ' · 배점 적혀 있지 않음'}${x.text ? `<br><span class="none">${esc(clip(x.text, 200))}</span>` : ''}</li>`).join('')}</ul>`;

  // ── 결과
  const rec = () => reviewsOf(H.doc()).find((r) => r.id === V.rid) ?? null;
  const itemsNow = () => (V.appId ? H.app(V.appId, true)?.items : rec()?.items ?? V.items) ?? [];
  function run() {
    const app = target(); if (!app) return; V.app = app;
    const c = critNow(app), at = now(), r = ruleReview(app, V.ctx, c, { id: H.newId('rr:'), now: at }), old = V.rid ? rec() : V.appId ? reviewsOf(H.doc()).find((x) => x.appId === V.appId) : null, id = old?.id ?? H.newId('rv:');
    r.talk = talkOf(V.ctx);
    if (!V.appId && V.notice) { r.crits = { ...c, label: `${c.label}${LINK}「${clip(V.notice.title, 150)}」` }; if (c.kind === 'none') r.docs.unknown.push('평가 기준: 받아온 공고 정보에 없습니다. 공고 원문이나 첨부파일에서 확인해 주세요.'); } // 이미 있는 칸에 공고명만 남긴다(저장 항목을 늘리지 않는다)
    const body = { id, mode: app.mode, appId: V.appId ?? null, title: V.title, at, ...(V.appId ? {} : { items: copyOf(app.items).map(({ on, why, ...x }) => x) }), crits: V.text, use: V.use, extra: (V.extra ?? []).filter((x) => x.k === 'crit').slice(0, 60), runs: [r, ...runsOf(old)].slice(0, RUN_MAX) };
    const ok = H.save((d) => putReview(d, body));
    if (!V.appId) V.items = copyOf(body.items);
    to('result', { rid: id, runs: body.runs, at: 0, was: 1 });
    if (!ok) toast('점검 결과를 저장하지 못했습니다. 이 화면에서만 볼 수 있습니다. 지원서는 그대로입니다.', true);
  }
  const quoteHtml = (x) => (x.quote ? `<blockquote class="rv-q">“${esc(clip(x.quote, 300))}” <span class="none">${esc(x.title)}</span></blockquote>` : '');
  function sum(r) {
    const bad = r.finds.filter((x) => x.level === 'bad').length, hold = r.rows.filter((x) => x.state === 'hold').length;
    return `<section class="box" data-sumbox>${h3(`종합 결과 ${tag(BY[r.by], r.by === 'ai' ? 's2' : '')}`)}<p class="hint">${r.by === 'ai' ? `AI로 생성됨 · 참고용 · 최종 판단은 담당자. ${FAKE}` : r.by === 'sample' ? `${SAMPLE_NOTE} ${FAKE}` : `AI가 평가한 결과가 아닙니다. ${FAKE}`}</p>
      <p class="rv-score">${r.score ? `<b>모의 점수 ${r.score.got} / ${r.score.max}점</b> <span class="none">기준별 점수를 그대로 더한 값입니다.</span>` : `<b>점수: 평가 보류</b> <span class="none">${esc(r.hold)}</span>`}</p><p class="none">기준: ${esc(r.crits.label)} · ${esc(H.stamp(r.at))}</p>
      <ul class="dr-sum"><li class="${bad ? 'bad' : ''}"><b>${bad}</b><span>분명히 어긋남</span></li><li><b>${r.finds.length - bad}</b><span>확인·보완</span></li><li class="${r.empty.length ? 'bad' : ''}"><b>${r.empty.length}</b><span>필수 미작성</span></li><li><b>${hold}</b><span>평가 못 한 기준</span></li></ul>
      <p>${esc(r.say || '총평을 받지 못했습니다.')}</p>
      <h4>먼저 고칠 곳</h4>${r.first.length ? `<ol class="as-ul" data-first>${r.first.map((x) => `<li><b>${esc(x.title)}</b> ${esc(x.what)}<br><span class="none">→ ${esc(x.how)}</span></li>`).join('')}</ol>` : `<p class="none">${r.by === 'rule' ? '규칙에 걸린 곳이 없습니다.' : '먼저 고치라고 한 곳이 없습니다.'}</p>`}
      <h4>${r.by === 'rule' ? '정보가 잘 드러난 항목' : '가장 잘 쓴 부분'}</h4>${r.best ? `${quoteHtml(r.best)}<p>${esc(r.best.why)}</p>` : '<p class="none">고를 만한 근거를 찾지 못했습니다.</p>'}
      ${r.empty.length ? `<h4>쓰지 않은 필수 항목</h4>${li(r.empty)}` : ''}${hold ? `<h4>평가하지 못한 기준</h4>${li(r.rows.filter((x) => x.state === 'hold').map((x) => `${x.name}: ${x.hold ?? '근거가 부족합니다.'}`))}` : ''}</section>`;
  }
  const box = (k, t, n, body) => `<details class="box dr" data-k="${k}"><summary><h3>${t}</h3><span class="none">${esc(n)}</span></summary>${body}</details>`;
  const rowsHtml = (r) => box('rows', '기준별 상세', `${r.rows.length}개`, r.crits.kind === 'none' ? '<p class="none">확인 필요: 공고의 평가 기준을 찾지 못해 기준별로 살펴보지 않았습니다. [기준 바꾸기]에서 원문의 기준을 넣을 수 있습니다.</p>' : r.rows.map((x) => `<div class="rv-row"><h4>${esc(x.name)} <span class="md ${ST[x.state][1] === 'bad' ? 'v' : ''}">${esc(ST[x.state][0])}</span></h4><p class="none">${x.max != null ? `배점 ${x.max}점 · 모의 점수 ${x.score != null ? `${x.score}점` : '평가 보류'}` : '배점 없음 · 점수를 매기지 않음'}</p>
      ${x.quotes.length ? `<p><b>확인한 문장</b></p>${x.quotes.map(quoteHtml).join('')}` : `<p class="none">${esc(x.hold ?? '근거 문장이 없습니다.')}</p>`}${x.good.length ? `<p><b>좋은 점</b></p>${li(x.good)}` : ''}${x.bad.length ? `<p><b>감점될 수 있는 점</b></p>${li(x.bad)}` : ''}${x.how.length ? `<p><b>고치는 방법</b></p>${li(x.how)}` : ''}</div>`).join(''));
  function findsHtml(r) { // 문장별 피드백. 내 지원서면 고쳐서 반영할 수 있다
    const mine = r.by === 'rule' && V.p === 'result' && V.at === 0, its = mine ? itemsNow() : [];
    return box('finds', '문장별 의견과 고치기', `${r.finds.length}곳`, `${mine ? '<p class="hint">고친 문장은 [이 문장 반영]을 눌러야 지원서에 들어갑니다. 바꾸기 전 글은 남겨 두어 되돌릴 수 있습니다.</p>' : r.by === 'rule' ? '<p class="hint">지난 결과는 보기만 할 수 있습니다.</p>' : '<p class="hint">AI의 제안은 보기만 합니다. 체험 글은 준비된 개선안을 골라서만 바꿀 수 있습니다.</p>'}${r.finds.length ? r.finds.map((x) => {
      const it = its.find((y) => y.id === x.itemId), done = V.done?.[x.key], can = mine && x.quote && it?.text.includes(x.quote);
      return `<div class="rv-row" data-f="${esc(x.key)}"><p>${tag(x.level === 'bad' ? '분명히 어긋남' : '확인 필요', x.level === 'bad' ? 'v' : '')} <b>${esc(KIND[x.kind] ?? 'AI 의견')}</b> · ${esc(x.title)}</p>${x.quote ? quoteHtml({ ...x, title: '' }) : ''}<p>${esc(x.why)}</p>${x.how ? `<p class="none">→ ${esc(x.how)}</p>` : ''}
        ${done ? `<div class="df"><del>${esc(x.quote)}</del>${done.to ? `<br><ins>${esc(done.to)}</ins>` : ' <span class="none">(지움)</span>'}</div><p>${tag('지원서에 반영함', 's2')} <button type="button" class="lnk" data-rv="undo">되돌리기</button></p>` : can ? `<div class="field"><label>${x.to === '' ? '제안: 이 문장 지우기 (비워 두면 지웁니다)' : x.to ? '제안 문장 (고쳐 쓸 수 있습니다)' : '직접 고칠 문장'}<textarea data-to="${esc(x.key)}" rows="2" maxlength="5000" spellcheck="false">${esc(x.to ?? x.quote)}</textarea></label></div><div class="fm-acts"><button type="button" class="btn ghost" data-rv="fix">이 문장 반영</button></div>` : mine && x.quote ? '<p class="none">지금 지원서에는 이 문장이 그대로 있지 않습니다. 다시 점검해 주세요.</p>' : ''}${x.to !== undefined && !mine && x.to ? `<p><b>제안</b> ${esc(x.to)}</p>` : ''}${mine && V.appId && it ? '<button type="button" class="lnk" data-rv="item">지원서에서 이 항목 열기</button>' : ''}</div>`;
    }).join('') : '<p class="none">찾은 곳이 없습니다.</p>'}${mine ? backHtml(r, its) : ''}`);
  }
  const backHtml = (r, its) => { const l = its.filter((it) => typeof r.texts[it.id] === 'string' && r.texts[it.id] !== it.text); return l.length ? `<h4>점검할 때의 글로 되돌리기</h4><p class="hint">지금 글은 지우지 않고 이전 내용에 남깁니다.</p>${l.map((it) => `<div class="fm-acts"><button type="button" class="btn ghost" data-rv="back" data-v="${esc(it.id)}">${esc(clip(it.title, 40))} 되돌리기</button></div>`).join('')}` : ''; };
  const docsHtml = (r) => { const d = r.docs; return d ? box('docs', '서류·서명과 확인하지 못한 것', '직접 확인', `${d.list.length ? `<h4>제출 서류</h4>${li(d.list.map((x) => `${clip(x.text, 300)} (${x.from})`))}` : ''}${d.sign.length || d.consent.length ? `<h4>서명·동의</h4>${li([...d.sign, ...d.consent].map((t) => clip(t, 200)))}` : ''}${d.pages.length ? `<h4>쪽수 제한</h4>${li(d.pages.map((x) => `${x.title}: ${x.why}`))}` : ''}${d.unknown.length ? `<h4>확인하지 못한 것</h4>${li(d.unknown)}` : ''}`) : ''; };
  const diff = (a, b) => `<div class="df">${diffText(a, b).map((x) => (x.t === 'same' ? esc(x.text) : x.t === 'add' ? `<ins>${esc(x.text)}</ins>` : `<del>${esc(x.text)}</del>`)).join('')}</div>`;
  function cmpHtml(runs, at, was) {
    const r = runs[at], l = runs.map((x, i) => [x, i]).filter(([, i]) => i > at); if (!l.length) return ''; const o = runs[was > at ? was : at + 1] ?? l[0][0], c = compare(o, r), title = (k) => V.titles?.[k] ?? r.rows.flatMap((x) => x.quotes).find((x) => x.itemId === k)?.title ?? r.finds.find((x) => x.itemId === k)?.title ?? o.finds.find((x) => x.itemId === k)?.title ?? '항목', name = (x) => `${KIND[x.kind] ?? 'AI 의견'} · ${x.title}${x.quote ? ` “${clip(x.quote, 60)}”` : ''}`;
    return box('cmp', '이전 결과와 비교', `해결 ${c.solved.length} · 남음 ${c.left.length}`, `<div class="field"><label>비교할 결과<select data-in="was">${l.map(([x, i]) => `<option value="${i}"${x === o ? ' selected' : ''}>${esc(H.stamp(x.at))} · ${esc(BY[x.by])}</option>`).join('')}</select></label></div>
      <p data-cmpscore>${c.score ? `<b>모의 점수 ${c.score[0].got} → ${c.score[1].got}점</b> <span class="none">같은 기준 · 같은 방식으로 평가한 결과입니다. AI의 점수는 같은 글이어도 조금 달라질 수 있습니다.</span>` : c.same ? '점수가 없어 찾은 문제로만 비교합니다.' : '평가 기준이나 방식이 달라 점수는 비교하지 않습니다.'}</p>
      ${c.solved.length ? `<h4>해결한 문제 ${c.solved.length}개</h4>${li(c.solved.map(name))}` : ''}${c.left.length ? `<h4>남은 문제 ${c.left.length}개</h4>${li(c.left.map(name))}` : ''}${c.fresh.length ? `<h4>새로 찾은 문제 ${c.fresh.length}개</h4>${li(c.fresh.map(name))}` : ''}
      ${c.rows.length ? `<h4>기준별 변화</h4>${li(c.rows.map((x) => `${x.name}: ${ST[x.a.state]?.[0] ?? '-'}${x.a.score != null ? ` ${x.a.score}점` : ''} → ${ST[x.b.state][0]}${x.b.score != null ? ` ${x.b.score}점` : ''}`))}` : ''}
      <h4>바뀐 글</h4>${c.changed.length ? c.changed.map((x) => `<p><b>${esc(title(x.id))}</b></p>${diff(x.a, x.b)}`).join('') : '<p class="none">글이 바뀌지 않았습니다.</p>'}`);
  }
  const qsHtml = (r) => box('qs', '면접·발표 연습 질문', `${r.qs.length}개 · 선택`, `<p class="hint">연습용으로 만든 질문이며 실제 면접 질문이 아닙니다. ${r.by !== 'rule' ? '서류 심사만 있는 공고라면 건너뛰어도 됩니다.' : r.talk ? `공고 정보에 '${esc(r.talk)}'라는 말이 있습니다. 실제 절차는 원문에서 확인해 주세요.` : '받아온 정보에서 면접이나 발표 심사를 찾지 못했습니다. 서류 심사만 있는 공고라면 건너뛰어도 됩니다.'}</p>${r.qs.map((x, i) => `<div class="rv-row"><p><b>${i + 1}. ${esc(x.q)}</b></p><p class="none">묻는 이유: ${esc(x.why)}</p>${x.include?.length ? `<p>답변에 넣을 것: ${esc(x.include.join(', '))}</p>` : ''}${x.prepare?.length ? `<p>준비할 자료: ${esc(x.prepare.join(', '))}</p>` : ''}</div>`).join('') || '<p class="none">만든 질문이 없습니다.</p>'}`);
  const parts = (runs, at, was) => { const r = runs[at]; return sum(r) + (r.cut ? `<p class="none">지원서에 없는 문장이나 숫자가 섞인 AI의 답 ${r.cut}곳을 버렸습니다.</p>` : '') + rowsHtml(r) + findsHtml(r) + docsHtml(r) + cmpHtml(runs, at, was) + qsHtml(r); };
  function result() {
    V.titles = Object.fromEntries(itemsNow().map((it) => [it.id, it.title]));
    const changed = V.at === 0 && itemsNow().some((it) => (V.runs[0].texts[it.id] ?? '') !== (it.text.trim() ? it.text : ''));
    return `<p class="hint"><b>${esc(clip(V.title, 80))}</b>${V.runs.length > 1 ? ` · <label>결과 고르기 <select data-in="at">${V.runs.map((x, i) => `<option value="${i}"${i === V.at ? ' selected' : ''}>${esc(H.stamp(x.at))}${i ? '' : ' (최신)'}</option>`).join('')}</select></label>` : ''}</p>${changed ? '<p class="as-warn" role="status" data-changed>점검한 뒤 지원서가 바뀌었습니다. 다시 점검하면 이전 결과와 비교할 수 있습니다.</p>' : ''}${lost() ? `<div class="as-warn" role="status" data-lost><b>다시 점검하려면 공고를 다시 골라 주세요.</b> 연결한 공고는 저장하지 않습니다. 지난 점검의 공고: ${esc(lost())}<div class="btn-row">${btn('relink', '공고 다시 고르기')}</div></div>` : ''}
      ${!V.appId && V.notice && V.at === 0 ? noticeHtml(V.runs[0]) : ''}${parts(V.runs, V.at, V.was)}${V.appId ? '' : `<div class="btn-row">${btn('copy', '고친 글 전체 복사')}${btn('edit', '글 직접 고치기')}</div>`}${nav(btn('home', '처음으로'), btn('tocrit', '기준 바꾸기'), btn('again', '다시 점검', 'primary'))}`;
  }

  // ── 가상 체험: 글은 준비된 개선안으로만 바뀐다. 저장하지 않는다
  const choice = () => readReview({ demo: D.demo, crit: D.crit, fixes: D.fixes }), pack = (id = 'live') => { const c = choice(); return { choice: c, ...reviewRequest(c, id) }; };
  const leftText = () => (D.left ? `오늘 남은 횟수: 나 ${D.left.user}번 · 전체 ${D.left.total}번 (한국시간 ${new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(D.left.reset))}에 다시 채워집니다)` : '초안 만들기 체험과 하루 횟수를 함께 씁니다.');
  const keepLeft = (x) => { if (x && Number.isInteger(x.user) && Number.isInteger(x.total) && !Number.isNaN(Date.parse(x.reset))) D.left = { user: x.user, total: x.total, reset: x.reset }; };
  function demo() {
    const p = pack(), on = serverState() === 'trial', busy = !!job, r = D.runs[0], mark = JSON.stringify(p.choice), dis = busy ? ' disabled' : '';
    return `<p class="as-demo as-live" role="note">가상 지원서 체험입니다. 회사·사람·공고는 모두 가상이고 결과는 저장하지 않습니다.</p>
      <div class="ed-way">${btn('demo', '가상 기업', 'ghost', ` data-v="biz" aria-pressed="${D.demo === 'biz'}"${dis}`)}${btn('demo', '가상 청년', 'ghost', ` data-v="youth" aria-pressed="${D.demo === 'youth'}"${dis}`)}</div>
      <section class="box">${h3('심사할 가상 지원서')}<p class="hint">[AI와 함께 작성] 체험에서 만든 초안과는 <b>다른 글</b>입니다. 고칠 곳을 일부러 남겨 둔 심사 연습용 지원서이며, 아래에 보이는 글이 그대로 심사 대상입니다. 직접 적은 글은 넣을 수 없습니다.</p>
        <h4>평가 기준</h4><div class="as-opts" role="radiogroup" aria-label="평가 기준">${[['notice', '가상 공고의 기준·배점'], ['own', '공고드림 자체 기준(배점 없음)']].map(([k, t]) => `<label><input type="radio" name="rv-crit" data-in="crit" value="${k}"${D.crit === k ? ' checked' : ''}${dis}> ${t}</label>`).join('')}</div>${critList({ kind: D.crit === 'own' ? 'own' : 'form', list: p.crits })}
        <h4>반영할 개선안<span class="opt">골라서 다시 평가해 보세요</span></h4><ul class="check-list">${fixesOf(D.demo).map((f) => `<li><label><input type="checkbox" data-in="fix" value="${f.id}"${D.fixes.includes(f.id) ? ' checked' : ''}${dis}><span>${esc(p.doc.items.find((x) => x.id === f.itemId).title)}: ${esc(f.why)}</span></label></li>`).join('')}</ul>
        <details class="more" data-k="doc"><summary><span>지원서 글 보기 (${p.doc.items.length}개 항목)</span><span class="arrow">▸</span></summary><div class="inner">${p.doc.items.map((it) => { const f = fixesOf(D.demo).filter((x) => x.itemId === it.id && D.fixes.includes(x.id)); let h = esc(it.text); for (const x of f) h = h.replace(esc(x.to), (m) => `<ins>${m}</ins>`); return `<h4>${esc(it.title)}</h4><div class="txt" data-doc="${it.id}">${h}</div>`; }).join('')}</div></details></section>
      <section class="box"><h3>모의 심사 받기</h3>${on ? '' : `<p class="as-warn">${esc(new AiError('setup').message)} 준비된 예시와 기본 점검은 쓸 수 있습니다.</p>`}${D.err ? `<p class="as-warn" role="alert" data-err>${esc(D.err)}</p>` : ''}${busy ? `<p class="fm-state" role="status"><span class="fm-spin" aria-hidden="true"></span><span>Gemini가 심사하는 중입니다. 1분쯤 걸릴 수 있습니다.</span></p>${btn('stop', '기다리지 않고 멈추기')}` : `<div class="btn-row">${btn('rule', '기본 점검(규칙) 결과 보기')}${btn('live', on ? '실제 AI로 모의 심사 받기' : '실제 AI 모의 심사 (연결 전)', 'ghost', on ? '' : ' disabled')}</div><p class="none">실제 AI 심사는 시연용 접근 코드가 필요합니다.</p>`}<p class="none" data-left>${esc(leftText())}</p></section>
      ${r ? `${r.mark !== mark ? '<p class="as-warn" data-changed>고른 내용이 바뀌었습니다. 아래는 바꾸기 전 글의 결과입니다.</p>' : ''}<div data-res>${(V.titles = Object.fromEntries(p.doc.items.map((it) => [it.id, it.title])), parts(D.runs, 0, D.was ?? 1))}</div>` : ''}
      ${nav(btn('home', '체험 닫기', 'ghost', dis), btn('sample', '준비된 예시 결과 보기', 'primary', dis))}`;
  }
  const addRun = (r) => { D.runs = [{ ...r, mark: JSON.stringify(choice()) }, ...D.runs].slice(0, RUN_MAX); D.was = Math.max(1, D.runs.findIndex((x, i) => i && x.key === r.key && x.by === r.by)); D.err = ''; draw(); q('[data-sumbox]')?.scrollIntoView({ block: 'start' }); };
  function sheet() { // 보내기 전 미리보기와 동의
    const p = pack(), c = p.choice;
    H.openSheet('rv-live', '보낼 자료 확인 · AI 모의 심사 체험', `<p class="ed-note">가상 자료만 보냅니다. 실제 지원서·프로필·파일과 이 화면에 적은 글은 보내지 않습니다.</p><h4>이 화면에서 서버로 보내는 것</h4><dl class="as-dl">${[['가상 자료', `가상 ${DEMO_MODE[c.demo]}`], ['평가 기준', c.crit === 'notice' ? '가상 공고의 기준·배점' : '공고드림 자체 기준'], ['반영한 개선안', `${c.fixes.length}개`]].map(([a, b]) => `<div class="as-row"><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl><p class="none">접근 코드와, 하루 횟수를 세기 위한 이 브라우저의 무작위 번호도 함께 보냅니다.</p>
      <details class="more" id="rvSrc"><summary><span>서버가 Gemini에 전달하는 가상 지원서 전체</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-ul">${p.req.notice.map((n) => `<li><b>${esc(n.label)}</b>: ${esc(n.text)}</li>`).join('')}</ul>${p.req.items.map((it) => `<h4>${esc(it.title)}</h4><div class="txt wrap-all">${esc(it.text)}</div>`).join('')}</div></details><details class="more"><summary><span>AI에 함께 주는 심사 규칙 보기</span><span class="arrow">▸</span></summary><div class="inner"><div class="txt wrap-all">${esc(reviewPrompt(p.req).system)}</div></div></details>
      <h4>확인과 동의</h4><p class="none">받는 곳: Google Gemini API(무료 등급). 무료 등급에서는 보낸 내용과 AI의 답을 Google이 서비스 개선에 쓸 수 있고 사람이 볼 수 있어, 가상 자료만 보냅니다.</p>
      <div class="inline"><label><input type="checkbox" id="rvAdult"> 만 18세 이상입니다</label></div><div class="inline"><label><input type="checkbox" id="rvOk"> 위의 가상 자료를 Google Gemini에 보내는 데 동의합니다</label></div><div class="field"><label for="rvCode">시연용 접근 코드</label><input type="password" id="rvCode" maxlength="100" autocomplete="off" spellcheck="false" value="${esc(access.code)}" placeholder="담당자에게 받은 코드"></div>
      <p class="none"><span id="rvLeft" role="status">${esc(leftText())}</span></p><div class="btn-row"><button type="button" class="btn ghost" id="rvSee">남은 횟수 확인</button></div><p class="none">누를 때마다 1번으로 셉니다. 보낸 뒤 멈추거나 AI가 실패해도 이미 부른 횟수는 돌아오지 않습니다.</p>
      <div class="actions"><button type="button" class="btn primary" id="rvGo" disabled>실제 AI로 모의 심사 받기</button><button type="button" class="btn ghost" id="rvNo">닫기 · 보내지 않음</button></div>`);
    const ready = () => { $('rvGo').disabled = !$('rvAdult').checked || !$('rvOk').checked || !$('rvCode').value.trim(); };
    for (const id of ['rvAdult', 'rvOk']) $(id).addEventListener('change', ready); $('rvCode').addEventListener('input', () => { access.code = $('rvCode').value.trim(); ready(); });
    $('rvSee').addEventListener('click', async () => { const out = $('rvLeft'), b = $('rvSee'); if (!access.code) { out.textContent = '접근 코드를 먼저 적어 주세요.'; return; } b.disabled = true; out.textContent = '확인하는 중…'; try { const x = await liveSend({ do: 'judge-check', visitor: visitor(), code: access.code, sum: p.sum, choice: c }); keepLeft(x.left); out.textContent = leftText(); } catch (e) { out.textContent = e instanceof AiError ? e.message : new AiError('server').message; } finally { b.disabled = false; } });
    $('rvGo').addEventListener('click', () => { if ($('rvGo').disabled || job) return; H.closeSheet(); send(p); }); $('rvNo').addEventListener('click', () => H.closeSheet());
  }
  async function send(p) { // 한 번만 보낸다. 실패하면 이유만 알리고 예시로 대신하지 않는다
    if (job) return; const my = job = { ctl: new AbortController() }; D.err = ''; draw();
    try { const x = await liveSend({ do: 'judge', visitor: visitor(), code: access.code, adult: true, consent: true, sum: p.sum, choice: p.choice }, { signal: my.ctl.signal }); keepLeft(x.left); const r = tidyReview(x.reply, p); if (!r) throw new AiError('shape'); if (job !== my) return; job = null; const run = aiResult({ ...r, cut: Math.max(r.cut, Number(x.reply.cut) || 0) }, p, { id: H.newId('rr:'), now: now(), by: 'ai' }); if (V.p === 'demo') addRun(run); else { D.runs = [{ ...run, mark: JSON.stringify(p.choice) }, ...D.runs]; toast('AI 모의 심사가 끝났습니다. 가상 체험에서 볼 수 있습니다.'); } } catch (e) {
      keepLeft(e.left); if (e.code === 'code') access.code = ''; if (job === my) job = null; D.err = e.code === 'stop' ? '모의 심사를 멈췄습니다. 이미 보낸 요청은 횟수에 들어갑니다.' : e instanceof AiError ? e.message.replace(/초안/g, '심사') : new AiError('server').message; if (V.p === 'demo') draw(); }
  }

  // ── 파일 읽기(이 브라우저 안에서만)
  async function load(f, then) {
    if (!f || job) return; const my = job = { ctl: new AbortController(), say: '파일을 읽는 중…' }; V.err = ''; draw();
    try { const d = await readForm(f, { signal: my.ctl.signal, step: (t) => { my.say = t; if ($('rvStep')) $('rvStep').textContent = t; } }); if (job !== my) return; job = null; then(d.blocks, f.name); } catch (e) { if (job === my) job = null; if (e?.code === 'cancel') V.err = ''; else { if (!(e instanceof FormError)) console.error(e); V.err = e instanceof FormError ? e.message : '파일을 읽지 못했습니다. 글을 복사해 붙여넣어 주세요.'; } draw(); }
  }
  async function startApp(id, rid = null) {
    const app = H.app(id); if (!app) return; const old = reviewsOf(H.doc()).find((r) => r.appId === id), ctx = await H.ctx(app); // 저장해 둔 기준을 이어서 쓴다
    if (!app.items.some((it) => it.text.trim())) toast('아직 쓴 글이 없는 지원서입니다. 필수 항목과 기준만 확인할 수 있습니다.');
    to('crit', { notice: null, skip: false, appId: id, rid: old?.id ?? rid, app, ctx, title: app.title || '제목 없는 지원서', mode: app.mode, text: old?.crits ?? '', use: old?.use ?? 'auto', extra: old?.extra ?? [], err: '', done: {} });
  }
  async function openPast(id) {
    const r = reviewsOf(H.doc()).find((x) => x.id === id); if (!r) return; const app = r.appId ? H.app(r.appId) : null; if (r.appId && !app) return;
    to('result', { notice: null, skip: false, rid: id, appId: r.appId ?? null, app, ctx: app ? await H.ctx(app) : NONE, title: app?.title ?? r.title, mode: r.mode, text: r.crits ?? '', use: r.use ?? 'auto', extra: r.extra ?? [], items: r.items ? copyOf(r.items).map((x) => ({ ...x, on: true })) : null, runs: runsOf(r), at: 0, was: 1, done: {}, err: '' });
  }
  // 지원서 한 항목 고치기: 저장까지 된 때만 true
  function change(itemId, fn) {
    if (V.appId) { const app = H.app(V.appId); const it = app?.items.find((x) => x.id === itemId); return !!it && fn(it) !== false && H.edit(V.appId, app.items); }
    const items = copyOf(rec()?.items ?? V.items), it = items.find((x) => x.id === itemId); if (!it || fn(it) === false) return false;
    const r = rec(); if (r && !H.save((d) => putReview(d, { id: r.id, items }))) return false; V.items = items.map((x) => ({ ...x, on: true })); return true;
  }

  const crits = () => { V.ctx = ctxOut(); V.title = V.title?.trim() || '불러온 지원서'; V.app = target(); to('crit', { err: '' }); };
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rv]'); if (!b || b.disabled) return; const k = b.dataset.rv, f = V.p === 'result' ? V.runs[V.at].finds.find((x) => x.key === b.closest('[data-f]')?.dataset.f) : null, i = Number(b.closest('[data-i]')?.dataset.i);
    if (k === 'home') { if (job) { job.ctl.abort(); job = null; } if (V.p === 'text' && await ask('처음으로 돌아갈까요?', '확인하던 질문과 답이 사라집니다.', [{ id: 'go', label: '돌아가기', cls: 'primary' }, H.CANCEL]) !== 'go') return; V = { p: 'home' }; draw(true); }
    else if (k === 'app') startApp($('rvApp').value);
    else if (k === 'out') to('read', { mode: V.mode ?? '기업', err: '', appId: null, rid: null });
    else if (k === 'paste') { V.raw = $('rvText').value; if (V.raw.trim().length < 10) { V.err = '질문과 답을 붙여넣어 주세요.'; draw(); } else took(textBlocks(V.raw), '붙여넣은 지원서'); }
    else if (k === 'stop') { job?.ctl.abort(); if (V.p !== 'demo') { job = null; draw(); } }
    else if (k === 'toform') H.go('write');
    else if (k === 'add') { V.items.push({ id: H.newId('ri:'), key: null, title: '', q: '', text: '', limit: null, by: 'char', min: null, need: false, kind: 'write', on: true }); draw(); [...root.querySelectorAll('.rv-it')].at(-1)?.scrollIntoView({ block: 'center' }); }
    else if (k === 'cut') { V.items.splice(i, 1); draw(); }
    else if (k === 'join') { const [x] = V.items.splice(i, 1), p = V.items[i - 1]; p.text = [p.text, x.title, x.text].filter((t) => t.trim()).join('\n').slice(0, 20000); draw(); }
    else if (k === 'totext') to('text');
    else if (k === 'edit') to('text', { items: copyOf(rec()?.items ?? V.items).map((x) => ({ ...x, on: true })), blank: false, about: false, odd: false });
    else if (k === 'next' && !V.notice && !V.skip) toPick(lost());
    else if (k === 'relink') toPick(lost());
    else if (k === 'link') { const n = H.notice(V.mode, b.dataset.v); if (!n) { toast('공고를 찾지 못했습니다. 다시 골라 주세요.', true); return; } V.notice = n; V.skip = false; if (V.use === 'own') V.use = 'auto'; crits(); }
    else if (k === 'skip') { V.notice = null; V.skip = true; crits(); }
    else if (k === 'more') { V.max = (V.max ?? 10) + 20; q('[data-picks]').innerHTML = picks(); }
    else if (k === 'toresult') to('result');
    else if (k === 'tocrit' && lost()) toPick(lost());
    else if (k === 'again' && lost()) toPick(lost());
    else if (k === 'next') crits();
    else if (k === 'tocrit') { if (V.appId) { V.app = H.app(V.appId); if (!V.app) return; to('crit', { err: '' }); } else crits(); }
    else if (k === 'usetext') { V.text = $('rvCrit').value; V.use = 'user'; V.err = V.text.trim() && !critNow().can.user ? '기준을 읽지 못했습니다. 한 줄에 하나씩 적어 주세요.' : ''; draw(); }
    else if (k === 'run' || k === 'again') { if ($('rvCrit') && $('rvCrit').value !== V.text) { V.text = $('rvCrit').value; if (V.text.trim()) V.use = 'user'; } if (V.appId) V.ctx = await H.ctx(H.app(V.appId) ?? {}); V.done = {}; run(); }
    else if (k === 'past') openPast(b.closest('[data-r]').dataset.r);
    else if (k === 'drop') { const id = b.closest('[data-r]').dataset.r; if (await ask('점검 기록을 삭제할까요?', '이 점검 결과만 지웁니다. 공고드림에서 쓴 지원서는 그대로입니다. 다른 곳에서 불러온 글은 함께 지워집니다.', [{ id: 'go', label: '기록 삭제', cls: 'danger' }, H.CANCEL]) !== 'go') return; toast(H.save((d) => dropReview(d, (x) => x.id === id)) ? '점검 기록을 삭제했습니다.' : '삭제하지 못했습니다.'); draw(); }
    else if (k === 'copy') H.copyText(itemsNow().map((it) => `[${it.title}]\n${it.text}`).join('\n\n'));
    else if (k === 'item') H.go('item', { app: V.appId, item: f.itemId });
    else if (k === 'fix') { const t = [...root.querySelectorAll('textarea[data-to]')].find((x) => x.dataset.to === f.key).value.trim(); if (t === f.quote) { toast('문장을 고친 뒤 눌러 주세요.', true); return; } let was; if (change(f.itemId, (it) => { was = { text: it.text, links: it.links ? copyOf(it.links) : null }; if (!swapSentence(it, f.quote, t, H.newId, now())) return false; was.after = it.text; const m = measure(it); was.over = m.over; return true; })) { V.done = { ...V.done, [f.key]: { to: t, ...was } }; draw(); toast(was.over ? `반영했습니다. 다만 이 항목이 분량 제한을 ${was.over}만큼 넘었습니다.` : '이 문장을 지원서에 반영했습니다.', !!was.over); } else toast('반영하지 못했습니다. 지원서는 그대로입니다.', true); }
    else if (k === 'undo') { const d = V.done[f.key]; let moved = false; if (change(f.itemId, (it) => { if (it.text !== d.after) { moved = true; return false; } keepPast(it, '모의 심사 반영 취소 전', H.newId, now()); it.text = d.text; if (d.links) it.links = d.links; it.undo = null; return true; })) { delete V.done[f.key]; draw(); toast('반영하기 전 글로 되돌렸습니다.'); } else toast(moved ? '그 뒤에 이 항목을 더 고쳤습니다. 나중에 반영한 문장부터 되돌리거나 아래의 [되돌리기]를 써 주세요.' : '되돌리지 못했습니다.', true); }
    else if (k === 'back') { const t = V.runs[0].texts[b.dataset.v]; if (change(b.dataset.v, (it) => { keepPast(it, '점검할 때의 글로 되돌리기 전', H.newId, now()); it.text = t; it.undo = null; return true; })) { for (const x of V.runs[0].finds) if (x.itemId === b.dataset.v) delete V.done?.[x.key]; draw(); toast('점검할 때의 글로 되돌렸습니다.'); } else toast('되돌리지 못했습니다.', true); }
    else if (k === 'demo') { if (job) return; if (D?.demo !== b.dataset.v) D = { demo: b.dataset.v, crit: 'notice', fixes: [], runs: [], left: D?.left ?? null, err: '' }; to('demo'); }
    else if (k === 'sample') { const p = pack(); addRun(aiResult(tidyReview(sampleReview(p, p.choice), p), p, { id: H.newId('rr:'), now: now(), by: 'sample' })); }
    else if (k === 'rule') { const p = pack(), app = { mode: p.doc.mode, items: p.doc.items, form: { extra: [] } }; addRun(ruleReview(app, { ...NONE, notice: p.req.notice.map((n, j) => ({ id: `notice:summary${j}`, ...n })) }, D.crit === 'own' ? criteriaOf(app, { notice: p.req.notice }, { use: 'own' }) : { kind: 'demo', label: '가상 공고의 평가 기준·배점(가상)', list: p.crits, skipped: [], notes: [] }, { id: H.newId('rr:'), now: now() })); }
    else if (k === 'live') sheet();
  });
  root.addEventListener('input', (e) => { const t = e.target, k = t.dataset.in, x = V.items?.[Number(t.closest('[data-i]')?.dataset.i)]; if (t.id === 'rvQ') { V.q = t.value; V.max = 10; q('[data-picks]').innerHTML = picks(); } else if (k === 'title') V.title = t.value; else if (x && k === 't') { x.title = t.value; x.q = t.value; } else if (x && k === 'a') x.text = t.value; else if (x && k === 'limit') { const n = Number(t.value.replace(/,/g, '')); x.limit = Number.isInteger(n) && n > 0 ? n : null; } });
  root.addEventListener('change', (e) => {
    const t = e.target, k = t.dataset.in, x = V.items?.[Number(t.closest('[data-i]')?.dataset.i)];
    if (t.id === 'rvFile') { V.raw = $('rvText').value; load(t.files[0], took); } else if (t.id === 'rvCritFile') { V.text = $('rvCrit').value; load(t.files[0], (blocks) => { const l = extraOfForm(extract(blocks)).filter((y) => y.k === 'crit'); if (l.length) { V.extra = l; V.use = 'form'; toast(`평가 기준으로 보이는 내용 ${l.length}줄을 찾았습니다. 원문과 비교해 주세요.`); } else V.err = '이 파일에서 평가 기준을 찾지 못했습니다. 공고의 기준을 직접 적어 주세요.'; draw(); }); }
    else if (k === 'mode') V.mode = t.value; else if (k === 'use') { V.text = $('rvCrit').value; V.use = t.value; draw(); } else if (k === 'at') { V.at = Number(t.value); V.was = V.at + 1; draw(); } else if (k === 'was') { if (V.p === 'demo') D.was = Number(t.value); else V.was = Number(t.value); draw(); }
    else if (x && k === 'on') { x.on = t.checked; const n = q('[data-rv="next"]'); if (n) n.disabled = !V.items.some((y) => y.on); } else if (x && k === 'need') x.need = t.checked;
    else if (k === 'crit') { D.crit = t.value; draw(); } else if (k === 'fix') { D.fixes = fixesOf(D.demo).map((f) => f.id).filter((id) => (id === t.value ? t.checked : D.fixes.includes(id))); draw(); }
  });
  return { show() { if (V.p === 'home' || !root.innerHTML) draw(); else if (V.p === 'result') { if (V.appId && !H.apps().some((a) => a.id === V.appId)) V = { p: 'home' }; else if (V.rid && !rec() && !V.runs) V = { p: 'home' }; draw(); } }, start: startApp, reset() { job?.ctl.abort(); job = null; D = null; V = { p: 'home' }; root.innerHTML = ''; } };
}
