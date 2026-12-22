// AI 지원서 작성 준비의 저장 규칙(화면과 떨어진 계산만). assist-view.js와 앞으로 만들 AI 연결 부분이 함께 쓴다.
// 이 파일은 아무것도 바깥으로 보내지 않는다. AI가 쓴 글을 만들지도 않는다.
//
// 지원서(apps[])에 더하는 것 (없어도 된다. STEP 8 지원서·백업에는 없다)
//   assist { v:1, way:'ai'|'self'(처음 고른 방식), step(1~5), at,
//            extra{ 칸 이름표: 글 },             이 지원서에만 쓰는 추가 정보. 기업·청년 공통 상세정보와 따로 둔다
//            notice{ 칸 이름표: 글 },            공고 원문을 보고 사용자가 직접 적은 내용(받아온 공고 정보와 섞지 않는다)
//            qa{ 질문번호: { st, q, text?, at } }, st: 'answered' | 'undecided'(미정) | 'na'(해당 없음) | 'later'(나중에)
//            dir{ scope, picks[항목 번호], style[], note }, use{ 자료번호: true|false }(AI에 보낼지 사용자가 바꾼 것만) }
//   items[] 에 더하는 것: q(질문 원문), guide(작성 안내), by('char'|'bare'|'byte'), need(필수), crit(관련 평가 기준), src('basic'|'user'|'file'(사용자가 불러온 파일. 공식 양식인지는 확인하지 않는다)), st(작성 상태, 비우면 자동)
//     draft { id, by:'ai'|'sample', at, model?, parts[{ id, kind:'ai'|'check'|'missing', text, note?(확인할 점. 본문에 넣지 않는다), was?(사용자가 고치기 전 AI 글), basis[{ ref, type, label, quote }], used?(반영한 시각) }] }
//     past[] { id, at, why, text }  글을 바꾸기 직전의 내용. 초안은 text에 저절로 들어가지 않고, 사용자가 고른 것만 들어간다
// 프로필(profiles[])에 더하는 것: detail{ 칸 이름표: { text, at } }  사용자가 저장하기로 고른 공통 상세정보. info(판정에 쓰는 정보)는 건드리지 않는다
//
// 앞으로 AI를 이을 때: pieces()로 고른 자료만 보내고 → 받은 글을 draft에 넣고 → 화면은 지금 것을 그대로 쓴다. 키는 이 파일에도 화면에도 두지 않는다

import { basicOf, countText } from './apps.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
export const STEPS = ['공고 확인', '기본정보', '추가 정보', '작성 방향', '초안 검토'];
export const TEXT_MAX = 5000, PAST_MAX = 20;

