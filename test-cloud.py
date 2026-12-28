#!/usr/bin/env python3
"""The whole way from `share setup` to the page and back, without a Cloudflare account.

A small stand-in for Cloudflare's API takes the uploads, checks them against the documented
rules and runs the uploaded Worker in workerd, the program Cloudflare runs it in.
SHARE_TEST_PORT + 10 and + 11 are used.
"""
import base64, contextlib, email, http.server, json, os, pty, re, select, shutil, signal, subprocess, sys, tempfile, threading, time
import urllib.error, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("SHARE_TEST_PORT", 8797)) + 10
WRANGLER = HERE / "node_modules/.bin/wrangler"
# Runs ./share, or the one given in SHARE_BIN, without waiting long between tries.
RUN = """import importlib.machinery as m, importlib.util as u, sys, time
sys.dont_write_bytecode = True; nap = time.sleep; time.sleep = lambda s: nap(min(s, .3)); p = sys.argv[1]
l = m.SourceFileLoader("share", p); x = u.module_from_spec(u.spec_from_loader("share", l)); l.exec_module(x)
sys.argv = ["share", *sys.argv[2:]]; x.main()"""
bad = 0


def ok(name, good, note=""):
    global bad
    bad += not good
    print(f"ok   {name}" if good else f"FAIL {name}: {note}", flush=True)


class Fake:
    """One Cloudflare account."""

    def __init__(self, folder):
        self.folder, self.worker, self.blobs, self.sub = Path(folder), None, {}, None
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

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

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
            return 200, [{"id": w["name"], "tags": w["tags"], **({"migration_tag": w["tag"]} if w["tag"] else {})}] if w else []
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
            w["meta"].update(json.loads(body))
            return 200, {}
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
        for n, (_, content) in w["modules"].items():
            (live / n).write_bytes(content)
        for p, (content, _) in w["files"].items():
            (live / "files" / p[1:]).parent.mkdir(parents=True, exist_ok=True)
            (live / "files" / p[1:]).write_bytes(content)
        bound = w["meta"]["bindings"]
        (live / "wrangler.json").write_text(json.dumps({
            "name": w["name"], "main": w["meta"]["main_module"], "no_bundle": True, "compatibility_date": w["meta"]["compatibility_date"],
            "rules": [{"type": "Text", "globs": ["**/*.txt"]}, {"type": "ESModule", "globs": ["**/*.js"]}],
            "assets": {"directory": "files", "binding": next(b["name"] for b in bound if b["type"] == "assets"), **w["meta"]["assets"]["config"]},
            "durable_objects": {"bindings": [{"name": b["name"], "class_name": b["class_name"]} for b in bound if b["type"] == "durable_object_namespace"]},
            "migrations": [{"tag": "v1", "new_sqlite_classes": ["Store"]}],
            "vars": {b["name"]: b["text"] for b in bound if b["type"] == "plain_text"}}))
        self.process = subprocess.Popen(
            [str(WRANGLER), "dev", "--local", "--port", str(PORT + 1), "--config", str(live / "wrangler.json"), "--persist-to", str(self.folder / "state")],
            stdout=open(self.folder / "log", "a"), stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True,
            env={**os.environ, "WRANGLER_SEND_METRICS": "false", "CI": "1"})
        for _ in range(120):
            with contextlib.suppress(OSError):
                urllib.request.urlopen(f"http://localhost:{PORT + 1}/robots.txt", timeout=2)
                return
            time.sleep(.25)
        raise AssertionError("workerd did not start: " + (self.folder / "log").read_text()[-1500:])

    def stop(self):
        if self.process:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(self.process.pid, signal.SIGTERM)
            self.process.wait()
            for _ in range(40):  # until the port is free again
                try:
                    urllib.request.urlopen(f"http://localhost:{PORT + 1}/robots.txt", timeout=1)
                except OSError:
                    break
                time.sleep(.1)
            self.process = None


