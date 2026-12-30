# Design guide

Read this before you change how Tapey looks, moves or speaks. (Tapey was
called share-html until 1.0.)

## Character

Tape: it holds on any page and comes off without a trace.

1. **The page stays as it is.** Nothing we add moves, recolours or slows it. The
   comment box opens at the passage, and the text stands still.
2. **No name and no logo on somebody's page.** What shows there is the tape: the marked
   passage, the numbers, the strip on the comment box. The mark belongs on our own
   pages: README, GitHub, sign-in.
3. **Private first.** Say who can see something before saying how to share it.

The name is Tapey in a sentence and `tapey` as a command. One page is "a tapey",
German „ein Tapey“. Never TAPEY.

✓ two buttons in the corner of the page
✗ "Made with Tapey" on a page people read

## Colour

[`ui.js`](../ui.js) has the values, on `:host`: one set by day, one by night, chosen by
the reader's system. Rules use the variables, never a hex value. The two exceptions
are `::highlight()`, which lives in the page and can't see them, and the sign-in page
in `worker.js`.

| Variable | Day | Night | For |
|---|---|---|---|
| `--bg` | `#ffffff` | `#2a2320` | ground of everything that floats |
| `--fg` | `#2b1a12` | `#f7efea` | text |
| `--mut` | `#75635a` | `#b9a79e` | times, hints |
| `--line` `--soft` | `#ebe2dc` `#f8f3ef` | `#463b36` `#372e2a` | dividers; under the pointer |
| `--edge` | `#8f7c72` | `#988579` | edge of a field |
| `--acc` with `--onacc` | `#2b1a12` `#ffffff` | `#ffc233` `#2b1a12` | the one filled button |
| `--tape` with `--ontape` | `#ffc233` `#2b1a12` | the same | marked passage, strip |
| `--pin` with `--ink` | `#ff8da5` `#2b1a12` | the same | numbers |
| `--focus` `--bad` | `#1f6fe0` `#b3261e` | `#7db4ff` `#ff9d94` | keyboard; went wrong |

- Yellow is where a comment sticks, pink is how many there are. By day neither is ever
  a button.
- A commented passage has 40 % yellow, so that its own text colour stays readable. The
  open one has full yellow and `--ink`.
- Everything that floats has its own opaque ground: the page below can be any colour.
- Text 4.5 to 1, edges and signs with a meaning 3 to 1 (WCAG 2.2 AA). `./test.sh` checks
  the pairs; add a pair when a colour gets a new ground.

✓ quieter text in `--mut`
✗ quieter text with `opacity`; a yellow Share button by day

## Styles of other people

This guide is for Tapey's own look, the one everybody gets who doesn't choose. Owners can
set another one in `tapey-style.json`: five colours, a shape, corners and a font. Every
other colour comes from these, in `scheme()` in [`tapey`](../tapey), and always meets the
contrast above; `./test.sh` tries thousands of combinations. So for a change of `ui.js`:

- A new colour is a variable, set in `:host` by day and by night, and worked out in `scheme()`.
- Corners are `calc(…px*var(--r))`, the font is `var(--font)`.
- What sticks to the page has three shapes: tape, round, square. Only tape has the strip.
- Values are checked twice, in `tapey` and in `ui.js`: a colour, a number or a known name,
  never CSS. A style changes nothing on the page itself.
- The sign-in page always looks like Tapey: a stranger must not learn from it which
  project an address belongs to.

✓ a sixth ready-made style
✗ a setting for every detail

## Type

The reader's system font, unless the owner's style says otherwise: 14 for text, 13 for times and hints, 11 for numbers and keys,
15 for a title, 16 in fields on phones, or iOS zooms in. We never load a font onto a page.

