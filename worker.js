// Runs before every request (run_worker_first), so no file is served unchecked.
// PAGES maps slug -> time of the last publish. Who may open a page, and its
// comments, live in one Durable Object (SQLite, part of this Worker).
// OWNER_HASH is the SHA-256 of the owner key; Cloudflare never stores the key.
import { DurableObject } from "cloudflare:workers";
import PAGES, { STYLES } from "./pages.js"; // written by `tapey` with each publish
import UI from "./ui.txt";

const COOKIE = "__Host-share";
const YEAR = 31536000;
// private: owner only | link: anyone with the link reads | feedback: and comments
const ACCESS = ["private", "link", "feedback"];

const LOGIN = {
  en: { title: "Private page", head: "This page is private or doesn't exist.", text: "This device isn't signed in yet. On the owner's computer, run <code>COMMAND login</code>.",
    key: "Key", go: "Sign in", bad: "This key is wrong.", ok: "Signed in.", okText: "This device can now open all your private pages. You can close this tab." },
  de: { title: "Private Seite", head: "Diese Seite ist privat oder existiert nicht.", text: "Dieses Gerät ist noch nicht angemeldet. Am Computer des Besitzers geht das mit <code>COMMAND login</code>.",
    key: "Schlüssel", go: "Anmelden", bad: "Der Schlüssel stimmt nicht.", ok: "Angemeldet.", okText: "Dieses Gerät öffnet jetzt alle privaten Seiten. Der Tab kann zu." },
};
// The mark: Tapey, a strip of tape with a face (docs/brand/tapey-small.svg).
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 64 64"><path fill="#ffc233" d="M63 12L58 22L63 32L58 42L63 52L6 52L1 42L6 32L1 22L6 12Z"/><g fill="#2b1a12"><rect x="17" y="20" width="9" height="14" rx="4.5"/><rect x="38" y="20" width="9" height="14" rx="4.5"/></g><path d="M25 41Q32 47 39 41" fill="none" stroke="#2b1a12" stroke-width="4.5" stroke-linecap="round"/></svg>`;
const loginHtml = (lang, command, t = LOGIN[lang]) => // COMMAND: share or tapey, whatever the owner types
  `<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK)}">
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:24rem;margin:16vh auto;padding:0 1.25rem;background:light-dark(#fff,#2a2320);color:light-dark(#2b1a12,#f7efea)}body>svg{width:56px;height:56px;margin-left:-3px}
h1{font-size:1.25rem}input,button{font:inherit;padding:.6rem .8rem;width:100%;box-sizing:border-box;margin-top:.6rem;border-radius:8px;border:1px solid light-dark(#8f7c72,#988579)}
button{cursor:pointer;border:0;background:light-dark(#2b1a12,#ffc233);color:light-dark(#fff,#2b1a12);font-weight:600}#m{color:light-dark(#b3261e,#ff9d94)}</style>
${MARK}
<h1>${t.head}</h1><p>${t.text.replace("COMMAND", command)}</p>
<form id="f"><input name="username" autocomplete="username" value="share" hidden>
<input id="k" type="password" autocomplete="current-password" placeholder="${t.key}" aria-label="${t.key}" required>
<button>${t.go}</button><p id="m" role="alert"></p></form>
<script>
const go=async key=>{const r=await fetch("/_login",{method:"POST",body:key.trim()});
if(!r.ok){m.textContent=${JSON.stringify(t.bad)};return}
if(location.pathname==="/_login"){document.querySelector("h1").textContent=${JSON.stringify(t.ok)};document.querySelector("p").textContent=${JSON.stringify(t.okText)};f.remove()}
else location.reload()};
f.onsubmit=e=>{e.preventDefault();go(k.value)};
if(location.pathname==="/_login"&&location.hash.length>1){const h=location.hash.slice(1);history.replaceState(null,"","/_login");go(h)}
</script></html>`;

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS pages (slug TEXT PRIMARY KEY, access TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, path TEXT NOT NULL,
        parent INTEGER, role TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL, anchor TEXT,
        created TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS by_page ON comments (slug, path);`);
  }
  access(slug) {
    return this.sql.exec("SELECT access FROM pages WHERE slug=?", slug).toArray()[0]?.access ?? "private";
  }
  setAccess(slug, access) {
    this.sql.exec("INSERT INTO pages VALUES (?,?) ON CONFLICT(slug) DO UPDATE SET access=excluded.access", slug, access);
  }
  overview() {
    return {
      access: Object.fromEntries(this.sql.exec("SELECT slug, access FROM pages").toArray().map((r) => [r.slug, r.access])),
      open: Object.fromEntries(this.sql.exec("SELECT slug, count(*) n FROM comments WHERE parent IS NULL AND resolved=0 GROUP BY slug")
        .toArray().map((r) => [r.slug, r.n])),
    };
  }
  list(slug, path) { // path null: every page of the folder
    return this.sql.exec("SELECT * FROM comments WHERE slug=? AND (? IS NULL OR path=?) ORDER BY id", slug, path, path)
      .toArray().map((c) => ({ ...c, anchor: c.anchor && JSON.parse(c.anchor), resolved: !!c.resolved }));
  }
  get(id) {
    return this.sql.exec("SELECT * FROM comments WHERE id=?", id).toArray()[0] ?? null;
  }
  add(c) {
    const count = (where, ...a) => this.sql.exec(`SELECT count(*) n FROM comments WHERE slug=? ${where}`, c.slug, ...a).one().n;
    if (count("") >= 1000) return { error: "full" };
    if (c.role === "guest" && count("AND role='guest' AND created>?", new Date(Date.now() - 600e3).toISOString()) >= 30)
      return { error: "busy" };
    if (c.parent) {
      const p = this.get(c.parent);
      if (!p || p.slug !== c.slug || p.parent) return { error: "gone" };
      c.path = p.path;
    }
    return { id: this.sql.exec(`INSERT INTO comments (slug,path,parent,role,author,body,anchor,created) VALUES (?,?,?,?,?,?,?,?) RETURNING id`,
      c.slug, c.path, c.parent, c.role, c.author, c.body, c.anchor && JSON.stringify(c.anchor), new Date().toISOString()).one().id };
  }
  resolve(id, resolved) { this.sql.exec("UPDATE comments SET resolved=? WHERE id=?", resolved ? 1 : 0, id); }
  remove(id) { this.sql.exec("DELETE FROM comments WHERE id=? OR parent=?", id, id); }
  forget(slug) {
    this.sql.exec("DELETE FROM comments WHERE slug=?", slug);
    this.sql.exec("DELETE FROM pages WHERE slug=?", slug);
  }
}

const sha256 = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");

const isOwnerKey = async (key, env) => !!key && (await sha256(key)) === env.OWNER_HASH;
const cookieKey = (req) => (req.headers.get("Cookie") || "").match(/(?:^|;\s*)__Host-share=([^;]+)/)?.[1];
const bearerKey = (req) => (req.headers.get("Authorization") || "").match(/^Bearer (.+)$/)?.[1];
const styleOf = (slug) => (STYLES[slug] ? ` data-style="${encodeURIComponent(JSON.stringify(STYLES[slug]))}"` : "");
const known = (slug) => typeof slug === "string" && Object.hasOwn(PAGES, slug);

function harden(res, cache) {
  const out = new Response(res.body, res);
  out.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  out.headers.set("Referrer-Policy", "no-referrer"); // links must not leak to other sites
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("Cache-Control", cache);
  return out;
}
const NO_STORE = "private, no-store";
const langOf = (req, env) => (env.UI_LANG !== "auto" ? env.UI_LANG : req.headers.get("Accept-Language") || "").startsWith("de") ? "de" : "en";
const loginPage = (status, req, env) =>
  harden(new Response(loginHtml(langOf(req, env), env.COMMAND), { status, headers: { "Content-Type": "text/html; charset=utf-8" } }), NO_STORE);
const json = (data, status = 200) => harden(Response.json(data, { status }), NO_STORE);
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function cleanAnchor(a) {
  if (!a || typeof a !== "object") return null;
  const out = {};
  for (const [k, max] of [["quote", 2000], ["prefix", 80], ["suffix", 80], ["element", 500], ["label", 200]])
    if (typeof a[k] === "string" && a[k]) out[k] = a[k].slice(0, max);
  if (Number.isInteger(a.nth) && a.nth > 0 && a.nth < 10000) out.nth = a.nth; // which one, if the page says the same thing several times
  return out.quote || out.element ? out : null;
}

// Every deploy restarts the store, which can break a call in flight. Reads just try again.
async function read(env, fn) {
  for (let i = 0; ; i++) {
    try { return await fn(env.STORE.get(env.STORE.idFromName("main"))); }
    catch (e) { if (i >= 3) throw e; await new Promise((ok) => setTimeout(ok, 150 * 2 ** i)); }
  }
}

async function api(req, env, url) {
  const store = env.STORE.get(env.STORE.idFromName("main"));
  const cli = await isOwnerKey(bearerKey(req), env);
  const owner = cli || (await isOwnerKey(cookieKey(req), env));
  const what = url.pathname.slice("/_api/".length);
  const write = req.method !== "GET";
  // The cookie goes along with browser requests by itself, so writes must come from our own pages.
  if (write && !cli && req.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
  let body = {};
  if (write) {
    const raw = await req.text();
    if (raw.length > 20000) return json({ error: "long" }, 413);
    try { body = JSON.parse(raw || "{}") ?? {}; } catch { return json({ error: "json" }, 400); }
  }

  // The list of all pages is for the command line only: no page script may learn other addresses.
  if (what === "overview") return cli && !write ? json(await read(env, (s) => s.overview())) : json({ error: "no" }, 403);

  const id = /^comments\/(\d+)$/.exec(what)?.[1];
  if (id) {
    if (!owner) return json({ error: "no" }, 403);
    const c = await store.get(+id);
    if (!c) return json({ error: "gone" }, 404);
    if (req.method === "PATCH") await store.resolve(+id, !!body.resolved);
    else if (req.method === "DELETE") await store.remove(+id);
    else return json({ error: "method" }, 405);
    return json({ ok: true });
  }

  const slug = write ? body.slug : url.searchParams.get("slug");
  if (cli && what === "page" && req.method === "DELETE") { await store.forget(text(slug, 100)); return json({ ok: true }); }
  if (!known(slug)) return json({ error: "no" }, 403);
  const access = await read(env, (s) => s.access(slug));
  if (!owner && access !== "feedback") return json({ error: "no" }, 403);

  if (what === "page" && !write) {
    const comments = await read(env, (s) => s.list(slug, url.searchParams.get("path")));
    return json({ role: owner ? "owner" : "guest", access, version: PAGES[slug], comments });
  }
  if (what === "access" && req.method === "PUT" && owner) {
    if (!ACCESS.includes(body.access)) return json({ error: "access" }, 400);
    await store.setAccess(slug, body.access);
    return json({ access: body.access });
  }
  if (what === "comments" && req.method === "POST") {
    const c = { slug, path: text(body.path, 300), parent: Number.isInteger(body.parent) ? body.parent : null,
      role: cli ? "agent" : owner ? "owner" : "guest", body: text(body.body, 5000), anchor: cleanAnchor(body.anchor),
      author: cli ? text(body.name, 60) || "Agent" : owner ? env.OWNER_NAME : text(body.name, 60) };
    if (!c.body || !c.author) return json({ error: "empty" }, 400);
    const r = await store.add(c);
    return json(r, r.error ? 429 : 200);
  }
  return json({ error: "no" }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
    if (url.pathname === "/_ui.js")
      return harden(new Response(UI, { headers: { "Content-Type": "text/javascript; charset=utf-8" } }), "no-cache");
    if (url.pathname.startsWith("/_api/"))
      return api(req, env, url).catch((e) => { console.error(e); return json({ error: "store" }, 503); });
    if (url.pathname === "/_login") {
      if (req.method !== "POST") return loginPage(200, req, env);
      const key = (await req.text()).slice(0, 200);
      if (!(await isOwnerKey(key, env))) return harden(new Response("no", { status: 403 }), NO_STORE);
      return harden(new Response("ok", { headers: {
        "Set-Cookie": `${COOKIE}=${key}; Path=/; Max-Age=${YEAR}; Secure; HttpOnly; SameSite=Lax` } }), NO_STORE);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405 });

    // Only the literal first segment decides access; refuse anything that could
    // make the asset server resolve a different folder than the one checked here.
    if (/%2f|%5c|%2e|%25|\\|\/\//i.test(url.pathname)) return loginPage(404, req, env);
    const slug = url.pathname.split("/")[1];
    const owner = await isOwnerKey(cookieKey(req), env);
    if (!known(slug)) return loginPage(owner ? 404 : 401, req, env);

    let access = "private"; // stays private if the store cannot answer
    if (!owner) {
      try { access = await read(env, (s) => s.access(slug)); } catch (e) { console.error(e); }
      if (access === "private") return loginPage(401, req, env);
    }

    const res = await env.ASSETS.fetch(req);
    if (!(res.headers.get("Content-Type") || "").includes("text/html"))
      return harden(res, owner ? NO_STORE : "no-cache");
    // Readers without comment rights get the published file, with no script added.
    const page = harden(res, NO_STORE);
    page.headers.delete("ETag");
    if (res.status !== 200 || req.headers.has("X-Share-Raw") || (!owner && access !== "feedback")) return page;
    return new HTMLRewriter().onDocument({
      end(end) { end.append(`<script src="/_ui.js" data-lang="${env.UI_LANG}" data-version="${PAGES[slug]}" data-command="${env.COMMAND}"${styleOf(slug)} defer></script>`, { html: true }); },
    }).transform(page);
  },
};
