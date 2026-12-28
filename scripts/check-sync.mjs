// 계정 저장 규칙 시험: 지어낸 자료로 올릴 것·빼는 것·충돌·삭제를 확인한다. 서버에 접속하지 않는다.
// 실행: node scripts/check-sync.mjs            (npm 설치 없음, 인터넷 사용 없음)
//       node scripts/check-sync.mjs --release  (main에 합치는 날: 동의 판의 날짜가 오늘인지도 본다)
import { readFileSync } from 'node:fs';
import { collect, plan, waiting, putBody, dropKey, hashBody, rawHash, cleanApp, bringLocal, countLocal, okBody, hitOf } from '../sync-rules.js';
import { judge, noticeOnly } from '../judge.js';
import { MEMBER } from '../account-config.js';

let ok = 0, bad = 0;
const t = (name, pass) => { if (pass) ok++; else { bad++; console.error(`문제 있음: ${name}`); } };
const copy = (v) => JSON.parse(JSON.stringify(v)), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const N = 'bizinfo:PBLN_1', at = '2026-12-24T01:00:00.000Z', late = '2026-12-24T09:00:00.000Z';
const info = (x = {}) => ({ id: 'my', name: '(가상) 시험', sido: '경기', sigungu: '안산', foundedYear: 2024, stage: '초기', industry: '소프트웨어', keywords: ['앱'], revenue: 2, employees: 5, ceoAge: 35, disabledOwned: true, restart: false, virtual: true, ...x });
const app = (id, x = {}) => ({ id, mode: '기업', profileId: 'p:1', noticeKey: N, notice: { title: '장애인기업 우대 공고' }, title: '지원서', status: '작성 중', form: { kind: 'basic' }, items: [{ id: 'i1', key: 'biz:traits', title: '기업 특성', text: '벤처기업' }], rev: 'r1', updatedAt: at, ...x });
const doc = (x = {}) => ({ version: 2, profiles: [{ id: 'p:1', mode: '기업', order: 1, info: info() }], active: { type: 'profile', id: 'p:1' }, scraps: [], checks: [], apps: [], ...x });
const why = (a, d = {}) => collect(doc({ apps: [a], ...d })).held.get(`app:${a.id}`)?.why ?? 'up';

// ① 올리는 것과 빼는 것
{
  const d = doc({ apps: [app('a')], scraps: [{ noticeKey: N, saves: [{ mode: '기업', profileId: 'p:1', savedAt: at }, { mode: '기업', profileId: null, demoId: 'A', savedAt: at }] }], checks: [{ noticeKey: N, text: '점검표글', done: true }], alerts: { items: [{ title: '알림글' }] }, reviews: [{ id: 'v', mode: '기업', title: '심사글', items: [] }] }), before = JSON.stringify(d), c = collect(d), sent = JSON.stringify([...c.up.values()]);
  t('기업 프로필·스크랩·지원서를 올림', eq([...c.up.keys()], ['profile:p:1', 'app:a', `scrap:${N}|p:1`]));
  t('작성 상태가 들어 있음', sent.includes('"status":"작성 중"'));
  t('장애인 기업 여부를 보내지 않음', !sent.includes('disabledOwned'));
  t('점검표·알림·모의 심사를 보내지 않음', !/점검표글|알림글|심사글/.test(sent));
  t('가상 회사의 스크랩을 보내지 않음', !sent.includes('demoId') && c.held.get(`scrap:${N}|demo:A`)?.why === 'sample');
  t('원래 저장본을 바꾸지 않음', JSON.stringify(d) === before);
}
t('샘플 프로필과 그 지원서', (() => { const c = collect(doc({ profiles: [{ id: 'p:1', mode: '기업', sample: true, info: info() }], apps: [app('a')] })); return !c.up.size && c.held.size === 2; })());
t('옛 방식의 샘플 표시', !collect(doc({ sample: true })).up.size);
t('가상 회사 지원서', why(app('a', { profileId: null, demoId: 'A' })) === 'sample');
t('출처를 모르는 공고', why(app('a', { noticeKey: 'unknown:x' })) === 'sample');
t('청년 프로필·지원서·스크랩', (() => { const c = collect({ ...doc(), profiles: [{ id: 'y', mode: '청년', info: { age: 25, income: 'i1' } }], apps: [app('a', { mode: '청년', noticeKey: 'youth-sample:1' })], scraps: [{ noticeKey: 'youth:1', saves: [{ mode: '청년', profileId: 'y' }] }] }); return !c.up.size && [...c.held.values()].every((h) => h.why === 'youth') && c.held.size === 3; })());

