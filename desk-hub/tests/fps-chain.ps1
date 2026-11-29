#Requires -Version 7.4
<#
Cadeia de FPS com VERDADE DE REFERÊNCIA: ETW -> coletor Games Tab (--force chrome) -> POST /api/push/game -> agente Alpha -> GET /api/push.
O apresentador é uma página requestAnimationFrame (fps-presenter.html) num Chrome de PERFIL TEMPORÁRIO (nunca o do usuário), que mede os
próprios intervalos de quadro em JS (mesma convenção de lows do coletor). Compara, para o PID certo, FPS, frametime e 1%/0,1% low.
Agente ISOLADO (porta de teste, adb de mentira). Nenhum aparelho, o PhoneBox oficial ou o agente de bancada é tocado.
  -AgentDir   : pasta com PhoneBoxAgent.exe         -CollectorExe : PhoneBoxGamesTab.exe (compilado do fonte limpo)
  -OutDir     : pasta NOVA para as evidências       -ProfileDir   : pasta do perfil TEMPORÁRIO do navegador (nova)
O coletor cria %LOCALAPPDATA%\PhoneBoxGamesTab (histórico/log próprios); o script copia o que gerou e o chamador remove a pasta.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AgentDir,
    [Parameter(Mandatory)][string]$CollectorExe,
    [Parameter(Mandatory)][string]$OutDir,
    [Parameter(Mandatory)][string]$ProfileDir,
    [string]$Browser = 'C:\Program Files\Google\Chrome\Application\chrome.exe',
    [ValidateRange(40,300)][int]$Seconds = 70,
    [ValidateRange(1024,65535)][int]$Port = 8818,
    [ValidateRange(1024,65535)][int]$CdpPort = 9333
)
$ErrorActionPreference = 'Stop'
if ($Port -in 8765, 8810) { throw "A porta $Port pertence ao PhoneBox oficial (8765) ou ao agente de bancada (8810)." }
foreach ($pt in $Port, $CdpPort) { if (Get-NetTCPConnection -State Listen -LocalPort $pt -ErrorAction SilentlyContinue) { throw "A porta $pt já está em uso." } }
$exe = Join-Path $AgentDir 'PhoneBoxAgent.exe'
foreach ($f in $exe, $CollectorExe, $Browser) { if (!(Test-Path -LiteralPath $f)) { throw "Não encontrado: '$f'." } }
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
if (Test-Path -LiteralPath $ProfileDir) { throw "O perfil temporário deve ser uma pasta NOVA: '$ProfileDir'." }
if ($ProfileDir -match '\\(Google\\Chrome|BraveSoftware|Microsoft\\Edge)\\User Data') { throw 'Recusado: este caminho é o perfil real de um navegador.' }
$work = Join-Path $OutDir 'work'; New-Item -ItemType Directory -Path $work -Force | Out-Null
$node = (Get-Command node).Source
$cdp = Join-Path $PSScriptRoot 'cdp-eval.mjs'

$stub = Join-Path $work 'adb.cmd'
@'
@echo off
>> "%~dp0adb-calls.log" echo %*
if "%~1"=="devices" (echo List of devices attached& echo.& exit /b 0)
exit /b 1
'@ | Set-Content -LiteralPath $stub -Encoding ascii
$cfg0 = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\lab-config.json') | ConvertFrom-Json
$cfg0 | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $stub
$cfg0 | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue 'deskhub-alpha-sem-aparelho'
$cfgPath = Join-Path $work 'config.json'
$cfg0 | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $cfgPath -Encoding utf8

