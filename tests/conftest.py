import numpy as np
import pandas as pd
import pytest


def make_prices(days: int = 1500, seed: int = 0, drift: float = 0.0004) -> pd.DataFrame:
    """A random-walk stock: realistic enough for the pipeline, no network needed."""
    rng = np.random.default_rng(seed)
    returns = rng.normal(drift, 0.015, days)
    close = 100 * np.exp(np.cumsum(returns))
    index = pd.bdate_range("2019-01-01", periods=days, name="date")
    return pd.DataFrame(
        {
            "open": close * (1 + rng.normal(0, 0.003, days)),
            "high": close * 1.01,
            "low": close * 0.99,
            "close": close,
            "volume": rng.integers(1_000_000, 5_000_000, days).astype(float),
        },
        index=index,
    )


@pytest.fixture
def prices() -> pd.DataFrame:
    return make_prices()
