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
const WISH = ["given", "queued", "waits", "off", "nobody"]; // what the owner's computer says about a wish, see Store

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
      CREATE INDEX IF NOT EXISTS by_page ON comments (slug, path);
      CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, asked TEXT NOT NULL,
        state TEXT NOT NULL, changed TEXT NOT NULL, comments TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS listener (one INTEGER PRIMARY KEY CHECK (one=1), since TEXT NOT NULL);`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // answered without waking the store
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
    this.sql.exec("DELETE FROM wishes WHERE slug=?", slug);
  }

  // ---------- "have the comments worked in": the owner's wish, on its way to the computer the page comes from ----------
  // A wish says which page and nothing else: a script in a page could make one too. The computer (`tapey listen`) decides
  // which agent gets it and what it is told. What the agent has done is read from the comments, not reported by anybody.
  // asked: on its way | waits: the agent waits for an answer of the owner | off: the agent's app isn't running
  // given, queued: the agent has it, or gets it next | nobody: no agent is known for this page | back: taken back
  todo(slug) { // open comments with a word of the owner in them, unless the agent spoke last. What only guests say isn't sent.
    const all = this.sql.exec("SELECT id, parent, role, resolved FROM comments WHERE slug=? ORDER BY id", slug).toArray();
    return all.filter((c) => {
      if (c.parent || c.resolved) return false;
      const said = [c, ...all.filter((x) => x.parent === c.id)];
      return said.at(-1).role !== "agent" && said.some((x) => x.role === "owner");
    }).map((c) => c.id);
  }
  work(slug, published) {
    const listening = this.listening();
    if (!listening) return null; // nobody has switched it on
    const todo = this.todo(slug).length, w = this.sql.exec("SELECT * FROM wishes WHERE slug=? ORDER BY id DESC LIMIT 1", slug).toArray()[0];
    if (!w || w.state === "back" || (w.state === "nobody" && Date.parse(published) > Date.parse(w.changed))) return { listening, todo };
    const ids = JSON.parse(w.comments), answers = this.sql.exec("SELECT parent, max(created) at FROM comments WHERE slug=? AND role='agent' AND created>? GROUP BY parent", slug, w.asked).toArray();
    const closed = ids.filter((id) => this.get(id)?.resolved ?? true), asks = ids.filter((id) => !closed.includes(id) && answers.some((a) => a.parent === id));
    const done = closed.length + asks.length, last = [w.changed, ...answers.map((a) => a.at)].sort().at(-1);
    const theirs = w.state === "given" || w.state === "queued", late = Date.now() - Date.parse(last) > 3600e3;
    const state = w.state === "nobody" ? "nobody" : done === ids.length ? "done" : theirs && late ? "late" : theirs && done ? "given" : w.state;
    return { listening, todo, state, id: w.id, asked: w.asked, last, total: ids.length, done, questions: asks.length };
  }
  wish(slug, published) {
    const now = this.work(slug, published), since = new Date(Date.now() - 3600e3).toISOString();
    if (!now) return { error: "notOn" };
    if (now.state && !["done", "late", "nobody"].includes(now.state)) return { error: "open" };
    if (!now.todo) return { error: "nothing" };
    const count = (where, ...a) => this.sql.exec(`SELECT count(*) n FROM wishes WHERE asked>? ${where}`, since, ...a).one().n;
    if (count("AND slug=?", slug) >= 10 || count("") >= 30) return { error: "often" };
    this.sql.exec("DELETE FROM wishes WHERE slug=? AND asked<?", slug, since);
    this.sql.exec("UPDATE wishes SET state='back' WHERE slug=? AND state IN ('asked','waits','off')", slug);
    const at = new Date().toISOString();
    this.sql.exec("INSERT INTO wishes (slug,asked,state,changed,comments) VALUES (?,?,'asked',?,?)", slug, at, at, JSON.stringify(this.todo(slug)));
    this.tell();
    return this.work(slug, published);
  }
  takeBack(slug) { this.sql.exec("UPDATE wishes SET state='back' WHERE slug=? AND state IN ('asked','waits','off')", slug); this.tell(); }
  report(id, state) { // only a wish that is still waiting can change
    this.sql.exec("UPDATE wishes SET state=?, changed=? WHERE id=? AND state IN ('asked','waits','off') AND state<>?", state, new Date().toISOString(), id, state);
  }
  waiting() { // without those the owner has dealt with alone in the meantime
    return this.sql.exec("SELECT id, slug, comments FROM wishes WHERE state IN ('asked','waits','off') ORDER BY id").toArray()
      .filter((w) => JSON.parse(w.comments).some((id) => this.get(id)?.resolved === 0)).map(({ id, slug }) => ({ id, slug }));
  }
  listening() {
    if (!this.sql.exec("SELECT 1 FROM listener").toArray().length) return null;
    // A computer that went to sleep says no goodbye. It pings every minute.
    const heard = (ws) => Math.max(ws.deserializeAttachment() || 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0);
    return this.ctx.getWebSockets().some((ws) => ws.readyState === 1 && Date.now() - heard(ws) < 150e3) ? "on" : "away";
  }
  tell(ws) { for (const x of ws ? [ws] : this.ctx.getWebSockets()) try { x.send(JSON.stringify(this.waiting())); } catch {} }
  stopListening() {
    this.sql.exec("DELETE FROM listener"); this.sql.exec("DELETE FROM wishes");
    for (const ws of this.ctx.getWebSockets()) try { ws.close(1000, "off"); } catch {}
  }
  fetch() { // the open line to the computer; it sleeps between messages (hibernation) and then costs nothing
    const { 0: theirs, 1: ours } = new WebSocketPair();
    for (const ws of this.ctx.getWebSockets()) try { ws.close(1000, "another line"); } catch {}
    this.ctx.acceptWebSocket(ours); ours.serializeAttachment(Date.now());
    this.sql.exec("INSERT OR IGNORE INTO listener VALUES (1,?)", new Date().toISOString());
    this.tell(ours);
    return new Response(null, { status: 101, webSocket: theirs });
  }
  webSocketMessage() {} // it only ever says "ping"
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));

const isOwnerKey = async (key, env) => !!key && (await sha256(key)) === env.OWNER_HASH;
const cookie = (req, name) => (req.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1];
const cookieKey = (req) => cookie(req, COOKIE);
const signIn = (key) => `${COOKIE}=${key}; Path=/; Max-Age=${YEAR}; Secure; HttpOnly; SameSite=Lax`;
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

  // The computer the pages come from: `tapey listen`. Never a browser, so no page can find out about other pages here.
  if (what === "listen") {
    if (!cli) return json({ error: "no" }, 403);
    if (req.headers.get("Upgrade") === "websocket") return store.fetch(req);
    if (!write) return json({ listening: await read(env, (s) => s.listening()) });
    if (req.method === "DELETE") { await store.stopListening(); return json({ ok: true }); }
    if (req.method !== "PATCH" || !Number.isInteger(body.id) || !WISH.includes(body.state)) return json({ error: "state" }, 400);
    await store.report(body.id, body.state);
    return json({ ok: true });
  }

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
    return json({ role: owner ? "owner" : "guest", access, version: PAGES[slug], comments,
      ...(owner && { work: await read(env, (s) => s.work(slug, PAGES[slug])) }) });
  }
  if (what === "work" && owner && req.method === "POST") {
    const r = await store.wish(slug, PAGES[slug]);
    return json(r, !r.error ? 200 : r.error === "often" ? 429 : 409);
  }
  if (what === "work" && owner && req.method === "DELETE") { await store.takeBack(slug); return json({ ok: true }); }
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

// ---------- after a move to another name (`tapey setup --worker <name>`) ----------
// This Worker then answers at two addresses: HOME, and BEFORE, where older links point. Without a move neither is set.
// At BEFORE only people who open a page are sent on; pages still open there, their pictures and scripts work as before.
// Two things belong to an address and are taken along on the way, at MOVE:
// - The sign-in. For browsers both addresses are one site, <account>.workers.dev, so BEFORE hands it over in a cookie
//   that only MOVE gets, for a minute. No script can read it, and it is in no address and no page.
// - What pages keep in the browser themselves (localStorage). It travels behind the # of the address, which browsers never
//   send anywhere, and encrypted, because they may note addresses down. The same cookie has the key, so nobody else can
//   put something there either. (Safari allows no shorter way: a frame gets an empty storage, window.name is emptied.)
// Whoever comes to HOME first is sent to BEFORE and back, once per move. ASKED remembers that, also for strangers.
const MOVE = "/_move", PASS = "__Secure-share-move", ASKED = "__Host-share-asked", STAY = "_asked";

async function moved(req, env, url, owner) {
  const page = req.headers.get("Sec-Fetch-Mode") === "navigate", home = `https://${env.HOME}`;
  const answer = (cookies, body, location) => { // nothing here may be remembered: a move can be taken back
    const res = harden(new Response(body, { status: location ? 302 : 200, headers: location ? { Location: location } : { "Content-Type": "text/html; charset=utf-8" } }), NO_STORE);
    for (const c of cookies) res.headers.append("Set-Cookie", c);
    return res;
  };
  const pass = (value, seconds) => `${PASS}=${value}; Domain=${env.HOME.replace(/^[^.]*\.|:\d+$/g, "")}; Path=${MOVE}; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;
  const asked = `${ASKED}=${env.MOVED}; Path=/; Max-Age=${YEAR}; Secure; HttpOnly; SameSite=Lax`;

  if (url.host !== env.HOME) {
    if (!page || /^\/_(api\/|ui\.js)/.test(url.pathname)) return null;
    const passing = url.pathname === MOVE, box = hex(crypto.getRandomValues(new Uint8Array(32)));
    const to = `${home}${MOVE}?${passing ? "asked&" : ""}to=${encodeURIComponent(passing ? url.searchParams.get("to") || "/" : url.pathname + url.search)}`;
    return answer([pass(`${box}.${owner ? cookieKey(req) : ""}`, 60)], stepHtml(to, `leave("${box}")`));
  }
  if (url.pathname === MOVE) {
    let to = new URL(home);
    try { to = new URL(url.searchParams.get("to") || "/", home); } catch {}
    if (to.origin !== home || to.pathname === MOVE) to = new URL(home); // only ever to a page of our own
    to.hash = "";
    // Asked, but nothing remembered it: this browser takes no cookies, and must not go round in circles.
    if (url.searchParams.has("asked") && cookie(req, ASKED) !== env.MOVED) to.search += `${to.search ? "&" : "?"}${STAY}`;
    const [, box = "", key] = /^([\da-f]{64})\.(.*)$/.exec(cookie(req, PASS)) ?? [];
    return answer([asked, pass("", 0), ...((await isOwnerKey(key, env)) ? [signIn(key)] : [])], stepHtml(to.href, `arrive("${box}")`));
  }
  if (!page || !env.BEFORE || url.pathname.startsWith("/_") || cookie(req, ASKED) === env.MOVED || url.searchParams.has(STAY)) return null;
  return answer([asked], null, `https://${env.BEFORE}${MOVE}?asked&to=${encodeURIComponent(url.pathname + url.search)}`);
}

