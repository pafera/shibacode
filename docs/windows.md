# shibacode on Windows

For Windows 10 or 11, x64.

## Tools

1. Build and install `shibac` as
   [its Windows guide](https://github.com/pafera/shibalang/blob/main/docs/windows.md)
   describes. There is no Windows download yet. Keep the shibalang checkout: the native
   window needs it.
2. Install OpenSSL, Git for Windows and Node.js:

   ```powershell
   winget install Git.Git pkgconf.pkgconf ShiningLight.OpenSSL.Dev OpenJS.NodeJS.LTS
   ```

   If you install OpenSSL after `shibac`, run shibalang's `install-windows.ps1` again. It
   writes the `openssl.pc` file that the build needs.

The agent's `bash` tool runs through Git's `bash.exe`. `SHIBACODE_BASH` names another one.

## The WebView2 SDK

The native window needs two SDK files that are not in the package registry. Fetch them
into your shibalang checkout once:

```powershell
$env:SHIBALANG_DIR = 'C:\src\shibalang'
pwsh $env:SHIBALANG_DIR\packages\webview\scripts\fetch-webview2-sdk.ps1 -Version 1.0.4402.50 -Sha512 '424rmGU0W+m74G3HM6s+MvPDZa8hGdIsU87vRgVDkzKg67q5Hp2t7quzdEXWqh1KkofUHkcgwHj2dZts1fDR0Q=='
```

Without them, `shibacode --gui` opens your browser instead. The window also needs the
Microsoft Edge WebView2 Runtime, which Windows 11 and Windows 10 with a current Edge
have.

## Build and install

In PowerShell 7, from the shibacode checkout:

```powershell
pwsh scripts\install-windows.ps1          # program, interface files and native window
pwsh scripts\install-windows.ps1 -NoGui   # terminal program only
pwsh scripts\install-windows.ps1 -NoPath  # do not change PATH
```

The files go to `%USERPROFILE%\bin`, or to `$env:SHIBA_PREFIX`. Open a new terminal and
run `shibacode --doctor`.

To build by hand, pass `--allow-unsandboxed-build`. Windows has no sandbox for build
scripts:

```powershell
shibac build --release --allow-unsandboxed-build
```

## Limits

- There is no sandbox for the agent's shell commands. `sandbox_container_image` in the
  [configuration](config-reference.md) runs them in a container instead.
- The local voice engine has no Windows build.
- The terminal pane runs PowerShell, or `cmd.exe` if there is none.
  `SHIBACODE_TERMINAL_SHELL` names another shell.
- Some tests need a POSIX shell or symbolic links and are skipped or fail. Compare with
  a run on `main`.

## Problems

| Message | What to do |
|---|---|
| `no clang on PATH` | open a new terminal, or add LLVM's `bin` to `PATH` |
| `pkg-config --cflags openssl failed` | install OpenSSL, then run shibalang's `install-windows.ps1` again |
| running scripts is disabled | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| SmartScreen warns about `shibacode-webview.exe` | the file is not signed; you built it yourself |
