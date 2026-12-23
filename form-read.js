// 신청 양식 파일 읽기: 파일 → 글과 표(블록)로만 바꾼다. 브라우저 안에서만 하고 아무것도 바깥으로 보내지 않는다.
// 글자와 표의 짜임만 꺼낸다. 매크로·스크립트·그림·삽입된 파일·바깥 주소는 열지도 실행하지도 않는다.
//
// readForm(file, { signal, step }) → { type, name, size, ext, blocks[], pages(PDF만), chars, notes[] }
//   blocks[]: { k:'p', text, page? }  |  { k:'t', rows:[[{ t, r, c, rs, cs }]], cols, page?, rough?(칸 짜임이 불확실), merged? }
// 읽지 못하면 FormError(code, 안내 글). 형식은 확장자가 아니라 파일 앞부분과 안쪽 짜임으로 정한다.
//
// 크기 제한(이유)
//   파일 20MB: 신청 양식은 보통 수백 KB. 그림이 많은 안내서까지 받되 휴대폰에서 멈추지 않을 크기
//   압축 푼 글 한 조각 15MB·모두 40MB: 작은 파일이 풀면서 수백 MB로 불어나는 '압축 폭탄'을 막는다. 풀면서 세다가 넘으면 바로 멈춘다
//   PDF 150쪽, 글 40만 자, 블록 8천 개, 표 6천 칸, 60초: 끝나지 않는 분석을 막는다
export const MAX = { file: 20 * 1024 * 1024, part: 15 * 1024 * 1024, total: 40 * 1024 * 1024, entries: 5000, pages: 150, chars: 400000, blocks: 8000, cells: 6000, ms: 60000 };
export const TYPES = { hwpx: '한글(HWPX)', hwp: '한글 구형(HWP 5)', docx: '워드(DOCX)', pdf: 'PDF', txt: '텍스트(TXT)' };

export class FormError extends Error { constructor(code, msg) { super(msg); this.name = 'FormError'; this.code = code; } }
const stop = (code, msg) => { throw new FormError(code, msg); };
const SAVE_AS = '한글이나 워드에서 연 뒤 [다른 이름으로 저장]에서 HWPX·DOCX·PDF로 바꿔 다시 불러와 주세요.';
const BROKEN = '파일이 손상되었거나 끝까지 받아지지 않아 읽을 수 없습니다. 원문에서 다시 내려받아 주세요.';
const LOCKED = '암호가 걸린 파일이라 읽을 수 없습니다. 암호를 푼 파일로 다시 불러와 주세요.';

const sizeText = (n) => (n < 1024 ? `${n}B` : n < 1024 * 1024 ? `${Math.round(n / 1024)}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`);
export { sizeText };
const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? '').toLowerCase();
const clean = (s) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff\ufffe\uffff]/g, '').replace(/[\u00a0\u2002-\u200a\u3000]/g, ' ');
const starts = (b, sig, at = 0) => sig.every((x, i) => b[at + i] === x);
const ascii = (b, a, n) => String.fromCharCode(...b.subarray(a, a + n));

// ── 진행 상태와 멈춤
function tracker({ signal, step }) {
  const until = Date.now() + MAX.ms, st = { blocks: 0, chars: 0, bytes: 0 };
  const check = () => { if (signal?.aborted) stop('cancel', '분석을 취소했습니다.'); if (Date.now() > until) stop('slow', '분석이 1분을 넘어 멈췄습니다. 필요한 쪽만 따로 저장해 불러오거나 질문을 붙여넣어 주세요.'); };
  return { st, signal, check, say: (t) => step?.(t), rest: async () => { check(); await new Promise((r) => setTimeout(r)); check(); },
    count: (text) => { st.chars += text.length; if (st.chars > MAX.chars || ++st.blocks > MAX.blocks) stop('long', '글이 너무 많은 문서입니다. 신청서 부분만 따로 저장해 불러와 주세요.'); },
    grow: (n) => { st.bytes += n; if (st.bytes > MAX.total) stop('bomb', '압축을 풀면 지나치게 커지는 파일이라 멈췄습니다. 신청서 부분만 따로 저장해 불러와 주세요.'); } };
}

