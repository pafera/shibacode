# The Windows installer, end to end: scripts/install-windows.ps1 into a throwaway prefix.
#
#   pwsh -NoProfile -File scripts/test_install_windows.ps1
#
# The installer reads $env:SHIBA_PREFIX (its install directory), so the test points it at a
# temp dir and runs the real installer with -NoPath (leave the user PATH alone) and -NoGui
# (no npm, no WebView2 helper). Then it checks the binary landed there and runs --version.
#
# It builds the release binary, so it is slow on a cold tree and near-free on a warm one.
$ErrorActionPreference = 'Stop'

if (-not $IsWindows -and $PSVersionTable.PSEdition -eq 'Core') {
    throw 'not Windows; the installer is Windows-only'
}

$root = Split-Path -Parent $PSScriptRoot
$installer = Join-Path $PSScriptRoot 'install-windows.ps1'
if (-not (Test-Path $installer)) { throw "missing $installer" }

$scratch = Join-Path ([System.IO.Path]::GetTempPath()) ("shibacode-install-test-" + [guid]::NewGuid().ToString('N'))
$prefix = Join-Path $scratch 'bin'
New-Item -ItemType Directory -Force $prefix | Out-Null
$savedPrefix = $env:SHIBA_PREFIX
$savedPath = $env:Path
try {
    $env:SHIBA_PREFIX = $prefix
    Write-Host "test_install_windows: installing into $prefix"
    & $installer -NoPath -NoGui
    if ($LASTEXITCODE -ne 0) { throw "install-windows.ps1 failed ($LASTEXITCODE)" }

    $exe = Join-Path $prefix 'shibacode.exe'
    if (-not (Test-Path $exe)) { throw "the installer left no shibacode.exe in $prefix" }
    $version = (& $exe --version | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw "$exe --version failed ($LASTEXITCODE): missing DLL?" }
    if ($version -notmatch '^shibacode \d+\.\d+\.\d+') {
        throw "--version said '$version', expected 'shibacode <x.y.z>'"
    }
    # -NoPath: the test must not have touched the user's PATH.
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if ($userPath -and ($userPath -split ';') -contains $prefix) {
        throw '-NoPath still added the prefix to the user PATH'
    }
    Write-Host "test_install_windows: ok ($version)"
} finally {
    $env:SHIBA_PREFIX = $savedPrefix
    $env:Path = $savedPath
    Remove-Item $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
