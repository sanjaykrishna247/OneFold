#!/usr/bin/env bash
# Sets up OneFold on a Mac. Safe to run again. SQLite for now, so no database server is needed.
set -u
cd "$(dirname "$0")/.."
ok() { printf "\033[32m✓\033[0m %s\n" "$1"; }
bad() { printf "\033[31m✗\033[0m %s\n" "$1"; FAILED=1; }
FAILED=0

if ! command -v brew >/dev/null; then
  bad "Homebrew is missing. Run this yourself (it asks for your password):"
  echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
  exit 1
fi
ok "Homebrew"

PY=""
for v in 3.11 3.12; do
  if command -v "python$v" >/dev/null; then PY="python$v"; break; fi
done
if [ -z "$PY" ]; then brew install python@3.11 && PY=python3.11; fi
ok "Python: $($PY --version)"

[ -d backend/.venv ] || "$PY" -m venv backend/.venv
backend/.venv/bin/pip install -q --upgrade pip && backend/.venv/bin/pip install -q -r backend/requirements.txt && ok "Backend packages" || bad "Backend packages"

NODE_MAJOR=$(node -v 2>/dev/null | sed 's/v\([0-9]*\).*/\1/')
if [ -z "$NODE_MAJOR" ] || [ "$NODE_MAJOR" -lt 20 ]; then brew install node; fi
ok "Node $(node -v)"
(cd frontend && npm install --silent) && ok "Frontend packages" || bad "Frontend packages"

if [ ! -f .env ]; then
  cp .env.example .env
  sed -i '' "s#^DATABASE_URL=.*#DATABASE_URL=sqlite+aiosqlite:///$PWD/storage/startupos.db#" .env
fi
ok ".env"
mkdir -p storage/images
(cd backend && .venv/bin/python -m scripts.migrate) && ok "Database tables and knowledge base" || bad "Database"

if grep -q '^NVIDIA_API_KEY=nvapi-' .env; then
  (cd backend && .venv/bin/python -m scripts.ping_nvidia) && ok "NVIDIA answered" || bad "NVIDIA did not answer. Check the key and model IDs in .env"
else
  echo "• No NVIDIA key yet. The agents use templates until you paste one into .env (free at build.nvidia.com)."
fi

[ "$FAILED" = 0 ] && echo "Next: make dev" || exit 1
