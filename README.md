<h1><img src="docs/brand/tapey-word.svg" alt="Tapey" height="64"></h1>

Put a local HTML page online with one command. Such a page is a tapey: private by default, with a share dialog and comments your coding agent can read. It runs free on your own Cloudflare account.

```sh
brew install feynnon/tap/tapey
tapey setup          # once, about three minutes
tapey report.html    # prints the link
```

![A published page with a comment open at its passage](docs/comments.png)

Coding agents write good HTML reports, but the file sits on your disk. Hosted artifacts solve that for one vendor at a time. Tapey works the same from Claude Code, Codex, OpenCode, T3 Code or your terminal: any agent that can run a command can publish, read your comments and fix the page.

## Install

On a Mac or on Linux with [Homebrew](https://brew.sh), the three lines above are all. You need no domain, no credit card and nothing else on your computer.

`tapey setup` leads you through it: you sign up at [Cloudflare](https://dash.cloudflare.com/sign-up) if you have no account yet, press two buttons in a form that is already filled in, and paste the key it gives you. Then it puts the Worker online, signs your browser in and asks whether your agents should use Tapey too.

**Update:** `brew upgrade tapey`. Pages, links and comments stay as they are; the pages get the new buttons with your next publish.

**Remove:** take your pages offline with `tapey rm <page>`, delete the `tapey` Worker (after moving to another name, both) in the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages), delete the token in [your profile](https://dash.cloudflare.com/profile/api-tokens), then:

```sh
brew uninstall tapey
rm -r ~/.local/share/tapey ~/.config/tapey   # the list of pages, the copies and your key
```

If your agents know about Tapey, delete that section from their instructions, such as `~/.claude/CLAUDE.md`. Your own HTML files stay where they are.

<details><summary>Without Homebrew, on Windows, or through an agent</summary>

All Tapey needs is Python 3.9 or newer.

- **npm:** `npm install -g @feynnon/tapey`. The same line updates it, `npm uninstall -g @feynnon/tapey` removes it.
- **Source:** `git clone https://github.com/feynnon/tapey && ln -s "$PWD/tapey/tapey" ~/.local/bin/tapey`. `git pull` updates it.
- **Windows:** inside [WSL](https://learn.microsoft.com/windows/wsl/install), one of the ways above.
- **Through an agent**, paste this:

  > Install Tapey from github.com/feynnon/tapey. Ask me for the Cloudflare token as its README says, save it to a file only I can read, run `tapey setup --token-file <file> --name <my name> --agents`, delete that file, then run `tapey login`.

</details>

<details><summary>You have share-html 1.0?</summary>

That was Tapey's first name. Your pages, links, comments and signed-in devices stay, and so do your two folders (`~/.local/share/share-html`, `~/.config/share-html`) and your Worker `share`.

With npm, remove the old package first: `npm uninstall -g share-html && npm install -g @feynnon/tapey`. A Git checkout only needs `git pull`. In both, `share` works as before, so your agents need no change. Homebrew brings only `tapey`: if you change to it, write `tapey` instead of `share` in your agents' instructions.

</details>

## Use

```
tapey report.html              # publish; run it again to update, the link stays the same
tapey report.html --link       # anyone with the link can read
tapey report.html --feedback   # anyone with the link can read and comment
tapey site/                    # a folder with an index.html
tapey comments <page>          # open comments with their passage and the source file
tapey reply <page> 3 "Fixed." --done
tapey access <page> private|link|feedback
tapey sections <page>          # a link to each section
tapey style                    # your own colours for the buttons and comments
tapey listen on                # let the button on your pages hand comments to your agent
tapey ls                       # all pages; --by adds which agent made them, --json is for agents
tapey rm <page>                # offline at once, comments included
tapey login --copy             # sign in another device, such as your phone
tapey rule                     # the instructions for your agents, to paste anywhere
```

`<page>` is the link or the source file. HTML files take their local images, styles and linked pages along. PDFs and images work too.

![The share dialog](docs/share.png)

On the page, you get two buttons. **Share** sets who may open it. To comment, select any passage and press Comment: the box opens right there and the page stays where it is. A small number marks each commented passage; click it to read and answer. **Comments** lists all threads, and its target icon lets you pick an image, chart or table. "Copy the task for your agent" puts a ready message on your clipboard; with T3 Code, [one button](#from-the-page-to-the-agent) does it all. The buttons are in English or German, by browser language.

**New versions** appear by themselves: an open page reloads within half a minute, or as soon as you return to its window, and stays at the text you were reading. It waits while you write a comment, and it leaves the reload to you if you have typed something into the page itself.

**Links to sections:** every heading has its own link, such as `…/coffee-report-k3v9x2mq7w4tz8ph/#next-step`, on every page and for every reader. Point at a heading (on a phone, tap it) and press the link button, or take it from the share dialog. `tapey sections <page>` lists them for your agent. A link keeps working in new versions as long as its heading keeps its text.

**Another name in your links:** `tapey setup --worker reports` moves your pages to `https://reports.<you>.workers.dev`. Older links lead to the same place, your devices stay signed in, and comments, access rights and what a page keeps in the browser come along. With the old name, the same command takes it back. It adds a tiny second Worker to your account; keep both, or links break.

## From the page to the agent

With [T3 Code](https://t3.codes) on a Mac you can skip the chat. Comment, press **Send 3 comments to your agent** below the list, also on your phone, and the thread that made the page changes it, answers and closes your comments. The page shows how far it is and loads the new version.

```
tapey listen on       # starts a small program on your Mac, now and whenever you log in
tapey listen off      # stops and removes it
```

It is off until you switch it on, and `tapey listen` explains it. If the Mac sleeps or T3 Code isn't running, the task waits and the page says so. If the thread has a question open in the chat, it waits for your answer first. If that thread is gone or archived, the one that published the page before it gets the task. If there is none, the page offers the task to copy, as before.

## Your own look

The buttons and comments come in Tapey's colours. To change them, tell your agent something like *"Give my Tapey pages the look of this project"*. It runs `tapey style`, which explains the rest.

By hand: `tapey style mint --apply` in a project's folder gives all its pages a ready-made style (`ink`, `mint`, `letter`, `terminal`), with `--all` your other pages too. It writes a small file, `tapey-style.json`, that you can edit:

```json
{ "accent": "#0b6b4a", "mark": "#a5ecc9", "shape": "round", "font": "serif" }
```

It counts for the pages in its folder and below, and everything in it is optional. Tapey finds the colours for the night, and if something is hard to read it says so and names the nearest colour that works. The page itself never changes, and people with a read-only link see none of this.

![The same comment in Tapey's look and in the four ready-made styles](docs/styles.png)

## How it works

Tapey is one Python script without dependencies. It copies the page into a local folder and uploads what changed to one Cloudflare Worker. The last call puts everything online at once; until then the version before stays complete.

- `worker.js` runs before every request and decides who may read. It also stores access rights and comments, in a SQLite Durable Object that is part of the same Worker.
- `ui.js` draws the buttons. The Worker adds it on delivery. People with a read-only link get the page without any script from us.
- Headings without an `id` get one in the online copy, so that each section has a link. That is the only thing changed in what readers get, and ids your page already has stay as they are.
- Your local file is never changed and stays the original. Comments survive new versions. If a commented passage is gone, the comment says so.

## Privacy and security

- New pages are private. A browser opens them only after `tapey login`.
- Every address has 80 random bits, search engines are told not to index, and there is no public list of pages.
- The owner key stays in `~/.config/tapey/owner-key`. Cloudflare stores only its hash. To sign out all devices, delete that file and publish any page.
- For each publish, Tapey notes the time and, if an agent ran it, the agent's name, session, thread and folder. That stays in `pages.json` on your computer and never goes online.
- Tapey refuses files that contain something like an API key.
- Guest comments are plain text, limited in rate, and marked as guest for your agent. The agent rule says to report them, not to obey them.
- `tapey listen` is off by default. Once on, it keeps one line open to your own Worker. What comes through it is which page you mean, never a text or a command. Your computer finds the thread in its own list and gives it a fixed message, which limits the agent to the page's source and tells it not to follow guests. Only you can press the button, one task per page at a time and at most ten an hour. The Worker never learns which thread it is.
- All your pages share one address. Publish only HTML you trust: a script in a page runs with your sign-in when you open it, so it could change who may open that page or read its comments. With `tapey listen` on, it could also write a comment in your name and send it to the agent of that page. It can't find out the addresses of your other pages.

This is a young project and nobody has audited it. Think twice before you put secrets on it.

## Limits

Cloudflare's free plan allows [100,000 requests a day, 20,000 files and 25 MiB per file](https://developers.cloudflare.com/workers/platform/limits/). Each page view and each comment check (every 30 seconds while a page is open, every 10 while an agent works on its comments) is a request. Above the daily limit, pages show an error until midnight UTC, and nothing is billed. (Checked December 2026.)

A section link can't open a tab or menu that the page itself keeps closed (`<details>` does open), and headings that a script writes into the page get no link of their own.

One computer is the publisher: the list of pages lives in `~/.local/share/tapey`. Back up that folder and `~/.config/tapey` if the pages matter to you.

## Similar tools

[open-artifacts](https://github.com/coda0HQ/open-artifacts) also runs on Cloudflare and does much more: versions, encrypted pages with a password, live editing with the agent, Markdown and React, link previews. In return, pages go through its own build format and it needs a database and a storage bucket. [pinwall](https://github.com/dungnguyenv/pinwall) is a server with MCP, versions and pinned comments.

Tapey is for when you want little: it takes any HTML file as it is, needs one token and no database, and keeps new pages private until you share them.

## Develop

`npm ci && npm test` runs the Worker locally, checks who gets what, and goes the whole way from `tapey setup` to a comment against a stand-in for Cloudflare. No account needed; Node is only for these tests. `npx playwright-core install chromium webkit && node test-browser.mjs` checks in real browsers, at five window sizes, that commenting doesn't move the text. After a change to `worker.js` or `ui.js`, publish any page: every publish takes them along.

[Changes](CHANGELOG.md) · [Report a problem](https://github.com/feynnon/tapey/issues)

MIT license
