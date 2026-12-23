// AI 지원서 작성 준비의 저장 규칙(화면과 떨어진 계산만). assist-view.js와 앞으로 만들 AI 연결 부분이 함께 쓴다.
// 이 파일은 아무것도 바깥으로 보내지 않는다. 요청·응답은 ai-client.js, 지시문은 ai-rules.js가 맡는다.
//
// 지원서(apps[])에 더하는 것 (없어도 된다. STEP 8 지원서·백업에는 없다)
//   assist { v:1, way:'ai'|'self'(처음 고른 방식), step(1~5), at,
//            extra{ 칸 이름표: 글 },             이 지원서에만 쓰는 추가 정보. 기업·청년 공통 상세정보와 따로 둔다
//            notice{ 칸 이름표: 글 },            공고 원문을 보고 사용자가 직접 적은 내용(받아온 공고 정보와 섞지 않는다)
//            qa{ 질문번호: { st, q, text?, at } }, st: 'answered' | 'undecided'(미정) | 'na'(해당 없음) | 'later'(나중에)
//            dir{ scope(ai-rules.js의 ACTIONS), picks[항목 번호], style[], note }, more[{ id, q, eg, from }](AI가 더 물은 것), use{ 자료번호: true|false }(AI에 보낼지 사용자가 바꾼 것만) }
//   items[] 에 더하는 것: q(질문 원문), guide(작성 안내), by('char'|'bare'|'byte'), need(필수), crit(관련 평가 기준), src('basic'|'user'|'file'(사용자가 불러온 파일. 공식 양식인지는 확인하지 않는다)), st(작성 상태, 비우면 자동)
//     draft { id, by:'ai'|'sample', at, model?, parts[{ id, kind:'ai'|'check'|'missing', text, note?(확인할 점. 본문에 넣지 않는다), was?(사용자가 고치기 전 AI 글), basis[{ ref, type, label, quote, id?(보낼 때의 근거 번호), where?, url?, at? }], idea?(AI 제안), used?(반영한 시각) }],
//             (parts[]) mine?(내가 쓴 문장), at?(고친 시각), want?{ k, note, at }(다시 쓰기 요청 준비); cut[](지우거나 바꾼 문장)
//             action?(작성 방식), warn?[](분량·중복 등 알릴 점), tips?[] }
//     olds[] 다시 만들기 전의 초안(최근 5개)
//     past[] { id, at, why, text }  글을 바꾸기 직전의 내용. 초안은 text에 저절로 들어가지 않고, 사용자가 고른 것만 들어간다
// 프로필(profiles[])에 더하는 것: detail{ 칸 이름표: { text, at } }  사용자가 저장하기로 고른 공통 상세정보. info(판정에 쓰는 정보)는 건드리지 않는다
//
// AI에는 pieces()에서 고른 자료만 간다 → 받은 글은 draft에만 넣는다 → 본문은 사용자가 고른 것만 바뀐다. 키는 이 파일에도 화면에도 두지 않는다

import { basicOf, countText, isBasicInfo } from './apps.js';
import { ACTIONS } from './ai-rules.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
export const STEPS = ['공고 확인', '기본정보', '추가 정보', '작성 방향', '초안 검토'];
export const TEXT_MAX = 5000, PAST_MAX = 20, OLD_MAX = 5, ASK_FIRST = 5;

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
      ['c:diff', '경쟁사 대비 차별점', '예: 별도 장비가 필요 없음', ['biz:diff'], /차별|경쟁/, { q: '기존 제품이나 경쟁사 서비스와 가장 다른 점은 무엇인가요?', same: 'biz:diff' }],
      ['c:dev', '기술 개발 현황', '예: 시제품 완성, 매장 3곳에서 시험 중', ['biz:tech', 'biz:product'], /개발|현황/],
      ['c:ip', '특허 및 지식재산권', '예: 특허 출원 1건(2025년 5월). 등록과 출원을 구분해 적어 주세요', ['biz:tech'], /특허|지식재산/, { q: '보유한 특허나 지식재산이 있나요? 출원과 등록을 구분해 주세요.' }],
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
      ['c:result', '주요 사업 성과', '예: 시범 매장의 재고 확인 시간이 하루 40분에서 10분으로 줄어듦', ['biz:effect', 'biz:product'], /성과|실적/, { q: '고객·매출·이용자 수처럼 지금 확인할 수 있는 성과가 있나요?' }]] },
    { h: '지원사업 활용 계획', common: false, f: [
      ['a:why', '지원사업 신청 목적', '예: 시제품을 정식 제품으로 완성하려고', ['biz:overview', 'biz:background'], /목적|동기|개요/, { q: '이 지원사업으로 달성하고 싶은 목표가 있나요?', same: 'biz:overview' }],
      ['a:hard', '현재 겪고 있는 어려움', '예: 서버 비용 때문에 매장을 더 늘리지 못함', ['biz:background', 'biz:problem'], /어려움|애로|배경|필요성/, { q: '지금 사업을 하면서 가장 어려운 점은 무엇인가요?' }],
      ['a:before', '기존 해결 방법의 한계', '예: 장부에 손으로 적어 왔지만 매장이 늘면서 자주 틀림', ['biz:background', 'biz:problem'], /문제|배경|필요성/, { q: '지금까지는 그 문제를 어떻게 해결해 왔고, 무엇이 부족했나요?' }],
      ['a:need', '지원이 필요한 이유', '예: 자체 자금만으로는 시험 매장을 늘리기 어려움', ['biz:background'], /필요성|이유|배경/, { q: '왜 지금 이 지원이 필요한가요?', same: 'biz:background' }],
      ['a:plan', '사업 추진 계획', '예: 시제품 보완 → 매장 시험 → 정식 출시', ['biz:strategy'], /추진|계획|전략|방법/, { q: '지원받으면 무엇을 어떤 순서로 할 계획인가요?', same: 'biz:strategy' }],
      ['a:ask', '희망 지원금', '예: 3,000만 원. 공고의 한도를 먼저 확인해 주세요', ['biz:budget'], /지원금|사업비|예산|금액/, { q: '현재 예상하고 있는 사업비와 희망 지원금은 얼마인가요?' }],
      ['a:own', '자부담 가능 금액', '예: 현금 500만 원', ['biz:own'], /자부담|자기\s?부담|매칭/, { q: '회사가 직접 낼 수 있는 금액이 정해져 있나요?', same: 'biz:own' }],
      ['a:use', '지원금 사용 계획', '예: 시제품 제작 2,000만 원, 시험 운영 1,000만 원', ['biz:budget'], /사용|활용|집행|예산|지원금|사업비/, { q: '지원금을 어디에 얼마씩 쓸 예정인가요?', same: 'biz:budget' }],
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
      ['c:exp', '관련 경험', '예: 동아리 홍보 영상 3편 편집(2025년). 실제로 한 일만 적어 주세요', ['youth:exp'], /경험|활동|경력/, { q: '관련 경험 가운데 가장 의미 있었던 것은 무엇인가요?', same: 'youth:exp' }],
      ['c:club', '대외활동', '예: 지역 청년 기자단(2025.03~08)', ['youth:exp'], /대외|활동/],
      ['c:work', '인턴 및 근무 경험', '예: 카페 근무 1년, 홍보 담당 인턴 2개월', ['youth:exp'], /인턴|근무|경력/],
      ['c:project', '프로젝트 경험', '예: 수업 프로젝트로 가게 소개 영상 제작, 편집 담당', ['youth:exp', 'youth:skill'], /프로젝트/],
      ['c:license', '자격증', '예: 컴퓨터활용능력 2급. 준비 중이면 준비 중이라고 적어 주세요', ['youth:skill'], /자격/],
      ['c:award', '수상 경력', '예: 없음 / 2025년 교내 공모전 입선', ['youth:exp', 'youth:skill'], /수상/],
      ['c:skill', '보유 역량', '예: 영상 편집 프로그램으로 10분 분량 편집 가능', ['youth:skill'], /역량|능력|강점/, { q: '이 활동에 도움이 될 나의 역량은 무엇인가요?', same: 'youth:skill' }]] },
    { h: '이번 신청 계획', common: false, f: [
      ['a:motive', '지원 동기', '예: 혼자 배우다 막힌 부분을 전문가에게 배우고 싶어서', ['youth:motive'], /동기/, { q: '이 사업에 지원하려는 가장 큰 이유는 무엇인가요?', same: 'youth:motive' }],
      ['a:need', '지원이 필요한 이유', '예: 교육비 부담으로 과정을 미루고 있음', ['youth:need'], /필요|이유/, { q: '지금 이 지원이 왜 필요한가요?', same: 'youth:need' }],
      ['a:plan', '활동 계획', '예: 1~2월 기초 과정, 3월 작품 제작', ['youth:plan', 'youth:goal'], /계획|일정|활동/, { q: '지원을 받으면 언제 무엇을 할 예정인가요?', same: 'youth:plan' }],
      ['a:use', '지원금 활용 계획', '예: 교육비 40만 원, 교재비 5만 원', ['youth:budget'], /지원금|활용|사용|예산/, { q: '지원금을 주로 어디에 쓸 예정인가요?', same: 'youth:budget' }],
      ['a:effect', '참여 후 기대효과', '예: 취업에 쓸 작품 3편 완성', ['youth:effect'], /효과|성과/, { q: '활동이 끝난 뒤 어떤 목표를 이루고 싶나요?', same: 'youth:effect' }],
      ['a:grow', '향후 성장 계획', '예: 작품을 모아 하반기 채용에 지원', ['youth:future'], /향후|성장|이후/, { q: '배우거나 활동한 것을 그다음에 어떻게 이어 갈 계획인가요?', same: 'youth:future' }]] },
  ],
};
const FIELD_MAP = Object.fromEntries(Object.entries(FIELDS).map(([m, gs]) => [m, gs.flatMap((g) => g.f.map(([key, label, eg, to, re, x = {}]) => ({ key, label, eg, to, re, group: g.h, common: g.common, ...x })))]));
export const fieldList = (mode) => FIELD_MAP[mode] ?? [];
export const fieldOf = (mode, key) => fieldList(mode).find((f) => f.key === key) ?? null;
// 받아오지 않는 공고 정보: 사용자가 원문을 보고 적을 수 있는 칸
export const NOTICE_FIELDS = [['amount', '지원금·지원 규모'], ['own', '자부담 조건'], ['criteria', '평가 기준'], ['documents', '제출 서류'], ['etc', '그 밖에 확인한 조건']];

