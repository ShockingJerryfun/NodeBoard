PYTHON ?= python3.11
VENV ?= .venv
PY := $(VENV)/bin/python

.PHONY: setup dev-setup build check test e2e verify run package

setup: $(PY)
	$(PY) -m pip install -r requirements.txt
	npm ci
	$(MAKE) build

$(PY):
	$(PYTHON) -m venv "$(VENV)"

dev-setup: $(PY)
	$(PY) -m pip install -r requirements-quality.txt
	npm ci
	./node_modules/.bin/playwright install chromium

build:
	npm run build

check:
	$(PY) -m ruff check app.py backend tests skills tools
	$(PY) -m ruff format --check app.py backend tests skills tools

test:
	$(PY) -m pytest -q

e2e: build
	PATH="$(abspath $(VENV))/bin:$$PATH" npm run test:e2e

verify: check test e2e

run:
	$(PY) -B app.py

package: build
	$(PY) -B tools/package_release.py
