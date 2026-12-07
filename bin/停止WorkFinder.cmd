@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-workfinder.ps1"
ping -n 2 127.0.0.1 >nul
endlocal
