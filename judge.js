// 공고드림 판정 엔진 (한 파일)
// 화면(<script type="module">)과 Node(검사 스크립트) 양쪽에서 import 해서 쓴다. 외부 라이브러리 없음.
//
//   import { judge, judgeAll } from './judge.js';
//   judge(notice, company, rules) → { status, score, reasons: [{ text, effect }] }
//
// status : '적합 후보' | '확인 필요' | '부적합' | '안내'
// effect : '부적합' | '확인 필요' | '적합' | '참고'   (이 이유가 판정에 어떤 영향을 줬는지)
// 규칙(단어 사전·점수)은 data/rules.json의 judge 부분에 있다. 이 파일에는 판단 순서만 있다.
// 주의: reasons.text에는 공고에서 찾은 단어가 들어가므로, 화면에 넣을 때 반드시 escape 해야 한다.

export const STATUS_ORDER = ['적합 후보', '확인 필요', '부적합', '안내'];
const EFFECT_ORDER = ['부적합', '확인 필요', '적합', '참고'];

// 한국 날짜(YYYY-MM-DD)
function kstToday() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

// 글에서 단어 찾기. 단어 바로 뒤에 '우대·가점'이 오면 필수 조건이 아니라 우대 조건(pref)으로 본다.
function hits(text, words, prefWords) {
  const out = [];
  for (const w of words ?? []) {
    if (!w) continue;
    let i = text.indexOf(w);
    while (i !== -1) {
      const after = text.slice(i + w.length, i + w.length + 12);
      out.push({ word: w, index: i, pref: (prefWords ?? []).some((p) => after.includes(p)) });
      i = text.indexOf(w, i + w.length);
    }
  }
  return out;
}

const uniqWords = (list) => [...new Set(list.map((h) => h.word))];
const quote = (list) => list.map((w) => `'${w}'`).join(', ');

