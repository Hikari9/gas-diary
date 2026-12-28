#!/usr/bin/env python3
"""Builds a signed GasDiary.apk and the update.json that tells installed apps about it.

  python3 android/build.py --version 1.3 --notes "What changed"

Run android/setup.sh once first. The same source, version and tools always give the same file.
The signing key comes from GASDIARY_KEYSTORE (a file) and GASDIARY_KEYPASS (a file holding its password).
"""
import argparse, base64, glob, hashlib, json, os, re, shutil, subprocess, sys

H = os.path.dirname(os.path.abspath(__file__)); G = os.path.dirname(H); B = G + '/build'; NM = G + '/node_modules/'
SDK = '/usr/lib/android-sdk/platforms/android-23/android.jar'
REPO = 'https://github.com/Hikari9/gas-diary/releases'

a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
a.add_argument('--version', required=True, help='like 1.3 or 1.3.1')
a.add_argument('--notes', default='')
a.add_argument('--seed', help='JSON file of entries for a first install; leave out for anything published')
a.add_argument('--releases', default=REPO, help='where the app looks for updates; only tests change it')
a = a.parse_args()
m = re.fullmatch(r'v?(\d+)\.(\d+)(?:\.(\d+))?', a.version)
if not m or any(int(x or 0) > 99 for x in m.groups()[1:]): sys.exit('Version must look like 1.3 or 1.3.1')
name = a.version.lstrip('v'); code = int(m[1]) * 10000 + int(m[2]) * 100 + int(m[3] or 0)
key, pw = os.environ.get('GASDIARY_KEYSTORE'), os.environ.get('GASDIARY_KEYPASS')
if not key or not pw: sys.exit('Set GASDIARY_KEYSTORE and GASDIARY_KEYPASS')

def run(*c):
    r = subprocess.run(c, cwd=H, capture_output=True, text=True)
    if r.returncode: sys.exit(' '.join(c[:3]) + '\n' + r.stdout[-3000:] + r.stderr[-3000:])
    return r.stdout

shutil.rmtree(B, ignore_errors=True)
for d in ('gen', 'cls', 'assets', 'res/values'): os.makedirs(f'{B}/{d}')
out = lambda n, t: open(f'{B}/{n}', 'w', encoding='utf-8').write(t)

# the web page, with its fonts inside so it never needs the network
fonts = [('Pump', NM + 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2', '400', '')]
for n, f in (('Sofia Sans', 'sofia-sans'), ('Sofia Sans Condensed', 'sofia-sans-condensed')):
    p = f'{NM}@fontsource-variable/{f}/files/{f}-'
    fonts += [(n, p + 'latin-wght-normal.woff2', '1 1000', 'unicode-range:U+0000-00FF,U+2000-206F,U+2122,U+2212;'), (n, p + 'latin-ext-wght-normal.woff2', '1 1000', 'unicode-range:U+0100-02BA,U+1E00-1E9F,U+20A0-20C0;')]
out('assets/fonts.css', ''.join(f'@font-face{{font-family:"{n}";font-weight:{w};{u}src:url(data:font/woff2;base64,{base64.b64encode(open(p, "rb").read()).decode()}) format("woff2")}}\n' for n, p, w, u in fonts))
h = open(G + '/web/index.html', encoding='utf-8').read()
h, x = re.subn(r'<link rel="(?:preconnect|stylesheet)"[^>]*>\n', '', h); h, y = re.subn(r'@font-face\{font-family:Pump;.*?\}\n', '', h)
assert (x, y) == (2, 1), 'web/index.html changed how it loads fonts'
h = h.replace('<style>', '<link rel="stylesheet" href="fonts.css">\n<style>', 1).replace('<script src="engine.js">', '<script src="seed.js"></script>\n<script src="shim.js"></script>\n<script src="engine.js">', 1)
assert 'https://' not in h, 'web/index.html loads something from the network'
out('assets/index.html', h)
seed = json.load(open(a.seed, encoding='utf-8')) if a.seed else {}
out('assets/seed.js', 'window.GAS_OFF = "Your diary file can’t be read, so nothing will be saved over it. Get help before you uninstall.";\nwindow.GAS_SEED = ' + json.dumps(seed, ensure_ascii=False, indent=0) + ';\n')
for f in ('web/engine.js', 'web/app.js', 'android/shim.js'): shutil.copy(f'{G}/{f}', B + '/assets/')
shutil.copy(NM + 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.ttf', B + '/assets/pump.ttf')
out('res/values/build.xml', f'<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="releases" translatable="false">{a.releases}</string><bool name="cleartext">{"false" if a.releases.startswith("https:") else "true"}</bool></resources>\n')

run('aapt', 'package', '-f', '-m', '--auto-add-overlay', '--version-code', str(code), '--version-name', name, '-J', B + '/gen', '-M', 'AndroidManifest.xml', '-S', B + '/res', '-S', 'res', '-A', B + '/assets', '-I', SDK, '-F', B + '/raw.apk')
run('javac', '-nowarn', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', SDK, '-d', B + '/cls', *sorted(glob.glob(B + '/gen/**/*.java', recursive=True)), *sorted(glob.glob(H + '/src/**/*.java', recursive=True)))
run('dalvik-exchange', '--dex', '--min-sdk-version=26', f'--output={B}/classes.dex', B + '/cls')
subprocess.run(['aapt', 'add', B + '/raw.apk', 'classes.dex'], cwd=B, check=True, capture_output=True)
run('zipalign', '-f', '-p', '4', B + '/raw.apk', B + '/aligned.apk')
apk = B + '/GasDiary.apk'
run('apksigner', 'sign', '--v1-signing-enabled', 'false', '--ks', key, '--ks-pass', 'file:' + pw, '--out', apk, B + '/aligned.apk')
run('apksigner', 'verify', apk)
data = open(apk, 'rb').read()
out('update.json', json.dumps({'versionCode': code, 'versionName': name, 'url': f'{a.releases}/download/v{name}/GasDiary.apk', 'sha256': hashlib.sha256(data).hexdigest(), 'size': len(data), 'notes': a.notes.strip()}, ensure_ascii=False, indent=1) + '\n')
print(f'{apk}  {name} ({code})  {len(data)} bytes{"  WITH ENTRIES INSIDE: do not publish" if seed else ""}')
