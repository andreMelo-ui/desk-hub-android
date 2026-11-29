#Requires -Version 7.4
<#
Smoke de isolamento do agente Alpha SEM celular. Usa um adb de mentira, uma porta de teste e uma configuração temporária.
Não toca o servidor ADB real, o J7, o agente de bancada (8810) nem o PhoneBox oficial (8765, %APPDATA%\PhoneBox).
Verifica: rotas de instalação/atualização bloqueadas (403), rotas que o editor e a interface Alpha usam, ausência de
escritas no aparelho, listeners só no loopback, recusa da porta oficial e perfil oficial intacto.
  -AgentDir : pasta com PhoneBoxAgent.exe (candidato ou build novo)
  -OutDir   : pasta NOVA para o relatório (agent-smoke.json)
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AgentDir,
    [Parameter(Mandatory)][string]$OutDir,
    [string]$Label = 'agente',
    [ValidateRange(1024,65535)][int]$Port = 8815,
    [ValidateRange(5,120)][int]$ReadySeconds = 45,
    # Só para builds que já recusam --port 8765. Um agente sem a recusa SOBE na porta oficial (o candidato 1 subia):
    # por isso este teste não roda por padrão.
    [switch]$CheckOfficialPortRefusal
)
$ErrorActionPreference = 'Stop'
if ($Port -in 8765, 8810) { throw "A porta $Port pertence ao PhoneBox oficial (8765) ou ao agente de bancada (8810)." }
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "A porta $Port já está em uso." }
$exe = Join-Path $AgentDir 'PhoneBoxAgent.exe'
if (!(Test-Path -LiteralPath $exe)) { throw "PhoneBoxAgent.exe não encontrado em '$AgentDir'." }
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
$work = Join-Path $OutDir 'work'
New-Item -ItemType Directory -Path $work -Force | Out-Null

# --- adb de mentira: lista zero aparelhos e registra qualquer chamada ---------------------------------------------
$stub = Join-Path $work 'adb.cmd'
@'
@echo off
>> "%~dp0adb-calls.log" echo %*
if "%~1"=="devices" (echo List of devices attached& echo.& exit /b 0)
if "%~1"=="version" (echo Android Debug Bridge version 0.0.0-stub& exit /b 0)
exit /b 1
'@ | Set-Content -LiteralPath $stub -Encoding ascii

$cfg = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\lab-config.json') | ConvertFrom-Json
$cfg | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $stub
$cfg | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue 'deskhub-alpha-sem-aparelho'
$cfgPath = Join-Path $work 'config.json'
$cfg | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $cfgPath -Encoding utf8

# --- perfil oficial: instantâneo antes/depois ---------------------------------------------------------------------
function Get-Snap([string]$path) {
    if (!(Test-Path -LiteralPath $path)) { return 'ausente' }
    $items = @(Get-ChildItem -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue)
    $latest = ($items | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum
    $stamp = if ($latest) { $latest.ToString('o') } else { 'nenhum' }   # "$latest?." leria a variável 'latest?'
    "$($items.Count) itens; último=$stamp"
}
$official = [ordered]@{
    'APPDATA\PhoneBox'      = Join-Path $env:APPDATA 'PhoneBox'
    'LOCALAPPDATA\PhoneBox' = Join-Path $env:LOCALAPPDATA 'PhoneBox'
    'Startup\PhoneBox.lnk'  = Join-Path ([Environment]::GetFolderPath('Startup')) 'PhoneBox.lnk'
}
$before = [ordered]@{}; foreach ($k in $official.Keys) { $before[$k] = Get-Snap $official[$k] }
$labLog = Join-Path $env:LOCALAPPDATA 'DeskHubAlpha\agent.log'
$labLogStart = if (Test-Path -LiteralPath $labLog) { (Get-Item -LiteralPath $labLog).Length } else { 0 }

$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$name, [bool]$pass, $detail = '', [switch]$Info) {
    $checks.Add([pscustomobject]@{ name = $name; pass = $pass; info = [bool]$Info; detail = "$detail" })
}
function Invoke-Api([string]$method, [string]$path, [string]$body = $null) {
    $a = @{ Uri = "http://127.0.0.1:$Port$path"; Method = $method; SkipHttpErrorCheck = $true; TimeoutSec = 20 }
    if ($body) { $a.Body = $body; $a.ContentType = 'application/json' }
    try { $r = Invoke-WebRequest @a; [pscustomobject]@{ status = [int]$r.StatusCode; body = [string]$r.Content } }
    catch { [pscustomobject]@{ status = -1; body = $_.Exception.Message } }
}
function Get-Json($text) { try { $text | ConvertFrom-Json -Depth 32 } catch { $null } }

