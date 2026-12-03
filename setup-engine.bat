@echo off
rem ============================================================
rem   Emulator Web Base — Setup Play! WebAssembly core
rem   Run once: builds the real PS2 core from jpd002/Play- source
rem   and installs it into public/engine/ so that drag-and-drop
rem   .iso/.bin/.elf games actually boot.
rem
rem   Requires: git, cmake, ninja-build, internet (1-2 GB toolchain
rem   download), 10-30 minutes build time. No BIOS dump needed.
rem ============================================================
setlocal
title Setup Play! WebAssembly core
cd /d "%~dp0"

set "EMSDK_DIR=%USERPROFILE%\emsdk"
set "EMSDK_VERSION=4.0.1"
set "PLAY_DIR=%~dp0external\Play-"
set "ENGINE_DIR=%~dp0public\engine"

echo(
echo   ==========================================
echo    Play! WebAssembly core - setup otomatis
echo   ==========================================
echo(

rem ---------- 1/5 git / cmake / ninja ----------
echo  [1/5] Memeriksa kebutuhan...
where git >nul 2>nul || (echo  [ERROR] git tidak ditemukan. Install git dari https://git-scm.com/download/win & pause & exit /b 1)

set "NEED_REFRESH=0"

where cmake >nul 2>nul
if errorlevel 1 (
  echo  cmake tidak ada - mencoba install via winget...
  winget install --id Kitware.CMake -e --accept-package-agreements --accept-source-agreements
  set "NEED_REFRESH=1"
)

where ninja >nul 2>nul
if errorlevel 1 (
  echo  ninja tidak ada - mencoba install via winget...
  winget install --id Ninja-build.Ninja -e --accept-package-agreements --accept-source-agreements
  set "NEED_REFRESH=1"
)

rem winget updates Machine/User PATH, but THIS console session keeps the old
rem one. Merge registry PATH with double expansion, then fall back to absolute
rem well-known install locations (Kitware MSI / per-user / WinGet Links).
if "%NEED_REFRESH%"=="1" (
  echo  Memuat ulang PATH...
  for /f "tokens=2,*" %%A in ('reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul') do set "SYSPATH=%%B"
  for /f "tokens=2,*" %%A in ('reg query "HKCU\Environment" /v Path 2^>nul') do set "USERPATH=%%B"
  rem 'call set' forces a second expansion pass so %%SystemRoot%% etc. expand.
  if defined SYSPATH   call set "PATH=%SYSPATH%;%PATH%"
  if defined USERPATH  call set "PATH=%USERPATH%;%PATH%"
  if exist "%ProgramFiles%\CMake\bin\cmake.exe"              set "PATH=%ProgramFiles%\CMake\bin;%PATH%"
  if exist "%LocalAppData%\Programs\CMake\bin\cmake.exe"   set "PATH=%LocalAppData%\Programs\CMake\bin;%PATH%"
  if exist "%LocalAppData%\Microsoft\WinGet\Links\cmake.exe" set "PATH=%LocalAppData%\Microsoft\WinGet\Links;%PATH%"
  if exist "%LocalAppData%\Microsoft\WinGet\Links\ninja.exe" set "PATH=%LocalAppData%\Microsoft\WinGet\Links;%PATH%"
)

rem Show exactly what was found - makes field debugging trivial.
echo  Diagnostik PATH:
where cmake 2>nul && echo  [ok] cmake ditemukan || echo  [missing] cmake
where ninja 2>nul && echo  [ok] ninja ditemukan || echo  [missing] ninja

where cmake >nul 2>nul || if exist "%ProgramFiles%\CMake\bin\cmake.exe"            set "PATH=%ProgramFiles%\CMake\bin;%PATH%"
where cmake >nul 2>nul || if exist "%LocalAppData%\Programs\CMake\bin\cmake.exe" set "PATH=%LocalAppData%\Programs\CMake\bin;%PATH%"
where cmake >nul 2>nul || if exist "%LocalAppData%\Microsoft\WinGet\Links\cmake.exe" set "PATH=%LocalAppData%\Microsoft\WinGet\Links;%PATH%"
where ninja >nul 2>nul || if exist "%LocalAppData%\Microsoft\WinGet\Links\ninja.exe" set "PATH=%LocalAppData%\Microsoft\WinGet\Links;%PATH%"

where cmake >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] cmake masih belum ditemukan oleh sesi ini.
  echo          Yang sudah dicoba: where cmake, PATH dari registry,
  echo          %ProgramFiles%\CMake\bin, %LocalAppData%\Programs\CMake\bin,
  echo          %LocalAppData%\Microsoft\WinGet\Links.
  echo          Solusi pasti: tutup jendela ini, buka cmd Administrator BARU,
  echo          lalu jalankan file ini lagi - cmake sudah terpasang dan PATH-nya
  echo          pasti kebaca di sesi baru.
  pause
  exit /b 1
)
where ninja >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] ninja masih belum ditemukan oleh sesi ini.
  echo          Solusi pasti: tutup jendela ini, buka cmd Administrator BARU,
  echo          lalu jalankan file ini lagi (ninja terinstall lewat winget barusan).
  echo          Atau install manual: winget install Ninja-build.Ninja
  pause
  exit /b 1
)
echo  Dependencies OK.

