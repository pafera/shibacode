# Build shibacode (release) with shibac and install it to ~\bin: shibacode.exe,
# the GUI assets (gui-dist\) and the native-window helper (shibacode-webview.exe).
# The Windows counterpart of scripts/install-macos.sh.
#
#   pwsh scripts/install-windows.ps1
#   $env:SHIBAC = 'D:\tools\shibac.exe'; pwsh scripts/install-windows.ps1
#   $env:SHIBA_PREFIX = 'D:\tools'; pwsh scripts/install-windows.ps1
#   pwsh scripts/install-windows.ps1 -NoGui   # CLI only: skip gui-dist and the helper
#
# Needs: shibac (on PATH, in $env:SHIBAC, or ~\bin\shibac.exe), Git for Windows at run
# time (the bash tool runs through its bash.exe; see src/exec/host_shell.shiba), and Node.js
# (20.19+ or 22.12+) for the GUI assets. The native window also needs $env:SHIBALANG_DIR,
# a shibalang source checkout with the WebView2 SDK fetched; see docs/windows.md.
[CmdletBinding()]
param(
    # Leave the user PATH alone.
    [switch]$NoPath,
    # Skip the GUI: no gui-dist and no native-window helper.
    [switch]$NoGui
)
$ErrorActionPreference = 'Stop'

$name = 'shibacode'
$root = Split-Path -Parent $PSScriptRoot
$prefix = if ($env:SHIBA_PREFIX) { $env:SHIBA_PREFIX } else { Join-Path $HOME 'bin' }

if (-not $IsWindows -and $PSVersionTable.PSEdition -eq 'Core') {
    throw 'not Windows; use scripts/install-macos.sh or scripts/install-linux.sh'
}
$shibac = if ($env:SHIBAC) {
    $env:SHIBAC
} elseif (Get-Command shibac -ErrorAction SilentlyContinue) {
    (Get-Command shibac).Source
} else {
    Join-Path $HOME 'bin\shibac.exe'
}
if (-not (Test-Path $shibac)) {
    throw "no shibac at $shibac (build it from https://github.com/pafera/shibalang, docs/windows.md)"
}
# The build links with clang (LLVM release archive or winget LLVM).
if (-not (Get-Command clang -ErrorAction SilentlyContinue)) {
    $llvmBin = Join-Path $env:ProgramFiles 'LLVM\bin'
    if (Test-Path (Join-Path $llvmBin 'clang.exe')) {
        $env:Path = "$llvmBin;$env:Path"
    } else {
        throw 'no clang on PATH: put the LLVM release archive''s bin on PATH (docs/windows.md)'
    }
}

Write-Host "Building $name release with $(& $shibac --version)..."
Push-Location $root
try {
    # Windows has no build sandbox (sandbox-exec/bwrap): build.shiba scripts run unsandboxed.
    & $shibac build --release --allow-unsandboxed-build
    if ($LASTEXITCODE -ne 0) { throw "shibac build failed ($LASTEXITCODE)" }
} finally {
    Pop-Location
}

$bin = Join-Path $root "target\shiba\release\$name.exe"
if (-not (Test-Path $bin)) { throw "build produced no $bin" }

New-Item -ItemType Directory -Force $prefix | Out-Null

# Install one exe into $prefix, renaming a running copy aside first: a running
# .exe cannot be overwritten or deleted, but it can be renamed. Old copies are
# removed once nothing runs them. Returns the installed path.
function Install-Exe([string]$Src, [string]$Name) {
    $dest = Join-Path $prefix $Name
    $new = Join-Path $prefix ".$Name.new"
    Copy-Item $Src $new -Force
    if (Test-Path $dest) {
        $old = Join-Path $prefix ".$Name.old.$PID"
        Move-Item $dest $old -Force
    }
    Move-Item $new $dest -Force
    Get-ChildItem $prefix -Filter ".$Name.old.*" -Force -ErrorAction SilentlyContinue | ForEach-Object {
        try { Remove-Item $_.FullName -Force -ErrorAction Stop } catch { }
    }
    return $dest
}

$dest = Install-Exe -Src $bin -Name "$name.exe"