// 나이 조건 읽기: '만 39세 이하', '만40세 이상', '19세 ~ 39세', '만 19세 이상 만 39세 이하'
function parseAges(text, prefWords) {
  const ranges = [];
  let t = text;
  for (const m of text.matchAll(/(?:만\s*)?(\d{2})\s*세?\s*[~～∼-]\s*(?:만\s*)?(\d{2})\s*세/g)) {
    ranges.push({ min: +m[1], max: +m[2], text: m[0].trim(), index: m.index });
    t = t.slice(0, m.index) + ' '.repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  const singles = [...t.matchAll(/(?:만\s*)?(\d{2})\s*세\s*(이하|미만|이상|초과)/g)].map((m) => {
    const n = +m[1];
    const r = { 이하: [0, n], 미만: [0, n - 1], 이상: [n, 200], 초과: [n + 1, 200] }[m[2]];
    return { min: r[0], max: r[1], text: m[0].trim(), index: m.index, end: m.index + m[0].length };
  });
  // '만 19세 이상 만 39세 이하'처럼 아래·위 경계가 붙어 있으면 한 범위로 합친다
  for (let i = 0; i < singles.length; i++) {
    const a = singles[i], b = singles[i + 1];
    if (b && a.max === 200 && b.min === 0 && b.index - a.end <= 15) {
      ranges.push({ min: a.min, max: b.max, text: `${a.text} ${b.text}`, index: a.index });
      i++;
    } else ranges.push(a);
  }
  return ranges.map((r) => {
    const after = text.slice(r.index + r.text.length, r.index + r.text.length + 12);
    return { ...r, pref: (prefWords ?? []).some((p) => after.includes(p)) };
  });
}

// 업력 조건 읽기: '창업 7년 이내', '3년 미만의 예비ㆍ초기창업자' → 가장 느슨한(큰) 기준
function parseBizAge(text) {
  const found = [];
  for (const m of text.matchAll(/(?:창업|업력)\s*(?:후\s*)?(\d{1,2})\s*년\s*(이내|이하|미만)/g)) found.push({ n: +m[1], op: m[2], text: m[0] });
  for (const m of text.matchAll(/(\d{1,2})\s*년\s*(미만|이내)의?\s*[가-힣ㆍ·]{0,6}창업/g)) found.push({ n: +m[1], op: m[2], text: m[0] });
  if (!found.length) return null;
  const limitOf = (f) => (f.op === '미만' ? f.n - 0.5 : f.n);
  return found.reduce((a, b) => (limitOf(b) > limitOf(a) ? b : a));
}

export function judge(notice, company, rules, opts = {}) {
  const R = rules?.judge ?? rules ?? {};
  const c = company ?? {};
  const pref = R.preferenceWords ?? [];
  const today = opts.today ?? kstToday();
  const reasons = [];
  const add = (effect, text) => reasons.push({ text, effect });
  let score = 0;

  const title = String(notice?.title ?? '');
  const target = String(notice?.target ?? '');
  const summary = String(notice?.summary ?? '');
  // 대상 조건은 개요의 '지원내용'(세 번째 ☞ 부분) 앞까지만 본다
  const parts = summary.split('☞');
  const condSummary = parts.length >= 3 ? parts.slice(0, 2).join(' ') : summary;
  const condText = `${title}\n${target}\n${condSummary}`;
  const fullText = `${title}\n${target}\n${summary}`;
  const where = (w) => (title.includes(w) ? '공고명' : target.includes(w) ? '지원대상' : '개요');

  // ── 0. 안내(통합 공고 등): 판정에서 제외
  const info = hits(title, R.noticeOnlyWords);
  if (info.length) {
    return {
      status: '안내',
      score: 0,
      reasons: [{ text: `공고명에 ${quote(uniqWords(info))} — 여러 사업을 모은 안내문이라 개별 판정하지 않음`, effect: '참고' }],
    };
  }

  // ── 1. 지역
  const S = R.score ?? {};
  const rg = notice?.region ?? { scope: '불명' };
  const basis = rg.basis ? ` (근거: ${rg.basis})` : '';
  const otherRegion = (label) => {
    const open = hits(fullText, R.regionOpenWords);
    if (open.length) add('확인 필요', `${label} 사업이지만 개요에 ${quote(uniqWords(open))} 표시가 있음 — 다른 지역 기업도 신청 가능한지 확인${basis}`);
    else add('부적합', `${label} 전용 사업 — 회사는 ${c.sido}${basis}`);
  };
  if (!c.sido) add('확인 필요', '회사 시·도가 비어 있어 지역을 판단하지 못함');
  else if (rg.scope === '전국') {
    score += S.nationwide ?? 0;
    add('적합', `전국 대상 공고${basis}`);
  } else if (rg.scope === '시도') {
    if (rg.sido === c.sido) {
      score += S.regionMatch ?? 0;
      add('적합', `${rg.sido} 지역 공고 — 회사 소재지와 같음${basis}`);
    } else otherRegion(`다른 지역(${rg.sido})`);
  } else if (rg.scope === '시군') {
    const label = `${rg.sido} ${rg.sigungu}`;
    if (rg.sido !== c.sido) otherRegion(`다른 지역(${label})`);
    else if (!c.sigungu) add('확인 필요', `${label} 사업 — 회사 시·군이 비어 있어 판단하지 못함${basis}`);
    else if (rg.sigungu === c.sigungu) {
      score += S.regionMatch ?? 0;
      add('적합', `${label} 사업 — 회사 소재지와 같음${basis}`);
    } else add('확인 필요', `같은 ${rg.sido}의 다른 시·군(${rg.sigungu}) 사업 — 회사(${c.sigungu})도 신청 가능한지 확인${basis}`);
  } else add('확인 필요', `사업 지역을 판단하지 못함${basis}`);

  // ── 2. 일정
  const sc = R.schedule ?? {};
  if (notice?.applyEnd) {
    const d = daysBetween(today, notice.applyEnd);
    if (d < 0) add('부적합', `신청 마감이 지남(${notice.applyEnd})`);
    else if (d <= (sc.soonDays ?? 7)) {
      score += S.deadlineSoon ?? 0;
      add('참고', `마감 ${d === 0 ? '오늘' : `${d}일 전`}(${notice.applyEnd}) — 서둘러 확인`);
    } else add('참고', `신청 마감 ${notice.applyEnd}`);
  } else {
    const txt = String(notice?.applyText ?? '').trim();
    if (notice?.scheduleState === '상시') add('참고', `상시 접수('${txt}') · 마감 전 확인 필요`);
    else if (!txt || hits(txt, sc.notOpenWords).length) add('확인 필요', `신청 일정이 '${txt || '비어 있음'}' — 아직 정해지지 않음 · 마감 전 확인 필요`);
    else add('참고', `일정 미정('${txt}') · 마감 전 확인 필요`);
  }

  // ── 3. 대상 조건 (찾은 조건 수를 센다. 0이면 '확인 필요')
  let conds = 0;

  // 3-1. 나이
  const ageRules = R.age?.groups ?? [];
  const explicit = parseAges(condText, pref);
  const ageReq = explicit.filter((a) => !a.pref);
  const ageGroups = ageRules.map((g) => ({ g, h: hits(condText, g.words, pref) })).filter((x) => x.h.length);
  const groupReq = ageGroups.filter((x) => x.h.some((h) => !h.pref));
  let ranges = [];
  if (ageReq.length) ranges = ageReq.map((a) => ({ min: a.min, max: a.max, label: `'${a.text}'` }));
  else if (groupReq.length) ranges = groupReq.map((x) => ({ min: x.g.min, max: x.g.max, label: `${x.g.name}(${where(x.h[0].word)}의 '${x.h[0].word}', 기본 ${x.g.min}~${x.g.max >= 200 ? '' : x.g.max}세)` }));
  if (ranges.length) {
    conds++;
    const label = ranges.map((r) => r.label).join(' 또는 ');
    const age = Number(c.ceoAge);
    if (c.ceoAge === null || c.ceoAge === undefined || c.ceoAge === '' || !Number.isFinite(age)) add('확인 필요', `대표 나이 조건 ${label} — 회사 대표 나이가 비어 있음`);
    else if (ranges.some((r) => age >= r.min && age <= r.max)) add('적합', `대표 나이 조건 ${label} — 대표 ${age}세 해당`);
    else add('부적합', `대표 나이 조건 ${label} — 대표 ${age}세는 해당하지 않음`);
  } else if (explicit.length || ageGroups.length) {
    add('참고', `나이 관련 우대 조건(${quote([...explicit.map((a) => a.text), ...ageGroups.flatMap((x) => uniqWords(x.h))])}) — 필수 아님`);
  }

  // 3-2. 장애인·여성 등 (예/아니오 항목)
  for (const f of R.flags ?? []) {
    const h = hits(condText, f.words, pref);
    if (!h.length) continue;
    const req = h.filter((x) => !x.pref);
    const w = quote(uniqWords(req.length ? req : h));
    if (!req.length) { add('참고', `${f.label} 우대(${w}) — 필수 아님`); continue; }
    conds++;
    const v = c[f.field];
    if (v === true) add('적합', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사 해당`);
    else if (v === false) add('부적합', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사는 ${f.label} 아님`);
    else add('확인 필요', `${f.label} 대상(${where(req[0].word)}의 ${w}) — 회사 정보에 ${f.label} 여부가 없음`);
  }

  // 3-3. 창업 단계 (예비 / 재창업 / 기업)
  const st = R.stages ?? {};
  const restartHits = hits(condText, st['재창업'], pref).filter((x) => !x.pref);
  let masked = condText; // '재기창업' 안의 '기창업'을 '기업' 단계로 오해하지 않도록 지운다
  for (const h of restartHits) masked = masked.slice(0, h.index) + ' '.repeat(h.word.length) + masked.slice(h.index + h.word.length);
  const stageHits = {
    예비: hits(condText, st['예비'], pref).filter((x) => !x.pref),
    재창업: restartHits,
    기업: hits(masked, st['기업'], pref).filter((x) => !x.pref),
  };
  // '창업 7년 이내 기업'처럼 업력 조건이 있으면 이미 창업한 기업도 대상이다
  const biz = parseBizAge(condText);
  if (biz && !stageHits.기업.length) stageHits.기업.push({ word: biz.text, index: -1, pref: false });
  const noticeStages = Object.keys(stageHits).filter((k) => stageHits[k].length);
  const myStages = [...(st.companyStageMap?.[c.stage] ?? ['기업'])];
  if (c.restart === true && !myStages.includes('재창업')) myStages.push('재창업');
  const allStageWords = noticeStages.flatMap((k) => uniqWords(stageHits[k]));
  // '초기창업' 안의 '기창업'처럼 다른 단어에 들어 있는 단어는 보여 주지 않는다
  const stageWords = quote(allStageWords.filter((w) => !allStageWords.some((o) => o !== w && o.includes(w))).slice(0, 4));
  const stageName = { 예비: '예비창업자', 재창업: '재창업자', 기업: '창업기업' };
  if (noticeStages.length) {
    conds++;
    const both = noticeStages.filter((k) => myStages.includes(k));
    if (!c.stage) add('확인 필요', `대상 단계 ${stageWords} — 회사 창업 단계가 비어 있음`);
    else if (both.length) add('적합', `대상 단계 ${stageWords} — 회사(${c.stage}) 해당`);
    else if (myStages.includes('예비') && noticeStages.includes('기업'))
      add('확인 필요', `이미 사업을 하는 기업 대상으로 보임(${stageWords}) — 설립 전에도 신청 가능한지 확인`);
    else add('부적합', `${noticeStages.map((k) => stageName[k]).join('·')} 대상(${stageWords}) — 회사는 ${c.stage}`);
  }

  // 3-4. 업력 (창업 N년 이내)
  if (biz) {
    conds++;
    const year = Number(today.slice(0, 4));
    const fy = Number(c.foundedYear);
    if (!c.foundedYear || !Number.isFinite(fy)) {
      if (c.stage === '예비창업' && noticeStages.includes('예비')) add('참고', `업력 조건 '${biz.text}' — 설립 전이라 예비창업자로 신청`);
      else if (c.stage === '예비창업') add('확인 필요', `업력 조건 '${biz.text}' — 설립 전 회사가 신청 가능한지 확인`);
      else add('확인 필요', `업력 조건 '${biz.text}' — 회사 설립 연도가 비어 있음`);
    } else {
      const age = year - fy;
      const ok = biz.op === '미만' ? age < biz.n : age <= biz.n;
      if (ok) add('적합', `업력 조건 '${biz.text}' — 회사 업력 약 ${age}년(${fy}년 설립)`);
      else add('부적합', `업력 조건 '${biz.text}' — 회사 업력 약 ${age}년(${fy}년 설립)으로 넘음`);
    }
  }

  // 3-5. 소상공인 (매출 기준은 안 보므로 어긋나도 '확인 필요'까지만)
  const sb = R.smallBusiness;
  if (sb) {
    const h = hits(condText, sb.words, pref).filter((x) => !x.pref);
    if (h.length) {
      conds++;
      const making = (sb.makingWords ?? []).some((w) => String(c.industry ?? '').includes(w));
      const max = making ? sb.maxEmployeesMaking : sb.maxEmployees;
      const n = Number(c.employees);
      if (c.stage === '예비창업') add('확인 필요', `소상공인 대상(${where(h[0].word)}) — 설립 전 회사가 신청 가능한지 확인`);
      else if (c.employees === null || c.employees === undefined || c.employees === '' || !Number.isFinite(n)) add('확인 필요', '소상공인 대상 — 회사 직원 수가 비어 있음');
      else if (n <= max) add('적합', `소상공인 대상(${where(h[0].word)}) — 직원 ${n}명으로 해당(상시 근로자 ${max + 1}명 미만)`);
      else add('확인 필요', `소상공인(상시 근로자 ${max + 1}명 미만) 대상으로 보임 — 직원 ${n}명, 원문 확인`);
    }
  }

  // 3-6. 업종
  const compText = [c.industry, ...(Array.isArray(c.keywords) ? c.keywords : [])].filter(Boolean).join(' ');
  const indHits = (R.industries ?? []).map((g) => ({ g, h: hits(condText, g.words, pref).filter((x) => !x.pref) })).filter((x) => x.h.length);
  const myInd = (R.industries ?? []).filter((g) => (g.companyWords ?? []).some((w) => compText.includes(w)));
  let industryMatched = false;
  if (indHits.length) {
    conds++;
    const names = indHits.map((x) => x.g.name).join('·');
    const iw = indHits.flatMap((x) => uniqWords(x.h));
    const w = quote(iw.filter((a) => !iw.some((o) => o !== a && o.includes(a))).slice(0, 4));
    const same = indHits.filter((x) => myInd.includes(x.g));
    if (!compText) add('확인 필요', `업종 '${names}' 대상(${w}) — 회사 업종이 비어 있음`);
    else if (same.length) {
      industryMatched = true;
      add('적합', `업종 '${same.map((x) => x.g.name).join('·')}' 대상(${w}) — 회사 업종(${c.industry})과 맞음`);
    } else add('부적합', `업종 '${names}' 대상(${w}) — 회사 업종(${c.industry})과 다름`);
  }

  // 3-7. 회사 정보로 확인할 수 없는 자격
  const unv = hits(condText, R.unverifiableWords?.words, pref).filter((x) => !x.pref);
  if (unv.length) {
    conds++;
    add('확인 필요', `${quote(uniqWords(unv))} 관련 자격이 있음 — 회사 정보로 확인할 수 없어 원문 확인`);
  }

  // 3-8. 기술 기반 창업 대상: 회사 업종이 기술 업종(rules의 techStartup.industries)이면 '적합', 아니면 '확인 필요'
  const tech = R.techStartup;
  const techHits = tech ? hits(condText, tech.words, pref).filter((x) => !x.pref) : [];
  if (techHits.length) {
    conds++;
    const w = quote(uniqWords(techHits));
    const techInd = myInd.filter((g) => (tech.industries ?? []).includes(g.name));
    if (!compText) add('확인 필요', `기술 기반 창업 대상(${w}) — 회사 업종이 비어 있음`);
    else if (techInd.length) add('적합', `기술 기반 창업 대상(${w}) — 회사 업종(${c.industry})이 '${techInd.map((g) => g.name).join('·')}' 분야`);
    else add('확인 필요', `기술 기반 창업 대상(${w}) — 회사 업종(${c.industry})이 기술 기반인지 회사 정보로 확인할 수 없어 원문 확인`);
  }

  if (conds === 0) add('확인 필요', '대상 조건(나이·단계·업력·업종 등)을 공고에서 찾지 못함 — 원문 확인');

  // ── 4. 점수: 업종·키워드 일치
  const kw = new Set();
  if (industryMatched) kw.add(`업종(${c.industry})`);
  for (const k of Array.isArray(c.keywords) ? c.keywords : []) {
    const s = String(k).trim();
    if (s.length >= 2 && fullText.includes(s)) kw.add(s);
  }
  if (kw.size) {
    const pts = Math.min(kw.size * (S.keywordEach ?? 0), S.keywordMax ?? Infinity);
    score += pts;
    add('참고', `회사 업종·키워드 일치: ${[...kw].join(', ')} (+${pts}점)`);
  }

  // ── 5. 판정 모으기
  const effects = new Set(reasons.map((r) => r.effect));
  const status = effects.has('부적합') ? '부적합' : effects.has('확인 필요') ? '확인 필요' : '적합 후보';
  reasons.sort((a, b) => EFFECT_ORDER.indexOf(a.effect) - EFFECT_ORDER.indexOf(b.effect));
  return { status, score, reasons };
}

// 여러 공고를 한꺼번에 판정하고, 판정 순서 → 점수 높은 순으로 정렬
export function judgeAll(notices, company, rules, opts = {}) {
  return (notices ?? [])
    .map((notice) => ({ notice, ...judge(notice, company, rules, opts) }))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.score - a.score);
}
