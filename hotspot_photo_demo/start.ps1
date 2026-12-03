param(
    [switch] $ShowViewKey,
    [switch] $AllowPages,
    [string] $PagesOrigin = 'https://returndmutc-ui.github.io'
)

$ErrorActionPreference = 'Stop'
$port = 8768
$ip = Get-NetIPAddress -InterfaceAlias 'WLAN' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred' } |
    Select-Object -First 1 -ExpandProperty IPAddress
if (!$ip) {
    if (!$AllowPages) { throw '请先将电脑连接到手机热点，再启动照片接收端。' }
    $ip = '127.0.0.1'
}
if ($AllowPages) {
    $originUri = $null
    if (![Uri]::TryCreate($PagesOrigin, [UriKind]::Absolute, [ref] $originUri) -or
        $originUri.Scheme -ne 'https' -or $originUri.UserInfo -or
        $originUri.Query -or $originUri.Fragment -or $originUri.AbsolutePath -ne '/') {
        throw 'PagesOrigin 应为 HTTPS 网站来源，例如 https://用户名.github.io。'
    }
    $PagesOrigin = $originUri.GetLeftPart([UriPartial]::Authority)
}

$stateDir = Join-Path $env:LOCALAPPDATA 'BalconyPhotoDemo'
$stateFile = Join-Path $stateDir 'keys.clixml'
if (!(Test-Path -LiteralPath $stateFile)) {
    New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
    @{
        Upload = ConvertTo-SecureString ([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()) -AsPlainText -Force
        View = ConvertTo-SecureString ([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()) -AsPlainText -Force
    } | Export-Clixml -LiteralPath $stateFile
}
$keys = Import-Clixml -LiteralPath $stateFile
$viewKey = [System.Net.NetworkCredential]::new('', $keys.View).Password
$listener = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
if ($listener) {
    $process = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $listener.OwningProcess)
    if ($listener.LocalAddress -ne $ip -or !$process.CommandLine.Contains((Join-Path $PSScriptRoot 'receiver.py'))) {
        throw '8768 端口已被占用，或接收端还在使用之前的热点 IP。请先关闭旧接收端。'
    }
    if ($AllowPages) {
        $viewer = Get-NetTCPConnection -State Listen -LocalPort 8769 -ErrorAction SilentlyContinue
        if (!$viewer -or $viewer.LocalAddress -ne '127.0.0.1' -or $viewer.OwningProcess -ne $listener.OwningProcess) {
            throw '当前接收端尚未启用只读查看端口。请关闭旧接收端，再使用 -AllowPages 启动。'
        }
    }
} else {
    $python = py -3 -c 'import sys; print(sys.executable)'
    if ($LASTEXITCODE -ne 0) { throw '无法找到 Python 3。' }
    $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = $python
    $startInfo.ArgumentList.Add((Join-Path $PSScriptRoot 'receiver.py'))
    $startInfo.WorkingDirectory = $PSScriptRoot
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.Environment['PHOTO_BIND'] = $ip
    $startInfo.Environment['PHOTO_PORT'] = [string] $port
    $startInfo.Environment['PHOTO_UPLOAD_TOKEN'] = [System.Net.NetworkCredential]::new('', $keys.Upload).Password
    $startInfo.Environment['PHOTO_VIEW_TOKEN'] = $viewKey
    if ($AllowPages) {
        $startInfo.Environment['PHOTO_ALLOWED_ORIGIN'] = $PagesOrigin
        $startInfo.Environment['PHOTO_VIEW_PORT'] = '8769'
    }
    [System.Diagnostics.Process]::Start($startInfo) | Out-Null
}
Write-Host "照片接收页  http://${ip}:${port}/"
if ($AllowPages) { Write-Host '只读照片页  http://127.0.0.1:8769/' }
if ($ip -eq '127.0.0.1') { Write-Host '当前为本机测试。连接手机热点后，请重启接收端以使用新的热点 IP。' }
if ($ShowViewKey) { Write-Host "查看密钥  $viewKey" }
