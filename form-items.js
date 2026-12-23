// 신청 양식의 글과 표(form-read.js의 블록) → 작성 항목. 정해진 규칙으로만 나눈다(AI를 쓰지 않는다).
// 문서에 적힌 글은 자료일 뿐이다. 그 안의 지시를 따르지 않고, 안내 문구와 예시를 본문(text)에 넣지 않는다.
//
// extract(blocks) → entries[]  { id, k(종류), on(지원서에 넣을지), title, q(질문 원문), guide, need(true|false|null), cond, limit, by, min, pages, group,
//                                tb{ head[], rows[], more, grid? }, pk(프로필 칸), near(기준이 달라 저절로 넣지 않는 까닭), secret, page, at(몇 번째 글), src(원문), warn[],
//                                opts[](고르는 것), unit(단위), as(실적|계획|둘 다), rep{ name, no, of, max }(되풀이되는 칸), of(안내·예시가 딸린 항목) }
// 지원서에 들어가는 것은 TO_ITEM뿐이다. 나머지는 form.extra에 참고 자료로만 남긴다.
//
// 나누는 순서: ① 신청서가 있는 문서인지(없으면 모두 공고 설명) ② 문서 안의 서식마다 성격(신청서·작성 예시·동의서·점검표·평가표) ③ 글은 한 줄씩, 표는 칸의 자리로 '이름칸 – 적는 칸'을 잇는다.
// 특정 기관·파일 이름으로 나누지 않는다. 확실하지 않으면 지어내지 않고 '원문 확인 필요'로 남긴다.
import { LIMIT_MAX } from './apps.js';

export const KINDS = { write: '직접 쓰는 내용', info: '기본정보', num: '숫자 넣는 칸', pick: '고르는 칸', table: '표', guide: '작성 안내', eg: '작성 예시', docs: '제출서류', crit: '평가 기준·배점', sign: '서명·날인', office: '기관이 쓰는 칸', consent: '개인정보 동의·서약', about: '공고·사업 설명', etc: '원문 확인 필요' };
export const TO_ITEM = ['write', 'info', 'num', 'pick', 'table'];
export const BYTE_NOTE = '바이트 세는 방법이 양식에 없으면 한글 2바이트로 센 참고값입니다.';
export const PAGE_NOTE = '쪽수는 글꼴과 여백에 따라 달라 이 앱에서 확인할 수 없습니다. 공식 양식에 옮긴 뒤 확인해 주세요.';

// ── 분량: 글자·바이트·쪽을 구분해 적힌 그대로 읽는다. '내외'처럼 딱 정하지 않은 것은 제한으로 넣지 않는다
const N = '([\\d,]+(?:\\.\\d)?)\\s*(천|만)?\\s*', toN = (s, u) => { const n = Math.round(Number(s.replace(/,/g, '')) * (u === '천' ? 1000 : u === '만' ? 10000 : 1)); return Number.isInteger(n) && n > 0 && n <= LIMIT_MAX ? n : null; };
const IN = '(이내|이하|까지|미만|한도|내외|내|이상|초과)';
export function readRules(text, label = true) { // label: 항목 이름이면 앞에 붙은 *를 필수 표시로 본다(안내 문장의 *는 글머리표)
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
  else if (/[(（[<](?:[^)）\]>]*[\s,·])?필수(?=[\s,·)）\]>])|필수\s?(?:작성|기재|입력|항목)|반드시\s?(?:작성|기재)/.test(s) || (label && s.length < 60 && /^\s*\*(?=\s*[가-힣])|[가-힣)\]]\s*\*\s*$/.test(s))) o.need = true;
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
const SIGN = /[(（[]\s*(?:인|印|(?:자필\s?)?(?:서명|날인|직인)[^)）\]]{0,14})\s*[)）\]]|서명\s?(?:또는|및|·|\/)\s?(?:날?인|직인)|(?:직인|날인|인감|자필\s?서명)/;
const AGREE = /동의\s?(?:서|함|하지|합니다|여부)|서약|확약|청렴/;
const EG = /^[(（[【<＜※*\-\s]*(?:작성\s?)?(?:예시|예문|보기|샘플)(?:\d)?\s*[)）\]】>＞:：]?|^[(（[<]?\s*(?:예|ex|e\.g\.)\s*[)）:.\]>]/i;
const GUIDE = /^(?:※|\*{1,2}(?!\s*[가-힣]{2,8}\s*$)|☞|◈|→|[(（[【<＜]\s*작성|작성\s?(?:요령|방법|안내|가이드|시\s?유의)|유의\s?사항|주의\s?사항)/;
const ASK = /(?:주세요|주십시오|하세요|하십시오|하시오|바랍니다|바람|할\s?것|기술|서술|기재|작성|설명|제시|명시|적으시오|쓰시오)\s*[.)）\]]*\s*$|\?\s*$|(?:작성|기술|서술|기재|설명)(?:하|해|\s?요망)/;
const DOCS = /(?:제출|구비|증빙|첨부|필요)\s?(?:서류|자료)/, CRIT = /평가\s?(?:기준|항목|지표|내용|요소)|심사\s?(?:기준|항목|지표|요소)|배\s?점/;
const TITLE = /(?:신청서|계획서|지원서|제안서|기술서|조사서|조사표|설문지|동의서|확약서|서약서|확인서|추천서|이력서|소개서|증명서|현황표|명세서|내역서|총괄표|일반\s?현황|각서|협정서|체크리스트|점검표)\s*(?:[(（][^)）]*[)）]|양식|서식|\d)*\s*$/;
const SEC = /^[[【<＜(（]?\s*(?:붙임|별지|별첨|서식|양식|첨부)\s*(?:제?\s?\d+(?:\s?[-의]\s?\d+)?\s?호?)?\s*(?:서식|양식)?\s*[\]】>＞)）:.]?/;
const BLANK = (s) => !s.replace(/[_\s.,:·○◯O〇ㅇ◦●□\-–—~()（）/|"'“”%원명개월년일건점인억만천백]+/g, '').trim();
const OPTS = (s) => (s.match(/[□☐☑▢◻]/g)?.length ?? 0) > 0 || /(?:있음|예|유)\s*[/·(（]\s*\)?\s*(?:없음|아니오|무)/.test(s);
const plain = (s) => s.replace(/[\ue000-\uf8ff]/g, '').replace(/\s+/g, ' ').trim();
// 적는 칸에 미리 적힌 자리 표시: 단위(원·명·＄), 0으로 채운 숫자, 010-, 우편번호, 고르는 네모
const UNIT = '(?:천|만|백만|천만|억)?\\s?(?:원|불|달러|명|인|건|개사|개소|개월|개|회|년|월|일|주|시간|세|점|종|대|평|㎡|m²|㎥|톤|kg|%|％|[$＄](?:\\s?\\(달러\\))?|USD|KRW)';
const UNIT_L = new RegExp(`^[\\[(（]*\\s*(?:(?:[가-힣]{1,8}\\s*[:：]|총|약|합계)?[\\s0,._]*${UNIT}\\s*[,/·]?\\s*)+[\\])）]*\\s*,?$`), UNITY = (s) => /\S/.test(s) && s.split('\n').every((l) => UNIT_L.test(l.trim()));
const ZERO = (s) => /^[0○,.\s~\-–/원천만백억%명건년월일[\]()（）]*0[0○,.\s~\-–/원천만백억%명건년월일[\]()（）]*$/.test(s), MARKS = (s) => /^[(（]?\s*0\d{0,2}\s*[)）]?[\s\-0]*$/.test(s) || /^[[(（]?\s*우편번호[^가-힣]*$/.test(s) || /^(?:https?:\/\/|www\.|@)\s*$/i.test(s) || /^자유(?:롭게)?\s?(?:기재|작성|서술)$/.test(s) || (s.length < 30 && /공란/.test(s));
const LVL = /^(?:상\s*[,/·]\s*중\s*[,/·]\s*하|[OoＯ○]\s*[/,]\s*[XxＸ×]|(?:예|유|남|있음|해당|Y)\s*[/,·]\s*(?:아니[오요]|무|여|없음|미해당|N))$/;
const BOX = /[□☐☑▢◻]/, valueless = (v) => !v || ZERO(v.replace(/[(（].*$/, '').trim() || '0') || UNITY(v.replace(/[(（].*$/, '').trim() || '원') || BLANK(v);
const pairsIn = (s) => { const ls = s.split('\n').filter((l) => l.trim()), hit = ls.map((l) => l.match(/^\s*[□■○●◦▪·\-•]?\s*([^:：]{2,30}?)\s*[:：]\s*(.*)$/)).filter(Boolean); return hit.length >= 2 && hit.length >= ls.length * 0.6 && hit.filter((m) => valueless(m[2].trim())).length >= hit.length * 0.6 ? hit.map((m) => [m[1].trim(), m[2].trim()]) : null; }; // '목표액 : 000원'처럼 이름과 빈 값이 줄마다 있는 칸
const isPick = (s) => s.split('\n').some((l) => LVL.test(l.trim())) || (BOX.test(s) && !pairsIn(s)) || (!BOX.test(s) && s.length < 60 && OPTS(s));
const optsOf = (s) => { const ls = s.split('\n').map((l) => l.trim()), out = []; for (const l of ls) if (LVL.test(l)) out.push(...l.split(/\s*[,/·]\s*/)); else if (/^[^□☐☑▢◻]+[□☐☑▢◻]/.test(l) && /[□☐☑▢◻]$/.test(l)) out.push(...l.split(/[□☐☑▢◻]/).map((x) => x.replace(/^[\s/,·]+|[\s/,·]+$/g, '')).filter(Boolean)); else if (BOX.test(l)) out.push(...l.split(/[□☐☑▢◻]/).slice(1).map((x) => x.replace(/^[\s/,·]+|[\s/,·]+$/g, '')).filter(Boolean)); return out; };
const PHOTO = /^(?:증명)?사진$|사진\s*(?:첨부|부착|\(.*\))?$|이미지\s*(?:첨부|삽입)?$/;
const NUMS = /(?:매출|수출|자본금|자산|부채|투자|유치|금액|예산|사업비|부담금|지원금|종업원|종사자|임직원|직원|근로자|고용|인원|인력|횟수|건수|개수|수량|면적|생산량|목표액|비율|가격|단가)(?:액|실적|수|규모|총액|현황|금액)?$/, NOUN = /(?:사이트|품목|기간|일자|여부|번호|분야|유형|구분|URL|채널|경로|계정|프로그램)$/i;
const PLAN = /목표|계획|예정|향후|기대|전망|포부|후속|n\s?\+\s?\d/i, DONE = /실적|경험|경력|보유|확정|최근\s?\d|전년|직전|n\s?-\s?\d|현황|이력/i;
const DROP = /(?:제출\s?시|제출\s?전|작성\s?(?:후|완료))[^.]{0,24}(?:페이지|쪽|장|예시|본\s?면)[^.]{0,10}(?:삭제|제외|제거)|(?:페이지|쪽|예시)[^.]{0,10}(?:삭제|제외|제거)\s?(?:후|하고|하여)\s?제출/;
const EGPART = /(?:예시|예문|견본|샘플|작성\s?례)\s*[)）\]】>＞]?\s*$/, REF = /^[<＜[(（【]?\s*(?:참\s?고(?:\s?(?:자료|사항))?|별첨\s?자료)\s*\d*\s*[>＞\])）】]?$/;
const PLEDGE = /(?:신청합니다|신청하오니|제출합니다|제출하며|확인합니다|확인하며|서약합니다|약속합니다|동의합니다|이의(?:가|를)?\s?(?:없|제기하지)|사실과\s?(?:다름|다르))/;
// 공고문·안내서에만 나오는 제목. 여러 개 나오고 신청서 제목이 없으면 신청서가 아니다
const NEWS = /^[^가-힣A-Za-z]*(?:[가-하]\.\s*|제\s?\d+\s?[장조]\s*)?(?:사업|모집|지원|참여|참가|신청|접수|선정|추진|운영|진행|평가|심사|교육|활동)?\s?(?:개요|대상|자격|내용|규모|조건|혜택|방법|기간|절차|일정|분야|인원|직무|요강|프로세스|목적|제한|내역|금액|문의(?:처)?|유의\s?사항|제출\s?서류)(?=\s*(?:$|[:：*(（]))/, NEWS_T = /매뉴얼|메뉴얼|안내서|가이드북|(?:모집|시행|선정|지원)\s?(?:계획\s?)?(?:공고|안내|요강)|공고문|제\s*안\s*요\s*청\s*서|과\s*업\s*(?:지\s*시|내\s*용)\s*서|설명\s?자료|리플릿|FAQ|Q\s?&\s?A/i;

// 줄 앞 번호의 깊이. 번호가 아니면 null
function level(s) {
  const f = (re, lv) => { const m = s.match(re); return m ? { lv, body: s.slice(m[0].length).trim() } : null; };
  return f(/^(?:제\s?\d+\s?[장부편]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]{1,4}(?=\s?\.))\s*[.)]?\s*/, 1) ?? f(/^\d{1,2}\s?-\s?\d{1,2}(?:\s?-\s?\d{1,2})?\s*[.)]?\s+(?=\D)|^\d{1,2}\.\d{1,2}(?:\.\d{1,2})?\.?\s+(?=\D)/, 3) ?? f(/^\d{1,2}\s?\.\s*(?=[^\d.])/, 2) ?? (((s.match(/[□■]/g) ?? []).length === 1 && s.length < 80) ? f(/^[□■]\s*/, 2.5) : null)
    ?? f(/^[가나다라마바사아자차카타파하]\s?\.\s*/, 3.5) ?? f(/^\d{1,2}\)\s*/, 4) ?? f(/^[가나다라마바사아자차카타파하]\)\s*/, 4.5) ?? f(/^[(（]\d{1,2}[)）]\s*/, 5) ?? f(/^[①-⑳]\s*/, 6);
}
const TAIL = /\s*[(（[<][^()（）\[\]<>]*(?:\d[\d,]*\s*(?:천|만)?\s*(?:자|바이트|byte|페이지|쪽|매|장)|필수|선택|해당|공백|자유\s?(?:형식|양식)|생략|(?:조정|변경|수정)\s?불가)[^()（）\[\]<>]*[)）\]>]/gi;
export const titleOf = (q) => { const s = plain(String(q)), t = plain((level(s)?.body ?? s).replace(TAIL, ' ')).replace(/^[*○●◦▪▶◇◆·•\-]\s*/, '').replace(/\s*[*:：]\s*$/, ''); if (/^(?:[가-힣] ){1,3}[가-힣]$/.test(t)) return sq(t); return (t || s).length > 80 ? `${(t || s).slice(0, 79)}…` : t || s; };

