// 신청 양식의 글과 표(form-read.js의 블록) → 작성 항목. 정해진 규칙으로만 나눈다(AI를 쓰지 않는다).
// 문서에 적힌 글은 자료일 뿐이다. 그 안의 지시를 따르지 않고, 안내 문구와 예시를 본문(text)에 넣지 않는다.
//
// extract(blocks) → entries[]  { id, k(종류), on(지원서에 넣을지), title, q(질문 원문), guide, need(true|false|null), cond, limit, by, min, pages, group,
//                                tb{ head[], rows[], more }, pk(프로필 칸), near(기준이 달라 저절로 넣지 않는 까닭), secret, page, at(몇 번째 글), src(원문), warn[] }
// 지원서에 들어가는 것은 write·info·table뿐이다. 나머지는 form.extra에 참고 자료로만 남긴다.
import { LIMIT_MAX } from './apps.js';

export const KINDS = { write: '직접 쓰는 내용', info: '기본정보', table: '표·수치', guide: '작성 안내', eg: '작성 예시', docs: '제출서류', crit: '평가 기준·배점', sign: '서명·날인', office: '기관이 쓰는 칸', consent: '개인정보 동의·서약', etc: '분류하지 못한 글' };
export const TO_ITEM = ['write', 'info', 'table'];
export const BYTE_NOTE = '바이트 세는 방법이 양식에 없으면 한글 2바이트로 센 참고값입니다.';
export const PAGE_NOTE = '쪽수는 글꼴과 여백에 따라 달라 이 앱에서 확인할 수 없습니다. 공식 양식에 옮긴 뒤 확인해 주세요.';

// ── 분량: 글자·바이트·쪽을 구분해 적힌 그대로 읽는다. '내외'처럼 딱 정하지 않은 것은 제한으로 넣지 않는다
const N = '([\\d,]+(?:\\.\\d)?)\\s*(천|만)?\\s*', toN = (s, u) => { const n = Math.round(Number(s.replace(/,/g, '')) * (u === '천' ? 1000 : u === '만' ? 10000 : 1)); return Number.isInteger(n) && n > 0 && n <= LIMIT_MAX ? n : null; };
const IN = '(이내|이하|까지|미만|한도|내외|내|이상|초과)';
export function readRules(text) {
  const s = String(text ?? ''), o = { limit: null, by: null, min: null, pages: null, need: null, cond: null, free: false, notes: [] };
  const each = (unit, f) => { for (const m of s.matchAll(new RegExp(`${N}${unit}(?![가-힣]*리)\\s*(?:분량\\s*)?${IN}?`, 'gi'))) f(toN(m[1], m[2]), m[3] ?? null, m); };
  const set = (n, w, by) => { if (!n) return; if (w === '이상' || w === '초과') { if (o.by === null || o.by === by) { o.min = n; o.by = by; } } else if (w === '내외') o.notes.push(`약 ${n.toLocaleString()}${by === 'byte' ? '바이트' : '자'} 안팎으로 적혀 있어 제한으로 넣지 않았습니다.`); else if (w || /(?:최대|제한|~|∼|-)\s*$/.test(s.slice(0, s.indexOf(String(n))))) { if (!o.limit) { o.limit = w === '미만' ? n - 1 : n; o.by = by; } } };
  each('자(?!리|녀|부|격|금|료|산|본|기|유|원|체|율|동|세|문)', (n, w, m) => {
    const near = s.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12), by = /공백\s*(?:을|은)?\s*(?:제외|미포함|불포함)|띄어쓰기\s*제외/.test(near) ? 'bare' : 'char';
    if (!w && (/[~∼-]\s*$/.test(s.slice(0, m.index)) || /최대\s*$/.test(s.slice(0, m.index)) || /^\s*\)/.test(s.slice(m.index + m[0].length)) || /공백\s*(?:포함|제외)[^\d]{0,6}$/.test(s.slice(0, m.index)))) w = '이내';
    set(n, w, by);
    if (w && w !== '내외' && !/공백|띄어쓰기/.test(near)) o.notes.push('공백을 세는지 적혀 있지 않아 공백을 포함해 셉니다.');
  });
  const range = s.match(new RegExp(`${N}(?:자)?\\s*[~∼-]\\s*${N}자`)); if (range && o.limit) o.min = toN(range[1], range[2]);
  each('(?:바이트|bytes?)', (n, w) => { if (!w) w = '이내'; set(n, w, 'byte'); });
  if (o.by === 'byte') o.notes.push(/한글\s*(?:1자)?\s*[=:]?\s*\d\s*(?:바이트|byte)/i.test(s) ? '바이트 세는 방법이 양식에 적혀 있습니다. 원문을 확인해 주세요.' : BYTE_NOTE);
  const p = s.match(/(?:A\s?4\s*(?:용지)?\s*(?:기준)?\s*)?(\d{1,3})\s*(페이지|쪽|매|장|pages?|p)(?![가-힣a-z]*[가-힣]{0,1}(?:부|수당))\s*(?:분량|정도)?\s*(이내|이하|까지|내외|내|이상|분량)/i);
  if (p) { o.pages = { n: +p[1], how: p[3], text: p[0].trim() }; o.notes.push(PAGE_NOTE); }
  if (/해당\s?자만|해당\s?(?:시|기업|하는\s?경우)에?(?:만)?\s*(?:작성|기재|제출)?|미해당\s?시\s?생략|해당\s?(?:사항)?\s?없(?:을|는)\s?(?:시|경우)[^.]{0,8}생략/.test(s)) { o.need = false; o.cond = s.match(/[^(（.※]*(?:해당\s?자만|해당\s?(?:시|기업|하는\s?경우)|미해당\s?시|해당\s?(?:사항)?\s?없(?:을|는))[^)）.,]*/)?.[0].trim().slice(0, 80) ?? null; } else if (/[(（[<](?:[^)）\]>]*[\s,·])?(?:선택|임의)(?=[\s,·)）\]>])|선택\s?(?:사항|작성|입력)/.test(s)) o.need = false;
  else if (/[(（[<](?:[^)）\]>]*[\s,·])?필수(?=[\s,·)）\]>])|필수\s?(?:작성|기재|입력|항목)|반드시\s?(?:작성|기재)|^\s*\*(?=\s*[가-힣])|[가-힣)]\s*\*\s*$/.test(s)) o.need = true;
  if (/자유\s?(?:형식|양식|롭게|서술)/.test(s)) { o.free = true; o.notes.push('형식이 자유로운 항목입니다.'); }
  o.notes = [...new Set(o.notes)];
  return o;
}