// ② 민감한 줄: 본문·초안·답변·예전 양식까지. 공고의 글은 걸리지 않음
const text = (s) => [{ id: 'i1', title: '항목', text: s }];
for (const s of ['벤처기업\n장애인 기업', '우리는 장애인기업입니다', '개인 소득 구간: 연 1,200만원 이하', '소득: 200만원', '기준 중위소득 구간: 100% 이하', '가구원 수(본인 포함): 3명', '주거 형태: 월세', '무주택 여부: 예']) t(`민감한 줄: ${s}`, why(app('a', { items: text(s) })) === 'sens');
t('주민등록번호', why(app('a', { items: text('900101-1234567') })) === 'rrn');
for (const s of ['소득 증대 효과가 큽니다', '장애 유형을 나누어 서버 장애를 줄입니다', '매출: 2억 원', '주거 환경 개선 사업']) t(`보통 글은 올림: ${s}`, why(app('a', { items: text(s) })) === 'up');
t('AI 초안 속', why(app('a', { items: [{ id: 'i1', title: '항목', text: '', draft: { parts: [{ id: 'd', text: '장애인 기업으로서' }] } }] })) === 'sens');
t('질문의 답 속', why(app('a', { assist: { qa: { x: { st: 'answered', q: '질문', text: '장애인 기업' } } } })) === 'sens');
t('바꾸기 전 양식 속', why(app('a', { before: { items: text('장애인 기업') } })) === 'sens');
t('공고·질문의 글은 내 정보가 아님', why(app('a', { items: [{ id: 'i1', title: '장애인 기업 여부', guide: '장애인기업 확인서', text: '해당 없음', draft: { parts: [{ text: 'ㄱ', note: '장애인 기업인지 확인', basis: [{ type: 'notice', quote: '장애인기업 우대' }] }] } }], chg: { x: '장애인기업 추가' } })) === 'up');
t('이유와 위치를 알려 줌', (() => { const h = collect(doc({ apps: [app('a', { items: text('장애인 기업') })] })).held.get('app:a'); return h.where === '항목' && h.line === '장애인 기업'; })());
t('본문에서 지우면 올라가고, 이전 내용의 줄은 빼고 올림', (() => { const x = collect(doc({ apps: [app('a', { items: [{ id: 'i1', title: '항목', text: '벤처', past: [{ id: 'h', why: 'ㄱ', text: '장애인 기업' }, { id: 'h2', why: 'ㄱ', text: '괜찮은 글' }] }] })] })).up.get('app:a'); return x && eq(x.body.items[0].past.map((p) => p.id), ['h2']); })());
t('파일 이름을 빼고 올림', !JSON.stringify(collect(doc({ apps: [app('a', { form: { kind: 'file', files: [{ name: '홍길동_신청서.pdf', hash: 'h', size: 1 }] } })] })).up.get('app:a').body).includes('홍길동'));
t('프로필 상세정보의 민감한 줄을 뺌', !JSON.stringify([...collect(doc({ profiles: [{ id: 'p:1', mode: '기업', info: info({ keywords: ['앱', '장애인기업'] }), detail: { a: { text: '장애인 기업' }, b: { text: '좋은 글' } } }] })).up.values()]).includes('장애인'));
t('너무 큰 지원서', why(app('a', { items: text('가'.repeat(700000)) })) === 'big');

