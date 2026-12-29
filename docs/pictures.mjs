// Takes the README's pictures of examples/demo.html, with made-up people. Needs no account:
//   node docs/pictures.mjs              docs/comments.png and docs/share.png
//   node docs/pictures.mjs FOLDER       every state, light and dark, to look at a change of ui.js
//   node docs/pictures.mjs FOLDER mint  the same in one of the ready-made styles, or in a style file
//   node docs/pictures.mjs styles       docs/styles.png: one comment in all ready-made styles
import { chromium } from "playwright-core";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
const [, , what, style = ""] = process.argv, styles = what === "styles", all = !styles && what, out = all || "docs"; if (all) mkdirSync(all, { recursive: true });
const PORT = Number(process.env.SHARE_TEST_PORT || 8796), B = `http://localhost:${PORT}`, T = mkdtempSync(join(tmpdir(), "share-pictures-"));
const env = { ...process.env, SHARE_STATE: join(T, "state"), SHARE_CONF: join(T, "conf"), WRANGLER_SEND_METRICS: "false" };
mkdirSync(join(T, "state/site/demo"), { recursive: true }); copyFileSync("examples/demo.html", join(T, "state/site/demo/index.html"));
const READY = ["tapey", "ink", "mint", "letter", "terminal"];
execFileSync("python3", ["-c", `import json,sys,test_dev;m=test_dev.load();m.CONFIG["name"]="Alex";m.CONFIG["lang"]="auto";s=sys.argv[1]
look,wrong=m.look(m.STYLES[s] if s in m.STYLES else json.load(open(s)) if s else {});assert not wrong,wrong
import shutil;ready=sys.argv[2].split()
for n in ready:shutil.copytree(m.SITE/"demo",m.SITE/n)
test_dev.build(m,{"demo":{"updated":"1","style":look if s else None},**{n:{"updated":"1","style":m.look(m.STYLES[n])[0]} for n in ready}})`, style, styles ? READY.join(" ") : ""], { env: { ...env, PYTHONPATH: "." }, stdio: "inherit" });
const key = readFileSync(join(T, "conf/owner-key"), "utf8").trim();
const server = spawn("node_modules/.bin/wrangler", ["dev", "--local", "--port", PORT, "--config", join(T, "state/build/wrangler.json")], { env, stdio: "ignore", detached: true });
try {
  for (let i = 0; i < 80 && !(await fetch(`${B}/robots.txt`).catch(() => null)); i++) await new Promise((ok) => setTimeout(ok, 500));
  const say = async (body, slug = "demo") => (await fetch(`${B}/_api/comments`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ slug, path: "", ...body }) })).json();
  await say({ name: "Alex", body: "Add what it costs us per month.", anchor: { quote: "Take the bean-to-cup machine.", prefix: "", suffix: " It costs more" } });
  const { comments: [first] } = await (await fetch(`${B}/_api/page?slug=demo&path=`, { headers: { Authorization: `Bearer ${key}` } })).json();
  await say({ parent: first.id, body: "Added: about €290 a month at 55 cups a day.", name: "Claude" });
  await say({ name: "Alex", body: "Who? Let's put a name here.", anchor: { quote: "Somebody has to own the cleaning.", prefix: "", suffix: " Without that" } });
  const browser = await chromium.launch();
  if (styles) { // the same comment in each of them, by day and by night, put together on one page
    const cards = [];
    for (const slug of READY) {
      await say({ name: "Alex", body: "Add what it costs us per month.", anchor: { quote: "Take the bean-to-cup machine.", prefix: "", suffix: " It costs more" } }, slug);
      for (const colorScheme of ["light", "dark"]) {
        const ctx = await browser.newContext({ viewport: { width: 420, height: 470 }, deviceScaleFactor: 2, locale: "en", colorScheme });
        await ctx.addCookies([{ name: "__Host-share", value: key, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
        const page = await ctx.newPage(); await page.goto(`${B}/${slug}/`); await page.locator(".bar").waitFor(); await page.locator(".pin").first().click(); await page.waitForTimeout(400);
        cards.push([slug, colorScheme, (await page.screenshot()).toString("base64")]); await ctx.close();
      }
    }
    const page = await browser.newPage({ viewport: { width: 5 * 330 + 60, height: 400 }, deviceScaleFactor: 1.2 });
    await page.setContent(`<style>body{margin:0;padding:20px 15px;background:#fff;font:600 17px system-ui;color:#2b1a12;display:grid;grid-template-columns:repeat(5,1fr);grid-auto-flow:column;grid-template-rows:auto auto auto;align-content:start;height:max-content;gap:10px 14px}img{width:100%;display:block;border-radius:8px;box-shadow:0 0 0 1px #0002}</style>${cards.map(([n, c, d]) => `${c === "light" ? `<div>${n}</div>` : ""}<img src="data:image/png;base64,${d}">`).join("")}`);
    await page.locator("body").screenshot({ path: "docs/styles.png" }); await browser.close();
  } else {
  const open = async (o = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1240, height: 780 }, deviceScaleFactor: 2, locale: "en", ...o });
    await ctx.addCookies([{ name: "__Host-share", value: key, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    const page = await ctx.newPage(); await page.goto(`${B}/demo/`); await page.locator(".bar").waitFor(); return page;
  };
  const shot = (page, name) => page.waitForTimeout(500).then(() => page.screenshot({ path: join(out, `${name}.png`) }));
  const states = async (page, name = "") => {
    await page.locator(".pin").first().click(); await shot(page, `${name}comments`); await page.keyboard.press("Escape");
    await page.locator(".bar .main").click(); await shot(page, `${name}share`); await page.keyboard.press("Escape");
    if (!all) return;
    await page.locator(".bar button").first().click(); await shot(page, `${name}list`); await page.keyboard.press("Escape");
    await page.evaluate(() => { const t = document.querySelector(".mut").firstChild, r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 27); getSelection().removeAllRanges(); getSelection().addRange(r); document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); });
    await page.locator(".sel button").click(); await shot(page, `${name}write`);
  };
  await states(await open());
  if (all) {
    await states(await open({ colorScheme: "dark" }), "dark-");
    await states(await open({ colorScheme: "dark", locale: "de", viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }), "phone-");
    for (const colorScheme of ["light", "dark"]) { const page = await (await browser.newContext({ colorScheme, viewport: { width: 700, height: 460 }, deviceScaleFactor: 2 })).newPage(); await page.goto(`${B}/none/`); await shot(page, `${colorScheme}-signin`); }
  }
  await browser.close();
  }
} finally {
  process.kill(-server.pid); rmSync(T, { recursive: true, force: true });
}
