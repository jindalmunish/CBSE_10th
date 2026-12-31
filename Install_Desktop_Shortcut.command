#!/bin/zsh
set -e
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_PATH="$HOME/Desktop/CBSE 10th Exam Portal.app"

echo "Creating silent Desktop App Shortcut at: $APP_PATH"
rm -rf "$APP_PATH"

osacompile -o "$APP_PATH" -e "
do shell script \"if ! /usr/sbin/lsof -ti:8000 >/dev/null 2>&1; then cd '$REPO_DIR/portal' && nohup '$REPO_DIR/.venv/bin/uvicorn' server:app --host 127.0.0.1 --port 8000 --reload >/tmp/cbse10_portal.log 2>&1 & for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do if /usr/sbin/lsof -ti:8000 >/dev/null 2>&1; then break; fi; sleep 0.25; done; fi; open 'http://127.0.0.1:8000'\"
"

# Install daily 9:30 PM background GitHub sync LaunchAgent
PLIST_PATH="$HOME/Library/LaunchAgents/com.cbse10.dailysync.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.cbse10.dailysync</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-c</string>
    <string>cd "$REPO_DIR" &amp;&amp; git add data materials/student_uploads &amp;&amp; (git commit -m "Daily auto-sync" || true) &amp;&amp; git pull --rebase --autostash &amp;&amp; git push origin main</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>21</integer>
    <key>Minute</key>
    <integer>30</integer>
  </dict>
</dict>
</plist>
EOF
launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH" 2>/dev/null || true

echo ""
echo "Done! 'CBSE 10th Exam Portal' is on your Desktop, and daily 9:30 PM GitHub sync is enabled."
echo "First time you double-click it, click 'Allow' if macOS asks for Documents folder access."
read -k 1 "?Press any key to close..."
