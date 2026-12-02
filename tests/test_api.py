import pytest
from fastapi.testclient import TestClient

from catallizo import analysis
from catallizo.api import app
from catallizo.data import TickerNotFoundError
from tests.conftest import make_prices


@pytest.fixture
def client(monkeypatch):
    def fake_fetch(ticker, refresh=False):
        if ticker == "NOPE":
            raise TickerNotFoundError("No price data found for 'NOPE'")
        return make_prices(seed=len(ticker))

    monkeypatch.setattr(analysis, "fetch_prices", fake_fetch)
    analysis._model_cache.clear()
    return TestClient(app)


def test_watchlist(client):
    tickers = [item["ticker"] for item in client.get("/api/watchlist").json()]
    assert "AAPL" in tickers


def test_analysis_has_everything_the_dashboard_needs(client):
    body = client.get("/api/analysis/aapl").json()
    assert body["ticker"] == "AAPL"
    assert body["signal"]["action"] in {"BUY", "SELL", "HOLD"}
    assert 0 <= body["signal"]["probability_up"] <= 1
    assert len(body["reasons"]) == 5
    chart = body["chart"]
    columns = ("dates", "open", "high", "low", "close", "volume", "signals")
    assert {len(chart[k]) for k in columns} == {len(chart["dates"])}
    assert len(body["backtest"]["dates"]) == len(body["backtest"]["strategy"])
    assert 0 <= body["evaluation"]["hit_rate"] <= 1
    assert set(body["indicators"]) == {"rsi", "macd", "trend", "volatility"}
    assert body["parameters"]["horizon_days"] == body["signal"]["horizon_days"]


def test_quote(client, monkeypatch):
    monkeypatch.setattr(
        "catallizo.api.get_quote",
        lambda t: {"ticker": t, "price": 101.5, "source": "OKX", "delayed": False, "time": None},
    )
    assert client.get("/api/quote/BTC-USDT").json()["price"] == 101.5


def test_quote_source_down_is_502(client, monkeypatch):
    def broken(ticker):
        raise OSError("network")

    monkeypatch.setattr("catallizo.api.get_quote", broken)
    assert client.get("/api/quote/BTC-USDT").status_code == 502


def test_unknown_ticker_is_404(client):
    assert client.get("/api/analysis/NOPE").status_code == 404


def test_invalid_ticker_is_404(client):
    assert client.get("/api/analysis/bad%20ticker").status_code == 404


def test_dashboard_and_static_files(client):
    assert "<title>Catallizo</title>" in client.get("/").text
    assert client.get("/static/app.js").status_code == 200
