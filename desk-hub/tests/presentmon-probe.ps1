#Requires -Version 7.4
<#
Sonda do PresentMon assinado (NVIDIA FrameView SDK) SEM jogo, SEM instalar nada e SEM mudar grupos do Windows.
Registra: assinatura, versão, ajuda real, token (integridade e grupos relevantes), e uma coleta curta em um processo benigno
já em execução, guardando código de saída, stdout, stderr e CSV (o que a tentativa anterior não preservou).
Não eleva privilégios: se a coleta exigir elevação, o erro real fica registrado.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutDir,
    [string]$PresentMon = 'C:\Program Files\NVIDIA Corporation\FrameViewSDK\bin\PresentMon_x64.exe',
    [string]$TargetProcess = 'dwm.exe',
    [ValidateRange(2,20)][int]$Seconds = 6
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutDir) { throw "Escolha uma pasta de saída nova: '$OutDir'." }
New-Item -ItemType Directory -Path $OutDir | Out-Null
$r = [ordered]@{ startedAt = (Get-Date).ToString('o'); presentMon = $PresentMon; targetProcess = $TargetProcess; seconds = $Seconds }

# --- binário ------------------------------------------------------------------------------------------------------
$sig = Get-AuthenticodeSignature -LiteralPath $PresentMon
$r.signature = [ordered]@{ status = "$($sig.Status)"; subject = $sig.SignerCertificate.Subject; thumbprint = $sig.SignerCertificate.Thumbprint }
$r.fileVersion = (Get-Item -LiteralPath $PresentMon).VersionInfo.FileVersion
$r.sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $PresentMon).Hash.ToLower()

# --- token --------------------------------------------------------------------------------------------------------
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
$groups = @($id.Groups | ForEach-Object { $_.Value })
$r.token = [ordered]@{
    user = $id.Name
    elevated = ([Security.Principal.WindowsPrincipal]::new($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    performanceLogUsersInToken = ($groups -contains 'S-1-5-32-559')
    performanceMonitorUsersInToken = ($groups -contains 'S-1-5-32-558')
    administratorsEntryInToken = ($groups -contains 'S-1-5-32-544')
}

# --- ajuda real (não inicia sessão) -------------------------------------------------------------------------------
function Invoke-Capture([string[]]$ArgList, [string]$Tag, [int]$TimeoutMs) {
    $out = Join-Path $OutDir "$Tag.stdout.txt"; $err = Join-Path $OutDir "$Tag.stderr.txt"
    $p = Start-Process -FilePath $PresentMon -ArgumentList $ArgList -PassThru -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -WorkingDirectory $OutDir
    $done = $p.WaitForExit($TimeoutMs)
    if (!$done) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; $null = $p.WaitForExit(5000) }
    [ordered]@{ args = ($ArgList -join ' '); finished = $done; exitCode = $(if ($done) { $p.ExitCode } else { $null })
                stdout = (Get-Content -LiteralPath $out -Raw -ErrorAction SilentlyContinue); stderr = (Get-Content -LiteralPath $err -Raw -ErrorAction SilentlyContinue) }
}
$r.help = Invoke-Capture @('-help') 'help' 15000
if (!$r.help.stdout -and !$r.help.stderr) { $r.help2 = Invoke-Capture @('-?') 'help2' 15000 }

# --- coleta curta em processo benigno já em execução -------------------------------------------------------------
# Esta versão (FrameView SDK 1.9.x) usa a CLI com DUPLO hífen (--process_name ...). Argumentos de hífen simples (série 1.x)
# fazem o programa sair com código 1 e sem CSV, sem relação com permissão. A auto-elevação (UAC) só ocorre com
# --restart_as_admin, que esta sonda NUNCA usa; --stop_existing_session também não (poderia parar a sessão de outro programa).
$helpText = "$($r.help.stdout)`n$($r.help.stderr)`n$($r.help2.stdout)`n$($r.help2.stderr)"
$wanted = '--process_name', '--output_file', '--timed', '--terminate_after_timed', '--session_name', '--no_console_stats'
$supported = $wanted | Where-Object { $helpText -match [regex]::Escape($_) }
$r.flagsFoundInHelp = @($supported)
$r.restartAsAdminOptInOnly = ($helpText -match '--restart_as_admin')
$name = [IO.Path]::GetFileNameWithoutExtension($TargetProcess)
$r.targetRunning = [bool](Get-Process -Name $name -ErrorAction SilentlyContinue)
$before = @(& logman query -ets 2>&1)
$csv = Join-Path $OutDir 'coleta.csv'
$session = "DeskHubProbe$PID"
if (@($wanted | Where-Object { $supported -notcontains $_ }).Count -gt 0) {
    $r.capture = [ordered]@{ skipped = $true; reason = "a ajuda desta versão não confirma todas as opções necessárias: faltam $((@($wanted | Where-Object { $supported -notcontains $_ })) -join ', ')" }
} else {
    $captureArgs = @('--session_name', $session, '--process_name', $TargetProcess, '--output_file', $csv, '--timed', "$Seconds", '--terminate_after_timed', '--no_console_stats')
    $r.capture = Invoke-Capture $captureArgs 'coleta' (($Seconds + 20) * 1000)
    $r.sessionName = $session
}
$r.csv = [ordered]@{ present = (Test-Path -LiteralPath $csv); rows = 0; header = $null; sample = $null }
if ($r.csv.present) {
    $lines = @(Get-Content -LiteralPath $csv -TotalCount 6)
    $r.csv.header = $lines[0]; $r.csv.sample = $lines[1]
    $r.csv.rows = (Get-Content -LiteralPath $csv | Measure-Object -Line).Lines - 1
}
# nenhuma sessão ETW nova deve sobrar (se sobrar, é a do PresentMon: lista para a limpeza consciente)
$after = @(& logman query -ets 2>&1)
$r.etwSessionsLeftBehind = @(Compare-Object $before $after | Where-Object SideIndicator -eq '=>' | ForEach-Object InputObject | Where-Object { $_ -match '\S' })

$r | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $OutDir 'presentmon-probe.json') -Encoding utf8
"assinatura=$($r.signature.status) versao=$($r.fileVersion) elevado=$($r.token.elevated) PerfLogUsers=$($r.token.performanceLogUsersInToken)"
"coleta: terminou=$($r.capture.finished) exit=$($r.capture.exitCode) csv=$($r.csv.present) linhas=$($r.csv.rows) alvoRodando=$($r.targetRunning)"
"stderr: $($r.capture.stderr)"
"stdout: $($r.capture.stdout)"
"sessoes ETW restantes: $(@($r.etwSessionsLeftBehind).Count)"
