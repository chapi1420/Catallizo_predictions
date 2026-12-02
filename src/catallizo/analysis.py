"""Everything the terminal shows for one ticker, in one JSON-ready dictionary."""

from datetime import date
from functools import lru_cache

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
from catallizo.data import fetch_prices, normalize_ticker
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


def analyze_prices(ticker: str, prices: pd.DataFrame) -> dict:
    features = build_features(prices)
    target = build_target(prices)

    usable = features.notna().all(axis=1)
    X, y = features[usable], target[usable]
    labelled = y.notna()

    probabilities = walk_forward_probabilities(X[labelled], y[labelled])
    final_model = make_model().fit(X[labelled], y[labelled])

    # Today's signal comes from the model trained on all labelled history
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

    # Out-of-sample signals for the history chart and the backtest (unlabelled recent days included)
    history_probabilities = pd.concat(
        [probabilities, pd.Series(final_model.predict_proba(X[~labelled])[:, 1], index=X.index[~labelled])]
    ).dropna()
    signals = to_signals(history_probabilities)
    backtest = run_backtest(prices["close"], signals)
    changes = signal_changes(signals)

    close = prices["close"]
    return {
        "ticker": ticker,
        "name": WATCHLIST.get(ticker, ticker),
        "as_of": close.index[-1].date().isoformat(),
        "price": round(float(close.iloc[-1]), 2),
        "change_1d": round(float(close.iloc[-1] / close.iloc[-2] - 1), 4),
        "signal": {
            "action": to_signal(probability),
            "probability_up": round(probability, 4),
            "horizon_days": HORIZON,
            "buy_threshold": BUY_THRESHOLD,
            "sell_threshold": SELL_THRESHOLD,
        },
        "reasons": reasons,
        "indicators": indicator_readings(features.iloc[-1]),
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
        "evaluation": evaluate(probabilities, y[labelled]),
        "parameters": {
            "model": "Logistic regression, C=0.1",
            "features": len(FEATURES),
            "training_days": int(labelled.sum()),
            "validation": f"Walk-forward, {N_SPLITS} folds, {HORIZON}-day gap",
            "horizon_days": HORIZON,
            "buy_threshold": BUY_THRESHOLD,
            "sell_threshold": SELL_THRESHOLD,
            "trading_cost": TRADING_COST,
        },
    }


@lru_cache(maxsize=64)
def _cached_analysis(ticker: str, day: date) -> dict:
    return analyze_prices(ticker, fetch_prices(ticker))


def analyze(ticker: str) -> dict:
    """Full analysis for a ticker. Cached for the rest of the day."""
    return _cached_analysis(normalize_ticker(ticker), date.today())
