// Opens made-up pages in Chromium and Safari's engine and checks that nobody loses their place:
// when commenting, when the comments open and close, and when a link points at a section.
// Browsers: npx playwright-core install chromium webkit
import { chromium, webkit } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.SHARE_TEST_PORT || 8798), B = `http://localhost:${PORT}`, T = mkdtempSync(join(tmpdir(), "share-test-"));
const env = { ...process.env, SHARE_STATE: join(T, "state"), SHARE_CONF: join(T, "conf"), WRANGLER_SEND_METRICS: "false" };
const words = "The kettle in the corner takes four minutes and nobody has ever complained about it because the window shows the harbour".split(" ");
let seed = 7; const any = () => words[(seed = (seed * 48271) % 2147483647) % words.length];
const para = (n) => `<p id="p${n}">Paragraph ${n}. ${Array.from({ length: 60 + (n * 17) % 50 }, any).join(" ")} end${n}.</p>`;
const body = (closed = "") => Array.from({ length: 12 }, (_, s) => `<h2>Chapter ${s + 1}</h2>${[0, 1, 2].map((i) => para(s * 3 + i + 1)).join("")}<h3>Verdict</h3><p>Short.</p>`).join("")
  + `<table><tr>${"<td>cell with some text</td>".repeat(6)}</tr></table>${closed}`;
const css = "body{margin:0;font:18px/1.6 Georgia,serif}main{max-width:900px;margin:auto;padding:20px}";
const PAGES = {
  long: `<!doctype html><title>Long</title><meta name="viewport" content="width=device-width"><style>${css}html{scroll-behavior:smooth}nav{position:sticky;top:0;background:#eee;padding:8px}</style><nav>Sticky bar</nav><main><h1>Long page</h1>${body("<details><summary>More</summary><h2>Hidden part</h2><p>Inside.</p></details>" + para(99))}</main>`,
  inner: `<!doctype html><title>Inner</title><meta name="viewport" content="width=device-width"><style>${css}html,body{height:100%;overflow:hidden}main{height:100vh;overflow:auto;box-sizing:border-box}</style><main><h1>Inner scrolling</h1>${body()}</main>`,
  fold: `<!doctype html><title>Fold</title><meta name="viewport" content="width=device-width"><style>${css}.shut{height:0;overflow:hidden}</style><main><h1>Folded</h1>${para(1)}
    <details id="a"><summary>First title</summary>${para(2)}${para(3)}<details id="b"><summary><h3 style="display:inline">Nested title</h3></summary>${para(4)}</details></details>
    <details id="c" open><summary>Open title</summary>${para(5)}</details><details id="d"><summary>Nothing said here</summary>${para(6)}</details><div class="shut">${para(7)}</div><p>The end.</p></main>`,
};
// A page as long as a book: about 300,000 letters.
PAGES.huge = `<!doctype html><title>Huge</title><style>${css}</style><main><h1>Huge</h1>${Array.from({ length: 3000 }, (_, i) => para(i + 1)).join("")}</main>`;
// A page that keeps what you enter in the browser, as many reports do.
PAGES.notes = `<!doctype html><title>Notes</title><style>${css}</style><main><h1>Notes</h1><input id="n" aria-label="note">${body()}</main><script>n.value=localStorage.getItem("note")||"";n.oninput=()=>localStorage.setItem("note",n.value)</script>`;
PAGES.work = `<!doctype html><title>Work</title><meta name="viewport" content="width=device-width"><style>${css}</style><main><h1>Work</h1>${para(1)}${para(2)}</main>`;
PAGES.plain = PAGES.styled = PAGES.odd = PAGES.serif = PAGES.long;
for (const [name, html] of Object.entries(PAGES)) { mkdirSync(join(T, "state/site", name), { recursive: true }); writeFileSync(join(T, "state/site", name, "index.html"), html); }
const build = (version) => execFileSync("python3", ["-c", `
import sys,test_dev;m=test_dev.load()
m.CONFIG["name"]="Alex";m.CONFIG["lang"]="en";v=sys.argv[1]
mint,_=m.look(m.STYLES["mint"]);letter,_=m.look(m.STYLES["letter"]);odd={"day":{"bg":"red;} *{display:none","fg":"#123456","evil":"#ffffff"},"shape":"x","corners":"9px","font":"constructor"}
test_dev.build(m,{"long":{"updated":v},"inner":{"updated":v},"fold":{"updated":v},"plain":{"updated":v},"styled":{"updated":v,"style":mint},"odd":{"updated":v,"style":odd},"serif":{"updated":v,"style":letter},"huge":{"updated":v},"notes":{"updated":v},"work":{"updated":v}})`, version], { env, stdio: "inherit" });
let version = 1; build("1");
const key = readFileSync(join(T, "conf/owner-key"), "utf8").trim();
const said = openSync(join(T, "server.log"), "a");
const server = spawn("node_modules/.bin/wrangler", ["dev", "--local", "--port", PORT, "--config", join(T, "state/build/wrangler.json")], { env, stdio: ["ignore", said, said], detached: true });
for (let i = 0; i < 80 && !(await fetch(`${B}/robots.txt`).catch(() => null)); i++) await new Promise((ok) => setTimeout(ok, 500));
const access = (slug, who) => fetch(`${B}/_api/access`, { method: "PUT", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ slug, access: who }) });

