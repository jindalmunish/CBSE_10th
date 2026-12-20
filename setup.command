#!/bin/zsh
set -e
cd "$(dirname "$0")"

echo "=== CBSE Class 10 Exam Prep Portal — One-Time Setup ==="
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r portal/requirements.txt

if [ ! -f .env ]; then
  cp .env.example .env
  echo ""
  echo "Created .env file. IMPORTANT: Open .env and paste your GEMINI_API_KEY!"
fi

echo ""
echo "Setup complete! You can now double-click Start_Exam_Portal.command anytime."
read -k 1 "?Press any key to close..."
