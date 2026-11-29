#Requires -Version 7.0
<#
Conecta o Planner do Desk Hub ao seu Notion. Lê COLE-AQUI-O-TOKEN.txt (linha 1 = token da integração, linha 2 = link ou ID do banco),
salva no agente deste computador (http://127.0.0.1:8810, só local) e limpa o token do arquivo. Nunca escreve o token na tela.
  -SoValidar : só confere o formato do arquivo; não envia nada (para teste).
#>
param(
    [string]$Arquivo = (Join-Path $PSScriptRoot 'COLE-AQUI-O-TOKEN.txt'),
    [string]$Agente = 'http://127.0.0.1:8810',
    [switch]$SoValidar
)
$ErrorActionPreference = 'Stop'
$modelo = @'
# COMO USAR (leva 1 minuto)
#  1) Troque a linha COLE_O_TOKEN_AQUI pelo token da sua integração do Notion
#     (começa com ntn_ ou secret_). Sem aspas e sem espaços.
#  2) A linha de baixo já tem o link da "Personal Task List". Deixe como está.
#  3) Salve este arquivo e feche.
#  4) Clique com o botão direito em  conectar-notion.ps1  >  "Executar com o PowerShell".
#     (ou rode:  pwsh -File conectar-notion.ps1  )
#
# O script guarda o token SÓ no agente deste computador e depois APAGA o token deste arquivo.
# NÃO envie este arquivo a ninguém e NÃO cole o token no chat.
# Linhas que começam com # são ignoradas.
COLE_O_TOKEN_AQUI
{LINK}
'@
function Parar([string]$msg) { Write-Host "`n$msg`n" -ForegroundColor Yellow; if (-not $SoValidar) { Read-Host 'Aperte Enter para fechar' | Out-Null }; exit 1 }

if (-not (Test-Path -LiteralPath $Arquivo)) {
    # primeira vez: cria o modelo (este arquivo nunca vai para o Git) e pede para preencher
    Set-Content -LiteralPath $Arquivo -Value $modelo.Replace('{LINK}', 'https://www.notion.so/SEU-BANCO-DE-TAREFAS-00000000000000000000000000000000') -Encoding utf8
    Parar "Criei o arquivo $Arquivo. Abra, cole o token e o link do banco, salve e rode este script de novo."
}
$linhas = @(Get-Content -LiteralPath $Arquivo -Encoding utf8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') })
if ($linhas.Count -lt 2) { Parar 'O arquivo precisa ter 2 linhas: o token e o link do banco (apague nada além do texto COLE_O_TOKEN_AQUI).' }
$token = $linhas[0]; $linkBanco = $linhas[1]
if ($token -eq 'COLE_O_TOKEN_AQUI') { Parar 'Ainda não colou o token: troque a linha COLE_O_TOKEN_AQUI pelo token da integração e salve o arquivo.' }
if ($token -notmatch '^(ntn_|secret_)[A-Za-z0-9_\-]{20,280}$') { Parar 'O token não tem o formato esperado (deve começar com ntn_ ou secret_, sem espaços nem aspas). Copie de novo na página da integração.' }
$m = [regex]::Matches(($linkBanco -split '[?#]')[0], '([0-9a-fA-F]{8})-?([0-9a-fA-F]{4})-?([0-9a-fA-F]{4})-?([0-9a-fA-F]{4})-?([0-9a-fA-F]{12})')
if ($m.Count -eq 0) { Parar 'Não achei o ID do banco no link da segunda linha. Cole o link do banco do Notion (ou só o ID de 32 letras e números).' }
$idBanco = (1..5 | ForEach-Object { $m[$m.Count - 1].Groups[$_].Value.ToLower() }) -join '-'
Write-Host "Formato ok. Banco: $idBanco" -ForegroundColor Green
if ($SoValidar) { Write-Host 'Modo -SoValidar: nada foi enviado.'; exit 0 }

try { $resp = Invoke-WebRequest "$Agente/api/settings" -UseBasicParsing -TimeoutSec 8 } catch { Parar 'O agente do Desk Hub não está respondendo em 127.0.0.1:8810. Abra o agente e tente de novo.' }
$versao = ($resp.Headers['X-Config-Version'] | Select-Object -First 1)
$bloco = '"notion": { "token": ' + (ConvertTo-Json $token) + ', "databaseId": ' + (ConvertTo-Json $idBanco) + ' }'
$json = $resp.Content
if ($json -match '"notion"\s*:\s*\{[^}]*\}') { $novo = [regex]::Replace($json, '"notion"\s*:\s*\{[^}]*\}', { param($x) $bloco }) }
else { $novo = $json.TrimEnd().TrimEnd('}').TrimEnd() + ",`n  $bloco`n}" }
try {
    $r = Invoke-WebRequest "$Agente/api/settings" -Method Put -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-Config-Version' = $versao } -Body ([Text.Encoding]::UTF8.GetBytes($novo)) -UseBasicParsing
} catch { Parar 'O agente recusou salvar (as configurações mudaram no meio do caminho?). Rode o script de novo.' }
if ($r.StatusCode -ne 200) { Parar "O agente respondeu $($r.StatusCode) ao salvar." }

# o token já está guardado no agente: limpa o arquivo
Set-Content -LiteralPath $Arquivo -Value $modelo.Replace('{LINK}', $linkBanco) -Encoding utf8
Write-Host 'Token salvo no agente e apagado deste arquivo.' -ForegroundColor Green

Start-Sleep 3
try { $t = Invoke-RestMethod "$Agente/api/notion/tasks" -TimeoutSec 20 } catch { $t = $null }
if ($t -and $t.connected -and -not $t.error) { Write-Host "CONECTADO: $(@($t.tasks).Count) tarefa(s) lida(s) do Notion. Abra o Planner no celular." -ForegroundColor Green }
elseif ($t -and $t.error) { Write-Host "Salvo, mas o Notion avisou: $($t.error)" -ForegroundColor Yellow }
else { Write-Host 'Salvo. O agente ainda não respondeu sobre o Notion; abra o Planner no celular em alguns segundos.' -ForegroundColor Yellow }
Read-Host 'Aperte Enter para fechar' | Out-Null