# --- 1. porta oficial recusada (o agente nem deve chegar a escutar) -----------------------------------------------
if ($CheckOfficialPortRefusal) {
    if (Get-NetTCPConnection -State Listen -LocalPort 8765 -ErrorAction SilentlyContinue) { throw 'A porta 8765 está em uso (PhoneBox oficial em execução?): teste não executado.' }
    $guard = Start-Process -FilePath $exe -ArgumentList @('--port', '8765', '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
    $exited = $guard.WaitForExit(8000)
    $listensOnOfficial = [bool](Get-NetTCPConnection -State Listen -LocalPort 8765 -ErrorAction SilentlyContinue)
    if (!$exited) { Stop-Process -Id $guard.Id -Force -ErrorAction SilentlyContinue }
    Add-Check 'porta-oficial-8765-recusada' ($exited -and $guard.ExitCode -ne 0 -and !$listensOnOfficial) "saiu=$exited codigo=$($guard.ExitCode) escutando8765=$listensOnOfficial"
}

# --- 2. agente real, sem celular -----------------------------------------------------------------------------------
$p = Start-Process -FilePath $exe -ArgumentList @('--port', $Port, '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
$ready = $false
for ($i = 0; $i -lt $ReadySeconds * 2 -and !$p.HasExited; $i++) {
    $r = Invoke-Api GET '/api/info'
    if ($r.status -eq 200) { $ready = $true; break }
    Start-Sleep -Milliseconds 500
}
Add-Check 'agente-iniciou' $ready "pid=$($p.Id) porta=$Port"
$report = [ordered]@{ label = $Label; agentDir = $AgentDir; exe = $exe; port = $Port; startedAt = (Get-Date).ToString('o') }
if ($ready) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $AgentDir 'PhoneBoxAgent.dll')).Hash.ToLower()
    $report.dllSha256 = $hash
    Start-Sleep -Seconds 4   # algumas rodadas do monitor de ADB com o adb de mentira

    # bloqueios de atualização / instalação
    $u = Invoke-Api GET '/api/update'; $uj = Get-Json $u.body
    Add-Check 'GET /api/update leitura sem rede' ($u.status -eq 200 -and $uj.auto -eq $false -and $uj.installed -eq $false) "status=$($u.status) auto=$($uj.auto) installed=$($uj.installed)"
    foreach ($route in '/api/phone/install', '/api/update/check', '/api/update/apply') {
        $b = Invoke-Api POST $route
        Add-Check "POST $route bloqueada" ($b.status -eq 403) "status=$($b.status)"
        Add-Check "POST $route explica o bloqueio" ($b.body -match 'Alpha') "corpo='$($b.body)'" -Info
    }

    # o que o editor Windows precisa
    $page = Invoke-Api GET '/'
    Add-Check 'editor: GET / (settings.html)' ($page.status -eq 200 -and $page.body.Length -gt 1000) "status=$($page.status) bytes=$($page.body.Length)"
    Add-Check 'editor: fallbacks seguros (updates.auto=false, phoneApprovals=false)' ($page.body -match 'cfg\.updates \?\?= \{ auto: false' -and $page.body -match 'cfg\.claude \?\?= \{ phoneApprovals: false') ''
    $s = Invoke-Api GET '/api/settings'; $sj = Get-Json $s.body
    Add-Check 'editor: GET /api/settings' ($s.status -eq 200 -and $null -ne $sj) "status=$($s.status)"
    if ($sj) {
        $cfgj = if ($sj.config) { $sj.config } else { $sj }
        Add-Check 'padrões lab no editor' ($cfgj.display.keepAwake -eq $false -and $cfgj.display.openOnConnect -eq $false -and $cfgj.updates.auto -eq $false -and $cfgj.lan.enabled -eq $false -and $cfgj.claude.phoneApprovals -eq $false) `
            "keepAwake=$($cfgj.display.keepAwake) openOnConnect=$($cfgj.display.openOnConnect) updates.auto=$($cfgj.updates.auto) lan=$($cfgj.lan.enabled) phoneApprovals=$($cfgj.claude.phoneApprovals) standby=$($cfgj.display.standby)"
        $put = Invoke-Api PUT '/api/settings' ($cfgj | ConvertTo-Json -Depth 32)
        Add-Check 'editor: PUT /api/settings (salvar sem alterar)' ($put.status -in 200, 204) "status=$($put.status) $($put.body.Substring(0, [Math]::Min(120, $put.body.Length)))"
        $again = Get-Json (Invoke-Api GET '/api/settings').body
        $cfg2 = if ($again.config) { $again.config } else { $again }
        Add-Check 'editor: salvar preserva os padrões lab' ($cfg2.display.keepAwake -eq $false -and $cfg2.updates.auto -eq $false -and $cfg2.lan.enabled -eq $false) "keepAwake=$($cfg2.display.keepAwake) auto=$($cfg2.updates.auto) lan=$($cfg2.lan.enabled)"
    }
    $info = Get-Json (Invoke-Api GET '/api/info').body
    Add-Check 'sem J7: /api/info connected=false' ($info.connected -eq $false) "connected=$($info.connected) via=$($info.via)"

    # rotas lidas pela interface Alpha (serve-preview.py usa a mesma lista)
    $codes = [ordered]@{}
    foreach ($route in '/state', '/config', '/media', '/push', '/steam/library', '/controls/state', '/controls/spotify/state', '/quotas', '/work', '/approvals', '/calendar', '/feeds') {
        $codes[$route] = (Invoke-Api GET "/api$route").status
    }
    Add-Check 'rotas da interface Alpha sem erro 5xx' (@($codes.Values | Where-Object { $_ -ge 500 -or $_ -lt 0 }).Count -eq 0) (($codes.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ' ')
    $report.alphaRoutes = $codes

    # proteção contra DNS rebinding (Host estranho)
    try {
        $tcp = [System.Net.Sockets.TcpClient]::new('127.0.0.1', $Port)
        $stream = $tcp.GetStream()
        $bytes = [Text.Encoding]::ASCII.GetBytes("GET /api/info HTTP/1.1`r`nHost: evil.example`r`nConnection: close`r`n`r`n")
        $stream.Write($bytes, 0, $bytes.Length)
        $reader = [IO.StreamReader]::new($stream)
        $statusLine = $reader.ReadLine()
        $tcp.Close()
        Add-Check 'Host estranho recusado (rebinding)' ($statusLine -match ' 403 ') "linha='$statusLine'"
    } catch { Add-Check 'Host estranho recusado (rebinding)' $false $_.Exception.Message }

    # sockets do processo
    $listeners = @(Get-NetTCPConnection -State Listen -OwningProcess $p.Id -ErrorAction SilentlyContinue)
    $report.listeners = @($listeners | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)" })
    Add-Check 'listeners só no loopback' (@($listeners | Where-Object { $_.LocalAddress -notin '127.0.0.1', '::1' }).Count -eq 0) ($report.listeners -join ', ')
    Add-Check 'escuta a porta de teste e não a oficial' (($listeners.LocalPort -contains $Port) -and ($listeners.LocalPort -notcontains 8765)) ''
    $remote = @(Get-NetTCPConnection -State Established -OwningProcess $p.Id -ErrorAction SilentlyContinue | Where-Object { $_.RemoteAddress -notin '127.0.0.1', '::1' })
    $report.outboundEstablished = @($remote | ForEach-Object { "$($_.RemoteAddress):$($_.RemotePort)" })
    Add-Check 'conexões externas do agente (informativo)' $true (($report.outboundEstablished -join ', ')) -Info
}
# parada LIMPA (POST /api/quit): o agente encerra sozinho e, com um J7, tiraria a própria regra de reverse
if (!$p.HasExited) {
    $q = Invoke-Api POST '/api/quit'
    $clean = $p.WaitForExit(20000)
    Add-Check 'parada limpa: POST /api/quit encerra o agente (código 0)' ($q.status -eq 200 -and $clean -and $p.ExitCode -eq 0) "status=$($q.status) saiu=$clean codigo=$(if ($clean) { $p.ExitCode } else { 'n/a' })"
    if (!$clean) { Stop-Process -Id $p.Id -Force; $null = $p.WaitForExit(10000) }
}

# --- 3. o que o adb de mentira viu e o que o perfil oficial viu ---------------------------------------------------
$callsLog = Join-Path $work 'adb-calls.log'
$calls = if (Test-Path -LiteralPath $callsLog) { @(Get-Content -LiteralPath $callsLog | Where-Object { $_.Trim() }) } else { @() }
$verbs = @($calls | ForEach-Object { ($_ -split '\s+')[0] } | Sort-Object -Unique)
$report.adbCalls = @($calls | Group-Object | ForEach-Object { "$($_.Count)x $($_.Name)" })
Add-Check 'sem J7: o agente só lista aparelhos no adb' (@($verbs | Where-Object { $_ -notin 'devices', 'version' }).Count -eq 0 -and $calls.Count -gt 0) "chamadas distintas: $($verbs -join ', ')"
$after = [ordered]@{}; foreach ($k in $official.Keys) { $after[$k] = Get-Snap $official[$k] }
foreach ($k in $official.Keys) { Add-Check "perfil oficial intacto: $k" ($before[$k] -eq $after[$k]) "antes='$($before[$k])' depois='$($after[$k])'" }
if (Test-Path -LiteralPath $labLog) {
    $fs = [IO.File]::Open($labLog, 'Open', 'Read', 'ReadWrite')
    try { $null = $fs.Seek($labLogStart, 'Begin'); $text = [IO.StreamReader]::new($fs).ReadToEnd() } finally { $fs.Dispose() }
    $report.newLogLines = @($text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 30)
    Add-Check 'log do agente: sem escrita de configuração global' ($text -notmatch 'stay_on_while_plugged_in|screen saver off|set-home-activity') '' -Info
}

$report.checks = $checks
$report.passed = @($checks | Where-Object { !$_.info -and $_.pass }).Count
$report.failed = @($checks | Where-Object { !$_.info -and !$_.pass }).Count
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $OutDir 'agent-smoke.json') -Encoding utf8
foreach ($c in $checks) { '{0} {1}{2}' -f ($(if ($c.info) { 'INFO' } elseif ($c.pass) { 'OK  ' } else { 'FAIL' })), $c.name, $(if ($c.detail) { " -- $($c.detail)" } else { '' }) }
"RESULTADO ($Label): passou=$($report.passed) falhou=$($report.failed)"
if ($report.failed -gt 0) { exit 1 }
