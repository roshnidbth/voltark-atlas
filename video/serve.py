# Serves the VoltArk folder and accepts the rendered video from video/render.html.
# Usage: python -I video/serve.py <voltark folder> 8766
import http.server
import os
import re
import sys

ROOT = os.path.abspath(sys.argv[1])
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8766


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_PUT(self):
        m = re.fullmatch(r'/video/(VoltArk(?:-Atlas)?-video(?:-small)?\.(?:webm|mp4))', self.path)
        if not m:
            self.send_error(403)
            return
        n = int(self.headers.get('Content-Length', '0'))
        data = self.rfile.read(n)
        with open(os.path.join(ROOT, 'video', m.group(1)), 'wb') as f:
            f.write(data)
        self.send_response(201)
        self.end_headers()

    def log_message(self, *args):
        pass


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
