"""Prévia local SOMENTE LEITURA da interface Alpha (loopback): serve alpha/ e repassa rotas de leitura do agente.
Uso: python serve-preview.py [--port 8811] [--agent-port 8810]   (a porta 8765 é do PhoneBox oficial e é recusada)"""
import argparse
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

READ = {"/state", "/config", "/media", "/art", "/steam/library", "/steam/cover", "/push", "/controls/state", "/controls/spotify/state",
        "/quotas", "/work", "/approvals", "/calendar", "/feeds"}
ROOT = Path(__file__).resolve().parents[1] / "android/app/src/main/assets/www/alpha"
PUBLIC = {"/", "/index.html", "/app.js", "/icons.js", "/data.js", "/patch.js", "/quotes.js", "/visual.css", "/alpha-native.css", "/ambient.mp4"}


def make_handler(port: int, agent_port: int):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Preview(SimpleHTTPRequestHandler):
        def do_HEAD(self):
            self.send_error(405)

        def do_GET(self):
            # A page on another origin that rebinds its name to 127.0.0.1 must not read the agent's API through this proxy.
            if self.headers.get("Host") not in allowed_hosts:
                self.send_error(403)
                return
            path = urlsplit(self.path).path
            if path in PUBLIC:
                return super().do_GET()
            if not path.startswith("/hub-api/") or path[8:] not in READ:
                self.send_error(404)
                return
            try:
                with urlopen(f"http://127.0.0.1:{agent_port}/api" + self.path[8:], timeout=4) as response:
                    body = response.read(9000001)
                    if len(body) > 9000000:
                        self.send_error(502)
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", response.headers.get("Content-Type", "application/octet-stream"))
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(body)
            except HTTPError as err:
                self.send_error(err.code)
            except URLError:
                self.send_error(503)

    return Preview


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8811)
    parser.add_argument("--agent-port", type=int, default=8810)
    args = parser.parse_args()
    for value in (args.port, args.agent_port):
        if value == 8765 or not 1024 <= value <= 65535:
            sys.exit(f"porta inválida ou do PhoneBox oficial: {value}")
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(make_handler(args.port, args.agent_port), directory=ROOT)) as server:
        server.serve_forever()
