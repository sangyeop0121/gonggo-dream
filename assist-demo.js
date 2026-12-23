// AI 지원서 작성 체험에 쓰는 가상 자료. 실제 회사·사람·공고가 아니며, 아래 초안은 사람이 미리 써 둔 예시다(실시간 AI 결과가 아님).
// 체험은 화면 안에서만 움직이고 저장하지 않는다. 사용자의 프로필·지원서와 섞지 않고, 사용자가 넣은 정보에 이 예시를 붙이지 않는다.
// 근거(basis)의 quote는 같은 자료(ref)에 글자 그대로 있어야 한다. 모양은 assist.js에 적어 둔 것과 같다.

export const DEMO_NOTE = '기능 체험을 위해 준비된 예시 결과입니다. 실시간 AI 생성 결과가 아닙니다.';
const b = (ref, type, label, quote) => ({ ref, type, label, quote });
const at = '2026-12-22T00:00:00.000Z';
const draft = (key, parts) => ({ id: `d:${key}`, by: 'sample', at, parts: parts.map(([kind, text, ...rest], i) => ({ id: `${key}-${i}`, kind, text, ...(typeof rest[0] === 'string' ? { note: rest.shift() } : {}), basis: rest })) });

export const DEMOS = {
  기업: {
    who: '(가상) 바로재고랩', judge: { status: '적합 후보', reasons: ['가상 공고의 지역·업력·규모 조건과 맞는 것으로 꾸민 예시입니다.'] },
    notice: { title: '(가상) 2027년 소규모 매장 디지털 제품 개발 지원사업', agency: '가상 소상공인지원센터', operator: '가상 디지털전환팀', target: '창업 7년 이내 소기업', conditions: '필수: 매장용 디지털 제품을 개발하는 기업',
      support: '시제품 제작비와 시험 운영비 지원', amount: '기업당 최대 3,000만 원(가상 금액)', summary: '소규모 매장이 쓰는 디지털 제품의 시제품 제작과 시험 운영을 지원합니다. 총 사업비의 20% 이상은 기업이 부담해야 합니다.',
      documents: '신청서, 사업계획서(가상 예시)', howToApply: '온라인 신청(가상 예시)', start: '2027-01-11', end: '2027-02-12', period: '2027-01-11 ~ 2027-02-12', virtual: true },
    facts: [['biz:name', '기업명', '바로재고랩'], ['biz:region', '소재지', '경기 안산'], ['biz:founded', '설립연도', '2024년'], ['biz:size', '기업 규모', '소기업'], ['biz:industry', '주업종 및 부업종', '주업종: 소프트웨어 개발'], ['biz:revenue', '매출액', '1.2억 원'], ['biz:employees', '직원 수', '4명']],
    extra: { 'c:about': '소규모 매장의 재고 확인을 돕는 앱을 만드는 회사입니다.', 'c:problem': '직원이 매일 손으로 재고를 세느라 하루 40분을 씁니다.', 'c:feature': '선반 사진을 찍으면 남은 물건 수를 세어 줍니다.', 'c:diff': '바코드 장비를 따로 사지 않아도 됩니다.', 'c:dev': '시제품을 만들어 협력 매장 3곳에서 시험하고 있습니다.', 'a:why': '시제품을 정식 제품으로 완성하고 싶습니다.', 'a:use': '시제품 보완에 2,000만 원, 매장 시험 운영에 1,000만 원을 쓸 계획입니다.', 'a:ask': '3,000만 원', 'a:own': '현금 750만 원' },
    qa: { 'f:a:when': { st: 'undecided', q: '구체적인 사업 추진 기간이 정해져 있나요?' }, 'f:a:effect': { st: 'later', q: '사업이 끝나면 무엇이 얼마나 달라지나요?' }, 'cond:demo': { st: 'answered', q: "공고 조건: '총 사업비의 20% 이상은 기업이 부담해야 합니다.' 부담할 수 있나요?", text: '현금 750만 원을 부담할 수 있습니다.' } },
    conds: [{ id: 'cond:demo', q: "공고 조건: '총 사업비의 20% 이상은 기업이 부담해야 합니다.' 부담할 수 있나요?", from: '공고 개요에 있는 조건' }],
    dir: { scope: 'all', picks: [], style: ['formal'], note: '사업의 실현 가능성을 중심으로 작성해 주세요.' },
    items: [
      ['biz:problem', '해결하고자 하는 문제', 300, '매장 직원들이 재고를 세는 데 시간을 많이 씁니다.', draft('biz:problem', [
        ['ai', '소규모 매장에서는 직원이 매일 손으로 재고를 세며 하루 40분을 쓰고 있습니다.', b('ex:c:problem', 'extra', '해결하려는 문제', '직원이 매일 손으로 재고를 세느라 하루 40분을 씁니다.')],
        ['check', '이 문제는 많은 동네 매장이 함께 겪고 있습니다.', '얼마나 많은 매장이 겪는지 보여 줄 통계와 출처가 필요합니다.']])],
      ['biz:product', '제품 및 서비스 소개', 400, '', draft('biz:product', [
        ['ai', '바로재고랩의 앱은 선반 사진을 찍으면 남은 물건 수를 세어 주는 서비스입니다.', b('pf:biz:name', 'profile', '기업명', '바로재고랩'), b('ex:c:feature', 'extra', '제품 및 서비스의 특징', '선반 사진을 찍으면 남은 물건 수를 세어 줍니다.')],
        ['ai', '현재 시제품을 만들어 협력 매장 3곳에서 시험하고 있으며, 바코드 장비를 따로 살 필요가 없습니다.', b('ex:c:dev', 'extra', '기술 개발 현황', '시제품을 만들어 협력 매장 3곳에서 시험하고 있습니다.'), b('ex:c:diff', 'extra', '경쟁사 대비 차별점', '바코드 장비를 따로 사지 않아도 됩니다.')]])],
      ['biz:budget', '지원금 활용 계획', 300, '', draft('biz:budget', [
        ['ai', '지원금은 시제품 보완에 2,000만 원, 매장 시험 운영에 1,000만 원을 사용할 계획입니다.', b('ex:a:use', 'extra', '지원금 사용 계획', '시제품 보완에 2,000만 원, 매장 시험 운영에 1,000만 원을 쓸 계획입니다.')],
        ['ai', '이는 공고의 지원 내용인 시제품 제작비와 시험 운영비에 맞춘 것입니다.', b('notice:support', 'notice', '지원 내용', '시제품 제작비와 시험 운영비 지원')]])],
      ['biz:own', '자부담 계획', 200, '', draft('biz:own', [
        ['ai', '기업 부담금으로 현금 750만 원을 마련할 계획입니다.', b('qa:cond:demo', 'answer', '질문에 대한 답변', '현금 750만 원을 부담할 수 있습니다.')],
        ['check', '이는 총 사업비의 20% 이상을 부담해야 한다는 공고 조건을 고려한 금액입니다.', '총 사업비를 정한 뒤 20%를 넘는지 계산해 주세요.', b('notice:summary', 'notice', '공고 개요', '총 사업비의 20% 이상은 기업이 부담해야 합니다.')]])],
      ['biz:schedule', '추진 일정', 300, '', draft('biz:schedule', [
        ['missing', "추진 기간을 '아직 결정되지 않음'으로 답해서 쓰지 않았습니다. 시작·종료 달을 정한 뒤 적어 주세요."]])],
      ['biz:effect', '기대효과', 300, '', draft('biz:effect', [
        ['missing', "사업이 끝나면 달라지는 점을 '나중에 작성'으로 답해서 쓰지 않았습니다. 하루 40분인 재고 확인 시간을 얼마나 줄이려는지와 확인하는 방법을 정해 적어 주세요."]])],
    ],
  },
  청년: {
    who: '(가상) 새봄', judge: { status: '적합 후보', reasons: ['가상 공고의 나이·거주지역 조건과 맞는 것으로 꾸민 예시입니다.'] },
    notice: { title: '(가상) 2027년 청년 직무교육비 지원', agency: '가상 청년지원센터', target: '만 19~34세 구직 청년', conditions: '필수: 만 19~34세', support: '직무교육 과정 수강료 지원', amount: '1인당 최대 50만 원(가상 금액)',
      summary: '취업을 준비하는 청년의 직무교육 수강료를 지원합니다. 교육을 마친 뒤 활동 보고서를 내야 합니다.', documents: '신청서, 교육 계획서(가상 예시)', howToApply: '온라인 신청(가상 예시)', start: '2027-01-04', end: '2027-01-29', period: '2027-01-04 ~ 2027-01-29', virtual: true },
    facts: [['name', '프로필 이름 또는 별칭', '새봄', true], ['age', '만 나이', '26세'], ['region', '거주지역', '경기도 수원시'], ['status', '현재 상태', '구직자'], ['income', '개인 소득 구간', '(가상) 소득 구간 예시', true]],
    extra: { 'c:career': '영상 제작 회사에 취업하고 싶습니다.', 'c:exp': '2025년에 동아리 홍보 영상 3편을 편집했습니다.', 'c:skill': '10분 분량의 영상을 혼자 편집할 수 있습니다.', 'a:motive': '혼자 배우다 막힌 색 보정을 제대로 배우고 싶습니다.', 'a:use': '색 보정 과정 수강료 45만 원에 쓰려고 합니다.' },
    qa: { 'f:a:plan': { st: 'later', q: '참여하면 언제 무엇을 할 계획인가요?' }, 'f:a:effect': { st: 'undecided', q: '참여가 끝나면 무엇이 달라지길 기대하나요?' }, 'cond:demo': { st: 'answered', q: "공고 조건: '교육을 마친 뒤 활동 보고서를 내야 합니다.' 낼 수 있나요?", text: '네, 교육이 끝나면 보고서를 내겠습니다.' } },
    conds: [{ id: 'cond:demo', q: "공고 조건: '교육을 마친 뒤 활동 보고서를 내야 합니다.' 낼 수 있나요?", from: '공고 개요에 있는 조건' }],
    dir: { scope: 'all', picks: [], style: ['short'], note: '기존 작성 내용을 최대한 유지해 주세요.' },
    items: [
      ['youth:motive', '지원 동기', 300, '영상 편집을 더 잘하고 싶어 지원합니다.', draft('youth:motive', [
        ['ai', '혼자 영상 편집을 배우다 막힌 색 보정을 제대로 배우고 싶어 지원했습니다.', b('ex:a:motive', 'extra', '지원 동기', '혼자 배우다 막힌 색 보정을 제대로 배우고 싶습니다.')],
        ['ai', '이 배움을 바탕으로 영상 제작 회사에 취업하는 것이 목표입니다.', b('ex:c:career', 'extra', '진로 목표', '영상 제작 회사에 취업하고 싶습니다.')]])],
      ['youth:exp', '관련 경험 및 활동', 300, '', draft('youth:exp', [
        ['ai', '2025년에 동아리 홍보 영상 3편을 편집했고, 10분 분량의 영상을 혼자 편집할 수 있습니다.', b('ex:c:exp', 'extra', '관련 경험', '2025년에 동아리 홍보 영상 3편을 편집했습니다.'), b('ex:c:skill', 'extra', '보유 역량', '10분 분량의 영상을 혼자 편집할 수 있습니다.')]])],
      ['youth:budget', '지원금 활용 계획', 200, '', draft('youth:budget', [
        ['ai', '지원금은 색 보정 과정 수강료 45만 원에 사용할 계획입니다.', b('ex:a:use', 'extra', '지원금 활용 계획', '색 보정 과정 수강료 45만 원에 쓰려고 합니다.')],
        ['check', '수강하려는 과정은 이 사업이 지원하는 직무교육 과정입니다.', '고른 과정이 지원 대상인지 공고 원문에서 확인해 주세요.', b('notice:support', 'notice', '지원 내용', '직무교육 과정 수강료 지원')]])],
      ['youth:plan', '구체적인 활동 계획', 300, '', draft('youth:plan', [
        ['missing', "활동 계획을 '나중에 작성'으로 답해서 쓰지 않았습니다. 언제 무엇을 할지 정한 뒤 적어 주세요."]])],
      ['youth:future', '향후 진로 및 성장 계획', 300, '', draft('youth:future', [
        ['missing', "참여 뒤 달라질 점을 '아직 결정되지 않음'으로 답해서 쓰지 않았습니다. 배운 색 보정을 취업 준비에 어떻게 쓸지 정해 적어 주세요."]])],
    ],
  },
};
// 체험용 지원서: 부를 때마다 새로 만든다(앞서 체험한 내용이 남지 않는다)
export function demoApp(mode) {
  const x = JSON.parse(JSON.stringify(DEMOS[mode]));
  return { app: { id: `demo:${mode}`, mode, title: `${x.notice.title} 지원서`, status: '작성 중', notice: x.notice, assist: { v: 1, way: 'ai', step: 1, extra: x.extra, notice: {}, qa: x.qa, dir: x.dir, use: {} },
    items: x.items.map(([key, title, limit, text, d]) => ({ id: `demo-${key}`, key, group: '예시 항목', title, limit, text, draft: d })) },
    who: x.who, judge: x.judge, facts: x.facts.map(([k, label, value, hide]) => ({ id: `pf:${k}`, label, value, hide: !!hide })), conds: x.conds };
}

