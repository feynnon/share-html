#!/bin/bash
# Runs the worker locally and checks who gets what. No Cloudflare account needed.
set -u; cd "$(dirname "$0")"; T=$(mktemp -d); PORT=${SHARE_TEST_PORT:-8797}; fail=0
export SHARE_STATE=$T/state SHARE_CONF=$T/conf
python3 - "$T" <<'P'
import pathlib,sys,test_dev
m=test_dev.load()
T=pathlib.Path(sys.argv[1])
for s in("priv-a","link-b","ghost-c","feed-d"):
    d=m.SITE/s;d.mkdir(parents=True);(d/"index.html").write_text(f"<title>{s}</title>geheim-{s}<h2>Teil eins</h2>");(d/"x.svg").write_text("<svg/>")
m.CONFIG["name"]="Alex";m.CONFIG["lang"]="de"
test_dev.build(m,{"priv-a":{"updated":"1"},"link-b":{"updated":"1"},"feed-d":{"updated":"1"}})
# every heading gets a link, and keeps it in the next version
def ids(old,new):
    a,b=T/"old.html",T/"new.html";a.write_bytes(old.encode());b.write_bytes(new.encode());a.write_bytes(m.with_anchors(a,T/"none"));out=m.with_anchors(b,a).decode()
    import re;assert re.sub(r'(<h[1-6]) id="[^"]*"(?= data-n|>)',r"\1",out)==new or " id=" in new,out
    return [h["anchor"] for h in m.sections(out)]
A="<h1>Größe &amp; Maß</h1><h2>Plan A</h2><h3>Fazit</h3>"
assert ids(A,A)==["groesse-mass","plan-a","fazit"],ids(A,A)
assert ids(A,"<h2>Neu</h2><h3>Fazit</h3>"+A)==["neu","neu-fazit","groesse-mass","plan-a","fazit"]
assert ids(A,A.replace("Plan A","Plan B"))==["groesse-mass","plan-b","fazit"]
assert ids("","<h2>Fazit</h2>\r\n<h2>Fazit</h2><h2>概要</h2><h2>🔥</h2><h2> </h2>")==["fazit","fazit-2","概要","section"]
assert ids("",'<section id="p"><div><h2>Preise</h2><h2>Mehr</h2></div></section><div id="app"><H2 class=x>App<br>Teil</H2></div><h2 id="own">X</h2>')==["p","mehr","app-teil","own"]
P='<script>s="<h2>no</h2>"</script><!-- <h2>no</h2> --><style>a{}</style><template><h2>no</h2></template><p id="ja">x<h2 data-n>Ja</h2>'
assert ids("",P)==["ja-2"]
(T/"l1.html").write_bytes("<h2>Käse</h2>".encode("latin-1"));assert m.with_anchors(T/"l1.html",T/"none").endswith(">Käse</h2>".encode("latin-1"))
# collecting and refusing
w=T/"w";w.mkdir();(w/"b.png").write_bytes(b"1");(w/"c.png").write_bytes(b"1");(T/"outside.png").write_bytes(b"1")
(w/"p.html").write_text('<title>Größe & Maß</title><img src="b.png"><img src=c.png><img src="../outside.png"><script>a.href=url</script><a href="https://x.de">x</a><img src="data:x">')
files,_=m.collect(w/"p.html");assert sorted(map(str,files))==["b.png","c.png","index.html"],files
s=m.new_slug(m.title_of(files,w/"p.html"));assert s.startswith("groesse-mass-") and len(s)==29,s
(w/"k.html").write_text("sk-"+"ant-"+"a"*40)
try:m.check(m.collect(w/"k.html")[0]);raise AssertionError("secret passed")
except SystemExit:pass
P
[ $? = 0 ] && echo "ok   section links, collect, slug, secret check" || fail=1
# A text that refers to the table it is part of breaks the whole interface.
if sed -n '/const TEXT = /,/}\[lang\]/p' ui.js | tail -n +2 | grep -q 'TEXT\.' || ! node --check ui.js; then echo "FAIL ui.js texts"; fail=1; else echo "ok   ui.js texts"; fi
# Colours by day and by night: text 4.5 to 1, edges with a meaning 3 to 1 (docs/design.md).
python3 - <<'P' && echo "ok   ui.js colours" || fail=1
import pathlib,re
day,night=(dict(re.findall(r"--(\w+):(#[0-9a-f]{6})\b",x)) for x in re.findall(r":host\{(--bg[^}]*)\}",pathlib.Path("ui.js").read_text()))
def lum(h):return sum(f*(c/12.92 if c<=.04045 else((c+.055)/1.055)**2.4) for f,c in zip((.2126,.7152,.0722),(int(h[i:i+2],16)/255 for i in(1,3,5))))
def ratio(a,b):a,b=sorted((lum(a),lum(b)));return(b+.05)/(a+.05)
PAIRS=[("fg","bg",4.5),("fg","soft",4.5),("mut","bg",4.5),("mut","soft",4.5),("bad","bg",4.5),("onacc","acc",4.5),("ink","pin",4.5),("ontape","tape",4.5),("edge","bg",3),("focus","bg",3)]
low=[f"{n}: {a} on {b} {ratio(c[a],c[b]):.2f}" for n,c in(("day",day),("night",{**day,**night})) for a,b,need in PAIRS if ratio(c[a],c[b])<need]
assert not low,low
P
# Styles: what comes out is always readable, and what isn't is refused with something better.
python3 - <<'P' && echo "ok   styles" || fail=1
import itertools,json,pathlib,re,test_dev
m=test_dev.load()
PAIRS=[("fg","bg",4.5),("fg","soft",4.5),("mut","bg",4.5),("mut","soft",4.5),("bad","bg",4.5),("onacc","acc",4.5),("ink","pin",4.5),("ontape","tape",4.5),("edge","bg",3),("focus","bg",3),("acc","bg",3)]
def low(c):return [f"{a} on {b} {m.contrast(c[a],c[b]):.2f}" for a,b,need in PAIRS if m.contrast(c[a],c[b])<need]
for name,s in m.STYLES.items():
    out,wrong=m.look(s);assert not wrong,(name,wrong)
    assert not low(out["day"])+low(out["night"]),(name,low(out["day"]),low(out["night"]))
