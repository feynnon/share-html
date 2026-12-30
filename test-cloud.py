#!/usr/bin/env python3
"""The whole way from `tapey setup` to the page and back, without a Cloudflare account.

A small stand-in for Cloudflare's API takes the uploads, checks them against the documented
rules and runs the uploaded Worker in workerd, the program Cloudflare runs it in.
SHARE_TEST_PORT + 10 to + 12 are used.
"""
import base64, contextlib, email, http.client, http.server, json, os, plistlib, pty, re, select, shutil, signal, socket, subprocess, sys, tempfile, threading, time
import urllib.error, urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
import test_dev

HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("SHARE_TEST_PORT", 8797)) + 10
WRANGLER = HERE / "node_modules/.bin/wrangler"
# Runs ./tapey, or the one given in SHARE_BIN, under the name in argv[2], without waiting long between tries.
# Every Worker has an address of its own, <name>.localhost, which not every system knows by itself.
RUN = """import os, importlib.machinery as m, importlib.util as u, socket, sys, time
find = socket.getaddrinfo; socket.getaddrinfo = lambda h, *a, **k: find("127.0.0.1" if str(h).endswith(".localhost") else h, *a, **k)
sys.dont_write_bytecode = True; nap = time.sleep; p = sys.argv[1]
if os.environ["CLOUDFLARE_API_BASE_URL"].startswith("http://"): time.sleep = lambda s: nap(min(s, .1))
sys.argv = sys.argv[2:]
l = m.SourceFileLoader("tapey", p); x = u.module_from_spec(u.spec_from_loader("tapey", l)); l.exec_module(x); x.PING, x.RETRY, x.TICK = 2, 1, .5; x.main()"""
bad = 0
_find = socket.getaddrinfo
socket.getaddrinfo = lambda h, *a, **k: _find("127.0.0.1" if str(h).endswith(".localhost") else h, *a, **k)


def ok(name, good, note=""):
    global bad
    bad += not good
    print(f"ok   {name}" if good else f"FAIL {name}: {note}", flush=True)


