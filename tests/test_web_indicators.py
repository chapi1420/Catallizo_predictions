"""The chart computes indicators in JavaScript (web/indicators.js). They must match the Python ones."""

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from catallizo import indicators
from tests.conftest import make_prices

WEB = Path(__file__).resolve().parents[1] / "web"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")


def run_js(close: list[float]) -> dict:
    script = f"""
    const m = await import({json.dumps((WEB / "indicators.js").as_uri())});
    const c = {json.dumps(close)};
    const macd = m.macd(c);
    const boll = m.bollinger(c);
    const out = {{ rsi: m.rsi(c), macd: macd.macd, signal: macd.signal, upper: boll.upper, sma50: m.sma(c, 50) }};
    console.log(JSON.stringify(out));
    """
    result = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def test_javascript_indicators_match_python():
    close = make_prices(days=400).reset_index(drop=True)["close"]
    js = run_js(close.round(6).tolist())
    close = close.round(6)
    macd = indicators.macd(close)
    expected = {
        "rsi": indicators.rsi(close),
        "macd": macd["macd"],
        "signal": macd["signal"],
        "upper": close.rolling(20).mean() + 2 * close.rolling(20).std(),
        "sma50": close.rolling(50).mean(),
    }
    for name, series in expected.items():
        got = np.array([np.nan if v is None else v for v in js[name]], dtype=float)
        valid = ~np.isnan(got) & series.notna().to_numpy()
        assert valid[-100:].all(), name
        assert np.allclose(got[valid], series.to_numpy()[valid], rtol=1e-9, atol=1e-9), name
