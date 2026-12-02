"""The prediction model, walk-forward evaluation, and per-signal explanations."""

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from catallizo.config import HORIZON, N_SPLITS


def make_model() -> Pipeline:
    """Logistic regression with strong regularisation: simple, fast, and explainable."""
    return Pipeline([("scale", StandardScaler()), ("classifier", LogisticRegression(C=0.1, solver="liblinear"))])


def walk_forward_probabilities(
    X: pd.DataFrame, y: pd.Series, n_splits: int = N_SPLITS, gap: int = HORIZON
) -> pd.Series:
    """Out-of-sample probability that the price goes up, for every day after the first training block.

    Each block is predicted by a model trained only on earlier days. The `gap` drops the days
    just before each block, whose targets would overlap with the block being predicted.
    Days in the first training block get NaN.
    """
    probabilities = pd.Series(np.nan, index=X.index)
    for train_idx, test_idx in TimeSeriesSplit(n_splits=n_splits, gap=gap).split(X):
        model = make_model().fit(X.iloc[train_idx], y.iloc[train_idx])
        probabilities.iloc[test_idx] = model.predict_proba(X.iloc[test_idx])[:, 1]
    return probabilities


def explain(model: Pipeline, row: pd.DataFrame) -> pd.Series:
    """How much each feature pushes today's prediction up (+) or down (-), in log-odds.

    For logistic regression this is exact: coefficient x standardised feature value.
    """
    scaled = model.named_steps["scale"].transform(row)[0]
    coefficients = model.named_steps["classifier"].coef_[0]
    return pd.Series(scaled * coefficients, index=row.columns)
