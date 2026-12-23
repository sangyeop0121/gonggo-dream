// 스크랩한 공고의 마감 계산과 알림 만들기(화면·저장과 떨어진 계산만). index.html이 쓴다.
// 여기 함수들은 같은 내용을 여러 번 적용해도 결과가 같다: 새로고침하거나 여러 창에서 동시에 열어도 알림이 겹치지 않는다.
//
// 사용자 저장본에 더하는 것 (없어도 되는 항목. 예전 저장본·백업에는 없다)
//   scraps[].due { end, text, state, at, prev, kind, changedAt } : 스크랩한 뒤 바뀐 것이 확인된 마감일. 담을 때 저장한 notice는 고치지 않는다
//   alerts { items[], gone{ 지운 알림 번호: 지운 시각 }, set{ d1, change } } : gone은 지운 알림이 다시 생기지 않게 하는 표시
//   items[] { id, kind: 'd1'|'change'|'app', key: 공고 번호, title, at, readAt?, end, text?, from?, what? }
//     kind 'app': 지원서와 연결된 공고가 바뀜 { app: 지원서 번호, what: 바뀐 항목 이름들, n } (changes.js가 찾은 것)
//   누가 스크랩했는지·프로필 내용은 알림에 저장하지 않는다(보여 줄 때 스크랩 기록에서 찾는다)

const DAY = 86400000, HOUR = 3600000;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
const ms = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : 0; };
const kstStart = (day) => Date.parse(`${day}T00:00:00+09:00`);

// 신청기간 글에서 마감 '시각'이 마감일 바로 뒤에 분명히 적혀 있을 때만 꺼낸다. 없으면 null(지어내지 않는다)
export function endTime(end, text) {
  if (!isDate(end)) return null;
  const [y, m, d] = end.split('-');
  const at = [...String(text ?? '').matchAll(new RegExp(`${y}\\s*[-./년]\\s*0?${+m}\\s*[-./월]\\s*0?${+d}(?!\\d)\\s*[.일]?`, 'g'))].at(-1);
  if (!at) return null;
  const t = String(text).slice(at.index + at[0].length).match(/^\s*(?:\([^)]{1,4}\))?\s*,?\s*(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?!\s*간)(?:\s*(\d{1,2})\s*분)?)/);
  if (!t) return null;
  let h = +t[2]; const mi = +(t[3] ?? t[4] ?? 0);
  if (t[1] === '오후' && h < 12) h += 12;
  if (t[1] === '오전' && h === 12) h = 0;
  return h > 24 || mi > 59 || (h === 24 && mi) ? null : { h, mi };
}
// 마감 순간. 날짜만 있으면 그날이 끝날 때(한국시간)
export const endMs = (end, text) => { const t = endTime(end, text); return kstStart(end) + (t ? t.h * HOUR + t.mi * 60000 : DAY); };
// 하루 전 알림을 시작하는 순간: 시각을 알면 24시간 전, 날짜만 알면 전날 오전 9시(한국시간)
export const d1Ms = (end, text) => (endTime(end, text) ? endMs(end, text) - DAY : kstStart(end) - DAY + 9 * HOUR);

// 이 스크랩에서 마지막으로 확인된 마감일: 바뀐 기록 → 담을 때 저장한 정보
export function baseDue(x) {
  if (isObj(x?.due)) return { end: isDate(x.due.end) ? x.due.end : null, text: x.due.text ?? '', state: x.due.state ?? null, at: x.due.at ?? null };
  if (!isObj(x?.notice)) return null;
  return { end: isDate(x.notice.end) ? x.notice.end : null, text: String(x.notice.period ?? ''), state: x.notice.state ?? null, at: x.notice.asOf ?? null };
}
// 날짜가 없다는 것이 분명한 상태(칸이 비어 온 것과 구분한다)
const noDate = (f) => ['상시', '예산 소진', '추후 공지'].includes(f.state) || (f.state === '일정 미정' && !!String(f.text ?? '').trim());
// 지금 쓸 마감일. fact: 지금 읽은 공고의 { end, text, state, at, pending(변경 확인 중), sure(비교에 써도 됨) }. 없으면 마지막으로 확인된 것
export function curDue(x, fact) {
  const b = baseDue(x);
  if (!fact || (b && ms(b.at) > ms(fact.at))) return b;
  if (fact.pending) return b ?? { ...fact, end: isDate(fact.end) ? fact.end : null };
  if (isDate(fact.end) || noDate(fact) || fact.state === '마감' || !b) return { end: isDate(fact.end) ? fact.end : null, text: fact.text ?? '', state: fact.state ?? null, at: fact.at };
  return b; // 신청기간 칸이 비어 온 것: 마지막으로 확인된 내용을 쓴다
}
// 마감일이 바뀌었는지. 확인된 내용끼리만, 더 나중에 받은 것하고만 견준다
function dueChange(x, fact) {
  const b = baseDue(x);
  if (!b || !fact?.sure || fact.state === '마감' || ms(fact.at) <= ms(b.at)) return null;
  if (isDate(fact.end)) {
    if (b.end) return b.end === fact.end ? null : { what: fact.end > b.end ? '연장' : '단축' };
    return b.state === '미확인' || (!b.state && !b.text) ? { what: null } : { what: '확정' }; // 전에 읽지 못한 것이면 알리지 않고 적어만 둔다
  }
  return b.end && noDate(fact) ? { what: '없어짐' } : null;
}