// AGREED holds a fingerprint of each value as both addresses last had it. A value is only replaced if nobody has
// changed it here since then, so an old link never brings back an old state, and after taking a move back the newer one counts.
const stepHtml = (to, what) => `<!doctype html><meta charset="utf-8"><title>…</title><style>:root{color-scheme:light dark}</style>
<noscript><meta http-equiv="refresh" content="0;url=${to.replaceAll("&", "&amp;")}"></noscript>
<script>
const AGREED="share-agreed";let hash=location.hash;
const all=(s)=>Array.from({length:s.length},(_,i)=>[s.key(i),s.getItem(s.key(i))]);
const print=(s)=>{let a=1,b=7;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);a^=a>>>15;b=Math.imul(b^c,1597334677);b^=b>>>13}return[a>>>0,b>>>0,s.length].join()};
const prints=(s)=>new Map(Object.entries(JSON.parse(s||"{}")));
const key=(box)=>crypto.subtle.importKey("raw",Uint8Array.from(box.match(/../g),(x)=>parseInt(x,16)),"AES-GCM",false,["encrypt","decrypt"]);
const through=(bytes,by)=>new Response(new Blob([bytes]).stream().pipeThrough(by));
const leave=async(box)=>{
  const kept=all(localStorage),tab=all(sessionStorage),big=[...kept,...tab].sort((a,b)=>b[1].length-a[1].length);let small;if(!big.length)return;
  // Browsers don't open an address much longer than a million letters. What is too much stays behind, the biggest first; its name goes along.
  while((small=await through(JSON.stringify({kept,tab}),new CompressionStream("gzip")).arrayBuffer()).byteLength>700000)
    if(big.length)big.splice(0,Math.ceil(big.length/4)).forEach((one)=>one.pop());else return;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const shut=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(box),small));
  let s="";for(const part of[iv,shut])for(let i=0;i<part.length;i+=9000)s+=String.fromCharCode(...part.subarray(i,i+9000));
  hash="#~"+btoa(s)+"~"+hash;
};
const arrive=async(box)=>{
  const sent=/^#~([A-Za-z0-9+/=]+)~(.*)$/.exec(hash);if(!sent)return;
  hash=sent[2];history.replaceState(null,"",hash||location.pathname);
  const all=Uint8Array.from(atob(sent[1]),(c)=>c.charCodeAt(0)),open=await crypto.subtle.decrypt({name:"AES-GCM",iv:all.slice(0,12)},await key(box),all.slice(12));
  const{kept,tab}=await through(open,new DecompressionStream("gzip")).json();
  for(const[k,v]of tab)if(v!==undefined&&sessionStorage.getItem(k)===null)sessionStorage.setItem(k,v);
  const there=new Map(kept),theirs=prints(there.get(AGREED)),ours=prints(localStorage.getItem(AGREED));there.delete(AGREED);
  for(const[k,v]of there){
    if(v===undefined)continue;
    const here=localStorage.getItem(k),now=here===null?null:print(here),next=print(v);
    try{if(now===null?ours.get(k)!==next:now!==next&&(now===ours.get(k)||now===theirs.get(k)))localStorage.setItem(k,v);ours.set(k,next)}catch{}
  }
  for(const[k,p]of theirs){const here=localStorage.getItem(k);if(!there.has(k)&&here!==null&&print(here)===p)localStorage.removeItem(k)}
  if(ours.size)localStorage.setItem(AGREED,JSON.stringify(Object.fromEntries(ours)));
};
${what}.catch(()=>{}).then(()=>location.replace(${JSON.stringify(to)}+hash)); // storage can be blocked or full; the page comes first
</script>`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
    if (url.pathname === "/_ui.js")
      return harden(new Response(UI, { headers: { "Content-Type": "text/javascript; charset=utf-8" } }), "no-cache");
    if (url.pathname.startsWith("/_api/"))
      return api(req, env, url).catch((e) => { console.error(e); return json({ error: "store" }, 503); });
    if (env.HOME && req.method === "GET") {
      const res = await moved(req, env, url, await isOwnerKey(cookieKey(req), env));
      if (res) return res;
    }
    if (url.pathname === "/_login") {
      if (req.method !== "POST") return loginPage(200, req, env);
      const key = (await req.text()).slice(0, 200);
      if (!(await isOwnerKey(key, env))) return harden(new Response("no", { status: 403 }), NO_STORE);
      return harden(new Response("ok", { headers: {
        "Set-Cookie": signIn(key) } }), NO_STORE);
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
