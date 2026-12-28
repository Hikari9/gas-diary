#!/usr/bin/env bash
# Build tools for the Android app, from Ubuntu's own packages.
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y -qq aapt apksigner zipalign dalvik-exchange libandroid-23-java libandroid-json-org-java > /dev/null
npm ci --silent