// ── 추가 정보 칸: [이름표, 이름, 입력 예시, 쓰이는 기본 항목, 공식 질문에서 찾는 낱말, { q: 질문, same: 내용이 같은 기본 항목 }]
// common: true면 여러 지원서에 되풀이해 쓰는 정보라 프로필의 상세정보로 저장할 수 있다. false면 이 지원서에만 남는다
export const FIELDS = {
  기업: [
    { h: '기업 소개', common: true, f: [
      ['c:about', '기업 개요', '예: 소규모 매장의 재고 관리를 돕는 프로그램을 만드는 회사', ['biz:business', 'biz:overview'], /기업|회사|소개|개요/, { q: '회사를 처음 보는 사람에게 한두 문장으로 소개한다면 어떻게 말하나요?', same: 'biz:business' }],
      ['c:origin', '창업 배경', '예: 매장을 운영하며 겪은 재고 문제를 직접 해결하려고 창업', ['biz:background'], /배경|동기|창업/],
      ['c:value', '기업의 핵심 가치', '예: 누구나 배우지 않고 쓸 수 있는 도구', ['biz:overview'], /가치|비전|미션/],
      ['c:business', '주요 사업 내용', '예: 재고 관리 앱 개발·판매, 매장 전산 구축', ['biz:business'], /사업\s?내용|주요\s?사업/, { same: 'biz:business' }],
      ['c:products', '주요 제품 및 서비스', '예: 재고 알림 앱(2025년 3월 출시)', ['biz:product'], /제품|서비스|아이템/, { q: '지금 팔고 있거나 만들고 있는 제품·서비스는 무엇인가요?', same: 'biz:product' }],
      ['c:people', '대표자 및 핵심 인력 역량', '예: 대표 – 매장 운영 5년, 개발 책임 – 앱 개발 8년. 실명은 적지 않아도 됩니다', ['biz:team'], /인력|역량|팀|대표|조직/, { q: '이 사업을 맡을 사람과 관련 경험을 알려 주세요.', same: 'biz:team' }],
      ['c:history', '주요 연혁', '예: 2024.03 설립, 2025.03 첫 제품 출시', ['biz:overview'], /연혁/]] },
    { h: '사업 및 기술', common: true, f: [
      ['c:now', '현재 추진 중인 사업', '예: 재고 알림 앱의 매장 시범 운영', ['biz:overview', 'biz:product'], /추진|현황/],
      ['c:problem', '해결하려는 문제', '예: 직원이 매일 손으로 재고를 세느라 시간이 걸림', ['biz:problem', 'biz:background'], /문제|필요성|배경/, { q: '고객이 지금 겪는 불편 가운데 무엇을 해결하려고 하나요?', same: 'biz:problem' }],
      ['c:feature', '제품 및 서비스의 특징', '예: 바코드 없이 사진으로 재고를 셈', ['biz:product', 'biz:diff'], /특징|제품|서비스/],
      ['c:tech', '핵심 기술', '예: 사진 속 물건 수를 세는 기술', ['biz:tech'], /기술|경쟁력/, { q: '직접 가지고 있는 핵심 기술이나 노하우가 있나요?', same: 'biz:tech' }],
      ['c:diff', '경쟁사 대비 차별점', '예: 별도 장비가 필요 없음', ['biz:diff'], /차별|경쟁/, { q: '비슷한 제품과 견주어 무엇이 다른가요?', same: 'biz:diff' }],
      ['c:dev', '기술 개발 현황', '예: 시제품 완성, 매장 3곳에서 시험 중', ['biz:tech', 'biz:product'], /개발|현황/],
      ['c:ip', '특허 및 지식재산권', '예: 특허 출원 1건(2025년 5월). 등록과 출원을 구분해 적어 주세요', ['biz:tech'], /특허|지식재산/],
      ['c:rnd', '연구개발 실적', '예: 대학과 공동 연구 1건(2025년)', ['biz:tech'], /연구|개발\s?실적/]] },
    { h: '시장 및 고객', common: true, f: [
      ['c:customer', '주요 고객', '예: 직원 5명 이하의 동네 매장', ['biz:market'], /고객|시장/, { q: '돈을 내고 쓰는 주요 고객은 누구인가요?', same: 'biz:market' }],
      ['c:market', '목표 시장', '예: 경기 지역 소매 매장. 숫자를 적을 때는 출처도 함께', ['biz:market'], /시장|규모/],
      ['c:rival', '경쟁사', '예: 장비를 함께 파는 재고 관리 업체', ['biz:market', 'biz:diff'], /경쟁/],
      ['c:channel', '현재 판매 및 유통 경로', '예: 홈페이지 직접 판매, 매장 소개', ['biz:sales'], /판매|유통|판로/],
      ['c:acquire', '고객 확보 방법', '예: 상인회 설명회, 한 달 무료 체험', ['biz:sales', 'biz:strategy'], /홍보|마케팅|고객/, { q: '새 고객을 어떻게 찾고 있거나 찾을 계획인가요?', same: 'biz:sales' }],
      ['c:partner', '기존 거래처 및 협력기관', '예: 협력 매장 3곳. 공개해도 되는 이름만 적어 주세요', ['biz:sales', 'biz:strategy'], /협력|거래처|네트워크/],
      ['c:entry', '시장 진출 계획', '예: 경기 지역 매장 뒤 수도권으로 확대', ['biz:strategy', 'biz:growth'], /진출|확대|판로/]] },
    { h: '기업 실적', common: true, f: [
      ['c:sales', '주요 매출 실적', '예: 2025년 앱 판매 1억 2천만 원', ['biz:revenue', 'biz:sales'], /매출|실적/],
      ['c:award', '수상 경력', '예: 2025년 지역 창업 경진대회 장려상', ['biz:traits', 'biz:team'], /수상/],
      ['c:cert', '인증 및 보유 자격', '예: 벤처기업 확인(2027년 6월까지)', ['biz:traits'], /인증|자격/],
      ['c:invest', '투자 유치 실적', '예: 없음 / 2025년 개인 투자 5천만 원', ['biz:growth'], /투자/],
      ['c:past', '기존 정부 지원사업 참여 경험', '예: 2025년 창업 지원사업 완료. 사업명과 연도를 적어 주세요', ['biz:team', 'biz:overview'], /지원사업|수혜|참여\s?경험/, { q: '전에 정부 지원사업에 참여한 적이 있나요? 같은 내용으로 지원받았다면 꼭 확인해야 합니다.' }],
      ['c:result', '주요 사업 성과', '예: 시범 매장의 재고 확인 시간이 하루 40분에서 10분으로 줄어듦', ['biz:effect', 'biz:product'], /성과|실적/]] },
    { h: '지원사업 활용 계획', common: false, f: [
      ['a:why', '지원사업 신청 목적', '예: 시제품을 정식 제품으로 완성하려고', ['biz:overview', 'biz:background'], /목적|동기|개요/, { q: '이 지원사업으로 달성하고 싶은 목표가 있나요?', same: 'biz:overview' }],
      ['a:hard', '현재 겪고 있는 어려움', '예: 서버 비용 때문에 매장을 더 늘리지 못함', ['biz:background', 'biz:problem'], /어려움|애로/],
      ['a:need', '지원이 필요한 이유', '예: 자체 자금만으로는 시험 매장을 늘리기 어려움', ['biz:background'], /필요성|이유|배경/, { q: '왜 지금 이 지원이 필요한가요?', same: 'biz:background' }],
      ['a:plan', '사업 추진 계획', '예: 시제품 보완 → 매장 시험 → 정식 출시', ['biz:strategy'], /추진|계획|전략|방법/, { q: '지원받으면 무엇을 어떤 순서로 할 계획인가요?', same: 'biz:strategy' }],
      ['a:ask', '희망 지원금', '예: 3,000만 원. 공고의 한도를 먼저 확인해 주세요', ['biz:budget'], /지원금|사업비|예산|금액/, { q: '현재 예상하고 있는 사업비와 희망 지원금은 얼마인가요?' }],
      ['a:own', '자부담 가능 금액', '예: 현금 500만 원', ['biz:own'], /자부담|자기\s?부담|매칭/, { q: '회사가 직접 낼 수 있는 금액이 정해져 있나요?', same: 'biz:own' }],
      ['a:use', '지원금 사용 계획', '예: 시제품 제작 2,000만 원, 시험 운영 1,000만 원', ['biz:budget'], /사용|활용|집행|예산|지원금|사업비/, { q: '지원금을 주로 어떤 목적으로 사용할 예정인가요?', same: 'biz:budget' }],
      ['a:when', '추진 일정', '예: 3~5월 개발, 6~8월 시험, 9월 출시', ['biz:schedule'], /일정|기간/, { q: '구체적인 사업 추진 기간이 정해져 있나요?', same: 'biz:schedule' }],
      ['a:effect', '예상 성과', '예: 시험 매장 3곳에서 10곳으로 확대', ['biz:effect'], /성과|효과|목표/, { q: '사업이 끝나면 무엇이 얼마나 달라지나요? 정한 숫자가 있으면 계산 근거도 적어 주세요.', same: 'biz:effect' }],
      ['a:hire', '고용 창출 계획', '예: 개발 인력 1명 채용 예정 / 계획 없음', ['biz:effect'], /고용|채용|일자리/, { q: '이 사업으로 새로 채용할 계획이 있나요?' }],
      ['a:grow', '향후 성장 전략', '예: 지원이 끝난 뒤 이용료 수입으로 운영', ['biz:growth'], /성장|향후|지속/, { q: '지원이 끝난 뒤에는 사업을 어떻게 이어 갈 계획인가요?', same: 'biz:growth' }]] },
  ],
  청년: [
    { h: '나의 이야기', common: true, f: [
      ['c:intro', '자기소개', '예: 영상 편집을 배우며 취업을 준비하고 있습니다. 실명은 적지 않아도 됩니다', ['youth:intro'], /소개/, { q: '이 사업과 관련해 나를 두세 문장으로 소개해 주세요.', same: 'youth:intro' }],
      ['c:major', '전공 및 학업 경험', '예: 시각디자인 전공, 졸업 작품으로 앱 화면 설계', ['youth:exp', 'youth:intro'], /전공|학업|학력/],
      ['c:interest', '관심 분야', '예: 영상 편집, 앱 화면 디자인', ['youth:intro', 'youth:goal'], /관심/, { pf: 'interests' }],
      ['c:career', '진로 목표', '예: 1년 안에 영상 제작 회사 취업', ['youth:future', 'youth:goal'], /진로|목표|꿈/, { q: '앞으로 어떤 일을 하고 싶나요?', same: 'youth:future' }],
      ['c:now', '현재 상황', '예: 졸업 뒤 6개월째 구직 중. 신청에 필요한 것만 적어 주세요', ['youth:now'], /상황|현황/, { q: '지금 상황 가운데 이 사업 신청과 관련 있는 것은 무엇인가요?', same: 'youth:now', pf: 'status' }]] },
    { h: '경험과 역량', common: true, f: [
      ['c:exp', '관련 경험', '예: 동아리 홍보 영상 3편 편집(2025년). 실제로 한 일만 적어 주세요', ['youth:exp'], /경험|활동|경력/, { q: '이 사업과 관련해 실제로 해 본 일이 있나요?', same: 'youth:exp' }],
      ['c:club', '대외활동', '예: 지역 청년 기자단(2025.03~08)', ['youth:exp'], /대외|활동/],
      ['c:work', '인턴 및 근무 경험', '예: 카페 근무 1년, 홍보 담당 인턴 2개월', ['youth:exp'], /인턴|근무|경력/],
      ['c:project', '프로젝트 경험', '예: 수업 프로젝트로 가게 소개 영상 제작, 편집 담당', ['youth:exp', 'youth:skill'], /프로젝트/],
      ['c:license', '자격증', '예: 컴퓨터활용능력 2급. 준비 중이면 준비 중이라고 적어 주세요', ['youth:skill'], /자격/],
      ['c:award', '수상 경력', '예: 없음 / 2025년 교내 공모전 입선', ['youth:exp', 'youth:skill'], /수상/],
      ['c:skill', '보유 역량', '예: 영상 편집 프로그램으로 10분 분량 편집 가능', ['youth:skill'], /역량|능력|강점/, { q: '이 활동에 도움이 될 나의 역량은 무엇인가요?', same: 'youth:skill' }]] },
    { h: '이번 신청 계획', common: false, f: [
      ['a:motive', '지원 동기', '예: 혼자 배우다 막힌 부분을 전문가에게 배우고 싶어서', ['youth:motive'], /동기/, { q: '이 사업에 지원하려는 계기가 무엇인가요?', same: 'youth:motive' }],
      ['a:need', '지원이 필요한 이유', '예: 교육비 부담으로 과정을 미루고 있음', ['youth:need'], /필요|이유/, { q: '지금 이 지원이 왜 필요한가요?', same: 'youth:need' }],
      ['a:plan', '활동 계획', '예: 1~2월 기초 과정, 3월 작품 제작', ['youth:plan', 'youth:goal'], /계획|일정|활동/, { q: '참여하면 언제 무엇을 할 계획인가요?', same: 'youth:plan' }],
      ['a:use', '지원금 활용 계획', '예: 교육비 40만 원, 교재비 5만 원', ['youth:budget'], /지원금|활용|사용|예산/, { q: '지원금을 주로 어디에 쓸 예정인가요?', same: 'youth:budget' }],
      ['a:effect', '참여 후 기대효과', '예: 취업에 쓸 작품 3편 완성', ['youth:effect'], /효과|성과/, { q: '참여가 끝나면 무엇이 달라지길 기대하나요?', same: 'youth:effect' }],
      ['a:grow', '향후 성장 계획', '예: 작품을 모아 하반기 채용에 지원', ['youth:future'], /향후|성장|이후/]] },
  ],
};
const FIELD_MAP = Object.fromEntries(Object.entries(FIELDS).map(([m, gs]) => [m, gs.flatMap((g) => g.f.map(([key, label, eg, to, re, x = {}]) => ({ key, label, eg, to, re, group: g.h, common: g.common, ...x })))]));
export const fieldList = (mode) => FIELD_MAP[mode] ?? [];
export const fieldOf = (mode, key) => fieldList(mode).find((f) => f.key === key) ?? null;
// 받아오지 않는 공고 정보: 사용자가 원문을 보고 적을 수 있는 칸
export const NOTICE_FIELDS = [['amount', '지원금·지원 규모'], ['own', '자부담 조건'], ['criteria', '평가 기준'], ['documents', '제출 서류'], ['etc', '그 밖에 확인한 조건']];

