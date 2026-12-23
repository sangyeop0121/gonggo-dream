// 지원서 AI 체험용 중간 서버(Supabase Edge Function 'application-assistant')의 본체.
// 이 파일은 고치는 곳이고, 실제로 올리는 한 파일(supabase/functions/application-assistant/index.ts)은 `node scripts/build-assistant.mjs`가 만든다.
//
// 하는 일(순서가 곧 규칙이다. 앞에서 걸리면 뒤로 가지 않는다)
//   방식·출처·크기 → 모양(허용 목록) → 설정·스위치 → 접근 코드 → 자료 판 → 횟수 차감(DB) → Gemini 한 번 → 답 검사 → 돌려줌
// 지키는 것: 글(본문·답변·파일)은 받을 칸이 없다. 자료와 지시문은 서버가 만든다. 키·요청·답은 기록하지 않는다. 저절로 다시 부르지 않는다.
import { liveRequest, readChoice, liveCtx, liveApp, addMore } from '../../assist-live.js';
import { readReply, AiError } from '../../ai-client.js';
import { limitsOf, makeQuota } from './quota.js';
import { promptOf } from '../../ai-rules.js';
import { readReview, reviewRequest, reviewPrompt, tidyReview } from '../../review-ai.js';
import { pieces, strayNumbers, risks, privacyHit, usable } from '../../assist.js';

const HOME = 'https://sangyeop0121.github.io';
export const CAP = { body: 2000, input: 40000, output: 16384, reply: 400000, wait: 80000 };
const STATUS = { method: 405, origin: 403, big: 413, bad: 400, setup: 503, closed: 503, code: 401, old: 409, running: 409, user: 429, total: 429, minute: 429, count: 503, key: 502, free: 429, timeout: 504, gemini: 502, blocked: 502, cut: 502, shape: 502, nobase: 502, server: 500 };
class Stop extends Error { constructor(code) { super(code); this.code = code; } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, enc = new TextEncoder();
const hash = async (t) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t))), hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sameText(a, b) { const x = await hash(a), y = await hash(b); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; } // 맞춰 보는 시간으로 코드를 짐작하지 못하게 한다

