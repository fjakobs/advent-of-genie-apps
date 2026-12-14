"""Runs the Elf Winter Travel Agency data pipeline through the Databricks CLI.

Usage (from the repo root):
  python3 pipeline/run_pipeline.py catalogue
  python3 pipeline/run_pipeline.py reviews
  python3 pipeline/run_pipeline.py enrich "Ski Resort"
  python3 pipeline/run_pipeline.py guides
  python3 pipeline/run_pipeline.py all            # catalogue, reviews, enrich Ski Resort, guides

Every step is idempotent. Source data (samples.wanderbricks) is only read.
Set DATABRICKS_CONFIG_PROFILE to choose the CLI profile (default: user).
"""
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROFILE = os.environ.get("DATABRICKS_CONFIG_PROFILE", "user")
PROPERTY_TYPES = {"Ski Resort", "Historical Place", "Urban Year-Round", "Summer Getaway"}
STEPS = {
    "catalogue": "01_property_catalogue.sql",
    "reviews": "02_review_themes.sql",
    "enrich": "03_property_enrichment.sql",
    "guides": "04_destination_guides.sql",
}


def statements(sql: str) -> list[str]:
    """Split on lines that end with ';' (statements in these files never contain ';' mid-line at end)."""
    body = "\n".join(line for line in sql.splitlines() if not line.strip().startswith("--"))
    parts, current = [], []
    for line in body.splitlines():
        current.append(line)
        if line.rstrip().endswith(";"):
            stmt = "\n".join(current).strip().rstrip(";").strip()
            if stmt:
                parts.append(stmt)
            current = []
    tail = "\n".join(current).strip()
    if tail:
        parts.append(tail)
    return parts


def run_step(step: str, property_type: str | None = None) -> None:
    sql = (HERE / STEPS[step]).read_text()
    if step == "enrich":
        if property_type not in PROPERTY_TYPES:
            sys.exit(f"Unknown property type. Choose one of: {sorted(PROPERTY_TYPES)}")
        sql = sql.replace("{{PROPERTY_TYPE}}", property_type)
    for i, stmt in enumerate(statements(sql), 1):
        print(f"[{step}] statement {i} ...", flush=True)
        result = subprocess.run(
            ["databricks", "experimental", "aitools", "tools", "query", "--profile", PROFILE, "--output", "json", stmt],
            capture_output=True, text=True,
        )
        out = (result.stdout + result.stderr).strip()
        if result.returncode != 0 or out.startswith("Error"):
            sys.exit(f"[{step}] statement {i} failed: {out[:800]}")
        print(out[:400])


def main() -> None:
    if len(sys.argv) < 2 or sys.argv[1] not in {*STEPS, "all"}:
        sys.exit(__doc__)
    if sys.argv[1] == "all":
        run_step("catalogue")
        run_step("reviews")
        run_step("enrich", "Ski Resort")
        run_step("guides")
    else:
        run_step(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)


if __name__ == "__main__":
    main()