export const SCOPES = [['all', '지원서 전체 초안'], ['pick', '선택한 항목만 작성'], ['improve', '기존 작성 내용 보완'], ['polish', '문장 다듬기'], ['length', '분량 조절']];
export const STYLES = [['formal', '공식적이고 전문적인 문체'], ['short', '간결하고 명확한 문체'], ['result', '구체적인 성과 중심'], ['logic', '논리적인 사업계획 중심']];
export const NOTE_EG = ['기술적 차별성을 강조해 주세요.', '사업의 실현 가능성을 중심으로 작성해 주세요.', '기존 작성 내용을 최대한 유지해 주세요.', '정량적 성과를 중심으로 정리해 주세요.'];
export const QA_ST = { answered: '답변함', undecided: '아직 결정되지 않음', na: '해당 없음', later: '나중에 작성' };

// ── 준비 자료 읽기·만들기. 모르는 형식(더 새 버전)이면 열지 않고 그대로 둔다
export const canAssist = (app) => app.assist == null || (isObj(app.assist) && app.assist.v === 1);
export const newAssist = (way) => ({ v: 1, way, step: 1, extra: {}, notice: {}, qa: {}, dir: { scope: 'all', picks: [], style: [], note: '' }, use: {} });
export function openAssist(app, way = 'self') { // 고치는 중인 사본에 빠진 자리를 채운다. 있던 내용은 지우지 않는다
  if (!canAssist(app)) return null;
  const a = app.assist ??= newAssist(way), d = newAssist(way);
  for (const k of ['extra', 'notice', 'qa', 'dir', 'use']) if (!isObj(a[k])) a[k] = d[k];
  if (!Number.isInteger(a.step) || a.step < 1 || a.step > STEPS.length) a.step = 1;
  if (!SCOPES.some(([k]) => k === a.dir.scope)) a.dir.scope = 'all';
  for (const k of ['picks', 'style']) if (!Array.isArray(a.dir[k])) a.dir[k] = [];
  a.dir.note = str(a.dir.note);
  return a;
}
export const extraText = (app, key) => str(app.assist?.extra?.[key]).trim();
export const detailText = (profile, key) => str(isObj(profile?.detail) ? profile.detail[key]?.text : '').trim();
export const detailCount = (profile, mode) => fieldList(mode).filter((f) => f.common && detailText(profile, f.key)).length;
// 공통 상세정보 저장: 사용자가 고른 칸만. 화면에서 본 내용(base)과 달라졌으면(다른 창에서 고침) 그 칸은 바꾸지 않는다
export function putDetail(d, pid, picks, now) {
  const p = d.profiles.find((x) => isObj(x) && x.id === pid);
  if (!p) return;
  if (!isObj(p.detail)) p.detail = {};
  for (const { key, text, base } of picks) {
    const cur = detailText(p, key);
    if (cur === text || cur !== base) continue;
    if (text) p.detail[key] = { text, at: now }; else delete p.detail[key];
  }
}

