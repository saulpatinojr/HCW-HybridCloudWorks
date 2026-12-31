#!/usr/bin/env python3
"""Asks a real Caddy what it does with the visitor accounts' addresses (ADR 0065).

    visitor_route_check.py <caddy> <10-coder.caddy with both accounts> <visitor page dir>

The route is served over plain HTTP on a loopback port, with a stand-in for
Coder behind it that answers with what it was sent. So this checks what each
rule does, not only that the file parses: which names answer, what reaches
Coder, what the hand-over writes into the browser, and that nothing falls
through. The route's own listen address and Coder port are the only things
changed. roles/caddy/tests/caddy-adapt.test.sh runs it with the pinned Caddy.
"""

import http.client
import http.server
import pathlib
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time

DOMAIN = "coder.lab.hybridcloudworks.com"
EDITOR = f"code-server--lab-tfv--hcw-visitor-1.{DOMAIN}"
OTHER = f"code-server--lab-tfv--hcw-visitor-2.{DOMAIN}"
KEY = "abcdefghij-0123456789abcdefghijkl"
COOKIE = f"__Host-hcw-visitor={KEY}"
UUID = "88888888-7933-4665-aef2-2393f84a0d05"
SENTENCE = b"Lab workspaces aren't available right now."

seen = []


class Coder(http.server.BaseHTTPRequestHandler):
    """Answers every request and remembers it. /ended answers as Coder does for a key that has ended, and /cut stops half-way."""

    def answer(self):
        seen.append({"method": self.command, "path": self.path, "headers": self.headers})
        self.send_response(303 if self.path == "/ended" else 200)
        if self.path == "/ended":
            self.send_header("Location", f"https://{DOMAIN}/api/v2/applications/auth-redirect?redirect_uri=x")
        self.send_header("Content-Length", "50000" if self.path == "/cut" else "5")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(b"coder")

    do_GET = do_POST = do_PUT = do_DELETE = do_OPTIONS = do_HEAD = answer

    def log_message(self, *args):
        """Say nothing: the checks below are the output."""