const PH = (s) => s.length < 25 && !/\d\s*(?:원|명|건|점|%)/.test(s) && /(?:기준|금액|확정|예정|내용|첨부|작성|기재|입력)$/.test(plain(s)); // 칸에 옅게 적어 둔 말
const HINT = (s) => s.length > 5 && (ASK.test(plain(s)) || EG.test(s) || GUIDE.test(s) || /(?:등|작성|기재|기술|서술|입력|URL|계정)\s*(?:[(（][^)）]*[)）])?[.\s]*$/i.test(plain(s)));
const EMPTY = (s) => valueless(s) || MARKS(s) || UNITY(s) || ZERO(s) || BLANK(s.replace(/[(（[][^)）\]]*[)）\]]/g, ''));
const SOFT = (s) => EMPTY(s) || isPick(s) || !!pairsIn(s) || GUIDE.test(s) || EG.test(s);
const unitOf = (s) => { const m = String(s ?? '').match(/(?:천|백만|만|천만|억)\s?원|천\s?불|[$＄](?:\s?\(달러\))?|만?\s?불|달러|㎡|%|원(?![가-힣])|(?<![가-힣])(?:명|건|개사|개|회|종|톤|kg)(?![가-힣])/g); return m ? [...new Set(m.map((x) => x.replace(/\s/g, '').replace(/^[$＄].*/, '달러($)')))].join(', ') : ''; };
const nameIn = (s) => plain(String(s).replace(/[(（[\])）:：0,.%$＄_]/g, ' ').replace(/(?:^|\s)(?:천|백만|만|억)?(?:원|명|건|개|불|회)(?=\s|$)/g, ' '));
const joined = (s) => { const ls = String(s).split('\n').map((l) => { const t = plain(l); return /^(?:\S )+\S$/.test(t) ? sq(t) : t; }).filter(Boolean); return ls.join(ls.length > 1 && ls.every((l) => l.length <= 5) ? '' : ' '); }; // '담 당 자⏎정 보'처럼 벌려 쓴 이름
const bare = (s) => plain(s).replace(/^[[(（]\s*|\s*[\])）]$/g, (m, at, all) => (/^[[(（][^\])）]*[\])）]$/.test(all) ? '' : m)).replace(/^[⌎└ㄴ┗]\s*/, '');