// ── 작성 항목
export const itemSrc = (it) => (['basic', 'user', 'file'].includes(it.src) ? it.src : basicOf(it.key) ? 'basic' : 'user');
export const SRC_NAME = { basic: '공고드림 기본 양식', user: '직접 입력한 신청 항목', file: '사용자가 불러온 양식' };
export const BY_NAME = { char: '글자 수(공백 포함)', bare: '글자 수(공백 제외)', byte: '바이트(한글 2 · 영문 1)' };
export const byOf = (it) => (Object.hasOwn(BY_NAME, it.by ?? '') ? it.by : 'char');
export const ITEM_ST = ['작성 전', '작성 중', '확인 필요', '작성 완료'];
export const itemState = (it) => (ITEM_ST.includes(it.st) ? it.st : it.text.trim() ? '작성 중' : '작성 전');
export const bytes = (t) => [...String(t ?? '').normalize('NFC')].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 1 : 2), 0);
export function measure(it, text = it.text) { // 그 항목의 기준으로 센 분량
  const by = byOf(it), n = countText(text), v = by === 'byte' ? bytes(text) : by === 'bare' ? n.bare : n.all;
  return { by, n: v, unit: by === 'byte' ? '바이트' : '자', over: it.limit ? Math.max(0, v - it.limit) : 0 };
}
export const targets = (app) => { const p = app.assist?.dir; return p?.scope === 'pick' ? app.items.filter((it) => p.picks.includes(it.id)) : app.items; };
// 이 지원서에 쓰이는 칸인가: 작성할 항목(기본 항목은 이름표, 직접 넣은 질문은 낱말)과 견준다
export const usedBy = (f, app) => targets(app).filter((it) => (basicOf(it.key) ? f.to.includes(it.key) : f.re.test(`${it.title} ${str(it.q)} ${str(it.guide)}`)));

