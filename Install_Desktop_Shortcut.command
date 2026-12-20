#!/bin/zsh
set -e
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_PATH="$HOME/Desktop/CBSE 10th Exam Portal.app"

echo "Creating silent Desktop App Shortcut at: $APP_PATH"
rm -rf "$APP_PATH"

osacompile -o "$APP_PATH" -e "
do shell script \"if ! /usr/sbin/lsof -ti:8000 >/dev/null 2>&1; then cd '$REPO_DIR/portal' && nohup '$REPO_DIR/.venv/bin/uvicorn' server:app --host 127.0.0.1 --port 8000 --reload >/tmp/cbse10_portal.log 2>&1 & for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do if /usr/sbin/lsof -ti:8000 >/dev/null 2>&1; then break; fi; sleep 0.25; done; fi; open 'http://127.0.0.1:8000'\"
"

echo ""
echo "Done! 'CBSE 10th Exam Portal' is now on your Desktop."
echo "First time you double-click it, click 'Allow' if macOS asks for Documents folder access."
read -k 1 "?Press any key to close..."