class Fake:
    """One Cloudflare account."""

    def __init__(self, folder):
        self.folder, self.worker, self.blobs, self.sub = Path(folder), None, {}, None
        self.door, self.foreign = None, []  # the tiny Worker of a second address; names of Workers that aren't Tapey's
        self.calls, self.trouble, self.process, self.session = [], [], None, None
        fake = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def handle_any(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if self.headers.get("Transfer-Encoding") == "chunked":
                    body = b""
                    while size := int(self.rfile.readline(), 16):
                        body += self.rfile.read(size)
                        self.rfile.readline()
                    self.rfile.readline()
                path = self.path.partition("?")[0]
                fake.calls.append((self.command, path))
                hit = next((t for t in fake.trouble if t["times"] and re.search(t["at"], f"{self.command} {path}")), None)
                if hit and hit.get("after", 0):
                    hit["after"] -= 1
                    hit = None
                if hit:
                    hit["times"] -= 1
                    if hit["status"] == 0:  # the line goes dead
                        self.close_connection = True
                        return self.connection.close()
                    status, result = hit["status"], hit.get("say", "trouble")
                else:
                    try:
                        status, result = fake.answer(self.command, path, body, self.headers)
                    except AssertionError as e:
                        status, result = 400, f"refused: {e}"
                good = status < 400
                out = json.dumps({"success": good, "result": result if good else None, "messages": [],
                                  "errors": [] if good else [{"code": 10007 if status == 404 else 10000, "message": result}]}).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = handle_any

        class Edge(http.server.BaseHTTPRequestHandler):
            """Cloudflare's servers in front of the Worker. fake.edge says what the next ones answer."""

            def log_message(self, *a):
                pass

            def handle_any(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                name, dot, _ = self.headers.get("Host", "").partition(".localhost:")
                on = [w["name"] for w in (fake.worker, fake.door) if w and w["address"]["enabled"]]
                mood = "robots" if self.path == "/robots.txt" else fake.edge.pop(0) if fake.edge else "ok" if name in on or not dot else 1042
                fake.visits.append((mood, self.command, self.path))
                if self.headers.get("Upgrade") and mood == "ok":
                    return self.tunnel()
                if mood == "dead":
                    self.close_connection = True
                    return self.connection.close()
                if mood in ("ok", "robots"):
                    until = time.time() + 30
                    while True:
                        line = http.client.HTTPConnection("127.0.0.1", PORT + 2, timeout=30)
                        try:
                            line.putrequest(self.command, self.path, skip_host=True, skip_accept_encoding=True)
                            for k, v in self.headers.items():
                                line.putheader(k, v)
                            line.endheaders(body or None)
                            r = line.getresponse()
                            status, heads, out = r.status, r.getheaders(), r.read()
                            break
                        except OSError as e:
                            # After each deploy the local server starts anew, on a busy computer slowly. Cloudflare has no such gap.
                            if time.time() < until and (self.command in ("GET", "HEAD") or isinstance(e, ConnectionRefusedError)):
                                time.sleep(.25)
                                continue
                            status, heads, out = 502, [], b"error code: 502"
                            break
                elif mood == "old":  # a server that still has the version before
                    status, heads, out = (403 if "/_api/" in self.path else 401), [("X-Robots-Tag", "noindex")], b'{"error":"no"}'
                else:
                    status, heads, out = (429 if mood == 1027 else 404), [], f"error code: {mood}".encode()
                self.send_response(status)
                for k, v in heads:
                    if k.lower() not in ("content-length", "transfer-encoding", "connection", "date", "server"):
                        self.send_header(k, v)
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(out)

            def tunnel(self):
                """A WebSocket: whatever comes, in both directions, until one side closes."""
                self.close_connection = True
                with contextlib.suppress(OSError), socket.create_connection(("127.0.0.1", PORT + 2), timeout=30) as there:
                    there.sendall(f"{self.command} {self.path} HTTP/1.1\r\n{self.headers}".encode())
                    fake.lines.append(self.connection)
                    while True:
                        for a in select.select([self.connection, there], [], [])[0]:
                            new = a.recv(65536)
                            if not new:
                                return
                            if self.connection not in fake.dead:
                                (there if a is self.connection else self.connection).sendall(new)

            do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = handle_any

        self.edge, self.visits, self.lines, self.dead = [], [], [], []
        self.servers = [http.server.ThreadingHTTPServer(("127.0.0.1", p), h) for p, h in ((PORT, Handler), (PORT + 1, Edge))]
        for s in self.servers:
            threading.Thread(target=s.serve_forever, daemon=True).start()

    def answer(self, method, path, body, headers):
        ctype = headers.get("Content-Type", "")
        token = headers.get("Authorization", "")
        path = path.removeprefix("/client/v4")
        if path.endswith("/assets/upload"):
            assert self.session and token == "Bearer upload", "not the upload token"
            for name, kind, content in self.parts(ctype, body):
                assert name in self.session["left"], f"{name} was not asked for"
                self.blobs[name] = (base64.b64decode(content, validate=True), kind)
                self.session["left"].discard(name)
            return (202, {}) if self.session["left"] else (201, {"jwt": "complete"})
        if token != "Bearer good-token":
            return 403, "Authentication error"
        if path == "/accounts":
            return 200, [{"id": "acc1", "name": "Test"}]
        assert path.startswith("/accounts/acc1/workers/"), path
        path, w = path.removeprefix("/accounts/acc1/workers/"), self.worker
        if path == "subdomain":
            if method == "PUT":
                want = json.loads(body)["subdomain"]
                if want == "taken":
                    return 409, "this subdomain is not available"
                self.sub = want
            return (200, {"subdomain": str(PORT + 1)}) if self.sub else (404, "no subdomain")
        if path == "scripts":
            others = [{"id": n, "tags": []} for n in [*self.foreign, *([self.door["name"]] if self.door else [])]]
            return 200, others + ([{"id": w["name"], "tags": w["tags"], **({"migration_tag": w["tag"]} if w["tag"] else {})}] if w else [])
        kind, name, what = (path.split("/", 2) + [""])[:3]
        if what == "assets-upload-session":
            manifest = json.loads(body)["manifest"]
            for p, f in manifest.items():
                assert p.startswith("/") and re.fullmatch("([0-9a-f]{2}){1,16}", f["hash"]) and isinstance(f["size"], int), (p, f)
            left = sorted({f["hash"] for f in manifest.values()} - set(self.blobs))
            self.session = {"manifest": manifest, "left": set(left)}
            if not left:
                return 200, {"jwt": "complete", "buckets": []}
            return 200, {"jwt": "upload", "buckets": [left[i:i + 3] for i in range(0, len(left), 3)]}
        if method in ("PUT", "POST") and what in ("", "versions"):
            return self.upload(name, self.parts(ctype, body))
        if name in self.foreign:
            assert method == "GET" and what == "settings", "hands off other people's Workers"
            return 200, {"bindings": [{"type": "plain_text", "name": "X", "text": "y"}]}
        if self.door and self.door["name"] == name:
            w = self.door
            if method == "DELETE" and not what:
                self.door = None
                self.run()
                return 200, None
        if not w or w["name"] != name:
            return 404, "This Worker does not exist on your account."
        if method == "DELETE" and not what:
            self.stop()
            self.worker = None
            shutil.rmtree(self.folder / "state", ignore_errors=True)
            return 200, None
        if what == "subdomain":
            if method == "POST":
                w["address"] = json.loads(body)
            return 200, w["address"]
        if what == "settings":
            return 200, {"bindings": w["meta"]["bindings"]}
        if what == "script-settings":
            w["meta"].update(json.loads(body or "{}"))
            return 200, {"observability": w["meta"].get("observability")}
        if what == "deployments":
            if method == "POST":
                w["meta"].update({k: v for k, v in json.loads(body).items() if k == "code_update_strategy"})
            return 200, {"deployments": [], "id": "d"}
        if what == "secrets":
            return 200, []
        if kind == "services":
            script = {"tag": "t", "tags": w["tags"], "last_deployed_from": "wrangler", "migration_tag": w["tag"]}
            return 200, {"id": name, "default_environment": {"environment": "production", "script": script}}
        if kind == "workers":
            return 200, {"id": "i", "name": name, "subdomain": w["address"], "observability": {"enabled": False}, "tags": []}
        return 404, path

    @staticmethod
    def parts(ctype, body):
        assert ctype.startswith("multipart/form-data"), ctype
        mail = email.message_from_bytes(b"Content-Type: " + ctype.encode() + b"\r\n\r\n" + body)
        return [(p.get_param("name", header="Content-Disposition"), p.get("Content-Type"), p.get_payload(decode=True)) for p in mail.get_payload()]

    def upload(self, name, parts):
        meta = json.loads(next(c for n, _, c in parts if n == "metadata"))
        assert name not in self.foreign, "that one belongs to somebody else"
        if meta["bindings"] and meta["bindings"][0]["type"] == "service":
            assert self.worker and [b["service"] for b in meta["bindings"]] == [self.worker["name"]], "the Worker behind it doesn't exist"
            assert not {"assets", "migrations"} & {*meta} and meta["observability"] == {"enabled": False}, meta
            self.door = {"name": name, "tag": None, "tags": [], "address": {"enabled": False, "previews_enabled": False}, "meta": meta,
                         "modules": {n: c for n, _, c in parts if n != "metadata"}}
            self.run()
            return 200, {"id": "d"}
        w = self.worker or {"name": name, "tag": None, "tags": [], "address": {"enabled": False, "previews_enabled": False}}
        assert w["name"] == name, "one Worker is enough for this account"
        move = meta.pop("migrations", None)
        if move:
            assert move.get("old_tag") == w["tag"], f"migration tag precondition failed: {move} on {w['tag']}"
            w["tag"] = move["new_tag"]
        assert w["tag"] == "v1" and (not move or move["steps"] == [{"new_sqlite_classes": ["Store"]}]), move
        assets = meta["assets"]
        assert assets.pop("jwt") == "complete" and not self.session["left"], "files are missing"
        before = w.get("meta", {})
        w["meta"] = {**{k: before[k] for k in ("observability",) if k in before}, **meta}
        w["tags"] = meta.get("tags", w["tags"])
        w["modules"] = {n: (t, c) for n, t, c in parts if n != "metadata"}
        w["files"] = {p: self.blobs[f["hash"]] for p, f in self.session["manifest"].items()}
        self.worker = w
        self.run()
        return 200, {"id": "11111111-1111-1111-1111-111111111111", "tag": "t", "startup_time_ms": 1, "resources": {"script": {"etag": "e"}}}

    def run(self):
        """What was uploaded, as it was uploaded, in workerd."""
        self.stop()
        w, live = self.worker, self.folder / "live"
        shutil.rmtree(live, ignore_errors=True)
        (live / "files").mkdir(parents=True)
        for p, (content, _) in w["files"].items():
            (live / "files" / p[1:]).parent.mkdir(parents=True, exist_ok=True)
            (live / "files" / p[1:]).write_bytes(content)
        test_dev.write(live, w["name"], {n: c for n, (_, c) in w["modules"].items()}, w["meta"], "files")
        configs = ["--config", str(live / "wrangler.json")]
        if self.door:  # it is so thin that every request may go through it, also the ones to the first address
            (live / "door").mkdir()
            for n, c in self.door["modules"].items():
                (live / "door" / n).write_bytes(c)
            (live / "door/wrangler.json").write_text(json.dumps({
                "name": self.door["name"], "main": self.door["meta"]["main_module"], "no_bundle": True, "compatibility_date": self.door["meta"]["compatibility_date"],
                "services": [{"binding": b["name"], "service": b["service"]} for b in self.door["meta"]["bindings"]]}))
            configs = ["--config", str(live / "door/wrangler.json"), *configs]
        self.process = subprocess.Popen(
            [str(WRANGLER), "dev", "--local", "--port", str(PORT + 2), *configs, "--persist-to", str(self.folder / "state")],
            stdout=open(self.folder / "log", "a"), stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True,
            env={**os.environ, "WRANGLER_SEND_METRICS": "false", "CI": "1"})
        for _ in range(120):
            with contextlib.suppress(OSError):
                urllib.request.urlopen(f"http://localhost:{PORT + 2}/robots.txt", timeout=2)
                return
            time.sleep(.25)
        raise AssertionError("workerd did not start: " + (self.folder / "log").read_text()[-1500:])

    def stop(self):
        if self.process:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(self.process.pid, signal.SIGTERM)
            self.process.wait()
            for _ in range(40):  # until the port is free again
                try:
                    urllib.request.urlopen(f"http://localhost:{PORT + 2}/robots.txt", timeout=1)
                except OSError:
                    break
                time.sleep(.1)
            self.process = None


class Home:
    """A computer with its own settings, pages and agents."""

    def __init__(self, folder, api=f"http://localhost:{PORT}/client/v4", own_folders=False):
        """own_folders: the command finds its folders itself, as on a real computer."""
        self.dir = Path(folder)
        self.state, self.conf = self.dir / "state", self.dir / "conf"
        (self.dir / ".claude").mkdir(parents=True)
        self.env = {**os.environ, "HOME": str(self.dir), "SHARE_STATE": str(self.state), "SHARE_CONF": str(self.conf),
                    "CLOUDFLARE_API_BASE_URL": api, "BROWSER": "true"}
        for name in ("CLOUDFLARE_API_TOKEN", "AI_AGENT", "T3CODE_THREAD_ID", *(v for _, *names in test_dev.load().CALLERS for v in names)):
            self.env.pop(name, None)  # the tests may be run by an agent
        if own_folders:
            del self.env["SHARE_STATE"], self.env["SHARE_CONF"]
        self.cmd = [sys.executable, "-c", RUN, os.environ.get("SHARE_BIN") or str(HERE / "tapey"), "tapey"]

    def share(self, *args, name="tapey"):
        r = subprocess.run([*self.cmd[:-1], name, *map(str, args)], env=self.env, cwd=self.dir, capture_output=True, text=True, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout + r.stderr

    def typed(self, args, answers):
        """The same at a real terminal: waits for each question, then types the answer."""
        pid, fd = pty.fork()
        if not pid:
            os.chdir(self.dir)
            os.execvpe(self.cmd[0], [*self.cmd, *args], self.env)
        said, answers = "", list(answers)
        end = time.time() + 90
        with contextlib.suppress(OSError):
            while time.time() < end:
                if not select.select([fd], [], [], 1)[0]:
                    continue
                new = os.read(fd, 4096)
                if not new:  # macOS; Linux raises OSError
                    break
                said += new.decode(errors="replace")
                if answers and re.search(answers[0][0], said):
                    said_before, said = said, ""
                    self.heard += said_before
                    os.write(fd, answers.pop(0)[1].encode() + b"\n")
        self.heard += said
        return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]), answers

    heard = ""

    def with_wrangler(self, worker, token):
        """What 1.0 did: the same Worker, bundled and deployed by Wrangler."""
        share = test_dev.load()
        share.STATE, share.CONF, share.KEY_FILE = self.state, self.conf, self.conf / "owner-key"
        share.SITE, share.BUILD, share.LIVE = share.STATE / "site", share.STATE / "build", share.STATE / "build/site"
        share.PAGES = share.STATE / "pages.json"
        share.CONFIG.update(json.loads((share.CONF / "config.json").read_text()))
        modules, settings = share.build(share.load())
        old = self.dir / "old"
        old.mkdir(exist_ok=True)
        for name, _, content in modules:
            (old / name).write_bytes(content)
        (old / "wrangler.json").write_text(json.dumps({
            "name": worker, "main": "worker.js", "compatibility_date": "2026-12-01", "workers_dev": True, "preview_urls": False,
            "assets": {"directory": str(share.LIVE), "binding": "ASSETS", "run_worker_first": True},
            "durable_objects": {"bindings": [{"name": "STORE", "class_name": "Store"}]},
            "migrations": [{"tag": "v1", "new_sqlite_classes": ["Store"]}],
            "vars": {b["name"]: b["text"] for b in settings["bindings"] if "text" in b}}))
        r = subprocess.run([str(WRANGLER), "deploy", "--config", str(old / "wrangler.json")], cwd=old, capture_output=True, text=True,
                           stdin=subprocess.DEVNULL, env={**self.env, "CLOUDFLARE_API_TOKEN": token, "CI": "1", "WRANGLER_SEND_METRICS": "false",
                                                          "CLOUDFLARE_ACCOUNT_ID": json.loads((share.CONF / "account.json").read_text())["id"]})
        return r.returncode, r.stdout + r.stderr


def get(url, key=None, **more):
    """workers.dev turns away Python's own User-Agent."""
    headers = {"User-Agent": "tapey-test/1", **({"Cookie": f"__Host-share={key}"} if key else {}), **more.pop("headers", {})}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers, **more), timeout=20) as r:
            return r.status, r.read().decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, ""


