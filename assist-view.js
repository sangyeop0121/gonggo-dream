// AI와 함께 작성하기 화면(5단계). 저장 규칙은 assist.js, 저장·공고·프로필은 index.html이 맡는다.
// 실제 지원서와 가상 체험이 같은 화면을 쓰고, 자료(W)만 다르다. 보내기는 W.ai.send(ai-client.js)만 하고, 이 파일에는 주소도 키도 없다.
//   W { app, demo, who, step(), ctx() → { profile, facts, notice, conds, rows, judge, ai, overview, url }, save(항목이 바뀌었나), go(할 일),
//       live? 실제 AI 체험(가상 자료만. assist-live-view.js),
//       ai { on, mock?, company, keep, why, send(요청, { signal, consent }) } }
import { STEPS, TEXT_MAX, pairs, inBody, nearBody, draftState, draftSum, FIELDS, fieldList, fieldOf, NOTICE_FIELDS, SCOPES, STYLES, NOTE_EG, QA_ST, openAssist, extraText, detailText, SRC_NAME, itemSrc, itemState, measure, linksOf, targets, usedBy, questions, answer, unknowns, known, privacyHit, pieces,
  ASK_FIRST, related, basisName, basisPlace, usedWords, risks, PART_ST, partState, freshNumbers, candidates, addPart, cutPart, uncutPart, movePart, cutsOf, oldsOf, backDraft, lacking, basisNote, PART_KIND, draftOf, basisOf, basisFound, strayNumbers, needCheck, usable, pastOf, applyDraft, undoDraft, restorePast, editPart, isEdited } from './assist.js';
import { isBasicInfo } from './apps.js';
import { DEMO_NOTE } from './assist-demo.js';
import { LIVE_NOTE } from './assist-live-view.js';
import { baseText, MORE, MODE } from './assist-live.js';
import { AiError, scoped, toWrite, buildRequests, readReply, acceptReply, acceptPart } from './ai-client.js';
import { ACTIONS, SENTENCE, promptOf } from './ai-rules.js';
import { diffText } from './assist-final.js';