rem ---------- 2/5 Emscripten SDK ----------
echo  [2/5] Menyiapkan Emscripten SDK di %EMSDK_DIR% ...
echo  (versi %EMSDK_VERSION%, sama dengan CI upstream)
if not exist "%EMSDK_DIR%\emsdk.bat" (
  git clone https://github.com/emscripten-core/emsdk.git "%EMSDK_DIR%" || (echo  [ERROR] Gagal clone emsdk & pause & exit /b 1)
)
call "%EMSDK_DIR%\emsdk.bat" install %EMSDK_VERSION% || (echo  [ERROR] Gagal install emsdk & pause & exit /b 1)
call "%EMSDK_DIR%\emsdk.bat" activate %EMSDK_VERSION%  || (echo  [ERROR] Gagal activate emsdk & pause & exit /b 1)
call "%EMSDK_DIR%\emsdk_env.bat" >nul
where emcmake >nul 2>nul || (echo  [ERROR] emcmake tidak ditemukan setelah emsdk_env & pause & exit /b 1)

rem ---------- 3/5 Source Play! ----------
echo  [3/5] Menyiapkan source Play! di %PLAY_DIR% ...
if exist "%PLAY_DIR%\.git" (
  echo  Source sudah ada - update submodule...
  git -C "%PLAY_DIR%" submodule update --init --recursive --depth 1 || (echo  [ERROR] Submodule gagal & pause & exit /b 1)
) else (
  if not exist "%~dp0external" mkdir "%~dp0external"
  git clone --recurse-submodules --shallow-submodules --depth 1 https://github.com/jpd002/Play-.git "%PLAY_DIR%" || (echo  [ERROR] Gagal clone Play! & pause & exit /b 1)
)

rem ---------- 4/5 Build (bisa 10-30 menit) ----------
echo  [4/5] Build core wasm (ini bagian paling lama - sabar)...
cd /d "%PLAY_DIR%"
call emcmake cmake --preset wasm-ninja || (echo  [ERROR] emcmake cmake --preset wasm-ninja gagal & pause & exit /b 1)
cmake --build --preset wasm-ninja-release || (echo  [ERROR] Build gagal. Lihat log di atas. & pause & exit /b 1)

set "BUILT_JS=%PLAY_DIR%\build_cmake\build\wasm-ninja\Source\ui_js\Release\Play.js"
set "BUILT_WASM=%PLAY_DIR%\build_cmake\build\wasm-ninja\Source\ui_js\Release\Play.wasm"

rem ---------- 5/5 Pasang ke app ----------
echo  [5/5] Memasang hasil build ke public/engine/ ...
if not exist "%BUILT_JS%"   (echo  [ERROR] %BUILT_JS% tidak ditemukan - build mungkin berubah output dir-nya. & pause & exit /b 1)
if not exist "%BUILT_WASM%" (echo  [ERROR] %BUILT_WASM% tidak ditemukan - build mungkin berubah output dir-nya. & pause & exit /b 1)
copy /y "%BUILT_JS%"   "%ENGINE_DIR%\Play.js"   >nul || (echo  [ERROR] Gagal menyalin Play.js & pause & exit /b 1)
copy /y "%BUILT_WASM%" "%ENGINE_DIR%\Play.wasm" >nul || (echo  [ERROR] Gagal menyalin Play.wasm & pause & exit /b 1)
cd /d "%~dp0"

echo(
echo   ==========================================
echo    SELESAI - core terpasang!
echo   ==========================================
echo   Langkah terakhir:
echo     1. Tutup jendela game ini (kalau ada)
echo     2. Double-click run.bat
echo     3. Sidebar kiri akan menampilkan
echo        ENGINE ONLINE - Play! WebAssembly core
echo     4. Drag n drop game .iso/.bin/.elf - Boot!
echo(
pause
