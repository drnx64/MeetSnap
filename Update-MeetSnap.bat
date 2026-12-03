@echo off
setlocal
title MeetSnap Updater
echo ============================================
echo     MeetSnap Auto-Updater
echo ============================================
echo.
set "SELF=%~f0"
set "PS1OUT=%TEMP%\meetsnap-update.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$l=Get-Content -LiteralPath $env:SELF; $i=[array]::IndexOf($l,'__BELOW__'); if($i -lt 0){throw 'marker missing'}; $l[($i+1)..($l.Count-1)] | Set-Content -LiteralPath $env:PS1OUT -Encoding UTF8; & $env:PS1OUT"
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" echo Update FAILED (code %RC%). See messages above.
pause
exit /b %RC%

__BELOW__
# MeetSnap updater — extracted from Update-MeetSnap.bat at runtime.
$ErrorActionPreference = 'Stop'
$repo = 'drnx64/MeetSnap'
$extDir = Join-Path $env:LOCALAPPDATA 'MeetSnap\ext'

function Resolve-Browser {
  $progId = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction SilentlyContinue).ProgId
  $paths = @{
    Chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'))
    Brave  = @("$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "${env:ProgramFiles(x86)}\BraveSoftware\Brave-Browser\Application\brave.exe", (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\Application\brave.exe'))
    Edge   = @("$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe")
  }
  $found = @{}
  foreach ($k in @('Chrome','Brave','Edge')) {
    $found[$k] = $paths[$k] | Where-Object { Test-Path $_ } | Select-Object -First 1
  }
  # Order: default if Chrome/Brave, else Chrome first, else Brave, else default (Edge).
  if ($progId -match 'Chrome' -and $found['Chrome']) { return @{ Name = 'Chrome (default)'; Path = $found['Chrome'] } }
  if ($progId -match 'Brave'  -and $found['Brave'])  { return @{ Name = 'Brave (default)';  Path = $found['Brave'] } }
  if ($found['Chrome']) { return @{ Name = 'Chrome'; Path = $found['Chrome'] } }
  if ($found['Brave'])  { return @{ Name = 'Brave';  Path = $found['Brave'] } }
  if ($found['Edge'])   { return @{ Name = 'Edge (fallback)'; Path = $found['Edge'] } }
  throw 'No Chromium browser found (Chrome, Brave, Edge).'
}

try {
  Write-Host '[1/4] Detecting browser...'
  $browser = Resolve-Browser
  Write-Host ("       Found: {0}" -f $browser.Name)

  Write-Host '[2/4] Checking latest GitHub release...'
  $headers = @{ 'User-Agent' = 'MeetSnap-updater' }
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers $headers
  $tagVer = ($rel.tag_name -replace '^v', '')
  $asset = $rel.assets | Where-Object { $_.name -eq "MeetSnap-$tagVer.zip" } | Select-Object -First 1
  if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -like 'MeetSnap-*.zip' } | Select-Object -First 1 }
  if (-not $asset) { throw "No MeetSnap zip asset in release $($rel.tag_name)." }
  Write-Host ("       Latest: {0} ({1})" -f $rel.tag_name, $asset.name)

  $zip = Join-Path $env:TEMP 'meetsnap-update.zip'
  Write-Host '[3/4] Downloading...'
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing

  Write-Host '[4/4] Extracting and installing...'
  if (Test-Path $extDir) { Remove-Item $extDir -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $extDir -Force
  $manifestPath = Join-Path $extDir 'manifest.json'
  if (-not (Test-Path $manifestPath)) {
    # zip may contain a single top-level folder — flatten one level
    $child = Get-ChildItem $extDir -Directory | Select-Object -First 1
    if ($child -and (Test-Path (Join-Path $child.FullName 'manifest.json'))) {
      Get-ChildItem $child.FullName | Move-Item -Destination $extDir -Force
      Remove-Item $child.FullName -Recurse -Force
    } else { throw 'manifest.json not found after extract.' }
  }
  $extVersion = (Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json).version

  # Install: add/refresh --load-extension on the browser's shortcuts.
  $flag = '--load-extension="' + $extDir + '"'
  $shell = New-Object -ComObject WScript.Shell
  $lnkDirs = @(
    (Join-Path $env:USERPROFILE 'Desktop'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
  )
  $updated = 0
  foreach ($dir in $lnkDirs) {
    if (-not (Test-Path $dir)) { continue }
    foreach ($lnk in (Get-ChildItem $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue)) {
      $sc = $shell.CreateShortcut($lnk.FullName)
      if (-not $sc.TargetPath) { continue }
      if ($sc.TargetPath -ine $browser.Path) { continue }
      $args = [string]$sc.Arguments
      if ($args -match '--load-extension=') {
        $args = [regex]::Replace($args, '--load-extension=("[^"]*"|\S+)', { param($m) '--load-extension="' + $extDir + '"' })
      } else {
        $args = ($args + ' ' + $flag).Trim()
      }
      $sc.Arguments = $args
      $sc.Save()
      $updated++
      Write-Host ("       Updated shortcut: {0}" -f $lnk.Name)
    }
  }
  if ($updated -eq 0) {
    $lnk = $shell.CreateShortcut((Join-Path $env:USERPROFILE 'Desktop\MeetSnap.lnk'))
    $lnk.TargetPath = $browser.Path
    $lnk.Arguments = $flag
    $lnk.Save()
    Write-Host '       Created desktop shortcut: MeetSnap.lnk'
  }

  $procName = [IO.Path]::GetFileNameWithoutExtension($browser.Path)
  if (Get-Process -Name $procName -ErrorAction SilentlyContinue) {
    Write-Host ''
    Write-Host ("Done. MeetSnap {0} installed." -f $extVersion)
    Write-Host ("Restart {0} to finish the update." -f $procName)
  } else {
    Start-Process -FilePath $browser.Path -ArgumentList $flag
    Write-Host ''
    Write-Host ("Done. MeetSnap {0} installed. {1} is starting." -f $extVersion, $procName)
  }
  exit 0
} catch {
  Write-Host ('ERROR: ' + $_.Exception.Message) -ForegroundColor Red
  exit 1
}
