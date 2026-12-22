// 공고드림 청년·지역주민 공고 수집기: 온통청년 + 정부24 공공서비스(혜택) → data/people/*.json
// 기업마당 수집(collect.mjs)과 따로 돈다. Node 20 기본 기능만 쓰고, AI와 유료 서비스는 쓰지 않는다.
// 인증키는 환경변수(또는 사람이 만든 .env)에서만 읽는다: YOUTH_API_KEY(온통청년), GOV24_API_KEY(공공데이터포털)
//   · 키가 없으면 그 출처는 건너뛰고 정상으로 끝난다.
//   · 한 출처가 실패해도 다른 출처는 계속한다. 실패한 출처의 저장본은 건드리지 않는다.
//   · 마지막으로 받아온 지 20시간이 안 됐으면 건너뛴다(PEOPLE_FORCE=1이면 바로 받는다).
//
// 요청 주소·항목 근거(2026-12-22 확인)
//   온통청년: youthcenter.go.kr 이용안내 > 오픈(OPEN) API 제공목록 '청년정책API', 코드정의서(API코드정보.xlsx)
//             응답을 감싸는 바깥 이름(result, 전체 건수)은 문서에 없어 여러 모양을 받아들인다.
//   공공서비스: api.odcloud.kr '대한민국 공공서비스 정보' v3 문서(serviceList, serviceDetail, supportConditions)
//             지원조건 값의 표기(Y 등)와 '신청기한유형'의 값 종류는 문서에 없다.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { condName } from '../people.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEYS = ['YOUTH_API_KEY', 'GOV24_API_KEY'];
const DAY = 86400000;

function loadEnv(file) { // collect.mjs와 같은 방식. 내용은 출력하지 않는다
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && KEYS.includes(m[1]) && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
export function mask(text) {
  let t = String(text);
  for (const n of KEYS) {
    const k = process.env[n];
    if (!k) continue;
    let plain = k;
    try { plain = decodeURIComponent(k); } catch { /* 그대로 */ }
    for (const v of new Set([k, plain, encodeURIComponent(k), encodeURIComponent(plain)])) t = t.split(v).join('***');
  }
  return t;
}

// ───────────── 글 다듬기
const NONE = /^(?:-+|\.|없음|해당\s*(?:사항\s*)?없음|제한\s*없음|무관|null|undefined|\/)?[.\s]*$/i;
const str = (v) => (v == null ? '' : String(v)).replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/&nbsp;/g, ' ').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const text = (v, n = 300) => { const t = str(v); return NONE.test(t) ? '' : t.length > n ? `${t.slice(0, n).trimEnd()}…` : t; };
const line = (v, n) => text(str(v).replace(/\n/g, ' '), n);
export const link = (v) => { try { const u = new URL(str(v)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
const num = (v) => { const t = str(v).replace(/,/g, ''); return /^\d+$/.test(t) ? Number(t) : null; };
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));

// 글에서 날짜 찾기. 실제로 있는 날짜만
function dates(s) {
  const found = [];
  for (const m of str(s).matchAll(/(?<!\d)(20\d\d)(?:\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})|(\d\d)(\d\d))(?!\d)/g)) {
    const [y, mo, d] = [m[1], m[2] ?? m[4], m[3] ?? m[5]].map(Number);
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() === mo - 1 && t.getUTCDate() === d) found.push({ d: t.toISOString().slice(0, 10), at: m.index, end: m.index + m[0].length });
  }
  return found;
}
// 'A ~ B'로 적힌 기간들 가운데 아직 끝나지 않은 첫 기간(없으면 마지막 기간)
export function period(s, today) {
  const t = str(s), ds = dates(t), list = [];
  for (let i = 0; i + 1 < ds.length; i++) {
    if (/^[^~∼\-–]{0,12}[~∼\-–][^\d]{0,6}$/.test(t.slice(ds[i].end, ds[i + 1].at)) && ds[i].d <= ds[i + 1].d) { list.push([ds[i].d, ds[i + 1].d]); i++; }
  }
  if (!list.length && ds.length === 1 && /까지|~\s*20/.test(t)) list.push([null, ds[0].d]);
  return list.sort((a, b) => a[1].localeCompare(b[1])).find((x) => x[1] >= today) ?? list.at(-1) ?? null;
}
const when = (p) => compact({ scheduleState: '기간', applyStart: p[0], applyEnd: p[1] });