// ── 낱말
const sq = (s) => String(s ?? '').replace(/\s+/g, '');
const LABEL = (s) => sq(s).replace(/[*※:：·,.]/g, '').replace(/^(?:\d{1,2}[)]?|[①-⑳]|[□■○●▶◇◆])/, '').replace(/[(（[].*?[)）\]]/g, '');
const SECRET = /주민(?:등록)?번호|외국인등록|여권번호|계좌|예금주|소득|재산|가구원|건강|질병|장애|보훈|수급|혼인|종교|운전면허/;
const NEAR_Y = '프로필에는 연도만 있어 날짜로 저절로 넣지 않습니다.', NEAR_R = '프로필에는 시·군·구까지만 있어 상세 주소로 저절로 넣지 않습니다.';
const PROFILE = [ // [칸 이름, 프로필 칸, 기준이 다르면 그 까닭]
  [/^(?:신청)?(?:기업|업체|회사|법인|기업체|사업체|상호)명?(?:칭)?$|^상호(?:명|법인명)?$|^법인명상호$/, 'biz:name'], [/^(?:기업|본사|본점|회사)?소재지$|^(?:본사)?지역$/, 'biz:region'],
  [/^(?:기업|본사|본점|회사|사업장)?주소$|^사업장소재지$/, 'biz:region', NEAR_R], [/^(?:추가|기타|그밖의)사업장|^(?:지점|지사|공장|연구소)(?:소재지|현황)?$/, 'biz:sites'],
  [/^(?:설립|창업)연도$|^(?:설립|창업)년도$/, 'biz:founded'], [/^(?:회사|법인)?(?:설립|창업|개업)(?:연월)?일자?$|^(?:설립|창업)연월$/, 'biz:founded', NEAR_Y], [/^기업규모$|^기업(?:구분|유형)$/, 'biz:size'],
  [/^(?:주)?업종$|^주업종(?:부업종)?$/, 'biz:industry'], [/업태|종목|산업분류|업종코드/, 'biz:industry', '프로필의 업종은 이 앱의 분류라 업태·종목·분류 번호와 다릅니다.'],
  [/^(?:총|전체|현재)?(?:직원|임직원|종업원)수?$|^총인원$/, 'biz:employees'], [/상시(?:근로자|종업원|고용)|고용보험|정규직|고용인원|근로자수|피보험자/, 'biz:employees', '프로필의 직원 수는 상시근로자·고용보험 가입자 수와 기준이 다를 수 있습니다.'],
  [/^현재매출액?$/, 'biz:revenue'], [/^(?:연)?매출액?$/, 'biz:revenue', '양식에 어느 해의 매출액인지 적혀 있지 않습니다. 양식의 기준을 확인하고 직접 적어 주세요.'], [/매출/, 'biz:revenue', '프로필의 매출액은 기준 연도가 정해져 있지 않아 해당 연도 매출액과 다를 수 있습니다.'],
  [/^(?:보유|기업)?인증(?:현황|사항|서)?$|^기업특성$|^특성인증$/, 'biz:traits'],
  [/^(?:신청자|지원자|참여자|신청인)?(?:성명|이름)$|^신청(?:자|인)$/, 'y:name', '프로필 이름은 별칭일 수 있어 저절로 넣지 않습니다.'], [/^(?:만)?(?:나이|연령)$/, 'y:age'], [/^생년월일$/, 'y:age', '프로필에는 나이만 있어 생년월일로 저절로 넣지 않습니다.'],
  [/^거주(?:지|지역)$/, 'y:region'], [/^(?:현|거주지)?주소$|^거주지주소$/, 'y:region', NEAR_R], [/^(?:최종)?학력$|^(?:최종)?학력(?:사항|상태)$/, 'y:school'], [/^(?:현재|취업|경제활동)상태$|^취업여부$/, 'y:status'], [/^관심분야$/, 'y:interests']];
