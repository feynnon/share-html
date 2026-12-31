# Changes

## 1.4.0 (2026-12-31)

- **From the page to the agent with one button:** comment on a page, press "Send 3 comments to your agent", also on your phone, and the T3 Code thread that made the page works them in. The page shows how far it is. For this a small program runs on your Mac: `tapey listen on` starts it, `tapey listen off` removes it, and without it nothing changes.
- **Publishing is faster,** and stays so with many pages: Tapey reads only the page that changed, no longer all of them, and asks Cloudflare two things at once.
- **See which agent made which page:** Tapey now notes for each publish when it was and which agent, session and T3 Code thread it came from. `tapey ls --by` shows it, `tapey ls --json` has everything for your agent. It stays on your computer and begins with your next publish.
- **Fewer pages about the same thing:** when an agent makes a new page although its thread or session already has some, the command names them and says how to continue one. The rule for agents says so too: one page per topic. If your agents have the rule already, replace it with what `tapey rule` prints.

## 1.3.0 (2026-12-30)

- **Another name in your links:** `tapey setup --worker <name>` moves your pages to `https://<name>.….workers.dev`, for example from `share.` to `tapey.`. Older links lead to the same place, also to a section. Access rights, comments and signed-in devices stay, and so does what your pages keep in the browser. The same command with the old name takes it back. Until now `--worker` put an empty second copy online on an existing installation.

## 1.2.1 (2026-12-30)

- **Esc cancels:** the Cancel button of a comment now shows its key, and Esc works from everywhere in the box. A comment you began at a passage is still there when you open the box again.
- **On npm:** `npm install -g @feynnon/tapey` installs and updates it. If you installed it from GitHub with npm, remove that one first: `npm uninstall -g tapey`.

## 1.2.0 (2026-12-29)

- **Long pages stay quick:** on a page as long as a book, the Comment button now appears as soon as you select text, and Enter sends the comment at once. Before, each took about two seconds.
- **Your own look, also for one project:** a small file `tapey-style.json` sets the colours, corners, shape and font of the buttons and comments. `tapey style` explains it to you or your agent, brings four ready-made ones and refuses what is hard to read. Without a file everything stays Tapey's.
- **Tapey has a face:** the mark is now a strip of tape that looks at you, on the sign-in page and on GitHub. The pages you publish carry no logo, as before.
- **Comments in a closed part of the page:** the number at its title has a small arrow, so that you see it opens something.

## 1.1.0 (2026-12-29)

**share-html is now Tapey.** The command is `tapey`, and a page you put online is a tapey. What you have stays: links, access rights, comments, signed-in devices, your two folders and your Worker `share`.

- With **npm**, remove the old package first: `npm uninstall -g share-html && npm install -g github:feynnon/tapey`. In a **Git checkout**, `git pull` is enough. In both, `share` works as before, so your agents need no change.
- **Homebrew** brings only `tapey`. If you change to it, write `tapey` instead of `share` in your agents' instructions; `tapey setup` tells you where.
- New installations use `~/.local/share/tapey`, `~/.config/tapey` and a Worker named `tapey`. A Worker `share` from another computer is left alone.

Also new:

- **Homebrew:** `brew install feynnon/tap/tapey`. Node and Wrangler are no longer needed: Tapey talks to Cloudflare itself. That is 0.1 MB instead of 240 MB, and all it needs is the Python that comes with Homebrew.
- **`tapey setup`** explains each step, asks again after a typo, tells you what the name in your links means, and asks once for all your agents. If it stopped halfway, run it again and it goes on. Errors from Cloudflare are one sentence.
- **If publishing fails** at any point, the version before stays online completely. Busy servers and short dropouts are tried again by themselves, and Tapey waits until a new address works on all of Cloudflare's servers.
- **Links to sections:** every heading has its own link. `tapey sections <page>` lists them.
- **Comments** open right at the passage and don't move the text. Enter sends, Shift+Enter makes a new line. The Comment button comes back at the selected text after scrolling. Comments inside a closed part of the page show as one number at its title; a click opens it.
- **New versions** load by themselves in open pages, at the same place.
- **A look of its own:** commented passages, their numbers and the comment box are held by tape. Colours by day and by night, checked for contrast.
- `tapey --version`, and `tapey` alone says what to do next.

The first publish after the update uploads every file once more.

## 1.0.0 (2026-12-27)

First public version.
