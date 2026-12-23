# Homebrew formula for shibacode, for a tap repository.
#
# It installs the release tarballs that `scripts/release.sh` builds. To publish:
#
#   1. Create the repository `homebrew-shibacode` under the same owner.
#   2. Copy this file there as `Formula/shibacode.rb`.
#   3. Fill in `version` and the `sha256` values. `sh scripts/release.sh --formula <version>`
#      prints the filled file from `dist/*.sha256`; a triple with no tarball keeps
#      REPLACE_WITH_SHA256_FROM_THE_RELEASE.
#
# Users then run `brew tap <owner>/shibacode` and `brew install shibacode`.
# There is no source build here: `scripts/install-macos.sh` and `scripts/install-linux.sh` do that.
class Shibacode < Formula
  desc "Terminal coding agent for llama-server and any OpenAI-compatible endpoint"
  homepage "https://github.com/pafera/shibacode"
  license "GPL-3.0-or-later"
  # Kept in step with the git tag of the release.
  version "REPLACE_WITH_VERSION"

  on_macos do
    on_arm do
      url "https://github.com/pafera/shibacode/releases/download/v#{version}/shibacode-aarch64-apple-darwin.tar.gz"
      sha256 "REPLACE_WITH_SHA256_FROM_THE_RELEASE"
    end
    on_intel do
      url "https://github.com/pafera/shibacode/releases/download/v#{version}/shibacode-x86_64-apple-darwin.tar.gz"
      sha256 "REPLACE_WITH_SHA256_FROM_THE_RELEASE"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/pafera/shibacode/releases/download/v#{version}/shibacode-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "REPLACE_WITH_SHA256_FROM_THE_RELEASE"
    end
    on_intel do
      url "https://github.com/pafera/shibacode/releases/download/v#{version}/shibacode-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "REPLACE_WITH_SHA256_FROM_THE_RELEASE"
    end
  end

  def install
    # The tarball unpacks to `shibacode-<target>/` holding the binary, README
    # and LICENSE. The GPL requires the licence travel with the program, so it
    # is installed rather than discarded.
    stage = Dir["shibacode-*"].first || "."
    bin.install "#{stage}/shibacode"
    # The GUI host launches this helper from beside the CLI, and reads its
    # `gui-dist` assets from `share/shibacode/gui-dist` (the same lookup
    # install-macos.sh satisfies); without both, `--gui` exits with
    # "GUI assets not found".
    bin.install "#{stage}/shibacode-webview"
    # `install` on a directory creates the target and copies the contents into
    # it, so this lands at share/shibacode/gui-dist/index.html — the second
    # place --gui looks, after <exe dir>/gui-dist.
    (share/"shibacode").install "#{stage}/gui-dist"
    doc.install "#{stage}/README.md"
    (share/"licenses/shibacode").install "#{stage}/LICENSE", "#{stage}/THIRD-PARTY-NOTICES.md"
  end

  def caveats
    <<~EOS
      shibacode needs a model endpoint. The default is a local llama-server:

        llama-server -m <model>.gguf --jinja --port 8080

      or point it at a hosted provider with `--server-url` / `/provider`.

      shibacode is free software under the GNU GPL v3 or later. Run
      `shibacode --license` for the notice, or see
      #{share}/licenses/shibacode/LICENSE.
    EOS
  end

  test do
    # Both must work without a config file, a model, or a network.
    assert_match "shibacode", shell_output("#{bin}/shibacode --version")
    assert_match "GNU General Public License", shell_output("#{bin}/shibacode --license")
    assert_predicate bin/"shibacode-webview", :exist?
    assert_predicate share/"shibacode/gui-dist", :directory?
  end
end
