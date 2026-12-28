#!/usr/bin/env bash
# Builds the test versions, starts an emulator and runs test/phone.py. Needs an Ubuntu machine with the Android SDK, its licence accepted, and hardware virtualization.
set -euo pipefail
cd "$(dirname "$0")/.."
API="${1:-35}"; export PHONE_DIR="${PHONE_DIR:-$PWD/build-phone}"; rm -rf "$PHONE_DIR"; mkdir -p "$PHONE_DIR/keys"
K="$PHONE_DIR/keys"
for k in a b; do echo "test-key-$k" > "$K/$k.pass"; keytool -genkeypair -keystore "$K/$k.p12" -storetype PKCS12 -storepass:file "$K/$k.pass" -alias t -keyalg RSA -keysize 2048 -validity 100 -dname "CN=Test $k" 2>/dev/null; done
node -p 'JSON.stringify(require("./test/sample.js"))' > "$PHONE_DIR/sample.json"
make_one() { # folder version key [seed]
  GASDIARY_KEYSTORE="$K/$3.p12" GASDIARY_KEYPASS="$K/$3.pass" python3 android/build.py --version "$2" --notes "Test release." --releases http://10.0.2.2:8000 ${4:+--seed "$4"}
  mkdir -p "$PHONE_DIR/$1"; cp build/GasDiary.apk build/update.json "$PHONE_DIR/$1/"; }
make_one 9.0 9.0 a "$PHONE_DIR/sample.json"; make_one 9.1 9.1 a; make_one tampered 9.2 a; make_one otherkey 9.2 b; make_one 9.3 9.3 a
printf 'x' | dd of="$PHONE_DIR/tampered/GasDiary.apk" bs=1 seek=5000 conv=notrunc 2>/dev/null
[ "${BUILD_ONLY:-}" ] && exit 0
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
IMG="system-images;android-$API;google_apis;x86_64"
sdkmanager --install emulator platform-tools "$IMG" < /dev/null > /dev/null
echo no | avdmanager create avd -f -n t -k "$IMG" -d pixel_6 > /dev/null
emulator -avd t -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot -memory 3072 > "$PHONE_DIR/emulator.log" 2>&1 &
adb wait-for-device; timeout 300 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 3; done'
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0; sleep 15
python3 test/phone.py