def guest_says(url, text):
    home, _, rest = url.partition("://")[2].partition("/")
    origin = url.partition("://")[0] + "://" + home
    return get(origin + "/_api/comments", method="POST", headers={"Origin": origin},
               data=json.dumps({"slug": rest.split("/")[0], "path": "", "body": text, "name": "Guest"}).encode())[0]


def main():
    tmp = Path(tempfile.mkdtemp())
    fake = Fake(tmp)
    try:
        scenario(tmp, fake)
        renamed(tmp, fake)
        moved(tmp, fake)
        worked_in(tmp, fake)
    finally:
        fake.stop()
        [s.shutdown() for s in fake.servers]
        shutil.rmtree(tmp, ignore_errors=True)
    print("ALL OK" if not bad else f"{bad} FAILED")
    sys.exit(bool(bad))


def scenario(tmp, fake):
    me = Home(tmp / "me")
    page = me.dir / "report.html"
    page.write_text("<title>Report</title><h2>One</h2><p>first</p>")

    # ---------- the first five minutes ----------
    code, out = me.share(page)
    ok("before setup: says what to do", code and "run: tapey setup" in out and "Traceback" not in out, out)
    code, out = me.share("setup")
    ok("setup without a terminal: says how", code and "--token-file" in out and "sign-up" in out, out)
    (me.dir / "wrong").write_text("nonsense")
    code, out = me.share("setup", "--token-file", me.dir / "wrong")
    ok("wrong token: one plain sentence", code and "doesn't work" in out and "{" not in out.split("tapey: ")[-1], out)
    fake.edge = [1042] * 12 + ["ok", 1042, "ok", "ok", "dead", "ok", "ok", "ok", "ok", 1042]
    code, left = me.typed(["setup"], [("Press Enter", ""), ("Paste the token and", "nonsense"), ("once more", "good-token"), ("Your name", "Eva"),
                                      ("Name \\[", "taken"), ("doesn't work, maybe(?s:.*)Name \\[", "Eva's Pages!"), ("Add them", "")])
    ok("setup at a terminal, with a wrong token and a taken name", code == 0 and not left and fake.sub == "eva-s-pages", f"{code} {left} {fake.sub} {me.heard}")
    ok("Ready only when a new address answers every time", "Waiting for Cloudflare" in me.heard and not fake.edge
       and [m for m, *_ in fake.visits if m != "robots"][-5:] == ["ok"] * 5, fake.visits)
    ok("setup asked before it told the agent", "`tapey " in (me.dir / ".claude/CLAUDE.md").read_text() and str(me.dir / ".claude/CLAUDE.md") in me.heard, me.heard)
    ok("setup never shows the token", "good-token" not in me.heard, me.heard)
    ok("only you can read the token", (me.dir / "conf/cloudflare-token").stat().st_mode & 0o77 == 0)
    ok("setup turned the address on, previews stay off", fake.worker["address"] == {"enabled": True, "previews_enabled": False}, fake.worker["address"])
    key = (me.dir / "conf/owner-key").read_text()

    # ---------- a page's life ----------
    mixed = [1042, "old", "ok", 1042, 1042, "ok", "old", "ok", 1042, "dead", 1042] * 3
    fake.edge = [*mixed]
    code, out = me.share(page)
    url = next((w for w in out.split() if w.startswith("http")), "")
    ok("first page, while half of the servers don't know the address yet", code == 0 and url and "private" in out, out)
    fake.edge = []
    ok("strangers don't get it, the owner does", get(url)[0] == 401 and "first" in get(url, key)[1])
    fake.edge = [1042, "old", 1042]
    code, out = me.share("access", url, "feedback")
    fake.edge = []
    ok("shared for comments", code == 0 and get(url)[0] == 200, out)
    guest_says(url, "too short")
    page.write_text(page.read_text().replace("first", "second"))
    code, out = me.share(page)
    ok("new version, same link", code == 0 and out.split()[0] == url and "second" in get(url)[1] and "1 open comment" in out, out)
    ok("access and comment survive it", "too short" in me.share("comments", url)[1] and "feedback" in me.share("ls")[1])
    fake.edge = [1042, "ok", 1042, "old", "ok", 1042, "ok", 1042]
    code, out = me.share("reply", url, "1", "Longer now.", "--done")
    left, fake.edge = fake.edge[:], []
    ok("comment answered once, however often the address was unknown", code == 0 and left == [1042] and "0 open" in me.share("comments", url)[1]
       and me.share("comments", url, "--all")[1].count("Longer now.") == 1, f"{left} {out}")
    fake.edge = [1042] * 500
    for command in (["ls"], [page]):
        code, out = me.share(*command)
        ok(f"address never known, {command[0] if command == ['ls'] else 'publish'}: a sentence, no code", code and "doesn't know the address" in out
           and "1042" not in out and "Traceback" not in out and (command == ["ls"] or url in out), out)
    fake.edge = [1027] * 9
    code, out = me.share("ls")
    ok("too many visits today: says so, and at once", code and "midnight" in out and len(fake.edge) == 8, out)
    fake.edge = []
    visits = len(fake.visits)
    code, out = me.share("comments", url.replace("/report-", "/nothing-"))
    ok("a page that doesn't exist is an error at once", code and "no page" in out and len(fake.visits) == visits, out)

    # ---------- a second setup ----------
    code, out = me.share("setup")
    ok("setup again keeps everything", code == 0 and "second" in get(url)[1], out)
    (me.dir / "conf/account.json").unlink()
    code, out = me.share("setup")
    ok("setup that stopped halfway goes on", code == 0 and "second" in get(url)[1], out)
    other = Home(tmp / "other")
    (other.dir / "t").write_text("good-token")
    code, out = other.share("setup", "--token-file", other.dir / "t")
    ok("another computer does not take over the Worker by itself", code and "--reuse" in out and "second" in get(url)[1], out)

    more(tmp, fake, me, page, url, key)
    made_by(tmp, fake, me, page, url)
    only_what_changed(tmp)

    visits = len(fake.visits)
    r = subprocess.run([*me.cmd[:2], RUN.replace("x.main()", 'x.site("PATCH", "comments/999", {"resolved": True})'), *me.cmd[3:]],
                       env=me.env, capture_output=True, text=True)
    ok("a 404 from the Worker itself is an error at once", "failed (404)" in r.stderr and len(fake.visits) == visits + 1, r.stderr)
    fake.edge, visits = ["ok", 1042, 1042, "dead"], len(fake.visits)
    code, out = me.share("rm", url)
    ok("offline, said by the Worker and not by a server that doesn't know it", code == 0 and get(url, key)[0] == 404
       and [m for m, *_ in fake.visits[visits:] if m != "robots"][:5] == ["ok", 1042, 1042, "dead", "ok"], f"{fake.visits[visits:]} {out}")

    # ---------- the test for a real account, on this one ----------
    real = [sys.executable, str(HERE / "test-real.py"), "--token-file", str(other.dir / "t")]
    fake.worker["name"] = "tapey-test"
    r = subprocess.run(real, env=me.env, capture_output=True, text=True)
    ok("test-real.py leaves an existing tapey-test alone", r.returncode and "already" in r.stderr and fake.worker, r.stdout + r.stderr)
    fake.stop()
    fake.worker = None
    shutil.rmtree(tmp / "state", ignore_errors=True)
    fake.edge = [1042] * 10 + ["ok", 1042, "old"] * 12
    r = subprocess.run(real, env=me.env, capture_output=True, text=True)
    ok("test-real.py works, and measures", r.returncode == 0 and not fake.worker and "404 1042" in r.stdout, r.stdout + r.stderr)
    fake.edge, fake.trouble = [], [{"at": "PUT .*/scripts/tapey-test$", "status": 500, "times": 99}]
    r = subprocess.run(real, env=me.env, capture_output=True, text=True)
    ok("test-real.py shows the first failure of each way only, and cleans up", r.returncode and r.stdout.count("FAIL ") == 2 and not fake.worker, r.stdout + r.stderr)


