# 가져다 쓴 라이브러리

| 폴더 | 이름·버전 | 쓰는 곳 | 라이선스 | 출처 |
|---|---|---|---|---|
| `pdfjs/` | pdf.js (`pdfjs-dist` 6.5.438, legacy 빌드) | PDF 양식의 글자·표 선 읽기(`form-read.js`) | Apache-2.0 (`pdfjs/LICENSE`) | https://github.com/mozilla/pdf.js · npm `pdfjs-dist` |
| `supabase/` | supabase-js (`@supabase/supabase-js` 2.121.0, `dist/umd/supabase.js`) | 회원 로그인(`account.js`) | MIT (`supabase/LICENSE`) | https://github.com/supabase/supabase-js · npm `@supabase/supabase-js` |

- `pdf.min.mjs`, `pdf.worker.min.mjs`는 받은 파일 그대로입니다(고치지 않음).
- `cmaps/`는 한글 글꼴에 필요한 것(`Adobe-Korea1*`, `KSC*`, `UniKS*`)만 옮겼습니다. 라이선스는 `cmaps/LICENSE`.
- `supabase.js`도 받은 파일 그대로입니다. 로그인할 때나 이미 로그인한 브라우저에서만 읽습니다.
- pdf.js는 사용자가 PDF를 불러올 때만 읽습니다. 바깥 서버(CDN)에서 받지 않습니다.
- HWPX·DOCX·TXT·HWP 5는 라이브러리 없이 `form-read.js`가 직접 읽습니다.