def free_port():
    """A loopback port nobody is using."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def caddyfile(route, coder_port, listen_port, page_dir):
    """The rendered route in a site block of its own, on loopback, in front of the stand-in."""
    text = pathlib.Path(route).read_text(encoding="utf-8")
    text, ports = re.subn(r"(reverse_proxy 127\.0\.0\.1):\d+", rf"\g<1>:{coder_port}", text)
    text, roots = re.subn(r"root \* \S*hcw-lab-visitor\b", f'root * "{pathlib.Path(page_dir).as_posix()}"', text)
    if ports != 2 or roots != 1:
        raise SystemExit(f"{ports} proxies and {roots} page roots in {route}: it is not the route with visitor accounts")
    unknown = '  handle {\n    respond "unknown name" 404\n  }\n'
    return f"{{\n  debug\n  admin off\n  auto_https off\n}}\nhttp://:{listen_port} {{\n{text}\n{unknown}}}\n"


def ask(port, host, path="/", method="GET", **headers):
    """One request: its status, headers and body, and what reached Coder (None when nothing did)."""
    seen.clear()
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    connection.putrequest(method, path, skip_host=True)
    connection.putheader("Host", host)
    for name, value in headers.items():
        for one in value if isinstance(value, list) else [value]:
            connection.putheader(name.replace("_", "-"), one)
    connection.endheaders()
    answer = connection.getresponse()
    body = answer.read()
    connection.close()
    return answer, body, (seen[0] if seen else None)


failed = 0


def check(name, passed, detail=""):
    """One line for each check, and the detail when it fails."""
    global failed
    failed += not passed
    print(("ok - " if passed else "not ok - ") + name + ("" if passed else f"\n    {detail}"))


def check_names(port):
    """Only the editor's exact address of a visitor account reaches Coder, and only with the cookie."""
    refused = [
        ("a port of the workspace", f"8080--main--lab-tfv--hcw-visitor-1.{DOMAIN}"),
        ("an app the visitor published", f"1a2b3c4d-code-server--lab-tfv--hcw-visitor-1.{DOMAIN}"),
        ("the editor under a prefix", f"x---code-server--lab-tfv--hcw-visitor-1.{DOMAIN}"),
        ("a port hidden behind a prefix", f"code-server---8080--main--lab-tfv--hcw-visitor-1.{DOMAIN}"),
        ("the editor with the agent named", f"code-server--main--lab-tfv--hcw-visitor-1.{DOMAIN}"),
        ("the workspace by its id", f"code-server--{UUID}--hcw-visitor-1.{DOMAIN}"),
        ("the account by its id", f"code-server--lab-tfv--{UUID}.{DOMAIN}"),
        ("the account by its id without hyphens", f"code-server--lab-tfv--{UUID.replace('-', '')}.{DOMAIN}"),
        ("a workspace that is not a lab's", f"code-server--other--hcw-visitor-1.{DOMAIN}"),
        ("capitals", EDITOR.replace("code-server", "Code-Server").replace("hcw-visitor", "HCW-Visitor")),
        ("a trailing dot", f"{EDITOR}."),
        ("a port number", f"{EDITOR}:443"),
    ]
    for name, host in refused:
        answer, body, reached = ask(port, host, Cookie=COOKIE)
        check(f"refused, and never at Coder: {name}", answer.status == 404 and body == SENTENCE and not reached, f"{answer.status} {body!r}")
    for name, host in [("the first place's editor", EDITOR), ("the second place's editor", OTHER)]:
        answer, _, reached = ask(port, host, Cookie=COOKIE)
        check(f"answers with the cookie: {name}", answer.status == 200 and reached is not None, answer.status)
        answer, body, reached = ask(port, host)
        check(f"refused without it: {name}", answer.status == 401 and body == SENTENCE and not reached, answer.status)
    for name, host in [("a learner's editor", f"code-server--lab-tfv--a-learner.{DOMAIN}"), ("Coder itself", DOMAIN)]:
        _, _, reached = ask(port, host, Cookie="coder_session_token=mine", Authorization="Bearer x")
        got = [reached and reached["headers"][header] for header in ("Cookie", "Authorization", "Coder-Session-Token")]
        check(f"passed on untouched: {name}", got == ["coder_session_token=mine", "Bearer x", None], got)


def check_what_coder_gets(port):
    """Coder gets the key and nothing else that could sign the browser in."""
    planted = f"a=1; coder_session_token=other;coder_signed_app_token=t; {COOKIE}; coder_subdomain_app_session_token_ab=x; b=2; __Host-coder_session_token=y"
    _, _, reached = ask(port, EDITOR, "/x?folder=/tmp", Cookie=planted, Authorization="Bearer z", **{"Coder-Session-Token": "another"})
    headers = reached["headers"]
    cookies = [part.strip() for line in headers.get_all("Cookie") for part in line.split(";") if part.strip()]
    check("Coder is given the key as its own cookie, over any other", [c for c in cookies if "coder_" in c] == [f"coder_session_token={KEY}"], cookies)
    check("this cookie is taken off, and the editor's own stay", [c for c in cookies if "coder_" not in c] == ["a=1", "b=2"], cookies)
    check("no other way to name a key is passed on", "Coder-Session-Token" not in headers, headers)
    check("Authorization never reaches the workspace", "Authorization" not in headers, headers)
    check("the path and query are passed on as they are", reached["path"] == "/x?folder=/tmp", reached["path"])
    for bad in ["short", f"{KEY}x", KEY.replace("a", "!", 1)]:
        answer, _, reached = ask(port, EDITOR, Cookie=f"__Host-hcw-visitor={bad}")
        check(f"a cookie that is not a key is no way in: {bad}", answer.status == 401 and not reached, answer.status)
    for name in ["coder_session_token", "access_token", "coder_application_connect_api_key_35e783", "coder_signed_app_token_23db1dde", "%63oder_session_token", "coder_application_connect_api_key_ffffff", "coder_signed_app_token"]:
        answer, _, reached = ask(port, EDITOR, f"/?a=1&{name}={KEY}", Cookie=COOKIE)
        check(f"a key in the address is refused: {name}", answer.status == 403 and not reached, answer.status)
    for query in [f"coder_session_token={KEY}&x=%zz", f"coder_session_token={KEY}&x=%4", f"a;b&coder_session_token={KEY}", "x=%"]:
        answer, _, reached = ask(port, EDITOR, f"/?{query}", Cookie=COOKIE)
        check(f"and so is an address that cannot be read whole: {query[-8:]}", answer.status == 403 and not reached, answer.status)
    _, _, reached = ask(port, EDITOR, "/?folder=%2Ftmp%2Fhome&x=100%25", Cookie=COOKIE)
    check("an ordinary query is not", bool(reached), reached)
    answer, body, _ = ask(port, EDITOR, "/ended", Cookie=COOKIE)
    check("a key that has ended gets a sentence, not Coder's sign-in", answer.status == 401 and body == SENTENCE and "Location" not in answer.headers, answer.status)


