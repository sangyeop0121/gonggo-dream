// 실제 Gemini AI 체험(가상 자료만)의 선택 화면·보내기 전 확인 화면. 나머지 화면은 assist-view.js를 그대로 쓴다.
// 보내는 것은 고른 ID·접근 코드·무작위 번호뿐이다(ai-client.js의 liveSend). 화면에 있는 글은 이 파일에서 읽지도 넘기지도 않는다.
import { MODE, LENGTH, FOCUS, MORE, itemsOf, needsBase, baseText, readChoice, addMore, liveRequest } from './assist-live.js';
import { liveSend, serverState, AiError } from './ai-client.js';
import { ACTIONS, STYLE_SAY, promptOf } from './ai-rules.js';
import { SCOPES, STYLES, QA_ST } from './assist.js';

const VISITOR = 'gonggo.ai.visitor'; // 하루 횟수를 세기 위한 무작위 번호. 이름·기기 정보가 아니며, 처음 보낼 때 만든다
let mem = null, code = ''; // 접근 코드는 이 화면이 열려 있는 동안만 기억하고 저장하지 않는다
export const access = { get code() { return code; }, set code(v) { code = v; } }; // 모의 심사 체험과 함께 쓴다(하루 횟수도 함께 센다)
export function visitor() {
  const ok = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v ?? '');
  try { const v = localStorage.getItem(VISITOR); if (ok(v)) return v; } catch { /* 아래에서 만든다 */ }
  mem ??= crypto.randomUUID(); try { localStorage.setItem(VISITOR, mem); } catch { /* 이번에만 쓴다 */ }
  return mem;
}
export const LIVE_NOTE = '실제 Gemini AI 체험입니다. 가상 자료만 보내며, 실제 회사·개인 정보와 지원서는 보내지 않습니다.';

