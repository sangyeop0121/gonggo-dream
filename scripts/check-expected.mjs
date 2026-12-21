// 공고드림 2단계 검사: judge.js로 회사 A를 판정해 사람이 판정한 기대 결과(data/expected_A.json)와 비교
// 실행: node scripts/check-expected.mjs
// 다른 건이 있어도 규칙을 자동으로 고치지 않는다. 왜 다른지와 고칠 방법 제안만 보여 준다.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge, judgeAll, STATUS_ORDER } from '../judge.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(ROOT, 'data', f), 'utf8'));

const notices = load('notices.json');
const rules = load('rules.json');
const { companies } = load('companies.json');
const expected = load('expected_A.json');
const byId = new Map(notices.items.map((n) => [n.id, n]));
const fmtReasons = (rs, pad = '     ') => rs.map((r) => `${pad}[${r.effect}] ${r.text}`).join('\n');

console.log(`공고 자료: ${notices.source} ${notices.updatedAt} 기준 ${notices.count}건${notices.sample ? ' (예시 데이터)' : ''}`);

// ─── (1) 회사별 판정 개수
console.log('\n(1) 회사별 판정 개수');
console.log(`회사 | ${STATUS_ORDER.join(' | ')} | 합계`);
for (const c of companies) {
  const res = judgeAll(notices.items, c, rules);
  const cnt = STATUS_ORDER.map((s) => res.filter((r) => r.status === s).length);
  console.log(`${c.id} ${c.name} | ${cnt.join(' | ')} | ${res.length}`);
}

// ─── (2) 회사 A 상위 10건
const A = companies.find((c) => c.id === expected.company);
const top = judgeAll(notices.items, A, rules).slice(0, 10);
console.log(`\n(2) 회사 ${A.id} 상위 10건 (판정 순서 → 점수 순)`);
top.forEach((r, i) => {
  console.log(`\n${i + 1}. [${r.status} · ${r.score}점] ${r.notice.title}  (${r.notice.id})`);
  console.log(fmtReasons(r.reasons));
});

// ─── (3) 기대 판정과 비교
console.log(`\n(3) 기대 판정 비교 — 회사 ${A.id} ${A.name}`);
const rows = [];
const diffs = [];
let skipped = 0;
for (const e of expected.items) {
  const n = e.id && e.id !== '없음' ? byId.get(e.id) : null;
  if (!n) {
    skipped++;
    console.log(`  건너뜀: ${e.name} (${e.id === '없음' ? '공고번호 없음' : '지금 목록에 없음(마감 등)'})`);
    continue;
  }
  const r = judge(n, A, rules);
  const ok = r.status === e.expected;
  rows.push(ok);
  console.log(`  ${ok ? '일치' : '다름'} | ${e.name} | 사람: ${e.expected} | 앱: ${r.status}`);
  if (!ok) diffs.push({ e, n, r });
}
const total = rows.length;
const hit = rows.filter(Boolean).length;
console.log(`\n일치율: ${hit}/${total} (${total ? Math.round((hit / total) * 100) : 0}%)${skipped ? ` · 건너뜀 ${skipped}건` : ''}`);

// 다른 건: 이유 설명 + 고칠 방법 제안 (자동 수정 안 함)
function suggest(e, r) {
  const decisive = r.reasons.filter((x) => x.effect === r.status || (r.status === '적합 후보' && x.effect === '적합'));
  const why = decisive.length ? decisive.map((x) => x.text) : ['(결정적인 이유 없음)'];
  const tips = [];
  if (e.expected === '부적합' && r.status !== '부적합')
    tips.push(`사람은 '${e.humanReason}' 때문에 부적합으로 봤지만 앱은 그 조건 단어를 찾지 못했습니다. → data/rules.json 단어 사전에 해당 표현을 추가할지 검토`);
  if (r.status === '부적합' && e.expected !== '부적합')
    tips.push('앱이 부적합으로 본 규칙이 사람보다 엄격합니다. → 위 근거 단어가 필수 조건이 아닌 경우(여러 대상 중 하나, 우대 등)인지 원문을 보고, 맞다면 rules.json에서 그 단어를 빼거나 \'우대\' 처리 검토');
  if (e.expected === '확인 필요' && r.status === '적합 후보')
    tips.push(`사람이 본 애매한 점('${e.humanReason}')을 앱 규칙이 모릅니다. → rules.json의 unverifiableWords(회사 정보로 확인할 수 없는 자격)나 schedule.notOpenWords에 표현 추가 검토`);
  if (e.expected === '적합 후보' && r.status === '확인 필요')
    tips.push('앱이 위 근거로 확인 필요로 내렸습니다. → 그 근거가 정말 애매한지 원문을 보고, 아니라면 해당 단어를 rules.json에서 빼는 것을 검토(사람 판정은 공고명만 본 것이라 앱이 더 정확할 수도 있음)');
  if (e.expected === '안내' || r.status === '안내')
    tips.push('안내(통합 공고) 분류 단어가 다릅니다. → rules.json의 noticeOnlyWords 검토');
  if (!tips.length) tips.push('원문을 보고 사람 판정과 앱 판정 중 어느 쪽이 맞는지 먼저 정해 주세요.');
  return { why, tips };
}

if (diffs.length) {
  console.log('\n다른 건 설명 (규칙은 고치지 않았습니다. 고칠지는 사용자가 결정)');
  for (const { e, n, r } of diffs) {
    const { why, tips } = suggest(e, r);
    console.log(`\n■ ${e.name} (${n.id})`);
    console.log(`  사람: ${e.expected} — ${e.humanReason}`);
    console.log(`  앱  : ${r.status} — 근거:`);
    for (const w of why) console.log(`     · ${w}`);
    console.log('  고칠 방법 제안:');
    for (const t of tips) console.log(`     · ${t}`);
  }
}
