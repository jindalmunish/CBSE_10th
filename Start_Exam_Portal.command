#!/bin/zsh
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "Virtual environment not found. Running setup first..."
  ./setup.command
fi

# Automatically terminate any previous portal instance on port 8000
lsof -ti:8000 | xargs kill -9 2>/dev/null || true

source .venv/bin/activate
cd portal

# Open browser after a short delay
(sleep 1.5 && open "http://127.0.0.1:8000") &

echo "Starting CBSE Class 10 Exam Prep Portal at http://127.0.0.1:8000 ..."
uvicorn server:app --host 127.0.0.1 --port 8000
