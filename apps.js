// 지원서의 기본 양식과 저장 규칙(화면과 떨어진 계산만). index.html이 쓴다.
// 여기 함수들은 저장 직전의 최신 저장본(d)에 지원서 하나의 변경만 적용한다. 같은 내용을 여러 번 적용해도 결과가 같다.
//
// 사용자 저장본에 더하는 것 (없어도 되는 항목. 예전 저장본·백업에는 없다)
//   apps[] { id(바뀌지 않음), mode, profileId | null, demoId?(가상 회사), profileName(작성을 시작할 때의 이름),
//            noticeKey: '출처:공고번호', notice{ 작성 당시 공고 정보 }, form{ kind, id, v }, title, status, createdAt, updatedAt, rev,
//            items[], copiedFrom?{ id, title, at }, kept?{ profileId, name, at }(프로필을 지울 때 보관), moved?[{ from, name, at }] }
//   items[] { id(바뀌지 않음), key(기본 항목 이름표 | null), group, title, limit(글자 수 | null), text, pf?(프로필 정보를 넣은 적 있음) }
//   rev: 제목·본문·상태가 저장될 때마다 새로 붙는 표. 내가 연 뒤 다른 창에서 저장했는지 견줄 때 쓴다(순서를 뜻하지 않는다)
//   notice.version은 수집기가 확정한 버전이 있을 때만 적는다. 없으면 비워 두고 지어내지 않는다
//
// 다음 단계에서 이어 붙일 자리 (지금은 만들지도 저장하지도 않는다. 모르는 항목은 저장할 때 지우지 않고 그대로 둔다)
//   form.kind: 'basic'(공고드림 기본 양식) | 'user'(직접 붙여넣은 질문) | 'file'(사용자가 불러온 파일. 공식 양식인지는 확인하지 않는다)
//     user·file이면 files[{ name, type, size, hash, pages, at }](원본 내용은 저장하지 않는다), extra[{ k:'docs'|'crit'|'sign'|'office'|'consent'|'guide'|'eg', text, score?, need?, page? }]
//   items[]에 더하는 것: kind('write'|'info'|'table'), min(최소 분량), pages{ n, how, text }, cond(해당자만 등), opt(선택), tb{ head[], rows[], more }(표의 칸·줄 이름),
//     pk(짝이 되는 프로필 칸), near(기준이 달라 저절로 넣지 않는 까닭), from{ page?, at, text }(원문 위치와 글)
//   before { at, why, form, items[] }: 양식을 바꾸기 직전 상태(한 번)
//   items[].text는 사용자가 확정한 글만 담는다. AI 초안·수정 제안·근거·이전 내용은 text에 섞지 않고 items[]에 따로 두고, 사용자가 고른 것만 text로 옮긴다
//   (STEP 10-1) AI 작성 준비는 apps[].assist와 items[]의 draft·past 등에 둔다. 모양과 규칙은 assist.js에 적어 둔다
//   작성 당시 공고(notice, asOf, version)와 지금 공고를 견주면 수정공고에 따른 제안을 만들 수 있다

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const copyOf = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const APP_STATUS = ['작성 중', '작성 완료', '제출 완료'];
export const TITLE_MAX = 200, ITEM_TITLE_MAX = 500, LIMIT_MAX = 100000;

