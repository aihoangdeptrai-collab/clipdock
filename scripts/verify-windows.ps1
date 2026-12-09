param([Parameter(Mandatory=$true)][string]$AppFolder,[switch]$Online,[switch]$Launch)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $AppFolder).Path
$Tools = Join-Path $Root 'resources\tools'
$Python = Join-Path $Tools 'python\python.exe'
$Engine = Join-Path $Tools 'yt-dlp.pyz'
foreach ($Name in @('ClipDock.exe','resources\tools\python\python.exe','resources\tools\yt-dlp.pyz','resources\tools\ffmpeg.exe','resources\tools\ffprobe.exe','resources\tools\deno.exe')) {
  if (-not (Test-Path -LiteralPath (Join-Path $Root $Name))) { throw "Missing required file: $Name" }
}
& $Python -I -X utf8 -B $Engine --version
if ($LASTEXITCODE -ne 0) { throw 'Bundled Python/yt-dlp did not start' }
foreach ($Name in @('ffmpeg','ffprobe')) {
  $VersionOutput = & (Join-Path $Tools "$Name.exe") -version
  if ($LASTEXITCODE -ne 0) { throw "$Name did not start" }
  $VersionOutput | Select-Object -First 1
}
& (Join-Path $Tools 'deno.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Deno did not start' }
if ($Online) {
  & $Python -I -X utf8 -B $Engine --ignore-config --socket-timeout 20 --retries 1 --js-runtimes "deno:$(Join-Path $Tools 'deno.exe')" --flat-playlist --dump-single-json --skip-download -- 'ytsearch1:yt-dlp test video'
  if ($LASTEXITCODE -ne 0) { throw 'Real YouTube search failed; preserve the error output' }
}
if ($Launch) {
  if (Get-Process -Name 'ClipDock' -ErrorAction SilentlyContinue) { throw 'Close the existing ClipDock window before a launch check' }
  $Process = Start-Process -FilePath (Join-Path $Root 'ClipDock.exe') -PassThru
  Start-Sleep -Seconds 5
  $Process.Refresh()
  if ($Process.HasExited) { throw "App exited unexpectedly: $($Process.ExitCode)" }
  Write-Host 'App process remains running. Check the visible interface; this is not a full interaction test.'
}
Write-Host 'Bundled tool startup checks passed on Windows.'
