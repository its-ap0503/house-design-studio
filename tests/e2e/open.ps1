# Opens designs the way Explorer does, without anything attached to the app, and says what its window shows.
#   pwsh tests/e2e/open.ps1 <House Design Studio.exe> <folder with two .house files>
param([string]$App, [string]$Folder)
$files = @(Get-ChildItem $Folder -Filter *.house | Sort-Object Name | ForEach-Object FullName)
$user = Join-Path $env:TEMP "hds-open-$PID"
$bad = 0

function Title {
  $p = Get-Process | Where-Object { $_.Path -eq $App -and $_.MainWindowTitle } | Select-Object -First 1
  if ($p) { "$($p.MainWindowTitle)" } else { '' }
}
function Wait-Title([string]$want, [int]$seconds, [string]$what) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end -and -not (Title).Contains($want)) { Start-Sleep -Milliseconds 500 }
  $now = Title
  if ($now.Contains($want)) { Write-Host "ok    $what ($now)" } else { Write-Host "FAIL  $what (the window says '$now')"; $script:bad++ }
}
function Photo([string]$name) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $img = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($img).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  New-Item -ItemType Directory -Force test-results/app | Out-Null
  $img.Save((Join-Path (Resolve-Path test-results/app) "$name.png"))
}
function Close-App {
  Get-Process | Where-Object { $_.Path -eq $App -and $_.MainWindowTitle } | ForEach-Object { [void]$_.CloseMainWindow() }
  $end = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $end -and (Get-Process | Where-Object { $_.Path -eq $App })) { Start-Sleep -Milliseconds 300 }
  if (Get-Process | Where-Object { $_.Path -eq $App }) { Write-Host 'FAIL  the app closes'; $script:bad++; Get-Process | Where-Object { $_.Path -eq $App } | Stop-Process -Force } else { Write-Host 'ok    the app closes' }
}

$name = { param($f) [IO.Path]::GetFileNameWithoutExtension($f) }
Start-Process $App -ArgumentList "--user-data-dir=`"$user`""
Wait-Title 'House Design Studio' 40 'the app starts'
Start-Sleep 6
Photo 'open-1'
Close-App
Start-Process $App -ArgumentList "--user-data-dir=`"$user`"", "`"$($files[0])`""
Wait-Title (& $name $files[0]) 60 'a design opens with the app'
Start-Sleep 10
Photo 'open-2'
Start-Process $App -ArgumentList "--user-data-dir=`"$user`"", "`"$($files[1])`""
Wait-Title (& $name $files[1]) 60 'a second design opens in the same window'
Start-Sleep 8
Photo 'open-3'
Close-App
exit $bad
