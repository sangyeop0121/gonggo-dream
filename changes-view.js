// 공고 변경 내용 화면(창 하나). 계산은 changes.js, 여는 곳·저장은 index.html. 지원서 글은 고치지 않고 항목으로 데려다주기만 한다.
import { adviceOf, sigOf, doneOf, logOf } from './changes.js';

const LV = { fix: ['고칠 곳이 있는지 먼저 보기', 'v'], see: ['함께 확인', ''], do: ['따로 할 일', ''] };
/** H: { esc, clip, longDay, when(시각 글) } */
export function makeChangeView(H) {
  const { esc, clip } = H, val = (k, v) => (!v ? '<span class="none">적혀 있지 않음</span>' : esc(clip(/^(start|end)$/.test(k) ? H.longDay(v) : v, 1500)));
  const row = (x) => { // 긴 글은 바뀐 줄만 먼저 보여 준다
    const long = `${x.before}${x.after}`.length > 160 && (x.removed?.length || x.added?.length), part = (l) => l.map((s) => esc(clip(s, 400))).join('\n');
    const box = (a, b) => `<div class="cg-ba"><div><span class="cg-t">변경 전</span><div class="txt wrap-all">${a}</div></div><div class="cg-new"><span class="cg-t">변경 후</span><div class="txt wrap-all">${b}</div></div></div>`;
    return `<section class="cg-row" data-ck="${esc(x.k)}"><h4>${esc(x.label)}</h4>${long ? `${box(x.removed.length ? part(x.removed) : '<span class="none">빠진 줄 없음</span>', x.added.length ? part(x.added) : '<span class="none">더해진 줄 없음</span>')}<details class="cg-all"><summary>전체 글로 견주기</summary>${box(val(x.k, x.before), val(x.k, x.after))}</details>` : box(val(x.k, x.before), val(x.k, x.after))}${x.gone ? '<p class="none">지금 받아온 정보에는 이 칸이 비어 있습니다. 정말 빠졌는지 원문에서 확인해 주세요.</p>' : ''}</section>`;
  };
  const rows = (items) => items.map(row).join('');
  function todo(x, on, demo) {
    const hit = x.hits.map((h) => `<li>“${esc(h.sent)}”<br><b>${esc(clip(h.raw, 80))}</b> → ${h.to.length === 1 ? `지금 공고: <b>${esc(clip(h.to[0], 80))}</b>` : h.to.length ? `지금 공고에 새로 적힌 값: ${esc(h.to.join(', '))}` : '지금 공고에서는 보이지 않는 값입니다'} <span class="none">(${esc(h.label)})</span></li>`).join('');
    return `<li class="cg-do${on ? ' ok' : ''}" data-ad="${esc(x.id)}"><p><span class="md ${LV[x.level][1]}">${LV[x.level][0]}</span> <b>${esc(clip(x.title, 120))}</b></p>
      <p class="none">근거: 공고에서 바뀐 '${esc(x.why.join("', '"))}'</p>${hit ? `<ul class="cg-hit">${hit}</ul>` : ''}${x.how.map((t) => `<p>${esc(t)}</p>`).join('')}
      <div class="btn-row">${x.item && !demo ? `<button type="button" class="lnk" data-cg-go="${esc(x.item.id)}">이 항목으로 가기</button>` : ''}<label class="lnk"><input type="checkbox" data-cg-ok${on ? ' checked' : ''}> 확인했음</label></div></li>`;
  }
  const logHtml = (app) => { const l = logOf(app).reverse(); return l.length ? `<details class="more" data-cg-log><summary><span>전에 확인한 변경 ${l.length}번</span><span class="arrow">▸</span></summary><div class="inner">${l.map((x) => `<h4>${esc(H.when(x.at) ?? '')} 확인</h4>${x.left > 0 ? `<p class="none">확인 표시를 하지 않은 안내 ${Number(x.left)}개가 남은 채로 확인했습니다.</p>` : ''}${rows(x.items)}`).join('')}</div></details>` : ''; };
  return {
    rows, logHtml,
    /** c: { items, hist, note[], asOf, detectedAt, url, judge, confirmable }, demo: 예시인지 */
    html(app, c, demo = false, marks = null) {
      const sig = sigOf(c.items), done = marks ?? doneOf(app, sig), ad = adviceOf(app, c.items), n = (l) => ad.filter((x) => x.level === l).length;
      const head = `${demo ? '<p class="as-warn"><b>가상 변경 예시입니다.</b> 회사·공고·지원서가 모두 가상이고 저장하지 않습니다.</p>' : ''}<h3 class="t">${esc(app.notice?.title ?? app.title)}</h3><p class="none">지원서: ${esc(app.title)}</p>`;
      const src = `<p class="none">${esc([c.detectedAt ? `${H.when(c.detectedAt)} 변경 확인` : '', c.asOf ? `${H.when(c.asOf)} 조회 기준` : ''].filter(Boolean).join(' · '))}${c.url ? ` · <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">공고 원문 ↗</a>` : ''}</p>${c.note.map((t) => `<p class="ed-note">${esc(t)}</p>`).join('')}`;
      if (!c.items.length) return `${head}${src}<div class="empty"><b>새로 바뀐 내용이 없습니다</b><p>${c.blind ? '지금은 견줄 수 없습니다. 위 안내를 확인해 주세요.' : '받아온 정보에서는 달라진 곳을 찾지 못했습니다. 첨부파일의 내용은 읽지 않으므로 제출 전에 원문을 확인해 주세요.'}</p></div>${logHtml(app)}`;
      return `${head}${src}
        <p>공고에서 <b>${c.items.length}곳</b>이 바뀌었습니다. 지원서에서 먼저 볼 항목 <b>${n('fix')}개</b>, 함께 확인할 항목 <b>${n('see')}개</b>, 따로 할 일 <b>${n('do')}개</b>입니다.</p>
        ${c.judge ? `<p class="none">지금 공고 기준 자격 판정: <b>${esc(c.judge.status)}</b> · ${esc(c.judge.why)}</p>` : ''}
        <h4 class="cg-h">무엇이 바뀌었나요</h4>${rows(c.items)}
        <h4 class="cg-h">지원서에서 볼 곳 <span class="none" data-cg-n>확인 ${ad.filter((x) => done.includes(x.id)).length}/${ad.length}</span></h4>
        <p class="none">규칙으로 찾은 안내이며 AI를 쓰지 않았습니다. 놓친 곳이 있을 수 있습니다. 지원서의 글은 저절로 바뀌지 않습니다.</p>
        <ul class="cg-list">${ad.map((x) => todo(x, done.includes(x.id), demo)).join('')}</ul>
        ${demo ? '' : `<div class="actions"><button type="button" class="btn primary" data-cg-done${c.confirmable ? '' : ' disabled'}>변경 내용을 모두 확인했습니다</button></div><p class="none">누르면 지금 공고를 새 기준으로 삼고, 이번 변경은 '전에 확인한 변경'에 남깁니다. 지원서의 글은 그대로입니다.</p>`}
        ${logHtml(app)}`;
    } };
}
