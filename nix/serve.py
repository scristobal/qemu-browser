"""serve.py <folder> <port>: a small server for trying the site on this computer.

Any other web server works too, if it sends the same first two headers over HTTPS.
Without them, browsers don't let a page share memory between threads.
"""
import http.server, sys

folder, port = sys.argv[1], int(sys.argv[2])


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args):
        super().__init__(*args, directory=folder)

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        # A piece is named after what is in it, so it never changes.
        self.send_header("Cache-Control", "public, max-age=31536000, immutable" if "/parts/" in self.path else "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


Handler.extensions_map |= {".js": "text/javascript", ".wasm": "application/wasm"}
with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
    print(f"http://localhost:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