class Home:
    """A computer with its own settings, pages and agents."""

    def __init__(self, folder):
        self.dir = Path(folder)
        (self.dir / ".claude").mkdir(parents=True)
        self.env = {**os.environ, "HOME": str(self.dir), "SHARE_STATE": str(self.dir / "state"), "SHARE_CONF": str(self.dir / "conf"),
                    "CLOUDFLARE_API_BASE_URL": f"http://localhost:{PORT}/client/v4", "BROWSER": "true"}
        self.env.pop("CLOUDFLARE_API_TOKEN", None)
        self.cmd = [sys.executable, "-c", RUN, os.environ.get("SHARE_BIN") or str(HERE / "share")]

    def share(self, *args):
        r = subprocess.run([*self.cmd, *map(str, args)], env=self.env, cwd=self.dir, capture_output=True, text=True, stdin=subprocess.DEVNULL)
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


def get(url, key=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Cookie": f"__Host-share={key}"} if key else {}), timeout=20) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, ""


def main():
    tmp = Path(tempfile.mkdtemp())
    fake = Fake(tmp)
    try:
        scenario(tmp, fake)
    finally:
        fake.stop()
        fake.server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print("ALL OK" if not bad else f"{bad} FAILED")
    sys.exit(bool(bad))


def scenario(tmp, fake):
    me = Home(tmp / "me")
    page = me.dir / "report.html"
    page.write_text("<title>Report</title><h2>One</h2><p>first</p>")

    # ---------- the first five minutes ----------
    code, out = me.share(page)
    ok("before setup: says what to do", code and "share setup" in out and "Traceback" not in out, out)
    code, out = me.share("setup")
    ok("setup without a terminal: says how", code and "--token-file" in out and "sign-up" in out, out)
    (me.dir / "wrong").write_text("nonsense")
    code, out = me.share("setup", "--token-file", me.dir / "wrong")
    ok("wrong token: one plain sentence", code and "doesn't work" in out and "{" not in out.split("share: ")[-1], out)
    code, left = me.typed(["setup"], [("Press Enter", ""), ("Paste the token and", "nonsense"), ("once more", "good-token"), ("Your name", "Eva"),
                                      ("Name \\[", "taken"), ("doesn't work, maybe(?s:.*)Name \\[", "Eva's Pages!"), ("Add them", "")])
    ok("setup at a terminal, with a wrong token and a taken name", code == 0 and not left and fake.sub == "eva-s-pages", f"{code} {left} {fake.sub} {me.heard}")
    ok("setup asked before it told the agent", "`share " in (me.dir / ".claude/CLAUDE.md").read_text() and str(me.dir / ".claude/CLAUDE.md") in me.heard, me.heard)
    ok("setup never shows the token", "good-token" not in me.heard, me.heard)
    ok("only you can read the token", (me.dir / "conf/cloudflare-token").stat().st_mode & 0o77 == 0)
    ok("setup turned the address on, previews stay off", fake.worker["address"] == {"enabled": True, "previews_enabled": False}, fake.worker["address"])
    key = (me.dir / "conf/owner-key").read_text()

    # ---------- a page's life ----------
    code, out = me.share(page)
    url = out.split()[0] if out else ""
    ok("first page", code == 0 and url.startswith("http") and "private" in out, out)
    ok("strangers don't get it, the owner does", get(url)[0] == 401 and "first" in get(url, key)[1])
    code, out = me.share("access", url, "feedback")
    ok("shared for comments", code == 0 and get(url)[0] == 200, out)
    r = urllib.request.Request(url.split("/report")[0] + "/_api/comments", method="POST", headers={"Origin": f"http://localhost:{PORT + 1}"},
                               data=json.dumps({"slug": url.split("/")[3], "path": "", "body": "too short", "name": "Guest"}).encode())
    urllib.request.urlopen(r)
    page.write_text(page.read_text().replace("first", "second"))
    code, out = me.share(page)
    ok("new version, same link", code == 0 and out.split()[0] == url and "second" in get(url)[1] and "1 open comment" in out, out)
    ok("access and comment survive it", "too short" in me.share("comments", url)[1] and "feedback" in me.share("ls")[1])
    ok("comment answered", me.share("reply", url, "1", "Longer now.", "--done")[0] == 0 and "0 open" in me.share("comments", url)[1])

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

    code, out = me.share("rm", url)
    ok("offline", code == 0 and get(url, key)[0] == 404, out)


def more(tmp, fake, me, page, url, key):
    pass


if __name__ == "__main__":
    main()