let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${detail}`}`); };
// Top of a paragraph's marked words, and whether the comments cover them.
const where = (page, id) => page.evaluate((id) => {
  const t = document.getElementById(id).firstChild, r = document.createRange(); r.setStart(t, 120); r.setEnd(t, 160);
  const p = document.getElementById("share-ui")?.shadowRoot.querySelector(".panel")?.getBoundingClientRect(), b = r.getBoundingClientRect();
  const covered = !!p && b.right > p.left + 1 && b.bottom > p.top + 1;
  return { top: [...r.getClientRects()].find((x) => x.width > 6).top, bottom: b.bottom, seen: b.top >= 0 && b.bottom <= innerHeight && !covered };
}, id);
const box = (page) => page.evaluate(() => {
  const r = document.getElementById("share-ui").shadowRoot.querySelector(".note")?.getBoundingClientRect();
  const s = document.getElementById("share-ui").shadowRoot.querySelector(".tape")?.getBoundingClientRect(); // the strip holds the box to its passage
  return r && { top: r.top, bottom: r.bottom, strip: s && [s.top, s.bottom], inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth };
});
const mark = async (page, id, y) => {
  await page.evaluate(([id, y]) => {
    const t = document.getElementById(id).firstChild, r = document.createRange(); r.setStart(t, 120); r.setEnd(t, 160);
    const box = document.querySelector("main"), el = box.scrollHeight > box.clientHeight + 5 ? box : document.scrollingElement;
    el.scrollTo({ top: el.scrollTop + r.getBoundingClientRect().top - y, behavior: "instant" });
  }, [id, y]);
  await page.waitForTimeout(250);
  await page.evaluate((id) => {
    const t = document.getElementById(id).firstChild, r = document.createRange(); r.setStart(t, 120); r.setEnd(t, 160);
    getSelection().removeAllRanges(); getSelection().addRange(r); document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  }, id);
};
const button = (page, name) => page.getByRole("button", { name, exact: true });