// ── 형식 알아내기
function sniff(b) {
  if (!b.length) stop('empty', '내용이 없는 파일입니다.');
  if (starts(b, [0x50, 0x4b, 3, 4]) || starts(b, [0x50, 0x4b, 5, 6])) return 'zip';
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'cfb';
  const head = ascii(b, 0, Math.min(1024, b.length));
  if (head.includes('%PDF-')) return 'pdf';
  if (head.startsWith('HWP Document File')) stop('old', `아주 오래된 한글 형식(HWP 3 이하)이라 읽을 수 없습니다. ${SAVE_AS}`);
  if (starts(b, [0x89, 0x50, 0x4e, 0x47]) || starts(b, [0xff, 0xd8, 0xff]) || head.startsWith('GIF8') || head.startsWith('BM') || (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP')) stop('image', '사진(그림) 파일이라 글자를 읽을 수 없습니다. 질문을 보고 직접 적거나 붙여넣어 주세요.');
  if (head.startsWith('{\\rtf')) stop('type', `RTF 파일은 읽지 않습니다. ${SAVE_AS}`);
  if (/^\s*(?:\xef\xbb\xbf)?\s*<(?:\?xml|!doctype|html|hwpml)/i.test(head)) stop('type', `웹 문서(HTML·XML) 형식의 파일은 읽지 않습니다. ${SAVE_AS}`);
  return 'txt';
}

// ── 압축 풀기(ZIP·HWP 공통). 브라우저에 들어 있는 기능만 쓰고, 푼 크기를 세면서 읽는다
async function inflate(bytes, T, loose = false) {
  if (typeof DecompressionStream !== 'function') stop('browser', '이 브라우저는 압축된 문서를 읽지 못합니다. 브라우저를 새 버전으로 바꾸거나 질문을 붙여넣어 주세요.');
  let ds;
  try { ds = new DecompressionStream('deflate-raw'); } catch { stop('browser', '이 브라우저는 압축된 문서를 읽지 못합니다. 브라우저를 새 버전으로 바꾸거나 질문을 붙여넣어 주세요.'); }
  const w = ds.writable.getWriter(), r = ds.readable.getReader(), out = [];
  let n = 0;
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      n += value.length; T.grow(value.length); T.check();
      if (n > MAX.part) stop('bomb', '압축을 풀면 지나치게 커지는 파일이라 멈췄습니다. 신청서 부분만 따로 저장해 불러와 주세요.');
      out.push(value);
    }
  } catch (e) { r.cancel().catch(() => {}); if (e instanceof FormError) throw e; if (!loose) stop('broken', BROKEN); const all = unpack(bytes); T.grow(Math.max(0, all.length - n)); return all; } // loose: HWP는 끝에 남는 바이트가 있을 때가 있다. 그러면 브라우저 기능은 오류를 내며 아직 읽지 않은 뒷부분을 버리므로, 직접 끝까지 푼다
  const all = new Uint8Array(n); let at = 0;
  for (const c of out) { all.set(c, at); at += c.length; }
  return all;
}
function unpack(b) { // 압축(deflate) 직접 풀기: 마지막 묶음까지만 풀고 뒤에 남는 바이트는 무시한다. 중간에 끊긴 파일은 읽은 척하지 않고 멈춘다
  let out = new Uint8Array(Math.min(MAX.part, Math.max(65536, b.length * 6))), n = 0, p = 0, hold = 0, have = 0;
  const bad = () => stop('broken', BROKEN), room = (k) => { if (n + k > MAX.part) stop('bomb', '압축을 풀면 지나치게 커지는 파일이라 멈췄습니다. 신청서 부분만 따로 저장해 불러와 주세요.'); if (n + k > out.length) { const o = new Uint8Array(Math.min(MAX.part, Math.max(n + k, out.length * 2))); o.set(out.subarray(0, n)); out = o; } };
  const bits = (k) => { while (have < k) { if (p >= b.length) bad(); hold |= b[p++] << have; have += 8; } const v = hold & ((1 << k) - 1); hold >>>= k; have -= k; return v; };
  const tree = (lens) => { const count = new Uint16Array(16), at = new Uint16Array(16), sym = new Uint16Array(lens.length); for (const l of lens) count[l]++; count[0] = 0; for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1]; lens.forEach((l, i) => { if (l) sym[at[l]++] = i; }); return { count, sym }; };
  const next = (t) => { let code = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const c = t.count[l]; if (code - c < first) return t.sym[i + code - first]; i += c; first = (first + c) << 1; code <<= 1; } return bad(); };
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  for (let end = 0; !end;) {
    end = bits(1); const kind = bits(2);
    if (kind === 0) { hold = have = 0; const len = b[p] | (b[p + 1] << 8), inv = b[p + 2] | (b[p + 3] << 8); p += 4; if (len !== (~inv & 0xffff) || p + len > b.length) bad(); room(len); out.set(b.subarray(p, p + len), n); n += len; p += len; continue; }
    if (kind === 3) bad();
    let lit, dist;
    if (kind === 1) { lit = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))); dist = tree(Array(30).fill(5)); } else {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = Array(19).fill(0), ls = []; for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
      const ct = tree(cl); while (ls.length < nl + nd) { const s = next(ct); if (s < 16) ls.push(s); else { const v = s === 16 ? ls.at(-1) ?? bad() : 0, k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); for (let i = 0; i < k; i++) ls.push(v); } }
      if (ls.length > nl + nd) bad();
      lit = tree(ls.slice(0, nl)); dist = tree(ls.slice(nl));
    }
    for (;;) { const s = next(lit); if (s < 256) { room(1); out[n++] = s; continue; } if (s === 256) break; if (s > 285) bad(); const len = LB[s - 257] + bits(LX[s - 257]), d = next(dist); if (d > 29) bad(); const back = DB[d] + bits(d < 4 ? 0 : (d >> 1) - 1); if (back > n) bad(); room(len); for (let i = 0; i < len; i++, n++) out[n] = out[n - back]; }
  }
  return out.subarray(0, n);
}

function zipOpen(b, T) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  for (const low = Math.max(0, b.length - 65557); e >= low && v.getUint32(e, true) !== 0x06054b50; e--);
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) stop('broken', BROKEN);
  const count = v.getUint16(e + 10, true), map = new Map();
  let p = v.getUint32(e + 16, true);
  if (count > MAX.entries) stop('bomb', '안에 든 파일이 지나치게 많은 압축 파일이라 멈췄습니다.');
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) stop('broken', BROKEN);
    const nl = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    map.set(name, { flag: v.getUint16(p + 8, true), how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const read = async (name) => { // 필요한 글 조각만 푼다. 그림이나 삽입된 파일은 풀지 않는다
    const f = map.get(name);
    if (!f) return null;
    if (f.flag & 1) stop('locked', LOCKED);
    if (f.full > MAX.part) stop('bomb', '압축을 풀면 지나치게 커지는 파일이라 멈췄습니다. 신청서 부분만 따로 저장해 불러와 주세요.');
    if (f.at + 30 > b.length || v.getUint32(f.at, true) !== 0x04034b50) stop('broken', BROKEN);
    const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    if (s + f.size > b.length) stop('broken', BROKEN);
    const raw = b.subarray(s, s + f.size);
    if (f.how === 0) { T.grow(raw.length); return raw; }
    if (f.how !== 8) stop('type', `알 수 없는 방식으로 압축된 파일입니다. ${SAVE_AS}`);
    return inflate(raw, T);
  };
  return { names: [...map.keys()], has: (n) => map.has(n), read };
}
function xmlOf(bytes) {
  const s = new TextDecoder().decode(bytes);
  if (/<!(?:DOCTYPE|ENTITY)/i.test(s)) stop('type', '일반 문서에 없는 내용(문서 형식 선언)이 들어 있어 읽지 않았습니다.');
  const d = new DOMParser().parseFromString(s, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) stop('broken', BROKEN);
  return d.documentElement;
}
const kids = (el, name) => { const out = []; for (let c = el?.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c); return out; };
const kid = (el, name) => kids(el, name)[0] ?? null;
const at = (el, name) => { for (const a of el?.attributes ?? []) if (a.localName === name) return a.value; return null; };
const num = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

// ── 자동 번호(본문에 글자로 없는 '1.' '가.' 같은 것)
const GANA = '가나다라마바사아자차카타파하', ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const roman = (n) => { let s = ''; for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v; } return s; };
function digit(n, f) {
  if (/ganada|hangul_?syllable|koreanGanada/i.test(f)) return GANA[(n - 1) % 14];
  if (/circled/i.test(f)) return n <= 20 ? String.fromCharCode(0x245f + n) : `(${n})`;
  if (/upper_?roman|roman_?capital/i.test(f)) return roman(n);
  if (/lower_?roman|roman_?small/i.test(f)) return roman(n).toLowerCase();
  if (/upper_?letter|latin_?capital/i.test(f)) return String.fromCharCode(64 + ((n - 1) % 26) + 1);
  if (/lower_?letter|latin_?small/i.test(f)) return String.fromCharCode(96 + ((n - 1) % 26) + 1);
  return String(n);
}
function numberer(levels) { // levels(id) → [{ fmt, text, start }]
  const seen = new Map();
  return (id, lv) => {
    const L = levels(id);
    if (!L?.[lv]?.text) return '';
    if (/bullet/i.test(L[lv].fmt)) return '- ';
    const c = seen.get(id) ?? []; seen.set(id, c); c.length = lv + 1;
    for (let i = 0; i < lv; i++) c[i] ??= L[i]?.start ?? 1;
    c[lv] = c[lv] == null ? L[lv].start ?? 1 : c[lv] + 1;
    return `${L[lv].text.replace(/[%^](\d)/g, (m, d) => (L[d - 1] && c[d - 1] != null ? digit(c[d - 1], L[d - 1].fmt) : ''))} `;
  };
}