// ── 부족한 정보 질문. 이미 적은 것(추가 정보·지원서 본문·저장해 둔 상세정보·프로필)은 묻지 않는다
// conds: 공고에서 확인되는 조건 가운데 앱이 회사 정보로 확인하지 못한 것 [{ id, q, from }]
export function known(f, app, { profile, facts = [] } = {}) {
  if (extraText(app, f.key)) return 'extra';
  if (f.same && app.items.some((it) => it.key === f.same && it.text.trim())) return 'item';
  if (f.pf && facts.some((x) => x.id === `pf:${f.pf}`)) return 'profile';
  if (f.common && detailText(profile, f.key)) return 'detail';
  return null;
}
export function questions(app, ctx = {}) { // → [{ id, q, eg, st, text, from, field? }]
  const qa = isObj(app.assist?.qa) ? app.assist.qa : {}, st = (id) => (Object.hasOwn(QA_ST, qa[id]?.st ?? '') ? qa[id].st : null), out = [];
  for (const c of ctx.conds ?? []) out.push({ id: c.id, q: c.q, from: c.from, eg: '예: 해당합니다. 확인서를 가지고 있습니다. / 공고 원문을 보고 확인할 예정입니다.', st: st(c.id), text: str(qa[c.id]?.text) });
  const list = fieldList(app.mode).filter((f) => f.q), order = [...list.filter((f) => !f.common), ...list.filter((f) => f.common)];
  for (const f of order) {
    const id = `f:${f.key}`, has = known(f, app, ctx), s = st(id);
    if (has && has !== 'extra') continue;
    if (!usedBy(f, app).length && !has && !s) continue;
    if (has && !s) continue; // 직접 적은 칸은 다시 묻지 않는다
    out.push({ id, q: f.q, eg: f.eg, field: f, from: usedBy(f, app).map((it) => it.title).join(', '), st: has ? 'answered' : s === 'answered' ? null : s, text: extraText(app, f.key) });
  }
  const seen = new Set(out.map((x) => x.id)); // 공고가 바뀌어 지금은 묻지 않는 질문의 답도 보여 준다
  for (const [id, x] of Object.entries(qa)) if (!seen.has(id) && !id.startsWith('f:') && st(id)) out.push({ id, q: str(x.q), from: '예전 공고 조건', eg: '', st: st(id), text: str(x.text), old: true });
  return out;
}
export function answer(app, x, st, text, now) { // 질문 하나의 답. 칸이 있는 질문은 그 칸에 적는다(같은 내용을 두 곳에 두지 않는다)
  const a = app.assist;
  if (x.field && st === 'answered') a.extra[x.field.key] = text;
  a.qa[x.id] = { st, q: x.q, at: now, ...(x.field || st !== 'answered' ? {} : { text }) };
}
export const unknowns = (app, ctx) => questions(app, ctx).filter((x) => !['answered', 'na'].includes(x.st)); // AI가 지어내면 안 되는 것(미확인)

