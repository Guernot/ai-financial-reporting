from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import tempfile
import unittest
from dataclasses import replace
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from finance_reporting.analysis import build_report, compare, percent
from finance_reporting.cli import generate, main
from finance_reporting.data import DataError, load_dataset
from finance_reporting.narrative import (
    NarrativeError, build_commentary, openai_plan, parse_response,
    validate_plan,
)

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "data/demo_financials.csv"
AS_OF = "2026-06"


def build():
    return build_report(load_dataset(INPUT, AS_OF), 2_500_000, Decimal("5"))


def mocked_response(plan):
    return {
        "status": "completed",
        "output": [{"type": "message", "content": [
            {"type": "output_text", "text": json.dumps(plan)}
        ]}],
    }


class TestDataContract(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "input.csv"
        with INPUT.open(newline="") as source:
            self.rows = list(csv.reader(source))

    def save(self, rows=None):
        with self.path.open("w", newline="") as file:
            csv.writer(file, lineterminator="\n").writerows(
                self.rows if rows is None else rows
            )
        return self.path

    def reject_change(self, column, value):
        self.rows[1][column] = value
        with self.assertRaises(DataError):
            load_dataset(self.save(), AS_OF)

    def test_demo_scope(self):
        d = load_dataset(INPUT, AS_OF)
        self.assertEqual(len(d.values), 378)
        self.assertEqual(d.units, ("consumer", "enterprise", "services"))
        self.assertEqual(d.currency, "EUR")

    def test_duplicate_rejected(self):
        self.rows.append(self.rows[1])
        with self.assertRaisesRegex(DataError, "duplicate"):
            load_dataset(self.save(), AS_OF)

    def test_missing_required_record_rejected(self):
        self.rows.pop()
        with self.assertRaisesRegex(DataError, "Missing 1"):
            load_dataset(self.save(), AS_OF)

    def test_currency_mixing_rejected(self):
        self.reject_change(4, "USD")

    def test_negative_amount_rejected(self):
        self.reject_change(5, "-1.00")

    def test_subcent_amount_rejected(self):
        self.reject_change(5, "12.345")

    def test_nan_rejected(self):
        self.reject_change(5, "NaN")

    def test_unexpected_year_rejected(self):
        self.reject_change(0, "2025-01")

    def test_wrong_account_rejected(self):
        self.reject_change(3, "tax")

    def test_invalid_unit_rejected(self):
        self.reject_change(1, "=cmd")

    def test_future_actual_rejected(self):
        self.rows.append(["2026-07", "consumer", "actual", "revenue",
                          "EUR", "100.00"])
        with self.assertRaisesRegex(DataError, "after as-of"):
            load_dataset(self.save(), AS_OF)

    def test_bad_header_rejected(self):
        self.rows[0][0] = "date"
        with self.assertRaisesRegex(DataError, "Expected columns"):
            load_dataset(self.save(), AS_OF)


class TestFinancialModel(unittest.TestCase):
    def setUp(self):
        self.data = load_dataset(INPUT, AS_OF)
        self.report = build()
        self.total = self.report["segments"][0]

    def test_known_revenue_and_profit(self):
        ytd = self.total["ytd"]["actual"]
        self.assertEqual(ytd["revenue"], 682_416_000)
        self.assertEqual(ytd["operating_profit"], 132_908_400)
        self.assertEqual(ytd["operating_margin"], "19.48")

    def test_bridge_independent_recalculation(self):
        ytd = self.total["ytd"]
        actual_profit = ytd["actual"]["revenue"] - ytd["actual"]["cogs"] - ytd["actual"]["opex"]
        budget_profit = ytd["budget"]["revenue"] - ytd["budget"]["cogs"] - ytd["budget"]["opex"]
        bridge = sum(d["profit_impact_minor"] for d in self.report["profit_bridge"]["drivers"])
        self.assertEqual(bridge, actual_profit - budget_profit)
        self.assertEqual(bridge, -32_931_600)

    def test_latest_estimate_mix(self):
        monthly = self.report["monthly"]
        self.assertEqual([m["latest_basis"] for m in monthly],
                         ["actual"] * 6 + ["forecast"] * 6)
        for m in monthly:
            source = m[m["latest_basis"]]
            self.assertEqual(m["latest_estimate"], source)
        self.assertEqual(sum(m["latest_estimate"]["revenue"] for m in monthly),
                         self.total["full_year"]["latest_estimate"]["revenue"])
        self.assertEqual(self.total["full_year"]["latest_estimate"]["revenue"],
                         1_502_046_000)

    def test_total_is_sum_of_business_units(self):
        for s in ("actual", "budget", "forecast", "prior_year"):
            for account in ("revenue", "cogs", "opex", "operating_profit"):
                self.assertEqual(
                    self.total["ytd"][s][account],
                    sum(seg["ytd"][s][account] for seg in self.report["segments"][1:]),
                )

    def test_margin_uses_weighted_totals(self):
        a = self.total["ytd"]["actual"]
        self.assertEqual(a["operating_margin"],
                         percent(a["operating_profit"], a["revenue"]))
        self.assertEqual(self.total["ytd_variances"]["vs_budget"]["operating_margin"]["delta_pp"], "-3.65")

    def test_zero_denominator(self):
        self.assertIsNone(percent(30, 0))
        d = compare({"revenue": 30}, {"revenue": 0}, "revenue")
        self.assertEqual(d["delta_minor"], 30)
        self.assertIsNone(d["delta_pct"])

    def test_cost_direction_inverted(self):
        self.assertEqual(compare({"cogs": 100}, {"cogs": 150}, "cogs")["direction"], "favorable")
        self.assertEqual(compare({"revenue": 100}, {"revenue": 150}, "revenue")["direction"], "unfavorable")

    def test_both_thresholds_applied(self):
        ids = {f["id"] for f in self.report["material_variances"]}
        self.assertEqual(ids, {"flag_consumer_revenue", "flag_consumer_cogs",
                               "flag_consumer_opex", "flag_enterprise_revenue"})
        self.assertFalse(build_report(self.data, 1_000_000_000,
                                      Decimal("5"))["material_variances"])

    def test_zero_budget_material_flag(self):
        values = dict(self.data.values)
        for m in range(1, 7):
            values[(m, "consumer", "budget", "revenue")] = 0
        report = build_report(replace(self.data, values=values), 100, Decimal("5"))
        flag = next(f for f in report["material_variances"]
                    if f["id"] == "flag_consumer_revenue")
        self.assertIsNone(flag["variance_pct"])
        self.assertEqual(flag["reason"], "zero budget baseline")


class TestCommentary(unittest.TestCase):
    def setUp(self):
        self.facts = build()["facts"]
        self.good = {"items": [{"fact_id": "ytd_revenue",
                                "action_id": "revenue_review"}]}

    def test_offline_no_network(self):
        with patch("urllib.request.urlopen", side_effect=AssertionError):
            result = build_commentary(self.facts)
        self.assertEqual(result["mode"], "offline_rules")
        self.assertEqual(len(result["items"]), 5)

    def test_unknown_fact_rejected(self):
        with self.assertRaises(NarrativeError):
            validate_plan({"items": [{"fact_id": "fabricated_metric",
                                      "action_id": "monitor"}]}, self.facts)

    def test_duplicate_rejected(self):
        with self.assertRaises(NarrativeError):
            validate_plan({"items": self.good["items"] * 2}, self.facts)

    def test_unapproved_action_rejected(self):
        with self.assertRaises(NarrativeError):
            validate_plan({"items": [{"fact_id": "ytd_revenue",
                                      "action_id": "forecast_review"}]}, self.facts)

    def test_extra_numeric_claim_rejected(self):
        invalid = {"items": [{**self.good["items"][0], "invented_amount": 42}]}
        with self.assertRaises(NarrativeError):
            validate_plan(invalid, self.facts)

    def test_requires_explicit_external_permission(self):
        with self.assertRaisesRegex(NarrativeError, "allow-external-data"):
            build_commentary(self.facts, "openai", "test-model")

    def test_api_request_and_response_mock(self):
        def opener(request, timeout):
            self.assertEqual(request.full_url, "https://api.openai.com/v1/responses")
            self.assertEqual(request.get_header("Authorization"), "Bearer test-only")
            payload = json.loads(request.data)
            self.assertFalse(payload["store"])
            self.assertTrue(payload["text"]["format"]["strict"])
            self.assertNotIn("test-only", request.data.decode())
            return io.BytesIO(json.dumps(mocked_response(self.good)).encode())
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-only"}):
            result = build_commentary(self.facts, "openai", "test-model",
                                      True, opener=opener)
        self.assertEqual(result["mode"], "openai_structured_plan")
        self.assertEqual(result["items"][0]["statement"],
                         self.facts[0]["statement"])

    def test_incomplete_response_rejected(self):
        with self.assertRaises(NarrativeError):
            parse_response({"status": "incomplete"})

    def test_refusal_rejected(self):
        with self.assertRaises(NarrativeError):
            parse_response({"status": "completed", "output": [
                {"type": "message", "content": [{"type": "refusal"}]}
            ]})

    def test_malformed_response_rejected(self):
        with self.assertRaises(NarrativeError):
            parse_response({"status": "completed", "output": None})

    def test_invalid_json_rejected(self):
        with self.assertRaises(NarrativeError):
            parse_response({"status": "completed", "output": [
                {"type": "message", "content": [
                    {"type": "output_text", "text": "not JSON"}
                ]}
            ]})


class TestEndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def run_report(self, output):
        return generate(INPUT, AS_OF, output, Decimal("25000"), Decimal("5"),
                        "offline", None, False, True)

    def test_outputs_and_manifest(self):
        output = self.root / "out"
        report = self.run_report(output)
        manifest = json.loads((output / "manifest.json").read_text())
        self.assertEqual(report["scope"]["input_rows"], 378)
        for name, meta in manifest["files"].items():
            content = (output / name).read_bytes()
            self.assertEqual(hashlib.sha256(content).hexdigest(), meta["sha256"])
            self.assertEqual(len(content), meta["bytes"])
        self.assertEqual(len(manifest["files"]), 5)

    def test_reproducible_and_checked_in_example(self):
        first, second = self.root / "first", self.root / "second"
        self.run_report(first)
        self.run_report(second)
        for path in first.iterdir():
            self.assertEqual(path.read_bytes(), (second / path.name).read_bytes())
            self.assertEqual(path.read_bytes(),
                             (ROOT / "examples/demo_output" / path.name).read_bytes())

    def test_refuse_overwrite(self):
        output = self.root / "out"
        self.run_report(output)
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_report(output)

    def test_invalid_source_no_partial_output(self):
        bad = self.root / "bad.csv"
        bad.write_text("bad,input\n1,2\n")
        output = self.root / "out"
        with self.assertRaises(DataError):
            generate(bad, AS_OF, output, Decimal("25000"), Decimal("5"),
                     "offline", None, False, True)
        self.assertFalse(output.exists())

    def test_csv_has_complete_comparison_grid(self):
        output = self.root / "out"
        self.run_report(output)
        with (output / "metrics.csv").open(newline="") as source:
            rows = list(csv.DictReader(source))
        self.assertEqual(len(rows), 120)  # 4 units × 2 scopes × 3 refs × 5 metrics

    def test_synthetic_html_has_no_active_content(self):
        output = self.root / "out"
        self.run_report(output)
        text = (output / "dashboard.html").read_text()
        self.assertIn("SYNTHETIC DEMO", text)
        self.assertIn("EUR 6,824,160.00", text)
        self.assertNotIn("<script", text.lower())
        self.assertNotIn("https://", text.lower())


if __name__ == "__main__":
    unittest.main()