// ③ 받아 넣기: 이 기기에만 있는 것은 지킴
{
  const phone = { ...doc(), profiles: [], apps: [] }, pc = collect(doc({ apps: [app('a')] })).up;
  for (const [k, x] of pc) putBody(phone, k, x.body);
  t('새 기기에서는 장애인 기업 여부가 모름(null)', phone.profiles[0].info.disabledOwned === null);
  t('받은 뒤 같은 내용으로 봄(되풀이해 보내지 않음)', [...collect(phone).up].every(([k, x]) => x.hash === pc.get(k).hash));
  const keep = doc({ apps: [app('a', { form: { kind: 'file', files: [{ name: '내파일.pdf', hash: 'h' }] } })] }), up = collect(keep).up;
  putBody(keep, 'profile:p:1', { ...copy(up.get('profile:p:1').body), info: { ...up.get('profile:p:1').body.info, employees: 9 } }); putBody(keep, 'app:a', copy(up.get('app:a').body));
  t('원래 기기의 여부를 지킴', keep.profiles[0].info.disabledOwned === true && keep.profiles[0].info.employees === 9);
  t('원래 기기의 파일 이름을 지킴', keep.apps[0].form.files[0].name === '내파일.pdf');
  t('모양이 틀린 자료를 받지 않음', !okBody('app:a', { id: 'b' }) && !okBody('profile:p', { id: 'p', mode: '청년', info: {} }) && okBody('app:a', up.get('app:a').body));
}
// 여성 대표 여부(예·아니오·미입력): 이 기기에만 두고, 다시 맞춰도 원래 기기의 값이 남는다
for (const [name, v] of [['예', true], ['아니오', false], ['미입력', undefined]]) {
  const mk = (x = {}) => doc({ profiles: [{ id: 'p:1', mode: '기업', order: 1, info: info({ ...(v === undefined ? {} : { ceoWoman: v }), ...x }) }] }), K1 = 'profile:p:1', pc = mk(), sent = collect(pc).up.get(K1);
  t(`여성 대표 ${name}: 올리는 자료에 없음`, !JSON.stringify([...collect(pc).up.values()]).includes('ceoWoman'));
  t(`여성 대표 ${name}: 값을 바꿔도 올릴 것이 생기지 않음`, sent.hash === collect(doc()).up.get(K1).hash);
  const phone = { ...doc(), profiles: [] }; putBody(phone, K1, sent.body);
  t(`여성 대표 ${name}: 다른 기기에서는 미입력`, !('ceoWoman' in phone.profiles[0].info));
  phone.profiles[0].info.employees = 9; const back = collect(phone).up.get(K1);
  const p = plan({ ...collect(pc), base: { [K1]: { ver: 1, hash: sent.hash } }, rows: { [K1]: { ver: 2, at, body: back.body } } });
  for (let i = 0; i < 2; i++) for (const x of p.pull) putBody(pc, x.key, x.body);
  t(`여성 대표 ${name}: 다른 기기가 고친 것을 받아도 원래 값이 남음`, p.pull.length === 1 && pc.profiles[0].info.employees === 9 && pc.profiles[0].info.ceoWoman === v);
  putBody(pc, K1, { ...copy(back.body), info: { ...back.body.info, ceoWoman: v !== true } });
  t(`여성 대표 ${name}: 서버에서 온 값은 쓰지 않음`, pc.profiles[0].info.ceoWoman === v);
  const member = { ...doc(), profiles: [] }; putBody(member, K1, sent.body); bringLocal(member, mk()); bringLocal(member, mk());
  t(`여성 대표 ${name}: 로그인 전 자료를 옮겨도 이 기기에서는 이어짐`, member.profiles[0].info.ceoWoman === v);
  t(`여성 대표 ${name}: 이 기기에만 남는 것의 건수`, (countLocal(mk()).ceoWoman ?? 0) === (v === undefined ? 0 : 1));
}
// 판정: 여부를 모르면 '확인 필요'
{
  const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8'));
  const run = (v) => judge({ id: 't', title: '2027년 지원사업 모집', target: '중소기업', summary: '모집합니다. ☞ 장애인기업 ☞ 비용 지원', region: { scope: '전국', basis: '시험' }, applyEnd: '2027-01-31', scheduleState: '마감일' }, { ...info(), companySize: '소기업', ...Object.fromEntries(['microBusiness', 'certWoman', 'certSocial', 'certPreSocial', 'certVenture'].map((k) => [k, { status: 'no' }])), disabledOwned: v }, rules, { today: '2026-12-22' }).status;
  t('장애인 기업 공고: 예 → 적합 후보, 아니오 → 부적합, 모름 → 확인 필요', eq([true, false, null].map(run), ['적합 후보', '부적합', '확인 필요']));
}