def check_log(port, log):
    """No line Caddy writes about a request holds the key. Debug lines are on, and an answer that stops half-way makes it warn."""
    try:
        ask(port, EDITOR, "/cut", Cookie=COOKIE, **{"Coder-Session-Token": KEY})
    except http.client.IncompleteRead:
        pass  # half an answer is what this asks for
    ask(port, EDITOR, "/_hcw/visitor/key", "POST", Authorization=f"Bearer {KEY}", Hcw_Visitor_Seconds="60")
    text = ""
    for _ in range(50):
        text = log.read_text(encoding="utf-8", errors="replace")
        if "aborting with incomplete response" in text:
            break
        time.sleep(0.1)
    check("Caddy logs an answer that stops half-way", "aborting with incomplete response" in text)
    secret = KEY.split("-", 1)[1]
    lines = [line[:300] for line in text.splitlines() if secret in line]
    check("and no line of its log holds the key", not lines, lines[:2])


def check_origins(port):
    """No request from another address, for the editor and for the hand-over."""
    for origin in [f"https://{OTHER}", f"https://{DOMAIN}", "https://hybridcloudworks.com", "null", f"http://{EDITOR}", f"https://{EDITOR}.evil.example"]:
        for method, path in [("GET", "/"), ("POST", "/_hcw/visitor/key"), ("OPTIONS", "/")]:
            answer, _, reached = ask(port, EDITOR, path, method, Cookie=COOKIE, Origin=origin, Authorization=f"Bearer {KEY}", Hcw_Visitor_Seconds="60")
            check(f"refused from {origin}: {method} {path}", answer.status == 403 and not reached and "Set-Cookie" not in answer.headers, answer.status)
    answer, _, reached = ask(port, EDITOR, Cookie=COOKIE, Origin=f"https://{EDITOR}")
    check("allowed from its own address", answer.status == 200 and bool(reached), answer.status)