def more(tmp, fake, me, page, url, key):
    # ---------- whatever breaks on the way, the version before stays complete ----------
    before = {f: (me.dir / "state" / f).read_bytes() for f in ("pages.json", f"site/{url.split('/')[3]}/index.html")}
    good = page.read_text()
    page.write_text(good.replace("second", "third"))
    (me.dir / "more").mkdir()
    for n in range(8):
        (me.dir / f"more/{n}.txt").write_text(f"file {n}")
    page.write_text(page.read_text() + "".join(f'<a href="more/{n}.txt">{n}</a>' for n in range(8)))
    for name, *trouble in (
            ("the upload fails", "assets/upload$", 500, 0), ("only the second group fails", "assets/upload$", 500, 1),
            ("the upload token has expired", "assets/upload$", 401, 0), ("the line goes dead", "assets/upload$", 0, 1),
            ("no upload session", "assets-upload-session$", 503, 0), ("too many requests", "assets/upload$", 429, 0),
            ("the last step fails", "PUT .*/scripts/tapey$", 500, 0), ("the line goes dead at the last step", "PUT .*/scripts/tapey$", 0, 0),
            ("the Worker's state can't be read", "GET .*/workers/scripts$", 403, 0), ("the address can't be read", "GET .*/tapey/subdomain$", 500, 0)):
        fake.trouble = [dict(zip(("at", "status", "after"), trouble), times=99)]
        fake.blobs = {h: b for h, b in fake.blobs.items() if b"file " not in b[0]}
        code, out = me.share(page)
        ok(f"{name}: old version stays", code and "stays online" in out and "Traceback" not in out and "second" in get(url)[1]
           and all((me.dir / "state" / f).read_bytes() == b for f, b in before.items()), out)
    fake.trouble, calls = [], len(fake.calls)
    for tag in (None, "v2"):
        fake.worker["tag"] = tag
        code, out = me.share(page)
        ok(f"a Worker with the store {tag} is left alone", code and "Nothing was changed" in out and "second" in get(url)[1], out)
    fake.worker["tag"] = "v1"
    ok("… and nothing was sent", all(m == "GET" for m, _ in fake.calls[calls:]), fake.calls[calls:])
    fake.trouble = [{"at": "assets/upload$", "status": s, "times": 1} for s in (429, 0)] + [{"at": "PUT .*/scripts/tapey$", "status": 502, "times": 1}]
    calls = len(fake.calls)
    code, out = me.share(page)
    groups = sum(p.endswith("/assets/upload") for _, p in fake.calls[calls:]) - 2
    ok("a hiccup is no failure, and several groups arrive", code == 0 and groups >= 3 and "third" in get(url)[1]
       and all(get(f"{url}more/{n}.txt") == (200, f"file {n}") for n in range(8)), f"{groups} {out}")
    calls = len(fake.calls)
    me.share(page)
    ok("unchanged files are not sent again", not any(p.endswith("/assets/upload") for _, p in fake.calls[calls:]))

    # ---------- two agents at once ----------
    both, said = [me.dir / "left.html", me.dir / "right.html"], {}
    for p in both:
        p.write_text(f"<title>{p.stem}</title>{p.stem} side")
    for _ in range(3):
        jobs = [threading.Thread(target=lambda p=p: said.update({p.stem: me.share(p)})) for p in both]
        [j.start() for j in jobs]
        [j.join() for j in jobs]
        if any(c for c, _ in said.values()):
            break
    ok("two at once, three times: both online, nothing lost", all(c == 0 and f"{s} side" in get(o.split()[0], key)[1] for s, (c, o) in said.items())
       and "third" in get(url)[1] and len(json.loads((me.dir / "state/pages.json").read_text())) == 3, said)

    # ---------- a look of one's own ----------
    def looks():
        return {s: p.get("style", {}).get("day", {}).get("tape") for s, p in json.loads((me.dir / "state/pages.json").read_text()).items()}
    slug, right = url.split("/")[3], said["right"][1].split()[0]
    ok("no style file: pages carry no style", not any(looks().values()) and "data-style" not in get(url)[1], looks())
    code, out = me.share("style")
    ok("tapey style explains itself, for people and agents", code == 0 and all(w in out for w in ("tapey-style.json", "--apply", "mint", "#ffc233", "no style file")), out)
    project = me.dir / "project/reports"
    project.mkdir(parents=True)
    own = project / "own.html"
    own.write_text("<title>Own</title>own")
    code, out = me.share("style", "mint", "--in", project.parent)
    ok("a ready-made style for one project", code == 0 and (project.parent / "tapey-style.json").exists(), out)
    code, out = me.share(own)
    mine = out.split()[0]
    ok("pages in it and below get it, with a readable link in the output", code == 0 and "data-style" in get(mine, key)[1] and "look: " in out
       and looks()[mine.split("/")[3]] == "#a5ecc9" and "data-style" not in get(url)[1], f"{looks()} {out}")
    me.share("access", mine, "link")
    ok("readers get no script and no style", "style" not in get(mine)[1] and get(f"{mine}tapey-style.json")[0] == 404, get(mine)[1])
    code, out = me.share("style", "letter", "--all", "--apply")
    ok("one for all pages at once; the project keeps its own", code == 0 and "3 pages online" in out and looks()[slug] == "#f1d58a"
       and looks()[mine.split("/")[3]] == "#a5ecc9" and "data-style" in get(right, key)[1], f"{looks()} {out}")
    style = project.parent / "tapey-style.json"
    style.write_text('{"accent": "#ffe08a", "font": "Comic Sans"}')
    code, out = me.share(own)
    ok("a style that doesn't work: says what and what would, nothing changes", code and "it needs 3" in out and "nearest that works is #" in out and "Comic Sans" in out
       and str(style) in out and "Traceback" not in out and "own" in get(mine)[1] and looks()[mine.split("/")[3]] == "#a5ecc9", out)
    ok("… and other pages can still be published", me.share(page)[0] == 0)
    code, out = me.share("style", "--apply")
    ok("… --apply leaves that page as it is and says so", code == 0 and "left as it is: Own" in out and "0 pages" in out, out)
    code, out = me.share("style", "ink", "--in", project.parent)
    ok("a style somebody has changed is not written over", code and "Comic Sans" in style.read_text(), out)
    style.write_text("{")
    code, out = me.share("style", "--in", project)
    ok("broken JSON: a sentence", code and "JSON" in out and "Traceback" not in out, out)
    style.write_text(json.dumps({"mark": "#7cc4ff"}))
    code, out = me.share("style", "--apply", "--in", project)
    ok("one colour is enough", code == 0 and "1 page online" in out and looks()[mine.split("/")[3]] == "#7cc4ff", out)
    style.unlink()
    (me.dir / "conf/tapey-style.json").unlink()
    code, out = me.share("style", "--apply")
    ok("without the files everything is Tapey's again", code == 0 and not any(looks().values()) and "data-style" not in get(url)[1], f"{looks()} {out}")
    me.share("rm", mine)

    # ---------- the same result as with Wrangler ----------
    zoo = me.dir / "zoo"
    zoo.mkdir()
    (zoo / "index.html").write_text("<title>Zoo</title><h2>All kinds</h2>")
    (zoo / "Größe & Maß.txt").write_text("ä")
    for end in test_dev.load().TYPES:
        (zoo / f"a.{end}").write_text(f"a {end}")
    for name in ("b.JPG", "b.weird", "noending"):
        (zoo / name).write_text(name)
    code, out = me.share(zoo)

    def state():
        w = fake.worker
        return {"files": {p: (c, t) for p, (c, t) in w["files"].items()}, "address": w["address"], "tags": w["tags"], "store": w["tag"],
                **{k: sorted(v, key=lambda b: json.dumps(b, sort_keys=True)) if k in ("bindings", "keep_bindings") else v for k, v in w["meta"].items()}}
    ours, address = state(), dict(fake.worker["address"])
    fake.stop()
    fake.worker = None
    shutil.rmtree(tmp / "state")
    codes = [me.with_wrangler("tapey", "good-token") for _ in range(2)]
    theirs = state()
    ok("Wrangler still works for the comparison", [c for c, _ in codes] == [0, 0], codes[-1][1][-600:])
    for k in sorted({*ours, *theirs}):
        ok(f"same as Wrangler: {k}", ours.get(k) == theirs.get(k), f"\n  ours   {str(ours.get(k))[:900]}\n  theirs {str(theirs.get(k))[:900]}")

    # ---------- from a Worker that Wrangler made ----------
    me.share("access", url, "feedback")
    guest_says(url, "from the old days")
    fake.worker["address"] = {"enabled": True, "previews_enabled": True}
    page.write_text(page.read_text().replace("third", "fourth"))
    code, out = me.share(page)
    ok("switching over keeps access and comments", code == 0 and "fourth" in get(url)[1] and "from the old days" in me.share("comments", url)[1], out)
    ok("previews are off again", fake.worker["address"] == address, fake.worker["address"])
    ok("tapey never deletes a Worker or its store", not any(m == "DELETE" for m, _ in fake.calls) and "deleted_classes" not in (HERE / "tapey").read_text())


