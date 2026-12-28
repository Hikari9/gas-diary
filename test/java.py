#!/usr/bin/env python3
"""Tests the parts of the Android app that need no phone: the widget's sums and the update feed. Needs a JDK and libandroid-json-org-java."""
import http.server, json, os, subprocess, tempfile, threading
G = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); J = '/usr/share/java/json-android.jar'; P = 'com/hikari9/gasdiary/'
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        s.send_response({'/hello': 200, '/moved': 302}.get(s.path, 404))
        if s.path == '/moved': s.send_header('Location', '/hello')
        body = b'hello' if s.path == '/hello' else b''
        s.send_header('Content-Length', str(len(body))); s.end_headers(); s.wfile.write(body)
    def log_message(s, *a): pass
srv = http.server.HTTPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as d:
    rows = json.loads(subprocess.check_output(['node', '-p', 'JSON.stringify(require("./test/sample.js"))'], cwd=G))
    json.dump({'fills/' + k: v for k, v in rows.items()}, open(d + '/diary.json', 'w'))
    subprocess.run(['javac', '-nowarn', '-cp', J, '-d', d] + [f'{G}/android/src/{P}{n}.java' for n in ('Summary', 'Feed')] + [f'{G}/test/java/{P}T.java'], check=True)
    subprocess.run(['java', '-cp', f'{J}:{d}', 'com.hikari9.gasdiary.T', d + '/diary.json', f'http://127.0.0.1:{srv.server_port}'], check=True)