# ---- the GUI: assets and the native-window helper ---------------------------
$installed = @("$name.exe")
if (-not $NoGui) {
    $gui = Join-Path $root 'gui'
    $haveNode = (Get-Command node -ErrorAction SilentlyContinue) -and (Get-Command npm -ErrorAction SilentlyContinue)
    if (-not $haveNode) {
        Write-Warning 'the GUI needs Node.js 20.19+ or 22.12+: https://nodejs.org (skipping gui-dist)'
    } else {
        # Rebuild when dist is missing or any frontend input is newer than it.
        $dist = Join-Path $gui 'dist'
        $index = Join-Path $dist 'index.html'
        $stale = -not (Test-Path $index)
        if (-not $stale) {
            $stamp = (Get-Item $index).LastWriteTime
            $inputs = @(
                (Join-Path $gui 'src'), (Join-Path $gui 'index.html'),
                (Join-Path $gui 'package.json'), (Join-Path $gui 'package-lock.json'),
                (Join-Path $gui 'vite.config.ts'), (Join-Path $gui 'tsconfig.json')
            ) | Where-Object { Test-Path $_ }
            foreach ($p in $inputs) {
                if (Test-Path $p -PathType Leaf) {
                    if ((Get-Item $p).LastWriteTime -gt $stamp) { $stale = $true }
                } else {
                    if (Get-ChildItem $p -Recurse -File -ErrorAction SilentlyContinue |
                        Where-Object { $_.LastWriteTime -gt $stamp } | Select-Object -First 1) {
                        $stale = $true
                    }
                }
            }
        }
        if ($stale) {
            if (-not (Test-Path (Join-Path $gui 'node_modules'))) {
                Push-Location $gui
                try {
                    & npm.cmd ci
                    if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
                } finally { Pop-Location }
            }
            Push-Location $gui
            try {
                & npm.cmd run build
                if ($LASTEXITCODE -ne 0) { throw "npm run build failed ($LASTEXITCODE)" }
            } finally { Pop-Location }
        }
        if (Test-Path $index) {
            # Replace the installed copy without deleting a folder a running host
            # may hold open: stage beside it, move the old one aside, rename in.
            $newDist = Join-Path $prefix '.gui-dist.new'
            $oldDist = Join-Path $prefix ".gui-dist.old.$PID"
            if (Test-Path $newDist) { Remove-Item $newDist -Recurse -Force }
            Copy-Item $dist $newDist -Recurse
            $live = Join-Path $prefix 'gui-dist'
            if (Test-Path $live) { Move-Item $live $oldDist -Force }
            Move-Item $newDist $live -Force
            Get-ChildItem $prefix -Filter '.gui-dist.old.*' -Force -ErrorAction SilentlyContinue | ForEach-Object {
                try { Remove-Item $_.FullName -Recurse -Force -ErrorAction Stop } catch { }
            }
            $installed += 'gui-dist\'
        } else {
            Write-Warning "the GUI assets were not built ($index missing): shibacode --gui will say how to build"
        }
    }

    # The native-window helper needs the WebView2 SDK, which the registry's webview package
    # does not carry. Build a copy of webview/ against the package in a shibalang checkout.
    $wvPkg = if ($env:SHIBALANG_DIR) { Join-Path $env:SHIBALANG_DIR 'packages\webview' } else { $null }
    if (-not $wvPkg -or -not (Test-Path (Join-Path $wvPkg 'csrc\win\WebView2.h'))) {
        Write-Warning 'the native window was not built: set SHIBALANG_DIR to a shibalang checkout and run its packages\webview\scripts\fetch-webview2-sdk.ps1 (docs/windows.md); shibacode --gui will open the browser instead'
    } else {
        $wv = Join-Path $root 'target\webview-win'
        New-Item -ItemType Directory -Force $wv | Out-Null
        Remove-Item (Join-Path $wv 'src') -Recurse -Force -ErrorAction SilentlyContinue
        Copy-Item (Join-Path $root 'webview\src') $wv -Recurse
        $pkgPath = (Resolve-Path $wvPkg).Path -replace '\\', '/'
        $toml = Get-Content (Join-Path $root 'webview\shiba.toml') -Raw
        $toml = $toml -replace '(?m)^webview = .*$', "webview = { path = `"$pkgPath`" }"
        Set-Content (Join-Path $wv 'shiba.toml') $toml -NoNewline
        Push-Location $wv
        try {
            & $shibac build --release --allow-unsandboxed-build
            if ($LASTEXITCODE -ne 0) { throw "shibac build failed in webview ($LASTEXITCODE)" }
        } finally { Pop-Location }
        $helper = Join-Path $wv 'target\shiba\release\shibacode-webview.exe'
        if (-not (Test-Path $helper)) { throw "webview build produced no $helper" }
        $helperDest = Install-Exe -Src $helper -Name 'shibacode-webview.exe'
        $installed += 'shibacode-webview.exe'
        # The helper links WebView2LoaderStatic.lib statically, so there is no
        # WebView2Loader.dll to ship beside it.
        # The WebView2 Evergreen runtime: present on Windows 11 and Windows 10 with current Edge.
        $key = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
        $key2 = 'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
        $pv = (Get-ItemProperty -Path $key -Name pv -ErrorAction SilentlyContinue).pv
        if (-not $pv) { $pv = (Get-ItemProperty -Path $key2 -Name pv -ErrorAction SilentlyContinue).pv }
        if (-not $pv -or $pv -eq '0.0.0.0') {
            Write-Warning 'the Microsoft Edge WebView2 Runtime is not installed: the native window needs it (https://developer.microsoft.com/microsoft-edge/webview2/)'
        }
        Write-Host "Installed $helperDest"
    }
}

if (-not $NoPath) {
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts = @($userPath -split ';' | Where-Object { $_ })
    if ($parts -notcontains $prefix) {
        [Environment]::SetEnvironmentVariable('Path', (($parts + $prefix) -join ';'), 'User')
        Write-Host "Added $prefix to the user PATH (new shells will see it)"
    }
}

# VERSION in src/base/version.shiba is hand-kept; check it against shiba.toml.
$want = (Select-String -Path (Join-Path $root 'shiba.toml') -Pattern '^version = "(.*)"' |
    Select-Object -First 1).Matches[0].Groups[1].Value
$got = (& $dest --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw "$dest --version failed ($LASTEXITCODE): missing DLL?" }
if ($got -ne "$name $want") {
    throw "--version says '$got', shiba.toml says ${want}: bump src/base/version.shiba"
}

$bash = @(
    $env:SHIBACODE_BASH,
    (Join-Path $env:ProgramFiles 'Git\bin\bash.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Git\bin\bash.exe')
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $bash -and -not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Warning 'Git for Windows not found: the bash tool needs its bash.exe (winget install Git.Git, or set SHIBACODE_BASH)'
}

Write-Host $got
Write-Host "Installed $dest"
Write-Host "Installed: $($installed -join ', ') in $prefix"
if (-not $NoGui -and ($installed -contains 'gui-dist\')) {
    Write-Host 'Start the GUI: shibacode --gui   (or --gui-browser for the system browser)'
}
