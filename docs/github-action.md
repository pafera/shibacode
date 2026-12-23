# GitHub Action

`action.yml` at the repo root is a composite action that downloads the release
binary matching the runner's OS/arch (from `RELEASE_REPO`, default
`pafera/shibacode`), verifies its published
`.sha256`, runs it headlessly with `--result-format json`, and exposes the
resulting `RunVerdict` JSON as an output — the same shape
[the manual](./manual.md#headless-and-ci)'s headless/CI section describes.

The download is refused, not merely warned about, when the `.sha256` is
missing or does not match: the next step executes the binary.

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `prompt` | *(required unless `review-pr`)* | Passed to `shibacode --headless -p`. |
| `review-pr` | *(unset)* | PR number to review instead of a prompt (`--review-pr`). |
| `post-review` | `false` | With `review-pr`, post the review via `gh api` (`--post`) instead of printing it. Needs a token with pull-request write access. |
| `version` | `latest` | Release tag to install. Must carry its leading `v` (e.g. `v0.4.7`); `latest` resolves through the `releases/latest/download` redirect. |
| `server-url` | *(unset)* | Provider base URL (`--server-url`). |
| `model` | *(unset)* | Model name (`--model`). |
| `sandbox` | `true` | Adds `--sandbox` (OS-level command confinement). |
| `working-directory` | `github.workspace` | `--cwd`. |
| `extra-args` | *(empty)* | Additional raw flags, split on whitespace. There is no quoting and no globbing: `--allow git*` passes a literal `git*`, so a glob pattern reaches shibacode intact but a flag with a space in its value cannot be expressed. |

## Outputs

| Output | Meaning |
| --- | --- |
| `result` | The raw verdict JSON object (the run's last stdout line). With `review-pr` it is the review payload, which is pretty-printed and may span several lines; `final-message` is empty in that mode. |
| `ok` | `"true"`/`"false"`, the verdict's `ok` field. |
| `final-message` | The agent's final assistant message, if any. |

## Example: PR-comment workflow

```yaml
name: shibacode review
on:
  pull_request:

jobs:
  review:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@v4

      - name: Run shibacode
        id: shibacode
        uses: pafera/shibacode@main
        with:
          prompt: >-
            Review this diff for correctness bugs only. Reply with a short
            markdown bullet list, or "No issues found." if there are none.
          server-url: https://openrouter.ai/api/v1
          model: deepseek/deepseek-chat
        env:
          # The binary reads this when no key is stored for the provider. It is
          # the only route that works in CI, where there is no keyring and no
          # config.toml. `LLAMA_API_KEY` also works, for workflows written
          # against older versions of this page.
          SHIBACODE_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}

      - name: Post PR comment
        if: always()
        uses: actions/github-script@v7
        env:
          FINAL_MESSAGE: ${{ steps.shibacode.outputs.final-message }}
        with:
          script: |
            // Via env: model output interpolated into the script would run as code.
            const body = process.env.FINAL_MESSAGE || 'shibacode produced no message.';
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body,
            });
```

A headless run has no human to answer an approval prompt, so anything the
model's commands need that is not covered by `--sandbox` or `extra-args`
`--allow`/`--deny` patterns is denied automatically rather than hanging — see
[the manual](./manual.md#headless-and-ci).

## Testing the action without a release

`sh scripts/test_action.sh` builds a local tarball, serves it over
`file://`, and runs the action's install and run steps against a fake LLM
(`tests/e2e/fakellm`), asserting `ok=true` and a non-empty `final-message`
in `GITHUB_OUTPUT`. That is the `SHIBACODE_DOWNLOAD_URL` override's only
purpose; the checksum check applies to it too.