// ── 표: 칸 자리(r, c)와 합쳐진 칸(rs, cs)을 지킨 채 담는다
function tableOf(cells, T, page) {
  if (cells.length > MAX.cells) stop('long', '칸이 지나치게 많은 표가 있어 멈췄습니다. 신청서 부분만 따로 저장해 불러와 주세요.');
  const rows = []; let cols = 0, merged = false;
  for (const x of cells) { x.t = clean(x.t).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim(); T.count(x.t); (rows[x.r] ??= []).push(x); cols = Math.max(cols, x.c + x.cs); if (x.rs > 1 || x.cs > 1) merged = true; }
  for (let i = 0; i < rows.length; i++) rows[i] = (rows[i] ?? []).sort((a, b) => a.c - b.c);
  return { k: 't', rows, cols, ...(merged ? { merged } : {}), ...(page ? { page } : {}) };
}
const cellText = (bs) => bs.map((b) => (b.k === 'p' ? b.text : b.rows.map((r) => r.map((x) => x.t.replace(/\n/g, ' ')).join(' | ')).join('\n'))).join('\n');
const subOf = (bs) => (bs.some((b) => b.k === 't') ? { sub: bs } : {}); // 칸 안에 든 표는 짜임을 잃지 않게 따로도 넘긴다
const para = (out, text, T, page) => { for (const l of clean(text).split('\n')) { const t = l.replace(/[ \t]+/g, ' ').trim(); if (t) { T.count(t); out.push({ k: 'p', text: t, ...(page ? { page } : {}) }); } } };

// ── HWPX: 압축 파일 안의 Contents/section*.xml
async function readHwpx(z, T, notes) {
  if (z.has('META-INF/manifest.xml')) { const m = await z.read('META-INF/manifest.xml'); if (/encryption-data/i.test(new TextDecoder().decode(m))) stop('locked', LOCKED); }
  const secs = z.names.filter((n) => /^Contents\/section\d+\.xml$/i.test(n)).sort((a, b) => num(a.match(/\d+/)) - num(b.match(/\d+/)));
  if (!secs.length) stop('broken', BROKEN);
  let headOf = () => '';
  if (z.has('Contents/header.xml')) {
    const root = xmlOf(await z.read('Contents/header.xml')), pr = new Map(), nb = new Map();
    for (const p of root.getElementsByTagNameNS('*', 'paraPr')) { const h = kid(p, 'heading') ?? kid(kid(p, 'switch'), 'heading'); if (h && at(h, 'type') !== 'NONE') pr.set(at(p, 'id'), { type: at(h, 'type'), id: at(h, 'idRef'), lv: num(at(h, 'level')) }); }
    for (const n of root.getElementsByTagNameNS('*', 'numbering')) nb.set(at(n, 'id'), kids(n, 'paraHead').sort((a, b) => num(at(a, 'level')) - num(at(b, 'level'))).map((h) => ({ fmt: at(h, 'numFormat') ?? 'DIGIT', text: h.textContent, start: num(at(h, 'start'), 1) })));
    const next = numberer((id) => nb.get(id));
    headOf = (p) => { const h = pr.get(at(p, 'paraPrIDRef')); return !h ? '' : h.type === 'BULLET' ? '- ' : h.type === 'NUMBER' ? next(h.id, h.lv) : ''; };
  }
  const SKIP = new Set(['header', 'footer', 'footNote', 'endNote', 'hiddenComment', 'secPr', 'pic', 'ole', 'video', 'chart', 'autoNum', 'newNum', 'shapeComment', 'parameters']);
  const textIn = (t) => { let s = ''; for (const n of t.childNodes) s += n.nodeType === 3 ? n.data : n.nodeType !== 1 ? '' : n.localName === 'lineBreak' ? '\n' : n.localName === 'tab' || /Space$/.test(n.localName) ? ' ' : ''; return s; };
  const walkP = (p, out) => {
    let text = headOf(p); const lead = text.length, flush = () => { if (text.trim() && text.length > 0) para(out, text, T); text = ''; };
    const walk = (el) => { for (const c of kids(el)) {
      if (SKIP.has(c.localName)) continue;
      if (c.localName === 't') text += textIn(c);
      else if (c.localName === 'tbl') { if (text.length > lead) flush(); table(c, out); }
      else if (c.localName === 'p') { flush(); walkP(c, out); } else walk(c);
    } };
    walk(p);
    if (text.length > lead) flush();
  };
  const table = (tb, out) => {
    const cells = [];
    kids(tb, 'tr').forEach((tr, ri) => kids(tr, 'tc').forEach((tc, ci) => {
      const a = kid(tc, 'cellAddr'), s = kid(tc, 'cellSpan'), bs = [];
      for (const p of kids(kid(tc, 'subList'), 'p')) walkP(p, bs);
      cells.push({ t: cellText(bs), r: num(at(a, 'rowAddr'), ri), c: num(at(a, 'colAddr'), ci), rs: Math.max(1, num(at(s, 'rowSpan'), 1)), cs: Math.max(1, num(at(s, 'colSpan'), 1)), ...subOf(bs) });
    }));
    const t = tableOf(cells, T); if (cells.some((c) => c.sub)) t.rough = '표 안에 다른 표가 들어 있음';
    if (cells.length) out.push(t);
    const cap = kid(tb, 'caption'); if (cap) for (const p of cap.getElementsByTagNameNS('*', 'p')) walkP(p, out);
  };
  const out = [];
  for (const n of secs) { await T.rest(); for (const p of kids(xmlOf(await z.read(n)), 'p')) walkP(p, out); }
  notes.push('한글 문서는 쪽 번호가 파일에 적혀 있지 않아 원문 위치를 문단 순서로 표시합니다.');
  return out;
}

