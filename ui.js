// Share dialog and comments, added to a page by worker.js for the owner and for
// guests who may comment. Lives in a shadow root so page styles and ours don't mix.
// Comment text is written by other people: only ever set it as textContent.
(() => {
  if (window.__share) return;
  window.__share = true;

  const wanted = document.currentScript?.dataset.lang, version = document.currentScript?.dataset.version || "";
  const command = document.currentScript?.dataset.command || "tapey"; // what the owner types: share or tapey
  const wish = (() => { try { return JSON.parse(decodeURIComponent(document.currentScript.dataset.style)); } catch { return null; } })(); // the owner's own look
  const lang = (wanted && wanted !== "auto" ? wanted : navigator.language || "en").startsWith("de") ? "de" : "en";
  const TEXT = {
    en: {
      failed: "That didn't work. Please try again.", offline: "No connection. Your text is still here.",
      full: "This page has too many comments.", busy: "Too many comments right now. Please try again in a few minutes.",
      gone: "This comment no longer exists.", empty: "Please fill in your name and the text.", long: "This comment is too long.",
      now: "just now", min: (n) => `${n} min ago`, hours: (n) => `${n} h ago`, copied: "Copied", noCopy: "Couldn't copy", cancel: "Cancel",
      name: "Your name", element: "Element", missing: " (no longer on the page)", guest: "Guest", reply: "Reply", send: "Send",
      reopen: "Reopen", done: "Done", remove: "Delete", sure: "Really delete?", comments: "Comments", pick: "Comment on an image or element",
      close: "Close", write: "Write a comment", comment: "Comment", whole: "Comment on the whole page",
      none: "No open comments yet. Select a passage in the text to comment on it.",
      showDone: (n) => `Show ${n} done`, hideDone: (n) => `Hide ${n} done`,
      task: (u) => `Please work through the open comments on this page: ${u}\nRead them with: ${command} comments ${u}`,
      pasted: "Copied, now paste it in the chat", copyTask: "Copy the task for your agent",
      onlyMe: "Only me", onlyMeHint: "Only your signed-in devices", link: "Anyone with the link: read", linkHint: "They don't see your comments",
      feedback: "Anyone with the link: comment", feedbackHint: "They also see all comments so far",
      share: "Share", shareTitle: "Share this page", who: "Who can open this page?", linkCopied: "Link copied", copyLink: "Copy link",
      reload: "Load new version", updated: "Updated to the new version", open: (n) => `Comments, ${n} open`, click: "Click an image or element",
      thread: (n) => (n > 1 ? `Open comment with ${n - 1} ${n > 2 ? "replies" : "reply"}` : "Open comment"), inside: (n) => `Open this part: ${n} ${n > 1 ? "comments" : "comment"} inside`,
      work: (n) => `Send ${n} ${n > 1 ? "comments" : "comment"} to your agent`, toMaker: "Goes to the thread that made this page",
      away: "Your computer can't be reached right now. It starts as soon as it is awake.", sent: "Sent", starts: "The thread is about to start",
      queued: "The thread is still busy. This comes next.", noted: "Noted", waits: "The thread is waiting for your answer in the chat. Then it starts.",
      off: "The agent's app isn't running on your computer. It starts as soon as the app does.", takeBack: "Take back",
      working: "In progress", soFar: (d, n, t) => `${d} of ${n} done, sent ${t}`, worked: (n) => (n > 1 ? `All ${n} done` : "Done"),
      some: (d, n) => `${d} of ${n} done`, asks: "There is a question for you. Answer it there, then you can send it again.",
      late: (d, n) => `${d} of ${n} done, nothing new for an hour`, nobody: "No thread for this page", nobodyHint: "Copy the task and paste it in a chat.",
      notOn: "This isn't switched on on your computer.", often: "That was often. Please try again in an hour.",
      section: "Copy link to this section", here: (t) => `Copy link to “${t}”`,
    },
    de: {
      failed: "Das hat nicht geklappt. Bitte noch einmal versuchen.", offline: "Keine Verbindung. Der Text ist noch da.",
      full: "Diese Seite hat zu viele Kommentare.", busy: "Gerade kommen zu viele Kommentare. Bitte in ein paar Minuten noch einmal.",
      gone: "Diesen Kommentar gibt es nicht mehr.", empty: "Bitte Name und Text ausfüllen.", long: "Der Kommentar ist zu lang.",
      now: "gerade eben", min: (n) => `vor ${n} Min.`, hours: (n) => `vor ${n} Std.`, copied: "Kopiert", noCopy: "Kopieren ging nicht", cancel: "Abbrechen",
      name: "Dein Name", element: "Element", missing: " (steht nicht mehr auf der Seite)", guest: "Gast", reply: "Antworten", send: "Senden",
      reopen: "Wieder öffnen", done: "Erledigt", remove: "Löschen", sure: "Wirklich löschen?", comments: "Kommentare", pick: "Bild oder Element kommentieren",
      close: "Schließen", write: "Kommentar schreiben", comment: "Kommentieren", whole: "Kommentar zur ganzen Seite",
      none: "Noch keine offenen Kommentare. Markiere eine Stelle im Text, um sie zu kommentieren.",
      showDone: (n) => `${n} erledigt anzeigen`, hideDone: (n) => `${n} erledigt ausblenden`,
      task: (u) => `Bitte arbeite die offenen Kommentare auf dieser Seite ab: ${u}\nLesen mit: ${command} comments ${u}`,
      pasted: "Kopiert, jetzt im Chat einfügen", copyTask: "Auftrag für den Agent kopieren",
      onlyMe: "Nur ich", onlyMeHint: "Nur deine angemeldeten Geräte", link: "Alle mit dem Link: lesen", linkHint: "Deine Kommentare sehen sie nicht",
      feedback: "Alle mit dem Link: kommentieren", feedbackHint: "Sie sehen auch alle bisherigen Kommentare",
      share: "Teilen", shareTitle: "Seite teilen", who: "Wer darf die Seite öffnen?", linkCopied: "Link kopiert", copyLink: "Link kopieren",
      reload: "Neue Version laden", updated: "Neue Version geladen", open: (n) => `Kommentare, ${n} offen`, click: "Klicke auf ein Bild oder Element",
      thread: (n) => (n > 1 ? `Kommentar mit ${n - 1} ${n > 2 ? "Antworten" : "Antwort"} öffnen` : "Kommentar öffnen"), inside: (n) => `Aufklappen: ${n} ${n > 1 ? "Kommentare" : "Kommentar"} darin`,
      work: (n) => `${n} ${n > 1 ? "Kommentare" : "Kommentar"} einarbeiten lassen`, toMaker: "Geht an den Thread, der diese Seite gemacht hat",
      away: "Dein Computer ist gerade nicht erreichbar. Es geht los, sobald er wach ist.", sent: "Geschickt", starts: "Der Thread fängt gleich an",
      queued: "Der Thread ist noch beschäftigt. Das hier kommt danach.", noted: "Vorgemerkt", waits: "Der Thread wartet im Chat auf deine Antwort. Danach geht es los.",
      off: "Die App des Agents läuft gerade nicht auf deinem Computer. Es geht los, sobald sie läuft.", takeBack: "Zurückziehen",
      working: "Wird eingearbeitet", soFar: (d, n, t) => `${d} von ${n} erledigt, geschickt ${t}`, worked: (n) => (n > 1 ? `Alle ${n} eingearbeitet` : "Eingearbeitet"),
      some: (d, n) => `${d} von ${n} eingearbeitet`, asks: "Es gibt eine Rückfrage an dich. Antworte dort, dann kannst du es wieder losschicken.",
      late: (d, n) => `${d} von ${n} eingearbeitet, seit einer Stunde nichts Neues`, nobody: "Kein Thread für diese Seite", nobodyHint: "Kopiere den Auftrag und füge ihn in einen Chat ein.",
      notOn: "Das ist auf deinem Computer nicht eingeschaltet.", often: "Das war oft. Bitte in einer Stunde noch einmal.",
      section: "Link zu diesem Abschnitt kopieren", here: (t) => `Link zu „${t}“ kopieren`,
    },
  }[lang];

  const slug = location.pathname.split("/")[1];
  const path = location.pathname.split("/").slice(2).join("/").replace(/(^|\/)index(\.html)?$/, "$1").replace(/\.html?$/, "");
  const pageUrl = location.origin + location.pathname;
  let data = null, panel = false, dialog = false, picking = false, showDone = false;
  let draft = null;        // {anchor} while a new comment is being written
  let active = null;       // id of the comment whose passage is lit up
  let selected = null;     // anchor of the current text selection
  let box = null;          // the box at a passage: {} for a new comment, {ids} for open threads
  let unsent = "";         // text of a box that was closed without sending
  let kept = null;         // the spot that stays in place while the comments open and close

  // ---------- helpers ----------
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== "role") el[k] = v;
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  };
  // Shortcuts shown on the action itself, the way Sokki does it (handy-meetings docs/design/shortcuts.md):
  // a small key chip in the primary button, the key in an icon button's tooltip, in the platform's spelling.
  const mac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || "");
  const touch = matchMedia("(hover: none) and (pointer: coarse)").matches; // phone keyboards: Return stays a new line
  const KEY = { enter: mac ? "↩\uFE0E" : "Enter", esc: mac ? "esc" : "Esc" };
  const kbd = (k) => h("kbd", { "aria-hidden": "true" }, k);
  const svg = (d) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); s.append(p);
    return s;
  };
  const ICON = {
    chat: "M4 5h16v11H9l-5 4z", close: "M6 6l12 12M18 6L6 18", check: "M5 12l5 5L20 7",
    lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700L12 17",
    pin: "M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6", down: "M5 9l7 7 7-7", go: "M5 12h13M12 5l7 7-7 7", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  };
  const call = async (method, what, body) => {
    const q = method === "GET" ? `?slug=${encodeURIComponent(slug)}&path=${encodeURIComponent(path)}` : "";
    const r = await fetch(`/_api/${what}${q}`, { method, body: body && JSON.stringify({ slug, ...body }) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof TEXT[out.error] === "string" ? TEXT[out.error] : TEXT.failed);
    return out;
  };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return TEXT.now;
    if (s < 3600) return TEXT.min(Math.floor(s / 60));
    if (s < 86400) return TEXT.hours(Math.floor(s / 3600));
    return new Date(iso).toLocaleDateString(lang, { day: "numeric", month: "short" });
  };
  const store = { get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

  // ---------- anchors: find a passage again, also after the page changed ----------
  // The page as one string with single spaces, plus the text node and offset of each character.
  const BLOCKS = "p,li,td,th,dt,dd,h1,h2,h3,h4,h5,h6,div,section,article,header,footer,main,figure,figcaption,blockquote,pre,summary,details,body";
  // Built once per state of the page: a long page has hundreds of thousands of letters, and selecting,
  // clicking and placing the notes all ask for it. Any change to the page's text starts it over.
  let known = null;
  new MutationObserver(() => { known = null; }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  const WHITE = /\s/;
  const readText = () => known || (known = buildText());
  const buildText = () => {
    const out = [], nodes = [], at = [], off = []; let last = null, prev = "";
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.parentElement?.closest("script,style,noscript,template") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    for (let n; (n = walk.nextNode());) {
      const i = nodes.push(n) - 1, block = n.parentElement.closest(BLOCKS), d = n.data;
      if (block !== last && prev && prev !== " ") { out.push(" "); prev = " "; at.push(i); off.push(0); } // keep table cells and paragraphs apart
      last = block;
      for (let j = 0; j < d.length; j++) {
        const c = WHITE.test(d[j]) ? " " : d[j];
        if (c === " " && prev === " ") continue;
        out.push(c); prev = c; at.push(i); off.push(j);
      }
    }
    return { s: out.join(""), nodes, at, off };
  };
  const anchorFromRange = (range) => {
    const t = readText(); let from = -1, to = -1;
    const hit = t.nodes.map((n) => range.intersectsNode(n));
    for (let i = 0; i < t.s.length; i++) {
      const n = t.nodes[t.at[i]];
      if (!hit[t.at[i]] || (n === range.startContainer && t.off[i] < range.startOffset) || (n === range.endContainer && t.off[i] >= range.endOffset)) continue;
      if (from < 0) from = i;
      to = i + 1;
    }
    while (from < to && t.s[from] === " ") from++;
    while (to > from && t.s[to - 1] === " ") to--;
    if (from < 0 || to <= from) return null;
    const a = { quote: t.s.slice(from, to).slice(0, 2000), prefix: t.s.slice(Math.max(0, from - 40), from), suffix: t.s.slice(to, to + 40) };
    const nth = matches(a, t).indexOf(from);
    return nth > 0 ? { ...a, nth } : a;
  };
  const common = (a, b, fromEnd) => { let i = 0; while (i < a.length && i < b.length && (fromEnd ? a.at(-1 - i) === b.at(-1 - i) : a[i] === b[i])) i++; return i; };
  // Where the quote stands with the best fitting surroundings. Several places: the page repeats itself there.
  const matches = (a, t) => {
    let best = [], score = -1;
    for (let i = t.s.indexOf(a.quote); i >= 0; i = t.s.indexOf(a.quote, i + 1)) {
      const sc = common(t.s.slice(Math.max(0, i - 40), i), a.prefix || "", true) + common(t.s.slice(i + a.quote.length, i + a.quote.length + 40), a.suffix || "");
      if (sc > score) { score = sc; best = []; }
      if (sc === score) best.push(i);
    }
    return best;
  };
  const rangeFromAnchor = (a, t) => {
    const all = matches(a, t), best = all[a.nth || 0] ?? all.at(-1);
    if (best === undefined) return null;
    const r = document.createRange(), e = best + a.quote.length - 1;
    r.setStart(t.nodes[t.at[best]], t.off[best]); r.setEnd(t.nodes[t.at[e]], t.off[e] + 1);
    return r;
  };
  const selectorOf = (el) => {
    const parts = [];
    for (; el && el !== document.body && el.nodeType === 1; el = el.parentElement) {
      if (el.id && document.querySelectorAll("#" + CSS.escape(el.id)).length === 1) { parts.unshift("#" + CSS.escape(el.id)); break; }
      const same = [...(el.parentElement?.children || [])].filter((x) => x.localName === el.localName);
      parts.unshift(CSS.escape(el.localName) + (same.length > 1 ? `:nth-of-type(${same.indexOf(el) + 1})` : ""));
    }
    return parts.join(" > ");
  };
  const locate = (a, t) => {
    if (!a) return null;
    if (a.quote) return rangeFromAnchor(a, t);
    try { return document.querySelector(a.element); } catch { return null; }
  };

  // ---------- keep the place: the text being read stays put when the page gets narrower ----------
  const WIDE = 860; // from here on the comments go beside the page, below that they come up from the bottom
  const beside = () => innerWidth >= WIDE;
  const rectOf = (spot) => (spot.nodeType ? spot.getBoundingClientRect() : spot.getClientRects()[0]);
  const inView = (spot) => { const r = spot && rectOf(spot); return !!r && r.bottom > 0 && r.top < innerHeight; };
  const letter = (node, i) => { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); return r; };
  const floats = (el) => { for (; el; el = el.parentElement) if (/fixed|sticky/.test(getComputedStyle(el).position)) return true; return false; };
  // One letter stands for a passage: lines break elsewhere afterwards, a letter is still the same letter.
  const letterOf = (spot) => {
    if (!spot || spot.nodeType) return inView(spot) ? spot : null;
    return [letter(spot.startContainer, spot.startOffset), letter(spot.endContainer, spot.endOffset - 1)].find(inView) || null;
  };
  const reading = () => { // no passage given: the text about a third down the window
    const wide = innerWidth - (panel && beside() ? 360 : 0);
    let block = null;
    for (const y of [0.3, 0.2, 0.4, 0.12, 0.5, 0.6]) for (const x of [0.5, 0.3, 0.7, 0.15]) {
      const px = wide * x, py = innerHeight * y, p = document.caretPositionFromPoint?.(px, py), c = p ? null : document.caretRangeFromPoint?.(px, py);
      const node = p?.offsetNode || c?.startContainer, at = p?.offset ?? c?.startOffset;
      if (node?.nodeType === 3 && document.body.contains(node) && !floats(node.parentElement)) {
        const next = node.data.slice(at).search(/\S/), i = next >= 0 ? at + next : node.data.search(/\S\s*$/);
        const spot = i >= 0 && letter(node, i), r = spot && rectOf(spot);
        if (r && Math.abs(r.top - py) < 80) return spot;
      }
      const el = document.elementFromPoint(px, py);
      if (!block && el && el !== document.body && document.body.contains(el) && !floats(el) && el.offsetHeight < innerHeight) block = el;
    }
    return block;
  };
  // The window scrolls first; pages with their own scrolling area need that one moved.
  const moveBy = (spot, d) => {
    const areas = [document.scrollingElement];
    for (let el = spot.nodeType ? spot : spot.startContainer.parentElement; el && el !== document.body; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) areas.splice(1, 0, el);
    for (const el of areas) {
      if (Math.abs(d) < 1) return;
      const from = el.scrollTop; el.scrollTo({ top: from + d, behavior: "instant" }); d -= el.scrollTop - from;
    }
  };
  let settling = 0;
  const hold = (passage, change) => {
    const spot = letterOf(passage) || letterOf(kept) || reading(), before = spot && rectOf(spot).top;
    const tall = passage && spot && inView(passage) ? passage.getBoundingClientRect().bottom - before : 0;
    change(); kept = spot;
    if (!spot) return;
    const fix = () => {
      const r = rectOf(spot); if (!r) return;
      // Where the comments cover the lower part, the passage moves up just as far as it has to.
      const cover = !beside() && root.querySelector(".panel")?.getBoundingClientRect().top, free = cover ? cover - 20 : innerHeight;
      moveBy(spot, r.top - Math.max(12, Math.min(before, free - Math.max(r.height, Math.min(tall, free - 24)))));
    };
    // Charts and the phone keyboard settle a moment later. Whoever scrolls in the meantime wins.
    const run = ++settling, again = () => { if (run === settling) fix(); };
    fix(); requestAnimationFrame(() => { again(); requestAnimationFrame(again); }); setTimeout(again, 150); setTimeout(again, 450);
  };
  for (const e of ["wheel", "touchmove"]) addEventListener(e, () => { settling++; }, { passive: true });

  // ---------- links to sections ----------
  // Headings get their ids when the page is published. The first heading of <section id> is reached by that id.
  const HEADS = "h1,h2,h3,h4,h5,h6";
  const sectionId = (el) => {
    if (el.id) return el.id;
    const box = el.parentElement?.closest("[id]");
    return box && box !== document.body && box.querySelector(HEADS) === el ? box.id : "";
  };
  const sectionUrl = (el) => `${pageUrl}#${encodeURIComponent(sectionId(el))}`;
  const nameOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const sectionHere = () => [...document.body.querySelectorAll(HEADS)].filter((el) => el.offsetParent && nameOf(el) && sectionId(el) && el.getBoundingClientRect().top < innerHeight * 0.4).at(-1);

  // ---------- shell ----------
  // A strip of tape, torn off at both ends; `to` is how deep the teeth go, in percent from the left.
  const torn = (to) => `polygon(${[0, 1, 2, 3, 4, 5, 6].map((i) => `${i % 2 ? to : 100}% ${i * 16.67}%`)},${[6, 5, 4, 3, 2, 1, 0].map((i) => `${i % 2 ? 100 - to : 0}% ${i * 16.67}%`)})`;
  const host = h("div", { id: "share-ui" });
  host.style.cssText = "all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647";
  // The owner's own look: colours by day and by night, a shape for what sticks to the page, corners, a font. Whatever isn't one of these is left out.
  const NAMES = ["bg", "fg", "mut", "line", "soft", "edge", "acc", "onacc", "tape", "ontape", "pin", "ink", "focus", "bad"];
  const colours = (c) => NAMES.filter((k) => /^#[0-9a-f]{6}$/.test(c?.[k])).map((k) => `--${k}:${c[k]};`).join("");
  const FONTS = { serif: "ui-serif,'New York',Charter,Georgia,serif",
    mono: "ui-monospace,'SF Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace", page: getComputedStyle(document.body).fontFamily };
  const own = !wish ? "" : `:host{${colours(wish.day)}${wish.corners >= 0 && wish.corners <= 24 ? `--r:${+wish.corners / 14};` : ""}}@media (prefers-color-scheme:dark){:host{${colours(wish.night)}}}`;
  if (wish && Object.hasOwn(FONTS, wish.font)) host.style.setProperty("--font", FONTS[wish.font]);
  if (wish?.shape === "round" || wish?.shape === "square") host.className = wish.shape;
  const root = host.attachShadow({ mode: "open" });
  root.append(h("style", { textContent: `
:host{--bg:#ffffff;--fg:#2b1a12;--mut:#75635a;--line:#ebe2dc;--soft:#f8f3ef;--edge:#8f7c72;--acc:#2b1a12;--onacc:#ffffff;--tape:#ffc233;--pin:#ff8da5;--ontape:#2b1a12;--ink:#2b1a12;--r:1;--font:system-ui,-apple-system,sans-serif;--focus:#1f6fe0;--bad:#b3261e;--sh:0 1px 2px #0001,0 8px 28px #0002}
@media (prefers-color-scheme:dark){:host{--bg:#2a2320;--fg:#f7efea;--mut:#b9a79e;--line:#463b36;--soft:#372e2a;--edge:#988579;--acc:#ffc233;--onacc:#2b1a12;--focus:#7db4ff;--bad:#ff9d94;--sh:0 1px 2px #0006,0 8px 28px #0008}}
@media print{:host{display:none}}
*{box-sizing:border-box}
.bar,.pop,.panel,.sel,.sec,.note,.tip{position:fixed;font:14px/1.45 var(--font);color:var(--fg);background:var(--bg);border:1px solid var(--line);box-shadow:var(--sh)}
button,textarea,input{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0;border-radius:calc(8px*var(--r));padding:7px 11px;display:inline-flex;align-items:center;gap:7px;min-height:34px}
button:hover{background:var(--soft)} button:disabled{opacity:.45;cursor:default}
button:focus-visible,textarea:focus-visible,input:focus-visible,.card:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
.main{background:var(--acc);color:var(--onacc);font-weight:550}.main:hover{background:var(--acc);opacity:.88}
kbd{display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:18px;padding:0 4px;border-radius:4px;border:1px solid var(--line);color:var(--mut);font:500 11px/1 var(--font);white-space:nowrap}
.main kbd{border:0;background:color-mix(in srgb,var(--onacc) 24%,transparent);color:inherit}
.on{background:var(--soft)}
svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.bar{top:12px;right:12px;display:flex;gap:2px;padding:4px;border-radius:calc(12px*var(--r))}
.pop{top:62px;right:12px;width:min(370px,calc(100vw - 24px));border-radius:calc(14px*var(--r));padding:16px}
h2{font-size:15px;font-weight:600;margin:0}
.opt{width:100%;text-align:left;justify-content:flex-start;gap:12px;padding:10px;border-radius:calc(10px*var(--r));align-items:flex-start}
.opt b{display:block;font-weight:550}.opt small,.mut{color:var(--mut);font-size:13px}
.opt svg{margin-top:2px}.opt .tick{margin-left:auto;visibility:hidden}.opt[aria-checked=true] .tick{visibility:visible}
.opts{margin:10px -6px 12px}.row{display:flex;gap:8px;align-items:center}.row .grow{flex:1}
.panel{top:0;right:0;bottom:0;width:360px;z-index:1;border-width:0 0 0 1px;display:flex;flex-direction:column}
.head{display:flex;align-items:center;gap:4px;padding:12px 10px 10px 16px;border-bottom:1px solid var(--line)}.head h2{flex:1}
.list{overflow:auto;flex:1;padding:12px;display:flex;flex-direction:column;gap:10px;overscroll-behavior:contain}
.foot{padding:10px 12px;border-top:1px solid var(--line);display:flex;gap:8px}.foot button{flex:1;justify-content:center;border:1px solid var(--line)}
.foot.col{flex-direction:column;gap:6px}.foot.col button{flex:none}.foot .main{border-color:transparent}.hint{text-align:center;color:var(--mut);font-size:13px}
.stat{display:flex;gap:12px;align-items:center;padding:2px 4px;min-height:40px}.stat>div{flex:1}.stat b{display:block;font-weight:600}.stat small{color:var(--mut);font-size:13px;display:block}.stat button{font-size:13px}
.meter{display:inline-flex;gap:3px}.meter i{width:16px;height:7px;border-radius:calc(2px*var(--r));border:1px solid var(--edge)}.meter .full{background:var(--acc);border-color:var(--acc)}
.card{border:1px solid var(--line);border-radius:calc(12px*var(--r));padding:12px}.card.act{border-color:var(--acc)}
.quote{display:block;width:100%;text-align:left;border-radius:2px;background:color-mix(in srgb,var(--tape) 32%,var(--bg));padding:3px 8px;margin-bottom:8px;min-height:0;font-size:13px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
.quote:hover{background:color-mix(in srgb,var(--tape) 40%,var(--bg))}.quote.gone{background:var(--soft);color:var(--mut)}
.who{display:flex;gap:6px;align-items:baseline;font-size:13px}.who b{font-weight:600;font-size:14px;overflow-wrap:anywhere}
.text{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:2px}.reply{margin-top:10px;padding-top:10px;border-top:1px solid var(--line)}
.acts{display:flex;gap:2px;margin:8px -6px -4px;color:var(--mut)}.acts button{padding:4px 8px;font-size:13px}
textarea,input{width:100%;border:1px solid var(--edge);border-radius:calc(9px*var(--r));background:var(--bg);padding:9px 10px;resize:vertical;font-size:16px}
::placeholder{color:var(--mut);opacity:1}@media (min-width:700px){textarea,input{font-size:14px}}
textarea{min-height:76px;display:block}form{display:flex;flex-direction:column;gap:8px}.err{color:var(--bad);font-size:13px}.err:empty{display:none}
.sel{border-radius:calc(10px*var(--r));padding:3px}.sec{padding:0;border-radius:calc(9px*var(--r));transition:opacity .12s}.sec button{padding:5px 8px;min-height:30px;color:var(--mut)}.sec button:hover{color:var(--fg)}
.here{width:100%;justify-content:center;border:1px solid var(--line);margin-top:8px}.here span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tip{left:50%;top:16px;transform:translateX(-50%);border-radius:calc(12px*var(--r));padding:6px 6px 6px 14px;display:flex;align-items:center;gap:8px}
.box{position:absolute;pointer-events:none;border:3px solid var(--tape);border-radius:3px;background:color-mix(in srgb,var(--tape) 10%,transparent)}
.note{position:absolute;width:min(320px,calc(100vw - 20px));max-height:min(420px,calc(var(--seen,100vh) - 24px));overflow:auto;overscroll-behavior:contain;border-radius:calc(14px*var(--r));padding:16px 12px}
.tape{position:absolute;width:72px;height:17px;background:var(--tape);opacity:.93;pointer-events:none;rotate:-3deg;clip-path:${torn(95)}}
.note .card{border:0;border-radius:0;padding:0}.note .card+.card{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}
.pin{position:absolute;isolation:isolate;min-height:0;min-width:24px;height:17px;padding:0 6px;justify-content:center;color:var(--ink);font:650 11px/1 var(--font);rotate:-6deg;filter:drop-shadow(0 0 1px var(--fg))}
.pin svg{width:9px;height:9px;stroke-width:3.5;margin:1px -2px 0 -4px}.pin,.pin:hover{background:none}.pin::before{content:"";position:absolute;inset:0;z-index:-1;background:var(--pin);clip-path:${torn(88)}}.pin:hover::before{background:color-mix(in srgb,var(--pin) 70%,#fff)}.pin::after{content:"";position:absolute;inset:-9px}
.empty{text-align:center;color:var(--mut);padding:36px 20px}
@media (max-width:859px){.panel{top:auto;left:0;bottom:var(--keys,0px);width:auto;height:calc(var(--seen,100dvh)*.62);border-width:1px 0 0;border-radius:calc(16px*var(--r)) calc(16px*var(--r)) 0 0}}
@media (max-width:699px){
.bar{top:auto;bottom:calc(12px + env(safe-area-inset-bottom))}.pop{top:auto;bottom:calc(64px + env(safe-area-inset-bottom))}button:not(.pin){min-height:40px}.tip{width:calc(100vw - 24px);justify-content:space-between}}
:host(:is(.round,.square)) .tape{display:none}:host(:is(.round,.square)) .pin{rotate:none;height:18px;min-width:18px;filter:none}:host(:is(.round,.square)) .pin::before{clip-path:none;border:1px solid var(--bg)}
:host(.round) .pin::before{border-radius:9px}:host(.square) .quote{border-radius:0}:host(.round) .quote{border-radius:calc(8px*var(--r))}
` }), h("style", { textContent: own }));
  const layer = h("div"), boxes = h("div"), selBtn = h("div"), secBtn = h("div"), pins = h("div"), note = h("div");
  root.append(boxes, pins, secBtn, note, layer, selBtn);
  document.documentElement.append(host);
  const [tape, ontape] = colours({ tape: wish?.day?.tape }) && colours({ ontape: wish?.day?.ontape }) ? [wish.day.tape, wish.day.ontape] : ["#ffc233", "#2b1a12"]; // the page can't see our variables
  const marks = h("style", { textContent: `::highlight(share-all){background:${tape}66}::highlight(share-active){background:${tape};color:${ontape}}` });
  document.head.append(marks);

  // ---------- actions ----------
  const threads = () => (data?.comments || []).filter((c) => !c.parent);
  const isOwner = () => data?.role === "owner";
  let loaded = 0;
  const load = async () => {
    const next = await call("GET", "page");
    const same = JSON.stringify(next) === JSON.stringify(data);
    data = next; loaded = Date.now();
    return !same;
  };
  const busy = () => [...root.querySelectorAll("textarea")].some((t) => t.value.trim());
  const refresh = async () => { if (await load()) busy() ? paint() : render(); update(); };

  // ---------- a new version loads by itself, at the same place ----------
  const newer = () => data.version > version; // some servers still answer with the old one for a few seconds
  const NEXT = `share-next:${location.pathname}`;
  let typed = false; // something was entered into the page itself; a reload would lose it
  const reload = () => {
    const spot = letterOf(kept) || reading(), state = { at: Date.now(), panel, ids: box?.ids, open: [...document.querySelectorAll("details[open] > summary")].map(nameOf) };
    if (spot && !spot.nodeType) {
      const r = document.createRange(), n = spot.startContainer, i = spot.startOffset; r.setStart(n, i); r.setEnd(n, Math.min(n.length, i + 80));
      Object.assign(state, { anchor: anchorFromRange(r), top: rectOf(spot).top });
    }
    try { sessionStorage.setItem(NEXT, JSON.stringify(state)); } catch {}
    location.reload();
  };
  const last = (() => { try { const s = JSON.parse(sessionStorage.getItem(NEXT)); return s && Date.now() - s.at < 60000 ? s : null; } catch { return null; } })();
  const update = () => {
    if (!newer() || busy() || typed || dialog || picking || draft || !getSelection().isCollapsed || last && Date.now() - last.at < 20000) return;
    if ([...document.querySelectorAll("video,audio")].some((m) => !m.paused)) return;
    reload();
  };
  const resume = () => {
    if (!last || last.shown) return;
    try { sessionStorage.setItem(NEXT, JSON.stringify({ ...last, shown: true })); } catch {}
    for (const s of document.querySelectorAll("details:not([open]) > summary")) if (last.open?.includes(nameOf(s))) s.parentElement.open = true;
    const back = () => {
      const r = last.anchor && scrollY + last.top > 0 && locate(last.anchor, readText());
      if (r && rectOf(r)) moveBy(r, rectOf(r).top - last.top);
    };
    if (last.panel) { panel = true; makeRoom(); render(); }
    const run = ++settling; back(); for (const ms of [80, 250, 700]) setTimeout(() => { if (run === settling) back(); }, ms);
    if (last.ids && !last.panel) setTimeout(() => showThreads(last.ids), 260);
    const note = h("div", { class: "tip", role: "status", style: "padding:9px 16px" }, TEXT.updated); root.append(note); setTimeout(() => note.remove(), 2500);
  };
  // The page moves aside for the comments; where they come up from below it gets room to scroll its end above them.
  const makeRoom = () => {
    const s = document.documentElement.style;
    const keys = box ? parseFloat(host.style.getPropertyValue("--keys")) || 0 : 0;
    s.marginRight = panel && beside() ? "360px" : ""; s.paddingBottom = panel && !beside() ? "62vh" : keys ? `${keys}px` : "";
  };
  const openPanel = (on, passage) => hold(passage, () => {
    closeBox();
    panel = on; dialog = false; if (!on) { draft = null; active = null; }
    makeRoom(); render();
  });
  const compose = (anchor) => {
    getSelection()?.removeAllRanges(); selBtn.replaceChildren(); selected = null; picking = false;
    if (!anchor) { openPanel(true); draft = { anchor }; render(); return root.querySelector("#new textarea").focus({ preventScroll: true }); }
    if (panel && !beside()) openPanel(false); else closeBox();
    draft = { anchor }; active = null; dialog = false; box = {}; render();
    const f = form({ placeholder: TEXT.write, button: TEXT.comment, cancel: (how) => { closeBox(); if (how !== "esc") unsent = ""; },
      send: async (body, name) => { await call("POST", "comments", { path, body, name, anchor }); draft = null; closeBox(); unsent = ""; } });
    kept = letterOf(target);
    openBox(f); const t = f.querySelector("textarea"); t.value = unsent; t.focus({ preventScroll: true });
  };
  // ---------- the box at the passage: the page stays where it is ----------
  const openBox = (content) => {
    note.replaceChildren(h("div", { class: "note", role: "dialog", "aria-label": TEXT.comment }, content), h("i", { class: "tape" })); // the strip holds the box to its passage
    resized.observe(note.firstChild); makeRoom(); placeBox(true);
  };
  const closeBox = () => {
    if (!box) return;
    if (draft) unsent = note.querySelector("textarea")?.value || "";
    box = null; draft = null; active = null; note.replaceChildren(); makeRoom(); paint();
  };
  const drawBox = (fresh) => {
    const open = threads().filter((c) => box.ids.includes(c.id) && !c.resolved);
    if (!open.length) return closeBox();
    const t = readText(), cards = open.map((c) => card(c, t, true));
    if (fresh) openBox(cards); else { note.firstChild.replaceChildren(...cards); placeBox(); }
  };
  const showThreads = (ids) => {
    if (panel) { active = ids[0]; if (!busy()) render(); else paint(); return root.querySelector(".card.act")?.scrollIntoView({ block: "nearest" }); }
    if (box && !draft && busy()) return; // an answer is being written
    const again = String(box?.ids) === String(ids); closeBox(); if (again) return;
    dialog = false; active = ids[0]; box = { ids }; render(); kept = letterOf(target); drawBox(true);
  };
  const jump = (c) => {
    closeBox(); active = c.id; settling++; const spot = locate(c.anchor, readText());
    if (spot) {
      const el = spot.nodeType ? spot : spot.startContainer.parentElement;
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
      const top = (spot.nodeType ? el : spot).getBoundingClientRect().top;
      window.scrollTo({ top: scrollY + top - innerHeight * (beside() ? 0.3 : 0.12), behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
    }
    root.querySelectorAll(".card").forEach((x) => x.classList.toggle("act", x.dataset.id === String(c.id)));
    paint();
  };
  const copy = async (btn, value, done = TEXT.copied) => {
    const label = btn.lastChild, before = label.textContent;
    try { await navigator.clipboard.writeText(value); label.textContent = done; } catch { label.textContent = TEXT.noCopy; }
    setTimeout(() => { label.textContent = before; }, 1800);
  };

  // ---------- drawing ----------
  const icon = (name, label, onclick, extra = {}) => h("button", { type: "button", title: label, "aria-label": label, onclick, ...extra }, svg(ICON[name]));
  const cancelButton = (onclick) => h("button", { type: "button", onclick, "aria-keyshortcuts": touch ? false : "Escape" }, TEXT.cancel, !touch && kbd(KEY.esc));
  const form = ({ placeholder, button, send, cancel }) => {
    const box = h("textarea", { placeholder, "aria-label": placeholder, maxLength: 5000, required: true });
    const name = !isOwner() && h("input", { placeholder: TEXT.name, "aria-label": TEXT.name, maxLength: 60, required: true, value: store.get("share-name"), autocomplete: "name" });
    const err = h("div", { class: "err", role: "alert" }), ok = h("button", { class: "main", "aria-keyshortcuts": touch ? false : "Enter" }, button, !touch && kbd(KEY.enter));
    const f = h("form", { onsubmit: async (e) => {
      e.preventDefault(); if (!box.value.trim() || ok.disabled) return;
      ok.disabled = true; err.textContent = "";
      try {
        if (name) store.set("share-name", name.value.trim());
        await send(box.value, name ? name.value : undefined);
        box.value = ""; await load(); render(); update();
      } catch (x) { err.textContent = x instanceof TypeError ? TEXT.offline : x.message; ok.disabled = false; }
    } }, name, box, err, h("div", { class: "row" }, h("span", { class: "grow" }), cancelButton(cancel), ok));
    f.addEventListener("keydown", (e) => {
      // Enter sends, Shift+Enter makes a new line (on phones Return stays a new line); Cmd/Ctrl+Enter always sends.
      if (e.key === "Enter" && e.target === box && !e.isComposing && (e.metaKey || e.ctrlKey || (!e.shiftKey && !touch))) { e.preventDefault(); f.requestSubmit(); }
      if (e.key === "Escape" && !e.isComposing) cancel("esc");
      e.stopPropagation(); // shortcuts of the page must not fire while typing
    });
    return f;
  };
  const quoteOf = (a, onclick, gone) => a && h("button", { type: "button", class: "quote" + (gone ? " gone" : ""), onclick },
    a.quote || `${TEXT.element}: ${a.label || a.element}`, gone ? TEXT.missing : "");
  const message = (c) => h("div", {}, h("div", { class: "who" }, h("b", {}, c.author),
    h("span", { class: "mut" }, `${c.role === "guest" ? TEXT.guest + " · " : ""}${ago(c.created)}`)), h("div", { class: "text" }, c.body));
  const card = (c, t, inBox) => {
    const kids = data.comments.filter((x) => x.parent === c.id), slot = h("div");
    const act = (method, body) => async (e) => {
      e.currentTarget.disabled = true;
      try { await call(method, `comments/${c.id}`, body); await load(); render(); } catch (x) { slot.replaceChildren(h("div", { class: "err", role: "alert" }, x.message)); }
    };
    let sure = false;
    return h("div", { class: "card" + (active === c.id ? " act" : ""), "data-id": c.id },
      !inBox && quoteOf(c.anchor, () => jump(c), c.anchor && !locate(c.anchor, t)), message(c), kids.map((k) => h("div", { class: "reply" }, message(k))), slot,
      h("div", { class: "acts" },
        h("button", { type: "button", onclick: () => {
          slot.replaceChildren(h("div", { class: "reply" }, form({ placeholder: TEXT.reply, button: TEXT.send,
            send: (body, name) => call("POST", "comments", { path, parent: c.id, body, name }), cancel: () => slot.replaceChildren() })));
          slot.querySelector("textarea").focus();
        } }, TEXT.reply),
        isOwner() && h("button", { type: "button", onclick: act("PATCH", { resolved: !c.resolved }) }, c.resolved ? TEXT.reopen : TEXT.done),
        isOwner() && h("button", { type: "button", onclick: (e) => { if (sure) return act("DELETE")(e); sure = true; e.currentTarget.textContent = TEXT.sure; } }, TEXT.remove)));
  };
  const drawPanel = () => {
    const t = readText(), all = threads(), open = all.filter((c) => !c.resolved), done = all.filter((c) => c.resolved);
    return h("aside", { class: "panel", "aria-label": TEXT.comments },
      h("div", { class: "head" }, h("h2", {}, TEXT.comments),
        icon("pin", TEXT.pick, () => { picking = true; dialog = false; if (!beside()) { panel = false; makeRoom(); } render(); }),
        icon("close", `${TEXT.close} (${KEY.esc})`, () => openPanel(false))),
      h("div", { class: "list" },
        draft && !draft.anchor ? h("div", { class: "card act", id: "new" }, form({ placeholder: TEXT.write, button: TEXT.comment,
          send: async (body, name) => { await call("POST", "comments", { path, body, name, anchor: null }); draft = null; }, cancel: () => { draft = null; render(); } }))
          : h("button", { type: "button", style: "border:1px solid var(--line);justify-content:center", onclick: () => compose(null) }, TEXT.whole),
        !open.length && !draft && h("div", { class: "empty" }, TEXT.none),
        open.map((c) => card(c, t)),
        done.length > 0 && h("button", { type: "button", "aria-expanded": showDone, onclick: () => { showDone = !showDone; render(); } }, (showDone ? TEXT.hideDone : TEXT.showDone)(done.length)),
        showDone && done.map((c) => card(c, t))),
      isOwner() && drawFoot(open.length));
  };
  // ---------- having the comments worked in: how it stands, from the store (worker.js, work()) ----------
  const stat = (head, sub, end) => h("div", { class: "stat", role: "status" }, h("div", {}, h("b", {}, head), h("small", {}, sub)), end);
  const meter = (done, total) => { const n = Math.min(total, 8); return h("span", { class: "meter", "aria-hidden": "true" }, Array.from({ length: n }, (_, i) => h("i", { class: i < Math.floor(done / total * n) ? "full" : "" }))); };
  const running = () => ["asked", "waits", "off", "given", "queued"].includes(data?.work?.state);
  const drawFoot = (open) => {
    const w = data.work, foot = (...kids) => h("div", { class: "foot col" }, kids), err = h("div", { class: "err", role: "alert" });
    const paste = () => h("button", { type: "button", onclick: (e) => copy(e.currentTarget, TEXT.task(pageUrl), TEXT.pasted) }, svg(ICON.chat), h("span", {}, TEXT.copyTask));
    const act = (method) => async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await call(method, "work", {}); } catch (x) { err.textContent = x instanceof TypeError ? TEXT.failed : x.message; b.disabled = false; if (method === "DELETE" || !(await load().catch(() => 0)) || !running()) return; } // somebody else was quicker
      await load(); render();
    };
    if (running()) {
      if (w.state === "given" || w.state === "queued") return foot(stat(TEXT.working, w.state === "queued" ? TEXT.queued : TEXT.soFar(w.done, w.total, ago(w.asked)), meter(w.done, w.total)));
      if (w.state === "asked" && w.listening === "on") return foot(stat(TEXT.sent, TEXT.starts, meter(0, w.total)));
      return foot(stat(TEXT.noted, w.state === "asked" || w.listening === "away" ? TEXT.away : TEXT[w.state], h("button", { type: "button", onclick: act("DELETE") }, TEXT.takeBack)), err);
    }
    if (w?.state === "nobody" && w.todo) return foot(stat(TEXT.nobody, TEXT.nobodyHint), paste());
    if (w?.todo) return foot(h("button", { type: "button", class: "main", onclick: act("POST") }, svg(ICON.go), h("span", {}, TEXT.work(w.todo))),
      h("small", { class: "hint" }, w.listening === "away" ? TEXT.away : w.state === "late" ? TEXT.late(w.done, w.total) : TEXT.toMaker), err);
    if (w?.state === "done" && Date.now() - new Date(w.last) < 3600e3)
      return w.questions ? foot(stat(TEXT.some(w.done - w.questions, w.total), TEXT.asks, meter(w.done - w.questions, w.total))) : foot(stat(TEXT.worked(w.total), ago(w.last), svg(ICON.check)));
    return open > 0 && foot(paste());
  };
  const OPTIONS = [
    ["private", "lock", TEXT.onlyMe, TEXT.onlyMeHint],
    ["link", "link", TEXT.link, TEXT.linkHint],
    ["feedback", "chat", TEXT.feedback, TEXT.feedbackHint],
  ];
  const drawDialog = () => {
    const err = h("div", { class: "err", role: "alert" }), here = sectionHere();
    return h("div", { class: "pop", role: "dialog", "aria-label": TEXT.share }, h("h2", {}, TEXT.shareTitle),
      h("div", { class: "opts", role: "radiogroup", "aria-label": TEXT.who }, OPTIONS.map(([key, ic, name, hint]) =>
        h("button", { type: "button", class: "opt", role: "radio", "aria-checked": String(data.access === key), onclick: async () => {
          try { await call("PUT", "access", { access: key }); data.access = key; render(); } catch (x) { err.textContent = x.message; }
        } }, svg(ICON[ic]), h("span", {}, h("b", {}, name), h("small", {}, hint)), h("span", { class: "tick" }, svg(ICON.check))))),
      err, h("button", { type: "button", class: "main", style: "width:100%;justify-content:center", onclick: (e) => copy(e.currentTarget, pageUrl, TEXT.linkCopied) }, svg(ICON.link), h("span", {}, TEXT.copyLink)),
      here && h("button", { type: "button", class: "here", onclick: (e) => copy(e.currentTarget, sectionUrl(here), TEXT.linkCopied) }, h("span", {}, TEXT.here(nameOf(here)))));
  };
  const render = () => {
    if (!data) return;
    const n = threads().filter((c) => !c.resolved).length, scroll = root.querySelector(".list")?.scrollTop;
    if (dialog) hideSection();
    layer.replaceChildren(...[
      !panel && !picking && h("div", { class: "bar" },
        newer() && h("button", { type: "button", onclick: reload }, TEXT.reload),
        h("button", { type: "button", "aria-label": TEXT.open(n), onclick: () => openPanel(true) }, svg(ICON.chat), n ? String(n) : TEXT.comments),
        isOwner() && h("button", { type: "button", class: "main", "aria-expanded": dialog, onclick: () => { dialog = !dialog; render(); } }, TEXT.share)),
      dialog && !panel && drawDialog(), panel && !picking && drawPanel(),
      picking && h("div", { class: "tip" }, TEXT.click, cancelButton(() => { picking = false; boxes.replaceChildren(); render(); })),
    ].filter(Boolean));
    if (scroll) { const l = root.querySelector(".list"); if (l) l.scrollTop = scroll; }
    paint();
    if (box?.ids && note.firstChild) drawBox();
  };
  // Lights up commented passages without changing the page's own DOM.
  let spots = [], target = null; // where the comments are, and the passage the box belongs to
  const paint = () => {
    const t = readText(), all = [], lit = [];
    spots = []; target = null;
    const show = [...threads().filter((c) => !c.resolved || c.id === active), ...(draft?.anchor ? [{ id: "draft", anchor: draft.anchor }] : [])];
    for (const c of show) {
      const spot = locate(c.anchor, t); if (!spot) continue;
      const on = c.id === active || c.id === "draft";
      if (on) target = spot;
      if (!spot.nodeType) (on ? lit : all).push(spot);
      spots.push({ id: c.id, spot, on, n: 1 + data.comments.filter((x) => x.parent === c.id).length });
    }
    if (window.Highlight && CSS.highlights) { CSS.highlights.set("share-all", new Highlight(...all)); CSS.highlights.set("share-active", new Highlight(...lit)); }
    place();
  };
  const elementOf = (spot) => (spot.nodeType ? spot : spot.endContainer.parentElement);
  const visible = (el) => el.checkVisibility?.({ visibilityProperty: true }) ?? true; // what is in a closed <details> still has a size and a place
  // First and last line of a passage; nothing if it is hidden or scrolled out of an area of the page.
  const linesOf = (spot) => {
    if (!visible(elementOf(spot))) return null;
    const all = (spot.nodeType ? [spot.getBoundingClientRect()] : [...spot.getClientRects()]).filter((r) => r.width && r.height), last = all.at(-1);
    if (!last) return null;
    for (let el = (spot.nodeType ? spot : spot.endContainer).parentElement; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflowY === "visible") continue;
      const r = el.getBoundingClientRect(); if (last.bottom <= r.top || last.top >= r.bottom) return null;
    }
    return { first: all[0], last };
  };
  // The outermost closed <details> around a hidden passage, and where its title ends.
  const doorOf = (spot) => {
    let door = null;
    for (let d = elementOf(spot).closest("details"); d; d = d.parentElement?.closest("details")) if (!d.open) door = d;
    const title = door?.querySelector(":scope > summary"); if (!title || !visible(title)) return null;
    const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT); let text = null;
    for (let n; (n = walk.nextNode());) if (n.data.trim() && visible(n.parentElement)) text = n;
    const words = document.createRange(); words.selectNodeContents(text || title);
    const l = linesOf(words); return l && { door, last: l.last };
  };
  const right = () => document.documentElement.clientWidth - (panel && beside() ? 360 : 0);
  // Pins and frames sit in the document itself, so they scroll along with the text.
  const place = () => {
    if (picking) return;
    const o = host.getBoundingClientRect(), frames = [], at = [];
    for (const { id, spot, on, n } of spots) {
      const l = linesOf(spot), shut = l || id === "draft" ? null : doorOf(spot);
      if (shut) { // one number beside the title for all comments in there
        const known = at.find((p) => p.door === shut.door), { right: end, top, height } = shut.last;
        if (known) known.n++; else at.push({ x: Math.min(end + 20, right() - 40) - o.left, y: top + (height - 17) / 2 - o.top, n: 1, ids: [], door: shut.door });
      }
      if (!l) continue;
      if (spot.nodeType && (panel || on)) frames.push(frame(spot));
      if (id === "draft") continue;
      const x = Math.min(l.last.right - (spot.nodeType ? 14 : 5), right() - 22) - o.left, y = l.last.top - 12 - o.top;
      const same = at.find((p) => !p.door && Math.abs(p.x - x) < 16 && Math.abs(p.y - y) < 16);
      if (same) { same.ids.push(id); same.n += n; } else at.push({ x, y, n, ids: [id] });
    }
    boxes.replaceChildren(...frames);
    at.forEach((p, i) => {
      const b = pins.children[i] || pins.appendChild(h("button", { type: "button", class: "pin", onclick: ({ currentTarget: b }) => { if (b.door) b.door.open = true; else showThreads(b.ids); } }));
      const label = (p.door ? TEXT.inside : TEXT.thread)(p.n);
      b.ids = p.ids; b.door = p.door; b.replaceChildren(String(p.n), ...(p.door ? [svg(ICON.down)] : [])); b.title = label; b.setAttribute("aria-label", label); b.style.left = `${p.x}px`; b.style.top = `${Math.max(0, p.y)}px`;
    });
    while (pins.children.length > at.length) pins.lastChild.remove();
    placeBox();
  };
  // Below the passage if there is room, else above it. Only if neither fits (a phone with its keyboard open) the page moves, just far enough.
  const placeBox = (fresh) => {
    const el = note.firstChild, l = el && target && linesOf(target);
    if (!l) { if (el && target && !visible(elementOf(target)) && !busy()) closeBox(); return; } // its part of the page was closed
    const v = visualViewport, top = v?.offsetTop || 0, bottom = top + (v?.height || innerHeight), tall = el.offsetHeight, gap = 8;
    let { first, last } = l;
    if (fresh) {
      box.side = last.top >= top && last.bottom + tall + 2 * gap <= bottom ? "below" : first.bottom <= bottom && first.top - tall - 2 * gap >= top ? "above"
        : last.bottom - first.top > (bottom - top) / 2 ? "over" : "below";
      if (box.side === "over") box.dy = bottom - tall - 2 * gap - first.top; // a passage taller than half the window
      const d = box.side === "below" ? Math.min(last.bottom + tall + 2 * gap - bottom, first.top - top - gap) : 0;
      if (d > 0 || first.top < top && box.side === "below") { moveBy(target, d); ({ first, last } = linesOf(target) || l); }
    }
    const o = host.getBoundingClientRect(), y = { below: last.bottom + gap, above: first.top - tall - gap, over: first.top + box.dy }[box.side];
    el.style.left = `${Math.max(10, Math.min(last.right - 60, right() - el.offsetWidth - 10)) - o.left}px`; el.style.top = `${y - o.top}px`;
    const strip = note.lastChild.style; strip.left = `${parseFloat(el.style.left) + 20}px`; strip.top = `${y - o.top + (box.side === "above" ? tall - 2 : 0) - 7}px`;
  };
  const frame = (el) => { const r = el.getBoundingClientRect(), o = host.getBoundingClientRect(); return h("div", { class: "box", style: `left:${r.left - 3 - o.left}px;top:${r.top - 3 - o.top}px;width:${r.width + 6}px;height:${r.height + 6}px` }); };
  let placing = 0;
  const placeSoon = () => { cancelAnimationFrame(placing); placing = requestAnimationFrame(place); };
  document.addEventListener("toggle", placeSoon, true); // <details> opened or closed
  const resized = new ResizeObserver(placeSoon); resized.observe(document.body); // charts, <details>, late images

  // ---------- page events ----------
  const inUi = (e) => e.composedPath().includes(host);
  document.addEventListener("selectionchange", () => {
    const s = getSelection();
    if (picking || !data || !s.rangeCount || s.isCollapsed || !document.body.contains(s.anchorNode) || !s.toString().trim()) { selected = null; selBtn.replaceChildren(); }
  });
  const offer = (scrolled) => setTimeout(() => {
    const s = getSelection();
    if (picking || !data || !s.rangeCount || s.isCollapsed || !document.body.contains(s.anchorNode) || document.activeElement?.matches?.("input,textarea,[contenteditable]")) return;
    const range = s.getRangeAt(0); selected = anchorFromRange(range); if (!selected) return;
    const r = [...range.getClientRects()].at(-1) || range.getBoundingClientRect();
    if (scrolled && (r.bottom < 0 || r.top > innerHeight)) return;
    const b = h("div", { class: "sel" }, h("button", { type: "button", onpointerdown: (e) => e.preventDefault(), onclick: () => selected && compose(selected) }, svg(ICON.chat), TEXT.comment));
    b.style.left = `${Math.max(8, Math.min(r.right - 60, innerWidth - 160))}px`;
    b.style.top = `${Math.min(r.bottom + 8, innerHeight - 56)}px`;
    selBtn.replaceChildren(b);
  });
  document.addEventListener("pointerup", (e) => { if (!inUi(e)) offer(); });
  document.addEventListener("keyup", (e) => { if (e.shiftKey || e.key === "Shift") offer(); });
  document.addEventListener("pointermove", (e) => { if (picking) boxes.replaceChildren(...(inUi(e) ? [] : [frame(e.target)])); });
  document.addEventListener("click", (e) => {
    if (inUi(e)) return;
    const was = box && !busy() && box.ids; if (was) closeBox(); else if (draft?.anchor && !busy()) closeBox();
    if (picking) {
      e.preventDefault(); e.stopPropagation();
      const el = e.target.closest("svg") || e.target;
      return compose({ element: selectorOf(el), label: (el.getAttribute("alt") || el.getAttribute("aria-label") || el.innerText || el.textContent || el.localName).replace(/\s+/g, " ").trim().slice(0, 120) || el.localName });
    }
    if (dialog) { dialog = false; render(); }
    if (!getSelection().isCollapsed || e.target.closest("a,button,input,summary,label")) return;
    // A click on a lit passage opens its comment.
    const t = readText();
    const hit = threads().filter((x) => { if (x.resolved || !x.anchor?.quote) return false; const r = locate(x.anchor, t);
      return r && linesOf(r) && [...r.getClientRects()].some((b) => e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom); });
    if (hit.length && String(was) !== String(hit.map((x) => x.id))) showThreads(hit.map((x) => x.id));
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !(dialog || picking || panel || box)) return;
    if (picking) { picking = false; render(); } else if (dialog) { dialog = false; render(); } else if (box) { if (draft || !busy()) closeBox(); } else if (!busy()) openPanel(false);
  });
  // A heading shows a small button that copies the link to its section: on hover, on phones by tapping the heading.
  let secFor = null;
  const hideSection = () => { secFor = null; secBtn.replaceChildren(); };
  document.addEventListener("pointerover", (e) => {
    if (inUi(e)) return;
    const el = !picking && data && e.target.closest?.(HEADS);
    if (!el || !sectionId(el) || !nameOf(el)) { if (secFor && !nearSection(e)) hideSection(); return; }
    if (el === secFor) return;
    secFor = el;
    const text = document.createRange(); text.selectNodeContents(el);
    const r = [...text.getClientRects()].filter((x) => x.width).at(-1) || el.getBoundingClientRect();
    const b = h("div", { class: "sec" }, h("button", { type: "button", title: TEXT.section, "aria-label": TEXT.section, onclick: async (ev) => {
      const btn = ev.currentTarget;
      try { await navigator.clipboard.writeText(sectionUrl(el)); btn.replaceChildren(svg(ICON.check), TEXT.linkCopied); } catch { btn.replaceChildren(TEXT.noCopy); }
      setTimeout(() => { if (secFor === el) hideSection(); }, 1500);
    } }, svg(ICON.link)));
    b.style.left = `${Math.max(8, Math.min(r.right + 6, innerWidth - (panel && beside() ? 360 : 0) - 44))}px`;
    b.style.top = `${r.top + r.height / 2 - 16}px`;
    const inside = [...pins.children].find((p) => p.door?.contains(el))?.getBoundingClientRect(); // the number at a closed title comes first
    if (inside && Math.abs(inside.top - r.top) < 40 && inside.right + 50 < innerWidth) b.style.left = `${inside.right + 10}px`;
    secBtn.replaceChildren(b);
  });
  // The way from the heading to its button may lead over a gap.
  const nearSection = (e) => { const b = secBtn.firstChild?.getBoundingClientRect(); return b && e.clientX > b.left - 24 && e.clientX < b.right + 24 && e.clientY > b.top - 12 && e.clientY < b.bottom + 12; };
  document.addEventListener("pointermove", (e) => { if (secFor && !inUi(e) && !secFor.contains(e.target) && !nearSection(e)) hideSection(); });
  // While something scrolls the Comment button steps aside, then it comes back at the selected text.
  let still = 0;
  document.addEventListener("scroll", (e) => {
    if (inUi(e)) return;
    if (e.target !== document) placeSoon(); // an area of the page that scrolls by itself
    hideSection();
    if (selected) { selBtn.replaceChildren(); clearTimeout(still); still = setTimeout(() => selected && offer(true), 150); }
  }, { passive: true, capture: true });
  addEventListener("resize", () => { makeRoom(); placeSoon(); });
  // On phones the keyboard covers the lower part of the window; the comments move up with it.
  const keyboard = () => {
    const v = visualViewport, keys = Math.max(0, innerHeight - v.height - v.offsetTop);
    host.style.setProperty("--keys", v.scale > 1.01 ? "0px" : `${keys}px`); host.style.setProperty("--seen", v.scale > 1.01 ? "100dvh" : `${v.height}px`);
    if (box && keys !== lastKeys) { makeRoom(); placeBox(true); }
    lastKeys = keys;
  };
  let lastKeys = 0;
  if (window.visualViewport) { visualViewport.addEventListener("resize", keyboard); visualViewport.addEventListener("scroll", keyboard); }

  const tick = () => { if (!document.hidden) refresh().catch(() => {}); };
  document.addEventListener("visibilitychange", tick); addEventListener("focus", tick);
  document.addEventListener("input", (e) => { if (!inUi(e)) typed = true; }, true);
  setInterval(tick, 30000);
  // While somebody is working on the comments the page asks more often, at first every two seconds.
  setInterval(() => {
    if (!running() || document.hidden) return;
    const w = data.work, soon = w.state === "asked" && w.listening === "on" && Date.now() - new Date(w.asked) < 60000;
    if (Date.now() - loaded > (soon ? 1900 : 10000)) { loaded = Date.now(); tick(); }
  }, 2000);
  const start = (tries) => load().then(() => { render(); if (document.readyState === "complete") resume(); else addEventListener("load", resume); }).catch(() => tries ? setTimeout(start, 3000, tries - 1) : host.remove());
  start(5);
})();
