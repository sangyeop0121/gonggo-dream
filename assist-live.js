// 실제 AI 체험(가상 자료만)의 선택지와 요청 만들기. 화면과 중간 서버(supabase)가 이 파일을 같이 쓴다.
// 브라우저가 보내는 것은 아래 choice의 ID들뿐이다. 자료와 지시문은 서버가 같은 파일로 다시 만든다. 글(본문·답변·파일)은 받을 칸이 아예 없다.
//   choice { demo:'biz'|'youth', action, items[항목 열쇠], style[], length, focus(없으면 ''), more[] }
import { demoApp, DEMOS } from './assist-demo.js';
import { buildRequests } from './ai-client.js';
import { ACTIONS, STYLE_SAY, promptOf } from './ai-rules.js';
import { noticePieces } from './assist.js';

export const MODE = { biz: '기업', youth: '청년' };
export const LENGTH = { short: ['짧게', '제한의 절반까지'], normal: ['보통', '제한 안에서'], long: ['자세히', '제한의 60% 이상'] };
// 강조할 내용: [ID, 화면 이름과 AI에 주는 말]
export const FOCUS = {
  biz: [['real', '사업의 실현 가능성을 중심으로 작성해 주세요.'], ['need', '현장에서 겪는 문제와 필요성을 강조해 주세요.'], ['diff', '다른 방법과 다른 점을 강조해 주세요.'], ['fit', '공고의 지원 목적과 맞는 점을 강조해 주세요.']],
  youth: [['motive', '지원한 까닭을 중심으로 작성해 주세요.'], ['exp', '직접 해 본 경험을 강조해 주세요.'], ['plan', '배운 뒤의 계획을 강조해 주세요.'], ['fit', '공고의 지원 목적과 맞는 점을 강조해 주세요.']],
};
// 더해 볼 수 있는 가상 추가정보: [ID, 넣는 칸, 물음, 가상 답]
export const MORE = {
  biz: [['when', 'a:when', '언제 무엇을 하나요?', '2027년 3월부터 5월까지 시제품을 보완하고, 6월부터 9월까지 매장에서 시험할 계획입니다.'], ['effect', 'a:effect', '끝나면 무엇이 달라지나요?', '시험 매장의 재고 확인 시간을 하루 40분에서 15분으로 줄이는 것이 목표입니다.'],
    ['hire', 'a:hire', '직원을 더 뽑을 계획이 있나요?', '현재 직원 4명, 2027년 하반기에 개발자 1명 채용 계획'], ['before', 'a:before', '지금까지는 어떻게 해 왔나요?', '종이 장부에 적어 왔고, 물건이 많은 날에는 빠뜨리는 일이 있습니다.']],
  youth: [['plan', 'a:plan', '언제 무엇을 하나요?', '2027년 2월에 색 보정 과정을 듣고, 3월에 연습 영상 2편을 만들 계획입니다.'], ['effect', 'a:effect', '끝나면 무엇이 달라지나요?', '색 보정까지 마친 영상 모음을 만들어 입사 지원에 쓰는 것이 목표입니다.'], ['need', 'a:need', '지금 무엇이 어렵나요?', '색감이 장면마다 달라 영상이 어색해 보입니다.'],
    ['grow', 'a:grow', '배운 것을 그다음에 어떻게 쓰나요?', '4월부터 동아리 영상 3편의 색을 다시 고쳐 영상 모음을 만들고, 영상 제작 회사에 지원할 계획입니다.']],
};
// 가상 공고의 평가 기준(가상). 실제 AI 체험에서만 공고 자료에 더한다
const CRITERIA = { biz: '문제의 필요성(30점), 제품의 실현 가능성(40점), 지원금 사용 계획의 구체성(30점)', youth: '지원 동기의 분명함(40점), 관련 경험(30점), 교육 뒤 계획의 구체성(30점)' };
export function liveApp(demo) { const x = demoApp(MODE[demo]); x.app.assist.notice.criteria = CRITERIA[demo]; for (const it of x.app.items) it.draft = null; return x; } // 체험을 시작할 때의 가상 지원서: 초안은 비어 있다
export const itemsOf = (demo) => DEMOS[MODE[demo]].items.map(([key, title]) => ({ key, id: `demo-${key}`, title }));
export const needsBase = (action) => ACTIONS[action]?.[2] === true;