// ───────────── 지역: 이름이 아니라 코드로 정리
const M46 = ['110', '130', '150', '170', '230', '710', '720', '730', '770', '780', '790', '800', '810', '820', '830', '840', '860', '870', '880', '890', '900', '910'];
const M12 = ['110', '130', '150', '170', '190', '710', '720', '730', '740', '750', '760', '770', '780', '790', '800', '810', '820', '830', '840', '850', '860', '870'];
const MOVED = { 29110: '12210', 29140: '12240', 29155: '12270', 29170: '12300', 29200: '12330', ...Object.fromEntries(M46.map((c, i) => [`46${c}`, `12${M12[i]}`])) };
export function makeRegions(doc) {
  const name = new Map(), kids = new Map();
  for (const s of doc.sido) {
    name.set(s.code, s.name); kids.set(s.code, s.items.map((x) => x.code));
    for (const x of s.items) {
      name.set(x.code, x.name === s.name ? s.name : `${s.name} ${x.name}`);
      if (x.gu?.length) { kids.set(x.code, x.gu.map((g) => g.code)); for (const g of x.gu) name.set(g.code, `${s.name} ${x.name} ${g.name}`); }
    }
  }
  const all = doc.sido.map((s) => s.code);
  const place = (codes) => ({ scope: '지역', codes, names: codes.map((c) => name.get(c)) });
  // 개편 전 코드 → 지금 코드. 어디인지 한 곳으로 정할 수 없으면 null
  const now = (c, set) => {
    if (name.has(c)) return [c];
    if (/^4[25]\d{3}$/.test(c)) { const n = (c[1] === '2' ? '51' : '52') + c.slice(2); return name.has(n) ? [n] : null; }
    if (MOVED[c]) return [MOVED[c]];
    if (c === '28260') return ['28275', '28290'];
    if (['28110', '28140'].includes(c)) return set.has('28110') && set.has('28140') ? ['28125', '28155'] : null;
    return null;
  };
  // 코드 목록(5자리, 시·도는 'NN000')
  const fromCodes = (raw) => {
    const list = [...new Set(str(raw).split(/[,\s|]+/).filter(Boolean))], set = new Set(list);
    if (!list.length) return { scope: '불명' };
    const got = new Set();
    for (const c of list) {
      if (/^\d\d000$/.test(c)) {
        const sd = { 42: ['51'], 45: ['52'], 29: ['12210', '12240', '12270', '12300', '12330'], 46: M12.map((x) => `12${x}`) }[c.slice(0, 2)] ?? [c.slice(0, 2)];
        if (sd.some((x) => !name.has(x))) return { scope: '불명' };
        sd.forEach((x) => got.add(x));
        continue;
      }
      const n = now(c, set);
      if (!n) return { scope: '불명' }; // 모르는 코드가 섞여 있으면 단정하지 않는다
      n.forEach((x) => got.add(x));
    }
    // 아래 지역이 모두 들어 있으면 위 지역 하나로 줄인다
    for (const up of [...kids.keys()].sort((a, b) => b.length - a.length)) {
      const ks = kids.get(up);
      if (got.has(up) || ks.every((k) => got.has(k))) { ks.forEach((k) => { got.delete(k); kids.get(k)?.forEach((g) => got.delete(g)); }); got.add(up); }
    }
    if (all.every((c) => got.has(c))) return { scope: '전국' };
    return place([...got].sort());
  };
  // 기관 이름의 앞부분('경기도 수원시', '서울특별시 중구 보건소')
  const alias = { 강원도: '강원특별자치도', 전라북도: '전북특별자치도', 제주도: '제주특별자치도' };
  const byName = [...name].map(([c, n]) => [n, [c]]);
  for (const [n, cs] of Object.entries(doc.old)) {
    byName.push([n, cs]);
    if (['광주광역시', '전라남도'].includes(n)) for (const c of cs) byName.push([`${n} ${name.get(c).split(' ')[1]}`, [c]]);
  }
  for (const [o, n] of Object.entries(alias)) for (const [c, full] of name) if (full === n || full.startsWith(`${n} `)) byName.push([o + full.slice(n.length), [c]]);
  byName.sort((a, b) => b[0].length - a[0].length);
  const split = new Set(['인천광역시 중구', '인천광역시 동구']);
  const fromAgency = (agency) => {
    const a = line(agency, 200), hit = byName.find(([n]) => a === n || a.startsWith(`${n} `) || (!n.includes(' ') && a.startsWith(n)));
    if (!hit || split.has(hit[0])) return null;
    // '경기도 ○○시'인데 그 시를 찾지 못했으면 도 전체로 넓혀 말하지 않는다
    const rest = a.slice(hit[0].length).trim().split(' ')[0];
    if (!hit[0].includes(' ') && /^[가-힣]{1,5}[시군구]$/.test(rest)) return null;
    return place(hit[1]);
  };
  const mentions = (t) => doc.sido.some((s) => t.includes(s.name) || new RegExp(`(?:^|[^가-힣])${s.short}(?:시|도|지역|시민|도민|\\s|$)`).test(t)) || /[가-힣]{2,}(?:시|군|구)(?:에|민|\s*(?:거주|관내|주민))/.test(t) || /관내/.test(t);
  return { fromCodes, fromAgency, mentions, name };
}

