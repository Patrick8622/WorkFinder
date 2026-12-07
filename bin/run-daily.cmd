@echo off
setlocal
rem WorkFinder daily job: scan -> judge new candidates -> write digest
rem also runnable by hand: bin\run-daily.cmd

set "ROOT=%~dp0.."
set "LOG=%ROOT%\data\daily.log"
set "NODE=%ROOT%\tools\node.exe"
if not exist "%NODE%" set "NODE=node"

if not exist "%ROOT%\data" mkdir "%ROOT%\data"
cd /d "%ROOT%\mcp-jobs"
echo [run] start >> "%LOG%"
"%NODE%" workfinder\scripts\daily.mjs >> "%LOG%" 2>&1
echo [run] end code=%ERRORLEVEL% >> "%LOG%"
endlocal