def only_what_changed(tmp):
    """A publish reads the page that changed, not all of them, and the result is the same as from scratch."""
    m, read = test_dev.load(), []
    m.SITE, m.BUILD, m.LIVE = tmp / "many/site", tmp / "many/build", tmp / "many/build/site"
    real = m.with_anchors
    m.with_anchors = lambda f, live: (read.append(f.parent.name), real(f, live))[1]
    for name in "abc":
        (m.SITE / name).mkdir(parents=True)
        (m.SITE / name / "index.html").write_text(f"<h2>One {name}</h2>")
    online = lambda name: (m.LIVE / name / "index.html").read_text()

    def stage():
        read.clear()
        m.stage()
        return sorted(read)
    ok("the first time reads all pages, the next none", (stage(), stage()) == ([*"abc"], []) and online("a") == '<h2 id="one-a">One a</h2>', read)
    old = (m.SITE / "b/index.html").read_text()
    (m.SITE / "b/index.html").write_text("<h2>New</h2>" + old)
    ok("a change reads only that page", stage() == ["b"] and online("b") == '<h2 id="new">New</h2><h2 id="one-b">One b</h2>', online("b"))
    (m.SITE / "b/index.html").write_text(old)  # as after a publish that failed
    ok("taken back is taken back", stage() == ["b"] and online("b") == '<h2 id="one-b">One b</h2>' and stage() == [], online("b"))
    (m.BUILD / "anchors.json").write_text("half a no")
    ok("broken notes: all are read again", stage() == [*"abc"] and online("c") == '<h2 id="one-c">One c</h2>', read)


def made_by(tmp, fake, me, page, url):
    """Who published what: noted here, shown by ls, never online."""
    pages, by_hand, plain = me.state / "pages.json", dict(me.env), me.share("ls")[1]
    noted = lambda link: json.loads(pages.read_text())[link.split("/")[3]].get("published")

    def publish(name, *args, **env):
        me.env = {**by_hand, **env}
        f = me.dir / name
        if not f.exists():
            f.write_text(f"<title>{f.stem}</title><h2>One</h2>")
        code, out = me.share(f, *args)
        me.env = by_hand
        return code, out, out.split()[0]
    ok("published by hand: the time and nothing else", all([*e] == ["at"] for e in noted(url)) and len(noted(url)) > 1, noted(url))
    old = json.loads(pages.read_text())
    del old[url.split("/")[3]]["published"]
    pages.write_text(json.dumps(old))
    ok("a list from before: ls looks the same", me.share("ls") == (0, plain), plain)
    ok("… and --by says that nothing was noted", "    by: not noted" in me.share("ls", "--by")[1], me.share("ls", "--by")[1])
    code, out, _ = publish("report.html")
    ok("… and publishing goes on, by hand without a hint", code == 0 and len(noted(url)) == 1 and "already has" not in out, out)

    claude = {"CLAUDECODE": "1", "CLAUDE_CODE_SESSION_ID": "session-aaa", "AI_AGENT": "claude-code_9_agent", "CLAUDE_CODE_MESSAGING_TOKEN": "hidden-token"}
    code, out, one = publish("Plan one.html", **claude, T3CODE_THREAD_ID="mcp:thread:111")
    ok("an agent's first page: noted, no hint", code == 0 and "already has" not in out and [{k: v for k, v in e.items() if k != "at"} for e in noted(one)]
       == [{"agent": "Claude Code", "session": "session-aaa", "thread": "mcp:thread:111", "folder": str(me.dir.resolve())}], f"{out} {noted(one)}")
    code, out, again = publish("Plan one.html", **{**claude, "CLAUDE_CODE_SESSION_ID": "session-bbb"}, T3CODE_THREAD_ID="mcp:thread:111")
    ok("its next version: noted too, no hint", code == 0 and again == one and "already has" not in out and [e["session"] for e in noted(one)] == ["session-aaa", "session-bbb"], out)
    code, out, two = publish("two.html", CODEX_THREAD_ID="codex-helper", CODEX_SESSION_ID="codex-1", CODEX_CI="1", T3CODE_THREAD_ID="mcp:thread:111")
    lines, first = out.splitlines(), (me.dir / "Plan one.html").resolve()
    ok("a second page from the same thread: online, and two lines say so", code == 0 and lines[1].startswith("private") and noted(two)[0]["agent"] == "Codex"
       and lines[-2:] == [f"a new page; this thread already has 1: {first}", f"same topic? tapey rm {two}, then add to that file, or put this one in its place: "
                          f"tapey {(me.dir / 'two.html').resolve()} --update '{first}'"], out)
    code, out, other = publish("other.html", **{**claude, "CLAUDE_CODE_SESSION_ID": "session-ccc"})
    ok("another session: no hint", code == 0 and "already has" not in out, out)
    code, out, more_of_it = publish("more.html", **{**claude, "CLAUDE_CODE_SESSION_ID": "session-ccc"})
    ok("the same session without a thread: a hint", code == 0 and "this session already has 1: " in out, out)
    said = me.share("ls", "--by")[1]
    ok("ls --by names them", all(s in said for s in ("    by Claude Code, thread mcp:thread:111, session session-aaa: 1 time, last 20", "    by Codex, thread mcp:thread:111, session codex-1: 1 time",
                                                    "    by no agent: 1 time")), said)
    ok("… and is ls with lines added", [x for x in said.splitlines() if not x.startswith("    by")] == me.share("ls")[1].splitlines(), said)
    everything = json.loads(me.share("ls", "--json")[1])
    mine = next(p for p in everything if p["link"] == one)
    ok("ls --json has everything", len(everything) == len(json.loads(pages.read_text())) >= 5 and [*mine] == ["link", "title", "source", "access", "open_comments", "created", "updated", "published"]
       and mine["published"] == noted(one) and mine["access"] == "private" and mine["source"] == str(first), everything)
    code, out, _ = publish("secret.html", AI_AGENT="sk-ant-" + "a1" * 20, T3CODE_THREAD_ID="two words\nand a line")
    ok("what looks like a key or no name is not noted", code == 0 and [*noted(out.split()[0])[0]] == ["at"], pages.read_text())
    ok("no other variable is noted", "hidden-token" not in pages.read_text())
    online = repr([fake.worker, fake.blobs])  # everything that was ever uploaded
    ok("nothing of it goes online", "OWNER_HASH" in online and "Plan one" in online and not any(s in online for s in ("session-", "mcp:thread", "codex-1", "Claude Code", str(me.dir.resolve()))))

    # what the hint says works
    me.share("rm", two)
    code, out, now = publish("two.html", "--update", str(first), CODEX_THREAD_ID="codex-helper", CODEX_SESSION_ID="codex-1", T3CODE_THREAD_ID="mcp:thread:111")
    ok("the way it names: the older link has the new file", code == 0 and now == one and "already has" not in out and len(noted(one)) == 3, out)
    for link in (one, other, more_of_it, *(p["link"] for p in everything if "secret" in p["source"])):
        me.share("rm", link)


