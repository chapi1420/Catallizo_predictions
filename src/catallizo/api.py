"""Web server: the JSON API and the trading terminal.

Run with:  uvicorn catallizo.api:app --reload
Open:      http://127.0.0.1:8000
"""

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from catallizo.analysis import analyze
from catallizo.config import PROJECT_ROOT, WATCHLIST
from catallizo.data import TickerNotFoundError, get_quote

WEB_DIR = PROJECT_ROOT / "web"

app = FastAPI(
    title="Catallizo Predictions",
    description=(
        "BUY / SELL / HOLD signals from price history, with an honest backtest. "
        "Crypto prices from OKX (real time), everything else from Yahoo Finance (delayed). Not financial advice."
    ),
    version="1.0.0",
)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/api/watchlist")
def watchlist() -> list[dict]:
    return [{"ticker": ticker, "name": name} for ticker, name in WATCHLIST.items()]


@app.get("/api/analysis/{ticker}")
def analysis(ticker: str, refresh: bool = False) -> dict:
    try:
        return analyze(ticker, refresh=refresh)
    except TickerNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        # e.g. a newly listed stock without enough history for the 200-day average
        raise HTTPException(status_code=422, detail=f"Not enough price history to analyse {ticker.upper()}") from error


@app.get("/api/quote/{ticker}")
def quote(ticker: str) -> dict:
    """Latest price: real time from OKX for crypto, delayed from Yahoo Finance for everything else."""
    try:
        return get_quote(ticker)
    except TickerNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except Exception as error:  # network problems upstream
        raise HTTPException(status_code=502, detail="Price source unavailable") from error


@app.get("/", include_in_schema=False)
def dashboard() -> FileResponse:
    return FileResponse(WEB_DIR / "index.html")


app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")
