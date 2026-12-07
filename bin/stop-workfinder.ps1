$root = Split-Path -Parent $PSScriptRoot
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*workfinder*server.mjs*' }
if (-not $procs) {
  Write-Host 'service not running'
} else {
  foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  Write-Host ('service stopped: ' + ($procs.ProcessId -join ','))
}
