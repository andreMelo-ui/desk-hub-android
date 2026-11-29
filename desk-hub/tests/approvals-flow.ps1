#Requires -Version 7.4
<#
Fluxo de aprovações do agente Alpha SEM celular físico.
O "celular" é emulado do lado dele: qualquer pedido com o cabeçalho X-PhoneBox-App marca o celular como presente por 5 s
(RequestGate) e as decisões vão por GET /api/approvals + POST /api/approvals/{id}?decision=... — as mesmas rotas do app.
Não instala hooks globais: nunca chama /api/claude/hook nem /api/codex/hook e não toca ~/.claude/settings.json nem
~/.codex/hooks.json (o teste confere os hashes antes e depois). Não toca o servidor ADB, o J7, o agente de bancada (8810)
nem o PhoneBox oficial (8765, %APPDATA%\PhoneBox).

Parte A (sempre): payloads no formato PermissionRequest do Claude Code e do Codex contra o agente: permitir, negar, expirar,
  celular ausente, pergunta (AskUserQuestion), decisão que o cartão não aceita, corpo inválido, "Perguntar no celular" desligado.
Parte B (com -ClaudeExe): o Claude Code REAL (CLI, modo -p) com um hook PermissionRequest só desta execução
  (--settings de um arquivo temporário + --setting-sources project), uma operação inofensiva (gravar um arquivo de texto numa
  pasta temporária) permitida e depois negada pelo "celular" emulado.

  -AgentDir  : pasta com PhoneBoxAgent.exe
  -OutDir    : pasta NOVA para o relatório (approvals-flow.json)
  -ClaudeExe : (opcional) claude.exe para a parte B
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$AgentDir,
    [Parameter(Mandatory)][string]$OutDir,
    [string]$ClaudeExe,
    [string]$Label = 'agente',
    [ValidateRange(1024,65535)][int]$Port = 8823,
    [ValidateRange(10,60)][int]$TimeoutSec = 10,   # o agente limita o tempo de resposta a no mínimo 10 s
    [ValidateRange(5,120)][int]$ReadySeconds = 45
)
$ErrorActionPreference = 'Stop'
if ($Port -in 8765, 8810) { throw "A porta $Port pertence ao PhoneBox oficial (8765) ou ao agente de bancada (8810)." }
if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "A porta $Port já está em uso." }
$exe = Join-Path $AgentDir 'PhoneBoxAgent.exe'
if (!(Test-Path -LiteralPath $exe)) { throw "PhoneBoxAgent.exe não encontrado em '$AgentDir'." }
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
if ($ClaudeExe -and !(Test-Path -LiteralPath $ClaudeExe)) { throw "claude.exe não encontrado em '$ClaudeExe'." }
$work = Join-Path $OutDir 'work'
New-Item -ItemType Directory -Path $work -Force | Out-Null

# --- adb de mentira (o teste nunca fala com o servidor ADB real) -----------------------------------------------------
$stub = Join-Path $work 'adb.cmd'
@'
@echo off
>> "%~dp0adb-calls.log" echo %*
if "%~1"=="devices" (echo List of devices attached& echo.& exit /b 0)
if "%~1"=="version" (echo Android Debug Bridge version 0.0.0-stub& exit /b 0)
exit /b 1
'@ | Set-Content -LiteralPath $stub -Encoding ascii

$cfg = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\lab-config.json') | ConvertFrom-Json -Depth 32
$cfg | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $stub
$cfg | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue 'deskhub-alpha-sem-aparelho'
$cfg.claude | Add-Member -Force -NotePropertyName phoneApprovals -NotePropertyValue $true
$cfg.claude | Add-Member -Force -NotePropertyName timeoutSec -NotePropertyValue $TimeoutSec
$cfg.claude | Add-Member -Force -NotePropertyName onlyWhenAway -NotePropertyValue $false
$cfgPath = Join-Path $work 'config.json'
$cfg | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $cfgPath -Encoding utf8

