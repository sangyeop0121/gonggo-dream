// AI 이용 횟수 통합 관리. 지원서 초안(assist)과 앞으로의 모의 심사위원(judge)이 같은 Secrets·같은 DB 표를 쓴다.
// 어느 기능이든 Gemini를 부르기 직전에 take()를 한 번 부르고, ok일 때만 Gemini를 한 번 부른다.
//
// 사람이 AI Studio(지원서 전용 프로젝트)에서 직접 확인한 무료 한도, 2026-12-23. 모델을 바꾸면 여기의 수를 넘지 못한다
const FREE = { 'gemini-3.5-flash-lite': { day: 500, minute: 15 }, 'gemini-3.1-flash-lite': { day: 500, minute: 15 }, 'gemini-3.8-flash': { day: 20, minute: 5 }, 'gemini-3.6-flash': { day: 20, minute: 5 } };
const UNKNOWN = { day: 20, minute: 5 }; // 한도를 확인하지 않은 모델은 가장 작은 값으로 본다
export const DEFAULT = { user: 10, total: 200 };
const num = (v, d) => { const t = (v ?? '').trim(); if (!t) return d; return /^\d{1,5}$/.test(t) ? Number(t) : 0; }; // 잘못 적으면 0(아무도 못 씀)
export function limitsOf(env, model) {
  const f = Object.hasOwn(FREE, model) ? FREE[model] : UNKNOWN, total = Math.min(num(env('DAILY_TOTAL_LIMIT'), DEFAULT.total), f.day);
  return { user: Math.min(num(env('DAILY_USER_LIMIT'), DEFAULT.user), total), total, minute: Math.max(1, Math.floor(f.minute / 2)) }; // 1분 칸이 바뀌는 앞뒤로 몰려도 1분 한도를 넘지 않게 절반만
}
export function makeQuota({ url, key, limits, kind, fetch }) { // 어떤 문제든 오류를 던진다 → 부르는 쪽은 AI를 부르지 않는다
  async function rpc(name, args) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: ctl.signal });
      if (!r.ok) throw new Error('quota');
      return name === 'ai_quota_done' ? null : await r.json();
    } finally { clearTimeout(timer); }
  }
  const left = (x) => { if (!Number.isInteger(x?.user_left) || !Number.isInteger(x?.total_left) || Number.isNaN(Date.parse(x?.reset_at))) throw new Error('quota'); return { user: x.user_left, total: x.total_left, user_max: limits.user, total_max: limits.total, reset: new Date(x.reset_at).toISOString() }; };
  const base = (who) => ({ p_who: who, p_user_limit: limits.user, p_total_limit: limits.total });
  return {
    look: async (who) => left(await rpc('ai_quota_left', base(who))),
    take: async (who) => { const x = await rpc('ai_quota_take', { p_kind: kind, ...base(who), p_minute_limit: limits.minute }); return { ok: x?.ok === true, why: x?.why, left: left(x) }; },
    done: (who) => rpc('ai_quota_done', { p_who: who }).catch(() => {}),
  };
}
