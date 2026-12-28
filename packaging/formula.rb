class ShareHtml < Formula
  include Language::Python::Shebang

  desc "Put a local HTML page online: private, commentable, on your own Cloudflare"
  homepage "https://github.com/feynnon/share-html"
  url "@URL@"
  sha256 "@SHA256@"
  license "MIT"

  uses_from_macos "python"

  def install
    # On a Mac the system's Python, whatever pyenv or conda put first in the PATH.
    python = OS.mac? ? "/usr/bin/python3" : "/usr/bin/env python3"
    rewrite_shebang python_shebang_rewrite_info(python), "share"
    libexec.install "share", "worker.js", "ui.js", "agent-rule.md", "package.json"
    bin.install_symlink libexec/"share"
  end

  def caveats
    <<~EOS
      Set it up once, in about three minutes:
        share setup
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/share --version")
    (testpath/"page.html").write "<title>Hello</title><h1>Hello</h1>"
    assert_match "run: share setup", shell_output("#{bin}/share page.html 2>&1", 1)

    # Gets as far as the first call to Cloudflare, so all files are in place.
    conf = testpath/".config/share-html"
    conf.mkpath
    (conf/"account.json").write '{"id":"none","host":"none.invalid"}'
    (conf/"cloudflare-token").write "none"
    ENV["CLOUDFLARE_API_BASE_URL"] = "http://localhost:1"
    assert_match "can't reach Cloudflare", shell_output("#{bin}/share page.html 2>&1", 1)
  end
end