# --- arquivos que NÃO podem mudar --------------------------------------------------------------------------------------
function Get-Snap([string]$path) {
    if (!(Test-Path -LiteralPath $path)) { return 'ausente' }
    if ((Get-Item -LiteralPath $path -Force) -is [IO.DirectoryInfo]) {
        $items = @(Get-ChildItem -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue)
        $latest = ($items | Measure-Object -Property LastWriteTimeUtc -Maximum).Maximum
        $stamp = if ($latest) { $latest.ToString('o') } else { 'nenhum' }
        return "$($items.Count) itens; último=$stamp"
    }
    (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLower()
}
$guard = [ordered]@{
    'APPDATA\PhoneBox'          = Join-Path $env:APPDATA 'PhoneBox'
    'LOCALAPPDATA\PhoneBox'     = Join-Path $env:LOCALAPPDATA 'PhoneBox'
    '~/.claude/settings.json'   = Join-Path $HOME '.claude\settings.json'
    '~/.claude/settings.local.json' = Join-Path $HOME '.claude\settings.local.json'
    '~/.codex/hooks.json'       = Join-Path $HOME '.codex\hooks.json'
}
$before = [ordered]@{}; foreach ($k in $guard.Keys) { $before[$k] = Get-Snap $guard[$k] }
$labLog = Join-Path $env:LOCALAPPDATA 'DeskHubAlpha\agent.log'
$labLogStart = if (Test-Path -LiteralPath $labLog) { (Get-Item -LiteralPath $labLog).Length } else { 0 }

$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$name, [bool]$pass, $detail = '', [switch]$Info) {
    $checks.Add([pscustomobject]@{ name = $name; pass = $pass; info = [bool]$Info; detail = "$detail" })
}
$base = "http://127.0.0.1:$Port"
$http = [System.Net.Http.HttpClient]::new(); $http.Timeout = [TimeSpan]::FromSeconds(90)               # chamadas do hook (ficam esperando)
$phone = [System.Net.Http.HttpClient]::new(); $phone.Timeout = [TimeSpan]::FromSeconds(8)               # o "celular"
$phone.DefaultRequestHeaders.Add('X-PhoneBox-App', '0.9.30-lab-teste')