// ── 모의 응답: 실제 AI 대신 미리 써 둔 예시를 실제 응답과 같은 모양으로 돌려준다. 바깥으로 보내지 않고, 체험 화면에서만 쓴다
// [작성 방식 → 문장들]. 문장: [종류, 글, 근거로 댈 원문…]. 준비한 예시가 없는 항목은 처음 예시를 그대로 돌려준다
const P1 = '직원이 매일 손으로 재고를 세느라 하루 40분을 씁니다.', P2 = '선반 사진을 찍으면 남은 물건 수를 세어 줍니다.', P3 = '바코드 장비를 따로 사지 않아도 됩니다.', P4 = '시제품을 만들어 협력 매장 3곳에서 시험하고 있습니다.', P5 = '매장 직원들이 재고를 세는 데 시간을 많이 씁니다.';
const Y1 = '혼자 배우다 막힌 색 보정을 제대로 배우고 싶습니다.', Y2 = '영상 제작 회사에 취업하고 싶습니다.', Y3 = '2025년에 동아리 홍보 영상 3편을 편집했습니다.', Y4 = '10분 분량의 영상을 혼자 편집할 수 있습니다.', Y5 = '영상 편집을 더 잘하고 싶어 지원합니다.';
const REPLIES = {
  'biz:problem': {
    improve: [['fact', '매장 직원들은 재고를 세는 데 시간을 많이 씁니다. 손으로 세는 방식이라 하루 40분이 걸립니다.', P5, P1], ['fact', '바로재고랩은 이 시간을 줄이려고 선반 사진으로 남은 물건 수를 세는 앱을 만들고 있습니다.', '바로재고랩', P2]],
    polish: [['fact', '매장 직원들은 재고를 확인하는 데 많은 시간을 씁니다.', P5]],
    shorter: [['fact', '매장 직원은 재고를 세는 데 시간을 많이 씁니다.', P5]],
    longer: [['fact', '매장 직원들은 재고를 세는 데 시간을 많이 씁니다. 매일 손으로 세기 때문에 하루 40분이 걸립니다.', P5, P1], ['fact', '시제품을 협력 매장 3곳에서 시험하며 이 문제를 푸는 방법을 찾고 있습니다.', P4], ['idea', '시험 매장에서 재고 확인 시간을 재어 전과 후를 비교하면 설득력이 커집니다.']],
    reword: [['fact', '재고 확인은 매장 직원에게 매일 되풀이되는 일입니다. 손으로 세느라 하루 40분을 씁니다.', P1]],
    focus: [['fact', '하루 40분이 걸리는 손 재고 확인을 줄이는 것이 이 사업의 출발점입니다. 이미 시제품을 협력 매장 3곳에서 시험하고 있습니다.', P1, P4]],
  },
  'biz:product': {
    shorter: [['fact', '선반 사진을 찍으면 남은 물건 수를 세어 주는 앱입니다. 바코드 장비가 필요 없습니다.', P2, P3]],
    reword: [['fact', '직원은 휴대전화로 선반을 찍기만 하면 됩니다. 앱이 남은 물건 수를 세어 줍니다.', P2], ['fact', '협력 매장 3곳에서 시제품을 시험하고 있습니다.', P4]],
  },
  'youth:motive': {
    improve: [['fact', '영상 편집을 더 잘하고 싶어 지원합니다. 혼자 배우다 색 보정에서 막혔고, 이번에 제대로 배우고 싶습니다.', Y5, Y1], ['plan', '배운 뒤에는 영상 제작 회사에 취업하는 것이 목표입니다.', Y2]],
    polish: [['fact', '영상 편집 실력을 키우고 싶어 지원합니다.', Y5]],
    shorter: [['fact', '영상 편집을 더 잘하고 싶어 지원합니다.', Y5]],
    longer: [['fact', '저는 2025년에 동아리 홍보 영상 3편을 편집했습니다. 혼자 배우다 색 보정에서 막혀 제대로 배우고 싶어 지원합니다.', Y3, Y1], ['plan', '배운 뒤에는 영상 제작 회사에 취업하는 것이 목표입니다.', Y2]],
    reword: [['fact', '혼자서는 색 보정에서 더 나아가지 못했습니다. 이 부분을 제대로 배우려고 지원합니다.', Y1]],
    focus: [['fact', '동아리 홍보 영상 3편을 편집하며 영상 일을 하고 싶어졌고, 막혔던 색 보정을 제대로 배우고 싶습니다.', Y3, Y1], ['plan', '목표는 영상 제작 회사 취업입니다.', Y2]],
  },
  'youth:exp': {
    shorter: [['fact', '2025년에 동아리 홍보 영상 3편을 편집했습니다.', Y3]],
    reword: [['fact', '저는 10분 분량의 영상을 혼자 편집할 수 있습니다. 2025년에는 동아리 홍보 영상 3편을 맡아 편집했습니다.', Y4, Y3]],
  },
};
// 한 문장만 다시 쓰기: 처음 예시 문장 → 방식별 예시
const LINES = [
  ['소규모 매장에서는 직원이 매일 손으로', { shorter: ['직원이 매일 손으로 재고를 세느라 하루 40분을 씁니다.', P1], longer: ['소규모 매장에서는 직원이 매일 손으로 재고를 셉니다. 이 일에만 하루 40분이 걸립니다.', P1], polish: ['소규모 매장에서는 직원이 날마다 손으로 재고를 세는 데 하루 40분을 쓰고 있습니다.', P1], reword: ['손으로 하는 재고 확인에 매장 직원의 시간이 하루 40분씩 들어갑니다.', P1] }],
  ['바로재고랩의 앱은', { shorter: ['바로재고랩의 앱은 선반 사진으로 물건 수를 셉니다.', '바로재고랩', P2], polish: ['바로재고랩의 앱은 선반을 찍은 사진으로 남은 물건 수를 세어 줍니다.', '바로재고랩', P2] }],
  ['혼자 영상 편집을 배우다', { shorter: ['막힌 색 보정을 제대로 배우고 싶어 지원했습니다.', Y1], longer: ['저는 동아리 홍보 영상 3편을 편집하며 혼자 배워 왔습니다. 색 보정에서 막혀 제대로 배우고 싶어 지원했습니다.', Y3, Y1], polish: ['혼자 영상 편집을 배우다가 색 보정에서 막혀, 이를 제대로 배우고 싶어 지원했습니다.', Y1], reword: ['혼자서는 색 보정을 넘어서지 못했습니다. 제대로 배우고 싶어 지원했습니다.', Y1] }],
];
export async function demoSend(req, { signal } = {}) {
  await new Promise((r) => setTimeout(r, 500));
  if (signal?.aborted) return null;
  const src = (quote) => ({ src: req.sources.find((s) => s.type !== 'form' && s.text.replace(/\s+/g, ' ').includes(quote))?.id ?? '', quote });
  const one = req.items[0];
  if (one.sentence) { // 한 문장: 준비한 예시가 없으면 원래 문장을 그대로 돌려준다
    const hit = LINES.find(([k]) => one.base.startsWith(k))?.[1][req.request.action], old = DEMOS[req.mode].items.flatMap((x) => x[4].parts).find((p) => p.text === one.base);
    return { v: 1, id: req.id, appId: req.appId, questions: [], warnings: ['체험용 모의 응답입니다. 실시간 AI 생성 결과가 아닙니다.'], items: [{ id: one.id, tips: hit ? [] : ['이 문장은 준비한 예시가 없어 원래 문장을 그대로 보여 드립니다.'], parts: [{ kind: 'fact', text: hit ? hit[0] : one.base, basis: hit ? hit.slice(1).map(src) : (old?.basis ?? []).map((b) => src(b.quote)) }] }] };
  }
  const base = DEMOS[req.mode].items, act = req.request.action;
  return { v: 1, id: req.id, appId: req.appId, questions: [], warnings: ['체험용 모의 응답입니다. 실시간 AI 생성 결과가 아닙니다.'], items: req.items.map((it) => {
    const key = it.id.replace(/^demo-/, ''), own = REPLIES[key]?.[act], first = base.find((x) => x[0] === key)?.[4].parts ?? [];
    return { id: it.id, parts: own ? own.map(([kind, text, ...qs]) => ({ kind, text, basis: qs.map(src) })) : first.filter((p) => p.kind !== 'missing').map((p) => ({ kind: 'fact', text: p.text, check: p.kind === 'check', note: p.note, basis: p.basis.map((b) => src(b.quote)) })),
      missing: own ? [] : first.filter((p) => p.kind === 'missing').map((p) => p.text), tips: own || act === 'all' || act === 'pick' ? [] : ['이 항목은 이 작성 방식으로 준비한 예시가 없어 처음 예시를 보여 드립니다.'] };
  }) };
}
