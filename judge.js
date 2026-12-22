// 공고드림 판정 엔진 (한 파일)
// 화면(<script type="module">)과 Node(검사 스크립트) 양쪽에서 import 해서 쓴다. 외부 라이브러리 없음.
//
//   import { judge, judgeAll } from './judge.js';
//   judge(notice, company, rules) → { status, score, reasons: [{ text, effect, label?, short? }] }
//
// status : '적합 후보' | '확인 필요' | '부적합' | '안내'
// effect : '부적합' | '확인 필요' | '적합' | '참고'   (이 이유가 판정에 어떤 영향을 줬는지)
// 규칙(단어 사전·점수)은 data/rules.json의 judge 부분에 있다. 이 파일에는 판단 순서만 있다.
// 주의: reasons.text에는 공고에서 찾은 단어가 들어가므로, 화면에 넣을 때 반드시 escape 해야 한다.

export const STATUS_ORDER = ['적합 후보', '확인 필요', '부적합', '안내'];
const EFFECT_ORDER = ['부적합', '확인 필요', '적합', '참고'];

// 한국 날짜(YYYY-MM-DD)
function kstToday() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

// 글에서 단어 찾기. 단어 바로 뒤에 '우대·가점'이 오면 필수 조건이 아니라 우대 조건(pref)으로 본다.
function hits(text, words, prefWords) {
  const out = [];
  for (const w of words ?? []) {
    if (!w) continue;
    let i = text.indexOf(w);
    while (i !== -1) {
      // '창업기업 (소상공인 우대)'의 우대는 괄호 안 단어에만 붙는다
      const after = text.slice(i + w.length, i + w.length + 12).replace(/[(\n※][\s-]*(?:여성|사회적|예비|벤처|소상공인|중소|중견|소기업)[^]*$|\n[^]*$/, '');
      out.push({ word: w, index: i, pref: (prefWords ?? []).some((p) => after.includes(p)) });
      i = text.indexOf(w, i + w.length);
    }
  }
  return out;
}

const uniqWords = (list) => [...new Set(list.map((h) => h.word))];
const quote = (list) => list.map((w) => `'${w}'`).join(', ');

// 나이 조건 읽기: '만 39세 이하', '만40세 이상', '19세 ~ 39세', '만 19세 이상 만 39세 이하'
function parseAges(text, prefWords) {
  const ranges = [];
  let t = text;
  for (const m of text.matchAll(/(?:만\s*)?(\d{2})\s*세?\s*[~～∼-]\s*(?:만\s*)?(\d{2})\s*세/g)) {
    ranges.push({ min: +m[1], max: +m[2], text: m[0].trim(), index: m.index });
    t = t.slice(0, m.index) + ' '.repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  const singles = [...t.matchAll(/(?:만\s*)?(\d{2})\s*세\s*(이하|미만|이상|초과)/g)].map((m) => {
    const n = +m[1];
    const r = { 이하: [0, n], 미만: [0, n - 1], 이상: [n, 200], 초과: [n + 1, 200] }[m[2]];
    return { min: r[0], max: r[1], text: m[0].trim(), index: m.index, end: m.index + m[0].length };
  });
  // '만 19세 이상 만 39세 이하'처럼 아래·위 경계가 붙어 있으면 한 범위로 합친다
  for (let i = 0; i < singles.length; i++) {
    const a = singles[i], b = singles[i + 1];
    if (b && a.max === 200 && b.min === 0 && b.index - a.end <= 15) {
      ranges.push({ min: a.min, max: b.max, text: `${a.text} ${b.text}`, index: a.index });
      i++;
    } else ranges.push(a);
  }
  return ranges.map((r) => {
    const after = text.slice(r.index + r.text.length, r.index + r.text.length + 12);
    return { ...r, pref: (prefWords ?? []).some((p) => after.includes(p)) };
  });
}

// 업력 조건 읽기: '창업 7년 이내', '3년 미만의 예비ㆍ초기창업자' → 가장 느슨한(큰) 기준
function parseBizAge(text) {
  const found = [];
  for (const m of text.matchAll(/(?:창업|업력)\s*(?:후\s*)?(\d{1,2})\s*년\s*(이내|이하|미만)/g)) found.push({ n: +m[1], op: m[2], text: m[0] });
  for (const m of text.matchAll(/(\d{1,2})\s*년\s*(미만|이내)의?\s*[가-힣ㆍ·]{0,6}창업/g)) found.push({ n: +m[1], op: m[2], text: m[0] });
  if (!found.length) return null;
  const limitOf = (f) => (f.op === '미만' ? f.n - 0.5 : f.n);
  return found.reduce((a, b) => (limitOf(b) > limitOf(a) ? b : a));
}

// ═════ 기업 특성(여성·사회적·벤처 인증, 소상공인, 기업 규모) 조건 읽기
// 단어가 있다고 바로 필수로 보지 않고, 그 단어가 들어 있는 문장에서 필수·우대·제외·단순 언급·모호를 나눈다.
// 회사 값은 사용자가 입력한 것이고 공식 확인이 아니다. 비어 있으면(미입력) '없음'이 아니라 '모름'으로 본다.
const TRAIT_NAMES = { woman: '여성기업', ceo: '여성 대표자', social: '사회적기업', preSocial: '예비사회적기업', socialEco: '사회적경제기업', venture: '벤처기업', micro: '소상공인',
  sme: '중소기업', small: '소기업', medium: '중기업', mid: '중견기업', large: '대기업', disabled: '장애인기업', preStart: '예비창업자' };
const SIZE_KEYS = ['sme', 'small', 'medium', 'mid', 'large'];
const SIZE_FITS = { sme: ['소기업', '중기업'], small: ['소기업'], medium: ['중기업'], mid: ['중견기업'], large: ['대기업'] };
const KNOWN_SIZES = ['소기업', '중기업', '중견기업', '대기업'];
const CERT_FIELDS = { woman: ['certWoman', '여성기업 확인서'], social: ['certSocial', '사회적기업 인증'], preSocial: ['certPreSocial', '예비사회적기업 지정'], venture: ['certVenture', '벤처기업 확인서'] };
const isCore = (k) => k !== 'alt' && k !== 'disabled' && k !== 'preStart';
const familyOf = (k) => (k === 'micro' || SIZE_KEYS.includes(k) ? 'size' : k === 'ceo' ? 'woman' : k === 'preSocial' || k === 'socialEco' ? 'social' : k);

// 기관 이름·법 이름 안에 들어 있는 단어는 조건이 아니므로 먼저 가린다
const TRAIT_WORD = '(?:여성\\s?기업|여성\\s?창업|여성\\s?경제인|(?:예비\\s?)?사회적\\s?기업|사회적\\s?경제\\s?기업|벤처\\s?기업|중소\\s?벤처\\s?기업|소상공인|중소\\s?기업|중견\\s?기업|소기업)';
const NOT_JOSA = '(?!\\s?(?:은|는|이|가|을|를|만|에|으로|과|와|및|또는|혹은|대상|전용|우대|중)(?:\\s|$))';
const NOISE = [
  /중소\s?벤처\s?기업\s?부|중소기업청|(?:중소|중견)\s?기업\s?졸업/g,
  new RegExp(`${TRAIT_WORD}${NOT_JOSA}[ ]?(?:[가-힣]{1,8}[ ]?)?(?:센터|공단|진흥원|협회|재단|중앙회|연합회|은행|위원회|유통센터|정보원|연구원|공제회)`, 'g'),
  new RegExp(`「[^」]*(?:법|법률|조례|시행령|시행규칙|규정|지침)」(?:\\s*제\\d+조[^,.\\s]*)?`, 'g'),
  new RegExp(`${TRAIT_WORD}${NOT_JOSA}[ ]?[가-힣 ]{0,14}(?:에 관한 )?(?:법률|특별법|특별조치법|기본법|지원법|조례|시행령)`, 'g'),
];
// 긴 이름부터 찾아 가린다('예비사회적기업' 안의 '사회적기업', '중소기업' 안의 '소기업'을 다시 세지 않도록)
const TRAIT_PATTERNS = [
  [['social', 'preSocial'], /\(예비\)\s?사회적\s?기업|사회적\s?기업\s?\(\s?예비[^)]{0,12}포함\s?\)/g],
  [['preSocial'], /예비\s?사회적\s?기업/g],
  [['socialEco'], /사회적\s?경제\s?(?:기업|조직)/g],
  [['social'], /사회적\s?기업/g],
  [['ceo'], /여성\s?(?:대표자?|예비\s?창업(?:자|기업)?|초기\s?창업(?:자|기업)?|창업(?:자|기업)?|CEO|경영인|경제인|기업인)|여성(?=\s?소상공인)|대표자?(?:가|이)\s?여성/g],
  [['woman'], /여성\s?기업|여성(?=\s?[·ㆍ・,/]\s?(?:장애인|벤처|사회적)[가-힣·ㆍ・,/ ]{0,6}기업)/g],
  [['sme', 'venture'], /중소\s?[·ㆍ・]?\s?벤처\s?기업/g],
  [['alt'], /강소\s?기업/g],
  [['venture'], /벤처\s?기업|벤처\s?(?:인증|확인)(?:서|기업)?|벤처(?=\s?[·ㆍ・,/]\s?(?:이노비즈|메인비즈))/g],
  [['sme'], /중소\s?기업|중소(?=\s?(?:[·ㆍ・,/]|및|와|또는)\s?중견)/g],
  [['mid'], /중견\s?기업/g],
  [['large'], /대기업|대(?=[·ㆍ・](?:중견|중소))/g],
  [['medium'], /중기업/g],
  [['small'], /소기업|(?<![가-힣])소(?=[·ㆍ・]중기업)/g],
  [['micro'], /소상공인/g],
  [['disabled'], /장애인\s?기업/g],
  [['preStart'], /예비\s?창업(?:자|기업|팀)?/g],
  [['alt'], /이노비즈|메인비즈|(?:기술|경영)\s?혁신형|가족친화|녹색기업|마을기업|협동조합|자활기업|소셜벤처|1인\s?창조기업|소공인|뿌리기업|스타트업|창업기업|초기창업자|기창업자|창업자|청년기업|농업법인|개인사업자|공공기관/g],
];
const JOIN_RE = /^\s*(?:\([^()]*\))?\s*(?:확인서|인증서?|지정서?|확인|기업)?\s*(?:보유)?\s*(?:인?\s?기업)?((?:[,·ㆍ・/]|또는|혹은|이거나|거나|이나|및|와|과|그리고)(?:\s|[,·ㆍ・/]|또는|혹은|및|그리고)*)$/;
const OR_RE = /또는|혹은|거나|이나|\//;
const PREF_RE = /우대|가점|가산점|추가\s?점수|추가\s?배점|우선\s?(?:선정|선발|지원)/;
const EXCL_TAIL = /^\s*(?:확인서?\s?보유)?\s*(?:기업)?\s*(?:계열사|계열회사)?\s*(?:은|는|을|를|이|가|의 경우|인 경우|에 해당하는 (?:기업|자))?\s*(?:지원|신청|참여|모집)?\s*(?:대상)?\s*(?:에서|은|이)?\s*(?:제외|제한(?! ?없)|불가|신청할 수 없|지원하지 않|참여할 수 없)/;
const HEAD = (w) => new RegExp(`(?:${w})\\s*(?:대상|사항|조건|항목|기업|분야|요건)?\\s*(?:은|는)?\\s*[:：(\\[)\\]]\\s*$`);
const HEAD_PREF = HEAD('우대|가점|가산점|우선\\s?(?:지원|선정|선발)'), HEAD_EXCL = HEAD('제외|불가');
const STRICT_TAIL = /^[^,.;]{0,24}?(?:만(?=\s(?!\d)|$|\)|을|이)|에\s?한(?:하|함|해|정)|전용|필수|이어야|여야|필히|로 제한)/;
const REQ_TAIL = /^[^,.;]{0,24}?(?:대상|모집|보유|소지|받은|획득|취득|(?:인증|지정|확인)\s?기업|해당|신청\s?가능|참여\s?가능|으?로서|자격)/;
const SELL = '(?:서비스|제품|상품|솔루션|플랫폼|앱|콘텐츠|교육|프로그램|시스템)';
const MENTION_TAIL = [
  new RegExp(`^(?:을|를)?\\s*(?:위한|대상(?:의|으로)?|지원|용|맞춤형?|전용|향)?\\s*[가-힣A-Za-z ]{0,10}${SELL}(?:을|를)?\\s*(?:개발|판매|납품|유통|제작|공급)`),
  /^\s*(?:을|를)?\s*(?:대상(?:으로)?)\s*(?:[가-힣]{0,6}\s?)?교육(?:을|를)?\s?(?:진행|실시)/,
  /^\s*(?:의|을|를)?\s*[가-힣 ]{0,6}(?:우수\s?)?사례/,
];
const BIG_MENTION = /^\s*(?:와의|과의|와|과|의|등과)?\s*(?:[·ㆍ・,]\s?)?(?:1차\s?)?(?:협력|협업|연계|상생|거래|매칭|수요|임직원|재직자|근로자|출신|퇴직|구매|파트너|멘토|네트워|오픈|납품|공동)/;
const ANY_OF = /어느\s?하나|하나\s?이상|중\s?하나|중\s?1개|택\s?일/, ALL_OF = /모두\s?(?:해당|충족|만족|갖춘|갖추|보유)|동시에\s?(?:해당|충족|보유)|각\s?호를\s?모두/;
const TRACK_RE = /^\(?[^()\s]{0,12}(?:트랙|유형|분야|부문)\)?/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s) => typeof s === 'string' && DAY_RE.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const dayText = (s) => `${+s.slice(0, 4)}년 ${+s.slice(5, 7)}월 ${+s.slice(8)}일`;