// ④ 두 기기
const K = 'app:a', d0 = doc({ apps: [app('a')] }), h0 = collect(d0).up.get(K).hash, p0 = collect(d0).up.get('profile:p:1').hash;
const edit = (s, rev = 'r2') => doc({ apps: [app('a', { rev, items: text(s) })] }), bodyOf = (d) => collect(d).up.get(K).body;
const B = { 'profile:p:1': { ver: 1, hash: p0 }, [K]: { ver: 1, hash: h0 } }, R = (x) => ({ 'profile:p:1': { ver: 1, at }, [K]: { ver: 1, at, ...x } });
const go = (d, base, rows) => plan({ ...collect(d), base, rows });
t('처음이면 모두 새로 저장', (() => { const p = go(d0, {}, {}); return p.push.length === 2 && p.push.every((x) => x.ver === null); })());
t('그대로면 할 일 없음', (() => { const p = go(d0, B, R({})); return !p.push.length && !p.pull.length && !Object.keys(p.clash).length; })());
t('내가 고치면 아는 번호로 저장', (() => { const p = go(edit('새 글'), B, R({})); return p.push.length === 1 && p.push[0].ver === 1; })());
t('다른 기기가 고치면 내용을 받아 옴', eq(go(d0, B, R({ ver: 2 })).need, [K]) && go(d0, B, R({ ver: 2, body: bodyOf(edit('저쪽')) })).pull[0]?.ver === 2);
t('둘 다 고치면 저장하지 않고 고르게 함', (() => { const p = go(edit('이쪽'), B, R({ ver: 2, body: bodyOf(edit('저쪽')) })); return !p.push.length && !p.pull.length && p.clash[K]?.ver === 2; })());
t('둘 다 같게 고치면 묻지 않음', (() => { const p = go(edit('같은 글', 'r8'), B, R({ ver: 2, body: bodyOf(edit('같은 글', 'r9')) })); return !p.push.length && !Object.keys(p.clash).length && p.base[K].ver === 2; })());
t('다른 기기에서 지우면 여기서도 지움', (() => { const p = go(d0, B, R({ ver: 2, deleted: true })); return p.pull[0].body === null && !p.push.length; })());
t('지운 것이 옛 기기에서 되살아나지 않음(여러 번 맞춰도)', (() => { const d = copy(d0); let base = copy(B); for (let i = 0; i < 3; i++) { const p = go(d, base, R({ ver: 2, deleted: true })); if (p.push.length) return false; for (const x of p.pull) { dropKey(d, x.key); base[x.key] = { ver: x.ver, gone: true }; } Object.assign(base, p.base); } return !d.apps.length; })());
t('여기서 지우면 아는 번호로 지움', (() => { const p = go(doc(), B, R({})); return p.push.length === 1 && p.push[0].body === null && p.push[0].ver === 1; })());
t('다른 기기에서 지웠는데 여기서 고쳤으면 고르게 함', (() => { const p = go(edit('이쪽'), B, R({ ver: 2, deleted: true })); return !p.push.length && !p.pull.length && p.clash[K]?.body === null; })());
t('여기서 지웠는데 다른 기기가 고쳤으면 고르게 함', (() => { const p = go(doc(), B, R({ ver: 2, body: bodyOf(edit('저쪽')) })); return !p.push.length && !p.pull.length && p.clash[K]?.gone; })());
t('올린 적 없는 같은 번호의 다른 내용은 고르게 함', !!go(edit('이쪽'), { 'profile:p:1': B['profile:p:1'] }, R({ ver: 5, body: bodyOf(d0) })).clash[K]);
t('민감한 줄이 생긴 지원서는 계정의 것도 건드리지 않음', (() => { const p = go(edit('장애인 기업'), B, R({ ver: 2, body: bodyOf(edit('저쪽')) })); return !p.push.length && !p.pull.length && !p.clash[K]; })());
{
  const S = `scrap:${N}|p:1`, sc = (savedAt) => doc({ scraps: [{ noticeKey: N, saves: [{ mode: '기업', profileId: 'p:1', savedAt }] }] }), sb = (d) => collect(d).up.get(S), base = { 'profile:p:1': B['profile:p:1'], [S]: { ver: 1, hash: sb(sc(at)).hash } }, rows = (x) => ({ 'profile:p:1': { ver: 1, at }, [S]: { ver: 2, deleted: true, at: '2026-12-24T05:00:00.000Z', ...x } });
  t('지운 스크랩은 되살아나지 않음', go(sc(at), base, rows()).pull[0]?.body === null && go(sc(at), {}, rows()).pull.some((x) => x.key === S));
  t('지운 뒤 다시 스크랩하면 남음', go(sc(late), base, rows()).push.some((x) => x.key === S && x.ver === 2));
  t('스크랩의 마감 변경 기록은 새 저장으로 보지 않음', (() => { const d = sc(at); d.scraps[0].due = { end: '2027-01-01' }; return sb(d).hash === base[S].hash && !JSON.stringify(sb(d).body).includes('due'); })());
}
t('저장되지 않은 것 세기', waiting(collect(edit('새 글')), B).length === 1 && waiting(collect(doc()), B).length === 1 && !waiting(collect(d0), B).length);
t('서버가 항목 순서를 바꿔 돌려줘도 같은 내용으로 봄', (() => { const b = bodyOf(d0), r = Object.fromEntries(Object.entries(b).reverse()); return hashBody(K, r) === h0; })());

