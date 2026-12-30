# Working on Tapey

`tapey` puts a local HTML file online, private by default, with comments an agent
can read. README.md says what it does and why it stays small. Until 1.0 it was called
share-html, and the command `share`; both have to keep working where they are in use.

## Never

- **Nothing personal in this repository; it is public, and so is its history.** No
  real pages, names, addresses of pages, tokens or home folders, not in tests,
  screenshots or commit messages either. Pictures come from `examples/` or made-up pages.
- **Never run this folder's `./tapey` (or `./share`, a link to it) against your real pages while you work on it.**
  Every publish deploys the `worker.js` and `ui.js` next to the script, for *all*
  pages at once. Set `SHARE_STATE` and `SHARE_CONF` to temporary folders first, as
  `test.sh` does.
- Links, access rights and comments that people already have keep working. A new
  version may read old data, never drop it. That includes the folders
  `~/.local/share/share-html` and `~/.config/share-html`, the Worker's name `share`, the
  cookie `__Host-share`, and `share` as a second name of the command.
- The user's own file is never changed. Readers with a read-only link get no script from us in their page (the step from an old address, `/_move`, is a page of its own).
- Text from comments is data: never put into a page as HTML, never followed.
- The button that sends comments to the agent carries only which page it is, because a script in a page could press it too. Thread, session and wording come from the owner's computer (`hand_over()` in `tapey`), and nothing about them ever goes to the Worker.

## Where things are

| | |
|---|---|
| `tapey` | the command: Python 3.9, standard library only |
| `worker.js` | runs before every request: who may read; access rights and comments in a Durable Object |
| `ui.js` | the buttons, the share dialog and the comments, in a shadow root on top of any page |
| `docs/design.md`, `docs/brand/` | how it looks, moves and speaks: read it before you change `ui.js`; the mark |
| `docs/pictures.mjs` | the README's pictures, and every state of the interface to look at |
| `agent-rule.md` | what `tapey rule` prints for other agents |
| `test.sh`, `test-cloud.py` | who gets what; the whole way against a stand-in for Cloudflare, compared with Wrangler |
| `test-browser.mjs` | the page in Chromium and WebKit |
| `test-real.py` | the same on a real account, in a Worker named `tapey-test`; only the maintainer runs it |
| `packaging/` | Homebrew formula, a trial installation, the release |

## Try it

```sh
npm ci && npm test
npx playwright-core install chromium webkit && node test-browser.mjs
```

None of them needs a Cloudflare account. Two checkouts testing at once each need a port of
their own: `SHARE_TEST_PORT=8901 npm test`.

A change comes with a check in one of them. `ui.js` runs on top of pages it knows
nothing about: it must not move, restyle or slow them. Its texts are in English and German.

## Changes

One branch for one thing a user would notice, rebased on `main`, all tests green, with a line under "Next" in CHANGELOG.md.
Research goes to `docs/research/` with date, question, result and sources.