export function makeHandler({ env, fetch, log = () => {}, wait = CAP.wait }) {
  const get = (k) => (env(k) ?? '').trim();
  const origins = () => [HOME, ...get('ALLOWED_ORIGINS').split(',').map((x) => x.trim().replace(/\/+$/, '')).filter((x) => /^https:\/\/[a-z0-9.-]+$|^http:\/\/localhost(:\d+)?$/.test(x))];
  function config() { // 하나라도 빠지면 Gemini를 부르지 않는다
    const key = get('GEMINI_API_KEY'), code = get('TRIAL_ACCESS_CODE'), model = get('GEMINI_MODEL'), url = get('SUPABASE_URL').replace(/\/+$/, '');
    let db = ''; try { db = JSON.parse(get('SUPABASE_SECRET_KEYS') || '{}').default ?? ''; } catch { /* 아래에서 옛 키를 본다 */ }
    db ||= get('SUPABASE_SERVICE_ROLE_KEY');
    if (!key || !url || !db || code.length < 12 || !/^gemini-[a-z0-9.-]{1,60}$/.test(model)) throw new Stop('setup');
    if (get('FREE_TIER_MODEL') !== model) throw new Stop('setup'); // 무료로 쓸 수 있는지 사람이 확인한 모델 이름. 모델을 바꾸면 다시 확인해야 열린다
    if (get('AI_ENABLED').toLowerCase() !== 'on') throw new Stop('closed'); // 즉시 중단 스위치. 'on'이 아니면 모두 꺼짐
    return { key, code, model, url, db, limits: limitsOf(env, model) };
  }
  async function gemini(c, ask) { // 딱 한 번 부른다
    const body = { systemInstruction: { parts: [{ text: ask.system }] }, contents: [{ role: 'user', parts: [{ text: ask.user }] }],
      generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: ask.schema } }, maxOutputTokens: CAP.output, ...(/^gemini-2/.test(c.model) ? {} : { thinkingConfig: { thinkingLevel: 'low' } }) } }; // 2026-12-23 공식 문서의 REST 형식. 최대 토큰에는 생각에 쓴 양도 들어가므로 생각은 낮게 둔다
    if (ask.system.length + ask.user.length > CAP.input) throw new Stop('big');
    const ctl = new AbortController(); let late = false; const timer = setTimeout(() => { late = true; ctl.abort(); }, wait);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${c.model}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': c.key, 'Content-Type': 'application/json' }, body: new Blob([JSON.stringify(body)]).stream(), duplex: 'half', signal: ctl.signal, redirect: 'error' }); // 흘려보내는 본문: 연결이 끊겼을 때 실행 환경이 같은 요청을 몰래 다시 보내지 못한다(글자로 보내면 다시 보내는 것을 시험에서 확인함)
      if (!r.ok) { // 답의 내용은 돌려주지도 기록하지도 않는다. 키 문제인지 알아볼 만큼만 본다
        const t = (await r.text().catch(() => '')).slice(0, 4000);
        throw new Stop(r.status === 429 ? 'free' : r.status === 401 || r.status === 403 || /API[_ ]KEY/i.test(t) ? 'key' : r.status === 400 || r.status === 404 ? 'setup' : r.status === 504 ? 'timeout' : 'gemini');
      }
      const t = await r.text(); if (t.length > CAP.reply) throw new Stop('shape');
      let j; try { j = JSON.parse(t); } catch { throw new Stop('gemini'); }
      const x = j?.candidates?.[0];
      if (j?.promptFeedback?.blockReason || ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(x?.finishReason)) throw new Stop('blocked');
      if (x?.finishReason === 'MAX_TOKENS') throw new Stop('cut');
      const out = (Array.isArray(x?.content?.parts) ? x.content.parts : []).filter((p) => p && p.thought !== true && typeof p.text === 'string').map((p) => p.text).join('');
      if (x?.finishReason !== 'STOP' || !out) throw new Stop('gemini');
      try { return JSON.parse(out); } catch { throw new Stop('shape'); }
    } catch (e) { throw e instanceof Stop ? e : new Stop(late ? 'timeout' : 'gemini'); } finally { clearTimeout(timer); }
  }

  async function handle(req) {
    const url = req.headers.get('origin') ?? '';
    if (!origins().includes(url)) throw new Stop('origin'); // 다른 사이트의 화면을 막을 뿐이다. 진짜 보호는 접근 코드와 횟수 제한이 한다
    if (req.method !== 'POST') throw new Stop('method');
    if (Number(req.headers.get('content-length') ?? 0) > CAP.body) throw new Stop('big');
    const text = await readBody(req); let b; try { b = JSON.parse(text); } catch { throw new Stop('bad'); }
    if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).sort().join() !== 'adult,choice,code,consent,do,sum,v,visitor') throw new Stop('bad');
    const judge = b.do === 'judge' || b.do === 'judge-check', choice = judge ? readReview(b.choice) : readChoice(b.choice), write = b.do === 'write' || b.do === 'judge'; // judge: AI 모의 심사(가상 지원서만). write: AI를 부르는 요청인가
    if (b.v !== 1 || !(write || b.do === 'check' || judge) || !choice || typeof b.visitor !== 'string' || !UUID.test(b.visitor) || typeof b.code !== 'string' || b.code.length > 100 || typeof b.sum !== 'string' || !/^[0-9a-f]{16}$/.test(b.sum)) throw new Stop('bad');
    if (write && (b.adult !== true || b.consent !== true)) throw new Stop('bad');
    const c = config();
    if (!await sameText(b.code.trim(), c.code)) throw new Stop('code');
    let pack; try { pack = judge ? reviewRequest(choice, 'live') : liveRequest(choice, 'live'); } catch { throw new Stop('bad'); }
    if (pack.sum !== b.sum) throw new Stop('old');
    const who = hex(await hash(`gonggo-dream:${c.code}:${b.visitor}`)), quota = makeQuota({ url: c.url, key: c.db, limits: c.limits, kind: judge ? 'judge' : 'assist', fetch }); // 횟수는 두 기능을 합쳐 센다. 무작위 번호도 그대로 남기지 않는다
    const count = (f) => f(who).catch(() => { throw new Stop('count'); }); // 횟수를 모르면 부르지 않는다
    if (!write) return { v: 1, sum: pack.sum, left: await count(quota.look) };
    const got = await count(quota.take), left = got.left;
    if (!got.ok) throw Object.assign(new Stop(['user', 'total', 'running', 'minute'].includes(got.why) ? got.why : 'count'), { left });
    try { return { v: 1, sum: pack.sum, reply: judge ? judged(await gemini(c, reviewPrompt(pack.req)), pack) : tidy(await gemini(c, promptOf(pack.req)), pack, choice), left }; } catch (e) { e.left = left; throw e; } finally { await quota.done(who); } // 실패해도 부른 횟수는 돌려주지 않는다
  }

  return async (req) => { // 어떤 일이 있어도 정해진 이름의 오류만 나간다
    const from = req.headers.get('origin') ?? '', ok = origins().includes(from);
    const head = { Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(ok ? { 'Access-Control-Allow-Origin': from, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600' } : {}) };
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: head });
    try { return new Response(JSON.stringify(await handle(req)), { status: 200, headers: { ...head, 'Content-Type': 'application/json; charset=utf-8' } }); } catch (e) {
      const code = (e instanceof Stop || e instanceof AiError) && Object.hasOwn(STATUS, e.code) ? e.code : 'server';
      log(`application-assistant: ${code}`); // 오류 이름만 남긴다
      return new Response(JSON.stringify({ v: 1, error: code, ...(e?.left ? { left: e.left } : {}) }), { status: STATUS[code], headers: { ...head, 'Content-Type': 'application/json; charset=utf-8' } });
    }
  };
}
async function readBody(req) { // 크기를 속여 보내도 정한 만큼만 읽는다
  const r = req.body?.getReader(); if (!r) throw new Stop('bad');
  const out = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > CAP.body) { r.cancel().catch(() => {}); throw new Stop('big'); } out.push(value); }
  const all = new Uint8Array(n); let i = 0; for (const x of out) { all.set(x, i); i += x.length; }
  return new TextDecoder().decode(all);
}
// Gemini의 답은 믿지 않는 외부 글이다. 화면과 같은 검사(번호·원문 대조)를 서버에서도 하고, 위험한 글은 버리고, 의심되는 문장에는 표시를 붙여 돌려준다
const DANGER = /<\/?[a-z!][^>]*>|(?:https?|ftp|data|javascript|vbscript):|\bwww\.|\bon[a-z]+\s*=|`{3}/i;
const judged = (raw, pack) => { const r = tidyReview(raw, pack); if (!r) throw new Stop('shape'); return r; };
export function tidy(raw, pack, choice) {
  let k = 0; const got = readReply({ ...(raw && typeof raw === 'object' ? raw : {}), v: 1, id: pack.req.id, appId: pack.req.appId }, pack, () => `r${++k}`);
  const x = liveApp(choice.demo); addMore(x.app, choice.demo, choice.more); const list = pieces(x.app, liveCtx(x)), warn = [...got.warnings, ...got.odd], bad = (t) => DANGER.test(t) || !!privacyHit(t), good = (l) => l.filter((t) => !bad(t));
  let cut = 0, based = 0, texts = 0;
  const items = got.items.map((it) => {
    const parts = [], missing = [];
    for (const p of it.parts) {
      if (bad(p.text)) { cut++; continue; }
      if (p.kind === 'missing') { missing.push(p.text); continue; }
      if (!usable(p)) continue;
      texts++; if (p.basis.length) based++;
      const odd = strayNumbers(p), why = [p.note && !bad(p.note) ? p.note : '', p.idea || p.basis.length ? '' : '자료에서 확인되는 근거가 없습니다.', odd.length ? `근거에서 찾지 못한 숫자(${odd.join(', ')})가 있습니다.` : '', ...risks(p, list).map((t) => `${t}.`)].filter(Boolean).join(' ');
      parts.push({ text: p.text, kind: p.idea ? 'idea' : 'fact', basis: p.basis.map((b) => ({ src: b.id, quote: b.quote })), ...(why ? { check: true, note: why.slice(0, 300) } : {}) });
    }
    return { id: it.id, parts, missing, tips: good(it.tips) };
  });
  if (!items.length) throw new Stop('shape');
  if (texts && !based) throw new Stop('nobase');
  if (cut) warn.push(`링크·코드·개인정보로 보이는 글 ${cut}개를 서버가 버렸습니다.`);
  const ask = got.questions.filter((q) => !bad(q.q) && !bad(q.eg)).slice(0, 5).map((q) => ({ q: q.q, itemId: pack.req.items.find((y) => y.title === q.from).id, ...(q.eg ? { eg: q.eg } : {}) }));
  return { v: 1, id: pack.req.id, appId: pack.req.appId, items, questions: ask, warnings: good(warn).slice(0, 10) };
}
