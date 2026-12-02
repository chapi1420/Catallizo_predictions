import pandas as pd

from catallizo import analysis


def test_live_bar_never_reaches_the_model(prices):
    complete = prices.assign(complete=True)
    live_row = complete.iloc[[-1]].copy()
    live_row.index = [complete.index[-1] + pd.offsets.BDay()]
    live_row[["open", "high", "low", "close"]] = live_row["close"].iloc[0] * 1.5  # a wild intraday move
    live_row["complete"] = False
    with_live = pd.concat([complete, live_row])

    analysis._model_cache.clear()
    without = analysis.analyze_prices("TEST", complete)
    analysis._model_cache.clear()
    result = analysis.analyze_prices("TEST", with_live)

    assert result["live_bar"] is True
    assert result["signal"] == without["signal"]
    assert result["as_of"] == without["as_of"]
    assert result["price"] == round(float(live_row["close"].iloc[0]), 2)
    assert result["previous_close"] == round(float(complete["close"].iloc[-1]), 2)
    assert result["change_1d"] == 0.5
    assert len(result["chart"]["dates"]) == len(with_live)
    assert result["chart"]["signals"][-1] is None


def test_model_results_are_reused_until_a_new_day_closes(prices, monkeypatch):
    calls = []
    original = analysis.model_results
    monkeypatch.setattr(analysis, "model_results", lambda p: calls.append(len(p)) or original(p))
    analysis._model_cache.clear()
    data = prices.assign(complete=True)
    analysis.analyze_prices("TEST", data)
    analysis.analyze_prices("TEST", data)
    analysis.analyze_prices("TEST", data.iloc[:-1])
    assert calls == [len(data), len(data) - 1]
