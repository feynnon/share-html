// Opens made-up pages in Chromium and Safari's engine and checks that nobody loses their place:
// when commenting, when the comments open and close, and when a link points at a section.
// Browsers: npx playwright-core install chromium webkit
import { chromium, webkit } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8798, B = `http://localhost:${PORT}`, T = mkdtempSync(join(tmpdir(), "share-test-"));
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
};
for (const [name, html] of Object.entries(PAGES)) { mkdirSync(join(T, "state/site", name), { recursive: true }); writeFileSync(join(T, "state/site", name, "index.html"), html); }
execFileSync("python3", ["-c", `
import sys;sys.dont_write_bytecode=True
import importlib.machinery,importlib.util
l=importlib.machinery.SourceFileLoader("share","share");m=importlib.util.module_from_spec(importlib.util.spec_from_loader("share",l));l.exec_module(m)
m.CONFIG["name"]="Alex";m.CONFIG["lang"]="en";m.build({"long":{"updated":"1"},"inner":{"updated":"1"}})`], { env, stdio: "inherit" });
const key = readFileSync(join(T, "conf/owner-key"), "utf8").trim();
const server = spawn("node_modules/.bin/wrangler", ["dev", "--local", "--port", PORT, "--config", join(T, "state/build/wrangler.json")], { env, stdio: "ignore", detached: true });
for (let i = 0; i < 80 && !(await fetch(`${B}/robots.txt`).catch(() => null)); i++) await new Promise((ok) => setTimeout(ok, 500));
const access = (slug, who) => fetch(`${B}/_api/access`, { method: "PUT", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ slug, access: who }) });

let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${detail}`}`); };
// Top of a paragraph's marked words, and whether the comments cover them.
const where = (page, id) => page.evaluate((id) => {
  const t = document.getElementById(id).firstChild, r = document.createRange(); r.setStart(t, 120); r.setEnd(t, 160);
  const p = document.getElementById("share-ui")?.shadowRoot.querySelector(".panel")?.getBoundingClientRect(), b = r.getBoundingClientRect();
  const covered = !!p && b.right > p.left + 1 && b.bottom > p.top + 1;
  return { top: r.getClientRects()[0].top, seen: b.top >= 0 && b.bottom <= innerHeight && !covered };
}, id);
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
  await access("long", "feedback"); await access("inner", "feedback");
  for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
    const browser = await type.launch();
    for (const [w, ht] of [[1600, 1000], [1200, 800], [900, 700], [760, 900], [390, 780]]) for (const slug of ["long", "inner"]) {
      const page = await browser.newPage({ viewport: { width: w, height: ht } }), at = `${engine} ${w}px ${slug}`;
      await page.goto(`${B}/${slug}/`); await button(page, "Comments, 0 open").waitFor();
      for (const [spot, y] of [["high", ht * 0.2], ["low", ht * 0.75]]) {
        await mark(page, "p17", y);
        const a = await where(page, "p17");
        await button(page, "Comment").click(); await page.waitForTimeout(600);
        const b = await where(page, "p17"), side = w >= 860;
        check(`${at}, passage ${spot}: visible while commenting`, b.seen, JSON.stringify([a, b]));
        if (side || spot === "high") check(`${at}, passage ${spot}: stays at its height`, Math.abs(a.top - b.top) < 3, `${a.top} -> ${b.top}`);
        await page.keyboard.type("x"); await page.keyboard.press("Backspace");
        await button(page, "Close (Esc)").or(button(page, "Close (esc)")).click(); await page.waitForTimeout(600);
        const c = await where(page, "p17");
        check(`${at}, passage ${spot}: stays when the comments close`, Math.abs(c.top - b.top) < 3, `${b.top} -> ${c.top}`);
      }
      // Without a passage: the text about a third down.
      await mark(page, "p25", ht * 0.3); await page.evaluate(() => getSelection().removeAllRanges());
      const a = await where(page, "p25");
      await button(page, "Comments, 0 open").click(); await page.waitForTimeout(600);
      const b = await where(page, "p25");
      check(`${at}: reading place stays when the comments open`, Math.abs(a.top - b.top) < 60 && b.seen, `${a.top} -> ${b.top}`);
      await page.close();
    }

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
    await browser.close();
  }
} finally {
  process.kill(-server.pid); rmSync(T, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : "ALL OK"); process.exit(failed ? 1 : 0);
