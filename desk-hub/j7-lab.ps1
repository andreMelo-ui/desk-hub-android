#Requires -Version 7.4
[CmdletBinding()]
param(
    [ValidateSet('Status','Watch','Open','Capture','Smoke','Install','Rollback')]
    [string]$Mode = 'Status',
    [string]$Adb = 'adb.exe',
    [string]$Serial,
    # Pacote de bancada. O pacote oficial do PhoneBox só é aceito com -AllowOfficial (e nunca em Install/Rollback).
    [ValidatePattern('^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$')]
    [string]$Package = 'net.oxog.phonebox.deskpanel.lab',
    # Classe completa: o código Kotlin vive em net.oxog.phonebox.deskpanel, qualquer que seja o applicationId.
    # Um nome relativo (.MainActivity) só vale para um pacote cujo applicationId coincide com esse namespace.
    [ValidatePattern('^(\.[A-Za-z][A-Za-z0-9_.]*|[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+)$')]
    [string]$Activity = 'net.oxog.phonebox.deskpanel.MainActivity',
    # Porta do aparelho que o app lab usa (USB_BASE = https://127.0.0.1:8810).
    [ValidateRange(1024,65535)][int]$DevicePort = 8810,
    # Sem padrão: só o modo Watch usa, e exige um destino explícito no loopback (nunca uma porta de fixture implícita).
    [ValidateRange(1024,65535)][int]$HostPort,
    [ValidateRange(1,7200)][int]$WatchSeconds = 60,
    [string]$PngPath,
    [string]$Apk,
    [string]$ApkSigner = 'apksigner.bat',
    [string]$Aapt = 'aapt2.exe',
    [string]$SignerSha256,
    [switch]$AllowOfficial
)
$ErrorActionPreference = 'Stop'
if (-not $AllowOfficial -and -not $Package.EndsWith('.lab', [StringComparison]::Ordinal)) {
    throw "O pacote '$Package' não é de bancada (.lab). Use -AllowOfficial apenas para leitura ou abertura explícitas do hub oficial."
}
if ($Mode -eq 'Watch' -and -not $PSBoundParameters.ContainsKey('HostPort')) {
    throw 'O modo Watch exige -HostPort explícito (destino no loopback). Nenhum servidor de fixture é assumido.'
}
$adbCommand = (Get-Command $Adb -ErrorAction Stop).Source

# Todo comando adb tem prazo. Em 26/11/2026 o servidor ADB compartilhado parou de responder e qualquer `& adb ...` sem prazo
# travaria esta bancada para sempre. Estourado o prazo, só o CLIENTE é encerrado: este script NUNCA reinicia o servidor
# (ele também atende o PhoneBox oficial); a decisão é do usuário.
$script:AdbExit = 0
function Start-AdbProcess([string[]]$AdbArgs) {
    $psi = [Diagnostics.ProcessStartInfo]::new($adbCommand)
    foreach ($a in $AdbArgs) { $psi.ArgumentList.Add($a) }
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    [Diagnostics.Process]::Start($psi)
}
function Stop-AdbClient($Process, [string[]]$AdbArgs, [int]$Seconds) {
    try { $Process.Kill() } catch { }
    throw "O ADB não respondeu a '$($AdbArgs -join ' ')' em ${Seconds}s. O servidor ADB pode estar travado; este script NÃO o reinicia (ele também atende o PhoneBox oficial). Peça a decisão do usuário."
}
function Invoke-Adb([string[]]$AdbArgs, [int]$Seconds = 20) {
    $p = Start-AdbProcess $AdbArgs
    $so = $p.StandardOutput.ReadToEndAsync(); $se = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($Seconds * 1000)) { Stop-AdbClient $p $AdbArgs $Seconds }
    $p.WaitForExit()
    $script:AdbExit = $p.ExitCode
    @($so.GetAwaiter().GetResult() -split "`r?`n" | Where-Object { $_ -ne '' })
}
function Invoke-AdbToFile([string[]]$AdbArgs, [string]$Path, [int]$Seconds = 30) {
    $p = Start-AdbProcess $AdbArgs
    $file = [IO.File]::Open($Path, 'CreateNew', 'Write')
    try {
        $copy = $p.StandardOutput.BaseStream.CopyToAsync($file)
        $null = $p.StandardError.ReadToEndAsync()
        if (-not $p.WaitForExit($Seconds * 1000) -or -not $copy.Wait($Seconds * 1000)) { Stop-AdbClient $p $AdbArgs $Seconds }
        $script:AdbExit = $p.ExitCode
    } finally { $file.Dispose() }
}

