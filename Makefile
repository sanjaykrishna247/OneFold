# OneFold. Run `make setup` once, then `make dev`.
PY := backend/.venv/bin/python

.PHONY: setup migrate ingest models password stop dev backend frontend test

setup:
	bash scripts/setup_mac.sh

migrate:
	cd backend && .venv/bin/python -m scripts.migrate

ingest:
	cd backend && .venv/bin/python -m scripts.ingest_knowledge

models:
	cd backend && .venv/bin/python -m scripts.list_models

password:
	cd backend && .venv/bin/python -m scripts.set_password

stop:
	@lsof -ti :8000 -ti :5173 | xargs kill 2>/dev/null; sleep 1; lsof -ti :8000 -ti :5173 | xargs kill -9 2>/dev/null; echo "OneFold stopped."

backend:
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000 --timeout-graceful-shutdown 3

frontend:
	cd frontend && npm run dev

dev:
	@if lsof -ti :8000 >/dev/null; then echo "Port 8000 is busy: OneFold is probably already running. Stop it with: make stop"; exit 1; fi
	@echo "Backend on http://localhost:8000, app on http://localhost:5173"
	@trap 'kill 0' INT TERM; (cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000 --timeout-graceful-shutdown 3) & (cd frontend && npm run dev) & wait

test:
	cd backend && .venv/bin/python -m pytest -q
	cd frontend && npm test
