// Supabase 웹 편집기에 붙여넣을 한 파일을 만든다: 화면과 같은 규칙·가상 자료(assist-live.js 등)와 supabase/src/handler.js를 하나로 합친다. 설치할 것 없음.
//   node scripts/build-assistant.mjs         → supabase/functions/application-assistant/index.ts 다시 만들기
//   node scripts/build-assistant.mjs --check → 만들어 둔 파일이 지금 코드와 같은지만 본다
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), start = resolve(root, 'supabase/src/handler.js'), out = resolve(root, 'supabase/functions/application-assistant/index.ts');
const done = new Map(), list = [], going = new Set(), nameOf = (f) => `M_${basename(f, '.js').replace(/\W/g, '_')}`;
function add(file, want = []) {
  if (done.has(file)) { for (const n of want) if (!done.get(file).includes(n)) throw new Error(`${relative(root, file)}에서 ${n}을(를) 찾지 못했습니다.`); return; } if (going.has(file)) throw new Error(`서로 불러오는 파일: ${file}`); going.add(file);
  const names = [];
  let s = (basename(file) === 'ai-config.js' ? "export const AI_SERVER = { url: '', plan: 'off', company: '', keep: '', timeout: 90000 }; // 화면용 주소 설정은 서버에 넣지 않는다\n" : readFileSync(file, 'utf8')).replace(/^import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)';?/gm, (_, what, from) => { const f = resolve(dirname(file), from); add(f, what.split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)); return `const {${what.replace(/\bas\b/g, ':')}} = ${nameOf(f)};`; });
  s = s.replace(/^export (async function|function\*?|class) (\w+)/gm, (_, k, n) => { names.push(n); return `${k} ${n}`; })
    .replace(/^export const (\w+)( = [^\n]*)/gm, (_, n, rest) => { names.push(n, ...[...(rest.match(/^ = [^,;()[\]{}]+((?:, \w+ = [^,;()[\]{}]+)+);/)?.[1] ?? '').matchAll(/, (\w+) = /g)].map((m) => m[1])); return `const ${n}${rest}`; });
  for (const n of want) if (!names.includes(n)) throw new Error(`${relative(root, file)}에서 ${n}을(를) 찾지 못했습니다.`);
  if (/^(?:import|export)\b/m.test(s)) throw new Error(`바꾸지 못한 줄이 있습니다: ${relative(root, file)}: ${s.match(/^(?:import|export)\b.*/m)[0].slice(0, 100)}`);
  done.set(file, names); list.push(`// ───── ${relative(root, file)}\nconst ${nameOf(file)} = (() => {\n${s.trimEnd()}\nreturn { ${names.join(', ')} };\n})();`);
}
add(start);
const text = `// @ts-nocheck
// 공고드림 · 지원서 AI 체험 서버 함수 (이름: application-assistant)
// 이 파일은 저절로 만든 것입니다. 전체를 그대로 Supabase 웹 편집기에 붙여넣으세요. 인증키는 이 안에 없습니다(Secrets에서만 읽습니다).
// 고치려면 supabase/src/handler.js 등을 고친 뒤 \`node scripts/build-assistant.mjs\`를 실행합니다.

${list.join('\n\n')}

Deno.serve(M_handler.makeHandler({ env: (k) => Deno.env.get(k), fetch: (...a) => fetch(...a), log: (t) => console.log(t) }));
`;
if (process.argv.includes('--check')) {
  let now = ''; try { now = readFileSync(out, 'utf8'); } catch { /* 아직 없음 */ }
  if (now !== text) { console.error('서버 함수 파일이 지금 코드와 다릅니다. node scripts/build-assistant.mjs 를 실행하세요.'); process.exit(1); }
  console.log('서버 함수 파일이 지금 코드와 같습니다.');
} else { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, text); console.log(`${relative(root, out)} ${text.length.toLocaleString()}자`); }
