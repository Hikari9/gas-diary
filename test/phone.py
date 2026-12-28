#!/usr/bin/env python3
"""Runs real updates on an Android emulator: old version -> new version, with made-up entries.
Expects one booted device on adb, and builds made by test/phone.sh in $PHONE_DIR (one folder per version)."""
import functools, http.server, os, re, shutil, subprocess, sys, threading, time
D = os.environ['PHONE_DIR']; P = 'com.hikari9.gasdiary'; OUT = D + '/shots'; os.makedirs(OUT, exist_ok=True); hits = []; serving = {'v': None}

def adb(*c, check=True):
    r = subprocess.run(['adb', *c], capture_output=True, timeout=180)
    if check and r.returncode: raise RuntimeError(' '.join(c) + '\n' + (r.stdout + r.stderr).decode(errors='replace'))
    return r.stdout.decode(errors='replace')
sh = lambda c, **k: adb('shell', c, **k)
def shot(n): open(f'{OUT}/{n}.png', 'wb').write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)
def version(): return re.search(r'versionName=(\S+)', sh(f'dumpsys package {P}'))[1]
def ui():
    for _ in range(4):
        sh('uiautomator dump /sdcard/u.xml', check=False); x = sh('cat /sdcard/u.xml', check=False)
        if '<hierarchy' in x: return x
        time.sleep(2)
    return ''
def until(what, f, secs=90):
    end = time.time() + secs
    while time.time() < end:
        v = f()
        if v: return v
        time.sleep(3)
    shot('stuck'); print(ui()[-6000:]); print(sh('logcat -d -t 400', check=False)[-9000:]); sys.exit('Timed out: ' + what)
def tap(text, x=None):
    x = x or ui(); m = re.search(r'(?:text|content-desc)="[^"]*' + re.escape(text) + r'[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
    if not m: return False
    a, b, c, d = map(int, m.groups()); sh(f'input tap {(a + c) // 2} {(b + d) // 2}'); return True
def job(): sh(f'cmd jobscheduler run -f {P} 1', check=False)
def home(): sh('input keyevent KEYCODE_HOME'); time.sleep(2)
def launch(): sh(f'am start -W -n {P}/.MainActivity'); time.sleep(4)

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        hits.append(s.path); f = None
        if s.path == '/latest/download/update.json' and serving['v']: f = f"{D}/{serving['v']}/update.json"
        m = re.fullmatch(r'/download/v([\d.]+)/GasDiary\.apk', s.path)
        if m: f = f"{D}/{serving['v']}/GasDiary.apk"
        if not f or not os.path.exists(f): s.send_response(404); s.send_header('Content-Length', '0'); s.end_headers(); return
        b = open(f, 'rb').read(); s.send_response(200); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(s, *a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('0.0.0.0', 8000), H).serve_forever, daemon=True).start()

api = sh('getprop ro.build.version.sdk').strip(); print('Android API', api)
adb('install', '-r', f'{D}/9.0/GasDiary.apk'); launch()
until('first screen', lambda: 'Last fill' in ui()); shot('1-first-run')
assert 'Open the setting' in ui(), 'no prompt to allow updates'
sh(f'cmd appops set {P} REQUEST_INSTALL_PACKAGES allow')

print('A. background update'); serving['v'] = '9.1'; home(); sh(f'run-as {P} true', check=False); sh('logcat -c')
until('9.1 installed in the background', lambda: (job(), time.sleep(6), version() == '9.1')[2], 120)
focus = sh('dumpsys window | grep mCurrentFocus', check=False); shot('2-after-background-update'); print('  installed with no tap; in front:', focus.strip()[-80:])
launch(); x = until('entries after the update', lambda: (lambda u: u if 'Last fill' in u else None)(ui())); shot('3-reopened')
assert 'Alpha' in x or 'Beta' in x, 'entries are gone'

print('B. a file that does not match its checksum'); serving['v'] = 'tampered'; sh(f'am force-stop {P}'); launch(); tap('Check for updates') ; time.sleep(12); home(); job(); time.sleep(10)
assert version() == '9.1', 'a changed file was installed'; assert any('v9.2' in h for h in hits), 'the changed file was never fetched'
print('C. a file signed with another key'); serving['v'] = 'otherkey'; hits.clear()
sh(f'am force-stop {P}'); launch()
for _ in range(6): sh('input swipe 500 1500 500 400 200')
time.sleep(1); u = ui(); shot('4-bottom-of-log'); assert tap('Check for updates', u), 'no check button'
until('other-key file fetched', lambda: any(h.endswith('.apk') for h in hits), 40); time.sleep(6); home(); job(); time.sleep(10); assert version() == '9.1', 'a file with another key was installed'

print('D. update from the app'); serving['v'] = '9.3'; sh(f'am force-stop {P}'); launch()
for _ in range(6): sh('input swipe 500 1500 500 400 200')
time.sleep(1); assert tap('Check for updates'), 'no check button'; time.sleep(8)
for _ in range(6): sh('input swipe 500 400 500 1500 200')
until('banner', lambda: 'Version 9.3 is ready' in ui(), 40); shot('5-update-ready'); tap('Update now')
end = time.time() + 60; asked = False
while time.time() < end and version() != '9.3':
    time.sleep(3); u = ui()
    if not asked and 'packageinstaller' in u: asked = True; shot('6-android-asks'); tap('Update', u)
assert version() == '9.3', 'in-app update did not install'; print('  Android asked first:', asked); launch(); until('entries', lambda: 'Last fill' in ui()); shot('7-latest')

print('E. widgets')
for _ in range(6): sh('input swipe 500 1500 500 400 200')
time.sleep(1); tap('Widget with amounts'); time.sleep(4); shot('8-add-widget'); u = ui(); tap('Add to home screen', u) or tap('Add automatically', u) or tap('Add', u); time.sleep(3); home(); time.sleep(3); shot('9-home')
u = ui(); print('  widget on the home screen:', 'Last fill' in u)
if 'Last fill' in u:
    tap('2,000', u); time.sleep(5); u = ui(); shot('10-from-widget'); print('  opened with 2000 filled in:', 'text="2000"' in u)
crash = re.findall(r'FATAL EXCEPTION[\s\S]{0,600}', sh('logcat -d', check=False)); mine = [c for c in crash if P in c]; assert not mine, mine[0]
print('PHONE OK on API', api)
