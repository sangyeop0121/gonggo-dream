// 화면이 쓰는 JS 파일에 '내용으로 만든 번호'를 붙인다(index.html의 importmap). npm 설치 없음.
//   node scripts/version.mjs          → index.html을 고친다. JS 파일을 고친 뒤, 커밋하기 전에 한 번 실행한다
//   node scripts/version.mjs --check  → 맞는지 보기만 한다(틀리면 1로 끝남)
// 왜: 배포 직후 브라우저에 남은 옛 JS와 새 index.html이 섞이면 화면이 멈춘다(GitHub Pages는 파일을 10분 동안 기억하게 한다).
//     번호가 바뀐 파일만 새로 받고, 그대로인 파일은 기억해 둔 것을 쓴다. JS끼리 부르는 것(import)에도 같은 번호가 붙는다.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const at = (f) => new URL(`../${f}`, import.meta.url), html = readFileSync(at('index.html'), 'utf8');
const RE = /(<script type="importmap" id="versions">)([\s\S]*?)(<\/script>)/, names = (s) => [...s.matchAll(/^import\s[^;]*?from\s+'\.\/([\w.-]+\.js)'/gm)].map((m) => m[1]);
if (!RE.test(html)) { console.error('index.html에서 버전 목록(importmap)을 찾지 못했습니다.'); process.exit(1); }
const seen = new Map(), todo = names(html);
while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; const s = readFileSync(at(f), 'utf8'); seen.set(f, createHash('sha256').update(s).digest('hex').slice(0, 10)); todo.push(...names(s)); }
const map = JSON.stringify({ imports: Object.fromEntries([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, v]) => [`./${f}`, `./${f}?v=${v}`])) }), old = html.match(RE)[2].trim();
if (old === map) console.log(`버전 번호가 맞습니다(JS ${seen.size}개).`);
else if (process.argv.includes('--check')) { console.error('JS 파일이 바뀌었는데 버전 번호가 옛것입니다. node scripts/version.mjs 를 실행해 주세요.'); process.exit(1); } else { writeFileSync(at('index.html'), html.replace(RE, (_, a, b, c) => a + map + c)); console.log(`버전 번호를 새로 적었습니다(JS ${seen.size}개).`); }
