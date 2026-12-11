"""CSV / Excel dataset loader and inspector."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List
import math
import pandas as pd


def load_dataframe(file_path: Path) -> pd.DataFrame:
    suffix = file_path.suffix.lower()
    if suffix == ".csv":
        return pd.read_csv(file_path)
    if suffix in (".xlsx", ".xls"):
        return pd.read_excel(file_path, engine="openpyxl")
    raise ValueError(f"Unsupported file format: {suffix}. Please upload .csv or .xlsx.")


def _safe_val(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if pd.isna(v):
        return None
    if hasattr(v, "isoformat"):
        return v.isoformat()
    if hasattr(v, "item"):
        return v.item()
    return v


def inspect_dataframe(df: pd.DataFrame, filename: str) -> Dict[str, Any]:
    columns = list(df.columns)
    dtypes = {str(c): str(df[c].dtype) for c in columns}
    missing_counts = {str(c): int(df[c].isna().sum()) for c in columns}

    stats: Dict[str, Dict[str, Any]] = {}
    for c in columns:
        series = pd.to_numeric(df[c], errors="coerce")
        valid = series.dropna()
        if len(valid) > 0:
            stats[str(c)] = {
                "count": int(len(valid)),
                "min": round(float(valid.min()), 3),
                "max": round(float(valid.max()), 3),
                "mean": round(float(valid.mean()), 3),
                "std": round(float(valid.std(ddof=0)), 3) if len(valid) > 1 else 0.0,
            }

    preview_rows: List[Dict[str, Any]] = []
    for _, row in df.head(15).iterrows():
        preview_rows.append({str(c): _safe_val(row[c]) for c in columns})

    return {
        "filename": filename,
        "row_count": int(len(df)),
        "column_count": int(len(columns)),
        "columns": [str(c) for c in columns],
        "dtypes": dtypes,
        "missing_counts": missing_counts,
        "stats": stats,
        "preview": preview_rows,
    }
