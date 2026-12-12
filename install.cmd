@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "source=%~dp0"
set "list=%source%scripts\extension-files.txt"
set "desktop="
for /f "usebackq delims=" %%D in (`powershell.exe -NoProfile -Command "[Environment]::GetFolderPath('DesktopDirectory')"`) do set "desktop=%%D"
if not defined desktop if defined USERPROFILE set "desktop=%USERPROFILE%\Desktop"
set "target=%desktop%\RightPick"
if defined RIGHTPICK_INSTALL_DIR set "target=%RIGHTPICK_INSTALL_DIR%"
set "requested=%~1"
set "browser="
set "page="

if not "%~2"=="" goto usage
if /i "%requested%"=="auto" set "requested="
if /i "%requested%"=="--no-launch" goto prepare
if not "%requested%"=="" if /i not "%requested%"=="brave" if /i not "%requested%"=="chrome" goto usage

:prepare
if not defined desktop if not defined RIGHTPICK_INSTALL_DIR (
  echo Could not find the Desktop directory. 1>&2
  exit /b 1
)
if not exist "%list%" (
  echo Extract the full RightPick download before running this launcher. 1>&2
  exit /b 1
)
findstr /r /c:"[^A-Za-z0-9_.-]" /c:"^[_.-]" "%list%" >nul
if errorlevel 2 exit /b 1
if not errorlevel 1 (
    echo The installation list contains an invalid filename. 1>&2
    exit /b 1
)
for %%D in ("%target%") do set "target=%%~fD"
if /i "%source%"=="%target%\" (
    echo Choose a folder outside the source checkout. 1>&2
    exit /b 1
)
set "entry=%target%"
set "requireFile="
call :noLink
if errorlevel 1 exit /b 1
set "entry=%target%\.rightpick-managed"
set "requireFile=1"
call :noLink
if errorlevel 1 exit /b 1
for /f "usebackq delims=" %%F in ("%list%") do (
  if not exist "%source%%%F" (
    echo RightPick source is missing %%F. 1>&2
    exit /b 1
  )
  set "entry=%source%%%F"
  call :noLink
  if errorlevel 1 exit /b 1
)
if not exist "%target%\.rightpick-managed" (
  dir /b /a "%target%" >nul 2>nul && (
    echo An existing folder is using "%target%". Load the source folder manually. 1>&2
    exit /b 1
  )
)
if not exist "%target%" (
  mkdir "%target%" || exit /b 1
)
for /f "usebackq delims=" %%F in ("%list%") do (
  set "entry=%target%\%%F"
  call :noLink
  if errorlevel 1 exit /b 1
)
set "stage=%target%\.rightpick-staging"
mkdir "%stage%" || (
  echo Another install may be running. Check "%stage%". 1>&2
  exit /b 1
)
for /f "usebackq delims=" %%F in ("%list%") do (
  copy /b /y "%source%%%F" "%stage%\%%F" > nul || goto failed
)
if not exist "%stage%\manifest.json" goto failed
if not exist "%target%\.rightpick-managed" type nul > "%target%\.rightpick-managed" || goto failed
for /f "usebackq delims=" %%F in ("%list%") do (
  if /i not "%%F"=="manifest.json" (
    move /y "%stage%\%%F" "%target%\%%F" > nul || goto failed
  )
)
move /y "%stage%\manifest.json" "%target%\manifest.json" > nul || goto failed
rmdir "%stage%" || exit /b 1

echo.
echo RightPick files are ready in "%target%".
echo 1. Open the browser's Extensions page and turn on Developer mode.
echo 2. Click Load unpacked and paste "%target%".
echo    If RightPick is already loaded from this folder, click Reload instead.
if /i "%requested%"=="--no-launch" exit /b 0

echo | set /p "=%target%" | clip > nul 2>nul
if /i "%requested%"=="brave" goto chooseBrave
if /i "%requested%"=="chrome" goto chooseChrome
tasklist /fi "imagename eq brave.exe" /nh | findstr /i /b "brave.exe" > nul && goto autoBrave
tasklist /fi "imagename eq chrome.exe" /nh | findstr /i /b "chrome.exe" > nul && goto autoChrome
:autoBrave
call :findBrave
if defined browser goto open
goto chooseChrome

:chooseBrave
call :findBrave
goto open

:chooseChrome
call :findChrome
goto open

:autoChrome
call :findChrome
if defined browser goto open
goto chooseBrave

:findChrome
set "page=chrome://extensions/"
for %%D in ("%ProgramFiles%" "%ProgramFiles(x86)%" "%LOCALAPPDATA%") do (
  if exist "%%~D\Google\Chrome\Application\chrome.exe" set "browser=%%~D\Google\Chrome\Application\chrome.exe"
)
exit /b 0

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

:noLink
set "attributes="
for %%I in ("%entry%") do set "attributes=%%~aI"
if not defined attributes exit /b 0
if defined requireFile if /i "%attributes:~0,1%"=="d" exit /b 1
if "%attributes:l=%"=="%attributes%" exit /b 0
rem OneDrive cloud placeholders are not path-redirecting junctions or symlinks.
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $data = @(& fsutil.exe reparsepoint query $env:entry 2>$null); if ($LASTEXITCODE -eq 0 -and $data.Count -gt 0 -and $data[0] -match '0x9000[0-9a-f]01a') { exit 0 }; exit 1" >nul 2>nul
if not errorlevel 1 exit /b 0
echo Refusing to use a linked path: "%entry%". 1>&2
exit /b 1

:failed
for /f "usebackq delims=" %%F in ("%list%") do (
  if exist "%stage%\%%F" del /q "%stage%\%%F" >nul 2>nul
)
rmdir "%stage%" 2>nul
echo Installation stopped. Run the installer again before reloading RightPick. 1>&2
exit /b 1

:usage
echo Usage: install.cmd [auto^|brave^|chrome^|--no-launch]
exit /b 2