// ── DOCX: 압축 파일 안의 word/document.xml
async function readDocx(z, T, notes) {
  const root = xmlOf(await z.read('word/document.xml')), nums = new Map(), abs = new Map(), styles = new Map();
  if (z.has('word/numbering.xml')) {
    const n = xmlOf(await z.read('word/numbering.xml'));
    for (const a of kids(n, 'abstractNum')) abs.set(at(a, 'abstractNumId'), kids(a, 'lvl').map((l) => ({ fmt: at(kid(l, 'numFmt'), 'val') ?? 'decimal', text: at(kid(l, 'lvlText'), 'val') ?? '', start: num(at(kid(l, 'start'), 'val'), 1) })));
    for (const x of kids(n, 'num')) nums.set(at(x, 'numId'), at(kid(x, 'abstractNumId'), 'val'));
  }
  const numOf = (pPr) => { const p = kid(pPr, 'numPr'); return p ? { id: at(kid(p, 'numId'), 'val'), lv: num(at(kid(p, 'ilvl'), 'val')) } : null; };
  if (z.has('word/styles.xml')) for (const s of kids(xmlOf(await z.read('word/styles.xml')), 'style')) { const n = numOf(kid(s, 'pPr')); if (n?.id) styles.set(at(s, 'styleId'), n); }
  const next = numberer((id) => abs.get(nums.get(id)));
  const SKIP = new Set(['del', 'moveFrom', 'Fallback', 'pPr', 'rPr', 'tblPr', 'trPr', 'tcPr', 'instrText', 'delText', 'object', 'footnoteReference', 'commentReference', 'pict']);
  const walkP = (p, out) => {
    const pr = kid(p, 'pPr'), n = numOf(pr) ?? styles.get(at(kid(pr, 'pStyle'), 'val')); let text = '';
    const walk = (el) => { for (const c of kids(el)) {
      if (SKIP.has(c.localName)) continue;
      if (c.localName === 't') text += c.textContent; else if (c.localName === 'tab') text += ' '; else if (c.localName === 'br' || c.localName === 'cr') text += '\n';
      else if (c.localName === 'txbxContent') { const inner = []; body(c, inner); if (text.trim()) para(out, text, T); text = ''; out.push(...inner); } else walk(c);
    } };
    walk(p);
    if (text.trim()) para(out, (n?.id && n.id !== '0' ? next(n.id, n.lv) : '') + text, T);
  };
  const table = (tb, out) => {
    const cells = [], open = new Map(); let ri = 0;
    const trs = []; (function dig(el) { for (const c of kids(el)) if (c.localName === 'tr') trs.push(c); else if (/^(?:sdt|sdtContent|ins)$/.test(c.localName)) dig(c); })(tb);
    for (const tr of trs) {
      let c = num(at(kid(kid(tr, 'trPr'), 'gridBefore'), 'val'));
      const tcs = []; (function dig(el) { for (const x of kids(el)) if (x.localName === 'tc') tcs.push(x); else if (/^(?:sdt|sdtContent|ins)$/.test(x.localName)) dig(x); })(tr);
      for (const tc of tcs) {
        const pr = kid(tc, 'tcPr'), cs = Math.max(1, num(at(kid(pr, 'gridSpan'), 'val'), 1)), vm = kid(pr, 'vMerge');
        if (vm && at(vm, 'val') !== 'restart') { const up = open.get(c); if (up) up.rs++; c += cs; continue; }
        const bs = []; body(tc, bs);
        const x = { t: cellText(bs), r: ri, c, rs: 1, cs, ...subOf(bs) };
        cells.push(x); if (vm) open.set(c, x); else open.delete(c); c += cs;
      }
      ri++;
    }
    const t = tableOf(cells, T); if (cells.some((c) => c.sub)) t.rough = '표 안에 다른 표가 들어 있음';
    if (cells.length) out.push(t);
  };
  const body = (el, out) => { for (const c of kids(el)) if (c.localName === 'p') walkP(c, out); else if (c.localName === 'tbl') table(c, out); else if (/^(?:sdt|sdtContent|ins|smartTag|customXml)$/.test(c.localName)) body(c, out); };
  const out = [];
  await T.rest(); body(kid(root, 'body'), out);
  notes.push('워드 문서는 쪽 번호가 파일에 적혀 있지 않아 원문 위치를 문단 순서로 표시합니다.');
  return out;
}