// 확인서 기준일: 같은 문장에 적힌 것만 쓴다. 날짜를 알 수 없으면 종류만 돌려준다
function baseDay(text, notice) {
  let m = text.match(/(20\d{2})\s*[.\-년]\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})\s*[.일]?\s*\)?\s*(?:기준|현재)/);
  if (m) {
    const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if (realDay(d)) return { day: d, label: dayText(d) };
  }
  if (/마감일?\s*(?:현재|기준|까지\s*(?:유효|유지))/.test(text)) return { day: notice?.applyEnd ?? null, label: '신청 마감일' };
  if ((m = text.match(/(공고일|신청일|접수일|선정일|협약일)\s*(?:현재|기준)/))) return { day: null, label: m[1] };
  return null;
}

function splitSegments(text, zone) {
  return text.split(/\n|※|(?<=[가-힣)\]])\.\s+|;|-\s+(?=\S)|•|○|▪|(?=[①-⑳])/).map((t) => ({ text: t.trim(), zone })).filter((x) => x.text);
}

// 한 문장에서 조건 단어 묶음 찾기
function groupsIn(seg) {
  let t = seg.text;
  for (const re of NOISE) t = t.replace(re, (m) => ' '.repeat(m.length));
  let masked = t;
  const found = [];
  for (const [keys, re] of TRAIT_PATTERNS) {
    masked = masked.replace(re, (m, ...a) => {
      const index = a.find((v) => typeof v === 'number');
      found.push({ keys, start: index, end: index + m.length, word: m });
      return '\u0001'.repeat(m.length);
    });
  }
  found.sort((a, b) => a.start - b.start);
  const groups = [];
  for (const f of found) {
    const g = groups.at(-1);
    const between = g ? t.slice(g.end, f.start) : '';
    const j = g ? between.match(JOIN_RE) : null;
    // '중소기업(중견기업 포함)'은 둘 중 하나면 된다는 뜻
    const included = g && /^\s*\(\s*$/.test(between) && /^\s*(?:도|까지)?\s*포함/.test(t.slice(f.end));
    if (j || included) {
      const or = included || OR_RE.test(j[1]);
      if (or) g.or = true; else g.amb = true;
      g.items.push(f); g.end = f.end + (included ? t.slice(f.end).match(/^\s*(?:도|까지)?\s*포함\s*\)?/)[0].length : 0);
    } else groups.push({ items: [f], start: f.start, end: f.end });
  }
  let carry = seg.header ?? null;
  groups.forEach((g, i) => {
    const head = t.slice(groups[i - 1]?.end ?? 0, g.start);
    let tail = t.slice(g.end, groups[i + 1]?.start ?? t.length);
    if (/^\s*(?:\([^)]*\))?\s*(?:기업|인증|확인서?)?\s*등(?![가-힣])/.test(tail)) { g.open = true; tail = tail.replace(/등(?![가-힣])/, ' '); }
    // 옆에 '또는'으로 이어진, 앱이 모르는 다른 조건이 있으면 열어 둔다
    const before = head.match(/([^\s,.;(]{2,})\s*(?:또는|혹은|및)\s*$|([가-힣]{2,})\s?[·ㆍ・]\s*$/), after = tail.match(/^\s*(?:\([^)]*\))?\s*(?:확인서|인증서?|확인)?\s*(?:보유)?\s*(?:기업)?\s*(?:또는|혹은|및|[·ㆍ・]|이거나)\s*([^\s,.;)]{2,})/);
    if (before || after) { g.open = true; g.other = after?.[1] ?? before?.[1] ?? before?.[2]; }
    const flat = tail.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*$/, ' ');
    const first = flat.split(/[,.;]/)[0];
    const keys = [...new Set(g.items.flatMap((x) => x.keys))];
    g.keys = keys.filter((k) => k !== 'alt');
    g.alts = g.items.filter((x) => x.keys[0] === 'alt').map((x) => x.word);
    if (g.items.length === 1 && g.items[0].keys.length > 1) g.or = true; // '(예비)사회적기업', '중소·벤처기업'
    g.raw = seg.text.slice(g.start, g.end);
    g.seg = seg;
    const only = keys.every((k) => k === 'mid' || k === 'large');
    g.qual = g.items.some((x) => x.keys[0] === 'mid' && (/(?:매출|평균|초기|억)[^()]{0,20}$/.test(t.slice(Math.max(0, x.start - 30), x.start)) || /^\s*\([^)]*(?:억|미만|이하|이내)/.test(t.slice(x.end)))); // 중견기업에 따로 붙은 조건
    g.doc = /^\s*(?:확인서|인증서|지정서|증명서|확인증)?\s*(?:사본)?(?:을|를)?\s*(?:제출|첨부)/.test(first) || /제출\s?서류/.test(head);
    const strict = STRICT_TAIL.exec(flat), pref = first.search(PREF_RE);
    if (/여부.{0,6}(?:무관|관계|상관)|^.{0,14}(?:아니어도|아니더라도|없어도|(?:아닌|않은|없는)\s?(?:기업|자)도)/.test(tail)) g.kind = 'mention';
    else if (/^.{0,10}?(?:이|가|을|를)?\s*(?:아닌|아니|미보유|미인증|보유하지\s?않은|없는)/.test(tail)) g.kind = /제외|불가|없음/.test(tail) || HEAD_EXCL.test(head) || carry === 'excl' ? 'req' : 'amb';
    else if (/^\s*(?:이?외|외의)(?:\s|$)/.test(tail) || (only && /[가-힣]{2}(?:가|이)\s*$/.test(head))) g.kind = 'mention'; // '중소기업 외', '가맹본부가 중견기업인 경우'
    else if (EXCL_TAIL.test(flat) || HEAD_EXCL.test(head)) { g.kind = 'excl'; if (HEAD_EXCL.test(head)) carry = 'excl'; }
    else if ((pref >= 0 && !(strict && strict.index + strict[0].length <= pref && !/필수$/.test(strict[0]))) || HEAD_PREF.test(head)) { g.kind = 'pref'; if (HEAD_PREF.test(head)) carry = 'pref'; }
    else if (g.doc) g.kind = /해당자|해당\s?시|보유\s?시|소지자|있는\s?경우|해당하는\s?경우/.test(seg.text) ? 'mention' : /필수|반드시/.test(seg.text) ? 'req' : 'amb';
    else if (MENTION_TAIL.some((re) => re.test(tail)) || (only && BIG_MENTION.test(tail))) g.kind = 'mention';
    else if (strict) g.kind = 'req';
    else if (carry) g.kind = carry;
    else if (keys.every((k) => k === 'large') && !/^\s*(?:을|를)?\s*(?:대상|모집)/.test(tail)) g.kind = 'mention'; // 대기업은 협력·수요처로 적히는 일이 많다
    else if (/^\s*(?:까지|도)?\s*(?:포함|(?:신청|참여|지원)\s?(?:이\s?)?가능)/.test(tail) && /^\s*(?:까지|도|포함)/.test(tail)) g.kind = 'include';
    else if (/^(?:들?의|에게|과|와)(?:\s|$)/.test(tail) || /예정/.test(first)) g.kind = 'amb';
    else if (REQ_TAIL.test(flat) || seg.zone === 'target' || /(?:신청|지원|모집|참여)\s?(?:대상|자격)[^:：]{0,6}[:：]/.test(t.slice(0, g.start))) g.kind = 'req';
    else g.kind = only ? 'mention' : 'amb';
    if (/(?:다만|단\s?[,，]|예외)[^.]{0,40}(?:가능|포함|허용|인정)/.test(seg.text.slice(g.end))) g.exception = true;
  });
  return groups;
}