# Tapey's look is written down twice: in ui.js and as the style to start from
day,night=(dict(re.findall(r"--(\w+):(#[0-9a-f]{6})\b",x)) for x in re.findall(r":host\{(--bg[^}]*)\}",pathlib.Path("ui.js").read_text()))
out=m.look(m.TAPEY)[0];assert out["day"]==day and out["night"]=={**day,**night},(out,day,night)
assert m.look({})[0]==out
# any five colours: refused, or readable by day and by night; following the advice leads to a style that works
C=["#000000","#ffffff","#777777","#ffe08a","#0b2a6b","#d00000","#7cffb2","#fbf6ea"];used=0
for p,i,a,k in itertools.product(C,repeat=4):
    s={"paper":p,"ink":i,"accent":a,"mark":k,"pin":a}
    for _ in range(6):
        out,wrong=m.look(s)
        if out:break
        for w in wrong:
            hit=re.match(r"(dark\.)?(\w+) .*works is (#\w+)",w);assert hit,(s,w);assert not hit[1],(s,w)
            s={**s,"paper" if "Change the paper" in w else hit[2]:hit[3]}
    assert out,(s,wrong);used+=1
    assert not low(out["day"])+low(out["night"]),(s,low(out["day"]),low(out["night"]))
bad=m.look({"paper":"red","acent":"#fff","shape":"star","corners":True,"font":"Comic Sans","dark":{"mark":"url(x)","shape":"round"}})[1]
assert len(bad)==7,bad
assert m.look([])[1] and m.look({"dark":None})[1]
P
KEY=$(cat "$SHARE_CONF/owner-key")
node_modules/.bin/wrangler dev --local --port $PORT --config "$SHARE_STATE/build/wrangler.json" >"$T/log" 2>&1 & PID=$!
for i in $(seq 40); do curl -s -o /dev/null localhost:$PORT/robots.txt && break; sleep .5; done
B=http://localhost:$PORT; C="Cookie: __Host-share=$KEY"
t(){ local want=$1 name=$2; shift 2; got=$(curl -s --path-as-is -o "$T/body" -w '%{http_code}' "$@"); if [ "$got" = "$want" ] && { [ "$want" = 200 ] || ! grep -q geheim "$T/body"; }; then echo "ok   $name ($got)"; else echo "FAIL $name: got $got want $want"; fail=1; fi; }
A="Authorization: Bearer $KEY"; O="Origin: $B"
api(){ curl -s -X "$1" "$B/_api/$2" "${@:3}"; }
api PUT access -H "$A" -d '{"slug":"link-b","access":"link"}' >/dev/null
api PUT access -H "$A" -d '{"slug":"feed-d","access":"feedback"}' >/dev/null
t 401 "private, stranger" $B/priv-a/
t 401 "private file, stranger" $B/priv-a/x.svg
t 401 "private, wrong key" -H "Cookie: __Host-share=nope" $B/priv-a/
t 200 "private, owner" -H "$C" $B/priv-a/
t 200 "link page, stranger" $B/link-b/
t 401 "unknown page, stranger" $B/nope/
t 404 "unknown page, owner" -H "$C" $B/nope/
t 404 "file without entry, owner" -H "$C" $B/ghost-c/
t 401 "file without entry, stranger" $B/ghost-c/
t 401 "root, stranger" $B/
for p in 'link-b/..%2fpriv-a/' 'link-b/%2e%2e/priv-a/' 'link-b/../priv-a/' '/priv-a/' 'link-b//../priv-a/' '%70riv-a/' 'link-b/..%5cpriv-a/' 'link-b/%252e%252e/priv-a/' 'constructor/' '__proto__/'; do
 got=$(curl -s --path-as-is -L -w '%{http_code}' "$B/$p"); if grep -q geheim-priv <<<"$got"; then echo "FAIL traversal $p"; fail=1; else echo "ok   traversal $p (${got: -3})"; fi; done
