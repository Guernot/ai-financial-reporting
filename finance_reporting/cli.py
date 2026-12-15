"""Command-line orchestration and fail-closed report publication."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
from decimal import Decimal, InvalidOperation
from pathlib import Path

from .analysis import build_report
from .data import load_dataset
from .narrative import build_commentary
from .render import render_outputs


def threshold(value: str) -> Decimal:
    try:
        number = Decimal(value)
    except InvalidOperation as exc:
        raise argparse.ArgumentTypeError("Use a non-negative decimal.") from exc
    if not number.is_finite() or number < 0 or number > Decimal("100000000000"):
        raise argparse.ArgumentTypeError("Use a finite, non-negative decimal.")
    if number.as_tuple().exponent < -2:
        raise argparse.ArgumentTypeError("Use at most two decimal places.")
    return number


def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def generate(input_path: Path, as_of: str, output: Path,
             absolute: Decimal, relative: Decimal, mode: str,
             model: str | None, allow_external: bool,
             synthetic: bool = False) -> dict:
    if output.exists() or output.is_symlink():
        raise ValueError("Output directory already exists. Choose a new path.")
    dataset = load_dataset(input_path, as_of)
    report = build_report(dataset, int(absolute * 100), relative)
    report["synthetic"] = synthetic
    report["commentary"] = build_commentary(
        report["facts"], mode, model, allow_external,
    )
    outputs = render_outputs(report)
    manifest = {
        "schema_version": 1, "as_of": report["as_of"],
        "input_sha256": dataset.source_sha256,
        "commentary_mode": report["commentary"]["mode"],
        "files": {name: {"sha256": sha256(content.encode("utf-8")),
                         "bytes": len(content.encode("utf-8"))}
                  for name, content in sorted(outputs.items())},
    }
    outputs["manifest.json"] = json.dumps(manifest, indent=2) + "\n"
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix=".report-", dir=output.parent))
    try:
        for name, content in outputs.items():
            (temporary / name).write_bytes(content.encode("utf-8"))
        if output.exists() or output.is_symlink():
            raise ValueError("Output appeared during generation; refusing overwrite.")
        os.replace(temporary, output)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)
    return report


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input", type=Path, required=True)
    p.add_argument("--as-of", required=True, help="Actuals cutoff YYYY-MM.")
    p.add_argument("--output", type=Path, required=True,
                   help="New output directory (existing directories are not overwritten).")
    p.add_argument("--absolute-threshold", type=threshold,
                   default=Decimal("25000"), help="Currency units, default 25000.")
    p.add_argument("--relative-threshold", type=threshold,
                   default=Decimal("5"), help="Percentage, default 5.")
    p.add_argument("--synthetic", action="store_true",
                   help="Label user-confirmed fictional inputs as a synthetic demo.")
    p.add_argument("--mode", choices=("offline", "openai"), default="offline")
    p.add_argument("--model", help="Model name for OpenAI Responses API.")
    p.add_argument("--allow-external-data", action="store_true",
                   help="Explicit consent to send derived financial facts.")
    return p


def main(argv: list[str] | None = None) -> int:
    p = parser()
    args = p.parse_args(argv)
    try:
        report = generate(
            args.input, args.as_of, args.output, args.absolute_threshold,
            args.relative_threshold, args.mode, args.model,
            args.allow_external_data, args.synthetic,
        )
    except (ValueError, OSError, ArithmeticError) as exc:
        print(f"Report not generated: {exc}", file=sys.stderr)
        return 2
    print(f"Generated report through {report['as_of']} in {args.output}")
    print(f"Rows: {report['scope']['input_rows']}; "
          f"material variances: {len(report['material_variances'])}; "
          f"commentary: {report['commentary']['mode']}")
    return 0