try {
  await access("long", "feedback"); await access("inner", "feedback"); await access("plain", "feedback"); await access("styled", "feedback"); await access("odd", "feedback"); await access("serif", "feedback"); await access("huge", "feedback"); await access("work", "feedback");

  // ---------- the button that has the comments worked in. This test is the owner's computer: it holds the line and says how it stands. ----------
  const api = async (method, what, body) => (await fetch(`${B}/_api/${what}`, { method, headers: { Authorization: `Bearer ${key}` }, body: body && JSON.stringify({ slug: "work", ...body }) })).json();
  const PICTURES = process.env.SHARE_TEST_PICTURES; // a folder: keeps a picture of each state
  for (const [engine, type, more] of [["chromium", chromium, {}], ["webkit", webkit, { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }], ["chromium de", chromium, { locale: "de", colorScheme: "dark" }]]) {
    const de = engine.endsWith("de"), T = (en, german) => (de ? german : en), browser = await type.launch(), at = `${engine}: work`;
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, ...more }), guest = await (await browser.newContext(more)).newPage();
    await ctx.addCookies([{ name: "__Host-share", value: key, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]).catch(() => {});
    if (engine === "webkit") await ctx.route(`${B}/**`, async (r) => { try { await r.fulfill({ response: await r.fetch({ headers: { ...r.request().headers(), cookie: `__Host-share=${key}`, origin: B } }) }); } catch {} }); // WebKit keeps no Secure cookie over http
    if (de) await ctx.route(`${B}/work/`, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace('data-lang="en"', 'data-lang="de"') }); });
    const page = await ctx.newPage(), foot = page.locator(".foot"), said = async (text, name) => {
      await look(); // coming back to the tab asks at once; otherwise the page does so every few seconds
      const there = await foot.getByText(text, { exact: false }).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
      check(`${at}: ${name}`, there, await foot.innerText({ timeout: 500 }).catch(() => "no foot"));
      if (PICTURES) await page.screenshot({ path: join(PICTURES, `${engine.replace(" ", "-")}-${name.replace(/\W+/g, "-")}.png`) });
    };
    const say = async (body, name) => { await api("POST", "comments", { path: "", body, name: name || "x", ...(name && { parent: (await all()).at(-1).id }) }); };
    const all = async () => (await (await fetch(`${B}/_api/page?slug=work&path=`, { headers: { Authorization: `Bearer ${key}` } })).json()).comments.filter((c) => !c.parent);
    const owner = (method, what, body) => page.evaluate(([method, what, body]) => fetch(`/_api/${what}`, { method, body: JSON.stringify({ slug: "work", path: "", ...body }) }).then((r) => r.status), [method, what, body]);
    const list = () => page.getByRole("button", { name: T("Comments, ", "Kommentare, ") }).click(), work = page.getByRole("button", { name: T(/^Send \d comments? to your agent/, /^\d Kommentare? einarbeiten lassen/) });
    const look = () => page.evaluate(() => dispatchEvent(new Event("focus")));
    await api("DELETE", "listen", {}); for (const c of await all()) await api("DELETE", `comments/${c.id}`, {});
    await page.goto(`${B}/work/`); await page.locator(".bar").waitFor();
    for (const body of ["one", "two", "three"]) await owner("POST", "comments", { body });
    await look(); await list(); await said(T("Copy the task", "Auftrag für den Agent kopieren"), "not switched on, so the task is copied as before"); check(`${at}: no button for it either`, (await work.count()) === 0);
    let wishes = []; const line = new WebSocket(`${B.replace("http", "ws")}/_api/listen`, { headers: { Authorization: `Bearer ${key}` } });
    line.onmessage = (e) => { wishes = JSON.parse(e.data); }; await new Promise((ok) => { line.onopen = ok; });
    await said(T("Goes to the thread that made this page", "Geht an den Thread, der diese Seite gemacht hat"), "the button says where it goes");
    await guest.goto(`${B}/work/`); await guest.locator(".bar button").first().click(); await guest.locator(".panel").waitFor(); check(`${at}: guests don't have it`, (await guest.locator(".foot").count()) === 0);
    const pressed = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/_api/work")).catch(() => null); await work.click();
    check(`${at}: the wish says which page, and nothing else`, (await pressed)?.postData() === '{"slug":"work"}', (await pressed)?.postData()); await said(T("Sent", "Geschickt"), "sent");
    const tell = (state) => api("PATCH", "listen", { id: wishes[0].id, state }), ids = (await all()).map((c) => c.id), close = (i) => api("PATCH", `comments/${ids[i]}`, { resolved: true });
    await tell("waits"); await said(T("waiting for your answer", "wartet im Chat auf deine Antwort"), "the thread waits for an answer");
    await tell("off"); await said(T("app isn't running", "App des Agents läuft gerade nicht"), "the app isn't running");
    await tell("given"); await said(T("0 of 3 done", "0 von 3 erledigt"), "working"); check(`${at}: it can't be taken back any more`, (await foot.getByRole("button").count()) === 0);
    await close(0); await said(T("1 of 3 done", "1 von 3 erledigt"), "working, the first is done");
    await close(1); await say("Which one?", "Claude"); await said(T("There is a question for you", "Es gibt eine Rückfrage an dich"), "a question for the owner");
    await owner("POST", "comments", { body: "The second", parent: ids[2] }); await said(T("Send 1 comment to your agent", "1 Kommentar einarbeiten lassen"), "answered, so it can go again");
    line.close(); await page.waitForTimeout(500); await said(T("can't be reached", "nicht erreichbar"), "the computer is away, before pressing");
    await work.click(); await said(T("Noted", "Vorgemerkt"), "noted"); await page.getByRole("button", { name: T("Take back", "Zurückziehen") }).click(); await work.waitFor(); check(`${at}: taken back`, true);
    const again = new WebSocket(`${B.replace("http", "ws")}/_api/listen`, { headers: { Authorization: `Bearer ${key}` } }); again.onmessage = line.onmessage; await new Promise((ok) => { again.onopen = ok; });
    await work.click(); for (let i = 0; i < 40 && !wishes.length; i++) await page.waitForTimeout(100); await tell("nobody"); await said(T("No thread for this page", "Kein Thread für diese Seite"), "no thread known");
    check(`${at}: … then the task can be copied`, await page.getByRole("button", { name: T("Copy the task", "Auftrag für den Agent") }).isVisible());
    await close(2); await look(); await page.waitForTimeout(400); check(`${at}: nothing open, nothing to press`, (await foot.locator("button").count()) === 0);
    again.close(); await browser.close();
  }
  await api("DELETE", "listen", {});

  for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
    const browser = await type.launch();
    for (const [w, ht] of [[1600, 1000], [1200, 800], [900, 700], [760, 900], [390, 780]]) for (const slug of ["long", "inner"]) {
      const page = await browser.newPage({ viewport: { width: w, height: ht } }), at = `${engine} ${w}px ${slug}`;
      await page.goto(`${B}/${slug}/`); await button(page, "Comments, 0 open").waitFor();
      for (const [spot, y] of [["high", ht * 0.2], ["low", ht * 0.75]]) {
        await mark(page, "p17", y);
        if (spot === "high") { // scrolling after selecting must not lose the button
          await page.evaluate(() => { const box = document.querySelector("main"); (box.scrollHeight > box.clientHeight + 5 ? box : document.scrollingElement).scrollBy({ top: -40, behavior: "instant" }); });
          // A slow machine delivers the scroll seconds late on a browser's first page, so wait for the button instead of a fixed time.
          let p, c, good; const from = Date.now();
          do {
            await page.waitForTimeout(400); p = await where(page, "p17");
            c = await button(page, "Comment").boundingBox({ timeout: 500 }).catch(() => null); good = c && c.y > p.top && c.y < p.top + 120;
          } while (!good && Date.now() - from < 15000);
          if (Date.now() - from > 2000) console.log(`     ${at}: the button took ${Date.now() - from} ms`);
          check(`${at}: the Comment button follows the selected text`, good, JSON.stringify([p, c]));
        }
        const a = await where(page, "p17");
        await button(page, "Comment").click(); await page.waitForTimeout(400);
        const b = await where(page, "p17"), n = await box(page);
        check(`${at}, passage ${spot}: the page stays put while commenting`, Math.abs(a.top - b.top) < 1, `${a.top} -> ${b.top}`);
        check(`${at}, passage ${spot}: the box is next to it and covers none of it`, n && n.inside && (Math.abs(n.top - b.bottom) < 12 || Math.abs(n.bottom - b.top) < 12), JSON.stringify([b, n]));
        check(`${at}, passage ${spot}: the strip sticks to the side next to the passage`, n?.strip && (n.top > b.top ? Math.abs((n.strip[0] + n.strip[1]) / 2 - n.top) < 8 && n.strip[0] > b.bottom - 5 : Math.abs((n.strip[0] + n.strip[1]) / 2 - n.bottom) < 8 && n.strip[1] < b.top + 5), JSON.stringify([b, n]));
        await page.keyboard.type("unsent"); await page.keyboard.press("Escape");
        check(`${at}, passage ${spot}: Esc closes the box`, !(await box(page)));
        // The same with the list of all comments.
        await button(page, "Comments, 0 open").click(); await page.waitForTimeout(600);
        const c = await where(page, "p17");
        if (spot === "high") check(`${at}: stays in place when the comments open`, Math.abs(a.top - c.top) < 45 && c.seen, `${a.top} -> ${c.top}`);
        await button(page, "Close (Esc)").or(button(page, "Close (esc)")).click(); await page.waitForTimeout(600);
        const d = await where(page, "p17");
        if (spot === "high") check(`${at}: stays in place when the comments close`, Math.abs(d.top - c.top) < 45, `${c.top} -> ${d.top}`);
      }
      // Without a passage: the text about a third down.
      await mark(page, "p25", ht * 0.3); await page.evaluate(() => getSelection().removeAllRanges());
      const a = await where(page, "p25");
      await button(page, "Comments, 0 open").click(); await page.waitForTimeout(600);
      const b = await where(page, "p25");
      check(`${at}: reading place stays when the comments open`, Math.abs(a.top - b.top) < 60 && b.seen, `${a.top} -> ${b.top}`);
      await page.close();
    }

    // The owner's own look: ours changes, the page doesn't. Whatever isn't a colour, a known shape or a known font is left out.
    const seen = {};
    for (const [slug, colorScheme] of [["plain", "light"], ["styled", "light"], ["styled", "dark"], ["odd", "light"], ["serif", "light"]]) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, colorScheme }); page.on("pageerror", (e) => check("no script error", false, e.message));
      await page.goto(`${B}/${slug}/`); await button(page, "Comments, 0 open").waitFor(); await mark(page, "p17", 300); await button(page, "Comment").click(); await page.waitForTimeout(400);
      const n = await box(page), at = await where(page, "p17");
      seen[`${slug} ${colorScheme}`] = await page.evaluate(() => {
        const root = document.getElementById("share-ui").shadowRoot, of = (s) => getComputedStyle(root.querySelector(s));
        return { bg: of(".note").backgroundColor, fg: of(".note").color, main: of(".note .main").backgroundColor, corner: of(".note").borderRadius, font: of(".note").fontFamily, tape: of(".tape").display,
          lit: [...document.head.querySelectorAll("style")].at(-1).textContent, page: [getComputedStyle(document.body).font, getComputedStyle(document.body).color, document.body.scrollHeight] };
      });
      check(`${engine}: ${slug} by ${colorScheme}: the box is next to the passage`, n?.inside && Math.abs(n.top - at.bottom) < 12, JSON.stringify([n, at]));
      await page.close();
    }
    const plain = seen["plain light"], day = seen["styled light"], night = seen["styled dark"], odd = seen["odd light"], serif = seen["serif light"];
    check(`${engine}: a page takes the look of its style`, day.fg === "rgb(16, 51, 42)" && day.main === "rgb(11, 107, 74)" && day.corner === "18px" && serif.font.includes("Georgia") && day.tape === "none" && day.lit.includes("#a5ecc966"), JSON.stringify(day));
    check(`${engine}: also by night`, night.bg !== day.bg && night.fg !== day.fg, JSON.stringify(night));
    check(`${engine}: without a style it is Tapey's`, plain.fg === "rgb(43, 26, 18)" && plain.corner === "14px" && plain.tape === "block" && plain.lit.includes("#ffc23366"), JSON.stringify(plain));
    check(`${engine}: a style never changes the page itself`, [day, night, odd, serif].every((x) => String(x.page) === String(plain.page)), JSON.stringify([plain.page, day.page]));
    check(`${engine}: what isn't a colour stays out`, odd.fg === "rgb(18, 52, 86)" && String([odd.bg, odd.corner, odd.font, odd.tape]) === String([plain.bg, plain.corner, plain.font, plain.tape]), JSON.stringify(odd));

    const owner = await browser.newContext({ viewport: { width: 1200, height: 800 }, ...(engine === "chromium" && { permissions: ["clipboard-read", "clipboard-write"] }) });
    await access("long", "link");
    const reader = await owner.newPage(); // not signed in yet: gets no script from us
    const top = (id) => reader.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top, id);
    for (const id of ["chapter-7", "chapter-7-verdict"]) {
      await reader.goto(`${B}/long/#${id}`); await reader.waitForTimeout(1500);
      check(`${engine}: reader without script lands on #${id}`, Math.abs(await top(id)) < 60 && !(await reader.$("#share-ui")), await top(id));
      await reader.goto("about:blank");
    }
    await reader.goto(`${B}/long/#hidden-part`); await reader.waitForTimeout(1500);
    check(`${engine}: link opens the closed <details>`, await reader.evaluate(() => document.querySelector("details").open));
    if (engine === "chromium") {
      await owner.addCookies([{ name: "__Host-share", value: key, url: B, secure: true, httpOnly: true, sameSite: "Lax" }].map(({ url, ...c }) => ({ ...c, domain: "localhost", path: "/" })));
      const page = await owner.newPage(), clip = () => page.evaluate(() => navigator.clipboard.readText());
      await page.goto(`${B}/long/`); await button(page, "Share").waitFor();
      await page.locator("#chapter-3").scrollIntoViewIfNeeded(); await page.waitForTimeout(700);
      await page.locator("#chapter-3").hover(); await button(page, "Copy link to this section").click();
      check("a heading copies its link", (await clip()) === `${B}/long/#chapter-3`, await clip());
      await page.evaluate(() => { document.getElementById("chapter-5").scrollIntoView({ behavior: "instant" }); });
      await button(page, "Share").click(); await button(page, "Copy link to “Chapter 5”").click();
      check("the share dialog copies the section on screen", (await clip()) === `${B}/long/#chapter-5`, await clip());
    }
    await access("long", "feedback");

    // A whole round: write, send, open at the passage, answer, done.
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } }), page = await ctx.newPage();
    await ctx.addCookies([{ name: "__Host-share", value: key, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    if (engine === "webkit") await ctx.route(`${B}/**`, async (r) => { // WebKit keeps no Secure cookie over http
      try { await r.fulfill({ response: await r.fetch({ headers: { ...r.request().headers(), cookie: `__Host-share=${key}`, origin: B } }) }); } catch {}
    });
    page.on("pageerror", (e) => check("no script error", false, e.message));
    await page.goto(`${B}/inner/`); await button(page, "Share").waitFor();
    const pin = page.getByRole("button", { name: /^Open comment/ });
    await mark(page, "p17", 300); await button(page, "Comment").click();
    await page.keyboard.type("half a thought"); await page.keyboard.press("Escape");
    await mark(page, "p17", 300); await button(page, "Comment").click();
    const text = page.getByRole("textbox", { name: "Write a comment" });
    check(`${engine}: text survives Esc`, (await text.inputValue()) === "half a thought");
    const cancel = button(page, "Cancel"), chip = () => cancel.locator("kbd").textContent();
    check(`${engine}: Cancel shows its key`, /^esc$/i.test(await chip()) && (await cancel.getAttribute("aria-keyshortcuts")) === "Escape");
    await cancel.focus(); await page.keyboard.press("Escape");
    check(`${engine}: Esc also works from a button of the box`, !(await box(page)));
    await mark(page, "p17", 300); await button(page, "Comment").click();
    await text.fill("Is this true?"); await page.keyboard.press("Enter"); await pin.waitFor();
    check(`${engine}: box is gone after sending, a pin marks the place`, !(await box(page)) && (await button(page, "Comments, 1 open").count()) === 1);
    const before = await where(page, "p17"); await pin.click();
    check(`${engine}: the pin opens the thread there`, (await box(page))?.inside && (await page.getByText("Is this true?").count()) === 1 && (await where(page, "p17")).top === before.top);
    await button(page, "Reply").click(); check(`${engine}: a reply shows the key too`, /^esc$/i.test(await chip())); await page.keyboard.press("Escape");
    check(`${engine}: Esc cancels the reply, the thread stays open`, !(await cancel.count()) && !!(await box(page)));
    await button(page, "Reply").click(); await page.getByRole("textbox", { name: "Reply" }).fill("Yes."); await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Open comment with 1 reply" }).waitFor();
    const gap = () => page.evaluate(() => { const r = document.getElementById("share-ui").shadowRoot, t = document.getElementById("p17").firstChild, g = document.createRange(); g.setStart(t, 120); g.setEnd(t, 160); return r.querySelector(".pin").getBoundingClientRect().top - [...g.getClientRects()].at(-1).top; });
    const g1 = await gap(); await page.evaluate(() => document.querySelector("main").scrollBy(0, 90)); await page.waitForTimeout(200);
    check(`${engine}: pin scrolls along in a page with its own scrolling area`, Math.abs(g1 - (await gap())) < 1.5, `${g1} ${await gap()}`);
    await button(page, "Done").click(); await page.waitForFunction(() => !document.getElementById("share-ui").shadowRoot.querySelector(".note,.pin"));
    check(`${engine}: done closes the box and takes the pin away`, true);
    // The page says the same thing many times: the comment belongs to the one that was marked.
    await page.evaluate(() => { const d = document.createElement("div"); d.innerHTML = "<p>The same words in every row of this list, and nothing else around them at all.</p>".repeat(9); document.querySelector("main").prepend(d);
      document.querySelector("main").scrollTop = 0; const t = d.children[6].firstChild, r = document.createRange(); r.setStart(t, 4); r.setEnd(t, 14);
      getSelection().removeAllRanges(); getSelection().addRange(r); document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
    await button(page, "Comment").click(); await text.fill("Here"); await page.keyboard.press("Enter"); await pin.waitFor();
    check(`${engine}: repeated text keeps its comment in the right row`, await page.evaluate(() => Math.abs(document.querySelector("main > div").children[6].getBoundingClientRect().top - document.getElementById("share-ui").shadowRoot.querySelector(".pin").getBoundingClientRect().top) < 25));
    if (engine === "chromium") {
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
      await button(page, "Comments, 1 open").click(); await button(page, "Copy the task for your agent").click();
      const task = await page.evaluate(() => navigator.clipboard.readText());
      check("the task for the agent names the command that published the page", task.includes(`tapey comments ${B}/inner/`), task);
      await page.keyboard.press("Escape");
    }
    await pin.click(); await button(page, "Done").click(); await pin.waitFor({ state: "detached" });

    // Comments in closed parts of the page: one number at the title instead of numbers all over the empty space.
    const post = (quote) => fetch(`${B}/_api/comments`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ slug: "fold", path: "", name: engine, body: "Hm", anchor: { quote } }) }).then((r) => r.json());
    const said = []; for (const quote of ["Paragraph 1.", "First title", "end2.", "end3.", "end4.", "end5.", "end7."]) said.push(await post(quote));
    await page.goto(`${B}/fold/`); await button(page, "Comments, 7 open").waitFor(); await page.waitForTimeout(300);
    const numbers = () => page.evaluate(() => [...document.getElementById("share-ui").shadowRoot.querySelectorAll(".pin")].map((p) => { const b = p.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      const near = [...document.querySelectorAll("summary,p")].filter((e) => e.checkVisibility() && !e.closest(".shut")).find((e) => { const r = e.getBoundingClientRect(); return x >= r.left - 5 && x <= r.right + 30 && y >= r.top - 12 && y <= r.bottom + 5; });
      return `${near?.textContent.trim().slice(0, 12)}: ${p.getAttribute("aria-label")}`; }).sort().join(" | "));
    const shut = await numbers(), tall = () => page.evaluate(() => document.documentElement.scrollHeight - Math.max(innerHeight, Math.ceil(document.querySelector("main").getBoundingClientRect().bottom + scrollY)));
    check(`${engine}: numbers only where something is to be seen`, shut === "First title: Open comment | First title: Open this part: 3 comments inside | Paragraph 1.: Open comment | Paragraph 5.: Open comment", shut);
    check(`${engine}: hidden comments don't make the page longer`, (await tall()) <= 1, await tall());
    await button(page, "Open this part: 3 comments inside").click(); await page.waitForTimeout(300);
    check(`${engine}: a click opens that part, the numbers go to their passages`, (await numbers()) === "First title: Open comment | Nested title: Open this part: 1 comment inside | Paragraph 1.: Open comment | Paragraph 2.: Open comment | Paragraph 3.: Open comment | Paragraph 5.: Open comment", await numbers());
    if (engine === "chromium") { // the link button of a heading leaves the number free
      const pinned = await button(page, "Open this part: 1 comment inside").boundingBox(); await page.locator("#b h3").hover(); const link = await button(page, "Copy link to this section").boundingBox();
      check("a heading's link button steps aside for the number", link.x >= pinned.x + pinned.width, JSON.stringify([pinned, link]));
    }
    await page.evaluate(() => { scrollTo(0, 0); }); await page.getByRole("button", { name: "Open comment", exact: true }).nth(2).click(); const had = await box(page);
    await page.evaluate(() => { document.getElementById("a").open = false; }); await page.waitForTimeout(300);
    check(`${engine}: closing the part takes the box and the numbers along`, had && !(await box(page)) && (await numbers()) === shut, `${JSON.stringify(had)} ${await numbers()}`);
    for (const { id } of said) await fetch(`${B}/_api/comments/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}` } });

    // On a very long page the Comment button still comes at once, and so does the comment after Enter.
    await page.goto(`${B}/huge/`); await button(page, "Share").waitFor(); await mark(page, "p1500", 300);
    let t0 = Date.now(); await button(page, "Comment").waitFor({ timeout: 10000 }); const shown = Date.now() - t0;
    check(`${engine}: long page: the Comment button comes at once`, shown < 400, `${shown} ms`);
    await button(page, "Comment").click(); await page.keyboard.type("quick"); t0 = Date.now(); await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "Write a comment" }).waitFor({ state: "detached", timeout: 15000 }); const sent = Date.now() - t0;
    check(`${engine}: long page: Enter sends the comment at once`, sent < 1200, `${sent} ms`);

    // A new version arrives while the page is open: it loads by itself, the text stays in place.
    for (const slug of ["long", "inner"]) {
      await page.goto(`${B}/${slug}/`); await button(page, "Share").waitFor(); await mark(page, "p17", 260);
      await page.evaluate(() => getSelection().removeAllRanges()); const a = await where(page, "p17");
      const file = join(T, "state/site", slug, "index.html"), focus = () => page.evaluate(() => dispatchEvent(new Event("focus")));
      writeFileSync(file, PAGES[slug].replace(/<h2>Chapter 2</, `<p id="new${++version}">A new paragraph further up. ${"More text. ".repeat(80)}</p>$&`)); build(String(version));
      for (let i = 0; i < 60 && (await (await fetch(`${B}/_api/page?slug=${slug}`, { headers: { Authorization: `Bearer ${key}` } })).json().catch(() => ({}))).version !== String(version); i++) await new Promise((ok) => setTimeout(ok, 250));
      if (slug === "long") {
        await mark(page, "p17", a.top); await button(page, "Comment").click(); await page.keyboard.type("writing"); await focus(); await page.waitForTimeout(700);
        check(`${engine}: no reload while a comment is being written`, (await page.locator(`#new${version}`).count()) === 0 && (await page.getByRole("textbox", { name: "Write a comment" }).inputValue()) === "writing");
        await button(page, "Cancel").click();
      }
      await focus(); await page.locator(`#new${version}`).waitFor({ state: "attached" }); await page.getByText("Updated to the new version").waitFor(); await page.waitForTimeout(900);
      const b = await where(page, "p17");
      check(`${engine}: new version of ${slug} loads by itself, text stays in place`, Math.abs(a.top - b.top) < 4, `${a.top} -> ${b.top}`);
      await focus(); await page.waitForTimeout(500); check(`${engine}: and only once`, (await page.locator(".tip").count()) <= 1 && (await button(page, "Load new version").count()) === 0);
    }
    await browser.close();
  }

  // ---------- the pages move to another address, and back ----------
  // Real names over HTTPS, because everything here depends on what browsers take for one site: Chromium and WebKit
  // reach *.workers.dev through a proxy that ends at the Worker of this test.
  const OLD = "https://old.acc.workers.dev", NEW = "https://new.acc.workers.dev", seen = [];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=acc.workers.dev", "-addext", "subjectAltName=DNS:*.acc.workers.dev", "-keyout", join(T, "key.pem"), "-out", join(T, "cert.pem")], { stdio: "ignore" });
  const front = https.createServer({ key: readFileSync(join(T, "key.pem")), cert: readFileSync(join(T, "cert.pem")) }, (req, res) => {
    seen.push(`${req.headers.host}${req.url}`);
    const headers = { ...req.headers }, blind = headers["x-no-cookies"]; delete headers["accept-encoding"];
    if (headers.origin) headers.origin = headers.origin.replace("https:", "http:"); // the Worker of this test sees http
    if (blind) delete headers.cookie;
    req.pipe(http.request({ host: "127.0.0.1", port: PORT, method: req.method, path: req.url, headers }, (r) => {
      if (blind) delete r.headers["set-cookie"];
      res.writeHead(r.statusCode, r.headers); r.pipe(res);
    }).on("error", () => res.destroy()));
  }).listen(0, "127.0.0.1");
  const proxy = http.createServer().on("connect", (req, socket) => { const to = connect(front.address().port, "127.0.0.1", () => { socket.write("HTTP/1.1 200 OK\r\n\r\n"); to.pipe(socket); socket.pipe(to); }); to.on("error", () => socket.destroy()); socket.on("error", () => to.destroy()); }).listen(0, "127.0.0.1");
  await Promise.all([front, proxy].map((s) => s.listening || new Promise((ok) => s.on("listening", ok))));
  const status = (host, path) => new Promise((ok) => http.get({ host: "127.0.0.1", port: PORT, path, headers: { Host: host.slice(8) } }, (r) => { r.resume(); ok(r.statusCode); }).on("error", () => ok(0)));
  let moves = 0;
  const live = async (host, before) => {
    writeFileSync(join(T, "conf/account.json"), JSON.stringify({ id: "a", host: host.slice(8), ...(before && { before: before.slice(8), moved: ++moves }) })); build(String(version)); // a move is no new version
    const there = async () => (await status(host, "/_move")) === (before ? 200 : 401) && (!before || (await status(before, "/_move")) === 401);
    for (let i = 0; i < 80 && !(await there()); i++) await new Promise((ok) => setTimeout(ok, 250));
    await new Promise((ok) => setTimeout(ok, 500));
  };
  await access("long", "feedback"); await access("plain", "link");
  for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
    await live(OLD);
    const browser = await type.launch({ proxy: { server: `http://127.0.0.1:${proxy.address().port}` } });
    const device = (more = {}) => browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 }, ...more });
    const note = (page) => page.getByRole("textbox", { name: "note" }), at = (page, url) => page.waitForURL(url, { timeout: 15000 }).then(() => true, () => page.url());
    const signIn = async (ctx) => { const page = await ctx.newPage(); await page.goto(`${OLD}/_login#${key}`); await page.getByText("Signed in.").waitFor(); return page; };
    const top = (page, id) => page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, id);
    const mac = await device(), phone = await device(), guest = await device(), open = await signIn(mac), second = await signIn(phone);
    await open.goto(`${OLD}/long/`); await button(open, "Share").waitFor(); await mark(open, "p17", 260);
    for (const [ctx, text] of [[mac, "one"], [phone, "on the phone"]]) { const page = await ctx.newPage(); await page.goto(`${OLD}/notes/`); await note(page).fill(text); await page.close(); }

    await live(NEW, OLD); seen.length = 0;
    await button(open, "Comment").click(); await open.keyboard.type(`still here, ${engine}`); await open.keyboard.press("Enter");
    await open.getByRole("button", { name: "Open comment" }).first().waitFor(); check(`${engine}: moved: a page that was open can still comment`, open.url() === `${OLD}/long/`);
    const page = await mac.newPage(); await page.goto(`${OLD}/notes/#chapter-7`);
    check(`${engine}: moved: an old link leads to the new address, with its section`, (await at(page, `${NEW}/notes/#chapter-7`)) === true, page.url());
    await button(page, "Share").waitFor(); check(`${engine}: moved: still signed in, and what the page kept is there`, (await note(page).inputValue()) === "one", await note(page).inputValue());
    await page.waitForTimeout(500); check(`${engine}: moved: the section is on screen`, Math.abs(await top(page, "chapter-7")) < 60, await top(page, "chapter-7"));
    check(`${engine}: moved: no script can read the sign-in`, (await page.evaluate(() => document.cookie + JSON.stringify(localStorage))).includes(key) === false);
    await page.goBack().catch(() => {}); check(`${engine}: moved: Back doesn't stop at the step in between`, !page.url().includes("/_move"), page.url());
    await page.goto(`${NEW}/notes/`); await note(page).fill("two"); await page.goto(`${OLD}/notes/`); await at(page, `${NEW}/notes/`);
    check(`${engine}: moved: an old link later on brings nothing old back`, (await note(page).inputValue()) === "two", await note(page).inputValue());
    await open.evaluate(() => { localStorage.setItem("late", "from the open page"); let s = ""; while (s.length < 3e6) s += Math.random().toString(36).slice(2); localStorage.setItem("huge", s); }); await page.goto(`${OLD}/notes/`); await at(page, `${NEW}/notes/`);
    check(`${engine}: moved: but what an open page kept since then arrives`, (await page.evaluate(() => localStorage.getItem("late"))) === "from the open page");

    check(`${engine}: moved: … also if something else is too big to go along`, (await page.evaluate(() => localStorage.getItem("huge"))) === null);
    // Only the old address can put something there: the key comes in a cookie, and nobody else knows it.
    const evil = Buffer.from(JSON.stringify({ kept: [["evil", "1"]], tab: [] })).toString("base64");
    await page.goto(`${NEW}/_move?to=/notes/#~${evil}~#chapter-3`); await at(page, `${NEW}/notes/#chapter-3`);
    check(`${engine}: moved: nobody else can put anything there`, page.url() === `${NEW}/notes/#chapter-3` && (await page.evaluate(() => localStorage.getItem("evil"))) === null, page.url());
    seen.length = 0; await second.goto(`${NEW}/notes/#chapter-3`); check(`${engine}: moved: another device, straight to the new address`, (await at(second, `${NEW}/notes/#chapter-3`)) === true, second.url());
    await button(second, "Share").waitFor(); check(`${engine}: moved: … is signed in, with what it kept`, (await note(second).inputValue()) === "on the phone", await note(second).inputValue());
    const steps = seen.length; await second.reload(); await button(second, "Share").waitFor(); check(`${engine}: moved: … and goes round only once`, !seen.slice(steps).some((u) => u.includes("/_move")), seen.join(" "));
    seen.length = 0; const stranger = await guest.newPage(); await stranger.goto(`${OLD}/notes/#chapter-7`); await at(stranger, `${NEW}/notes/#chapter-7`);
    check(`${engine}: moved: strangers get the sign-in page, without going round`, (await stranger.getByPlaceholder("Key").count()) === 1 && seen.filter((u) => u.includes("/_move")).length === 1, `${stranger.url()} ${seen}`);
    await stranger.getByPlaceholder("Key").fill(key); await button(stranger, "Sign in").click(); await button(stranger, "Share").waitFor(); check(`${engine}: moved: signing in there works`, stranger.url() === `${NEW}/notes/#chapter-7`, stranger.url());
    for (const [what, more, script] of [["reader", {}], ["reader without JavaScript", { javaScriptEnabled: false }], ["reader without cookies", { extraHTTPHeaders: { "x-no-cookies": "1" } }],
      ["reader whose browser keeps nothing", {}, () => { for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { get() { throw new Error("blocked"); } }); }],
      ["reader whose storage is full", {}, () => { Storage.prototype.setItem = () => { throw new Error("full"); }; }]]) {
      const ctx = await device(more), page = await ctx.newPage(); if (script) await ctx.addInitScript(script);
      for (const from of [OLD, NEW]) { await page.goto(`${from}/plain/#chapter-7`); const there = await at(page, (u) => u.origin === NEW && u.pathname === "/plain/");
        await page.getByRole("heading", { name: "Chapter 7", exact: true }).waitFor(); check(`${engine}: moved: ${what} arrives from ${from.slice(8, 11)}`, there === true && !(await page.content()).includes("<script"), page.url()); }
      await ctx.close();
    }
    const was = await where(open, "p17"); build(String(++version)); for (let i = 0; i < 60 && (await (await fetch(`${B}/_api/page?slug=long`, { headers: { Authorization: `Bearer ${key}` } })).json().catch(() => ({}))).version !== String(version); i++) await new Promise((ok) => setTimeout(ok, 250));
    await open.evaluate(() => dispatchEvent(new Event("focus"))).catch(() => {}); // it may be on its way by itself already
    await at(open, `${NEW}/long/`); await button(open, "Share").waitFor(); await open.waitForTimeout(900);
    check(`${engine}: moved: a new version brings the open page along, at the same text`, Math.abs(was.top - (await where(open, "p17")).top) < 4, `${was.top} -> ${(await where(open, "p17")).top}`);

    await live(OLD, NEW);
    await page.goto(`${OLD}/notes/#chapter-7`); check(`${engine}: moved back: the old address again`, (await at(page, `${OLD}/notes/#chapter-7`)) === true, page.url());
    await button(page, "Share").waitFor(); check(`${engine}: moved back: what was entered in between is there`, (await note(page).inputValue()) === "two", await note(page).inputValue());
    await note(page).fill("three"); await page.goto(`${NEW}/notes/#chapter-3`); check(`${engine}: moved back: a link from in between leads back`, (await at(page, `${OLD}/notes/#chapter-3`)) === true && (await note(page).inputValue()) === "three", page.url());
    await live(NEW, OLD);
    await page.goto(`${NEW}/notes/`); await at(page, `${NEW}/notes/`); check(`${engine}: moved once more: the newest again`, (await note(page).inputValue()) === "three", await note(page).inputValue());
    check(`${engine}: the key was never in an address`, !seen.some((u) => u.includes(key)));
    await browser.close();
  }
  front.close(); proxy.close();
} finally {
  if (server.exitCode !== null || server.signalCode) console.log(`The local server died (${server.exitCode ?? server.signalCode}). It said:\n${readFileSync(join(T, "server.log"), "utf8").slice(-3000)}`);
  try { process.kill(-server.pid); } catch {} // it mustn't hide what went wrong above
  rmSync(T, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : "ALL OK"); process.exit(failed ? 1 : 0);
