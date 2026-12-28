# Design guide

Read this before you change how share-html looks, moves or speaks.

**Draft.** Name, mark and colours are not chosen yet; those parts say "open". The
rest holds already.

## Character

A strip on top of somebody else's page. The page is what people came for.

1. **The page stays as it is.** Nothing moves, recolours or slows it. Commenting opens
   at the passage, and the text stands still.
2. **No name and no logo on the page.** Readers see only what they can use. The mark
   lives in the README, on GitHub and in the documentation.
3. **Private first.** Every text says who can see something before it says how to
   share it.

✓ two buttons in the corner
✗ "Made with share-html" on a reader's page

## Colour

Open. What any palette has to meet:

- All colours are variables on `:host` in `ui.js`, one set for light, one for dark,
  by the reader's system. No hex value in a rule.
- Every part brings its own opaque ground, because the page below can be any colour.
- Text 4.5 to 1, edges of fields and marks with a meaning 3 to 1 (WCAG 2.2 AA).
- The brand colour is for passages with comments and their numbers.

## Type

The reader's system font, 14 for text, 13 for times and hints, 11 for numbers and
keys, 16 in fields on phones so that iOS doesn't zoom. The font of the wordmark is
never loaded on a page.

## Space

Buttons are at least 34 high, 40 on phones. The comment box is at most 320 wide, the
list 360. From 860 on the list sits beside the page, below that it comes up from the
bottom.

## Parts

| Part | Rule |
|---|---|
| buttons | top right, on phones bottom right; one filled button at most |
| keys | shown in the button they belong to, in the spelling of the system: ↩ on a Mac, Enter elsewhere; none on touch screens |
| comment box | right below the passage, above it if there is no room; its text survives closing |
| numbers | at the end of the passage, counting the comments there; 18 high, with a larger area to hit |
| share dialog | three choices, each with who can see what; the link button comes last |
| new version | loads by itself at the same place, and waits while somebody writes |

✓ Send ↩
✗ Send (press Enter)

## Motion

Only as an answer to something the reader did, and not when they ask for reduced
motion. Nothing bounces, blinks or slides in by itself.

## Words

English and German, by browser language. Short, plain, sentence case; German says
"du". Say what happened and what to do next.

✓ "No connection. Your text is still here." / „Keine Verbindung. Der Text ist noch da.“
✗ "Oops! Something went wrong." / „Ein Fehler ist aufgetreten (503).“

## Icon

Open: file names, sizes, free space, and what must not be done with it.
