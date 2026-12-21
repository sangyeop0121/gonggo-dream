@echo off
rem 공고드림: 노트북에서 공고 수집 → data/ 폴더만 올리기
rem (GitHub 자동 실행에서 기업마당 호출이 IP 문제로 막힐 때 쓰는 대안)
rem 인증키는 프로젝트 폴더의 .env 에서 collect.mjs가 직접 읽는다. 이 파일에는 키를 적지 않는다.
chcp 65001 >nul
setlocal
cd /d "%~dp0.."
if not exist logs mkdir logs
set LOG=logs\collect-local.log

echo ==== %date% %time% 시작 ==== >> "%LOG%"

rem 1) 원격 최신 내용 먼저 받기
git pull --rebase --autostash >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [중단] git pull 실패 >> "%LOG%"
  exit /b 1
)

rem 2) 수집 (실패하면 collect.mjs가 기존 notices.json을 그대로 둔다)
node scripts\collect.mjs >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [중단] 수집 실패 - 기존 data\notices.json 유지, 커밋하지 않음 >> "%LOG%"
  exit /b 1
)

rem 3) 예시 데이터(sample:true)면 커밋하지 않음
node -e "const j=JSON.parse(require('fs').readFileSync('data/notices.json','utf8'));process.exit(j.sample===false?0:1)"
if errorlevel 1 (
  echo [중단] notices.json이 예시 데이터라 커밋하지 않음 >> "%LOG%"
  exit /b 1
)
for /f %%c in ('node -e "const j=JSON.parse(require('fs').readFileSync('data/notices.json','utf8'));console.log(j.count)"') do set COUNT=%%c

rem 4) data/ 폴더만 커밋하고 올리기
git add -- data/
git diff --cached --quiet
if not errorlevel 1 (
  echo 바뀐 내용 없음 >> "%LOG%"
  exit /b 0
)
git commit -m "자동 갱신: 공고 %COUNT%건 (노트북)" >> "%LOG%" 2>&1
git pull --rebase --autostash >> "%LOG%" 2>&1
git push >> "%LOG%" 2>&1
if errorlevel 1 (
  echo [실패] push 실패 >> "%LOG%"
  exit /b 1
)
echo [완료] 공고 %COUNT%건 올림 >> "%LOG%"
exit /b 0
