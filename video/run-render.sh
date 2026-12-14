#!/bin/bash
# Records the video with headless Chrome. Needs: python -I video/serve.py <voltark folder> 8766 running.
cd "$(dirname "$0")/.."
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
PROF="${TEMP:-/tmp}/voltark-video-profile"
rm -f video/VoltArk-video.mp4 video/VoltArk-video.webm
"$CH" --headless=new --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --user-data-dir="$PROF" --window-size=1280,800 "http://127.0.0.1:8766/video/render.html?auto=1" >/dev/null 2>&1 &
PID=$!
for i in $(seq 1 300); do
  sleep 2
  if ls video/VoltArk-video.* >/dev/null 2>&1; then sleep 4; break; fi
done
kill $PID 2>/dev/null
ls -la video/VoltArk-video.* 2>/dev/null || echo "no video written"
