"""Serve a synthetic Hush Lite evaluation page on loopback only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Hush review fixture</title>
<h1>Synthetic review only</h1><p>Meeting at 3 PM in Room 2. Can you attend?</p>
<form onsubmit="event.preventDefault();document.getElementById('count').textContent='Submitted (fixture only)'">
<label for="feedback">Feedback</label><textarea id="feedback">Previous</textarea><br>
<label for="subject">Subject</label><input id="subject" value="Original"><br>
<label for="password">Password</label><input id="password" type="password" value="synthetic"><br>
<label for="notes1">Notes</label><textarea id="notes1"></textarea>
<label for="notes2">Notes</label><textarea id="notes2"></textarea><br>
<button>Submit</button><output id="count">Not submitted</output></form>
<table><caption>Inventory</caption><tr><th>Item</th><th>Quantity</th></tr><tr><td>Widget</td><td>7</td></tr><tr><td>=2+2</td><td>9</td></tr></table>
<article>The synthetic library opens at 9 AM and closes at 6 PM. It is closed on Sunday.</article></html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(PAGE.encode())

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        print(f"Open http://127.0.0.1:{server.server_port}/ (synthetic only). Ctrl+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
