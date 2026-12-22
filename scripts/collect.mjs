// 공고드림 1단계: 기업마당 공고 수집 → 정리 → data/notices.json 저장
// Node 20 기본 기능만 사용(npm 설치 없음). 판정은 하지 않는다(judge.js 담당).
// 실행: node scripts/collect.mjs   (요약에 빈칸 표시가 있는 공고만 다시 분석: --redo-blank-summary)

import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeAll } from '../judge.js'; // AI 분석 대상을 고를 때만 씀(notices.json에 판정을 저장하지 않음)
import { track, mergeRows, addChanges, sourceHash, fullHash, sameFull, aiFieldsSince, keyOf, cacheKeyOf } from './track.mjs'; // 공고 비교·변경 이력

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const API = 'https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do';
const DETAIL = 'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=';
const PAGE_UNIT = 500; // 한 번에 최대 500건으로 본다 [제안]
const MAX_PAGES = 20;
const STOP_AFTER = 3; // 처음부터 연달아 3개 분야가 실패하면 기업마당 전체 문제로 보고 나머지는 요청하지 않는다 [제안]

// ───────────────────────── 1. .env 읽기 (내용은 절대 출력하지 않음)
function loadEnv(file = join(ROOT, '.env')) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v; // 이미 있는 환경변수(GitHub 비밀값)가 우선
  }
  return true;
}

