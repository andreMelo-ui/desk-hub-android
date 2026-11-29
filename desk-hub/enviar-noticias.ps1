#Requires -Version 7.4
# Envia ao agente Alpha (porta 8810, só neste PC) as manchetes que o Claude pesquisou e TRADUZIU para o português.
# O agente guarda em /api/push/claude-news; o celular lê e mostra em Daily > News marcadas "via Claude".
#   -Arquivo : JSON {"world":[{"title","source","published"?}], "ia":[...]}. published = milissegundos desde 1970 (só quando a hora da
#              matéria é conhecida; sem ele a tela mostra "enviado há ..." em vez de inventar um horário).
#   -Horas   : por quanto tempo o agente guarda (padrão 30). Depois ele apaga sozinho e a tela volta a usar só as fontes do editor.
#   -Remover : apaga o que foi enviado.
# Nunca usa a porta 8765 (PhoneBox oficial). Nada sai do PC: o agente só guarda e o celular só lê.
param(
    [string]$Arquivo,
    [ValidateRange(1, 72)][int]$Horas = 30,
    [switch]$Remover,
    [ValidateRange(1024, 65535)][int]$Porta = 8810
)
$ErrorActionPreference = 'Stop'
if ($Porta -eq 8765) { throw 'A porta 8765 é do PhoneBox oficial.' }
$base = "http://127.0.0.1:$Porta/api/push/claude-news"
if ($Remover) {
    Invoke-RestMethod -Method Delete -Uri $base -TimeoutSec 10 | Out-Null
    'Notícias do Claude removidas.'
    return
}
if (!$Arquivo) { throw 'Informe -Arquivo (JSON com "world" e "ia") ou -Remover.' }
$raw = Get-Content -Raw -Encoding utf8 -LiteralPath $Arquivo | ConvertFrom-Json -AsHashtable
$lists = [ordered]@{}
foreach ($key in 'world', 'ia') {
    $lists[$key] = @(foreach ($item in @($raw[$key] ?? @()) | Select-Object -First 6) {
        $title = ([string]$item.title).Trim()
        if (!$title) { continue }
        $entry = [ordered]@{ title = $title.Substring(0, [Math]::Min(200, $title.Length)); source = ([string]$item.source).Trim() }
        if ($item.published -is [long] -or $item.published -is [int] -or $item.published -is [double]) { $entry.published = [long]$item.published }
        $entry
    })
}
if ($lists.world.Count + $lists.ia.Count -eq 0) { throw 'Nenhuma manchete válida no arquivo.' }
$body = [ordered]@{ updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); language = 'pt-BR'; world = $lists.world; ia = $lists.ia } | ConvertTo-Json -Depth 6 -Compress
Invoke-RestMethod -Method Post -Uri "${base}?ttl=$($Horas * 3600)" -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 10 | Out-Null
"Enviado ao agente (porta ${Porta}): $($lists.world.Count) de Mundo e $($lists.ia.Count) de IA, válidas por $Horas h."
