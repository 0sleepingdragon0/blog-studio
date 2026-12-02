@echo off
setlocal
cd /d "%~dp0"
title blog-studio launcher

set "NODE_CMD=node"
where node >nul 2>&1
if errorlevel 1 (
    if exist "D:\NodeJS\node.exe" (
        set "NODE_CMD=D:\NodeJS\node.exe"
    ) else (
        echo [ERROR] node.exe not found in PATH or at D:\NodeJS\node.exe
        pause
        exit /b 1
    )
)

curl -s --max-time 2 http://127.0.0.1:4324/setup | findstr /c:"<title>blog-studio</title>" >nul 2>&1
if not errorlevel 1 (
    echo blog-studio is already running on http://127.0.0.1:4324
    start "" http://127.0.0.1:4324
    exit /b 0
)

echo Starting blog-studio on http://127.0.0.1:4324 ...
start "blog-studio" /min cmd /k %NODE_CMD% server.mjs

set /a tries=0
:wait
curl -s --max-time 1 http://127.0.0.1:4324/setup | findstr /c:"<title>blog-studio</title>" >nul 2>&1
if not errorlevel 1 goto ready
set /a tries+=1
if %tries% geq 30 goto timeout
timeout /t 1 /nobreak >nul
goto wait

:ready
start "" http://127.0.0.1:4324
echo Done. Close the minimized "blog-studio" console window to stop the server.
exit /b 0

:timeout
echo [WARN] No response on port 4324 after 30 seconds.
echo Check the minimized "blog-studio" console window for errors.
pause
exit /b 1