// ── HWP 5: HWPX와 전혀 다른 형식. 복합 파일(CFB) 안의 BodyText/Section*을 풀어 기록(record) 단위로 읽는다
function cfbOpen(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), bad = () => stop('broken', BROKEN);
  if (b.length < 1536) bad();
  const ss = 1 << v.getUint16(30, true), ms = 1 << v.getUint16(32, true), cut = v.getUint32(56, true);
  if ((ss !== 512 && ss !== 4096) || ms !== 64) bad();
  const per = ss / 4, last = Math.ceil(b.length / ss), off = (s) => (s + 1) * ss, u32 = (o) => (o + 4 <= b.length ? v.getUint32(o, true) : 0xffffffff);
  const fatAt = []; for (let i = 0; i < 109; i++) { const s = v.getUint32(76 + i * 4, true); if (s < last) fatAt.push(s); }
  for (let s = v.getUint32(68, true), n = 0; s < last && n < last; n++) { for (let i = 0; i < per - 1; i++) { const x = u32(off(s) + i * 4); if (x < last) fatAt.push(x); } s = u32(off(s) + (per - 1) * 4); }
  const fat = (s) => { const f = fatAt[Math.floor(s / per)]; return f === undefined ? 0xffffffff : u32(off(f) + (s % per) * 4); };
  const chain = (s, next, limit) => { const out = [], seen = new Set(); while (s < 0xfffffffa) { if (seen.has(s) || out.length > limit) bad(); seen.add(s); out.push(s); s = next(s); } return out; };
  const join = (list, size, from, src) => { const out = new Uint8Array(list.length * size); list.forEach((s, i) => { const o = from(s); if (o < src.length) out.set(src.subarray(o, o + size), i * size); }); return out; };
  const big = (s) => join(chain(s, fat, last + 1), ss, off, b);
  const dir = big(v.getUint32(48, true)), dv = new DataView(dir.buffer), list = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) { const nl = dv.getUint16(o + 64, true); let name = ''; for (let i = 0; i + 2 < Math.min(nl, 64); i += 2) name += String.fromCharCode(dv.getUint16(o + i, true)); list.push({ name, type: dir[o + 66], left: dv.getUint32(o + 68, true), right: dv.getUint32(o + 72, true), child: dv.getUint32(o + 76, true), start: dv.getUint32(o + 116, true), size: dv.getUint32(o + 120, true) }); }
  if (!list[0]) bad();
  const mini = big(list[0].start), mf = big(v.getUint32(60, true)), mv = new DataView(mf.buffer), mfat = (s) => (s * 4 + 4 <= mf.length ? mv.getUint32(s * 4, true) : 0xffffffff);
  const files = new Map(), seen = new Set();
  (function dig(i, path) { if (!list[i] || seen.has(i)) return; seen.add(i); const e = list[i]; dig(e.left, path); if (e.type === 2) files.set(path + e.name, e); else if (e.type === 1) dig(e.child, `${path}${e.name}/`); dig(e.right, path); })(list[0].child, '');
  return { names: [...files.keys()], has: (n) => files.has(n), read: (n) => { const e = files.get(n); if (!e) return null; if (e.size > MAX.part) stop('bomb', '문서 조각이 지나치게 커서 멈췄습니다.'); if (e.size > b.length) bad(); if (!e.size) return new Uint8Array(0); const d = e.size < cut ? join(chain(e.start, mfat, mini.length / ms + 1), ms, (s) => s * ms, mini) : big(e.start); if (d.length < e.size) bad(); return d.subarray(0, e.size); } };
}
const [T_PARA, T_TEXT, T_CTRL, T_LIST, T_TABLE] = [66, 67, 71, 72, 77];
async function readHwp(c, T, notes) {
  const h = c.read('FileHeader');
  if (h.length < 40 || ascii(h, 0, 17) !== 'HWP Document File') stop('broken', BROKEN);
  const flag = new DataView(h.buffer, h.byteOffset).getUint32(36, true);
  if (flag & 2) stop('locked', LOCKED);
  if (flag & 4) stop('locked', '배포용(복사·수정 금지)으로 저장된 한글 문서라 읽을 수 없습니다. 원문 게시판에 일반 파일이 있는지 확인하거나 질문을 직접 적어 주세요.');
  if (flag & (16 | 256 | 1024)) stop('locked', '보안(DRM·인증서 암호)이 걸린 한글 문서라 읽을 수 없습니다. 보안이 없는 파일로 다시 불러와 주세요.');
  const secs = c.names.filter((n) => /^BodyText\/Section\d+$/.test(n)).sort((a, b) => num(a.match(/\d+$/)) - num(b.match(/\d+$/)));
  if (!secs.length) stop('broken', BROKEN);
  const out = [];
  for (const n of secs) {
    await T.rest();
    const raw = c.read(n), d = flag & 1 ? await inflate(raw, T, true) : raw, v = new DataView(d.buffer, d.byteOffset, d.byteLength), rec = [];
    for (let p = 0; p + 4 <= d.length;) { const x = v.getUint32(p, true); let len = x >>> 20; p += 4; if (len === 0xfff) { if (p + 4 > d.length) stop('broken', BROKEN); len = v.getUint32(p, true); p += 4; } if (p + len > d.length) stop('broken', BROKEN); rec.push({ tag: x & 0x3ff, lv: (x >>> 10) & 0x3ff, a: p, n: len }); p += len; if (rec.length > 500000) stop('long', '글이 너무 많은 문서입니다. 신청서 부분만 따로 저장해 불러와 주세요.'); }
    if (!rec.length || rec[0].tag !== T_PARA) stop('broken', BROKEN);
    const textOf = (r) => { let s = ''; for (let i = 0; i + 1 < r.n; i += 2) { const ch = v.getUint16(r.a + i, true); if (ch > 31) s += String.fromCharCode(ch); else if (ch === 10) s += '\n'; else if (ch === 13 || ch === 0) continue; else if (ch >= 24) s += ch === 24 ? '-' : ' '; else { if (ch === 9) s += ' '; i += 14; } } return s; };
    const endOf = (i) => { let j = i + 1; while (j < rec.length && rec[j].lv > rec[i].lv) j++; return j; };
    const paras = (i, end, to) => { while (i < end) { const j = Math.min(endOf(i), end); if (rec[i].tag === T_PARA) para1(i, j, to); i = j; } };
    const para1 = (i, end, to) => {
      const t = rec.slice(i + 1, end).find((r) => r.tag === T_TEXT && r.lv === rec[i].lv + 1);
      if (t) para(to, textOf(t), T);
      for (let j = i + 1; j < end;) { const e = Math.min(endOf(j), end); if (rec[j].tag === T_CTRL && rec[j].n >= 4) ctrl(j, e, to); j = e; }
    };
    const ctrl = (i, end, to) => {
      const id = String.fromCharCode(d[rec[i].a + 3], d[rec[i].a + 2], d[rec[i].a + 1], d[rec[i].a]);
      if (id === 'tbl ') {
        const tb = rec.slice(i + 1, end).findIndex((r) => r.tag === T_TABLE), cells = []; let rough = null;
        if (tb < 0) return;
        const lv = rec[i].lv + 1; let j = i + 2 + tb;
        while (j < end) {
          if (rec[j].tag !== T_LIST || rec[j].lv !== lv) { j++; continue; }
          let e = j + 1; while (e < end && !(rec[e].tag === T_LIST && rec[e].lv === lv)) e++;
          const o = rec[j].a, bs = [];
          paras(j + 1, e, bs);
          if (rec[j].n >= 16) cells.push({ t: cellText(bs), c: v.getUint16(o + 8, true), r: v.getUint16(o + 10, true), cs: Math.max(1, v.getUint16(o + 12, true)), rs: Math.max(1, v.getUint16(o + 14, true)), ...subOf(bs) });
          if (bs.some((b) => b.k === 't')) rough = '표 안에 다른 표가 들어 있음';
          j = e;
        }
        if (cells.some((x) => x.r > 2000 || x.c > 300)) stop('broken', BROKEN);
        if (cells.length) to.push({ ...tableOf(cells, T), ...(rough ? { rough } : {}) });
      } else if (id === 'gso ') { // 글상자. 그림·삽입 개체는 글이 없어 지나간다
        for (let j = i + 1; j < end; j++) if (rec[j].tag === T_LIST) { paras(j + 1, end, to); break; }
      }
    };
    paras(0, rec.length, out);
  }
  notes.push('한글 문서는 쪽 번호가 파일에 적혀 있지 않아 원문 위치를 문단 순서로 표시합니다.', '한글 구형(HWP) 파일은 자동으로 매겨진 번호(예: 1., 가.)가 빠질 수 있습니다. 한글에서 HWPX로 저장해 불러오면 더 정확합니다.');
  return out;
}

