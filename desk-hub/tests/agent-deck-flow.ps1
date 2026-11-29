#Requires -Version 7.4
<#
Fluxo do editor Windows + Control Deck contra um agente ISOLADO (porta de teste, adb de mentira, configuração temporária):
criar, editar, reordenar, executar e remover atalhos pela API que o editor usa, e conferir que o que o editor salva é o que
o painel lê (/api/config) e o que fica em disco. O comando executado só escreve um arquivo na pasta de saída.
Não toca o J7, o agente de bancada (8810), o PhoneBox oficial (8765) nem o perfil oficial.
  -AgentDir : pasta com PhoneBoxAgent.exe     -OutDir : pasta NOVA para o relatório
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AgentDir,
    [Parameter(Mandatory)][string]$OutDir,
    [string]$Label = 'agente',
    [ValidateRange(1024,65535)][int]$Port = 8816
)
$ErrorActionPreference = 'Stop'
if ($Port -in 8765, 8810) { throw "A porta $Port pertence ao PhoneBox oficial (8765) ou ao agente de bancada (8810)." }
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "A porta $Port já está em uso." }
$exe = Join-Path $AgentDir 'PhoneBoxAgent.exe'
if (!(Test-Path -LiteralPath $exe)) { throw "PhoneBoxAgent.exe não encontrado em '$AgentDir'." }
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
$work = Join-Path $OutDir 'work'; New-Item -ItemType Directory -Path $work -Force | Out-Null
$proofDir = Join-Path $OutDir 'provas'; New-Item -ItemType Directory -Path $proofDir -Force | Out-Null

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

$officialDirs = @((Join-Path $env:APPDATA 'PhoneBox'), (Join-Path $env:LOCALAPPDATA 'PhoneBox'))
function Get-Snap([string]$p) { if (!(Test-Path -LiteralPath $p)) { return 'ausente' }; $i = @(Get-ChildItem -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue); $m = ($i | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum; "$($i.Count)|$(if ($m) { $m.ToString('o') })" }
$before = $officialDirs | ForEach-Object { Get-Snap $_ }

$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$name, [bool]$pass, $detail = '') { $checks.Add([pscustomobject]@{ name = $name; pass = $pass; detail = "$detail" }) }
$base = "http://127.0.0.1:$Port"
function Api([string]$method, [string]$path, $body = $null, [hashtable]$headers = @{}) {
    $a = @{ Uri = "$base$path"; Method = $method; SkipHttpErrorCheck = $true; TimeoutSec = 20; Headers = $headers }
    if ($null -ne $body) { $a.Body = $body; $a.ContentType = 'application/json' }
    try { $r = Invoke-WebRequest @a; [pscustomobject]@{ status = [int]$r.StatusCode; body = [string]$r.Content; headers = $r.Headers } }
    catch { [pscustomobject]@{ status = -1; body = $_.Exception.Message; headers = @{} } }
}
function Get-Settings { $r = Api GET '/api/settings'; [pscustomobject]@{ status = $r.status; cfg = ($r.body | ConvertFrom-Json -AsHashtable -DateKind String -Depth 64); version = ($r.headers['X-Config-Version'] | Select-Object -First 1) } }
function Save-Settings($cfg, $version) {
    $h = @{}; if ($version) { $h['X-Config-Version'] = "$version" }
    Api PUT '/api/settings' ($cfg | ConvertTo-Json -Depth 64 -Compress) $h
}
function Shortcut-Ids($cfg) { @($cfg.shortcuts | ForEach-Object { $_.id }) }
function Wait-File([string]$path, [int]$seconds = 8) { for ($i = 0; $i -lt $seconds * 5; $i++) { if (Test-Path -LiteralPath $path) { Start-Sleep -Milliseconds 200; return (Get-Content -Raw -LiteralPath $path).Trim() }; Start-Sleep -Milliseconds 200 }; $null }