// 공고의 기업 특성 조건 목록. 겹치는 것은 하나로 줄인다
function readTraits(notice, title, target, parts, rest) {
  const segs = [...splitSegments(title, 'title')];
  const category = /^\s*[가-힣0-9 ]{2,10}\s*$/.test(target) && !/만|전용|대상/.test(target) ? target.trim() : ''; // 기업마당 분류 이름 하나만 적힌 경우
  if (!category) segs.push(...splitSegments(target, 'target'));
  if (parts.length >= 2) { segs.push(...splitSegments(parts[0], 'intro')); parts.slice(1).forEach((p) => segs.push(...splitSegments(p, 'target'))); } else segs.push(...splitSegments(parts[0] ?? '', 'intro'));
  // '우대사항' 같은 짧은 제목 줄은 아래 줄에 이어진다. '하나 이상 해당' 같은 말도 아래 줄까지 이어 본다
  let header = null, scope = null, zone = null, tracks = 0;
  const all = [];
  for (const s of segs) {
    if (s.zone !== zone) { header = null; scope = null; zone = s.zone; }
    if (s.text.length <= 14 && PREF_RE.test(s.text) && !groupsIn(s).length) { header = 'pref'; scope = null; continue; }
    if (s.text.length <= 14 && /제외|불가/.test(s.text) && !groupsIn(s).length) { header = 'excl'; scope = null; continue; }
    if (s.text.length <= 14 && /대상|자격/.test(s.text) && !groupsIn(s).length) header = null;
    const track = zone === 'target' && TRACK_RE.test(s.text);
    if (track) tracks++;
    const gs = groupsIn({ ...s, header });
    const any = ANY_OF.test(s.text), every = ALL_OF.test(s.text);
    if (!gs.some((g) => g.keys.some(isCore)) && (any || every)) { scope = { mode: any ? 'or' : 'and', id: all.length, unknown: 0 }; continue; }
    if (scope && !gs.some((g) => g.keys.some(isCore))) { scope.unknown++; if (gs.length) scope.other = gs[0].raw; }
    // '단, 중견기업은 …로 참여 가능' 같은 예외 문장: 새 조건이 아니라 앞 조건의 예외로 본다
    if (/^(?:단|다만)[\s,，]/.test(s.text) && /가능|허용|인정|포함/.test(s.text) && !gs.some((g) => STRICT_TAIL.test(s.text.slice(g.end)))) {
      if (gs.some((g) => g.keys.some(isCore))) all.filter((g) => g.kind === 'req' || g.kind === 'excl').forEach((g) => { g.exception = true; });
      continue;
    }
    for (const g of gs) {
      if (any) g.or = true; else if (every && g.items.length > 1) { g.all = true; g.or = false; }
      g.scope = scope; g.track = track;
      all.push(g);
    }
  }
  let list = all.filter((g) => g.kind !== 'mention' && g.keys.some(isCore));
  // 여러 줄로 나눈 '하나 이상' 조건과 분야(트랙)별 조건은 하나의 '또는' 묶음으로 합친다
  const merge = (pick, extra) => {
    const same = list.filter(pick);
    if (!same.length) return;
    const m = { ...same[0], items: same.flatMap((g) => g.items), keys: [...new Set(same.flatMap((g) => g.keys))], alts: same.flatMap((g) => g.alts), or: true, open: same.some((g) => g.open), ...extra(same) };
    list = [...list.filter((g) => !same.includes(g)), m];
  };
  for (const sc of new Set(list.map((g) => g.scope).filter((x) => x?.mode === 'or'))) merge((g) => g.scope === sc && g.kind === 'req', () => (sc.unknown ? { open: true, other: sc.other } : {}));
  if (tracks > 1) merge((g) => g.track && g.kind === 'req', () => ({ open: true, other: '다른 분야' }));
  // '중견기업 포함'은 같은 공고의 규모 조건에 더한다. 혼자 있으면 그것만으로 제한이라고 보지 않는다
  for (const g of list.filter((x) => x.kind === 'include')) {
    const base = list.find((x) => x.kind === 'req' && x.keys.some((k) => familyOf(k) === 'size') && familyOf(g.keys[0]) === 'size');
    if (base) { base.keys = [...new Set([...base.keys, ...g.keys])]; base.or = true; base.qual ||= g.qual; }
  }
  list = list.filter((g) => g.kind !== 'include' || (g.keys.includes('mid') && !list.some((x) => x.kind === 'req' && x.keys.includes('mid'))));
  for (const g of list) if (g.kind === 'include') { g.kind = 'req'; g.open = true; g.other = '다른 규모'; }
  if (category) list.push(...groupsIn({ text: category, zone: 'category' }).filter((g) => g.keys.some(isCore)).map((g) => ({ ...g, kind: 'category' })));
  // '기업 규모 제한 없음'이면 규모만으로 나누는 조건은 보지 않는다
  if (/규모\s?(?:에\s?)?(?:제한\s?(?:이\s?)?없|(?:와|과)?\s?(?:무관|관계\s?없|상관\s?없))/.test(segs.map((s) => s.text).join('\n'))) list = list.filter((g) => !g.keys.every((k) => SIZE_KEYS.includes(k)));
  // 지원내용 부분에서는 우대만 참고로 읽는다
  for (const s of splitSegments(rest, 'rest')) list.push(...groupsIn(s).filter((g) => g.kind === 'pref' && g.keys.some(isCore)));

  // 겹침 줄이기: 분명한 조건 > 우대 > 모호함 > 분류 이름
  const out = [];
  const keysOf = (kinds) => new Set(out.filter((g) => kinds.includes(g.kind)).flatMap((g) => g.keys));
  const reqs = list.filter((g) => g.kind === 'req').sort((a, b) => b.keys.length - a.keys.length);
  for (const g of reqs) if (!out.some((o) => o.kind === 'req' && g.keys.every((k) => o.keys.includes(k)))) out.push(g);
    else { const o = out.find((x) => g.keys.every((k) => x.keys.includes(k))); if (o.keys.length === g.keys.length) { o.open &&= g.open; o.exception ||= g.exception; o.day ??= baseDay(g.seg.text, notice); } }
  for (const g of list.filter((x) => x.kind === 'excl')) if (!g.keys.every((k) => keysOf(['excl']).has(k))) out.push(g);
  for (const g of list.filter((x) => x.kind === 'pref')) if (!g.keys.some((k) => keysOf(['req', 'pref']).has(k))) out.push(g);
  for (const g of list.filter((x) => x.kind === 'amb')) {
    const seen = keysOf(['req', 'excl', 'pref', 'amb']);
    if (g.keys.filter(isCore).every((k) => seen.has(k) || (k === 'sme' && (seen.has('micro') || seen.has('small'))) || (k === 'socialEco' && seen.has('social')))) continue;
    out.push(g);
  }
  for (const g of list.filter((x) => x.kind === 'category')) if (!out.some((o) => o.kind !== 'pref' && o.keys.some((k) => g.keys.some((q) => familyOf(q) === familyOf(k))))) out.push(g);
  return { list: out, all };
}