// ── TXT: 요즘 형식(UTF-8)과 옛 한글 형식(EUC-KR)을 구분해 읽는다
function readTxt(b, T, notes) {
  let s = null;
  if (starts(b, [0xff, 0xfe])) s = new TextDecoder('utf-16le').decode(b); else if (starts(b, [0xfe, 0xff])) s = new TextDecoder('utf-16be').decode(b);
  else { if (b.subarray(0, 8192).includes(0)) stop('type', `글자 파일이 아니라서 읽을 수 없습니다. ${SAVE_AS}`); for (const k of ['utf-8', 'euc-kr']) { try { s = new TextDecoder(k, { fatal: true }).decode(b); if (k === 'euc-kr') notes.push('옛 한글 형식(EUC-KR)의 텍스트로 읽었습니다.'); break; } catch { /* 다음 형식 */ } } }
  if (s == null || (s.match(/[\u0001-\u0008\u000e-\u001f\ufffd]/g)?.length ?? 0) > s.length / 100) stop('type', `글자 파일이 아니거나 글자가 깨져 읽을 수 없습니다. ${SAVE_AS}`);
  return textBlocks(s, T);
}
export function textBlocks(s, T = tracker({})) { // 붙여넣은 글도 같은 길로. 엑셀·한글 표에서 복사한 글(칸이 탭으로 나뉨)은 표로 본다
  const out = []; let tab = [];
  const flush = () => {
    const w = tab.map((l) => l.split('\t'));
    if (tab.length > 1 && w.every((r) => r.length === w[0].length)) out.push(tableOf(w.flatMap((r, ri) => r.map((t, c) => ({ t, r: ri, c, rs: 1, cs: 1 }))), T)); else for (const l of tab) para(out, l, T);
    tab = [];
  };
  for (const l of String(s).replace(/\r\n?/g, '\n').split('\n')) if (/\S.*\t|\t.*\S/.test(l)) tab.push(l); else { flush(); para(out, l, T); }
  flush();
  return out;
}

