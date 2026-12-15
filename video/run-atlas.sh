#!/bin/bash
# Records the VoltArk Atlas video with headless Chrome. Needs: python -I video/serve.py <voltark folder> 8766 running.
cd "$(dirname "$0")/.."
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
PROF="${TEMP:-/tmp}/voltark-atlas-video-profile"
rm -f video/VoltArk-Atlas-video.mp4 video/VoltArk-Atlas-video.webm
"$CH" --headless=new --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --user-data-dir="$PROF" --window-size=1280,800 "http://127.0.0.1:8766/video/atlas.html?auto=1" >/dev/null 2>&1 &
PID=$!
for i in $(seq 1 400); do
  sleep 2
  if ls video/VoltArk-Atlas-video.* >/dev/null 2>&1; then sleep 4; break; fi
done
kill $PID 2>/dev/null
# Chrome writes a fragmented MP4 with no index; rewrite it so every player can show the length and seek
if [ -f video/VoltArk-Atlas-video.mp4 ]; then node tools/remux-mp4.js video/VoltArk-Atlas-video.mp4 video/VoltArk-Atlas-video.tmp.mp4 && mv -f video/VoltArk-Atlas-video.tmp.mp4 video/VoltArk-Atlas-video.mp4; fi
ls -la video/VoltArk-Atlas-video.* 2>/dev/null || echo "no video written"
