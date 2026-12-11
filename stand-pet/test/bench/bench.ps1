# Measures the real app on this machine: CPU (all of the app's processes, plus dwm.exe, which composites the
# transparent layer), GPU 3D-engine utilisation, working-set memory and rendered-frame pacing, per phase.
#   powershell -ExecutionPolicy Bypass -File test/bench/bench.ps1 -Steps test/bench/old.steps.json -Out <dir> -Phases "idle1:4:19,walk4:22:37"
# The steps file must end with a js step that prints {"ft":[frame timestamps ms]} (__pet.take()).
# old.steps.json is kept for the record: it drove the pre-overhaul engine (see README, Performance).
param([string]$Steps, [string]$Out, [string]$Phases, [int]$Total = 0)
$ErrorActionPreference = 'Stop'
$app = Split-Path (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Force $Out | Out-Null
$ph = $Phases.Split(',') | ForEach-Object { $p = $_.Split(':'); [pscustomobject]@{ name = $p[0]; a = [double]$p[1]; b = [double]$p[2] } }
if (-not $Total) { $Total = [int](($ph | Measure-Object b -Maximum).Maximum + 8) }
$snap = Join-Path $Out 'app'; New-Item -ItemType Directory -Force $snap | Out-Null
Remove-Item (Join-Path $snap 'ready.txt') -ErrorAction SilentlyContinue
$env:PET_SNAPSHOT = $snap; $env:PET_STEPS = '@' + $Steps
$env:PET_SETTINGS = Join-Path $Out 'settings.json'  # a throwaway settings file: your own is never touched
Remove-Item $env:PET_SETTINGS -ErrorAction SilentlyContinue
$exe = Join-Path $app 'node_modules\electron\dist\electron.exe'
$el = Start-Process -FilePath $exe -ArgumentList '.' -WorkingDirectory $app -PassThru -RedirectStandardOutput (Join-Path $Out 'app.log') -RedirectStandardError (Join-Path $Out 'app.err')
Remove-Item Env:PET_SNAPSHOT, Env:PET_STEPS, Env:PET_SETTINGS
$ready = Join-Path $snap 'ready.txt'
for ($k = 0; $k -lt 600 -and -not (Test-Path $ready); $k++) { Start-Sleep -Milliseconds 25 }
$T0 = [int64](Get-Content $ready)
function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
# every process of this run: electron.exe from our install (main, renderers, GPU) and its PowerShell helper
function AppProcs {
  $ids = @{}; $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, ExecutablePath
  $ids[$el.Id] = 1
  for ($pass = 0; $pass -lt 3; $pass++) { foreach ($p in $all) { if ($ids.ContainsKey([int]$p.ParentProcessId)) { $ids[[int]$p.ProcessId] = 1 } } }
  $ids.Keys
}
$dwm = (Get-Process dwm | Select-Object -First 1).Id
$samples = New-Object System.Collections.ArrayList
while ((Now) -lt $T0 + $Total * 1000 - 2500 -and -not $el.HasExited) {
  $pids = @(AppProcs)
  $cpu = 0.0; $ws = 0
  foreach ($i in $pids) { $p = Get-Process -Id $i -ErrorAction SilentlyContinue; if ($p) { $cpu += $p.TotalProcessorTime.TotalMilliseconds; $ws += $p.WorkingSet64 } }
  $dw = (Get-Process -Id $dwm).TotalProcessorTime.TotalMilliseconds
  $g = 0.0; $gd = 0.0
  try {
    $cs = (Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage' -ErrorAction Stop).CounterSamples
    foreach ($s in $cs) { if ($s.InstanceName -match '^pid_(\d+)_') { $id = [int]$Matches[1]; if ($pids -contains $id) { $g += $s.CookedValue } elseif ($id -eq $dwm) { $gd += $s.CookedValue } } }
  } catch {}
  [void]$samples.Add([pscustomobject]@{ t = ((Now) - $T0) / 1000.0; cpu = $cpu; dwm = $dw; gpu = $g; gpuDwm = $gd; mb = $ws / 1MB; n = $pids.Count })
}
$el.WaitForExit(30000) | Out-Null
$ft = $null
foreach ($line in Get-Content (Join-Path $Out 'app.log')) { if ($line -match '^\[js\] "(\{\\"ft\\".*)"$') { $ft = ($Matches[1] -replace '\\"', '"') | ConvertFrom-Json } }
$rows = foreach ($p in $ph) {
  $in = @($samples | Where-Object { $_.t -ge $p.a -and $_.t -le $p.b })
  if ($in.Count -lt 2) { continue }
  $f = $in[0]; $l = $in[-1]; $span = ($l.t - $f.t) * 1000
  $frames = if ($ft) { @($ft.ft | ForEach-Object { $_ - $T0 } | Where-Object { $_ -ge $p.a * 1000 -and $_ -le $p.b * 1000 }) } else { @() }
  $d = @(); for ($k = 1; $k -lt $frames.Count; $k++) { $d += $frames[$k] - $frames[$k - 1] }
  $sd = $d | Sort-Object
  $q = { param($x) if ($sd.Count) { [math]::Round($sd[[math]::Min($sd.Count - 1, [int]($sd.Count * $x))], 1) } else { $null } }
  $mean = if ($d.Count) { ($d | Measure-Object -Average).Average } else { 0 }
  $jit = if ($d.Count) { [math]::Round([math]::Sqrt((($d | ForEach-Object { ($_ - $mean) * ($_ - $mean) }) | Measure-Object -Average).Average), 2) } else { $null }
  [pscustomobject]@{
    phase = $p.name; 'app CPU %core' = [math]::Round(($l.cpu - $f.cpu) / $span * 100, 1); 'dwm CPU %core' = [math]::Round(($l.dwm - $f.dwm) / $span * 100, 1)
    'app GPU %' = [math]::Round(($in | Measure-Object gpu -Average).Average, 1); 'dwm GPU %' = [math]::Round(($in | Measure-Object gpuDwm -Average).Average, 1)
    'RAM MB' = [math]::Round(($in | Measure-Object mb -Average).Average); procs = $l.n
    fps = if ($mean) { [math]::Round(1000 / $mean, 1) } else { $null }; 'frame p50 ms' = (& $q 0.5); 'p95' = (& $q 0.95); 'p99' = (& $q 0.99); 'max' = (& $q 1.0); 'jitter sd ms' = $jit
  }
}
$rows | Format-Table -AutoSize | Out-String -Width 250
$rows | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Out 'bench.json')