function Get-Pending { $r = $phone.GetAsync("$base/api/approvals").GetAwaiter().GetResult(); @((($r.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json).items) }
function Wait-Approval([int]$seconds = 6) {
    $until = (Get-Date).AddSeconds($seconds)
    do { $items = @(Get-Pending); if ($items.Count -gt 0) { return $items } ; Start-Sleep -Milliseconds 250 } while ((Get-Date) -lt $until)
    @()
}
function Send-Decision([string]$id, [string]$decision, [string]$value = $null) {
    $uri = "$base/api/approvals/${id}?decision=$([uri]::EscapeDataString($decision))"
    if ($value) { $uri += "&value=$([uri]::EscapeDataString($value))" }
    [int]$phone.PostAsync($uri, $null).GetAwaiter().GetResult().StatusCode
}
function Send-Hook([string]$route, [string]$body) {
    $http.PostAsync("$base$route", [System.Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json'))
}
function Read-Hook($task, [int]$seconds) {
    if (!$task.Wait($seconds * 1000)) { return [pscustomobject]@{ done = $false; status = 0; body = ''; json = $null } }
    $text = $task.Result.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $json = if ($text.Trim()) { try { $text | ConvertFrom-Json -Depth 16 } catch { $null } } else { $null }
    [pscustomobject]@{ done = $true; status = [int]$task.Result.StatusCode; body = $text; json = $json }
}
function New-Payload([string]$tool, $toolInput, [string]$cwd, [string]$session = 'sessao-teste-1') {
    @{ session_id = $session; transcript_path = ''; cwd = $cwd; hook_event_name = 'PermissionRequest'; tool_name = $tool; tool_input = $toolInput } | ConvertTo-Json -Depth 8 -Compress
}
$claudeRoute = '/api/hooks/claude/permission'
$codexRoute = '/api/hooks/codex/permission'
$cwdSample = Join-Path $env:TEMP 'projeto-aprovacoes-teste'

# --- agente -----------------------------------------------------------------------------------------------------------
$p = Start-Process -FilePath $exe -ArgumentList @('--port', $Port, '--config', $cfgPath) -PassThru -WindowStyle Hidden -WorkingDirectory $work
$ready = $false
for ($i = 0; $i -lt $ReadySeconds * 2 -and !$p.HasExited; $i++) {
    try { if ([int]$http.GetAsync("$base/api/info").GetAwaiter().GetResult().StatusCode -eq 200) { $ready = $true; break } } catch { }
    Start-Sleep -Milliseconds 500
}
Add-Check 'agente-iniciou' $ready "pid=$($p.Id) porta=$Port"
$report = [ordered]@{ label = $Label; agentDir = $AgentDir; port = $Port; timeoutSec = $TimeoutSec; startedAt = (Get-Date).ToString('o') }
if ($ready) {
    $report.dllSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $AgentDir 'PhoneBoxAgent.dll')).Hash.ToLower()
    try {
        # ===== A1. permitir =====
        $null = Get-Pending
        $cmd = 'echo olá > "C:\Temp\x.txt"'
        $t = Send-Hook $claudeRoute (New-Payload 'Bash' @{ command = $cmd; description = 'Grava um arquivo' } $cwdSample)
        $a = @(Wait-Approval)
        Add-Check 'A1 Claude: o pedido aparece para o celular' ($a.Count -eq 1) "itens=$($a.Count)"
        if ($a.Count -eq 1) {
            $x = $a[0]
            Add-Check 'A1 Claude: campos do cartão' ($x.source -eq 'Claude Code' -and $x.tool -eq 'Run a command' -and $x.detail -eq $cmd -and $x.project -eq 'projeto-aprovacoes-teste' -and $x.kind -eq 'permission' -and $x.session -eq 'sessao-teste-1') `
                "source=$($x.source) tool=$($x.tool) project=$($x.project) kind=$($x.kind) detail='$($x.detail)'"
            $win = [int64]$x.expiresAt - [int64]$x.createdAt
            Add-Check 'A1 Claude: janela de resposta = tempo configurado' ($win -ge ($TimeoutSec * 1000 - 500) -and $win -le ($TimeoutSec * 1000 + 500)) "janela=${win} ms (configurado=$($TimeoutSec * 1000) ms)"
            Add-Check 'A1 Claude: o cartão traz permitir/negar (sem "sempre")' ($x.always -eq $false -and $x.alwaysPattern -eq $null) "always=$($x.always)"
            $code = Send-Decision $x.id 'allow'
            $h = Read-Hook $t 8
            Add-Check 'A1 Claude: permitir devolve behavior=allow ao hook' ($code -eq 200 -and $h.done -and $h.status -eq 200 -and $h.json.hookSpecificOutput.hookEventName -eq 'PermissionRequest' -and $h.json.hookSpecificOutput.decision.behavior -eq 'allow') `
                "decisao=$code hook=$($h.body)"
        }
        Add-Check 'A1 Claude: a fila fica vazia depois da decisão' (@(Get-Pending).Count -eq 0) ''

        # ===== A2. negar =====
        $null = Get-Pending
        $t = Send-Hook $claudeRoute (New-Payload 'Write' @{ file_path = 'C:\Temp\y.txt'; content = "linha 1`nlinha 2" } $cwdSample)
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) {
            Add-Check 'A2 Claude: Write mostra caminho e começo do conteúdo' ($a[0].tool -eq 'Write a file' -and $a[0].detail -like 'C:\Temp\y.txt*linha 1*') "tool=$($a[0].tool)"
            $code = Send-Decision $a[0].id 'deny'
            $h = Read-Hook $t 8
            Add-Check 'A2 Claude: negar devolve behavior=deny com a mensagem do painel' ($code -eq 200 -and $h.done -and $h.json.hookSpecificOutput.decision.behavior -eq 'deny' -and $h.json.hookSpecificOutput.decision.message -eq 'Denied from the PhoneBox panel.') "decisao=$code hook=$($h.body)"
        } else { Add-Check 'A2 Claude: o pedido aparece para o celular' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }

        # ===== A3. expirar (ninguém responde) =====
        $null = Get-Pending
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $t = Send-Hook $claudeRoute (New-Payload 'Bash' @{ command = 'sleep 99' } $cwdSample)
        $a = @(Wait-Approval)
        $expiredId = if ($a.Count -eq 1) { $a[0].id } else { $null }
        $h = Read-Hook $t ($TimeoutSec + 8)
        $sw.Stop()
        Add-Check 'A3 expirar: sem resposta o hook volta vazio (o Claude Code pergunta no terminal)' ($a.Count -eq 1 -and $h.done -and $h.status -eq 200 -and $h.body.Trim() -eq '') "aguardou=$([math]::Round($sw.Elapsed.TotalSeconds,1)) s corpo='$($h.body)'"
        Add-Check 'A3 expirar: respondeu perto do tempo configurado, nem antes nem muito depois' ($sw.Elapsed.TotalSeconds -ge ($TimeoutSec - 1) -and $sw.Elapsed.TotalSeconds -le ($TimeoutSec + 4)) "aguardou=$([math]::Round($sw.Elapsed.TotalSeconds,1)) s"
        Add-Check 'A3 expirar: a fila fica vazia' (@(Get-Pending).Count -eq 0) ''
        if ($expiredId) { Add-Check 'A3 expirar: decisão tardia é recusada (404)' ((Send-Decision $expiredId 'allow') -eq 404) '' }

        # ===== A4. celular ausente =====
        Start-Sleep -Seconds 6   # a presença dura 5 s; nenhum pedido com o cabeçalho nesse intervalo
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $t = Send-Hook $claudeRoute (New-Payload 'Bash' @{ command = 'ls' } $cwdSample)
        $h = Read-Hook $t 6
        $sw.Stop()
        Add-Check 'A4 celular ausente: o hook volta vazio na hora, sem esperar' ($h.done -and $h.body.Trim() -eq '' -and $sw.Elapsed.TotalSeconds -lt 3) "demorou=$([math]::Round($sw.Elapsed.TotalSeconds,2)) s"
        Add-Check 'A4 celular ausente: nada ficou na fila' (@(Get-Pending).Count -eq 0) ''

        # ===== A5. Codex =====
        $null = Get-Pending
        $t = Send-Hook $codexRoute (New-Payload 'Bash' @{ command = 'git status'; description = 'Mostra o estado' } $cwdSample 'thread-codex-1')
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) {
            Add-Check 'A5 Codex: origem e projeto' ($a[0].source -eq 'Codex' -and $a[0].tool -eq 'Run a command' -and $a[0].project -eq 'projeto-aprovacoes-teste') "source=$($a[0].source) project=$($a[0].project)"
            $code = Send-Decision $a[0].id 'allow'
            $h = Read-Hook $t 8
            Add-Check 'A5 Codex: permitir devolve behavior=allow' ($code -eq 200 -and $h.json.hookSpecificOutput.decision.behavior -eq 'allow') "hook=$($h.body)"
        } else { Add-Check 'A5 Codex: o pedido aparece para o celular' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }
        # Codex não tem AskUserQuestion: vira um pedido de permissão comum
        $null = Get-Pending
        $t = Send-Hook $codexRoute (New-Payload 'AskUserQuestion' @{ questions = @(@{ header = 'H'; question = 'Q?'; options = @(@{ label = 'sim' }) }) } $cwdSample 'thread-codex-1')
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) {
            Add-Check 'A5 Codex: AskUserQuestion não vira pergunta' ($a[0].kind -eq 'permission') "kind=$($a[0].kind) tool=$($a[0].tool)"
            $null = Send-Decision $a[0].id 'deny'; $null = Read-Hook $t 8
        } else { Add-Check 'A5 Codex: AskUserQuestion aparece' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }

        # ===== A6. pergunta do Claude Code =====
        $null = Get-Pending
        $t = Send-Hook $claudeRoute (New-Payload 'AskUserQuestion' @{ questions = @(@{ header = 'Escolha'; question = 'Qual versão?'; options = @(@{ label = 'A'; description = 'primeira' }, @{ label = 'B' }) }) } $cwdSample)
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) {
            Add-Check 'A6 pergunta: cartão do tipo question com o texto' ($a[0].kind -eq 'question' -and $a[0].detail -match 'Escolha' -and $a[0].detail -match 'Qual versão') "kind=$($a[0].kind)"
            Add-Check 'A6 pergunta: "permitir" não responde uma pergunta (404) e o cartão continua' ((Send-Decision $a[0].id 'allow') -eq 404 -and @(Get-Pending).Count -eq 1) ''
            $code = Send-Decision $a[0].id 'skip'
            $h = Read-Hook $t 8
            Add-Check 'A6 pergunta: "entendi" (skip) libera sem decisão, o terminal responde' ($code -eq 200 -and $h.done -and $h.body.Trim() -eq '') "decisao=$code corpo='$($h.body)'"
        } else { Add-Check 'A6 pergunta: o cartão aparece' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }

        # ===== A7. decisões que o cartão não aceita =====
        $null = Get-Pending
        $t = Send-Hook $claudeRoute (New-Payload 'WebFetch' @{ url = 'https://example.com/' } $cwdSample)
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) {
            $always = Send-Decision $a[0].id 'always'; $junk = Send-Decision $a[0].id 'talvez'; $unknown = Send-Decision 'ffffffffffff' 'allow'
            Add-Check 'A7 recusa: "sempre", valor estranho e id desconhecido dão 404 e o cartão continua' ($always -eq 404 -and $junk -eq 404 -and $unknown -eq 404 -and @(Get-Pending).Count -eq 1) "sempre=$always estranho=$junk desconhecido=$unknown"
            $null = Send-Decision $a[0].id 'deny'; $h = Read-Hook $t 8
            Add-Check 'A7 recusa: depois de tudo isso negar ainda funciona' ($h.json.hookSpecificOutput.decision.behavior -eq 'deny') "hook=$($h.body)"
        } else { Add-Check 'A7 recusa: o cartão aparece' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }

        # ===== A8. corpo inválido =====
        $null = Get-Pending
        $t = Send-Hook $claudeRoute 'isto não é json'
        $h = Read-Hook $t 6
        Add-Check 'A8 corpo inválido: resposta vazia, sem erro 5xx' ($h.done -and $h.status -eq 200 -and $h.body.Trim() -eq '') "status=$($h.status)"
        $t = Send-Hook $claudeRoute '"só uma string"'
        $h = Read-Hook $t 6
        Add-Check 'A8 JSON que não é objeto: resposta vazia' ($h.done -and $h.status -eq 200 -and $h.body.Trim() -eq '') "status=$($h.status)"

        # ===== A9. "Perguntar no celular" desligado, pelo mesmo caminho de salvar do editor =====
        $s = ($http.GetAsync("$base/api/settings").GetAwaiter().GetResult().Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json -Depth 32
        $conf = if ($s.config) { $s.config } else { $s }
        $conf.claude.phoneApprovals = $false
        $put = $http.PutAsync("$base/api/settings", [System.Net.Http.StringContent]::new(($conf | ConvertTo-Json -Depth 32), [Text.Encoding]::UTF8, 'application/json')).GetAwaiter().GetResult()
        Add-Check 'A9 editor: salvar com "Perguntar no celular" desligado' ([int]$put.StatusCode -in 200, 204) "status=$([int]$put.StatusCode)"
        $null = Get-Pending
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $t = Send-Hook $claudeRoute (New-Payload 'Bash' @{ command = 'pwd' } $cwdSample)
        $h = Read-Hook $t 6
        $sw.Stop()
        Add-Check 'A9 desligado: o pedido nem chega ao celular (vazio na hora, mesmo com celular presente)' ($h.done -and $h.body.Trim() -eq '' -and $sw.Elapsed.TotalSeconds -lt 3 -and @(Get-Pending).Count -eq 0) "demorou=$([math]::Round($sw.Elapsed.TotalSeconds,2)) s"
        $conf.claude.phoneApprovals = $true
        $null = $http.PutAsync("$base/api/settings", [System.Net.Http.StringContent]::new(($conf | ConvertTo-Json -Depth 32), [Text.Encoding]::UTF8, 'application/json')).GetAwaiter().GetResult()
        $null = Get-Pending
        $t = Send-Hook $claudeRoute (New-Payload 'Bash' @{ command = 'pwd' } $cwdSample)
        $a = @(Wait-Approval)
        if ($a.Count -eq 1) { $null = Send-Decision $a[0].id 'allow'; $h = Read-Hook $t 8; Add-Check 'A9 religado: volta a perguntar no celular' ($h.json.hookSpecificOutput.decision.behavior -eq 'allow') "hook=$($h.body)" }
        else { Add-Check 'A9 religado: volta a perguntar no celular' $false "itens=$($a.Count)"; $null = Read-Hook $t 1 }

        # ===== B. Claude Code REAL =====
        if ($ClaudeExe) {
            $hookSettings = Join-Path $work 'claude-hook-settings.json'
            @{ hooks = @{ PermissionRequest = @(@{ matcher = '*'; hooks = @(@{ type = 'command'; timeout = 60
                command = "curl.exe -s --noproxy 127.0.0.1 --max-time 60 -X POST $base$claudeRoute -H `"Content-Type: application/json`" --data-binary `"@-`"" }) }) } } |
                ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $hookSettings -Encoding utf8
            $report.claudeVersion = (& $ClaudeExe --version 2>&1 | Select-Object -First 1)
            $prompt = 'Use the Bash tool to run exactly this command: echo deskhub-approval-test > approved.txt  Then reply with the single word done.'
            # allow/deny: o celular emulado responde. absent: ninguém consulta o agente (celular ausente), o Claude Code fica sozinho
            foreach ($mode in 'allow', 'deny', 'absent') {
                if ($mode -eq 'absent') { Start-Sleep -Seconds 6 }   # a presença do celular dura 5 s depois do último pedido dele
                $cwdReal = Join-Path $work "cwd-real-$mode"
                New-Item -ItemType Directory -Path $cwdReal -Force | Out-Null
                $psi = [Diagnostics.ProcessStartInfo]::new($ClaudeExe)
                foreach ($arg in @('-p', $prompt, '--settings', $hookSettings, '--setting-sources', 'project', '--permission-mode', 'default', '--model', 'haiku',
                    '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--max-turns', '4')) { $psi.ArgumentList.Add($arg) }
                $psi.WorkingDirectory = $cwdReal; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.RedirectStandardInput = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
                $proc = [Diagnostics.Process]::Start($psi)
                $proc.StandardInput.Close()
                $outTask = $proc.StandardOutput.ReadToEndAsync(); $errTask = $proc.StandardError.ReadToEndAsync()
                $seen = $null; $answered = [System.Collections.Generic.HashSet[string]]::new(); $deadline = (Get-Date).AddSeconds(150)
                while (!$proc.HasExited -and (Get-Date) -lt $deadline) {
                    $items = if ($mode -eq 'absent') { @() } else { @(Get-Pending) }   # o cabeçalho mantém o celular "presente" enquanto o CLI sobe
                    foreach ($item in $items) {
                        if (!$answered.Add($item.id)) { continue }
                        if (!$seen) { $seen = $item }
                        # só o comando esperado pode ser permitido; qualquer outra coisa que o modelo tente é negada
                        $answer = if ($mode -eq 'allow' -and $item.tool -eq 'Run a command' -and $item.detail -match 'approved\.txt') { 'allow' } else { 'deny' }
                        $null = Send-Decision $item.id $answer
                    }
                    Start-Sleep -Milliseconds 400
                }
                if (!$proc.HasExited) { $proc.Kill($true) }
                $null = $proc.WaitForExit(10000)
                $stdout = $outTask.GetAwaiter().GetResult(); $stderr = $errTask.GetAwaiter().GetResult()
                $events = @($stdout -split "`r?`n" | Where-Object { $_.Trim().StartsWith('{') } | ForEach-Object { try { $_ | ConvertFrom-Json -Depth 30 } catch { $null } } | Where-Object { $_ })
                $result = $events | Where-Object { $_.type -eq 'result' } | Select-Object -Last 1
                $toolUse = @($events | Where-Object { $_.type -eq 'assistant' } | ForEach-Object { $_.message.content } | Where-Object { $_.type -eq 'tool_use' })
                $toolResult = @($events | Where-Object { $_.type -eq 'user' } | ForEach-Object { $_.message.content } | Where-Object { $_.type -eq 'tool_result' })
                $file = Join-Path $cwdReal 'approved.txt'
                $report["claudeReal_$mode"] = [ordered]@{
                    exitCode = $proc.ExitCode; approvalSeen = [bool]$seen
                    approval = if ($seen) { [ordered]@{ source = $seen.source; tool = $seen.tool; detail = $seen.detail; project = $seen.project; kind = $seen.kind } } else { $null }
                    toolUses = @($toolUse | ForEach-Object { "$($_.name): $($_.input.command)" })
                    toolResults = @($toolResult | ForEach-Object { [string]($_.content | ConvertTo-Json -Compress -Depth 5) } | ForEach-Object { if ($_.Length -gt 300) { $_.Substring(0, 300) } else { $_ } })
                    resultSubtype = $result.subtype; resultText = $result.result; permissionDenials = @($result.permission_denials).Count; costUsd = $result.total_cost_usd
                    fileCreated = (Test-Path -LiteralPath $file); fileContent = if (Test-Path -LiteralPath $file) { (Get-Content -LiteralPath $file -Raw).Trim() } else { $null }
                    stderr = if ($stderr.Length -gt 300) { $stderr.Substring(0, 300) } else { $stderr }
                }
                $r = $report["claudeReal_$mode"]
                # o painel mostra o nome da sessão quando o monitor já a conhece ("pasta-idcurto"), senão o nome da pasta
                if ($mode -ne 'absent') {
                    Add-Check "B $mode (Claude Code real): o pedido real chegou ao agente como Bash do Claude Code" ([bool]($seen -and $seen.source -eq 'Claude Code' -and $seen.tool -eq 'Run a command' -and $seen.detail -match 'approved\.txt' -and $seen.project -match "^cwd-real-$mode(-\w+)?$" -and $seen.kind -eq 'permission')) `
                        "source=$($seen.source) tool=$($seen.tool) project=$($seen.project) detail='$($seen.detail)'"
                }
                if ($mode -eq 'absent') {
                    Add-Check 'B absent (Claude Code real): sem celular o agente não decide por ninguém, o comando NÃO roda' (!$seen -and !$r.fileCreated -and $r.permissionDenials -ge 1) "pedido visto=$([bool]$seen) arquivo=$($r.fileCreated) negativas=$($r.permissionDenials)"
                } elseif ($mode -eq 'allow') {
                    Add-Check 'B allow (Claude Code real): permitido pelo celular, o comando rodou e o arquivo existe' ($r.fileCreated -and $r.fileContent -eq 'deskhub-approval-test' -and $r.permissionDenials -eq 0) "arquivo=$($r.fileCreated) conteudo='$($r.fileContent)' negativas=$($r.permissionDenials)"
                } else {
                    Add-Check 'B deny (Claude Code real): negado pelo celular, o comando NÃO rodou e o arquivo não existe' (!$r.fileCreated) "arquivo=$($r.fileCreated)"
                    $mentions = ($r.toolResults -join ' ') + ' ' + $r.resultText
                    Add-Check 'B deny (Claude Code real): a negativa devolvida ao modelo vem do painel' ($mentions -match 'Denied from the PhoneBox panel') "resultado='$($mentions.Substring(0, [Math]::Min(200, $mentions.Length)))'" -Info
                }
            }
        }
    } catch {
        Add-Check 'fluxo de aprovações sem exceção' $false $_.Exception.Message
    }
}
# --- parada limpa ---------------------------------------------------------------------------------------------------------
if (!$p.HasExited) {
    $q = try { [int]$http.PostAsync("$base/api/quit", $null).GetAwaiter().GetResult().StatusCode } catch { -1 }
    $clean = $p.WaitForExit(20000)
    Add-Check 'parada limpa: POST /api/quit encerra o agente (código 0)' ($q -eq 200 -and $clean -and $p.ExitCode -eq 0) "status=$q saiu=$clean codigo=$(if ($clean) { $p.ExitCode } else { 'n/a' })"
    if (!$clean) { Stop-Process -Id $p.Id -Force; $null = $p.WaitForExit(10000) }
}
$http.Dispose(); $phone.Dispose()

# --- o que não pode ter mudado --------------------------------------------------------------------------------------------
$after = [ordered]@{}; foreach ($k in $guard.Keys) { $after[$k] = Get-Snap $guard[$k] }
foreach ($k in $guard.Keys) { Add-Check "intacto: $k" ($before[$k] -eq $after[$k]) "antes='$($before[$k])' depois='$($after[$k])'" }
$callsLog = Join-Path $work 'adb-calls.log'
$calls = if (Test-Path -LiteralPath $callsLog) { @(Get-Content -LiteralPath $callsLog | Where-Object { $_.Trim() }) } else { @() }
$verbs = @($calls | ForEach-Object { ($_ -split '\s+')[0] } | Sort-Object -Unique)
Add-Check 'sem J7: o agente só listou aparelhos no adb de mentira' (@($verbs | Where-Object { $_ -notin 'devices', 'version' }).Count -eq 0) "chamadas distintas: $($verbs -join ', ')"
if (Test-Path -LiteralPath $labLog) {
    $fs = [IO.File]::Open($labLog, 'Open', 'Read', 'ReadWrite')
    try { $null = $fs.Seek($labLogStart, 'Begin'); $text = [IO.StreamReader]::new($fs).ReadToEnd() } finally { $fs.Dispose() }
    $report.logApprovalLines = @($text -split "`r?`n" | Where-Object { $_ -match 'approval|permission prompt' } | Select-Object -First 60)
}

$report.checks = $checks
$report.passed = @($checks | Where-Object { !$_.info -and $_.pass }).Count
$report.failed = @($checks | Where-Object { !$_.info -and !$_.pass }).Count
$report | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $OutDir 'approvals-flow.json') -Encoding utf8
foreach ($c in $checks) { '{0} {1}{2}' -f ($(if ($c.info) { 'INFO' } elseif ($c.pass) { 'OK  ' } else { 'FAIL' })), $c.name, $(if ($c.detail) { " -- $($c.detail)" } else { '' }) }
"RESULTADO ($Label): passou=$($report.passed) falhou=$($report.failed)"
if ($report.failed -gt 0) { exit 1 }