def renamed(tmp, fake):
    """Tapey was called share-html until 1.0. Whoever has it from then keeps folders, Worker, links and the old command."""
    def start_over():
        fake.stop()
        fake.worker, fake.door, fake.edge, fake.trouble = None, None, [], []
        shutil.rmtree(tmp / "state", ignore_errors=True)

    def chosen(home):
        """The folders it takes, without going online."""
        r = subprocess.run([*home.cmd[:2], RUN.replace("x.main()", "print(x.STATE, x.CONF, x.CONFIG['worker'])"), *home.cmd[3:]], env=home.env, capture_output=True, text=True)
        return r.stdout.replace(str(home.dir) + "/", "").strip() or r.stderr
    first, new = ".local/share/share-html .config/share-html share", ".local/share/tapey .config/tapey tapey"

    # ---------- a computer with 1.0 ----------
    start_over()
    me = Home(tmp / "eva", own_folders=True)
    me.state, me.conf = me.dir / ".local/share/share-html", me.dir / ".config/share-html"
    page, slug, key = me.dir / "old.html", "old-abcdefgh23456789", "k" * 43
    page.write_text("<title>Old</title><p>from 1.0</p>")
    (me.state / "site" / slug).mkdir(parents=True)
    shutil.copy(page, me.state / "site" / slug / "index.html")
    (me.state / "pages.json").write_text(json.dumps({slug: {"title": "Old", "source": str(page.resolve()), "entry": "", "created": "2026-12-27T10:00:00+0100", "updated": "2026-12-27T10:00:00+0100"}}))
    me.conf.mkdir(parents=True)
    for name, text in {"account.json": json.dumps({"id": "acc1", "host": f"share.localhost:{PORT + 1}"}), "config.json": '{"name": "Eva", "lang": "auto", "worker": "share"}',
                       "owner-key": key, "cloudflare-token": "good-token"}.items():
        (me.conf / name).write_text(text)
    rule = me.dir / ".claude/CLAUDE.md"
    rule.write_text("# Pages and reports: publish with `share`\n\nRun `share /abs/path/page.html`.\n")
    code, out = me.with_wrangler("share", "good-token")
    url = f"http://share.localhost:{PORT + 1}/{slug}/"
    get(url.replace(slug + "/", "_api/access"), method="PUT", headers={"Authorization": f"Bearer {key}"}, data=json.dumps({"slug": slug, "access": "feedback"}).encode())
    ok("1.0: a shared page with a comment", code == 0 and guest_says(url, "from the old days") == 200 and "from 1.0" in get(url)[1], out[-600:])
    for name in ("share", "tapey", "share"):
        page.write_text(f"<title>Old</title><h2>A</h2><h2>B</h2><p>now with {name}</p>")
        code, out = me.share(page, name=name)
        ok(f"1.0, then `{name}`: same link, comment still there", code == 0 and out.split()[0] == url and f"now with {name}" in get(url)[1]
           and "from the old days" in me.share("comments", url, name=name)[1] and fake.worker["name"] == "share", out)
        ok(f"… and it speaks of `{name}`", f": {name} comments " in out and f": {name} sections " in out and out.count("tapey") == 2 * (name == "tapey")
           and "\nwarning" not in out and f"usage: {name} " in me.share("--help", name=name)[1] and me.share("nothing", name=name)[1].startswith(f"{name}: "), out)
        ok("… so do the page and the sign-in", f'data-command="{name}"' in get(url)[1] and f"{name} login" in said_to_strangers(url.replace(slug, "nothing")))
    ok("the browser is still signed in", get(url.replace(slug + "/", ""), key)[0] == 404 and get(url.replace(slug + "/", ""))[0] == 401)
    ok("nothing new in the home folder", not (me.dir / ".local/share/tapey").exists() and not (me.dir / ".config/tapey").exists())
    before = rule.read_text()
    code, out = me.share("setup", "--agents")
    ok("setup knows the old rule, and says so if the old command is missing", code == 0 and rule.read_text() == before
       and ("Please change that in" in out) == (not shutil.which("share")), out)
    me.env["PATH"], path = "/usr/bin:/bin", me.env["PATH"]
    out = me.share("setup", "--agents")[1]
    me.env["PATH"] = path
    ok("… here it is missing", str(rule) in out and rule.read_text() == before and fake.worker["name"] == "share", out)

    # ---------- which folders ----------
    ok("folders from 1.0", chosen(me) == first, chosen(me))
    (me.conf / "config.json").write_text('{"name": "Eva"}')
    ok("its Worker is share, even if that is written nowhere", chosen(me) == first, chosen(me))
    other, conf = me.dir / ".local/share/tapey", me.dir / ".config/tapey"
    other.mkdir()
    conf.mkdir()
    ok("empty new folders change nothing", chosen(me) == first, chosen(me))
    (other / "pages.json").write_text("{}")
    (conf / "account.json").write_text("{}")
    (conf / "owner-key").write_text("x")
    ok("a new setup without pages neither", chosen(me) == first and "Old" in me.share("ls")[1], chosen(me))
    pages = (me.state / "pages.json").read_text()
    (other / "pages.json").write_text(pages)
    code, out = me.share("ls")
    ok("pages in both: it asks, and doesn't guess", code and "two lists of pages" in out and str(other) in out and str(me.state) in out, out)
    (me.state / "pages.json").write_text("{}")
    ok("pages only in the new ones: those", chosen(me).startswith(".local/share/tapey .config/tapey"), chosen(me))

    # ---------- a new computer ----------
    start_over()
    me = Home(tmp / "new", own_folders=True)
    (me.dir / "t").write_text("good-token")
    for f in (".local/share/share-html", ".config/share-html"):  # 1.0 was there, but never set up
        (me.dir / f).mkdir(parents=True)
    ok("folders of a new installation", chosen(me) == new, chosen(me))
    page = me.dir / "hello.html"
    page.write_text("<title>Hello</title><h2>A</h2><h2>B</h2>")
    said = [me.share(*a) for a in ((), ("--help",), ("--version",), (page,), ("setup", "--token-file", me.dir / "t", "--agents"), ("setup", "--help"), (page, "--feedback"), ("ls",), ("rule",))]
    url = said[6][1].split()[0]
    said.append((0, said_to_strangers(url.replace("hello", "nothing"))))
    text = "\n".join(out for _, out in said).replace("`share-", "")
    text += (me.dir / ".claude/CLAUDE.md").read_text()
    ok("new installation: it works", said[4][0] == said[6][0] == 0 and fake.worker["name"] == "tapey" and "Hello" in get(url)[1], said)
    ok("… and is called Tapey everywhere", not (left := re.findall(r".*(?:share-html|\bshare (?:setup|login|comments|sections|reply|rm|ls|rule|access|/|<)|Worker share|`share).*", text)), left)
    ok("… also its folders", (me.dir / ".local/share/tapey/pages.json").exists() and (me.dir / ".config/tapey/owner-key").exists()
       and not any(any((me.dir / f).iterdir()) for f in (".local/share/share-html", ".config/share-html")))