// 화면에 내보내는 글에서 인증키를 가린다
function mask(text) {
  let s = String(text);
  for (const name of ['BIZINFO_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY']) {
    const key = process.env[name];
    if (key && key.length >= 8) s = s.split(key).join('***');
  }
  return s.replace(/crtfcKey=[^&\s"']+/g, 'crtfcKey=***').replace(/([?&]key=)[^&\s"']+/g, '$1***');
}

// ───────────────────────── 2. 응답 항목 이름 연결표 (안내서 이름 / 같은 뜻의 다른 이름)
const FIELD_MAP = [
  // [정리된 이름, 안내서 이름, 다른 이름]
  ['id', 'pblancId', 'seq'],
  ['title', 'pblancNm', 'title'],
  ['url', 'pblancUrl', 'link'],
  ['summary', 'bsnsSumryCn', 'description'],
  ['period', 'reqstBeginEndDe', 'reqstDt'],
  ['target', 'trgetNm', null],
  ['field', 'pldirSportRealmLclasCodeNm', 'lcategory'],
  ['hashtags', 'hashTags', 'hashtags'],
  ['agency', 'jrsdInsttNm', 'author'],
  ['operator', 'excInsttNm', null],
  ['howToApply', 'reqstMthPapersCn', null],
  ['applyUrl', 'rceptEngnHmpgUrl', null],
  ['contact', 'refrncNm', null],
  ['registeredAt', 'creatPnttm', 'pubDate'],
  ['views', 'inqireCo', null],
  ['totCnt', 'totCnt', null],
  ['bodyFileUrl', 'printFlpthNm', null],
  ['bodyFileName', 'printFileNm', null],
  ['attachUrl', 'flpthNm', null],
  ['attachName', 'fileNm', null],
  ['sourceUpdatedAt', 'updtPnttm', null],
];

// 두 이름을 모두 받아들이는 연결 함수 (예: pblancNm 없으면 title)
function pick(raw, name) {
  const row = FIELD_MAP.find((r) => r[0] === name);
  for (const k of [row[1], row[2]]) {
    if (!k) continue;
    const v = raw[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return null;
}

function printMappingTable(keys) {
  const has = (k) => (k && keys.includes(k) ? '있음' : k ? '없음' : '-');
  console.log('\n[항목 이름 연결표] 실제 응답 1건 기준');
  console.log('정리된 이름 | 안내서 이름 (실제) | 다른 이름 (실제) | 사용');
  for (const [name, a, b] of FIELD_MAP) {
    const use = keys.includes(a) ? a : b && keys.includes(b) ? b : '(없음)';
    console.log(`${name} | ${a} (${has(a)}) | ${b ?? '-'} (${has(b)}) | ${use}`);
  }
  const known = new Set(FIELD_MAP.flatMap((r) => [r[1], r[2]]).filter(Boolean));
  const extra = keys.filter((k) => !known.has(k));
  console.log('표에 없는 실제 항목:', extra.length ? extra.join(', ') : '(없음)');
}

// ───────────────────────── 3. 기업마당 요청
class ApiError extends Error { constructor(kind, message) { super(message); this.kind = kind; } } // kind: 연결 실패 | 인증 오류 | 응답 형식 오류
const AUTH_RE = /인증\s*키|인증\s*오류|crtfcKey|unauthorized|forbidden|api\s*key/i;
const hasEmptyList = (v) => (Array.isArray(v) ? v.length === 0 : !!v && typeof v === 'object' && Object.values(v).some(hasEmptyList));

function findItems(json) {
  // 응답 모양을 추측하지 않고, 객체가 담긴 첫 배열을 찾는다
  if (Array.isArray(json)) return json.length && typeof json[0] === 'object' ? json : null;
  if (json && typeof json === 'object') {
    for (const v of Object.values(json)) {
      const found = findItems(v);
      if (found) return found;
    }
  }
  return null;
}

// 일시적인 문제(연결 실패·시간 초과·HTTP 429·5xx)일 때만 기다렸다 다시 시도한다. 인증 오류·형식 오류는 다시 시도하지 않는다
const RETRY_WAITS = [5000, 15000, 30000]; // 최대 3번 다시 시도
const REQ_TIMEOUT = 30000; // 요청 1번의 시간 제한
const NET_BUDGET = 10 * 60 * 1000; // 기업마당 수집 전체 상한 10분 [제안]: 자동 실행 제한 20분 안에 AI 분석·저장 시간을 남긴다
let netDeadline = null; // 첫 요청 때 정함
const netOverdue = () => netDeadline !== null && Date.now() >= netDeadline;
// 기록에 남길 글: 인증키를 가리고, 요청 주소·접속 IP도 가린다
const hideAddr = (s) => mask(s).replace(/https?:\/\/[^\s"'<>]+/g, '(요청 주소 가림)').replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '(주소 가림)');
const isRetryable = (e) => e instanceof ApiError && e.retry === true;

async function fetchOnce(url) {
  let res, body;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(REQ_TIMEOUT) });
    body = await res.text();
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    const code = e?.cause?.code ?? (typeof e?.code === 'string' ? e.code : null) ?? e?.cause?.name ?? e?.name ?? '알 수 없음'; // 예: ECONNRESET, ENOTFOUND, UND_ERR_CONNECT_TIMEOUT
    const why = e?.cause?.message ? ` · ${hideAddr(e.cause.message)}` : '';
    const err = new ApiError('연결 실패', `${timeout ? `시간 초과(${REQ_TIMEOUT / 1000}초)` : '연결 실패'} [원인 코드: ${code}] ${hideAddr(e?.message ?? '')}${why}`);
    err.retry = true;
    throw err;
  }
  if (!res.ok) {
    const err = new ApiError([401, 403].includes(res.status) ? '인증 오류' : '연결 실패', `호출 거절 (HTTP ${res.status})\n--- 응답 본문 ---\n${hideAddr(body).slice(0, 3000)}`);
    err.retry = res.status === 429 || res.status >= 500;
    throw err;
  }
  return body;
}

async function fetchPage(field, pageUnit, pageIndex) {
  const q = new URLSearchParams({
    crtfcKey: process.env.BIZINFO_API_KEY,
    dataType: 'json', // 꼭 적기 (안 적으면 XML)
    searchLclasId: field,
    pageUnit: String(pageUnit),
    pageIndex: String(pageIndex),
  }); // 지역 hashtags는 넣지 않는다(0건 문제) → 받은 뒤 거른다
  netDeadline ??= Date.now() + NET_BUDGET;
  let body;
  for (let attempt = 0; ; attempt++) {
    if (netOverdue()) throw new ApiError('연결 실패', `기업마당 수집 제한 시간(${NET_BUDGET / 60000}분)을 넘겨 더 요청하지 않음`);
    try {
      body = await fetchOnce(`${API}?${q}`);
      if (attempt) console.log(`  [분야 ${field} ${pageIndex}쪽] 다시 시도 ${attempt}번째에 성공`);
      break;
    } catch (e) {
      const wait = RETRY_WAITS[attempt];
      if (!isRetryable(e) || wait === undefined) {
        if (attempt) e.message += `\n(다시 시도 ${attempt}번 모두 실패)`;
        throw e;
      }
      if (Date.now() + wait + REQ_TIMEOUT > netDeadline) {
        e.message += `\n(수집 제한 시간 ${NET_BUDGET / 60000}분이 모자라 더 다시 시도하지 않음)`;
        throw e;
      }
      console.log(`  [분야 ${field} ${pageIndex}쪽] ${e.message.split('\n')[0]} → ${wait / 1000}초 뒤 다시 시도 (${attempt + 1}/${RETRY_WAITS.length})`);
      await sleep(wait);
    }
  }
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    throw new ApiError(AUTH_RE.test(body) ? '인증 오류' : '응답 형식 오류', `JSON이 아닌 응답 (인증키·IP 문제일 수 있음)\n--- 응답 본문 ---\n${mask(body).slice(0, 3000)}`);
  }
  const items = findItems(json);
  if (!items && hasEmptyList(json) && !AUTH_RE.test(body)) { // 빈 목록: 전체 건수가 0이라고 함께 와야 '정상 0건'으로 믿는다
    const zero = json.totCnt === undefined || json.totCnt === null || json.totCnt === '' ? NaN : Number(json.totCnt);
    return { items: [], totCnt: Number.isFinite(zero) ? zero : null };
  }
  if (!items) throw new ApiError(AUTH_RE.test(body) ? '인증 오류' : '응답 형식 오류', `공고 목록을 찾지 못한 응답\n--- 응답 본문 ---\n${mask(body).slice(0, 3000)}`);
  const top = json && typeof json === 'object' && !Array.isArray(json) ? json : {};
  const tot = Number(items[0]?.totCnt ?? top.totCnt ?? NaN);
  return { items, totCnt: Number.isFinite(tot) ? tot : null };
}

// 한 분야를 받는다. 실패해도 던지지 않고 상태로 알려 준다 → 다른 분야는 계속 받는다. (일시적인 실패의 다시 시도는 fetchPage가 맡는다)
async function fetchField(field, name, report) {
  const info = (status, x = {}) => ({ field, name, status, complete: false, usable: false, total: null, rows: 0, unique: 0, repeated: 0, noId: 0, noTitle: 0, reason: null, ...x });
  const failed = (e, where) => {
    if (!(e instanceof ApiError)) throw e;
    console.error(`\n[분야 ${field} ${name}] ${where} 기업마당 호출 실패: ${e.message}`);
    return e.kind;
  };
  // ① 1건만 받아 실제 항목 이름과 전체 건수 확인
  let probe;
  try { probe = await fetchPage(field, 1, 1); } catch (e) { const kind = failed(e, '건수 확인'); return { rows: [], info: info(kind, { reason: '건수 확인 요청 실패' }) }; }
  if (!probe.items.length) {
    const sure = probe.totCnt === 0;
    console.log(`\n[분야 ${field} ${name}] 공고 0건${sure ? '' : ' (정상인지 확인할 수 없음)'}`);
    return { rows: [], info: sure ? info('정상 0건', { complete: true, usable: true, total: 0 }) : info('0건(정상 여부 확인 불가)', { total: probe.totCnt, reason: '빈 목록이 왔지만 전체 건수가 0이라는 표시가 없음' }) };
  }
  if (!report.keysShown) {
    const keys = Object.keys(probe.items[0]);
    console.log(`\n[분야 ${field}] 실제 응답 항목 이름 (${keys.length}개):`);
    console.log(keys.join(', '));
    printMappingTable(keys);
    report.keysShown = true;
  }
  console.log(`\n[분야 ${field} ${name}] totCnt = ${probe.totCnt ?? '(없음)'}`);

  // ② 500건씩 나눠 받기
  const out = [];
  let last = 0, total = probe.totCnt, broken = null;
  const pages = probe.totCnt ? Math.ceil(probe.totCnt / PAGE_UNIT) : MAX_PAGES;
  for (let p = 1; p <= Math.min(pages, MAX_PAGES); p++) {
    let got;
    try { got = await fetchPage(field, PAGE_UNIT, p); } catch (e) { broken = failed(e, `${p}쪽`); break; }
    const { items, totCnt } = got;
    if (totCnt !== null) total = Math.max(total ?? 0, totCnt); // 도중에 건수가 달라지면 큰 쪽을 믿는다
    out.push(...items);
    last = items.length;
    console.log(`  ${p}쪽: ${items.length}건`);
    if (items.length < PAGE_UNIT) break;
  }
  // 끝까지 받았는지: 줄 수가 아니라 서로 다른 공고번호 수로 본다. 같은 분야 안에서 겹치면 그만큼 다른 공고가 빠졌을 수 있다.
  // (여러 분야에 같은 공고가 있는 것은 정상이므로 분야마다 따로 센다) 더 받으려고 다시 요청하지는 않는다
  const unique = new Set(out.map((r) => clean(pick(r, 'id'))).filter(Boolean)).size;
  const noId = out.filter((r) => !clean(pick(r, 'id'))).length;
  const repeated = out.length - noId - unique;
  const noTitle = out.filter((r) => clean(pick(r, 'id')) && !clean(pick(r, 'title'))).length;
  const x = { total, rows: out.length, unique, repeated, noId, noTitle };
  if (broken && !out.length) return { rows: [], info: info(broken, { ...x, reason: '목록 요청 실패' }) };
  if (noId + noTitle >= out.length / 2) return { rows: [], info: info('필수 정보 누락', { ...x, reason: `공고번호·제목 빠진 항목이 절반 이상(${noId + noTitle}/${out.length})이라 이 분야는 쓰지 않음` }) };
  const reason = broken ? `받는 도중 끊김(${broken})` : total && unique < total ? (out.length < total ? '전체 건수보다 적게 받음' : repeated ? '중복 때문에 다른 공고가 빠졌을 수 있음' : '공고번호가 없는 항목이 있음')
    : !total && repeated ? '전체 건수를 모르는데 중복이 있음'
      : last >= PAGE_UNIT && (!total || out.length > total) ? '마지막 쪽이 꽉 차 뒤에 더 있을 수 있음'
        : noId ? '공고번호가 없는 항목이 있음' : null;
  if (reason) console.log(`::warning::분야 ${field} ${name}: ${reason} (전체 ${total ?? '모름'} · 받은 줄 ${out.length} · 서로 다른 공고 ${unique})`);
  const status = !reason ? '정상 수집' : !broken && repeated && out.length >= (total ?? 0) ? '중복 수집' : !broken && noId ? '필수 정보 누락' : '불완전 수집';
  return { rows: out, info: info(status, { ...x, complete: !reason, usable: !broken, reason }) };
}

// ───────────────────────── 4. 지역 판단
const SIDO = [
  // [짧은 이름, 이름표(긴 이름 포함)]
  ['서울', ['서울특별시', '서울시', '서울']],
  ['부산', ['부산광역시', '부산시', '부산']],
  ['대구', ['대구광역시', '대구시', '대구']],
  ['인천', ['인천광역시', '인천시', '인천']],
  ['광주', ['광주광역시', '광주']],
  ['대전', ['대전광역시', '대전시', '대전']],
  ['울산', ['울산광역시', '울산시', '울산']],
  ['세종', ['세종특별자치시', '세종시', '세종']],
  ['경기', ['경기도', '경기']],
  ['강원', ['강원특별자치도', '강원도', '강원']],
  ['충북', ['충청북도', '충북']],
  ['충남', ['충청남도', '충남']],
  ['전북', ['전북특별자치도', '전라북도', '전북']],
  ['전남', ['전라남도', '전남']],
  ['경북', ['경상북도', '경북']],
  ['경남', ['경상남도', '경남']],
  ['제주', ['제주특별자치도', '제주도', '제주']],
];
// 경기도 31개 시·군 (긴 이름부터 확인: 남양주 → 양주)
const GG = ['수원', '성남', '의정부', '안양', '부천', '광명', '평택', '동두천', '안산', '고양', '과천', '구리', '남양주',
  '오산', '시흥', '군포', '의왕', '하남', '용인', '파주', '이천', '안성', '김포', '화성', '광주', '양주', '포천',
  '여주', '연천', '가평', '양평'].sort((a, b) => b.length - a.length);
// 기업마당 지역 태그 16개 (전남광주는 하나)
const TAG_REGIONS = ['서울', '부산', '대구', '인천', '전남광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남',
  '전북', '경북', '경남', '제주'];

// 경기 외 시·군 → 시·도 (광역시의 군 포함)
const SIGUNGU_ETC = {
  강원: '춘천 원주 강릉 동해 태백 속초 삼척 홍천 횡성 영월 평창 정선 철원 화천 양구 인제 고성 양양',
  충북: '청주 충주 제천 보은 옥천 영동 증평 진천 괴산 음성 단양',
  충남: '천안 공주 보령 아산 서산 논산 계룡 당진 금산 부여 서천 청양 홍성 예산 태안',
  전북: '전주 군산 익산 정읍 남원 김제 완주 진안 무주 장수 임실 순창 고창 부안',
  전남: '목포 여수 순천 나주 광양 담양 곡성 구례 고흥 보성 화순 장흥 강진 해남 영암 무안 함평 영광 장성 완도 진도 신안',
  경북: '포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 의성 청송 영양 영덕 청도 고령 성주 칠곡 예천 봉화 울진 울릉',
  경남: '창원 진주 통영 사천 김해 밀양 거제 양산 의령 함안 창녕 고성 남해 하동 산청 함양 거창 합천',
  제주: '제주 서귀포',
  부산: '기장', 대구: '달성 군위', 인천: '강화 옹진', 울산: '울주',
};
// 이름 → 해당 시·도 목록 (고성은 강원·경남 둘, 광주시는 경기 광주시·광주광역시 둘)
const SGG = new Map();
for (const [sd, list] of [...Object.entries(SIGUNGU_ETC), ['경기', GG.join(' ')]]) {
  for (const n of list.split(' ')) SGG.set(n, [...(SGG.get(n) ?? []), sd]);
}
SGG.get('광주').push('광주');
const SGG_NAMES = [...SGG.keys()].sort((a, b) => b.length - a.length);
// 보통 낱말과 겹치는 이름: '시·군'이 붙어 있을 때만 지역으로 본다 (예: 예산 소진, 고령 농업인, 음성 인식)
const RISKY = new Set(['예산', '고령', '장수', '음성', '진도', '강진', '상주', '보은', '영광', '경주', '구미', '동해', '성주',
  '영동', '청도', '보성', '의성', '광명', '화성', '구리', '오산', '하남', '안성', '여주', '이천', '고양', '군산', '공주',
  '남원', '부안', '양구', '정선', '진안', '무주', '청송', '영양', '하동', '남해', '김해', '양산', '사천', '울진', '광주', '고성']);
// '○○시·○○군' 꼴이지만 지역이 아닌 말
const NOT_PLACE = new Set(['필요시', '신청시', '선정시', '접수시', '발생시', '변경시', '제출시', '해당시', '계약시', '입주시',
  '참여시', '협약시', '수료시', '완료시', '위반시', '취소시', '적발시', '소진시', '마감시', '모집시', '도래시', '종료시',
  '기업군', '제품군', '산업군', '품목군', '분야군', '직무군', '업종군', '대상군', '후보군', '기술군', '상품군', '고객군']);
const SHORT_DO = ['충북', '충남', '전북', '전남', '경북', '경남'];

function sidoIn(text) {
  for (const [short, names] of SIDO) if (names.some((n) => text.includes(n))) return short;
  return null;
}

// 글 안의 지역 이름 찾기. bare=true(공고명)면 '서천'처럼 시·군을 안 붙인 이름과 '서울' 같은 짧은 이름도 본다.
function findPlaces(text, bare) {
  const t = ` ${text} `;
  const found = []; // { sidos[], sigungu, word }
  for (const [short, names] of SIDO) {
    for (const n of names) {
      if (n === short && !SHORT_DO.includes(n)) {
        if (!bare || n === '경기' || n === '광주') continue; // '경기'(경제 경기)·'광주'(경기 광주시)는 짧은 이름으로 판단 안 함
        if (!new RegExp(`[^가-힣]${n}(?=[^가-힣]|시|도|지역|권|형|소재)`).test(t)) continue;
      } else if (!t.includes(n)) continue;
      found.push({ sidos: [short], sigungu: null, word: n });
      break;
    }
  }
  let rest = t;
  for (const n of SGG_NAMES) {
    const withSuffix = new RegExp(`([^가-힣])${n}(시|군)`, 'g');
    const bareRe = new RegExp(`([^가-힣])${n}(?=[^가-힣])`, 'g');
    let hit = null;
    if (withSuffix.test(rest)) { hit = `${n}${rest.match(new RegExp(`${n}(시|군)`))[1]}`; rest = rest.replace(withSuffix, '$1 '); }
    else if (bare && !RISKY.has(n) && bareRe.test(rest)) { hit = n; rest = rest.replace(bareRe, '$1 '); }
    if (!hit) continue;
    const sidos = SGG.get(n);
    found.push({ sidos, sigungu: sidos.length === 1 ? n : null, word: hit });
  }
  const unknown = bare
    ? [...rest.matchAll(/[^가-힣]([가-힣]{2,3}(시|군))(?=[^가-힣]|[의에은는과와이가을를청민내])/g)]
      .map((m) => m[1]).filter((w) => !NOT_PLACE.has(w))
    : [];
  return { found, unknown };
}

// 공고명(대괄호 밖)·개요에서 지역 이름 찾기 → 한 지역이면 그 지역, 여러 지역·모르는 이름이면 '불명'
function regionFromText(title, summary) {
  const a = findPlaces(String(title ?? '').replace(/[\[【][^\]】]*[\]】]/g, ' '), true);
  const b = findPlaces(String(summary ?? '').slice(0, 1500), false);
  const found = [...a.found, ...b.found];
  const words = [...new Set(found.map((f) => f.word))];
  const sure = found.filter((f) => f.sidos.length === 1);
  const sidos = [...new Set(sure.map((f) => f.sidos[0]))];
  if (sidos.length === 1) {
    const sd = sidos[0];
    // 애매한 이름(고성 등)이 다른 시·도를 가리키면 판단 보류
    if (found.some((f) => !f.sidos.includes(sd))) return { sido: null, sigungu: null, scope: '불명', basis: `공고명·개요에 여러 지역 이름(${words.join(', ')})` };
    const sggs = [...new Set(found.filter((f) => f.sigungu).map((f) => f.sigungu))];
    return sggs.length === 1
      ? { sido: sd, sigungu: sggs[0], scope: '시군', basis: `공고명·개요의 '${words.join("', '")}'` }
      : { sido: sd, sigungu: null, scope: '시도', basis: `공고명·개요의 '${words.join("', '")}'` };
  }
  if (sidos.length > 1) return { sido: null, sigungu: null, scope: '불명', basis: `공고명·개요에 여러 시·도 이름(${words.join(', ')})` };
  if (found.length) return { sido: null, sigungu: null, scope: '불명', basis: `'${words.join(', ')}' 이름이 여러 시·도에 있음` };
  if (a.unknown.length) return { sido: null, sigungu: null, scope: '불명', basis: `공고명의 '${a.unknown[0]}' 소속 시·도를 확인하지 못함` };
  return null;
}

// 공고명 대괄호 안 글자: [파주] → 경기 파주, [경기] → 경기
function regionFromBracket(title) {
  const tags = [...String(title).matchAll(/[\[【(]([^\]】)]{1,15})[\]】)]/g)].map((m) => m[1].trim());
  for (const t of tags) {
    if (t === '예시') continue;
    if (t.includes('전국')) return { sido: null, sigungu: null, scope: '전국', basis: `공고명 [${t}]` };
    const gg = GG.find((g) => t.replace(/(시|군)$/, '') === g || t === `경기 ${g}` || t === `경기${g}`);
    if (gg && !(gg === '광주' && !t.includes('경기'))) return { sido: '경기', sigungu: gg, scope: '시군', basis: `공고명 [${t}]` };
    const s = sidoIn(t);
    if (s) {
      // [경기] 파주시·[충남] 태안군 … 처럼 대괄호 뒤에 그 시·도의 시·군 이름이 오면 시·군까지 잡는다
      const rest = String(title).replace(/[\[【(][^\]】)]*[\]】)]/g, ' ');
      const sub = findPlaces(rest, false).found.find((f) => f.sidos.includes(s) && /(시|군)$/.test(f.word) && SGG.has(f.word.slice(0, -1)));
      if (sub) return { sido: s, sigungu: sub.word.slice(0, -1), scope: '시군', basis: `공고명 [${t}] + '${sub.word}'` };
    }
    if (s) return { sido: s, sigungu: null, scope: '시도', basis: `공고명 [${t}]` };
  }
  return null;
}

