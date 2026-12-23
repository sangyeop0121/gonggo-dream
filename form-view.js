// 신청 양식 불러오기 화면: 양식 선택 → 파일 불러오기 → 분석 → 확인·수정 → 지원서에 적용.
// 읽기는 form-read.js, 나누기는 form-items.js가 한다. 적용은 바깥(H·W)에서 저장 규칙대로 한다. 이 화면은 아무것도 바깥으로 보내지 않는다.
// 확인하던 내용은 이 탭에만(sessionStorage) 두고, 적용하거나 취소하면 지운다. 원본 파일은 어디에도 저장하지 않는다.
import { readForm, textBlocks, FormError, MAX, TYPES, sizeText } from './form-read.js';
import { extract, KINDS, TO_ITEM, toFields, extraOfForm, titleOf, readRules, sameQ, PAGE_NOTE, BYTE_NOTE } from './form-items.js';
import { ITEM_TITLE_MAX, readLimit, LIMIT_MAX } from './apps.js';
import { BY_NAME } from './assist.js';

const KEEP = 'gonggo.form.review', STEPS = ['양식 선택', '불러오기', '분석', '확인·수정', '적용'];
const WAYS = { add: ['지금 항목을 그대로 두고 새 항목 추가', '쓰던 글과 항목은 바뀌지 않습니다. 새 항목이 맨 아래에 붙습니다.'], copy: ['지원서를 복사해 새 양식 적용', '지금 지원서는 그대로 두고, 새 지원서를 만듭니다. 이미 쓴 글은 새 지원서 아래쪽에 참고용으로 함께 옮깁니다.'], swap: ['새 양식으로 바꾸기', '지금 항목과 쓴 글이 화면에서 빠집니다. 바꾸기 직전 상태를 한 번 보관해 되돌릴 수 있습니다.'] };
const copyOf = (x) => JSON.parse(JSON.stringify(x));