const INFO = /성명|이름|대표자|담당자|연락처|전화|휴대|핸드폰|이메일|e-?mail|메일|팩스|fax|홈페이지|누리집|주소|소재지|생년월일|성별|나이|연령|직위|직책|부서|소속|(?:등록|사업자|법인|고유)번호|설립|창업일|개업|업종|업태|종목|규모|직원|종업원|근로자|매출|자본금|기업명|업체명|회사명|상호|기관명|단체명|법인명|학교|전공|학과|학력|거주|신청일|신청(?:분야|유형|구분|과제|사업)|지원(?:분야|유형|구분)|과제명|사업명|아이템명|제품명|팀명|기간|금액|총사업비|지원금|자부담|인원|은행|계좌|인증|유형|구분|주소/i;
const WRITE = /동기|계획|소개|내용|개요|배경|목적|필요성|효과|전략|방안|목표|경험|역량|성과|활용|설명|이유|사유|실적|특징|차별|포부|방법|경력|강점|아이디어|문제|경쟁력|로드맵|애로|의견|비전|추진/;
const OFFICE = /접수\s?번호|접수\s?(?:일|자|인|처|기관|담당)|처리\s?기간|기관\s?(?:작성|기재|사용|확인)\s?(?:란)?|(?:심사|평가)\s?(?:위원|결과|의견|점수)\s?(?:란|기재|확인)?$|담당자?\s?(?:확인|기재)란|(?:신청(?:자|인)|작성자)[은는]?\s?(?:작성|기재)(?:하지|\s?금지)|※?\s?기재하지\s?마/;
const SIGN = /\(\s*(?:인|印|서명|날인|직인)[^)]{0,14}\)|서명\s?(?:또는|및|·|\/)\s?(?:날?인|직인)|(?:직인|날인|인감|자필\s?서명)/;
const AGREE = /동의\s?(?:서|함|하지|합니다|여부)|서약|확약|청렴/;
const EG = /^[(（[【<＜※*\-\s]*(?:작성\s?)?(?:예시|예문|보기|샘플)(?:\d)?\s*[)）\]】>＞:：]?|^[(（[<]?\s*(?:예|ex|e\.g\.)\s*[)）:.\]>]/i;
const GUIDE = /^(?:※|\*{1,2}(?!\s*[가-힣]{2,8}\s*$)|☞|◈|→|[(（[【<＜]\s*작성|작성\s?(?:요령|방법|안내|가이드|시\s?유의)|유의\s?사항|주의\s?사항)/;
const ASK = /(?:주세요|주십시오|하세요|하십시오|하시오|바랍니다|바람|할\s?것|기술|서술|기재|작성|설명|제시|명시|적으시오|쓰시오)\s*[.)）\]]*\s*$|\?\s*$|(?:작성|기술|서술|기재|설명)(?:하|해|\s?요망)/;
const DOCS = /(?:제출|구비|증빙|첨부|필요)\s?(?:서류|자료)/, CRIT = /평가\s?(?:기준|항목|지표|내용|요소)|심사\s?(?:기준|항목|지표|요소)|배\s?점/;
const TITLE = /(?:신청서|계획서|지원서|동의서|확약서|서약서|확인서|추천서|이력서|소개서|증명서|현황표|명세서|내역서|총괄표|일반\s?현황|각서|협정서|체크리스트|점검표)\s*(?:[(（][^)）]*[)）]|양식|서식|\d)*\s*$/;
const SEC = /^[[【<＜(（]?\s*(?:붙임|별지|별첨|서식|양식|첨부)\s*(?:제?\s?\d+(?:\s?[-의]\s?\d+)?\s?호?)?\s*(?:서식|양식)?\s*[\]】>＞)）:.]?/;
const BLANK = (s) => !s.replace(/[_\s.,:·○◯O〇ㅇ◦●□\-–—~()（）/|"'“”%원명개월년일건점인억만천백]+/g, '').trim();
const OPTS = (s) => (s.match(/[□☐☑▢◻]/g)?.length ?? 0) > 0 || /(?:있음|예|유)\s*[/·(（]\s*\)?\s*(?:없음|아니오|무)/.test(s);
const plain = (s) => s.replace(/\s+/g, ' ').trim();

// 줄 앞 번호의 깊이. 번호가 아니면 null
function level(s) {
  const f = (re, lv) => { const m = s.match(re); return m ? { lv, body: s.slice(m[0].length).trim() } : null; };
  return f(/^(?:제\s?\d+\s?[장부편]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]{1,4}(?=\s?\.))\s*[.)]?\s*/, 1) ?? f(/^\d{1,2}\s?-\s?\d{1,2}(?:\s?-\s?\d{1,2})?\s*[.)]?\s+(?=\D)|^\d{1,2}\.\d{1,2}(?:\.\d{1,2})?\.?\s+(?=\D)/, 3) ?? f(/^\d{1,2}\s?\.\s*(?=[^\d.])/, 2) ?? (((s.match(/[□■]/g) ?? []).length === 1 && s.length < 80) ? f(/^[□■]\s*/, 2.5) : null)
    ?? f(/^[가나다라마바사아자차카타파하]\s?\.\s*/, 3.5) ?? f(/^\d{1,2}\)\s*/, 4) ?? f(/^[가나다라마바사아자차카타파하]\)\s*/, 4.5) ?? f(/^[(（]\d{1,2}[)）]\s*/, 5) ?? f(/^[①-⑳]\s*/, 6);
}
const TAIL = /\s*[(（[<][^()（）\[\]<>]*(?:\d[\d,]*\s*(?:천|만)?\s*(?:자|바이트|byte|페이지|쪽|매|장)|필수|선택|해당|공백|자유\s?(?:형식|양식)|생략)[^()（）\[\]<>]*[)）\]>]/gi;
export const titleOf = (q) => { const s = plain(String(q)), t = plain((level(s)?.body ?? s).replace(TAIL, ' ')).replace(/^[*○●◦▪▶◇◆·•\-]\s*/, '').replace(/\s*[*:：]\s*$/, ''); if (/^(?:[가-힣] ){1,3}[가-힣]$/.test(t)) return sq(t); return (t || s).length > 80 ? `${(t || s).slice(0, 79)}…` : t || s; };

