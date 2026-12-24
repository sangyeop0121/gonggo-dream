// 회원 기능 설정. 운영자·연락처·공개용 키는 이 파일 한 곳에서만 고친다. 고친 뒤 node scripts/version.mjs 를 실행한다.
// 누구나 볼 수 있는 파일이다. sb_secret_·service_role 키, 비밀번호, 구글 클라이언트 비밀값은 절대 넣지 않는다.
export const MEMBER = {
  // 운영자와 연락처: 약관·개인정보 안내·연락 문구가 모두 여기서 가져간다
  operators: ['김상엽', '이도희'], operatorTitle: '공동대표',
  contact: 'sangyeop0121@gmail.com',

  // 공개 가입 허용. false면 화면에서 새 가입을 받지 않는다(이미 가입한 회원은 로그인·탈퇴 가능).
  // 파일을 고치지 않고 바로 닫는 방법은 docs/login-setup.md의 '급할 때 가입 닫기'
  openSignup: true,

  // Supabase 주소와 공개용 키(sb_publishable_ 로 시작). 키가 비어 있으면 로그인은 꺼져 있고 어디에도 접속하지 않는다
  url: 'https://losollweyjbxyhhsyhhv.supabase.co',
  key: 'sb_publishable_qcaOuCmXsCW8OxIPfbA7bw_rJOq3vDw',
  // 회원 정보가 저장되는 지역(개인정보 안내에 표시). Supabase → Project Settings → General에서 확인한 대로 적는다. 비어 있으면 로그인을 열지 않는다
  region: '대한민국 서울(ap-northeast-2)',

  // Supabase의 Redirect URLs에 등록한 주소와 글자까지 같아야 한다. 여기에 없는 주소에서는 로그인하지 않는다
  pages: ['https://sangyeop0121.github.io/gonggo-dream/', 'http://127.0.0.1:8762/index.html'],

  // 약관·개인정보 안내의 판 = 실제 공개한 날짜 + 판 번호. 내용을 바꾸면 둘 다 바꾼다(회원에게 다시 동의를 받는다)
  // docVersion: main에 합치는 날의 날짜를 그대로 적는다(앞날로 꾸미지 않는다). 동의 기록 표가 날짜만 받고, 같은 날짜로는 다시 동의받을 수 없다
  // 제1판 = 2026-12-24. 제2판(계정 저장)은 아직 공개 전이라 날짜가 제1판 그대로다. 합치는 날 바꾸고 node scripts/check-sync.mjs --release 로 확인한다.
  // 날짜를 바꾸기 전에는 계정 저장이 공개 사이트에서 켜지지 않는다(sync.js의 syncReady)
  docVersion: '2026-12-24', docEdition: 2,
};