def check_hand_over(port):
    """The key becomes a cookie for this one name, and nothing under /_hcw/ reaches Coder."""
    own = {"Origin": f"https://{EDITOR}"}
    answer, _, reached = ask(port, EDITOR, "/_hcw/visitor/key", "POST", Authorization=f"Bearer {KEY}", Hcw_Visitor_Seconds="3421", **own)
    cookie = [f"{COOKIE}; Path=/; Max-Age=3421; Secure; HttpOnly; SameSite=Strict"]
    check("the key is kept in the cookie the record describes", (answer.status, answer.headers.get_all("Set-Cookie"), reached) == (204, cookie, None), answer.headers)
    check("that answer may not be kept", answer.headers["Cache-Control"] == "no-store", answer.headers)
    wrong = [
        ("no key", {"Hcw_Visitor_Seconds": "60"}),
        ("no time", {"Authorization": f"Bearer {KEY}"}),
        ("more than an hour", {"Authorization": f"Bearer {KEY}", "Hcw_Visitor_Seconds": "3601"}),
        ("no seconds left", {"Authorization": f"Bearer {KEY}", "Hcw_Visitor_Seconds": "0"}),
        ("another kind of Authorization", {"Authorization": f"Basic {KEY}", "Hcw_Visitor_Seconds": "60"}),
        ("text after the key", {"Authorization": f"Bearer {KEY}; Domain=evil.example", "Hcw_Visitor_Seconds": "60"}),
        ("text after the time", {"Authorization": f"Bearer {KEY}", "Hcw_Visitor_Seconds": "60; Domain=evil.example"}),
    ]
    for name, headers in wrong:
        answer, _, reached = ask(port, EDITOR, "/_hcw/visitor/key", "POST", **headers)
        check(f"no cookie for {name}", answer.status == 404 and not reached and "Set-Cookie" not in answer.headers, answer.status)
    for method in ["GET", "PUT", "DELETE", "OPTIONS", "POST"]:
        for path in ["/_hcw/visitor/key", "/_hcw", "/_hcw/", "/_hcw/other", "/_HCW/visitor/key", "//_hcw/visitor/key", "/%5Fhcw/visitor/key"]:
            headers = {} if method == "POST" and path.lower().endswith("/key") else {"Authorization": f"Bearer {KEY}"}
            answer, _, reached = ask(port, EDITOR, path, method, Cookie=COOKIE, **headers)
            check(f"never at Coder: {method} {path}", not reached, answer.status)


def check_page(port, page_dir):
    """The page and its files are served as they are, with the strict policy."""
    for name in ["", "main.js", "visitor.js", "visitor.css"]:
        answer, body, reached = ask(port, EDITOR, f"/_hcw/visitor/{name}")
        source = (pathlib.Path(page_dir) / (name or "index.html")).read_bytes()
        check(f"the page's {name or 'index.html'} is the repository's", answer.status == 200 and body == source and not reached, answer.status)
        policy = answer.headers["Content-Security-Policy"] or ""
        check(f"with the strict policy and no-store: {name or 'index.html'}", policy.startswith("default-src 'none'; script-src 'self'; connect-src 'self'") and answer.headers["Cache-Control"] == "no-store", policy)
    answer, _, reached = ask(port, EDITOR, "/_hcw/visitor/README.md")
    check("nothing else is", answer.status == 404 and not reached, answer.status)


def wait_for(port, process, log):
    """Until Caddy listens, or it has stopped."""
    for _ in range(100):
        if process.poll() is not None:
            break
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.1)
    raise SystemExit("Caddy did not start: " + log.read_text(encoding="utf-8", errors="replace")[-2000:])


def main(caddy, route, page_dir):
    """Run Caddy and the stand-in, and every check."""
    coder = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Coder)
    threading.Thread(target=coder.serve_forever, daemon=True).start()
    port = free_port()
    with tempfile.TemporaryDirectory() as work:
        config = pathlib.Path(work) / "Caddyfile"
        config.write_text(caddyfile(route, coder.server_port, port, page_dir), encoding="utf-8")
        log = pathlib.Path(work) / "caddy.log"
        command = [caddy, "run", "--config", str(config), "--adapter", "caddyfile"]
        with log.open("wb") as lines, subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=lines) as process:
            try:
                wait_for(port, process, log)
                check_log(port, log)
                check_names(port)
                check_what_coder_gets(port)
                check_origins(port)
                check_hand_over(port)
                check_page(port, page_dir)
            finally:
                process.kill()
    coder.shutdown()
    if failed:
        raise SystemExit(f"visitor_route_check.py: {failed} checks failed")
    print("visitor_route_check.py: every check passed")


if __name__ == "__main__":
    main(*sys.argv[1:])