// ───────────── 온통청년
const JOB = { '0013001': { k: 'status', any: ['재직자'] }, '0013002': { k: 'status', any: ['자영업자'] }, '0013003': { k: 'status', any: ['미취업자'] }, '0013004': { k: 'work', any: ['프리랜서'] },
  '0013005': '일용근로자', '0013006': '(예비)창업자', '0013007': '단기근로자', '0013008': '영농종사자', '0013009': '공고에 적힌 그 밖의 취업 상태' };
const SCHOOL = { '0049001': '고졸 미만', '0049002': '고교 재학', '0049003': '고졸 예정', '0049004': '고교 졸업', '0049005': '대학 재학', '0049006': '대졸 예정', '0049007': '대학 졸업', '0049008': '석·박사', '0049009': '공고에 적힌 그 밖의 학력' };
const MAJOR = { '0011001': '인문계열', '0011002': '사회계열', '0011003': '상경계열', '0011004': '이학계열', '0011005': '공학계열', '0011006': '예체능계열', '0011007': '농산업계열', '0011008': '공고에 적힌 그 밖의 전공' };
const SPECIAL = { '0014001': '중소기업 재직 등 중소기업 관련 대상', '0014002': '여성', '0014003': { k: 'basic' }, '0014004': { k: 'singleParent' }, '0014005': { k: 'disabled' }, '0014006': '농업인', '0014007': '군인', '0014008': '지역인재', '0014009': '공고에 적힌 그 밖의 대상' };
const YFIELD = { 취업: ['취업'], 재직자: ['취업'], 창업: ['창업'], '주택 및 거주지': ['주거'], 기숙사: ['주거'], '전월세 및 주거급여 지원': ['주거'], 미래역량강화: ['교육'], 교육비지원: ['교육'], 온라인교육: ['교육'],
  '취약계층 및 금융지원': ['금융 및 자산 형성', '복지'], 건강: ['복지'], 권익보호: ['복지'], 예술인지원: ['문화 및 활동'], 문화활동: ['문화 및 활동'], 청년참여: ['문화 및 활동'], 청년국제교류: ['문화 및 활동'], 정책인프라구축: ['기타'] };
