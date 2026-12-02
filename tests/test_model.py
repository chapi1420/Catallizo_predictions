import numpy as np

from catallizo.features import build_features, build_target
from catallizo.model import explain, make_model, walk_forward_probabilities


def dataset(prices):
    X = build_features(prices)
    y = build_target(prices)
    keep = X.notna().all(axis=1) & y.notna()
    return X[keep], y[keep]


def test_walk_forward_skips_the_first_training_block(prices):
    X, y = dataset(prices)
    p = walk_forward_probabilities(X, y, n_splits=5, gap=5)
    first_test = len(X) // 6  # TimeSeriesSplit: first block is training only
    assert p.iloc[: first_test - 5].isna().all()
    assert p.iloc[-100:].notna().all()
    assert p.dropna().between(0, 1).all()


def test_walk_forward_uses_only_earlier_data(prices, monkeypatch):
    """Every model is fitted on dates strictly before the block it predicts."""
    X, y = dataset(prices)
    fitted_until = []
    original_fit = make_model().fit.__func__

    def recording_fit(self, X_train, y_train):
        fitted_until.append(X_train.index.max())
        return original_fit(self, X_train, y_train)

    monkeypatch.setattr("sklearn.pipeline.Pipeline.fit", recording_fit)
    p = walk_forward_probabilities(X, y, n_splits=4, gap=5)
    predicted_blocks = np.array_split(p.dropna().index, 4)
    assert len(fitted_until) == len(predicted_blocks)
    for last_train_day, block in zip(fitted_until, predicted_blocks, strict=True):
        assert last_train_day < block.min()


def test_explanation_adds_up_to_the_prediction(prices):
    X, y = dataset(prices)
    model = make_model().fit(X, y)
    row = X.iloc[[-1]]
    logit = explain(model, row).sum() + model.named_steps["classifier"].intercept_[0]
    assert abs(1 / (1 + np.exp(-logit)) - model.predict_proba(row)[0, 1]) < 1e-9
