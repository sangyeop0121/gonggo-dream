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

// '60세 이상 근로자를 고용할', '청년일자리', '장애인 고용'처럼 회사가 채용할 사람을 가리키는 말은 대표·회사 조건이 아니다
const HIRE_AFTER = /^\s?(?:인\s?)?(?:자를|자의\s?고용|사람을|근로자|직원|구직|미취업|취업|일자리|채용|고용|의무고용|인턴|재직|일경험|내일|인력|표준사업장|생산품|기술창업센터|[가-힣\s]{0,10}(?:근로자|구직자|미취업자|청년)?(?:를|을)\s?(?:[가-힣]{0,6}\s?){0,2}(?:채용|고용))/;
const isHire = (text, i, len) => HIRE_AFTER.test(text.slice(i + len, i + len + 30)) || /(?:신규\s?채용|채용\s?대상|고용|입사한)[^.,;\n]{0,6}$/.test(text.slice(Math.max(0, i - 12), i));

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
  [['sme'], /중\s?[·ㆍ・,]\s?소기업|중소\s?기업|중소(?=\s?(?:[·ㆍ・,/]|및|와|또는)\s?중견)/g],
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
    const listed = /(?:기업|업체|[가-힣]산업|[가-힣]업)\s*,\s*(?:[가-힣]{2,6}\s[가-힣]{1,4}\s)?$/.test(head); // '제조업, 문화산업, 사회적기업'처럼 늘어놓은 것 중 하나
    if (listed) { g.open = true; g.other = '함께 적힌 다른 업종·대상'; }
    if (before || after) { g.open = true; g.other = after?.[1] ?? before?.[1] ?? before?.[2]; }
    if (!g.open && g.items.every((x) => x.keys[0] === 'ceo')) { const other = ceoElse(t, g); if (other) { g.open = true; g.other = other; } }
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
    else if (only && /^(?:이|가)\s?[^.,]{0,10}(?:경우|때)/.test(tail)) g.kind = 'mention'; // '대기업이 주관일 경우'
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
  // 사업 소개 문장의 모호한 언급은 지원대상이 따로 적혀 있으면 조건으로 보지 않는다
  if (parts.length >= 2) list = list.filter((g) => !(g.kind === 'amb' && g.seg.zone === 'intro'));
  // 여러 줄로 나눈 '하나 이상' 조건과 분야(트랙)별 조건은 하나의 '또는' 묶음으로 합친다
  const merge = (pick, extra) => {
    const same = list.filter(pick);
    if (!same.length) return;
    const m = { ...same[0], items: same.flatMap((g) => g.items), keys: [...new Set(same.flatMap((g) => g.keys))], alts: same.flatMap((g) => g.alts), or: true, open: same.some((g) => g.open), ...extra(same) };
    list = [...list.filter((g) => !same.includes(g)), m];
  };
  for (const sc of new Set(list.map((g) => g.scope).filter((x) => x?.mode === 'or'))) merge((g) => g.scope === sc && g.kind === 'req', () => (sc.unknown ? { open: true, other: sc.other } : {}));
  // 기업 규모는 한 회사에 하나뿐이므로, 따로 떨어져 적힌 규모 조건은 '그중 하나'로 본다
  // '중소기업 또는 소상공인'처럼 이어 적은 소상공인도 그중 하나다
  const orMicro = /(?:중소|소|중견)\s?기업\s*(?:또는|및|,|ㆍ|·)\s*(?:「[^」]*」\s?[^,.;-]{0,14}\s)?소상공인/.test(parts[1] ?? parts.join(' '));
  const sizeReq = (g) => g.kind === 'req' && g.keys.every((k) => SIZE_KEYS.includes(k) || (orMicro && k === 'micro'));
  if (list.filter(sizeReq).length > 1 && new Set(list.filter(sizeReq).flatMap((g) => g.keys)).size > 1) merge(sizeReq, () => ({}));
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

// 여성 대표 여부(ceoWoman: true | false | 없음=미입력). 여성기업 확인서와는 따로 본다
const CEO_SAY = {
  yes: '등록한 기업은 여성 대표 기업으로 입력되어 있습니다(여성기업 확인서와는 다른 조건입니다).',
  no: '등록한 기업은 여성 대표 기업이 아닌 것으로 입력되어 있습니다(여성기업 확인서와는 다른 조건입니다).',
  none: '여성 대표 여부가 입력되지 않았습니다(여성기업 확인서와는 다른 조건입니다).',
};
// 이 기기에만 두는 값(장애인 기업 여부·여성 대표 여부)이 드러나는 판정 이유. 글자 수에 맞춰 뒤가 잘린 것과 예전 문구도 알아본다
const MY_VALUE = /등록한 기업은 (?:장애|여성 대)|(?:장애인 기업|여성 대표) 여부가 입력되지|대표자 성별은 입력받지|장애인 기업 대상\([^)]*\) — 회사|^공고의 신청 조건에 [^.]*(?:장애인|여성 대표)[^.]*있습니다[^…]*…$/;
/** 내가 입력한 값이 드러나는 판정 이유를 공고의 조건만 말하는 글로 바꾼다. 다른 글은 그대로 돌려준다.
 *  화면의 판정에는 쓰지 않는다. 지원서의 질문처럼 계정·AI로 이어지는 글에만 쓴다(이유를 담은 질문 문장도 받는다)
 *  값에 따라 뒤 문장의 모양도 달라지므로, 공고 이야기를 하는 첫 문장만 남긴다 */