export function makeAssistView(H) { // H: index.html의 공용 도구 { $, esc, clip, toast, ask, openSheet, closeSheet, CANCEL, newId, grow, stamp, stClass }
  const { esc, clip, toast, ask, newId } = H, now = () => new Date().toISOString();
  const tag = (t, c = '') => `<span class="md ${c}">${esc(t)}</span>`;
  const WAIT = 'AI 글 생성은 아직 준비 중입니다. 지금은 AI가 글을 쓰지 않으며, 적은 내용은 바깥으로 보내지 않습니다.';

  // ── 초안 만들기. 한 번에 하나만. 보내는 동안 다른 지원서로 옮기면 멈추고, 늦게 온 답은 버린다
  let job = null, view = null;
  const same = (W, id) => { try { return W.app?.id === id; } catch { return false; } };
  async function generate(W, opts = {}) { // opts { action, ids, consent }. 결과는 초안에만 넣는다
    if (job) throw new AiError('busy');
    const app = W.app, id = app.id, packs = W.live ? W.live.packs(app, opts) : buildRequests(scoped(app, opts), W.ctx(), newId, !!opts.part), my = job = { id, part: opts.part, ctl: new AbortController(), done: 0, all: packs.length, n: 0, say: [], lost: 0 };
    view?.tick();
    const run = async () => {
      for (const pack of packs) {
        const raw = await W.ai.send(pack.req, { signal: my.ctl.signal, consent: opts.consent, pack });
        if (job !== my || my.ctl.signal.aborted || !same(W, id)) throw new AiError(my.why ?? 'stop');
        const cur = W.app, got = readReply(raw, pack, newId, (x) => cur.items.some((it) => it.id === x)), res = (opts.part ? acceptPart : acceptReply)(cur, pack, got, { part: opts.part, newId, now: now(), by: W.ai.mock ? 'sample' : 'ai', ctx: W.ctx() });
        my.n += res.n; my.done++; my.say.push(...res.warnings); my.fresh = res.ids; my.ids = [...(my.ids ?? []), ...got.items.map((x) => x.id)];
        W.save(); view?.tick();
      }
    };
    try { // 다른 탭에서 같은 지원서로 만드는 중이면 겹쳐 보내지 않는다
      if ((!W.demo || W.live) && navigator.locks) await navigator.locks.request(`gonggo-ai:${id}`, { ifAvailable: true }, (l) => { if (!l) throw new AiError('busy'); return run(); }); else await run();
    } catch (e) { my.err = e instanceof AiError ? e : new AiError('shape'); } finally { if (job === my) job = null; }
    if (my.why === 'moved') return my;
    if (same(W, id)) view?.done(my);
    return my;
  }
  function stop(keep = null, why = 'moved') { if (job && job.id !== keep) { job.why = why; job.ctl.abort(); job = null; if (why === 'moved') toast(new AiError('moved').message, true); } }

  function mount(root, W) {
    const fresh = root.cloneNode(false); root.replaceWith(fresh); root = fresh; // 다시 열 때마다 새 칸에: 앞서 붙인 동작이 남아 두 번 실행되지 않게
    const ui = { tab: 'ask', q: null, eg: false, open: new Set(), picked: {}, basis: new Set(), edit: null, folds: new Set(), more: 0, rel: false, last: null, all: false, menu: null, add: null, askt: null, cut: new Set(), items: null, mr: new Set(), here: null, back: null };
    const a = () => openAssist(W.app, 'self'), q = (s) => root.querySelector(s), id = (s) => `${W.demo ? 'dm' : 'as'}-${s}`;
    const list = () => pieces(W.app, W.ctx());
    const save = (items = false) => W.save(items);

    // ── 전체 틀
    function draw() {
      const s = a().step;
      root.innerHTML = `${W.live ? `<p class="as-demo as-live" role="note">${esc(LIVE_NOTE)}</p><p class="none as-demo2">회사·사람·공고는 모두 가상이고, 초안은 버튼을 누른 때 AI가 새로 씁니다. 체험한 내용은 저장하지 않습니다.</p>` : W.demo ? `<p class="as-demo" role="note">${esc(DEMO_NOTE)}</p><p class="none as-demo2">가상 데이터 체험 · 회사·사람·공고 모두 가상이며, 체험한 내용은 저장하지 않습니다.</p>` : ''}
        <div class="as-top"><ol class="as-steps">${STEPS.map((t, i) => `<li><button type="button" data-step="${i + 1}"${s === i + 1 ? ' aria-current="step"' : ''}><span class="no">${i + 1}</span><span>${esc(t)}</span></button></li>`).join('')}</ol>
          <div class="as-prog"><b>${s}단계 / ${STEPS.length}단계 · ${esc(STEPS[s - 1])}</b><span data-count></span></div><div class="as-bar"><i style="width:${s / STEPS.length * 100}%"></i></div></div>
        <div class="as-body" data-body></div>
        <div class="as-nav">${navHtml()}</div>`;
      body(); count(); tick();
    }
    // 아래 고정 단추: 5단계에서는 '고른 문장 반영'이 가장 중요한 다음 행동이다
    function navHtml() {
      const s = a().step, prev = `<button type="button" class="btn ghost" data-step="${s - 1}"${s === 1 ? ' disabled' : ''}>이전</button>`;
      if (s < STEPS.length) return `${prev}<button type="button" class="btn primary" data-step="${s + 1}">다음: ${esc(STEPS[s])}</button>`;
      const l = list(), n = drafts().reduce((k, it) => k + toAdd(it, l).length, 0), end = (c) => `<button type="button" class="btn ${c}" data-go="write">${W.demo ? '체험 마치기' : '직접 작성 화면으로'}</button>`;
      return !drafts().length ? prev + end(W.demo ? 'ghost' : 'primary') : `${prev}${end('ghost')}${n ? `<button type="button" class="btn primary" data-go="applyall">고른 문장 ${n}개 본문에 반영</button>` : '<button type="button" class="btn primary" data-go="check">제출 전 점검</button>'}`;
    }
    const nav = () => { const el = q('.as-nav'); if (el && a().step === STEPS.length) el.innerHTML = navHtml(); };
    function count() {
      const c = W.ctx(), qs = questions(W.app, c), n = fieldList(W.app.mode).filter((f) => extraText(W.app, f.key)).length;
      const tab = q('[data-tab3="ask"] .n');
      if (tab) tab.textContent = qs.filter((x) => !x.st).length;
      q('[data-count]').textContent = W.demo ? `준비된 가상 정보 ${n}개${W.live ? '' : ` · 남은 질문 ${qs.filter((x) => !x.st).length}개`}` : `추가 정보 ${n}개 입력 · 남은 질문 ${qs.filter((x) => !x.st).length}개`;
    }
    function body() {
      const el = q('[data-body]');
      const back = a().step === 3 && ui.back ? W.app.items.find((it) => it.id === ui.back) : null;
      el.innerHTML = (back ? `<div class="box as-load"><span><b>${esc(clip(back.title || '제목 없음', 60))}</b>에 필요한 정보를 ${W.demo ? '고르는' : '적는'} 중입니다.</span><button type="button" class="btn ghost" data-back5>초안 검토로 돌아가기</button></div>` : '') + [step1, step2, step3, step4, step5][a().step - 1]();
      for (const t of el.querySelectorAll('textarea')) H.grow(t);
    }

    // ── 1단계: 받아온 공고 정보 / 기존 AI 분석 / 내가 적은 내용을 나눠 보여 준다
    const rowHtml = (r) => `<div class="as-row"><dt>${esc(r.label)}</dt><dd>${r.text ? `<div class="txt">${esc(r.text)}</div>${r.from ? `<small>${esc(r.from)}</small>` : ''}` : r.link ? `<a class="lnk" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">공고 원문 바로가기 ↗</a>` : `<span class="none">${esc(r.none ?? '정보 없음')}</span>`}</dd></div>`;
    function step1() {
      const c = W.ctx(), mine = a().notice, n = NOTICE_FIELDS.filter(([k]) => String(mine[k] ?? '').trim()).length;
      return `<section class="box"><h3>누구의 지원서를 쓰나요</h3><p>${tag(W.app.mode)} <b>${esc(W.who())}</b></p>
          <h3>신청 자격 판정</h3><div data-judge>${judgeHtml(c)}</div></section>
        <section class="box"><h3>공고 정보 ${tag(W.demo ? '가상 공고' : '받아온 공고 정보')}</h3><div data-notice>${noticeHtml(c)}</div></section>
        ${W.demo ? readyHtml(c) : mineHtml(mine, n)}`;
    }
    const mineHtml = (mine, n) => `<section class="box"><h3>공고 원문을 보고 내가 적기 ${tag('내가 입력', 'v')}<span class="opt">선택</span></h3><p class="hint">위에서 '공고 원문 확인 필요'로 나온 내용을 알고 있으면 적어 두세요. 받아온 공고 정보와 따로 보관합니다.</p>
          <details class="more"${n ? ' open' : ''}><summary><span>직접 적는 칸 ${NOTICE_FIELDS.length}개${n ? ` · ${n}개 적음` : ''}</span><span class="arrow">▸</span></summary><div class="inner">${NOTICE_FIELDS.map(([k, t]) => `<div class="field"><label for="${id(`n-${k}`)}">${esc(t)}</label><textarea id="${id(`n-${k}`)}" data-nt="${k}" rows="2" maxlength="${TEXT_MAX}" spellcheck="false" placeholder="공고 원문에 적힌 그대로 옮겨 적어 주세요">${esc(mine[k] ?? '')}</textarea></div>`).join('')}</div></details></section>`;
    // 가상 체험: 글을 적는 칸을 두지 않고, 미리 준비한 가상 공고 정보를 읽을거리로 보여 준다
    const WHY = '체험에서는 글을 직접 적거나 붙여넣을 수 없습니다. 실제 회사·개인 정보가 무료 AI로 나가는 일을 막기 위해서입니다. 내 내용은 실제 지원서를 만들어 [직접 작성]이나 [AI와 함께 작성하기]에서 자유롭게 적을 수 있습니다.';
    const whyHtml = () => `<p class="as-lock" role="note"><b>${W.live ? '고르기만 할 수 있는 체험입니다.' : '둘러보기용 체험입니다.'}</b> ${esc(WHY)}</p>`;
    function readyHtml(c) {
      const nt = W.app.notice, own = (nt.summary ?? '').split(/(?<=\.)\s+/).filter((t) => /부담/.test(t)).join(' ');
      const rows = [['지원금·지원 규모', nt.amount], ['자부담 조건', own || '이 가상 공고에는 자부담 조건이 없습니다.'], ['평가 기준', a().notice.criteria || '이 가상 공고에는 적혀 있지 않습니다. 지원서의 AI는 없는 기준을 지어내지 않아야 합니다.'], ['제출 서류', nt.documents]].filter(([, t]) => t);
      return `<section class="box"><h3>가상 공고 추가정보 ${tag('읽기 전용', 'v')}</h3><p class="hint">체험을 위해 미리 준비해 둔 내용입니다.${W.live ? ' 가상 공고와 함께 AI에 전달됩니다.' : ''}</p><dl class="as-dl">${rows.map(([k, t]) => `<div class="as-row"><dt>${esc(k)}</dt><dd><div class="txt">${esc(t)}</div></dd></div>`).join('')}</dl>${W.live ? W.live.step1() : ''}${whyHtml()}</section>`;
    }
    const judgeHtml = (c) => (c.judge ? `<p><span class="st ${H.stClass[c.judge.status]}">${esc(c.judge.status)}</span> ${esc(c.judge.why ?? '')}</p>${c.judge.reasons.length ? `<details class="more"><summary><span>판정 이유 ${c.judge.reasons.length}개</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-ul">${c.judge.reasons.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></details>` : ''}<p class="none">앱이 규칙으로 나눈 참고 결과입니다. 최종 자격은 공고 원문에서 확인해 주세요.</p>` : `<p class="none">${esc(c.judgeNone ?? '판정할 수 없습니다.')}</p>`);
    const noticeHtml = (c) => `<dl class="as-dl">${c.rows.filter((r) => r.top).map(rowHtml).join('')}</dl>
      <details class="more"><summary><span>지원금·자부담·평가 기준·서류·신청 방법</span><span class="arrow">▸</span></summary><div class="inner"><dl class="as-dl">${c.rows.filter((r) => !r.top).map(rowHtml).join('')}</dl></div></details>
      ${c.overview ? `<details class="more"><summary><span>공고 개요 전체</span><span class="arrow">▸</span></summary><div class="inner"><div class="txt">${esc(c.overview)}</div></div></details>` : ''}
      <details class="more"><summary><span>기존 AI 분석 결과</span><span class="arrow">▸</span></summary><div class="inner">${c.ai ? `<div class="ai"><div class="ai-label">AI로 생성됨 · 참고용 · 최종 판단은 담당자</div><ul class="sum">${c.ai.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div><p class="none">공고 원문이 아니므로 지원서의 근거로 쓰지 않습니다.</p>` : '<p class="none">이 공고는 AI 분석 결과가 없습니다.</p>'}</div></details>
      <p class="none">${esc(c.asOf ?? '')}</p>`;
    function refresh() { // 공고를 새로 읽었을 때: 쓰던 칸은 그대로 두고 공고 부분만 고친다
      if (a().step !== 1) { count(); return; }
      const c = W.ctx();
      for (const [s, h] of [['[data-judge]', judgeHtml(c)], ['[data-notice]', noticeHtml(c)]]) { const el = q(s); if (el && el.dataset.was !== h) { el.innerHTML = h; el.dataset.was = h; } }
      count();
    }

    // ── 2단계: 프로필에서 가져올 기본정보
    function step2() {
      const c = W.ctx(), use = Object.fromEntries(list().map((p) => [p.id, p]));
      return `<section class="box"><h3>${esc(W.app.mode === '기업' ? '기업' : '청년')} 프로필의 기본정보</h3><p class="hint">이미 저장된 정보라 다시 적지 않아도 됩니다. ${W.live ? '가상 정보라 체험에서는 바꿀 수 없습니다. 표시된 것만 AI에 전달되고, 민감할 수 있는 정보는 빼 두었습니다.' : 'AI 작성에 쓸 것만 골라 두세요. 민감할 수 있는 정보는 처음부터 빼 두었습니다.'}</p>
        ${c.facts.length && W.live ? `<dl class="as-dl">${c.facts.map((f) => `<div class="as-row"><dt>${esc(f.label)}</dt><dd><div class="txt">${esc(f.value)}</div><small>${use[f.id]?.on ? '✓ AI에 전달됨' : '전달하지 않음'}${f.hide ? ' · 민감할 수 있는 정보' : ''}</small></dd></div>`).join('')}</dl>` : c.facts.length ? `<ul class="check-list">${c.facts.map((f) => `<li><label><input type="checkbox" data-use="${esc(f.id)}"${use[f.id]?.on ? ' checked' : ''}${use[f.id]?.locked ? ' disabled' : ''}><span><b>${esc(f.label)}</b>${f.hide ? ` ${tag('민감할 수 있는 정보', 'v')}` : ''}<br><span class="im-v">${esc(f.value)}</span></span></label></li>`).join('')}</ul>` : `<p class="none">${esc(c.profileNone ?? '프로필에 저장된 정보가 없습니다.')}</p>`}
        ${c.lack?.length ? `<p class="none">프로필에 없는 정보: ${esc(c.lack.join(' · '))}. 비워 둔 채로 진행할 수 있습니다.</p>` : ''}
        ${W.demo ? '' : `<div class="btn-row"><button type="button" class="btn ghost" data-ed="import">지원서 본문에 넣기</button></div><p class="none">여기서 골라도 프로필은 바뀌지 않습니다. 프로필을 고치려면 [프로필 관리]를 이용해 주세요.</p>`}</section>`;
    }

    // ── 3단계: 질문에 하나씩 답하기 / 칸에 직접 적기
    function step3() {
      if (W.live) return W.live.step3(W.app);
      const c = W.ctx(), qs = questions(W.app, c), left = qs.filter((x) => !x.st).length;
      const can = fieldList(W.app.mode).filter((f) => f.common && detailText(c.profile, f.key) && !extraText(W.app, f.key)).length;
      return `${can ? `<div class="box as-load"><span>저장해 둔 ${esc(W.app.mode === '기업' ? '기업' : '나의')} 상세정보 <b>${can}개</b>를 불러올 수 있습니다.</span><button type="button" class="btn ghost" data-go="load">골라서 불러오기</button></div>` : ''}
        <div class="tabs as-tabs" role="tablist"><button type="button" role="tab" data-tab3="ask" aria-selected="${ui.tab === 'ask'}">질문에 답하기<span class="n">${left}</span></button><button type="button" role="tab" data-tab3="type" aria-selected="${ui.tab === 'type'}">${W.demo ? '가상 정보 보기' : '칸에 직접 적기'}</button></div>
        ${ui.tab === 'ask' ? askHtml(qs) : typeHtml(c)}${W.demo ? whyHtml() : ''}`;
    }
    function askHtml(qs) {
      const wait = qs.filter((x) => !x.st), did = qs.filter((x) => x.st).length, room = Math.max(0, ASK_FIRST * (1 + ui.more) - did), rest = Math.max(0, wait.length - room); // 한꺼번에 묻지 않는다: 중요한 것 5개를 먼저, 더 보기를 누르면 5개씩
      const cur = qs.find((x) => x.id === ui.q) ?? (room ? wait[0] : null), rel = cur && !W.demo ? related(cur, W.app, W.ctx()) : [], done = qs.filter((x) => x.st && x !== cur), left = qs.filter((x) => !x.st);
      const open = qs.filter((x) => ['undecided', 'later'].includes(x.st)).length;
      const card = !cur && rest ? `<section class="box"><h3>먼저 필요한 질문을 모두 봤습니다</h3><p class="hint">이대로 다음 단계로 가도 됩니다. 더 답하면 초안이 구체적으로 나옵니다.</p><div class="btn-row"><button type="button" class="btn primary" data-step="4">다음: 작성 방향</button><button type="button" class="btn ghost" data-qmore>질문 더 보기 (${rest}개 남음)</button></div></section>` : !cur ? `<section class="box"><h3>지금 답할 질문이 없습니다</h3><p class="hint">${open ? `미확인으로 남긴 질문이 ${open}개 있습니다. 정해지면 아래에서 다시 답할 수 있습니다.` : '이미 적은 정보는 다시 묻지 않습니다.'}</p></section>`
        : `<section class="box as-q" data-q="${esc(cur.id)}"><p class="as-qn">${cur.st ? `다시 답하기 · 지금 상태: ${esc(QA_ST[cur.st])}` : `중요한 질문부터 ${Math.min(room, wait.length)}개${rest ? ` (전체 ${wait.length}개)` : ''} · 모두 답하지 않아도 됩니다`}${cur.from ? ` · ${esc(clip(cur.field ? `쓰이는 항목: ${cur.from}` : cur.from, 80))}` : ''}</p>
          ${W.demo ? `<p class="as-qt" tabindex="-1" data-qh>${esc(cur.q)}</p>` : `<label class="as-qt" for="${id('q')}">${esc(cur.q)}</label>`}
          ${W.demo ? readyQ(cur) : `<textarea id="${id('q')}" data-ans rows="4" maxlength="${TEXT_MAX}" spellcheck="false" placeholder="아는 만큼만 적어도 됩니다">${esc(cur.text)}</textarea>
          <p class="as-warn" data-warn hidden></p><p class="err" data-err hidden>답변을 적거나 아래에서 상태를 골라 주세요.</p>`}
          ${cur.eg ? `<button type="button" class="lnk" data-qa="eg" aria-expanded="${ui.eg}">예시 확인하기</button><p class="as-eg"${ui.eg ? '' : ' hidden'}>${esc(cur.eg)}<br><small>예시일 뿐이며 답변으로 들어가지 않습니다.</small></p>` : ''}
          ${rel.length ? `<button type="button" class="lnk" data-qa="rel" aria-expanded="${ui.rel}">입력해 둔 정보에서 가져오기 ${rel.length}</button><ul class="as-done as-rel"${ui.rel ? '' : ' hidden'}>${rel.map((x, i) => `<li><span><b>${esc(x.label)}</b><br><span class="none">${esc(clip(x.text.replace(/\s+/g, ' '), 120))}</span></span><button type="button" class="lnk" data-rel="${i}">답변에 넣기</button></li>`).join('')}</ul>` : ''}
          ${W.demo ? `<p class="none">골라 본 답은 이 체험 화면에만 표시되고, 미리 써 둔 예시 초안은 바뀌지 않습니다.</p>` : ''}
          <div class="btn-row">${W.demo ? (readyOf(cur) ? '<button type="button" class="btn primary" data-qa="answered">이 답 고르기</button>' : '') : '<button type="button" class="btn primary" data-qa="answered">답변 저장하고 다음</button>'}<button type="button" class="btn ghost" data-qa="undecided">아직 결정되지 않음</button><button type="button" class="btn ghost" data-qa="na">해당 없음</button><button type="button" class="btn ghost" data-qa="later">나중에 작성하기</button></div></section>`;
      return `${card}${done.length ? `<section class="box"><h3>답한 질문 ${done.length}개${open ? ` · 미확인 ${open}개` : ''}</h3><p class="hint">'아직 결정되지 않음'과 '나중에 작성'은 미확인으로 보관합니다. AI가 임의로 채우지 않게 하기 위해서입니다.</p><ul class="as-done">${done.map((x) => `<li><span>${tag(QA_ST[x.st], x.st === 'answered' || x.st === 'na' ? '' : 'v')} ${esc(x.q)}${x.st === 'answered' && x.text ? `<br><span class="none">${esc(clip(x.text.replace(/\s+/g, ' '), 90))}</span>` : ''}</span><button type="button" class="lnk" data-again="${esc(x.id)}">${x.st === 'answered' ? '답변 고치기' : '다시 답하기'}</button></li>`).join('')}</ul></section>` : ''}`;
    }
    // 가상 체험의 질문: 적는 칸 대신 미리 준비한 가상 답을 보여 준다
    const readyOf = (cur) => cur.text || (cur.field ? MORE[Object.keys(MODE).find((k) => MODE[k] === W.app.mode)].find((x) => x[1] === cur.field.key)?.[3] : '') || '';
    const readyQ = (cur) => { const t = readyOf(cur); return t ? `<div class="as-eg"><b>준비된 가상 답</b><br>${esc(t)}</div>` : '<p class="none">이 질문에는 준비된 가상 답이 없습니다. 아래 단추로 상태만 골라 볼 수 있습니다.</p>'; };
    const fieldHtml = (f, c) => { const v = a().extra[f.key] ?? '', hit = privacyHit(v), has = f.common && detailText(c.profile, f.key); return `<div class="field"><label for="${id(f.key)}">${esc(f.label)}<span class="opt">선택</span></label><textarea id="${id(f.key)}" data-ex="${f.key}" rows="3" maxlength="${TEXT_MAX}" spellcheck="false" placeholder="${esc(f.eg)}">${esc(v)}</textarea><p class="as-warn" data-warn${hit ? '' : ' hidden'}>${esc(warnText(hit))}</p>${has && has !== v.trim() ? `<p class="none">저장해 둔 상세정보${v.trim() ? '와 다릅니다' : '가 있습니다'}: ${esc(clip(has, 60))}</p>` : ''}</div>`; };
    const warnText = (hit) => (hit ? `${hit}로 보이는 내용이 있습니다. 지원서 준비에 필요하지 않으면 지워 주세요. AI에 보낼 정보에서는 빼 두었습니다.` : '');
    function typeHtml(c) {
      if (W.demo) {
        const gs = FIELDS[W.app.mode].map((g) => [g, g.f.map(([k]) => fieldOf(W.app.mode, k)).filter((f) => extraText(W.app, f.key))]).filter(([, fs]) => fs.length);
        return `${gs.map(([g, fs]) => `<section class="box"><h3>${esc(g.h)} ${tag('읽기 전용', 'v')}</h3><dl class="as-dl">${fs.map((f) => `<div class="as-row"><dt>${esc(f.label)}</dt><dd><div class="txt">${esc(extraText(W.app, f.key))}</div></dd></div>`).join('')}</dl></section>`).join('')}`;
      }
      return `<p class="hint">모든 칸은 선택입니다. 필요한 묶음만 펼쳐서 적어 주세요. 주민등록번호·계좌번호·상세 주소·전화번호는 적지 마세요.</p>${FIELDS[W.app.mode].map((g, i) => {
        const fs = g.f.map(([k]) => fieldOf(W.app.mode, k)), on = fs.filter((f) => usedBy(f, W.app).length || extraText(W.app, f.key)), off = fs.filter((f) => !on.includes(f)), n = fs.filter((f) => extraText(W.app, f.key)).length;
        return `<details class="box as-g" data-g="${i}"${ui.folds.has(i) ? ' open' : ''}><summary><span><b>${esc(g.h)}</b> ${g.common ? tag('여러 지원서에 다시 씀') : tag('이 지원서에만 씀', 'v')}</span><span class="none" data-n>${n}/${fs.length} 적음</span></summary>
          ${on.map((f) => fieldHtml(f, c)).join('')}${off.length ? `<details class="more"><summary><span>지금 작성할 항목에는 쓰이지 않는 칸 ${off.length}개</span><span class="arrow">▸</span></summary><div class="inner">${off.map((f) => fieldHtml(f, c)).join('')}</div></details>` : ''}
          ${g.common ? `<div class="btn-row"><button type="button" class="btn ghost" data-go="keep" data-gi="${i}">${esc(W.app.mode === '기업' ? '기업' : '나의')} 상세정보로 저장</button></div><p class="none">저장하면 이 프로필로 쓰는 다른 지원서에서 불러올 수 있습니다. 누르기 전에는 이 지원서에만 남습니다.</p>` : ''}</details>`;
      }).join('')}`;
    }

    // ── 4단계: 작성 범위·문체·요청
    const pickHint = (k) => (k === 'pick' ? '고른 항목만 씁니다. 다른 항목은 바꾸지 않습니다.' : k === 'focus' ? '고르지 않으면 모든 항목에 적용합니다. 강조할 내용은 아래 추가 요청사항에 적어 주세요.' : '고르지 않으면 이미 글이나 초안이 있는 항목에 모두 적용합니다. 지금 글과 초안은 지우지 않습니다.');
    function step4() {
      if (W.live) return W.live.step4();
      const d = a().dir, items = W.app.items;
      return `<section class="box"><h3>어디까지 도움을 받을까요</h3><div class="as-opts" role="radiogroup" aria-label="작성 범위">${SCOPES.map(([k, t]) => `<label><input type="radio" name="${id('scope')}" data-scope="${k}"${d.scope === k ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>
          <div data-picks${d.scope === 'all' ? ' hidden' : ''}><h4>항목 고르기</h4><p class="hint" data-pickhint>${pickHint(d.scope)}</p><ul class="check-list">${items.filter((it) => !isBasicInfo(it)).map((it) => `<li><label><input type="checkbox" data-pick="${esc(it.id)}"${d.picks.includes(it.id) ? ' checked' : ''}><span>${esc(clip(it.title || '제목 없음', 90))}${it.need ? ` ${tag('필수', 'v')}` : ''}</span></label></li>`).join('')}</ul></div></section>
        <section class="box"><h3>어떤 느낌으로 쓸까요<span class="opt">여러 개 선택</span></h3><div class="as-opts">${STYLES.map(([k, t]) => `<label><input type="checkbox" data-style="${k}"${d.style.includes(k) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div></section>
        <section class="box">${W.demo ? `<h3>추가 요청사항 고르기<span class="opt">여러 개 선택</span></h3><div class="as-opts">${NOTE_EG.map((t) => `<label><input type="checkbox" data-dn="${esc(t)}"${d.note.includes(t) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>${whyHtml()}` : `<h3><label for="${id('note')}">추가 요청사항</label><span class="opt">선택</span></h3><div class="field"><textarea id="${id('note')}" data-note rows="3" maxlength="1000" spellcheck="false" placeholder="원하는 방향을 자유롭게 적어 주세요">${esc(d.note)}</textarea></div>
          <div class="as-chips">${NOTE_EG.map((t) => `<button type="button" class="btn ghost" data-eg="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div>`}</section>
        <section class="box"><h3>작성할 항목 ${items.length}개</h3><p class="hint">공고마다 양식과 글자 수가 다릅니다. 실제 신청서의 질문이 있으면 그대로 붙여넣어 주세요.</p>
          <details class="more"><summary><span>항목과 조건 보기</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-done">${items.map((it) => { const m = measure(it); return `<li><span><b>${esc(clip(it.title || '제목 없음', 90))}</b><br><span class="none">${esc([SRC_NAME[itemSrc(it)], it.need ? '필수' : it.opt ? '해당자만·선택' : '필수 여부 모름', it.limit ? `${it.limit.toLocaleString()}${m.unit} 이내` : '분량 제한 없음', itemState(it), it.crit ? `평가 기준: ${clip(it.crit, 40)}` : ''].filter(Boolean).join(' · '))}</span></span></li>`; }).join('')}</ul></div></details>
          ${W.demo ? '' : '<div class="btn-row"><button type="button" class="btn ghost" data-go="form">신청서 양식 불러오기</button><button type="button" class="btn ghost" data-go="items">항목 추가·수정·순서 바꾸기</button></div>'}</section>
        ${W.demo || W.ai.on ? '' : `<p class="ed-note">${WAIT} 고른 방향은 이 지원서에 저장해 둡니다.</p>`}`;
    }

    // ── 5단계: 초안 검토
    const drafts = () => W.app.items.filter(draftOf);
    function step5() {
      const c = W.ctx(), ds = drafts(), un = unknowns(W.app, c);
      const lack = un.length ? `<details class="more"><summary><span>미확인 정보 ${un.length}개</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-ul">${un.map((x) => `<li>${esc(x.q)} <span class="none">(${esc(x.st ? QA_ST[x.st] : '아직 답하지 않음')})</span></li>`).join('')}</ul><p class="none">답하지 않은 내용은 AI가 지어내지 않도록 '미확인'으로 넘기게 설계했습니다.</p></div></details>` : '<p class="none">미확인으로 남은 질문이 없습니다.</p>';
      const need = lacking(W.app), miss = need.length ? `<p class="as-warn">꼭 써야 하는데 본문이 빈 항목 ${need.length}개: ${esc(need.slice(0, 6).map((it) => clip(it.title, 20)).join(', '))}${need.length > 6 ? ' 등' : ''}</p>` : '', prog = '<div data-job></div>';
      if (!ds.length) {
        return W.live ? W.live.step5() : W.ai.on ? `<section class="box"><h3>AI 초안 만들기</h3><p>방식: <b>${esc(ACTIONS[a().dir.scope][0])}</b> · 작성할 항목 ${toWrite(W.app).length}개</p><p class="hint">보내기 전에 전달될 정보를 확인하고 동의를 받습니다. 초안은 지원서 본문에 저절로 들어가지 않습니다.</p>${prog}
            <div class="btn-row"><button type="button" class="btn primary" data-go="send">전달될 정보 확인하고 초안 만들기</button><button type="button" class="btn ghost" data-go="demo">가상 데이터로 체험하기</button></div>${miss}${lack}</section>` : `<section class="box"><h3>AI 초안 만들기 ${tag('준비 중', 'v')}</h3><p>${WAIT}</p><p>지금까지 적은 정보는 저장되어 있어, AI가 연결되면 이어서 쓸 수 있습니다. 그동안은 직접 작성 화면에서 지원서를 쓸 수 있습니다.</p>
            <div class="btn-row"><button type="button" class="btn ghost" disabled>AI 초안 만들기 (준비 중)</button><button type="button" class="btn ghost" data-go="send">AI에 전달될 정보 미리보기</button><button type="button" class="btn ghost" data-go="demo">가상 데이터로 체험하기</button><button type="button" class="btn ghost" data-go="live">실제 AI로 체험하기 (가상 자료만)</button></div></section>
          <section class="box"><h3>준비 상태</h3><p>추가 정보 ${fieldList(W.app.mode).filter((f) => extraText(W.app, f.key)).length}개를 적었고, 이미 글을 쓴 항목은 ${W.app.items.filter((it) => it.text.trim()).length}개입니다.</p><details class="more"><summary><span>항목별로 보기</span><span class="arrow">▸</span></summary><div class="inner"><p class="none">기업명처럼 프로필 기본정보로 채우는 항목은 뺐습니다.</p><ul class="as-done">${targets(W.app).filter((it) => !isBasicInfo(it)).map((it) => { const fs = fieldList(W.app.mode).filter((f) => usedBy(f, { ...W.app, items: [it], assist: { ...W.app.assist, dir: { scope: 'all' } } }).length), ok = fs.filter((f) => ['extra', 'profile'].includes(known(f, W.app, c))); return `<li><span><b>${esc(clip(it.title || '제목 없음', 90))}</b><br><span class="none">${it.text.trim() ? '이미 쓴 글 있음 · ' : ''}${ok.length ? `준비된 정보: ${esc(ok.map((f) => f.label).join(', '))}` : fs.length ? `추가 정보 없음 (도움이 되는 정보: ${esc(fs.slice(0, 3).map((f) => f.label).join(', '))})` : '맞는 추가 정보 칸이 없습니다'}</span></span></li>`; }).join('') || '<li class="none">작성할 항목을 4단계에서 골라 주세요.</li>'}</ul></div></details>${miss}${lack}</section>`;
      }
      const sample = ds.some((it) => draftOf(it).by === 'sample'), l = list(), m = draftSum(W.app, l), stat = (n, t, bad) => `<li class="${bad && n ? 'bad' : ''}"><b>${n}</b><span>${t}</span></li>`;
      ui.items ??= new Set([ds[0].id]);
      return `<section class="box"><h3>${sample ? '준비된 예시 초안' : 'AI 초안'} ${ds.length}개 항목</h3>${sample ? '' : '<div class="ai-label">AI로 생성됨 · 참고용 · 최종 판단은 담당자</div>'}
          <ul class="dr-sum" data-sum>${stat(m.total, '총 작성 항목')}${stat(m.done, '작성 완료')}${stat(m.lack, '필수 정보 부족', 1)}${stat(m.check, '추가 확인 필요 문장', 1)}</ul>
          <p class="none" data-sumsay>${esc(sumSay(m))}</p>${W.live ? `<p class="none" data-left>${esc(W.live.leftText())}</p>` : ''}${prog}
          <p>문장을 확인하고 필요한 것만 골라 본문에 반영하세요. 초안은 저절로 들어가지 않습니다.</p>
          <div class="btn-row"><button type="button" class="btn ghost" data-go="check">제출 전 점검</button><button type="button" class="btn ghost" data-go="out">제출용 본문 미리보기</button>${W.demo ? '' : '<button type="button" class="btn ghost" data-go="judge">AI 모의 심사위원</button>'}</div>
          <details class="more" data-mr="top"${ui.mr.has('top') ? ' open' : ''}><summary><span>더보기: 초안 다시 만들기·미확인 정보${W.demo ? '·체험 안내' : '·새 지원서로 저장'}</span><span class="arrow">▸</span></summary><div class="inner">
            <div class="btn-row">${W.ai.on ? `<button type="button" class="btn ghost" data-go="send">${W.demo && !W.live ? '모의 응답으로 다시 만들기' : '초안 전체 다시 만들기'}</button>` : ''}<button type="button" class="btn ghost" data-go="fork"${W.demo ? ' disabled' : ''}>고른 초안을 새 지원서로 저장</button>${W.live ? '' : '<button type="button" class="btn ghost" data-go="send">AI에 전달될 정보 미리보기</button>'}</div>
            ${sample ? '<p class="none">가상 정보로 사람이 미리 써 둔 글입니다. 바꾼 답은 이 글에 반영되지 않으며, 작성 방식을 바꿔 [모의 응답으로 다시 만들기]를 누르면 미리 써 둔 다른 예시를 보여 줍니다.</p>' : ''}${W.demo ? '<p class="none">체험 내용은 저장하지 않으므로 새 지원서로 저장할 수 없습니다. 아래에서 문장을 고쳐 볼 수는 있지만, 고친 글은 이 화면에만 있고 AI로 보내지 않습니다.</p>' : ''}<p class="none">'근거 있음'은 자료에 그 문장이 있다는 뜻입니다. 초안 문장 전체가 사실이라는 뜻은 아닙니다.</p>${miss}${lack}</div></details></section>
        <div class="as-tool"><span class="as-fold"><button type="button" class="btn ghost" data-fold="1">전체 펼치기</button><button type="button" class="btn ghost" data-fold="0">전체 접기</button><button type="button" class="btn ghost" data-all aria-pressed="${ui.all}">근거 확인 모드 ${ui.all ? '끄기' : '켜기'}</button></span>${ds.length > 1 ? `<label class="sr" for="${id('jump')}">항목으로 이동</label><select id="${id('jump')}" data-jump><option value="">항목으로 이동</option>${ds.map((it) => `<option value="${esc(it.id)}">${esc(clip(it.title || '제목 없음', 40))}</option>`).join('')}</select>` : ''}</div>
        ${ds.map((it) => `<details class="box dr" data-dr="${esc(it.id)}"${ui.items.has(it.id) ? ' open' : ''}>${draftHtml(it, l)}</details>`).join('')}`;
    }
    const sumSay = (m) => [`작성 완료는 질문에 답하는 초안이 있는 항목입니다. 제출 전에 직접 확인해 주세요.`, `본문에 반영한 항목 ${m.used}개`, m.over ? `글자 수 초과 ${m.over}개` : '', m.none ? `아직 쓰지 않은 항목 ${m.none}개` : ''].filter(Boolean).join(' · ');
    function resum() { const el = q('[data-sum]'); if (!el) return; const m = draftSum(W.app, list()); [m.total, m.done, m.lack, m.check].forEach((n, i) => { el.children[i].querySelector('b').textContent = n; if (i > 1) el.children[i].classList.toggle('bad', n > 0); }); q('[data-sumsay]').textContent = sumSay(m); nav(); }
    const pickOf = (it, l) => (ui.picked[it.id] ??= new Set(draftOf(it).parts.filter((p) => fresh1(it, p) && !needCheck(p, l)).map((p) => p.id)));
    const fresh1 = (it, p) => usable(p) && !p.used && !inBody(it, p.text); // 아직 본문에 넣지 않은 문장
    const toAdd = (it, l) => draftOf(it).parts.filter((p) => usable(p) && pickOf(it, l).has(p.id) && !inBody(it, p.text));
    const toSwap = (it, l) => draftOf(it).parts.filter((p) => usable(p) && (pickOf(it, l).has(p.id) || (p.used && inBody(it, p.text)))); // 바꾸기: 고른 문장과 이미 반영한 문장
    const strsOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    const lacks = (parts) => parts.some((p) => p.kind === 'missing'); // 꼭 필요한 정보가 빠진 항목
    const RE = ['improve', 'polish', 'shorter', 'longer', 'reword'];
    const DR_ST = { done: ['✓ 작성 완료', 's1'], lack: ['– 정보 부족', 'as-miss'], over: ['! 글자 수 초과', 'v'], none: ['작성 전', ''] };
    function draftHtml(it, l) {
      const d = draftOf(it), pick = pickOf(it, l), past = pastOf(it).length, parts = d.parts, olds = oldsOf(it).length, warn = strsOf(d.warn), tips = strsOf(d.tips), over = measure(it, parts.filter(usable).map((p) => p.text.trim()).join('\n')).over, body = !!it.text.trim(), x = draftState(it, l), key = (k) => `data-mr="${k}|${esc(it.id)}"${ui.mr.has(`${k}|${it.id}`) ? ' open' : ''}`, re = W.live ? liveRe() : W.ai.on ? RE.map((k) => `<button type="button" class="lnk${k === 'shorter' && over ? ' hot' : ''}" data-re="${k}">${esc(ACTIONS[k][0])}</button>`).join('') : '';
      return `<summary><h3>${esc(it.title || '제목 없음')}</h3><span class="dr-st">${it.need ? tag('필수', 'v') : ''}${tag(x.k === 'lack' && !x.empty ? '– 필수 정보 부족' : DR_ST[x.k][0], DR_ST[x.k][1])}${x.check ? tag(`! 확인 필요 ${x.check}`, 'v') : ''}${x.used ? tag('반영함', 's1') : ''}<span class="none">${esc(cntText(it, x.text))}</span></span></summary>
        ${it.q && it.q !== it.title ? `<p class="hint">신청서 질문: ${esc(it.q)}</p>` : ''}${warn.length ? `<ul class="as-ul as-dw">${warn.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}<div class="as-cmp${body ? '' : ' one'}">${body ? `<div><h4>지금 지원서의 글 ${tag(parts.some((p) => p.used) ? '초안을 반영함' : '직접 작성', parts.some((p) => p.used) ? '' : 's1')}</h4><div class="txt wrap-all" data-cur>${esc(it.text)}</div><p class="none">${esc(cntText(it, it.text))}</p></div>` : ''}
        <div>${body ? `<h4>${d.by === 'sample' ? '예시' : 'AI'} 초안</h4>` : ''}${parts.map((p, i) => partHtml(it, p, l, pick, i, parts.length)).join('')}${parts.length ? '' : '<p class="none">문장을 모두 지웠습니다. 더보기에서 되살리거나 새로 쓸 수 있습니다.</p>'}${ui.add === `${it.id}|` ? addHtml() : ''}${tips.length && !lacks(parts) ? `<details class="more" ${key('tip')}><summary><span>더 좋아지는 보완 · 선택 ${tips.length}개</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-ul">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><p class="none">없어도 초안은 완성된 상태입니다. 본문에는 넣지 않습니다.</p>${lackOf(it).length ? lackHtml(it) : ''}</div></details>` : ''}<p class="none" data-after></p></div></div>
        <div class="dr-acts"><button type="button" class="btn primary" data-dr-do="add"${parts.some(usable) ? '' : ' disabled'}>${body ? '본문 뒤에 추가' : '본문에 반영'}</button>${body && parts.some(usable) ? '<button type="button" class="btn ghost" data-dr-do="swap">본문과 바꾸기</button>' : ''}${it.undo ? '<button type="button" class="btn ghost" data-dr-do="undo">반영 취소</button>' : ''}
          ${re ? `<details class="dr-m" ${key('re')}><summary class="btn ghost">AI 재작성</summary><div class="fm-acts as-re">${re}</div>${W.live ? '<p class="none">가상 자료로 이 항목만 처음부터 다시 씁니다. 화면에서 고친 문장은 보내지 않습니다. 누르면 보낼 자료를 먼저 보여 드리고, 보내면 횟수 1번을 씁니다.</p>' : ''}</details>` : ''}
          <details class="dr-m" ${key('etc')}><summary class="btn ghost">더보기</summary><div class="fm-acts"><button type="button" class="lnk" data-dr-do="pick">${parts.some((p) => fresh1(it, p) && !needCheck(p, l) && !pick.has(p.id)) ? '확인된 문장 모두 고르기' : '고르기 풀기'}</button>${past ? `<button type="button" class="lnk" data-dr-do="past">이전 내용 ${past}개</button>` : ''}${olds ? `<button type="button" class="lnk" data-dr-do="olds">이전 초안 ${olds}개</button>` : ''}</div>${cutsHtml(it, d)}
            <details class="more" data-chg ${key('chg')}><summary><span>반영하면 바뀔 모습 보기</span><span class="arrow">▸</span></summary><div class="inner" data-diff></div></details>
            ${tips.length && lacks(parts) ? `<h4>AI의 작성 제안 ${tips.length}개</h4><ul class="as-ul">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><p class="none">제안일 뿐이며 본문에 넣지 않습니다.</p>` : ''}${d.action && ACTIONS[d.action] ? `<p class="none">${esc(ACTIONS[d.action][0])}${d.at ? ` · ${esc(H.stamp(d.at))}` : ''}</p>` : ''}</details></div>`;
    }
    // 정보 부족: 무엇이 모자라고 어떻게 채우는지. 이 항목에 쓰이는데 아직 비어 있는 칸을 찾아 물음과 예를 보여 준다
    const lackOf = (it) => { const one = { ...W.app, items: [it], assist: { ...W.app.assist, dir: { scope: 'all', picks: [] } } }; return fieldList(W.app.mode).filter((f) => f.q && usedBy(f, one).length && !known(f, W.app, W.ctx())).map((f) => ({ f, w: pairScore(f.label, `${it.title} ${it.q ?? ''}`) })).sort((x, y) => y.w - x.w).slice(0, 3).map((x) => x.f); };
    const pairScore = (x, y) => { const p = pairs(x), k = pairs(y); let n = 0; for (const g of p) if (k.has(g)) n++; return p.size ? n / p.size : 0; };
    const moreFor = (f) => MORE[Object.keys(MODE).find((k) => MODE[k] === W.app.mode)].find((x) => x[1] === f.key);
    function lackHtml(it) {
      const fs = lackOf(it), can = W.demo ? fs.filter((f) => moreFor(f)) : fs;
      return `${fs.length ? `<p class="none">보완하면 쓸 수 있는 정보</p><ul class="as-ul">${fs.map((f) => `<li><b>${esc(f.label)}</b>: ${esc(f.q)}${W.demo ? '' : `<br><span class="none">${esc(f.eg)}</span>`}</li>`).join('')}</ul>` : '<p class="none">위 내용을 정한 뒤 [문장 직접 추가]나 직접 작성 화면에서 적어 주세요.</p>'}
        ${!W.demo ? `<div class="btn-row"><button type="button" class="btn ghost" data-fill="${esc(fs[0]?.key ?? '')}">추가 정보 적으러 가기</button></div>` : can.length ? `<div class="btn-row"><button type="button" class="btn ghost" data-fill="${esc(can[0].key)}">준비된 가상 정보에서 고르기</button></div>${W.live ? '<p class="none">고른 뒤 [AI 재작성]을 누르면 그 정보로 다시 씁니다.</p>' : ''}` : '<p class="none">이 체험에는 이 항목에 더해 볼 가상 정보가 없습니다.</p>'}`;
    }
    // 실제 AI 체험: 이 항목만 처음부터 다시. 미리 써 둔 가상 글을 고쳐 보는 방식(줄이기 등)은 4단계에서만 고른다(방금 받은 초안을 고치는 것으로 오해하지 않게)
    const liveRe = () => [['normal', '다시 쓰기'], ['short', '더 짧게'], ['long', '더 자세히']].map(([k, t]) => `<button type="button" class="lnk" data-re="pick:${k}">${t}</button>`).join('');
    const cntText = (it, t) => { const m = measure(it, t); return `${m.n.toLocaleString()}${m.unit}${it.limit ? ` / ${it.limit.toLocaleString()}${m.unit}` : ''}${m.over ? ` · 제한보다 ${m.over.toLocaleString()}${m.unit} 많습니다` : ''}`; };
    // 바뀌는 곳: 빠지는 글은 줄을 긋고, 더해지는 글은 밑줄과 바탕색으로. 색만으로 구분하지 않는다
    const diffHtml = (a, b) => `<div class="df">${diffText(a, b).map((x, i, l) => (x.t === 'same' ? esc(x.text) : x.t === 'add' ? `<ins>${esc(x.text)}</ins>` : `<del>${esc(x.text)}</del>${l[i + 1]?.t === 'add' ? '<br>' : ''}`)).join('')}</div><p class="none"><ins>더해지는 글</ins> · <del>빠지는 글</del></p>`;
    const nextOf = (it, how, l = []) => { const t = (how === 'add' ? toAdd : toSwap)(it, l).map((p) => p.text.trim()).join('\n'); return how === 'add' && it.text.trim() && t ? `${it.text.trimEnd()}\n${t}` : t; };
    const addHtml = () => `<div class="part" data-new><textarea data-newt rows="3" maxlength="${TEXT_MAX}" spellcheck="false" aria-label="새 문장" placeholder="직접 쓸 문장"></textarea><p class="none">직접 쓴 문장에는 AI가 확인한 근거가 붙지 않습니다.</p><div class="btn-row"><button type="button" class="btn primary" data-newok>문장 추가</button><button type="button" class="btn ghost" data-newno>취소</button></div></div>`;
    const cutsHtml = (it, d) => { const c = cutsOf(d); return `<div class="fm-acts"><button type="button" class="lnk" data-dr-do="addlast">＋ 문장 직접 추가</button>${c.length ? `<button type="button" class="lnk" data-dr-do="cuts" aria-expanded="${ui.cut.has(it.id)}">지우거나 바꾼 문장 ${c.length}개</button>` : ''}</div>${c.length && ui.cut.has(it.id) ? `<ul class="as-done">${c.map((p) => `<li><span><span class="none">${esc(p.why ?? '지움')} · ${esc(H.stamp(p.cutAt))}</span><br><span class="wrap-all">${esc(p.text)}</span></span><button type="button" class="lnk" data-uncut="${esc(p.id)}">되살리기</button></li>`).join('')}</ul>` : ''}`; };
    function partHtml(it, p, l, pick, i, n) {
      const key = `${it.id}|${p.id}`, bs = basisOf(p), no = p.kind === 'missing', st = partState(p, l), chk = st === 'check' || (st === 'idea'), odd = no || p.mine ? [] : strayNumbers(p), fresh = freshNumbers(p), rk = no ? [] : risks(p, l), sample = draftOf(it).by === 'sample', open = ui.all || ui.basis.has(key), edited = isEdited(p);
      const tail = ui.add === key ? addHtml() : '', menuBtn = `<button type="button" class="lnk" data-pt="menu" aria-expanded="${ui.menu === key}" aria-label="문장 ${i + 1} 더 보기">더 보기</button>`;
      const menu = ui.menu !== key ? '' : `<div class="pt-menu">${no ? '' : W.live ? '<p class="none">문장 하나만 AI로 다시 쓰기는 이 체험에서 쓸 수 없습니다. 화면의 문장을 무료 AI로 보내지 않기 때문입니다. [직접 수정]으로 고치거나 항목 아래의 [AI 재작성]을 눌러 주세요.</p>' : `<div class="fm-acts"><span class="none">이 문장만 다시 쓰기</span>${Object.entries(SENTENCE).map(([k, [t]]) => `<button type="button" class="lnk" data-rw="${k}">${t}</button>`).join('')}</div>${ui.askt === key ? `<div class="field"><label>어떻게 바꿀까요?<textarea data-askt rows="2" maxlength="300" spellcheck="false" placeholder="예: 고객 입장에서 써 주세요"></textarea></label><div class="btn-row"><button type="button" class="btn ghost" data-rwgo>이 요청으로 다시 쓰기</button></div></div>` : ''}${W.ai.on ? '' : '<p class="none">AI가 아직 연결되지 않아 요청만 적어 둡니다. 바깥으로 보내지 않습니다.</p>'}`}
        <div class="fm-acts"><button type="button" class="lnk" data-pt="up"${i ? '' : ' disabled'}>위로</button><button type="button" class="lnk" data-pt="down"${i < n - 1 ? '' : ' disabled'}>아래로</button><button type="button" class="lnk" data-pt="add">아래에 문장 추가</button><button type="button" class="lnk danger-t" data-pt="cut">지우기</button></div></div>`;
      if (ui.edit === key) return `<div class="part" data-part="${esc(p.id)}"><textarea data-edit rows="4" maxlength="${TEXT_MAX}" spellcheck="false" aria-label="초안 고치기">${esc(p.text)}</textarea><p class="none">고치면 연결된 근거와 맞는지 다시 확인합니다.</p><div class="btn-row"><button type="button" class="btn primary" data-pt="ok">고친 내용 저장</button><button type="button" class="btn ghost" data-pt="no">취소</button>${edited ? '<button type="button" class="btn ghost" data-pt="first">처음 초안으로</button>' : ''}</div></div>`;
      if (no) return `<div class="part miss" data-part="${esc(p.id)}"><p>${tag(`${PART_ST.missing[0]} ${PART_KIND.missing}`, 'as-miss')}<br>${esc(p.text)}</p>${n - 1 === i || !draftOf(it).parts.slice(i + 1).some((x) => x.kind === 'missing') ? lackHtml(it) : ''}<div class="part-f">${menuBtn}</div>${menu}</div>${tail}`;
      const say = [st === 'idea' ? '자료에 없는 AI 제안입니다.' : '', p.mine ? '' : typeof p.note === 'string' ? p.note : '', fresh.length ? `고치면서 직접 넣은 숫자(${fresh.join(', ')})는 AI가 확인한 근거가 없습니다.` : '', odd.some((x) => !fresh.includes(x)) ? `근거에서 찾지 못한 숫자(${odd.filter((x) => !fresh.includes(x)).join(', ')})가 있습니다.` : '', ...rk.map((t) => `${t}.`)].filter(Boolean).join(' ') || (!bs.length ? '연결된 근거가 없습니다.' : '근거 문장을 다시 확인해 주세요.');
      const mark = [st !== 'edited' ? tag(open || st !== 'ok' ? `${PART_ST[st][0]} ${PART_ST[st][1]}` : '✓ 근거 있음', chk ? 'v' : p.mine || edited ? 's2' : '') : '', edited ? tag(`${PART_ST.edited[0]} ${PART_ST.edited[1]}`, 's2') : '', inBody(it, p.text) ? tag('반영함', 's1') : p.used ? tag('반영한 뒤 본문이 바뀜', 'v') : '', p.want ? tag('다시 쓰기 요청 준비됨', 'v') : ''].join('');
      const cand = open && (!bs.length || odd.length || (edited && chk)) ? candidates(p, l) : [];
      const basis = !open ? '' : `<div class="basis-box">${sample ? `<p>${tag('예시 근거 · 가상', 'v')}</p>` : ''}${bs.map((b) => { const w = usedWords(p.text, b.quote), at = basisPlace(b, W.app.mode); return `<div>${typeof b.id === 'string' ? `<span class="none">[${esc(b.id)}]</span> ` : ''}<b>${esc(basisName(b, W.app.mode))}</b> · ${esc(b.label ?? '')}<q>${esc(b.quote)}</q>${w.length ? `<p class="bs-w">이 문장과 겹치는 말: ${esc(w.join(' · '))}</p>` : '<p class="bs-w">이 문장과 겹치는 말이 없습니다. 뜻이 맞는지 직접 확인해 주세요.</p>'}<small>${basisFound(b, l) ? (sample ? '✓ 가상 자료에 있는 문장' : '✓ 지금 자료에 있는 문장') : '⚠ 지금 자료에서 이 문장을 찾지 못했습니다. 자료가 바뀌었을 수 있습니다.'}${at ? ` · 위치: ${esc(at)}` : ''}${b.by === 'me' ? ' · 내가 연결함' : ''}<br>${esc(sample ? '체험용 가상 자료이며 실제 자료가 아닙니다.' : basisNote(b.type))}${typeof b.at === 'string' && !Number.isNaN(Date.parse(b.at)) ? ` · 자료 시점 ${esc(H.stamp(b.at))}` : ''}${/^https?:/.test(b.url ?? '') ? ` · <a class="lnk" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">공고 원문 ↗</a>` : ''}</small></div>`; }).join('') || `<p>${p.mine ? '직접 쓴 문장입니다. AI가 확인한 근거가 없습니다.' : p.idea ? '<b>AI가 제안한 내용</b> · 자료에 없는 제안이라 출처가 없습니다. 실제로 할 일이거나 사실일 때만 써 주세요.' : '연결된 근거가 없습니다. 사실인지 직접 확인한 뒤 써 주세요.'}</p>`}${odd.length ? `<p class="as-warn">근거에서 찾지 못한 숫자: ${esc(odd.join(', '))}</p>` : ''}${edited ? `<p class="none">처음 초안: ${esc(p.was)}${p.at ? ` · 고친 때 ${esc(H.stamp(p.at))}` : ''}</p>` : ''}${p.used ? `<p class="none">본문에 반영한 때: ${esc(H.stamp(p.used))}</p>` : ''}${cand.length ? `<div><b>관련 있어 보이는 자료</b><ul class="as-done">${cand.map((c, k) => `<li><span>${esc(basisName(c, W.app.mode))} · ${esc(c.label)}<br>“${esc(clip(c.quote, 140))}”</span><button type="button" class="lnk" data-link="${k}">근거로 연결</button></li>`).join('')}</ul></div>` : ''}</div>`;
      return `<div class="part${chk ? ' chk' : ''}" data-part="${esc(p.id)}"><label><input type="checkbox" data-pp${pick.has(p.id) ? ' checked' : ''}><span class="wrap-all">${esc(p.text)}</span></label>
          ${chk ? `<p class="as-note">확인할 점: ${esc(open ? say : clip(say, 110))}</p>` : ''}<div class="part-f">${mark}<button type="button" class="lnk" data-pt="basis" aria-expanded="${open}">${open ? '근거 접기' : `근거 보기${bs.length ? ` ${bs.length}` : ''}`}</button><button type="button" class="lnk" data-pt="edit">직접 수정</button>${menuBtn}</div>
          ${p.want ? `<p class="as-note">준비한 요청: ${esc(SENTENCE[p.want.k]?.[0] ?? '')}${p.want.note ? ` · ${esc(p.want.note)}` : ''} <button type="button" class="lnk" data-rwsee>전달될 정보 보기</button><button type="button" class="lnk" data-rwno>요청 지우기</button></p>` : ''}${menu}${basis}</div>${tail}`;
    }
    const itemBy = (el) => W.app.items.find((it) => it.id === el.closest('[data-dr]')?.dataset.dr);
    function redraw(it) { const el = [...root.querySelectorAll('[data-dr]')].find((x) => x.dataset.dr === it.id); if (!el) return; ui.here = it.id; el.innerHTML = draftHtml(it, list()); after(it, el); for (const t of el.querySelectorAll('textarea')) H.grow(t); }
    function after(it, el) { // 고른 문장을 넣으면 분량이 얼마나 되는지, 어떻게 바뀌는지
      const l = list(), n = toAdd(it, l).length, t = nextOf(it, 'add', l), some = nextOf(it, 'swap', l), full = draftOf(it).parts.filter(usable);
      el.querySelector('[data-after]').textContent = n ? `고른 문장 ${n}개를 넣으면 ${cntText(it, t)}` : !full.length ? '' : full.every((p) => inBody(it, p.text)) ? '모든 문장이 본문에 있습니다. 같은 문장은 다시 넣지 않습니다.' : '고른 문장이 없습니다.';
      const add = el.querySelector('[data-dr-do="add"]'), first = add && !add.dataset.t ? (add.dataset.t = add.textContent) : add?.dataset.t; if (add) add.textContent = n || !full.length ? first : full.every((p) => inBody(it, p.text)) ? '반영 완료' : first;
      const box = el.querySelector('[data-diff]');
      box.innerHTML = !some ? '<p class="none">고른 문장이 없습니다.</p>' : it.text.trim() ? `${n ? `<h4>뒤에 이어 넣기</h4>${diffHtml(it.text, t)}` : ''}<h4>지금 글과 바꾸기</h4>${diffHtml(it.text, some)}` : diffHtml('', some);
      resum();
    }
    async function applyOne(it, how) {
      const l = list(), had = draftOf(it).parts.filter((p) => usable(p) && pickOf(it, l).has(p.id) && inBody(it, p.text)).length, ps = (how === 'add' ? toAdd : toSwap)(it, l), ids = ps.map((p) => p.id), warn = ps.filter((p) => needCheck(p, l)).length, dup = how === 'add' ? ps.filter((p) => nearBody(it, p.text)).length : 0;
      if (!ps.length) { toast(had || draftOf(it).parts.some((p) => usable(p) && inBody(it, p.text)) ? '이미 본문에 있는 문장이라 다시 넣지 않았습니다.' : '반영할 문장을 골라 주세요.'); return; }
      if ((how === 'swap' || warn || dup) && await ask(how === 'swap' ? '지금 글을 초안으로 바꿀까요?' : warn ? '확인이 필요한 문장이 있습니다' : '비슷한 문장이 이미 있습니다', `${how === 'swap' ? `'${clip(it.title, 60)}'에 쓴 글을 고른 문장 ${ps.length}개로 바꿉니다. 지금 글은 [이전 내용]에 남겨 두어 되살릴 수 있습니다.` : `고른 문장 ${ps.length}개를 넣습니다.`}${dup ? `\n\n${dup}개는 본문에 거의 같은 문장이 있습니다. 넣으면 내용이 겹칠 수 있습니다.` : ''}${warn ? `\n\n고른 문장 가운데 ${warn}개는 근거가 부족하거나 확인이 필요합니다. 사실인지 확인한 뒤 제출해 주세요.` : ''}`, [{ id: 'go', label: how === 'swap' ? '바꾸기' : '넣기', cls: 'primary' }, H.CANCEL], how === 'swap' ? { html: `<h3>바뀐 뒤의 모습</h3>${diffHtml(it.text, nextOf(it, 'swap', l))}<p class="none">취소하면 기존 내용을 그대로 둡니다.${draftOf(it).parts.some((p) => usable(p) && !ids.includes(p.id)) ? ' 고르지 않은 초안 문장은 초안에 그대로 남습니다.' : ''}</p>` } : undefined) !== 'go') return;
      if (!applyDraft(it, ids, how, newId, now())) { toast('바뀐 내용이 없습니다.'); return; }
      delete ui.picked[it.id]; save(true); redraw(it); toast(`지원서에 반영했습니다. ${had && how === 'add' ? `이미 있던 문장 ${had}개는 넣지 않았습니다. ` : ''}[반영 취소]로 되돌릴 수 있습니다.`);
    }
    async function applyAll() {
      const l = list(), all = drafts().map((it) => ({ it, ids: toAdd(it, l).map((p) => p.id) })).filter((x) => x.ids.length), full = all.filter((x) => x.it.text.trim());
      if (!all.length) { toast('반영할 문장을 골라 주세요.'); return; }
      const warn = all.reduce((n, x) => n + draftOf(x.it).parts.filter((p) => x.ids.includes(p.id) && needCheck(p, l)).length, 0);
      const how = await ask('고른 초안을 모두 반영할까요?', `항목 ${all.length}개에 고른 문장을 넣습니다.\n${full.length ? `이미 쓴 글이 있는 항목 ${full.length}개: ${full.map((x) => clip(x.it.title, 20)).join(', ')}\n쓴 글은 지우지 않고 뒤에 이어 넣습니다.` : '이미 쓴 글이 있는 항목은 없습니다.'}${warn ? `\n\n확인이 필요한 문장 ${warn}개가 들어 있습니다.` : ''}`,
        [{ id: 'all', label: full.length ? '모두 반영(뒤에 이어 넣기)' : '모두 반영', cls: 'primary' }, ...(full.length && full.length < all.length ? [{ id: 'blank', label: '빈 항목에만 반영' }] : []), H.CANCEL]);
      if (how !== 'all' && how !== 'blank') return;
      let n = 0;
      for (const x of all) if (how === 'all' || !x.it.text.trim()) if (applyDraft(x.it, x.ids, 'add', newId, now())) { n++; delete ui.picked[x.it.id]; }
      const y = window.scrollY; save(true); body(); afterAll(); window.scrollTo({ top: y }); toast(`항목 ${n}개에 반영했습니다. 항목마다 [반영 취소]로 되돌릴 수 있습니다.`);
    }
    const afterAll = () => { for (const it of drafts()) { const el = [...root.querySelectorAll('[data-dr]')].find((x) => x.dataset.dr === it.id); if (el) after(it, el); } };

    // ── 움직임
    const show = () => { const y = window.scrollY; body(); if (a().step === 5) window.scrollTo({ top: y }); if (a().step === 5) { afterAll(); tick(); } count(); };
    function goStep(n) {
      if (n < 1 || n > STEPS.length) return;
      a().step = n; ui.q = null; ui.eg = false; ui.rel = false; ui.edit = null; ui.last = null; save(); if (n !== 3) ui.back = null; draw(); if (n === 5) afterAll();
      root.scrollIntoView({ block: 'start' }); q('[aria-current="step"]')?.focus({ preventScroll: true });
      if (n === 5 && ui.here) seeItem(ui.here); // 보던 항목으로 돌아간다
    }
    function seeItem(x) { const el = [...root.querySelectorAll('[data-dr]')].find((y) => y.dataset.dr === x); if (!el) return; el.open = true; ui.items?.add(x); el.scrollIntoView({ block: 'start' }); }
    root.addEventListener('input', (e) => {
      const t = e.target, x = a();
      if (t.matches('textarea')) H.grow(t);
      const warn = t.closest('.field, .as-q')?.querySelector('[data-warn]'), hit = t.matches('[data-ex], [data-ans]') ? privacyHit(t.value) : null;
      if (warn) { warn.hidden = !hit; warn.textContent = warnText(hit); }
      if (t.dataset.ex) { x.extra[t.dataset.ex] = t.value; save(); const g = t.closest('[data-g]'), fs = [...g.querySelectorAll('[data-ex]')]; g.querySelector('[data-n]').textContent = `${fs.filter((y) => y.value.trim()).length}/${fs.length} 적음`; count(); }
      else if (t.dataset.nt) { x.notice[t.dataset.nt] = t.value; save(); }
      else if (t.matches('[data-note]')) { x.dir.note = t.value; save(); }
      else if (t.matches('[data-ans]')) { // 쓰는 중인 답변도 바로 저장한다(새로고침해도 남게)
        const cur = questions(W.app, W.ctx()).find((y) => y.id === t.closest('[data-q]').dataset.q);
        ui.q = t.closest('[data-q]').dataset.q; root.querySelector('[data-err]').hidden = true;
        if (cur && t.value.trim()) { answer(W.app, cur, 'answered', t.value, now()); save(); }
        else if (cur?.st === 'answered' || cur?.field) { if (cur.field) x.extra[cur.field.key] = ''; delete x.qa[ui.q]; save(); }
      }
    });
    root.addEventListener('change', (e) => {
      const t = e.target, d = a().dir, flip = (arr, v) => { const i = arr.indexOf(v); if (t.checked && i < 0) arr.push(v); if (!t.checked && i >= 0) arr.splice(i, 1); };
      if (t.dataset.lv && W.live) { const v = t.value, k = t.dataset.lv; if (W.live.change(t, W.app)) { body(); root.querySelector(`[data-lv="${k}"][value="${v}"]`)?.focus({ preventScroll: true }); } count(); return; }
      if (t.dataset.use) { a().use[t.dataset.use] = t.checked; save(); }
      else if (t.dataset.scope) { d.scope = t.dataset.scope; q('[data-picks]').hidden = d.scope === 'all'; q('[data-pickhint]').textContent = pickHint(d.scope); save(); count(); }
      else if (t.dataset.pick) { flip(d.picks, t.dataset.pick); save(); count(); }
      else if (t.dataset.dn) { const on = [...root.querySelectorAll('[data-dn]')].filter((x) => x.checked).map((x) => x.dataset.dn); d.note = on.join('\n'); save(); }
      else if (t.dataset.style) { flip(d.style, t.dataset.style); save(); }
      else if (t.matches('[data-jump]')) { seeItem(t.value); t.value = ''; }
      else if (t.matches('[data-pp]')) { const it = itemBy(t), s = pickOf(it, list()), k = t.closest('[data-part]').dataset.part; if (t.checked) s.add(k); else s.delete(k); after(it, t.closest('[data-dr]')); }
    });
    root.addEventListener('toggle', (e) => { const dr = e.target.dataset?.dr, mr = e.target.dataset?.mr, set = dr != null ? ui.items : mr != null ? ui.mr : null; if (set) { if (e.target.open) set.add(dr ?? mr); else set.delete(dr ?? mr); return; } const g = e.target.dataset?.g; if (g == null) return; if (e.target.open) { ui.folds.add(+g); for (const t of e.target.querySelectorAll('textarea')) H.grow(t); } else ui.folds.delete(+g); }, true);
    root.addEventListener('click', async (e) => {
      const at = (k) => e.target.closest(`[data-${k}]`), b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.matches('[data-back5]')) { ui.here = ui.back; ui.back = null; goStep(5); return; }
      if (at('fold')) { const on = at('fold').dataset.fold === '1'; for (const el of root.querySelectorAll('[data-dr]')) { el.open = on; if (on) ui.items.add(el.dataset.dr); else ui.items.delete(el.dataset.dr); } return; }
      if (at('fill')) { // 부족한 정보를 적는(체험은 고르는) 3단계로
        const k = at('fill').dataset.fill, it = itemBy(b); ui.here = ui.back = it.id; goStep(3);
        if (!W.live && k) { ui.tab = questions(W.app, W.ctx()).some((x) => x.id === `f:${k}`) ? 'ask' : 'type'; ui.q = `f:${k}`; }
        show(); if (W.live && k) q(`[data-lv="more"][value="${moreFor(fieldOf(W.app.mode, k))?.[0]}"]`)?.focus({ preventScroll: true }); else (q('[data-ans], [data-qh]') ?? q('[data-tab3]'))?.focus({ preventScroll: true });
        return;
      }
      if (at('step')) { goStep(+at('step').dataset.step); return; }
      if (at('tab3')) { ui.tab = at('tab3').dataset.tab3; ui.q = null; show(); q(`[data-tab3="${ui.tab}"]`).focus({ preventScroll: true }); return; }
      if (at('again')) { ui.q = at('again').dataset.again; ui.eg = false; show(); q('.as-q').scrollIntoView({ block: 'center' }); q('[data-ans], [data-qh]').focus({ preventScroll: true }); return; }
      if (at('eg')) { const d = a().dir, t = at('eg').dataset.eg; if (!d.note.includes(t)) { d.note = [d.note.trimEnd(), t].filter(Boolean).join('\n').slice(0, 1000); q('[data-note]').value = d.note; H.grow(q('[data-note]')); save(); } return; }
      if (at('qmore')) { ui.more++; show(); (q('[data-ans], [data-qh]') ?? q('[data-tab3]')).focus({ preventScroll: true }); return; }
      if (at('rel')) { const qid = b.closest('[data-q]').dataset.q, cur = questions(W.app, W.ctx()).find((x) => x.id === qid), x = related(cur, W.app, W.ctx())[+at('rel').dataset.rel], t = q('[data-ans]'); if (x && !t.value.includes(x.text)) { t.value = [t.value.trimEnd(), x.text].filter(Boolean).join('\n').slice(0, TEXT_MAX); t.dispatchEvent(new Event('input', { bubbles: true })); } b.disabled = true; t.focus({ preventScroll: true }); return; }
      if (at('qa')) {
        const act = at('qa').dataset.qa, qid = b.closest('[data-q]').dataset.q, cur = questions(W.app, W.ctx()).find((x) => x.id === qid), t = q('[data-ans]');
        if (act === 'rel') { ui.rel = !ui.rel; q('.as-rel').hidden = !ui.rel; b.setAttribute('aria-expanded', String(ui.rel)); return; }
        if (act === 'eg') { ui.eg = !ui.eg; q('.as-eg').hidden = !ui.eg; b.setAttribute('aria-expanded', String(ui.eg)); return; }
        if (!cur) return;
        if (W.demo) { const v = readyOf(cur); if (cur.field) a().extra[cur.field.key] = act === 'answered' ? v : ''; answer(W.app, cur, act, act === 'answered' ? v : '', now()); save(); ui.q = null; ui.eg = false; show(); count(); (q('[data-qh]') ?? q('[data-tab3]')).focus({ preventScroll: true }); return; }
        if (act === 'answered' && !t.value.trim()) { q('[data-err]').hidden = false; t.focus(); return; }
        if (act !== 'answered' && t.value.trim() && !W.demo && await ask(`'${QA_ST[act]}'(으)로 바꿀까요?`, '적어 둔 답변은 지워집니다. 남겨 두려면 취소하고 [답변 저장하고 다음]을 눌러 주세요.', [{ id: 'go', label: '답변 지우고 바꾸기', cls: 'danger' }, H.CANCEL]) !== 'go') return;
        if (act !== 'answered' && cur.field) a().extra[cur.field.key] = '';
        answer(W.app, cur, act, t.value.trim(), now()); save(); ui.q = null; ui.eg = false; ui.rel = false; show();
        (q('[data-ans], [data-qh]') ?? q('[data-tab3]')).focus({ preventScroll: true }); return;
      }
      if (b.matches('[data-all]')) { ui.all = !ui.all; show(); q('[data-all]').focus({ preventScroll: true }); return; }
      const boxOf = (it) => [...root.querySelectorAll('[data-dr]')].find((x) => x.dataset.dr === it.id), partEl = (it, pid) => [...boxOf(it).querySelectorAll('[data-part]')].find((x) => x.dataset.part === pid);
      if (b.matches('[data-newok], [data-newno]')) {
        const it = itemBy(b), after1 = ui.add?.split('|')[1], t = b.closest('[data-new]').querySelector('textarea').value.trim();
        if (b.matches('[data-newok]')) { if (!t) { toast('추가할 문장을 적어 주세요.', true); return; } pickOf(it, list()); const p = addPart(draftOf(it), after1 || null, t, newId, now()); if (!needCheck(p, list())) ui.picked[it.id].add(p.id); save(); }
        ui.add = null; redraw(it); return;
      }
      if (at('uncut')) { const it = itemBy(b); pickOf(it, list()); if (uncutPart(draftOf(it), at('uncut').dataset.uncut)) { save(); toast('문장을 되살렸습니다. 넣으려면 골라 주세요.'); } redraw(it); return; }
      if (at('part')) {
        const it = itemBy(b), d = draftOf(it), p = d.parts.find((x) => x.id === at('part').dataset.part), key = `${it.id}|${p.id}`, act = at('pt')?.dataset.pt, rw = at('rw')?.dataset.rw;
        let focus = act;
        if (at('link')) { const x = candidates(p, list())[+at('link').dataset.link]; if (x) { p.basis = [...basisOf(p), { ...x, by: 'me' }]; save(); toast('근거로 연결했습니다. 뜻이 맞는지는 직접 확인해 주세요.'); } focus = 'basis'; }
        else if (rw || b.matches('[data-rwgo], [data-rwsee]')) {
          if (rw === 'ask') { ui.askt = ui.askt === key ? null : key; redraw(it); partEl(it, p.id).querySelector('[data-askt]')?.focus({ preventScroll: true }); return; }
          const see = b.matches('[data-rwsee]'), k = see ? p.want.k : rw ?? 'ask', note = see ? p.want.note : rw ? '' : at('part').querySelector('[data-askt]').value.trim();
          if (k === 'ask' && !note) { toast('어떻게 바꿀지 적어 주세요.', true); return; }
          if (!W.ai.on && !see) { p.want = { k, note, at: now() }; ui.menu = null; ui.askt = null; save(); redraw(it); toast('다시 쓰기 요청을 적어 두었습니다. AI가 연결되면 보낼 수 있습니다.'); return; }
          openSend(W, { action: SENTENCE[k][1], ids: [it.id], part: p.id, style: SENTENCE[k][2], note }); return;
        } else if (b.matches('[data-rwno]')) { p.want = null; save(); focus = 'menu'; }
        else if (act === 'basis') { if (ui.all) { ui.all = false; for (const x of drafts()) for (const y of draftOf(x).parts) ui.basis.add(`${x.id}|${y.id}`); ui.basis.delete(key); show(); partEl(it, p.id).querySelector('[data-pt="basis"]').focus({ preventScroll: true }); return; } if (!ui.basis.delete(key)) ui.basis.add(key); }
        else if (act === 'edit') { ui.edit = key; ui.menu = null; } else if (act === 'menu') { ui.menu = ui.menu === key ? null : key; ui.askt = null; }
        else if (act === 'up' || act === 'down') { if (movePart(d, p.id, act === 'up' ? -1 : 1)) save(); }
        else if (act === 'add') { ui.add = key; ui.menu = null; redraw(it); boxOf(it).querySelector('[data-newt]').focus({ preventScroll: true }); return; }
        else if (act === 'cut') { pickOf(it, list()).delete(p.id); cutPart(d, p.id, now()); ui.menu = null; save(); redraw(it); toast('문장을 초안에서 지웠습니다. [지우거나 바꾼 문장]에서 되살릴 수 있습니다.'); boxOf(it).querySelector('[data-dr-do="cuts"]').focus({ preventScroll: true }); return; }
        else {
          const had = needCheck(p, list()), pick = pickOf(it, list());
          if (act === 'ok') { const t = at('part').querySelector('textarea').value.trim(); if (!t) { toast('내용을 비울 수 없습니다. 쓰지 않으려면 고르지 않으면 됩니다.', true); return; } if (t !== p.text) { editPart(p, t, now()); save(); const bad = needCheck(p, list()); if (bad && !had) pick.delete(p.id); toast(bad ? '저장했습니다. 고친 문장은 근거 확인이 필요해 고르기에서 뺐습니다. 확인한 뒤 직접 골라 주세요.' : had ? '저장했습니다. 남은 확인할 점이 없습니다. 넣으려면 골라 주세요.' : '저장했습니다. 연결된 근거와 다시 견주었습니다.'); } }
          if (act === 'first') { editPart(p, p.was, now()); save(); if (!needCheck(p, list())) pick.add(p.id); else pick.delete(p.id); }
          ui.edit = null; focus = 'edit';
        }
        redraw(it);
        const pt = partEl(it, p.id);
        (act === 'edit' ? pt.querySelector('textarea') : pt.querySelector(`[data-pt="${focus}"]:not(:disabled)`) ?? pt.querySelector('[data-pt="menu"]')).focus({ preventScroll: true }); return;
      }
      if (at('dr-do')) {
        const it = itemBy(b), act = at('dr-do').dataset.drDo;
        if (act === 'past') openPast(W, it, () => { delete ui.picked[it.id]; redraw(it); });
        else if (act === 'addlast') { ui.add = `${it.id}|`; redraw(it); boxOf(it).querySelector('[data-newt]').focus({ preventScroll: true }); }
        else if (act === 'cuts') { if (!ui.cut.delete(it.id)) ui.cut.add(it.id); redraw(it); boxOf(it).querySelector('[data-dr-do="cuts"]')?.focus({ preventScroll: true }); }
        else if (act === 'pick') { const l = list(), s = pickOf(it, l), good = draftOf(it).parts.filter((p) => fresh1(it, p) && !needCheck(p, l)), all = good.every((p) => s.has(p.id)); if (all) s.clear(); else for (const p of good) s.add(p.id); redraw(it); }
        else if (act === 'olds') openOlds(W, it, () => { delete ui.picked[it.id]; ui.edit = null; redraw(it); });
        else if (act === 'undo') { if (undoDraft(it, newId, now())) { delete ui.picked[it.id]; save(true); redraw(it); toast('반영하기 전 글로 되돌렸습니다.'); } } else applyOne(it, act);
        return;
      }
      if (at('re')) { const [action, length] = at('re').dataset.re.split(':'); openSend(W, { action, ids: [itemBy(b).id], ...(length ? { length } : {}) }); return; }
      if (at('jobstop')) { if (job) { job.why = 'stop'; job.ctl.abort(); } return; }
      const go = at('go')?.dataset.go;
      if (go === 'check' || go === 'out') H.final(W, go);
      else if (go === 'send') openSend(W);
      else if (go === 'load') openLoad(W, show);
      else if (go === 'keep') openKeep(W, FIELDS[W.app.mode][+b.dataset.gi], show);
      else if (go === 'applyall') applyAll();
      else if (go === 'fork') { const l = list(), app = JSON.parse(JSON.stringify(W.app)); let n = 0; for (const it of app.items) if (draftOf(it)) { const src = W.app.items.find((x) => x.id === it.id); n += applyDraft(it, [...pickOf(src, l)], 'add', newId, now()) ? 1 : 0; } if (!n) { toast('반영할 문장을 골라 주세요.'); return; } W.go('fork', app); } else if (go) W.go(go);
    });
    function tick() { // 만드는 중 표시와 끝난 뒤 알림
      const el = q('[data-job]'), on = job && same(W, job.id), x = ui.last;
      for (const b of root.querySelectorAll('[data-go="send"], [data-re]')) b.disabled = !!on;
      if (W.live && q('[data-left]')) q('[data-left]').textContent = W.live.leftText(); // 남은 횟수는 이 한 곳에만
      if (!el) return;
      el.innerHTML = on ? `<div class="as-job" role="status"><p class="fm-state"><span class="fm-spin" aria-hidden="true"></span><b>${W.live ? '실제 AI가 초안을 쓰는' : W.demo ? '모의 응답을 처리하는' : '초안을 만드는'} 중${job.all > 1 ? ` (${job.done}/${job.all} 묶음)` : ''}</b></p><p class="none">쓰던 글은 바뀌지 않습니다. ${W.live ? '1분 남짓 걸릴 수 있습니다. 멈추거나 체험을 닫아도 보낸 횟수는 돌아오지 않습니다.' : '다른 지원서로 옮기면 멈춥니다.'}</p><button type="button" class="btn ghost" data-jobstop>멈추기</button></div>`
        : x ? `<div class="as-job${x.err ? ' bad' : ''}" role="${x.err ? 'alert' : 'status'}"><p><b>${esc(x.err ? x.err.message : x.part ? (x.n ? '고른 문장을 다시 썼습니다. 바꾸기 전 문장은 [지우거나 바꾼 문장]에 있습니다.' : '문장을 바꾸지 않았습니다.') : `항목 ${x.n}개의 초안을 받았습니다.`)}</b></p>${x.err ? `<p class="none">${x.n ? `먼저 받은 항목 ${x.n}개는 아래에 남겨 두었습니다. ` : ''}쓰던 글과 앞선 초안은 그대로입니다.${W.live ? ' 미리 준비된 예시를 AI 결과로 대신 보여 드리지 않습니다.' : ''}</p>` : ''}${x.say.length ? `<ul class="as-ul">${[...new Set(x.say)].slice(0, 12).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</div>` : '';
    }
    view = { tick, done: (my) => { ui.last = my; if (my.part) { const s = ui.picked[my.ids?.[0]], it = W.app.items.find((x) => x.id === my.ids?.[0]); ui.menu = null; ui.askt = null; if (s && it && my.n) { s.delete(my.part); for (const p of draftOf(it).parts) if (my.fresh?.includes(p.id) && !needCheck(p, list())) s.add(p.id); } } else { for (const k of my.ids ?? []) { delete ui.picked[k]; ui.items?.add(k); } if (my.ids?.length > 1) ui.items = null; } if (a().step !== 5) { toast(my.err ? my.err.message : `항목 ${my.n}개의 초안을 받았습니다. 5단계에서 확인해 주세요.`, !!my.err); count(); return; } if (my.n && ui.edit == null) { body(); afterAll(); } tick(); count(); } };
    draw(); if (a().step === 5) afterAll(); tick();
    return { draw: () => { draw(); if (a().step === 5) afterAll(); }, refresh, kept: () => !!W.live && (!!job || drafts().length > 0) };
  }

  // ── 이전 내용 복구(직접 작성 화면에서도 쓴다)
  function openPast(W, it, done) {
    const ps = pastOf(it);
    H.openSheet('as-past', '이전 내용', `<p><b>${esc(it.title || '제목 없음')}</b></p><p class="none">글을 바꾸기 직전의 내용을 최근 20개까지 보관합니다. 복구해도 지금 글은 여기에 남습니다.</p>${ps.map((x) => `<section class="as-past"><p><b>${esc(x.why ?? '')}</b> · ${esc(H.stamp(x.at))}${linksOf(x).length ? ` · 근거 기록 ${linksOf(x).length}개` : ''}</p><div class="txt wrap-all">${esc(x.text)}</div><button type="button" class="btn ghost" data-back="${esc(x.id)}"${x.text === it.text ? ' disabled' : ''}>${x.text === it.text ? '지금 글과 같습니다' : '이 내용으로 복구'}</button></section>`).join('')}`);
    for (const b of H.$('sheetBody').querySelectorAll('[data-back]')) b.addEventListener('click', () => { const ok = restorePast(it, b.dataset.back, newId, now()); H.closeSheet(); if (ok) { W.save(true); done?.(); toast('이전 내용으로 복구했습니다.'); } });
  }
  // 다시 만들기 전의 초안
  function openOlds(W, it, done) {
    H.openSheet('as-olds', '이전 초안', `<p><b>${esc(it.title || '제목 없음')}</b></p><p class="none">다시 만들기 전의 초안을 최근 5개까지 보관합니다. 꺼내면 지금 초안과 자리를 바꿉니다. 지원서 본문은 바뀌지 않습니다.</p>${oldsOf(it).map((d) => `<section class="as-past"><p><b>${esc(ACTIONS[d.action]?.[0] ?? '초안')}</b>${d.at ? ` · ${esc(H.stamp(d.at))}` : ''}${d.parts.some(isEdited) || d.parts.some((p) => p.mine) ? ` · 내가 고치거나 쓴 문장 ${d.parts.filter((p) => isEdited(p) || p.mine).length}개` : ''}</p><div class="txt wrap-all">${esc(d.parts.map((p) => p.text).join('\n'))}</div><button type="button" class="btn ghost" data-old="${esc(d.id)}">이 초안 꺼내기</button></section>`).join('')}`);
    for (const b of H.$('sheetBody').querySelectorAll('[data-old]')) b.addEventListener('click', () => { const ok = backDraft(it, b.dataset.old); H.closeSheet(); if (ok) { W.save(); done(); toast('이전 초안을 꺼냈습니다.'); } });
  }
  // ── AI에 전달될 정보 미리보기와 동의. 여기서 고른 것만 요청에 들어간다. 서버가 없으면 보여 주기만 한다
  function openSend(W, opts = {}) {
    if (W.live) { const key = W.app.id; W.live.open(opts, () => { if (same(W, key)) generate(W, { ...opts, consent: true }).catch((e) => toast(e instanceof AiError ? e.message : '초안을 만들지 못했습니다.', true)); }); return; }
    const app = () => scoped(W.app, opts), l = pieces(app(), W.ctx()), groups = [...new Set(l.map((p) => p.group))], un = unknowns(app(), W.ctx()), act = ACTIONS[app().assist.dir.scope], ai = W.ai, key = W.app.id;
    const note = W.demo ? `모의 응답입니다. 바깥으로 아무것도 보내지 않고, 미리 써 둔 예시를 실제와 같은 순서로 처리합니다.` : ai.on ? '아래에서 고른 정보만, [AI에 보내기]를 누를 때만 보냅니다. 원본 신청서 파일과 다른 지원서·다른 프로필의 정보는 보내지 않습니다.' : '지금은 AI가 연결되지 않아 아무것도 보내지 않습니다. AI가 연결되면 이 화면에서 확인하고 동의한 정보만, [보내기]를 누를 때만 보냅니다.';
    H.openSheet('as-send', 'AI에 전달될 정보 미리보기', `<p class="ed-note">${esc(note)}</p>${W.demo ? `<p class="none">“${esc(DEMO_NOTE)}”</p>` : ''}
      <p>작성 방식: <b>${esc(opts.part ? `문장 하나만 다시 쓰기 · ${act[0]}` : act[0])}</b></p><p class="none">쓸 항목: <span id="sndItems"></span></p>
      ${groups.map((g) => `<h4>${esc(g)}</h4><ul class="check-list">${l.filter((p) => p.group === g).map((p) => `<li><label><input type="checkbox" data-snd="${esc(p.id)}"${p.on ? ' checked' : ''}${p.locked ? ' disabled' : ''}><span><b>${esc(clip(p.label, 90))}</b>${p.why ? ` ${tag(p.locked ? `${p.why} · 보낼 수 없음` : p.why, 'v')}` : ''}<br><span class="im-v">${esc(clip(p.text, 200))}</span></span></label></li>`).join('')}</ul>`).join('') || '<p class="none">전달할 정보가 없습니다.</p>'}
      ${un.length ? `<h4>미확인으로 알릴 내용</h4><p class="none">AI가 지어내지 않도록 '모름'으로 알립니다: ${esc(un.map((x) => x.field?.label ?? clip(x.q, 40)).join(' · '))}</p>` : ''}
      <details class="more" id="sndRule"><summary><span>AI에 함께 주는 작성 규칙 보기</span><span class="arrow">▸</span></summary><div class="inner"><div class="txt wrap-all" id="sndSys"></div></div></details>
      ${W.demo ? '' : `<h4>외부 AI 서비스 이용 동의</h4>${ai.on ? `<p class="none">받는 곳: ${esc(ai.company)} · 보관: ${esc(ai.keep)}. 동의하지 않아도 직접 작성은 그대로 쓸 수 있습니다. 동의는 보낼 때마다 받습니다.</p>` : '<p class="none">AI가 연결되면 여기에 받는 회사, 보내는 정보, 보관 기간을 알리고 동의를 받습니다. 동의하지 않아도 직접 작성은 그대로 쓸 수 있습니다.</p>'}
      <div class="inline"><label><input type="checkbox" id="sndOk"${ai.on ? '' : ' disabled'}> 고른 정보를 외부 AI 서비스에 보내는 데 동의합니다${ai.on ? '' : ' (준비 중)'}</label></div>`}
      <p class="none" id="sndN"></p><p class="err" id="sndErr" role="alert" hidden></p><div class="actions"><button type="button" class="btn primary" id="sndGo"${W.demo ? '' : ' disabled'}>${W.demo ? '모의 응답으로 초안 만들기' : ai.on ? 'AI에 보내기' : 'AI에 보내기 (준비 중)'}</button><button type="button" class="btn ghost" id="sndNo">닫기 · 보내지 않음</button></div>`);
    const bs = [...H.$('sheetBody').querySelectorAll('[data-snd]')], err = H.$('sndErr'), packs = () => { try { const p = buildRequests(app(), W.ctx(), newId, !!opts.part); err.hidden = true; return p; } catch (e) { err.textContent = e.message; err.hidden = !ai.on; return []; } };
    const n = () => {
      const p = packs(), names = p.flatMap((x) => x.req.items.map((it) => clip(it.title, 24)));
      H.$('sndN').textContent = `고른 정보 ${bs.filter((b) => b.checked).length}개 / 전체 ${bs.length}개${p.length ? ` · 요청 ${p.length}번 · 약 ${p.reduce((k, x) => k + JSON.stringify(x.req).length, 0).toLocaleString()}자` : ''}`;
      H.$('sndItems').textContent = names.length ? `${names.length}개 (${names.slice(0, 8).join(', ')}${names.length > 8 ? ' 등' : ''})` : '없음';
      H.$('sndSys').textContent = p.length ? promptOf(p[0].req).system : '';
      if (ai.on) H.$('sndGo').disabled = !p.length || !(W.demo || H.$('sndOk').checked);
    };
    n(); for (const b of bs) b.addEventListener('change', () => { openAssist(W.app).use[b.dataset.snd] = b.checked; W.save(); n(); });
    H.$('sndOk')?.addEventListener('change', n);
    H.$('sndGo').addEventListener('click', () => {
      if (H.$('sndGo').disabled || !ai.on) return;
      const consent = W.demo || H.$('sndOk').checked; H.closeSheet();
      if (!same(W, key)) return;
      generate(W, { ...opts, consent }).catch((e) => toast(e instanceof AiError ? e.message : '초안을 만들지 못했습니다.', true));
    });
    H.$('sndNo').addEventListener('click', () => { H.closeSheet(); W.redraw?.(); });
  }
  // ── 공통 상세정보 불러오기·저장. 프로필의 판정 정보(info)는 바꾸지 않는다
  function openLoad(W, done) {
    const c = W.ctx(), fs = fieldList(W.app.mode).filter((f) => f.common && detailText(c.profile, f.key)), key = W.app.id;
    H.openSheet('as-load', '저장해 둔 상세정보 불러오기', `<p><b>${esc(W.who())}</b> 프로필에 저장해 둔 정보입니다. 고른 것만 이 지원서에 넣습니다.</p><ul class="check-list">${fs.map((f) => { const v = detailText(c.profile, f.key), cur = extraText(W.app, f.key); return `<li><label><input type="checkbox" data-ld="${f.key}"${cur === v ? ' disabled' : cur ? '' : ' checked'}><span><b>${esc(f.label)}</b><br><span class="im-v">${esc(v)}</span>${cur === v ? '<br><span class="none">이미 같은 내용입니다.</span>' : cur ? `<br><span class="moved">이 지원서에 적은 내용을 바꿉니다: ${esc(clip(cur, 60))}</span>` : ''}</span></label></li>`; }).join('')}</ul><div class="actions"><button type="button" class="btn primary" id="ldGo">고른 정보 넣기</button></div>`);
    H.$('ldGo').addEventListener('click', () => {
      const on = [...H.$('sheetBody').querySelectorAll('[data-ld]:checked')].map((b) => b.dataset.ld);
      if (!on.length) { toast('넣을 정보를 골라 주세요.'); return; }
      if (W.app.id === key) { const x = openAssist(W.app); for (const k of on) { x.extra[k] = detailText(c.profile, k); if (x.qa[`f:${k}`]) x.qa[`f:${k}`] = { ...x.qa[`f:${k}`], st: 'answered' }; } W.save(); }
      H.closeSheet(); done(); toast(`상세정보 ${on.length}개를 넣었습니다.`);
    });
  }
  function openKeep(W, g, done) {
    const c = W.ctx(), fs = g.f.map(([k]) => fieldOf(W.app.mode, k)).filter((f) => extraText(W.app, f.key) || detailText(c.profile, f.key));
    if (!c.profile) { toast(W.app.demoId ? '시연용 가상 회사에는 상세정보를 저장할 수 없습니다. 이 지원서에는 그대로 저장됩니다.' : '연결된 프로필이 없어 저장할 수 없습니다. 이 지원서에는 그대로 저장됩니다.', true); return; }
    if (!fs.length) { toast('저장할 내용을 먼저 적어 주세요.'); return; }
    H.openSheet('as-keep', `상세정보로 저장 · ${g.h}`, `<p><b>${esc(W.who())}</b> 프로필에 저장합니다. 다른 지원서에서 불러올 수 있고, 판정에 쓰는 프로필 정보는 바뀌지 않습니다.</p><ul class="check-list">${fs.map((f) => { const v = extraText(W.app, f.key), cur = detailText(c.profile, f.key), hit = privacyHit(v); return `<li><label><input type="checkbox" data-kp="${f.key}"${!v || v === cur ? ' disabled' : cur || hit ? '' : ' checked'}><span><b>${esc(f.label)}</b><br><span class="im-v">${esc(v || cur)}</span>${!v ? '<br><span class="none">저장해 둔 내용입니다. 이 지원서에는 적지 않았습니다.</span>' : v === cur ? '<br><span class="none">이미 저장되어 있습니다.</span>' : cur ? `<br><span class="moved">저장해 둔 내용을 바꿉니다: ${esc(clip(cur, 60))}</span>` : ''}${hit ? `<br><span class="moved">${esc(hit)}로 보이는 내용이 있습니다.</span>` : ''}</span></label>${cur ? `<button type="button" class="lnk red" data-kd="${f.key}">저장한 내용 지우기</button>` : ''}</li>`; }).join('')}</ul><div class="actions"><button type="button" class="btn primary" id="kpGo">고른 정보 저장</button></div>`);
    const put = (picks, msg) => { const r = W.putDetail(picks); H.closeSheet(); done(); toast(r === true ? msg : r === 'part' ? '다른 창에서 바뀐 내용이 있어 일부를 저장하지 않았습니다. 다시 확인해 주세요.' : r, r !== true); };
    H.$('kpGo').addEventListener('click', () => {
      const on = [...H.$('sheetBody').querySelectorAll('[data-kp]:checked')].map((b) => b.dataset.kp);
      if (!on.length) { toast('저장할 정보를 골라 주세요.'); return; }
      put(on.map((k) => ({ key: k, text: extraText(W.app, k), base: detailText(c.profile, k) })), `상세정보 ${on.length}개를 저장했습니다.`);
    });
    for (const b of H.$('sheetBody').querySelectorAll('[data-kd]')) b.addEventListener('click', async () => {
      const f = fieldOf(W.app.mode, b.dataset.kd);
      if (await ask('저장해 둔 상세정보를 지울까요?', `'${f.label}'을(를) 프로필의 상세정보에서 지웁니다. 지원서에 적은 내용은 그대로 둡니다.`, [{ id: 'go', label: '지우기', cls: 'danger' }, H.CANCEL]) === 'go') put([{ key: f.key, text: '', base: detailText(c.profile, f.key) }], '상세정보에서 지웠습니다.');
    });
  }
  return { mount, openPast, stop };
}
