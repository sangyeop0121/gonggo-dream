// 화면이 쓰는 JS 파일에 '내용으로 만든 번호'를 붙인다(index.html의 importmap). npm 설치 없음.
//   node scripts/version.mjs          → index.html을 고친다. JS 파일을 고친 뒤, 커밋하기 전에 한 번 실행한다
//   node scripts/version.mjs --check  → 맞는지 보기만 한다(틀리면 1로 끝남)
// 약관·개인정보 안내의 인터넷 주소(terms.html·privacy.html)도 account-docs.js의 글로 함께 만든다. 두 파일은 직접 고치지 않는다.
// 왜: 배포 직후 브라우저에 남은 옛 JS와 새 index.html이 섞이면 화면이 멈춘다(GitHub Pages는 파일을 10분 동안 기억하게 한다).
//     번호가 바뀐 파일만 새로 받고, 그대로인 파일은 기억해 둔 것을 쓴다. JS끼리 부르는 것(import)에도 같은 번호가 붙는다.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DOCS } from '../account-docs.js';

const at = (f) => new URL(`../${f}`, import.meta.url), html = readFileSync(at('index.html'), 'utf8');
const RE = /(<script type="importmap" id="versions">)([\s\S]*?)(<\/script>)/, names = (s) => [...s.matchAll(/^import\s[^;]*?from\s+'\.\/([\w.-]+\.js)'/gm)].map((m) => m[1]);
if (!RE.test(html)) { console.error('index.html에서 버전 목록(importmap)을 찾지 못했습니다.'); process.exit(1); }
const seen = new Map(), todo = names(html);
while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; const s = readFileSync(at(f), 'utf8'); seen.set(f, createHash('sha256').update(s).digest('hex').slice(0, 10)); todo.push(...names(s)); }
const map = JSON.stringify({ imports: Object.fromEntries([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, v]) => [`./${f}`, `./${f}?v=${v}`])) }), old = html.match(RE)[2].trim();
if (old === map) console.log(`버전 번호가 맞습니다(JS ${seen.size}개).`);
else if (process.argv.includes('--check')) { console.error('JS 파일이 바뀌었는데 버전 번호가 옛것입니다. node scripts/version.mjs 를 실행해 주세요.'); process.exit(1); } else { writeFileSync(at('index.html'), html.replace(RE, (_, a, b, c) => a + map + c)); console.log(`버전 번호를 새로 적었습니다(JS ${seen.size}개).`); }

// 사이트 안의 창과 같은 글을 담은 안내 페이지. 글이 파일에 그대로 들어 있어 로그인이나 스크립트 없이 읽을 수 있다
const page = (d, other) => `<!DOCTYPE html>
<!-- scripts/version.mjs가 account-docs.js의 글로 만든 파일. 직접 고치지 않는다 -->
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${DOCS[d].title} · 공고드림</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif; line-height: 1.7; color: #0F3D2E; background: #FFFFFF; word-break: keep-all; overflow-wrap: anywhere; }
  header { background: #0F3D2E; } header a { display: block; max-width: 720px; margin: 0 auto; padding: 16px 24px; color: #FFFFFF; font-size: 1.125rem; font-weight: 700; text-decoration: none; }
  main { max-width: 720px; margin: 0 auto; padding: 24px 24px 48px; } h1 { margin: 0 0 8px; font-size: 1.5rem; line-height: 1.35; } h2 { margin: 28px 0 6px; font-size: 1.0625rem; } h1, h2 { color: #0F3D2E; }
  ul { margin: 0; padding-left: 20px; } li { margin: 6px 0; } p { margin: 6px 0; } main a { color: #1F5A99; } .muted { margin-top: 28px; color: #55635B; font-size: .875rem; }
  nav { margin-top: 24px; padding-top: 12px; border-top: 1px solid #DDE6E0; } nav a { display: inline-flex; align-items: center; min-height: 44px; margin-right: 20px; } :focus-visible { outline: 2px solid #2F7DD1; outline-offset: 2px; } header a:focus-visible { outline-color: #FFFFFF; }
</style>
</head>
<body>
<header><a href="./index.html">공고드림</a></header>
<main>
<h1>${DOCS[d].title}</h1>
${DOCS[d].html().replace(/<(\/?)h3>/g, '<$1h2>').replace(/(<h2>|<p class="muted)/g, '\n$1').trim()}
<nav aria-label="다른 화면"><a href="./${other}.html">${DOCS[other].title}</a><a href="./index.html">공고드림으로 가기</a></nav>
</main>
</body>
</html>
`;
for (const [d, other] of [['terms', 'privacy'], ['privacy', 'terms']]) {
  const f = `${d}.html`, want = page(d, other); let now = ''; try { now = readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n'); } catch { /* 아직 없음 */ }
  if (now === want) console.log(`${f}이 안내 글과 같습니다.`);
  else if (process.argv.includes('--check')) { console.error(`${f}이 안내 글과 다릅니다. node scripts/version.mjs 를 실행해 주세요.`); process.exitCode = 1; } else { writeFileSync(at(f), want); console.log(`${f}을 새로 만들었습니다.`); }
}