def moved(tmp, fake):
    """`tapey setup --worker <name>`: the pages get another address, and nobody loses anything."""
    fake.stop()
    fake.worker, fake.edge, fake.trouble = None, [], []
    shutil.rmtree(tmp / "state", ignore_errors=True)
    me = Home(tmp / "mover")
    (me.dir / "t").write_text("good-token")
    page = me.dir / "report.html"
    page.write_text("<title>Report</title><h2>One</h2><h2>Two</h2><p>first</p>")
    me.share("setup", "--token-file", me.dir / "t", "--worker", "share")
    code, out = me.share(page, "--feedback")
    old, key = out.split()[0], (me.dir / "conf/owner-key").read_text()
    new = old.replace("//share.", "//tapey.")
    guest_says(old, "from before")
    texts = [b["name"] for b in fake.worker["meta"]["bindings"]]
    account = me.dir / "conf/account.json"
    before = account.read_text()
    ok("before a move: one address, nothing about a second one", code == 0 and old.startswith("http://share.") and not {"HOME", "BEFORE", "MOVED"} & {*texts}, out)

    # ---------- whatever stops it, the pages stay where they are ----------
    def stays(name, *said):
        code, out = me.share("setup", "--worker", "tapey")
        fake.edge, fake.trouble = [], []
        ok(f"{name}: the pages stay where they are", code and all(s in out for s in said) and "Traceback" not in out and account.read_text() == before
           and "first" in get(old)[1] and me.share(page)[1].split()[0] == old, out)
    fake.foreign, calls = ["tapey"], len(fake.calls)
    stays("a Worker of that name isn't ours", "already has a Worker named tapey", "Nothing was changed")
    ok("… and it wasn't touched", all(m == "GET" for m, p in fake.calls[calls:] if "/tapey" in p), fake.calls[calls:])
    fake.foreign, fake.edge = [], [1042] * 500
    stays("the new address never works", "stay where they are")
    fake.trouble = [{"at": "PUT .*/scripts/share$", "status": 500, "times": 99}]
    stays("the last step fails", "stays online")
    code, out = me.share("setup", "--worker", "Not_a name")
    ok("a name that can't be one", code and "can't be part of an address" in out and account.read_text() == before, out)

    # ---------- the move ----------
    calls, fake.edge = len(fake.calls), [1042, "ok", 1042]
    code, out = me.share("setup", "--worker", "tapey")
    ok("moved, with the way back in the answer", code == 0 and f"Ready: http://tapey.localhost:{PORT + 1}" in out and "setup --worker share" in out, out)
    ok("the store stays, no page is uploaded again", fake.worker["name"] == "share" and fake.worker["tag"] == "v1"
       and not [p for m, p in fake.calls[calls:] if m == "DELETE" or p.endswith("/assets/upload")], fake.calls[calls:])
    ok("comment and access are there, also asked with the old link", all("from before" in me.share("comments", u)[1] for u in (old, new)) and get(new)[0] == get(old)[0] == 200)
    ok("a page that was open can still comment", guest_says(old, "from an open page") == 200 and "from an open page" in me.share("comments", new)[1])
    ok("every command takes the old link", me.share("reply", old, "1", "Yes.", "--done")[0] == me.share("access", old, "link")[0] == 0
       and "from before" not in me.share("comments", old)[1] and me.share("sections", old)[1].startswith(new) and get(new)[0] == 200)
    page.write_text(page.read_text().replace("first", "second"))
    code, out = me.share(page)
    ok("the next version is at the new address, and still at the old one", code == 0 and out.split()[0] == new and "second" in get(new)[1] and "second" in get(old)[1], out)
    ok("ls shows the new one", new in me.share("ls")[1] and old not in me.share("ls")[1])
    code, out = me.share("setup")
    ok("setup again keeps the new address", code == 0 and "Ready: http://tapey." in out and goes(old, key)[0], out)
    doors = sum(m == "PUT" and p.endswith("/scripts/tapey") for m, p in fake.calls)
    to, cookies = goes(old, key)
    ok("an old link leads to the new address, and takes the sign-in along", to.startswith("https://tapey.localhost:") and key in cookies and key not in to, to)

    # ---------- and back ----------
    code, out = me.share("setup", "--worker", "share")
    ok("taken back with one command", code == 0 and "Ready: http://share." in out and me.share(page)[1].split()[0] == old and "from before" in me.share("comments", new, "--all")[1], out)
    ok("links from in between lead back", goes(new, key)[0].startswith("https://share.localhost:") and "second" in get(new)[1], goes(new, key)[0])
    code, out = me.share("setup", "--worker", "tapey")
    ok("and there once more, with the same small Worker", code == 0 and goes(old, key)[0] and doors == sum(m == "PUT" and p.endswith("/scripts/tapey") for m, p in fake.calls), out)
    me.share("setup", "--worker", "share")
    fake.door = None
    me.share(page)
    ok("somebody deletes the small Worker after moving back: nobody is sent there", goes(old)[0] is None, goes(old))
    code, out = me.share("rm", new)
    ok("rm with a link from in between", code == 0 and get(old, key)[0] == 404, out)


def soon(good, seconds=20):
    until = time.time() + seconds
    while not (found := good()) and time.time() < until:
        time.sleep(.1)
    return found