const codes = (v) => str(v).split(/[,\s|]+/).filter(Boolean);
// 코드 여러 개 = 그중 하나면 됨. '제한없음'이 있으면 조건 없음, 모르는 코드는 확인 필요로
function choice(v, table, free, title) {
  const cs = codes(v);
  if (!cs.length || cs.includes(free)) return [];
  const of = cs.map((c) => table[c] ?? `알 수 없는 ${title} 코드`).map((x) => (typeof x === 'string' ? { k: 'text', text: x } : x));
  return [{ ...(of.length === 1 ? of[0] : { k: 'any', of }), level: 'req' }];
}
export function youthItem(r, { today, regions }) {
  const no = line(r.plcyNo, 60), title = line(r.plcyNm, 200);
  if (!no || !title) return null;
  if (str(r.plcyAprvSttsCd) && str(r.plcyAprvSttsCd) !== '0044002') return null; // 승인되지 않은 글
  const conds = [], more = (t, level = 'req') => { if (t) conds.push({ k: 'text', level, text: t }); };
  // 나이. '제한여부' 값과 나이가 서로 어긋나면 단정하지 않는다
  const [lo, hi] = [num(r.sprtTrgtMinAge) || null, num(r.sprtTrgtMaxAge) || null], lmt = str(r.sprtTrgtAgeLmtYn).toUpperCase();
  const real = compact({ min: lo, max: hi && hi < 99 ? hi : null });
  if (Object.keys(real).length) conds.push({ k: 'age', level: lmt === 'N' ? 'unsure' : 'req', ...real });
  else if (lmt === 'Y') more('나이 제한이 있다고 표시됨(나이는 원문 확인)');
  conds.push(...choice(r.jobCd, JOB, '0013010', '취업요건'));
  const sc = codes(r.schoolCd);
  if (sc.length && !sc.includes('0049010')) {
    if (sc.every((c) => ['0049002', '0049005'].includes(c))) conds.push({ k: 'status', level: 'req', any: ['재학생'] });
    more(`학력: ${sc.map((c) => SCHOOL[c] ?? '알 수 없는 학력 코드').join(' 또는 ')}`);
  }
  const mj = codes(r.plcyMajorCd);
  if (mj.length && !mj.includes('0011009')) more(`전공: ${mj.map((c) => MAJOR[c] ?? '알 수 없는 전공 코드').join(' 또는 ')}`);
  conds.push(...choice(r.sBizCd ?? r.sbizCd, SPECIAL, '0014010', '특화요건'));
  if (str(r.mrgSttsCd) === '0055001') more('기혼');
  if (str(r.mrgSttsCd) === '0055002') more('미혼');
  // 소득. 금액의 단위가 문서에 없어 숫자로 판정하지 않는다
  const earn = line(r.earnEtcCn, 160), md = earn.match(/^(?:가구\s*)?(?:기준\s*)?중위\s*소득\s*(\d{2,3})\s*%\s*이하$/);
  if (md) conds.push({ k: 'median', level: 'req', max: Number(md[1]) });
  else if (str(r.earnCndSeCd) === '0043002' && (num(r.earnMinAmt) || num(r.earnMaxAmt))) more(`연소득 기준 있음(${[r.earnMinAmt, r.earnMaxAmt].map(num).map((x) => (x || '')).join('~')}, 단위는 원문 확인)`);
  else if (earn) more(`소득: ${earn}`);
  else if (['0043002', '0043003'].includes(str(r.earnCndSeCd))) more('소득 기준 있음(원문 확인)');
  more(line(r.addAplyQlfcCndCn, 160));
  more(line(r.ptcpPrpTrgtCn, 160), 'excl');
  // 신청기간
  const p = period(r.aplyYmd, today), kind = str(r.aplyPrdSeCd);
  const sch = kind === '0057003' ? { scheduleState: '마감', ...(p ? { applyStart: p[0], applyEnd: p[1] } : {}) } : kind === '0057002' ? { scheduleState: '상시' } : p ? when(p) : { scheduleState: '미확인' };
  const reg = regions.fromCodes(r.zipCd);
  const free = lmt === 'N' && !Object.keys(real).length && ['0013010', '0049010', '0014010'].every((c, i) => codes([r.jobCd, r.schoolCd, r.sBizCd ?? r.sbizCd][i]).includes(c)) && str(r.earnCndSeCd) === '0043001';
  return finish({
    id: `youth:${no}`, title, agency: line(r.operInstCdNm, 80) || line(r.sprvsnInstCdNm, 80), field: [line(r.lclsfNm, 30), line(r.mclsfNm, 30)].filter(Boolean).join(' · '),
    interests: [...new Set(str(r.mclsfNm).split(',').flatMap((x) => YFIELD[x.trim()] ?? []))],
    target: line(conds.filter((c) => c.level !== 'excl').map(condName).join(', '), 300), conditionText: text(r.addAplyQlfcCndCn, 400), support: text(r.plcySprtCn, 400) || text(r.plcyExplnCn, 400), ...sch, applyText: line(r.aplyYmd, 120),
    howToApply: text(r.plcyAplyMthdCn, 300), documents: text(r.sbmsnDcmntCn, 300), url: `https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail/${encodeURIComponent(no)}`,
    applyUrl: link(r.aplyUrlAddr), region: reg.scope === '지역' ? { ...reg, basis: '거주' } : reg, conds, ...(free && !conds.length ? { open: true } : {}), srcUpdatedAt: line(r.lastMdfcnDt, 30),
  });
}

