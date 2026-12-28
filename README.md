# Gas diary

A phone-first fuel log: log a fill-up in a few taps, or paste a line of shorthand, and see spend, km per litre and prices.

- `web/`: the page. `engine.js` has all the maths and CSV handling and no DOM; `app.js` is the screen.
- `android/`: the Android app. It wraps the same page, keeps the diary in one file on the phone, and adds two widgets and the updater.
- `test/`: tests with made-up entries.

**Never commit diary data or the signing key.** The key is kept outside the repo. Without it, phones can't be updated any more.

## Release a new version

Releases are built by hand, with one script. It tests, builds, signs, checks and uploads:

```
bash android/setup.sh                                          # once, on Ubuntu 24.04
export GASDIARY_KEYSTORE=/path/to/key GASDIARY_KEYPASS=/path/to/password-file
python3 android/release.py make 1.3 --notes "What changed"
python3 android/release.py publish 1.3
```

The version has to be higher than the last one. `python3 android/release.py --help` covers the rest, including building on a machine that doesn't have the key.

## How phones update

The app looks at `releases/latest/download/update.json` when it is opened and about every six hours. It downloads a newer version, checks its size, SHA-256, app id, version and signing certificate, and then hands it to Android.

- Android 12 and later normally install it with no tap, while the app isn't open. If Android wants a tap, a notification says so.
- Android 8 to 11 always ask for a tap.
- Android needs "Install unknown apps" switched on once for Gas diary.

The app carries no GitHub credentials, so the releases have to stay public. The diary is never sent anywhere.

## Test it

`npm test` covers the maths, the CSV files and the update feed. `test/phone.sh 35` runs real updates on an Android emulator, on a machine that can host one.
