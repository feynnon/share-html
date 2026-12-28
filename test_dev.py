"""For the tests: the `share` script as a module, and its Worker the way `wrangler dev` runs it here."""
import importlib.machinery, importlib.util, json, sys
from pathlib import Path


def load():
    sys.dont_write_bytecode = True
    loader = importlib.machinery.SourceFileLoader("share", str(Path(__file__).with_name("share")))
    share = importlib.util.module_from_spec(importlib.util.spec_from_loader("share", loader))
    loader.exec_module(share)
    return share


def write(folder, name, modules, settings, files):
    """Modules and settings exactly as Cloudflare gets them, nothing bundled."""
    for path, content in modules.items():
        (folder / path).write_bytes(content)
    bound = settings["bindings"]
    (folder / "wrangler.json").write_text(json.dumps({
        "name": name, "main": settings["main_module"], "no_bundle": True, "compatibility_date": settings["compatibility_date"],
        "rules": [{"type": "Text", "globs": ["**/*.txt"]}, {"type": "ESModule", "globs": ["**/*.js"]}],
        "assets": {"directory": files, "binding": next(b["name"] for b in bound if b["type"] == "assets"), **settings["assets"]["config"]},
        "durable_objects": {"bindings": [{"name": b["name"], "class_name": b["class_name"]} for b in bound if b["type"] == "durable_object_namespace"]},
        "migrations": [{"tag": "v1", "new_sqlite_classes": ["Store"]}],
        "vars": {b["name"]: b["text"] for b in bound if b["type"] == "plain_text"}}))


def build(share, pages):
    modules, settings = share.build(pages)
    write(share.BUILD, "share", {name: content for name, _, content in modules}, settings, "site")