// 회사 값 하나가 조건에 맞는지: ok 'yes' | 'no' | 'unsure' + 쉬운 설명(say) + 할 일(todo)
function traitValue(key, c, { today, notice, day, sb }) {
  const status = (f) => (c[f] && typeof c[f] === 'object' ? c[f].status : undefined);
  if (CERT_FIELDS[key]) {
    const [f, name] = CERT_FIELDS[key];
    let s = status(f);
    if (key === 'woman' && s === undefined && typeof c.womanOwned === 'boolean') s = c.womanOwned ? 'yes' : 'no'; // 예전 항목 이름도 읽되, 새 항목이 있으면 새 항목만 쓴다
    const until = c[f]?.until;
    if (s === 'no') return { ok: 'no', say: `등록한 기업은 ${name}${josaOf(name, '을')} 보유하지 않은 것으로 입력되어 있습니다.` };
    if (s === 'pending') return { ok: 'unsure', say: `등록한 기업의 ${name}${josaOf(name, '은')} '확인 중'으로 입력되어 있습니다.`, todo: `${name} 결과를 확인하세요` };
    if (s !== 'yes') return { ok: 'unsure', say: s === 'unknown' ? `등록한 기업의 ${name} 보유 여부가 '잘 모르겠음'으로 입력되어 있습니다.` : `등록한 기업의 ${name} 보유 여부가 입력되지 않았습니다.`, todo: `${name} 보유 여부를 확인하세요` };
    if (until === undefined || until === null || until === '') return { ok: 'yes', say: `등록한 기업은 ${name}${josaOf(name, '을')} 보유한 것으로 입력되어 있습니다. 만료일이 입력되지 않아 지금 유효한지는 확인하지 못했습니다.` };
    if (!realDay(until)) return { ok: 'unsure', say: `${name} 만료일을 읽을 수 없어 유효한지 확인하지 못했습니다.`, todo: `${name} 만료일을 다시 확인하세요` };
    const has = `등록한 ${name}의 유효기간은 ${dayText(until)}까지입니다.`;
    if (until < today) return { ok: 'unsure', say: `등록한 ${name}의 유효기간이 ${dayText(until)}에 지났습니다. 갱신했는지 확인해 주세요.`, todo: `${name}${josaOf(name, '을')} 갱신했는지 확인하세요` };
    if (day?.day) {
      if (until > day.day) return { ok: 'yes', say: `${has} 공고에 적힌 기준일(${day.label === '신청 마감일' ? `신청 마감일 ${dayText(day.day)}` : day.label}) 이후까지입니다.` };
      return { ok: 'unsure', say: `${has} 공고에 적힌 기준일(${day.label})${until === day.day ? '과 만료일이 같습니다' : ' 전에 만료됩니다'}. 자격이 인정되는지 원문을 확인해 주세요.`, todo: `기준일에 ${name}${josaOf(name, '이')} 유효한지 확인하세요` };
    }
    if (until === today) return { ok: 'unsure', say: `${has} 오늘이 만료일이라 자격 유지 기준일을 확인해 주세요.`, todo: `${name} 만료일과 기준일을 확인하세요` };
    if (day?.label === '공고일') return { ok: 'yes', say: `${has} 공고는 공고일을 기준으로 한다고 적혀 있습니다.` };
    if (notice?.applyEnd && until <= notice.applyEnd) return { ok: 'unsure', say: `등록한 ${name}${josaOf(name, '이')} 신청 마감일${until === notice.applyEnd ? '에' : ' 전에'} 만료됩니다(${dayText(until)}). 자격 유지 기준일을 확인해 주세요.`, todo: `${name} 자격 유지 기준일을 확인하세요` };
    return { ok: 'yes', say: `${has} 공고에서 언제를 기준으로 보는지는 원문을 확인해 주세요.` };
  }
  if (key === 'ceo') return { ok: 'unsure', say: '대표자 성별은 입력받지 않아 앱이 판단하지 못합니다(여성기업 확인서와는 다른 조건입니다).', todo: '여성 대표자 조건에 맞는지 확인하세요' };
  if (key === 'socialEco') return { ok: 'unsure', say: '사회적경제기업에 어떤 기업이 들어가는지는 공고마다 달라 앱이 판단하지 못합니다.', todo: '사회적경제기업 범위를 원문에서 확인하세요' };
  if (key === 'disabled') return c.disabledOwned === true ? { ok: 'yes', say: '등록한 기업은 장애인 기업으로 입력되어 있습니다.' } : c.disabledOwned === false ? { ok: 'no', say: '등록한 기업은 장애인 기업이 아닌 것으로 입력되어 있습니다.' } : { ok: 'unsure', say: '장애인 기업 여부가 입력되지 않았습니다.', todo: '장애인 기업인지 확인하세요' };
  if (key === 'preStart') return !c.stage ? { ok: 'unsure', say: '창업 상태가 입력되지 않았습니다.', todo: '창업 상태를 확인하세요' } : c.stage === '예비창업' ? { ok: 'yes', say: '등록한 기업은 예비창업자입니다.' } : { ok: 'no', say: '등록한 기업은 예비창업자가 아닙니다.' };
  const size = c.companySize, m = status('microBusiness');
  const clash = m === 'yes' && KNOWN_SIZES.includes(size) && size !== '소기업';
  if (key === 'micro') {
    const n = c.employees === null || c.employees === undefined || c.employees === '' ? NaN : Number(c.employees);
    const making = (sb?.makingWords ?? []).some((w) => String(c.industry ?? '').includes(w));
    const max = making ? sb?.maxEmployeesMaking : sb?.maxEmployees;
    const over = Number.isFinite(max) && Number.isFinite(n) && n > max;
    if (m === 'no') return { ok: 'no', say: '등록한 기업은 소상공인에 해당하지 않는 것으로 입력되어 있습니다.' };
    if (m === 'yes') {
      if (clash) return { ok: 'unsure', say: `소상공인에 해당한다고 입력했지만 기업 규모는 '${size}'${josaOf(size, '으로')} 입력되어 있어 서로 맞지 않습니다.`, todo: '소상공인 여부와 기업 규모 입력을 확인하세요' };
      if (over) return { ok: 'unsure', say: `소상공인에 해당한다고 입력했지만 직원 수가 ${n}명이라 다시 확인이 필요합니다(앱 기준 ${max + 1}명 미만).`, todo: '소상공인에 해당하는지 다시 확인하세요' };
      if (c.stage === '예비창업') return { ok: 'unsure', say: '소상공인에 해당한다고 입력했지만 사업자등록 전입니다. 지금도 신청할 수 있는지 확인해 주세요.', todo: '사업자등록 전에도 신청할 수 있는지 확인하세요' };
      return { ok: 'yes', say: '등록한 기업은 소상공인에 해당하는 것으로 입력되어 있습니다(직접 입력한 값이며 공식 확인은 아님).' };
    }
    const why = m === 'pending' ? "소상공인 해당 여부가 '확인 중'으로 입력되어 있습니다." : m === 'unknown' ? "소상공인 해당 여부가 '잘 모르겠음'으로 입력되어 있습니다." : '소상공인 해당 여부가 입력되지 않았습니다.';
    return { ok: 'unsure', say: `${why}${Number.isFinite(n) && c.stage !== '예비창업' ? ` 직원 ${n}명은 참고만 하며 그것만으로 정하지 않습니다.` : c.stage === '예비창업' ? ' 사업자등록 전에도 신청할 수 있는지 함께 확인해 주세요.' : ''}`, todo: '소상공인에 해당하는지 확인하세요' };
  }
  if (!KNOWN_SIZES.includes(size)) return { ok: 'unsure', say: size ? `등록한 기업 규모가 '${size}'${josaOf(size, '으로')} 입력되어 있어 해당하는지 판단하지 못합니다.` : '등록한 기업의 기업 규모가 입력되지 않았습니다.', todo: size ? '기업 규모를 확인하세요' : '기업 규모를 넣으면 판단할 수 있어요' };
  const fit = SIZE_FITS[key].includes(size);
  if (clash && !fit) return { ok: 'unsure', say: `기업 규모는 ${size}, 소상공인 해당으로 입력되어 있어 서로 맞지 않습니다.`, todo: '소상공인 여부와 기업 규모 입력을 확인하세요' };
  return { ok: fit ? 'yes' : 'no', say: `등록한 기업 규모는 ${size}입니다.` };
}
function josaOf(word, p) {
  const jong = (String(word).slice(-1).charCodeAt(0) - 0xAC00) % 28 > 0;
  return { 을: jong ? '을' : '를', 은: jong ? '은' : '는', 이: jong ? '이' : '가', 으로: jong ? '으로' : '로' }[p];
}