// ── 기본 양식: [이름표, 항목 제목, 도움말]. 공식 신청 양식이 아니라 작성용 기본 틀이다. 이름표는 바꾸지 않는다
export const FORMS = {
  기업: { id: 'biz', v: 1, groups: [
    ['기본정보', [
      ['biz:name', '기업명', '사업자등록증에 적힌 이름을 적습니다.'],
      ['biz:region', '소재지', '본사나 사업장 주소. 공고가 어느 쪽을 보는지 확인하세요.'],
      ['biz:founded', '설립연도', '설립 전이면 예비창업이라고 적습니다.'],
      ['biz:size', '기업 규모', '소기업·중기업 등. 확인서가 있으면 함께 적습니다.'],
      ['biz:industry', '주업종 및 부업종', '사업자등록증의 업태·종목과 맞춰 적습니다.'],
      ['biz:business', '주요 사업 내용', '무엇을 누구에게 파는 회사인지 한두 문장으로 적습니다.'],
      ['biz:revenue', '매출액', '최근 연도와 금액을 함께 적습니다.'],
      ['biz:employees', '직원 수', '기준 날짜를 함께 적으면 좋습니다.'],
      ['biz:traits', '기업 특성 및 인증정보', '보유한 인증과 유효기간만 적습니다.']]],
    ['사업계획', [
      ['biz:project', '사업명', '하려는 일이 한눈에 보이는 짧은 이름을 적습니다.'],
      ['biz:overview', '사업 개요', '무엇을, 누구를 위해, 어떻게 할지 3~5문장으로 요약합니다.'],
      ['biz:background', '추진 배경 및 필요성', '왜 지금 이 사업이 필요한지, 근거와 출처를 함께 적습니다.'],
      ['biz:problem', '해결하고자 하는 문제', '고객이 겪는 불편을 실제 사례로 적습니다.'],
      ['biz:product', '제품 및 서비스 소개', '주요 기능과 지금 어디까지 만들었는지 적습니다.'],
      ['biz:tech', '핵심 기술 및 경쟁력', '직접 가진 기술, 특허, 노하우를 적습니다.'],
      ['biz:diff', '기존 제품·서비스와의 차별성', '비교 대상과 다른 점을 구체적으로 적습니다.'],
      ['biz:market', '목표 고객 및 시장 분석', '주 고객이 누구인지, 시장 규모와 출처를 적습니다.'],
      ['biz:strategy', '사업 추진 전략', '목표를 이루기 위한 순서와 방법을 적습니다.'],
      ['biz:sales', '사업화 및 수익 창출 계획', '어떻게 팔고 돈을 버는지, 가격과 판매 경로를 적습니다.'],
      ['biz:team', '수행 인력 및 보유 역량', '누가 무엇을 맡는지, 관련 경험을 적습니다.'],
      ['biz:schedule', '추진 일정', '월별로 할 일과 결과물을 적습니다.'],
      ['biz:budget', '지원금 활용 계획', '쓸 곳과 금액, 계산 근거를 적습니다. 쓸 수 없는 항목은 공고에서 확인하세요.'],
      ['biz:own', '자부담 계획', '현금·현물 비율을 공고 기준에 맞춰 적습니다.'],
      ['biz:effect', '기대효과', '매출·고용 등 기대하는 변화를 숫자와 근거로 적습니다.'],
      ['biz:growth', '향후 성장 계획', '지원이 끝난 뒤의 계획을 적습니다.'],
      ['biz:extra', '추가 작성 항목', '위 항목에 없는 내용을 적습니다.']]]] },
  청년: { id: 'youth', v: 1, groups: [
    ['나의 이야기', [
      ['youth:intro', '간단한 자기소개', '지원사업과 관련 있는 내용 중심으로 짧게 소개합니다.'],
      ['youth:now', '현재 상황', '학업·취업·생활 상황 중 신청에 필요한 것만 적습니다.'],
      ['youth:motive', '지원 동기', '이 사업을 알게 된 계기와 신청하는 까닭을 적습니다.'],
      ['youth:need', '지원사업이 필요한 이유', '지금 어려운 점과 지원이 어떻게 도움이 되는지 적습니다.'],
      ['youth:exp', '관련 경험 및 활동', '실제로 한 일만 시기와 함께 적습니다.'],
      ['youth:skill', '보유 역량', '할 수 있는 일을 근거가 되는 경험과 함께 적습니다.']]],
    ['활동 계획', [
      ['youth:goal', '참여 목표', '사업이 끝났을 때 이루고 싶은 것을 적습니다.'],
      ['youth:plan', '구체적인 활동 계획', '언제 무엇을 할지 순서대로 적습니다.'],
      ['youth:budget', '지원금 활용 계획', '쓸 곳과 금액을 적습니다. 쓸 수 없는 항목은 공고에서 확인하세요.'],
      ['youth:effect', '기대효과', '참여한 뒤 달라질 점을 적습니다.'],
      ['youth:future', '향후 진로 및 성장 계획', '앞으로의 진로와 이번 사업의 연결을 적습니다.'],
      ['youth:extra', '추가 작성 항목', '위 항목에 없는 내용을 적습니다.']]]] },
};
const BASIC = new Map(Object.values(FORMS).flatMap((f) => f.groups.flatMap(([group, list]) => list.map(([key, title, guide]) => [key, { key, group, title, guide }]))));
export const basicOf = (key) => BASIC.get(key) ?? null;
export const isBasicInfo = (it) => basicOf(it.key)?.group === '기본정보' || ['info', 'num', 'pick'].includes(it.kind); // 기본정보·숫자·고르는 칸: 사실만 적는 자리라 AI가 쓰지 않고, 다른 프로필로 옮기지 않는다
export const newItem = (newId, x = {}) => ({ id: newId('i:'), key: null, group: '추가 항목', title: '', limit: null, text: '', ...x });
export const basicItems = (mode, newId) => FORMS[mode].groups.flatMap(([group, list]) => list.map(([key, title]) => newItem(newId, { key, group, title })));
export const missingBasics = (app) => FORMS[app.mode].groups.flatMap(([, list]) => list.map(([key]) => basicOf(key))).filter((b) => !app.items.some((it) => it.key === b.key));

