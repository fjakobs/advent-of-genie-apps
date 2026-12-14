"""Generate the app's illustrative photography once, ahead of time.

Usage: python3 pipeline/generate_images.py [key ...]

Reads pipeline/image_catalog.json ({key, subject, tags}) and writes
client/public/photos/<key>.webp. Existing files are skipped, so re-runs only
fill gaps. Calls the databricks-gpt-5-4-mini Responses API with the
image_generation tool through the Databricks CLI (profile from
DATABRICKS_CONFIG_PROFILE, default "user"). Never called by the running app.
"""

import base64
import io
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / "pipeline" / "image_catalog.json"
OUT = ROOT / "client" / "public" / "photos"
PROFILE = os.environ.get("DATABRICKS_CONFIG_PROFILE", "user")

STYLE = (
    "Photorealistic premium travel magazine photograph, cinematic composition, natural light, "
    "restrained film-like color grading, shallow depth where fitting, wide landscape frame. "
    "No people facing camera, no visible text, signs, logos or watermarks."
)


def call(payload: dict) -> dict:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(payload, f)
        path = f.name
    try:
        r = subprocess.run(
            ["databricks", "api", "post", "/serving-endpoints/responses", "--profile", PROFILE, "--json", f"@{path}"],
            capture_output=True, text=True, timeout=300,
        )
    finally:
        os.unlink(path)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout)[:400])
    return json.loads(r.stdout)


def generate(item: dict) -> str:
    key = item["key"]
    dest = OUT / f"{key}.webp"
    if dest.exists():
        return f"skip {key}"
    prompt = f"{item['subject']}. {STYLE}"
    tool = {"type": "image_generation", "output_format": "jpeg", "size": "1536x1024", "quality": "medium"}
    try:
        body = call({"model": "databricks-gpt-5-4-mini", "input": prompt, "tools": [{**tool, "model": "gpt-image-2.6-sunburst"}]})
    except RuntimeError as e:
        if "gpt-image-2.6-sunburst" not in str(e):
            return f"FAIL {key}: {e}"
        body = call({"model": "databricks-gpt-5-4-mini", "input": prompt, "tools": [tool]})
    result = next((o.get("result") for o in body.get("output", []) if o.get("type") == "image_generation_call" and o.get("result")), None)
    if not result:
        return f"FAIL {key}: no image returned"
    img = Image.open(io.BytesIO(base64.b64decode(result))).convert("RGB")
    if img.width > 1800:
        img = img.resize((1800, round(img.height * 1800 / img.width)), Image.LANCZOS)
    img.save(dest, "WEBP", quality=80, method=6)
    return f"ok {key} {dest.stat().st_size // 1024}KB"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    items = json.loads(CATALOG.read_text())
    wanted = set(sys.argv[1:])
    if wanted:
        items = [i for i in items if i["key"] in wanted]
    with ThreadPoolExecutor(max_workers=6) as pool:
        for line in pool.map(generate, items):
            print(line, flush=True)


if __name__ == "__main__":
    main()
