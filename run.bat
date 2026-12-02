@echo off
rem ============================================================
rem   Emulator Web Base — Play! Web :: satu klik untuk main
rem   Double-click file ini. Tutup jendela ini untuk mematikan server.
rem   (Alternatif: node_modules/.bin/vite preview langsung berjalan di sini)
rem
rem   Argumen opsional:  run.bat dev   → mode development (hot reload, port 5173)
rem ============================================================
setlocal
title Emulator Web Base — Play! Web
cd /d "%~dp0"

echo(
echo   ==========================================
echo    EMULATOR WEB BASE — Play! Web
echo   ==========================================
echo(

where node >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] Node.js tidak ditemukan di PATH.
  echo  Install Node.js LTS dari https://nodejs.org/ lalu buka lagi file ini.
  echo(
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] npm tidak ditemukan. Install ulang Node.js LTS dari https://nodejs.org/
  pause
  exit /b 1
)

if /i "%~1"=="dev" goto :devmode

rem ---------- Mode MAIN (production preview) ----------
if not exist node_modules (
  echo  [1/3] Menginstall dependencies ^(npm ci^)...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo  npm ci gagal — mencoba npm install...
    call npm install
  )
  if errorlevel 1 (
    echo(
    echo  [ERROR] Gagal menginstall dependencies. Cek koneksi internet.
    pause
    exit /b 1
  )
) else (
  echo  [1/3] Dependencies OK.
)

echo  [2/3] Build production bundle...
call npm run build
if errorlevel 1 (
  echo(
  echo  [ERROR] Build gagal. Lihat pesan error di atas.
  pause
  exit /b 1
)

echo  [3/3] Menjalankan server di http://localhost:4173 ...
echo  Biarkan jendela ini terbuka selama main. Tutup jendela ini (Ctrl+C) untuk berhenti.
echo(
start "" cmd /c "timeout /t 3 /nobreak >nul ^& start \"\" http://localhost:4173"
call npm run preview
exit /b 0

rem ---------- Mode DEV (hot reload untuk ngoding) ----------
:devmode
if not exist node_modules (
  echo  Menginstall dependencies...
  call npm ci --no-audit --no-fund || call npm install
  if errorlevel 1 (
    echo(
    echo  [ERROR] Gagal menginstall dependencies. Cek koneksi internet.
    pause
    exit /b 1
  )
)
echo  Mode DEV — http://localhost:5173 (hot reload)
echo  Biarkan jendela ini terbuka. Tutup jendela ini (Ctrl+C) untuk berhenti.
echo(
start "" cmd /c "timeout /t 3 /nobreak >nul ^& start \"\" http://localhost:5173"
call npm run dev
exit /b 0
