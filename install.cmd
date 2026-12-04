@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "source=%~dp0"
set "list=%source%scripts\extension-files.txt"
set "target=%LOCALAPPDATA%\RightPick\extension"
if defined RIGHTPICK_INSTALL_DIR set "target=%RIGHTPICK_INSTALL_DIR%"
set "requested=%~1"
set "browser="
set "page="

if /i "%requested%"=="--no-launch" goto prepare
if not "%requested%"=="" if /i not "%requested%"=="brave" if /i not "%requested%"=="chrome" goto usage

:prepare
if not defined LOCALAPPDATA if not defined RIGHTPICK_INSTALL_DIR (
  echo Could not find the local application data directory. 1>&2
  exit /b 1
)
if not exist "%list%" (
  echo Extract the full RightPick download before running this launcher. 1>&2
  exit /b 1
)
for /f "usebackq delims=" %%F in ("%list%") do (
  if not exist "%source%%%F" (
    echo RightPick source is missing %%F. 1>&2
    exit /b 1
  )
)
if not exist "%target%\.rightpick-managed" (
  for /f "delims=" %%E in ('dir /b /a "%target%" 2^>nul') do (
    echo An existing folder is using "%target%". Load the source folder manually. 1>&2
    exit /b 1
  )
)
if not exist "%target%\." (
  mkdir "%target%" || exit /b 1
)
type nul > "%target%\.rightpick-managed" || exit /b 1
for /f "usebackq delims=" %%F in ("%list%") do (
  copy /y "%source%%%F" "%target%\%%F" > nul || exit /b 1
)

echo.
echo RightPick files are ready in "%target%".
echo 1. Open the browser's Extensions page and turn on Developer mode.
echo 2. Click Load unpacked and paste "%target%".
echo    If RightPick is already loaded from this folder, click Reload instead.
if /i "%requested%"=="--no-launch" exit /b 0

echo | set /p "=%target%" | clip > nul 2>nul
if /i "%requested%"=="brave" goto chooseBrave
if /i "%requested%"=="chrome" goto chooseChrome
tasklist /fi "imagename eq brave.exe" /nh | findstr /i /b "brave.exe" > nul && goto chooseBrave
tasklist /fi "imagename eq chrome.exe" /nh | findstr /i /b "chrome.exe" > nul && goto chooseChrome
call :findBrave
if defined browser goto open
goto chooseChrome

:chooseBrave
call :findBrave
goto open

:chooseChrome
set "page=chrome://extensions/"
for %%D in ("%ProgramFiles%" "%ProgramFiles(x86)%" "%LOCALAPPDATA%") do (
  if exist "%%~D\Google\Chrome\Application\chrome.exe" set "browser=%%~D\Google\Chrome\Application\chrome.exe"
)
goto open

:findBrave
set "page=brave://extensions/"
for %%D in ("%ProgramFiles%" "%ProgramFiles(x86)%" "%LOCALAPPDATA%") do (
  if exist "%%~D\BraveSoftware\Brave-Browser\Application\brave.exe" set "browser=%%~D\BraveSoftware\Brave-Browser\Application\brave.exe"
)
exit /b 0

:open
if defined browser (
  start "" "%browser%" "%page%"
  if errorlevel 1 echo Open %page% manually.
) else (
  echo Could not locate that browser. Open chrome://extensions/ or brave://extensions/ manually.
)
echo.
pause
exit /b 0

:usage
echo Usage: install.cmd [brave^|chrome^|--no-launch]
exit /b 2