// ── 글자 수: 눈에 보이는 글자 기준(줄바꿈도 1자). 한글이 자모로 나뉘어 붙여넣어져도 한 글자로 센다
export function countText(text) {
  const s = String(text ?? '').normalize('NFC');
  return { all: [...s].length, bare: [...s.replace(/\s/g, '')].length };
}
export const readLimit = (v) => { const s = String(v ?? '').replace(/[,\s]|자$/g, ''); if (!s) return null; const n = Number(s); return Number.isInteger(n) && n > 0 && n <= LIMIT_MAX ? n : undefined; }; // undefined: 잘못 적음
// 붙여넣은 공고 질문 → 항목. 글자 수 제한은 질문에 '500자 이내'처럼 분명히 적혀 있을 때만 읽는다
export function readQuestions(text, split = true) {
  const list = (split ? String(text ?? '').split(/\r?\n/) : [String(text ?? '').replace(/\s*\r?\n\s*/g, ' ')]).map((x) => x.trim()).filter(Boolean);
  return list.map((title) => { const m = title.match(/(\d[\d,]*)\s*자\s*(?:이내|이하|까지|내)(?!외)/); const b = m ? null : title.match(/(\d[\d,]*)\s*(?:바이트|byte|bytes)\s*(?:이내|이하|까지|내)(?!외)/i), limit = m ?? b ? readLimit((m ?? b)[1]) ?? null : null;
    return { title, limit, ...(limit && b ? { by: 'byte' } : limit && /공백\s*제외/.test(title) ? { by: 'bare' } : {}) }; });
}
const block = (it) => `[${it.title || '제목 없음'}]\n${it.text}`;
export const wholeText = (app, all = false) => [app.title, ...app.items.filter((it) => all || it.text.trim()).map(block)].join('\n\n');

// ── 읽기: 앱이 알아볼 수 있는 지원서만 화면에 쓴다. 나머지는 저장본에 그대로 둔다
const KEY_RE = /^[a-z]+(?:-sample)?:[A-Za-z0-9_-]{1,60}$/;
const okItem = (it) => isObj(it) && typeof it.id === 'string' && !!it.id && typeof it.title === 'string' && typeof it.text === 'string';
export const isApp = (a) => isObj(a) && typeof a.id === 'string' && !!a.id && Object.hasOwn(FORMS, a.mode) && typeof a.noticeKey === 'string' && KEY_RE.test(a.noticeKey)
  && typeof a.title === 'string' && Array.isArray(a.items) && a.items.every(okItem);
export const appsOf = (d) => (Array.isArray(d?.apps) ? d.apps.filter(isApp) : []);
export const findApp = (d, id) => appsOf(d).find((a) => a.id === id) ?? null;
export const statusOf = (a) => (APP_STATUS.includes(a.status) ? a.status : APP_STATUS[0]);
export const ownerOfApp = (a) => a.profileId ?? (a.demoId ? `demo:${a.demoId}` : null); // null: 보관한 지원서
// 백업 파일 검사. 문제가 없으면 null
export function checkApps(d) {
  if (d.apps === undefined) return null;
  if (!Array.isArray(d.apps) || !d.apps.every(isApp)) return '지원서(apps)의 형식이 틀렸습니다.';
  if (new Set(d.apps.map((a) => a.id)).size !== d.apps.length) return '지원서의 고유번호가 겹칩니다.';
  if (d.apps.some((a) => new Set(a.items.map((it) => it.id)).size !== a.items.length)) return '지원서 항목의 고유번호가 겹칩니다.';
  return null;
}

