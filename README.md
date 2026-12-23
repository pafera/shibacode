# shibacode

shibacode is an AI coding agent. It reads and edits your code, runs commands and
tests, and asks before it does something you did not allow. Use it in the
terminal, in a desktop window, inside an editor, or in scripts and CI.

It is written in [shiba](https://github.com/pafera/shibalang), a compiled systems
language. This is a pre-1.0 release: settings and file formats can change.

## Features

- **Your choice of model.** Any OpenAI-compatible endpoint, a local
  `llama-server`, or Anthropic's own API. OpenRouter, DeepSeek, Azure, Bedrock,
  Vertex, GitHub Models and Copilot have built-in support.
- **Permissions.** Rules for commands and files, approval of single edits, and an OS
  sandbox for shell commands (`sandbox-exec` on macOS, `bwrap` or Landlock on
  Linux).
- **Plan mode, `/goal` and `/task`.** Research first, then let the agent work in its
  own git worktree with an acceptance test.
- **Subagents and background jobs.**
- **Undo.** `/undo` and `/redo` restore the files of a turn. Sessions can be resumed,
  searched and branched.
- **Language servers, MCP servers, hooks, skills and custom commands.**
- **Spend caps** per day and month.
- **Headless mode** with JSON events and JSON-schema output, and a
  [GitHub Action](docs/github-action.md).
- **Voice input**, with a provider or [on your computer](docs/voice.md).

## Install

You need `shibac` 0.2.2 or later, the shiba compiler. Get it from the
[shibalang releases](https://github.com/pafera/shibalang/releases) and put it on your
`PATH`. Its README lists what it needs: a C compiler and LLVM 23.1. shibacode also needs:

- git, and OpenSSL with its headers (`brew install openssl@4` on macOS);
- on Linux, libclang (`apt install libclang-dev`);
- Node.js 20.19+ or 22.12+ for the desktop window. The terminal program does not need it.

Then run the script for your system from a clone of this repository:

```sh
git clone https://github.com/pafera/shibacode
cd shibacode
sh scripts/install-macos.sh     # ~/bin and /Applications/ShibaCode.app
bash scripts/install-linux.sh   # ~/bin, terminal program only
```

On Windows, see [docs/windows.md](docs/windows.md).

## Quick start

```sh
cd your-project
shibacode --server-url https://api.deepseek.com --model deepseek-chat
```

Run `/provider` in the app to store your API key. It goes to the system keychain
if there is one. After that, plain `shibacode` is enough. Type a request and press
Enter; `/help` lists the commands and keys.

```sh
shibacode --doctor                    # check the provider, key, git and tools
shibacode --gui                       # desktop window
shibacode --gui-browser               # the same interface in your browser
shibacode -p "explain src/main.c"     # one answer, then exit
```

With no `--server-url`, shibacode talks to `http://localhost:8080`, the default address
of `llama-server`.

## Platforms

| | Terminal | Desktop window | Command sandbox |
|---|---|---|---|
| macOS | yes | yes | `sandbox-exec` |
| Linux | yes | `--gui-browser` only | `bwrap` or Landlock |
| Windows 10/11 | yes | yes, with an extra build step | none, or a container image |

macOS is the main development platform.

## Documentation

- [User manual](docs/manual.md)
- [Configuration reference](docs/config-reference.md)
- [All documentation](docs/README.md)

## Build and test

```sh
shibac build --release        # target/shiba/release/shibacode
shibac test
npm --prefix gui ci && npm --prefix gui run build
(cd webview && shibac build --release)   # the native window, macOS and Windows
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains the full test gate and how to send a
change. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the code.

## Licence

GPL-3.0-or-later; see [LICENSE](LICENSE). Third-party parts are listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
