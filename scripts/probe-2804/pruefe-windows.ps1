# Wegwerf LLH-2804: Update von Beta 3 auf echtem Windows.
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force aus, srv | Out-Null
Start-Transcript -Path aus/protokoll.txt | Out-Null
$id = 'dev.rubeen.lifeline.desktop'; $alt = "$env:LOCALAPPDATA\Lifeline Hub"; $neu = "$env:LOCALAPPDATA\Lageline"; $script:fehler = 0
$smp = [Environment]::GetFolderPath('Programs'); $desk = [Environment]::GetFolderPath('Desktop'); $start = [Environment]::GetFolderPath('Startup')
$pin = "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"; New-Item -ItemType Directory -Force $pin, $start, $desk | Out-Null
$wsh = New-Object -ComObject WScript.Shell
function Pruefe($was, $ok) { if ($ok) { Write-Host "  ok      $was" } else { Write-Host "  FEHLER  $was"; $script:fehler++ } }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Bild($n) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save("$PWD\aus\$n.png") }
function Ziel($l) { if (Test-Path $l) { $s = $wsh.CreateShortcut($l); "$($s.TargetPath)|$($s.WorkingDirectory)" } }
function Links { foreach ($o in $smp, $desk, $start, $pin) { Get-ChildItem "$o\*.lnk" | ForEach-Object { $z = Ziel $_.FullName; if ($z -match 'lifeline-desktop') { "$($_.FullName) -> $z" } } } }
function Eintraege { Get-ChildItem HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall, HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall | Get-ItemProperty | Where-Object { $_.DisplayName -match 'Lifeline|Lageline' } }
function Staende { if (Test-Path srv/server.log) { Get-Content srv/server.log | ConvertFrom-Json | Where-Object ls } }
function Laeuft { Get-Process lifeline-desktop -ErrorAction SilentlyContinue }
function Beende { Laeuft | ForEach-Object { $_.CloseMainWindow() | Out-Null }; Start-Sleep 4; Laeuft | Stop-Process -Force; Start-Sleep 2 }
function Lauf($exe, $arg) { $p = Start-Process $exe -ArgumentList $arg -PassThru; if (-not $p.WaitForExit(90000)) { Bild "haengt"; Write-Host "  haengt: $exe $arg"; $p.Kill() }; Write-Host "  Installer $arg -> $($p.ExitCode)" }
bash scripts/probe-2804/zertifikat.sh srv
Import-Certificate srv/ca.pem -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
$setup = (Get-Item pakete/neu/*-setup.exe).FullName; $altbau = (Get-Item pakete/alt/*-setup.exe).FullName
gh release download v1.0.0-beta.3 -R rubenvitt/lifeline-hub -p '*setup.exe' -D dl; $beta3 = (Get-Item dl/*setup.exe).FullName
"$setup`n$altbau`n$beta3"
$srv = Start-Process node -ArgumentList "scripts/probe-2804/server.mjs srv `"$setup`" `"$setup.sig`" windows-x86_64" -PassThru -NoNewWindow; Start-Sleep 3

function Eigenschaften($wann) { foreach ($f in "$desk\ELW Lage.lnk", "$start\Lifeline Hub.lnk", "$start\Lageline.lnk") { if (Test-Path $f) { $s = $wsh.CreateShortcut($f); Write-Host "  $wann $(Split-Path $f -Leaf): $($s.Arguments) | $($s.Hotkey) | $($s.Description) | $($s.WindowStyle) | $($s.IconLocation)" } } }
function Anfang($installer, $arg, $ordner) {
  Beende; foreach ($u in "$neu\uninstall.exe", "$alt\uninstall.exe") { if (Test-Path $u) { Lauf $u '/S'; Start-Sleep 4 } }
  Links | ForEach-Object { Remove-Item ($_ -split ' -> ')[0] }
  Remove-Item -Recurse -Force "$env:APPDATA\$id", "$env:LOCALAPPDATA\$id", srv/server.log, srv/update-an, HKCU:\Software\rubeen -ErrorAction SilentlyContinue
  Lauf $installer $arg
  Copy-Item "$smp\Lifeline Hub.lnk" $pin; Copy-Item "$smp\Lifeline Hub.lnk" "$start\Lifeline Hub.lnk"; Copy-Item "$smp\Lifeline Hub.lnk" "$desk\ELW Lage.lnk"
  $s = $wsh.CreateShortcut("$desk\ELW Lage.lnk"); $s.Arguments = 'lifeline://verbinden?server=https%3A%2F%2Flocalhost%3A8443'; $s.Hotkey = 'CTRL+ALT+L'; $s.Description = 'Unser ELW'; $s.WindowStyle = 7; $s.IconLocation = "$env:WINDIR\System32\shell32.dll,13"; $s.Save()
  $s = $wsh.CreateShortcut("$start\Lifeline Hub.lnk"); $s.IconLocation = "$($s.TargetPath),0"; $s.Save(); Eigenschaften 'vorher'
  New-Item -ItemType Directory -Force "$env:APPDATA\$id" | Out-Null
  '{"server":"https://localhost:8443/","bekannt":["https://localhost:8443/"],"vertraege":{"https://localhost:8443":2}}' | Set-Content "$env:APPDATA\$id\verbindung.json" -Encoding ascii
  Invoke-Item "$desk\Lifeline Hub.lnk"; Start-Sleep 45
  Write-Host 'vorher:'; Eintraege | Format-Table DisplayName, DisplayVersion, InstallLocation | Out-String | Write-Host; Links | Write-Host; Staende | Out-String | Write-Host
  $script:v = Staende | Select-Object -Last 1; Pruefe 'Anmeldung vor dem Update gesetzt' ($null -ne $script:v.sitzung)
}
function Nachher($ordner, $laufend) {
  Write-Host 'nachher:'; $e = @(Eintraege); $e | Format-Table DisplayName, DisplayVersion, InstallLocation | Out-String | Write-Host; $l = @(Links); $l | Write-Host; Staende | Out-String | Write-Host
  Get-ChildItem HKCU:\Software\rubeen | ForEach-Object Name | Write-Host
  Pruefe 'genau ein Eintrag, Lageline beta.4' ($e.Count -eq 1 -and $e[0].DisplayName -eq 'Lageline' -and $e[0].DisplayVersion -eq '1.0.0-beta.4')
  Pruefe 'altes Programm und alter Deinstaller weg' (-not (Test-Path "$ordner\lifeline-desktop.exe") -and -not (Test-Path "$ordner\uninstall.exe"))
  Pruefe 'alter Schlüssel weg' (-not (Test-Path 'HKCU:\Software\rubeen\Lifeline Hub'))
  Pruefe 'fünf Verknüpfungen, alle auf Lageline' ($l.Count -eq 5 -and @($l | Where-Object { $_ -notlike "*-> $neu\lifeline-desktop.exe|$neu" }).Count -eq 0)
  foreach ($f in "$smp\Lageline.lnk", "$desk\Lageline.lnk", "$start\Lageline.lnk", "$desk\ELW Lage.lnk", "$pin\Lifeline Hub.lnk") { Pruefe "vorhanden: $f" (Test-Path $f) }
  Pruefe 'lifeline:// zeigt auf Lageline' ((Get-ItemProperty 'HKCU:\Software\Classes\lifeline\shell\open\command').'(default)' -like "`"$neu\lifeline-desktop.exe`"*")
  Eigenschaften 'nachher'; $s = $wsh.CreateShortcut("$desk\ELW Lage.lnk")
  Pruefe 'eigene Verknüpfung behält Argumente, Kürzel, Beschreibung, Fenstermodus, Symbol' ($s.Arguments -like 'lifeline://verbinden*' -and $s.Hotkey -match 'L$' -and $s.Description -eq 'Unser ELW' -and $s.WindowStyle -eq 7 -and $s.IconLocation -like '*shell32.dll,13')
  Pruefe 'Symbol aus dem alten Programm zeigt auf das neue' ($wsh.CreateShortcut("$start\Lageline.lnk").IconLocation -eq "$neu\lifeline-desktop.exe,0")
  if ($laufend) { $p = @(Laeuft); $p | ForEach-Object Path | Write-Host; Pruefe 'Lageline läuft nach dem Update' ($p.Count -eq 1 -and $p[0].Path -eq "$neu\lifeline-desktop.exe") } else { Pruefe 'nichts Altes läuft' (@(Laeuft).Count -eq 0); Invoke-Item "$smp\Lageline.lnk"; Start-Sleep 20 }
  $n = Staende | Select-Object -Last 1
  Pruefe 'neue App hat geladen' (@(Staende).Count -ge 2)
  Pruefe "Anmeldung erhalten ($($script:v.sitzung))" ($n.sitzung -eq $script:v.sitzung)
  Pruefe "lokale Einstellung erhalten ($($script:v.ls))" ($n.ls -eq $script:v.ls -and $n.neu -eq 'false')
  Pruefe 'Server gespeichert' ((Get-Content "$env:APPDATA\$id\verbindung.json" -Raw) -match 'localhost:8443')
}

Write-Host "`n######## A: veröffentlichte Beta 3, Installer mit den Argumenten des Updaters, alte App läuft noch"
Anfang $beta3 '/S' $alt; Bild 'A-1-vorher'; Lauf $setup '/P /UPDATE /R /ARGS'; Start-Sleep 25; Nachher $alt $true
Pruefe 'alter Ordner weg' (-not (Test-Path $alt)); Bild 'A-2-nachher'
Start-Process 'lifeline://verbinden?server=https%3A%2F%2Flocalhost%3A8443'; Start-Sleep 5; Pruefe 'nach lifeline:// läuft genau ein Programm' (@(Laeuft).Count -eq 1)
Start-Process 'ms-settings:appsfeatures'; Start-Sleep 12; Bild 'A-3-apps'; Get-Process SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force

Write-Host "`n######## B: veröffentlichte Beta 3 in eigenem Ordner mit fremder Datei, still von Hand"
$eigen = 'C:\Probe Ordner\Lifeline'; Anfang $beta3 "/S /D=$eigen" $eigen; 'x' | Set-Content "$eigen\notiz.txt"; Lauf $setup '/S'; Start-Sleep 3; Nachher $eigen $false
Pruefe 'fremde Datei bleibt liegen' (Test-Path "$eigen\notiz.txt")

Write-Host "`n######## C: echter Updater (Testbau auf dem Code von Beta 3)"
Anfang $altbau '/S' $alt; Beende; New-Item srv/update-an | Out-Null; Invoke-Item "$smp\Lifeline Hub.lnk"
foreach ($i in 1..40) { Start-Sleep 2; if (Test-Path "$neu\uninstall.exe") { break } }; Start-Sleep 25
Get-Content srv/server.log | Select-String '"update"' | Write-Host; Nachher $alt $true; Pruefe 'alter Ordner weg' (-not (Test-Path $alt)); Bild 'C-2-nachher'

Write-Host "`n######## D: Deinstallieren"
Beende; Lauf "$neu\uninstall.exe" '/S'; Start-Sleep 5; Pruefe 'kein Eintrag mehr' (@(Eintraege).Count -eq 0); Pruefe 'Ordner weg' (-not (Test-Path $neu)); Links | Write-Host
Write-Host "`n######## E: neuer Ordner lässt sich nicht anlegen"
Anfang $beta3 '/S' $alt; Beende; 'x' | Set-Content $neu; Lauf $setup '/S'; Start-Sleep 3; $l = @(Links); $l | Write-Host
Pruefe 'altes Programm und Deinstaller bleiben' ((Test-Path "$alt\lifeline-desktop.exe") -and (Test-Path "$alt\uninstall.exe"))
Pruefe 'Verknüpfungen zeigen weiter auf das alte Programm' ($l.Count -eq 5 -and @($l | Where-Object { $_ -notlike "*-> $alt\lifeline-desktop.exe|*" }).Count -eq 0)
Pruefe 'alter Eintrag bleibt' (@(Eintraege | Where-Object DisplayName -eq 'Lifeline Hub').Count -eq 1)
Remove-Item $neu; Lauf $setup '/S'; Start-Sleep 3; Nachher $alt $false

Write-Host "`n######## F: Lifeline Hub schon deinstalliert, fremdes Programm im alten Ordner"
Anfang $beta3 "/S /D=$eigen" $eigen; Beende; Lauf "$eigen\uninstall.exe" '/S'; Start-Sleep 5
Write-Host "  Schlüssel noch da: $(Test-Path 'HKCU:\Software\rubeen\Lifeline Hub')"
New-Item -ItemType Directory -Force $eigen | Out-Null; 'fremd' | Set-Content "$eigen\uninstall.exe"; Lauf $setup '/S'; Start-Sleep 3
Pruefe 'fremdes uninstall.exe bleibt' (Test-Path "$eigen\uninstall.exe"); Pruefe 'alter Schlüssel weg' (-not (Test-Path 'HKCU:\Software\rubeen\Lifeline Hub'))
Pruefe 'genau ein Eintrag' (@(Eintraege).Count -eq 1); Remove-Item -Recurse -Force $eigen

Write-Host "`n######## G: derselbe Ordner unter anderem Pfad (subst)"
Anfang $beta3 "/S /D=$eigen" $eigen; Beende; subst P: 'C:\Probe Ordner'; Lauf $setup '/S /D=P:\Lifeline'; Start-Sleep 3
Get-ChildItem $eigen | Select-Object Name, Length | Out-String | Write-Host; Links | Write-Host; $e = @(Eintraege)
Pruefe 'neues Programm und Deinstaller da' ((Test-Path "$eigen\lifeline-desktop.exe") -and (Test-Path "$eigen\uninstall.exe") -and -not (Test-Path "$eigen\lifeline-desktop.exe.alt"))
Pruefe 'genau ein Eintrag, Lageline beta.4' ($e.Count -eq 1 -and $e[0].DisplayName -eq 'Lageline' -and $e[0].DisplayVersion -eq '1.0.0-beta.4')
Invoke-Item "$smp\Lageline.lnk"; Start-Sleep 20; Pruefe 'Lageline startet' (@(Laeuft).Count -eq 1); Beende; Lauf 'P:\Lifeline\uninstall.exe' '/S'; Start-Sleep 4; subst P: /D

Get-Content "$env:LOCALAPPDATA\$id\logs\*.log" -Tail 20 | Write-Host
Stop-Process $srv.Id
Write-Host "`nFehler: $script:fehler"; Stop-Transcript | Out-Null; if ($script:fehler) { exit 1 }
