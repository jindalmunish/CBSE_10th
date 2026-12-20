#!/bin/zsh
set -e
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_PATH="$HOME/Desktop/CBSE 10th Exam Portal.app"

echo "Creating silent Desktop App Shortcut at: $APP_PATH"
mkdir -p "$APP_PATH/Contents/MacOS"

cat > "$APP_PATH/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIdentifier</key>
  <string>com.cbse10.examportal</string>
  <key>CFBundleName</key>
  <string>CBSE 10th Exam Portal</string>
  <key>CFBundleVersion</key>
  <string>1.0</string>
</dict>
</plist>
EOF

cat > "$APP_PATH/Contents/MacOS/launch" <<EOF
#!/bin/zsh
REPO_DIR="$REPO_DIR"
if ! lsof -ti:8000 >/dev/null 2>&1; then
  cd "\$REPO_DIR/portal"
  nohup "\$REPO_DIR/.venv/bin/uvicorn" server:app --host 127.0.0.1 --port 8000 --reload >/tmp/cbse10_portal.log 2>&1 &
  for i in {1..20}; do
    if lsof -ti:8000 >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done
fi
open "http://127.0.0.1:8000"
EOF

chmod +x "$APP_PATH/Contents/MacOS/launch"

echo ""
echo "Done! 'CBSE 10th Exam Portal' is now on your Desktop."
echo "Double-clicking it will open the browser directly with NO Terminal window!"
read -k 1 "?Press any key to close..."
