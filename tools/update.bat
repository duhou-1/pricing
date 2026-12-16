@echo off
REM ============================================================
REM  tools\update.bat  -  one-click update for the private data
REM
REM  What it does:
REM    1. encrypt private/data.plain.json  ->  private/data.enc.json
REM    2. git add -A
REM    3. git commit  (asks you for a message)
REM    4. git push    (only if you answer y)
REM
REM  How to use: double-click this file, or run it from a terminal
REM  opened inside the "site" folder.
REM
REM  NOTE: this file is ASCII-only on purpose. Chinese text inside a
REM  .bat file often turns into garbage in the Windows console.
REM  The Chinese explanation lives in guide/index.html.
REM ============================================================

setlocal
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] node not found. Install Node.js first: https://nodejs.org
  pause
  exit /b 1
)

echo === 1/4  Encrypt private data ^(you will type the password twice^) ===
node tools/lock.js
if errorlevel 1 (
  echo [ERROR] Encryption failed. Nothing was committed.
  pause
  exit /b 1
)

echo.
echo === 2/4  Stage changes ===
git add -A
git status --short

echo.
echo === 3/4  Commit ===
set "MSG="
set /p MSG=Commit message ^(press Enter to use "update"^):
if "%MSG%"=="" set "MSG=update"
git commit -m "%MSG%"

echo.
echo === 4/4  Push ===
set "PUSH="
set /p PUSH=Push to GitHub now? ^(y/N^):
if /i "%PUSH%"=="y" (
  git push
) else (
  echo Skipped. Run "git push" later when you are ready.
)

echo.
pause