// ── 고치기
function room(d) { // 지원서를 담을 자리. 모양이 다른 값이 있으면 지우지 않고 따로 둔다
  if (!Array.isArray(d.apps)) { if (d.apps != null) d.unknown = { ...d.unknown, apps: d.apps }; d.apps = []; }
  return d.apps;
}
export function newApp({ newId, mode, owner, profileName, noticeKey, notice, title, items, now, copiedFrom, assist, form }) {
  const demo = owner?.startsWith('demo:');
  return copyOf({ id: newId('a:'), mode, profileId: demo ? null : owner, ...(demo ? { demoId: owner.slice(5) } : {}), profileName, noticeKey, notice,
    form: form ?? { kind: 'basic', id: FORMS[mode].id, v: FORMS[mode].v }, title, status: APP_STATUS[0], createdAt: now, updatedAt: now, rev: newId('r:'), items: items ?? basicItems(mode, newId), copiedFrom, assist });
}
export const addApp = (d, app) => { const list = room(d); if (!list.some((a) => a?.id === app.id)) list.push(copyOf(app)); };
// 본문 저장: 내가 연 뒤(base) 아무도 고치지 않았을 때만 쓴다. 다른 창에서 고쳤으면 아무것도 하지 않는다
// base는 여러 개일 수 있다: 두 창이 겹쳐 저장해 내 앞선 저장이 되살아난 경우에도 이어서 쓰도록 내가 남긴 표를 함께 넘긴다
export function putApp(d, id, base, rev, body, now) {
  const a = findApp(d, id);
  if (!a || ![base].flat().includes(a.rev)) return;
  const was = new Map(a.items.map((it) => [it.id, it]));
  const { items, title, status, assist, form, before } = copyOf(body);
  Object.assign(a, { title: title ?? a.title, status: status ?? statusOf(a), updatedAt: now, rev });
  if (assist) a.assist = assist;
  if (form) a.form = form;
  if (before) a.before = before; // 양식을 바꾸기 직전의 항목(한 번)
  if (items) a.items = items.map((it) => ({ ...was.get(it.id), ...it }));
}
// 다른 지원서로 복사할 항목: 고른 항목만 내용을 옮기고, 나머지는 제목과 글자 수 제한만 남긴다. AI 초안·이전 내용·추가 정보는 옮기지 않는다
export const FORM_KEYS = ['q', 'guide', 'by', 'need', 'crit', 'src', 'kind', 'min', 'pages', 'cond', 'opt', 'tb', 'pk', 'near', 'from'];
const formOf = (it) => Object.fromEntries(FORM_KEYS.filter((k) => it[k] != null).map((k) => [k, it[k]])); // 공식 항목의 조건
export const copyItems = (app, picked, newId) => app.items.map((it) => newItem(newId, { key: it.key ?? null, group: it.group, title: it.title, limit: it.limit ?? null, ...formOf(it), text: picked.has(it.id) ? it.text : '', ...(it.pf && picked.has(it.id) ? { pf: true } : {}) }));
// 프로필을 지울 때. how: 'move'(to로 옮김) | 'drop'(사용자가 건수를 보고 확인한 seen만 삭제) | 그 밖(보관)
export function leaveProfile(d, pid, how, { to, toName, name, seen, now }) {
  if (!Array.isArray(d.apps)) return;
  if (how === 'drop') d.apps = d.apps.filter((a) => !(a?.profileId === pid && seen.includes(a.id)));
  for (const a of d.apps.filter((x) => isObj(x) && x.profileId === pid)) {
    if (how === 'move') { a.profileId = to; a.moved = [...(Array.isArray(a.moved) ? a.moved : []), { from: pid, name, to: toName, at: now }]; } else { a.profileId = null; a.kept = { profileId: pid, name, at: now }; }
  }
}
