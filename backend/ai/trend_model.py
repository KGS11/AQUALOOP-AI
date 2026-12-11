"""TDS trend prediction with time-ordered validation and uncertainty intervals.

Uses scikit-learn Ridge when loadable; transparently falls back to exact
closed-form NumPy Ridge regression if Windows Application Control blocks
scikit-learn's unsigned .pyd binaries.
"""

from __future__ import annotations

from typing import Dict, List, Optional, Tuple
import numpy as np

from backend.ai.features import build_lag_features, build_next_feature_vector, compute_rolling_stats

_SKLEARN_RIDGE = None
try:
    from sklearn.linear_model import Ridge as _SklearnRidge  # type: ignore
    _SKLEARN_RIDGE = _SklearnRidge
except Exception:
    _SKLEARN_RIDGE = None


def _fit_predict_ridge(
    X_train: np.ndarray, y_train: np.ndarray, X_eval: np.ndarray, alpha: float = 2.0
) -> Tuple[np.ndarray, str]:
    if _SKLEARN_RIDGE is not None:
        model = _SKLEARN_RIDGE(alpha=alpha)
        model.fit(X_train, y_train)
        return model.predict(X_eval), "scikit-learn Ridge"

    # Exact closed-form Ridge with unpenalised intercept: w = (X^T X + alpha * I)^-1 X^T y
    ones_tr = np.ones((X_train.shape[0], 1), dtype=float)
    X_tr_b = np.hstack([X_train, ones_tr])
    reg = np.eye(X_tr_b.shape[1], dtype=float) * alpha
    reg[-1, -1] = 0.0  # Do not penalise intercept
    w = np.linalg.solve(X_tr_b.T @ X_tr_b + reg, X_tr_b.T @ y_train)

    ones_ev = np.ones((X_eval.shape[0], 1), dtype=float)
    X_ev_b = np.hstack([X_eval, ones_ev])
    return X_ev_b @ w, "numpy Ridge (sklearn DLL blocked fallback)"


def predict_tds_trend(
    valid_tds_series: List[float],
    min_samples: int = 12,
    lags: int = 4,
) -> Dict[str, Optional[float] | str | int]:
    if not valid_tds_series:
        return {
            "trend_mean_tds": None,
            "trend_slope_tds_per_step": None,
            "trend_volatility_tds": None,
            "predicted_tds_next": None,
            "prediction_lower": None,
            "prediction_upper": None,
            "prediction_status": "INSUFFICIENT_DATA",
            "model_engine": "scikit-learn Ridge" if _SKLEARN_RIDGE else "numpy Ridge (sklearn DLL blocked fallback)",
            "validation_mae": None,
            "validation_rmse": None,
            "validation_samples": 0,
        }

    mean_tds, slope_tds, vol_tds = compute_rolling_stats(valid_tds_series, window=8)

    if len(valid_tds_series) < min_samples:
        return {
            "trend_mean_tds": mean_tds,
            "trend_slope_tds_per_step": slope_tds,
            "trend_volatility_tds": vol_tds,
            "predicted_tds_next": None,
            "prediction_lower": None,
            "prediction_upper": None,
            "prediction_status": "INSUFFICIENT_DATA",
            "model_engine": "scikit-learn Ridge" if _SKLEARN_RIDGE else "numpy Ridge (sklearn DLL blocked fallback)",
            "validation_mae": None,
            "validation_rmse": None,
            "validation_samples": 0,
        }

    X, y = build_lag_features(valid_tds_series, lags=lags)
    # Strict time-ordered split (first 75% train, last 25% out-of-sample test)
    split_idx = max(4, int(len(X) * 0.75))
    X_train, y_train = X[:split_idx], y[:split_idx]
    X_test, y_test = X[split_idx:], y[split_idx:]

    if len(X_test) == 0:
        X_test, y_test = X[-2:], y[-2:]

    test_preds, engine_name = _fit_predict_ridge(X_train, y_train, X_test, alpha=2.0)
    residuals = y_test - test_preds
    mae = float(np.mean(np.abs(residuals)))
    rmse = float(np.sqrt(np.mean(residuals ** 2)))

    # Refit on all available historical lag rows to forecast t+1
    X_next = build_next_feature_vector(valid_tds_series, lags=lags)
    next_pred_arr, _ = _fit_predict_ridge(X, y, X_next, alpha=2.0)
    next_pred = max(0.0, float(next_pred_arr[0]))

    # Uncertainty interval via out-of-sample residual quantiles (90% empirical band)
    q_low = float(np.quantile(residuals, 0.05))
    q_high = float(np.quantile(residuals, 0.95))
    half_band = max(abs(q_low), abs(q_high), rmse * 1.28, 5.0)
    pred_low = max(0.0, next_pred - half_band)
    pred_high = next_pred + half_band

    return {
        "trend_mean_tds": mean_tds,
        "trend_slope_tds_per_step": slope_tds,
        "trend_volatility_tds": vol_tds,
        "predicted_tds_next": round(next_pred, 1),
        "prediction_lower": round(pred_low, 1),
        "prediction_upper": round(pred_high, 1),
        "prediction_status": "READY",
        "model_engine": engine_name,
        "validation_mae": round(mae, 2),
        "validation_rmse": round(rmse, 2),
        "validation_samples": int(len(y_test)),
    }
