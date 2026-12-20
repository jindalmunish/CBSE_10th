#!/bin/zsh
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "Virtual environment not found. Running setup first..."
  ./setup.command
fi

source .venv/bin/activate
cd portal

# Open browser after a short delay
(sleep 1.5 && open "http://127.0.0.1:8000") &

echo "Starting CBSE Class 10 Exam Prep Portal at http://127.0.0.1:8000 ..."
echo "Press Ctrl+C in this window to stop the server."
uvicorn server:app --host 127.0.0.1 --port 8000