The wordmark is drawn in [Shantell Sans](https://github.com/arrowtype/shantell-sans)
(SIL Open Font License) and exists only as a picture. Don't set other words in it.

✓ sentence case
✗ COMMENTS, spaced out

## Size and corners

Buttons are at least 34 high, 40 on phones. The comment box is at most 320 wide, the list
360. From 860 on the list sits beside the page, below that it comes up from the bottom.
Corners: 14 what floats, 12 the bar and cards, 8 to 10 buttons and fields. Tape has no
round corners: its ends are torn. The values are for `--r:1`.

## Parts

| Part | Rule |
|---|---|
| buttons | top right, on phones bottom right; one filled button at most |
| keys | in the button they belong to (sending and cancelling), spelled like the system does: ↩ and esc on a Mac, Enter and Esc elsewhere; none on touch screens |
| comment box | right below the passage, above it if there is no room; Esc closes it and keeps the text |
| strip | 72 by 17, turned 3° left, half on the box, half off it, on the side of the passage; never over the passage or over words in the box |
| numbers | a piece of tape at the end of the passage, 17 high, turned 6° left, with the count of comments; the area to hit is 9 larger on each side |
| number at a closed part | the same tape, right of the title, with an arrow down: so many comments are in there, a click opens it. Only the outermost closed `<details>` has one, and the hidden passages have none |
| quote in the list | yellow like the passage; grey once the passage is gone from the page |
| sending to the agent | the one filled button of the list, at its foot; below it where it goes. Afterwards the same place says how it stands: a heading, one sentence, and a segment for each comment, filled when it is dealt with. Nothing turns or blinks while somebody works |
| share dialog | three choices, each with who sees what; then the link |
| new version | loads by itself at the same place, waits while somebody writes, says so for 2.5 seconds |
| messages | at the place of the mistake, in `--bad`, with what to do |

Tape is for what sticks to the page. Menus, dialogs, buttons and the list have none.

✓ one strip on the box
✗ strips on all four corners; a strip on the share dialog

## Motion

Only as an answer to something the reader did. Nothing bounces, wiggles or slides in by
itself, tape included. The one scroll we animate, to a comment's passage, is instant for
people who ask for reduced motion.

## Words

English and German, by browser language; German says „du“. Short, plain, sentence case,
no exclamation marks. A button says what it does and keeps its name.

| ✓ | ✗ |
|---|---|
| Only me · Nur ich | Restricted access · Eingeschränkter Zugriff |
| No connection. Your text is still here. · Keine Verbindung. Der Text ist noch da. | Oops! Something went wrong. · Ups! Ein Fehler ist aufgetreten. |
| Copy link, then Link copied · Link kopieren, dann Link kopiert | OK, then Success! · OK, dann Erfolgreich! |
| Really delete? · Wirklich löschen? | This action cannot be undone. · Diese Aktion kann nicht rückgängig gemacht werden. |

## The mark

Tapey: a strip of tape that looks at you. Yellow `#ffc233`, eyes and mouth `#2b1a12`. The
name sounds like somebody's, so he has a face.

| File in [`brand/`](brand/) | For |
|---|---|
| `tapey.svg` | 33 points and more: turned 7° left, with a light in the eyes |
| `tapey-small.svg` | up to 32: straight, larger eyes, two teeth instead of five; browser tab, sign-in page, a project's icon in an editor |
| `tapey-word.svg` | the wordmark, at least 24 high; the README |
| `tapey-tile.svg`, `tapey-tile-512.png` | where a square is needed, on sky `#dcebf8` |
| `social.svg`, `social.png` | the picture GitHub shows for a link, 1280 by 640 |

- Leave half his height free on every side.
- Works on light and dark grounds as he is. Not on yellow or orange.
- One face. He is no messenger: no sad Tapey at an error, no waving, no speech bubble.
- Never outlined, in one colour, with a shadow, with arms or legs, or moving.
- Still not on somebody's page: the tape there has no face.

✓ Tapey alone in a browser tab
✗ a Tapey at the end of every heading

## Pictures

`node docs/pictures.mjs` takes the README's pictures from `examples/demo.html`. With a
folder it takes every state by day, by night and on a phone: look at them after a change
of `ui.js`. With a style as well (`node docs/pictures.mjs FOLDER mint`) it takes them in that one,
and with `styles` as the only word it takes `docs/styles.png`.
