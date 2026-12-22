// 공고드림 청년·지역주민 판정 엔진 (화면과 검사 스크립트가 같이 씀). 기업 판정(judge.js)과 따로 움직인다.
// 원칙: 입력하지 않은 정보는 '미입력'으로 두고 추정하지 않는다. 분명히 어긋날 때만 '부적합', 모르면 '확인 필요'.
//
// 공고 한 건의 모양(실제 공고는 scripts/collect-people.mjs가 이 모양으로 정리한다)
//   id '출처:번호' · title · agency · field(분야) · interests[](관심 분야 이름) · target · conditionText · support · amount
//   applyStart · applyEnd · applyText · scheduleState('기간'|'상시'|'예산 소진'|'추후 공지'|'미확인'|'마감') · howToApply · documents · contact · url · applyUrl
//   region { scope:'전국'|'지역'|'불명', basis:'거주'|'근무'|'학교'|'거주 또는 근무'|'거주 또는 학교'|'기관', codes[], names[], note(전국으로 본 까닭) }
//   conds[] { k, level:'req'|'pref'|'excl'|'unsure', ... }  open: true면 '제한 없음'이 적혀 있는 공고
// 조건 k: age{min,max,on} status{any[]} school{any[]} work{any[]} income{max|none} median{max} house{want} indep single children multichild
//   singleParent disabled basic nearpoor members{min,max} text{text}(앱이 읽지 못하는 조건) any{of[]}(하나만 맞으면 됨)

export const STATUSES = ['학생', '재학생', '휴학생', '졸업예정자', '구직자', '미취업자', '재직자', '자영업자', '창업준비자', '기타'];
export const SCHOOLS = ['고등학교 이하', '전문대학', '대학교', '대학원', '기타'];
export const WORKS = ['정규직', '계약직', '아르바이트', '프리랜서', '기타', '해당 없음'];
// 소득 구간은 사용자가 고르는 눈금일 뿐이며 공식 금액표가 아니다. [번호, 표시 이름, 초과, 이하]
export const INCOMES = [['i0', '소득 없음', -1, 0], ['i1', '연 1,200만원 이하', 0, 1200], ['i2', '연 1,200만원 초과 ~ 2,400만원', 1200, 2400], ['i3', '연 2,400만원 초과 ~ 3,600만원', 2400, 3600],
  ['i4', '연 3,600만원 초과 ~ 5,000만원', 3600, 5000], ['i5', '연 5,000만원 초과', 5000, Infinity]];
export const MEDIANS = [['m50', '50% 이하', 0, 50], ['m60', '50% 초과 ~ 60%', 50, 60], ['m75', '60% 초과 ~ 75%', 60, 75], ['m100', '75% 초과 ~ 100%', 75, 100], ['m120', '100% 초과 ~ 120%', 100, 120],
  ['m150', '120% 초과 ~ 150%', 120, 150], ['m180', '150% 초과 ~ 180%', 150, 180], ['m200', '180% 초과 ~ 200%', 180, 200], ['m999', '200% 초과', 200, Infinity]];
export const UNKNOWN = 'unknown'; // '잘 모르겠음'

