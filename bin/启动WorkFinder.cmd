@echo off
setlocal
rem WorkFinder launcher: start local service -> start Chrome with debug port -> open page
rem optional arg: %1 = service port (default 8787)

set "ROOT=%~dp0.."
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8787"
set "NODE=%ROOT%\tools\node.exe"
if not exist "%NODE%" set "NODE=node"

echo [1/3] service on %PORT%
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest 'http://127.0.0.1:%PORT%/api/stats' -UseBasicParsing -TimeoutSec 3 | Out-Null } catch { Start-Process -FilePath '%NODE%' -ArgumentList 'workfinder\server.mjs' -WorkingDirectory '%ROOT%\mcp-jobs' -WindowStyle Hidden; Write-Host 'service started' }"

echo [2/3] chrome debug port 9223
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1',9223); $c.Close(); Write-Host 'chrome ok' } catch { $exe='C:\Program Files\Google\Chrome\Application\chrome.exe'; if (-not (Test-Path $exe)) { $exe='C:\Program Files (x86)\Google\Chrome\Application\chrome.exe' }; Start-Process $exe -ArgumentList '--user-data-dir=%ROOT%\profile','--remote-debugging-port=9223','--no-first-run','--no-default-browser-check','--restore-last-session','about:blank'; Write-Host 'chrome started' }"

echo [3/3] open page
ping -n 4 127.0.0.1 >nul
start "" http://127.0.0.1:%PORT%
endlocal
