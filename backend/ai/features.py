"""Feature engineering for time-ordered TDS trend analysis and prediction."""

from __future__ import annotations

from typing import List, Tuple
import numpy as np


def compute_rolling_stats(values: List[float], window: int = 8) -> Tuple[float, float, float]:
    """Return (rolling_mean, linear_slope_per_step, volatility_std)."""
    arr = np.asarray(values[-window:], dtype=float)
    mean = float(np.mean(arr))
    std = float(np.std(arr, ddof=0)) if len(arr) > 1 else 0.0
    if len(arr) >= 2:
        x = np.arange(len(arr), dtype=float)
        slope = float(np.polyfit(x, arr, 1)[0])
    else:
        slope = 0.0
    return round(mean, 2), round(slope, 3), round(std, 2)


def build_lag_features(series: List[float], lags: int = 4) -> Tuple[np.ndarray, np.ndarray]:
    """
    Build lag + rolling-mean features strictly from past values to prevent leakage.
    For index t >= lags:
      X[t] = [y[t-1], y[t-2], ..., y[t-lags], mean(y[t-lags:t]), y[t-1]-y[t-2]]
      y[t] = series[t]
    """
    arr = np.asarray(series, dtype=float)
    X_list = []
    y_list = []
    for t in range(lags, len(arr)):
        past = arr[t - lags : t]
        lag_feats = list(past[::-1])  # t-1, t-2, ...
        roll_mean = float(np.mean(past))
        diff1 = float(arr[t - 1] - arr[t - 2]) if lags >= 2 else 0.0
        X_list.append(lag_feats + [roll_mean, diff1])
        y_list.append(float(arr[t]))
    return np.asarray(X_list, dtype=float), np.asarray(y_list, dtype=float)


def build_next_feature_vector(series: List[float], lags: int = 4) -> np.ndarray:
    arr = np.asarray(series[-lags:], dtype=float)
    lag_feats = list(arr[::-1])
    roll_mean = float(np.mean(arr))
    diff1 = float(arr[-1] - arr[-2]) if len(arr) >= 2 else 0.0
    return np.asarray([lag_feats + [roll_mean, diff1]], dtype=float)
