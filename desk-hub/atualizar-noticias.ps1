#Requires -Version 7.4
# Rota automática das notícias "via Claude": coleta RSS em inglês -> Claude HAIKU (o modelo mais leve) escolhe e traduz -> envia ao agente do lab (8810).
# Feito para gastar o mínimo: 1 chamada, modelo haiku, sem ferramentas, sem servidores MCP, sem comandos, prompt de sistema curto, sem sessão salva.
# Registra em %LOCALAPPDATA%\DeskHubAlpha\noticias.log (hora, itens, custo em USD). Se o agente estiver desligado, sai sem gastar nada.
#   -Modelo  : padrão 'haiku' (alias do modelo mais leve do Claude Code).
#   -Horas   : por quanto tempo o agente guarda as manchetes (padrão 30; a tarefa agendada roda a cada 12 h).
#   -SemEnviar : só traduz e mostra, não envia.
param(
    [string]$Modelo = 'haiku',
    [ValidateRange(1, 72)][int]$Horas = 30,
    [switch]$SemEnviar,
    [ValidateRange(1024, 65535)][int]$Porta = 8810
)
$ErrorActionPreference = 'Stop'
if ($Porta -eq 8765) { throw 'A porta 8765 é do PhoneBox oficial.' }
$logDir = Join-Path $env:LOCALAPPDATA 'DeskHubAlpha'; New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'noticias.log'
function Write-Log([string]$m) { Add-Content -LiteralPath $log -Encoding utf8 -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }
try {
    # 1) agente no ar? (senão não gasta nada)
    try { $null = Invoke-RestMethod -Uri "http://127.0.0.1:$Porta/api/info" -TimeoutSec 4 } catch { Write-Log "agente $Porta fora do ar: nada feito"; return }
    # 2) claude.exe mais novo do app desktop (a pasta muda a cada atualização)
    $claude = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Claude-Data') -Recurse -Filter claude.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match '\\claude-code\\' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (!$claude) { throw 'claude.exe não encontrado' }
    # 3) coleta (só lê RSS públicos)
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("deskhub-noticias-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $orig = Join-Path $tmp 'originais.json'
    & python -I (Join-Path $PSScriptRoot 'coletar-noticias-en.py') --saida $orig | Out-Null
    $o = Get-Content -Raw -Encoding utf8 -LiteralPath $orig | ConvertFrom-Json
    $slim = [ordered]@{
        world = @($o.world | Select-Object -First 8 | ForEach-Object { [ordered]@{ title = $_.title; source = $_.source; published = $_.published } })
        ia    = @($o.ia | Select-Object -First 8 | ForEach-Object { [ordered]@{ title = $_.title; source = $_.source; published = $_.published } })
    }
    if ($slim.world.Count + $slim.ia.Count -eq 0) { Write-Log 'coleta sem manchetes: nada enviado'; return }
    $entrada = $slim | ConvertTo-Json -Depth 5 -Compress
    # 4) Claude Haiku traduz (prompt curto no stdin)
    $sistema = 'Você traduz manchetes de notícias do inglês para português do Brasil. Responda SOMENTE com JSON válido, sem texto extra e sem cercas de código.'
    $pedido = "Do JSON abaixo escolha as 5 manchetes mais relevantes de cada lista (world e ia) e traduza os títulos para português do Brasil, fiéis ao original, sem inventar nada, curtas (até 110 caracteres). Mantenha source e published exatamente como estão (published pode ser null). Saída: {`"world`":[{`"title`",`"source`",`"published`"}],`"ia`":[...]}.`n`n$entrada"
    $psi = [Diagnostics.ProcessStartInfo]::new($claude.FullName)
    foreach ($a in @('-p', '--model', $Modelo, '--output-format', 'json', '--max-turns', '1', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--setting-sources', 'project', '--system-prompt', $sistema)) { $psi.ArgumentList.Add($a) }
    $psi.WorkingDirectory = $tmp; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.StandardInputEncoding = [Text.UTF8Encoding]::new($false); $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $p = [Diagnostics.Process]::Start($psi)
    $outT = $p.StandardOutput.ReadToEndAsync(); $errT = $p.StandardError.ReadToEndAsync()
    $p.StandardInput.Write($pedido); $p.StandardInput.Close()
    if (!$p.WaitForExit(180000)) { try { $p.Kill($true) } catch { }; throw 'claude expirou (180 s)' }
    $envelope = $outT.GetAwaiter().GetResult() | ConvertFrom-Json
    if ($envelope.is_error) { throw "claude respondeu erro: $($envelope.result)" }
    $texto = ([string]$envelope.result).Trim() -replace '^```(?:json)?\s*', '' -replace '\s*```$', ''
    $pt = $texto | ConvertFrom-Json -AsHashtable
    $arquivo = Join-Path $tmp 'noticias-pt.json'
    $texto | Set-Content -LiteralPath $arquivo -Encoding utf8
    $nw = @($pt.world).Count; $ni = @($pt.ia).Count
    if ($nw + $ni -eq 0) { throw 'resposta sem manchetes' }
    $custo = $envelope.total_cost_usd; $tokens = "$($envelope.usage.input_tokens)+$($envelope.usage.output_tokens)"
    if ($SemEnviar) { $texto; Write-Log "teste sem enviar: mundo=$nw ia=$ni modelo=$Modelo custo=$custo tokens=$tokens"; return }
    # 5) envia ao agente (valida de novo e recusa a porta 8765)
    $r = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'enviar-noticias.ps1') -Arquivo $arquivo -Horas $Horas -Porta $Porta 2>&1 | Out-String
    Write-Log "ok: mundo=$nw ia=$ni modelo=$Modelo custo_usd=$custo tokens=$tokens | $($r.Trim())"
    $r.Trim()
}
catch { Write-Log "FALHOU: $($_.Exception.Message)"; throw }
finally { if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue } }
