#Requires -Version 7.4
# Inicia o agente Alpha (porta 8810, perfil DeskHubAlpha). Nunca usa a porta 8765 nem o perfil do PhoneBox oficial.
#   -NoDevice : sobe o agente sem mirar nenhum celular (editor, API, mídia, Steam). Nenhum aparelho USB é tocado.
#   -Serial   : liga o agente a este serial (J7). Se o J7 ainda não estiver conectado, o agente se liga quando ele aparecer.
#   (nenhum)  : exige exatamente um celular Android USB autorizado e usa o serial dele.
param(
    [Parameter(Mandatory)][string]$Adb,
    [ValidatePattern('^[A-Za-z0-9._-]+$')][string]$Serial,
    [switch]$NoDevice
)
$ErrorActionPreference = 'Stop'
$adbExe = (Get-Command $Adb).Source
$folder = Join-Path $PSScriptRoot 'agent'
$exe = Join-Path $folder 'PhoneBoxAgent.exe'
if (!(Test-Path -LiteralPath $exe)) { throw 'Agente Alpha não encontrado na pasta agent.' }
if (Get-NetTCPConnection -State Listen -LocalPort 8810 -ErrorAction SilentlyContinue) { throw 'A porta 8810 já está em uso.' }
if ($NoDevice -and $Serial) { throw 'Use -NoDevice ou -Serial, não os dois.' }
if ($NoDevice) {
    # Nenhum aparelho real tem este serial: com deviceSerial definido, o agente ignora todos os celulares conectados.
    $bound = 'deskhub-alpha-sem-aparelho'
} else {
    # com prazo: um servidor ADB sem resposta (visto em 26/11/2026) travaria este script; ele NÃO reinicia o servidor
    $psi = [Diagnostics.ProcessStartInfo]::new($adbExe); $psi.ArgumentList.Add('devices'); $psi.ArgumentList.Add('-l')
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $query = [Diagnostics.Process]::Start($psi); $listing = $query.StandardOutput.ReadToEndAsync(); $null = $query.StandardError.ReadToEndAsync()
    if (-not $query.WaitForExit(12000)) {
        try { $query.Kill() } catch { }
        throw "O ADB não respondeu a 'devices -l' em 12 s. O servidor ADB pode estar travado; este script NÃO o reinicia (ele também atende o PhoneBox oficial). Peça a decisão do usuário ou use -NoDevice."
    }
    $query.WaitForExit()
    $targets = @(foreach ($line in ($listing.GetAwaiter().GetResult() -split "`r?`n")) {
        if ($line -match '^(\S+)\s+device\b') {   # qualquer celular Android com a depuração USB autorizada (antes: só o Galaxy J7)
            $device = $Matches[1]
            if ($device -notmatch ':' -and (!$Serial -or $Serial -eq $device)) { $device }
        }
    })
    if ($targets.Count -eq 1) { $bound = $targets[0] }
    elseif ($targets.Count -eq 0 -and $Serial) {
        Write-Warning "O J7 '$Serial' não está conectado agora: o agente só se liga a ele quando aparecer."
        $bound = $Serial
    }
    else { throw 'Conecte um celular Android por USB com depuração autorizada (se houver mais de um, informe -Serial) ou use -NoDevice.' }
}
$config = Join-Path $folder 'lab-config.json'
if (!(Test-Path -LiteralPath $config)) { Copy-Item (Join-Path $PSScriptRoot 'lab-config.json') $config }
$cfg = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
$cfg | Add-Member -Force -NotePropertyName adbPath -NotePropertyValue $adbExe
$cfg | Add-Member -Force -NotePropertyName deviceSerial -NotePropertyValue $bound
$cfg | ConvertTo-Json -Depth 32 | Set-Content -LiteralPath $config -Encoding utf8
Write-Host "Agente Alpha: porta 8810, aparelho '$bound', configuração '$config'."
& $exe --port 8810 --config $config