has(){ if grep -q "$2" <<<"$3"; then echo "ok   $1"; else echo "FAIL $1: $3"; fail=1; fi; }
hasnt(){ if grep -q "$2" <<<"$3"; then echo "FAIL $1: $3"; fail=1; else echo "ok   $1"; fi; }
hasnt "reader gets no script" "<script" "$(curl -s $B/link-b/)"
has "reader gets section links" '<h2 id="teil-eins">Teil eins' "$(curl -s $B/link-b/)"
M=$(sed 's/<svg [^>]*>//' docs/brand/tapey-small.svg)
grep -qF "$M" worker.js && curl -s $B/priv-a/ | grep -qF "$M" && echo "ok   sign-in page has the mark" || { echo "FAIL sign-in page has the mark"; fail=1; }
hasnt "no mark on somebody's page" "$M" "$(curl -s -H "$C" $B/priv-a/; curl -s $B/_ui.js)"
has "feedback guest gets the buttons" _ui.js "$(curl -s $B/feed-d/)"
has "owner gets the buttons" _ui.js "$(curl -s -H "$C" $B/priv-a/)"
hasnt "raw has no buttons" _ui.js "$(curl -s -H "$C" -H 'X-Share-Raw: 1' $B/priv-a/)"
N='{"slug":"SLUG","path":"","body":"hallo","name":"Eva","anchor":{"quote":"geheim","evil":"x"}}'
t 403 "comment on a private page, stranger" -X POST -H "$O" -d "${N/SLUG/priv-a}" $B/_api/comments
t 403 "comment on a read-only page, stranger" -X POST -H "$O" -d "${N/SLUG/link-b}" $B/_api/comments
t 403 "comments of a read-only page, stranger" "$B/_api/page?slug=link-b"
t 403 "comments of a private page, stranger" "$B/_api/page?slug=priv-a"
t 403 "comment from another site" -X POST -H "Origin: https://evil.example" -d "${N/SLUG/feed-d}" $B/_api/comments
t 403 "owner cookie from another site" -X PUT -H "$C" -H "Origin: https://evil.example" -d '{"slug":"priv-a","access":"link"}' $B/_api/access
t 200 "comment on a feedback page, guest" -X POST -H "$O" -d "${N/SLUG/feed-d}" $B/_api/comments
t 400 "guest without a name" -X POST -H "$O" -d '{"slug":"feed-d","body":"x"}' $B/_api/comments
t 400 "broken JSON" -X POST -H "$O" -d '{' $B/_api/comments
t 400 "JSON null" -X POST -H "$O" -H "$C" -d '{"slug":"feed-d","body":null}' $B/_api/comments
t 403 "guest cannot change access" -X PUT -H "$O" -d '{"slug":"priv-a","access":"link"}' $B/_api/access
t 404 "guest cannot change access of a feedback page" -X PUT -H "$O" -d '{"slug":"feed-d","access":"link"}' $B/_api/access
t 403 "guest cannot resolve" -X PATCH -H "$O" -d '{"resolved":true}' $B/_api/comments/1
t 403 "guest cannot delete" -X DELETE -H "$O" $B/_api/comments/1
t 403 "page list, stranger" $B/_api/overview
t 403 "page list, browser of the owner" -H "$C" $B/_api/overview
L=$(curl -s "$B/_api/page?slug=feed-d"); has "guest reads comments as guest" '"role":"guest","author":"Eva"' "$L"; hasnt "unknown anchor fields dropped" evil "$L"
has "owner writes as the owner whatever the name" '"role":"owner","author":"Alex"' "$(api POST comments -H "$C" -H "$O" -d "${N/SLUG/priv-a}"; api GET 'page?slug=priv-a' -H "$C")"
t 429 "reply across pages refused" -X POST -H "$O" -d '{"slug":"feed-d","parent":2,"body":"x","name":"E"}' $B/_api/comments
for i in $(seq 31); do last=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "$O" -d "${N/SLUG/feed-d}" $B/_api/comments); done
[ "$last" = 429 ] && echo "ok   flood stopped" || { echo "FAIL flood: $last"; fail=1; }
# ---------- having the comments worked in: only the owner's wish, only with their computer listening ----------
W='{"slug":"feed-d"}'
hasnt "guest learns nothing about it" '"work"' "$(curl -s "$B/_api/page?slug=feed-d")"; has "owner, not switched on" '"work":null' "$(api GET 'page?slug=feed-d' -H "$C")"
t 409 "a wish, not switched on" -X POST -H "$C" -H "$O" -d "$W" $B/_api/work
t 404 "a wish from a guest who may comment" -X POST -H "$O" -d "$W" $B/_api/work
t 403 "a wish from a stranger" -X POST -H "$O" -d '{"slug":"priv-a"}' $B/_api/work
t 403 "a wish from another site, with the owner's cookie" -X POST -H "$C" -H "Origin: https://evil.example" -d "$W" $B/_api/work
t 404 "a guest can't take one back" -X DELETE -H "$O" -d "$W" $B/_api/work
UP=(-H "Upgrade: websocket" -H "Connection: Upgrade" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" --http1.1 --max-time 3)
t 403 "the line, stranger" "${UP[@]}" $B/_api/listen
t 403 "the line, browser of the owner" "${UP[@]}" -H "$C" -H "$O" $B/_api/listen
t 403 "speaking for the computer, browser of the owner" -X PATCH -H "$C" -H "$O" -d '{"id":1,"state":"given"}' $B/_api/listen
t 403 "switching it off, browser of the owner" -X DELETE -H "$C" -H "$O" -d '{}' $B/_api/listen
t 101 "the line, the owner's computer" "${UP[@]}" -H "$A" $B/_api/listen
has "… from then on the page has the button" '"listening":"' "$(api GET 'page?slug=priv-a' -H "$C")"
t 409 "only guests have commented: nothing to send" -X POST -H "$C" -H "$O" -d "$W" $B/_api/work
t 200 "the owner's own comment can be sent" -X POST -H "$C" -H "$O" -d '{"slug":"priv-a"}' $B/_api/work
t 409 "not twice" -X POST -H "$C" -H "$O" -d '{"slug":"priv-a"}' $B/_api/work
t 400 "only states we know" -X PATCH -H "$A" -d '{"id":1,"state":"<b>x</b>"}' $B/_api/listen
api PUT access -H "$C" -H "$O" -d '{"slug":"link-b","access":"private"}' >/dev/null; t 401 "link page taken back to private" $B/link-b/
api PUT access -H "$C" -H "$O" -d '{"slug":"link-b","access":"link"}' >/dev/null
t 403 "login, wrong key" -X POST -d nope $B/_login
t 200 "login, right key" -X POST -d "$KEY" $B/_login
curl -si $B/link-b/ | grep -qi 'x-robots-tag: noindex' && echo "ok   noindex" || { echo "FAIL noindex"; fail=1; }
# ---------- after a move to another name: two addresses, HOME (new) and BEFORE (old) ----------
NAV="Sec-Fetch-Mode: navigate"; OLD="Host: old.acc.workers.dev"; NEW="Host: new.acc.workers.dev"
go(){ curl -s -D - -o "$T/page" "$@" | tr -d '\r'; cat "$T/page"; } # headers, then the page
R=$(go -H "$NAV" $B/link-b/); has "no move: nobody is sent anywhere" "^HTTP/1.1 200" "$R"; hasnt "no move: no cookie for strangers" "set-cookie" "$(tr A-Z a-z <<<"$R")"
has "no move: /_move is no page" "^HTTP/1.1 401" "$(go -H "$NAV" "$B/_move?to=/link-b/")"
python3 - <<'P'
import json,test_dev
m=test_dev.load();m.CONFIG["name"]="Alex";m.CONFIG["lang"]="de"
(m.CONF/"account.json").write_text(json.dumps({"id":"a","host":"new.acc.workers.dev","before":"old.acc.workers.dev","moved":7}))
test_dev.build(m,{"priv-a":{"updated":"2"},"link-b":{"updated":"2"},"feed-d":{"updated":"2"}})
P
for i in $(seq 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' -H "$NEW" $B/_move)" = 200 ] && break; sleep .5; done
R=$(go -H "$OLD" -H "$NAV" -H "$C" "$B/priv-a/x.svg?a=1&b=2")
has "old link: on to the same place" 'location.replace("https://new.acc.workers.dev/_move?to=%2Fpriv-a%2Fx.svg%3Fa%3D1%26b%3D2"+' "$R"
has "… for now only" "^HTTP/1.1 200" "$R"; has "… and nothing remembers it" "^Cache-Control: private, no-store" "$R"
has "… the sign-in goes along in a cookie for one path and one minute" "^Set-Cookie: __Secure-share-move=[0-9a-f]\{64\}\.$KEY; Domain=acc.workers.dev; Path=/_move; Max-Age=60; Secure; HttpOnly; SameSite=Lax$" "$R"
hasnt "… and nowhere else" "$KEY" "$(grep -vi '^set-cookie' <<<"$R")"
has "old link, stranger: no key to hand over" "^Set-Cookie: __Secure-share-move=[0-9a-f]\{64\}\.; " "$(go -H "$OLD" -H "$NAV" $B/priv-a/)"
hasnt "old link, wrong key: neither" "nope" "$(go -H "$OLD" -H "$NAV" -H "Cookie: __Host-share=nope" $B/priv-a/)"
t 200 "pictures of a page still open at the old address" -H "$OLD" -H "$C" -H "Sec-Fetch-Mode: no-cors" $B/priv-a/x.svg
t 200 "comment from a page still open there" -X POST -H "$OLD" -H "Origin: http://old.acc.workers.dev" -H "$C" -d "${N/SLUG/priv-a}" $B/_api/comments
t 403 "comment across the two addresses" -X POST -H "$OLD" -H "Origin: http://new.acc.workers.dev" -H "$C" -d "${N/SLUG/priv-a}" $B/_api/comments
t 401 "old address, stranger, no browser" -H "$OLD" $B/priv-a/
t 200 "sign-in on an old page still open" -X POST -H "$OLD" -d "$KEY" $B/_login
BOX=$(printf "ab%.0s" $(seq 32))
R=$(go -H "$NEW" -H "$NAV" -H "Cookie: __Host-share-asked=7; __Secure-share-move=$BOX.$KEY" "$B/_move?asked&to=/priv-a/?a%3D1")
has "arriving: signed in for a year" "^Set-Cookie: __Host-share=$KEY; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax$" "$R"
has "… and the cookie that brought it is gone" "^Set-Cookie: __Secure-share-move=; Domain=acc.workers.dev; Path=/_move; Max-Age=0;" "$R"
has "… on to the page" 'location.replace("https://new.acc.workers.dev/priv-a/?a=1"+' "$R"; hasnt "… the key is not in the page" "$KEY" "$(cat "$T/page")"
hasnt "arriving with a wrong key (any Worker of the account can set that cookie)" "__Host-share=" "$(go -H "$NEW" -H "$NAV" -H "Cookie: __Secure-share-move=$BOX.nope" "$B/_move?to=/priv-a/")"
hasnt "arriving a second time: nothing left to sign in with" "__Host-share=" "$(go -H "$NEW" -H "$NAV" -H "Cookie: __Host-share-asked=7" "$B/_move?to=/priv-a/")"
for to in https://evil.example/ //evil.example/ '/\evil.example/' /.//evil.example/ 'javascript:alert(1)' https://new.acc.workers.dev.evil.example/ 'https://new.acc.workers.dev@evil.example/' '%00' '/a"</script><script>x' '/?a"</script><script>x'; do
 R=$(go -G --data-urlencode "to=$to" -H "$NEW" -H "$NAV" $B/_move); if grep -q 'location.replace("https://new.acc.workers.dev/[^"]*"+' <<<"$R" && [ "$(grep -o '</script>' <<<"$R" | wc -l)" -eq 1 ]; then echo "ok   only to a page of our own: $to"; else echo "FAIL leads elsewhere: $to: $R"; fail=1; fi; done
R=$(go -H "$NEW" -H "$NAV" $B/link-b/)
has "first visit at the new address: asks the old one" "^Location: https://old.acc.workers.dev/_move?asked&to=%2Flink-b%2F$" "$R"; has "… and remembers that it did" "^Set-Cookie: __Host-share-asked=7; Path=/;" "$R"
[ "$(sed 's/link-b/nope/' <<<"$R" | grep -v ^Date)" = "$(go -H "$NEW" -H "$NAV" $B/nope/ | grep -v ^Date)" ] && echo "ok   … it looks the same for a page that doesn't exist" || { echo "FAIL a page that doesn't exist looks different"; fail=1; }
has "the old one sends back at once" 'location.replace("https://new.acc.workers.dev/_move?asked&to=%2Flink-b%2F"+' "$(go -H "$OLD" -H "$NAV" "$B/_move?asked&to=%2Flink-b%2F")"
t 200 "never asks twice" -H "$NEW" -H "$NAV" -H "Cookie: __Host-share-asked=7" $B/link-b/
t 401 "… also not for a private page" -H "$NEW" -H "$NAV" -H "Cookie: __Host-share-asked=7" $B/priv-a/
has "no cookies at all: a mark in the address instead" '/link-b/?_asked"+' "$(go -H "$NEW" -H "$NAV" "$B/_move?asked&to=/link-b/")"
t 200 "… ends the round" -H "$NEW" -H "$NAV" "$B/link-b/?_asked"
t 200 "signed in: straight to the page" -H "$NEW" -H "$NAV" -H "$C; __Host-share-asked=7" $B/priv-a/
has "… after asking once per move, for what the pages kept" "^Location: https://old.acc" "$(go -H "$NEW" -H "$NAV" -H "$C; __Host-share-asked=6" $B/priv-a/)"
t 401 "new address, stranger, no browser" -H "$NEW" $B/priv-a/
t 200 "sign-in page asks nobody" -H "$NEW" -H "$NAV" $B/_login
hasnt "reader gets no script in the page after a move either" "<script" "$(curl -s -H "$NEW" $B/link-b/)"
kill $PID; wait $PID 2>/dev/null; rm -rf "$T"; [ $fail = 0 ] && echo "ALL OK" || exit 1