// ⑤ 비회원 자료 옮기기
{
  const g = doc({ profiles: [{ id: 'p:1', mode: '기업', info: info() }, { id: 'y', mode: '청년', info: {} }], checks: [{ noticeKey: N, text: 'ㄱ', done: true }], reviews: [{ id: 'v' }] }), d = { ...doc(), profiles: [], reviews: [] };
  bringLocal(d, g); bringLocal(d, g);
  t('이 기기에만 두는 것을 한 번만 옮김', d.profiles.length === 1 && d.checks.length === 1 && d.reviews.length === 1);
  t('건수', (() => { const n = countLocal(g); return n.youthProfile === 1 && n.checks === 1 && n.disabled === 1; })());
}
t('민감한 줄이 없는 글', hitOf('평범한 글') === null);

// ⑥ 장애인 기업·여성 대표 입력값: 실제 판정 이유로 예전 방식의 지원서를 만들어, 올라가는 자료 어디에도 값이 없는지 본다
{
  const rules = JSON.parse(readFileSync(new URL('../data/rules.json', import.meta.url), 'utf8')), VALS = [['장애인 기업', 'disabledOwned'], ['여성 대표', 'ceoWoman']];
  const SAID = /으로 입력되어|것으로 입력|여부가 입력|여부가 없음|회사 해당|회사는 장애인|disabledOwned|ceoWoman/, CUT = (s) => (s.length > 220 ? `${s.slice(0, 219)}…` : s);
  const LINES = ['장애인 기업 대표자', '여성기업 또는 장애인기업', '장애인기업, 벤처기업', '여성 대표 또는 청년 대표 기업', '여성 대표 기업, 벤처기업'];
  // 예전 버전이 저장한 모양: 이유 문장이 질문·이름표·근거·지운 문장·이전 초안·양식 바꾸기 전 내용에 들어 있다
  const old = (field, v) => {
    const me = info({ disabledOwned: null, employees: 5, certWoman: { status: 'no' }, certVenture: { status: 'no' }, [field]: v });
    const says = LINES.flatMap((s) => judge({ id: 't', title: '2027년 지원사업 모집', target: '중소기업', summary: `모집합니다. ☞ ${s} ☞ 비용 지원`, region: { scope: '전국', basis: '시험' }, applyEnd: '2027-01-31', scheduleState: '마감일' }, me, rules, { today: '2026-12-24' }).reasons.map((x) => x.text).filter((x) => /장애인|여성 대표/.test(x)));
    const qs = says.map((x) => `앱이 확인하지 못한 조건이 있습니다. "${CUT(x)}" 여기에 해당하나요?`), ids = says.map((x, i) => `cond:${x.length}-${i}`);
    const basis = (i) => [{ ref: `qa:${ids[i]}`, type: 'answer', label: qs[i], quote: `내 답 ${i}` }], part = (i) => ({ id: `d${i}`, kind: 'ai', text: '초안 글', note: qs[i], basis: basis(i) });
    const item = { id: 'i1', title: '항목', text: '내가 쓴 글', draft: { id: 'x', parts: [part(0), { id: 'm', kind: 'missing', text: qs[0], basis: [] }], cut: [part(1)], warn: [qs[0]], tips: [qs[1]] }, olds: [{ parts: [part(1)] }], links: [{ id: 'l', text: '반영한 글', kind: 'ai', basis: basis(0) }] };
    const a = app('a', { items: [item], before: { at, form: { kind: 'basic' }, items: [copy(item)] }, assist: { v: 1, qa: Object.fromEntries(ids.map((id, i) => [id, { st: 'answered', q: qs[i], at, text: `내 답 ${i}` }])), use: { [`qa:${ids[0]}`]: false }, more: [{ id: 'm1', q: qs[0], eg: qs[1], from: qs[0] }], dir: { note: '내가 적은 요청' } } });
    return { n: says.length, qs, ids, d: doc({ profiles: [{ id: 'p:1', mode: '기업', order: 1, info: me }], apps: [a] }) };
  };
  for (const [name, field] of VALS) for (const [say, v] of [['예', true], ['아니오', false]]) {
    const o = old(field, v), before = JSON.stringify(o.d), c = collect(o.d), sent = JSON.stringify([...c.up]), b = c.up.get('app:a')?.body;
    t(`${name} ${say}: 시험 자료에 값이 들어 있음`, o.n >= 5 && SAID.test(JSON.stringify(o.d.apps)));
    t(`${name} ${say}: 지원서가 올라가고 값은 어디에도 없음`, !!b && !SAID.test(sent));
    t(`${name} ${say}: 값으로 만든 옛 질문 번호도 없음`, !!b && !o.ids.some((id) => sent.includes(`"${id}"`) || sent.includes(`"qa:${id}"`)));
    t(`${name} ${say}: 내 답·글은 모두 그대로 올라감`, !!b && o.ids.every((_, i) => Object.values(b.assist.qa).some((x) => x.text === `내 답 ${i}`)) && Object.keys(b.assist.qa).length === o.ids.length && b.items[0].text === '내가 쓴 글' && b.assist.dir.note === '내가 적은 요청');
    t(`${name} ${say}: 근거와 고른 자료가 새 질문 번호를 가리킴`, !!b && b.assist.qa[b.items[0].draft.parts[0].basis[0].ref.slice(3)]?.text === '내 답 0' && Object.keys(b.assist.use).every((k) => b.assist.qa[k.slice(3)]));
    t(`${name} ${say}: 이 기기의 지원서와 프로필은 그대로`, JSON.stringify(o.d) === before && o.d.profiles[0].info[field] === v);
    // 예전 버전이 값이 든 채로 이미 올려 둔 지원서: 묻지 않고 값을 뺀 내용으로 바꿔 저장한다
    const K2 = 'app:a', up = c.up.get(K2), dirty = copy(o.d.apps[0]), prof = { 'profile:p:1': { ver: 1, hash: c.up.get('profile:p:1').hash } }, heads = { 'profile:p:1': { ver: 1, at } };
    const p1 = plan({ ...c, base: { ...prof, [K2]: { ver: 3, hash: rawHash(K2, dirty) } }, rows: { ...heads, [K2]: { ver: 3, at } } });
    t(`${name} ${say}: 계정에 있던 옛 내용을 값을 뺀 내용으로 바꿈`, !!up && p1.push.length === 1 && p1.push[0].ver === 3 && !SAID.test(JSON.stringify(p1.push[0].body)) && !Object.keys(p1.clash).length);
    // 다른 기기가 옛 내용을 받음 → 화면에 값이 없고, 다음 차례에 고쳐 저장하며, 가짜 충돌이 없다
    const d2 = { ...doc({ profiles: o.d.profiles }), apps: [] }, p2 = plan({ ...collect(d2), base: prof, rows: { ...heads, [K2]: { ver: 3, at, body: dirty } } });
    for (const x of p2.pull) putBody(d2, x.key, x.body);
    const p3 = plan({ ...collect(d2), base: { ...prof, [K2]: { ver: 3, hash: rawHash(K2, dirty) } }, rows: { ...heads, [K2]: { ver: 3, at } } });
    t(`${name} ${say}: 다른 기기가 옛 내용을 받아도 값이 남지 않고 고쳐 저장함`, p2.pull.length === 1 && !SAID.test(JSON.stringify(d2.apps)) && p3.push.length === 1 && p3.push[0].hash === up?.hash && !Object.keys(p3.clash).length);
    t(`${name} ${say}: 여러 번 정리해도 같음`, !!up && JSON.stringify(cleanApp(up.body)) === JSON.stringify(up.body));
  }
  for (const [name, field] of VALS) t(`${name}: 예와 아니오로 만든 질문의 글이 같음`, (() => { const [a, b] = [true, false].map((v) => new Set(Object.values(collect(old(field, v).d).up.get('app:a').body.assist.qa).map((x) => x.q))); return a.size > 0 && eq([...a].sort(), [...b].sort()); })());
  const long = (x) => CUT(`공고의 신청 조건에 '장애인기업·${'가'.repeat(150)}'이 있습니다. ${x}`);
  t('길어서 잘린 질문도 값을 짐작할 수 없음', new Set(['등록한 기업은 벤처기업 확인서를 보유하지 않은 것으로 입력되어 있습니다. 등록한 기업은 장애인 기업으로 입력되어', '등록한 기업은 장애인 기업이 아닌 것으로 입력되어 있습니다. 등록한 기업은 벤처기업 확인서를 보유하지 않은', '장애인 기업 여부가 입력되지 않았습니다. 등록한 기업은 벤처기업 확인서를 보유하지 않은 것으로'].map((x) => noticeOnly(long(x)))).size === 1);
}
// 공고에 원래 적힌 '장애인 기업' 때문에 지원서가 통째로 남지 않는다. 내가 쓴 줄은 그대로 이 기기에만 둔다
{
  const T = '[경북] 2026년 장애인기업 경영개선지원사업 공고', n = { notice: { title: T, target: '장애인기업', summary: '장애인 기업 지원' } }, L = `2026년 ${'소상공인 '.repeat(9)}장애인기업 경영개선 지원사업 참여기업 모집 공고 안내문입니다`, SAY = '장애인 기업 조건이 있어요. 원문에서 확인하세요.';
  t('공고 제목이 들어간 지원서 제목', why(app('a', { ...n, title: `${T} 지원서 (2)` })) === 'up');
  t('줄여 쓴 긴 공고 제목', L.length > 60 && why(app('a', { notice: { title: L }, title: `${L.slice(0, 59)}… 지원서` })) === 'up');
  t('공고의 조건을 묻는 질문과 그 답', why(app('a', { ...n, assist: { qa: { 'cond:1': { st: 'answered', q: `공고 조건: '장애인기업 확인서 보유' 해당하나요?`, text: '원문을 확인하겠습니다' } } } })) === 'up');
  t('초안 근거의 공고 문장과 조건 문장', why(app('a', { ...n, items: [{ id: 'i1', title: '장애인 기업 여부', text: '', draft: { parts: [{ id: 'd', kind: 'missing', text: SAY, basis: [{ ref: 'notice:target', type: 'notice', label: '지원 대상', quote: '장애인기업' }] }] } }] })) === 'up');
  t('복사한 원본의 제목 때문에 남지 않고, 그 제목은 비움', (() => { const c = collect(doc({ apps: [app('a', { copiedFrom: { id: 'z', title: `${T} 지원서`, at } })] })); return c.up.get('app:a')?.body.copiedFrom.title === ''; })());
  t('내가 제목에 덧붙인 말은 이 기기에만', why(app('a', { ...n, title: `${T} 지원서 (우리는 장애인 기업)` })) === 'sens');
  t('내가 쓴 본문은 이 기기에만', why(app('a', { ...n, items: text('저희는 장애인 기업입니다') })) === 'sens');
}

if (process.argv.includes('--release')) {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const v = String(MEMBER.docVersion);
  t(`동의 판(${v})이 '날짜' 또는 '날짜-번호' 형식임(동의 기록 표가 받는 형식)`, /^\d{4}-\d{2}-\d{2}(-[1-9]\d*)?$/.test(v));
  t(`동의 판의 앞 10자리(${v.slice(0, 10)})가 오늘(${today})임`, v.slice(0, 10) === today);
  t(`제1판(2026-12-24)과 다른 값임(같으면 기존 회원에게 다시 동의받지 못함)`, v !== '2026-12-24');
}
console.log(`계정 저장 규칙 시험: ${ok}/${ok + bad} 통과`);
process.exitCode = bad ? 1 : 0;
