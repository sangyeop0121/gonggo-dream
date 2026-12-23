// 지원서 작성용 AI 중간 서버 설정. 비어 있으면 어떤 요청도 나가지 않는다. 인증키는 여기에 두지 않는다(서버의 비밀값으로만 둔다).
// 공고 분석 AI(scripts/collect.mjs)와는 서버·키·한도·비용을 나눈다. 연결 방법과 형식은 docs/ai-server.md에 적어 둔다.
//   plan: 'off'(끔) | 'trial'(무료 체험: 가상 자료만. 실제 지원서는 보내지 않는다) | 'real'(동의한 사용자의 자료를 보낸다. 유료 서버 전용)
//   company·keep: 동의 화면에 보여 줄 '받는 회사'와 '보관 기간'. 비어 있으면 real이어도 보내지 않는다
export const AI_SERVER = { url: 'https://losollweyjbxyhhsyhhv.supabase.co/functions/v1/application-assistant', plan: 'trial', company: '', keep: '', timeout: 90000 };
