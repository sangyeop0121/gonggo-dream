// 이미 쓴 지원서(form-read.js의 블록) → 질문과 답. 정해진 규칙으로만 나눈다(AI를 쓰지 않는다).
// 빈 양식에서 '무엇을 써야 하나'를 찾는 form-items.js와 달리, 여기서는 '무엇이라고 썼나'를 찾는다. 확실하지 않은 것은 사용자가 화면에서 고친다.
//   answers(blocks) → { items: [{ title, q, text, limit, by, min, need, kind:'write'|'info', on, why? }], blank(답이 거의 없는 양식으로 보임), odd(제목을 찾지 못함), about(지원서가 아니라 공고문으로 보임) }
import { readRules, titleOf } from './form-items.js';
import { privacyHit } from './assist.js';

const flat = (t) => String(t ?? '').normalize('NFC').replace(/[ \t\u00a0]+/g, ' ').trim(), sq = (t) => flat(t).replace(/\s+/g, '');
const INFO = /^(?:신청|지원|기업|업체|회사|법인|대표|담당|참여)?(?:자|인)?\s*(?:명|성명|이름|상호|기업명|업체명|회사명|법인명|대표자?|담당자?|연락처|전화(?:번호)?|휴대(?:폰|전화)|핸드폰|이메일|e-?mail|팩스|홈페이지|주소|소재지|생년월일|성별|나이|연령|직위|직책|부서|소속|(?:사업자|법인|고유|주민)?\s?등록번호|설립(?:일|연도|년도|일자)|개업일|업종|업태|종목|직원\s?수|상시근로자\s?수|매출액|자본금|학력|학교|전공|거주지|작성일|신청일|접수번호)(?:\s?[(（].*[)）])?$/i;
const TOPIC = /동기|계획|소개|내용|개요|배경|목적|필요성|효과|전략|방안|목표|경험|역량|성과|활용|이유|사유|실적|특징|차별|포부|방법|경력|강점|문제|경쟁력|일정|예산|지원금|사업비|자부담|시장|고객|수익|인력|기술|제품|서비스|아이템|아이디어|진로|현황|사업명|과제명/;
const ASK = /(?:적어|작성해?|기술해?|서술해?|설명해?|기재해?|써)\s?(?:주세요|주십시오|주시기|바랍니다|하시오|하십시오)|\?\s*(?:[(（][^)）]*[)）])?\s*$|무엇입니까|있습니까/;
const NOTE = /^\s*(?:※|[(（<\[]\s?(?:작성\s?)?예시|☞|\*\s|\*(?=[가-힣]{2,}.*(?:주세요|바랍니다|이내))|▶?\s?(?:작성\s?(?:요령|방법|안내|예시|시\s?유의)|유의\s?사항))/;
const MARKS = [['num', /^\s*(?:제\s?)?\d{1,2}(?:[.-]\d{1,2}){0,2}\s?(?:\.|[장절항](?=\s))\s*(?=\S)/], ['nup', /^\s*\d{1,2}(?:-\d{1,2})?\s?\)\s*(?=\S)/], ['rom', /^\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4}(?=[.)]))\s?[.)]?\s*(?=\S)/], ['box', /^\s*[□■◆◇▣◈]\s*(?=\S)/], ['par', /^\s*[(（]\d{1,2}[)）]\s*(?=\S)/], ['han', /^\s*[가나다라마바사아자차카타파하][.)]\s*(?=\S)/], ['cir', /^\s*[①-⑳]\s*(?=\S)/], ['brk', /^\s*[[【<〈](?=[^\]】>〉]{2,60}[\]】>〉]\s*$)/]];
const markOf = (t) => MARKS.find(([, re]) => re.test(t)) ?? null, bare = (t) => { const m = markOf(t); return flat((m ? t.replace(m[1], '') : t).replace(/[\]】>〉]\s*$/, '')); };
const ENDED = /(?:다|요|함|음|임|됨)\s?[.!]?\s*$/, EMPTY = /^(?:[○ㅇ◯OoxX□_\-–.·…\s]*|\(?\s*(?:내용|작성|입력|기재)\s?(?:란)?\s*\)?|해당\s?없음)$/;
const sizeNote = /[(（[][^)）\]]*\d\s*(?:자|바이트|byte)(?![가-힣]*료)[^)）\]]*[)）\]]/i;
const NOTANS = /제출\s?(?:서류|방법)|구비\s?서류|(?:평가|심사)\s?(?:기준|항목|표|시)|동의|수집|서약|유의\s?사항|개인정보|증빙|작성\s?(?:요령|방법)/, SIGN = /[(（]\s*(?:서명|인|날인|직인)[^)）]*[)）]\s*$|귀하\s*$|^\s*20\d\d\s*(?:년|\.)\s*월\s*일/;
const ABOUT = /(?:참여|신청|지원)\s?자격|신청\s?(?:방법|기간|대상)|지원\s?(?:내용|대상|규모)|모집\s?(?:개요|대상|기간|규모)|선정\s?(?:절차|방법)|문의처?/;