export function makeFormView(H) {
  const { $, esc, clip, toast, ask } = H, tag = (t, c = '') => `<span class="md ${c}">${esc(t)}</span>`;
  const forget = () => { try { sessionStorage.removeItem(KEEP); } catch { /* 없어도 된다 */ } };
  // W: { app, url, facts(), others(), basics(), apply({ how, fields, form, drop }), close() }
  return { forget, kept(id) { try { const k = JSON.parse(sessionStorage.getItem(KEEP)); return k?.id === id && Array.isArray(k.entries) ? k : null; } catch { return null; } }, mount(root, W, back = null) {
    let R = back ? { ...back, step: 4 } : { step: 1 }, job = null, open = null, raw = false, split = null;
    const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ id: W.app.id, src: R.src, meta: R.meta, notes: R.notes, entries: R.entries, lines: R.lines, how: R.how, part: R.part })); } catch { /* 저장 공간이 모자라면 이 화면에만 둔다 */ } };
    const ids = () => R.entries.filter((e) => TO_ITEM.includes(e.k)), picked = () => ids().filter((e) => e.on), refs = () => R.entries.filter((e) => !TO_ITEM.includes(e.k));
    const place = (e) => (e.page ? `${e.page}쪽` : e.at ? `문서의 ${e.at}번째 글` : '직접 추가');
    const facts = Object.fromEntries((W.facts() ?? []).map((f) => [f.pk, f]));
    // 프로필 값을 그대로 넣어도 되는 칸인가: 앞으로의 목표를 묻거나, 양식의 단위(천원 등)와 프로필의 단위가 다르면 넣지 않고 알려만 준다
    const far = (e) => e.near || (e.as && e.as !== '실적' ? '이 칸은 앞으로의 계획도 묻고 있어 저절로 넣지 않습니다.' : e.unit && !String(facts[e.pk]?.value ?? '').includes(e.unit) ? `이 양식은 '${e.unit}' 단위로 적습니다.` : ''), fact = (e) => (['info', 'num'].includes(e.k) ? facts[e.pk] : null);
    const AS_TAG = { 실적: '이미 이룬 실적·현황', 계획: '앞으로의 목표·계획', '둘 다': '실적과 계획을 나눠 적기' };
    const flags = (e) => [fact(e) && far(e) ? '프로필과 기준이 다름' : '', e.secret ? '민감한 정보' : '', e.pages ? '쪽수 제한은 직접 확인' : '', e.by === 'byte' && (e.limit || e.min) ? '바이트는 참고값' : '', ...e.warn.filter((w) => /원문 확인|안팎/.test(w))].filter(Boolean);

    function draw(focus = null) {
      const y = window.scrollY, s = R.step;
      root.innerHTML = `<div class="as-top"><ol class="as-steps">${STEPS.map((t, i) => `<li><button type="button" disabled${i + 1 === s ? ' aria-current="step"' : ''}><span class="no">${i + 1 < s ? '✓' : i + 1}</span><span>${t}</span></button></li>`).join('')}</ol></div><div class="as-body">${[pick, file, file, review, apply][s - 1]()}</div>`;
      if (s === 4) fill();
      if (focus === 'top') { root.scrollIntoView({ block: 'start' }); root.querySelector('h3')?.focus({ preventScroll: true }); } else if (window.scrollY !== y) window.scrollTo({ top: y });
    }
    const h3 = (t) => `<h3 tabindex="-1">${t}</h3>`, nav = (b, go = '') => `<div class="as-nav"><button type="button" class="btn ghost" data-fm="${b[0]}">${b[1]}</button>${go}</div>`;

    // ── 1 양식 선택
    function pick() {
      const o = W.others();
      return `<section class="box">${h3('어떤 양식으로 쓸까요')}<div class="way">
          <button type="button" data-fm="file"><b>신청서 파일 불러오기</b>내려받은 신청서·사업계획서에서 작성 항목을 찾아 드립니다.<ul><li>HWPX · DOCX · PDF(글자가 있는 것) · TXT · HWP(한글 5 이상)</li></ul></button>
          <button type="button" data-fm="text"><b>작성 항목 직접 붙여넣기</b>신청서의 질문을 복사해 붙여넣습니다.</button>
          <button type="button" data-fm="basic"><b>공고드림 기본 양식</b>파일이 없을 때 쓰는 작성용 양식입니다. 공식 양식이 아닙니다.</button></div></section>
        <section class="box"><h3>이 공고의 신청서 구하기</h3><p>기업마당에서 받아온 공고 정보에는 첨부파일 주소가 들어 있지 않습니다. 공고 원문에서 직접 내려받아 주세요.</p><ol class="as-ul"><li>공고 원문을 엽니다.</li><li>'첨부파일'에서 신청서·사업계획서 양식을 내려받습니다.</li><li>이 화면으로 돌아와 [신청서 파일 불러오기]를 누릅니다.</li></ol>${W.url ? `<div class="btn-row"><a class="btn ghost" href="${esc(W.url)}" target="_blank" rel="noopener noreferrer">공고 원문 열기 ↗</a></div>` : '<p class="none">이 공고는 원문 주소가 없습니다.</p>'}</section>
        ${o.length ? `<section class="box"><h3>다른 지원서의 양식 다시 쓰기</h3><p class="hint">질문과 조건만 가져옵니다. 그 지원서에 쓴 글과 개인정보는 가져오지 않습니다.</p><div class="ed-re"><select id="fmOther" aria-label="양식을 가져올 지원서">${o.map((a) => `<option value="${esc(a.id)}">${esc(clip(a.title, 50))} · 항목 ${a.n}개</option>`).join('')}</select><button type="button" class="btn ghost" data-fm="other">가져오기</button></div></section>` : ''}
        ${nav(['close', '지원서로 돌아가기'])}`;
    }
    // ── 2·3 불러오기와 분석
    function file() {
      const f = R.file, e = R.err;
      if (R.way === 'text') return `<section class="box">${h3('작성 항목 붙여넣기')}<div class="field"><label for="fmText">신청서의 질문과 안내문</label><textarea id="fmText" rows="10" maxlength="100000" spellcheck="false" placeholder="예)&#10;1. 지원 동기를 적어 주세요. (500자 이내)&#10;※ 신청 배경을 중심으로 작성&#10;2. 활동 계획 (1,000자 이내)">${esc(R.text ?? '')}</textarea><div class="err" id="e-fmText"${R.err ? '' : ' hidden'}>${esc(R.err ?? '')}</div></div><p class="hint">번호나 줄바꿈을 그대로 붙여넣으면 더 잘 나눕니다. 표를 복사해 붙여넣어도 됩니다.</p></section>${nav(['pick', '이전'], '<button type="button" class="btn primary" data-fm="parse">작성 항목 찾기</button>')}`;
      const st = job ? `<p class="fm-state" role="status"><span class="fm-spin" aria-hidden="true"></span><span id="fmStep">${esc(job.say)}</span></p><div class="btn-row"><button type="button" class="btn ghost" data-fm="stop">분석 취소</button></div>` : '';
      return `<section class="box">${h3('신청서 파일 불러오기')}
          <div class="fm-drop" id="fmDrop"><p><b>여기에 파일을 끌어다 놓거나</b></p><label class="btn primary fm-pick">파일 선택<input type="file" id="fmFile" class="sr" accept=".hwpx,.hwp,.docx,.pdf,.txt"${job ? ' disabled' : ''}></label><p class="hint">한 번에 한 개, ${sizeText(MAX.file).replace('.0', '')}까지</p></div>
          ${f ? `<dl class="facts fm-file"><dt>파일 이름</dt><dd>${esc(f.name)}</dd><dt>형식</dt><dd id="fmType">${esc(f.type ? TYPES[f.type] : job ? '확인 중' : '읽지 못함')}</dd><dt>크기</dt><dd>${esc(sizeText(f.size))}</dd><dt>상태</dt><dd>${job ? st : e ? `<b class="fm-bad">${e.code === 'cancel' ? '취소함' : '읽지 못했습니다'}</b>` : ''}</dd></dl>` : ''}
          ${e && e.code !== 'cancel' ? `<div class="fm-err" role="alert"><p><b>${esc(e.message)}</b></p><p>쓰던 지원서는 그대로입니다. 이렇게 해 볼 수 있습니다.</p><div class="btn-row"><button type="button" class="btn ghost" data-fm="text">질문 직접 적기·붙여넣기</button><button type="button" class="btn ghost" data-fm="basic">기본 양식으로 쓰기</button></div><p class="hint">한글이나 워드에서 [다른 이름으로 저장] → HWPX·DOCX·PDF로 바꾼 뒤 다시 불러와도 됩니다. 지금 파일이 포스터나 공고문이면, 공고에 첨부된 신청서나 사업계획서 파일을 불러와 주세요.</p></div>` : ''}</section>
        <section class="box"><h3>읽을 수 있는 파일</h3><ul class="as-ul fm-types"><li><b>HWPX · DOCX</b> 글과 표를 함께 읽습니다. 가장 정확합니다.</li><li><b>PDF</b> 글자를 끌어 선택할 수 있는 파일만 읽습니다. 표는 그려진 선을 보고 되살립니다.</li><li><b>HWP</b> 한글 5 이상에서 저장한 파일의 글과 표를 읽습니다. 자동 번호가 빠질 수 있어 HWPX로 저장해 불러오면 더 좋습니다.</li><li><b>TXT</b> 글만 읽습니다.</li><li><b>읽지 못하는 것</b> 스캔·사진으로 된 문서, 암호가 걸린 파일, 배포용 한글 문서, DOC·HWP 3 같은 옛 형식</li></ul>
          <p class="privacy">파일은 이 브라우저 안에서만 읽습니다. 어디로도 보내지 않고, 원본 파일은 저장하지 않습니다.</p></section>${nav(['pick', '이전'])}`;
    }
    // ── 4 확인·수정
    const lim = (e) => [e.limit ? `${e.limit.toLocaleString()}${e.by === 'byte' ? '바이트' : '자'} 이내${e.by === 'bare' ? '(공백 제외)' : ''}` : '', e.min ? `${e.min.toLocaleString()}${e.by === 'byte' ? '바이트' : '자'} 이상` : '', e.pages?.text ?? ''].filter(Boolean).join(' · ');
    const table = (tb) => `<div class="fm-tb"><b>칸 이름</b> ${esc(tb.head.join(' | '))}${tb.rows?.length ? `<br><b>줄 이름</b> ${esc(tb.rows.join(' | '))}` : ''}${tb.more ? `<br><span class="none">이름 없는 빈 줄 ${tb.more}개</span>` : ''}</div>`;
    function card(e, i, list) {
      const f = fact(e), ed = open === e.id, fl = flags(e), nm = clip(e.title || '제목 없음', 40);
      return `${e.group !== list[i - 1]?.group ? `<h4 class="fm-g">${esc(e.group || '항목')}</h4>` : ''}<li class="fm-it${e.on ? '' : ' off'}" data-e="${esc(e.id)}"><div class="fm-h"><label><input type="checkbox" data-on${e.on ? ' checked' : ''}><span><b>${esc(e.title || '제목 없음')}</b><br>${tag(KINDS[e.k])} ${e.need === true ? tag('필수', 'v') : e.need === false ? tag(e.cond ? '해당자만·선택' : '선택') : ''} ${lim(e) ? tag(lim(e)) : ''} ${e.as ? tag(AS_TAG[e.as], 's2') : ''} ${e.unit ? tag(`단위: ${e.unit}`) : ''} <span class="none">${esc(place(e))}</span></span></label></div>
        ${fl.length ? `<p class="as-warn">${esc([...new Set(fl)].join(' · '))}</p>` : ''}${e.tb && e.k === 'table' ? table(e.tb) : ''}${e.opts?.length ? `<p class="hint">고를 것: ${esc(clip(e.opts.join(' / '), 200))}</p>` : ''}${e.cond && !ed ? `<p class="hint">조건: ${esc(clip(e.cond, 160))}</p>` : ''}${e.guide && !ed ? `<p class="hint">작성 안내: ${esc(clip(e.guide, 160))}</p>` : ''}
        ${f && e.on ? (far(e) ? `<p class="hint">프로필에는 '${esc(clip(f.value.replace(/\n/g, ', '), 60))}'(이)라고 있습니다. ${esc(far(e))}</p>` : `<label class="fm-pf"><input type="checkbox" data-pf${e.fill ? ' checked' : ''}><span>프로필의 값 넣기: <b>${esc(clip(f.value.replace(/\n/g, ', '), 80))}</b></span></label>`) : ''}
        <div class="fm-acts"><button type="button" class="lnk" data-do="edit" aria-expanded="${ed}">${ed ? '접기' : '고치기'}</button><button type="button" class="lnk" data-do="src">원문 보기</button><button type="button" class="lnk" data-do="up" aria-label="${esc(nm)} 위로"${i ? '' : ' disabled'}>위로</button><button type="button" class="lnk" data-do="down" aria-label="${esc(nm)} 아래로"${i < list.length - 1 ? '' : ' disabled'}>아래로</button><button type="button" class="lnk" data-do="join"${i < list.length - 1 ? '' : ' disabled'}>다음 항목과 합치기</button><button type="button" class="lnk" data-do="split">나누기</button><button type="button" class="lnk red" data-do="del">삭제</button></div>
        <div class="fm-src" data-src hidden><b>원문 (${esc(place(e))})</b><div class="txt"></div></div>
        ${split === e.id ? `<div class="it-set"><div class="field"><label>한 줄에 항목 하나씩 적어 주세요<textarea data-split rows="4" spellcheck="false"></textarea></label></div><div class="btn-row"><button type="button" class="btn ghost" data-do="splitgo">이대로 나누기</button><button type="button" class="btn ghost" data-do="splitno">그만두기</button></div></div>` : ''}
        ${ed ? `<div class="it-set"><div class="field"><label>항목 제목<input type="text" data-x="title" maxlength="${ITEM_TITLE_MAX}" autocomplete="off"></label></div><div class="field"><label>질문 원문<textarea data-x="q" rows="2" maxlength="1000" spellcheck="false"></textarea></label></div><div class="field"><label>작성 안내<textarea data-x="guide" rows="2" maxlength="1000" spellcheck="false"></textarea></label></div>
          <div class="row2"><div class="field"><label>종류<select data-x="k">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}"${e.k === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div><div class="field"><label>필수 여부<select data-x="need"><option value="">적혀 있지 않음</option><option value="1"${e.need === true ? ' selected' : ''}>필수</option><option value="0"${e.need === false ? ' selected' : ''}>선택·해당자만</option></select></label></div></div>
          <div class="row2"><div class="field"><label>분량 제한<input type="text" data-x="limit" inputmode="numeric" maxlength="7" placeholder="비우면 제한 없음" autocomplete="off"></label><div class="err" hidden>1부터 ${LIMIT_MAX.toLocaleString()} 사이의 숫자로 적어 주세요.</div></div><div class="field"><label>세는 기준<select data-x="by">${Object.entries(BY_NAME).map(([k, t]) => `<option value="${k}"${e.by === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div></div>
          <div class="field"><label>묶음 이름<input type="text" data-x="group" maxlength="120" autocomplete="off"></label></div>${e.warn.length ? `<ul class="as-ul">${e.warn.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div>` : ''}</li>`;
    }
    function review() {
      const L = ids(), on = picked(), by = (k) => on.filter((e) => e.k === k).length, chk = on.filter((e) => flags(e).length).length, lost = refs().filter((e) => e.k === 'etc').length, m = R.meta, groups = Object.keys(KINDS).filter((k) => !TO_ITEM.includes(k)).map((k) => [k, refs().filter((e) => e.k === k)]).filter(([, l]) => l.length);
      const none = R.src === 'file' && !L.length;
      return `<section class="box">${h3(none ? '작성할 신청서 양식을 찾지 못했습니다' : '찾은 항목을 확인해 주세요')}${none ? '<p><b>공고문에 첨부된 신청서 또는 사업계획서를 다시 업로드해 주세요.</b></p><p>이 파일은 공고문·안내서처럼 보이고, 직접 써넣는 신청서 부분이 없었습니다. 공고의 제목이나 사업 설명을 작성할 질문으로 잘못 넣지 않도록 비워 두었습니다.</p><div class="btn-row"><button type="button" class="btn primary" data-fm="file">다른 파일 불러오기</button><button type="button" class="btn ghost" data-fm="text">질문 붙여넣기</button><button type="button" class="btn ghost" data-fm="new">+ 항목 추가</button></div>' : '<p class="hint">정해진 규칙으로 나눈 것이라 빠지거나 잘못 나뉜 항목이 있을 수 있습니다. 원문과 비교한 뒤 [적용하기]를 눌러야 지원서에 들어갑니다.</p>'}
          <dl class="facts fm-sum"><dt>양식</dt><dd>${esc(m.name ?? '붙여넣은 질문')}${m.type ? ` · ${esc(TYPES[m.type])} · ${esc(sizeText(m.size))}${m.pages ? ` · ${m.pages}쪽` : ''}` : ''}</dd>${none ? '' : `<dt>찾은 항목</dt><dd>${L.length}개 (고른 것 <b id="fmOn">${on.length}</b>개)</dd><dt>직접 쓰는 질문</dt><dd>${by('write')}개</dd><dt>기본정보</dt><dd>${by('info')}개</dd><dt>숫자·고르는 칸</dt><dd>숫자 ${by('num')}개 · 고르기 ${by('pick')}개</dd><dt>표</dt><dd>${by('table')}개</dd><dt>직접 확인할 것</dt><dd>${chk}개</dd><dt>원문 확인 필요</dt><dd>${lost}개</dd>`}</dl>
          ${R.notes?.length ? `<ul class="as-ul">${R.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</section>
        ${L.length ? `<section class="box"><div class="as-load"><h3>지원서에 넣을 항목</h3><span><button type="button" class="lnk" data-fm="all">모두 고르기</button><button type="button" class="lnk" data-fm="none">모두 풀기</button></span></div><ul class="fm-list">${L.map(card).join('')}</ul><button type="button" class="btn ghost" data-fm="new">+ 항목 추가</button></section>` : none ? '' : `<section class="box"><h3>작성 항목을 찾지 못했습니다</h3><p>글은 읽었지만 질문이나 빈칸을 알아보지 못했습니다. 아래 '원문 확인 필요'에서 골라 옮기거나 직접 추가해 주세요.</p><div class="btn-row"><button type="button" class="btn ghost" data-fm="new">+ 항목 추가</button><button type="button" class="btn ghost" data-fm="text">질문 붙여넣기</button></div></section>`}
        ${groups.length ? `<section class="box"><h3>항목으로 넣지 않는 내용</h3><p class="hint">예시는 실제 경력이나 실적이 아니며 본문에 넣지 않습니다. 서명과 동의는 실제 신청서에서 직접 해 주세요. '원문 확인 필요'는 앱이 무엇인지 확신하지 못한 글입니다. 직접 써야 하는 내용이면 [항목으로]를 눌러 옮겨 주세요.</p>${groups.map(([k, l]) => `<details class="more"><summary><span>${esc(KINDS[k])} ${l.length}개</span><span class="arrow">▸</span></summary><div class="inner"><ul class="as-done">${l.slice(0, 300).map((e) => `<li data-e="${esc(e.id)}"><span>${esc(clip(e.k === 'consent' ? e.title : e.src || e.title, 240))}${e.score ? ` ${tag(`${e.score}점`)}` : ''}${e.need === true ? ` ${tag('필수', 'v')}` : e.need === false ? ` ${tag('해당자만·선택')}` : ''} <span class="none">${esc(place(e))}${e.warn.some((w) => /복잡|짜임/.test(w)) ? ' · 복잡한 표 · 원문 확인 필요' : ''}</span></span><button type="button" class="lnk" data-do="move">항목으로</button></li>`).join('')}</ul></div></details>`).join('')}</section>` : ''}
        <section class="box"><details class="more" id="fmRaw"${raw ? ' open' : ''}><summary><span>원문 글 전체 보기</span><span class="arrow">▸</span></summary><div class="inner"><div class="fm-raw" tabindex="0" id="fmLines"></div></div></details></section>
        ${nav(['cancel', '취소'], `<button type="button" class="btn primary" data-fm="next"${on.length ? '' : ' disabled'}>고른 항목 ${on.length}개로 계속</button>`)}`;
    }
    const cardEl = (id) => [...root.querySelectorAll('[data-e]')].find((x) => x.dataset.e === id);
    function fill() { // 글은 값으로만 넣는다
      const e = R.entries.find((x) => x.id === open), box = open && cardEl(open);
      if (e && box) for (const el of box.querySelectorAll('[data-x]')) if (['title', 'q', 'guide', 'group', 'limit'].includes(el.dataset.x)) el.value = e[el.dataset.x] ?? '';
      const s = R.entries.find((x) => x.id === split), t = s && cardEl(split)?.querySelector('[data-split]'); if (t) t.value = s.q.split(/(?<=[.?)])\s+(?=[^\s(（])|\n/).filter(Boolean).join('\n');
      if (raw) drawRaw();
    }
    function drawRaw() { $('fmLines').innerHTML = (R.lines ?? []).map((l, i) => `<p data-l="${i + 1}"${l.t.includes(' | ') ? ' class="tb"' : ''}>${l.p && l.p !== R.lines[i - 1]?.p ? `<span class="none">${l.p}쪽</span><br>` : ''}${esc(l.t)}</p>`).join('') || '<p class="none">원문 글이 없습니다.</p>'; }
    // ── 5 적용
    function apply() {
      const n = R.fields.length, now = W.app.items, wrote = now.filter((it) => it.text.trim()), blank = now.filter((it) => it.key && !it.text.trim()).length, dup = R.basic ? 0 : R.fields.filter((f) => has(f)).length, how = R.how ?? 'add', fills = R.fields.filter((f) => f.text).length;
      return `<section class="box">${h3('지원서에 어떻게 적용할까요')}<p>새 항목 <b>${n}개</b>${fills ? ` · 프로필 값을 넣을 항목 ${fills}개` : ''}<br><span class="none">지금 지원서: 항목 ${now.length}개, 글을 쓴 항목 ${wrote.length}개</span></p>
          <div class="fm-how" role="radiogroup" aria-label="적용 방법">${Object.entries(WAYS).map(([k, [t, d]]) => `<label><input type="radio" name="fmHow" value="${k}"${how === k ? ' checked' : ''}><span><b>${t}</b><br>${d}${k === 'add' && dup ? `<br><span class="moved">질문이 똑같은 항목 ${dup}개는 이미 있어 넣지 않습니다.</span>` : ''}${k === 'swap' && wrote.length ? `<br><span class="moved">글을 쓴 항목 ${wrote.length}개가 화면에서 빠집니다.</span>` : ''}</span></label>`).join('')}</div>
          ${blank && !R.basic ? `<div class="inline" id="fmDropBox"${how === 'add' ? '' : ' hidden'}><label><input type="checkbox" id="fmDropB"${R.drop ? ' checked' : ''}> 글을 쓰지 않은 공고드림 기본 항목 ${blank}개는 빼기</label></div>` : ''}
          <p class="hint">제목이 비슷하다는 이유로 쓰던 글을 새 항목에 옮기지 않습니다. 필요한 글은 직접 복사해 주세요.</p></section>${nav([R.basic || R.reuse ? 'pick' : 'review', '이전'], '<button type="button" class="btn ghost" data-fm="cancel">취소</button><button type="button" class="btn primary" data-fm="apply">적용하기</button>')}`;
    }
    const has = (f) => W.app.items.some((it) => sameQ(it.q ?? it.title) === sameQ(f.q ?? f.title) && (it.group ?? '') === f.group); // 같은 묶음의 똑같은 질문

    // ── 움직임
    function found(blocks, src, meta, notes) {
      const entries = extract(blocks, { asked: src === 'user' }), part = entries.part;
      R = { step: 4, src, meta, notes: [...notes], entries, part, lines: blocks.map((b) => ({ p: b.page ?? null, t: b.k === 'p' ? b.text : b.rows.map((r) => r.map((c) => c.t.replace(/\n/g, ' ')).join(' | ')).join('\n') })) };
      if (part === 'mixed') R.notes.unshift('공고문과 신청서가 함께 들어 있는 문서입니다. 신청서 부분에서만 작성 항목을 찾았고, 앞쪽 공고 설명은 아래 \'공고·사업 설명\'에 따로 모아 두었습니다.'); else if (src === 'file' && entries.some((e) => TO_ITEM.includes(e.k)) && !entries.some((e) => e.on)) R.notes.unshift('신청서인지 확실하지 않아 아무 항목도 미리 고르지 않았습니다. 원문과 비교해 필요한 항목만 골라 주세요.');
      open = split = null; raw = false; keep(); draw('top');
    }
    async function take(f) {
      if (job || !f) return;
      const my = job = { ctl: new AbortController(), say: '파일을 여는 중' };
      R = { step: 3, file: { name: f.name.normalize('NFC'), size: f.size } }; draw();
      try {
        const d = await readForm(f, { signal: my.ctl.signal, step: (t) => { my.say = t; const s = $('fmStep'); if (s && job === my) s.textContent = t; } });
        if (job !== my || !root.isConnected) return;
        const used = W.used(d.hash);
        job = null;
        if (used) {
          const how = await ask('이미 불러온 신청서입니다', `${used.here ? '이 지원서' : `'${clip(used.title, 60)}'`}에 같은 파일의 항목이 있습니다. 다시 분석해도 쓰던 글은 바뀌지 않습니다.`, [{ id: 'go', label: '다시 분석', cls: 'primary' }, H.CANCEL]);
          if (how !== 'go') { R = { step: 1 }; draw(); return; }
        }
        found(d.blocks, 'file', { name: d.name, type: d.type, size: d.size, hash: d.hash, pages: d.pages }, d.notes);
      } catch (e) {
        if (job !== my && job) return;
        job = null;
        R = { step: 2, file: R.file ?? { name: f.name, size: f.size }, err: e instanceof FormError ? { code: e.code, message: e.message } : { code: 'broken', message: '이 파일을 읽는 중에 문제가 생겼습니다. 다른 형식으로 저장해 다시 불러와 주세요.' } };
        if (root.isConnected) draw();
      }
    }
    const next = () => { R.fields = picked().map((e) => ({ ...toFields(e, R.src), ...(e.fill && fact(e) && !far(e) ? { text: facts[e.pk].value, pf: true } : {}) })); R.how ??= 'add'; R.step = 5; keep(); draw('top'); };
    async function leave() { if (R.step === 4 || (R.step === 5 && !R.basic)) if (await ask('양식 불러오기를 그만둘까요?', '확인하던 항목이 사라집니다. 지원서는 바뀌지 않습니다.', [{ id: 'go', label: '그만두기', cls: 'danger' }, H.CANCEL]) !== 'go') return; job?.ctl.abort(); job = null; forget(); W.close(); }
    const blankEntry = (x) => ({ id: H.newId('e:'), k: 'write', on: true, title: '', q: '', guide: '', need: null, cond: null, limit: null, by: 'char', min: null, pages: null, group: '추가 항목', page: null, at: null, src: '', warn: [], ...x });

    root.onclick = async (ev) => {
      const b = ev.target.closest('button'), go = b?.dataset.fm, act = b?.dataset.do;
      if (go === 'file') { R = { step: 2 }; draw('top'); } else if (go === 'text') { R = { step: 2, way: 'text' }; draw('top'); $('fmText').focus({ preventScroll: true }); } else if (go === 'pick') { job?.ctl.abort(); job = null; R = { step: 1 }; draw('top'); } else if (go === 'close' || go === 'cancel') leave();
      else if (go === 'basic') { R = { step: 5, basic: true, src: 'basic', meta: {}, fields: W.basics(), how: 'add' }; draw('top'); } else if (go === 'other') { const o = W.others().find((x) => x.id === $('fmOther').value); if (o) { R = { step: 5, reuse: true, src: 'user', meta: {}, fields: copyOf(o.fields), form: copyOf(o.form), how: 'add' }; draw('top'); } } else if (go === 'stop') job?.ctl.abort();
      else if (go === 'parse') { const t = $('fmText').value; try { const bs = textBlocks(t.normalize('NFC')); if (!bs.length) throw new FormError('none', '질문을 붙여넣어 주세요.'); found(bs, 'user', {}, []); } catch (e) { R = { step: 2, way: 'text', text: t, err: e.message }; draw(); $('fmText').focus(); } } else if (go === 'review') { R.step = 4; draw('top'); } else if (go === 'next') next();
      else if (go === 'all' || go === 'none') { for (const e of ids()) e.on = go === 'all' && !e.secret; keep(); draw(); } else if (go === 'new') { const e = blankEntry({ title: '새 항목' }); R.entries.push(e); open = e.id; keep(); draw(); const x = cardEl(e.id); x.scrollIntoView({ block: 'center' }); x.querySelector('[data-x=title]').select(); } else if (go === 'apply') {
        if (R.how === 'swap' && W.app.items.some((it) => it.text.trim()) && await ask('새 양식으로 바꿀까요?', '지금 항목과 쓴 글이 화면에서 빠집니다. 바꾸기 직전 상태는 이 지원서에 한 번 보관되고, [양식 바꾸기 전으로]를 눌러 되돌릴 수 있습니다.', [{ id: 'go', label: '새 양식으로 바꾸기', cls: 'danger' }, H.CANCEL]) !== 'go') return;
        const fields = R.how === 'add' ? R.fields.filter((f) => (R.basic ? !W.app.items.some((it) => it.key === f.key) : !has(f))) : R.fields;
        if (!fields.length) { toast('넣을 새 항목이 없습니다. 이미 모두 들어 있습니다.'); return; }
        const form = R.basic ? null : R.form ?? { kind: R.src, files: R.src === 'file' ? [{ ...R.meta, at: new Date().toISOString() }] : [], extra: extraOfForm(R.entries) };
        if (await W.apply({ how: R.how, fields: copyOf(fields), form, drop: R.how === 'add' && !!R.drop, n: fields.length })) forget();
      } else if (act) {
        const id = b.closest('[data-e]').dataset.e, L = ids(), i = L.findIndex((e) => e.id === id), e = R.entries.find((x) => x.id === id), A = R.entries;
        const swap = (p, q) => { const x = A.indexOf(p), y = A.indexOf(q); [A[x], A[y]] = [q, p]; };
        if (act === 'src') { const s = b.closest('li').querySelector('[data-src]'); s.hidden = !s.hidden; s.querySelector('.txt').textContent = e.src || '직접 추가한 항목이라 원문이 없습니다.'; if (!s.hidden && e.at && R.lines?.[e.at - 1]) { raw = true; $('fmRaw').open = true; drawRaw(); for (const x of root.querySelectorAll('.fm-raw .hit')) x.classList.remove('hit'); const l = root.querySelector(`[data-l="${e.at}"]`); l.classList.add('hit'); $('fmLines').scrollTop = l.offsetTop - $('fmLines').offsetTop - 40; } return; }
        if (act === 'edit') { open = open === id ? null : id; split = null; }
        else if (act === 'up' || act === 'down') { const o = L[act === 'up' ? i - 1 : i + 1]; if (o.group !== e.group) e.group = o.group; else swap(e, o); }
        else if (act === 'del') { if (e.title && await ask('항목을 삭제할까요?', `'${clip(e.title, 80)}'을(를) 목록에서 뺍니다. 원본 파일은 바뀌지 않습니다.`, [{ id: 'go', label: '삭제', cls: 'danger' }, H.CANCEL]) !== 'go') return; A.splice(A.indexOf(e), 1); } else if (act === 'join') {
          const o = L[i + 1], cat = (x, y, z = '\n') => [x, y].filter(Boolean).join(z);
          Object.assign(e, { title: clip(cat(e.title, o.title, ' / '), ITEM_TITLE_MAX), q: cat(e.q, o.q).slice(0, 1000), guide: cat(e.guide, o.guide).slice(0, 1000), src: cat(e.src, o.src).slice(0, 600), need: e.need === true || o.need === true ? true : e.need ?? o.need, warn: [...new Set([...e.warn, ...o.warn])], pk: null, near: null, fill: false, tb: e.tb ?? o.tb, opts: e.k === 'pick' && o.k === 'pick' ? [...new Set([...(e.opts ?? []), ...(o.opts ?? [])])] : null, unit: e.unit === o.unit ? e.unit : null, as: e.as === o.as ? e.as : e.as && o.as ? '둘 다' : e.as ?? o.as ?? null, rep: null, cond: [...new Set([e.cond, o.cond].filter(Boolean))].join(' / ') || null, k: e.k === o.k ? e.k : e.tb || o.tb ? 'table' : 'write' });
          if (e.limit !== o.limit || e.by !== o.by) { if (e.limit || o.limit) e.warn.push('합치기 전 분량 제한이 서로 달라 비웠습니다. 원문 확인 필요'); e.limit = null; } A.splice(A.indexOf(o), 1);
        } else if (act === 'split') { split = split === id ? null : id; open = null; } else if (act === 'splitno') split = null; else if (act === 'splitgo') {
          const ls = b.closest('.it-set').querySelector('textarea').value.split('\n').map((x) => x.trim()).filter(Boolean);
          if (ls.length < 2) { toast('두 줄 이상 적어 주세요.'); return; }
          const made = ls.map((t) => { const r = readRules(t); return { ...copyOf(e), id: H.newId('e:'), title: titleOf(t), q: t.slice(0, 1000), limit: r.limit, by: r.by ?? 'char', min: r.min, pages: r.pages, need: r.need ?? e.need, cond: r.cond ?? e.cond, pk: null, near: null, fill: false, tb: null, opts: null, unit: null, rep: null, k: ['table', 'pick', 'num'].includes(e.k) ? 'write' : e.k, warn: r.notes }; });
          A.splice(A.indexOf(e), 1, ...made); split = null;
        } else if (act === 'move') { R.part = 'form'; Object.assign(e, { k: e.tb ? 'table' : 'write', on: true, group: e.group.startsWith('신청서가 아닌') || !e.group ? '추가 항목' : e.group }); toast('작성 항목으로 옮겼습니다.'); }
        keep(); draw(); const again = cardEl(id)?.querySelector(`[data-do="${act}"]:not(:disabled)`); again?.focus({ preventScroll: true }); if (act === 'up' || act === 'down') again?.scrollIntoView({ block: 'nearest' });
      }
    };
    root.oninput = (ev) => {
      const t = ev.target, e = R.entries?.find((x) => x.id === t.closest('[data-e]')?.dataset.e), k = t.dataset.x;
      if (t.id === 'fmText') { R.text = t.value; return; }
      if (!e || !k || k === 'k') return;
      if (k === 'limit') { const v = readLimit(t.value); t.closest('.field').querySelector('.err').hidden = v !== undefined; if (v === undefined) return; e.limit = v; } else e[k] = k === 'need' ? (t.value === '' ? null : t.value === '1') : t.value;
      if (k === 'title') cardEl(e.id).querySelector('.fm-h b').textContent = t.value || '제목 없음';
      keep();
    };
    root.onchange = (ev) => {
      const t = ev.target, e = R.entries?.find((x) => x.id === t.closest('[data-e]')?.dataset.e);
      if (t.id === 'fmFile') { take(t.files[0]); return; }
      if (t.name === 'fmHow') { R.how = t.value; if ($('fmDropBox')) $('fmDropBox').hidden = R.how !== 'add'; if (R.entries) keep(); return; }
      if (t.id === 'fmDropB') { R.drop = t.checked; return; }
      if (!e) return;
      if ('on' in t.dataset) { e.on = t.checked; keep(); draw(); cardEl(e.id).querySelector('[data-on]').focus({ preventScroll: true }); } else if ('pf' in t.dataset) { e.fill = t.checked; keep(); } else if (t.dataset.x === 'k') { e.k = t.value; if (!TO_ITEM.includes(e.k)) open = null; keep(); draw(); } else if (['limit', 'by', 'need', 'group'].includes(t.dataset.x)) { keep(); draw(); }
    };
    root.addEventListener('toggle', (ev) => { if (ev.target.id === 'fmRaw' && ev.target.open !== raw) { raw = ev.target.open; if (raw) drawRaw(); } }, true);
    for (const n of ['dragenter', 'dragover', 'dragleave', 'drop']) root.addEventListener(n, (ev) => { // 화면 어디에 놓아도 브라우저가 파일을 열어 버리지 않게 한다
      if (R.step > 3) return;
      ev.preventDefault(); const d = $('fmDrop'); d?.classList.toggle('over', n === 'dragenter' || n === 'dragover');
      if (n === 'drop' && d) { const fs = ev.dataTransfer.files; if (fs.length > 1) toast('한 번에 한 파일만 불러옵니다. 첫 번째 파일을 읽습니다.'); if (fs.length) take(fs[0]); }
    });
    draw('top');
    return { leave, busy: () => !!job || R.step >= 4, stop: () => { job?.ctl.abort(); job = null; } };
  } };
}
export { PAGE_NOTE, BYTE_NOTE };