// ───────────── 정부24 공공서비스(혜택)
const TRAIT = { JA0301: '예비부모·난임', JA0302: '임산부', JA0303: '출산·입양', JA0313: '농업인', JA0314: '어업인', JA0315: '축산업인', JA0316: '임업인', JA0317: '초등학생', JA0318: '중학생', JA0319: '고등학생', JA0320: '대학생·대학원생',
  JA0326: '근로자·직장인', JA0327: '구직자·실업자', JA0328: { k: 'disabled' }, JA0329: '국가보훈대상자', JA0330: '질병·질환자' };
const HOME = { JA0401: '다문화가족', JA0402: '북한이탈주민', JA0403: [{ k: 'singleParent' }, { k: 'text', text: '조손가정' }], JA0404: { k: 'single' }, JA0411: { k: 'multichild' }, JA0412: { k: 'house' }, JA0413: '신규 전입', JA0414: '확대가족' };
const BIZ = ['JA1101', 'JA1102', 'JA1103', 'JA1201', 'JA1202', 'JA1299', 'JA2101', 'JA2102', 'JA2103', 'JA2201', 'JA2202', 'JA2203', 'JA2299'];
const BANDS = [['JA0201', null, 50], ['JA0202', 50, 75], ['JA0203', 75, 100], ['JA0204', 100, 200], ['JA0205', 200, null]];
const on = (v) => /^(?:y|yes|true|1|o)$/i.test(str(v));
const LFIELD = [[/주거|주택|임대/, '주거'], [/교육|장학|학습/, '교육'], [/고용|취업|일자리|창업/, '취업 및 일자리'], [/보건|의료|건강/, '의료 및 건강'], [/임신|출산|보육|육아|영유아/, '출산 및 육아'], [/돌봄|가족|보호/, '가족 및 돌봄'],
  [/노인|어르신|경로/, '노인'], [/장애/, '장애인'], [/문화|체육|여가|관광/, '문화 및 여가'], [/교통|이동지원/, '교통'], [/에너지|전기요금|가스요금|수도요금|난방/, '에너지 및 공공요금'], [/생활안정|생계/, '생활안정']];