$p = Start-Process -FilePath $exe -ArgumentList @('--port', $Port, '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
try {
    $ready = $false
    for ($i = 0; $i -lt 90 -and !$p.HasExited; $i++) { if ((Api GET '/api/info').status -eq 200) { $ready = $true; break }; Start-Sleep -Milliseconds 500 }
    Add-Check 'agente-iniciou' $ready "pid=$($p.Id) porta=$Port"
    if ($ready) {
        $g = Get-Settings
        $ids0 = Shortcut-Ids $g.cfg
        Add-Check 'editor: estado inicial lido (calculator, explorer)' ($g.status -eq 200 -and ($ids0 -join ',') -eq 'calculator,explorer') ($ids0 -join ',')

        # 1. criar (dois atalhos que só escrevem um arquivo na pasta de provas)
        $fa = Join-Path $proofDir 'deck-a.txt'; $fb = Join-Path $proofDir 'deck-b.txt'
        $g.cfg.shortcuts += @{ id = 'proof-a'; label = 'Prova A'; icon = 'deck'; color = '#6b7280'; cmd = 'cmd.exe'; args = "/c echo deskhub-A> `"$fa`"" }
        $g.cfg.shortcuts += @{ id = 'proof-b'; label = 'Prova B'; icon = 'deck'; color = '#6b7280'; cmd = 'cmd.exe'; args = "/c echo deskhub-B> `"$fb`"" }
        $put = Save-Settings $g.cfg $g.version
        Add-Check 'editor: salvar (criar 2 atalhos)' ($put.status -eq 200) "status=$($put.status) $($put.body)"
        $g = Get-Settings
        Add-Check 'editor: recarregar mostra os 4 na ordem' ((Shortcut-Ids $g.cfg) -join ',' -eq 'calculator,explorer,proof-a,proof-b') ((Shortcut-Ids $g.cfg) -join ',')

        # 2. editar o rótulo
        ($g.cfg.shortcuts | Where-Object { $_.id -eq 'proof-a' }).label = 'Prova A (editada)'
        $put = Save-Settings $g.cfg $g.version
        $g = Get-Settings
        Add-Check 'editor: editar rótulo persiste' (($g.cfg.shortcuts | Where-Object { $_.id -eq 'proof-a' }).label -eq 'Prova A (editada)') "status=$($put.status)"

        # 3. reordenar
        $order = 'proof-b', 'proof-a', 'explorer', 'calculator'
        $g.cfg.shortcuts = @($order | ForEach-Object { $id = $_; $g.cfg.shortcuts | Where-Object { $_.id -eq $id } })
        $put = Save-Settings $g.cfg $g.version
        $g = Get-Settings
        Add-Check 'editor: reordenar persiste' ((Shortcut-Ids $g.cfg) -join ',' -eq ($order -join ',')) ((Shortcut-Ids $g.cfg) -join ',')

        # 4. o painel lê o mesmo (o que a interface Alpha usa em /api/config)
        $panel = (Api GET '/api/config').body | ConvertFrom-Json -AsHashtable -DateKind String -Depth 64
        $panelCfg = if ($panel.config) { $panel.config } else { $panel }
        $panelOrder = @($panelCfg.shortcuts | ForEach-Object { $_.id })
        Add-Check 'painel: /api/config reflete a ordem e o rótulo do editor' (($panelOrder -join ',') -eq ($order -join ',') -and (($panelCfg.shortcuts | Where-Object { $_.id -eq 'proof-a' }).label -eq 'Prova A (editada)')) ($panelOrder -join ',')

        # 5. executar (só escreve um arquivo)
        $ra = Api POST '/api/run/proof-a'; $ca = Wait-File $fa
        $rb = Api POST '/api/run/proof-b'; $cb = Wait-File $fb
        Add-Check 'deck: executar atalho A cria o arquivo' ($ra.status -eq 200 -and $ca -eq 'deskhub-A') "status=$($ra.status) conteudo='$ca'"
        Add-Check 'deck: executar atalho B cria o arquivo' ($rb.status -eq 200 -and $cb -eq 'deskhub-B') "status=$($rb.status) conteudo='$cb'"
        $none = Api POST '/api/run/nao-existe'
        Add-Check 'deck: atalho inexistente é recusado' ($none.status -ge 400) "status=$($none.status)"

        # 6. remover
        $g.cfg.shortcuts = @($g.cfg.shortcuts | Where-Object { $_.id -ne 'proof-a' })
        $put = Save-Settings $g.cfg $g.version
        $g = Get-Settings
        Add-Check 'editor: remover persiste' ((Shortcut-Ids $g.cfg) -join ',' -eq 'proof-b,explorer,calculator') ((Shortcut-Ids $g.cfg) -join ',')
        Remove-Item -LiteralPath $fa -Force -ErrorAction SilentlyContinue
        $gone = Api POST '/api/run/proof-a'
        Add-Check 'deck: atalho removido não executa mais' ($gone.status -ge 400 -and !(Test-Path -LiteralPath $fa)) "status=$($gone.status)"

        # 7. disco
        $disk = Get-Content -Raw -LiteralPath $cfgPath | ConvertFrom-Json -AsHashtable -DateKind String -Depth 64
        Add-Check 'disco: config.json (temporário) tem a mesma lista' ((@($disk.shortcuts | ForEach-Object { $_.id }) -join ',') -eq 'proof-b,explorer,calculator') ((@($disk.shortcuts | ForEach-Object { $_.id }) -join ','))
        Add-Check 'padrões lab continuam após salvar' ($disk.display.keepAwake -eq $false -and $disk.updates.auto -eq $false -and $disk.lan.enabled -eq $false -and $disk.claude.phoneApprovals -eq $false) "keepAwake=$($disk.display.keepAwake) auto=$($disk.updates.auto) lan=$($disk.lan.enabled) approvals=$($disk.claude.phoneApprovals)"
        # versão antiga é recusada (edição concorrente não sobrescreve)
        $stale = Save-Settings $g.cfg '1'
        Add-Check 'editor: salvar com versão desatualizada é recusado' ($stale.status -in 409, 412, 400) "status=$($stale.status)"
    }
} finally {
    if (!$p.HasExited) {
        try { $null = Api POST '/api/quit' } catch { }
        if (!$p.WaitForExit(20000)) { Stop-Process -Id $p.Id -Force; $null = $p.WaitForExit(10000) }
    }
}
$calls = if (Test-Path "$work\adb-calls.log") { @(Get-Content "$work\adb-calls.log" | Where-Object { $_.Trim() } | ForEach-Object { ($_ -split '\s+')[0] } | Sort-Object -Unique) } else { @() }
Add-Check 'sem J7: o adb de mentira só recebeu devices' (@($calls | Where-Object { $_ -ne 'devices' }).Count -eq 0) ($calls -join ',')
$after = $officialDirs | ForEach-Object { Get-Snap $_ }
Add-Check 'perfil oficial intacto' (($before -join ';') -eq ($after -join ';')) "antes=$($before -join ' / ') depois=$($after -join ' / ')"
$report = [ordered]@{ label = $Label; agentDir = $AgentDir; port = $Port; dllSha256 = (Get-FileHash -Algorithm SHA256 (Join-Path $AgentDir 'PhoneBoxAgent.dll')).Hash.ToLower(); at = (Get-Date).ToString('o')
    passed = @($checks | Where-Object pass).Count; failed = @($checks | Where-Object { !$_.pass }).Count; checks = $checks }
$report | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $OutDir 'agent-deck-flow.json') -Encoding utf8
foreach ($c in $checks) { '{0} {1}{2}' -f $(if ($c.pass) { 'OK  ' } else { 'FAIL' }), $c.name, $(if ($c.detail) { " -- $($c.detail)" } else { '' }) }
"RESULTADO ($Label): passou=$($report.passed) falhou=$($report.failed)"
if ($report.failed -gt 0) { exit 1 }