function Find-J7 {
    $devices = Invoke-Adb @('devices', '-l') 12
    if ($script:AdbExit -ne 0) { throw 'Falha na consulta ADB.' }
    $matchesFound = @(foreach ($row in $devices) {
        if ($row -match '^(\S+)\s+device\s+.*\bmodel:SM_J700M\b' -and $Matches[1] -notmatch ':') {
            $candidate = $Matches[1]
            if (!$Serial -or $candidate -eq $Serial) { $candidate }
        }
    })
    if ($matchesFound.Count -gt 1) { throw 'Mais de um J7 USB. Indique o serial.' }
    if ($matchesFound.Count -eq 1) {
        $model = Invoke-Adb @('-s', $matchesFound[0], 'shell', 'getprop', 'ro.product.model') 15
        if ($script:AdbExit -eq 0 -and @($model | Where-Object { $_.Trim() -eq 'SM-J700M' }).Count -eq 1) {
            return $matchesFound[0]
        }
    }
}

function Invoke-TargetAdb {
    $seconds = if ($args.Count -gt 0 -and $args[0] -eq 'install') { 180 } else { 30 }
    $result = Invoke-Adb (@('-s', $target) + [string[]]$args) $seconds
    if ($script:AdbExit -ne 0) { throw "Falha no ADB em '$($args[0])'." }
    $result
}

function Ensure-LabReverse {
    if ($DevicePort -eq 8765 -or $HostPort -eq 8765) { throw 'A porta 8765 pertence ao hub em uso.' }
    $listeners = @(Get-NetTCPConnection -LocalPort $HostPort -State Listen -ErrorAction SilentlyContinue)
    if (!$listeners.Count -or @($listeners | Where-Object { $_.LocalAddress -ne '127.0.0.1' }).Count) {
        return 'Servidor de laboratório indisponível no loopback'
    }
    $from = 'tcp:' + $DevicePort
    $to = 'tcp:' + $HostPort
    $rules = @(Invoke-TargetAdb reverse --list | Where-Object { $_ -match "\b$from\s+" })
    if ($rules.Count -gt 1 -or ($rules.Count -eq 1 -and $rules[0] -notmatch "\b$from\s+$to\s*$")) {
        throw 'A porta do aparelho já está atribuída a outra regra.'
    }
    if ($rules.Count -eq 1) { return 'Reverse presente' }
    $null = Invoke-TargetAdb reverse --no-rebind $from $to
    if (!(Invoke-TargetAdb reverse --list | Where-Object { $_ -match "\b$from\s+$to\s*$" })) {
        throw 'O ADB não confirmou a nova regra.'
    }
    'Reverse restabelecido'
}

function Read-Foreground {
    $pattern = 'mResumedActivity.*\b' + [regex]::Escape($Package) + '/'
    [bool](Invoke-TargetAdb shell dumpsys activity activities | Select-String $pattern)
}

function Start-Panel {
    $result = Invoke-TargetAdb shell am start -W -n "$Package/$Activity"
    if (@($result | Where-Object { $_ -match '^Error:' }).Count) { throw 'A Activity não abriu.' }
    for ($i=0; $i -lt 8; $i++) {
        if (Read-Foreground) { return }
        Start-Sleep -Milliseconds 250
    }
    throw 'A Activity não ficou em primeiro plano. Verifique o desbloqueio normal do J7.'
}