export function extract(blocks) {
  const out = []; let n = 0;
  // 앞부분이 공고문이고 뒤에 신청서가 붙은 문서: 신청서가 시작되기 전까지는 고르지 않은 채로 둔다
  const isTitle = (s) => s.length < 50 && !/[.?]$|공고$|붙임참조/.test(s) && (TITLE.test(s.replace(SEC, '').trim()) || (SEC.test(s) && s.replace(SEC, '').trim().length < 30 && !/부\.?$|참[조고]/.test(s))) && !/\d\s?부\b|각?\s?\d부|제출$/.test(s) && !/^\s*(?:[-·•○※*①-⑳]|\d{1,2}[.)])/.test(s);
  const heads = blocks.map((b, i) => [i, b.k === 'p' ? b.text : (b.rows[0]?.find((c) => c.t && c.cs >= b.cols / 2)?.t ?? '')]).filter(([, s]) => s && isTitle(plain(s)) && /(?:신청|계획|지원|소개)서/.test(s)).map(([i]) => i);
  const from = heads.find((i) => i > 25), long = blocks.length > 60 && !heads.some((i) => i < 5);
  const gate = !long ? 0 : from === undefined ? Infinity : blocks[from - 1]?.k === 'p' && SEC.test(blocks[from - 1].text) ? from - 1 : from;
  const S = { part: '', group: '', stack: [], cur: null, mode: null, modeLv: 0, notice: false, box: null };
  const put = (k, q, b, i, x = {}) => {
    const r = readRules(`${q} ${x.guide ?? ''}`), e = { id: `e${++n}`, k, on: TO_ITEM.includes(k) && !S.notice, title: titleOf(q), q: plain(q).slice(0, 1000), guide: '', need: r.need, cond: r.cond, limit: TO_ITEM.includes(k) ? r.limit : null, by: r.by, min: r.min, pages: r.pages, group: S.group || S.part || '', page: b.page ?? null, at: i + 1, src: plain(q).slice(0, 600), warn: [...r.notes], ...x };
    if (k !== 'write' && k !== 'table') e.warn = e.warn.filter((w) => !/형식이 자유/.test(w));
    if (S.notice) e.group = '신청서가 아닌 부분(공고 안내)';
    out.push(e); return e;
  };
  const more = (e, t) => { // 안내 문장을 항목에 붙인다. 안내에 적힌 분량·필수도 읽는다
    t = plain(t); e.guide = (e.guide ? `${e.guide}\n${t}` : t).slice(0, 1000); e.src = `${e.src}\n${t}`.slice(0, 600);
    const r = readRules(t); if (!e.limit && r.limit) { e.limit = r.limit; e.by = r.by; } e.min ??= r.min; if (e.by == null) e.by = r.by; e.pages ??= r.pages; e.need ??= r.need; e.cond ??= r.cond; e.warn = [...new Set([...e.warn, ...r.notes])];
  };
  const info = (q, b, i, x = {}) => {
    const l = LABEL(q), hit = PROFILE.find(([re]) => re.test(l)), secret = SECRET.test(l), e = put('info', q, b, i, x);
    if (secret) { e.secret = true; e.on = false; e.warn.push('민감한 정보라 고르지 않은 채로 둡니다. 이 앱에 적지 말고 실제 제출할 때만 적는 것을 권합니다.'); } else if (hit) { e.pk = hit[1]; if (hit[2]) e.near = hit[2]; }
    return e;
  };
  const kindOf = (t) => { const s = plain(t), l = LABEL(t); if (OFFICE.test(s)) return 'office'; if (SIGN.test(s) && s.length < 80) return 'sign'; if (SECRET.test(l)) return 'info'; const r = readRules(s); if (r.limit || r.min || r.pages) return 'write'; if (PROFILE.some(([re]) => re.test(l))) return 'info'; if (ASK.test(s) && s.length > 12) return 'write'; if (WRITE.test(l) && !/^(?:사업|과제|아이템|제품|팀)명|기간$|번호|분야$|유형$|구분$/.test(l)) return 'write'; return 'info'; };
  const setMode = (m, lv, b, i, t) => { S.mode = m; S.modeLv = lv; S.cur = null; S.box = m === 'consent' ? put('consent', t, b, i) : null; };

  function line(t, b, i, inBox = false) {
    t = plain(t);
    if (!t || BLANK(t) || /[·.…]{6,}/.test(t) || /^\d{2,4}\s*\.?\s*(?:년)?[\s.]*(?:월)?[\s.]*(?:일)?[\s.]*$/.test(t) || /^(?:20)?\d{0,2}\s*년\s*\d{0,2}\s*월\s*\d{0,2}\s*일/.test(t) || (/(?:귀하|귀중)$/.test(t) && t.length < 40)) return;
    const head = t.replace(SEC, '').trim();
    if (isTitle(t)) { S.part = head || t; S.group = ''; S.stack = []; S.cur = null; S.mode = null; S.notice = i < gate; if (AGREE.test(head)) setMode('consent', 0, b, i, head); return; }
    if (i >= gate) S.notice = false;
    const lv = level(t);
    if (S.mode && lv && lv.lv <= S.modeLv && !(S.mode === 'consent' && S.modeLv === 0)) S.mode = null;
    if (lv && lv.body.length < 60 && !S.mode) {
      if (DOCS.test(lv.body) && !/작성|기재/.test(lv.body)) { setMode('docs', lv.lv, b, i, t); return; }
      if (CRIT.test(lv.body) && !ASK.test(lv.body)) { setMode('crit', lv.lv, b, i, t); return; }
      if (/개인\s?정보|신용\s?정보/.test(lv.body) && AGREE.test(lv.body)) { setMode('consent', lv.lv, b, i, t); return; }
    } else if (!S.mode && !lv && t.length < 40) {
      if (/^[[【<＜○●◦*\s]*(?:제출|구비|증빙|첨부)\s?서류[^가-힣]*$/.test(t)) { setMode('docs', 2, b, i, t); return; }
      if (/^[[【<＜○●◦*\s]*(?:평가|심사)\s?(?:기준|항목|표)[^가-힣]*$/.test(t)) { setMode('crit', 2, b, i, t); return; }
      if (/개인\s?정보.*동의/.test(t)) { setMode('consent', 0, b, i, t); return; }
    }
    if (OFFICE.test(t) && t.length < 80) { put('office', t, b, i); return; }
    if (SIGN.test(t) && t.length < 60 && !/제출|스캔|첨부/.test(t)) { put('sign', t, b, i); return; }
    if (S.mode === 'consent') { S.box.src = `${S.box.src}\n${t}`.slice(0, 600); return; }
    if (S.mode === 'docs' || S.mode === 'crit') {
      if (GUIDE.test(t)) { put('guide', t, b, i, { group: S.mode === 'docs' ? '제출서류' : '평가 기준' }); return; }
      put(S.mode, t, b, i, { group: S.mode === 'docs' ? '제출서류' : '평가 기준', title: (lv?.body ?? t).replace(/^[-·•○●◦▪]\s*/, '').slice(0, 200), ...(S.mode === 'crit' ? { score: t.match(/(\d{1,3})\s*점/)?.[1] ?? null } : {}) }); return;
    }
    if (EG.test(t)) { put('eg', t, b, i, { of: S.cur?.id ?? null }); S.eg = true; return; }
    const rule = readRules(t), sized = !!(rule.limit || rule.min || rule.pages);
    if (GUIDE.test(t)) { if (S.cur) more(S.cur, t); put('guide', t, b, i, { of: S.cur?.id ?? null }); return; }
    if (lv && (lv.lv < 5 || sized || (lv.lv === 5 && t.length < 40) || (lv.lv === 6 && (t.length > 10 && ASK.test(t) && !S.cur)))) { // 번호 붙은 제목이나 질문
      if (!sized && t.length > 25 && /(?:습니다|합니다|됩니다|입니다|함|음|됨)\s*\.?$/.test(t)) { put('etc', t, b, i); return; } // 알리는 문장
      S.eg = false;
      while (S.stack.length && S.stack.at(-1).lv >= lv.lv) S.stack.pop();
      const up = S.stack.at(-1);
      if (up?.e && !up.e.limit && !up.e.min && !up.e.pages && out.includes(up.e) && !(up.e.guide && ASK.test(up.e.guide) && lv.lv > 3.5 && !sized)) { out.splice(out.indexOf(up.e), 1); for (const x of out) if (x.of === up.e.id) x.of = null; up.e = null; } // 아래에 더 작은 항목이 있으면 큰 제목
      else if (up?.e && !sized && lv.lv > 3.5) { more(up.e, t); return; }
      S.group = S.stack.filter((x) => !x.e).map((x) => x.t).at(-1) ?? S.part;
      const many = [...t.matchAll(/([가-힣A-Za-z\s·()]{2,20})\s*[:：]/g)];
      const e = many.length === 1 && BLANK(t.split(/[:：]/)[1] ?? '') && kindOf(many[0][1]) === 'info' ? info(t.split(/[:：]/)[0], b, i) : put('write', t, b, i);
      S.stack.push({ lv: lv.lv, t: titleOf(t), e }); S.cur = e; return;
    }
    const lab = [...t.matchAll(/([가-힣A-Za-z][가-힣A-Za-z\s·()\/-]{1,24}?)\s*[:：]\s*([^:：]*?)(?=\s{0,3}[가-힣A-Za-z][가-힣A-Za-z\s·()\/-]{1,24}?\s*[:：]|$)/g)];
    if (lab.length && lab.every((m) => BLANK(m[2])) && !ASK.test(t)) { for (const m of lab) { const k = kindOf(m[1]); if (k === 'info') info(m[1], b, i); else S.cur = put(k, m[1], b, i); } return; }
    if (sized || (ASK.test(t) && t.length > 8 && !/^[-·•○●◦▪–]/.test(t))) {
      if (S.cur && S.cur.k !== 'info' && !(sized && (S.cur.limit || S.cur.pages || S.cur.min)) && !(S.cur.asked && ASK.test(t) && !/^[(（]/.test(t))) { more(S.cur, t); S.cur.asked = true; return; }
      if (/신청(?:합니다|하오니)|제출합니다|확인합니다|동의합니다/.test(t)) { put('etc', t, b, i); return; }
      S.eg = false; S.cur = put('write', t, b, i); S.cur.asked = true; return;
    }
    if (S.cur && S.eg && !/^[○●▪□■]/.test(t)) { const e = out.findLast((x) => x.k === 'eg'); e.src = `${e.src}\n${t}`.slice(0, 600); return; }
    if (S.cur && S.cur.k !== 'info' && /^[-·•○●◦▪–*①-⑳(（]/.test(t)) { more(S.cur, t); return; }
    if (inBox && S.cur && S.cur.k !== 'info') { more(S.cur, t); return; }
    if (!/^[-·•○●◦▪–]/.test(t) && t.length < 30 && /동기|자기소개|계획$|개요$|효과$|배경$|경험$|역량$|목표$|포부$|필요성$/.test(t)) { S.cur = put('write', t, b, i); return; }
    if (!lv && t.length < 25 && !/[.,]$/.test(t) && /정보|사항|현황|내용|부문|영역/.test(t)) { S.group = titleOf(t); S.cur = null; return; }
    put('etc', t, b, i);
  }

  function table(b, i) {
    const all = b.rows.flat(), full = all.filter((c) => c.t), R = b.rows.length, warn = b.rough ? [`복잡한 표(${b.rough}) · 원문 확인 필요`] : [];
    if (!full.length) return;
    const joined = plain(full.map((c) => c.t).join(' ')), cellAt = (r, c) => all.find((x) => r >= x.r && r < x.r + x.rs && c >= x.c && c < x.c + x.cs);
    if (all.length === 1 || full.length === 1 && all.length <= 2) { const ls = full[0].t.split('\n'), one = ls.length > 1 && ls.every((l) => l.length < 40) && isTitle(plain(ls.join(' '))) ? [ls.join(' ')] : ls; one.forEach((l) => line(l, b, i, true)); return; }
    const flat = b.rows.map((r) => r.map((c) => c.t.replace(/\n/g, ' ')).filter(Boolean).join(' | ')).filter(Boolean).join('\n').slice(0, 600);
    const top = b.rows.slice(0, 2).flat().map((c) => sq(c.t)), empty = all.filter((c) => BLANK(c.t) || !c.t).length;
    if (S.mode === 'consent' || (/동의\s?하지\s?않|미동의|동의함/.test(joined) && /개인\s?정보|수집|제공/.test(joined))) { if (S.mode !== 'consent') { const ti = plain(full[0].t.split('\n')[0]); if (isTitle(ti)) { S.part = ti.replace(SEC, '').trim() || ti; S.group = ''; S.notice = i < gate; setMode('consent', 0, b, i, S.part); } }
      if (S.mode === 'consent' && S.box) S.box.src = `${S.box.src}\n${flat}`.slice(0, 600); else put('consent', '개인정보 수집·이용 동의', b, i, { src: flat }); return; }
    if ((top.some((t) => /^배점/.test(t)) || (top.filter((t) => /^(?:평가|심사)(?:항목|기준|내용|지표|요소|요소)/.test(t)).length)) && empty < all.length / 2) { // 평가표: 합쳐진 왼쪽 칸은 아래 줄에도 이어 쓴다
      const hr = b.rows.findIndex((r) => r.some((c) => /배\s?점|평가|심사/.test(c.t))), sc = b.rows[hr]?.find((c) => /배\s?점|점수/.test(c.t));
      for (let r = hr + 1; r < R; r++) { const cs = b.rows[r].filter((c) => c.t); if (!cs.length || /^(?:합|총|소)?계/.test(sq(cs[0].t))) continue; const cat = cellAt(r, 0), s = sc && cellAt(r, sc.c), body = cs.filter((c) => c !== s && c !== cat).map((c) => plain(c.t)).join(' · '), name = plain(cat?.t ?? ''); put('crit', [name, body].filter(Boolean).join(' – '), b, i, { title: [name, body].filter(Boolean).join(' – ').slice(0, 200), score: s?.t.match(/\d{1,3}/)?.[0] ?? null, group: '평가 기준', warn }); }
      return;
    }
    if (top.some((t) => /^(?:제출|구비|증빙|첨부)서류/.test(t) || /^서류명/.test(t)) && R > 1 && empty < all.length * 0.6 && b.rows[0].filter((c) => c.t).length > 1) {
      const hd = b.rows[0]; for (let r = 1; r < R; r++) { const cs = b.rows[r].filter((c) => c.t && !/^\d+$/.test(c.t) && !BLANK(c.t)); if (cs.length) put('docs', cs.map((c) => plain(c.t)).join(' · '), b, i, { title: plain((cs.find((c) => hd.some((h) => h.c === c.c && /서류/.test(h.t))) ?? cs[0]).t).slice(0, 200), need: /필수/.test(cs.map((c) => c.t).join()) ? true : /선택|해당/.test(cs.map((c) => c.t).join()) ? false : null, group: '제출서류' }); }
      return;
    }
    if (S.mode && S.mode !== 'consent') { for (const c of full) for (const l of c.t.split('\n')) line(l, b, i, true); return; }
    // 머리줄이 모두 차 있고 아래가 비어 있는 표 → 표 하나를 한 항목으로
    let h = 0; while (h < R - 1 && b.rows[h].filter((c) => c.t).length <= 1 && b.rows[h].reduce((a, c) => a + c.cs, 0) >= b.cols) h++;
    const deep = Math.max(1, ...(b.rows[h] ?? []).filter((c) => c.c > 0 || c.rs > 1).map((c) => c.rs)), hr = b.rows[h] ?? [], split = hr.some((c) => c.cs > 1), H = Math.min(R - h, split ? Math.max(2, deep) : deep === R - h ? 1 : deep);
    const heads = Array.from({ length: b.cols }, (_, c) => { const ts = []; for (let r = h; r < h + H; r++) { const x = cellAt(r, c); if (x?.t && ts.at(-1) !== plain(x.t)) ts.push(plain(x.t)); } return ts.join(' > '); });
    const rest = b.rows.slice(h + H).filter((r) => r.length), body = rest.flat().filter((c) => c.c > 0), gaps = body.filter((c) => !c.t || BLANK(c.t) || EG.test(c.t)).length, kv2 = b.cols === 2 && /^(?:구분|항목|질문|문항)/.test(sq(heads[0])) && /내용|답변|작성|기재/.test(heads[1]);
    if (!kv2 && b.cols >= 2 && rest.length && heads.every((t) => t && t.length < 40) && new Set(heads).size === heads.length && hr.every((c) => c.t && !ASK.test(c.t)) && gaps >= Math.max(1, body.length * 0.5) && !(b.cols === 2 && rest.every((r) => r[0]?.t && r[0].c === 0) && rest.length < 2)) {
      const cap = h ? plain(b.rows.slice(0, h).flat().map((c) => c.t).join(' ')) : '', prev = !cap && S.cur && S.cur.k === 'write' && out.at(-1) === S.cur && !S.cur.limit ? S.cur : !cap && S.cur?.k === 'write' && out.slice(out.indexOf(S.cur) + 1).every((x) => x.k === 'guide') && !S.cur.limit && !S.cur.pages ? S.cur : null;
      const labels = rest.map((r) => (r[0]?.c === 0 && r[0].t && !BLANK(r[0].t) && !EG.test(r[0].t) ? plain(r[0].t) : '')), tb = { head: heads.slice(0, 30), rows: labels.filter(Boolean).slice(0, 60), more: labels.filter((x) => !x).length };
      const eg = rest.filter((r) => r.some((c) => EG.test(c.t))).map((r) => r.map((c) => plain(c.t)).filter(Boolean).join(' | '));
      if (eg.length) put('eg', eg.join('\n'), b, i, { src: eg.join('\n') });
      const w2 = [...warn, ...(b.merged && !b.rough ? ['합쳐진 칸이 있는 표 · 원문 확인 필요'] : []), '숫자·금액·인원·날짜는 저절로 채우지 않습니다.'];
      if (prev) { prev.k = 'table'; prev.tb = tb; prev.src = `${prev.src}\n${flat}`.slice(0, 600); prev.warn = [...new Set([...prev.warn, ...w2])]; } else { const t = cap || (S.group || S.part ? `${S.group || S.part} 표` : `${heads.slice(0, 3).join('·')} 표`), e = put('table', t, b, i, { tb, src: `${cap ? `${cap}\n` : ''}${flat}`.slice(0, 600) }); e.warn = [...e.warn, ...w2]; }
      return;
    }
    // 이름칸 옆이나 아래의 빈칸 → 칸마다 한 항목
    const used = new Set(), pre = new Map(), before = out.length, right = (x) => cellAt(x.r, x.c + x.cs), below = (x) => cellAt(x.r + x.rs, x.c), keep = S.group; let side = null, g0 = keep;
    const soft = (x) => x && (!x.t || BLANK(x.t) || GUIDE.test(x.t) || EG.test(x.t) || OPTS(x.t) || BLANK(x.t.replace(/[(（][^)）]*[)）]/g, '')) || /^[(（]?\s*01\d?\s*[)）]?[\s\-]*$/.test(x.t));
    for (const x of full) {
      if (used.has(x)) continue;
      const t = plain(x.t), r = right(x), d = below(x), wide = x.cs >= b.cols;
      if (kv2 && x.r === h) continue;
      if (/^\d+$|^(?:합|소|총)?계$/.test(sq(t))) continue;
      const v = r && !used.has(r) && soft(r) ? r : wide || !r ? (d && !used.has(d) && soft(d) && (wide || d.c === x.c) ? d : null) : null;
      if (OFFICE.test(t)) { if (v) used.add(v); put('office', t, b, i); continue; }
      if (side && x.r >= side.r + side.rs) { S.group = g0; side = null; }
      if (!v && x.rs > 1 && r?.t && t.length < 30 && soft(right(r)) && x.c > 0) { for (let q = x.r; q < x.r + x.rs; q++) { const y = cellAt(q, x.c + x.cs); if (y) pre.set(y, titleOf(t)); } continue; } // 여러 줄에 걸친 이름칸 → 아래 칸들의 앞 이름
      if (!v) {
        if (SIGN.test(t) && t.length < 200) { put('sign', x.t.split('\n').find((l) => SIGN.test(l)) ?? t, b, i); continue; }
        if (x.c === 0 && x.rs > 1 && r && t.length < 30 && !soft(x)) { S.group = /^(?:구분|항목|내용)$/.test(sq(t)) ? S.group : titleOf(t); side = x; continue; } // 왼쪽에 길게 합쳐진 칸 → 묶음 이름
        if (DOCS.test(t) && r?.t && t.length < 20) { used.add(r); r.t.split('\n').filter((l) => l.trim()).forEach((l) => put('docs', l, b, i, { title: plain(l).replace(/^[-·•○\d.)\s]+/, '').slice(0, 200), group: '제출서류' })); continue; }
        if (wide && x.r === 0 && t.length < 40 && !readRules(t).limit) { if (isTitle(t)) { S.part = t.replace(SEC, '').trim() || t; g0 = ''; } S.group = titleOf(t); S.cur = null; continue; }
        if (wide || x.t.includes('\n') || t.length > 40 || readRules(t).limit) { const c0 = S.cur; if (!wide) S.cur = null; for (const l of x.t.split('\n')) line(l, b, i, true); if (!wide) S.cur = c0; continue; }
        if (r?.t && t.length < 30 && (INFO.test(t) || WRITE.test(t)) && !used.has(r) && !/^(?:구분|항목|비고|내용|순번|번호)$/.test(sq(t))) { used.add(r); const k = kindOf(t), e = k === 'info' ? info(t, b, i) : put(k, t, b, i); more(e, `양식에 이미 적힌 글: ${plain(r.t).slice(0, 200)}`); e.warn = [...new Set([...e.warn, ...warn])]; continue; }
        if (!soft(x)) put('etc', t, b, i, { warn: [...warn] });
        else if (GUIDE.test(t)) put('guide', t, b, i); else if (EG.test(t)) put('eg', x.t, b, i);
        continue;
      }
      used.add(v);
      if (OPTS(v.t) && t.length > 40 && /확인|동의/.test(v.t)) { put('consent', t, b, i); continue; }
      const [q0, ...ls] = x.t.split('\n'), wrap = ls.length && !/^[(（※*\-·○]/.test(ls[0]) && t.length < 60, q = wrap ? t : q0, tail = wrap ? [] : ls;
      const k = kindOf(plain(`${q} ${tail.join(' ')}`)), e = k === 'info' ? info(q, b, i) : put(k, q, b, i);
      if (pre.has(x)) e.title = `${pre.get(x)} – ${e.title}`;
      let egAt = null;
      for (const l of tail) if (EG.test(l)) put('eg', l, b, i, { of: e.id }); else more(e, l);
      if (v.t && !BLANK(v.t)) for (const l of v.t.split('\n')) { if (EG.test(l)) egAt = put('eg', l, b, i, { of: e.id }); else if (egAt && !/^[※*○●\-·□]/.test(l)) egAt.src = egAt.q = `${egAt.src}\n${l}`.slice(0, 600); else if (OPTS(l)) more(e, `고르는 칸: ${plain(l)}`); else if (l.trim() && !BLANK(l)) more(e, l); }
      e.warn = [...new Set([...e.warn, ...warn])]; S.cur = k === 'write' && wide ? e : null;
    }
    S.group = g0; S.cur = null;
    if (out.length === before) put('etc', flat, b, i, { title: `표: ${titleOf(flat.split('\n')[0]).slice(0, 60)}`, src: flat, tb: { head: heads.filter(Boolean).slice(0, 30), rows: [], more: 0 }, warn: [...warn, '표의 짜임을 알아보지 못했습니다 · 원문 확인 필요'] });
  }
  blocks.forEach((b, i) => { S.notice = i < gate; if (b.k === 'p') line(b.text, b, i); else table(b, i); });
  for (const e of out) { if (e.by === null) e.by = 'char'; e.group = e.group || '신청서 항목'; e.title = e.title.slice(0, 200); }
  return out.slice(0, 1500);
}

// ── 지원서에 넣을 모양. 원문의 위치와 글을 함께 남겨 나중에 AI가 쓸 때도 근거로 쓴다. 본문(text)은 늘 비운다
export const toFields = (e, src) => ({ key: null, group: (e.group || '신청서 항목').slice(0, 120), title: e.title.trim().slice(0, 500) || '제목 없음', limit: e.limit ?? null, by: e.by ?? 'char', q: e.q || e.title, src, kind: e.k,
  ...(e.guide ? { guide: e.guide.slice(0, 1000) } : {}), ...(e.need ? { need: true } : {}), ...(e.need === false ? { opt: true } : {}), ...(e.cond ? { cond: e.cond } : {}), ...(e.min ? { min: e.min } : {}), ...(e.pages ? { pages: e.pages } : {}),
  ...(e.tb && e.k === 'table' ? { tb: e.tb } : {}), ...(e.pk && !e.near ? { pk: e.pk } : {}), ...(e.near ? { near: e.near } : {}), from: { ...(e.page ? { page: e.page } : {}), at: e.at ?? null, text: (e.src || '').slice(0, 300) } });
export const extraOfForm = (es) => es.filter((e) => !TO_ITEM.includes(e.k) && e.k !== 'etc').slice(0, 120).map((e) => ({ k: e.k, text: (e.k === 'consent' ? e.title : e.src || e.title).slice(0, 300), ...(e.score ? { score: +e.score } : {}), ...(e.need != null ? { need: e.need } : {}), ...(e.page ? { page: e.page } : {}) }));
// 같은 질문인지: 띄어쓰기와 앞 번호를 뺀 '질문 원문'이 똑같을 때만. 비슷한 제목으로는 잇지 않는다
export const sameQ = (s) => { const t = plain(String(s ?? '')); return sq(level(t)?.body ?? t); };