export function makeLive(H, demo, redraw) { // → W.live
  const { esc, clip } = H, items = itemsOf(demo), opt = (on) => (on ? ' checked' : '');
  const choice = { demo, action: 'all', items: [], style: demo === 'biz' ? ['formal'] : [], length: 'normal', focus: demo === 'biz' ? 'real' : '', more: [] };
  let left = null;
  const on = () => serverState() === 'trial', name = (k) => items.find((x) => x.key === k)?.title ?? '';
  const pickOf = (o = {}) => (o.action ? { ...choice, action: o.action, items: o.ids.map((id) => id.replace(/^demo-/, '')), length: o.length ?? choice.length, focus: choice.focus } : { ...choice, items: choice.action === 'all' ? [] : items.map((x) => x.key).filter((k) => choice.items.includes(k)) });
  function pack(o) { // 화면에서 미리 만든 요청: 미리보기와 받은 글 검사에 쓴다. 서버로는 choice와 sum만 간다
    const c = readChoice(pickOf(o));
    if (!c) throw new AiError(choice.action === 'focus' && !choice.focus ? 'note' : 'none');
    return { choice: c, ...liveRequest(c, 'live') };
  }
  const say = (e) => (e.code === 'note' ? '강조할 내용을 4단계에서 골라 주세요.' : e.code === 'base' ? '고른 항목에는 미리 써 둔 가상 글이 없습니다. 다른 항목이나 작성 방식을 골라 주세요.' : e.message);
  const keep = (x) => { if (x && Number.isInteger(x.user) && Number.isInteger(x.total) && !Number.isNaN(Date.parse(x.reset))) left = { user: x.user, total: x.total, reset: x.reset }; };
  const when = (t) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t)); // Gemini의 하루(태평양시간 자정)가 끝나는 때를 한국시간으로
  const leftText = () => (left ? `오늘 남은 횟수: 나 ${left.user}번 · 전체 ${left.total}번 (한국시간 ${when(left.reset)}에 다시 채워집니다)` : '하루에 쓸 수 있는 횟수가 정해져 있습니다. 남은 횟수는 접근 코드를 넣은 뒤 확인할 수 있습니다.');
  const focusHtml = () => `<div class="as-opts" role="radiogroup" aria-label="강조할 내용">${[['', '강조하지 않음'], ...FOCUS[demo]].map(([k, t]) => `<label><input type="radio" name="lv-focus" data-lv="focus" value="${k}"${opt(choice.focus === k)}> ${esc(t)}</label>`).join('')}</div>`;
  const L = {
    choice, on, leftText,
    packs: (app, o) => { const p = pack(o); return [{ req: p.req, map: p.map, choice: p.choice, sum: p.sum, was: Object.fromEntries(app.items.map((it) => [it.id, it.text])) }]; },
    async send(req, { signal, consent, pack: p }) {
      try { const x = await liveSend({ do: 'write', visitor: visitor(), code, adult: consent === true, consent, sum: p.sum, choice: p.choice }, { signal }); keep(x.left); return x.reply; } catch (e) { keep(e.left); if (e.code === 'code') code = ''; throw e; }
    },
    // 1단계: 준비된 평가 기준 가운데 어디에 힘을 줄지 고른다. 4단계의 '강조할 내용'과 같은 값이다(서버가 받는 선택지 그대로)
    step1: () => `<h4>이 공고에서 무엇에 힘을 줄까요<span class="opt">하나 선택</span></h4>${focusHtml()}<p class="none">4단계의 '강조할 내용'과 같은 선택입니다. 지원금·자부담·평가 기준은 고르지 않아도 항상 함께 전달됩니다.</p>`,
    // 3단계: 자유롭게 적는 칸 대신, 미리 준비한 가상 추가정보를 고른다
    step3: (app) => `<section class="box"><h3>가상 추가정보 고르기<span class="opt">여러 개 선택</span></h3><p class="hint">고른 정보가 AI에 함께 전달됩니다. 고르지 않으면 AI가 '정보 없음'으로 다루는지 견주어 볼 수 있습니다.</p><ul class="check-list">${MORE[demo].map(([k, , q, t]) => `<li><label><input type="checkbox" data-lv="more" value="${k}"${opt(choice.more.includes(k))}><span><b>${esc(q)}</b><br><span class="im-v">${esc(t)}</span></span></label></li>`).join('')}</ul><p class="none">체험에서는 글을 직접 적거나 붙여넣을 수 없습니다. 적은 글에 실제 회사·개인 정보가 섞여 무료 AI로 나가는 일을 막기 위해서입니다. 내 내용은 실제 지원서의 [직접 작성]에서 자유롭게 적을 수 있습니다.</p></section>
      ${Object.values(app.assist.qa).length ? `<details class="box as-g"><summary><span><b>가상 자료에 들어 있는 질문과 답</b></span><span class="none">${Object.values(app.assist.qa).length}개</span></summary><ul class="as-done">${Object.values(app.assist.qa).map((x) => `<li><span><span class="md${x.st === 'answered' ? '' : ' v'}">${esc(QA_ST[x.st] ?? '아직 답하지 않음')}</span> ${esc(x.q ?? '')}${x.text ? `<br><span class="none">${esc(x.text)}</span>` : ''}</span></li>`).join('')}</ul></details>` : ''}`,
    step4: () => { const base = needsBase(choice.action); return `<section class="box"><h3>어떻게 쓸까요</h3><div class="as-opts" role="radiogroup" aria-label="작성 방식">${SCOPES.map(([k, t]) => `<label><input type="radio" name="lv-action" data-lv="action" value="${k}"${opt(choice.action === k)}> ${esc(t)}</label>`).join('')}</div>
        ${base ? '<p class="as-note">이 방식은 <b>미리 써 둔 가상 글</b>을 고칩니다. 화면에서 고친 문장이나 방금 받은 AI 초안은 보내지 않습니다.</p>' : ''}
        ${choice.action === 'all' ? '' : `<h4>항목 고르기</h4><p class="hint">${choice.action === 'pick' ? '쓸 항목을 하나 이상 골라 주세요.' : '고르지 않으면 할 수 있는 항목 모두에 적용합니다.'}</p><ul class="check-list">${items.map((x) => { const t = base ? baseText(demo, x.id) : ''; return `<li><label><input type="checkbox" data-lv="items" value="${x.key}"${opt(choice.items.includes(x.key))}${base && !t ? ' disabled' : ''}><span>${esc(x.title)}${base ? `<br><span class="none">${t ? `고칠 가상 글: ${esc(clip(t.replace(/\s+/g, ' '), 90))}` : '미리 써 둔 가상 글이 없습니다'}</span>` : ''}</span></label></li>`; }).join('')}</ul>`}</section>
      <section class="box"><h3>어떤 느낌으로 쓸까요<span class="opt">여러 개 선택</span></h3><div class="as-opts">${STYLES.map(([k, t]) => `<label><input type="checkbox" data-lv="style" value="${k}"${opt(choice.style.includes(k))}> ${esc(t)}</label>`).join('')}</div></section>
      <section class="box"><h3>분량</h3><div class="as-opts" role="radiogroup" aria-label="분량">${Object.entries(LENGTH).map(([k, [t, d]]) => `<label><input type="radio" name="lv-length" data-lv="length" value="${k}"${opt(choice.length === k)}> <span>${esc(t)} <span class="none">${esc(d)}</span></span></label>`).join('')}</div></section>
      <section class="box"><h3>강조할 내용</h3>${focusHtml()}</section>`; },
    step5: () => `<section class="box"><h3>실제 AI로 초안 만들기 <span class="md v">가상 자료만</span></h3><p>방식: <b>${esc(ACTIONS[choice.action][0])}</b> · 분량: <b>${esc(LENGTH[choice.length][0])}</b></p>${L.offHtml()}<p class="hint">누르면 보낼 자료를 먼저 보여 드리고 동의를 받습니다. 초안은 지원서 본문에 저절로 들어가지 않습니다.</p><div data-job></div>
      <div class="btn-row"><button type="button" class="btn primary" data-go="send">${on() ? '보낼 자료 확인하고 AI 초안 만들기' : '보낼 자료 미리보기'}</button><button type="button" class="btn ghost" data-go="demo">미리 준비된 가상 체험 보기</button></div><p class="none" data-left>${esc(leftText())}</p></section>`,
    offHtml: () => (on() ? '' : `<p class="as-warn">${esc(new AiError('setup').message)} 그동안은 직접 작성과 '미리 준비된 가상 체험'을 이용해 주세요. 미리 준비된 결과를 AI 결과로 대신 보여 드리지 않습니다.</p>`),
    change(t, app) { // 고른 값만 바꾼다. 다시 그려야 하면 true
      const k = t.dataset.lv, v = t.value;
      if (Array.isArray(choice[k])) { const i = choice[k].indexOf(v); if (t.checked && i < 0) choice[k].push(v); if (!t.checked && i >= 0) choice[k].splice(i, 1); } else choice[k] = v;
      if (k === 'more') addMore(app, demo, choice.more);
      if (k === 'action' && needsBase(v)) choice.items = choice.items.filter((x) => baseText(demo, `demo-${x}`));
      return k === 'action';
    },
    open(o, go) { // 보내기 전 확인. go()는 누를 때만 부른다
      let p = null, err = ''; try { p = pack(o); } catch (e) { err = say(e); }
      const c = p?.choice, ids = c ? p.req.items.map((it) => name(it.id.replace(/^demo-/, ''))) : [], groups = p ? Object.entries({ notice: '가상 공고', profile: `가상 ${MODE[demo]} 정보`, fact: '가상 추가정보', answer: '가상 질문의 답', plan: '가상 계획' }).map(([k, t]) => [t, p.req.sources.filter((s) => s.type === k)]).filter(([, l]) => l.length) : [];
      H.openSheet('as-live', '보낼 자료 확인 · 실제 AI 체험', `<p class="ed-note">${esc(LIVE_NOTE)}</p>${L.offHtml()}${err ? `<p class="as-warn" role="alert">${esc(err)}</p>` : ''}
        ${p ? `<h4>내가 고른 것 (이 화면에서 서버로 보내는 전부)</h4><dl class="as-dl">${[['가상 자료', `가상 ${MODE[demo]}`], ['작성 방식', ACTIONS[c.action][0]], ['쓸 항목', ids.join(', ')], ['문체', c.style.map((k) => STYLE_SAY[k]).join(', ') || '고르지 않음'], ['분량', LENGTH[c.length].join(' · ')], ['강조할 내용', FOCUS[demo].find((f) => f[0] === c.focus)?.[1] ?? '없음'], ['가상 추가정보', c.more.map((k) => MORE[demo].find((m) => m[0] === k)[2]).join(', ') || '고르지 않음']].map(([a, b]) => `<div class="as-row"><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
        <p class="none">접근 코드와, 하루 횟수를 세기 위한 이 브라우저의 무작위 번호도 함께 보냅니다. 화면에서 고친 문장은 보내지 않습니다.</p>
        <details class="more" id="lvSrc"><summary><span>서버가 Gemini에 전달하는 가상 자료 ${p.req.sources.length}개</span><span class="arrow">▸</span></summary><div class="inner">${groups.map(([t, l]) => `<h4>${esc(t)}</h4><ul class="as-ul">${l.map((s) => `<li><b>${esc(s.label)}</b>: ${esc(s.text)}</li>`).join('')}</ul>`).join('')}${p.req.items.some((it) => it.base) ? `<h4>고칠 가상 글</h4><ul class="as-ul">${p.req.items.map((it) => `<li><b>${esc(it.title)}</b>: ${esc(it.base)}</li>`).join('')}</ul>` : ''}</div></details>
        <details class="more"><summary><span>AI에 함께 주는 작성 규칙 보기</span><span class="arrow">▸</span></summary><div class="inner"><div class="txt wrap-all">${esc(promptOf(p.req).system)}</div></div></details>` : ''}
        <h4>확인과 동의</h4><p class="none">받는 곳: Google Gemini API(무료 등급). 무료 등급에서는 보낸 내용과 AI의 답을 Google이 서비스 개선에 쓸 수 있고 사람이 볼 수 있어, 가상 자료만 보냅니다. 동의하지 않아도 직접 작성과 미리 준비된 체험은 그대로 쓸 수 있습니다.</p>
        <div class="inline"><label><input type="checkbox" id="lvAdult"${on() ? '' : ' disabled'}> 만 18세 이상입니다</label></div><div class="inline"><label><input type="checkbox" id="lvOk"${on() ? '' : ' disabled'}> 위의 가상 자료를 Google Gemini에 보내는 데 동의합니다</label></div>
        <div class="field"><label for="lvCode">시연용 접근 코드</label><input type="password" id="lvCode" maxlength="100" autocomplete="off" spellcheck="false" value="${esc(code)}"${on() ? '' : ' disabled'} placeholder="담당자에게 받은 코드"></div>
        <p class="none"><span id="lvLeft" role="status">${esc(leftText())}</span></p>${on() ? '<div class="btn-row"><button type="button" class="btn ghost" id="lvSee">남은 횟수 확인</button></div>' : ''}<p class="none">누를 때마다 1번으로 셉니다. 보낸 뒤 멈추거나 AI가 실패해도 이미 부른 횟수는 돌아오지 않습니다.</p>
        <div class="actions"><button type="button" class="btn primary" id="lvGo" disabled>${on() ? '실제 AI로 초안 만들기' : '실제 AI로 초안 만들기 (설정 전)'}</button><button type="button" class="btn ghost" id="lvNo">닫기 · 보내지 않음</button></div>`);
      const el = (id) => H.$(id), ready = () => { el('lvGo').disabled = !on() || !p || !el('lvAdult').checked || !el('lvOk').checked || !el('lvCode').value.trim(); };
      for (const id of ['lvAdult', 'lvOk']) el(id).addEventListener('change', ready); el('lvCode').addEventListener('input', () => { code = el('lvCode').value.trim(); ready(); });
      el('lvSee')?.addEventListener('click', async () => {
        const b = el('lvSee'), out = el('lvLeft'); if (!code) { out.textContent = '접근 코드를 먼저 적어 주세요.'; el('lvCode').focus(); return; } if (!p) return;
        b.disabled = true; out.textContent = '확인하는 중…';
        try { const x = await liveSend({ do: 'check', visitor: visitor(), code, sum: p.sum, choice: p.choice }); keep(x.left); out.textContent = leftText(); } catch (e) { out.textContent = e instanceof AiError ? e.message : new AiError('server').message; } finally { b.disabled = false; }
      });
      el('lvGo').addEventListener('click', () => { if (el('lvGo').disabled) return; code = el('lvCode').value.trim(); H.closeSheet(); go(); });
      el('lvNo').addEventListener('click', () => { H.closeSheet(); redraw?.(); });
    },
  };
  return L;
}
