# Gas diary

A phone-first fuel log: log a fill-up in a few taps, or paste a line of shorthand, and see spend, km per litre and prices.

- `web/`: the page. `engine.js` has all the maths and CSV handling and no DOM; `app.js` is the screen.
- `android/`: the Android app. It wraps the same page, keeps the diary in one file on the phone, and adds two widgets and the updater.
- `test/`: tests with made-up entries.

**Never commit diary data or the signing key.** The key lives in the repo's Actions secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`), with a copy kept outside the repo. Losing it means phones can't be updated any more.

## Release a new version

1. Merge the change to `main`.
2. On GitHub, open **Releases**, **Draft a new release**, and create a tag like `v1.3`, higher than the last one.
3. Write a line on what changed and press **Publish release**.

`release.yml` tests, builds, signs and attaches `GasDiary.apk` and `update.json` in a few minutes.

## How phones update

The app looks at `releases/latest/download/update.json` when it is opened and about every six hours. It downloads a newer version, checks its size, SHA-256, app id, version and signing certificate, and then hands it to Android.

- Android 12 and later normally install it with no tap, while the app isn't open. If Android wants a tap, a notification says so.
- Android 8 to 11 always ask for a tap.
- Android needs "Install unknown apps" switched on once for Gas diary.

The releases have to be public for this to work, because the app carries no GitHub credentials. The diary is never sent anywhere.

## Build it yourself

`sudo apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java libandroid-json-org-java`, a JDK, then `npm ci`, `npm test` and `python3 android/build.py --version 1.3`.
