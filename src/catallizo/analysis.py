"""Everything the terminal shows for one ticker, in one JSON-ready dictionary."""

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from catallizo.backtest import run_backtest
from catallizo.config import (
    BUY_THRESHOLD,
    HORIZON,
    N_SPLITS,
    SELL_THRESHOLD,
    TRADING_COST,
    TRADING_DAYS_PER_YEAR,
    WATCHLIST,
)
from catallizo.data import OKX, fetch_prices, normalize_ticker, source_of
from catallizo.features import FEATURES, build_features, build_target
from catallizo.model import explain, make_model, walk_forward_probabilities
from catallizo.signals import BUY, SELL, signal_changes, to_signal, to_signals

PERCENT_FEATURES = {"return_1d", "return_5d", "return_20d", "return_60d", "vs_sma50", "vs_sma200", "volatility_20d"}


def display_value(feature: str, value: float) -> str:
    if feature in PERCENT_FEATURES:
        return f"{value:+.1%}" if feature != "volatility_20d" else f"{value:.1%}"
    if feature == "volume_z":
        return f"{value:+.1f}σ"
    if feature == "macd_histogram":
        return f"{value * 100:+.2f}%"
    if feature == "bollinger_b":
        return f"{value:.2f}"
    return f"{value:.0f}"


def indicator_readings(features_today: pd.Series) -> dict:
    rsi = float(features_today["rsi"])
    macd = float(features_today["macd_histogram"])
    trend = float(features_today["vs_sma200"])
    annual_vol = float(features_today["volatility_20d"] * np.sqrt(TRADING_DAYS_PER_YEAR))
    return {
        "rsi": {
            "value": round(rsi, 1),
            "reading": "Overbought" if rsi >= 70 else "Oversold" if rsi <= 30 else "Neutral",
        },
        "macd": {"value": round(macd * 100, 3), "reading": "Momentum up" if macd > 0 else "Momentum down"},
        "trend": {
            "value": round(trend * 100, 1),
            "reading": "Above 200-day average" if trend > 0 else "Below 200-day average",
        },
        "volatility": {
            "value": round(annual_vol * 100, 1),
            "reading": "Calm" if annual_vol < 0.2 else "Normal" if annual_vol < 0.4 else "Turbulent",
        },
    }


def evaluate(probabilities: pd.Series, target: pd.Series) -> dict:
    """How the out-of-sample predictions did on days whose outcome is known."""
    known = probabilities.notna() & target.notna()
    p, y = probabilities[known], target[known].astype(int)
    signals = p.map(to_signal)
    buys, sells = signals == BUY, signals == SELL
    return {
        "predictions": int(known.sum()),
        "first_date": p.index[0].date().isoformat(),
        "hit_rate": float(((p >= 0.5).astype(int) == y).mean()),
        "always_up_rate": float(y.mean()),
        "roc_auc": float(roc_auc_score(y, p)) if y.nunique() == 2 else None,
        "buy_signals": int(buys.sum()),
        "buy_precision": float(y[buys].mean()) if buys.any() else None,
        "sell_signals": int(sells.sum()),
        "sell_precision": float(1 - y[sells].mean()) if sells.any() else None,
    }


def round_list(values, digits: int = 4) -> list:
    return [None if pd.isna(v) else round(float(v), digits) for v in values]


def model_results(prices: pd.DataFrame) -> dict:
    """Everything that needs the model. Only ever sees complete bars."""
    features = build_features(prices)
    target = build_target(prices)

    usable = features.notna().all(axis=1)
    X, y = features[usable], target[usable]
    labelled = y.notna()

    probabilities = walk_forward_probabilities(X[labelled], y[labelled])
    final_model = make_model().fit(X[labelled], y[labelled])

    # The current signal comes from the model trained on all labelled history
    today = X.iloc[[-1]]
    probability = float(final_model.predict_proba(today)[0, 1])
    contributions = explain(final_model, today)
    reasons = [
        {
            "feature": name,
            "label": FEATURES[name],
            "value": display_value(name, float(today[name].iloc[0])),
            "contribution": round(float(contributions[name]), 4),
        }
        for name in contributions.abs().sort_values(ascending=False).index[:5]
    ]

    # Out-of-sample signals for the chart and the backtest (unlabelled recent days included)
    history_probabilities = pd.concat(
        [probabilities, pd.Series(final_model.predict_proba(X[~labelled])[:, 1], index=X.index[~labelled])]
    ).dropna()
    signals = to_signals(history_probabilities)

    return {
        "probability": probability,
        "reasons": reasons,
        "indicators": indicator_readings(features.iloc[-1]),
        "signals": signals,
        "backtest": run_backtest(prices["close"], signals),
        "evaluation": evaluate(probabilities, y[labelled]),
        "training_days": int(labelled.sum()),
    }