export function localItem(s, d = {}, c = null, { today, regions }) {
  const no = line(s.서비스ID, 60), title = line(s.서비스명, 200);
  if (!no || !title) return null;
  const user = str(s.사용자구분);
  if (user && !/개인|가구|국민|주민/.test(user) && /소상공인|법인|기업|시설|단체/.test(user)) return null; // 사업자·기관 대상은 이 모드에서 다루지 않는다
  const target = str(d.지원대상 ?? s.지원대상), crit = str(d.선정기준 ?? s.선정기준), body = `${target}\n${NONE.test(crit) ? '' : crit}`;
  const conds = [], more = (t) => conds.push({ k: 'text', level: 'req', text: t });
  if (c) {
    if (on(c.JA0101) !== on(c.JA0102)) more(on(c.JA0102) ? '여성' : '남성');
    const lo = num(c.JA0110) || null, hi = num(c.JA0111);
    const age = compact({ min: lo, max: hi != null && hi < 99 ? hi : null });
    if (Object.keys(age).length) conds.push({ k: 'age', level: 'req', ...age });
    const bs = BANDS.map((b) => on(c[b[0]])), n = bs.filter(Boolean).length;
    if (n && n < 5) {
      const i = bs.indexOf(true), j = bs.lastIndexOf(true);
      if (j - i + 1 === n && BANDS[j][2]) conds.push(compact({ k: 'median', level: 'req', min: BANDS[i][1], max: BANDS[j][2] }));
      else more('중위소득 구간 조건(원문 확인)');
    }
    const pick = (t) => Object.keys(t).filter((k) => on(c[k])).flatMap((k) => (Array.isArray(t[k]) ? t[k] : [typeof t[k] === 'string' ? { k: 'text', text: t[k] } : t[k]]));
    const [a, b] = [on(c.JA0322) ? [] : pick(TRAIT), on(c.JA0410) ? [] : pick(HOME)];
    // 두 묶음이 함께 필요한지, 하나만 맞으면 되는지는 문서에 없다 → 둘 다 있으면 단정하지 않는다
    for (const of of [a, b]) if (of.length) conds.push({ ...(of.length === 1 ? of[0] : { k: 'any', of }), level: a.length && b.length ? 'unsure' : 'req' });
    if (BIZ.some((k) => on(c[k]))) more('사업자·업종 관련 조건(원문 확인)');
  }
  // 글에만 적힌 조건이 남아 있으면 '적합 후보'로 올리지 않는다
  const has = (k) => conds.some((x) => x.k === k);
  if (!c) more('지원 조건 표를 받지 못함(원문 확인)');
  else if ((!has('median') && /소득|수급|차상위/.test(body)) || /재산|제외|한함|한하여|등급|판정|진단|거주기간|계속\s*거주|(?:개월|년)\s*이상/.test(body)) more('지원 대상·선정 기준 글에 추가 조건이 있음(원문 확인)');
  // 지역: 운영 기관의 지역만으로 거주지 제한이 있다고 보지 않는다
  const agency = line(s.소관기관명 ?? d.소관기관명, 80), at = regions.fromAgency(agency);
  let region = { scope: '불명' };
  if (at) {
    const words = ['관내', '시민', '군민', '구민', '도민', ...at.names.flatMap((n) => n.split(' '))].join('|');
    const live = new RegExp(`(?:${words})[^\\n.]{0,20}(?:거주|주소|주민등록)|(?:거주|주소|주민등록)[^\\n.]{0,20}(?:${words})`).test(body);
    const basis = !live ? '기관' : /근무|재직|사업장|직장/.test(body) ? '거주 또는 근무' : /학교|재학/.test(body) ? '거주 또는 학교' : '거주';
    region = { ...at, basis };
  } else if (/중앙/.test(str(s.소관기관유형)) && !regions.mentions(`${title}\n${body}`)) region = { scope: '전국', note: '중앙행정기관이 운영하고 지역 제한이 적혀 있지 않습니다' };
  // 신청기한
  const due = str(d.신청기한 ?? s.신청기한), p = period(due, today);
  const sch = p ? when(p) : /예산|소진/.test(due) ? { scheduleState: '예산 소진' } : /상시|연중|수시/.test(due) ? { scheduleState: '상시' } : /추후|별도\s*공지/.test(due) ? { scheduleState: '추후 공지' } : { scheduleState: '미확인' };
  const field = line(s.서비스분야, 40), look = `${field} ${title}`;
  return finish({
    id: `local:${no}`, title, agency, field, interests: LFIELD.filter(([re]) => re.test(look)).map((x) => x[1]), target: text(target, 300), conditionText: text(crit, 300),
    support: text(d.지원내용 ?? s.지원내용, 300), ...sch, applyText: line(due, 120), howToApply: text(d.신청방법 ?? s.신청방법, 200), documents: text(d.구비서류, 200), contact: line(d.문의처 || s.전화문의, 120),
    url: link(s.상세조회URL), applyUrl: link(d.온라인신청사이트URL), region, conds, srcUpdatedAt: line(d.수정일시 ?? s.수정일시, 30),
  });
}
// 내용 지문(rev): 나중에 수정공고를 알아볼 때 쓴다
function finish(x) {
  const it = compact(x);
  const { srcUpdatedAt, ...body } = it;
  return { ...it, rev: createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12) };
}

