.PHONY: install run report test lint

install:   ## Install the app and dev tools
	pip install -e ".[dev]"

run:       ## Start the dashboard on http://127.0.0.1:8000
	uvicorn catallizo.api:app --reload

report:    ## Print signals and backtests for the watchlist in the terminal
	python -m catallizo

test:      ## Run the tests (no internet needed)
	pytest -q

lint:      ## Check code style
	ruff check src tests
