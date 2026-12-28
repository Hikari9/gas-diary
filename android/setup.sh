#!/usr/bin/env bash
# Build tools for the Android app, from Ubuntu 24.04's own packages, and the fonts from npm.
set -euo pipefail
cd "$(dirname "$0")/.."
sudo apt-get update -qq
sudo apt-get install -y -qq aapt apksigner zipalign dalvik-exchange libandroid-23-java libandroid-json-org-java openjdk-21-jdk-headless > /dev/null
npm ci --silent