export const SCOPES = Object.entries(ACTIONS).map(([k, [t]]) => [k, t]);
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
  if (a.dir.scope === 'length') a.dir.scope = 'shorter'; // STEP 10-1의 '분량 조절'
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
// 이번에 쓸 항목. 고치는 방식(보완·다듬기·분량 등)은 고른 항목만, 고르지 않았으면 글이나 초안이 있는 항목 전체
export const targets = (app) => { const p = app.assist?.dir; return !p || p.scope === 'all' ? app.items : p.scope === 'pick' || p.picks.length ? app.items.filter((it) => p.picks.includes(it.id)) : p.scope === 'focus' ? app.items : app.items.filter((it) => it.text.trim() || draftOf(it)); };
// 이 지원서에 쓰이는 칸인가: 작성할 항목(기본 항목은 이름표, 직접 넣은 질문은 낱말)과 견준다
export const usedBy = (f, app) => targets(app).filter((it) => (basicOf(it.key) ? f.to.includes(it.key) : f.re.test(`${it.title} ${str(it.q)} ${str(it.guide)}`)));

// ── 부족한 정보 질문. 이미 적은 것(추가 정보·지원서 본문·저장해 둔 상세정보·프로필)은 묻지 않는다
// conds: 공고에서 확인되는 조건 가운데 앱이 회사 정보로 확인하지 못한 것 [{ id, q, from }]
export function known(f, app, { profile, facts = [] } = {}) {
  if (extraText(app, f.key)) return 'extra';
  if (f.same && app.items.some((it) => it.key === f.same && it.text.trim())) return 'item';
  if (app.assist?.dir?.scope !== 'improve') { const l = usedBy(f, app); if (l.length && l.every((it) => !basicOf(it.key) && it.text.trim())) return 'item'; } // 불러온 양식: 쓰일 항목을 이미 다 썼다
  if (f.pf && facts.some((x) => x.id === `pf:${f.pf}`)) return 'profile';
  if (f.common && detailText(profile, f.key)) return 'detail';
  return null;
}
// 무엇부터 물을까: 꼭 써야 하는 항목 → 공고가 직접 요구하는 내용 → 실제 신청서의 질문 → 나머지. 점수가 같으면 위 목록 순서
const weigh = (f, uses, said) => uses.reduce((n, it) => Math.max(n, (it.need ? 4 : 0) + (itemSrc(it) === 'basic' ? 0 : 1) + (it.text.trim() ? 0 : 1)), 0) + (f.re.test(said) ? 2 : 0);
export function questions(app, ctx = {}) { // → [{ id, q, eg, st, text, from, field?, why }] 중요한 것부터
  const qa = isObj(app.assist?.qa) ? app.assist.qa : {}, st = (id) => (Object.hasOwn(QA_ST, qa[id]?.st ?? '') ? qa[id].st : null), out = [], conds = [];
  const said = [...(ctx.notice ?? []).map((n) => n.text), ...NOTICE_FIELDS.map(([k]) => str(app.assist?.notice?.[k])), ...formCrits(app).map((x) => x.text)].join('\n');
  for (const c of ctx.conds ?? []) conds.push({ id: c.id, q: c.q, from: c.from, eg: '예: 해당합니다. 확인서를 가지고 있습니다. / 공고 원문을 보고 확인할 예정입니다.', st: st(c.id), text: str(qa[c.id]?.text) });
  const list = fieldList(app.mode).filter((f) => f.q), order = [...list.filter((f) => !f.common), ...list.filter((f) => f.common)], asked = [];
  for (const f of order) {
    const id = `f:${f.key}`, has = known(f, app, ctx), s = st(id), uses = usedBy(f, app);
    if (has && has !== 'extra') continue;
    if (!uses.length && !has && !s) continue;
    if (has && !s) continue; // 직접 적은 칸은 다시 묻지 않는다
    asked.push({ id, q: f.q, eg: f.eg, field: f, from: uses.map((it) => it.title).join(', '), st: has ? 'answered' : s === 'answered' ? null : s, text: extraText(app, f.key), w: weigh(f, uses, said) });
  }
  asked.sort((a, b) => b.w - a.w);
  const more = moreOf(app).map((x) => ({ id: x.id, q: x.q, eg: str(x.eg), from: `AI가 더 물은 것 · ${str(x.from)}`, st: st(x.id), text: str(qa[x.id]?.text) }));
  out.push(...more, ...conds.slice(0, 2), ...asked, ...conds.slice(2)); // 자격 확인 질문이 많아도 작성 질문을 밀어내지 않게 두 개만 앞에
  const seen = new Set(out.map((x) => x.id)); // 공고가 바뀌어 지금은 묻지 않는 질문의 답도 보여 준다
  for (const [id, x] of Object.entries(qa)) if (!seen.has(id) && !id.startsWith('f:') && st(id)) out.push({ id, q: str(x.q), from: '예전 공고 조건', eg: '', st: st(id), text: str(x.text), old: true });
  return out;
}
const formCrits = (app) => (Array.isArray(app.form?.extra) ? app.form.extra : []).filter((x) => x?.k === 'crit');
const moreOf = (app) => (Array.isArray(app.assist?.more) ? app.assist.more.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.q === 'string') : []);
const plain = (t) => str(t).replace(/[^가-힣a-z0-9]/gi, '');
export function addQuestions(app, list, ctx) { // AI가 더 물은 것: 이미 묻거나 답한 질문과 같으면 버린다. 한 번에 3개, 모두 10개까지
  const a = app.assist, old = questions(app, ctx).map((x) => plain(x.q)), add = [];
  for (const x of list) { const p = plain(x.q); if (!p || add.length >= 3 || moreOf(app).length + add.length >= 10 || [...old, ...add.map((y) => plain(y.q))].some((o) => o === p || o.includes(p) || p.includes(o))) continue; add.push({ id: `ai:${p.slice(0, 40)}`, q: x.q, eg: x.eg, from: x.from }); }
  if (add.length) a.more = [...moreOf(app), ...add];
}
export function related(x, app, { profile, facts = [] } = {}) { // 질문과 관련해 이미 적어 둔 것: 사용자가 눌러야 답변 칸에 들어간다
  const f = x.field, out = [], add = (label, text) => { text = str(text).trim(); if (text && text !== str(x.text).trim() && !out.some((y) => y.text === text)) out.push({ label, text }); };
  if (!f) return out;
  add('저장해 둔 상세정보', f.common ? detailText(profile, f.key) : '');
  for (const g of fieldList(app.mode)) if (g !== f && g.to.some((k) => f.to.includes(k))) { add(`추가 정보 · ${g.label}`, extraText(app, g.key)); if (g.common) add(`상세정보 · ${g.label}`, detailText(profile, g.key)); }
  for (const it of app.items) if (it.text.trim() && (basicOf(it.key) ? f.to.includes(it.key) : f.re.test(it.title))) add(`지원서 · ${it.title}`, it.text);
  for (const p of facts) if (!p.hide && f.to.includes(p.id.replace(/^pf:/, ''))) add(`프로필 · ${p.label}`, p.value);
  return out.slice(0, 8);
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
// facts: [{ id, label, value, hide }], notice: [{ id, label, text }], url·when: 공고 주소와 조회 시각  → [{ id, type, group, label, text, on, hide, why?, where?, url?, at? }]
const PLAN = new Set(['c:entry', 'c:career', 'a:plan', 'a:ask', 'a:own', 'a:use', 'a:when', 'a:effect', 'a:hire', 'a:grow'].map((k) => `ex:${k}`));
export const isPlan = (id) => PLAN.has(id) || str(id).startsWith('calc:'); // 앞으로의 계획을 적는 칸: 이미 한 일로 쓰면 안 된다
// 받아온 공고에서 근거로 쓸 칸. 화면과 가상 AI 체험(assist-live.js)이 같이 쓴다
const NT = [['target', '지원 대상'], ['conditions', '지원 자격'], ['support', '지원 내용'], ['amount', '지원금'], ['summary', '공고 개요'], ['documents', '제출 서류'], ['howToApply', '신청 방법'], ['period', '신청 기간']];
export const noticePieces = (u) => NT.map(([k, label]) => ({ id: `notice:${k}`, label, text: String(u[k] ?? '').replace(/\r/g, '').trim() })).filter((x) => x.text);
// ── 입력값으로 계산한 값: 합계·비중·자부담 비율·줄어드는 정도. AI에게 셈을 맡기지 않고 프로그램이 계산해, 식까지 자료로 넘긴다
// 전송에서 뺀 자료(on이 아닌 것)는 쓰지 않는다. 두 수의 관계가 분명할 때만 계산하고, 애매하면 만들지 않는다
const UNIT_WON = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }, sayWon = (n) => (n >= 1e8 ? `${Math.floor(n / 1e8).toLocaleString()}억${n % 1e8 ? ` ${Math.round((n % 1e8) / 1e4).toLocaleString()}만` : ''} 원` : n % 1e4 === 0 ? `${(n / 1e4).toLocaleString()}만 원` : `${n.toLocaleString()}원`), pct = (x) => `${+x.toFixed(1)}%`;
function costs(t) { // '시제품 보완에 2,000만 원, 시험 운영 1,000만원' → [{ name, v }]
  return [...str(t).matchAll(/([^,.;·\n]*?)((?:\d[\d,]*(?:\.\d+)?\s*(?:억|천만|백만|만|천)?\s*)+)원/g)].map((m) => ({ name: m[1].replace(/^\s*중\s+/, '').replace(/^\s*(?:그리고|또한|및|와|과|을|를|은|는)\s+/, '').replace(/(?:에|으로|로|은|는|:|=)?\s*(?:약|총|현금|현물)?\s*$/, '').trim(), v: Math.round([...m[2].replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천)?/g)].reduce((n, x) => n + +x[1] * (UNIT_WON[x[2]] ?? 1), 0)) })).filter((x) => x.v >= 1000);
}
export function calcsOf(list) {
  const on = list.filter((p) => p.on && ['extra', 'answer'].includes(p.type)), get = (k) => on.find((p) => p.id === `ex:${k}`)?.text ?? '', out = [], put = (id, label, text) => out.push({ id: `calc:${id}`, label, text });
  const use = costs(get('a:use')).filter((x) => x.name && !/총|합계|전체|지원금/.test(x.name)), ask = costs(get('a:ask')), own = costs(get('a:own')), sum = use.reduce((n, x) => n + x.v, 0), grant = ask.length === 1 ? ask[0].v : ask.length ? null : sum, fit = use.length > 0 && sum === grant;
  if (use.length > 1) put('use', '지원금 쓸 곳의 합계', `${use.map((x) => `${x.name} ${sayWon(x.v)}`).join(' + ')} = ${sayWon(sum)}${grant && !fit ? `. 희망 지원금 ${sayWon(grant)}과 ${sayWon(Math.abs(grant - sum))} 차이가 나므로 확인이 필요합니다` : ''}`);
  if (use.length > 1 && fit) for (const [i, x] of use.entries()) put(`share${i}`, '지원금에서 차지하는 비중', `${x.name} ${sayWon(x.v)} ÷ ${sayWon(sum)} = ${+(x.v / sum * 100).toFixed(1) === Math.round(x.v / sum * 1000) / 10 && x.v / sum * 1000 % 1 === 0 ? '' : '약 '}${pct(x.v / sum * 100)}`);
  if (grant && own.length === 1 && (fit || !use.length)) { const all = grant + own[0].v; put('own', '총사업비와 자부담 비율', `지원금 ${sayWon(grant)} + 자부담 ${sayWon(own[0].v)} = 총사업비 ${sayWon(all)}, 자부담 비율은 ${own[0].v / all * 1000 % 1 === 0 ? '' : '약 '}${pct(own[0].v / all * 100)}`); }
  // 줄거나 느는 정도: ① 한 칸에 '40분에서 15분으로' ② 문제 칸의 지금 값과 예상 성과 칸의 목표 값(단위와 이야기가 같고, 각각 하나뿐일 때만)
  const U = '(분|시간|일|건|명|곳|개|편|회|만\\s?원|원|%)', aim = get('a:effect'), words = (t) => new Set((t.match(/[가-힣]{2,}/g) ?? []).map((w) => w.slice(0, 2)).filter((w) => !/하루|매일|시간|평균|목표|계획|이내|이하|이상|합니|있습|입니|직원|줄이|늘리/.test(w)));
  let pair = null; const m = aim.replace(/,/g, '').match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}에서\\s*(\\d+(?:\\.\\d+)?)\\s*${U}\\s*(이내|이하|이상)?`));
  if (m && m[2] === m[4]) pair = { a: +m[1], b: +m[3], u: m[2], lim: m[5] ?? '' };
  else if (!m && aim) {
    const goal = [...aim.replace(/,/g, '').matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}\\s*(이내|이하|까지|으로|로|이상)?`, 'g'))];
    if (goal.length === 1) { const g = goal[0], near = words(aim), nows = ['c:problem', 'a:hard', 'a:before', 'c:dev', 'c:result', 'c:now'].flatMap((k) => { const t = get(k); return [...words(t)].some((w) => near.has(w)) ? [...t.replace(/,/g, '').matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}`, 'g'))].filter((x) => x[2] === g[2]).map((x) => +x[1]) : []; }), one = [...new Set(nows)]; if (one.length === 1) pair = { a: one[0], b: +g[1], u: g[2], lim: /이내|이하|이상/.test(g[3] ?? '') ? g[3] : '' }; }
  }
  if (pair && pair.a > 0 && pair.a !== pair.b) {
    const { a, b, u, lim } = pair, gap = +Math.abs(a - b).toFixed(2);
    if (b < a && u !== '%') put('cut', '목표를 이루면 줄어드는 정도', `지금 ${a}${u}에서 목표 ${b}${u}${/이내|이하/.test(lim) ? ` ${lim}` : ''}: (${a}${u} - ${b}${u}) ÷ ${a}${u} = ${gap / a * 1000 % 1 < 1e-9 ? '' : '약 '}${pct(gap / a * 100)}${/이내|이하/.test(lim) ? ' 이상' : ''} 감소, 줄어드는 양은 ${gap}${u}${/이내|이하/.test(lim) ? ' 이상' : ''}`);
    else if (b > a && u !== '%') put('grow', '목표를 이루면 늘어나는 정도', `지금 ${a}${u}에서 목표 ${b}${u}: ${b}${u} - ${a}${u} = ${gap}${u} 증가, ${b}${u} ÷ ${a}${u} = ${Number.isInteger(b / a) ? '' : '약 '}${+(b / a).toFixed(1)}배`);
  }
  return out;
}
export function pieces(app, { facts = [], notice = [], conds = [], url, when } = {}) {
  const a = app.assist, out = [], act = a?.dir?.scope, add = (id, type, group, label, text, hide = false, x = {}) => {
    text = str(text).trim();
    if (!text) return;
    const hit = ['notice', 'file'].includes(type) ? null : privacyHit(text), off = hide || !!hit || !!x.far;
    out.push({ id, type, group, label, text, hide: hide || !!hit, why: hit ? `${hit}로 보이는 내용` : hide ? '민감할 수 있는 정보' : x.far ? '이번에 쓸 항목과 관련 없음' : '', on: hit === '주민등록번호' ? false : typeof a?.use?.[id] === 'boolean' ? a.use[id] : !off, locked: hit === '주민등록번호', ...(x.where ? { where: x.where } : {}), ...(x.url ? { url: x.url } : {}), ...(x.at ? { at: x.at } : {}) });
  };
  for (const n of notice) add(n.id, 'notice', '공고 정보', n.label, n.text, false, { url, at: when });
  for (const [i, x] of (Array.isArray(app.form?.extra) ? app.form.extra : []).entries()) if (x?.k === 'crit') add(`fm:${i}`, 'file', '불러온 양식', '평가 기준', `${str(x.text)}${x.score ? ` (${x.score}점)` : ''}`, false, { where: x.page ? `${x.page}쪽` : '' });
  for (const [k, t] of NOTICE_FIELDS) add(`nt:${k}`, 'typed', '공고를 보고 내가 적은 내용', t, a?.notice?.[k], false, { url });
  for (const f of facts) add(f.id, 'profile', '프로필', f.label, f.value, f.hide);
  // 이번에 쓸 항목에 직접 쓰이는 칸과, 그 칸과 쓰이는 곳이 겹치는 칸, 이 지원서용으로 적은 계획은 고른 채로 둔다. 나머지는 꺼 둔다(사용자가 켤 수 있다)
  const fields = fieldList(app.mode), near = new Set(fields.filter((f) => usedBy(f, app).length).flatMap((f) => f.to));
  for (const f of fields) add(`ex:${f.key}`, 'extra', '추가 정보', f.label, a?.extra?.[f.key], false, { far: f.common && !usedBy(f, app).length && !f.to.some((k) => near.has(k)), at: a?.qa?.[`f:${f.key}`]?.at });
  for (const q of questions(app, { conds })) if (!q.field && q.st === 'answered') add(`qa:${q.id}`, 'answer', '질문에 대한 답변', q.q, q.text, false, { at: a.qa[q.id]?.at });
  for (const it of targets(app)) add(`it:${it.id}`, 'mine', '지원서에 이미 쓴 글', it.title || '제목 없음', it.text);
  if (ACTIONS[act]?.[2]) for (const it of targets(app)) if (!it.text.trim() && draftOf(it)) add(`dr:${it.id}`, 'draft', '다시 쓸 초안', it.title || '제목 없음', draftOf(it).parts.filter(usable).map((p) => p.text.trim()).join('\n'));
  for (const it of targets(app)) if (!basicOf(it.key) && !isBasicInfo(it) && (it.q || it.guide)) add(`fq:${it.id}`, 'file', '신청서 질문과 작성 안내', it.title || '제목 없음', [it.q, it.guide].filter(Boolean).join('\n'), false, { where: it.from?.page ? `${it.from.page}쪽` : '' });
  for (const c of calcsOf(out)) add(c.id, 'calc', '입력값으로 계산한 값', c.label, c.text);
  add('dir:note', 'typed', '작성 요청', '추가 요청사항', a?.dir?.note);
  return out;
}

// ── 초안과 근거
export const BASIS_NAME = { notice: '수집된 공고 정보(요약)', extra: '사용자 추가 답변', answer: '사용자 추가 답변', file: '첨부파일', mine: '기존 지원서 내용', calc: '입력값으로 계산한 값', typed: '내가 적은 내용' };
// 근거의 종류를 화면에 쓰는 이름으로. 공고 원문을 보고 옮겨 적은 것과 받아온 공고 정보를 나눈다
export const basisName = (b, mode) => (b.type === 'calc' ? BASIS_NAME.calc : str(b.ref).startsWith('nt:') ? '공고 원문을 보고 내가 옮긴 내용' : str(b.ref).startsWith('fq:') ? '신청서 작성 안내' : str(b.ref).startsWith('fm:') ? '신청서 평가 기준' : b.type === 'profile' ? `${mode} 프로필` : isPlan(b.ref) ? '사용자 추가 답변 · 앞으로의 계획' : BASIS_NAME[b.type] ?? '출처 모름');
// 자료 안의 위치. 쪽수는 파일에서 읽은 것만 쓰고, 없으면 어느 칸인지로 알려 준다
export const basisPlace = (b, mode) => { const t = str(b.label), r = str(b.ref); return str(b.where) || (r.startsWith('nt:') ? `1단계 '내가 입력'의 ${t} 칸` : b.type === 'notice' ? `공고 정보의 ${t} 칸` : b.type === 'profile' ? `${mode} 프로필의 ${t} 칸` : r.startsWith('ex:') ? `추가 정보의 ${t} 칸` : r.startsWith('qa:') ? '추가 질문의 답변' : r.startsWith('it:') ? `지원서의 '${t}' 항목` : ''); };
// 근거 문장 가운데 초안 문장에도 나오는 말(글자가 같은 부분만). 뜻이 같은지는 판단하지 않는다
export function usedWords(text, quote) {
  const t = flat(text), out = [];
  for (const w of flat(quote).split(' ').map((x) => x.replace(/^[^가-힣A-Za-z0-9]+|[^가-힣A-Za-z0-9%]+$/g, ''))) for (let n = w.length; n >= (/^\d/.test(w) ? 1 : 2); n--) { const x = w.slice(0, n); if (t.includes(x)) { if (!/^(?:있는|하는|합니다|있습니다|습니다|그리고|수를|것을|입니다)$/.test(x) && !out.includes(x)) out.push(x); break; } }
  return out.slice(0, 8);
}
export const BASIS_NOTE = { notice: '받아온 공고 글에서 가져온 문장입니다. 제출 전 원문을 확인해 주세요.', file: '첨부파일에서 가져온 문장입니다. 제출 전 원본을 확인해 주세요.' };
BASIS_NOTE.calc = '적어 주신 값으로 프로그램이 계산했습니다. 원래 값이 바뀌면 계산도 달라집니다.';
export const basisNote = (type) => BASIS_NOTE[type] ?? '사용자가 직접 제공한 정보입니다. 외부에서 확인된 자료가 아닙니다.';
export const PART_KIND = { ai: 'AI 초안', check: '추가 확인 필요', missing: '정보 부족 · 작성하지 못함' };
export function draftOf(it) { // 알아볼 수 있는 초안만. 모양이 틀리면 화면에 쓰지 않고 저장본에 그대로 둔다
  const d = it.draft;
  return isObj(d) && ['ai', 'sample'].includes(d.by) && Array.isArray(d.parts) && (d.parts.length || (Array.isArray(d.cut) && d.cut.length)) && d.parts.every((p) => isObj(p) && typeof p.id === 'string' && Object.hasOwn(PART_KIND, p.kind ?? '') && typeof p.text === 'string') ? d : null;
}
const flat = (t) => str(t).normalize('NFC').replace(/\s+/g, ' ').trim();
export const basisOf = (p) => (Array.isArray(p.basis) ? p.basis.filter((b) => isObj(b) && str(b.quote).trim()) : []);
// 근거 문장이 실제 자료에 있는지 글자로 견준다. list: pieces()의 결과
export const basisFound = (b, list) => { const x = list.find((y) => y.id === b.ref); return !!x && flat(x.text).includes(flat(b.quote)); };
// 근거에 없는 숫자(출처 없는 수치). 돈·비율 단위가 다르면(40분 → 40%, 3천만 → 3억) 숫자가 같아도 다른 것으로 본다
const nums = (t) => [...str(t).normalize('NFC').replace(/(\d),(?=\d{3})/g, '$1').matchAll(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천|%|퍼센트)?/g)].map((m) => ({ n: m[1], u: m[2] === '퍼센트' ? '%' : m[2] ?? '' }));
export const strayNumbers = (p) => {
  const has = new Set(basisOf(p).flatMap((b) => nums(b.quote)).map((x) => `${+x.n}${x.u}`));
  return [...new Set(nums(p.text).filter((x) => !has.has(`${+x.n}${x.u}`)).map((x) => `${x.n}${x.u}`))];
};
// 근거에 없는 주장: 자주 지어내는 이야기가 문장에는 있고 연결된 근거에는 없는 경우
const CLAIMS = [['특허', /특허|실용신안/], ['인증', /인증|이노비즈|ISO/], ['수상', /수상|최우수|우수상|입선|장려상/], ['투자 유치', /투자.{0,4}(?:유치|받)/], ['계약·거래', /계약|수주|납품|거래처|협약|MOU/i], ['매출', /매출/], ['고객·이용자', /고객사|이용자|회원|가입자|고객\s?(?:수|\d)|\d\s*(?:명|곳|개)의?\s*고객/], ['직원·고용', /고용|채용|직원\s?(?:수|\d)|\d\s*명의?\s*(?:임직원|직원|근로자)/], ['시장점유율', /점유율/], ['성장률', /성장률|증가율|신장률|배\s?(?:이상\s?)?(?:성장|증가)/], ['전문가·외부 평가', /전문가|호평|극찬|(?:업계|시장|기관|고객).{0,8}(?:인정받|평가받|주목받)/], ['경력·활동', /인턴|아르바이트|대외활동|동아리|봉사|프로젝트|자격증/], ['집안·경제 사정', /가정\s?형편|집안|생계|한부모|저소득|빚|부채|경제적.{0,6}(?:어려|곤란|부담)/], ['통계·조사', /통계|조사에 따르면|보고서에 따르면|연구\s?결과/], ['어림한 양', /수십|수백|수천|수만|대다수|절반/]];
const DONE = /(?:달성|확보|기록|체결|수주|획득|유치|출시|채용|완료|돌파|증가|개발|완성|취득|합격)(?:하였|했|됐|되었)/;
const PROMISE = /(?:선정|합격)(?:될|이|을|에)?\s*(?:것|가능성|확실|확신|보장|유력)|(?:신청\s?)?자격(?:을|요건을|조건을)?\s*(?:모두\s*|완전히\s*)?(?:충족|갖추|만족)|지원\s?대상에\s*(?:해당|부합)/;
const HYPE = /혁신적|획기적|패러다임|시너지|극대화|선도(?:하|적)|세계\s?최초|국내\s?최초|유일(?:한|하게)|독보적|완벽한/;
// ── 뜻이 바뀐 숫자: 숫자가 자료에 있어도 계획 → 실적, 다른 대상, 다른 단위면 알린다. 글자로 짐작하는 것이라 놓치거나 잘못 짚을 수 있다
const PLANNED = /계획|예정|목표|향후|앞으로|예상|희망|하려|려고|겠|할\s?것|내년|추진할|전망/, NOWISH = /[했었았였됐]|현재|지금|이미|고\s?있(?:습|으|고|다|는)|보유/;
const ABOUT = [['직원', /직원|고용|채용|인력|근로자|일자리/], ['매출', /매출|판매액/], ['고객', /고객|이용자|회원|사용자|가입자|구독/], ['매장', /매장|점포|지점/], ['투자', /투자/], ['특허', /특허|출원|실용신안/], ['인증', /인증/], ['수상', /수상|우수상|장려상|대상\s?수상/], ['계약', /계약|수주|납품|거래처/], ['점유율', /점유율/], ['성장률', /성장률|증가율/], ['지원금', /지원금|사업비|보조금|자부담/], ['경험', /봉사|인턴|아르바이트|동아리|프로젝트|교육|근무/]];
const about = (t) => ABOUT.filter(([, re]) => re.test(t)).map(([n]) => n);
const UNIT = { 인: '명', 곳: '개', 군데: '개', 퍼센트: '%' };
export function numFacts(text, label = '', planned = false) { // → [{ n, u, c(세는 말), about[], plan, now }]
  const out = [];
  for (const x of str(text).normalize('NFC').replace(/\d{4}\s?[.\-/]\s?\d{1,2}(?:\s?[.\-/]\s?\d{1,2})?\.?/g, ' ').replace(/(\d),(?=\d{3})/g, '$1').split(/[,;\n]|(?<=[.?!])\s|(?<=[가-힣](?:고|며|지만))\s+(?!있|싶)/)) for (const m of x.matchAll(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천|%|퍼센트)?\s*(개월|시간|군데|명|인|개|곳|건|원|년|월|일|회|편|배|위|분|초|세|점|대|종|주|차)?/g)) {
    if (/^(?:월|일|차)$/.test(m[3] ?? '') || (+m[1] >= 1900 && +m[1] <= 2100 && (!m[3] || m[3] === '년'))) continue; // 날짜는 견주지 않는다
    const a = about(x); out.push({ n: +m[1], u: UNIT[m[2]] ?? m[2] ?? '', c: UNIT[m[3]] ?? m[3] ?? '', about: a.length ? a : about(label), plan: PLANNED.test(x) || (planned && !NOWISH.test(x)), now: !PLANNED.test(x) && NOWISH.test(x), raw: m[0].trim() });
  }
  return out;
}
function twisted(p) { // 연결된 근거와 숫자는 같은데 뜻이 다른 곳
  const src = basisOf(p).flatMap((b) => numFacts(b.quote, b.label, isPlan(b.ref))), out = [];
  for (const x of numFacts(p.text)) {
    const same = src.filter((y) => y.n === x.n && y.u === x.u);
    if (!same.length) continue; // 자료에 없는 숫자는 strayNumbers가 알린다
    const unit = same.filter((y) => !y.c || !x.c || y.c === x.c), topic = unit.filter((y) => !y.about.length || !x.about.length || y.about.some((a) => x.about.includes(a)));
    if (!unit.length) out.push(`숫자 ${x.raw}의 단위가 자료(${same[0].raw})와 다릅니다`);
    else if (!topic.length) out.push(`숫자 ${x.raw}은(는) 자료에서 '${unit[0].about.join('·')}' 이야기인데 이 문장은 '${x.about.join('·')}' 이야기입니다. 숫자가 같아도 뜻이 다를 수 있습니다`);
    else if (x.now && topic.every((y) => y.plan)) out.push(`자료에는 계획·목표로 적힌 숫자(${x.raw})를 이미 이룬 것처럼 썼을 수 있습니다`);
  }
  return out;
}
const WON = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 };
export function versus(text, list) { // 프로필에 적힌 값과 다른 현재 값. 연도나 기준이 다르면 맞을 수도 있으므로 '다릅니다'까지만 말한다
  const pf = (k) => str(list.find((x) => x.id === `pf:${k}`)?.text), first = (t) => t.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0], out = [];
  for (const raw of str(text).normalize('NFC').replace(/(\d),(?=\d{3})/g, '$1').split(/[,;\n]|(?<=[.?!])\s|(?<=[가-힣](?:고|며|지만))\s+(?!있|싶)/)) {
    if (PLANNED.test(raw)) continue;
    const emp = raw.match(/직원(?:은|이|\s?수는?)?\s*(?:모두|총|현재)?\s*(\d+)\s*명(?!\s*(?:이하|미만|이상))/) ?? raw.match(/(\d+)\s*명의?\s*(?:임직원|직원|근로자)/), e = first(pf('biz:employees'));
    if (emp && e && +emp[1] !== +e) out.push(`직원 ${emp[1]}명이라고 썼지만 프로필의 직원 수는 ${pf('biz:employees')}입니다`);
    const made = raw.match(/(\d{4})년(?:에|도에?)?\s*(?:\d+월에?\s*)?(?:설립|창업)/), f = first(pf('biz:founded'));
    if (made && f && made[1] !== f) out.push(`설립연도를 ${made[1]}년으로 썼지만 프로필은 ${pf('biz:founded')}입니다`);
    const won = (t) => { const m = t.match(/(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천)\s*원?/); return m ? Math.round(+m[1] * WON[m[2]]) : null; }, sale = raw.match(/매출액?(?:은|이)?\s*(?:약|총)?\s*(\d+(?:\.\d+)?\s*(?:억|천만|백만|만|천))/), s = won(pf('biz:revenue'));
    if (sale && s && won(sale[1]) !== s) out.push(`매출을 ${sale[1]} 원으로 썼지만 프로필의 매출액은 ${pf('biz:revenue')}입니다(연도가 다르면 맞을 수 있습니다)`);
    const age = raw.match(/만?\s*(\d{1,2})\s*(?:세|살)(?!\s*(?:이하|미만|이상|~|까지))/), g = first(pf('age'));
    if (age && g && age[1] !== g) out.push(`나이를 ${age[1]}세로 썼지만 프로필은 ${pf('age')}입니다`);
  }
  return out;
}
export const pairs = (t) => { const x = flat(t).replace(/[\s.,·]/g, ''); return new Set(Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2))); };
const cover = (t, by) => { const x = pairs(t), y = pairs(by); let n = 0; for (const g of x) if (y.has(g)) n++; return x.size ? n / x.size : 0; };
export function drifted(p) { // 고친 문장이 연결된 근거에서 멀어졌는가: 처음 글보다 겹치는 글자가 크게 줄었을 때
  if (!isEdited(p) || !basisOf(p).length) return false;
  const said = basisOf(p).map((b) => b.quote).join(' '), was = cover(p.was, said), now = cover(p.text, said);
  return now < 0.12 || now < was * 0.5;
}
export const freshNumbers = (p) => { if (!isEdited(p)) return []; const was = new Set(nums(p.was).map((x) => `${+x.n}${x.u}`)); return strayNumbers(p).filter((x) => !was.has(x.replace(/^\d+(?:\.\d+)?/, (n) => String(+n)))); }; // 내가 고치면서 새로 넣은 숫자
export function risks(p, list = []) { // 프로그램이 글자로 찾은 확인할 점. 여기에 안 걸려도 사실이라는 뜻은 아니다
  if (p.kind === 'missing') return [];
  if (p.mine) return [...versus(p.text, list), ...(PROMISE.test(p.text) ? ['자격 충족이나 선정 가능성을 단정한 표현이 있습니다'] : [])];
  const bs = basisOf(p), said = bs.map((b) => b.quote).join('\n'), t = p.text, out = [];
  for (const [name, re] of CLAIMS) if (re.test(t) && !re.test(said)) out.push(`근거에 없는 이야기: ${name}`);
  if (DONE.test(t) && bs.length && bs.every((b) => isPlan(b.ref))) out.push('앞으로의 계획을 이미 한 일처럼 썼을 수 있습니다');
  else if (bs.length && bs.every((b) => isPlan(b.ref) && !/현재|지금/.test(b.quote)) && /(?:고\s?있습니다|[했었았였됐]습니다)/.test(t) && !/계획|목표|예정|겠|하고자|려고|희망/.test(t)) out.push('계획으로 적은 자료를 지금의 사실처럼 썼을 수 있습니다');
  for (const [name, re] of CLAIMS.slice(0, 3)) if (re.test(t) && !/없|않/.test(t) && bs.some((b) => (re.test(b.quote) || re.test(str(b.label))) && /없음|없습|않|준비\s?중|미보유/.test(b.quote))) out.push(`자료에는 ${name}이(가) 없거나 준비 중이라고 적혀 있습니다`);
  if (/특허/.test(t) && /등록|보유/.test(t) && /출원/.test(said) && !/등록/.test(said)) out.push('자료에는 특허 출원으로 적혀 있는데 등록·보유로 썼습니다');
  out.push(...twisted(p), ...versus(t, list));
  if (drifted(p)) out.push('고친 문장이 연결된 근거와 맞는지 알기 어렵습니다. 근거를 다시 확인해 주세요');
  if (PROMISE.test(t)) out.push('자격 충족이나 선정 가능성을 단정한 표현이 있습니다');
  if (HYPE.test(t) && !HYPE.test(said)) out.push(`과장으로 보일 수 있는 표현: ${t.match(HYPE)[0]}`);
  if (/https?:\/\/|www\./i.test(t) && !(t.match(/(?:https?:\/\/|www\.)[^\s)]+/gi) ?? []).every((u) => said.includes(u))) out.push('근거에 없는 인터넷 주소가 있습니다');
  if (bs.length && bs.every((b) => str(b.ref).startsWith('fq:'))) out.push('신청서 질문만 근거로 달려 있습니다');
  return [...new Set(out)];
}
export const needCheck = (p, list) => (p.mine ? risks(p, list).length > 0 : p.kind === 'check' || (p.kind === 'ai' && (!basisOf(p).length || basisOf(p).some((b) => !basisFound(b, list)) || strayNumbers(p).length > 0 || risks(p, list).length > 0)));
// 문장의 상태 하나. 'ok'도 자료에 근거 문장이 있다는 뜻일 뿐, 사실임을 확인했다는 뜻이 아니다
export const PART_ST = { ok: ['✓', '입력 자료에서 근거 확인'], mine: ['✎', '직접 작성'], idea: ['💡', 'AI 작성 제안'], edited: ['✎', '내가 고친 초안'], check: ['!', '추가 확인 필요'], missing: ['–', '정보 부족'] };
export const partState = (p, list) => (p.kind === 'missing' ? 'missing' : p.idea && !isEdited(p) ? 'idea' : needCheck(p, list) ? 'check' : p.mine ? 'mine' : isEdited(p) ? 'edited' : 'ok');
export function candidates(p, list) { // 이 문장의 근거가 될 만한 자료: 같은 숫자나 같은 말이 있는 줄. 사용자가 눌러야 연결된다
  const have = new Set(basisOf(p).map((b) => `${b.ref}|${flat(b.quote)}`)), want = new Set(strayNumbers(p)), out = [];
  for (const x of list) if (!/^(?:fq|fm|dir|dr|it):/.test(x.id) && !x.locked) for (const q of x.text.split(/\n|(?<=[.?!])\s+/).map((t) => t.trim()).filter(Boolean)) {
    if (have.has(`${x.id}|${flat(q)}`)) continue;
    const hit = nums(q).filter((n) => want.has(`${n.n}${n.u}`)).length, w = hit * 0.5 + cover(p.text, q);
    if (w >= 0.3) out.push({ w, ref: x.id, type: x.type, label: x.label, quote: q, ...(x.where ? { where: x.where } : {}), ...(x.url ? { url: x.url } : {}), ...(x.at ? { at: x.at } : {}) });
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 3).map(({ w, ...x }) => x);
}

// ── 문장 단위로 고치기: 추가·삭제·순서. 지운 문장과 다시 쓰기 전 문장은 draft.cut에 남긴다(최근 30개)
export function addPart(d, after, text, newId, now) { const p = { id: newId('p:'), kind: 'ai', mine: true, text, basis: [], at: now }; d.parts.splice(after ? d.parts.findIndex((x) => x.id === after) + 1 : d.parts.length, 0, p); return p; }
export const cutsOf = (d) => (Array.isArray(d?.cut) ? d.cut.filter((p) => isObj(p) && typeof p.id === 'string' && typeof p.text === 'string') : []);
export function cutPart(d, id, now, why = '지움') { const i = d.parts.findIndex((x) => x.id === id); if (i < 0) return -1; const [p] = d.parts.splice(i, 1); d.cut = [{ ...p, cutAt: now, why, no: i }, ...cutsOf(d)].slice(0, 30); return i; }
export function uncutPart(d, id) { const x = cutsOf(d).find((y) => y.id === id); if (!x) return null; const { cutAt, why, no, ...p } = x; d.cut = cutsOf(d).filter((y) => y !== x); d.parts.splice(Math.min(Number(no) || 0, d.parts.length), 0, p); return p; }
export function movePart(d, id, step) { const i = d.parts.findIndex((x) => x.id === id), j = i + step; if (i < 0 || j < 0 || j >= d.parts.length) return false; [d.parts[i], d.parts[j]] = [d.parts[j], d.parts[i]]; return true; }
export const usable = (p) => p.kind !== 'missing' && !!p.text.trim(); // 작성하지 못한 내용은 본문에 넣지 않는다

// 다시 만들기 전에 지금 초안을 남긴다 / 남긴 초안을 다시 꺼낸다(지금 초안과 자리를 바꾼다)
export const oldsOf = (it) => (Array.isArray(it.olds) ? it.olds.filter((d) => draftOf({ draft: d })) : []);
export const keepDraft = (it) => { if (draftOf(it)) it.olds = [it.draft, ...oldsOf(it)].slice(0, OLD_MAX); };
export function backDraft(it, id) { const d = oldsOf(it).find((x) => x.id === id); if (!d) return false; it.olds = [...(draftOf(it) ? [it.draft] : []), ...oldsOf(it).filter((x) => x !== d)].slice(0, OLD_MAX); it.draft = d; return true; }
export const lacking = (app) => app.items.filter((it) => it.need && !it.text.trim()); // 꼭 써야 하는데 본문이 빈 항목

// ── 본문 바꾸기: 바꾸기 직전 글을 past에 남긴다. 넣은 글은 근거와 함께 초안에 그대로 둔다
export function keepPast(it, why, newId, now) {
  if (!it.text.trim()) return null;
  const x = { id: newId('h:'), at: now, why, text: it.text, ...(linksOf(it).length ? { links: linksOf(it) } : {}) };
  it.past = [x, ...pastOf(it)].slice(0, PAST_MAX);
  return x;
}
// 본문에 넣은 문장이 어떤 근거로 쓰였는지: items[].links[{ id, text, kind, mine?, edited?, note?, idea?, basis[], by, at }]. 본문 글에는 섞지 않는다
export const linksOf = (it) => (Array.isArray(it.links) ? it.links.filter((x) => isObj(x) && typeof x.text === 'string' && x.text) : []);
const linkOf = (p, by, now) => ({ id: p.id, text: p.text.trim(), kind: p.kind, by, at: now, ...(p.mine ? { mine: true } : {}), ...(isEdited(p) ? { was: p.was } : {}), ...(p.idea ? { idea: true } : {}), ...(p.note ? { note: p.note } : {}), basis: basisOf(p) });
export const pastOf = (it) => (Array.isArray(it.past) ? it.past.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.text === 'string') : []);
// 이미 본문에 있는 문장인가: 띄어쓰기만 다른 것도 같은 문장으로 본다
const tight = (t) => str(t).normalize('NFC').replace(/\s+/g, '');
export const inBody = (it, text) => { const t = tight(text); return !!t && tight(it.text).includes(t); };
export const nearBody = (it, text) => { const x = pairs(text); return !inBody(it, text) && x.size >= 12 && it.text.split(/(?<=[.?!])\s+|\n/).some((s) => { const y = pairs(s); let n = 0; for (const g of x) if (y.has(g)) n++; return 2 * n / (x.size + y.size) >= 0.8; }); };
// 초안 전체의 상태를 한눈에: 정보가 모자라 비었거나 빠진 내용이 있는 항목은 '작성 완료'로 세지 않는다
export function draftState(it, list) { // → { k:'done'|'lack'|'over'|'none', check, used, n(글자 수를 셀 글) }
  const ps = draftOf(it)?.parts ?? [], ok = ps.filter(usable), body = it.text.trim(), lack = ps.some((p) => p.kind === 'missing' && p.text.trim()), text = body || ok.map((p) => p.text.trim()).join('\n');
  return { k: !text ? (draftOf(it) ? 'lack' : 'none') : lack ? 'lack' : measure(it, text).over ? 'over' : 'done', empty: !text, check: ok.filter((p) => needCheck(p, list)).length, used: ok.filter((p) => inBody(it, p.text)).length, text };
}
export function draftSum(app, list) {
  const l = app.items.filter((it) => !isBasicInfo(it) && (it.need || !it.opt || it.text.trim() || draftOf(it))).map((it) => draftState(it, list)), n = (k) => l.filter((x) => x.k === k).length;
  return { total: l.length, done: n('done'), lack: n('lack'), over: n('over'), none: n('none'), check: l.reduce((s, x) => s + x.check, 0), used: l.filter((x) => x.used).length };
}
export function applyDraft(it, ids, how, newId, now) { // how: 'add'(뒤에 이어 붙이기. 이미 본문에 있는 문장은 다시 넣지 않는다) | 'swap'(바꾸기). 바뀐 것이 있으면 true
  const parts = (draftOf(it)?.parts ?? []).filter((p) => ids.includes(p.id) && usable(p) && (how !== 'add' || !inBody(it, p.text))), text = parts.map((p) => p.text.trim()).join('\n');
  if (!text) return false;
  const was = it.text, next = how === 'add' && was.trim() ? `${was.trimEnd()}\n${text}` : text;
  if (next === was) return false;
  keepPast(it, '초안 반영 전', newId, now);
  const fresh = parts.map((p) => linkOf(p, it.draft.by, now)), old = linksOf(it);
  it.text = next;
  it.undo = { text: was, after: next, at: now, ...(old.length ? { links: old } : {}) };
  it.links = [...(how === 'add' ? old.filter((x) => !fresh.some((y) => y.text === x.text)) : []), ...fresh].slice(-200);
  for (const p of parts) p.used = now;
  return true;
}
export function undoDraft(it, newId, now) { // 반영 취소. 반영한 뒤 더 고친 글은 past에 남긴다
  if (!isObj(it.undo) || typeof it.undo.text !== 'string') return false;
  if (it.text !== it.undo.text) keepPast(it, '반영 취소 전', newId, now);
  it.text = it.undo.text; if (Array.isArray(it.links)) it.links = Array.isArray(it.undo.links) ? it.undo.links : []; it.undo = null;
  for (const p of draftOf(it)?.parts ?? []) p.used = null;
  return true;
}
export function restorePast(it, id, newId, now) {
  const x = pastOf(it).find((y) => y.id === id);
  if (!x || x.text === it.text) return false;
  const { text, links } = x;
  keepPast(it, '이전 내용 복구 전', newId, now);
  it.text = text; it.undo = null; for (const p of draftOf(it)?.parts ?? []) if (p.used && !inBody(it, p.text)) p.used = null; if (Array.isArray(it.links) || links) it.links = Array.isArray(links) ? links : [];
  return true;
}
export function editPart(p, text, now) { // 초안 고치기: 처음 글(was)을 남겨 'AI가 쓴 것'과 '내가 고친 것'을 구분한다
  const first = typeof p.was === 'string' ? p.was : p.text;
  if (p.mine) { p.text = text; if (now) p.at = now; return; } // 내가 쓴 문장은 '처음 초안'이 없다
  p.text = text; p.was = text === first ? null : first; if (now) p.at = now;
}
export const isEdited = (p) => typeof p.was === 'string';