export function extract(blocks, { asked = false } = {}) { // asked: 사용자가 질문만 골라 붙여넣은 글(공고문인지 따지지 않는다)
  const out = []; let n = 0;
  const strip = (s) => plain(s).replace(/\s*[(（](?:작성|표준|지정)?\s?(?:양식|서식)[)）]\s*$/, '').replace(SEC, '').replace(/^\[[^\]]{2,40}\]\s*(?=\S{2}.{4})/, '').replace(/^[[【「『<＜]\s*|\s*[\]】」』>＞]$/g, (m, at, all) => (/^[[【「『<＜][^\]】」』>＞]*[\]】」』>＞]$/.test(all) ? '' : m)).trim();
  const isTitle = (s, max = 50) => { s = plain(s); return s.length < max && !/[.?]$|공고$|붙임참조/.test(s) && (TITLE.test(strip(s)) || (SEC.test(s) && s.replace(SEC, '').trim().length < 30 && !/부\.?$|참[조고]/.test(s))) && !/\d\s?부\b|각?\s?\d부|제출$/.test(s) && !/^\s*(?:[-·•○※*①-⑳]|\d{1,2}[.)])/.test(s); };
  // 덩어리의 첫머리에 적힌 서식 이름. 제목만 든 표(예: 신청서 | | ○○ 지원 신청서)도 제목으로 본다
  const headOf = (b) => {
    if (b.k === 'p') return isTitle(b.text) ? strip(b.text) || b.text : '';
    const full = b.rows.flat().filter((c) => c.t); if (!full.length) return '';
    if (b.rows.length === 1 && full.every((c) => isTitle(c.t.replace(/\n/g, ' '), 90))) return strip(full.reduce((a, c) => (c.t.length > a.t.length ? c : a)).t);
    const c = full[0], ls = c.t.split('\n').map((x) => x.trim()).filter(Boolean);
    if (c.r > 2 || !(full.length === 1 || c.cs >= b.cols * 0.6)) return ''; // 옆에 '접수번호' 칸이 붙어 있는 제목도 있다
    return ls.length < 4 && isTitle(ls.join(' '), 90) ? strip(ls.join(' ')) : isTitle(ls[0], 90) ? strip(ls[0]) : '';
  };
  const textOf = (b) => (b.k === 'p' ? b.text : b.rows.flat().map((c) => c.t).filter(Boolean).join('\n'));
  const finder = (b) => { const all = b.rows.flat(); return (r, c) => all.find((x) => r >= x.r && r < x.r + x.rs && c >= x.c && c < x.c + x.cs); };
  const known = (s) => { const l = LABEL(bare(joined(s))); return INFO.test(l) || PROFILE.some(([re]) => re.test(l)); };
  const fills = (b, sure = false) => { if (b.k !== 't') return 0; const at = finder(b); return b.rows.flat().filter((x) => { const s = plain(x.t); if (!s || s.length > 40 || SOFT(x.t) || !/[가-힣A-Za-z]{2}/.test(s) || /[⇨→▶]|^\d+$/.test(s)) return false; const r = at(x.r, x.c + x.cs); return r ? r.t ? EMPTY(r.t) || isPick(r.t) : known(x.t) || (!sure && WRITE.test(LABEL(s))) : false; }).filter((x) => !sure || known(x.t)).length; };

  // ── ① 신청서가 있는 문서인지. 공고문 뒤에 신청서가 붙어 있으면 신청서가 시작되는 곳(gate)부터 본다
  const heads = blocks.map((b) => headOf(b)), lines = blocks.map((b) => textOf(b).split('\n')), FORM = /(?:신청|계획|지원|소개|제안|기술|조사|이력|추천)[서표]/;
  const newsAt = (i, j) => { let n0 = 0; for (let k = i; k < j; k++) for (const l of lines[k]) if (l.length < 60 && NEWS.test(plain(l)) && !readRules(l).limit) n0++; return n0; };
  const zoneEnd = (i) => { let j = i + 1; while (j < blocks.length && !(heads[j] && blocks[j].k)) j++; return j; };
  const fillAt = (i, j) => blocks.slice(i, j).reduce((a, b) => a + fills(b), 0), asks = (i, j) => lines.slice(i, j).flat().filter((l) => level(plain(l)) && (ASK.test(plain(l)) || WRITE.test(plain(l)) || readRules(l).limit)).length;
  let gate = 0, unsure = false;
  if (!asked) {
    const okForm = (i) => { let j = zoneEnd(i); if (j === i + 1 && heads[j]) j = zoneEnd(j); return fillAt(i, j) >= 2 || (asks(i, j) >= 2 && newsAt(i, j) < 3); }, early = lines.slice(0, 3).flat().some((l) => l.length < 80 && NEWS_T.test(l));
    const first = heads.findIndex((h, i) => h && FORM.test(h) && okForm(i));
    if (first >= 0) { const before = newsAt(0, first); if (before >= 2 || (early && first > 0) || first > 25) gate = first; else gate = 0; if (gate && blocks[gate - 1].k === 'p' && SEC.test(blocks[gate - 1].text)) gate--;
      if (gate) { const i = blocks.findIndex((b, k) => k < gate && fills(b, true) >= 4); if (i >= 0) gate = heads.slice(Math.max(0, i - 3), i).some(Boolean) ? Math.max(0, i - 3) + heads.slice(Math.max(0, i - 3), i).findIndex(Boolean) : i; if (i >= 0 && gate < 4 && !newsAt(0, gate)) gate = 0; } // 이름 붙은 신청서보다 앞에 빈칸 많은 서식(이력서 등)이 있으면 거기서부터 본다
    } else if (early || newsAt(0, blocks.length) >= 3) { const i = blocks.findIndex((b) => fills(b, true) >= 4); gate = i < 0 ? Infinity : i; } else if (blocks.length > 60 && !heads.some((h, i) => h && i < 5) && fillAt(0, blocks.length) < 3 && !asks(0, blocks.length)) gate = Infinity;
    // 짧은 포스터·안내문처럼 서식 이름도, 빈칸도, 물음도, 분량 제한도 없으면 미리 고르지 않고 사용자에게 맡긴다
    unsure = !heads.some((h) => h && FORM.test(h)) && !fillAt(0, blocks.length) && !lines.flat().some((l) => ASK.test(plain(l)) || readRules(l).limit || EMPTY(l.trim()));
  }

  const S = { part: '', group: '', stack: [], cur: null, mode: null, modeLv: 0, box: null, rule: null, notice: false };
  const NO = '신청서가 아닌 부분(공고 안내)';
  const put = (k, q, b, i, x = {}) => {
    const r = readRules(q), item = TO_ITEM.includes(k), e = { id: `e${++n}`, k, on: item, title: titleOf(q), q: plain(q).slice(0, 1000), guide: '', need: r.need, cond: r.cond, limit: item ? r.limit : null, by: r.by, min: item ? r.min : null, pages: r.pages, group: S.group || S.part || '', page: b.page ?? null, at: i + 1, src: plain(q).slice(0, 600), warn: [...r.notes], lab: LABEL(q), ...x };
    if (k !== 'write' && k !== 'table') e.warn = e.warn.filter((w) => !/형식이 자유/.test(w));
    if (item && S.rule && !e.pages && !e.limit) { e.pages = { ...S.rule }; e.warn = [...new Set([...e.warn, PAGE_NOTE])]; }
    if (S.notice) e.group = k === 'docs' || k === 'crit' ? e.group : NO;
    out.push(e); return e;
  };
  const more = (e, t) => { // 안내 문장을 항목에 붙인다. 안내에 적힌 분량·필수도 읽는다
    t = plain(t); if (!t || e.guide.split('\n').includes(t)) return; e.guide = (e.guide ? `${e.guide}\n${t}` : t).slice(0, 1000); e.src = `${e.src}\n${t}`.slice(0, 600);
    const r = readRules(t, false); if (!e.limit && r.limit) { e.limit = r.limit; e.by = r.by; } e.min ??= r.min; if (e.by == null) e.by = r.by; if (r.pages && (!e.pages || e.pages.all)) e.pages = r.pages; e.need ??= r.need; e.cond ??= r.cond; e.warn = [...new Set([...e.warn, ...r.notes])];
    if (/(?:있을|없는|없을|해당되는|보유)\s?(?:시|경우|때)[^.]{0,14}(?:기재|작성|미작성|공란|생략)|보유\s?시/.test(t) && e.need == null) { e.need = false; e.cond ??= t.replace(/^[※*\s]+/, '').slice(0, 80); }
  };
  const info = (q, b, i, x = {}) => {
    const l = LABEL(bare(q)), hit = PROFILE.find(([re]) => re.test(l)), secret = SECRET.test(l), e = put(x.k ?? 'info', q, b, i, x);
    if (secret) { e.secret = true; e.on = false; e.warn.push('민감한 정보라 고르지 않은 채로 둡니다. 이 앱에 적지 말고 실제 제출할 때만 적는 것을 권합니다.'); } else if (hit) { e.pk = hit[1]; if (hit[2]) e.near = hit[2]; }
    return e;
  };
  const kindOf = (t, v = '') => {
    const s = plain(t), l = LABEL(bare(t)); if (OFFICE.test(s)) return 'office'; if (SIGN.test(s) && s.length < 80) return 'sign'; if (SECRET.test(l)) return 'info';
    const r = readRules(s); if (r.limit || r.min || r.pages) return 'write';
    const dated = /년\s*월\s*일|0{2,4}\s*\.|^\s*년\s*$/.test(v) || /일자?$|기간$|연도$|년도$|번호|코드|분류/.test(l); if (!dated && !NOUN.test(l) && (NUMS.test(l) || (v && UNITY(v)))) return 'num';
    if (PROFILE.some(([re]) => re.test(l))) return 'info'; if (ASK.test(s) && s.length > 12) return 'write'; if (WRITE.test(l) && !NOUN.test(l) && !/^(?:사업|과제|아이템|제품|팀)명|기간$|번호|분야$|유형$|구분$|여부$/.test(l)) return 'write'; return 'info';
  };
  const setMode = (m, lv, b, i, t) => { S.mode = m; S.modeLv = lv; S.cur = null; S.box = m === 'consent' ? put('consent', t, b, i) : null; };
  // ── ② 서식이 바뀌는 곳: 이름과 그 안의 글로 성격을 정한다
  function part(name, b, i) {
    const j = zoneEnd(i), txt = lines.slice(i, j).flat().join('\n');
    S.part = name; S.group = ''; S.stack = []; S.cur = null; S.mode = null; S.rule = null; S.notice = i < gate;
    if (EGPART.test(name) || lines.slice(i, Math.min(j, i + 4)).flat().some((l) => l.length < 60 && DROP.test(l))) setMode('eg', 0, b, i, name);
    else if ((AGREE.test(name) && fillAt(i, j) < 6) || (/(?:확인서|각서|협정서)/.test(name) && PLEDGE.test(txt) && fillAt(i, j) < 4)) setMode('consent', 0, b, i, name);
    else if (/점검표|체크리스트/.test(name) && /서류|제출|증빙/.test(name + txt)) setMode('docs', 0, b, i, name);
  }
  const demote = () => { // 바로 앞의 번호 붙은 줄이 질문이 아니라 큰 제목이었을 때
    const e = S.cur; if (!e || e.k !== 'write' || e.limit || e.min || e.asked || !out.includes(e)) return; out.splice(out.indexOf(e), 1); for (const x of out) if (x.of === e.id) x.of = null;
    S.group = e.title; if (e.pages) S.rule = { ...e.pages, all: true, text: `'${e.title}' 전체 ${e.pages.text}` }; S.max = e.q.match(/(\d{1,2})\s*(종|개사|개|건|명|편|팀)\s*(?:이내|이하|까지|한도)/) ?? null; const up = S.stack.find((x) => x.e === e); if (up) up.e = null; S.cur = null;
  };

  function line(t, b, i, inBox = false) {
    t = plain(t);
    if (!t || BLANK(t) || /[·.…]{6,}/.test(t) || /^\d{2,4}\s*\.?\s*(?:년)?[\s.]*(?:월)?[\s.]*(?:일)?[\s.]*$/.test(t) || /^(?:20)?\d{0,2}\s*년\s*\d{0,2}\s*월\s*\d{0,2}\s*일/.test(t) || (/(?:귀하|귀중)$/.test(t) && t.length < 40)) return;
    if (!inBox && isTitle(t)) { part(strip(t) || t, b, i); return; }
    if (i >= gate) S.notice = false;
    if (S.mode === 'eg') { put('eg', t, b, i, { group: S.part, src: t }); return; }
    if (REF.test(t)) { setMode('ref', 0, b, i, t); return; }
    if (S.mode === 'ref') { put('about', t, b, i, { group: '참고 자료' }); return; }
    const lv = level(t);
    if (S.mode && lv && lv.lv <= S.modeLv && !(S.mode === 'consent' && S.modeLv === 0)) S.mode = null;
    if (lv && lv.body.length < 60 && !S.mode) {
      if (DOCS.test(lv.body) && !/작성|기재/.test(lv.body)) { setMode('docs', lv.lv, b, i, t); return; }
      if (CRIT.test(lv.body) && !ASK.test(lv.body)) { setMode('crit', lv.lv, b, i, t); return; }
      if (/개인\s?정보|신용\s?정보/.test(lv.body) && AGREE.test(lv.body)) { setMode('consent', lv.lv, b, i, t); return; }
    } else if (!S.mode && !lv && t.length < 40) {
      if (/^[[【<＜○●◦※*\s]*(?:제출|구비|증빙|첨부)\s?서류[^가-힣]*$/.test(t)) { setMode('docs', 2, b, i, t); return; }
      if (/^[[【<＜○●◦※*\s]*(?:[가-힣A-Za-z]+\s){0,4}(?:평가|심사)\s?(?:기준|항목|표|지표)[^가-힣]*$/.test(t)) { S.part = t; setMode('crit', 0, b, i, t); return; }
      if (/개인\s?정보.*동의/.test(t)) { setMode('consent', 0, b, i, t); return; }
    }
    if (S.mode !== 'consent' && /동의(?:하십니까|합니까)|개인\s?정보[^.]{0,30}동의>/.test(t)) { put('consent', t.slice(0, 80), b, i, { src: t.slice(0, 600) }); return; }
    if (OFFICE.test(t) && t.length < 80) { put('office', t, b, i); return; }
    if (SIGN.test(t) && t.length < 60 && !/제출|스캔|첨부/.test(t)) { put('sign', t, b, i); return; }
    if (S.mode === 'consent') { S.box.src = `${S.box.src}\n${t}`.slice(0, 600); return; }
    const inDocs = t.match(/^(?:붙임|첨부|제출|구비)\s?서류\s*[)）:：]\s*(.+)$/); if (inDocs) { for (const x of inDocs[1].split(/\s*,\s*(?![^(（]*[)）])/)) put('docs', x, b, i, { group: '제출서류' }); return; }
    if (S.mode === 'docs' || S.mode === 'crit') {
      if (GUIDE.test(t)) { put('guide', t, b, i, { group: S.mode === 'docs' ? '제출서류' : '평가 기준' }); return; }
      put(S.mode, t, b, i, { group: S.mode === 'docs' ? '제출서류' : '평가 기준', title: (lv?.body ?? t).replace(/^[-·•○●◦▪]\s*/, '').slice(0, 200), ...(S.mode === 'crit' ? { score: t.match(/(\d{1,3})\s*점/)?.[1] ?? null } : {}) }); return;
    }
    if (S.notice) { put('about', t, b, i); return; }
    if (t.length > 40 && PLEDGE.test(t) && !ASK.test(t)) { put('consent', t.slice(0, 80), b, i, { src: t.slice(0, 600) }); return; }
    if (EG.test(t)) { put('eg', t, b, i, { of: S.cur?.id ?? null }); S.eg = true; return; }
    const rule = readRules(t), sized = !!(rule.limit || rule.min || rule.pages);
    if (GUIDE.test(t)) { if (S.cur) more(S.cur, t); put('guide', t, b, i, { of: S.cur?.id ?? null }); return; }
    if (lv && (lv.lv < 5 || sized || (lv.lv === 5 && t.length < 40) || (lv.lv === 6 && (t.length > 10 && ASK.test(t) && !S.cur)))) { // 번호 붙은 제목이나 질문
      if (!sized && t.length > 25 && /(?:습니다|합니다|됩니다|입니다|함|음|됨)\s*\.?$/.test(t)) { put('etc', t, b, i); return; } // 알리는 문장
      S.eg = false; S.rule = null; S.max = null;
      while (S.stack.length && S.stack.at(-1).lv >= lv.lv) S.stack.pop();
      const up = S.stack.at(-1);
      if (up?.e && !up.e.limit && !up.e.min && !up.e.pages && out.includes(up.e) && !(up.e.guide && ASK.test(up.e.guide) && lv.lv > 3.5 && !sized)) { out.splice(out.indexOf(up.e), 1); for (const x of out) if (x.of === up.e.id) x.of = null; up.e = null; } // 아래에 더 작은 항목이 있으면 큰 제목
      else if (up?.e && !sized && lv.lv > 3.5) { more(up.e, t); return; }
      S.group = S.stack.filter((x) => !x.e).map((x) => x.t).at(-1) ?? S.part;
      const many = [...t.matchAll(/([가-힣A-Za-z\s·()]{2,20})\s*[:：]/g)], k1 = many.length === 1 && BLANK(t.split(/[:：]/)[1] ?? '') ? kindOf(many[0][1]) : '';
      const e = k1 === 'info' || k1 === 'num' ? info(t.split(/[:：]/)[0], b, i, { k: k1 }) : put('write', t, b, i);
      S.stack.push({ lv: lv.lv, t: titleOf(t), e }); S.cur = e; return;
    }
    const lab = [...t.matchAll(/([가-힣A-Za-z][가-힣A-Za-z\s·()\/-]{1,24}?)\s*[:：]\s*([^:：]*?)(?=\s{0,3}[가-힣A-Za-z][가-힣A-Za-z\s·()\/-]{1,24}?\s*[:：]|$)/g)];
    if (lab.length && lab.every((m) => BLANK(m[2])) && !ASK.test(t)) { for (const m of lab) { const k = kindOf(m[1], m[2]); if (k === 'info' || k === 'num') info(m[1], b, i, { k, ...(k === 'num' && unitOf(m[2]) ? { unit: unitOf(m[2]) } : {}) }); else S.cur = put(k, m[1], b, i); } return; }
    if (sized || (ASK.test(t) && t.length > 8 && !/^[-·•○●◦▪–]/.test(t))) {
      if (S.cur && S.cur.k !== 'info' && !(sized && (S.cur.limit || S.cur.pages || S.cur.min)) && !(S.cur.asked && ASK.test(t) && !/^[(（]/.test(t))) { more(S.cur, t); S.cur.asked = true; return; }
      S.eg = false; S.cur = put('write', t, b, i); S.cur.asked = true; return;
    }
    if (S.cur && S.eg && !/^[○●▪□■]/.test(t)) { const e = out.findLast((x) => x.k === 'eg'); e.src = `${e.src}\n${t}`.slice(0, 600); return; }
    if (S.cur && S.cur.k !== 'info' && (inBox || /^[-·•○●◦▪–*①-⑳(（]/.test(t))) { more(S.cur, t); return; }
    if (!/^[-·•○●◦▪–]/.test(t) && t.length < 30 && /동기|자기소개|계획$|개요$|효과$|배경$|경험$|역량$|목표$|포부$|필요성$/.test(t)) { S.cur = put('write', t, b, i); return; }
    if (!lv && t.length < 25 && !/[.,]$/.test(t) && /정보|사항|현황|내용|부문|영역/.test(t)) { S.group = titleOf(t); S.cur = null; return; }
    put('etc', t, b, i);
  }

  // ── ③ 표. 칸의 자리로 머리줄·줄 이름·빈칸을 알아본다
  // 네모난 구역(r0~r1 줄, c0~c1 칸)이 '머리줄 + 빈 줄'이면 { head, labels, more, units, hints }
  function gridOf(b, r0, r1, c0, c1) {
    const at = finder(b), row = (r) => b.rows.slice(0, r + 1).flat().filter((x) => x.r <= r && x.r + x.rs > r && x.c >= c0 && x.c < c1).sort((p, q) => p.c - q.c), top = row(r0);
    if (r1 - r0 < 1 || !top.length || top.some((x) => x.r !== r0)) return null;
    const soft = (x) => SOFT(x.t) || PH(x.t) || HINT(x.t), word = (x) => (x.t && !SOFT(x.t) && x.t.length < 40 && !ASK.test(plain(x.t))) || (/^[년월일주]$/.test(x.t.trim()) && top.length > 1);
    let H = 0;
    if (top.every(word)) {
      H = Math.min(...top.map((x) => x.rs)); const deep = Math.max(...top.map((x) => x.rs)); if (deep > H && deep <= r1 - r0) H = deep; else if (top.some((x) => x.cs > 1) && r0 + H < r1) { const nx = row(r0 + H); if (nx.length > top.length && nx.every((x) => word(x) && !PH(x.t)) && r0 + H + 1 <= r1) H++; }
      if (r0 + H > r1) return null; for (let r = r0 + 1; r < r0 + H; r++) if (!row(r).every(word)) return null;
    }
    const body = []; for (let r = r0 + H; r <= r1; r++) { const xs = row(r); if (xs.some((x) => x.r === r)) body.push(xs); }
    if (!body.length || body[0][0].r < r0 + H) return null;
    const lab0 = (x) => x.t && !SOFT(x.t) && x.t.length < 60, named = body.length && body[0].length > 1 && lab0(body[0][0]) && body.every((xs) => lab0(xs[0]) || (H && !xs[0].t)), vals = body.map((xs) => (named ? xs.slice(1) : xs)), all = vals.flat();
    if (!all.length || all.filter(soft).length < all.length * 0.8 || (!H && (!named || vals.some((v) => v.length < 2)))) return null;
    const base = vals.reduce((p, q) => (q.length > p.length ? q : p)), headAt = (x) => { const ts = []; for (let r = r0; r < r0 + H; r++) { const y = at(r, x.c); if (y?.t && y.c >= c0 && ts.at(-1) !== plain(y.t)) ts.push(plain(y.t)); } return ts.join(' > '); };
    const same = (x) => { const ts = vals.map((v) => v.find((y) => y.c === x.c)?.t).filter(Boolean); return ts.find((t) => LVL.test(t.trim())) ? `수준(${ts.find((t) => LVL.test(t.trim())).replace(/\s/g, '')})` : ts.length && ts.every((t) => t === ts[0]) && ts[0].length < 20 && !EMPTY(ts[0]) ? plain(ts[0]) : ''; };
    const head = base.map((x) => { const h0 = headAt(x) || (isPick(x.t) && optsOf(x.t).length > 1 ? optsOf(x.t).join('/') : same(x)), u = UNITY(x.t) ? unitOf(x.t) : ''; return (u && !h0.includes(u) ? `${h0}${h0 ? ' ' : ''}(${u})` : h0) || '적는 칸'; });
    for (const [k, x] of base.entries()) if (head.indexOf(head[k]) < k || head.some((h, m) => m < k && h.startsWith(`${head[k]} (`))) head[k] = PH(x.t) ? `${head[k]} – ${plain(x.t)}` : `${head[k]} ${k + 1}`;
    if (!H && head.every((h) => h.startsWith('적는 칸'))) return null;
    const hints = []; for (const [k, v] of vals.entries()) for (const x of v) if (x.t && !EMPTY(x.t) && (HINT(x.t) || PH(x.t)) && same(x) !== plain(x.t)) hints.push([named ? bare(body[k][0].t) : '', headAt(x), plain(x.t)]); else if (/[1-9]/.test(x.t) && !SOFT(x.t)) hints.push(['양식에 미리 적힌 값', headAt(x), plain(x.t)]);
    return { H, named, head: named ? [H ? headAt(body[0][0]) || '구분' : '항목', ...head] : head, labels: named ? body.filter((xs) => xs[0].t).map((xs, k) => { const t = bare(xs[0].t), m = body.slice(0, k).filter((y) => bare(y[0].t) === t).length; return m ? `${t} (${m + 1})` : t; }) : [], more: named ? body.filter((xs) => !xs[0].t).length : body.length, units: unitOf(`${[...Array(H).keys()].flatMap((r) => row(r0 + r).map((x) => x.t)).join(' ')} ${all.map((x) => (UNITY(x.t) ? x.t : '')).join(' ')}`), hints, cells: body.flat(), vals };
  }
  const asOf = (s) => { const p = PLAN.test(s), d = DONE.test(s); return p && d ? '둘 다' : p ? '계획' : d ? '실적' : ''; };
  function putGrid(title, g, b, i, warn = [], prev = null, before = '') {
    const eg = g.hints.filter(([, , t]) => EG.test(t)), tb = { head: g.head.slice(0, 30), rows: g.labels.slice(0, 60), more: g.more }, ctx = [title, ...g.head, ...g.labels].join(' ');
    const e = prev ?? put('table', title, b, i); e.k = 'table'; e.on = true; e.tb = tb; if (g.units) e.unit = g.units; const as = asOf(ctx); if (as) e.as = as;
    e.src = `${prev ? prev.src : before || title}\n${g.head.join(' | ')}${g.labels.length ? `\n${g.labels.join('\n')}` : ''}`.slice(0, 600);
    for (const [r, h0, t] of g.hints) if (!EG.test(t)) more(e, [r, h0].filter(Boolean).length ? `${[r, h0].filter(Boolean).join(' · ')}: ${t}` : t);
    if (eg.length) put('eg', eg.map((x) => x[2]).join('\n'), b, i, { of: e.id, src: eg.map((x) => x[2]).join('\n') });
    e.warn = [...new Set([...e.warn, ...warn, '숫자·금액·인원·날짜는 저절로 채우지 않습니다.'])]; return e;
  }
  const photo = (t, b, i) => put('docs', t, b, i, { group: '사진·첨부', src: `${plain(t)} (사진 붙이는 칸)`, warn: ['사진은 이 앱에 넣을 수 없습니다. 공식 양식에 직접 붙여 주세요.'] });

  function table(b, i) {
    const all = b.rows.flat(), full = all.filter((c) => c.t), R = b.rows.length, warn = b.rough && !full.some((c) => c.sub) ? [`복잡한 표(${b.rough}) · 원문 확인 필요`] : [];
    if (!full.length) return;
    const at = finder(b), flat = b.rows.map((r) => r.map((c) => c.t.replace(/\n/g, ' ')).filter(Boolean).join(' | ')).filter(Boolean).join('\n').slice(0, 600);
    let r0 = 0; const name = heads[i];
    if (name && !(S.mode === 'eg' && !SEC.test(name) && EGPART.test(name) === false && b.rows.length > 1 && full.length > 1 && !FORM.test(name) && !AGREE.test(name))) {
      part(name, b, i); const c = full[0], ls = c.t.split('\n').filter((x) => x.trim()), rest = R === 1 && b.rows[0].length > 1 ? [] : isTitle(ls.join(' '), 90) ? [] : ls.slice(1);
      for (const l of rest) line(l, b, i, true); for (const x of b.rows[c.r]) if (x !== c && x.t && OFFICE.test(plain(x.t))) put('office', x.t, b, i); if (full.length === 1 || R === 1) return; r0 = c.r + 1;
    }
    if (i >= gate) S.notice = false;
    if (S.mode === 'consent') { S.box.src = `${S.box.src}\n${flat}`.slice(0, 600); for (const l of textOf(b).split('\n')) if (SIGN.test(l) && l.length < 60) { put('sign', l, b, i); break; } return; }
    if (S.mode === 'ref') { for (const l of flat.split('\n')) put('about', l, b, i, { group: '참고 자료' }); return; }
    if (S.mode === 'eg') { egTable(b, i, r0); return; }
    if (!name && (all.length === 1 || (full.length === 1 && all.length <= 2 && (full[0].cs >= b.cols || full[0].c > 0)))) { for (const l of full[0].t.split('\n')) line(l, b, i, true); return; }
    const hr = b.rows[r0] ?? [], tops = b.rows.slice(r0, r0 + 2).flat().map((c) => sq(c.t));
    if (tops.some((t) => /^배점|배점\)?$/.test(t)) || tops.filter((t) => /^(?:평가|심사)(?:항목|기준|내용|지표|요소)/.test(t)).length || (S.mode === 'crit' && hr.length > 1)) { critTable(b, i, r0, warn); return; }
    if (b.rows[r0]?.filter((c) => c.t).length > 1 && R - r0 > 1 && (hr.some((c) => /(?:제출|구비|증빙|첨부)\s?(?:서류|자료)|^서류\s?명/.test(plain(c.t))) || (S.mode === 'docs' && hr.some((c) => /서류|자료|목록/.test(c.t)))) && !hr.some((c) => !c.t || EMPTY(c.t))) { docTable(b, i, r0); return; }
    if (S.notice) { for (const l of flat.split('\n')) put('about', l, b, i); return; }
    if (S.mode) { for (const c of full) for (const l of c.t.split('\n')) line(l, b, i, true); return; }
    if (fills(b) < 3 && /동의\s?하지\s?않|미동의|동의함/.test(flat) && /개인\s?정보|수집|제공/.test(flat)) { put('consent', '개인정보 수집·이용 동의', b, i, { src: flat }); return; }

    // 표 전체가 '머리줄 + 빈 줄'
    let h = r0; while (h < R - 1 && b.rows[h].length === 1 && b.rows[h][0].cs >= b.cols && b.rows[h][0].t) h++;
    const kv2 = b.cols === 2 && /^(?:구분|항목|질문|문항)/.test(sq(at(h, 0)?.t)) && /내용|답변|작성|기재/.test(at(h, 1)?.t ?? '');
    const g = kv2 || b.rows[h].some((c) => OFFICE.test(plain(c.t))) ? null : gridOf(b, h, R - 1, 0, b.cols);
    if (g && g.H && (g.vals[0].length > 1 || g.named) && !(g.head.length === 2 && g.labels.length === 1)) {
      const over = blocks[i - 1]?.k === 'p' && r0 === 0 ? plain(blocks[i - 1].text) : '', own = plain(b.rows.slice(r0, h).flat().map((c) => c.t).join(' ')), short = !own && /^[가-힣][가-힣A-Za-z·/ ]{0,18}$/.test(over) && !ASK.test(over) && !/[다요음함]$/.test(over) && S.cur?.k !== 'write' ? over : '', cap = own || short, prev = !cap && S.cur?.k === 'write' && out.slice(out.indexOf(S.cur) + 1).every((x) => x.k === 'guide') && !S.cur.limit && !S.cur.asked ? S.cur : null;
      if (oneRow(g, b, i, cap || S.group)) return;
      const e = putGrid((short && !S.group.includes(short) ? short : own) || (S.group || S.part ? `${S.group || S.part} 표` : `${g.head.slice(0, 3).join('·')} 표`), g, b, i, [...warn, ...(b.merged && !b.rough ? ['합쳐진 칸이 있는 표 · 원문 확인 필요'] : [])], prev, cap || flat); if (short && !S.group.includes(short)) e.group = short;
      if (prev) { S.group = prev.title; S.cur = null; } return void e;
    }
    // 큰 표 하나에 '묶음 이름 줄 + 머리줄 + 빈 줄 여러 개'가 되풀이되면(이력서 등) 그 부분만 떼어 표로 둔다
    const cutAt = (a, z) => ({ ...b, rows: b.rows.slice(a, z).map((row) => row.map((c) => ({ ...c, r: c.r - a }))) }), solo = (row) => row?.length === 1 && row[0].cs >= b.cols, empty = (row) => row.every((c) => !c.t || EMPTY(c.t)), parts = [];
    for (let k = r0; k + 3 < R; k++) {
      if (!solo(b.rows[k]) || !b.rows[k][0].t || b.rows[k][0].t.length > 60) continue;
      const hd = b.rows[k + 1], like = (row) => row && row.length === hd.length && row.every((c, j) => c.c === hd[j].c && c.rs === 1); if (hd.length < 2 || !hd.every((c) => c.t && c.t.length < 40 && c.rs === 1 && !SOFT(c.t))) continue;
      let z = k + 2; while (like(b.rows[z])) z++;
      if (z - k - 2 >= 2 && b.rows.slice(k + 2, z).filter(empty).length >= 2 || (z - k - 2 >= 2 && b.rows.slice(k + 2, z).some(empty) && hd.length >= 3)) { parts.push([k, z]); k = z - 1; }
    }
    if (!kv2 && parts.length) {
      let a = r0; const rest = (x, z) => { if (b.rows.slice(x, z).some((row) => row.some((c) => c.t))) { const y = cutAt(x, z); pairs(y, i, 0, -1, warn, finder(y)); } };
      for (const [x, z] of parts) { rest(a, x); const y = cutAt(x + 1, z), cap = plain(b.rows[x][0].t), g = { H: 1, head: y.rows[0].map((c) => plain(c.t)), vals: y.rows.slice(1), labels: [], more: z - x - 2, named: false, hints: [], units: '' }; const old = S.group; S.group = bare(cap).replace(/\s*\([^)]*\)?$/, '') || cap; S.cur = null; putGrid(cap, g, b, i, warn, null, y.rows.map((row) => row.map((c) => plain(c.t)).join(' | ')).join('\n')); S.group = old; a = z; }
      rest(a, R); return;
    }
    pairs(b, i, r0, kv2 ? h : -1, warn, at);
  }
  function oneRow(g, b, i, pre) { // 머리줄 아래 빈 줄이 하나뿐이고 이름·연락처 같은 칸이면 칸마다 한 항목
    if (g.named || g.more !== 1 || !(g.head.filter((x) => INFO.test(LABEL(x)) && !NUMS.test(LABEL(x))).length >= g.head.length * 0.6)) return false;
    for (const [k, h] of g.head.entries()) { const v = g.vals[0][k]?.t ?? '', nm = h.replace(/\s*\((?:원|명|건|개)\)$/, ''), kd = kindOf(nm, v), e = info(nm, b, i, { k: kd === 'num' ? 'num' : kd === 'write' ? 'write' : 'info' }); if (pre) e.title = `${bare(titleOf(pre))} – ${e.title}`; } return true;
  }
  function docTable(b, i, r0) {
    const at = finder(b), hd = b.rows[r0], col = (re) => hd.find((h) => re.test(plain(h.t))), nm = col(/(?:제출|구비|증빙|첨부)\s?(?:서류|자료)|서류\s?명|목록/) ?? col(/서류|자료/), kd = col(/구분|필수|비고/), seen = new Set();
    for (let r = r0 + 1; r < b.rows.length; r++) {
      const x = at(r, nm.c); if (!x?.t || seen.has(x)) continue; seen.add(x);
      const cs = b.rows.slice(x.r, x.r + x.rs).flat().filter((c) => c !== x && c.t && !/^\d+$/.test(c.t) && !BLANK(c.t) && c !== (kd && at(r, kd.c)) && c.c > x.c), k = plain(kd ? at(r, kd.c)?.t ?? '' : ''), own = plain([x, ...cs].map((c) => c.t).join(' '));
      put('docs', [x, ...cs].map((c) => plain(c.t)).join(' · '), b, i, { title: plain(x.t).slice(0, 200), need: /필수/.test(k) ? true : /선택|해당|가점/.test(k) ? false : /필수/.test(own) ? true : /해당\s?(?:자|시|기업|하는)|\(\s?선택/.test(own) ? false : null, cond: /해당|가점/.test(k) ? k.slice(0, 80) : null, group: '제출서류' });
    }
  }
  function critTable(b, i, r0, warn) { // 평가표: 배점과 기준은 남기고, 점수를 적는 칸은 기관이 쓰는 칸으로 본다
    const at = finder(b), rows = b.rows, hr = rows.findIndex((r, k) => k >= r0 && r.some((c) => /배\s?점|평가|심사|점수/.test(c.t))), from = hr < 0 ? r0 : hr + 1, hd = hr < 0 ? [] : rows[hr], mark = hd.filter((c) => /^(?:평가\s?)?점수$|평점|득점|채점|해당\s?기준|평가\s?(?:의견|결과)/.test(plain(c.t))), sc = hd.find((c) => !mark.includes(c) && /배\s?점/.test(c.t) && !/항목|기준|내용/.test(c.t));
    if (mark.length) put('office', `평가위원이 쓰는 칸: ${mark.map((c) => plain(c.t)).join(', ')}`, b, i);
    for (let r = from; r < rows.length; r++) {
      const own = rows[r].filter((c) => c.t && !mark.some((m) => c.c >= m.c && c.c < m.c + m.cs)); if (!own.length) continue;
      const line0 = []; for (let c = 0; c < b.cols; c++) { const x = at(r, c); if (x?.t && !line0.includes(x) && !mark.some((m) => c >= m.c && c < m.c + m.cs)) line0.push(x); }
      if (/^(?:합|총|소)?계/.test(sq(line0[0]?.t))) continue;
      const s = sc && at(r, sc.c), names = line0.filter((x) => x !== s), body = names.at(-1), cats = names.slice(0, -1), pts = [s?.t, ...cats.map((c) => c.t).reverse(), ...mark.map((m) => at(r, m.c)?.t).filter((t) => /^\s*\d{1,3}\s*점\s*$/.test(t ?? '')), ...(cats.length ? [] : [body?.t])].map((t) => String(t ?? '').match(/[(（]\s*(\d{1,3})\s*점?\s*[)）]|^\s*(\d{1,3})\s*점?\s*$/)).find(Boolean);
      const cat = cats.map((c) => plain(c.t)).join(' > '), dup = pts && cats.some((c) => c.t === pts.input && c.r < r); put('crit', [cat, plain(body?.t ?? '')].filter(Boolean).join(' – '), b, i, { title: (cat || plain(body?.t ?? '')).slice(0, 200), src: [cat, body?.t].filter(Boolean).join('\n').slice(0, 900), score: pts && !dup ? pts[1] ?? pts[2] : null, group: '평가 기준', warn });
    }
  }
  function egTable(b, i, r0) { // 작성 예시: 본문으로 쓰지 않는다. 다만 안내 문장은 같은 이름의 진짜 작성 칸에 붙인다
    const at = finder(b), done = new Set();
    for (const x of b.rows.slice(r0).flat()) {
      if (!x.t || done.has(x)) continue; const v = at(x.r, x.c + x.cs), l = LABEL(x.t);
      if (!v?.t || !l || l.length > 30) { if (x.c === 0 && x.cs >= b.cols) put('eg', x.t, b, i, { src: x.t.slice(0, 600), group: S.part }); continue; }
      const to = out.findLast((e) => TO_ITEM.includes(e.k) && e.lab === l); if (!to && !SOFT(v.t) && x.rs > 1) continue; done.add(v);
      let take = false; if (to) for (const s of v.t.split('\n')) { const t = s.trim(); if (/^[※☞]/.test(t)) take = true; else if (!/^[:：\-–·]/.test(t) || t.includes(' | ')) take = false; if (take && !/^\s*[(（]?예시/.test(t)) more(to, t.replace(/^[:：]\s*/, '')); else if (take === false && t.includes(' | ')) break; }
      put('eg', `${plain(x.t)}: ${plain(v.t)}`, b, i, { of: to?.id ?? null, group: S.part, src: `${plain(x.t)}\n${v.t}`.slice(0, 600) });
    }
  }

  // 이름칸 옆이나 아래의 적는 칸 → 칸마다 한 항목
  function pairs(b, i, r0, skip, warn, at) {
    const used = new Set(), pre = [], R = b.rows.length, n0 = n, right = (x) => at(x.r, x.c + x.cs), below = (x) => at(x.r + x.rs, x.c), word = (x) => x?.t && !SOFT(x.t) && /[가-힣A-Za-z]/.test(x.t);
    let started = false; const start = () => { if (!started) { started = true; demote(); S.keep = S.group; } }; S.keep = S.group;
    const within = (x) => pre.filter((p) => x.r >= p.r && x.r < p.r + p.rs && x.c >= p.c && x.c < p.c1 && x !== p.x);
    // 되풀이되는 묶음: 첫 칸이 1·2·3이고 옆 이름칸들이 똑같다
    const nums = b.rows.flat().filter((x) => x.c === 0 && /^\s*\d{1,2}\s*[.)]?\s*$/.test(x.t) && x.rs > 1), sig = (x) => b.rows.slice(x.r, x.r + x.rs).flat().filter((y) => y !== x && word(y)).map((y) => sq(y.t)).join('|'), reps = nums.length > 1 && nums.every((x) => sig(x) === sig(nums[0])) ? nums : [];
    if (reps.length) { start(); for (const c of b.rows.slice(0, reps[0].r).flat()) { used.add(c); if (/사진|이미지/.test(c.t)) photo(`${plain(c.t)} (항목마다)`, b, i); } }
    const noun = reps.length ? LABEL(S.group || S.part).match(/(제품|품목|상품|서비스|과제|프로젝트|사업|팀원|구성원|인력|장비|실적|경력)$/)?.[1] ?? '' : '';
    const repOf = (x) => { const k = reps.findIndex((y) => x.r >= y.r && x.r < y.r + y.rs); return k < 0 ? null : { name: noun, no: k + 1, of: reps.length, ...(S.max ? { max: +S.max[1] } : {}) }; };
    const finish = (e, x, v = '') => { // 앞 이름·되풀이·단위·기준을 붙인다
      const ps = within(x), px = ps.filter((p) => !p.group), rp = repOf(x), u = unitOf(v && (UNITY(v) || ZERO(v.replace(/[^\d,.0]/g, '') || '0')) ? v : '') || (/단위\s*[:：]?\s*([^)）]+)/.exec(x.t)?.[1] ?? '');
      e.title = bare(e.title); if (px.length) { const w = px.map((p) => p.name); e.fam = w.join(' '); e.title = `${w.join(' ')} – ${e.title}`; }
      const gp = ps.filter((p) => p.group && !(rp && p.c < 3)).at(-1); if (gp) e.group = gp.name;
      if (rp) { const nm = rp.name ? `${rp.name} ${rp.no}` : `${rp.no}번`; e.title = `${nm} – ${e.title}`; e.rep = rp; e.group = `${S.keep || S.part} · ${nm}`; if (rp.max) { e.cond = rp.no > 1 ? `${rp.name || '항목'} ${rp.no}개 이상일 때(최대 ${rp.max}개)` : e.cond; } if (rp.no > 1 && e.need !== true) e.need = false; }
      if (u && ['num', 'table'].includes(e.k)) e.unit ??= u; if (['num', 'table'].includes(e.k)) { const as = asOf(`${e.title} ${v}`); if (as) e.as ??= as; }
      for (const p of px) if (p.rule) { if (p.rule === '필수') e.need ??= true; else e.cond ??= p.rule; }
      if (!e.pk && px.length && /^(?:국문|한글)$/.test(LABEL(bare(x.t)))) { const hit = PROFILE.find(([re]) => re.test(LABEL(px.at(-1).name))); if (hit) { e.pk = hit[1]; if (hit[2]) e.near = hit[2]; } }
      e.warn = [...new Set([...e.warn, ...warn])]; return e;
    };
    const lines0 = (e, v) => { let eg = null; for (const l of v.t.split('\n')) { if (!l.trim() || BLANK(l)) continue; if (EG.test(l)) eg = put('eg', l, b, i, { of: e.id }); else if (eg && !/^[※*○●\-·□]/.test(l)) { eg.src = eg.q = `${eg.src}\n${l}`.slice(0, 600); } else if (!EMPTY(l) && !isPick(l)) more(e, l); } if (eg && ASK.test(plain(eg.src)) && !/\d/.test(eg.src)) more(e, eg.src.replace(EG, '')); }; // '예) … 등을 자유롭게 작성'은 숫자가 없는 작성 방향이라 안내로도 남긴다
    for (const x of b.rows.slice(r0).flat()) {
      if (!x.t || used.has(x)) continue;
      const t = plain(x.t), r = right(x), d = below(x), wide = x.cs >= b.cols, l = LABEL(bare(t)); used.add(x);
      if (x.r === skip || /^\d+[.)]?$|^(?:합|소|총)?계$/.test(sq(t))) continue;
      if (OFFICE.test(t)) { if (r && EMPTY(r.t)) used.add(r); put('office', t, b, i); continue; }
      if (PHOTO.test(t) || (/사진|이미지/.test(l) && l.length < 14 && (!r || PH(r.t) || !r.t))) { const rp = repOf(x); photo(rp ? `${rp.name} ${rp.no} ${t}` : t, b, i); for (let c = x.c + x.cs; c < b.cols; c++) { const y = at(x.r, c); if (y && PH(y.t)) used.add(y); } continue; }
      if (wide) { // 한 줄을 다 쓰는 칸
        const dv = d && !used.has(d) && d.cs >= b.cols && (EMPTY(d.t) || isPick(d.t) || HINT(d.t)) && !(EMPTY(d.t) && d.t === '' && at(d.r + d.rs, 0) && !(WRITE.test(l) || ASK.test(t)));
        if (dv && x.t.length < 200 && !(S.cur && ASK.test(t) && !d.t) && !PLEDGE.test(t)) { start(); used.add(d); const [q0, ...ls] = x.t.split('\n'), e = put(isPick(d.t) ? 'pick' : 'write', q0, b, i); if (e.k === 'pick') e.opts = optsOf(d.t).slice(0, 30); for (const m of ls) more(e, m); lines0(e, d); finish(e, x); S.cur = e; continue; }
        const lv = level(t);
        const pickBelow = b.rows[x.r + 1]?.some((y) => BOX.test(y.t));
        if (t.length < 40 && !ASK.test(t) && !readRules(t).limit && !SIGN.test(t) && !/귀하$|귀중$|첨부서류|동의/.test(t)) { start(); S.group = S.keep = titleOf(t); S.rule = readRules(t).pages ? { ...readRules(t).pages, all: true, text: `'${titleOf(t)}' 전체 ${readRules(t).pages.text}` } : null; S.cur = null; if (lv) S.stack = []; continue; }
        if (pickBelow && t.length < 90) continue;
        if (S.cur && !lv && ASK.test(t) && !S.cur.asked && !PLEDGE.test(t)) { more(S.cur, t); S.cur.asked = true; continue; }
        if (PLEDGE.test(t) && t.length > 40) { const si = x.t.split('\n').filter((m) => SIGN.test(m) || /[:：]\s*$/.test(m)).join(' '); put('consent', t.slice(0, 80), b, i, { title: '신청 내용 확인·서약', src: x.t.slice(0, 600) }); if (si) put('sign', si, b, i); continue; }
        if (/\n/.test(x.t) && x.t.split('\n').some((m) => SIGN.test(m)) && /귀하|귀중|년\s*월\s*일/.test(t)) { put('sign', x.t.split('\n').filter((m) => /[:：]|인\)/.test(m)).join(' ') || t, b, i, { src: x.t.slice(0, 600) }); continue; }
        for (const m of x.t.split('\n')) line(m, b, i, true); continue;
      }
      if (SOFT(x.t)) { if (GUIDE.test(t)) put('guide', t, b, i); else if (EG.test(t)) put('eg', x.t, b, i); else if (x.c === 0 && isPick(x.t)) { const e = finish(put('pick', t, b, i, { opts: optsOf(x.t).slice(0, 30) }), x); e.title = clean0(e.title); } continue; }
      const [q0, ...ls] = x.t.split('\n'), notes = ls.filter((m) => /^[(（※*]/.test(m.trim()) && !/^[(（][^)）]{1,8}[)）]$/.test(m.trim())), q = joined([q0, ...ls.slice(0, ls.findIndex((m) => notes.includes(m)) < 0 ? undefined : ls.findIndex((m) => notes.includes(m)))].join('\n')) || q0, tail = ls.slice(ls.findIndex((m) => notes.includes(m)) < 0 ? ls.length : ls.findIndex((m) => notes.includes(m)));
      const end = x.r + x.rs - 1;
      let c1 = b.cols; for (let c = x.c + x.cs; c < b.cols; c++) { const y = at(x.r, c); if (y && y.r < x.r) { c1 = c; break; } if (y && y.c === c && c > x.c + x.cs && y.r === x.r && y.rs >= Math.max(2, x.rs) && word(y) && !(y.c + y.cs >= b.cols && !at(y.r, y.c + y.cs) && y.rs < x.rs)) { c1 = c; break; } }
      if (x.rs > 1 && r && c1 > x.c + x.cs) { // 여러 줄에 걸친 이름칸
        const region = b.rows.slice(x.r, end + 1).flat().filter((y) => y.c >= x.c + x.cs && y.c < c1 && y !== x), picks = region.filter((y) => /^\s*[□☐☑▢◻]/.test(y.t));
        if (picks.length && picks.length >= region.filter((y) => y.t).length) { start(); region.forEach((y) => used.add(y)); const e = put('pick', q, b, i, { opts: picks.flatMap((y) => optsOf(y.t)).slice(0, 30) }); for (const m of tail) more(e, m); finish(e, x); continue; }
        const g = word(r) && r.rs < x.rs ? gridOf(b, x.r, end, x.c + x.cs, c1) : null;
        if (g) {
          start(); region.forEach((y) => used.add(y)); const ps = within(x), gname = ps.filter((p) => !p.group).map((p) => p.name);
          if (g.H && oneRow(g, b, i, q)) { const mine = out.slice(-g.head.length); for (const e of mine) e.warn = [...new Set([...e.warn, ...warn])]; continue; }
          const e = putGrid(q, g, b, i, warn); if (gname.length) e.title = `${gname.join(' ')} – ${e.title}`; const gg = ps.find((p) => p.group); if (gg) e.group = gg.name; for (const m of tail) more(e, m); continue;
        }
        if (word(r) || (r.t && SOFT(r.t) && r.rs < x.rs)) { // 아래 칸들의 묶음 이름
          const kids = b.rows.slice(x.r, end + 1).flat().filter((y) => y.c >= x.c + x.cs && y.c < c1 && word(y) && y.t.length < 40), known = kids.filter((y) => INFO.test(LABEL(y.t)) || PROFILE.some(([re]) => re.test(LABEL(y.t)))).length;
          if (!(r && word(r) === false && !kids.length)) { const rl = readRules(x.t), rule = x.t.match(/\d+\s*(?:개|종|건|곳)\s*이상[^)）\n]*/)?.[0]; pre.push({ x, r: x.r, rs: x.rs, c: x.c + x.cs, c1, name: bare(titleOf(q)), group: x.c === 0 && (x.rs >= 5 || (x.rs >= 3 && known >= kids.length * 0.6)) || (repOf(x) && x.rs >= 3), rule: rule ? `${titleOf(q)} ${plain(rule)}` : rl.need === true && /필수/.test(x.t) ? '필수' : null }); continue; }
        }
      }
      // 아래 줄이 하위 이름(⌎ 등)으로 이어지는 머리줄: 이름칸 + 머리 칸들
      const kidsRow = b.rows[x.r + 1]?.[0]; if (x.c === 0 && x.rs === 1 && /^\s*[⌎└ㄴ┗]/.test(kidsRow?.t ?? '') && word(r)) { let e1 = x.r + 1; while (/^\s*[⌎└ㄴ┗]/.test(b.rows[e1 + 1]?.[0]?.t ?? '')) e1++; const g = gridOf(b, x.r, e1, 0, b.cols); if (g?.named) { start(); b.rows.slice(x.r, e1 + 1).flat().forEach((y) => used.add(y)); g.head[0] = '구분'; putGrid(q, g, b, i, warn); continue; } }
      const vs = []; if (r && !used.has(r)) for (let c = x.c + x.cs; c < b.cols;) { const y = at(x.r, c); if (!y || used.has(y) || !(SOFT(y.t) || (!vs.length && (HINT(y.t) || PH(y.t))))) break; vs.push(y); c = y.c + y.cs; }
      const v = vs[0] ?? (d && !used.has(d) && SOFT(d.t) && d.c === x.c && d.cs === x.cs && (!r || word(r)) && !(r && r.c && at(d.r, d.c + d.cs) && x.c > 0 && !SOFT(at(d.r, d.c + d.cs).t)) ? d : null);
      if (!v && x.c === 0 && x.rs === 1 && word(r) && t.length < 20 && SOFT(right(r)?.t ?? '가') && r.t.length < 20) { pre.push({ x, r: x.r, rs: 1, c: x.c + x.cs, c1: b.cols, name: bare(q), group: false, rule: null }); continue; }
      if (!v) {
        if (SIGN.test(t) && t.length < 200) { put('sign', x.t.split('\n').find((m) => SIGN.test(m)) ?? t, b, i); continue; }
        if (DOCS.test(t) && r?.t && t.length < 20) { used.add(r); r.t.split('\n').filter((m) => m.trim()).forEach((m) => put('docs', m, b, i, { title: plain(m).replace(/^[-·•○\d.)\s]+/, '').slice(0, 200), group: '제출서류' })); continue; }
        if (r?.t && t.length < 30 && (INFO.test(t) || WRITE.test(t)) && !used.has(r) && !/^(?:구분|항목|비고|내용|순번|번호)$/.test(sq(t))) { used.add(r); const k = kindOf(t), fixed = k !== 'write' && r.t.length > 12, e = k === 'write' ? put(k, q, b, i) : info(q, b, i, { k }); more(e, `양식에 이미 적힌 글: ${plain(r.t).slice(0, 200)}`); if (fixed) { e.on = false; e.warn.push('양식에 이미 적혀 있는 칸이라 고르지 않은 채로 두었습니다.'); } finish(e, x); continue; }
        if (x.t.includes('\n') || t.length > 40 || readRules(t).limit) { const c0 = S.cur; S.cur = null; for (const m of x.t.split('\n')) line(m, b, i, true); S.cur = c0; continue; }
        put('etc', t, b, i, { warn: [...warn, '어느 칸의 이름인지 알아보지 못했습니다 · 원문 확인 필요'] }); continue;
      }
      start(); vs.forEach((y) => used.add(y)); used.add(v);
      if (isPick(v.t) && t.length > 40 && /확인|동의/.test(v.t)) { put('consent', t, b, i); continue; }
      const sub = v.sub?.filter((y) => y.k === 't') ?? [];
      if (sub.length) { // 칸 안의 표: 표마다 한 항목, 나머지 글은 안내
        let cap = '', made = 0; const notes2 = [];
        for (const y of v.sub) { if (y.k === 'p') { if (GUIDE.test(y.text)) notes2.push(y.text); else cap = y.text.replace(/^[□■○●▪]\s*/, ''); continue; } const g = subGrid(y); if (!g) { notes2.push(...y.rows.map((c) => c.map((z) => plain(z.t)).filter(Boolean).join(' | ')).filter(Boolean)); continue; } const e = putGrid(q, g, { ...b }, i, warn); e.title = `${titleOf(q)}${cap ? ` – ${titleOf(cap)}` : sub.length > 1 ? ` ${made + 1}` : ''}`; if (/필수|조정\s?불가/.test(`${x.t} ${cap}`)) more(e, '표의 칸과 줄을 바꾸지 말라고 적혀 있습니다.'); made++; e.lab = LABEL(q); cap = ''; }
        const mine = out.filter((e) => e.k === 'table').slice(-made); if (made) { for (const s of [...tail, ...notes2]) for (const e of mine) more(e, s); S.cur = null; continue; }
        const e = put('write', q, b, i); for (const s of [...tail, ...notes2]) more(e, s); finish(e, x); continue;
      }
      const duo = pairsIn(v.t);
      if (duo) { const e = put('table', q, b, i, { tb: { head: ['항목', '적을 값'], rows: duo.map(([a, c]) => { const u = unitOf(c); return `${a}${u ? ` (${u})` : ''}`; }).slice(0, 60), more: 0 }, src: `${plain(x.t)}\n${v.t}`.slice(0, 600) }); e.unit = unitOf(duo.map((y) => y[1]).join(' ')) || undefined; for (const m of tail) more(e, m); for (const [a, c] of duo) if (/[(（][^)）]*[가-힣]/.test(c)) more(e, `${a}: ${c}`); finish(e, x); continue; }
      const boxes = vs.filter((y) => isPick(y.t)), named = vs.filter((y) => UNITY(y.t) && nameIn(y.t));
      if (boxes.length) { const e = put('pick', q, b, i, { opts: boxes.flatMap((y) => optsOf(y.t)).slice(0, 30) }); for (const m of tail) more(e, m); lines0(e, { t: v.t.split('\n').filter((m) => !isPick(m)).join('\n') }); if (SECRET.test(l)) { e.secret = true; e.on = false; } finish(e, x); if (/동의/.test(e.opts.join())) { e.k = 'consent'; e.on = false; } continue; }
      if (vs.length > 1 && named.length > 1) { const e = put('table', q, b, i, { tb: { head: vs.map((y, k) => { const nm = nameIn(y.t); return `${k === 0 && /^총?$/.test(nm) ? titleOf(q) : nm || '적는 칸'} (${unitOf(y.t)})`; }), rows: [], more: 1 } }); e.unit = unitOf(vs.map((y) => y.t).join(' ')); for (const m of tail) more(e, m); finish(e, x); continue; }
      let k = kindOf(plain(`${q} ${tail.join(' ')}`), v.t); if (within(x).some((p) => /품목|제품|소개/.test(p.name)) && /특징|설명/.test(l)) k = 'write'; else if (k === 'info' && HINT(v.t) && !GUIDE.test(v.t) && ASK.test(plain(v.t)) && v.t.length > 40) k = 'write';
      const e = k === 'info' || k === 'num' ? info(q, b, i, { k }) : put(k, q, b, i);
      for (const m of tail) if (EG.test(m)) put('eg', m, b, i, { of: e.id }); else more(e, m);
      if (v.t && !EMPTY(v.t)) lines0(e, v); else if (MARKS(v.t) && /공란/.test(v.t)) more(e, v.t);
      finish(e, x, v.t); S.cur = k === 'write' && v.c + v.cs >= b.cols ? e : null;
    }
    S.group = S.keep; S.cur = null;
    const mine = out.filter((e) => e.at === i + 1), key = (e) => (e.fam ? `${e.group}|${e.fam}` : ''), seen = []; // 나란히 놓인 두 묶음(업체명·대표자)의 칸이 섞이지 않게 묶음끼리 모은다
    for (const e of mine) if (!seen.includes(e)) seen.push(...(key(e) ? mine.filter((y) => key(y) === key(e)) : [e])); if (mine.length && seen.length === mine.length) out.splice(out.indexOf(mine[0]), mine.length, ...seen);
    if (n === n0) put('etc', flatOf(b), b, i, { title: `표: ${titleOf(flatOf(b).split('\n')[0]).slice(0, 60)}`, src: flatOf(b), warn: [...warn, '표의 짜임을 알아보지 못했습니다 · 원문 확인 필요'] });
  }
  const flatOf = (b) => b.rows.map((r) => r.map((c) => c.t.replace(/\n/g, ' ')).filter(Boolean).join(' | ')).filter(Boolean).join('\n').slice(0, 600), clean0 = (s) => s.replace(/[□☐☑▢◻]/g, '').trim();
  function subGrid(y) { // 칸 안의 작은 표: 금액이 미리 적힌 칸(지원 한도 등)이 섞여 있어도 적는 칸이 있으면 표로 남긴다
    const b = { rows: y.rows, cols: y.cols }, g = gridOf(b, 0, y.rows.length - 1, 0, y.cols); if (g) return g;
    const at = finder(b), top = y.rows[0] ?? [], H = Math.max(1, ...top.map((x) => x.rs)); if (top.length < 2 || !top.every((x) => x.t) || H >= y.rows.length) return null;
    const body = y.rows.slice(H), cells = body.flat(), free = cells.filter((x) => EMPTY(x.t)); if (!free.length) return null;
    const head = Array.from({ length: y.cols }, (_, c) => { const ts = []; for (let r = 0; r < H; r++) { const x = at(r, c); if (x?.t && ts.at(-1) !== plain(x.t)) ts.push(plain(x.t)); } return ts.join(' > '); }), labels = body.map((r, k) => { const x = at(H + k, 0), second = r.find((z) => z.c > 0 && z.t && !EMPTY(z.t)); return x?.t && !EMPTY(x.t) ? [plain(x.t), second && plain(second.t)].filter(Boolean).join(' · ') : ''; }), fixed = cells.filter((x) => /\d/.test(x.t) && !ZERO(x.t.replace(/[^\d,.0]/g, '')));
    return { H, named: labels.every(Boolean), head, labels: labels.filter(Boolean), more: labels.filter((s) => !s).length, units: unitOf(cells.map((x) => x.t).join(' ')), hints: fixed.map((x) => ['양식에 미리 적힌 값', head[x.c], plain(x.t)]), cells, vals: body };
  }

  blocks.forEach((b, i) => { S.notice = i < gate; if (b.k === 'p') line(b.text, b, i); else table(b, i); });
  for (const e of out) { if (e.by === null) e.by = 'char'; e.group = e.group || '신청서 항목'; e.title = e.title.slice(0, 200); delete e.lab; delete e.asked; delete e.fam; }
  if (unsure) for (const e of out) e.on = false;
  const list = out.slice(0, 1500); Object.defineProperty(list, 'part', { value: gate === Infinity ? 'none' : gate > 0 ? 'mixed' : 'form' }); return list; // none: 신청서가 없는 문서, mixed: 앞부분이 공고
}

