class ShareHtml < Formula
  include Language::Python::Shebang

  desc "Put a local HTML page online: private, commentable, on your own Cloudflare"
  homepage "https://github.com/feynnon/share-html"
  url "@URL@"
  sha256 "@SHA256@"
  license "MIT"

  depends_on "node"
  uses_from_macos "python"

  def install
    # On a Mac the system's Python, whatever pyenv or conda put first in the PATH.
    python = OS.mac? ? "/usr/bin/python3" : "/usr/bin/env python3"
    rewrite_shebang python_shebang_rewrite_info(python), "share"
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec/"bin/share"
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

    system libexec/"lib/node_modules/share-html/node_modules/.bin/wrangler", "--version"
  end
end
