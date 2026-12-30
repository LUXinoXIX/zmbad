# Skúška prechodu na Windows: nainštaluje staršiu verziu, cez ňu novú tak, ako to robí aktualizácia v programe, a overí výsledok.
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:APPDATA 'Orbita Sprava'
$want = (Get-Content package.json -Raw | ConvertFrom-Json).version
function Installed { @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Orbita*' }) }
function Folder($e) { Split-Path (($e.UninstallString -split '"')[1]) }
function Links { @(@([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Get-ChildItem $_ -Recurse -Filter 'Orbita*.lnk' }) }
function Check($ok, $text) { if (-not $ok) { throw "CHYBA: $text" }; Write-Host "OK  $text" }
function Install($file, $list) { $p = Start-Process $file -ArgumentList $list -PassThru; if (-not $p.WaitForExit(240000)) { throw "Inštalátor $file neskončil." }; Check ($p.ExitCode -eq 0) "inštalátor skončil: $(Split-Path $file -Leaf)" }

Get-Process Orbita* -ErrorAction SilentlyContinue | Stop-Process -Force
foreach ($e in Installed) { Start-Process ($e.UninstallString -split '"')[1] '/S' -Wait }
Start-Sleep 5; Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue

Install $Old '/S'
$a = Installed; Check ($a.Count -eq 1) "stará verzia je nainštalovaná: $($a.DisplayVersion)"
$oldExe = Get-ChildItem (Folder $a[0]) -Filter 'Orbita*.exe' | Select-Object -First 1
New-Item $data -ItemType Directory -Force | Out-Null
$settings = '{"host":"mail.firma.sk","port":7071,"adminName":"spravca@firma.sk","pins":{"mail.firma.sk:7071":"AA:BB"},"language":"en"}'
$journal = '{"t":"start","id":"1","at":1,"admin":"spravca@firma.sk","server":"mail.firma.sk","title":"Kvóta","target":"meno@firma.sk","rows":[]}'
[IO.File]::WriteAllText("$data\nastavenia.json", $settings); [IO.File]::WriteAllText("$data\dennik.jsonl", $journal)

# Starý program beží a zatvorí sa krátko po spustení inštalátora, rovnako ako pri aktualizácii z programu.
$run = Start-Process $oldExe.FullName -PassThru; Start-Sleep 8
$p = Start-Process $New -ArgumentList '--updated', '/S', '--force-run' -PassThru
Start-Sleep -Milliseconds 300; Get-Process $oldExe.BaseName -ErrorAction SilentlyContinue | Stop-Process -Force
Check ($p.WaitForExit(240000)) 'inštalátor novej verzie skončil'
Check ($p.ExitCode -eq 0) 'inštalátor novej verzie nehlásil chybu'
Start-Sleep 12

$b = Installed; Check ($b.Count -eq 1) "v systéme je jeden program: $($b.DisplayName -join ', ')"
Check ($b[0].DisplayVersion -eq $want) "verzia je $want"
$dir = Folder $b[0]; $exes = @(Get-ChildItem $dir -Filter 'Orbita*.exe'); Check ($exes.Count -eq 1 -and $exes[0].Name -eq 'OrbitaAdmin.exe') "v priečinku je len nový program ($dir)"
if ($oldExe.Name -ne 'OrbitaAdmin.exe') { Check (-not (Test-Path $oldExe.FullName)) 'starý program je odstránený' }
$l = Links; Write-Host ($l.FullName -join "`n"); Check ($l.Count -ge 1 -and @($l.Name | Select-Object -Unique).Count -eq 1) 'odkazy majú len nový názov'
$n = @(Get-Process OrbitaAdmin -ErrorAction SilentlyContinue | Where-Object MainWindowTitle); Check ($n.Count -eq 1) "nová verzia sa sama spustila: $($n.MainWindowTitle)"
$s = Get-Content "$data\nastavenia.json" -Raw | ConvertFrom-Json; Check ($s.host -eq 'mail.firma.sk' -and $s.pins.'mail.firma.sk:7071' -eq 'AA:BB' -and $s.language -eq 'en') 'nastavenia ostali'
Check ((Get-Content "$data\dennik.jsonl" -Raw -Encoding utf8).Trim() -eq $journal) 'denník zmien ostal'
Get-Process OrbitaAdmin | Stop-Process -Force
Write-Host "Prechod z $(Split-Path $Old -Leaf) prešiel."
