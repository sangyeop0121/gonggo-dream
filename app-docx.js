// 지원서 → 워드 문서(.docx). 브라우저 기본 기능만 쓴다(라이브러리 없음). 만들기만 하고 저장본은 건드리지 않는다.
// 순서: 지원서 제목 → 공고명 → 항목마다 제목과 쓴 글. 빈 항목은 '작성 필요'. 글은 [제출용 본문]과 같이 근거 번호와 꾸밈 기호만 뺀다.
import { cleanText } from './assist-final.js';

export const TODO = '작성 필요';
// 문서에 넣을 수 없는 글자(제어 문자, 짝이 없는 글자)를 빼고, 특수문자를 바꿔 넣는다
const esc = (t) => String(t ?? '').normalize('NFC').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, (m) => (m.length === 2 ? m : '')).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (line) => line.split('\t').map((s) => `<w:r><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`).join('<w:r><w:tab/></w:r>');
const para = (text, style = '') => String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${l ? run(l) : ''}</w:p>`).join('');
const oneLine = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', FONT = '맑은 고딕', PKG = 'http://schemas.openxmlformats.org/package/2006', DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const style = (id, name, ppr, rpr) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:eastAsia="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style('Title', 'Title', '<w:spacing w:after="120"/>', '<w:b/><w:sz w:val="34"/><w:szCs w:val="34"/>')}${style('Notice', 'Notice', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="808080"/></w:pBdr><w:spacing w:after="240"/>', '')}${style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="26"/><w:szCs w:val="26"/>')}${style('Todo', 'Todo', '', '<w:b/><w:color w:val="C00000"/>')}</w:styles>`;

export function docxParts({ title, notice, items }) { // → [[파일 이름, 글]]
  const body = [para(oneLine(title) || '제목 없는 지원서', 'Title'), para(`공고명: ${oneLine(notice) || '확인 필요'}`, 'Notice'), ...items.map((it) => { const t = cleanText(it.text); return para(oneLine(it.title) || '제목 없음', 'Heading1') + (t ? para(t) : para(TODO, 'Todo')); })].join('');
  return [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${TYPE}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1304" w:bottom="1440" w:left="1304" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ['word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`],
    ['word/styles.xml', STYLES],
  ];
}

// ── 여러 글을 한 파일로 묶기(압축하지 않는 ZIP)
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const bin = (...f) => { const out = new Uint8Array(f.reduce((n, [s]) => n + s, 0)), v = new DataView(out.buffer); let p = 0; for (const [s, x] of f) { if (s === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += s; } return out; };
export function zip(parts) {
  const te = new TextEncoder(), local = [], dir = []; let at = 0;
  for (const [name, text] of parts) {
    const n = te.encode(name), d = te.encode(text), same = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc32(d)], [4, d.length], [4, d.length], [2, n.length], [2, 0]]; // 0x0800: 이름이 UTF-8, 0x21: 1980-01-01
    local.push(bin([4, 0x04034B50], ...same), n, d);
    dir.push(bin([4, 0x02014B50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n);
    at += 30 + n.length + d.length;
  }
  const size = dir.reduce((n, x) => n + x.length, 0), all = [...local, ...dir, bin([4, 0x06054B50], [2, 0], [2, 0], [2, parts.length], [2, parts.length], [4, size], [4, at], [2, 0])];
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}
export const DOCX_TYPE = `${TYPE}.document`;
export const makeDocx = (x) => zip(docxParts(x));
export const docxName = (title) => `${[...String(title ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ')].slice(0, 80).join('').replace(/^[. ]+|[. ]+$/g, '') || '지원서'}.docx`;