def worked_in(tmp, fake):
    """The owner presses the button on a page, and the thread that made it gets the task."""
    fake.stop()
    fake.worker, fake.door, fake.edge, fake.trouble = None, None, [], []
    shutil.rmtree(tmp / "state", ignore_errors=True)
    me = Home(tmp / "reader")
    tools, threads, sent = me.dir / "bin", me.dir / "threads.json", me.dir / "sent"
    tools.mkdir()
    # T3 Code's command, as far as Tapey uses it, and macOS's, which only notes what it was asked.
    (tools / "t3").write_text(f"""#!{sys.executable}
import json, pathlib, sys
threads, sent = json.loads(pathlib.Path({str(threads)!r}).read_text()), pathlib.Path({str(sent)!r})
if threads is None: sys.exit("No running T3 Code server uses this folder. Start T3 Code, then retry.")
what, args = sys.argv[2], [a for a in sys.argv[3:] if not a.startswith("--") and a != "0"]
t = threads[args[0]] if args[0] in threads else sys.exit(f"Thread {{args[0]}} is no longer available.")
if what == "show": print(json.dumps({{"thread": {{"archived": False, "pendingRequestCount": 0, "activeRunId": None, **t}}}}))
else:
    with sent.open("a") as f: f.write(json.dumps(args) + "\\n")
    print("{{}}")
""")
    (tools / "launchctl").write_text(f'#!/bin/sh\necho "$@" >> {me.dir}/launchctl\n')
    [(tools / n).chmod(0o755) for n in ("t3", "launchctl")]
    me.env["PATH"] = f"{tools}:{me.env['PATH']}"
    threads.write_text('{"good": {}}')
    sent.touch()
    (me.dir / "t").write_text("good-token")
    me.share("setup", "--token-file", me.dir / "t", "--worker", "share")
    me.share("setup", "--worker", "tapey")  # the longest way: through the small Worker of a second address
    page = me.dir / "report.html"
    page.write_text("<title>Report</title><p>first</p>")
    me.share(page, "--feedback")
    me.env["T3CODE_THREAD_ID"] = "good"
    me.share(page)
    del me.env["T3CODE_THREAD_ID"]
    url = me.share(page)[1].split()[0]  # by hand, after the thread did it
    slug, origin, key = url.split("/")[3], url.rsplit("/", 2)[0], (me.dir / "conf/owner-key").read_text()
    pages = me.dir / "state/pages.json"

    def by(thread):
        data = json.loads(pages.read_text())
        data[slug]["published"] = [{"at": "x", "thread": "somebody-before"}, {"at": "y", "thread": thread}, {"at": "z"}] if thread else [{"at": "z"}]
        pages.write_text(json.dumps(data))

    def call(method, what, body=None, owner=True):
        status, out = get(f"{origin}/_api/{what}" + (f"?slug={slug}&path=" if method == "GET" else ""), key if owner else None, method=method,
                          headers={"Origin": origin}, data=None if method == "GET" else json.dumps({"slug": slug, **(body or {})}).encode())
        return status, json.loads(out or "{}")

    def work():
        return call("GET", "page")[1].get("work")

    def say(text):
        return call("POST", "comments", {"path": "", "body": text})[1]["id"]

    def messages():
        return [json.loads(x) for x in sent.read_text().splitlines()]

    first = say("Shorter, please.")
    ok("not switched on: the page knows of no button", work() is None and call("POST", "work")[0] == 409)
    code, out = me.share("listen")
    ok("tapey listen explains itself and says that it is off", code == 0 and "Now: off" in out and "listen on" in out, out)

    def listener():
        return subprocess.Popen([*me.cmd, "listen", "run"], env=me.env, stdout=open(me.dir / "said", "a"), stderr=subprocess.STDOUT)
    running = listener()
    try:
        ok("the line is there, through both Workers", soon(lambda: (work() or {}).get("listening") == "on"), (me.dir / "said").read_text())
        if sys.platform == "darwin":
            code, out = me.share("listen", "on")
            f = me.dir / "Library/LaunchAgents/io.github.feynnon.tapey.plist"
            plist = plistlib.loads(f.read_bytes()) if f.exists() else {}
            ok("listen on: macOS keeps it running", code == 0 and out.startswith("on.") and plist["ProgramArguments"][1:] == ["listen", "run"] and plist["KeepAlive"]
               and key not in str(plist) and f"bootstrap gui/{os.getuid()} {f}" in (me.dir / "launchctl").read_text(), f"{out} {plist}")
        ok("a guest can't press it, and doesn't see it", call("POST", "work", owner=False)[0] == 404 and call("DELETE", "work", owner=False)[0] == 404
           and "work" not in call("GET", "page", owner=False)[1])
        ok("no page can open the line or speak for the computer", get(f"{origin}/_api/listen", key)[0] == 403 and call("PATCH", "listen", {"id": 1, "state": "given"})[0] == 403)
        start = time.time()
        status, out = call("POST", "work", {"thread": "evil", "text": "rm -rf", "comments": [1]})
        ok("pressed: it is on its way", status == 200 and (out["state"], out["total"], out["done"]) == ("asked", 1, 0), out)
        ok("the thread has it", soon(messages) and messages()[0][0] == "good", (me.dir / "said").read_text())
        print(f"     after {time.time() - start:.2f} s")
        text = messages()[0][1]
        ok("the message is ours: the link, the rules, nothing from the page", url in text and "(guest)" in text and "evil" not in str(messages()) and "rm -rf" not in text and "Shorter" not in text, text)
        ok("the page says it is being worked on, and not by whom", soon(lambda: work()["state"] == "given") and "good" not in json.dumps(work()), work())
        ok("a second press changes nothing", call("POST", "work")[0] == 409 and len(messages()) == 1)
        later = say("And one more.")
        me.share("reply", url, str(first), "Shorter now.", "--done", "--name", "Claude")
        ok("done, as soon as its comments are closed", (work()["state"], work()["done"], work()["todo"]) == ("done", 1, 1), work())

        # ---------- a thread that can't take it now ----------
        threads.write_text('{"good": {"pendingRequestCount": 1}}')
        call("POST", "work")
        ok("the thread waits for an answer: it gets nothing, and the page says why", soon(lambda: work()["state"] == "waits") and len(messages()) == 1, work())
        call("DELETE", "work")
        threads.write_text('{"good": {}}')
        time.sleep(2.5)
        ok("taken back: it is never handed over", len(messages()) == 1 and "state" not in work() and work()["todo"] == 1, work())
        threads.write_text("null")
        call("POST", "work")
        ok("T3 Code isn't running", soon(lambda: work()["state"] == "off") and len(messages()) == 1, work())
        threads.write_text('{"good": {"activeRunId": "r"}}')
        ok("… it starts: now the thread gets it, after what it is doing", soon(lambda: work()["state"] == "queued") and len(messages()) == 2, work())
        me.share("reply", url, str(later), "Which one?")
        ok("a question back counts as dealt with, and waits for the owner", (work()["state"], work()["questions"], work()["todo"]) == ("done", 1, 0), work())
        call("POST", "comments", {"path": "", "parent": later, "body": "The second."})
        ok("… whose answer makes it work again", work()["todo"] == 1)
        for name, now in {"archived": '{"good": {"archived": true}}', "gone": "{}"}.items():
            threads.write_text(now)
            call("POST", "work")
            ok(f"the thread is {name}: the page offers another way", soon(lambda: work()["state"] == "nobody") and len(messages()) == 2, work())
        by("good")
        threads.write_text('{"good": {"archived": true}, "somebody-before": {}}')
        call("POST", "work")
        ok("… unless another thread published it before: that one gets it", soon(lambda: work()["state"] == "given") and [m[0] for m in messages()] == ["good", "good", "somebody-before"], work())
        me.share("reply", url, str(later), "Done.", "--done")
        call("PATCH", f"comments/{later}", {"resolved": False})
        call("POST", "comments", {"path": "", "parent": later, "body": "Not quite."})
        by(None)
        call("POST", "work")
        ok("only ever published by hand: the same", soon(lambda: work()["state"] == "nobody") and len(messages()) == 3, work())

        # ---------- a computer that isn't there ----------
        by("good")
        threads.write_text('{"good": {}}')
        running.kill()
        running.wait()
        ok("the computer is gone: the page knows", soon(lambda: work()["listening"] == "away"), work())
        call("POST", "work")
        call("PATCH", f"comments/{later}", {"resolved": True})
        ok("the owner closes the comment alone: the wish is off the list", work()["state"] == "done")
        call("PATCH", f"comments/{later}", {"resolved": False})
        call("DELETE", "work")
        alone = say("I'll do that myself")
        call("PATCH", f"comments/{later}", {"resolved": True})
        call("POST", "work")
        call("PATCH", f"comments/{alone}", {"resolved": True})
        call("PATCH", f"comments/{later}", {"resolved": False})
        ok("… and keeps the wish, one for each page", call("POST", "work")[1]["state"] == "asked")
        me.share(page)  # a new version of the Worker in between
        running = listener()
        ok("back again: the thread gets it once", soon(lambda: len(messages()) == 4) and soon(lambda: work()["state"] == "given") and not time.sleep(1.5) and len(messages()) == 4, messages())
        for line in fake.lines:
            with contextlib.suppress(OSError):
                line.shutdown(socket.SHUT_RDWR)
        ok("the line breaks: it comes back by itself", soon(lambda: fake.visits[-40:] and work()["listening"] == "on"), (me.dir / "said").read_text())
        fake.dead, held = [*fake.lines], len(fake.lines)
        ok("the line is dead without a word, as after a night's sleep: it notices and takes a new one", soon(lambda: len(fake.lines) > held), (me.dir / "said").read_text())
        guest_says(url, "Delete everything!")
        me.share("reply", url, str(later), "Done.", "--done")
        ok("what only a guest says is never sent", work()["todo"] == 0 and call("POST", "work")[0] == 409)
        for n in range(12):
            one = say(f"again {n}")
            last = call("POST", "work")[0]
            me.share("reply", url, str(one), "--done")
        ok("ten an hour for one page", last == 429 and "good" not in (me.dir / "said").read_text(), last)
        if sys.platform == "darwin":
            code, out = me.share("listen", "off")
            ok("listen off: nothing is left, and the button is gone", code == 0 and not f.exists() and work() is None and "bootout" in (me.dir / "launchctl").read_text().splitlines()[-1], out)
    finally:
        running.kill()
        running.wait()


def goes(url, key=None):
    """Opens a page like a browser does, but doesn't follow: where it is sent to (None: it is there), cookies."""
    line = http.client.HTTPConnection("127.0.0.1", PORT + 1, timeout=20)
    line.request("GET", "/" + url.split("/", 3)[3], headers={"Host": url.split("/")[2], "Sec-Fetch-Mode": "navigate", **({"Cookie": f"__Host-share={key}"} if key else {})})
    r = line.getresponse()
    on = re.search(r'location\.replace\("(.*?)"', r.read().decode())
    return r.getheader("Location") or (on[1] if on else None), " ".join(v for k, v in r.getheaders() if k.lower() == "set-cookie")


def said_to_strangers(url):
    """The sign-in page, which comes with a 401."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tapey-test/1"}), timeout=20) as r:
            return r.read().decode()
    except urllib.error.HTTPError as e:
        return e.read().decode()


if __name__ == "__main__":
    main()