export function noticeOnly(text) {
  const t = String(text ?? ''), m = t.match(/^(앱이 확인하지 못한 조건이 있습니다\. ")([\s\S]*)(" 여기에 해당하나요\?)$/);
  if (m) return `${m[1]}${noticeOnly(m[2])}${m[3]}`;
  if (!MY_VALUE.test(t)) return t;
  const head = t.match(/^(?:공고|기업마당)[^.]*?다(?:\([^)]*\))?\./)?.[0];
  return `${head ?? (/장애/.test(t) ? '장애인 기업 조건이 있어요.' : '여성 대표 조건이 있어요.')} 원문에서 확인하세요.`;
}
// '대표자가 여성이거나 만 39세 이하', '청년, 여성 창업자'처럼 여성 대표 말고 다른 길도 적혀 있는지 → 그 말 | null
const CEO_ELSE = '(?:만\\s?\\d|청년|청장년|중장년|시니어|장애인|다문화|북한|탈북|경력\\s?단절|보훈|한부모|저소득|취약|다자녀|외국인|재창업)';
function ceoElse(t, g) {
  const after = t.slice(g.end), before = t.slice(0, g.start);
  const m = after.match(/^\s*(?:소상공인|기업|인\s?기업)?\s*(?:이거나|거나|또는|혹은)\s*([^,.;)]{1,14})/)
    ?? after.match(new RegExp(`^\\s*(?:소상공인|기업)?\\s*(?:[,·ㆍ・/]|및|와|과)\\s*(${CEO_ELSE}[^,.;)]{0,12})`))
    ?? before.match(/([^,.;(]{1,14}?)\s*(?:이거나|거나|또는|혹은)\s*$/)
    ?? before.match(new RegExp(`(${CEO_ELSE}[^,.;(]{0,12}?)\\s*(?:[,·ㆍ・/]|및|와|과)\\s*$`));
  return m ? m[1].trim() : null;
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
  if (key === 'ceo') return c.ceoWoman === true ? { ok: 'yes', say: CEO_SAY.yes } : c.ceoWoman === false ? { ok: 'no', say: CEO_SAY.no } : { ok: 'unsure', say: CEO_SAY.none, todo: '여성 대표자 조건에 맞는지 확인하세요' };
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

// ═════ 신청 조건 읽기(직원 수·업력·매출·지역·업종·그 밖의 자격)
// 공고 요약의 '지원대상' 부분을 문장으로 나눠 읽는다. 숫자나 낱말만 보지 않고 앞뒤 말로 무엇에 대한 조건인지 가린다.
// 회사 정보에 없는 자격은 갖췄다고 보지 않고 '확인 필요'로 둔다. 우대·가점은 필수로 보지 않는다.
const clip = (s, i = 0, len = 0, pad = 34) => {
  const a = Math.max(0, i - pad), b = Math.min(s.length, i + len + pad);
  return `공고 요약: “${a > 0 ? '…' : ''}${s.slice(a, b).trim()}${b < s.length ? '…' : ''}”`;
};
const blank = (s, i, n) => s.slice(0, i) + ' '.repeat(n) + s.slice(i + n);
const PREF_NEAR = /우대|가점|가산|우선\s?(?:선정|선발|지원(?!\s?대상))/;
// 신청 유형 이름표: '(도입기업)', '(트랙1)', '매도희망기업:' — 두 개 이상이면 그중 하나로 신청하는 공고로 본다
const NOT_BRANCH = /필수|선택|기준|공통|기본|품목|분야|업종|대상|제외|문의|방법|기간|규모|예시|소재|요건|자격|근거|모집|직무|아이템|주소|제품|성장|\d{4}|예비$/;
const CO_ROLE = /^\(?(?:공동|위탁|참여)\s?연구/;

function targetSegments(text) {
  const list = splitSegments(text.replace(/\s\/\s*(?=\()/g, '\n'), 'target').map((s) => ({ text: s.text, branch: null }));
  // '① … 기업 ② … 기업'처럼 번호로 나눈 대상은 '모두 충족'이라고 적혀 있지 않으면 단정하지 않는다
  const any = ANY_OF.test(text) || !/모두|모든|각\s?호|전부/.test(text);
  const labels = new Set();
  let co = false;
  for (const s of list) {
    if (CO_ROLE.test(s.text)) co = true;
    else if (/^\(?주관/.test(s.text)) co = false;
    s.co = co; // 공동·위탁 연구기관 자격은 신청(주관) 기업의 조건이 아니다
    const m = s.text.match(/^\(([^()]{1,16})\)/) ?? s.text.match(/^([가-힣A-Za-z0-9 ㆍ·]{2,14})\s*[:：]/);
    const label = any && !co && /^[①-⑳]/.test(s.text) ? s.text[0] : m && !NOT_BRANCH.test(m[1]) && !co ? m[1] : null;
    if (label) { s.branch = label; labels.add(label); }
    s.pref = /^(?:우대|가점|가산|우선)/.test(s.text);
    s.excl = /^(?:신청\s?)?(?:제외|불가)|제외\s?대상\s*[:：]/.test(s.text);
  }
  if (labels.size < 2) for (const s of list) s.branch = null;
  list.branches = labels.size < 2 ? 0 : labels.size;
  return list;
}

// 조건 하나하나의 결과를 모은다. ok: 'yes' | 'no' | 'unsure'
const anyOf = (oks) => (oks.every((x) => x === 'yes') ? 'yes' : oks.every((x) => x === 'no') ? 'no' : 'unsure');
const allOf = (oks) => (oks.includes('no') ? 'no' : oks.includes('unsure') ? 'unsure' : 'yes');

// ── 직원 수: '상시근로자 5인 이상 50인 미만', '20인 이상 기업'
const STAFF_RE = /(\d[\d,]*)\s*(?:인|명)\s*(이상|이하|미만|초과|이내)(?:의|인)?(?:\s*[~∼～,]?\s*(\d[\d,]*)\s*(?:인|명)\s*(이하|미만|이내))?|(\d[\d,]*)\s*(?:인|명)?\s*[~∼～]\s*(\d[\d,]*)\s*(?:인|명)/g;
const STAFF_BEFORE = /(?:상시|근로자|종업원|직원|피보험자|가입자|고용\s?(?:인원|보험|규모)|임직원|재직자|상근|고용)[^.]{0,14}$/;
const STAFF_AFTER = /^\s*(?:인|의)?\s*(?:중소|중견|기업|사업장|업체|우선\s?지원|모기업|사업주|영세|소규모|제조|고위험|소상공인|소공인|소기업|고용의무|벤처|비영리|사회)/;
const NOT_STAFF_BEFORE = /(?:신규|채용|추가|증원|내국인|외국인|투자로\s?발생|전문\s?인력|상주\s?인력|기술\s?인력|연구\s?(?:인력|원)|교육생|참가자|참여자|참여\s?인원|모집\s?인원|선발|팀원|창출|회원|조합원|학생|관광객|단체|구성원|지원\s?인원)[^.,]{0,14}$/;
const NOT_STAFF_AFTER = /^\s*(?:의|을|를|이|씩)?\s*(?:신규|추가|채용|고용\s?(?:예정|계획|하|을|시|한)|전문|전담|인력|참여자|참가|단체|관광객|외국인|모집|교육|수강|훈련|팀|으?로\s?구성|구성|실습|상담|선발|지원|참여\s?(?:非|비)|이용|유치|동반|회원|창업)/;
const EDGE = /상시|피보험자|고용\s?보험|가입자|상근/; // 직원 수와 세는 기준이 다를 수 있는 말

function readStaff(segs) {
  const out = [];
  for (const s of segs) {
    if (s.co) continue;
    for (const m of s.text.matchAll(STAFF_RE)) {
      const before = s.text.slice(Math.max(0, m.index - 26), m.index), after = s.text.slice(m.index + m[0].length, m.index + m[0].length + 26);
      if (NOT_STAFF_BEFORE.test(before) || NOT_STAFF_AFTER.test(after)) continue;
      const known = STAFF_BEFORE.test(before);
      if (!known && !STAFF_AFTER.test(after)) continue;
      if (s.pref || PREF_NEAR.test(after.split(/[,.;)]/)[0]) || /(?:가점|우대)[^.]{0,10}$/.test(before)) { out.push({ pref: true, seg: s, m }); continue; }
      const num = (v) => Number(v.replace(/,/g, ''));
      let min = null, max = null;
      const put = (n, op) => { if (op === '이상') min = n; else if (op === '초과') min = n + 1; else if (op === '미만') max = n - 1; else max = n; };
      if (m[5]) { min = num(m[5]); max = num(m[6]); } else { put(num(m[1]), m[2]); if (m[3]) put(num(m[3]), m[4]); }
      let say = m[5] ? `${m[5]}~${m[6]}명` : `${m[1]}명 ${m[2]}${m[3] ? ` ${m[3]}명 ${m[4]}` : ''}`;
      // '10인 미만 기업은 제외'는 반대로 읽는다
      if ((s.excl || /^[^.,;가능]{0,16}(?:제외|불가)/.test(after)) && (min === null) !== (max === null)) { if (max !== null) { min = max + 1; max = null; } else { max = min - 1; min = null; } say += ' 제외'; }
      const head = s.text.slice(Math.max(0, m.index - 60), m.index), last = Math.max(head.lastIndexOf('제조'), head.lastIndexOf('건설'));
      const making = last >= 0 && !/그\s?(?:외|밖)|서비스|소매/.test(head.slice(last));
      out.push({ min, max, say, seg: s, m, making, basis: before.match(/상시\s?(?:근로자|종업원|고용)|고용보험\s?(?:피보험자|가입자)|피보험자/)?.[0] ?? null, edge: EDGE.test(before) || /우선\s?지원/.test(after) });
    }
  }
  return out;
}

function staffOk(x, n) {
  const low = x.min === null ? 'yes' : n < x.min ? 'no' : x.edge && n - x.min < Math.max(1, x.min * 0.2) ? 'unsure' : 'yes';
  const high = x.max === null ? 'yes' : n <= x.max ? 'yes' : x.edge && n - x.max <= Math.max(1, x.max * 0.2) ? 'unsure' : 'no';
  return allOf([low, high]);
}

// '벤처기업 등은 10인 미만이라도 참여 가능': 예외가 있으면 직원 수가 모자라도 부적합으로 단정하지 않는다
const STAFF_EXCEPT = /\d+\s?(?:인|명)\s?미만(?:인|의)?\s?(?:기업|사업장|업체)?(?:이라도|도|의?\s?경우에?도)[^.]{0,20}(?:가능|참여|신청)/;

function judgeStaff(segs, c, put) {
  const all = readStaff(segs);
  if (all.some((x) => x.pref) && !all.some((x) => !x.pref)) put('참고', `직원 수 관련 우대·가점이 있습니다. 필수 조건은 아닙니다. ${clip(all[0].seg.text, all[0].m.index, all[0].m[0].length)}`, {});
  let list = all.filter((x) => !x.pref);
  if (!list.length) return;
  // '제조업 10인 미만, 그 외 5인 미만'처럼 업종마다 기준이 다르면 회사 업종에 해당하는 줄만 본다
  if (list.some((x) => x.making) && list.some((x) => !x.making) && c.industry) { const mk = /제조|가공|생산|건설|운수|운송/.test(c.industry); list = list.filter((x) => x.making === mk); }
  const n = c.employees === null || c.employees === undefined || c.employees === '' ? NaN : Number(c.employees);
  const what = [...new Set(list.map((x) => `${x.basis ? `${x.basis} ` : '직원 '}${x.say}`))].join(' 또는 ');
  const q = clip(list[0].seg.text, list[0].m.index, list[0].m[0].length);
  if (!Number.isFinite(n)) { put('확인 필요', `공고는 ${what} 조건이 있지만 등록된 직원 수가 없습니다. ${q}`, { label: '직원 수', short: `직원 수 조건(${what})을 확인하세요` }); return; }
  const ok = anyOf(list.map((x) => staffOk(x, n)));
  const extra = { label: '직원 수', branches: list.map((x) => x.seg.branch) };
  if (ok === 'yes') put('적합', `공고의 직원 수 조건은 ${what}이고 등록된 직원은 ${n}명입니다.${list.some((x) => x.edge) ? ' 세는 기준(상시근로자·고용보험 가입자)은 원문에서 확인하세요.' : ''} ${q}`, extra);
  else if (ok === 'no' && segs.some((s) => STAFF_EXCEPT.test(s.text))) {
    const s = segs.find((x) => STAFF_EXCEPT.test(x.text)), e = s.text.match(STAFF_EXCEPT);
    put('확인 필요', `공고의 직원 수 조건은 ${what}이고 등록된 직원은 ${n}명이라 모자라지만, 예외로 신청할 수 있는 경우가 적혀 있습니다. 해당하는지 원문에서 확인하세요. ${clip(s.text, e.index, e[0].length, 40)}`, { label: '직원 수', short: '직원 수가 모자라도 되는 예외에 해당하는지 확인하세요' });
  } else if (ok === 'no') put('부적합', `공고는 ${what}${/[상과하만내외]$/.test(what) ? '' : ' 기준'}${/[하과외]$/.test(what) ? '를' : '을'} 요구하지만 등록된 직원은 ${n}명입니다. ${q}`, { ...extra, short: `${what} 대상이에요 · 등록된 직원은 ${n}명` });
  else put('확인 필요', `공고의 직원 수 조건은 ${what}이고 등록된 직원은 ${n}명입니다. ${list.length > 1 ? '기준이 여러 개이거나 ' : ''}직원을 세는 방식(상시근로자·고용보험 가입자 등)에 따라 달라질 수 있어 확인이 필요합니다. ${q}`, { ...extra, short: `직원 수 기준(${what})에 드는지 확인하세요` });
}

// ── 업력: 상한·하한·범위·날짜. 회사는 설립 연도만 있으므로 그해 1월 1일~12월 31일 사이로 보고, 걸치면 '확인 필요'
const AGE_SUBJ = '(창업|업력|설립|개업|사업자\\s?등록|등록일|사업을\\s?개시한\\s?날|사업\\s?개시|시작일|사업\\s?경력|영업|운영)';
const AGE_RES = [
  new RegExp(`${AGE_SUBJ}[^\\d.;☞]{0,14}?(?:만\\s*)?(\\d{1,2})\\s*(년|개월|월)\\s*(?:을\\s*)?(이내|이하|미만|이상|초과|경과)(?:의|인)?(?:\\s*[~∼～,]?\\s*(?:만\\s*)?(\\d{1,2})\\s*(년|개월)\\s*(이내|이하|미만))?`, 'g'),
  /()(?:만\s*)?(\d{1,2})\s*(년)\s*(미만|이내|이하|이상|초과)의?\s*(?=[가-힣ㆍ· ]{0,8}(?:창업(?!보육|지원)|스타트업))/g,
  /()(\d{1,2})\s*(년|개월)\s*(이상)\s*(?=(?:정상(?:적으로)?\s?)?(?:사업을\s?)?(?:영업|운영))/g,
];
const NOT_AGE = /근무|거주|노후|인증|협약|최근|재직|의무|보관|유지|폐업|실적|시설|수행/;
const shiftDay = (day, n, unit) => {
  const d = new Date(`${day}T00:00:00Z`), date = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n * (unit === '년' ? 12 : 1));
  d.setUTCDate(Math.min(date, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
};

function readAges(segs) {
  const out = [];
  for (const s of segs) {
    if (s.co) continue;
    let t = s.text;
    for (const m of t.matchAll(/(20\d{2})\s*[.\-년]\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})\s*[.일]?\s*\)?\s*(이후|이전|까지)([^.;]{0,16}?)(설립|창업|사업자\s?등록|개업)/g)) {
      if (/폐업|공장|거래|인증|완료/.test(m[5]) || /폐업|휴업/.test(s.text.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue;
      const day = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      if (!realDay(day)) continue;
      out.push({ seg: s, index: m.index, text: m[0].trim().replace(/(이상|이내|이하|미만|초과|경과)[의인]$/, '$1'), ...(m[4] === '이후' ? { from: day } : { to: day }) });
      t = blank(t, m.index, m[0].length);
    }
    for (const re of AGE_RES) for (const m of t.matchAll(re)) {
      if (!t.slice(m.index, m.index + m[0].length).trim()) continue;
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 14), before = t.slice(Math.max(0, m.index - 10), m.index);
      if (NOT_AGE.test(m[0]) || /^\s*(?:[가-힣]{0,4}\s?)?(?:근무|거주|노후|재직|실적|유지)/.test(after) || /(?:최근|인증\s?후|근무|거주)\s*$/.test(before)) continue;
      if (s.pref || PREF_NEAR.test(after)) continue;
      const operate = /영업|운영|경력/.test(m[1]) || re === AGE_RES[2] || /^\s*(?:정상|영업|운영)/.test(after);
      out.push({ seg: s, index: m.index, text: m[0].trim().replace(/(이상|이내|이하|미만|초과|경과)[의인]$/, '$1'), n: +m[2], unit: m[3] === '년' ? '년' : '개월', op: m[4], ...(m[5] ? { n2: +m[5], unit2: m[6], op2: m[7] } : {}), operate });
      t = blank(t, m.index, m[0].length);
    }
  }
  return out;
}

function ageOk(x, year, base) {
  const born = [`${year}-01-01`, `${year}-12-31`].map((d) => (d > base ? base : d));
  const test = (n, unit, op) => {
    const line = shiftDay(base, n, unit);
    const f = { 이내: (b) => b >= line, 이하: (b) => b >= line, 미만: (b) => b > line, 이상: (b) => b <= line, 경과: (b) => b <= line, 초과: (b) => b < line }[op];
    return anyOf(born.map((b) => (f(b) ? 'yes' : 'no')));
  };
  if (x.from) return anyOf(born.map((b) => (b >= x.from ? 'yes' : 'no')));
  if (x.to) return anyOf(born.map((b) => (b <= x.to ? 'yes' : 'no')));
  return allOf([test(x.n, x.unit, x.op), ...(x.n2 ? [test(x.n2, x.unit2, x.op2)] : [])]);
}

function judgeAge(ages, c, { notice, today, stages }, put) {
  if (!ages.length) return;
  const cond = quote([...new Set(ages.map((x) => x.text))].slice(0, 3));
  const q = clip(ages[0].seg.text, ages[0].index, ages[0].text.length);
  const extra = { label: '업력', branches: ages.map((x) => x.seg.branch) };
  const isMin = (x) => !!x.to || (/이상|초과|경과/.test(x.op ?? '') && !x.n2);
  const fy = Number(c.foundedYear);
  if (!c.foundedYear || !Number.isFinite(fy)) {
    if (c.stage === '예비창업' && stages.includes('예비')) put('참고', `업력 조건 ${cond} — 설립 전이라 예비창업자로 신청`, {});
    else if (c.stage === '예비창업' && ages.every(isMin)) put('부적합', `업력 조건 ${cond} — 이미 사업을 해 온 기업이 대상이고 회사는 설립 전입니다. ${q}`, { ...extra, short: '이미 사업 중인 기업 대상이에요 · 회사는 설립 전' });
    else if (c.stage === '예비창업') put('확인 필요', `업력 조건 ${cond} — 설립 전 회사가 신청 가능한지 확인`, extra);
    else put('확인 필요', `업력 조건 ${cond} — 회사 설립 연도가 비어 있음`, extra);
    return;
  }
  // 공고에 기준일이 있으면 그날로, 없으면 오늘로 센다
  const baseOf = (x) => { const b = baseDay(x.seg.text, notice); return b?.day ?? (b?.label === '공고일' ? notice?.applyStart : null) ?? today; };
  const oks = ages.map((x) => { const r = ageOk(x, fy, baseOf(x)); return x.operate && r === 'yes' ? 'unsure' : r; });
  const mins = oks.filter((_, i) => isMin(ages[i])), maxs = oks.filter((_, i) => !isMin(ages[i]));
  const ok = allOf([...(mins.length ? [anyOf(mins)] : []), ...(maxs.length ? [anyOf(maxs)] : [])]);
  const y = Number(today.slice(0, 4)) - fy, has = `회사는 ${fy}년 설립(업력 약 ${y}년)`;
  if (ok === 'yes') put('적합', `업력 조건 ${cond} — ${has}으로 해당`, extra);
  else if (ok === 'no') put('부적합', `업력 조건 ${cond} — ${has}으로 맞지 않습니다. ${q}`, { ...extra, short: `업력 조건(${ages[0].text})에 맞지 않아요 · ${fy}년 설립` });
  else if (ages.every((x) => x.operate)) put('확인 필요', `업력 조건 ${cond} — ${has}이지만 설립한 때와 실제 영업한 기간은 다를 수 있어 확인이 필요합니다. ${q}`, { ...extra, short: `영업 기간(${ages[0].text})을 확인하세요` });
  else if (new Set(oks).size > 1 && !oks.includes('unsure')) put('확인 필요', `업력 조건 ${cond} — 분야나 유형마다 기준이 다릅니다. ${has}이라 어느 기준이 적용되는지 확인이 필요합니다. ${q}`, { ...extra, short: '분야마다 다른 업력 기준을 확인하세요' });
  else put('확인 필요', `업력 조건 ${cond} — ${has}이라 정확한 설립일 확인이 필요합니다. ${q}`, { ...extra, short: `정확한 설립일로 업력(${ages[0].text})을 확인하세요` });
}

// ── 매출액: 단위를 원으로 바꿔 견준다. 연도·평균·증가율 조건은 입력한 매출 하나로 확정하지 않는다
const WON = '((?:\\d[\\d,.]*\\s*(?:조|억|천만|백만|만|천)?\\s*)+)\\s*원?';
const SALES_RE = new RegExp(`매출(?:액|실적|규모)?(?:이|은|\\s|\\([^)]*\\)|:|등이|기준)*${WON}\\s*(이상|이하|미만|초과|이내)(?:\\s*[~∼～,]?\\s*${WON}\\s*(이하|미만|이내))?`, 'g');
function toWon(s) {
  let sum = 0;
  for (const m of s.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(조|억|천만|백만|만|천)?/g)) sum += Number(m[1]) * ({ 조: 1e12, 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }[m[2]] ?? 1);
  return sum;
}
const wonText = (v) => (v >= 1e8 ? `${+(v / 1e8).toFixed(2)}억 원` : `${Math.round(v / 1e4).toLocaleString('ko-KR')}만 원`);

function judgeSales(segs, c, put) {
  const list = [];
  for (const s of segs) {
    if (s.co || s.pref) continue;
    const t = s.text.replace(/(\d)\s*천\s*만/g, '$1천만').replace(/(\d)\s*백\s*만/g, '$1백만');
    for (const m of t.matchAll(SALES_RE)) {
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 14);
      if (PREF_NEAR.test(after)) continue;
      const near = t.slice(Math.max(0, m.index - 24), m.index + m[0].length + 14);
      list.push({ s, t, m, lines: [[toWon(m[1]), m[2]], ...(m[3] ? [[toWon(m[3]), m[4]]] : [])].filter(([v, op]) => v > 0 || op === '초과'), out: /^[^.,;가능]{0,12}(?:제외|불가)/.test(after), period: /['‘’]?\d{2,4}\s?년|전년|직전|최근|평균|당기|결산/.test(near) });
    }
    const g = t.search(/매출[^.;]{0,24}(?:증가율|성장률|증가한|감소)/), k = t.search(/매출액?이?\s*기준\s*피보험자/);
    if (g >= 0 || k >= 0) list.push({ s, t, vague: g >= 0 ? '매출 증가율' : '피보험자 수에 따라 달라지는 매출', index: Math.max(g, k) });
  }
  if (!list.length) return;
  const rev = c.revenue === null || c.revenue === undefined || c.revenue === '' ? NaN : Number(c.revenue) * 1e8;
  const branches = list.map((x) => x.s.branch);
  const v = list.filter((x) => !x.vague);
  if (!v.length) { put('확인 필요', `${list[0].vague} 조건이 있지만 회사 정보에는 매출액 하나만 있어 계산할 수 없습니다. ${clip(list[0].t, list[0].index, 20)}`, { label: '매출액', short: `${list[0].vague} 조건을 확인하세요`, branches }); return; }
  const x0 = v[0], cond = x0.m[0].trim().replace(/\s+/g, ' ') + (x0.out ? ' 제외' : ''), q = clip(x0.t, x0.m.index, x0.m[0].length), extra = { label: '매출액', branches };
  if (!Number.isFinite(rev)) { put('확인 필요', `매출 조건 '${cond}' — 등록된 매출액이 없습니다. ${q}`, { ...extra, short: `매출 조건(${cond})을 확인하세요` }); return; }
  const res = v.map((x) => {
    let ok = allOf(x.lines.map(([w, op]) => (({ 이상: rev >= w, 초과: rev > w, 이하: rev <= w, 미만: rev < w, 이내: rev <= w })[op] ? 'yes' : 'no')));
    if (x.out) ok = ok === 'yes' ? 'no' : 'yes';
    // 연도가 정해진 매출은 입력값과 5배 넘게 차이 날 때만 결론을 낸다
    return x.period && x.lines.some(([w]) => w > 0 && rev > w / 5 && rev < w * 5) ? 'unsure' : ok;
  });
  const ok = anyOf(res), mine = wonText(rev);
  if (ok === 'yes') put('적합', `매출 조건 '${cond}' — 등록된 매출액은 ${mine}입니다.${x0.period ? ' 어느 해 매출을 보는지는 원문에서 확인하세요.' : ''}`, extra);
  else if (ok === 'no') put('부적합', `공고의 매출 조건은 '${cond}'이지만 등록된 매출액은 ${mine}입니다. ${q}`, { ...extra, short: `매출 조건(${cond})에 맞지 않아요` });
  else put('확인 필요', `매출 조건 '${cond}' — 등록된 매출액은 ${mine}이지만 ${x0.period ? '어느 해 매출인지 입력돼 있지 않아' : '기준이 여러 개라'} 확인이 필요합니다. ${q}`, { ...extra, short: `매출 조건(${cond})을 확인하세요` });
}

// ── 지역: 태그·공고명으로 정한 지역에, 지원대상 문장의 '소재·사업장·이전 예정'을 더해 본다
const OPEN_ALL = /(?:소재지|지역)\s?(?:에\s?)?(?:제한|구분|관계)\s?없이|도내\s?[ㆍ·,\/]?\s?외\s?(?:기업|소재)|전국(?:의)?\s?(?!적)(?:(?!박람회|대회|행사|전시)[^.;]){0,18}?(?:기업|업체|기관|소상공인)|전국\s?소재|지역\s?제한\s?(?:이\s?)?없|이외\s?지역도|관내\s?[ㆍ·,/]\s?외/;
const OPEN_MOVE = /타\s?지역\s?(?:기업|업체|거주)|(?<!기술\s?|기술을\s?|기술의\s?)이전\s?(?:\(예정\)|예정|희망|확약|계획|을\s?\(예정\)|\/\s?설립)|로\s?이전|(?:외|관외)(?:에)?\s?소재|관외의\s?경우|신설,?\s?(?:이전|증설)/;
const SITE_ALT = /사업장|공장|연구소|지사|지점|영업소|입주|이전|신설|증설|창업을\s?희망|창업\s?예정/;
const HQ_ONLY = /본사와\s?공장이?\s?모두|주\s?사업장|주된\s?(?:사업장|사무소)(?!\s?\([^)]*\)?\s?또는)/;
const CITY = /(?<![가-힣])([가-힣]{2,3})(?:시|군)(?=\s?(?:에|로|내|관내|소재|지역)(?:\s|$|ㆍ))/g;
const NOT_CITY = /^(?:도|대도|신도|중소도|해당|대상|관할|인접|특례|광역|특별|동|수시|즉|일|표|필요|개|당|실|거주|타)$/;

// 다른 시·도 공고에서 본사가 아니어도 되는지: 지사·공장·사업장·연구소가 그 지역에 있으면 된다고 적힌 경우만 찾는다
const SITE = '(?:지사|지점|분점|대리점|공장|연구소|사업장|영업소|사업소)';
const AREA = '(?:[가-힣]{1,5}(?:시|도|군|구)|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|관내|도내|시내|수도권|지역|특구)(?!시?민|도민)';
const HOLD = '(?:소재|위치|둔|두고|두었|두거나|(?<!고\\s?)있(?:는|고|으|어야|거나)|보유|운영|소유|등록|가동)';
const SITE_RES = [
  new RegExp(`${AREA}(?:\\s?관내|\\s?내)?(?:에|의)?\\s?[^.;※]{0,16}?${SITE}[^.;※]{0,16}?${HOLD}`), // '대구에 사업장을 둔'
  new RegExp(`${SITE}[^.;※]{0,20}?${AREA}[^.;※]{0,12}?${HOLD}`), // '본사 또는 공장이 강원도에 소재'
  new RegExp(`(?:소재|위치|기업|기관)[^.;※()]{0,8}\\((?=[^)]*(?:본사|본점|,|또는|ㆍ))[^)]*${SITE}[^)]*\\)`), // '천안 소재(본사, 공장, 지점 등)'
  new RegExp(`(?:본사|본점|주사무소)(?:\\([^)]*\\))?\\s?(?:또는|혹은|,|ㆍ|·|\\/)[^.;※]{0,16}?${SITE}`),
];
// 본사가 꼭 그 지역에 있어야 하는 표현은 지우고 남은 문장에서 찾는다
const HQ_MUST = /주민등록[^.;※]{0,18}(?:및|와|과)\s?사업장[^.;※]{0,8}|사업장\s?\(종된\s?사업장\s?제외\)|(?:본사|본점|주사무소)(?:\s?\([^)]*\))?\s?(?:와|과|및)\s?(?:주\s?)?(?:사업장|공장)[^.;※]{0,12}|(?:주\s?사업장|주된\s?사업장|종된\s?사업장\s?제외)(?!\s?\()|사업자등록증\s?상(?:의)?\s?(?:사업장\s?)?(?:소재지|주소)|사업자등록증[^.;※]{0,6}사업장\s?소재지|사업장\s?(?:소재지|주소)(?:가|는)?[^.;※]{0,14}(?:사업자등록증|등기부)/g;
// '속초시에 사업장을 둔 소상공인'처럼 소상공인만 받으면서 영업장 위치 하나만 정한 공고: 등록 소재지가 곧 그 영업장이므로 대안이 있다고 보지 않는다
const ONLY_SMALL = (t) => /소상공인/.test(t) && !/(?<!재해)중소기업(?!기본법|협동조합|청|\s?확인서|현황)|(?<!중)소기업(?!\s?확인서)|중견|기업체/.test(t) && !/본사|본점|주사무소|지사|지점|분점|연구소|(?<!미만의?\s?)공장/.test(t);
function otherSite(target, anySize = false) { // anySize: 추가 사업장이 등록된 회사는 영업장 위치만 정한 공고도 견줄 수 있다
  if (!anySize && ONLY_SMALL(target)) return null;
  const bare = target.replace(/-\s/g, '; ').replace(/(?:해외|현지)[^.;]{0,6}(?:지사|지점|법인)/g, (m) => ' '.repeat(m.length)).replace(HQ_MUST, (m) => ' '.repeat(m.length)).replace(/부설\s?연구소(?=[^.;※]{0,8}(?:보유|설립))/g, (m) => ' '.repeat(m.length));
  for (const re of SITE_RES) {
    const m = bare.match(re);
    if (m && !PREF_NEAR.test(target.slice(m.index + m[0].length, m.index + m[0].length + 14))) return { index: m.index, length: m[0].length, types: siteTypes(bare, m.index, m[0].length) };
  }
  return null;
}

// ── 추가 사업장(본사 외): 회사 정보의 extraSites { status: 'yes'|'no'|'unknown', list: [{ type, sido, sigungu }], complete }
// 없으면 '미입력'. complete는 '추가 사업장을 모두 등록했다'고 확인한 경우만 true이며, 그때만 목록에 없다는 것을 근거로 쓴다
const SITE_KINDS = [['공장', /공장/], ['연구소', /연구소/], ['지점', /지사|지점|분점|대리점/], ['영업소', /영업소|사업소/]];
const BRANCH = { 지사: '지점' }; // 지사와 지점은 같은 것으로 본다
// 공고가 허용하는 사업장 유형. any: '사업장'처럼 유형을 가리지 않음 · etc: '등'이 붙어 다른 유형도 될 수 있음
function siteTypes(bare, i, len) {
  const from = Math.max(...['.', ';', '※'].map((x) => bare.lastIndexOf(x, i - 1))) + 1, rest = bare.slice(i + len).search(/[.;※]/);
  const text = bare.slice(from, rest < 0 ? undefined : i + len + rest);
  const inner = [...text.matchAll(/사업장\s?\(([^)]*)\)/g)].find((m) => SITE_KINDS.some(([, re]) => re.test(m[1]))); // '사업장(본사 또는 공장)'이면 괄호 안이 진짜 조건
  const t = inner ? inner[1] : text;
  return { any: !inner && /사업장/.test(t), etc: /(?:지사|지점|분점|대리점|공장|연구소|영업소|사업소)\s?등/.test(t), kinds: SITE_KINDS.filter(([, re]) => re.test(t)).map(([k]) => k), text };
}
const fitsType = (types, type) => (types.any || types.kinds.includes(BRANCH[type] ?? type) ? 'yes' : types.etc || type === '기타' ? 'maybe' : 'no');
const cityName = (x) => { const t = String(x ?? '').trim(); return t.length > 2 ? t.replace(/(?:시|군|구)$/, '') : t; };
const SIDO_LIST = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
// 공고가 정한 지역: 시·도(여럿일 수 있음)와 시·군·구. 광역시의 구는 공고명에서만 읽는다
function placeOf(rg, title, sigungu) {
  const tag = String(title ?? '').match(/^\s*\[([^\]]+)\]/)?.[1] ?? '';
  const sidos = SIDO_LIST.filter((x) => tag.includes(x));
  const gu = String(title ?? '').match(/^\s*\[[^\]]+\]\s*([가-힣]{1,5}(?:시|군|구))(?=\s)/)?.[1];
  return { sidos: sidos.includes(rg.sido) ? sidos : [rg.sido], city: sigungu ?? rg.sigungu ?? gu ?? null };
}
const siteName = (x) => `${[x.sido, x.sigungu].filter(Boolean).join(' ')} ${x.type}`;
// 등록한 추가 사업장으로 지역 조건을 채우는지: ok yes|no|maybe|unset
function siteState(c, place, types) {
  const x = c.extraSites, list = Array.isArray(x?.list) ? x.list : [];
  if (x?.status === 'no') return { ok: 'no' };
  if (x?.status !== 'yes' || !list.length) return { ok: 'unset' };
  const near = list.filter((s) => place.sidos.includes(s.sido) && (!place.city || !s.sigungu || cityName(s.sigungu) === cityName(place.city)));
  const sure = near.filter((s) => (!place.city || s.sigungu) && fitsType(types, s.type) === 'yes');
  if (sure.length) return { ok: 'yes', site: sure[0], near };
  const maybe = near.find((s) => fitsType(types, s.type) !== 'no');
  if (maybe) return { ok: 'maybe', site: maybe, near };
  return { ok: x.complete === true ? 'no' : 'unset', near, listed: true };
}
// 사업장이 없어도 신청할 수 있는 길: 옮기거나 새로 둘 예정, 입주, 대표자 주소지
const FUTURE = /둘\s?예정|두려는|(?:이전|신설|증설|설립|설치|개설|창업|입주|유치)\s?(?:을|를|이)?\s?(?:완료\s?)?\(?\s?(?:예정|계획|희망|확약|하려|하고자|할\s|후)|(?:신설|이전),?\s?(?:이전|증설|신설)|입주|투자\s?(?:진행|예정|계획)/;
const HOME_ALT = /(?:주소지?|거주지?|주민등록[^.;※]{0,12})(?:를|가|에)?\s?(?:또는|혹은|이거나)|(?:또는|혹은)\s?[^.;※]{0,8}(?:거주|주소지)/;
const HQ_WORD = /본사|본점|주사무소|주된\s?사무소|주\s?사업장|주된\s?사업장|종된/;
// 사업장이 그 도시에 있다는 것만으로는 알 수 없는 조건: 산업단지·특구 같은 정해진 구역, 운영 기간
const ZONE = /특구|단지|지구|구역|자유무역|클러스터/;
const SINCE = /\d+\s?(?:개월|년)\s?(?:이상|이전|경과)/;

// 지역 제한의 근거가 공고명 속 장소 이름이나 운영기관 위치뿐인 공고: 전국 태그가 붙어 있고, 요약에도 지역 자격이 없으면 제한이 있다고 단정하지 않는다
const LONG_SIDO = { 충북: '충청북도', 충남: '충청남도', 전북: '전북특별자치도|전라북도', 전남: '전라남도', 경북: '경상북도', 경남: '경상남도' };
function weakRegion(notice, rg, title, text) {
  if (/^\s*\[/.test(title) || !Array.isArray(notice?.hashtags) || SIDO_LIST.filter((x) => notice.hashtags.includes(x)).length < 15) return false;
  const names = [rg.sido, LONG_SIDO[rg.sido], rg.sigungu].filter(Boolean).join('|');
  const asked = new RegExp(`(?:${names})(?!에서)[^.;※\\s]{0,8}\\s?(?:관내|내\\s|소재|위치|거주|주소|지역\\s?(?:내|기업|소재|업체)|에\\s?(?:본사|사업장|공장|주소|소재|주민)|(?:중소|중견|창업|소재\\s?)?(?:기업|업체|소상공인|창업자|청년|농업인|예술인|시민|도민))|관내|도내|(?:우리|당해|해당)\\s?(?:시|도|군|구|지역)|지역\\s?(?:기업|업체|소상공인)|타\\s?지역|이전`);
  return !asked.test(text);
}

function regionNote(rg, c, target, title) {
  if (rg.scope === '전국' || !c.sido) return null;
  // 공고명이 '[서울ㆍ인천ㆍ경기]'처럼 여러 시·도를 적은 경우
  const list = String(title ?? '').match(/^\s*\[([^\]]+)\]/)?.[1].split(/[ㆍ·,\/]/).map((x) => x.trim()) ?? [];
  if (list.length > 1 && list.includes(c.sido)) return { kind: 'listed', q: list.join('·') };
  const all = target.match(OPEN_ALL);
  if (all) return { kind: 'all', q: clip(target, all.index, all[0].length) };
  let sigungu = rg.scope === '시군' ? rg.sigungu : null;
  if (rg.scope === '시도' && rg.sido === c.sido && c.sigungu) {
    const cities = [...target.matchAll(CITY)].filter((m) => !NOT_CITY.test(m[1]) && !new RegExp(`${m[0]}\\s?(?:등|이외)`).test(target)).map((m) => m[1]);
    if (cities.length && !cities.includes(c.sigungu)) sigungu = cities[0];
  }
  const move = target.match(OPEN_MOVE);
  const far = rg.sido !== c.sido;
  if (!far && (!sigungu || !c.sigungu || sigungu === c.sigungu)) return null;
  const at = placeOf(rg, title, sigungu), has = c.extraSites?.status === 'yes';
  const site = far && c.stage === '예비창업' && !has ? null : otherSite(target, has); // 설립 전이면 지사·공장이 있을 수 없다
  const st = siteState(c, at, site?.types ?? { any: true, etc: false, kinds: [] });
  const q = site ? clip(target, site.index, site.length) : '';
  const open = [target.match(FUTURE), target.match(HOME_ALT)].find(Boolean);
  if (site && st.ok === 'yes') {
    const more = site.types.text.match(ZONE) ?? site.types.text.match(SINCE);
    return more ? { kind: 'siteMore', site: st.site, more: more[0], q } : { kind: 'siteOk', site: st.site, q };
  }
  if (move) return { kind: 'move', ...(far ? {} : { sigungu }), q: clip(target, move.index, move[0].length) };
  // 그 지역에 등록한 사업장은 있지만, 유형이 애매하거나 공고에 '소재'라고만 적혀 있는 경우. 본사를 요구하는 공고는 사업장으로 대신하지 않는다
  if (st.ok === 'maybe' || (st.ok === 'yes' && !HQ_WORD.test(target))) return { kind: 'siteMaybe', site: st.site, q: q || clip(target, 0, 24) };
  // '(수요기업) … (제조기업) …'처럼 신청 유형이 나뉘고, 사업장 조건이 뒤쪽 유형에만 적힌 경우
  const types = [...target.matchAll(/\([가-힣 ]{2,10}(?:기업|유형|형)\)\s?-/g)];
  const other = site && types.length > 1 && types[0].index < 3 && site.index > types[1].index;
  if (site && st.ok === 'no' && other && !open) return { kind: 'siteOpen', type: true, q, listed: st.listed };
  if (site && st.ok === 'no') return open ? { kind: 'siteOpen', q: clip(target, open.index, open[0].length), listed: st.listed } : { kind: 'siteNo', q, listed: st.listed, near: st.near?.[0] };
  if (far) return site ? { kind: 'far', q, listed: st.listed } : null;
  const hq = target.match(HQ_ONLY), alt = target.match(SITE_ALT);
  if (alt && !(hq && !/또는|입주/.test(target)) && !(st.ok === 'no' && !open)) return { kind: 'site', sigungu, q: clip(target, alt.index, alt[0].length), listed: st.listed };
  const place = target.match(new RegExp(`${sigungu}(?:시|군)?\\s?(?:관내|내|에|소재|중소|지역|\\S{0,4}기업)|관내|소재`));
  if (place && !PREF_NEAR.test(target.slice(place.index, place.index + 24))) return { kind: 'only', sigungu, q: clip(target, place.index, place[0].length) };
  return { kind: 'unknown', sigungu };
}

// ── 업종 사전: 공고에서 '누가 신청하는지'를 나타낼 때만 조건으로 본다
// kind — make: 제조업, goods: 그 업종 회사가 아니면 해당하기 어려운 것, field: 다른 업종 회사도 하고 있을 수 있는 분야(회사 정보만으로 단정하지 않음)
const SECTORS = [
  { name: '제조업', kind: 'make', words: ['제조중소기업', '중소제조기업', '중소제조업', '제조 중소기업', '중소 제조기업', '제조 중소', '제조전문기업', '제조기업', '제조 기업', '제조업체', '제조업종', '제조업', '뿌리기업', '뿌리산업', '소공인', '공장등록을 필한', '공장등록을 완료', '공장등록된', '공장등록증'], companyWords: ['제조', '생산', '가공', '제작'] },
  { name: '건설', kind: 'goods', words: ['건설기계', '건설기술', '종합건설', '전문건설', '건설업', '건설', '건축'], companyWords: ['건설', '건축', '토목', '시공'] },
  { name: '유통·판매', kind: 'goods', words: ['도매 및 소매', '도ㆍ소매', '도소매', '유통기업', '유통업'], companyWords: ['소매', '도매', '판매', '유통'] },
  { name: '제약·바이오', kind: 'goods', words: ['제약바이오', '바이오', '제약', '의약품', '신약', '재생의료'], companyWords: ['바이오', '제약', '의약'] },
  { name: '의료·헬스케어', kind: 'field', words: ['디지털헬스케어', '디지털헬스', '디지털 헬스', '디지털 헬스케어', '헬스케어', '의료기기', '전자약', '슬립테크', '의료'], companyWords: ['의료', '헬스케어'] },
  { name: '뷰티·화장품', kind: 'goods', words: ['뷰티', '화장품', '미용', '코스메틱'], companyWords: ['뷰티', '화장품', '미용'] },
  { name: '패션·섬유·주얼리', kind: 'goods', words: ['섬유', '패션', '의류', '주얼리', '보석', '신발', '봉제', '가죽'], companyWords: ['섬유', '패션', '의류', '주얼리', '귀금속', '신발', '봉제'] },
  { name: '콘텐츠·방송', kind: 'field', words: ['콘텐츠', '드라마', '애니메이션', '웹툰', '게임', '영화', '방송프로그램', '출판', '공연'], companyWords: ['콘텐츠', '게임', '방송', '영상', '출판', '미디어', '애니메이션', '웹툰'] },
  { name: '관광·숙박', kind: 'goods', words: ['여행사', '여행업', '관광사업', '관광업', '관광', '숙박'], companyWords: ['여행', '관광', '숙박', '호텔'] },
  { name: '반도체·디스플레이', kind: 'field', words: ['반도체', '디스플레이', '팹리스'], companyWords: ['반도체', '디스플레이'] },
  { name: '자동차 정비', kind: 'goods', words: ['정비업체', '자동차 정비', '자동차정비'], companyWords: ['정비'] },
  { name: '자동차·모빌리티', kind: 'field', words: ['자동차부품', '자동차 부품', '자동차', '모빌리티', '전장부품', '조선산업', '조선업', '조선해양'], companyWords: ['자동차', '모빌리티', '전장', '조선'] },
  { name: '로봇', kind: 'field', words: ['로봇'], companyWords: ['로봇'] },
  { name: '에너지·환경', kind: 'field', words: ['재생에너지', '신재생', '에너지', '환경산업', '환경기업', '환경분야', '환경기술', '이차전지', '배터리', '수소', '석유개발', '광물자원', '폐기물'], companyWords: ['에너지', '환경', '배터리', '이차전지', '폐기물'] },
  { name: '소재·부품·금속', kind: 'field', words: ['소재ㆍ부품ㆍ장비', '소재·부품·장비', '소재부품', '소부장', '금형', '철강', '금속', '캐스팅', '세라믹', '탄소소재', '알루미늄'], companyWords: ['소재', '부품', '금형', '금속', '철강', '세라믹'] },
  { name: '방산·항공우주', kind: 'field', words: ['방위산업', '방산기업', '방산업체', '방산분야', '방산 분야', '방산물자', '무기체계', '국방부', '국방기술', '국방 분야', '국방벤처', '항공', '우주', '드론'], companyWords: ['방산', '방위', '항공', '우주', '드론'] },
  { name: '핀테크', kind: 'field', words: ['핀테크'], companyWords: ['핀테크'] },
  { name: '전파·방송통신', kind: 'field', words: ['전파ㆍ방송', '전파', '방송통신'], companyWords: ['전파', '통신'] },
  { name: '위치정보', kind: 'field', words: ['위치정보', '위치기반'], companyWords: ['위치'] },
  { name: '양자', kind: 'field', words: ['양자컴퓨터', '양자기술', '양자산업'], companyWords: ['양자'] },
  { name: '농기자재·축산', kind: 'goods', words: ['농기자재', '농기계', '농산업', '축산물', '축산', '도축', '집유'], companyWords: ['농기계', '농자재', '축산', '비료', '사료'] },
  { name: '가구·목재', kind: 'goods', words: ['가구제조', '가구 제조', '가구산업', '가구기업', '가구소공인', '목재'], companyWords: ['가구', '목재'] },
  { name: '물류·운송', kind: 'goods', words: ['물류기업', '물류업', '운수업', '운송업', '화물운송'], companyWords: ['물류', '운송', '운수', '택배'] },
  // '공예분야 기관/기업/공방'처럼 신청 자격으로 쓰인 때만 본다(공예 행사·품목·관심은 조건으로 보지 않는다). 업종이 달라도 부적합으로 단정하지 않는다(field)
  { name: '공예', kind: 'field', whoOnly: true, words: ['공예'], companyWords: ['공예'] },
];
// 앱의 넓은 업종 묶음(농식품 등)보다 먼저 보는 업종. near: 비슷해서 다르다고 단정하지 않을 회사 업종 낱말
const SECTORS_FIRST = [
  { name: '바이오헬스', kind: 'field', words: ['바이오헬스'], companyWords: ['바이오', '제약', '의료', '헬스케어'] },
  { name: '반려동물', kind: 'goods', words: ['반려동물 식품', '반려동물용품', '반려동물'], companyWords: ['반려동물', '애완'] },
  { name: '수산식품', kind: 'goods', words: ['수산식품', '수산가공'], companyWords: ['수산'], near: ['식품'] },
];
const AI_WORDS = ['인공지능', 'AI'];
// 업종 묶음을 읽는 순서대로 한 번만 만들어 둔다(공고마다 다시 만들면 느리다)
const groupCache = new WeakMap();
const wordRe = (words) => new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)');
function sectorGroups(R, topics) {
  if (groupCache.has(R)) return groupCache.get(R);
  const legacy = (R.industries ?? []).map((g) => ({ ...g, legacy: true, words: g.name === 'ICT·SW' ? (g.words ?? []).filter((w) => !AI_WORDS.includes(w)) : g.words ?? [] }));
  const AI = { name: '인공지능', kind: 'field', ai: true, words: AI_WORDS, companyWords: AI_WORDS };
  const list = [...topics, ...SECTORS_FIRST, ...SECTORS.filter((g) => g.kind === 'make'), ...legacy, AI, ...SECTORS.filter((g) => g.kind !== 'make')]
    .map((g) => ({ ...g, sorted: [...(g.words ?? [])].sort((a, b) => b.length - a.length), any: wordRe(g.words ?? []) }));
  list.any = wordRe(list.flatMap((g) => g.sorted));
  groupCache.set(R, list);
  return list;
}
// 낱말 뒤가 '…기업·업체·분야'로 이어지면 신청 자격, '도입·활용·필요·희망'이 끼면 관심사일 뿐이다
const WHO = /^(?!용)(?:\([^)]*\))?[^.;:“”]{0,22}?(?:관련|기업|업체|업소|소공인|사업자|업자|영위|업종|종사|전문|스타트업|분야|산업|개발사|제조사|기관|업(?=[\s,ㆍ·)]|$))/;
const NEED = /도입|(?<!재)(?:활용|사용|이용)|필요|전환|적용|접목|구축|위한|통한|통해|기반|혁신|교육|훈련|정책|지원(?!\s?대상)/;
const WANT = /희망|관심|진출하려|진입|예정|준비|계획/;
const ITEM_SEG = /^(?:\(?\s?)?(?:주요\s?|전시\s?|지원\s?|해당\s?|신청\s?|모집\s?|중점\s?|사업\s?|참가\s?)?(?:대상\s?)?(?:품목|분야|업종|제품)[^:：]{0,6}[:：)]/;
const EVENT = /^[^.;]{0,24}?(?:전시회|박람회|컨소시엄|시장개척단|산업전|한국관|엑스포|EXPO|Expo)/;
const ANY_BIZ = /업종\s?(?:에\s?)?(?:제한\s?(?:이\s?)?없|무관|관계\s?없|상관\s?없)|(?:^|[\s(])전\s?업종|비제조업/;

// 공고 문장에서 업종 낱말이 어떤 뜻으로 쓰였는지: 'who' 신청 자격 | 'item' 품목·행사 | 'want' 희망·관심 | null 단순 언급
const NOT_PREFIX = { 공예: /한국$/, 공연: /공$/, SW: /SX$/, 제조업: /비$/, 수산: /[농축]$/, 수산식품: /농$/, 축산: /농림?$/, 축산물: /농$/ }; // '공공연구기관'의 '공연'처럼 다른 낱말의 일부
const NOT_NEEDED = /^[^.;]{0,16}(?:연관|관련|관계|상관)이?\s?없/; // '화장품 제조와 연관이 없어도 신청 가능'
const isPart = (text, i, word) => NOT_PREFIX[word]?.test(text.slice(0, i)) || /^객/.test(text.slice(i + word.length)) || NOT_NEEDED.test(text.slice(i + word.length));
function sectorRole(text, i, len) {
  const after = text.slice(i + len);
  if (/^\s?(?:을|를)?\s?(?:수출|생산|취급)/.test(after) && /^[^.;]{0,45}(?:업체|기업|사업자)/.test(after)) return 'who';
  if (ITEM_SEG.test(text)) return 'item';
  if (EVENT.test(after)) return 'item';
  // '첨단소재부품산업(지능형로봇ㆍ제조장비 등) 관련 기업'의 괄호 안 설명은 건너뛰고 본다
  const m = after.match(WHO) ?? after.replace(/^([^()]{0,12})\([^()]*\)/, '$1').match(WHO);
  if (!m) return /기업|업체|업종|업$|업체$/.test(text.slice(i, i + len)) ? 'who' : null;
  if (/도입|(?<!재)(?:활용|이용)|전환/.test(m[0])) return null; // 'AI 도입을 희망하는 기업'은 AI 회사가 아니라 쓰려는 회사
  if (WANT.test(m[0])) return 'want';
  return NEED.test(m[0]) ? null : 'who';
}

// ── 그 밖의 필수 자격: 회사 정보에 없으므로 찾으면 '확인 필요'
// '채용할 사람의 보험 가입'이나 '가입자 명부 기준'이 아니라, 신청 기업이 지금 가입해 있어야 하는 표현만
const INSURED = /(?:고용|산재|산업재해보상|4대\s?(?:사회)?)\s?보험(?:법)?\s?[」』'’]?\s?(?:에|을)?\s?(?:의무\s?)?가입(?:된|한|하고|하여|되어|\s?사업장|\s?기업|\s?업체|\s?소상공인|\s?중소)|4대\s?보험\s?사업장/;
const QUALS = [
  ['특허 등 지식재산권 보유', /(?:특허(?:권|기술)?|실용신안권?|디자인권|상표권|지식재산권?|품종보호권|저작권)[^.;※]{0,26}(?:보유|등록된|출원)|(?:등록된|출원)[^.;]{0,6}특허/, '특허 등 지식재산권 보유가 필요한데 기업정보에서 확인할 수 없습니다.', '특허 등 지식재산권이 있는지 확인하세요'],
  ['기업부설연구소·연구전담부서', /(?:부설\s?연구소|전담\s?부서)[^.;※]{0,12}보유/, '기업부설연구소(또는 연구개발전담부서) 보유가 필요한데 기업정보에서 확인할 수 없습니다.', '기업부설연구소가 있는지 확인하세요'],
  ['컨소시엄 구성', /컨소시엄/, '여러 기업·기관이 함께 신청하는 컨소시엄 구성이 필요한 사업입니다.', '함께 신청할 기업·기관(컨소시엄)이 필요해요'],
  ['공급기업 등록', /공급\s?기업[^.;]{0,24}(?:등록|Pool|풀)/i, '공급기업으로 등록되어 있어야 하는 조건이 있습니다.', '공급기업 등록 여부를 확인하세요'],
  ['수출 실적·수출 기업', /수출\s?(?:실적|계약|중(?:이|인)|기업|업체|중소|애로|\(예정\))|수출(?:하는|한)\s?[^.;]{0,8}기업|수출\s?관련[^.;]{0,16}기업|무역\s?종사|직수출/, '수출하고 있거나 수출 실적이 있는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '수출 실적이 있어야 하는지 확인하세요'],
  ['수입 실적·계획', /수입(?:계획|한\s?기업|업체|조달)/, '수입 실적이나 수입 계획이 필요한데 기업정보에서 확인할 수 없습니다.', '수입 실적·계획 조건을 확인하세요'],
  ['결산 재무제표·거래 실적', /(?:재무제표|거래\s?실적|거래\s?이력)[^.;※]{0,24}보유/, '여러 해의 결산 재무제표나 거래 실적이 필요한데 기업정보에서 확인할 수 없습니다.', '재무제표·거래 실적 조건을 확인하세요'],
  ['채권 등 발행', /(?:채권|사채|증권)(?:을|를)?\s?발행\s?(?:\(예정\))?\s?(?:한|하는|하려는|예정(?:인)?)?\s?(?:중소|중견)?\s?(?:기업|업체|회사)/, '채권을 발행하는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '채권을 발행하는 기업만 되는지 확인하세요'],
  ['정해진 활동 수행', /(?:활동|연구개발|업무|사업화|훈련)(?:을|를)\s?(?:수행|진행)(?:하고\s?있는|하는|한|중인)\s?[^.;]{0,8}(?:기업|업체|중소|중견|기관)/, '공고가 정한 활동을 이미 하고 있어야 하는데 기업정보에서 확인할 수 없습니다.', '공고가 정한 활동을 하고 있는지 확인하세요'],
  ['관련 실적', /(?:납품|판매|시공|수주|수행|개발|생산|운영|사업화|공급|제작|계약|도입)\s?실적(?:을|이|을\s?보유|이\s?있)?\s?[^.;※]{0,14}(?:있는|있어야|보유|이상|증빙|갖춘)/, '관련 분야의 실적이 있어야 하는데 기업정보에서 확인할 수 없습니다.', '필요한 실적이 있는지 확인하세요'],
  ['신용점수·신용등급', /(?:NCB|KCB|NICE|신용\s?평점|신용\s?점수|신용\s?(?:평가)?\s?등급)/, '신용점수나 신용등급 조건이 있는데 기업정보에서 확인할 수 없습니다.', '신용점수·등급 조건을 확인하세요'],
  ['사용량 기준', /사용량[^.;]{0,6}\d[\d,]*\s?[A-Za-z가-힣]{1,6}\s?(?:이상|초과)/, '정해진 사용량을 넘는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '사용량 기준에 드는지 확인하세요'],
  ['피해·분쟁 상황', /피해(?:를\s?입은|를\s?본)?\s?(?:소상공인|중소기업|기업|업체)|분쟁\s?(?:\([^)]*\))?\s?(?:이|중)\s?(?:있는|인)/, '정해진 피해나 분쟁을 겪고 있는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '공고가 정한 피해·분쟁 상황에 해당하는지 확인하세요'],
  ['성과공유 도입', /성과\s?공유\s?(?:제\s?)?(?:를\s?)?(?:도입\s?)?(?:한\s?)?(?:기업|업체)/, '성과공유제를 도입한 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '성과공유제를 도입했는지 확인하세요'],
  ['연구·장비 개발 분야', /(?:연구|장비)\s?개발\s?(?:관련|분야)\s?(?:의\s?)?(?:중소|중견)?\s?(?:기업|업체)/, '연구개발·장비개발을 하는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '연구·장비 개발 기업만 되는지 확인하세요'],
  ['자료 구비', /자료[^.;]{0,30}구비(?:되어\s?있는|한|하고)/, '정해진 근거자료를 미리 갖추고 있어야 하는데 기업정보에서 확인할 수 없습니다.', '필요한 근거자료가 있는지 확인하세요'],
  ['정해진 소재·제품 활용', /(?:소재|원료|제품|물질)(?:을|를)\s?활용한\s?(?:제품|식품)/, '공고가 정한 소재나 제품을 활용하는 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '공고가 정한 소재·제품을 쓰는지 확인하세요'],
  ['보험 가입', INSURED, '고용보험·산재보험 등에 가입되어 있어야 하는데 기업정보에 가입 여부가 없습니다.', '고용·산재보험에 가입했는지 확인하세요'],
  ['투자 유치 실적', /투자(?:를|\s)?\s?(?:유치|받은)[^.;]{0,8}(?:실적|한\s|완료|기업|이력)/, '투자 유치 실적이 필요한데 기업정보에서 확인할 수 없습니다.', '투자 유치 실적 조건을 확인하세요'],
  ['다른 사업 참여·선정 이력', /협약을?\s?(?:체결|완료)|선정(?:된\s?)?(?:기업|사업자)|지정(?:된\s?)?기업(?!부)|졸업\s?기업|이수한|수료한|임치한|추천한|인증을\s?(?:받은|획득한)|인증\s?(?:보유|획득)\s?기업|(?:기업|제품)으로\s?지정된|수행\s?경험/, '먼저 받은 선정·협약·인증이나 수행 경험이 필요한데 기업정보에서 확인할 수 없습니다.', '앞선 선정·협약·인증이 필요한지 확인하세요'],
  ['농업·어업경영체 등록', /(?:농업|어업|농어업)\s?경영(?:체|정보)/, '농업(어업)경영체 등록이 필요한데 기업정보에서 확인할 수 없습니다.', '농업경영체 등록이 있는지 확인하세요'],
  ['허가·신고·등록', /(?:허가|인가|면허|신고|등록)(?:를|을)?\s?(?:득한|받은|필한|한\s?(?:자|업체|업소|기업))/, '관련 허가·등록이 필요한데 기업정보에서 확인할 수 없습니다.', '필요한 허가·등록이 있는지 확인하세요'],
  ['기관과의 거래·입주·회원 관계', /(?:와|과)\s?(?:거래|협력)[ㆍ·\s]?(?:협력)?\s?중인|회원사|입주(?:\([^)]*\))?\s?(?:기업|업체)|협력\s?기업\s?(?:및|또는)|모기업/, '특정 기관과의 거래·입주·회원 관계가 필요한데 기업정보에서 확인할 수 없습니다.', '입주·거래·회원 조건에 드는지 확인하세요'],
  ['시설·설비 보유', /(?:생산\s?(?:설비|시설|라인)|제조\s?(?:설비|시설))(?:을|를)?\s?(?:직접\s?|자체\s?)?(?:보유|소유|갖춘|갖추고)|(?:설비|시설|기기|냉동기|배출구|공정|인프라|장비|점포|쇼핑몰|스마트스토어|홈페이지)[^.;※]{0,22}(?:설치[ㆍ·]?\s?운영하|운영\s?(?:중|하고)|부착한|부착하고|부착해야|보유(?:한|하고))/, '정해진 시설·설비(또는 판매 공간)를 가지고 있어야 하는데 기업정보에서 확인할 수 없습니다.', '필요한 시설·설비가 있는지 확인하세요'],
  ['정해진 제품·품목 보유', /(?:해당하는|적합한)\s?(?:제품|물품)(?:\s|$|※)|(?:제품|상품|물품|품목)(?:을|를)?\s?(?:직접\s?)?(?:(?:개발|생산|제조|판매)[ㆍ·,\s]?)*(?:생산|제조|판매)\s?(?:\([^)]*\)\s?)?하는|(?:제품|상품|물품|품목)(?:을|를)?\s?(?:보유한|보유\s?(?:중소|중견|소상공인|벤처)?\s?(?:기업|업체))|콘텐츠[^.;]{0,20}보유|(?:물자|장비류|물품)[^.;]{0,6}관련\s?업체/, '공고가 정한 제품·품목이 있어야 하는데 기업정보에서 확인할 수 없습니다.', '공고가 정한 제품이 있는지 확인하세요'],
  ['특정 기술·역량 보유', /(?:기술|역량|파이프라인|경험)(?:을|를)?\s?(?:등을\s?)?(?:보유|갖춘)|신기술을\s?지정/, '공고가 정한 기술이나 역량을 갖춰야 하는데 기업정보에서 확인할 수 없습니다.', '필요한 기술·역량이 있는지 확인하세요'],
  ['법인사업자', /법인\s?사업자(?!\s?[)ㆍ·,/]?\s?(?:및|또는|,|ㆍ|·)?\s?개인)|주식회사|법인(?:만|에\s?한)|국내\s?법인(?!\s?[)ㆍ·,/]?\s?(?:및|또는|,|ㆍ|·)?\s?개인)/, '법인사업자만 신청할 수 있는지 확인이 필요합니다. 기업정보에는 법인·개인 구분이 없습니다.', '법인사업자만 되는지 확인하세요'],
  ['개인사업자', /개인\s?사업자(?:만|에\s?한)|영세\s?개인\s?사업자/, '개인사업자만 신청할 수 있는지 확인이 필요합니다. 기업정보에는 법인·개인 구분이 없습니다.', '개인사업자만 되는지 확인하세요'],
  ['이노비즈·메인비즈', /(?:이노비즈|메인비즈|기술혁신형|경영혁신형)[^.;,]{0,14}(?:인증|확인서|기업)/, '이노비즈·메인비즈 관련 조건이 있는데 기업정보에서 확인할 수 없습니다.', '이노비즈·메인비즈 인증 조건을 확인하세요'],
  // 회사 정보로는 알 수 없는 대상 조건. '희망'·'필요'만으로는 걸리지 않게 무엇을(해외점포·점포조사·승계) 함께 본다
  ['해외점포 운영·점포조사', /해외\s?(?:점포|매장|가맹점)(?:을|를)?\s?(?:운영|보유|개설)(?:하거나|하는|한|중인|하고\s?있는)|점포\s?조사(?:가|를)?\s?(?:필요|희망)/, '해외점포를 운영하거나 점포조사가 필요한 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '해외점포가 있거나 점포조사가 필요한지 확인하세요'],
  ['가업승계 준비', /승계(?:를|을)?\s?(?:\(?\s?(?:진행|희망|준비|예정|계획)\s?\)?\s?(?:중인?|하는|하고\s?있는|예정인?)?\s?)+(?:중소|중견)?\s?(?:기업|업체|회사|사업자)/, '가업승계를 진행하거나 준비 중인 기업이 대상인데 기업정보에서 확인할 수 없습니다.', '가업승계를 준비 중인지 확인하세요'],
  ['폐업(예정)', /폐업(?:\(예정\)|\s?예정|\s?또는|한\s?|하고)/, '폐업했거나 폐업 예정인 경우가 대상인지 확인이 필요합니다.', '폐업(예정) 조건에 해당하는지 확인하세요'],
];
const BOTH_TYPES = /개인\s?(?:\/|ㆍ|·|및|또는|사업자\s?(?:및|또는|ㆍ|·|,))\s?법인|법인\s?(?:\/|ㆍ|·|및|또는|\(?사업자\)?\s?(?:및|또는|ㆍ|·|,|\/))\s?개인/;
const BIZ_NOUN = /기업|업체|업소|사업자|사업장|사업주|창업|소상공인|소공인|회사|법인|스타트업|누구나|개인|점포|농가|농업인|영업자|상인|조합|업종|제조|업자|제품/;

const EVENT_ITEMS = /(?:전시\s?품목|모집\s?(?:분야|품목)|대상\s?품목|주요\s?품목|해당\s?품목)\s*[:：]/;
// '기타 시장이 필요하다고 인정하는 기업'은 기관이 정하는 문구라, 회사가 스스로 고를 수 있는 신청 자격으로 보지 않는다
const DISCRETION = /(?:시장|군수|구청장|도지사|장관|위원장|기관장|이사장|원장|센터장|진흥원|공단|공사|기관)(?:이|가|에서)\s?[^.;]{0,34}(?:필요하다고\s?)?인정(?:하는|한|되는)/;
const isDiscretion = (s) => /^(?:[①-⑳]\s?)?(?:기타|그\s?밖에|그\s?외)/.test(s.text) && DISCRETION.test(s.text);
// 업종 조건과 따로 줄을 나눠 적은 다른 신청 주체. 회사가 해당하면(또는 모르면) 그 길로 신청할 수 있다
function otherPath(segs, failed, c) {
  if (segs.some((s) => /모두\s?(?:충족|해당)/.test(s.text)) || segs.length < 2) return null;
  for (const s of segs) {
    if (failed.includes(s) || s.pref || s.excl || s.co || isDiscretion(s)) continue;
    const who = s.text.match(/(소상공인|예비\s?창업자|사회적\s?기업|벤처\s?기업|여성\s?기업)\s?$/)?.[1]?.replace(/\s/g, '');
    if (!who || !/(?:두고|둔|소재|운영|영위|에\s?해당)/.test(s.text)) continue;
    if (failed.some((x) => x.text.includes(who))) continue;
    const st = who === '예비창업자' ? (c.stage === '예비창업' ? 'yes' : 'no') : c[{ 소상공인: 'microBusiness', 사회적기업: 'certSocial', 벤처기업: 'certVenture', 여성기업: 'certWoman' }[who]]?.status ?? null;
    return { who, ok: st === 'no' ? 'no' : st === 'yes' ? 'yes' : 'unsure', q: clip(s.text, Math.max(0, s.text.length - 30), 30) };
  }
  return null;
}

function judgeQuals(segs, title, target, put, skip) {
  const seen = new Set();
  for (const [name, re, say, short] of QUALS) {
    for (const s of segs) {
      if (s.co || s.pref || s.excl) continue;
      const m = s.text.match(re);
      if (!m || seen.has(name)) continue;
      const after = s.text.slice(m.index + m[0].length, m.index + m[0].length + 18), before = s.text.slice(Math.max(0, m.index - 14), m.index);
      if (PREF_NEAR.test(after) || /^[^,.;]{0,12}(?:제외|불가|무관|않은|없는)/.test(after) || /수출\s?$/.test(before) && name.startsWith('컨소')) continue;
      if (name.startsWith('기업부설') && /소재|포함/.test(after)) continue;
      if (/^컨소/.test(name) && (/(?:단독|개별)[^.;]{0,8}(?:또는|혹은|및|,|ㆍ|\/)[^.;]{0,6}$/.test(before) || /^\s?(?:도|\s?구성도?|\s?형태도?)?\s?(?:가능|허용)|^[^.;]{0,8}(?:또는|혹은|,)\s?(?:단독|개별)/.test(after))) continue; // 혼자서도 신청할 수 있음
      if (/^보험/.test(name) && /(?:채용|고용|실습|참여자|근로자|신규)[^.;]{0,12}$/.test(before) && !/고용하(?:여|고)|의사가/.test(s.text.slice(0, m.index))) continue;
      if (/실적|활동/.test(name) && /^\s?(?:예정|계획)/.test(after)) continue;
      if (/사업자$/.test(name) && BOTH_TYPES.test(target)) continue;
      if (skip.has('제품을 만들거나 파는 회사') && name.startsWith('정해진 제품') && !/해당하는|적합한|콘텐츠|물자|장비류/.test(m[0])) continue;
      if (name.startsWith('시설') && /공용|이용할/.test(before)) continue;
      seen.add(name);
      const both = name.startsWith('특허') && segs.some((x) => /특허[^)]{0,8}미보유/.test(x.text)); // 특허가 없어도 되는 길이 따로 있음
      put('확인 필요', `${both ? '특허 등이 있거나, 없으면 공고가 정한 다른 기준을 충족해야 하는데 기업정보에서 확인할 수 없습니다.' : say} ${clip(s.text, m.index, m[0].length, 26)}`, { label: name, short });
    }
  }
  const one = (text, short, label) => put('확인 필요', text, { short, label });
  if (/스마트\s?공장/.test(title) && !skip.has('제품을 만들거나 파는 회사') && !seen.has('시설·설비 보유')) one('공장을 대상으로 하는 사업인데 회사에 공장이 있는지 기업정보에서 확인할 수 없습니다. 공고명에 적혀 있습니다.', '공장이 있어야 하는지 확인하세요', '시설·설비 보유');
  // 전시회·박람회가 정한 품목이 있는데 앱의 업종 사전으로 읽지 못한 경우
  if (!skip.has('품목') && !seen.has('정해진 제품·품목 보유') && /전시회|박람회|시장개척단|수출컨소시엄/.test(title)) {
    const s = segs.find((x) => EVENT_ITEMS.test(x.text));
    if (s) one(`행사에서 받는 품목이 정해져 있는데 해당 제품이 있는지 기업정보에서 확인할 수 없습니다. ${clip(s.text, 0, 8, 40)}`, '공고가 정한 제품이 있는지 확인하세요', '품목');
  }
  if (/유공|포상|시상|수상\s?후보/.test(title)) one('지원사업이 아니라 공적·실적을 심사하는 포상 공고입니다. 추천·공적 기준을 원문에서 확인하세요.', '포상 공고예요 · 공적 기준을 확인하세요', '포상');
  else if (/(?:주관|운영|수행|멘토|전문|위탁|보육|훈련)\s?기관\s?(?:\([^)]*\)\s?)?(?:신규\s?)?(?:추가\s?)?(?:모집|선정|공모)|센터\s?(?:신규\s?)?사업자\s?모집/.test(title)) one('도움을 받을 기업이 아니라 사업을 맡아 운영할 기관을 뽑는 공고로 보입니다. 신청 자격을 원문에서 확인하세요.', '사업을 맡을 기관을 뽑는 공고예요', '기관 모집');
  else if (/(?:신규|대상|지원|연구개발)\s?과제|연구개발\s?기관|신규지원\s?대상/.test(title)) one('공고에 정해진 연구개발 과제를 수행할 곳을 뽑는 사업입니다. 과제 내용과 연구 역량이 맞는지 원문에서 확인하세요.', '정해진 연구과제를 할 수 있는지 확인하세요', '연구개발 과제');
  if (target && !BIZ_NOUN.test(target)) {
    if (/대학/.test(target) && !/기관|단체/.test(target.split(/대학/)[0].slice(-14)) && /대학(?:\s|$|-|※|에)/.test(target)) put('부적합', `대학이 신청하는 공고입니다. ${clip(target, target.search(/대학/), 2)}`, { label: '신청 자격', short: '대학이 신청하는 공고예요' });
    else one(`기업이 아니라 기관·개인이 신청하는 공고로 보입니다. ${clip(target, 0, 20)}`, '기업도 신청할 수 있는지 확인하세요', '신청 자격');
  } else {
    const law = target.match(/(?:조|호|목|항|법|규정|지침)(?:」)?\s?(?:의\s?규정)?(?:에(?:서)?|이)?\s?(?:따른|따라|정한|정하는|해당하는|규정된)?\s?[^.;]{0,16}?(?:에\s?해당하는\s?)(?:기관|제품|자(?![가-힣])|기업|단체)/);
    if (law && !/중소기업|중견|소상공인|업종|업체/.test(target)) one(`요약에는 법 조항만 적혀 있어 실제 신청 조건을 알 수 없습니다. ${clip(target, law.index, law[0].length)}`, '법 조항에 적힌 신청 자격을 확인하세요', '신청 자격');
  }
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
  const targetText = (parts[1] ?? summary).replace(/\s+/g, ' ').trim();
  const segs = targetSegments(parts[1] ?? summary);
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
  const place = regionNote(rg, c, targetText, title);
  const home = `${c.sido}${c.sigungu ? ` ${c.sigungu}` : ''}`, area = [rg.sido, place?.sigungu ?? rg.sigungu].filter(Boolean).join(' ');
  const siteNote = { siteOk: 1, siteMore: 1, siteMaybe: 1, siteOpen: 1, siteNo: 1 }[place?.kind] ? place : null;
  const addSite = () => {
    const p = siteNote, name = p.site ? siteName(p.site) : '';
    if (p.kind === 'siteOk') { score += S.regionMatch ?? 0; add('적합', `지역 조건 충족 — 등록한 추가 사업장(${name})이 공고가 허용하는 사업장에 해당(본사는 ${home}). ${p.q}`, { label: '지역' }); }
    else if (p.kind === 'siteMore') add('확인 필요', `다른 지역(${area}) 사업이지만 개요에 사업장 조건이 더 있음('${p.more}') — 등록한 추가 사업장(${name})이 이 조건까지 맞는지 확인이 필요합니다. ${p.q}`, { short: `${name}이 '${p.more}' 조건에 맞는지 확인하세요` });
    else if (p.kind === 'siteMaybe') add('확인 필요', `다른 지역(${area}) 사업이지만 개요에 등록한 추가 사업장(${name})으로 신청할 수 있는지 분명히 적혀 있지 않음 — 원문 확인이 필요합니다. ${p.q}`, { short: `${name}으로 신청할 수 있는지 확인하세요` });
    else if (p.type) add('확인 필요', `다른 지역(${area}) 사업이지만 개요에 신청 유형이 여러 개이고 사업장 조건은 그중 한 유형에만 적혀 있음 — 다른 유형으로 신청할 수 있는지 확인이 필요합니다. ${p.q}`, { short: '신청 유형마다 지역 조건이 달라요' });
    else if (p.kind === 'siteOpen') add('확인 필요', `다른 지역(${area}) 사업이지만 개요에 지금 그 지역 사업장이 없어도 신청할 길이 적혀 있음 — 이전·신설·입주 예정이나 주소지 조건에 맞는지 확인이 필요합니다. ${p.q}`, { short: '이전·신설·입주 예정이나 주소지 조건에 맞는지 확인하세요' });
    else add('부적합', `다른 지역(${area}) 전용 사업 — 그 지역에 본사나 공고가 정한 사업장이 있어야 하는데 회사 본사는 ${home}이고 ${p.near ? `그 지역에 등록한 사업장(${siteName(p.near)})은 공고가 정한 유형이 아닙니다` : p.listed ? '모두 등록했다고 확인한 추가 사업장 중에도 그 지역이 없습니다' : '추가 사업장이 없는 것으로 입력되어 있습니다'}. ${p.q}`, { short: `${area}에 본사나 사업장이 있어야 해요` });
  };
  const otherRegion = (label) => {
    if (place?.kind === 'far') return add('확인 필요', `${label} 사업이지만 개요에 그 지역의 지사·공장·사업장 등도 된다고 적혀 있음 — 회사 등록 소재지는 ${home}이고, ${place.listed ? '등록한 추가 사업장에는 그 지역이 없지만 모두 등록했는지 확인되지 않아' : '다른 지역 사업장은 등록돼 있지 않아'} 확인이 필요합니다. ${place.q}`, { short: `${rg.sigungu || rg.sido}에 지사·공장·사업장이 있는지 확인하세요` });
    if (place?.kind === 'move') return add('확인 필요', `${label} 사업이지만 개요에 다른 지역 기업의 이전·참여를 받는다는 표시가 있음 — 우리 회사도 신청할 수 있는지 확인. ${place.q}`, { short: '이전 예정·다른 지역 기업도 되는지 확인하세요' });
    if (!place && weakRegion(notice, rg, title, `${parts[0]} ${targetText}`)) return add('확인 필요', `${label}에서 하는 사업이지만 개요에 신청 지역을 제한한다는 말이 없음 — 공고명이나 운영기관 위치만으로는 알 수 없어 원문 확인이 필요합니다${basis}`, { short: '다른 지역 기업도 신청할 수 있는지 확인하세요' });
    const open = hits(fullText, R.regionOpenWords);
    if (open.length) add('확인 필요', `${label} 사업이지만 개요에 ${quote(uniqWords(open))} 표시가 있음 — 다른 지역 기업도 신청 가능한지 확인${basis}`);
    else add('부적합', `${label} 전용 사업 — 회사는 ${c.sido}${basis}`);
  };
  if (!c.sido) add('확인 필요', '회사 시·도가 비어 있어 지역을 판단하지 못함');
  else if (rg.scope === '전국') {
    score += S.nationwide ?? 0;
    add('적합', `전국 대상 공고${basis}`);
  } else if (place?.kind === 'all') {
    score += S.nationwide ?? 0;
    add('적합', `${rg.sido}에서 하는 사업이지만 전국 기업이 신청할 수 있다고 적혀 있음 — ${place.q}`, { label: '지역' });
  } else if (place?.kind === 'listed') {
    score += S.regionMatch ?? 0;
    add('적합', `공고명에 적힌 여러 지역(${place.q})에 회사 소재지(${c.sido})가 들어 있음`, { label: '지역' });
  } else if (siteNote) addSite();
  else if (place?.kind === 'only') add('부적합', `다른 지역(${rg.sido} ${place.sigungu}) 전용 사업 — 회사 등록 소재지는 ${c.sido} ${c.sigungu}. ${place.q}`, { short: `${place.sigungu} 소재 기업 대상이에요 · 회사는 ${c.sigungu}` });
  else if (place?.kind === 'site') add('확인 필요', `같은 ${rg.sido}의 다른 시·군(${place.sigungu}) 사업 — 회사 등록 소재지는 ${c.sigungu}이고, ${place.sigungu}에 사업장·공장 등이 있는지 등록돼 있지 않아 확인이 필요합니다. ${place.q}`, { short: `${place.sigungu}에 사업장이 있으면 신청할 수 있는지 확인하세요` });
  else if (place?.kind === 'move' && place.sigungu) add('확인 필요', `같은 ${rg.sido}의 다른 시·군(${place.sigungu}) 사업 — 이전·신설 예정 기업도 신청할 수 있다고 적혀 있어 확인이 필요합니다. ${place.q}`, { short: `${place.sigungu} 지역으로 옮길 계획이 있어야 하는지 확인하세요` });
  else if (rg.scope === '시도') {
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
  const put = (effect, text, { branches, ...x } = {}) => {
    if (effect !== '참고') conds++;
    // 신청 유형이 여러 개인 공고에서 한 유형의 조건만 어긋나면 부적합으로 단정하지 않는다
    const failed = new Set(branches ?? [null]);
    if (effect === '부적합' && segs.branches && !failed.has(null) && failed.size < segs.branches) add('확인 필요', `${text} 다만 신청 유형이 여러 개라 다른 유형으로 신청할 수 있는지 확인이 필요합니다.`, { ...x, short: '신청 유형마다 조건이 달라요 · 맞는 유형을 확인하세요' });
    else add(effect, text, x);
  };

  // 3-1. 나이
  const ageRules = R.age?.groups ?? [];
  // 채용·고용·인턴을 돕는 사업의 나이는 채용할 사람의 나이다('대표자·창업자'라고 밝힌 경우만 대표 나이로 본다)
  const hireJob = /일자리|채용|고용|인턴|일경험|취업/.test(title) && !/창업/.test(title);
  const ofStaff = (i, len) => isHire(condText, i, len) || (hireJob && !/(?:대표자?|창업자)(?:의|가|\s)[^.]{0,14}$/.test(condText.slice(Math.max(0, i - 24), i)));
  // '식품기업(입주기업, 청년기업, 회원사 등)'처럼 늘어놓은 것 중 하나는 꼭 필요한 조건이 아니다
  const inList = (h) => /^\s?기업\s*,/.test(condText.slice(h.index + h.word.length)) && /(?:기업|회원사|업체)\s*,\s*$/.test(condText.slice(0, h.index));
  const explicit = parseAges(condText, pref).filter((a) => !ofStaff(a.index, a.text.length));
  const own = (h) => h.filter((x) => !ofStaff(x.index, x.word.length) && !inList(x));
  const ageReq = explicit.filter((a) => !a.pref);
  const ageGroups = ageRules.map((g) => ({ g, h: own(hits(condText, g.words, pref)) })).filter((x) => x.h.length);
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
    else if (!ageReq.length && parts.length >= 2 && groupReq.every((x) => !`${title} ${target} ${targetText}`.includes(x.h[0].word))) add('확인 필요', `대표 나이 조건 ${label} — 사업 소개에만 적혀 있어 대표 ${age}세도 신청할 수 있는지 원문 확인`, { short: '대표 나이 조건이 있는지 확인하세요' });
    else {
      // 매도·매수처럼 신청 유형마다 나이 조건이 다르면 한 유형만 보고 제외하지 않는다
      const inTitle = ageGroups.some((x) => x.h.some((h) => !h.pref && h.index < title.length)); // 공고명이 '청년…'이면 모든 유형에 걸린 조건
      const at = inTitle ? [null] : ageReq.map((a) => segs.find((s) => s.text.includes(a.text))?.branch ?? null);
      conds--;
      put('부적합', `대표 나이 조건 ${label} — 대표 ${age}세는 해당하지 않음${segs.branches && at.length && at.every(Boolean) ? '.' : ''}`, { branches: at.length ? at : [null] });
    }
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
    const h = hits(flagText, f.words, pref).filter((x) => !isHire(flagText, x.index, x.word.length));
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
  const ages = readAges([{ text: title, branch: null }, ...segs]);
  if (ages.length && !stageHits.기업.length) stageHits.기업.push({ word: ages[0].text, index: -1, pref: false });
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

  // 3-4. 업력·직원 수·매출액
  judgeAge(ages, c, { notice, today, stages: noticeStages }, put);
  judgeStaff([{ text: title, branch: null }, ...segs], c, put);
  judgeSales(segs, c, put);

  // 3-5. 여성·사회적·벤처 인증, 소상공인, 기업 규모
  const traitOut = judgeTraits(traits.list, c, { today, notice, sb: R.smallBusiness });
  conds += traitOut.filter((x) => x.cond).length;
  for (const x of traitOut.filter((y) => !y.late)) add(x.effect, x.text, x);

  // 3-6. 업종: 주업종 → 부업종 순서로 본다. 키워드만 맞으면 확정하지 않는다
  const topics = (R.industryTopics ?? []).map((g) => ({ ...g, topic: true }));
  const CUE = /^(?!용)\s?(?:[가-힣]{0,4}\s?)?(?:관련|분야|업종|기업|업체|업(?![가-힣])|전문|(?:을|를)?\s?영위|사업자|이\s?주업종|이\s?주된)/;
  const outBiz = (x, text) => /^\s?(?:개발|제조|판매)?\s?(?:관련\s?)?(?:업종|업체|기업|분야|업)?\s?(?:은|는|을|를|의 경우)?\s?(?:지원|신청|참여)?\s?(?:대상)?\s?(?:에서)?\s?(?:제외|불가|신청할 수 없)/.test(text.slice(x.index + x.word.length))
    || /제외\s?(?:업종|대상)\s*[:：][^.;\n☞※]*$/.test(text.slice(0, x.index));
  const groups = sectorGroups(R, topics);
  const isIct = (g) => g.name === 'ICT·SW';
  const anyBiz = ANY_BIZ.test(condText);
  // 낱말마다 신청 자격(who)·품목(item)·희망(want)인지 가린다. 단순 언급(null)은 조건으로 보지 않는다
  // '① (외식) … ⑤ (ICT) …'처럼 번호로 늘어놓은 모집 분야는 그중 하나만 맞으면 된다
  const FIELD_NO = /^[①-⑳]\s?\([^)]{1,12}\)/;
  const fieldList = segs.filter((s) => FIELD_NO.test(s.text)).length >= 3;
  const readSectors = (seg, zone) => {
    let t = seg.text;
    const out = [];
    if (!groups.any.test(t)) return out;
    for (const g of groups) if (g.any.test(t)) for (const h of hits(t, g.sorted, pref)) {
      if (t.slice(h.index, h.index + h.word.length) !== h.word) continue; // 긴 낱말로 이미 센 자리
      if (isPart(seg.text, h.index, h.word)) continue;
      if (/^[가-힣]{0,6}(?:플랫폼|클러스터|진흥원)|^부(?=[^가-힣]|에서|가|는|의)/.test(t.slice(h.index + h.word.length))) continue; // 기관·누리집 이름의 일부
      if (/^(?:\s?가공|\s?제조)?\s?(?:기기|기계|설비|장비)/.test(t.slice(h.index + h.word.length)) || (g.kind === 'make' && /^\s?(?:과|와|에서|에|로부터)\s/.test(t.slice(h.index + h.word.length)))) continue; // '식품 가공기기'는 기계, '제조기업과 함께'는 협력 상대
      let role = g.topic ? (CUE.test(t.slice(h.index + h.word.length)) ? 'who' : null) : sectorRole(seg.text, h.index, h.word.length);
      if (!role && fieldList && FIELD_NO.test(seg.text) && !g.topic) role = 'item';
      if (!role && g.legacy && !isIct(g)) role = 'who';
      if (g.topic && !role) continue;
      if (g.whoOnly && role !== 'who') continue;
      out.push({ ...h, g, role, seg, zone, isPref: h.pref || seg.pref, isOut: seg.excl || outBiz(h, seg.text) });
      t = blank(t, h.index, h.word.length);
    }
    // '농업AI로봇', '바이오의료기기'처럼 붙여 쓴 말은 뒤쪽 낱말이 업종이다
    return out.filter((x) => x.g.topic || !out.some((y) => y !== x && y.g !== x.g && !y.g.ai && y.index > x.index && y.index - (x.index + x.word.length) <= 4 && /^\s?(?:AI|인공지능)?\s?$/.test(seg.text.slice(x.index + x.word.length, y.index))));
  };
  const inTarget = segs.filter((s) => !s.co).flatMap((s) => readSectors(s, 'target')).filter((x) => x.role && !x.isPref);
  const inTitle = readSectors({ text: title }, 'title').filter((x) => x.role && !x.isPref);
  const groupUp = (list) => [...new Set(list.map((x) => x.g))].map((g) => ({ g, h: list.filter((x) => x.g === g) }));
  const real = inTarget.filter((x) => !x.isOut);
  const used = anyBiz ? [] : real.length ? real : inTitle.filter((x) => !x.isOut && (!isIct(x.g) || x.role === 'who'));
  const indHits = groupUp(used);
  const indOut = groupUp(inTarget.filter((x) => x.isOut));
  const subNames = [...new Set((Array.isArray(c.industrySubs) ? c.industrySubs : []).map(subName).filter(Boolean))];
  const kwText = (Array.isArray(c.keywords) ? c.keywords : []).join(' ');
  const noBiz = !c.industry && !subNames.length;
  const myInd = (R.industries ?? []).filter((g) => fitsIndustry(g, c.industry) === 'yes');
  const mainOnly = /주\s?업종(?!별)|주된\s?(?:업종|사업)(?!별|장)|주력\s?업종/.test(condText);
  const subOk = /부\s?업종(?:도|까지|을|이|은)?\s?(?:포함|가능|인정|신청|해당)/.test(condText);
  let industryMatched = false;
  for (const x of indOut) {
    const w = quote(uniqWords(x.h)), sub = subNames.find((s) => fitsIndustry(x.g, s) === 'yes');
    if (fitsIndustry(x.g, c.industry) === 'yes') add('부적합', `업종 '${x.g.name}' 제외(${w}) — 회사 업종(${c.industry})은 신청 대상에서 제외됨`, { short: `${x.g.name} 업종은 제외 공고예요` });
    else if (sub) add('확인 필요', `업종 '${x.g.name}' 제외(${w}) — 주업종은 아니지만 부업종(${sub})이 해당해 신청할 수 있는지 원문 확인`, { short: '제외 업종에 부업종이 드는지 확인하세요' });
  }
  if (indHits.length) {
    // 뒤에 '등'이 붙거나 다른 대상과 '또는·쉼표'로 이어져 있으면 그 업종만 받는다고 단정하지 않는다
    const noParen = (t) => { let p; do { p = t; t = t.replace(/\([^()]*\)/g, ''); } while (t !== p); return t; };
    const sameGroup = (x, t) => [...(x.g.words ?? []), ...(x.g.companyWords ?? [])].some((w) => t.includes(w));
    const UNIT = '(?:기업|업체|업종|업|분야|산업|사업자|소공인)';
    const OTHER = '(?!\\s*(?:예비|중소|중견|소상공|창업|개인|법인|단체|기관|협회|연구|대학))\\s*([^.;]{1,10})';
    const loose = (x) => {
      if (x.role === 'want' || /소비재/.test(x.seg.text) || (fieldList && FIELD_NO.test(x.seg.text))) return true;
      const after = noParen(x.seg.text.slice(x.index)), before = x.seg.text.slice(0, x.index);
      if (/^[^()]{0,6}\([^)]*서비스업[^)]*포함/.test(x.seg.text.slice(x.index))) return true; // '제조기업(단, 기술서비스업 포함)'
      if (new RegExp(`^[^.;※]{0,30}?${UNIT}\\s*등(?![가-힣])`).test(after)) return true;
      const a = after.match(new RegExp(`^[^.;※]{0,30}?${UNIT}\\s*(?:또는|혹은|,|\\/)${OTHER}`));
      if (a && !sameGroup(x, a[1])) return true;
      const b = before.match(new RegExp(`([^.;]{0,14}${UNIT})\\s*(?:또는|혹은|,|\\/)\\s*[^.;]{0,14}$`));
      return !!b && !sameGroup(x, b[1]);
    };
    const check = (list) => {
      const names = list.map((x) => x.g.name).join('·');
      const iw = list.flatMap((x) => uniqWords(x.h));
      const w = quote(iw.filter((a) => !iw.some((o) => o !== a && o.includes(a))).slice(0, 4));
      const first = list[0].h[0], q = first.zone === 'title' ? '공고명에 적혀 있습니다.' : clip(first.seg.text, first.index, first.word.length);
      const same = list.filter((x) => fitsIndustry(x.g, c.industry) === 'yes');
      const subHit = subNames.filter((s) => list.some((x) => fitsIndustry(x.g, s) === 'yes'));
      const maybe = [c.industry, ...subNames].filter((s) => list.some((x) => fitsIndustry(x.g, s) === 'maybe'));
      // 주업종을 콕 집은 공고는 넓은 묶음(ICT·SW 등)이 같은 것만으로 맞다고 하지 않는다
      const sameWord = iw.some((x) => [x, ...(x === 'SW' ? ['소프트웨어'] : x === '소프트웨어' ? ['SW'] : [])].some((y) => String(c.industry ?? '').includes(y)));
      // 건설기계·의료 같은 다른 분야 공고에 '소프트웨어' 낱말만 들어 있는 경우
      const field = same.length && same.every((x) => isIct(x.g)) && !inTitle.some((x) => isIct(x.g))
        ? [...inTitle, ...same.flatMap((x) => x.h).flatMap((h) => real.filter((y) => (y.seg === h.seg && y.role === 'item') || (!fieldList && !h.seg.branch && y.role === 'who' && y.g.kind === 'field' && segs.indexOf(y.seg) < segs.indexOf(h.seg))))].find((x) => !isIct(x.g) && !x.g.ai && !x.g.topic) : null;
      const bad = list.flatMap((x) => x.h);
      if (noBiz) return ['확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종이 비어 있음`];
      if (field) return ['확인 필요', `업종 '${field.g.name}' 분야 공고에 ${w}${josaOf(w.replace(/'$/, ''), '이')} 함께 적혀 있음 — 낱말만 같을 뿐 회사(${c.industry})가 '${field.word}' 관련 사업을 하는지는 확인되지 않음. ${q}`, `'${field.word}' 관련 제품이 있는지 확인하세요`];
      if (same.length && mainOnly && !sameWord) return ['확인 필요', `업종 '${names}' 대상(${w}) — 회사 주업종(${c.industry})은 비슷한 분야지만 공고가 요구하는 주업종과 같은지 원문 확인`, '주업종 조건에 맞는지 확인하세요'];
      // '수산물을 판매하는 유통업체'처럼 다루는 품목까지 정해져 있으면 유통업이라는 것만으로 맞다고 하지 않는다
      const goods = !fieldList && same.length && same.every((x) => x.g.name === '유통·판매') ? list.find((x) => !same.includes(x) && x.g.kind !== 'make' && !isIct(x.g)) : null;
      if (goods) return ['확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종(${c.industry})은 판매업이지만 '${goods.h[0].word}' 관련 상품을 다루는지는 기업정보로 확인할 수 없음. ${q}`, `'${goods.h[0].word}' 관련 상품을 다루는지 확인하세요`];
      if (same.length) return ['적합', `업종 '${same.map((x) => x.g.name).join('·')}' 대상(${quote([...new Set(same.flatMap((x) => uniqWords(x.h)))].slice(0, 4))}) — 회사 업종(${c.industry})과 맞음`];
      if (subHit.length && mainOnly && !subOk) return ['부적합', `업종 '${names}' 대상(${w}) — 주업종을 보는 공고인데 회사 주업종(${c.industry})과 다름. 부업종(${subHit.join(', ')})만 일치`];
      if (subHit.length && subOk) return ['적합', `업종 '${names}' 대상(${w}) — 등록한 부업종(${subHit.join(', ')})과 맞음. 공고에 부업종도 된다고 적혀 있음`];
      if (subHit.length) return ['확인 필요', `업종 '${names}' 대상(${w}) — 주업종(${c.industry})은 일치하지 않지만 등록한 부업종(${subHit.join(', ')})이 일치함. 부업종으로 신청할 수 있는지 원문 확인`, `부업종(${subHit[0]})으로 신청할 수 있는지 확인하세요`];
      if (maybe.length) return ['확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종(${maybe.join(', ')})은 판매 업종이라 해당하는지 원문 확인`, '판매 업종도 신청할 수 있는지 확인하세요'];
      if (list.some((x) => fitsIndustry(x.g, kwText))) return ['확인 필요', `업종 '${names}' 대상(${w}) — 관심 키워드만 일치하고 회사 업종(${c.industry})은 확인되지 않아 원문 확인`, '회사 업종이 대상에 드는지 확인하세요'];
      const branches = [...new Set(bad.map((x) => x.seg.branch ?? null))];
      const hasIct = list.some((x) => isIct(x.g));
      const near = list.some((x) => x.g.near?.some((k) => String(c.industry ?? '').includes(k)));
      // '자동차 부품기업'처럼 부품을 만드는 기업이라고 밝힌 분야는 다른 업종 회사가 해당하기 어렵다. 부품을 만들 수도 있는 업종이면 단정하지 않는다
      const mayMake = /부품|기계|전자|전기|소재|금속|장비|로봇|반도체|화학|플라스틱|고무|하드웨어|제조업|소프트웨어|SW|ICT|정보통신|프로그래밍/.test([c.industry, ...subNames].join(' '));
      const isField = (g, hs) => g.kind === 'field' && !(!mayMake && !g.ai && hs.length && hs.every((h) => h.zone === 'target' && /^[^.;※()]{0,24}부품\s?(?:전문\s?)?(?:제조\s?)?(?:기업|업체)/.test(h.seg.text.slice(h.index))));
      const sure = !near && !(list.some((x) => isField(x.g, x.h) && !x.g.ai) && list.some((x) => !isField(x.g, x.h))) && bad.filter((x) => !(hasIct && x.g.ai)).every((x) => !isField(x.g, [x]) && !loose(x) && (x.zone === 'target' || x.g.legacy));
      const path = sure ? otherPath(segs, bad.map((x) => x.seg), c) : null;
      if (path && path.ok !== 'no') return ['확인 필요', `업종 '${names}' 대상(${w})은 회사 업종(${c.industry})과 다르지만, '${path.who}'도 따로 신청할 수 있다고 적혀 있어 확인이 필요합니다. ${path.q}`, `'${path.who}' 자격으로 신청할 수 있는지 확인하세요`];
      if (path) return ['부적합', `업종 '${names}' 대상(${w}) — 회사 업종(${c.industry})과 다르고, 따로 적힌 신청 자격인 '${path.who}'에도 해당하지 않는 것으로 입력되어 있습니다. ${q}`, `${names} 또는 ${path.who} 대상이에요 · 회사는 둘 다 아니에요`, branches];
      if (sure) return ['부적합', `업종 '${names}' 대상(${w}) — ${list[0].g.kind === 'make' ? '제조기업 대상 사업으로 ' : ''}회사 업종(${c.industry})과 다름. ${q}`, `${names} 대상 공고예요 · 회사 업종은 ${c.industry}`, branches];
      return ['확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종(${c.industry})이 여기에 드는지 기업정보로 확인할 수 없음. ${q}`, `'${names}' 관련 기업인지 확인하세요`];
    };
    const mk = indHits.filter((x) => x.g.kind === 'make'), sec = indHits.filter((x) => x.g.kind !== 'make');
    const a = mk.length ? check(mk) : null, b = sec.length ? check(sec) : null;
    // 제조업과 다른 업종이 '제조업, 정보통신업'처럼 그중 하나로 적힌 경우
    const isSec = (t) => sec.some((x) => x.h.some((h) => t.includes(h.word))) || /(?:지식|서비스|문화)[가-힣]{0,4}(?:산업|업)/.test(t);
    const apart = mk.some((x) => x.h.some((h) => h.seg.branch || (/^(?:업|기업)?\s*(?:,|ㆍ|·|\/|및|또는)/.test(h.seg.text.slice(h.index + h.word.length)) && isSec(h.seg.text.slice(h.index + h.word.length).slice(0, 18))) || (/(?:업|산업|분야|기업)\s*(?:,|ㆍ|·|\/|및|또는)\s*$/.test(h.seg.text.slice(0, h.index)) && isSec(h.seg.text.slice(Math.max(0, h.index - 18), h.index)))));
    const rank = { 부적합: 0, '확인 필요': 1, 적합: 2 };
    let r = a && b ? [b, a].sort((x, y) => (apart ? rank[y[0]] - rank[x[0]] : rank[x[0]] - rank[y[0]]))[0] : a ?? b;
    industryMatched = r[0] === '적합';
    put(r[0], r[1], { ...(r[2] ? { short: r[2] } : {}), ...(r[3] ? { branches: r[3] } : {}) });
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

  // 3-7-2. 특허·연구소·수출 실적·컨소시엄처럼 회사 정보에 없는 필수 자격, 신청 주체
  judgeQuals(segs, title, targetText, put, new Set([...(inTarget.length ? ['품목'] : []), ...(/제조|생산|가공|판매|유통|소매|도매/.test(c.industry ?? '') ? ['제품을 만들거나 파는 회사'] : [])]));
  const free = segs.find(isDiscretion);
  if (free) add('참고', `'기관이 인정하는 기업' 문구는 기관이 정하는 것이라 신청 자격으로 계산하지 않았습니다. ${clip(free.text, 0, Math.min(free.text.length, 40))}`);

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
