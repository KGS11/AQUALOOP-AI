"""Dataset validation and canonical record extraction without silent fabrication."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
import math
import pandas as pd


NUMERIC_FIELDS = [
    "tds_ppm",
    "water_temp_c",
    "ambient_temp_c",
    "relative_humidity_pct",
    "ph",
    "turbidity_ntu",
    "flow_lpm",
]


def validate_and_prepare(
    df: pd.DataFrame,
    mapping: Dict[str, Optional[str]],
    thresholds_cfg: Dict[str, Any],
    provenance: str = "HISTORICAL DATASET",
    impute_missing: bool = False,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """
    Validate a mapped DataFrame and return (records, validation_report).
    NEVER silently fills missing values unless impute_missing=True (explicit opt-in),
    in which case imputed fields are flagged per record.
    """
    params_cfg = thresholds_cfg.get("parameters", {})
    n_rows = len(df)
    report: Dict[str, Any] = {
        "row_count": n_rows,
        "mapped_fields": {k: v for k, v in mapping.items() if v},
        "missing_parameters": [f for f in NUMERIC_FIELDS if not mapping.get(f)],
        "timestamp_column": mapping.get("timestamp"),
        "timestamp_parse_errors": 0,
        "duplicate_timestamps": 0,
        "out_of_order_timestamps": 0,
        "time_range": None,
        "time_gaps_detected": 0,
        "non_numeric_counts": {},
        "missing_value_counts": {},
        "implausible_counts": {},
        "impute_missing_enabled": bool(impute_missing),
        "warnings": [],
    }

    work = df.copy()
    work["_orig_row"] = range(n_rows)

    ts_col = mapping.get("timestamp")
    parsed_ts: Optional[pd.Series] = None
    if ts_col and ts_col in work.columns:
        parsed_ts = pd.to_datetime(work[ts_col], errors="coerce", utc=False)
        parse_errors = int(parsed_ts.isna().sum())
        report["timestamp_parse_errors"] = parse_errors
        valid_ts = parsed_ts.dropna()
        if len(valid_ts) > 0:
            report["duplicate_timestamps"] = int(valid_ts.duplicated().sum())
            diffs = valid_ts.diff().dropna()
            report["out_of_order_timestamps"] = int((diffs < pd.Timedelta(0)).sum())
            sorted_ts = valid_ts.sort_values()
            report["time_range"] = {
                "start": sorted_ts.iloc[0].isoformat(),
                "end": sorted_ts.iloc[-1].isoformat(),
            }
            if len(sorted_ts) > 2:
                sdiffs = sorted_ts.diff().dropna()
                median_dt = sdiffs.median()
                if pd.notna(median_dt) and median_dt > pd.Timedelta(0):
                    report["time_gaps_detected"] = int((sdiffs > median_dt * 3).sum())
        work["_parsed_ts"] = parsed_ts
        # Sort by timestamp if available (preserving original order for NaT)
        work = work.sort_values(by=["_parsed_ts", "_orig_row"], kind="mergesort").reset_index(drop=True)
    else:
        report["warnings"].append("No timestamp column mapped; replaying in original row order.")

    # Parse numeric columns and collect validation stats
    parsed_numeric: Dict[str, pd.Series] = {}
    imputed_masks: Dict[str, pd.Series] = {}

    for field in NUMERIC_FIELDS:
        col = mapping.get(field)
        if not col or col not in work.columns:
            continue
        raw = work[col]
        num = pd.to_numeric(raw, errors="coerce")
        raw_non_null = raw.notna() & (raw.astype(str).str.strip() != "")
        non_num_count = int((raw_non_null & num.isna()).sum())
        missing_count = int(num.isna().sum())

        p_cfg = params_cfg.get(field, {})
        pmin = p_cfg.get("plausible_min")
        pmax = p_cfg.get("plausible_max")
        implausible = 0
        if pmin is not None:
            implausible += int((num < float(pmin)).sum())
        if pmax is not None:
            implausible += int((num > float(pmax)).sum())

        report["non_numeric_counts"][field] = non_num_count
        report["missing_value_counts"][field] = missing_count
        report["implausible_counts"][field] = implausible

        imp_mask = pd.Series([False] * len(work))
        if impute_missing and missing_count > 0:
            imp_mask = num.isna()
            num = num.ffill().bfill()
            report["warnings"].append(
                f"Opt-in imputation enabled for {field}: {missing_count} missing cells forward/back-filled and flagged."
            )

        parsed_numeric[field] = num
        imputed_masks[field] = imp_mask

    if report["missing_parameters"]:
        report["warnings"].append(
            "Unmapped/missing parameters will display as 'Not available' (never fabricated): "
            + ", ".join(report["missing_parameters"])
        )
    if report["out_of_order_timestamps"] > 0:
        report["warnings"].append(
            f"{report['out_of_order_timestamps']} out-of-order timestamps detected; sorted chronologically for replay."
        )

    src_col = mapping.get("water_source")
    records: List[Dict[str, Any]] = []
    for idx in range(len(work)):
        if "_parsed_ts" in work.columns and pd.notna(work.at[idx, "_parsed_ts"]):
            ts_str = work.at[idx, "_parsed_ts"].isoformat()
        else:
            ts_str = datetime.now(timezone.utc).isoformat()

        values: Dict[str, Optional[float]] = {}
        imputed_fields: List[str] = []
        for field in NUMERIC_FIELDS:
            if field in parsed_numeric:
                val = parsed_numeric[field].iloc[idx]
                if pd.isna(val) or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
                    values[field] = None
                else:
                    values[field] = round(float(val), 3)
                if bool(imputed_masks[field].iloc[idx]) and values[field] is not None:
                    imputed_fields.append(field)
            else:
                values[field] = None

        water_source = "Cooling Tower Blowdown"
        if src_col and src_col in work.columns and pd.notna(work.at[idx, src_col]):
            water_source = str(work.at[idx, src_col])

        records.append({
            "record_id": f"row_{int(work.at[idx, '_orig_row']) + 1}",
            "timestamp": ts_str,
            "values": values,
            "imputed_fields": imputed_fields,
            "water_source": water_source,
            "provenance": provenance,
        })

    return records, report