$base = "http://127.0.0.1:$Port"
$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$name, [bool]$pass, $detail = '', [switch]$Info) { $checks.Add([pscustomobject]@{ name = $name; pass = $pass; info = [bool]$Info; detail = "$detail" }) }
function Invoke-Cdp([string]$expression) { try { $o = & $node $cdp $CdpPort 'fps-presenter' $expression 2>&1 | Out-String; $o.Trim() | ConvertFrom-Json } catch { $null } }
function Get-Ancestors([int]$procId) {
    $chain = @(); $cur = $procId
    for ($i = 0; $i -lt 4 -and $cur; $i++) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$cur" -ErrorAction SilentlyContinue; if (-not $p) { break }; $chain += $p; $cur = $p.ParentProcessId }
    $chain
}
$snaps = [System.Collections.Generic.List[object]]::new()
$agent = Start-Process -FilePath $exe -ArgumentList @('--port', $Port, '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
$chrome = $null; $collector = $null; $truth = $null; $pidProof = $null
try {
    $ready = $false
    for ($i = 0; $i -lt 90 -and !$agent.HasExited; $i++) { try { if ((Invoke-WebRequest "$base/api/info" -TimeoutSec 2 -SkipHttpErrorCheck).StatusCode -eq 200) { $ready = $true; break } } catch { }; Start-Sleep -Milliseconds 500 }
    Add-Check 'agente-iniciou' $ready "pid=$($agent.Id) porta=$Port"
    if ($ready) {
        $url = ([Uri](Join-Path $PSScriptRoot 'fps-presenter.html')).AbsoluteUri
        $chromeArgs = @("--user-data-dir=$ProfileDir", "--remote-debugging-port=$CdpPort", '--no-first-run', '--no-default-browser-check',
            '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
            '--window-size=900,520', '--window-position=40,40', '--new-window', $url)
        $chrome = Start-Process -FilePath $Browser -ArgumentList $chromeArgs -PassThru
        $s1 = $null
        for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 500; $s1 = Invoke-Cdp 'window.__stats ? window.__stats(5000) : null'; if ($s1 -and $s1.totalFrames -gt 30) { break } }
        Start-Sleep -Seconds 4
        $s2 = Invoke-Cdp 'window.__stats(5000)'
        Add-Check 'apresentador (Chrome de perfil temporário) animando' ($s2 -and $s2.totalFrames -gt 100 -and $s2.fps -gt 20) "totalFrames=$($s2.totalFrames) fps(5s)=$([Math]::Round([double]$s2.fps,1))"

        $consoleOut = Join-Path $OutDir 'collector-console.txt'
        $collector = Start-Process -FilePath $CollectorExe -ArgumentList @('--port', $Port, '--console', '--force', 'chrome') -PassThru -WindowStyle Hidden -RedirectStandardOutput $consoleOut -RedirectStandardError (Join-Path $OutDir 'collector-stderr.txt') -WorkingDirectory $work
        Start-Sleep -Seconds 4
        Add-Check 'coletor iniciou (sessão ETW própria)' (!$collector.HasExited) "pid=$($collector.Id)"
        # --test: FPS por PID no mesmo intervalo; o PID que apresenta deve descender do navegador de perfil temporário
        $testOut = Join-Path $OutDir 'coletor-test.txt'
        $tp = Start-Process -FilePath $CollectorExe -ArgumentList @('--test') -PassThru -WindowStyle Hidden -RedirectStandardOutput $testOut -WorkingDirectory $work
        $null = $tp.WaitForExit(30000)
        $rows = @(Get-Content $testOut | Where-Object { $_ -match '^\s*(\d+)\s+fps\s+pid\s+(\d+)\s+(\S+)\s+\((\w+)\)' } | ForEach-Object { $null = $_ -match '^\s*(\d+)\s+fps\s+pid\s+(\d+)\s+(\S+)\s+\((\w+)\)'; [pscustomobject]@{ fps = [int]$Matches[1]; pid = [int]$Matches[2]; name = $Matches[3]; source = $Matches[4] } })
        $top = $rows | Where-Object { $_.name -eq 'chrome' } | Sort-Object fps -Descending | Select-Object -First 1
        if ($top) {
            $chain = Get-Ancestors $top.pid
            $mine = @($chain | Where-Object { $_.CommandLine -like "*$ProfileDir*" }).Count -gt 0
            $pidProof = [ordered]@{ pid = $top.pid; fps = $top.fps; source = $top.source; descendsFromTemporaryProfile = $mine; chain = @($chain | ForEach-Object { "$($_.ProcessId):$($_.Name)" }) }
            Add-Check '--test: o PID que mais apresenta é do Chrome de perfil temporário (PID certo)' ($mine -and $top.fps -ge 20) "pid=$($top.pid) fps=$($top.fps) via $($top.source); cadeia=$($pidProof.chain -join ' <- ')"
        } else { Add-Check '--test: o PID que mais apresenta é do Chrome de perfil temporário (PID certo)' $false 'nenhuma linha chrome no --test' }

        $end = (Get-Date).AddSeconds($Seconds)
        while ((Get-Date) -lt $end -and !$collector.HasExited) {
            try { $raw = (Invoke-WebRequest "$base/api/push" -TimeoutSec 5 -SkipHttpErrorCheck).Content; $snaps.Add([ordered]@{ at = (Get-Date).ToString('o'); push = ($raw | ConvertFrom-Json -Depth 32 -AsHashtable) }) } catch { }
            Start-Sleep -Seconds 5
        }
        # verdade de referência no mesmo instante: última janela de 60 s medida pela página
        $truth = Invoke-Cdp 'window.__stats(60000)'
        try { $raw = (Invoke-WebRequest "$base/api/push" -TimeoutSec 5 -SkipHttpErrorCheck).Content; $snaps.Add([ordered]@{ at = (Get-Date).ToString('o'); push = ($raw | ConvertFrom-Json -Depth 32 -AsHashtable); final = $true }) } catch { }
    }
} finally {
    if ($collector -and !$collector.HasExited) { try { $collector.Kill() } catch { }; $null = $collector.WaitForExit(5000) }
    & logman stop "PhoneBoxGamesTab-$env:USERNAME" -ets 2>&1 | Out-Null   # a sessão do coletor morto: pára só a dele
    if ($chrome) {
        try { $null = & $node $cdp $CdpPort '--close' 2>&1 } catch { }
        Start-Sleep -Seconds 3
        # o que sobrar do navegador temporário (e só dele: pela linha de comando do perfil) é encerrado
        Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$ProfileDir*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    }
    if (!$agent.HasExited) {
        try { $null = Invoke-WebRequest "$base/api/quit" -Method Post -TimeoutSec 5 -SkipHttpErrorCheck } catch { }
        if (!$agent.WaitForExit(20000)) { Stop-Process -Id $agent.Id -Force; $null = $agent.WaitForExit(10000) }
    }
}
$snaps | ConvertTo-Json -Depth 14 | Set-Content (Join-Path $OutDir 'push-snapshots.json') -Encoding utf8
function Find-Game($push) { if ($push -and $push['items'] -and $push['items']['game']) { $g = $push['items']['game']; if ($g['data']) { $g['data'] } } }
$records = @($snaps | ForEach-Object { Find-Game $_.push } | Where-Object { $_ -and $_['on'] -eq $true })
Add-Check 'o agente recebeu registros "game" ativos do coletor' ($records.Count -gt 3) "snapshots=$($snaps.Count) ativos=$($records.Count)"
if ($records.Count -gt 3 -and $truth) {
    $fpsVals = @($records | ForEach-Object { [double]$_['fps'] } | Where-Object { $_ -gt 0 } | Sort-Object)
    $med = if ($fpsVals.Count) { $fpsVals[[int][Math]::Floor($fpsVals.Count / 2)] } else { 0 }
    $last = $records[-1]
    $tol = { param($a, $b, $rel, $abs) [Math]::Abs($a - $b) -le [Math]::Max($abs, $rel * [Math]::Abs($b)) }
    Add-Check 'FPS do coletor (mediana dos pushes) ≈ FPS medido pela página' (& $tol $med $truth.fps 0.05 2) "coletor=$med página=$([Math]::Round([double]$truth.fps, 1))"
    Add-Check 'frametime médio do último segundo ≈ da página' (& $tol ([double]$last['ft']) $truth.ftMean 0.10 1) "coletor=$($last['ft']) ms página=$([Math]::Round([double]$truth.ftMean, 2)) ms"
    Add-Check '1% low do coletor ≈ 1% low da página (mesma convenção, janela de 60 s)' (& $tol ([double]$last['low1']) $truth.low1 0.10 3) "coletor=$($last['low1']) página=$([Math]::Round([double]$truth.low1, 1))"
    Add-Check '0,1% low do coletor ≈ 0,1% low da página (janela de 60 s)' (& $tol ([double]$last['low01']) $truth.low01 0.20 5) "coletor=$($last['low01']) página=$([Math]::Round([double]$truth.low01, 1))"
    # As médias de sessão (avg/min/max/sLow1) do coletor só acumulam com a JANELA do processo em primeiro plano (Program.cs:486), e o
    # processo que apresenta no Chrome é o GPU process, não o dono da janela: 0 = "indisponível" por convenção do coletor.
    Add-Check 'avg/min/max/sLow1 = 0 (convenção "indisponível": processo não está em primeiro plano)' ([double]$last['avg'] -eq 0) "avg=$($last['avg']) min=$($last['min']) max=$($last['max']) sLow1=$($last['sLow1'])" -Info
    # último trecho: o JSON REAL do agente passando pelo helper da interface (data.js): zeros do coletor viram "indisponível"
    $dataJs = ([Uri]((Resolve-Path (Join-Path $PSScriptRoot '..\..\android\app\src\main\assets\www\alpha\data.js')).Path)).AbsoluteUri
    $uiScript = "import {gameStats} from '$dataJs'; const chunks=[]; for await (const c of process.stdin) chunks.push(c); const r=JSON.parse(Buffer.concat(chunks).toString()); const s=gameStats(r,undefined,r.t+1000); console.log(JSON.stringify(s?{fps:s.fps,ft:s.ft,avg:s.avg,min:s.min,max:s.max,low1:s.low1,low01:s.low01,sLow1:s.sLow1,hist:s.hist.length}:null));"
    $ui = ($records[-1] | ConvertTo-Json -Depth 8 -Compress) | & $node --input-type=module -e $uiScript 2>&1 | ConvertFrom-Json
    Add-Check 'interface (gameStats) aceita o registro real: FPS/frametime/lows presentes e médias ausentes viram "—"' ($ui -and $ui.fps -gt 0 -and $ui.ft -gt 0 -and $ui.low1 -gt 0 -and $null -eq $ui.avg -and $null -eq $ui.min -and $null -eq $ui.max -and $null -eq $ui.sLow1) "ui=$($ui | ConvertTo-Json -Compress)"
    $summary = [ordered]@{ groundTruthPage = $truth; collectorLast = [ordered]@{ fps = $last['fps']; ft = $last['ft']; avg = $last['avg']; low1 = $last['low1']; low01 = $last['low01']; sLow1 = $last['sLow1']; min = $last['min']; max = $last['max']; sec = $last['sec']; game = $last['g']; histTail = @($last['hist'] | Select-Object -Last 8) }
        medianFpsOfPushes = $med; pushSamples = $fpsVals.Count; pidProof = $pidProof }
    $summary | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $OutDir 'fps-chain-summary.json') -Encoding utf8
}
$dataDir = Join-Path $env:LOCALAPPDATA 'PhoneBoxGamesTab'
foreach ($n in 'collector.log', 'history.json', 'current-session.json') { $p = Join-Path $dataDir $n; if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p (Join-Path $OutDir "coletor-$n") -Force } }
$left = @(& logman query -ets 2>&1 | Select-String 'PhoneBoxGamesTab').Count
Add-Check 'nenhuma sessão ETW do coletor ficou' ($left -eq 0) "restantes=$left"
Add-Check 'nenhum processo do navegador temporário ficou' (@(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$ProfileDir*" }).Count -eq 0) ''
$out = [ordered]@{ at = (Get-Date).ToString('o'); agentDll = (Get-FileHash -Algorithm SHA256 (Join-Path $AgentDir 'PhoneBoxAgent.dll')).Hash.ToLower(); collectorSha256 = (Get-FileHash -Algorithm SHA256 $CollectorExe).Hash.ToLower()
    passed = @($checks | Where-Object { !$_.info -and $_.pass }).Count; failed = @($checks | Where-Object { !$_.info -and !$_.pass }).Count; checks = $checks }
$out | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $OutDir 'fps-chain.json') -Encoding utf8
foreach ($c in $checks) { '{0} {1}{2}' -f $(if ($c.info) { 'INFO' } elseif ($c.pass) { 'OK  ' } else { 'FAIL' }), $c.name, $(if ($c.detail) { " -- $($c.detail)" } else { '' }) }
"RESULTADO: passou=$($out.passed) falhou=$($out.failed)"
if ($out.failed -gt 0) { exit 1 }
