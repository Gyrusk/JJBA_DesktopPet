# End-to-end checks on the real app, on this Windows machine. Uses a throwaway settings file: your own
# settings, wallpaper and start-up entries are never touched.
#   npm run test:app            (about 5 minutes)
# 1. every character, every action, spars, combat modes, a 3-hour accelerated soak, spawn/remove churn
# 2. settings survive a restart (roster, per-character options, positions)
# 3. killing the app leaves nothing running (window watcher included)
param([string]$Out = (Join-Path $env:TEMP 'standpet-test'))
$ErrorActionPreference = 'Stop'
$app = Split-Path (Split-Path $PSScriptRoot)
$exe = Join-Path $app 'node_modules\electron\dist\electron.exe'
New-Item -ItemType Directory -Force $Out | Out-Null
$settings = Join-Path $Out 'settings.json'
if (Test-Path $settings) { Remove-Item $settings }
$fail = 0
function Launch($name, $steps, [int]$timeout = 900) {
  $env:PET_SNAPSHOT = Join-Path $Out $name; $env:PET_STEPS = $steps; $env:PET_SETTINGS = $settings; $env:PET_NO_WATCH = $null
  $p = Start-Process -FilePath $exe -ArgumentList '.' -WorkingDirectory $app -PassThru -NoNewWindow -RedirectStandardOutput (Join-Path $Out "$name.log") -RedirectStandardError (Join-Path $Out "$name.err")
  Remove-Item Env:PET_SNAPSHOT, Env:PET_STEPS, Env:PET_SETTINGS
  return $p
}
function JsLines($name) { Get-Content (Join-Path $Out "$name.log") | Where-Object { $_ -match '^\[js\] ' } | ForEach-Object { $s = $_.Substring(5) | ConvertFrom-Json; if ($s -is [string] -and $s.StartsWith('{')) { $s | ConvertFrom-Json } else { $s } } }

# ---------------------------------------------------------------- 1. the whole roster
Write-Host '1/3 roster, spars, soak, churn...'
$p = Launch 'roster' '[[2500,"jsq","@test/app/roster.js"],[1200000,"quit"]]'
$p.WaitForExit(1300000) | Out-Null
$r = JsLines 'roster' | Select-Object -Last 1
if (-not $r) { Write-Host 'no report'; Get-Content (Join-Path $Out 'roster.log') -Tail 20; exit 1 }
$r | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 (Join-Path $Out 'roster.json')
"  characters: " + ($r.batches | Measure-Object n -Sum).Sum + " loaded, " + ($r.batches | Measure-Object drawn -Sum).Sum + " drawn, in " + $r.rosterSeconds + " s"
"  actions:    " + (($r.counts.PSObject.Properties | ForEach-Object { "$($_.Name) $($_.Value)" }) -join ', ')
"  spars:      " + (($r.spars | ForEach-Object { "$($_.pair) $($_.seconds)s ended=$($_.ended)" }) -join '; ')
"  grab ends a spar: $($r.grabEndsSpar)   autonomous spars per 30 min (Jotaro + DIO side by side): peaceful $($r.autonomousSpars.peaceful), ambient $($r.autonomousSpars.ambient), active $($r.autonomousSpars.active)"
"  soak:       $($r.soak.simulatedHours) h simulated in $($r.soak.realSeconds) s, heap MB $($r.soak.heapMB -join ' -> ')"
"  churn:      $($r.churn.rounds) rounds, heap MB $($r.churn.heapMB -join ' -> '), actors left $($r.churn.actorsLeft), canvases left $($r.churn.canvasesAfter)"
"  problems:   " + @($r.problems).Count; foreach ($x in $r.problems) { "    - $x" }
"  JS errors:  " + @($r.errors).Count; foreach ($x in $r.errors) { "    - $x" }
if (@($r.problems).Count -or @($r.errors).Count -or $r.autonomousSpars.peaceful -or -not $r.autonomousSpars.active -or -not $r.grabEndsSpar) { $fail++ }

# ---------------------------------------------------------------- 2. settings survive a restart
Write-Host '2/3 settings round trip...'
$set = '[[1500,"update",{"roster":[{"id":"made_in_mugen/jotaro","mode":"stay","scale":3},{"id":"made_in_mugen/josuke","muted":true},{"id":"made_in_mugen/kira","mode":"passive"}],"combat":"peaceful","activity":"calm","favourites":["made_in_mugen/kira"],"schedule":{"enabled":true,"sleep":"22:00","wake":"07:30"}}],' +
  '[5000,"js","(()=>{const a=__pet.actors; a[0].teleport(700,a[0].y); a[0].surf={id:a[0].surf.id,x1:0}; const pos={}; for(const x of a) pos[x.uid]={x:Math.round(x.x),y:Math.round(x.y)}; window.pet.positions(pos); return JSON.stringify(pos)})()"],[6500,"quit"]]'
$p = Launch 'save' $set; $p.WaitForExit(30000) | Out-Null
$saved = JsLines 'save' | Select-Object -Last 1
$p = Launch 'restore' '[[4000,"js","JSON.stringify({s:__pet.world.settings, a:__pet.actors.map(x=>({uid:x.uid,id:x.entry.id,x:Math.round(x.x),sc:x.sc,mode:x.cfg.mode,muted:x.cfg.muted}))})"],[4500,"quit"]]'
$p.WaitForExit(30000) | Out-Null
$back = JsLines 'restore' | Select-Object -Last 1
$ok = $back.a.Count -eq 3 -and $back.s.combat -eq 'peaceful' -and $back.s.activity -eq 'calm' -and $back.s.schedule.sleep -eq '22:00' -and ($back.a | Where-Object { $_.id -eq 'made_in_mugen/jotaro' }).sc -eq 3 -and ($back.a | Where-Object { $_.id -eq 'made_in_mugen/josuke' }).muted -and ($back.a | Where-Object { $_.id -eq 'made_in_mugen/kira' }).mode -eq 'passive'
$j = $back.a | Where-Object { $_.id -eq 'made_in_mugen/jotaro' }
$posOk = [math]::Abs($j.x - $saved.($j.uid).x) -le 3
"  restored roster/options: $ok   position restored: $posOk (saved x=$($saved.($j.uid).x), back x=$($j.x))"
if (-not ($ok -and $posOk)) { $fail++ }

# ---------------------------------------------------------------- 3. killing the app leaves nothing behind
Write-Host '3/3 process termination...'
$p = Launch 'kill' '[[600000,"quit"]]'
Start-Sleep -Seconds 6
$kids = @(Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq $p.Id })
$watch = $kids | Where-Object { $_.Name -like 'winwatch*' -or $_.Name -eq 'powershell.exe' }
"  running: main + $($kids.Count) children ($((($kids | ForEach-Object Name) | Sort-Object -Unique) -join ', '))"
Stop-Process -Id $p.Id -Force
Start-Sleep -Seconds 4
$left = @($kids | Where-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue })
"  after killing the main process: $($left.Count) left running" + $(if ($left) { ' (' + (($left | ForEach-Object Name) -join ', ') + ')' } else { '' })
if ($left.Count) { $fail++; foreach ($x in $left) { Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue } }
if (-not $watch) { "  (window watcher was not running: compile failed?)"; $fail++ }

if ($fail) { Write-Host "FAILED ($fail)"; exit 1 } else { Write-Host 'ALL PASSED' }