// ───────────── 요청
async function getJson(url, headers = {}) {
  let last;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, Number(process.env.PEOPLE_WAIT ?? 3000) * i));
    try {
      const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(40000) });
      const body = await res.text();
      if (!res.ok) { last = new Error(`HTTP ${res.status} ${body.slice(0, 200)}`); if (res.status < 500 && res.status !== 429) break; continue; }
      try { return JSON.parse(body); } catch { last = new Error(`JSON이 아닌 응답: ${body.slice(0, 200)}`); break; }
    } catch (e) { last = new Error(`연결 실패: ${e.message}`); }
  }
  throw last;
}
const uniq = (rows, key) => [...new Map(rows.map((r) => [str(r[key]), r])).values()];
function enough(got, total, name) { // 일부만 받았으면 저장하지 않는다
  if (!got) throw new Error(`${name}: 받은 공고가 0건`);
  if (total && got < total * 0.98) throw new Error(`${name}: 전체 ${total}건 중 ${got}건만 받음`);
}
async function fetchYouth(key) {
  const rows = [], size = 100;
  let total = null;
  for (let page = 1; page <= 200; page++) {
    const j = await getJson(`https://www.youthcenter.go.kr/go/ythip/getPlcy?${new URLSearchParams({ apiKeyNm: key, pageNum: page, pageSize: size, pageType: '1', rtnType: 'json' })}`);
    const box = j?.result ?? j, list = box?.youthPolicyList ?? j?.youthPolicyList;
    if (!Array.isArray(list)) throw new Error(`정책 목록을 찾지 못한 응답: ${JSON.stringify(j).slice(0, 200)}`);
    const pg = box.pagging ?? box.paging ?? box;
    total ??= num(pg.totCount ?? pg.totalCount);
    rows.push(...list);
    if (!list.length || (total ? rows.length >= total : list.length < size)) break;
  }
  const u = uniq(rows, 'plcyNo');
  enough(u.length, total, '온통청년');
  return u;
}
async function fetchGov(key, name) {
  const rows = [], size = 500;
  let total = null, plain = key;
  try { plain = decodeURIComponent(key); } catch { /* 이미 풀린 키 */ } // 포털은 같은 키를 두 모양(Encoding·Decoding)으로 준다
  for (let page = 1; page <= 200; page++) {
    const j = await getJson(`https://api.odcloud.kr/api/gov24/v3/${name}?${new URLSearchParams({ page, perPage: size, returnType: 'JSON', serviceKey: plain })}`);
    if (!Array.isArray(j?.data)) throw new Error(`${name} 목록을 찾지 못한 응답: ${JSON.stringify(j).slice(0, 200)}`);
    total ??= num(j.totalCount);
    rows.push(...j.data);
    if (!j.data.length || (total ? rows.length >= total : j.data.length < size)) break;
  }
  const u = uniq(rows, '서비스ID');
  enough(u.length, total, `공공서비스 ${name}`);
  return u;
}

