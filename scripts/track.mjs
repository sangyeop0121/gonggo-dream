// 공고 비교·변경 이력 (collect.mjs가 씀). 파일을 직접 읽거나 쓰지 않고, 계산한 결과만 돌려준다. AI를 쓰지 않는다.
//  - data/notice_ledger.json   : 공고 장부. 한 번이라도 확인한 공고의 최신 내용·버전·확인 시각 (마감·사라진 공고도 남김)
//  - data/changes/YYYY-MM.json : 변경 이력. 바뀐 항목의 변경 전·후 값 (감지한 달별 파일, 지우지 않고 더하기만 함)
// 화면(index.html)은 두 파일을 읽지 않는다. 사용자 정보는 넣지 않는다.
import { createHash } from 'node:crypto';

export const SOURCE = 'bizinfo'; // 기업마당
const CONFIRM_RUNS = 3;          // 비정상으로 보이는 큰 변화는 공고마다 같은 결과가 연속 3번이면 사실로 받아들인다 [제안]
const MASS_MIN = 5, MASS_RATE = 0.5; // '큰 변화' = 5건 이상이면서 절반 초과 [제안]

// 출처 + 공고번호. 화면의 스크랩·점검표가 쓰는 'bizinfo:번호'와 같은 모양
export const keyOf = (n) => `${n.source ?? SOURCE}:${n.id}`;
// AI 분석 보관 이름: 기업마당은 지금까지처럼 공고번호 그대로, 다른 출처가 생기면 출처를 붙인다
export const cacheKeyOf = (n) => ((n.source ?? SOURCE) === SOURCE ? n.id : keyOf(n));

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