// ── PDF: 글자 위치와 표 선을 읽어 줄과 칸을 되살린다(pdf.js). 화면에 그리지 않으므로 문서 안 스크립트는 실행되지 않는다
let pdfLib = null;
async function readPdf(b, T, notes) {
  try { pdfLib ??= await import('./vendor/pdfjs/pdf.min.mjs'); } catch { stop('browser', '이 브라우저에서는 PDF를 읽지 못했습니다. 브라우저를 새 버전으로 바꾸거나 인터넷 연결을 확인해 주세요. 질문을 붙여넣어도 됩니다.'); }
  const base = new URL('./vendor/pdfjs/', import.meta.url).href, { OPS } = pdfLib;
  pdfLib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
  const task = pdfLib.getDocument({ data: b, cMapUrl: `${base}cmaps/`, cMapPacked: true, enableXfa: false, disableFontFace: true, useSystemFonts: false, useWasm: false, stopAtErrors: false, verbosity: 0 });
  const quit = () => { task.destroy().catch(() => {}); };
  T.signal?.addEventListener('abort', quit, { once: true });
  try {
    const doc = await task.promise.catch((e) => { T.check(); stop(e?.name === 'PasswordException' ? 'locked' : 'broken', e?.name === 'PasswordException' ? LOCKED : BROKEN); });
    if (doc.numPages > MAX.pages) stop('long', `${doc.numPages}쪽짜리 문서입니다. ${MAX.pages}쪽까지 읽을 수 있으니 신청서 부분만 따로 저장해 불러와 주세요.`);
    const out = [], blank = [];
    for (let n = 1; n <= doc.numPages; n++) {
      T.say(`${n} / ${doc.numPages}쪽 읽는 중`); await T.rest();
      const page = await doc.getPage(n), tc = await page.getTextContent();
      const items = tc.items.filter((x) => x.str?.trim()).map((x) => ({ s: x.str, x: x.transform[4], y: x.transform[5], w: x.width, h: Math.hypot(x.transform[2], x.transform[3]) || x.height || 10 }));
      if (items.reduce((a, x) => a + x.s.trim().length, 0) < 10) { blank.push(n); page.cleanup(); continue; } // 글자가 없는 쪽(사진·스캔)
      const grids = gridsOf(linesOf(await page.getOperatorList(), OPS, pdfLib.Util));
      const free = [];
      for (const it of items) { const cx = it.x + Math.min(it.w / 2, it.h), cy = it.y + it.h * 0.35, g = grids.find((q) => cx > q.x0 && cx < q.x1 && cy > q.y0 && cy < q.y1); if (g) g.put(it, cx, cy); else free.push(it); }
      const parts = [...linesFrom(free).map((l) => ({ y: l.y, l })), ...grids.filter((g) => g.any).map((g) => ({ y: g.y1, g }))].sort((p, q) => q.y - p.y), right = Math.max(...items.map((x) => x.x + x.w), page.view[2] - page.view[0] - Math.min(...items.map((x) => x.x)) - 12); // 글이 짧은 쪽에서는 왼쪽 여백으로 오른쪽 끝을 가늠한다
      let last = null;
      for (const p of parts) {
        if (p.g) { last = null; const t = tableOf(p.g.cells(), T, n); if (p.g.rough) t.rough = p.g.rough; out.push(t); continue; }
        const t = clean(p.l.t).replace(/[ \t]+/g, ' ').trim();
        if (!t || /^[-–\s]*\d{1,3}\s*(?:\/\s*\d+)?[-–\s]*$/.test(t)) continue; // 쪽 번호
        if (last && p.l.x > last.x - 2 && last.end > right - last.h * 2.5 && last.y - p.l.y < last.h * 2.6 && !MARK.test(t)) { out.at(-1).text += (last.sp ? ' ' : '') + t; T.count(t); } else { T.count(t); out.push({ k: 'p', text: t, page: n }); }
        last = { x: last && !MARK.test(t) ? Math.min(last.x, p.l.x) : p.l.x, end: p.l.end, y: p.l.y, h: p.l.h, sp: /\s$/.test(p.l.t) || /[A-Za-z,.)]$/.test(t) };
      }
      page.cleanup();
    }
    if (!out.length) stop('scan', '사진이나 스캔으로 만든 PDF라 글자를 꺼낼 수 없습니다. 글자를 마우스로 끌어 선택할 수 있는 PDF나 한글·워드 원본을 불러와 주세요.');
    if (blank.length) notes.push(`${blank.slice(0, 10).join(', ')}${blank.length > 10 ? ' …' : ''}쪽은 글자가 없어(사진·스캔이나 빈 쪽) 읽지 못했습니다. 원문을 확인해 주세요.`);
    notes.push('PDF의 표는 그려진 선을 보고 칸을 되살린 것입니다. 원문과 비교해 주세요.');
    return { blocks: out, pages: doc.numPages };
  } catch (e) { if (e instanceof FormError) throw e; T.check(); stop('broken', BROKEN); } finally { T.signal?.removeEventListener('abort', quit); quit(); }
}
const MARK = /^(?:[□■○●◦◇◆▪▫▶▷※*•·\-–―‧<＜\[【(（]|[①-⑳]|제\s?\d+|\d{1,2}(?:[-.]\d{1,2})*[.)]|[가-하][.)]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4}\.)/;
function linesFrom(items) { // 같은 높이의 글자를 한 줄로. 떨어진 만큼 띄운다
  const rows = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) { const r = rows.find((q) => Math.abs(q.y - it.y) < Math.min(q.h, it.h) * 0.5); if (r) { r.list.push(it); r.h = Math.max(r.h, it.h); } else rows.push({ y: it.y, h: it.h, list: [it] }); }
  return rows.map((r) => {
    r.list.sort((a, b) => a.x - b.x); let t = '', end = null;
    for (const it of r.list) { if (end !== null) { const gap = it.x - end; if (gap > r.h * 0.22 && !/\s$/.test(t) && !/^\s/.test(it.s)) t += ' '; } t += it.s; end = it.x + it.w; }
    return { t, x: r.list[0].x, end, y: r.y, h: r.h };
  });
}
function linesOf(ops, OPS, Util) { // 그리기 명령에서 가로선·세로선만 모은다
  const H = [], V = [], st = []; let m = [1, 0, 0, 1, 0, 0];
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const line = (a, b) => { const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]); if (dy < 1.5 && dx > 4) H.push({ y: (a[1] + b[1]) / 2, a: Math.min(a[0], b[0]), b: Math.max(a[0], b[0]) }); else if (dx < 1.5 && dy > 4) V.push({ x: (a[0] + b[0]) / 2, a: Math.min(a[1], b[1]), b: Math.max(a[1], b[1]) }); };
  ops.fnArray.forEach((f, i) => {
    const g = ops.argsArray[i];
    if (f === OPS.save) st.push(m); else if (f === OPS.restore) m = st.pop() ?? m; else if (f === OPS.transform) m = Util.transform(m, g);
    else if (f === OPS.paintFormXObjectBegin) { st.push(m); if (g?.[0]) m = Util.transform(m, g[0]); } else if (f === OPS.paintFormXObjectEnd) m = st.pop() ?? m;
    else if (f === OPS.constructPath) {
      if (g[0] === OPS.endPath || H.length + V.length > 20000) return; // 보이지 않는 길(자르기)
      const p = g[1]?.[0]; if (!p || typeof p === 'string' || p.length === undefined) return;
      let s = null, c = null, path = []; const done = () => { // 가는 네모(선처럼 칠한 것)는 선 하나로, 큰 네모는 네 변으로
        if (path.length >= 4) { const xs = path.map((q) => q[0]), ys = path.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); if (y1 - y0 < 2.5 && x1 - x0 > 4) { line([x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]); path = []; return; } if (x1 - x0 < 2.5 && y1 - y0 > 4) { line([(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]); path = []; return; } }
        for (let k = 1; k < path.length; k++) line(path[k - 1], path[k]); path = [];
      };
      for (let k = 0; k < p.length;) { const o = p[k++]; if (o === 0) { done(); s = c = pt(p[k], p[k + 1]); path = [c]; k += 2; } else if (o === 1) { c = pt(p[k], p[k + 1]); path.push(c); k += 2; } else if (o === 2) { c = pt(p[k + 4], p[k + 5]); done(); path = [c]; k += 6; } else if (o === 3) { c = pt(p[k + 2], p[k + 3]); done(); path = [c]; k += 4; } else if (o === 4) { if (s) path.push(s); } else break; }
      done();
    }
  });
  return { H, V };
}
function gridsOf({ H, V }) {
  const near = 3, groups = [], all = [...H.map((l) => ({ ...l, h: 1 })), ...V.map((l) => ({ ...l, h: 0 }))];
  const hit = (p, q) => (p.h === q.h ? (p.h ? Math.abs(p.y - q.y) < near : Math.abs(p.x - q.x) < near) && p.a < q.b + near && q.a < p.b + near : p.h ? q.x > p.a - near && q.x < p.b + near && p.y > q.a - near && p.y < q.b + near : hit(q, p));
  const left = new Set(all);
  if (all.length > 6000) return [];
  while (left.size) { const g = [left.values().next().value]; left.delete(g[0]); for (let i = 0; i < g.length; i++) for (const q of left) if (hit(g[i], q)) { left.delete(q); g.push(q); } groups.push(g); }
  const uniq = (vs) => { const s = [...vs].sort((a, b) => a - b), out = []; for (const x of s) if (!out.length || x - out.at(-1) > near) out.push(x); return out; };
  return groups.map((g) => {
    const hs = g.filter((l) => l.h), vs = g.filter((l) => !l.h), xs = uniq(vs.map((l) => l.x)), ys = uniq(hs.map((l) => l.y)).reverse();
    const C = xs.length - 1, R = ys.length - 1;
    if (C < 1 || R < 1 || C * R > MAX.cells || C * R < 1) return null;
    const v = (x, y) => vs.some((l) => Math.abs(l.x - x) <= near && l.a - near < y && l.b + near > y), h = (y, x) => hs.some((l) => Math.abs(l.y - y) <= near && l.a - near < x && l.b + near > x);
    const up = Array.from({ length: C * R }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i]; return i; }, tie = (a, b) => { const [x, y] = [top(a), top(b)]; if (x !== y) up[Math.max(x, y)] = Math.min(x, y); };
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const mx = (xs[c] + xs[c + 1]) / 2, my = (ys[r] + ys[r + 1]) / 2; if (c < C - 1 && !v(xs[c + 1], my)) tie(r * C + c, r * C + c + 1); if (r < R - 1 && !h(ys[r + 1], mx)) tie(r * C + c, (r + 1) * C + c); }
    const cell = new Map(); let rough = null;
    for (let i = 0; i < C * R; i++) { const t = top(i), r = Math.floor(i / C), c = i % C, x = cell.get(t) ?? { r0: r, r1: r, c0: c, c1: c, n: 0, its: [] }; x.r0 = Math.min(x.r0, r); x.r1 = Math.max(x.r1, r); x.c0 = Math.min(x.c0, c); x.c1 = Math.max(x.c1, c); x.n++; cell.set(t, x); }
    for (const x of cell.values()) if (x.n !== (x.r1 - x.r0 + 1) * (x.c1 - x.c0 + 1)) rough = '선이 끊겨 칸을 정확히 나누지 못함';
    if (cell.size === 1 && xs[1] - xs[0] < 30) return null;
    return { x0: xs[0], x1: xs[C], y0: ys[R], y1: ys[0], rough, any: false,
      put(it, x, y) { let c = 0, r = 0; while (c < C - 1 && x > xs[c + 1]) c++; while (r < R - 1 && y < ys[r + 1]) r++; cell.get(top(r * C + c)).its.push(it); this.any = true; },
      cells: () => [...cell.values()].map((x) => { const ls = linesFrom(x.its), end = xs[x.c1 + 1]; let t = ''; ls.forEach((l, i) => { const p = ls[i - 1], s = l.t.trim(); t += !p ? s : p.end > end - p.h * 1.6 && !MARK.test(s) && !/[)）]$/.test(p.t.trim()) ? (/\s$/.test(p.t) ? ' ' : '') + s : `\n${s}`; }); return { t, r: x.r0, c: x.c0, rs: x.r1 - x.r0 + 1, cs: x.c1 - x.c0 + 1 }; }) };
  }).filter(Boolean).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).filter((g, i, l) => !l.slice(0, i).some((o) => { const inside = g.x0 > o.x0 - 2 && g.x1 < o.x1 + 2 && g.y0 > o.y0 - 2 && g.y1 < o.y1 + 2; if (inside && !o.rough && g.y1 - g.y0 > 12) o.rough = '표 안에 다른 표나 네모가 들어 있음'; return inside; }));
}