// 기업 특성 조건을 회사와 견준다 → [{ effect, text, label, short, cond }]
function judgeTraits(traits, c, ctx) {
  const out = [];
  for (const g of traits) {
    const day = g.day ?? baseDay(g.seg.text, ctx.notice);
    const vals = g.keys.map((k) => { const v = traitValue(k, c, { ...ctx, day }); return { k, ...v, ok: g.qual && k === 'mid' && v.ok === 'yes' ? 'unsure' : v.ok, ...(g.qual && k === 'mid' && v.ok === 'yes' ? { say: `${v.say} 중견기업에 따로 붙은 조건이 있습니다.`, todo: '중견기업에 붙은 조건을 확인하세요' } : {}) }; });
    const names = [...g.keys.map((k) => TRAIT_NAMES[k]), ...new Set(g.alts)];
    const sizeOnly = g.keys.every((k) => SIZE_KEYS.includes(k) || k === 'micro' || k === 'preStart');
    // '중소기업, 벤처기업, 예비창업자'처럼 규모와 섞어 늘어놓은 것은 그중 하나면 된다는 뜻으로 본다(확인서를 함께 요구하는 문장은 빼고)
    const listed = !g.all && g.keys.some((k) => familyOf(k) === 'size') && !/확인서|인증|보유|모두/.test(g.seg.text);
    const mode = g.or || listed || g.kind === 'excl' ? 'or' : g.all ? 'and' : names.length > 1 && !sizeOnly ? 'amb' : 'or';
    const open = !!g.open || g.alts.length > 0;
    const what = names.join(mode === 'or' ? ' 또는 ' : mode === 'and' ? ', ' : '·') + (g.open && !g.other ? ' 등' : '');
    const says = (list) => [...new Set(list.map((v) => v.say))].join(' ');
    const yes = vals.filter((v) => v.ok === 'yes'), no = vals.filter((v) => v.ok === 'no'), un = vals.filter((v) => v.ok === 'unsure');
    const label = g.keys.every((k) => SIZE_KEYS.includes(k)) ? '기업 규모' : g.keys.filter(isCore).length === 1 && g.keys.includes('micro') ? '소상공인 조건' : `${TRAIT_NAMES[g.keys.find(isCore)]}${names.length > 1 ? ' 등' : ''} 조건`;
    const push = (effect, text, short, cond = true) => out.push({ effect, text, label, short, cond, late: g.kind === 'category' });
    if (g.kind === 'pref') {
      const verdict = yes.length ? `${yes.map((v) => TRAIT_NAMES[v.k]).join('·')} 우대를 받을 수 있는지 원문에서 확인해 보세요.` : un.length || open ? '해당하면 우대를 받을 수 있습니다.' : '';
      push('참고', `공고에 '${what}' 우대사항이 있지만 필수 신청 조건은 아닙니다. ${says(yes.length ? yes : un.length ? un : no)}${verdict ? ` ${verdict}` : ''}`, '', false);
      continue;
    }
    if (g.kind === 'excl') {
      const text = `공고에서 '${what}'${josaOf(what, '은')} 신청 대상에서 제외합니다.`;
      if (yes.length && !g.exception) push('부적합', `${text} ${says(yes)}`, `${yes.map((v) => TRAIT_NAMES[v.k]).join('·')} 제외 공고예요`);
      else if (yes.length || un.length) push('확인 필요', `${text} ${says(yes.length ? yes : un)}${yes.length ? ' 예외가 적혀 있어 원문 확인이 필요합니다.' : ''}`, (un[0] ?? yes[0]).todo ?? '제외 대상의 예외를 확인하세요');
      else push('적합', `${text} ${says(no)}`, '');
      continue;
    }
    const weak = g.kind !== 'req';
    const head = g.kind === 'category' ? `기업마당의 지원대상 분류가 '${what}'입니다.` : weak ? `공고에 '${what}'${josaOf(what, '이')} 적혀 있지만 꼭 필요한 조건인지 분명하지 않습니다.` : `공고의 신청 조건에 '${what}'${josaOf(what, '이')} 있습니다${mode === 'and' ? '(모두 해당해야 함)' : ''}.`;
    const pass = mode === 'or' ? yes.length > 0 : yes.length === vals.length && (mode === 'and' ? !open : true);
    const fail = mode === 'and' ? no.length > 0 : no.length === vals.length && !open;
    if (pass) push(weak && g.kind === 'amb' ? '참고' : '적합', `${head} ${says(yes)}`, '', !(weak && g.kind === 'amb'));
    else if (fail && !weak && !g.exception) push('부적합', `${head} ${says(no)}`, `${what} 대상 공고예요 · 입력한 기업정보와 맞지 않아요`);
    else {
      const other = open ? ` ${g.other || g.alts[0] ? `'${g.other ?? g.alts[0]}'처럼 ` : ''}앱이 확인할 수 없는 다른 신청 조건도 적혀 있습니다.` : '';
      const more = g.exception ? ' 예외가 적혀 있습니다.' : mode === 'amb' && yes.length ? ' 모두 필요한지 하나만 맞아도 되는지 분명하지 않습니다.' : '';
      push('확인 필요', `${head} ${says([...un, ...no, ...(mode === 'amb' ? yes : [])])}${other}${more} 원문 확인이 필요합니다.`, un[0]?.todo ?? (open ? `${names[0]} 말고 다른 신청 조건을 확인하세요` : `${names[0]} 조건이 필수인지 확인하세요`));
    }
  }
  // 같은 규모 이야기를 되풀이하지 않는다: 결과가 같은 제외 이유는 생략
  const sizeReq = out.find((x) => x.label === '기업 규모' && x.text.startsWith('공고의 신청 조건'));
  return out.filter((x) => !(sizeReq && x !== sizeReq && x.label === '기업 규모' && x.text.includes('제외합니다') && x.effect === sizeReq.effect));
}