// 비교용 글: 뜻과 상관없는 모양 차이만 없앤다. 숫자·단위·부호·부정 표현은 그대로 둔다
const ENT = { nbsp: ' ', lt: '<', gt: '>', quot: '"', amp: '&', middot: '·', bull: '•', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'", hellip: '…', ndash: '–', mdash: '—', sim: '~', times: '×', apos: "'" };
export function norm(v) {
  return String(v ?? '').normalize('NFC')
    .replace(/&#(\d+);/g, (m, d) => (Number(d) < 0x110000 ? String.fromCodePoint(Number(d)) : m))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => (parseInt(h, 16) < 0x110000 ? String.fromCodePoint(parseInt(h, 16)) : m))
    .replace(/&([a-z]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? m)
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[ㆍ・･]/g, '·').replace(/[～〜∼]/g, '~').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'")
    .replace(/(\d)\s+(?=\d)/g, '$1\u0001').replace(/\s+/g, '').replace(/\u0001/g, ' ') // 숫자 사이 띄어쓰기만 남긴다
    .trim();
}

// ───────── 비교 항목 (기업마당이 실제로 보내는 것만)
const REGION = /^(전국|서울|부산|대구|인천|광주|전남광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$/;
const FIELDS = [
  // [이름, 화면 이름, 값 꺼내기, 받은 응답에서의 항목]
  ['title', '공고명', (e) => e.notice.title, 'title'],
  ['applyStart', '신청 시작일', (e) => e.notice.applyStart, 'period'],
  ['applyEnd', '신청 마감일', (e) => e.notice.applyEnd, 'period'],
  ['applyText', '신청기간 원문', (e) => e.notice.applyText, 'period'],
  ['target', '지원 대상', (e) => e.notice.target, 'target'],
  ['regionTags', '지역 태그', (e) => (e.notice.hashtags ?? []).filter((t) => REGION.test(t)).sort().join(', '), 'hashtags'],
  ['field', '지원 분야', (e) => e.notice.field, 'field'],
  ['summary', '공고 개요(본문 요약)', (e) => e.notice.summary, 'summary'],
  ['howToApply', '신청 방법', (e) => e.notice.howToApply, 'howToApply'],
  ['agency', '소관기관', (e) => e.notice.agency, 'agency'],
  ['operator', '수행기관', (e) => e.notice.operator, 'operator'],
  ['contact', '문의처', (e) => e.notice.contact, 'contact'],
  ['url', '원문 링크', (e) => e.notice.url, 'url'],
  ['applyUrl', '신청 링크', (e) => e.notice.applyUrl, 'applyUrl'],
  ['attachments', '첨부파일 이름·번호', (e) => (e.extra?.attachments ?? []).join('\n'), 'attachments'],
  ['bracketText', '꺾쇠(< >) 안의 글', (e) => (e.extra?.bracketText ?? []).join('\n'), 'bracketText'],
];
const PERIOD_KEYS = ['applyStart', 'applyEnd', 'applyText', 'scheduleState'];
const known = (e, part) => !(e.unknown ?? []).includes(part);

// 내용 지문. 조회수·받은 시각·순서·AI 결과·남은 일수는 들어가지 않는다
const contentHash = (e) => sha(JSON.stringify(FIELDS.filter((f) => known(e, f[3])).map((f) => [f[0], norm(f[2](e))])));

// AI에 보내는 글(aiSource)의 지문: 이 글이 그대로면 AI 결과를 다시 쓴다
export function sourceHash(src, max = 1500) {
  return sha(JSON.stringify(Object.entries(src).map(([k, v]) => [k, k === '개요' ? norm(v).slice(0, max) : norm(v)])));
}

// AI 결과와 관계있는 공고 내용 전체의 지문. AI에 보낸 글(sourceHash)과 달리 1,500자 뒤, 날짜로 바꾼 값, 지역 태그, < > 안의 글까지 본다.
// 문의처·링크·신청 방법·첨부 이름은 넣지 않는다. 모양: '본 내용|꺾쇠 글' (꺾쇠 글을 확인한 적 없으면 '?')
const AI_FIELDS = ['title', 'applyStart', 'applyEnd', 'applyText', 'target', 'regionTags', 'summary', 'agency', 'operator', 'bracketText'];
export function fullHash(e) {
  const part = (names) => sha(JSON.stringify(FIELDS.filter((f) => names.includes(f[0])).map((f) => [f[0], norm(f[2](e))])));
  return `${part(AI_FIELDS.slice(0, -1))}|${e.extra?.bracketText && known(e, 'bracketText') ? part(['bracketText']) : '?'}`;
}
export function sameFull(a, b) {
  if (!a || !b) return false;
  const [x, p] = a.split('|'), [y, q] = b.split('|');
  return x === y && (p === q || p === '?' || q === '?');
}
// 어느 버전 뒤로 AI와 관계있는 항목이 바뀌었는지
export const aiFieldsSince = (e, version) => [...new Set((e?.versions ?? []).filter((v) => v.version > version).flatMap((v) => v.fields ?? []))].filter((f) => AI_FIELDS.includes(f));

// 본문에서 빠진 문장·더해진 문장 (금액·서류 같은 뜻은 추측하지 않고 글만 보여 준다)
const pieces = (t) => String(t ?? '').split(/\n|(?=☞)|(?=※)|(?<!\d)-\s+|(?=[①-⑳])/).map((s) => s.trim()).filter(Boolean);
function textDiff(a, b) {
  const pa = pieces(a), pb = pieces(b);
  const sa = new Set(pa.map(norm)), sb = new Set(pb.map(norm));
  return { removed: pa.filter((s) => !sb.has(norm(s))), added: pb.filter((s) => !sa.has(norm(s))) };
}

function diff(old, cur) {
  const out = [];
  for (const [field, label, get, part] of FIELDS) {
    if (!known(old, part) || !known(cur, part)) continue; // 확인한 적 없는 항목은 '바뀜'으로 보지 않는다
    const before = get(old) || null, after = get(cur) || null;
    if (norm(before) === norm(after)) continue;
    const c = { field, label, before, after };
    if (field === 'applyEnd') c.kind = before && after ? (after > before ? '연장' : '단축') : after ? '마감일 생김' : '마감일 없어짐';
    if (field === 'summary' || field === 'howToApply') Object.assign(c, textDiff(before, after));
    out.push(c);
  }
  // 날짜가 바뀌었으면 같은 내용의 신청기간 원문은 따로 적지 않는다
  return out.some((c) => c.field === 'applyStart' || c.field === 'applyEnd') ? out.filter((c) => c.field !== 'applyText') : out;
}

// 바뀐 내용의 지문: 같은 항목이 같은 값으로 바뀌었는지 (전체 내용이 아니라 바뀐 항목만 본다)
const diffHash = (diffs) => sha(JSON.stringify(diffs.map((d) => [d.field, norm(d.after)])));

// ───────── 다른 번호로 올라온 수정·재공고 후보 (합치거나 덮어쓰지 않는다)
const REL_WORDS = [['수정공고', /수정\s*공고|\[수정\]/], ['변경공고', /변경\s*공고|\[변경\]/], ['정정공고', /정정\s*공고|\[정정\]/], ['연장공고', /연장\s*공고|(?:기간|접수|모집|신청)\s*연장|\[연장\]/], ['추가모집', /추가\s*(?:모집|공고)/], ['재공고', /재\s*공고|재\s*모집/]];
const coreWords = (t) => {
  let s = String(t ?? '');
  for (const [, re] of REL_WORDS) s = s.replace(new RegExp(re.source, 'g'), ' ');
  return new Set((s.replace(/20\d\d\s*년?(?:도)?/g, ' ').match(/[가-힣A-Za-z0-9]+/g) ?? []).filter((w) => !/^(공고|모집|참여기업|안내|및|제)$/.test(w)));
};
const yearOf = (t) => String(t ?? '').match(/20\d\d/)?.[0] ?? null;
function findRelated(e, entries) {
  const kinds = REL_WORDS.filter(([, re]) => re.test(e.notice.title ?? '')).map(([k]) => k);
  if (!kinds.length) return null;
  const mine = coreWords(e.notice.title), text = `${e.notice.summary ?? ''} ${e.notice.howToApply ?? ''} ${e.notice.url ?? ''} ${e.notice.applyUrl ?? ''}`;
  const found = [];
  for (const o of Object.values(entries)) {
    if (o === e || o.source !== e.source) continue;
    const linked = new RegExp(`${String(o.id).replace(/[^\w]/g, '\\$&')}(?!\\d)`).test(text); // 원문에 상대 공고번호가 적혀 있음
    const other = coreWords(o.notice.title), both = [...mine].filter((w) => other.has(w)).length;
    const score = mine.size + other.size ? (2 * both) / (mine.size + other.size) : 0;
    const ya = yearOf(e.notice.title), yb = yearOf(o.notice.title);
    const sameOrg = !!e.notice.agency && norm(e.notice.agency) === norm(o.notice.agency) && norm(e.notice.operator) === norm(o.notice.operator);
    if (!linked && !(sameOrg && score >= 0.8 && both >= 2 && !(ya && yb && ya !== yb))) continue;
    found.push({ key: o.key, relation: linked ? '원문에 공고번호가 적혀 있음' : '비슷한 공고(후보)', confirmed: false,
      evidence: [linked && '원문에 상대 공고번호 있음', sameOrg && '소관·수행기관 같음', `공고명 낱말 ${Math.round(score * 100)}% 같음`, ya && ya === yb && `사업연도 ${ya} 같음`].filter(Boolean) });
  }
  return { titleWords: kinds, separateChance: kinds.some((k) => k === '추가모집' || k === '재공고'), candidates: found };
}

// ───────── 장부 만들기·고치기
const EMPTY = () => ({
  _설명: '공고 장부. 확인한 모든 공고의 최신 내용과 버전(마감·사라진 공고도 남김). 화면은 이 파일을 읽지 않음. 사용자 정보 없음.',
  format: 1, startedAt: null, collect: { lastRunAt: null, lastCompleteAt: null, incompleteStreak: 0 }, problems: [], entries: {},
});
const bare = ({ ai, key, version, carried, unconfirmed, ...n }) => { const { views, ...rest } = n; return rest; };

function newEntry(n, extra, unknown, scope, at, basis) {
  const e = { key: keyOf(n), source: n.source ?? SOURCE, id: n.id, scope, version: 1,
    firstSeenAt: at, firstSeenBasis: basis, lastSeenAt: at, sourceUpdatedAt: extra?.sourceUpdatedAt ?? null,
    lastRun: '기존', closed: null, missing: null, gaps: [], notice: bare(n), extra: { attachments: extra?.attachments ?? null, bracketText: extra?.bracketText ?? null }, unknown, versions: [] };
  e.versions = [{ version: 1, hash: contentHash(e), detectedAt: at, sourceUpdatedAt: e.sourceUpdatedAt, changeId: null, fields: [] }];
  return e;
}

/**
 * 이번에 받은 공고를 장부와 비교한다.
 * got: [{ notice, extra, scope }], unknown: 이번 응답 전체에 없던 항목, unreadable: 번호는 있지만 제목이 빠진 공고번호
 * complete: 전체를 다 받았는지, fetched: 분야별 받은 건수(장부에 남김), prev: 직전 notices.json(실제 자료일 때만), ledger: 직전 장부(없으면 null)
 */
export function track({ got, unknown = [], unreadable = [], complete, fetched = null, scopes, prev, ledger, now, today, note = [] }) {
  const L = ledger ? structuredClone(ledger) : EMPTY();
  const first = !ledger;
  const E = L.entries;
  L.startedAt ??= now;
  const say = [...note];
  const prevItems = new Map((prev?.items ?? []).filter((n) => n?.id && n?.title).map((n) => [keyOf(n), n]));
  // 처음 적용(또는 장부에 없는 저장본 공고): 저장해 둔 내용을 '버전 1'로 삼는다 → 전체가 수정공고로 잡히지 않는다
  for (const [k, n] of prevItems) {
    if (E[k]) continue;
    const un = ['attachments', 'bracketText', ...(n.applyUrl ? [] : ['applyUrl'])];
    E[k] = newEntry(n, null, un, prev.fields?.length === 1 ? prev.fields[0] : null, prev.updatedAt ?? now, '저장본에서 확인(실제 최초 수집은 더 이를 수 있음)');
  }

  delete L.collect.changeStreak; delete L.collect.dropStreak; // 이전 형식: 공고를 가리지 않고 횟수만 셌음 → 공고별로 처음부터 다시 센다
  const before = new Map(Object.values(E).map((e) => [e.key, fullHash(e)])); // 직전까지 확정된 내용

  const isClosed = (n) => (n.applyEnd ? n.applyEnd < today : null); // 마감일이 없으면 판단하지 않는다
  const seen = new Set(), changed = [], fresh = [], back = [];
  const cur = new Map();
  for (const g of got) {
    const k = keyOf(g.notice), old = E[k];
    const e = { notice: bare(g.notice), extra: g.extra, unknown: [...unknown] };
    const show = { ...g.notice };
    if (old) for (const u of unknown) { // 응답에서 항목이 통째로 빠졌으면 알고 있던 값을 지킨다
      for (const f of u === 'period' ? PERIOD_KEYS : [u]) if (f in e.notice && old.notice[f] !== undefined) { e.notice[f] = old.notice[f]; show[f] = old.notice[f]; }
    }
    seen.add(k); cur.set(k, { g, e, show, diffs: old ? diff(old, e) : null });
    if (!old) fresh.push(k); else if (cur.get(k).diffs.length) changed.push(k);
  }

  // 받은 자료가 이상한지 본다
  const compared = [...cur.values()].filter((c) => c.diffs).length;
  const massChange = changed.length >= MASS_MIN && changed.length / compared > MASS_RATE;
  // 공고마다 '같은 내용으로 바뀐 것'이 몇 번 이어졌는지 센다. 새 내용은 임시(pending)로만 두고 확정된 내용·버전은 건드리지 않는다.
  // 한번 보류된 공고는 대량 변경이 끝나도 3번 확인되거나 원래 내용으로 돌아올 때까지 보류한다
  const holdChange = new Set();
  for (const k of cur.keys()) {
    const e = E[k], c = cur.get(k);
    if (!e) continue;
    if (!c.diffs.length) { delete e.pending; continue; }
    if (!massChange && !e.pending) continue;
    const hash = diffHash(c.diffs), again = e.pending?.hash === hash;
    e.pending = { hash, fields: c.diffs.map((d) => d.field), count: again ? e.pending.count + 1 : 1, firstAt: again ? e.pending.firstAt : now, lastAt: now, notice: c.e.notice };
    if (e.pending.count < CONFIRM_RUNS) holdChange.add(k); else delete e.pending;
  }
  if (massChange) say.push(`한 번에 ${changed.length}/${compared}건이 바뀜(형식 변경 의심) → 보류 ${holdChange.size}건 · 같은 내용이 ${CONFIRM_RUNS}번 확인되어 기록 ${changed.length - holdChange.size}건`);
  const openNow = (e) => isClosed(e.notice) !== true || (!!e.pending && isClosed(e.pending.notice) !== true); // 연장을 확인 중인 공고도 열린 것으로 본다

  const unread = new Set(unreadable.map((id) => `${SOURCE}:${id}`));
  const inScope = (e) => e.scope === null || scopes.includes(e.scope);
  const wasOpen = Object.values(E).filter((e) => !e.missing && inScope(e) && openNow(e));
  const gone = wasOpen.filter((e) => !seen.has(e.key) && !unread.has(e.key));
  const massGone = gone.length >= MASS_MIN && gone.length / wasOpen.length > MASS_RATE;
  // 공고마다 연속으로 안 보인 횟수를 센다. 끝까지 받지 못한 실행은 세지도, 지우지도 않는다. 다시 보이면 지운다
  const holdDrop = new Set();
  for (const k of [...seen, ...unread]) if (E[k]) delete E[k].absent;
  if (complete) for (const e of gone) {
    if (!massGone && !e.absent) continue;
    e.absent = { count: (e.absent?.count ?? 0) + 1, firstAt: e.absent?.firstAt ?? now, lastAt: now };
    if (e.absent.count < CONFIRM_RUNS) holdDrop.add(e.key);
  }
  if (!complete) say.push(`목록을 끝까지 받지 못함 → 안 보이는 공고 ${gone.length}건은 사라진 것으로 보지 않고 유지`);
  else if (massGone) say.push(`마감이 아닌데 ${gone.length}/${wasOpen.length}건이 안 보임 → 유지하고 다시 확인 ${holdDrop.size}건 · ${CONFIRM_RUNS}번 연속 확인되어 사라진 것으로 기록 ${gone.length - holdDrop.size}건`);

  // 받은 공고 반영
  const changes = [], held = new Set();
  for (const [k, c] of cur) {
    const { notice, extra, scope } = c.g;
    let e = E[k];
    if (!e) {
      // 처음 적용할 때 이미 마감된 공고는 예전에도 있던 것(저장본은 마감 공고를 뺐음) → 신규로 세지 않는다
      const old = first && prevItems.size > 0 && isClosed(c.e.notice) === true;
      e = E[k] = newEntry(c.e.notice, extra, c.e.unknown, scope, now, old ? '장부를 만들 때 이미 마감' : '수집에서 처음 확인');
      e.lastRun = old ? '기존' : '신규';
      continue;
    }
    if (e.missing) { e.gaps.push({ from: e.missing.since, to: now }); e.missing = null; back.push(k); }
    e.lastSeenAt = now; e.scope = scope;
    if (c.diffs.length && holdChange.has(k)) { held.add(k); e.lastRun = '변경 확인 중'; continue; }
    // 처음 확인된 항목(첨부 이름 등)은 바뀐 것이 아니라 채워 넣는 것
    const before = e.notice;
    e.notice = c.e.notice;
    const un = (e.unknown ?? []).filter((u) => c.e.unknown.includes(u));
    for (const f of ['attachments', 'bracketText']) if (!c.e.unknown.includes(f)) e.extra[f] = extra[f];
    e.unknown = un;
    e.sourceUpdatedAt = extra.sourceUpdatedAt ?? e.sourceUpdatedAt;
    const hash = contentHash(e);
    if (!c.diffs.length) { e.lastRun = '기존'; e.versions.at(-1).hash = hash; continue; }
    e.version += 1; e.lastRun = '수정';
    const id = `${k}#v${e.version}-${hash.slice(0, 8)}`;
    const same = e.versions.find((v) => v.hash === hash);
    changes.push({ id, key: k, source: e.source, noticeId: e.id, title: e.notice.title, fromVersion: e.version - 1, toVersion: e.version,
      detectedAt: now, sourceUpdatedAt: extra.sourceUpdatedAt ?? null, ...(same ? { sameAsVersion: same.version } : {}),
      ...(isClosed(before) === true && isClosed(e.notice) !== true ? { reopened: true } : {}), items: c.diffs });
    e.versions.push({ version: e.version, hash, detectedAt: now, sourceUpdatedAt: extra.sourceUpdatedAt ?? null, changeId: id, fields: c.diffs.map((d) => d.field) });
  }

  // 안 보이는 공고: 삭제·마감으로 확정하지 않고 상황만 적는다. 기록은 지우지 않는다
  const carried = [];
  for (const e of Object.values(E)) {
    e.closed = isClosed(e.notice);
    if (seen.has(e.key)) continue;
    if (!inScope(e)) { e.lastRun = '수집 분야 밖'; continue; }
    if (unread.has(e.key) || !complete || holdDrop.has(e.key)) {
      e.lastRun = '이번에 확인 못 함';
      if (!e.missing && openNow(e)) carried.push(e);
      continue;
    }
    e.lastRun = '안 보임';
    if (e.pending) e.pending = { ...e.pending, count: 0 }; // 연속 확인이 끊김
    e.missing ??= { since: e.absent?.firstAt ?? now, lastSeenAt: e.lastSeenAt, runs: 0, guess: null };
    e.missing.runs += e.absent ? e.absent.count + (e.absent.lastAt === now ? 0 : 1) : 1;
    delete e.absent;
    e.missing.guess = e.closed ? '마감일이 지난 뒤 안 보임' : '이유 확인 안 됨(기관 삭제·이동 가능성)';
  }

  for (const e of Object.values(E)) {
    const r = findRelated(e, E);
    if (r) e.related = r; else delete e.related;
  }

  if (fetched) L.collect.fetched = fetched;
  Object.assign(L.collect, { lastRunAt: now, incompleteStreak: complete ? 0 : (L.collect.incompleteStreak ?? 0) + 1 });
  if (complete) L.collect.lastCompleteAt = now;
  for (const text of say) { // 같은 문제가 이어지면 줄을 늘리지 않고 횟수만 센다
    const last = L.problems.find((p) => p.text === text);
    if (last) { last.lastAt = now; last.count += 1; } else L.problems.push({ firstAt: now, lastAt: now, count: 1, text });
  }

  // 화면용 목록: 받은 순서 그대로. 보류한 공고는 이전 내용, 확인 못 한 공고는 뒤에 붙인다
  // (이전 내용으로는 마감인데 새 내용은 아니면 새 내용을 보여 준다 → 연장된 공고가 화면에서 빠지지 않게)
  // 이때 보이는 내용은 아직 확정된 버전이 아니므로 버전을 비우고 unconfirmed로 표시한다(AI 결과도 붙이지 않는다)
  const withMark = (n, e) => ({ ...n, key: e.key, version: e.version });
  const asPending = (n, e) => ({ ...n, key: e.key, version: null, unconfirmed: true });
  const showNew = (e) => !!e.pending && isClosed(e.notice) === true && isClosed(e.pending.notice) !== true;
  const items = got.map(({ notice }) => {
    const k = keyOf(notice);
    if (held.has(k) && showNew(E[k])) return asPending(cur.get(k).show, E[k]);
    return withMark(held.has(k) ? { ...E[k].notice, views: notice.views } : cur.get(k).show, E[k]);
  });
  for (const e of carried) {
    const views = prevItems.get(e.key)?.views ?? null;
    items.push({ ...(showNew(e) ? asPending({ ...e.pending.notice, views }, e) : withMark({ ...e.notice, views }, e)), carried: true });
  }

  const noAi = new Set([...held, ...carried.map((e) => e.key)]); // 확정되지 않은 공고는 이번에 AI로 분석하지 않는다
  // 화면에 보이는 내용의 지문(확정되지 않은 내용은 null → 어떤 AI 결과와도 같지 않음)
  const full = new Map(items.map((n) => [n.key, n.unconfirmed ? null : fullHash(E[n.key])]));
  return { ledger: L, changes, items, first, noAi, full, before, stats: { fresh: Object.values(E).filter((e) => e.lastRun === '신규').length, changed: changes.length, held: held.size, back: back.length, missing: Object.values(E).filter((e) => e.lastRun === '안 보임').length, carried: carried.length, closed: Object.values(E).filter((e) => e.closed).length }, say };
}

// 이력 파일에 더하기. 같은 식별값은 두 번 넣지 않는다
export function addChanges(file, changes, month) {
  const f = file ?? { _설명: '공고 변경 이력(감지한 달별). 변경 전·후 값. 사용자 정보 없음.', format: 1, month, changes: [] };
  const have = new Set(f.changes.map((c) => c.id));
  return { ...f, changes: [...f.changes, ...changes.filter((c) => !have.has(c.id))] };
}