function head(t, main) { // 이 줄이 질문·항목 제목인가
  const s = flat(t); if (!s || s.length > 200 || NOTE.test(s)) return false;
  const m = markOf(s), b = bare(s), asks = ASK.test(b) || sizeNote.test(b); if (b.length < 2) return false;
  if (asks) return !!m || b.length <= 120 && (sizeNote.test(b) || TOPIC.test(b));
  if (/(?:다|요)\s?[.!]?\s*$/.test(b) || (ENDED.test(b) && b.length > 14)) return false; // 문장으로 끝나면 답이다
  if (m) return m[0] === main ? b.length <= 60 : ['num', 'rom', 'box', 'brk'].includes(m[0]) && b.length <= 40 && !/[:：]/.test(b) && (TOPIC.test(b) || INFO.test(sq(b)) || NOTANS.test(b));
  return b.length <= 30 && (TOPIC.test(b) || NOTANS.test(b)) && !/[,.:]/.test(b) && !/\d/.test(b);
}
export function answers(blocks) {
  const out = []; let cur = null, main = null, lead = [];
  const first = blocks.flatMap((b) => (b.k === 'p' ? [b.text] : [])).map(flat).find((t) => markOf(t) && (TOPIC.test(bare(t)) || ASK.test(t))); main = first ? markOf(first)[0] : null; // 문서가 항목에 쓰는 번호 모양
  const open = (q, guide = '') => { const r = readRules(`${q}\n${guide}`); cur = { q: flat(q).slice(0, 500), title: (titleOf(bare(q)) || bare(q)).replace(/^[[【<〈]\s*|\s*[\]】>〉]$/g, '').slice(0, 200), text: '', limit: r.limit ?? null, by: r.by ?? 'char', min: r.min ?? null, need: r.need === true, kind: INFO.test(sq(bare(q))) ? 'info' : 'write' }; out.push(cur); };
  const add = (t) => { const s = String(t ?? '').replace(/[ \t\u00a0]+/g, ' ').trim(); if (!s || EMPTY.test(s) || SIGN.test(s)) return; if (!cur) { lead.push(s); return; } if (NOTE.test(s)) { const r = readRules(s, false); cur.limit ??= r.limit ?? null; if (r.limit) cur.by = r.by ?? 'char'; cur.min ??= r.min ?? null; return; } cur.text += `${cur.text ? '\n' : ''}${s}`; };
  const line = (t) => {
    const s = flat(t); if (!s) return;
    const c = s.match(/^(.{2,24}?)\s*[:：]\s*(.+)$/), l = c && bare(c[1]); // '지원 동기: 저는 …' 처럼 한 줄에 적은 것
    if (c && !/\d$/.test(l) && !head(s, main) && (INFO.test(sq(l)) || (TOPIC.test(l) && l.length <= 16 && !ENDED.test(l)))) { open(c[1]); add(c[2]); cur.text = cur.text.trim(); return; }
    if (head(s, main)) { open(s); return; }
    if (cur && !cur.text && ASK.test(s) && s.length <= 200) { const r = readRules(s, false); cur.q = `${cur.q} ${s}`.slice(0, 500); cur.limit ??= r.limit ?? null; if (r.limit) cur.by = r.by ?? 'char'; return; } // 제목 아래의 질문 설명
    add(t);
  };
  const label = (t) => { const s = flat(t.replace(/\n/g, ' ')), b = bare(s); return s.length > 0 && s.length <= 200 && !EMPTY.test(s) && (INFO.test(sq(b)) || ((s.length <= 40 || ASK.test(s) || sizeNote.test(s)) && (TOPIC.test(b) || ASK.test(b)) && !(ENDED.test(b) && !ASK.test(b) && b.length > 14))); };
  const table = (b) => {
    const cells = b.rows.flat(), rows = b.rows.map((r) => r.filter((c) => c.t != null)); if (!cells.length) return;
    if (cells.filter((c) => c.t.trim()).length === 1 || b.cols === 1) { for (const c of cells) for (const l of c.t.split('\n')) line(l); return; }
    const top = rows[0] ?? [], short = top.length >= 3 && top.every((c) => c.t.trim() && c.t.trim().length <= 20) && rows.length >= 2 && !rows.slice(0, 3).some((r) => r.length % 2 === 0 && r.every((c, i) => (i % 2 ? true : INFO.test(sq(bare(c.t))))) && INFO.test(sq(bare(r[0].t))));
    if (short) { if (!cur) open('표'); const full = rows.slice(1).filter((r) => r.filter((c) => c.t.trim()).length > r.length / 2); if (full.length) for (const r of [rows[0], ...full]) add(r.map((c) => flat(c.t.replace(/\n/g, ' '))).join(' | ')); return; } // 예산표처럼 줄과 칸이 있는 표: 앞 질문의 답으로 둔다
    let hold = null;
    for (const r of rows) {
      const f = r.filter((c) => c.t.trim()); if (!f.length) continue;
      if (f.length === 1 && r.length === 1) { if (label(f[0].t) && f[0].t.length <= 200) hold = f[0].t; else if (hold) { open(hold); for (const l of f[0].t.split('\n')) add(l); hold = null; } else for (const l of f[0].t.split('\n')) line(l); continue; } // 한 줄을 다 쓰는 칸: 위 칸이 질문, 아래 칸이 답
      if (hold) { open(hold); hold = null; }
      for (let i = 0; i < r.length; i++) {
        const c = r[i], n = r[i + 1];
        if (label(c.t) && n && (!label(n.t) || n.t.trim().length > 40)) { open(c.t.replace(/\n/g, ' ')); for (const l of n.t.split('\n')) add(l); i++; } else if (label(c.t) && !n) open(c.t.replace(/\n/g, ' ')); else for (const l of c.t.split('\n')) add(l);
      }
    }
    if (hold) open(hold);
  };
  for (const b of blocks) if (b.k === 'p') for (const l of (b.text ?? '').split('\n')) { if (/\t/.test(l)) { const w = l.split('\t').map((x) => x.trim()).filter(Boolean); if (w.length === 2 && label(w[0])) { open(w[0]); add(w[1]); } else add(w.join(' | ')); } else line(l); } else table(b);
  // 큰 제목만 있고 바로 다음 항목으로 넘어간 것은 묶음 이름이다. 답이 없는 질문은 남겨 '비어 있음'으로 본다
  const items = out.filter((x) => x.text || !/(?:계획서|신청서|지원서|소개서)$/.test(sq(x.title))).filter((x, i, out) => x.text || (x.kind === 'write' && (ASK.test(x.q) || sizeNote.test(x.q) || !out[i + 1] || (markOf(x.q)?.[0] ?? '') === (markOf(out[i + 1].q)?.[0] ?? '')))).slice(0, 80).map((x) => { const bad = privacyHit(x.text) ?? (x.kind === 'info' && x.text ? '기본정보' : null); const etc = NOTANS.test(x.title); return { ...x, text: x.text.slice(0, 20000), on: x.kind === 'write' && !etc && !(bad && bad !== '기본정보' && x.text.length < 60), ...(bad || etc ? { why: bad ?? '답변이 아닌 안내로 보임' } : {}) }; });
  const w = items.filter((x) => x.kind === 'write' && x.on), full = w.filter((x) => x.text.replace(/\s/g, '').length >= 8);
  if (!w.length && lead.join('').length >= 30) return { items: [{ title: '전체 내용', q: '전체 내용', text: lead.join('\n').slice(0, 20000), limit: null, by: 'char', min: null, need: false, kind: 'write', on: true }, ...items], blank: false, odd: true, about: false };
  return { items, blank: !full.length || full.length < w.length * 0.2, odd: false, about: items.filter((x) => ABOUT.test(x.title)).length >= 3 };
}