function Save-Capture {
    if ([string]::IsNullOrWhiteSpace($PngPath)) { throw 'Informe -PngPath.' }
    if (!(Read-Foreground)) { throw 'O pacote alvo precisa estar em primeiro plano para a captura.' }
    $capture = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($PngPath)
    if (Test-Path -LiteralPath $capture) { throw 'Escolha um arquivo de captura novo.' }
    Invoke-AdbToFile @('-s', $target, 'exec-out', 'screencap', '-p') $capture 30
    if ($script:AdbExit -ne 0) { throw 'A captura falhou.' }
    $header = [IO.File]::ReadAllBytes($capture)
    if ($header.Length -lt 24 -or [Convert]::ToHexString($header[0..7]) -ne '89504E470D0A1A0A') {
        throw 'A captura não é um PNG válido.'
    }
    $capture
}

function Install-LabApk {
    if (!$Package.EndsWith('.lab', [StringComparison]::Ordinal)) {
        throw 'Instalação e rollback exigem um ID de bancada terminado em .lab.'
    }
    if (!$Apk -or $SignerSha256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw 'Informe o APK e o SHA-256 do certificado de laboratório.'
    }
    $file = (Resolve-Path -LiteralPath $Apk).Path
    $signers = @(& $ApkSigner verify --min-sdk-version 23 --print-certs $file)
    $certificates = @($signers | Where-Object { $_ -match '^Signer #\d+ certificate SHA-256 digest:' })
    if ($LASTEXITCODE -ne 0 -or $certificates.Count -ne 1 -or $certificates[0] -notmatch "certificate SHA-256 digest:\s+$SignerSha256\s*$") {
        throw 'Assinatura inválida para Android 6 ou certificado divergente.'
    }
    $badging = @(& $Aapt dump badging $file)
    $versionPattern = "^package: name='$([regex]::Escape($Package))' versionCode='([0-9]+)'"
    $packageLine = @($badging | Where-Object { $_ -match $versionPattern })
    if ($LASTEXITCODE -ne 0 -or $packageLine.Count -ne 1) {
        throw 'O pacote no APK diverge do ID de laboratório.'
    }
    $apkVersion = [long][regex]::Match($packageLine[0],$versionPattern).Groups[1].Value
    $manifest = Invoke-TargetAdb shell dumpsys package $Package | Out-String
    $installedVersion = [regex]::Match($manifest,'\bversionCode=(\d+)')
    if ($Mode -eq 'Rollback' -and !$installedVersion.Success) {
        throw 'Nenhum pacote de bancada instalado para rollback.'
    }
    if ($installedVersion.Success -and $apkVersion -lt [long]$installedVersion.Groups[1].Value) {
        throw 'Use a revisão anterior recompilada com versionCode igual ou maior.'
    }
    $install = Invoke-TargetAdb install -r $file
    if (!(($install | Out-String) -match '\bSuccess\b')) { throw 'A instalação não retornou Success.' }
    Invoke-TargetAdb shell dumpsys package $Package | Select-String '\bversion(Name|Code)='
}

if ($Mode -eq 'Watch') {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $last = ''
    do {
        $target = Find-J7
        $current = 'Aguardando J7 USB autorizado'
        if ($target) {
            try { $current = Ensure-LabReverse }
            catch {
                if (Find-J7) { throw }
                $current = 'J7 desconectado durante a verificação'
            }
        }
        if ($last -ne $current) { Write-Output $current; $last = $current }
        Start-Sleep -Seconds 1
    } while ($timer.Elapsed.TotalSeconds -lt $WatchSeconds)
    return
}

$target = Find-J7
if (!$target) { throw 'J7 USB autorizado não encontrado.' }
switch ($Mode) {
    'Status' {
        [pscustomobject]@{
            model = 'SM-J700M'
            foreground = Read-Foreground
            reverse = @(Invoke-TargetAdb reverse --list | ForEach-Object { ($_ -split '\s+' | Select-Object -Last 2) -join ' ' } | Where-Object { $_ })
        } | ConvertTo-Json
    }
    'Open' { Start-Panel }
    'Capture' { Save-Capture }
    'Smoke' {
        Start-Panel
        $null = Save-Capture
        [pscustomobject]@{ package=$Package; foreground=$true; png=$PngPath } | ConvertTo-Json
    }
    'Install' { Install-LabApk }
    'Rollback' { Install-LabApk }
}