// ── 개인정보로 보이는 글 찾기: 적었을 때 알리고, AI에 보낼 자료에서는 기본으로 뺀다
export function privacyHit(text) {
  const t = String(text ?? '');
  if (/(?<!\d)\d{6}\s?-?\s?[1-8]\d{6}(?!\d)/.test(t)) return '주민등록번호';
  if (/(?<!\d)01\d[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/.test(t)) return '휴대전화 번호';
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return '이메일 주소';
  if ((t.match(/(?<!\d)\d{2,6}(?:-\d{2,8}){1,3}(?!\d)/g) ?? []).some((x) => x.replace(/\D/g, '').length >= 10)) return '계좌번호나 등록번호';
  if (/\d+동\s?\d+호/.test(t)) return '상세 주소';
  return null;
}
// ── AI에 전달될 자료. 화면의 미리보기와 앞으로의 전송이 이 결과 하나만 쓴다
// facts: [{ id, label, value, hide }], notice: [{ id, label, text }]  → [{ id, type, group, label, text, on, hide, why? }]
export function pieces(app, { facts = [], notice = [], conds = [] } = {}) {
  const a = app.assist, out = [], add = (id, type, group, label, text, hide = false) => {
    text = str(text).trim();
    if (!text) return;
    const hit = type === 'notice' ? null : privacyHit(text), off = hide || !!hit;
    out.push({ id, type, group, label, text, hide: off, why: hit ? `${hit}로 보이는 내용` : hide ? '민감할 수 있는 정보' : '', on: hit === '주민등록번호' ? false : typeof a?.use?.[id] === 'boolean' ? a.use[id] : !off, locked: hit === '주민등록번호' });
  };
  for (const n of notice) add(n.id, 'notice', '공고 정보', n.label, n.text);
  for (const [i, x] of (Array.isArray(app.form?.extra) ? app.form.extra : []).entries()) if (x?.k === 'crit') add(`fm:${i}`, 'file', '불러온 양식', '평가 기준', `${str(x.text)}${x.score ? ` (${x.score}점)` : ''}`);
  for (const [k, t] of NOTICE_FIELDS) add(`nt:${k}`, 'typed', '공고를 보고 내가 적은 내용', t, a?.notice?.[k]);
  for (const f of facts) add(f.id, 'profile', '프로필', f.label, f.value, f.hide);
  for (const f of fieldList(app.mode)) add(`ex:${f.key}`, 'extra', '추가 정보', f.label, a?.extra?.[f.key]);
  for (const q of questions(app, { conds })) if (!q.field && q.st === 'answered') add(`qa:${q.id}`, 'answer', '질문에 대한 답변', q.q, q.text);
  for (const it of targets(app)) add(`it:${it.id}`, 'mine', '지원서에 이미 쓴 글', it.title || '제목 없음', it.text);
  add('dir:note', 'typed', '작성 요청', '추가 요청사항', a?.dir?.note);
  return out;
}

// ── 초안과 근거
export const BASIS_NAME = { notice: '공고 원문', profile: '프로필', extra: '추가 입력 정보', answer: '내 답변', file: '첨부파일', mine: '기존 작성 내용', typed: '내가 적은 내용' };
export const BASIS_NOTE = { notice: '받아온 공고 글에서 가져온 문장입니다. 제출 전 원문을 확인해 주세요.', file: '첨부파일에서 가져온 문장입니다. 제출 전 원본을 확인해 주세요.' };
export const basisNote = (type) => BASIS_NOTE[type] ?? '사용자가 직접 제공한 정보입니다. 외부에서 확인된 자료가 아닙니다.';
export const PART_KIND = { ai: 'AI 초안', check: '추가 확인 필요', missing: '정보 부족 · 작성하지 못함' };
export function draftOf(it) { // 알아볼 수 있는 초안만. 모양이 틀리면 화면에 쓰지 않고 저장본에 그대로 둔다
  const d = it.draft;
  return isObj(d) && ['ai', 'sample'].includes(d.by) && Array.isArray(d.parts) && d.parts.length && d.parts.every((p) => isObj(p) && typeof p.id === 'string' && Object.hasOwn(PART_KIND, p.kind ?? '') && typeof p.text === 'string') ? d : null;
}
const flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim();
export const basisOf = (p) => (Array.isArray(p.basis) ? p.basis.filter((b) => isObj(b) && str(b.quote).trim()) : []);
// 근거 문장이 실제 자료에 있는지 글자로 견준다. list: pieces()의 결과
export const basisFound = (b, list) => { const x = list.find((y) => y.id === b.ref); return !!x && flat(x.text).includes(flat(b.quote)); };
export const strayNumbers = (p) => { // 근거에 없는 숫자(출처 없는 수치)
  const num = (t) => str(t).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? [], has = new Set(basisOf(p).flatMap((b) => num(b.quote)));
  return [...new Set(num(p.text))].filter((n) => !has.has(n));
};
export const needCheck = (p, list) => p.kind === 'check' || (p.kind === 'ai' && (!basisOf(p).length || basisOf(p).some((b) => !basisFound(b, list)) || strayNumbers(p).length > 0));
export const usable = (p) => p.kind !== 'missing' && !!p.text.trim(); // 작성하지 못한 내용은 본문에 넣지 않는다

// ── 본문 바꾸기: 바꾸기 직전 글을 past에 남긴다. 넣은 글은 근거와 함께 초안에 그대로 둔다
export function keepPast(it, why, newId, now) {
  if (!it.text.trim()) return null;
  const x = { id: newId('h:'), at: now, why, text: it.text };
  it.past = [x, ...pastOf(it)].slice(0, PAST_MAX);
  return x;
}
export const pastOf = (it) => (Array.isArray(it.past) ? it.past.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.text === 'string') : []);
export function applyDraft(it, ids, how, newId, now) { // how: 'add'(뒤에 이어 붙이기) | 'swap'(바꾸기). 바뀐 것이 있으면 true
  const parts = (draftOf(it)?.parts ?? []).filter((p) => ids.includes(p.id) && usable(p)), text = parts.map((p) => p.text.trim()).join('\n');
  if (!text) return false;
  const was = it.text, next = how === 'add' && was.trim() ? `${was.trimEnd()}\n${text}` : text;
  if (next === was) return false;
  keepPast(it, '초안 반영 전', newId, now);
  it.text = next;
  it.undo = { text: was, after: next, at: now };
  for (const p of parts) p.used = now;
  return true;
}
export function undoDraft(it, newId, now) { // 반영 취소. 반영한 뒤 더 고친 글은 past에 남긴다
  if (!isObj(it.undo) || typeof it.undo.text !== 'string') return false;
  if (it.text !== it.undo.text) keepPast(it, '반영 취소 전', newId, now);
  it.text = it.undo.text; it.undo = null;
  for (const p of draftOf(it)?.parts ?? []) p.used = null;
  return true;
}
export function restorePast(it, id, newId, now) {
  const x = pastOf(it).find((y) => y.id === id);
  if (!x || x.text === it.text) return false;
  const text = x.text;
  keepPast(it, '이전 내용 복구 전', newId, now);
  it.text = text; it.undo = null;
  return true;
}
export function editPart(p, text) { // 초안 고치기: 처음 글(was)을 남겨 'AI가 쓴 것'과 '내가 고친 것'을 구분한다
  const first = typeof p.was === 'string' ? p.was : p.text;
  p.text = text; p.was = text === first ? null : first;
}
export const isEdited = (p) => typeof p.was === 'string';
