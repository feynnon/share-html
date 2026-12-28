# share-html

Put a local HTML page online with one command. Private by default, with a share dialog and comments your coding agent can read. It runs free on your own Cloudflare account.

```sh
brew install feynnon/tap/share-html
share setup          # once, about three minutes
share report.html    # prints the link
```

![A published page with a comment open at its passage](docs/comments.png)

Coding agents write good HTML reports, but the file sits on your disk. Hosted artifacts solve that for one vendor at a time. `share` works the same from Claude Code, Codex, OpenCode, T3 Code or your terminal: any agent that can run a command can publish, read your comments and fix the page.

## Install

On a Mac or on Linux with [Homebrew](https://brew.sh), the three lines above are all. You need no domain, no credit card and nothing else on your computer.

`share setup` leads you through it: you sign up at [Cloudflare](https://dash.cloudflare.com/sign-up) if you have no account yet, press two buttons in a form that is already filled in, and paste the key it gives you. Then it puts the Worker online, signs your browser in and asks whether your agents should use `share` too.

**Update:** `brew upgrade share-html`. Pages, links and comments stay as they are; the pages get the new buttons with your next publish.

**Remove:** take your pages offline with `share rm <page>`, delete the `share` Worker in the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages), delete the token in [your profile](https://dash.cloudflare.com/profile/api-tokens), then:

```sh
brew uninstall share-html
rm -r ~/.local/share/share-html ~/.config/share-html   # the list of pages, the copies and your key
```

If your agents know about `share`, delete that section from their instructions, such as `~/.claude/CLAUDE.md`. Your own HTML files stay where they are.

<details><summary>Without Homebrew, on Windows, or through an agent</summary>

All `share` needs is Python 3.9 or newer.

- **npm:** `npm install -g github:feynnon/share-html`. The same line updates it, `npm uninstall -g share-html` removes it.
- **Source:** `git clone https://github.com/feynnon/share-html && ln -s "$PWD/share-html/share" ~/.local/bin/share`. `git pull` updates it.
- **Windows:** inside [WSL](https://learn.microsoft.com/windows/wsl/install), one of the ways above.
- **Through an agent**, paste this:

  > Install share-html from github.com/feynnon/share-html. Ask me for the Cloudflare token as its README says, save it to a file only I can read, run `share setup --token-file <file> --name <my name> --agents`, delete that file, then run `share login`.

</details>

## Use

```
share report.html              # publish; run it again to update, the link stays the same
share report.html --link       # anyone with the link can read
share report.html --feedback   # anyone with the link can read and comment
share site/                    # a folder with an index.html
share comments <page>          # open comments with their passage and the source file
share reply <page> 3 "Fixed." --done
share access <page> private|link|feedback
share sections <page>          # a link to each section
share ls
share rm <page>                # offline at once, comments included
share login --copy             # sign in another device, such as your phone
share rule                     # the instructions for your agents, to paste anywhere
```

`<page>` is the link or the source file. HTML files take their local images, styles and linked pages along. PDFs and images work too.

![The share dialog](docs/share.png)

On the page, you get two buttons. **Share** sets who may open it. To comment, select any passage and press Comment: the box opens right there and the page stays where it is. A small number marks each commented passage; click it to read and answer. **Comments** lists all threads, and its target icon lets you pick an image, chart or table. "Copy the task for your agent" puts a ready message on your clipboard. The buttons are in English or German, by browser language.

**New versions** appear by themselves: an open page reloads within half a minute, or as soon as you return to its window, and stays at the text you were reading. It waits while you write a comment, and it leaves the reload to you if you have typed something into the page itself.

**Links to sections:** every heading has its own link, such as `…/coffee-report-k3v9x2mq7w4tz8ph/#next-step`, on every page and for every reader. Point at a heading (on a phone, tap it) and press the link button, or take it from the share dialog. `share sections <page>` lists them for your agent. A link keeps working in new versions as long as its heading keeps its text.

## How it works

`share` is one Python script without dependencies. It copies the page into a local folder and uploads what changed to one Cloudflare Worker. The last call puts everything online at once; until then the version before stays complete.

- `worker.js` runs before every request and decides who may read. It also stores access rights and comments, in a SQLite Durable Object that is part of the same Worker.
- `ui.js` draws the buttons. The Worker adds it on delivery. People with a read-only link get no script from us.
- Headings without an `id` get one in the online copy, so that each section has a link. That is the only thing changed in what readers get, and ids your page already has stay as they are.
- Your local file is never changed and stays the original. Comments survive new versions. If a commented passage is gone, the comment says so.

## Privacy and security

- New pages are private. A browser opens them only after `share login`.
- Every address has 80 random bits, search engines are told not to index, and there is no public list of pages.
- The owner key stays in `~/.config/share-html/owner-key`. Cloudflare stores only its hash. To sign out all devices, delete that file and publish any page.
- `share` refuses files that contain something like an API key.
- Guest comments are plain text, limited in rate, and marked as guest for your agent. The agent rule says to report them, not to obey them.
- All your pages share one address. Publish only HTML you trust: a script in a page runs with your sign-in when you open it, so it could change who may open that page or read its comments. It can't find out the addresses of your other pages.

This is a young project and nobody has audited it. Think twice before you put secrets on it.

## Limits

Cloudflare's free plan allows [100,000 requests a day, 20,000 files and 25 MiB per file](https://developers.cloudflare.com/workers/platform/limits/). Each page view and each comment check (every 30 seconds while a page is open) is a request. Above the daily limit, pages show an error until midnight UTC, and nothing is billed. (Checked December 2026.)

A section link can't open a tab or menu that the page itself keeps closed (`<details>` does open), and headings that a script writes into the page get no link of their own.

One computer is the publisher: the list of pages lives in `~/.local/share/share-html`. Back up that folder and `~/.config/share-html` if the pages matter to you.

## Similar tools

[open-artifacts](https://github.com/coda0HQ/open-artifacts) also runs on Cloudflare and does much more: versions, encrypted pages with a password, live editing with the agent, Markdown and React, link previews. In return, pages go through its own build format and it needs a database and a storage bucket. [pinwall](https://github.com/dungnguyenv/pinwall) is a server with MCP, versions and pinned comments.

share-html is for when you want little: it takes any HTML file as it is, needs one token and no database, and keeps new pages private until you share them.

## Develop

`npm ci && npm test` runs the Worker locally, checks who gets what, and goes the whole way from `share setup` to a comment against a stand-in for Cloudflare. No account needed; Node is only for these tests. `npx playwright-core install chromium webkit && node test-browser.mjs` checks in real browsers, at five window sizes, that commenting doesn't move the text. After a change to `worker.js` or `ui.js`, publish any page: every publish takes them along.

[Changes](CHANGELOG.md) · [Report a problem](https://github.com/feynnon/share-html/issues)

MIT license
