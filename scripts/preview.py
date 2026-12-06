#!/usr/bin/env python3
"""Local preview of a captive portal, with MikroTik's $(variables) and $(if) blocks filled in.

  python3 scripts/preview.py [port]      (default port: 8080)
  open http://localhost:8080/            -> login.html
       http://localhost:8080/login?error=invalid+username+or+password
       http://localhost:8080/status?trial=yes
  Any query parameter overrides a variable, so every $(if ...) branch can be checked.
  Submitting the login form shows alogin.html; /status, /logout map to their pages.
This is only a look-alike of the router's renderer: always test on a phone after pushing.
"""
import http.server
import os
import re
import sys
import urllib.parse

NAME = "portal"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "portal")

SAMPLE = {
    "hostname": "10.5.50.1", "identity": "MikroTik", "server-name": "hotspot1", "server-address": "10.5.50.1:80",
    "ip": "10.5.50.123", "mac": "AA:BB:CC:DD:EE:FF", "mac-esc": "AA%3ABB%3ACC%3ADD%3AEE%3AFF",
    "username": "", "error": "", "error-orig": "", "trial": "yes", "chap-id": "", "chap-challenge": "",
    "interface-name": "bridge-hotspot", "vlan-id": "", "logged-in": "no", "login-by": "", "http-status": "200",
    "link-login": "/login?dst=http%3A%2F%2Fexample.com%2F", "link-login-only": "/login",
    "link-orig": "http://example.com/", "link-orig-esc": "http%3A%2F%2Fexample.com%2F",
    "link-logout": "/logout", "link-status": "/status", "link-redirect": "http://example.com/",
    "link-advert": "/advert", "link-redirect-esc": "http%3A%2F%2Fexample.com%2F",
    "uptime": "0s", "session-time-left": "", "session-timeout": "", "idle-timeout": "5m",
    "limit-uptime": "", "remain-bytes-total": "", "bytes-in": "0", "bytes-out": "0",
    "bytes-in-nice": "0 B", "bytes-out-nice": "0 B", "packets-in": "0", "packets-out": "0",
    "refresh-timeout": "1m", "refresh-timeout-secs": "60", "ip-esc": "", "host-ip": "10.5.50.123",
}
LOGGED_IN = {"username": "T-AA:BB:CC:DD:EE:FF", "logged-in": "yes", "login-by": "trial",
             "uptime": "12m3s", "session-time-left": "47m57s", "bytes-in-nice": "12.4 MiB",
             "bytes-out-nice": "1.1 MiB", "limit-uptime": "1h"}
ROUTES = {"/": "login.html", "/login": "login.html", "/status": "status.html", "/logout": "logout.html",
          "/advert": "radvert.html"}
TOKEN = re.compile(r"\$\((if [^)]*|elif [^)]*|else|endif|[a-z0-9-]+)\)")


def truth(cond, v):
    m = re.match(r"([a-z0-9-]+)\s*(==|!=)\s*[\"']?([^\"']*)[\"']?\s*$", cond.strip())
    if m:
        val = v.get(m.group(1), "")
        return (val == m.group(3)) == (m.group(2) == "==")
    return bool(v.get(cond.strip(), ""))


def render(text, v):
    out, stack = [], []  # stack: [emitting_parent, branch_taken, emitting_now]
    pos = 0
    emitting = lambda: not stack or stack[-1][2]
    for m in TOKEN.finditer(text):
        if emitting():
            out.append(text[pos:m.start()])
        pos = m.end()
        tok = m.group(1)
        if tok.startswith("if "):
            parent = emitting()
            ok = parent and truth(tok[3:], v)
            stack.append([parent, ok, ok])
        elif tok.startswith("elif ") and stack:
            s = stack[-1]
            ok = s[0] and not s[1] and truth(tok[5:], v)
            s[1] = s[1] or ok; s[2] = ok
        elif tok == "else" and stack:
            s = stack[-1]; s[2] = s[0] and not s[1]; s[1] = True
        elif tok == "endif" and stack:
            stack.pop()
        elif emitting():
            out.append(v.get(tok, ""))
    if emitting():
        out.append(text[pos:])
    return "".join(out)


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=BASE, **k)

    def page(self, fname, extra):
        path = os.path.join(BASE, fname)
        if not os.path.exists(path):
            self.send_error(404, "%s not in portal/" % fname); return
        v = dict(SAMPLE); v.update(extra)
        body = render(open(path, encoding="utf-8", errors="replace").read(), v).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[-1] for k, v in urllib.parse.parse_qs(u.query, keep_blank_values=True).items()}
        if u.path in ROUTES or u.path.endswith(".html"):
            fname = ROUTES.get(u.path, u.path.lstrip("/"))
            extra = dict(LOGGED_IN) if fname in ("status.html", "alogin.html") else {}
            extra.update(q); self.page(fname, extra)
        else:
            super().do_GET()

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        q = {k: v[-1] for k, v in urllib.parse.parse_qs(self.rfile.read(n).decode()).items()}
        extra = dict(LOGGED_IN); extra.update({"username": q.get("username", LOGGED_IN["username"])})
        self.page("alogin.html", extra)


if __name__ == "__main__":
    if not os.path.isdir(BASE):
        sys.exit("No portal/ folder found.")
    print("Preview of portal/ on http://localhost:%d/  (Ctrl+C to stop)" % PORT)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
