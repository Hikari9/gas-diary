#!/usr/bin/env python3
"""Builds, signs, checks and publishes a release of the Android app.

  python3 android/release.py make 1.3 --notes "What changed"   test, build and sign into build/
  python3 android/release.py publish 1.3                       upload build/ as release v1.3 (needs gh, signed in as the owner)
  python3 android/release.py check 1.3                         download it like a phone does, with no sign-in, and check it

The signing key stays outside the repo: GASDIARY_KEYSTORE is its file, GASDIARY_KEYPASS a file holding its password.
Phones only accept updates signed with that key, so keep a copy somewhere safe.

When the machine that has the key can't reach GitHub, a second one can build the same file and borrow only the signature:

  python3 android/release.py signature > sig.txt               on the first, after make
  python3 android/release.py attach 1.3 sig.txt --notes "..."  on the second, then publish
"""
import argparse, base64, hashlib, json, lzma, os, re, struct, subprocess, sys, tempfile, urllib.request

H = os.path.dirname(os.path.abspath(__file__)); G = os.path.dirname(H); B = G + '/build'; APK = B + '/GasDiary.apk'; META = B + '/update.json'
REPO = 'Hikari9/gas-diary'; BASE = f'https://github.com/{REPO}/releases'
CERT = '98cbe4dd4899a29a1dc4d349a83da85ff01995136fc767415d9619df36603b55'  # the certificate already on people's phones
PACKAGE = 'com.hikari9.gasdiary'

def sh(*c, **k): return subprocess.run(c, check=True, text=True, stdout=subprocess.PIPE, **k).stdout
def sha(b): return hashlib.sha256(b).hexdigest()
def read(p): return open(p, 'rb').read()

def split(apk):
    """An APK as (contents, signing block, directory, end record). The signature covers everything but its own block."""
    end = apk.rindex(b'PK\5\6'); cd = struct.unpack('<I', apk[end + 16:end + 20])[0]
    assert apk[cd - 16:cd] == b'APK Sig Block 42', 'no signing block'
    start = cd - struct.unpack('<Q', apk[cd - 24:cd - 16])[0] - 8
    return apk[:start], apk[start:cd], apk[cd:end], apk[end:]

def verify(apk, meta, version):
    """Everything the app checks before it installs, plus Android's own signature check."""
    m = json.loads(meta); b = read(apk); info = sh('aapt', 'dump', 'badging', apk)
    name, code = re.search(r"versionName='([^']+)'", info)[1], int(re.search(r"versionCode='(\d+)'", info)[1])
    n = [int(x) for x in version.split('.')] + [0]
    assert name == m['versionName'] == version and code == m['versionCode'] == n[0] * 10000 + n[1] * 100 + n[2], ('version', name, code, m)
    assert f"package: name='{PACKAGE}'" in info, 'package'
    assert len(b) == m['size'] and sha(b) == m['sha256'], 'size or SHA-256'
    assert m['url'] == f'{BASE}/download/v{version}/GasDiary.apk', 'address'
    assert re.findall(r'SHA-256 digest: (\w+)', sh('apksigner', 'verify', '--print-certs', apk))[0] == CERT, 'signed with another key'
    seed = sh('unzip', '-p', apk, 'assets/seed.js')
    assert seed.rstrip().endswith('window.GAS_SEED = {};'), 'has diary entries inside'
    print(f'ok: {version} ({code}), {len(b)} bytes, SHA-256 {sha(b)}, right key, no entries inside')

def make(a):
    sh('npm', 'test', cwd=G)
    sh(sys.executable, H + '/build.py', '--version', a.version, '--notes', a.notes)
    verify(APK, read(META), a.version)

def signature(a):
    apk = read(APK); c, block, d, e = split(apk)
    print(json.dumps({'apk': sha(apk), 'unsigned': sha(c + d), 'block': base64.b64encode(lzma.compress(block, preset=9)).decode()}))

def attach(a):
    sig = json.load(open(a.file)); sh('npm', 'test', cwd=G)
    with tempfile.TemporaryDirectory() as t:
        open(t + '/pw', 'w').write('throwaway')
        sh('keytool', '-genkeypair', '-keystore', t + '/k', '-storetype', 'PKCS12', '-storepass', 'throwaway', '-alias', 't', '-keyalg', 'RSA', '-keysize', '2048', '-dname', 'CN=Throwaway', stderr=subprocess.DEVNULL)
        sh(sys.executable, H + '/build.py', '--version', a.version, '--notes', a.notes, env={**os.environ, 'GASDIARY_KEYSTORE': t + '/k', 'GASDIARY_KEYPASS': t + '/pw'})
    c, _, d, e = split(read(APK)); assert sha(c + d) == sig['unsigned'], 'this machine built a different file'
    block = lzma.decompress(base64.b64decode(sig['block'])); cd = len(c) + len(block)
    apk = c + block + d + e[:16] + struct.pack('<I', cd) + e[20:]; assert sha(apk) == sig['apk'], 'not the file that was signed'
    open(APK, 'wb').write(apk); m = json.loads(read(META)); m['sha256'] = sha(apk); m['size'] = len(apk)
    open(META, 'w', encoding='utf-8').write(json.dumps(m, ensure_ascii=False, indent=1) + '\n')
    verify(APK, read(META), a.version)

def publish(a):
    verify(APK, read(META), a.version); tag = 'v' + a.version; notes = json.loads(read(META))['notes']
    sh('gh', 'release', 'create', tag, '-R', REPO, '--draft', '--title', a.version, '--notes', notes, APK, META)  # a draft until both files are up
    sh('gh', 'release', 'edit', tag, '-R', REPO, '--draft=false', '--latest'); check(a)

def check(a):
    get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'GasDiary'}), timeout=60).read()
    meta = get(BASE + '/latest/download/update.json')
    with tempfile.TemporaryDirectory() as t:
        open(t + '/a.apk', 'wb').write(get(json.loads(meta)['url'])); verify(t + '/a.apk', meta, a.version)

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); s = p.add_subparsers(dest='do', required=True)
for n in ('make', 'publish', 'check', 'signature', 'attach'):
    q = s.add_parser(n)
    if n != 'signature': q.add_argument('version', type=lambda v: v.lstrip('v'))
    if n == 'attach': q.add_argument('file')
    if n in ('make', 'attach'): q.add_argument('--notes', required=True)
a = p.parse_args(); globals()[a.do](a)