// ── 시작점
export async function readForm(file, opt = {}) {
  const T = tracker(opt), notes = [], name = clean(file.name || '이름 없는 파일').slice(0, 200), ext = extOf(name);
  if (file.size > MAX.file) stop('big', `파일이 ${sizeText(file.size)}로 너무 큽니다. ${sizeText(MAX.file)}까지 불러올 수 있습니다. 신청서 부분만 따로 저장해 주세요.`);
  T.say('파일 형식 확인 중'); T.check();
  let b;
  try { b = new Uint8Array(await file.arrayBuffer()); } catch { stop('broken', '파일을 열 수 없습니다. 파일이 옮겨졌거나 다른 프로그램에서 쓰고 있는지 확인해 주세요.'); }
  const kind = sniff(b), hash = await finger(b);
  let type = kind, got;
  if (kind === 'zip') {
    const z = zipOpen(b, T);
    if (z.names.some((n) => /^Contents\/section\d+\.xml$/i.test(n)) || z.has('Contents/content.hpf')) type = 'hwpx'; else if (z.has('word/document.xml')) type = 'docx';
    else stop('type', z.has('xl/workbook.xml') ? '엑셀 파일은 읽지 않습니다. 표를 복사해 붙여넣거나 PDF로 저장해 불러와 주세요.' : z.has('ppt/presentation.xml') ? '파워포인트 파일은 읽지 않습니다. PDF로 저장해 불러와 주세요.' : '압축(ZIP) 파일입니다. 압축을 푼 뒤 안에 있는 신청서 파일을 불러와 주세요.');
    T.say(`${TYPES[type]} 문서 읽는 중`);
    got = type === 'hwpx' ? await readHwpx(z, T, notes) : await readDocx(z, T, notes);
  } else if (kind === 'cfb') {
    const c = cfbOpen(b);
    if (c.has('EncryptedPackage')) stop('locked', LOCKED);
    if (!c.has('FileHeader')) stop('type', c.has('WordDocument') ? `옛 워드 형식(DOC)이라 읽을 수 없습니다. 워드에서 DOCX로 저장해 다시 불러와 주세요.` : c.has('Workbook') ? '옛 엑셀 파일은 읽지 않습니다. 표를 복사해 붙여넣거나 PDF로 저장해 불러와 주세요.' : `읽을 수 없는 형식입니다. ${SAVE_AS}`);
    type = 'hwp'; T.say(`${TYPES.hwp} 문서 읽는 중`); got = await readHwp(c, T, notes);
  } else if (kind === 'pdf') got = await readPdf(b, T, notes); else got = readTxt(b, T, notes);
  const { blocks, pages = null } = Array.isArray(got) ? { blocks: got } : got;
  T.check();
  const chars = blocks.reduce((n, x) => n + (x.k === 'p' ? x.text.length : x.rows.flat().reduce((m, c) => m + c.t.length, 0)), 0);
  if (chars < 2) stop('none', '문서에서 글자를 찾지 못했습니다. 그림으로만 만든 문서일 수 있습니다. 질문을 직접 적거나 붙여넣어 주세요.');
  if (ext && ext !== type && !(type === 'txt' && ['text', 'md', 'csv'].includes(ext))) notes.unshift(`파일 이름은 .${ext}이지만 실제 내용은 ${TYPES[type]} 형식이라 그 형식으로 읽었습니다.`);
  return { type, name, size: file.size, ext, hash, blocks, pages, chars, notes };
}
async function finger(b) { // 같은 파일인지 알아보는 표. 내용을 되살릴 수 없는 짧은 값이다
  try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { let h = 2166136261; for (const x of b) h = Math.imul(h ^ x, 16777619); return `f${(h >>> 0).toString(16)}-${b.length}`; }
}
