$ErrorActionPreference = "Stop"
# BMKODE STORY — เปิดเป็น "หน้าต่างแอป": bridge (node) ทำงานเบื้องหลัง + Chrome/Edge โหมด --app (ไม่มีแถบ URL/แท็บ)
# - ถ้า bridge ของโปรเจกต์นี้รันอยู่แล้ว (เช่น npm start ในเทอร์มินัลอื่น) จะใช้ตัวนั้น ไม่เปิดซ้ำ และไม่ปิดตอนออก
# - หน้าต่างแอปใช้ Chrome โปรไฟล์แยก (LOCALAPPDATA\BMKODEStoryAppWindow) เพื่อให้เป็น process ของตัวเองที่รอปิดได้
#   ส่วน Extension / แท็บ Gemini / Flow อยู่ใน Chrome ปกติของคุณตามเดิม (คุยกับ bridge ผ่าน 127.0.0.1)

# The launcher starts inside classic CMD. Force UTF-8 end-to-end so Thai status text remains readable.
$utf8 = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8

$projectRoot = Split-Path -Parent $PSScriptRoot
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$firstPort = 26262
$portSpan = 20
$service = "bmkode-story"

function Find-Bridge {
  for ($p = $firstPort; $p -le ($firstPort + $portSpan); $p++) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$p/api/health" -UseBasicParsing -TimeoutSec 1
      if ($r.StatusCode -eq 200 -and $r.Content.Contains('"service":"' + $service + '"')) { return $p }
    } catch { }
  }
  return 0
}

function Stop-StaleBridge {
  # ปิดเฉพาะ node.exe ที่รัน server/server.mjs ของโปรเจกต์นี้และ "ไม่ตอบ health" — ไม่แตะ node อื่นในเครื่อง
  $procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -like "*$projectRoot*" -and ($_.CommandLine -like "*server\server.mjs*" -or $_.CommandLine -like "*server/server.mjs*") }
  foreach ($proc in $procs) {
    Write-Host "[BMKODE STORY] พบ bridge ค้าง (PID $($proc.ProcessId)) ที่ไม่ตอบ — ปิดก่อน"
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
  }
  if ($procs) { Start-Sleep -Milliseconds 500 }
}

$bridgeProcess = $null
$startedBridge = $false
$port = Find-Bridge
if ($port -gt 0) {
  Write-Host "[BMKODE STORY] bridge รันอยู่แล้วที่พอร์ต $port — ใช้ตัวนั้น"
} else {
  Stop-StaleBridge
  Write-Host "[BMKODE STORY] เปิด bridge..."
  $bridgeProcess = Start-Process -FilePath $nodePath -ArgumentList "server\server.mjs" -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru
  $startedBridge = $true
  for ($i = 0; $i -lt 30 -and $port -eq 0; $i++) { Start-Sleep -Milliseconds 500; $port = Find-Bridge }
  if ($port -eq 0) {
    Write-Host "[BMKODE STORY] bridge ไม่ตอบภายใน 15 วิ — ลองรัน npm start ดู error"
    if ($bridgeProcess -and -not $bridgeProcess.HasExited) { Stop-Process -Id $bridgeProcess.Id -Force -ErrorAction SilentlyContinue }
    Read-Host "กด Enter เพื่อปิด"
    exit 1
  }
}
$appUrl = "http://127.0.0.1:$port/"

$browserCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
  Write-Host "[BMKODE STORY] ไม่พบ Chrome หรือ Edge — เปิด $appUrl ในเบราว์เซอร์เอง"
  Start-Process $appUrl
  Read-Host "กด Enter เพื่อปิด"
  exit 0
}

$userDataDir = Join-Path $env:LOCALAPPDATA "BMKODEStoryAppWindow"
Write-Host "[BMKODE STORY] เปิดหน้าต่างแอป $appUrl"
try {
  $win = Start-Process -FilePath $browser -ArgumentList `
    "--app=$appUrl", `
    "--window-size=1400,900", `
    "--window-position=60,30", `
    "--no-first-run", `
    "--no-default-browser-check", `
    "--disable-features=TranslateUI", `
    "--user-data-dir=`"$userDataDir`"" `
    -PassThru
  $win.WaitForExit()
}
finally {
  if ($startedBridge -and $null -ne $bridgeProcess -and -not $bridgeProcess.HasExited) {
    Write-Host "[BMKODE STORY] ปิด bridge ที่เปิดโดยสคริปต์นี้"
    & taskkill /F /T /PID $bridgeProcess.Id 2>$null | Out-Null
  }
}
