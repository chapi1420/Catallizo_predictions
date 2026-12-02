import numpy as np

from catallizo.features import FEATURES, build_features, build_target


def test_feature_columns(prices):
    assert list(build_features(prices).columns) == list(FEATURES)


def test_features_never_look_into_the_future(prices):
    """Changing prices after day t must not change the features on day t."""
    t = 800
    original = build_features(prices).iloc[: t + 1]
    changed = prices.copy()
    changed.iloc[t + 1 :, :] *= 3
    assert np.allclose(build_features(changed).iloc[: t + 1], original, equal_nan=True)


def test_target_compares_with_close_five_days_later(prices):
    target = build_target(prices, horizon=5)
    close = prices["close"]
    for i in [0, 100, 500]:
        assert target.iloc[i] == float(close.iloc[i + 5] > close.iloc[i])


def test_last_days_have_no_target_yet(prices):
    target = build_target(prices, horizon=5)
    assert target.iloc[-5:].isna().all()
    assert target.iloc[:-5].notna().all()
