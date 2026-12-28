#!/usr/bin/env python3
"""The one test that needs a real Cloudflare account: python3 test-real.py --token-file <file> [--account <id>]

It creates a Worker named share-test, publishes, comments, publishes again, and deletes
that Worker. Then once more, starting from a Worker made by Wrangler. It stops if share-test
exists already, uses folders of its own, and touches nothing else on the account.
"""
import argparse, importlib.util, json, os, re, shutil, sys, tempfile, threading, time, urllib.error, urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
sys.stdout.reconfigure(line_buffering=True)
spec = importlib.util.spec_from_file_location("cloud", Path(__file__).with_name("test-cloud.py"))
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)
ok, get = cloud.ok, cloud.get

WORKER = "share-test"
API = os.environ.get("CLOUDFLARE_API_BASE_URL", "https://api.cloudflare.com/client/v4")  # test-cloud.py brings its own
if WORKER == "share" or not WORKER.endswith("-test"):
    sys.exit("this test only runs on a Worker of its own")


def call(path, token, method="GET"):
    req = urllib.request.Request(API + path, method=method, headers={"Authorization": f"Bearer {token}", "User-Agent": "share-html-test/1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["result"]


def wait_for(test, seconds=90):
    """Cloudflare's servers don't all switch at the same moment."""
    end = time.time() + seconds
    while not (good := test()) and time.time() < end:
        time.sleep(2)
    return good


class Stop(Exception):
    """What comes after a failure says nothing."""


class Watch(threading.Thread):
    """Asks the address once a second, each time on a new connection, and notes who answers and when."""

    def __init__(self, url, switched_on):
        super().__init__(daemon=True)
        self.url, self.switched_on, self.seen, self.start_at, self.done = url, switched_on, [], time.time(), False

    def run(self):
        while not self.done:  # not a moment too early: an answer "unknown" could be remembered
            try:
                if self.switched_on():
                    break
            except OSError:
                pass
            time.sleep(.5)
        self.start_at = time.time()
        while not self.done:
            asked = time.time() - self.start_at
            try:
                try:
                    r = urllib.request.urlopen(urllib.request.Request(self.url, headers={"User-Agent": "share-html-test/1"}), timeout=10)
                except urllib.error.HTTPError as e:
                    r = e
                code = re.search(rb"error code: (\d+)", r.read())
                ours = "noindex" in r.headers.get("X-Robots-Tag", "")
                place = (r.headers.get("CF-RAY") or "").rpartition("-")[2]
                said = f"{r.status} {'Worker' if ours else code[1].decode() if code else 'somebody else'} {place}".strip()
            except OSError as e:
                ours, said = False, f"no answer: {getattr(e, 'reason', e)}"
            self.seen.append((asked, said, ours))
            time.sleep(1 if API.startswith("https") else .1)

    def report(self, seconds):
        while time.time() - self.start_at < seconds:
            time.sleep(1)
        self.done = True
        self.join()
        print(f"\nHow the new address answered ({len(self.seen)} times, seconds since its address was switched on):")
        last = None
        for at, said, _ in self.seen:
            if said != last:
                print(f"  {at:6.1f}  {said}")
            last = said
        first = next((at for at, _, ours in self.seen if ours), None)
        wrong = [at for at, _, ours in self.seen if not ours]
        print(f"  first answer from the Worker: {first and round(first, 1)}, last one from somebody else: {wrong and round(wrong[-1], 1)}\n")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--token-file", required=True)
    p.add_argument("--account", help="if the token reaches several")
    a = p.parse_args()
    file = Path(a.token_file).expanduser().resolve()
    token = file.read_text().strip()
    accounts = [x["id"] for x in call("/accounts", token) if a.account in (None, x["id"])]
    if len(accounts) != 1:
        sys.exit("the token reaches several accounts or none; use --account <id>")
    scripts = f"/accounts/{accounts[0]}/workers/scripts"

    def names():
        return {w["id"] for w in call(scripts, token)}
    before = names()
    if WORKER in before:
        sys.exit(f"there is a Worker named {WORKER} already. Look at it, and delete it yourself if it is a leftover")

    tmp, made = Path(tempfile.mkdtemp()), False
    try:
        for start in ("new", "wrangler"):
            made, watch = True, None
            if start == "new":
                sub = call(f"/accounts/{accounts[0]}/workers/subdomain", token)["subdomain"]
                watch = Watch(f"https://{WORKER}.{sub}.workers.dev/" if API.startswith("https") else f"http://localhost:{sub}/",
                              lambda: call(f"{scripts}/{WORKER}/subdomain", token)["enabled"])
                watch.start()
            try:
                life(cloud.Home(tmp / start, API), start, file, accounts[0], scripts, token)
            except Stop:
                print(f"{start}: stopped here")
            if watch:
                watch.report(150 if API.startswith("https") else 1)
            if WORKER in names():
                call(f"{scripts}/{WORKER}?force=true", token, "DELETE")
            made = False
            ok(f"{start}: {WORKER} is gone, the other Workers are there", wait_for(lambda: names() == before), names())
    finally:
        if made and WORKER in names():
            call(f"{scripts}/{WORKER}?force=true", token, "DELETE")
            print(f"cleaned up: {WORKER}")
        shutil.rmtree(tmp, ignore_errors=True)
    print("ALL OK" if not cloud.bad else f"{cloud.bad} FAILED")
    sys.exit(bool(cloud.bad))


def life(me, start, token_file, account, scripts, token):
    began = time.time()

    def check(name, good, note=""):
        ok(f"{start}: {name} ({time.time() - began:.0f} s)", good, note)
        if not good:
            raise Stop

    page = me.dir / "report.html"
    page.write_text('<title>Try</title><h2>One</h2><p>first</p><img src="a.svg"><a href="notes.txt">notes</a>')
    (me.dir / "a.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    (me.dir / "notes.txt").write_text("Größe")
    print(f"\n{start}: setting up …")
    code, out = me.share("setup", "--token-file", token_file, "--account", account, "--worker", WORKER, "--name", "Test")
    check("setup", code == 0, out)
    key = (me.dir / "conf/owner-key").read_text()
    code, out = me.share(page)
    check("first page", code == 0, out)
    url = out.split()[0]
    if start == "wrangler":  # throw it away and let Wrangler make the Worker, as share-html 1.0 did
        call(f"{scripts}/{WORKER}?force=true", token, "DELETE")
        for _ in range(2):
            code, out = me.with_wrangler(WORKER, token)
            check("Worker made by Wrangler", code == 0, out[-800:])
        check("it answers", wait_for(lambda: "first" in get(url, key)[1]))
    check("strangers stay out", wait_for(lambda: get(url)[0] == 401), get(url))
    code, out = me.share("access", url, "feedback")
    check("access", code == 0 and wait_for(lambda: get(url)[0] == 200), out)
    check("comment", wait_for(lambda: cloud.guest_says(url, "please keep me") == 200))
    for text in ("second", "third"):
        page.write_text(page.read_text().replace("first" if text == "second" else "second", text))
        code, out = me.share(page)
        check(f"{text} version", code == 0 and out.split()[0] == url and wait_for(lambda: text in get(url)[1]), out)
        code, out = me.share("comments", url)
        check("the comment is still there", code == 0 and "please keep me" in out, out)
    check("files next to the page", wait_for(lambda: get(url + "notes.txt")[1] == "Größe" and "<svg" in get(url + "a.svg")[1]))
    w = next(w for w in call(scripts, token) if w["id"] == WORKER)
    check("store v1, created once", w.get("migration_tag") == "v1", w.get("migration_tag"))
    address = call(f"{scripts}/{WORKER}/subdomain", token)
    check("address on, previews off", address["enabled"] and not address["previews_enabled"], address)
    settings = call(f"{scripts}/{WORKER}/script-settings", token)
    check("visits are not logged", not (settings.get("observability") or {}).get("enabled"), settings)
    code, out = me.share("rm", url)
    check("page offline", code == 0, out)


if __name__ == "__main__":
    main()
