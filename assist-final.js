// 제출 전 점검 · 제출용 본문 미리보기와 복사 · 근거 포함 검토. 계산은 위쪽, 화면은 아래쪽. 저장은 부르는 쪽(W)이 맡는다.
// 여기 나오는 수는 '무엇이 비었고 무엇을 확인할지'일 뿐이다. 합격률·선정 가능성·심사 점수가 아니며 그렇게 보이게 쓰지 않는다.
//   items[].seen[]: 사용자가 '확인했음'을 누른 문장(글 그대로). 문장을 고치면 저절로 풀린다
import { measure, pairs, linksOf, partState, PART_ST, pieces, strayNumbers, risks, versus, numFacts, basisOf, basisFound, basisName, basisPlace, itemSrc } from './assist.js';
import { isBasicInfo } from './apps.js';

const str = (v) => (typeof v === 'string' ? v : ''), flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim(), arr = (v) => (Array.isArray(v) ? v : []);

// ── 제출용 글: 근거 번호와 마크다운 기호만 뺀다. 그 밖의 글자는 바꾸지 않는다
export function cleanText(t) {
  return str(t).replace(/\r/g, '').split('\n').map((x) => x.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s{0,3}>\s+/, '').replace(/^\s*```.*$/, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/__([^_\n]+)__/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/\s?\[s\d{1,3}(?:\s*,\s*s\d{1,3})*\]/g, '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const outText = (items, titles = true, head = '') => [titles ? head.trim() : '', ...items.filter((it) => it.text.trim()).map((it) => (titles ? `[${it.title || '제목 없음'}]\n` : '') + cleanText(it.text))].filter(Boolean).join('\n\n');

// ── 바뀔 모습 견주기: 낱말 단위. 너무 길면 줄 단위로 견준다 → [{ t: 'same'|'add'|'del', text }]
export function diffText(a, b) {
  let x = str(a).match(/\s+|\S+/g) ?? [], y = str(b).match(/\s+|\S+/g) ?? [];
  if (x.length * y.length > 4e6) { x = str(a).match(/[^\n]*\n|[^\n]+/g) ?? []; y = str(b).match(/[^\n]*\n|[^\n]+/g) ?? []; }
  const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)), out = [], put = (t, text) => { if (out.at(-1)?.t === t) out.at(-1).text += text; else out.push({ t, text }); };
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) if (x[i] === y[j]) { put('same', x[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) put('del', x[i++]); else put('add', y[j++]);
  while (i < n) put('del', x[i++]); while (j < m) put('add', y[j++]);
  // 띄어쓰기나 조금만 같은 곳이 바뀐 글 사이에 끼면 읽기 어렵다. 빠지는 글과 더해지는 글로 모은다
  const keep = out.filter((z) => z.t === 'same').reduce((k, z) => k + z.text.trim().length, 0), few = keep < Math.min(str(a).trim().length, str(b).trim().length) * 0.3, neat = [];
  let del = '', add = ''; const flush = () => { if (del) neat.push({ t: 'del', text: del }); if (add) neat.push({ t: 'add', text: add }); del = add = ''; };
  for (const z of out) if (z.t === 'del') del += z.text; else if (z.t === 'add') add += z.text; else if (few || (!z.text.trim() && (del || add) && z !== out.at(-1))) { del += z.text; add += z.text; } else { flush(); neat.push(z); }
  flush(); return neat;
}

// ── 본문을 문장으로 나누고, 초안에서 온 문장에는 그때의 근거를 잇는다. 글이 바뀌어 이어지지 않으면 근거를 붙이지 않고 '다시 확인'으로 둔다
const alike = (a, b) => { const x = pairs(a), y = pairs(b); let n = 0; for (const g of x) if (y.has(g)) n++; return x.size + y.size ? 2 * n / (x.size + y.size) : 0; };
export function bodyParts(it) { // → { segs: [{ text, link | null, was?(고치기 전 문장의 근거 기록) }], lost: [link] }
  const text = it.text, hit = [], lost = [];
  for (const link of [...linksOf(it)].sort((a, b) => b.text.length - a.text.length)) {
    let at = text.indexOf(link.text); while (at >= 0 && hit.some((h) => at < h.to && at + link.text.length > h.at)) at = text.indexOf(link.text, at + 1);
    if (at < 0) lost.push(link); else hit.push({ at, to: at + link.text.length, link });
  }
  const segs = [], gap = (t) => { for (const s of t.split(/(?<=[.?!])\s+|\n/).map((x) => x.trim()).filter(Boolean)) segs.push({ text: s, link: null }); };
  let p = 0; for (const h of hit.sort((a, b) => a.at - b.at)) { gap(text.slice(p, h.at)); segs.push({ text: h.link.text, link: h.link }); p = h.to; } gap(text.slice(p));
  for (const link of [...lost]) { const near = segs.filter((s) => !s.link && !s.was).map((s) => ({ s, w: Math.max(alike(s.text, link.text), ...link.text.split(/(?<=[.?!])\s+|\n/).map((x) => alike(s.text, x))) })).sort((a, b) => b.w - a.w)[0]; if (near?.w >= 0.4) { near.s.was = link; lost.splice(lost.indexOf(link), 1); } }
  return { segs, lost };
}
const okd = (it, t) => arr(it.seen).some((x) => flat(x) === flat(t));
export const setSeen = (it, t, on) => { const l = arr(it.seen).filter((x) => typeof x === 'string' && flat(x) !== flat(t)); it.seen = on ? [...l, t].slice(-100) : l; };
export function checkSeg(it, s, list) { // → { st, why[], ai(초안에서 온 문장인가), num, clash, ok }
  const done = okd(it, s.text), clash = versus(s.text, list);
  if (s.link) {
    const p = { ...s.link, was: s.link.was ?? null }, st = partState(p, list), need = ['check', 'idea'].includes(st), odd = p.mine ? [] : strayNumbers(p);
    return { st, ai: !p.mine, ok: done, need: need && !done, num: odd.length > 0, clash: clash.length > 0 || risks(p, list).some((t) => /뜻이|이룬 것처럼|단위가|이미 한 일/.test(t)), why: need ? [...new Set([p.note, odd.length ? `근거에서 찾지 못한 숫자: ${odd.join(', ')}` : '', ...risks(p, list), basisOf(p).some((b) => !basisFound(b, list)) ? '근거로 쓴 자료가 바뀌었거나 없어졌습니다' : '', !basisOf(p).length && !p.mine ? '연결된 근거가 없습니다' : ''].filter(Boolean))] : [] };
  }
  if (s.was) return { st: 'check', ai: true, ok: done, need: !done, num: false, clash: clash.length > 0, why: ['초안을 넣은 뒤 고친 문장입니다. 예전 근거와 맞는지 다시 확인해 주세요', ...clash] };
  // 내가 쓴 글: 적어 둔 자료 어디에도 없는 숫자만 알린다(날짜와 번호는 뺀다)
  const all = list.filter((x) => !/^(?:it|dr|fq|fm):/.test(x.id)).flatMap((x) => numFacts(x.text)), odd = numFacts(s.text.replace(/^\s*\d+[.)]\s*/, '')).filter((x) => !all.some((y) => y.n === x.n && y.u === x.u && (!y.c || !x.c || y.c === x.c))).map((x) => x.raw), bad = risks({ mine: true, kind: 'ai', text: s.text }, []);
  return { st: 'mine', ai: false, ok: done, need: false, num: odd.length > 0, clash: clash.length > 0, why: [odd.length ? `입력한 정보에서 찾지 못한 숫자: ${[...new Set(odd)].join(', ')}` : '', ...clash, ...bad].filter(Boolean) };
}
export const allPieces = (app, ctx) => pieces({ ...app, assist: { ...app.assist, dir: { scope: 'all', picks: [], style: [], note: '' } } }, ctx);
export function review(app, ctx) { // 확인할 수 있는 것만. 자료가 없는 점검은 unknown에 넣어 '확인하지 못함'으로 알린다
  const list = allPieces(app, ctx), r = { total: 0, done: 0, skipped: 0, empty: [], over: [], under: [], pages: [], check: [], mine: [], unknown: [] }, x = arr(app.form?.extra).filter((y) => y && typeof y.text === 'string');
  for (const it of app.items) {
    const text = it.text.trim(), m = measure(it), low = Number(it.min) > 0 && text && m.n < Number(it.min);
    if (!text && it.opt && !it.need) { r.skipped++; continue; }
    r.total++;
    if (text && !m.over && !low) r.done++;
    if (!text && it.need) r.empty.push({ it });
    if (m.over) r.over.push({ it, why: `${m.n.toLocaleString()}${m.unit} / ${it.limit.toLocaleString()}${m.unit} · ${m.over.toLocaleString()}${m.unit} 초과` });
    if (low) r.under.push({ it, why: `${m.n.toLocaleString()}${m.unit} · 최소 ${Number(it.min).toLocaleString()}${m.unit}` });
    if (text && it.pages?.text) r.pages.push({ it, why: str(it.pages.text) });
    if (text && !isBasicInfo(it)) for (const s of bodyParts(it).segs) { const c = checkSeg(it, s, list); if (c.ai && (c.need || (c.ok && c.why.length))) r.check.push({ it, s, c }); else if (!c.ai && c.why.length) r.mine.push({ it, s, c }); }
  }
  const left = (l) => l.filter((y) => !y.c.ok);
  r.nCheck = left(r.check).length; r.nMine = left(r.mine).length; r.nNum = left([...r.check, ...r.mine]).filter((y) => y.c.num).length; r.nClash = left([...r.check, ...r.mine]).filter((y) => y.c.clash).length;
  r.sign = x.filter((y) => y.k === 'sign').map((y) => y.text); r.consent = x.filter((y) => y.k === 'consent').map((y) => y.text);
  r.docs = [...x.filter((y) => y.k === 'docs').map((y) => ({ text: y.text, from: '불러온 양식' })), ...(str(ctx.docs).trim() ? [{ text: str(ctx.docs).trim(), from: '받아온 공고 정보' }] : []), ...(str(app.assist?.notice?.documents).trim() ? [{ text: app.assist.notice.documents.trim(), from: '공고를 보고 내가 적은 내용' }] : [])];
  if (!app.items.some((it) => it.need)) r.unknown.push('필수 항목: 양식에 필수 표시가 없거나 정해 두지 않아 확인하지 못했습니다.');
  if (!app.items.some((it) => it.limit || it.min)) r.unknown.push('분량 제한: 정해 둔 제한이 없어 확인하지 못했습니다.');
  if (!r.sign.length) r.unknown.push('서명·날인: 불러온 양식에서 찾은 곳이 없습니다. 신청서 원본을 확인해 주세요.');
  if (!r.docs.length) r.unknown.push('제출 서류: 받아온 정보가 없습니다. 공고 원문을 확인해 주세요.');
  return r;
}

export function makeFinal(H) { // H: { $, esc, clip, toast, ask, openSheet, closeSheet, CANCEL, copyText, stamp }
  const { esc, clip, toast, ask } = H, tag = (t, c = '') => `<span class="md ${c}">${esc(t)}</span>`;
  const TABS = [['check', '제출 전 점검'], ['out', '제출용 본문'], ['src', '근거 포함 검토용']];
  const shown = (app) => app.items.filter((it) => it.text.trim());
  async function copy(W, ids, titles, head = '') { // 확인할 문장이 있으면 먼저 알린다. 글은 빼지 않는다
    const app = W.app, items = app.items.filter((it) => !ids || ids.includes(it.id)), text = outText(items, titles, head);
    if (!items.some((it) => it.text.trim())) { toast('아직 쓴 내용이 없습니다.'); return; }
    const n = review({ ...app, items }, W.ctx()).nCheck;
    if (n) {
      const how = await ask('확인이 필요한 문장이 있습니다', `복사할 글에 확인이 필요한 초안 문장이 ${n}개 들어 있습니다. 글은 빼지 않고 그대로 복사합니다. 제출하기 전에 사실인지 확인해 주세요.`, [{ id: 'go', label: '그대로 복사', cls: 'primary' }, { id: 'see', label: '확인할 문장 보기' }, H.CANCEL]);
      if (how === 'see') open(W, 'check'); if (how !== 'go') return;
    }
    await H.copyText(text);
  }
  function open(W, tab = 'check', titles = true) {
    const body = { check: checkHtml, out: outHtml, src: srcHtml }[tab](W, titles);
    H.openSheet('as-final', TABS.find(([k]) => k === tab)[1], `<div class="as-root fin">${W.demo ? `<p class="as-demo2 none">${tag('가상 데이터 체험', 'v')} 사람이 미리 써 둔 예시이며 실시간 AI 생성 결과가 아닙니다.</p>` : ''}<div class="ed-way fin-tabs" role="group" aria-label="보기">${TABS.map(([k, t]) => `<button type="button" class="btn ghost" data-ftab="${k}" aria-pressed="${k === tab}">${t}</button>`).join('')}</div>${body}</div>`);
    const root = H.$('sheetBody').querySelector('.fin'), at = (e, k) => e.target.closest(`[data-${k}]`)?.getAttribute(`data-${k}`) ?? null;
    root.addEventListener('change', (e) => { if (e.target.matches('[data-ftitle]')) open(W, 'out', e.target.checked); });
    root.addEventListener('click', (e) => {
      const f = at(e, 'ftab'), go = at(e, 'fgo'), cp = at(e, 'fcopy'), sn = e.target.closest('[data-fseen]');
      if (f) open(W, f, titles);
      else if (go) { H.closeSheet(); W.go('item', go); }
      else if (cp != null) copy(W, cp ? [cp] : null, titles, cp ? '' : W.app.title);
      else if (sn) { const it = W.app.items.find((x) => x.id === sn.dataset.fseen), y = H.$('sheet').scrollTop; setSeen(it, sn.dataset.t, sn.dataset.on !== '1'); W.save(); open(W, tab, titles); H.$('sheet').scrollTop = y; }
    });
  }
  const goBtn = (W, it) => (W.demo ? '' : `<button type="button" class="lnk" data-fgo="${esc(it.id)}">고치러 가기</button>`);
  const group = (title, l, row, hint = '') => (l.length ? `<section class="fin-g"><h3>${esc(title)} <span class="none">${l.length}</span></h3>${hint ? `<p class="none">${esc(hint)}</p>` : ''}<ul class="as-done">${l.map(row).join('')}</ul></section>` : '');
  function checkHtml(W) {
    const c = W.ctx(), r = review(W.app, c), num = (n, t, bad) => `<li class="${bad && n ? 'bad' : ''}"><b>${n}</b><span>${t}</span></li>`;
    const line = (W2) => ({ it, why }) => `<li><span><b>${esc(clip(it.title || '제목 없음', 80))}</b>${why ? `<br><span class="none">${esc(why)}</span>` : ''}</span>${goBtn(W2, it)}</li>`;
    const sent = ({ it, s, c: k }) => `<li class="${k.ok ? 'fin-ok' : ''}"><span><span class="none">${esc(clip(it.title || '제목 없음', 60))}</span><br><span class="wrap-all">${esc(s.text)}</span><br><span class="fin-why">${esc(k.why.join(' · '))}</span></span><span class="fin-b"><button type="button" class="lnk" data-fseen="${esc(it.id)}" data-t="${esc(s.text)}" data-on="${k.ok ? 1 : 0}" aria-pressed="${k.ok}">${k.ok ? '✓ 직접 확인함' : '직접 확인했음'}</button>${goBtn(W, it)}</span></li>`;
    const due = c.due ?? {}, ver = c.ver;
    return `<ul class="fin-sum"><li><b>${r.done}/${r.total}</b><span>작성 완료 항목</span></li>${num(r.empty.length, '필수 미작성 항목', 1)}${num(r.nCheck, '추가 확인이 필요한 문장', 1)}${num(r.over.length, '분량 제한 초과', 1)}</ul>
      <p class="none">작성 완료는 글이 있고 정해 둔 분량을 지킨 항목입니다.${r.skipped ? ` 비어 있는 선택 항목 ${r.skipped}개는 세지 않았습니다.` : ''} 이 수는 작성 상태일 뿐이며 심사 결과를 뜻하지 않습니다.</p>
      <dl class="as-dl"><div class="as-row"><dt>신청 마감일</dt><dd>${due.end ? `<b>${esc(due.end)}</b>${due.left ? ` · ${esc(due.left)}` : ''}` : due.text ? `${esc(due.text)}<br><span class="none">날짜로 정해지지 않았습니다. 마감 전에 원문을 확인해 주세요.</span>` : '<span class="none">받아온 정보에 없습니다. 공고 원문을 확인해 주세요.</span>'}</dd></div>
      <div class="as-row"><dt>공고 변경</dt><dd>${ver?.diff?.length ? `<b>작성 당시와 달라졌습니다: ${esc(ver.diff.join(', '))}</b><br><span class="none">지원서의 글은 바꾸지 않았습니다. 원문에서 바뀐 내용을 확인해 주세요.</span>` : ver?.known ? '받아온 정보에서는 작성 당시와 달라진 내용이 없습니다.' : `<span class="none">${esc(ver?.why ?? '지금 공고와 견줄 수 없습니다.')}</span>`}${ver?.was || ver?.now ? `<br><span class="none">공고 버전: 작성 당시 ${esc(ver.was ?? '정보 없음')} · 지금 ${esc(ver.now ?? '정보 없음')}</span>` : ''}${c.url ? `<br><a class="lnk" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">공고 원문 ↗</a>` : ''}</dd></div></dl>
      ${group('필수인데 비어 있는 항목', r.empty, line(W))}${group('분량 제한 초과', r.over, line(W), '글은 자르지 않습니다.')}${group('최소 분량 미달', r.under, line(W))}
      ${group('추가 확인이 필요한 초안 문장', r.check, sent, '초안에서 온 문장입니다. 사실인지 확인했으면 [직접 확인했음]을 눌러 주세요. 문장을 고치면 다시 확인 대상이 됩니다.')}
      ${group('내가 쓴 글에서 살펴볼 곳', r.mine, sent, '틀렸다는 뜻이 아니라, 입력해 둔 정보와 견주어 다르거나 찾지 못한 곳입니다.')}
      <p class="none">근거 없는 수치 ${r.nNum}곳 · 입력 정보와 다를 수 있는 곳 ${r.nClash}곳. 글자와 숫자로 찾은 것이라 모든 잘못을 찾아내지는 못합니다.</p>
      ${group('쪽수 확인', r.pages, line(W), '쪽수는 글꼴과 여백에 따라 달라 앱에서 확인할 수 없습니다. 공식 양식에 옮긴 뒤 확인해 주세요.')}
      ${group('직접 서명·날인할 곳', r.sign, (t) => `<li><span>${esc(t)}</span></li>`)}${group('직접 확인할 동의·서약', r.consent, (t) => `<li><span>${esc(t)}</span></li>`)}
      ${group('따로 준비할 제출 서류', r.docs, (d) => `<li><span class="fin-pre">${esc(d.text)}<br><span class="none">${esc(d.from)}</span></span></li>`)}
      ${r.unknown.length ? `<section class="fin-g"><h3>확인하지 못한 것</h3><ul class="as-ul">${r.unknown.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>` : ''}`;
  }
  function outHtml(W, titles) {
    const l = shown(W.app), cut = l.filter((it) => cleanText(it.text) !== it.text.trim()).length, no = W.app.items.length - l.length;
    return `<p class="none">공식 양식에 옮겨 붙일 글입니다. 근거·확인 표시는 들어 있지 않습니다.${no ? ` 비어 있는 항목 ${no}개는 뺐습니다.` : ''}${cut ? ` 꾸밈 기호나 근거 번호가 있던 항목 ${cut}개는 그 기호만 빼고 보여 줍니다(저장된 글은 그대로입니다).` : ''}</p>
      <div class="inline"><label><input type="checkbox" data-ftitle${titles ? ' checked' : ''}> 제목도 함께 복사</label></div>
      <div class="btn-row"><button type="button" class="btn primary" data-fcopy=""${l.length ? '' : ' disabled'}>${titles ? '전체 복사(제목 포함)' : '전체 복사(본문만)'}</button></div>
      <article class="fin-doc">${titles ? `<h2>${esc(W.app.title)}</h2>` : ''}${l.map((it) => { const m = measure(it, cleanText(it.text)); return `<section>${titles ? `<h3>${esc(it.title || '제목 없음')}</h3>` : ''}<div class="fin-t">${esc(cleanText(it.text))}</div><div class="fin-f"><span class="none">${titles ? '' : `${esc(clip(it.title, 30))} · `}${m.n.toLocaleString()}${m.unit}${it.limit ? ` / ${it.limit.toLocaleString()}${m.unit}` : ''}</span><button type="button" class="lnk" data-fcopy="${esc(it.id)}" aria-label="${esc(clip(it.title, 40))} 복사">이 항목 복사</button></div></section>`; }).join('') || '<p class="none">아직 쓴 글이 없습니다. 직접 쓰거나 초안에서 문장을 골라 반영해 주세요.</p>'}</article>`;
  }
  function srcHtml(W) {
    const list = allPieces(W.app, W.ctx());
    return `<p class="none">본문의 문장이 어떤 자료를 참고했는지 보는 화면입니다. 제출용이 아닙니다. 근거가 있다는 것은 자료에 그 문장이 있다는 뜻이며, 사실임을 확인했다는 뜻이 아닙니다.</p>${shown(W.app).map((it) => { const { segs, lost } = bodyParts(it); return `<section class="fin-g"><h3>${esc(it.title || '제목 없음')}</h3>${itemSrc(it) === 'basic' ? '' : `<p class="none">${esc(str(it.q) && it.q !== it.title ? it.q : '')}</p>`}<ul class="as-done">${segs.map((s) => { const c = checkSeg(it, s, list), k = s.link ?? s.was, [ic, t] = PART_ST[c.st]; return `<li><span><span class="wrap-all">${esc(s.text)}</span><br>${tag(`${ic} ${s.was ? '근거 다시 확인 필요' : t}`, ['check', 'idea'].includes(c.st) ? 'v' : c.st === 'ok' ? '' : 's1')}${k ? `<span class="none"> ${s.was ? '고치기 전 문장의 ' : ''}반영 ${esc(H.stamp(k.at))}</span>${basisOf(k).map((b) => `<br><span class="none">${esc(basisName(b, W.app.mode))} · ${esc(basisPlace(b, W.app.mode))}: “${esc(clip(b.quote, 120))}”</span>`).join('')}` : ''}</span></li>`; }).join('')}</ul>${lost.length ? `<p class="none">반영했지만 지금 본문에서 찾을 수 없는 초안 문장 ${lost.length}개의 근거는 잇지 않았습니다.</p>` : ''}</section>`; }).join('') || '<p class="none">아직 쓴 글이 없습니다.</p>'}`;
  }
  return { open, copy };
}