// ───────────── 저장
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
function put(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const { items, ...head } = data; // 한 건에 한 줄: 바뀐 공고만 기록에 남는다
  const body = `${JSON.stringify(head).slice(0, -1)}${Object.keys(head).length ? ',' : ''}"items":[\n${items.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`;
  JSON.parse(body);
  writeFileSync(`${file}.tmp`, body, 'utf8');
  renameSync(`${file}.tmp`, file);
}
const live = (items, today) => items.filter((x) => x && x.scheduleState !== '마감' && !(x.applyEnd && x.applyEnd < today));
const order = (a, b) => a.id.localeCompare(b.id);
function guard(dir, main, count, total) { // 갑자기 절반 아래로 줄면 출처 오류로 보고 기존 저장본을 지킨다
  if (!count) throw new Error('신청할 수 있는 공고가 0건이라 저장하지 않음');
  const old = read(join(dir, main))?.total;
  if (old && total < old / 2) throw new Error(`공고 수가 ${old}건에서 ${total}건으로 크게 줄어 저장하지 않음`);
}
export function saveYouth(dir, rows, ctx) {
  const items = live(rows.map((r) => youthItem(r, ctx)), ctx.today).sort(order);
  guard(dir, 'youth.json', items.length, rows.length);
  put(join(dir, 'youth.json'), { source: '온통청년 청년정책 Open API', updatedAt: ctx.now, total: rows.length, count: items.length, items });
  return items.length;
}
export function saveLocal(dir, { list, detail, cond }, ctx) {
  const [D, C] = [detail, cond].map((a) => new Map(a.map((x) => [str(x.서비스ID), x])));
  const items = live(list.map((s) => localItem(s, D.get(str(s.서비스ID)), C.get(str(s.서비스ID)) ?? null, ctx)), ctx.today).sort(order);
  guard(dir, 'local.json', items.length, list.length);
  // 한 시·도에만 관계된 공고는 시·도 파일로 나눠, 화면이 필요한 만큼만 읽게 한다
  const main = [], parts = {};
  for (const x of items) {
    const sd = [...new Set((x.region.codes ?? []).map((c) => c.slice(0, 2)))];
    if (sd.length === 1) (parts[sd[0]] ??= []).push(x); else main.push(x);
  }
  for (const [c, xs] of Object.entries(parts)) put(join(dir, `local-${c}.json`), { updatedAt: ctx.now, items: xs });
  put(join(dir, 'local.json'), { source: '행정안전부 대한민국 공공서비스(혜택) 정보', updatedAt: ctx.now, total: list.length, count: items.length, parts: Object.fromEntries(Object.entries(parts).map(([c, xs]) => [c, xs.length])), items: main });
  for (const f of readdirSync(dir)) if (/^local-\d\d\.json$/.test(f) && !parts[f.slice(6, 8)]) rmSync(join(dir, f));
  return items.length;
}

export async function main({ dir = join(ROOT, 'data', 'people'), now = new Date(), force = process.env.PEOPLE_FORCE === '1' } = {}) {
  const today = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10); // 한국 날짜
  const ctx = { today, now: now.toISOString(), regions: makeRegions(JSON.parse(readFileSync(join(ROOT, 'data', 'regions.json'), 'utf8'))) };
  const jobs = [
    ['온통청년', 'YOUTH_API_KEY', 'youth.json', async (k) => saveYouth(dir, await fetchYouth(k), ctx)],
    ['공공서비스(혜택)', 'GOV24_API_KEY', 'local.json', async (k) => {
      const [list, detail, cond] = [await fetchGov(k, 'serviceList'), await fetchGov(k, 'serviceDetail'), await fetchGov(k, 'supportConditions')];
      return saveLocal(dir, { list, detail, cond }, ctx);
    }],
  ];
  const result = {};
  for (const [name, env, file, run] of jobs) {
    const key = process.env[env]?.trim();
    if (!key) { console.log(`${name}: 인증키(${env})가 없어 건너뜀. 저장된 파일은 그대로입니다.`); result[file] = '키 없음'; continue; }
    const at = Date.parse(read(join(dir, file))?.updatedAt ?? '');
    if (!force && now - at < DAY * 20 / 24) { console.log(`${name}: 받아온 지 20시간이 안 돼 건너뜀.`); result[file] = '최근'; continue; }
    try { const n = await run(key); console.log(`${name}: ${n}건 저장`); result[file] = n; } catch (e) {
      // GitHub 실행 화면에 노란 경고로 보이게 한다. 기존 저장본은 그대로 둔다
      console.log(`::warning::${name} 수집 실패. 이전 저장본을 그대로 씁니다. ${mask(e.message).replace(/\s+/g, ' ').slice(0, 300)}`);
      result[file] = '실패';
    }
  }
  return result;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv(join(ROOT, '.env'));
  await main();
}