// 허용 목록 검사. 모르는 칸·값·글이 하나라도 있으면 통째로 거절한다(null)
const KEYS = ['action', 'demo', 'focus', 'items', 'length', 'more', 'style'];
export function readChoice(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join() !== KEYS.join()) return null;
  const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k), list = (x, ok, max) => Array.isArray(x) && x.length <= max && new Set(x).size === x.length && x.every((k) => typeof k === 'string' && ok.includes(k));
  if (!has(MODE, v.demo) || !has(ACTIONS, v.action) || !has(LENGTH, v.length)) return null;
  if (!list(v.items, itemsOf(v.demo).map((x) => x.key), 8) || !list(v.style, Object.keys(STYLE_SAY), 4) || !list(v.more, MORE[v.demo].map((x) => x[0]), 8)) return null;
  if (typeof v.focus !== 'string' || (v.focus && !FOCUS[v.demo].some((x) => x[0] === v.focus))) return null;
  if ((v.action === 'focus' && !v.focus) || (v.action === 'pick' && !v.items.length) || (v.action === 'all' && v.items.length)) return null;
  return { demo: v.demo, action: v.action, items: [...v.items], style: [...v.style], length: v.length, focus: v.focus, more: [...v.more] };
}

// 고른 추가정보를 가상 자료에 넣는다. 같은 칸을 묻던 '미확인' 질문은 답한 것으로 본다
export function addMore(app, demo, more) {
  for (const [id, key, , text] of MORE[demo]) { const q = app.assist.qa[`f:${key}`]; if (more.includes(id)) { app.assist.extra[key] = text; if (q) { q.was ??= q.st; q.st = 'answered'; } } else if (app.assist.extra[key] === text) { delete app.assist.extra[key]; if (q?.was) { q.st = q.was; delete q.was; } } }
}
export const liveCtx = (x) => ({ profile: null, facts: x.facts, notice: noticePieces(x.app.notice), rows: [], conds: x.conds });
// 고치는 방식(줄이기 등)의 바탕글: 사용자가 고친 글이 아니라, 미리 써 둔 가상 글
export const baseText = (demo, id) => { const it = demoApp(MODE[demo]).app.items.find((x) => x.id === id); return it.text.trim() || (it.draft?.parts ?? []).filter((p) => p.kind === 'ai').map((p) => p.text).join('\n'); };
export function liveRequest(choice, id) { // → { req, map, sum }. 화면과 서버가 같은 결과를 내야 한다
  const x = liveApp(choice.demo), app = x.app, act = choice.action, base = needsBase(act);
  addMore(app, choice.demo, choice.more);
  for (const it of app.items) {
    it.text = base ? baseText(choice.demo, it.id) : '';
    if (choice.length === 'short') it.limit = Math.round(it.limit * 0.5); if (choice.length === 'long') it.min = Math.round(it.limit * 0.6);
  }
  app.assist.dir = { scope: act, picks: choice.items.map((k) => `demo-${k}`), style: choice.style, note: FOCUS[choice.demo].find((f) => f[0] === choice.focus)?.[1] ?? '' };
  const [pack] = buildRequests(app, liveCtx(x), () => id), req = { ...pack.req, sources: pack.req.sources.filter((s) => !pack.map[s.id].id.startsWith('it:')) }, map = Object.fromEntries(req.sources.map((s) => [s.id, pack.map[s.id]]));
  return { req, map, sum: sumOf(JSON.stringify({ ...req, id: '' }) + promptOf(req).system) };
}
function sumOf(t) { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < t.length; i++) { a = Math.imul(a ^ t.charCodeAt(i), 0x01000193) >>> 0; b = (Math.imul(b, 31) + t.charCodeAt(i)) >>> 0; } return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0'); } // 화면과 서버의 자료가 같은 판인지 견주는 값(암호가 아님)