# Model results keyed by the complete bars they were computed from, so they're only
# recomputed when a new day closes (or the history changes)
_model_cache: dict[tuple, dict] = {}


def cached_model_results(ticker: str, complete: pd.DataFrame) -> dict:
    key = (ticker, complete.index[-1], len(complete), round(float(complete["close"].iloc[-1]), 6))
    if key not in _model_cache:
        if len(_model_cache) > 64:
            _model_cache.clear()
        _model_cache[key] = model_results(complete)
    return _model_cache[key]


def analyze_prices(ticker: str, prices: pd.DataFrame) -> dict:
    if "complete" not in prices:
        prices = prices.assign(complete=True)
    complete = prices[prices["complete"].astype(bool)]
    live_bar = bool(len(prices) > len(complete) and not prices["complete"].iloc[-1])
    m = cached_model_results(ticker, complete)

    close = prices["close"]
    last_complete_close = float(complete["close"].iloc[-1])
    price = float(close.iloc[-1])
    reference = last_complete_close if live_bar else float(complete["close"].iloc[-2])
    signals, backtest, changes = m["signals"], m["backtest"], signal_changes(m["signals"])
    source = source_of(ticker)

    return {
        "ticker": ticker,
        "name": WATCHLIST.get(ticker, ticker),
        "source": source,
        "delayed": source != OKX,
        "as_of": complete.index[-1].date().isoformat(),
        "live_bar": live_bar,
        "price": round(price, 2),
        "previous_close": round(reference, 2),
        "change_1d": round(price / reference - 1, 4),
        "signal": {
            "action": to_signal(m["probability"]),
            "probability_up": round(m["probability"], 4),
            "horizon_days": HORIZON,
            "buy_threshold": BUY_THRESHOLD,
            "sell_threshold": SELL_THRESHOLD,
        },
        "reasons": m["reasons"],
        "indicators": m["indicators"],
        "chart": {
            "dates": [d.date().isoformat() for d in close.index],
            "open": round_list(prices["open"], 2),
            "high": round_list(prices["high"], 2),
            "low": round_list(prices["low"], 2),
            "close": round_list(close, 2),
            "volume": [int(v) for v in prices["volume"].fillna(0)],
            "signals": [None if pd.isna(a) else a[0] for a in signals.reindex(close.index)],
            "markers": [
                {"date": d.date().isoformat(), "action": a, "price": round(float(close.loc[d]), 2)}
                for d, a in changes.items()
            ],
        },
        "backtest": {
            "dates": [d.date().isoformat() for d in backtest["dates"]],
            "strategy": round_list(backtest["strategy_equity"]),
            "buy_hold": round_list(backtest["buy_hold_equity"]),
            "strategy_metrics": backtest["strategy"],
            "buy_hold_metrics": backtest["buy_hold"],
        },
        "evaluation": m["evaluation"],
        "parameters": {
            "model": "Logistic regression, C=0.1",
            "features": len(FEATURES),
            "training_days": m["training_days"],
            "validation": f"Walk-forward, {N_SPLITS} folds, {HORIZON}-day gap",
            "horizon_days": HORIZON,
            "buy_threshold": BUY_THRESHOLD,
            "sell_threshold": SELL_THRESHOLD,
            "trading_cost": TRADING_COST,
        },
    }


def analyze(ticker: str, refresh: bool = False) -> dict:
    """Full analysis for a ticker. Prices are cached for a few minutes, model results until a new day closes."""
    ticker = normalize_ticker(ticker)
    return analyze_prices(ticker, fetch_prices(ticker, refresh=refresh))