// 기관 이름: 경기테크노파크 → 경기, 안산시 → 경기 안산
function regionFromAgency(name, label) {
  if (!name) return null;
  const n = String(name);
  const gg = GG.find((g) => new RegExp(`${g}(시|군)`).test(n) && !(g === '광주' && !n.includes('경기')) && !(g === '양주' && n.includes('남양주')));
  if (gg) return { sido: '경기', sigungu: gg, scope: '시군', basis: `${label} '${n}'` };
  // 경기 외 시·군 (예: 태안군청) — 이름이 한 시·도에만 있을 때만
  const etc = SGG_NAMES.find((g) => SGG.get(g).length === 1 && SGG.get(g)[0] !== '경기' && new RegExp(`${g}(시|군)`).test(n));
  if (etc) return { sido: SGG.get(etc)[0], sigungu: etc, scope: '시군', basis: `${label} '${n}'` };
  const s = sidoIn(n);
  if (s) return { sido: s, sigungu: null, scope: '시도', basis: `${label} '${n}'` };
  return null;
}

function regionFromTags(tags) {
  if (tags.includes('전국')) return { sido: null, sigungu: null, scope: '전국', basis: '태그 전국' };
  const covered = TAG_REGIONS.filter((r) =>
    r === '전남광주' ? tags.some((t) => ['전남광주', '전남', '광주'].includes(t)) : tags.includes(r));
  if (covered.length === TAG_REGIONS.length) return { sido: null, sigungu: null, scope: '전국', basis: '시·도 태그 16개 전부' };
  if (covered.length === 1) {
    const s = covered[0] === '전남광주' ? '전남' : covered[0];
    return { sido: s, sigungu: null, scope: '시도', basis: `태그 ${covered[0]} 하나` };
  }
  if (covered.length > 1) return { sido: null, sigungu: null, scope: '불명', basis: `시·도 태그 ${covered.length}개(일부)` };
  return null;
}

function judgeRegion(title, operator, agency, tags, summary) {
  return regionFromBracket(title)
    ?? regionFromAgency(operator, '수행기관')
    ?? regionFromAgency(agency, '소관기관')
    ?? regionFromText(title, summary) // 태그가 전부 붙어 있어도 글 안에 지역 이름이 있으면 그것이 먼저
    ?? regionFromTags(tags)
    ?? { sido: null, sigungu: null, scope: '불명', basis: '지역 표시 없음' };
}

// ───────────────────────── 5. 정리
function clean(v) {
  if (v === null || v === undefined) return null;
  const s = String(v)
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return s || null;
}