const YES = 'yes', NO = 'no', UNSURE = 'unsure';
const YN = { // 예·아니오로 고르는 항목: [공고에 보일 이름, 맞을 때, 아닐 때, 입력 칸 이름('OO 여부'가 아닐 때만)]
  house: ['무주택', '무주택', '주택 보유'], indep: ['독립 거주', '독립 거주', '독립 거주 아님'], single: ['1인 가구', '1인 가구', '1인 가구 아님'],
  children: ['자녀가 있는 가구', '자녀 있음', '자녀 없음', '자녀 유무'], multichild: ['다자녀 가구', '다자녀 가구', '다자녀 가구 아님'], singleParent: ['한부모가정', '한부모가정', '한부모가정 아님'],
  disabled: ['장애인', '장애인 지원 대상', '장애인 지원 대상 아님', '장애인 관련 지원 해당 여부'], basic: ['기초생활수급자', '기초생활수급자', '기초생활수급자 아님'], nearpoor: ['차상위계층', '차상위계층', '차상위계층 아님'],
};
const last = (s) => { const c = s.charCodeAt(s.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 > 0; };
const iga = (s) => `${s}${last(s) ? '이' : '가'}`;
const eul = (s) => `${s}${last(s) ? '을' : '를'}`;
const out = (v, say, more = {}) => ({ v, say, ...more });
const blank = (name) => out(UNSURE, `${iga(name)} 입력되지 않았습니다`, { short: `${eul(name)} 넣으면 판단할 수 있어요` });
const dunno = (name) => out(UNSURE, `${iga(name)} '잘 모르겠음'으로 입력되어 있습니다`, { short: `${eul(name)} 확인하세요` });

// 현재 상태 하나에 해당하는지. 고른 것만 보고, 서로 엇갈리거나 기준이 애매하면 UNSURE
function hasStatus(p, want) {
  const s = new Set(p.status ?? []);
  if (!s.size) return UNSURE;
  const job = s.has('재직자') || s.has('자영업자'), idle = s.has('구직자') || s.has('미취업자');
  const loose = ['아르바이트', '프리랜서', '기타'].includes(p.work); // 취업으로 보는지가 공고마다 다르다
  const working = ['정규직', '계약직'].includes(p.work);
  const study = s.has('재학생') || s.has('학생');
  switch (want) {
    case '미취업자': return job || working ? (idle ? UNSURE : NO) : loose ? UNSURE : idle ? YES : UNSURE;
    case '구직자': return s.has('구직자') ? (job || working || loose ? UNSURE : YES) : job || working ? NO : UNSURE;
    case '재직자': return s.has('재직자') ? (idle || loose ? UNSURE : YES) : working || loose ? UNSURE : idle || s.has('자영업자') || p.work === '해당 없음' ? NO : UNSURE;
    case '자영업자': return s.has('자영업자') ? YES : p.work === '프리랜서' || s.has('기타') ? UNSURE : NO;
    case '창업준비자': return s.has('창업준비자') ? (s.has('자영업자') ? UNSURE : YES) : s.has('자영업자') ? NO : UNSURE;
    case '재학생': return s.has('재학생') ? (s.has('휴학생') ? UNSURE : YES) : s.has('학생') || s.has('휴학생') || s.has('졸업예정자') || s.has('기타') ? UNSURE : NO;
    case '휴학생': return s.has('휴학생') ? YES : study || s.has('기타') ? (s.has('재학생') ? NO : UNSURE) : NO;
    case '졸업예정자': return s.has('졸업예정자') ? YES : study || s.has('휴학생') || s.has('기타') ? UNSURE : NO;
    case '학생': return study || s.has('휴학생') ? YES : s.has('졸업예정자') || s.has('기타') ? UNSURE : NO;
    default: return UNSURE; // 앱이 묻지 않는 상태(졸업자, 군인 등)
  }
}
const anyOf = (vs) => (vs.includes(YES) ? YES : vs.every((v) => v === NO) ? NO : UNSURE);
function band(list, id, name, c, unit) { // 구간으로 고른 값과 '이하' 조건을 견준다
  if (!id) return blank(name);
  if (id === UNKNOWN) return dunno(name);
  const b = list.find((x) => x[0] === id);
  if (!b) return blank(name);
  const mine = `입력한 ${name}: ${b[1]}`;
  if (b[3] <= c.max && (c.min == null || b[2] >= c.min)) return out(YES, mine);
  if (b[2] >= c.max || (c.min != null && b[3] < c.min)) return out(NO, mine, { short: `${name} 조건이 맞지 않아요` });
  return out(UNSURE, `${mine}. 이 구간 안에서 ${c.max}${unit} 기준이 갈립니다`, { short: `${name} 기준을 원문에서 확인하세요` });
}

// 조건 이름(공고에 적힌 대로 보여 주기)
export function condName(c) {
  if (c.name) return c.name;
  switch (c.k) {
    case 'age': return c.min != null && c.max != null ? `만 ${c.min}~${c.max}세` : c.max != null ? `만 ${c.max}세 이하` : `만 ${c.min}세 이상`;
    case 'status': case 'school': case 'work': return c.any.join(' 또는 ');
    case 'income': return c.max === 0 ? '개인 소득 없음' : `개인 연소득 ${c.max.toLocaleString('ko-KR')}만원 이하`;
    case 'median': return `기준 중위소득 ${c.min != null ? `${c.min}% 초과 ~ ` : ''}${c.max}% 이하`;
    case 'members': return c.min != null && c.max != null ? `가구원 ${c.min}~${c.max}명` : c.max != null ? `가구원 ${c.max}명 이하` : `가구원 ${c.min}명 이상`;
    case 'any': return c.of.map(condName).join(' 또는 ');
    case 'text': return c.text;
    default: return YN[c.k]?.[0] ?? '기타 조건';
  }
}
// 조건 하나에 이 사람이 해당하는지 → { v: yes|no|unsure, say, short }
function test(c, p) {
  switch (c.k) {
    case 'age': {
      if (p.age == null) return blank('만 나이');
      const a = p.age, me = `입력한 나이는 만 ${a}세입니다`;
      const [lo, hi] = [c.min ?? -Infinity, c.max ?? Infinity];
      if (a >= lo && a <= hi) return out(YES, me + (c.on ? '' : '. 나이를 언제 기준으로 보는지는 원문에서 확인해 주세요'));
      // 기준일을 모르면 한 살 차이는 확정하지 않는다
      if (!c.on && (a === hi + 1 || a === lo - 1)) return out(UNSURE, `${me}. 공고의 나이 기준일을 알 수 없어 한 살 차이는 확정하지 않았습니다`, { short: '나이를 언제 기준으로 보는지 확인하세요' });
      return out(NO, me, { short: `${condName(c)} 대상이라 나이(${a}세)가 맞지 않아요` });
    }
    case 'status': {
      if (!p.status?.length) return blank('현재 상태');
      const v = anyOf(c.any.map((w) => hasStatus(p, w)));
      const me = `입력한 현재 상태: ${p.status.join('·')}${p.work ? `, 근로 형태: ${p.work}` : ''}`;
      return v === YES ? out(v, me) : v === NO ? out(v, me, { short: `${condName(c)} 대상이에요` }) : out(v, `${me}. 이 조건에 드는지는 공고 기준을 확인해야 합니다`, { short: `'${condName(c)}'에 해당하는지 확인하세요` });
    }
    case 'school':
      if (!p.school) return blank('학력');
      if (p.school === '기타') return out(UNSURE, `입력한 학력: 기타${p.schoolEtc ? `(${p.schoolEtc})` : ''}`, { short: '학력 조건을 원문에서 확인하세요' });
      return c.any.includes(p.school) ? out(YES, `입력한 학력: ${p.school}`) : out(NO, `입력한 학력: ${p.school}`, { short: `${condName(c)} 대상이에요` });
    case 'work':
      if (!p.work) return blank('근로 형태');
      if (p.work === '기타') return out(UNSURE, `입력한 근로 형태: 기타${p.workEtc ? `(${p.workEtc})` : ''}`, { short: '근로 형태 조건을 원문에서 확인하세요' });
      return c.any.includes(p.work) ? out(YES, `입력한 근로 형태: ${p.work}`) : out(NO, `입력한 근로 형태: ${p.work}`, { short: `${condName(c)} 대상이에요` });
    case 'income': return band(INCOMES, p.income, '개인 소득 구간', c, '만원');
    case 'median': return band(MEDIANS, p.median, '기준 중위소득 구간', c, '%');
    case 'members': {
      const n = p.members ?? (p.single === YES ? 1 : null);
      if (n == null) return blank('가구원 수');
      const ok = n >= (c.min ?? 0) && n <= (c.max ?? Infinity);
      return out(ok ? YES : NO, `입력한 가구원 수: ${n}명`, ok ? {} : { short: `${condName(c)} 대상이에요` });
    }
    case 'any': { // 하나만 맞아도 된다
      const rs = c.of.map((x) => ({ x, r: test(x, p) }));
      const yes = rs.find(({ r }) => r.v === YES);
      if (yes) return out(YES, yes.r.say);
      const say = rs.map(({ r }) => r.say).join('. ');
      if (rs.every(({ r }) => r.v === NO)) return out(NO, say, { short: `${condName(c)} 대상이에요` });
      return out(UNSURE, say, { short: `'${condName(c)}' 중 해당하는 것이 있는지 확인하세요` });
    }
    case 'text': return out(UNSURE, '앱이 확인할 수 없는 조건입니다', { short: '추가 신청 조건을 원문에서 확인하세요' });
    default: {
      const y = YN[c.k];
      if (!y) return out(UNSURE, '앱이 확인할 수 없는 조건입니다', { short: '추가 신청 조건을 원문에서 확인하세요' });
      // 1인 가구와 가구원 수가 서로 다르게 입력돼 있으면 확정하지 않는다
      if (c.k === 'single' && p.members != null) {
        const by = p.members === 1 ? YES : NO;
        if (p.single && p.single !== UNKNOWN && p.single !== by) return out(UNSURE, `1인 가구 여부와 가구원 수(${p.members}명)가 서로 다르게 입력되어 있습니다`, { short: '가구 정보를 다시 확인하세요' });
        return out(by, `입력한 가구원 수: ${p.members}명`, by === NO ? { short: '1인 가구 대상이에요' } : {});
      }
      const name = y[3] ?? `${y[0]} 여부`, v = p[c.k];
      if (!v) return blank(name);
      if (v === UNKNOWN) return dunno(name);
      return v === YES ? out(YES, `입력한 정보: ${y[1]}`) : out(NO, `입력한 정보: ${y[2]}`, { short: `${y[0]} 대상이에요` });
    }
  }
}
const LABEL = { age: '나이', status: '현재 상태', school: '학력', work: '근로 형태', income: '소득', median: '소득', members: '가구', single: '가구', children: '자녀', multichild: '자녀', house: '주거', indep: '주거' };

// 거주지역: 이름이 아니라 코드로 견준다('중구'처럼 이름이 같은 다른 지역을 섞지 않는다)
export function inRegion(codes, me, regions) {
  if (!me?.sido) return UNSURE;
  const mine = [me.sido, me.sigungu, me.gu].filter(Boolean);
  if (codes.some((c) => mine.includes(c))) return YES;
  // 공고는 구까지, 나는 시까지만 고른 경우. 그 시의 구가 모두 들어 있으면 시 전체로 본다
  if (me.sigungu && !me.gu) {
    const gu = regions?.sido?.find((s) => s.code === me.sido)?.items.find((x) => x.code === me.sigungu)?.gu ?? [];
    const hit = gu.filter((g) => codes.includes(g.code)).length;
    if (hit) return hit === gu.length ? YES : UNSURE;
  }
  if (!me.sigungu && codes.some((c) => c.startsWith(me.sido))) return UNSURE;
  return NO;
}

function judgeRegion(n, p, add, regions) {
  const r = n.region ?? {}, me = p.region;
  const names = (r.names ?? []).slice(0, 3).join(', ') + ((r.names?.length ?? 0) > 3 ? ` 외 ${r.names.length - 3}곳` : '');
  if (r.scope === '전국') return add('적합', r.note || '전국 대상 공고입니다', { label: '전국' });
  if (r.scope !== '지역' || !r.codes?.length) return add('확인 필요', `지원 대상 지역을 확인하지 못했습니다${names ? `(공고 표시: ${names})` : ''}`, { short: '지원 대상 지역을 원문에서 확인하세요' });
  if (!me?.sido) return add('확인 필요', `${names} 대상 공고입니다. 거주지역이 입력되지 않았습니다`, { short: '거주지역을 넣으면 판단할 수 있어요' });
  const v = inRegion(r.codes, me, regions), basis = r.basis ?? '거주';
  if (basis === '근무' || basis === '학교') { // 사는 곳으로 대신 판단하지 않는다
    const w = basis === '근무' ? '근무지' : '학교 소재지';
    return add('확인 필요', `${names}에 ${iga(w)} 있어야 하는 공고입니다. ${iga(w)} 입력받지 않는 정보라 거주지역으로 대신 판단하지 않았습니다`, { short: `${iga(w)} ${names}인지 확인하세요` });
  }
  if (basis === '기관') { // 운영 기관의 지역만 알고 대상 지역은 적혀 있지 않음
    if (v === YES) return add('적합', `${names}에서 운영하는 지원입니다. 대상 지역이 따로 적혀 있는지 원문에서 확인해 주세요`, { label: '지역' });
    return add('확인 필요', `${names}에서 운영하는 지원입니다. 거주지 제한이 적혀 있지 않아 부적합으로 정하지 않았습니다`, { short: `${names} 주민만 신청할 수 있는지 확인하세요`, far: true });
  }
  if (v === YES) return add('적합', `지원 대상 지역(${names})에 거주지역(${me.name})이 들어갑니다`, { label: '거주지역' });
  if (basis !== '거주') return add('확인 필요', `${names}에 살거나 ${basis.endsWith('근무') ? '일하는' : '다니는 학교가 있는'} 사람 대상입니다. 거주지역(${me.name})은 다르지만 ${basis.endsWith('근무') ? '근무지' : '학교 소재지'}로 신청할 수 있는지 확인이 필요합니다`, { short: `${basis.endsWith('근무') ? '근무지' : '학교 소재지'}로 신청할 수 있는지 확인하세요` });
  if (v === UNSURE) return add('확인 필요', `지원 대상 지역은 ${names}입니다. 거주지역(${me.name})을 구까지 넣어야 판단할 수 있습니다`, { short: `${names}에 사는지 확인하세요` });
  return add('부적합', `다른 지역(${names}) 주민 대상입니다. 입력한 거주지역은 ${me.name}입니다`, { short: `${names} 주민 대상이에요`, kind: '다른 지역 주민 대상' });
}

export function judgePerson(n, p, { today, regions } = {}) {
  const reasons = [];
  let far = false, known = 0;
  const add = (effect, text, { far: f, ...x } = {}) => { if (f) far = true; reasons.push({ effect, text, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v != null)) }); };
  // 신청기간
  if (n.scheduleState === '마감' || (n.applyEnd && today && n.applyEnd < today)) add('부적합', `신청 마감이 지났습니다${n.applyEnd ? `(${n.applyEnd})` : ''}`, { short: '신청 마감이 지났어요', kind: '신청 마감이 지난 공고' });
  else if (n.applyStart && today && n.applyStart > today) add('참고', `아직 신청 전입니다(${n.applyStart}부터)`);
  else if (n.scheduleState === '상시') add('참고', '상시로 신청받는 지원입니다');
  else if (n.scheduleState === '예산 소진') add('확인 필요', '신청 일정: 예산이 떨어지면 끝나는 지원입니다. 지금도 받는지 확인해 주세요', { short: '예산이 남아 있는지 확인하세요', time: true });
  else if (!n.applyEnd) add('확인 필요', '신청 일정: 신청기간이 확인되지 않습니다. 지금 신청할 수 있는지 원문을 확인해 주세요', { short: '지금 신청받는지 확인하세요', time: true });
  judgeRegion(n, p, add, regions);
  let score = 0;
  for (const c of n.conds ?? []) {
    const name = condName(c), t = test(c, p), x = { short: t.short, label: LABEL[c.k] ?? name };
    if (c.level === 'pref') {
      if (t.v === YES) score += 5;
      add('참고', `'${name}' 우대가 있습니다. 필수 조건은 아닙니다. ${t.say}`);
    } else if (c.level === 'excl') {
      known++;
      if (t.v === YES) add('부적합', `신청 제외 대상: '${name}'. ${t.say}`, { short: `신청 제외 대상(${name})이에요`, kind: '신청 제외 대상' });
      else if (t.v === NO) add('참고', `신청 제외 대상('${name}')에 해당하지 않는 것으로 입력되어 있습니다`);
      else add('확인 필요', `신청 제외 대상: '${name}'. ${t.say}`, { short: c.k === 'text' ? '신청 제외 대상인지 원문에서 확인하세요' : `신청 제외 대상(${name})인지 확인하세요` });
    } else if (c.level === 'unsure') add('확인 필요', `'${name}' 조건이 필수인지 우대인지 분명하지 않습니다. ${t.say}`, { short: `'${name}' 조건이 필수인지 확인하세요` });
    else {
      known++;
      if (t.v === YES) add('적합', `신청 조건: ${name}. ${t.say}`, x);
      else if (t.v === NO) add('부적합', `신청 조건: ${name}. ${t.say}`, { short: t.short, kind: c.k === 'age' ? '나이 조건 불일치' : '대상 조건 불일치' });
      else add('확인 필요', c.k === 'text' ? `추가 신청 조건: ${name} (앱이 확인할 수 없는 조건입니다)` : `신청 조건: ${name}. ${t.say}`, { short: t.short });
    }
  }
  if (n.open) add('적합', '신청 자격에 제한이 없다고 표시된 지원입니다', { label: '신청 자격' });
  else if (!known && !reasons.some((x) => x.effect === '확인 필요' && !x.time)) add('확인 필요', '신청 자격 조건을 찾지 못했습니다. 원문을 확인해 주세요', { short: '신청 자격을 원문에서 확인하세요' });
  // 관심 분야: 순서에만 쓰고 판정에는 쓰지 않는다
  const same = (n.interests ?? []).filter((x) => p.interests?.includes(x));
  if (same.length) { score += 10; add('참고', `관심 분야(${same.join('·')})와 관련 있는 지원입니다`); }
  if (reasons.some((x) => x.label === '거주지역')) score += 5;
  const has = (e) => reasons.some((x) => x.effect === e);
  const status = has('부적합') ? '부적합' : has('확인 필요') ? '확인 필요' : '적합 후보';
  return { notice: n, status, score, reasons, ...(far && status !== '부적합' ? { far: true } : {}) };
}
export const judgePeople = (items, p, opt) => items.map((n) => judgePerson(n, p, opt));
