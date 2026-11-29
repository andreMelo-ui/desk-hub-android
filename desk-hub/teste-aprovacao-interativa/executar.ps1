# Abre o Claude Code NESTA pasta, usando só as configurações do projeto (o gancho de aprovação deste teste).
# Liga "pedir aprovação no celular" no agente do LABORATÓRIO (porta 8810) só enquanto o Claude Code estiver aberto e devolve ao valor
# anterior ao sair. Não muda nada em ~/.claude nem em ~/.codex. Para encerrar o teste: /exit no Claude Code e apague esta pasta.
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
    Write-Host 'Aprovação no celular LIGADA (só enquanto este Claude Code estiver aberto).' -ForegroundColor Green
    Write-Host 'Deixe o celular com o app aberto. Peça, por exemplo: "Use a ferramenta Bash para rodar exatamente: echo ok > teste.txt" e responda NO CELULAR (AI Hub > Aprovações).' -ForegroundColor Yellow
    # o "claude" nem sempre está no PATH: usa o do PATH ou o mais novo do app desktop do Claude
    $exe = (Get-Command claude -ErrorAction SilentlyContinue)?.Source
    if (-not $exe) { $exe = (Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Claude-Data') -Recurse -Filter claude.exe -ErrorAction SilentlyContinue | Where-Object { $_.FullName -match '[\\/]claude-code[\\/]' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1)?.FullName }
    if (-not $exe) { throw 'claude.exe não encontrado.' }
    & $exe --setting-sources project --permission-mode default
}
finally {
    [void](Set-PhoneApprovals $previous)
    Write-Host "Aprovação no celular devolvida ao valor anterior ($previous)." -ForegroundColor Green
}