function toDate(s) {
  const m = String(s).match(/(\d{4})[.\-/]?\s*(\d{1,2})[.\-/]?\s*(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function parsePeriod(text) {
  const t = clean(text) ?? '';
  const dates = [...t.matchAll(/\d{4}[.\-/]?\s*\d{1,2}[.\-/]?\s*\d{1,2}/g)].map((m) => toDate(m[0]));
  let applyStart = null, applyEnd = null;
  if (dates.length >= 2) [applyStart, applyEnd] = [dates[0], dates[dates.length - 1]];
  else if (dates.length === 1) {
    if (/~\s*$/.test(t)) applyStart = dates[0]; // "2026-12-01 ~" 끝 날짜 없음
    else if (/~/.test(t) && t.indexOf('~') < t.search(/\d{4}/)) applyEnd = dates[0];
    else applyEnd = dates[0];
  }
  // 날짜 있음 → '날짜' / 상시·선착순 → '상시' / 그 밖(예산 소진·모집 완료·추후 공지 등) → '일정 미정'
  const scheduleState = applyEnd ? '날짜' : /상시|선착순/.test(t) ? '상시' : '일정 미정';
  return { applyStart, applyEnd, applyText: t || null, scheduleState };
}

function splitTags(v) {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : String(v).split(/[,#]/);
  return [...new Set(arr.map((x) => String(x).trim()).filter(Boolean))];
}

function absUrl(u) {
  if (!u) return null;
  const s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/')) return `https://www.bizinfo.go.kr${s}`;
  return null;
}

function normalize(raw) {
  const id = clean(pick(raw, 'id'));
  const title = clean(pick(raw, 'title'));
  const agency = clean(pick(raw, 'agency'));
  const operator = clean(pick(raw, 'operator'));
  const hashtags = splitTags(pick(raw, 'hashtags'));
  const views = Number(pick(raw, 'views'));
  const summary = clean(pick(raw, 'summary'));
  return {
    id,
    title,
    region: judgeRegion(title ?? '', operator, agency, hashtags, summary),
    agency,
    operator,
    field: clean(pick(raw, 'field')),
    target: clean(pick(raw, 'target')),
    hashtags,
    ...parsePeriod(pick(raw, 'period')),
    summary,
    howToApply: clean(pick(raw, 'howToApply')),
    url: absUrl(pick(raw, 'url')) ?? (id ? DETAIL + encodeURIComponent(id) : null),
    applyUrl: absUrl(pick(raw, 'applyUrl')),
    contact: clean(pick(raw, 'contact')),
    registeredAt: clean(pick(raw, 'registeredAt')),
    views: Number.isFinite(views) ? views : null,
  };
}

// 화면에는 쓰지 않고 비교에만 쓰는 정보: 첨부파일 이름·번호, 수정일로 보이는 값, clean()이 지우는 < > 안의 글
function extraOf(raw) {
  const file = (name, url) => {
    const nm = clean(pick(raw, name)), u = clean(pick(raw, url));
    const no = u?.match(/atchFileId=([^&\s@|]+)/i)?.[1]; // 같은 이름으로 파일만 바꾼 경우
    return nm || no ? [nm, no].filter(Boolean).join(' · ') : null;
  };
  const texts = ['title', 'summary', 'howToApply', 'period', 'target'].map((k) => String(pick(raw, k) ?? '').replace(/<br\s*\/?>/gi, '\n'));
  return {
    attachments: [file('bodyFileName', 'bodyFileUrl'), file('attachName', 'attachUrl')].filter(Boolean),
    bracketText: texts.flatMap((s) => s.match(/<[^>]+>/g) ?? []).filter((s) => !/^<[/!]?[a-z!-]/i.test(s)),
    sourceUpdatedAt: clean(pick(raw, 'sourceUpdatedAt')),
  };
}
// 이번 응답 전체에 한 번도 없던 항목(빈 값이 아니라 항목 자체가 없음) → 바뀐 것으로 보지 않는다
function unknownFields(rows) {
  const keys = new Set(rows.flatMap((x) => Object.keys(x)));
  const has = (name) => FIELD_MAP.find((x) => x[0] === name).slice(1).some((k) => k && keys.has(k));
  const out = ['period', 'target', 'hashtags', 'field', 'summary', 'howToApply', 'agency', 'operator', 'contact', 'url', 'applyUrl'].filter((k) => !has(k));
  if (!has('bodyFileName') && !has('attachName')) out.push('attachments');
  return out;
}

// ───────────────────────── 6. 예비 데이터 (키가 없을 때 또는 --sample)
const ALL_TAGS = TAG_REGIONS.join(',');
function exampleItems() {
  const ex = (id, nm, op, agency, period, target, tags, summary) => ({
    pblancId: id, pblancNm: `[예시] ${nm}`, excInsttNm: op, jrsdInsttNm: agency, reqstBeginEndDe: period,
    trgetNm: target, hashTags: tags, pldirSportRealmLclasCodeNm: '창업', bsnsSumryCn: summary,
  });
  return [
    ex('PBLN_000000000126774', '[파주] 파주청년창업지원센터 청년창업 멘토링 참여기업·팀 모집', '경기테크노파크', '경기도', '예산 소진 시까지', '청년 창업기업', '경기,창업', '파주 지역 청년 창업기업 멘토링'),
    ex('PBLN_000000000123753', '[안산] 특화역량 BI 육성지원사업 ICT·SW 창업 컨설팅 참여기업 모집', '경기테크노파크', '경기도', '20261201 ~ 20261231', '창업기업', '경기,창업', '안산 ICT·SW 창업기업 컨설팅'),
    ex('PBLN_000000000118943', '기술이전 창업지원사업 필요기술 발굴지원', '경기테크노파크', '경기도', '20261101 ~ 20261231', '창업기업', '경기,창업', '기술이전 수요 발굴'),
    ex('PBLN_000000000124471', '생애 최초 경영안정화 교육지원(중장년 최초 창업)', '경기도시장상권진흥원', '경기도', '모집 완료 시', '중장년 최초 창업자', '경기,창업', '중장년 최초 창업자 경영 교육'),
    ex('PBLN_000000000128336', '희망리턴패키지 재기사업화(재창업) 홈플러스 피해 소상공인', '소상공인시장진흥공단', '중소벤처기업부', '20261201 ~ 20261223', '재창업 소상공인', ALL_TAGS, '피해 소상공인 재창업 지원'),
    ex('PBLN_000000000119754', '팁스(TIPS) 창업기업 지원계획', '한국엔젤투자협회', '중소벤처기업부', '추후 공지', '창업기업', ALL_TAGS, '민간 투자 연계 기술창업 지원'),
    ex('PBLN_000000000121175', '스타트업 법률지원사업', '창업진흥원', '중소벤처기업부', '예산 소진 시까지', '창업기업', ALL_TAGS, '스타트업 법률 자문'),
    ex('PBLN_000000000118350', '장애인 창업 컨설팅지원', '장애인기업종합지원센터', '중소벤처기업부', '예산 소진 시까지', '장애인 (예비)창업자', ALL_TAGS, '장애인 창업 컨설팅'),
    ex('PBLN_000000000119567', '농식품 크라우드펀딩 지원사업', '농업정책보험금융원', '농림축산식품부', '20261101 ~ 20261231', '농식품 기업', ALL_TAGS, '농식품 크라우드펀딩 수수료 지원'),
    ex('PBLN_000000000116904', '중앙부처 및 지자체 창업지원사업 통합 공고', '중소벤처기업부', '중소벤처기업부', '추후 공지', '예비창업자 및 창업기업', ALL_TAGS, '여러 창업지원사업 통합 안내'),
    ex('EXAMPLE_011', '[울산] 청년 창업 공간 입주기업 모집', '울산경제일자리진흥원', '울산광역시', '20261215 ~ 20270115', '청년 창업기업', '울산,창업', '울산 창업 공간 입주'),
    ex('EXAMPLE_012', '[제주] 로컬크리에이터 창업 지원', '제주창조경제혁신센터', '제주특별자치도', '20261210 ~ 20270110', '예비창업자', '제주,창업', '제주 로컬 창업 지원'),
    ex('EXAMPLE_013', '[수원] 소상공인 온라인 판로 지원', '수원시지속가능도시재단', '수원시', '20261215 ~ 20270120', '소상공인', '경기,창업', '수원 소상공인 온라인 판매 지원'),
    ex('EXAMPLE_014', '충북 예비창업자 사업화 지원', '충북창조경제혁신센터', '충청북도', '20261201 ~ 20261210', '예비창업자', '충북,창업', '마감이 지난 예시(저장 시 제외되어야 함)'),
    ex('EXAMPLE_015', '예비창업패키지 추가 모집', '창업진흥원', '중소벤처기업부', '20261218 ~ 20270108', '예비창업자', ALL_TAGS, '예비창업자 사업화 자금'),
  ];
}

function loadFallback() {
  const raw = join(DATA, 'raw_20261221.json');
  if (existsSync(raw)) {
    const items = findItems(JSON.parse(readFileSync(raw, 'utf8')));
    if (items?.length) return { items, mode: 'raw_file', label: 'data/raw_20261221.json' };
  }
  return { items: exampleItems(), mode: 'example', label: '내장 예시 15건' };
}

// ───────────────────────── 7. AI 분석 (4단계) — 규칙이 판정하고, AI는 설명과 '낮추는 제안'만 한다
const AI_SUMMARY_MAX = 1500; // 개요는 1,500자까지만 보낸다
const AI_FAIL_LIMIT = 3;     // 같은 공고가 3번 실패하면 더는 시도하지 않음
const SUGGEST = ['유지', '확인 필요로 낮춤'];
const OUTLINE_KEYS = ['문제인식', '실현가능성', '성장전략', '팀구성'];
const QUOTA_FAIL = 'QUOTA';
const AUTH_FAIL = 'AUTH';
const BUSY_FAIL = 'BUSY';   // 503 등 일시적 문제: 실패로 세지 않고 다음 실행으로
const BUSY_WAITS = [5000, 15000]; // 바쁠 때 기다렸다 다시 시도(최대 2번)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oneLine = (t) => mask(String(t ?? '')).replace(/\s+/g, ' ').slice(0, 200);

// 있는데 읽을 수 없는 파일은 '없음'으로 보지 않는다(빈 내용으로 덮어쓰지 않도록 멈춤)
function readStrict(file) {
  if (!existsSync(file)) return null;
  try { const v = JSON.parse(readFileSync(file, 'utf8')); if (v && typeof v === 'object') return v; } catch { /* 아래에서 알림 */ }
  throw new Error(`${file.slice(ROOT.length + 1)} 파일이 깨져 있어 덮어쓰지 않고 멈춥니다. 이전 저장본으로 되돌린 뒤 다시 실행해 주세요.`);
}

// 여러 파일을 한 묶음으로 저장: 먼저 묶음 전체를 임시 파일 하나에 적고, 그다음 하나씩 바꾼다.
// 도중에 멈추면 다음 실행이 임시 파일로 마저 끝낸다. 화면이 읽는 notices.json은 맨 마지막에 바꾼다.
const PENDING = join(DATA, '.pending-save.json');
const readText = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
function putFile(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, text, 'utf8');
  renameSync(`${file}.tmp`, file);
}
function saveAll(files) { // files: [[data 안의 이름, 내용], ...]
  const job = files.map(([name, data]) => ({ name, before: readText(join(DATA, name)), after: `${JSON.stringify(data, null, 2)}\n` }));
  putFile(PENDING, JSON.stringify(job));
  for (const f of job) putFile(join(DATA, f.name), f.after);
  rmSync(PENDING);
}
function finishPending() {
  rmSync(`${PENDING}.tmp`, { force: true });
  const text = readText(PENDING);
  if (text === null) return;
  let job = null;
  try { job = JSON.parse(text); } catch { /* 적다가 멈춘 임시 파일 */ }
  // 그 사이 다른 내용으로 바뀐 파일이 있으면(git pull 등) 덮어쓰지 않는다
  const ok = Array.isArray(job) && job.every((f) => [f.before, f.after].includes(readText(join(DATA, f.name))));
  if (ok) for (const f of job) putFile(join(DATA, f.name), f.after);
  rmSync(PENDING);
  console.log(ok ? '지난번에 저장하다 멈춘 내용을 마저 저장했습니다.' : '지난번 임시 저장 내용은 지금 자료와 맞지 않아 쓰지 않았습니다.');
}

function readJson(file, fallback) {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback; } catch { return fallback; }
}

function aiSetup() {
  const provider = String(process.env.AI_PROVIDER ?? '').trim().toLowerCase();
  const max = Number.parseInt(process.env.MAX_AI_PER_RUN ?? '10', 10);
  const maxPerRun = Number.isFinite(max) && max >= 0 ? max : 10;
  if (!provider) return { skip: 'AI_PROVIDER가 비어 있음' };
  if (provider === 'claude') {
    if (!process.env.ANTHROPIC_API_KEY) return { skip: 'ANTHROPIC_API_KEY가 없음', provider };
    return { provider, model: process.env.AI_MODEL?.trim() || 'claude-haiku-5-5', maxPerRun };
  }
  if (provider === 'gemini') {
    if (!process.env.GEMINI_API_KEY) return { skip: 'GEMINI_API_KEY가 없음', provider };
    if (!process.env.AI_MODEL?.trim()) return { skip: 'gemini는 AI_MODEL(모델 이름)이 필요함', provider };
    return { provider, model: process.env.AI_MODEL.trim(), maxPerRun };
  }
  return { skip: `알 수 없는 AI_PROVIDER '${provider}' (claude 또는 gemini)`, provider };
}

// 보내는 원문: 공고명·기관·신청기간·지원대상·개요(1,500자). 첨부 파일은 보내지 않는다.
function aiSource(n) {
  return {
    공고명: n.title ?? '',
    소관기관: n.agency ?? '',
    수행기관: n.operator ?? '',
    신청기간: n.applyText ?? '',
    지원대상: n.target ?? '',
    개요: String(n.summary ?? '').slice(0, AI_SUMMARY_MAX),
  };
}

const AI_SYSTEM = `너는 한국 정부지원사업 공고를 읽고, 가상 회사 3곳(A·B·C)이 이 공고에 맞는지 담당자가 검토하도록 돕는 보조자다.
판정은 규칙 프로그램이 이미 했다. 너는 설명을 돕고, 판정을 '확인 필요'로 낮추자는 제안만 할 수 있다. 판정을 올리는 제안은 절대 하지 않는다.
지켜야 할 것:
1. JSON 객체 하나만 출력한다. 코드 블록 표시나 설명 글을 붙이지 않는다.
2. conditions[].quote 는 [공고 원문]에 있는 글을 한 글자도 바꾸지 말고 그대로 복사한다(줄임표 금지, 20~120자). 원문에서 근거를 찾을 수 없는 조건은 쓰지 않는다. 원문에 없는 조건을 지어내지 않는다.
3. perCompany 의 suggest 는 "유지" 또는 "확인 필요로 낮춤" 중 하나만 쓴다. 규칙 판정이 '적합 후보'인데 원문에 회사 정보로 확인할 수 없는 자격(특정 피해·입점·거주·인증·추천 등)이 있으면 "확인 필요로 낮춤"을 고른다. 규칙 판정이 '확인 필요'나 '부적합'이면 "유지"를 쓴다.
4. 빈칸 표시({회사명}·{지역}·{업종} 자리 표시와 [숫자로 채울 곳])는 outline 에만 쓴다. outline 에서는 회사 이름·지역·업종 대신 자리 표시를 쓰고, 항목마다 2~3문장 초안을 쓰며, 숫자가 필요한 곳에는 [숫자로 채울 곳] 이라고 쓴다.
5. summary3 는 공고 내용 요약이다. 빈칸 표시({회사명}·{지역}·{업종}·[숫자로 채울 곳])를 절대 쓰지 않는다. 금액·기간·나이·인원·횟수 같은 숫자는 [공고 원문]에 적힌 숫자를 그대로 옮겨 쓴다(예: 원문 '최대 300만원' → 요약에도 '최대 300만원'). 원문에 없는 숫자는 쓰지 않는다(계산·추측·반올림·단위 바꾸기 금지).
6. proofQuestions 는 심사위원이 "숫자로 증명해 보라"고 할 질문 3개다.
7. 모든 글은 쉬운 한국어로, 영어 전문 용어를 피한다.`;

function aiPrompt(src, companies, ruleStatus) {
  const comp = companies.map((c) => ({
    id: c.id, 지역: `${c.sido ?? ''} ${c.sigungu ?? ''}`.trim(), 설립연도: c.foundedYear ?? '미설립', 단계: c.stage, 업종: c.industry,
    매출_억원: c.revenue, 직원수: c.employees, 대표나이: c.ceoAge, 장애인기업: c.disabledOwned, 재창업: c.restart,
    규칙판정: ruleStatus[c.id] ?? '없음',
  }));
  const shape = {
    summary3: ['한 줄 요약 1(숫자는 원문 그대로, 빈칸 표시 금지)', '한 줄 요약 2', '한 줄 요약 3'],
    conditions: [{ condition: '자격 조건을 짧게', quote: '공고 원문 문장 그대로' }],
    perCompany: Object.fromEntries(companies.map((c) => [c.id, { suggest: '유지 | 확인 필요로 낮춤', reason: '이유 한두 문장', missingInfo: '판단에 더 필요한 회사 정보(없으면 빈 글자)' }])),
    outline: { 문제인식: '2~3문장', 실현가능성: '2~3문장', 성장전략: '2~3문장', 팀구성: '2~3문장' },
    proofQuestions: ['질문 1', '질문 2', '질문 3'],
  };
  return `[공고 원문]\n${Object.entries(src).map(([k, v]) => `${k}: ${v || '(비어 있음)'}`).join('\n')}\n\n`
    + `[가상 회사 — 실제 회사 아님]\n${JSON.stringify(comp, null, 1)}\n\n`
    + `[출력 형식 — 이 키 그대로, JSON만]\n${JSON.stringify(shape, null, 1)}`;
}

class AiCallError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

async function callClaude(model, system, user) {
  let res, body;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({
        model, max_tokens: 8000, system,
        output_config: { effort: 'low' }, // 요약·추출 작업이라 생각 단계를 짧게
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(120000),
    });
    body = await res.text();
  } catch (e) { throw new AiCallError(`연결 실패: ${mask(e.message)}`); }
  if (res.status === 401 || res.status === 403) throw new AiCallError(`인증 실패 (HTTP ${res.status})`, AUTH_FAIL);
  if (res.status === 429) throw new AiCallError('사용 한도 초과 (HTTP 429)', QUOTA_FAIL);
  if (res.status >= 500) throw new AiCallError(`AI 서버가 바쁨 (HTTP ${res.status})`, BUSY_FAIL);
  if (!res.ok) throw new AiCallError(`HTTP ${res.status}: ${oneLine(body)}`);
  const j = JSON.parse(body);
  const usage = { input: (j.usage?.input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.cache_creation_input_tokens ?? 0), output: j.usage?.output_tokens ?? 0 };
  if (j.stop_reason === 'refusal') throw Object.assign(new AiCallError('AI가 답을 거절함'), { usage });
  if (j.stop_reason === 'max_tokens') throw Object.assign(new AiCallError('답이 길어 잘림'), { usage, parseRetry: true });
  const text = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, usage };
}

async function callGemini(model, system, user) {
  let res, body;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192 },
      }),
      signal: AbortSignal.timeout(120000),
    });
    body = await res.text();
  } catch (e) { throw new AiCallError(`연결 실패: ${mask(e.message)}`); }
  if (res.status === 401 || res.status === 403) throw new AiCallError(`인증 실패 (HTTP ${res.status})`, AUTH_FAIL);
  if (res.status === 429) throw new AiCallError('하루(또는 분당) 사용 한도 초과 (HTTP 429)', QUOTA_FAIL);
  if (res.status >= 500) throw new AiCallError(`AI 서버가 바쁨 (HTTP ${res.status})`, BUSY_FAIL);
  if (!res.ok) throw new AiCallError(`HTTP ${res.status}: ${oneLine(body)}`);
  const j = JSON.parse(body);
  const u = j.usageMetadata ?? {};
  const usage = { input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  const cand = j.candidates?.[0];
  if (!cand) throw Object.assign(new AiCallError(`답이 비어 있음(${j.promptFeedback?.blockReason ?? '이유 없음'})`), { usage });
  if (cand.finishReason === 'MAX_TOKENS') throw Object.assign(new AiCallError('답이 길어 잘림'), { usage, parseRetry: true });
  const text = (cand.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  return { text, usage };
}

// AI 답을 JSON으로 읽고 키·값 모양을 검사한다. 틀리면 오류(→ 한 번 다시 시도)
function parseAi(text, companyIds) {
  let t = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('JSON을 찾지 못함');
  const j = JSON.parse(t.slice(a, b + 1));
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const strs = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  const summary3 = strs(j.summary3).slice(0, 3);
  if (summary3.length < 1) throw new Error('summary3가 비어 있음');
  if (!Array.isArray(j.conditions)) throw new Error('conditions가 배열이 아님');
  const conditions = j.conditions
    .map((c) => ({ condition: str(c?.condition), quote: str(c?.quote) }))
    .filter((c) => c.condition)
    .slice(0, 12);
  if (!j.perCompany || typeof j.perCompany !== 'object') throw new Error('perCompany가 없음');
  const perCompany = {};
  for (const id of companyIds) {
    const p = j.perCompany[id];
    if (!p || typeof p !== 'object') throw new Error(`perCompany.${id}가 없음`);
    // 정해진 두 값 말고는 모두 '유지'로 본다(판정을 올리는 값은 있을 수 없음)
    perCompany[id] = { suggest: SUGGEST.includes(str(p.suggest)) ? str(p.suggest) : '유지', reason: str(p.reason), missingInfo: str(p.missingInfo) };
  }
  if (!j.outline || typeof j.outline !== 'object') throw new Error('outline이 없음');
  const outline = {};
  for (const k of OUTLINE_KEYS) {
    outline[k] = str(j.outline[k]);
    if (!outline[k]) throw new Error(`outline.${k}가 비어 있음`);
  }
  const proofQuestions = strs(j.proofQuestions).slice(0, 3);
  if (!proofQuestions.length) throw new Error('proofQuestions가 비어 있음');
  return { summary3, conditions, perCompany, outline, proofQuestions };
}

// 근거 검사: quote가 보낸 원문에 실제로 있는지 (띄어쓰기·따옴표·가운뎃점 모양 차이는 무시)
function normQuote(s) {
  return String(s ?? '').normalize('NFC')
    .replace(/[ㆍ・･]/g, '·').replace(/[～〜]/g, '~').replace(/[「」『』“”‘’"'`]/g, '').replace(/\s+/g, '');
}
function checkQuotes(conditions, src) {
  const corpus = normQuote(Object.values(src).join('\n'));
  return conditions.map((c) => {
    const q = normQuote(c.quote);
    return { ...c, quoteOk: q.length >= 4 && !/\.{3}|…/.test(c.quote) && corpus.includes(q) };
  });
}

// 요약 검사: summary3에 빈칸 표시가 있거나, 원문에 없는 숫자가 있으면 문제 목록을 돌려준다(없으면 빈 목록)
const BLANK_RE = /\[[^\]]*채울[^\]]*\]|\{(?:회사명|지역|업종)\}/;
// 숫자만 뽑는다: '1,500' → 1500, '12.31' → 12·31, '05' → 5
const numbersIn = (t) => (String(t ?? '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+/g) ?? []).map((d) => String(Number(d)));
function checkSummary(summary3, src) {
  const have = new Set(numbersIn(Object.values(src).join('\n')));
  const problems = [];
  summary3.forEach((s, i) => {
    if (BLANK_RE.test(s)) problems.push(`${i + 1}번째 줄에 빈칸 표시가 있음`);
    const missing = [...new Set(numbersIn(s).filter((d) => !have.has(d)))];
    if (missing.length) problems.push(`${i + 1}번째 줄의 숫자 ${missing.join('·')}이(가) 원문에 없음`);
  });
  return problems;
}
class SummaryError extends Error {}

async function analyzeOne(setup, n, companies, ruleStatus) {
  const src = aiSource(n);
  const basePrompt = aiPrompt(src, companies, ruleStatus);
  let user = basePrompt;
  const call = setup.provider === 'claude' ? callClaude : callGemini;
  const usage = { input: 0, output: 0 };
  let lastErr;
  // JSON 해석 실패나 요약 검사 실패 → 한 번만 다시 요청. 그래도 틀리면 저장하지 않는다
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      let r;
      for (let busy = 0; ; busy++) { // 서버가 바쁘면(503) 잠깐 기다렸다 다시
        try { r = await call(setup.model, AI_SYSTEM, user); break; } catch (e) {
          if (e.kind !== BUSY_FAIL || busy >= BUSY_WAITS.length) throw e;
          await sleep(BUSY_WAITS[busy]);
        }
      }
      usage.input += r.usage.input; usage.output += r.usage.output;
      const parsed = parseAi(r.text, companies.map((c) => c.id));
      const problems = checkSummary(parsed.summary3, src);
      if (problems.length) {
        // 다시 요청할 때는 무엇이 틀렸는지 알려 준다
        user = `${basePrompt}\n\n[앞 답의 문제 — 고쳐서 JSON 전체를 다시 출력]\nsummary3: ${problems.join(' / ')}. summary3에는 빈칸 표시를 쓰지 말고, 숫자는 [공고 원문]에 적힌 것만 그대로 쓴다.`;
        throw new SummaryError(`요약 검사 실패: ${problems.join(' / ')}`);
      }
      parsed.conditions = checkQuotes(parsed.conditions, src);
      return { ok: true, result: parsed, usage, attempts: attempt };
    } catch (e) {
      if (e.usage) { usage.input += e.usage.input; usage.output += e.usage.output; }
      if (e instanceof AiCallError && !e.parseRetry) { e.usageSoFar = usage; throw e; } // 연결·한도 문제는 다시 시도하지 않음
      lastErr = e;
    }
  }
  const what = lastErr instanceof SummaryError ? '' : 'JSON 해석 실패: ';
  return { ok: false, error: `${what}${mask(lastErr?.message ?? '')} (2회 모두 실패 · 저장 안 함)`.slice(0, 300), usage, attempts: 2 };
}

const srcHash = (n) => sourceHash(aiSource(n), AI_SUMMARY_MAX);
// 이 AI 결과가 지금 공고의 것인지: AI에 보낸 글이 같고, AI가 읽지 못한 뒷부분·날짜·지역까지 같아야 한다
const matches = (a, n, full) => !!a && a.sourceHash === srcHash(n) && sameFull(a.fullHash, full(n));
const isFresh = (cache, n, full) => matches(cache.items[cacheKeyOf(n)], n, full);
// AI에 보낼 글은 이미 분석한 것과 같은데 그 밖의 내용이 바뀐 공고. 같은 글을 다시 보내도 바뀐 곳을 읽지 못하므로 AI를 부르지 않고 '확인 필요'로만 적는다
const analyzedSameInput = (cache, n) => [cache.items[cacheKeyOf(n)], ...(cache.archive?.[cacheKeyOf(n)] ?? [])].find((a) => a?.fullHash && a.sourceHash === srcHash(n));
const isOutside = (cache, n, full) => !!full(n) && !isFresh(cache, n, full) && !!analyzedSameInput(cache, n);
function noteOutside(cache, items, full, now, ledger) {
  for (const n of items) {
    const k = cacheKeyOf(n);
    if (!full(n)) continue; // 아직 확정되지 않은 내용
    const a = cache.items[k];
    if (isFresh(cache, n, full) && a.fullHash.endsWith('?')) a.fullHash = full(n); // 처음 확인된 < > 안의 글까지 기준에 넣는다
    if (!isOutside(cache, n, full)) { delete cache.needsCheck[k]; continue; }
    const from = analyzedSameInput(cache, n).noticeVersion ?? 1;
    cache.needsCheck[k] = { since: cache.needsCheck[k]?.since ?? now.iso, noticeVersion: n.version ?? null, analyzedVersion: from,
      changedFields: aiFieldsSince(ledger?.entries?.[keyOf(n)], from), reason: 'AI가 읽은 글 밖에서 바뀜(개요 1,500자 뒤·날짜·지역 등) → 원문 확인 필요' };
  }
}

// 기준 내용이 적혀 있지 않은 예전 AI 결과에, 직전 저장본(base)의 내용을 기준으로 적어 준다. 결과는 지우지 않는다
function adoptOldCache(cache, items, base, tr) {
  const byKey = new Map((base?.items ?? []).filter((n) => n?.id).map((n) => [cacheKeyOf(n), n]));
  const nowBy = new Map(items.map((n) => [cacheKeyOf(n), n]));
  for (const [k, a] of Object.entries(cache.items)) {
    if (a.sourceHash) continue;
    const n = byKey.get(k) ?? nowBy.get(k);
    if (!n) continue; // 원문을 확인할 수 없음 → 그대로 두고, 다시 나타나면 그때 확인
    const quotes = checkQuotes(a.conditions ?? [], aiSource(n));
    const same = byKey.has(k) && a.analyzedAt === base.updatedAt;
    const match = quotes.length > 0 && quotes.every((q, i) => q.quoteOk || !a.conditions[i].quoteOk);
    // 직전 저장본이 없거나, 그때 확인된 근거 문장이 저장본에 없으면(그 사이 바뀐 것) 최신 결과로 보지 않는다
    if (!same && !match && (!byKey.has(k) || quotes.length)) continue;
    a.sourceHash = srcHash(n);
    a.sourceCheck = same ? '분석과 같은 실행의 원문으로 확인' : match ? '분석 당시 원문은 남아 있지 않음 · 근거 문장이 저장본과 일치' : '분석 당시 원문은 확인하지 못함 · 저장본 기준으로 추정';
  }
  // 공고 전체 지문이 없는 결과(예전 형식): 직전까지 확정된 내용을 기준으로 적는다. 분석한 뒤 이미 바뀐 적이 있으면 옛 결과로 표시한다
  if (!tr) for (const n of items) { const a = cache.items[cacheKeyOf(n)]; if (a?.sourceHash && !a.fullHash) a.fullHash = fullHash({ notice: n }); }
  const full = new Map([...(tr?.before ?? [])].map(([key, h]) => [cacheKeyOf(tr.ledger.entries[key]), [h, tr.ledger.entries[key]]]));
  for (const [k, a] of Object.entries(cache.items)) {
    const [h, e] = full.get(k) ?? [];
    if (a.fullHash || !a.sourceHash || !h) continue;
    const upTo = { versions: (e.versions ?? []).filter((v) => v.detectedAt !== tr.ledger.collect.lastRunAt || v.version === 1) }; // 이번 실행의 변경은 아래 비교에서 걸러진다
    a.fullHash = aiFieldsSince(upTo, a.noticeVersion ?? 1).length ? 'old|old' : h;
  }
  for (const [k, f] of Object.entries(cache.failed)) {
    const n = byKey.get(k) ?? nowBy.get(k);
    if (!f.sourceHash && n) f.sourceHash = srcHash(n);
  }
}
// 다시 분석하거나 되돌아온 공고: 물러나는 결과는 archive에 남기고, 같은 내용의 옛 결과가 있으면 AI를 부르지 않고 다시 쓴다
function keepOld(cache, k) {
  const old = cache.items[k];
  if (!old) return;
  (cache.archive[k] ??= []).push(old);
  delete cache.items[k];
}
function reuseOld(cache, items, full) {
  for (const n of items) {
    const k = cacheKeyOf(n);
    if (!full(n) || isFresh(cache, n, full)) continue;
    const i = (cache.archive[k] ?? []).findIndex((a) => matches(a, n, full));
    if (i < 0) continue;
    const [back] = cache.archive[k].splice(i, 1);
    keepOld(cache, k);
    cache.items[k] = back;
    if (cache.archive[k] && !cache.archive[k].length) delete cache.archive[k];
  }
}

// base: 직전 저장본, skipKeys: 이번에 분석하지 않을 공고. 파일은 여기서 저장하지 않고 main()이 한꺼번에 저장한다
async function runAi(items, mode, now, base, full, tr = null) {
  const skipKeys = tr?.noAi ?? new Set();
  const cache = readStrict(join(DATA, 'ai_cache.json')) ?? { _설명: '공고별 AI 분석 결과. 같은 공고는 다시 분석하지 않음.', items: {}, failed: {} };
  cache.items ??= {}; cache.failed ??= {}; cache.archive ??= {}; cache.needsCheck ??= {};
  if (mode !== 'example') { adoptOldCache(cache, items, base, tr); reuseOld(cache, items, full); noteOutside(cache, items, full, now, tr?.ledger); }
  const setup = aiSetup();
  const run = {
    at: now.iso, provider: setup.provider ?? null, model: setup.model ?? null,
    targets: 0, analyzed: 0, failed: 0, busy: 0, leftForNextRun: 0, inputTokens: 0, outputTokens: 0,
    quotePass: 0, quoteTotal: 0, lowered: [], errors: [], skipped: null,
  };

  if (mode === 'example') setup.skip ??= '예시 데이터라 분석하지 않음';
  if (setup.skip) {
    run.skipped = setup.skip;
    console.log(`\n[AI] 건너뜀: ${setup.skip} → 화면에는 'AI 분석 대기'로 보입니다.`);
  } else {
    const { companies } = readJson(join(DATA, 'companies.json'), { companies: [] });
    const rules = readJson(join(DATA, 'rules.json'), {});
    const fixed = companies.filter((c) => ['A', 'B', 'C'].includes(c.id));
    // 회사별 규칙 판정 → '적합 후보'·'확인 필요'인 공고만 대상 ('안내'·'부적합'은 분석 안 함)
    const status = new Map(); // id → { A: '적합 후보', ... }
    for (const c of fixed) {
      for (const r of judgeAll(items, c, rules)) {
        if (!status.has(cacheKeyOf(r.notice))) status.set(cacheKeyOf(r.notice), {});
        status.get(cacheKeyOf(r.notice))[c.id] = r.status;
      }
    }
    const wanted = items.filter((n) => Object.values(status.get(cacheKeyOf(n)) ?? {}).some((s) => s === '적합 후보' || s === '확인 필요'));
    // 실패 횟수는 같은 내용으로 실패한 것만 센다(공고가 수정되면 다시 시도할 수 있게)
    const failCount = (n) => { const f = cache.failed[cacheKeyOf(n)]; return f && f.sourceHash === srcHash(n) ? f.count : 0; };
    let todo = wanted
      .filter((n) => !isFresh(cache, n, full) && !isOutside(cache, n, full) && !skipKeys.has(keyOf(n)) && failCount(n) < AI_FAIL_LIMIT)
      .sort((a, b) => (a.applyEnd ?? '9999').localeCompare(b.applyEnd ?? '9999')); // 마감이 가까운 공고부터
    // --redo-blank-summary: 저장된 요약(summary3)에 빈칸 표시가 있는 공고만 골라 다시 분석한다(다른 공고는 그대로 둠)
    if (process.argv.includes('--redo-blank-summary')) {
      const redo = Object.entries(cache.items).filter(([, a]) => (a.summary3 ?? []).some((s) => BLANK_RE.test(s))).map(([id]) => id);
      console.log(`\n[AI] 요약에 빈칸 표시가 있는 공고 ${redo.length}건 → 이 공고만 다시 분석`);
      for (const id of redo) {
        console.log(`  - ${id} ${items.find((n) => cacheKeyOf(n) === id)?.title ?? '(이번 공고 목록에 없음 → 다시 분석 못 함, 기존 결과 유지)'}`);
        if (items.some((n) => cacheKeyOf(n) === id)) { delete cache.items[id]; delete cache.failed[id]; }
      }
      todo = items.filter((n) => redo.includes(cacheKeyOf(n)) && status.has(cacheKeyOf(n)));
    }
    run.targets = todo.length;
    console.log(`\n[AI] ${setup.provider} · ${setup.model} — 분석 대상 ${wanted.length}건 중 새로 분석할 것 ${todo.length}건, 이번 실행 최대 ${setup.maxPerRun}건`);

    let stopped = null;
    for (const n of todo.slice(0, setup.maxPerRun)) {
      const k = cacheKeyOf(n);
      const ruleStatus = status.get(k);
      try {
        const r = await analyzeOne(setup, n, fixed, ruleStatus);
        run.inputTokens += r.usage.input; run.outputTokens += r.usage.output;
        if (!r.ok) {
          run.failed++; run.errors.push({ id: n.id, error: r.error });
          cache.failed[k] = { count: failCount(n) + 1, sourceHash: srcHash(n), lastError: r.error, at: now.iso };
          console.log(`  ✗ ${n.id} ${r.error}`);
          continue;
        }
        const res = r.result;
        const pass = res.conditions.filter((c) => c.quoteOk).length;
        run.quotePass += pass; run.quoteTotal += res.conditions.length;
        // 판정 보호: '적합 후보'일 때의 '확인 필요로 낮춤'만 효과가 있다
        for (const [cid, p] of Object.entries(res.perCompany)) {
          if (p.suggest === '확인 필요로 낮춤' && ruleStatus[cid] === '적합 후보') run.lowered.push({ id: n.id, company: cid, title: n.title, reason: p.reason });
        }
        keepOld(cache, k);
        cache.items[k] = { provider: setup.provider, model: setup.model, analyzedAt: now.iso, sourceHash: srcHash(n), fullHash: full(n), readWholeSummary: String(n.summary ?? '').length <= AI_SUMMARY_MAX, noticeVersion: n.version ?? null, ruleStatusAtAnalysis: ruleStatus, ...res };
        delete cache.failed[k]; delete cache.needsCheck[k];
        run.analyzed++;
        console.log(`  ✓ ${n.id} 조건 ${res.conditions.length}개(근거 확인 ${pass}) · 토큰 ${r.usage.input}+${r.usage.output}${r.attempts > 1 ? ' · 다시 시도 1회' : ''}`);
      } catch (e) {
        if (e.usageSoFar) { run.inputTokens += e.usageSoFar.input; run.outputTokens += e.usageSoFar.output; }
        if (e.kind === QUOTA_FAIL || e.kind === AUTH_FAIL) { stopped = e; break; }
        if (e.kind === BUSY_FAIL) { // 실패 횟수에 넣지 않음 → 다음 실행에서 다시
          run.busy++; run.errors.push({ id: n.id, error: `${e.message} — 다음 실행으로` });
          console.log(`  … ${n.id} ${e.message} — 다음 실행으로`);
          continue;
        }
        run.failed++; run.errors.push({ id: n.id, error: mask(e.message).slice(0, 300) });
        cache.failed[k] = { count: failCount(n) + 1, sourceHash: srcHash(n), lastError: mask(e.message).slice(0, 300), at: now.iso };
        console.log(`  ✗ ${n.id} ${mask(e.message).slice(0, 200)}`);
      }
    }
    run.leftForNextRun = todo.length - run.analyzed - run.failed;
    if (stopped) {
      run.errors.push({ id: null, error: stopped.message });
      console.log(`  ■ 멈춤: ${stopped.message} → 남은 ${run.leftForNextRun}건은 다음 실행으로`);
    }
  }

  if (!Object.keys(cache.archive).length) delete cache.archive;
  const outside = Object.keys(cache.needsCheck).length;
  if (outside) console.log(`[AI] 읽은 글 밖에서 바뀌어 AI 결과를 붙이지 않은 공고 ${outside}건 (원문 확인 필요)`);
  else delete cache.needsCheck;

  const log = readStrict(join(DATA, 'usage_log.json')) ?? { _설명: 'AI 사용량 기록(실행마다 한 줄). 토큰 = 입력·출력.', runs: [] };
  log.runs = [...(log.runs ?? []), run].slice(-500);
  return { cache, run, log };
}

// 캐시의 AI 결과를 공고에 합친다 (판정은 넣지 않음). 지금 내용으로 분석한 결과만 붙인다 → 없으면 화면은 'AI 분석 대기'
function mergeAi(items, cache, full) {
  let merged = 0;
  for (const n of items) {
    delete n.ai;
    if (!isFresh(cache, n, full)) continue;
    const a = cache.items[cacheKeyOf(n)];
    n.ai = {
      provider: a.provider, model: a.model, analyzedAt: a.analyzedAt,
      summary3: a.summary3, conditions: a.conditions, perCompany: a.perCompany, outline: a.outline, proofQuestions: a.proofQuestions,
    };
    merged++;
  }
  return merged;
}

// ───────────────────────── 8. 실행
function kstNow() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return { iso: d.toISOString().replace(/\.\d{3}Z$/, '+09:00'), date: d.toISOString().slice(0, 10) };
}

