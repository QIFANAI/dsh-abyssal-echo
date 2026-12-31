@echo off
rem dsh-abyssal-echo - one-click GitHub publisher (Windows)
rem Reads the GitHub token from Windows Credential Manager (target: git:https://github.com).
rem Nothing is printed from the token.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0publish-github.ps1"
echo.
pause
endlocal