// ═════ 업종: 회사가 적은 업종(주업종·부업종)만으로 맞춰 본다. 관심 키워드는 점수에만 쓴다
const SELL_TYPE = /소매|도매|판매|유통|대리점/, MAKE_TYPE = /개발|제조|생산|가공|제작|공급|서비스/;
const subName = (v) => (v?.groupId === 'etc' || v?.itemId === 'etc' ? v.custom : v?.withGroup ? `${v.group} > ${v.item}` : v?.item) || '';
// 'yes' 맞음 | 'maybe' 낱말은 같지만 파는 업종이라 다를 수 있음 | null
function fitsIndustry(g, name) {
  if (!name || !(g.companyWords ?? []).some((w) => name.includes(w))) return null;
  if (g.topic) return (g.companyNot ?? []).some((w) => name.includes(w)) ? null : 'yes';
  return SELL_TYPE.test(name) && !MAKE_TYPE.test(name) ? 'maybe' : 'yes';
}

export function judge(notice, company, rules, opts = {}) {
  const R = rules?.judge ?? rules ?? {};
  const c = company ?? {};
  const pref = R.preferenceWords ?? [];
  const today = opts.today ?? kstToday();
  const reasons = [];
  // label: 맞은 항목 이름, short: 목록에 보일 짧은 문장(있을 때만)
  const add = (effect, text, x = {}) => reasons.push({ text, effect, ...(x.label ? { label: x.label } : {}), ...(x.short ? { short: x.short } : {}) });
  let score = 0;

  const title = String(notice?.title ?? '');
  const target = String(notice?.target ?? '');
  const summary = String(notice?.summary ?? '');
  // 대상 조건은 개요의 '지원내용'(세 번째 ☞ 부분) 앞까지만 본다
  const parts = summary.split('☞');
  const condSummary = parts.length >= 3 ? parts.slice(0, 2).join(' ') : summary;
  const condText = `${title}\n${target}\n${condSummary}`;
  const fullText = `${title}\n${target}\n${summary}`;
  const where = (w) => (title.includes(w) ? '공고명' : target.includes(w) ? '지원대상' : '개요');

  // ── 0. 안내(통합 공고 등): 판정에서 제외
  const info = hits(title, R.noticeOnlyWords);
  if (info.length) {
    return {
      status: '안내',
      score: 0,
      reasons: [{ text: `공고명에 ${quote(uniqWords(info))} — 여러 사업을 모은 안내문이라 개별 판정하지 않음`, effect: '참고' }],
    };
  }

  // ── 1. 지역
  const S = R.score ?? {};
  const rg = notice?.region ?? { scope: '불명' };
  const basis = rg.basis ? ` (근거: ${rg.basis})` : '';
  const otherRegion = (label) => {
    const open = hits(fullText, R.regionOpenWords);
    if (open.length) add('확인 필요', `${label} 사업이지만 개요에 ${quote(uniqWords(open))} 표시가 있음 — 다른 지역 기업도 신청 가능한지 확인${basis}`);
    else add('부적합', `${label} 전용 사업 — 회사는 ${c.sido}${basis}`);
  };
  if (!c.sido) add('확인 필요', '회사 시·도가 비어 있어 지역을 판단하지 못함');
  else if (rg.scope === '전국') {
    score += S.nationwide ?? 0;
    add('적합', `전국 대상 공고${basis}`);
  } else if (rg.scope === '시도') {
    if (rg.sido === c.sido) {
      score += S.regionMatch ?? 0;
      add('적합', `${rg.sido} 지역 공고 — 회사 소재지와 같음${basis}`);
    } else otherRegion(`다른 지역(${rg.sido})`);
  } else if (rg.scope === '시군') {
    const label = `${rg.sido} ${rg.sigungu}`;
    if (rg.sido !== c.sido) otherRegion(`다른 지역(${label})`);
    else if (!c.sigungu) add('확인 필요', `${label} 사업 — 회사 시·군이 비어 있어 판단하지 못함${basis}`);
    else if (rg.sigungu === c.sigungu) {
      score += S.regionMatch ?? 0;
      add('적합', `${label} 사업 — 회사 소재지와 같음${basis}`);
    } else add('확인 필요', `같은 ${rg.sido}의 다른 시·군(${rg.sigungu}) 사업 — 회사(${c.sigungu})도 신청 가능한지 확인${basis}`);
  } else add('확인 필요', `사업 지역을 판단하지 못함${basis}`);

  // ── 2. 일정
  const sc = R.schedule ?? {};
  if (notice?.applyEnd) {
    const d = daysBetween(today, notice.applyEnd);
    if (d < 0) add('부적합', `신청 마감이 지남(${notice.applyEnd})`);
    else if (d <= (sc.soonDays ?? 7)) {
      score += S.deadlineSoon ?? 0;
      add('참고', `마감 ${d === 0 ? '오늘' : `${d}일 전`}(${notice.applyEnd}) — 서둘러 확인`);
    } else add('참고', `신청 마감 ${notice.applyEnd}`);
  } else {
    const txt = String(notice?.applyText ?? '').trim();
    if (notice?.scheduleState === '상시') add('참고', `상시 접수('${txt}') · 마감 전 확인 필요`);
    else if (!txt || hits(txt, sc.notOpenWords).length) add('확인 필요', `신청 일정이 '${txt || '비어 있음'}' — 아직 정해지지 않음 · 마감 전 확인 필요`);
    else add('참고', `일정 미정('${txt}') · 마감 전 확인 필요`);
  }

  // ── 3. 대상 조건 (찾은 조건 수를 센다. 0이면 '확인 필요')
  let conds = 0;

  // 3-1. 나이
  const ageRules = R.age?.groups ?? [];
  const explicit = parseAges(condText, pref);
  const ageReq = explicit.filter((a) => !a.pref);
  const ageGroups = ageRules.map((g) => ({ g, h: hits(condText, g.words, pref) })).filter((x) => x.h.length);
  const groupReq = ageGroups.filter((x) => x.h.some((h) => !h.pref));
  let ranges = [];
  if (ageReq.length) ranges = ageReq.map((a) => ({ min: a.min, max: a.max, label: `'${a.text}'` }));
  else if (groupReq.length) ranges = groupReq.map((x) => ({ min: x.g.min, max: x.g.max, label: `${x.g.name}(${where(x.h[0].word)}의 '${x.h[0].word}', 기본 ${x.g.min}~${x.g.max >= 200 ? '' : x.g.max}세)` }));
  if (ranges.length) {
    conds++;
    const label = ranges.map((r) => r.label).join(' 또는 ');
    const age = Number(c.ceoAge);
    if (c.ceoAge === null || c.ceoAge === undefined || c.ceoAge === '' || !Number.isFinite(age)) add('확인 필요', `대표 나이 조건 ${label} — 회사 대표 나이가 비어 있음`);
    else if (ranges.some((r) => age >= r.min && age <= r.max)) add('적합', `대표 나이 조건 ${label} — 대표 ${age}세 해당`);
    else add('부적합', `대표 나이 조건 ${label} — 대표 ${age}세는 해당하지 않음`);
  } else if (explicit.length || ageGroups.length) {
    add('참고', `나이 관련 우대 조건(${quote([...explicit.map((a) => a.text), ...ageGroups.flatMap((x) => uniqWords(x.h))])}) — 필수 아님`);
  }

  // 3-2. 장애인 등 (예/아니오 항목). 여성기업은 3-5에서 확인서 정보로 본다(예전 womanOwned 규칙과 두 번 판정하지 않도록)
  const traits = readTraits(notice, title, target, parts.length >= 3 ? parts.slice(0, 2) : parts, parts.slice(parts.length >= 3 ? 2 : parts.length).join('\n'));
  // '여성기업 또는 장애인기업'처럼 묶인 장애인 조건은 3-5에서 묶음으로 한 번만 본다
  let flagText = condText;
  for (const g of traits.list) if (g.keys.includes('disabled')) for (const x of g.items) if (x.keys[0] === 'disabled') flagText = flagText.replace(x.word, ' '.repeat(x.word.length));
  for (const f of R.flags ?? []) {
    if (f.field === 'womanOwned') continue;
    const h = hits(flagText, f.words, pref);
    if (!h.length) continue;
    const req = h.filter((x) => !x.pref);
    const w = quote(uniqWords(req.length ? req : h));
    if (!req.length) { add('참고', `${f.label} 우대(${w}) — 필수 아님`); continue; }
    conds++;
    const v = c[f.field];
    if (v === true) add('적합', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사 해당`);
    else if (v === false) add('부적합', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사는 ${f.label} 아님`);
    else add('확인 필요', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사 정보에 ${f.label} 여부가 없음`);
  }

  // 3-3. 창업 단계 (예비 / 재창업 / 기업)
  const st = R.stages ?? {};
  const restartHits = hits(condText, st['재창업'], pref).filter((x) => !x.pref);
  let masked = condText; // '재기창업' 안의 '기창업'을 '기업' 단계로 오해하지 않도록 지운다
  for (const h of restartHits) masked = masked.slice(0, h.index) + ' '.repeat(h.word.length) + masked.slice(h.index + h.word.length);
  const stageHits = {
    예비: hits(condText, st['예비'], pref).filter((x) => !x.pref),
    재창업: restartHits,
    기업: hits(masked, st['기업'], pref).filter((x) => !x.pref),
  };
  // '창업 7년 이내 기업'처럼 업력 조건이 있으면 이미 창업한 기업도 대상이다
  const biz = parseBizAge(condText);
  if (biz && !stageHits.기업.length) stageHits.기업.push({ word: biz.text, index: -1, pref: false });
  const noticeStages = Object.keys(stageHits).filter((k) => stageHits[k].length);
  const myStages = [...(st.companyStageMap?.[c.stage] ?? ['기업'])];
  if (c.restart === true && !myStages.includes('재창업')) myStages.push('재창업');
  const allStageWords = noticeStages.flatMap((k) => uniqWords(stageHits[k]));
  // '초기창업' 안의 '기창업'처럼 다른 단어에 들어 있는 단어는 보여 주지 않는다
  const stageWords = quote(allStageWords.filter((w) => !allStageWords.some((o) => o !== w && o.includes(w))).slice(0, 4));
  const stageName = { 예비: '예비창업자', 재창업: '재창업자', 기업: '창업기업' };
  if (noticeStages.length) {
    conds++;
    const both = noticeStages.filter((k) => myStages.includes(k));
    if (!c.stage) add('확인 필요', `대상 단계 ${stageWords} — 회사 창업 단계가 비어 있음`);
    else if (both.length) add('적합', `대상 단계 ${stageWords} — 회사(${c.stage}) 해당`);
    else if (myStages.includes('예비') && noticeStages.includes('기업'))
      add('확인 필요', `이미 사업을 하는 기업 대상으로 보임(${stageWords}) — 설립 전에도 신청 가능한지 확인`);
    else add('부적합', `${noticeStages.map((k) => stageName[k]).join('·')} 대상(${stageWords}) — 회사는 ${c.stage}`);
  }

  // 3-4. 업력 (창업 N년 이내)
  if (biz) {
    conds++;
    const year = Number(today.slice(0, 4));
    const fy = Number(c.foundedYear);
    if (!c.foundedYear || !Number.isFinite(fy)) {
      if (c.stage === '예비창업' && noticeStages.includes('예비')) add('참고', `업력 조건 '${biz.text}' — 설립 전이라 예비창업자로 신청`);
      else if (c.stage === '예비창업') add('확인 필요', `업력 조건 '${biz.text}' — 설립 전 회사가 신청 가능한지 확인`);
      else add('확인 필요', `업력 조건 '${biz.text}' — 회사 설립 연도가 비어 있음`);
    } else {
      const age = year - fy;
      const ok = biz.op === '미만' ? age < biz.n : age <= biz.n;
      if (ok) add('적합', `업력 조건 '${biz.text}' — 회사 업력 약 ${age}년(${fy}년 설립)`);
      else add('부적합', `업력 조건 '${biz.text}' — 회사 업력 약 ${age}년(${fy}년 설립)으로 넘음`);
    }
  }

  // 3-5. 여성·사회적·벤처 인증, 소상공인, 기업 규모
  const traitOut = judgeTraits(traits.list, c, { today, notice, sb: R.smallBusiness });
  conds += traitOut.filter((x) => x.cond).length;
  for (const x of traitOut.filter((y) => !y.late)) add(x.effect, x.text, x);

  // 3-6. 업종: 주업종 → 부업종 순서로 본다. 키워드만 맞으면 확정하지 않는다
  const topics = (R.industryTopics ?? []).map((g) => ({ ...g, topic: true }));
  const CUE = /^(?!용)\s?(?:[가-힣]{0,4}\s?)?(?:관련|분야|업종|기업|업체|업(?![가-힣])|전문|(?:을|를)?\s?영위|사업자|이\s?주업종|이\s?주된)/;
  const outBiz = (x, text) => /^\s?(?:개발|제조|판매)?\s?(?:관련\s?)?(?:업종|업체|기업|분야|업)?\s?(?:은|는|을|를|의 경우)?\s?(?:지원|신청|참여)?\s?(?:대상)?\s?(?:에서)?\s?(?:제외|불가|신청할 수 없)/.test(text.slice(x.index + x.word.length))
    || /제외\s?(?:업종|대상)\s*[:：][^.;\n☞※]*$/.test(text.slice(0, x.index));
  let indText = condText;
  const found = [];
  for (const g of topics) {
    const h = hits(indText, g.words, pref).filter((x) => CUE.test(indText.slice(x.index + x.word.length)));
    if (h.length) found.push({ g, h });
    for (const x of h) indText = indText.slice(0, x.index) + ' '.repeat(x.word.length) + indText.slice(x.index + x.word.length);
  }
  for (const g of R.industries ?? []) found.push({ g, h: hits(indText, g.words, pref) });
  const anyBiz = /업종\s?(?:에\s?)?(?:제한\s?(?:이\s?)?없|무관|관계\s?없|상관\s?없)|(?:^|[\s(])전\s?업종/.test(condText);
  const indHits = found.map((x) => ({ g: x.g, h: x.h.filter((y) => !y.pref && !outBiz(y, condText)) })).filter((x) => x.h.length && !anyBiz);
  const indOut = found.map((x) => ({ g: x.g, h: x.h.filter((y) => !y.pref && outBiz(y, condText)) })).filter((x) => x.h.length);
  const subNames = [...new Set((Array.isArray(c.industrySubs) ? c.industrySubs : []).map(subName).filter(Boolean))];
  const kwText = (Array.isArray(c.keywords) ? c.keywords : []).join(' ');
  const noBiz = !c.industry && !subNames.length;
  const myInd = (R.industries ?? []).filter((g) => fitsIndustry(g, c.industry) === 'yes');
  const mainOnly = /주\s?업종|주된\s?(?:업종|사업)|주력\s?업종/.test(condText);
  const subOk = /부\s?업종(?:도|까지|을|이|은)?\s?(?:포함|가능|인정|신청|해당)/.test(condText);
  let industryMatched = false;
  for (const x of indOut) {
    const w = quote(uniqWords(x.h)), sub = subNames.find((s) => fitsIndustry(x.g, s) === 'yes');
    if (fitsIndustry(x.g, c.industry) === 'yes') add('부적합', `업종 '${x.g.name}' 제외(${w}) — 회사 업종(${c.industry})은 신청 대상에서 제외됨`, { short: `${x.g.name} 업종은 제외 공고예요` });
    else if (sub) add('확인 필요', `업종 '${x.g.name}' 제외(${w}) — 주업종은 아니지만 부업종(${sub})이 해당해 신청할 수 있는지 원문 확인`, { short: '제외 업종에 부업종이 드는지 확인하세요' });
  }
  if (indHits.length) {
    conds++;
    const names = indHits.map((x) => x.g.name).join('·');
    const iw = indHits.flatMap((x) => uniqWords(x.h));
    const w = quote(iw.filter((a) => !iw.some((o) => o !== a && o.includes(a))).slice(0, 4));
    const same = indHits.filter((x) => fitsIndustry(x.g, c.industry) === 'yes');
    const subHit = subNames.filter((s) => indHits.some((x) => fitsIndustry(x.g, s) === 'yes'));
    const maybe = [c.industry, ...subNames].filter((s) => indHits.some((x) => fitsIndustry(x.g, s) === 'maybe'));
    // 주업종을 콕 집은 공고는 넓은 묶음(ICT·SW 등)이 같은 것만으로 맞다고 하지 않는다
    const sameWord = iw.some((x) => [x, ...(x === 'SW' ? ['소프트웨어'] : x === '소프트웨어' ? ['SW'] : [])].some((y) => String(c.industry ?? '').includes(y)));
    if (noBiz) add('확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종이 비어 있음`);
    else if (same.length && mainOnly && !sameWord) add('확인 필요', `업종 '${names}' 대상(${w}) — 회사 주업종(${c.industry})은 비슷한 분야지만 공고가 요구하는 주업종과 같은지 원문 확인`, { short: '주업종 조건에 맞는지 확인하세요' });
    else if (same.length) {
      industryMatched = true;
      add('적합', `업종 '${same.map((x) => x.g.name).join('·')}' 대상(${w}) — 회사 업종(${c.industry})과 맞음`);
    } else if (subHit.length && mainOnly && !subOk) add('부적합', `업종 '${names}' 대상(${w}) — 주업종을 보는 공고인데 회사 주업종(${c.industry})과 다름. 부업종(${subHit.join(', ')})만 일치`);
    else if (subHit.length && subOk) {
      industryMatched = true;
      add('적합', `업종 '${names}' 대상(${w}) — 등록한 부업종(${subHit.join(', ')})과 맞음. 공고에 부업종도 된다고 적혀 있음`);
    } else if (subHit.length) add('확인 필요', `업종 '${names}' 대상(${w}) — 주업종(${c.industry})은 일치하지 않지만 등록한 부업종(${subHit.join(', ')})이 일치함. 부업종으로 신청할 수 있는지 원문 확인`, { short: `부업종(${subHit[0]})으로 신청할 수 있는지 확인하세요` });
    else if (maybe.length) add('확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종(${maybe.join(', ')})은 판매 업종이라 해당하는지 원문 확인`, { short: '판매 업종도 신청할 수 있는지 확인하세요' });
    else if (indHits.some((x) => fitsIndustry(x.g, kwText))) add('확인 필요', `업종 '${names}' 대상(${w}) — 관심 키워드만 일치하고 회사 업종(${c.industry})은 확인되지 않아 원문 확인`, { short: '회사 업종이 대상에 드는지 확인하세요' });
    else add('부적합', `업종 '${names}' 대상(${w}) — 회사 업종(${c.industry})과 다름`);
  } else if (!anyBiz) {
    // 앱의 업종 묶음에 없는 업종: 회사가 적은 업종 이름이 공고에 그대로 있을 때만 활용한다
    const named = (s) => {
      const k = String(s ?? '').split('>').pop().trim().replace(/업$/, '');
      const h = k.length >= 4 ? hits(condText, [k], pref).filter((x) => !x.pref && !outBiz(x, condText) && CUE.test(condText.slice(x.index + k.length))) : [];
      return h.length ? k : null;
    };
    const main = named(c.industry), sub = subNames.find(named);
    if (main) { conds++; industryMatched = true; add('적합', `업종 '${main}' 대상 — 회사 업종(${c.industry})과 맞음`); }
    else if (mainOnly) { conds++; add('확인 필요', `업종 조건에 주업종이 적혀 있음 — 회사 주업종(${c.industry || '비어 있음'})이 해당하는지 원문 확인`, { short: '주업종 조건에 맞는지 확인하세요' }); }
    else if (sub) add('참고', `등록한 부업종(${sub})이 공고에 적혀 있음 — 부업종으로 신청할 수 있는지 원문 확인`);
  }

  // 3-7. 회사 정보로 확인할 수 없는 자격
  const unv = hits(condText, R.unverifiableWords?.words, pref).filter((x) => !x.pref);
  if (unv.length) {
    conds++;
    add('확인 필요', `${quote(uniqWords(unv))} 관련 자격이 있음 — 회사 정보로 확인할 수 없어 원문 확인`);
  }

  // 3-8. 기술 기반 창업 대상: 회사 업종이 기술 업종(rules의 techStartup.industries)이면 '적합', 아니면 '확인 필요'
  const tech = R.techStartup;
  const techHits = tech ? hits(condText, tech.words, pref).filter((x) => !x.pref) : [];
  if (techHits.length) {
    conds++;
    const w = quote(uniqWords(techHits));
    const techInd = myInd.filter((g) => (tech.industries ?? []).includes(g.name));
    const subTech = subNames.find((s) => (R.industries ?? []).some((g) => (tech.industries ?? []).includes(g.name) && fitsIndustry(g, s) === 'yes'));
    if (noBiz) add('확인 필요', `기술 기반 창업 대상(${w}) — 회사 업종이 비어 있음`);
    else if (techInd.length) add('적합', `기술 기반 창업 대상(${w}) — 회사 업종(${c.industry})이 '${techInd.map((g) => g.name).join('·')}' 분야`);
    else if (subTech) add('확인 필요', `기술 기반 창업 대상(${w}) — 주업종(${c.industry})은 확인되지 않지만 등록한 부업종(${subTech})이 기술 분야임. 부업종으로 신청할 수 있는지 원문 확인`, { short: '부업종으로 신청할 수 있는지 확인하세요' });
    else add('확인 필요', `기술 기반 창업 대상(${w}) — 회사 업종(${c.industry})이 기술 기반인지 회사 정보로 확인할 수 없어 원문 확인`);
  }

  for (const x of traitOut.filter((y) => y.late)) add(x.effect, x.text, x); // 분류 이름뿐인 약한 근거는 뒤에 둔다

  if (conds === 0) add('확인 필요', '대상 조건(나이·단계·업력·업종 등)을 공고에서 찾지 못함 — 원문 확인');

  // ── 4. 점수: 업종·키워드 일치
  const kw = new Set();
  if (industryMatched) kw.add(`업종(${c.industry})`);
  for (const k of Array.isArray(c.keywords) ? c.keywords : []) {
    const s = String(k).trim();
    if (s.length >= 2 && fullText.includes(s)) kw.add(s);
  }
  if (kw.size) {
    const pts = Math.min(kw.size * (S.keywordEach ?? 0), S.keywordMax ?? Infinity);
    score += pts;
    add('참고', `회사 업종·키워드 일치: ${[...kw].join(', ')} (+${pts}점)`);
  }

  // ── 5. 판정 모으기
  const effects = new Set(reasons.map((r) => r.effect));
  const status = effects.has('부적합') ? '부적합' : effects.has('확인 필요') ? '확인 필요' : '적합 후보';
  reasons.sort((a, b) => EFFECT_ORDER.indexOf(a.effect) - EFFECT_ORDER.indexOf(b.effect));
  return { status, score, reasons };
}

// 여러 공고를 한꺼번에 판정하고, 판정 순서 → 점수 높은 순으로 정렬
export function judgeAll(notices, company, rules, opts = {}) {
  return (notices ?? [])
    .map((notice) => ({ notice, ...judge(notice, company, rules, opts) }))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.score - a.score);
}