// ── 지원서에 넣을 모양. 원문의 위치와 글을 함께 남겨 나중에 AI가 쓸 때도 근거로 쓴다. 본문(text)은 늘 비운다
// 고를 것·단위·실적과 계획의 구분은 작성 안내로 함께 남긴다
export const AS_SAY = { 실적: '이미 이룬 실적·현황만 적는 칸입니다. 목표나 예정 값을 섞지 마세요.', 계획: '앞으로의 목표·계획을 적는 칸입니다. 이미 이룬 실적처럼 쓰지 마세요.', '둘 다': '실적과 계획을 함께 묻는 칸입니다. 이미 이룬 것과 앞으로 할 것을 나눠 쓰세요.' };
export const guideOf = (e) => [e.opts?.length ? `고를 것: ${e.opts.join(' / ')}` : '', e.unit ? `단위: ${e.unit}` : '', e.as ? AS_SAY[e.as] : '', e.guide].filter(Boolean).join('\n');
export const toFields = (e, src) => ({ key: null, group: (e.group || '신청서 항목').slice(0, 120), title: e.title.trim().slice(0, 500) || '제목 없음', limit: e.limit ?? null, by: e.by ?? 'char', q: e.q || e.title, src, kind: e.k,
  ...(guideOf(e) ? { guide: guideOf(e).slice(0, 1000) } : {}), ...(e.need ? { need: true } : {}), ...(e.need === false ? { opt: true } : {}), ...(e.cond ? { cond: e.cond } : {}), ...(e.min ? { min: e.min } : {}), ...(e.pages ? { pages: e.pages } : {}),
  ...(e.tb && e.k === 'table' ? { tb: e.tb } : {}), ...(e.pk && !e.near ? { pk: e.pk } : {}), ...(e.near ? { near: e.near } : {}), from: { ...(e.page ? { page: e.page } : {}), at: e.at ?? null, text: (e.src || '').slice(0, 300) } });
export const extraOfForm = (es) => es.filter((e) => !TO_ITEM.includes(e.k) && e.k !== 'etc' && e.k !== 'about').slice(0, 120).map((e) => ({ k: e.k, text: (e.k === 'consent' ? e.title : e.src || e.title).slice(0, e.k === 'crit' ? 900 : 300), ...(e.score ? { score: +e.score } : {}), ...(e.need != null ? { need: e.need } : {}), ...(e.page ? { page: e.page } : {}) }));
// 같은 질문인지: 띄어쓰기와 앞 번호를 뺀 '질문 원문'이 똑같을 때만. 비슷한 제목으로는 잇지 않는다
export const sameQ = (s) => { const t = plain(String(s ?? '')); return sq(level(t)?.body ?? t); };