async function main() {
  loadEnv();
  finishPending();
  const rules = JSON.parse(readFileSync(join(DATA, 'rules.json'), 'utf8'));
  // 분야 번호 순서로 받는다 → 설정에 적은 순서가 달라도 결과가 같다
  const fields = [...new Set((Array.isArray(rules.fields) && rules.fields.length ? rules.fields : ['06']).map((f) => String(f).padStart(2, '0')))].sort();
  const fieldName = (f) => rules.fieldNames?.[f] ?? f;

  // 예시 데이터는 (a) 키가 아예 없거나 (b) --sample 옵션일 때만 쓴다
  let rawItems = [], mode = 'live', label = '기업마당', fetched = [];
  const byField = []; // [분야 번호, 받은 줄들]
  if (process.argv.includes('--sample')) {
    console.log('--sample 옵션 → 내장 예시 데이터를 씁니다.');
    ({ items: rawItems, mode, label } = { items: exampleItems(), mode: 'example', label: '내장 예시 15건' });
  } else if (!process.env.BIZINFO_API_KEY) {
    console.log('BIZINFO_API_KEY가 없습니다 → 예비 데이터를 씁니다.');
    ({ items: rawItems, mode, label } = loadFallback());
  } else {
    const report = {};
    let stop = null;
    for (const f of fields) {
      if (!stop && netOverdue()) stop = `기업마당 수집 제한 시간(${NET_BUDGET / 60000}분) 초과`;
      if (stop) { fetched.push({ field: f, name: fieldName(f), status: '요청하지 않음', complete: false, usable: false, total: null, rows: 0, unique: 0, repeated: 0, noId: 0, noTitle: 0, reason: stop }); continue; }
      const got = await fetchField(f, fieldName(f), report);
      byField.push([f, got.rows]);
      rawItems.push(...got.rows);
      fetched.push(got.info);
      // 인증키는 모든 분야가 함께 쓰므로, 처음부터 거절되면 나머지도 같다. 연달아 실패할 때도 같은 요청을 되풀이하지 않는다
      if (fetched.every((x) => ['연결 실패', '인증 오류', '응답 형식 오류'].includes(x.status))) {
        if (got.info.status === '인증 오류') stop = '앞 분야에서 인증 오류';
        else if (fetched.length >= STOP_AFTER) stop = `처음부터 ${STOP_AFTER}개 분야가 연달아 실패(기업마당 전체 문제로 봄)`;
      }
    }
    console.log('\n[분야별 수집]');
    for (const f of fetched) console.log(`  ${f.field} ${f.name}: ${f.status} · 전체 ${f.total ?? '모름'} · 받음 ${f.rows} · 서로 다른 공고 ${f.unique}${f.reason ? ` · ${f.reason}` : ''}`);
    if (!fetched.some((f) => f.usable)) {
      // 키가 있는데 실패하면 예시로 바꾸지 않는다: 기존 notices.json을 그대로 두고 끝낸다
      console.error('\n기업마당 호출 실패: 제대로 받은 분야가 하나도 없습니다.');
      console.error('→ 기존 data/notices.json을 그대로 두고 종료합니다(종료 코드 1).');
      process.exit(1);
    }
    for (const f of fetched) delete f.usable;
  }

  // 실제 공고를 예시로 덮어쓰지 않는다
  const prevFile = readJson(join(DATA, 'notices.json'), null);
  const prev = prevFile?.sample === false && Array.isArray(prevFile.items) ? prevFile : null;
  if (mode !== 'live' && prev) {
    console.error('\n저장 중단: data/notices.json에 실제 공고가 들어 있어 예시 데이터로 덮어쓰지 않습니다(종료 코드 1).');
    process.exit(1);
  }

  // 같은 pblancId는 하나로. 어느 분야들에서 받았는지는 모두 남긴다
  const rows = [], unreadable = [];
  let noId = 0;
  for (const [code, list] of byField.length ? byField : [[null, rawItems]]) {
    const unknown = unknownFields(list);
    for (const r of list) {
      const notice = normalize(r);
      if (!notice.id) { noId++; continue; }
      if (!notice.title) { unreadable.push(notice.id); continue; }
      rows.push({ notice, extra: extraOf(r), unknown, code });
    }
  }
  const { list: all, across, differs, unsure } = mergeRows(rows);

  // 저장 전 검사
  const bad = noId + unreadable.length;
  if (all.length === 0 || bad >= rawItems.length / 2) {
    console.error(`\n저장 중단: ${all.length === 0 ? '0건' : `id·제목 빠진 항목 ${bad}건`}`);
    process.exit(1);
  }

  // 직전 자료와 비교 → 신규·수정·사라짐 구분 (실제 공고일 때만 이력을 남긴다)
  const now = kstNow();
  let tr = null, shown = all.map((g) => g.notice);
  if (mode === 'live') {
    const note = [];
    if (noId) note.push(`공고번호가 없는 항목 ${noId}건을 건너뜀`);
    if (unreadable.length) note.push(`제목이 없는 공고 ${unreadable.length}건을 건너뜀`);
    for (const f of fetched) if (f.repeated) note.push(`[${f.field} ${f.name}] 분야 안에서 같은 공고가 ${f.repeated}번 겹쳐 옴`);
    if (across) console.log(`여러 분야에 함께 있는 공고 ${across}건 → 하나로`);
    if (differs - unsure) note.push(`같은 번호인데 내용이 다른 중복 ${differs - unsure}건 → 수정일이 늦은 쪽 사용`);
    if (unsure) note.push(`같은 번호인데 내용이 다르고 어느 쪽이 최신인지 알 수 없는 공고 ${unsure}건 → 확정하지 않음`);
    tr = track({ got: all, unreadable, fetched, scopes: fields,
      prev, ledger: readStrict(join(DATA, 'notice_ledger.json')), now: now.iso, today: now.date, note });
    shown = tr.items;
    for (const s of tr.say) console.log(`::warning::${s}`);
  }

  // 날짜가 지난 공고만 뺀다 (일정 미정은 남긴다)
  const items = shown.filter((n) => !(n.applyEnd && n.applyEnd < now.date));
  if (items.length === 0) {
    console.error('\n저장 중단: 0건');
    process.exit(1);
  }

  // 화면에 보이는 공고의 전체 지문 (비교 장부가 없으면 공고만 보고 만든다)
  const full = (n) => (tr ? tr.full.get(keyOf(n)) ?? null : fullHash({ notice: n }));

  // AI 분석(키가 없으면 건너뜀) → 캐시 결과를 공고에 합침
  const { cache, run, log } = await runAi(items, mode, now, prev, full, tr);
  const aiMerged = mergeAi(items, cache, full);

  const out = {
    updatedAt: now.iso,
    source: mode === 'example' ? '예시 데이터' : '기업마당',
    sourceDetail: label,
    dataMode: mode,
    sample: mode !== 'live', // 실제로 방금 받은 공고가 아니면 true
    fields,
    // 분야별로 언제 자료인지: 이번에 받지 못한 분야는 lastCompleteAt이 이전 시각으로 남는다
    ...(tr ? { fieldStatus: fields.map((f) => { const s = tr.ledger.collect.fields[f]; return { field: f, name: s.name, status: s.status, lastCompleteAt: s.lastCompleteAt }; }) } : {}),
    count: items.length,
    items,
  };
  // 이력 → 장부 → AI 결과 → 공고 순서로, 모두 한 묶음으로 저장한다
  const files = [];
  if (tr?.changes.length) {
    const month = now.iso.slice(0, 7), name = `changes/${month}.json`;
    files.push([name, addChanges(readStrict(join(DATA, name)), tr.changes, month)]);
  }
  if (tr) files.push(['notice_ledger.json', tr.ledger]);
  if (mode !== 'example' && (!run.skipped || Object.keys(cache.items).length || Object.keys(cache.failed).length)) files.push(['ai_cache.json', cache]);
  files.push(['usage_log.json', log], ['notices.json', out]);
  saveAll(files);

  // 결과 보고
  const dist = { 전국: 0, 경기: 0, 기타: 0, 불명: 0 };
  for (const n of items) {
    if (n.region.scope === '전국') dist.전국++;
    else if (n.region.sido === '경기') dist.경기++;
    else if (n.region.sido) dist.기타++;
    else dist.불명++;
  }
  console.log('\n──────── 결과 ────────');
  console.log(`자료 출처: ${label} (${mode})`);
  console.log(`(1) 받은 건수 ${rawItems.length} / 중복 제거 후 ${all.length} / 마감 지나 제외 ${shown.length - items.length} / 저장 ${items.length}`);
  if (tr) {
    const s = tr.stats;
    console.log(`(2) 신규 ${s.fresh}${s.added ? ` · 분야 추가로 처음 수집 ${s.added}` : ''} · 수정 ${s.changed} · 마감 ${s.closed} · 안 보임 ${s.missing} · 다시 나타남 ${s.back} · 보류 ${s.held} · 확인 못 해 유지 ${s.carried}${tr.first ? ' (장부 처음 만듦)' : ''}`);
    for (const c of tr.changes) console.log(`     - 수정 ${c.noticeId} ${c.fromVersion}→${c.toVersion}: ${c.items.map((d) => d.label).join(', ')}`);
  }
  console.log(`(3) 지역 분포: 전국 ${dist.전국} · 경기 ${dist.경기} · 기타 ${dist.기타} · 불명 ${dist.불명}`);
  console.log(`(4) 일정 미정: ${items.filter((n) => n.scheduleState === '일정 미정').length}건 / 상시: ${items.filter((n) => n.scheduleState === '상시').length}건`);
  if (run.skipped) console.log(`(5) AI: 건너뜀 — ${run.skipped} (AI 결과가 있는 공고 ${aiMerged}건)`);
  else {
    const rate = run.quoteTotal ? `${run.quotePass}/${run.quoteTotal} (${Math.round((run.quotePass / run.quoteTotal) * 100)}%)` : '-';
    console.log(`(5) AI: 분석 ${run.analyzed}건 · 실패 ${run.failed}건 · 서버 바쁨 ${run.busy}건 · 다음 실행으로 ${run.leftForNextRun}건 · 토큰 입력 ${run.inputTokens} / 출력 ${run.outputTokens}`);
    console.log(`    근거 검사 통과 ${rate} · AI 결과가 붙은 공고 ${aiMerged}건`);
    console.log(`    판정이 낮아진 건(적합 후보 → 확인 필요): ${run.lowered.length}건`);
    for (const l of run.lowered) console.log(`     - 회사 ${l.company} | ${l.title} | ${l.reason}`);
  }
  console.log(`저장: data/notices.json (기준 ${now.iso})`);
}

main().catch((e) => {
  console.error('오류:', mask(e.stack ?? e));
  process.exit(1);
});
