# Sentinelle — common tasks. Python tools run from .venv, Node tools from each package.
PYTHON ?= python3
VENV   := .venv
PY     := $(VENV)/bin/python
PIP    := $(VENV)/bin/pip

.PHONY: help install test lint evaluate up down demo e2e screenshots bench openapi clean

help: ## List the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  make %-12s %s\n", $$1, $$2}'

$(VENV):
	$(PYTHON) -m venv $(VENV)

install: $(VENV) ## Install Python and Node dependencies (pinned)
	$(PIP) install -r agent/requirements-dev.txt -r simulator/requirements-dev.txt -r scripts/requirements.txt
	cd server && npm ci
	cd dashboard && npm ci

test: ## Unit, rule, integration and component tests with coverage
	cd agent && ../$(PY) -m pytest --cov
	cd simulator && ../$(PY) -m pytest --cov
	cd server && npm run test:coverage
	cd dashboard && npm run test:coverage

lint: ## ruff, mypy --strict, eslint and tsc
	cd agent && ../$(VENV)/bin/ruff check . && ../$(VENV)/bin/ruff format --check . && ../$(VENV)/bin/mypy
	cd simulator && ../$(VENV)/bin/ruff check . && ../$(VENV)/bin/ruff format --check . && ../$(VENV)/bin/mypy
	cd server && npm run lint && npm run typecheck
	cd dashboard && npm run lint && npm run typecheck

evaluate: ## Replay the labeled datasets and write docs/evaluation.md (fails under the thresholds)
	cd server && npm run build
	$(PY) simulator/evaluate.py

up: ## Build and start the whole stack (http://127.0.0.1:8080)
	docker compose up --build -d --wait
	@echo "Tableau de bord : http://127.0.0.1:8080 (comptes de démonstration dans .env.example)"

down: ## Stop the stack (volumes kept; use 'docker compose down -v' to erase data)
	docker compose down

demo: ## Write benign traffic and every attack scenario into the running stack
	$(PYTHON) scripts/demo.py

e2e: ## Playwright end-to-end tests against the running stack
	cd dashboard && npx playwright test

screenshots: ## Regenerate docs/screenshots and the demo GIF from a fresh stack
	docker compose down -v
	docker compose up --build -d --wait
	$(PYTHON) scripts/demo.py
	cd dashboard && npx playwright test --config playwright.screenshots.config.ts
	$(PY) scripts/make_gif.py

bench: ## Measure API latency on 100 000 events and ingestion -> WebSocket latency (needs MongoDB)
	cd server && npm run bench

openapi: ## Regenerate docs/api/openapi.yaml from the zod schemas
	cd server && npm run openapi

clean: ## Remove build outputs and caches
	rm -rf server/dist server/coverage dashboard/dist dashboard/coverage dashboard/playwright-report dashboard/test-results
	find . -name __pycache__ -type d -prune -exec rm -rf {} +