const alertsOf = (d) => (isObj(d?.alerts) ? d.alerts : {});
export const alertItems = (d) => {
  const xs = Array.isArray(alertsOf(d).items) ? alertsOf(d).items : [], seen = new Set();
  return xs.filter((a) => isObj(a) && typeof a.id === 'string' && typeof a.key === 'string' && ['d1', 'change', 'app'].includes(a.kind) && !seen.has(a.id) && seen.add(a.id))
    .sort((a, b) => ms(b.at) - ms(a.at));
};
export const alertOn = (d, k) => !(isObj(alertsOf(d).set) && alertsOf(d).set[k] === false);
const own = (d) => {
  if (!isObj(d.alerts)) d.alerts = {};
  if (!Array.isArray(d.alerts.items)) d.alerts.items = [];
  if (!isObj(d.alerts.gone)) d.alerts.gone = {};
  return d.alerts;
};
const put = (d, a) => {
  const A = own(d);
  if (Object.hasOwn(A.gone, a.id) || A.items.some((y) => y?.id === a.id)) return false;
  A.items.push(a); return true;
};
const d1Id = (key, end) => `d1|${key}|${end}`;

/**
 * 저장본 d에 새 알림과 바뀐 마감일을 적는다. scraps: 스크랩인 것만, facts: Map(noticeKey → fact), now: 지금(ms)
 * 돌려주는 값: 바뀐 것이 있으면 true
 */
export function applyAlerts(d, scraps, facts, now) {
  let changed = false;
  const at = new Date(now).toISOString();
  for (const x of scraps) {
    const key = x.noticeKey, fact = facts.get(key), title = String(fact?.title ?? x.notice?.title ?? '').slice(0, 200);
    const ch = dueChange(x, fact);
    let told = false;
    if (ch) {
      const b = baseDue(x);
      x.due = { end: isDate(fact.end) ? fact.end : null, text: fact.text ?? '', state: fact.state ?? null, at: fact.at, ...(ch.what ? { prev: b.end, kind: ch.what, changedAt: at } : {}) };
      changed = true;
      if (ch.what && alertOn(d, 'change')) told = put(d, { id: `ch|${key}|${b.end ?? '-'}>${x.due.end ?? '-'}|${fact.at}`, kind: 'change', key, title, at, end: x.due.end, text: x.due.text, from: b.end, what: ch.what });
    }
    const due = curDue(x, fact);
    if (!due?.end || due.state === '마감' || now < d1Ms(due.end, due.text) || now >= endMs(due.end, due.text)) continue;
    if (told) { own(d).gone[d1Id(key, due.end)] ??= at; continue; } // 변경 알림에 남은 기간까지 적으므로 하루 전 알림을 따로 만들지 않는다
    if (alertOn(d, 'd1') && put(d, { id: d1Id(key, due.end), kind: 'd1', key, title, at, end: due.end, text: due.text })) changed = true;
  }
  return changed;
}
/** 지원서와 연결된 공고가 바뀐 알림. list: [{ app, key, title, sig, what, n }]. 같은 변경은 한 번만 알린다 */
export function applyAppAlerts(d, list, now) {
  let changed = false;
  if (alertOn(d, 'app')) for (const x of list) if (put(d, { id: `app|${x.app}|${x.sig}`, kind: 'app', key: x.key, app: x.app, title: String(x.title ?? '').slice(0, 200), what: x.what, n: x.n, at: new Date(now).toISOString() })) changed = true;
  return changed;
}
// 읽음·지우기·설정. ids가 없으면 전체
export function readAlerts(d, ids, now) { for (const a of own(d).items) if (isObj(a) && (!ids || ids.includes(a.id))) a.readAt ??= now; }
export function dropAlert(d, id, now) { const A = own(d); A.items = A.items.filter((a) => a?.id !== id); A.gone[id] ??= now; }
export function setAlert(d, k, on) { const A = own(d); A.set = { ...(isObj(A.set) ? A.set : {}), [k]: on }; }
