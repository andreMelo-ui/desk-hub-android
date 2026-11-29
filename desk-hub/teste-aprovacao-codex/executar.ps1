# Abre o Codex NESTA pasta (gancho de aprovação só desta pasta: .codex\hooks.json). Liga "aprovar no celular" no agente do LABORATÓRIO
# (porta 8810) só enquanto o Codex estiver aberto e devolve ao valor anterior ao sair. NÃO muda ~/.codex/hooks.json (o gancho do Aura segue como está).
$base = 'http://127.0.0.1:8810'
function Set-PhoneApprovals([bool]$on) {
    $r = Invoke-WebRequest -Uri "$base/api/settings" -TimeoutSec 8
    $ver = [string]($r.Headers['X-Config-Version'] | Select-Object -First 1)
    $text = $r.Content
    $before = [regex]::Match($text, '"phoneApprovals"\s*:\s*(true|false)').Groups[1].Value -eq 'true'
    $new = [regex]::Replace($text, '("phoneApprovals"\s*:\s*)(true|false)', ('${1}' + $(if ($on) { 'true' } else { 'false' })))
    if ($new -ne $text) {
        Invoke-RestMethod -Uri "$base/api/settings" -Method Put -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-Config-Version' = $ver } -Body ([Text.Encoding]::UTF8.GetBytes($new)) -TimeoutSec 10 | Out-Null
    }
    return $before
}
if (-not (Invoke-RestMethod -Uri "$base/api/info" -TimeoutSec 4 -ErrorAction SilentlyContinue)) { throw 'O agente do laboratório (porta 8810) não está no ar: inicie-o antes.' }
Set-Location -LiteralPath $PSScriptRoot
$previous = $false
try {
    $previous = Set-PhoneApprovals $true
    Write-Host 'Aprovação no celular LIGADA (só enquanto este Codex estiver aberto).' -ForegroundColor Green
    Write-Host 'No Codex: (1) confie na pasta se ele perguntar; (2) digite /hooks e confie no gancho PermissionRequest; (3) peça: "Run echo ok > teste.txt"; (4) responda NO CELULAR (AI Hub > Aprovações).' -ForegroundColor Yellow
    codex -C $PSScriptRoot -s read-only -a on-request
}
finally {
    [void](Set-PhoneApprovals $previous)
    Write-Host "Aprovação no celular devolvida ao valor anterior ($previous)." -ForegroundColor Green
}
