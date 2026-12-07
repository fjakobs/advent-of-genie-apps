#!/usr/bin/env python3
"""One-off, offline preprocessing of the NASA Earth imagery into optimized globe assets.

Inputs are local copies of the original JPEGs from the Unity Catalog volume
`main.gaoc.earth_assets` (the originals there are never modified). Copy them first:

    mkdir -p .tmp/nasa
    for f in blue_marble.jpg black_marble_color.jpg black_marble_grayscale.jpg metadata.json; do
      databricks fs cp dbfs:/Volumes/main/gaoc/earth_assets/$f .tmp/nasa/$f
    done
    python3 scripts/preprocess_nasa.py

Outputs go to client/public/textures/nasa/ and are committed, so the app never preprocesses at
startup. A manifest records the source checksums; re-running is a no-op while they match.

All images are equirectangular WGS84 (EPSG:4326), north-up, -180..180 left to right, which is
exactly the UV layout of the globe's SphereGeometry, so no flips are applied.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None

VERSION = 3
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / ".tmp" / "nasa"
OUT = ROOT / "client" / "public" / "textures" / "nasa"
SIZES = {"8k": 8192, "4k": 4096, "2k": 2048}
DENSITIES = {"60k": 60_000, "120k": 120_000, "250k": 250_000, "500k": 500_000, "1m": 1_000_000}
LIGHT_THRESHOLD = 8  # grayscale values at or below this are background noise / dark ocean
SEED = 20261204


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def resize_save(img: Image.Image, name: str, quality: int) -> dict:
    files = {}
    for key, w in SIZES.items():
        out = OUT / f"{name}_{key}.jpg"
        img.resize((w, w // 2), Image.Resampling.LANCZOS).save(
            out, "JPEG", quality=quality, optimize=True, progressive=True, subsampling=0 if w <= 4096 else 2
        )
        files[key] = {"file": out.name, "width": w, "height": w // 2, "bytes": out.stat().st_size}
        print(f"  {out.name}: {out.stat().st_size / 1e6:.1f} MB")
    return files


def main() -> int:
    sources = {
        "day": SRC / "blue_marble.jpg",
        "night": SRC / "black_marble_color.jpg",
        "gray": SRC / "black_marble_grayscale.jpg",
    }
    missing = [str(p) for p in sources.values() if not p.exists()]
    if missing:
        print("Missing source files (copy them from the volume first):", *missing, sep="\n  ")
        return 1

    meta_path = SRC / "metadata.json"
    expected = {}
    if meta_path.exists():
        meta = json.loads(meta_path.read_text())
        expected = {im["filename"]: im["sha256"] for im in meta["images"]}

    shas = {k: sha256(p) for k, p in sources.items()}
    for k, p in sources.items():
        if p.name in expected and expected[p.name] != shas[k]:
            print(f"Checksum mismatch for {p.name}; refusing to continue.")
            return 1

    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT / "manifest.json"
    if manifest_path.exists():
        old = json.loads(manifest_path.read_text())
        if old.get("version") == VERSION and old.get("sources") == shas:
            print("Assets are up to date (cached); nothing to do.")
            return 0

    print("Day surface (Blue Marble Next Generation, July 2004)")
    day = resize_save(Image.open(sources["day"]).convert("RGB"), "day", 88)

    print("Night lights (Black Marble 2016), background removed so oceans stay dark")
    night_rgb = np.asarray(Image.open(sources["night"]).convert("RGB"), dtype=np.float32)
    gray = np.asarray(Image.open(sources["gray"]).convert("L"))
    mask = np.clip((gray.astype(np.float32) - LIGHT_THRESHOLD) / 40.0, 0.0, 1.0)[..., None]
    night_clean = Image.fromarray(np.clip(night_rgb * mask, 0, 255).astype(np.uint8), "RGB")
    del night_rgb
    night = resize_save(night_clean, "night", 90)
    del night_clean

    print("City-light point cloud from the Black Marble grayscale")
    h, w = gray.shape
    rows = np.arange(h)
    lat_rows = 90.0 - (rows + 0.5) * 180.0 / h
    area = np.cos(np.radians(lat_rows)).astype(np.float64)  # equal-area weighting on the sphere
    flat = gray.reshape(-1)
    idx = np.flatnonzero(flat > LIGHT_THRESHOLD)
    vals = flat[idx].astype(np.float64)
    weight = ((vals - LIGHT_THRESHOLD) / (255.0 - LIGHT_THRESHOLD)) ** 1.6 * area[idx // w]
    weight /= weight.sum()
    rng = np.random.default_rng(SEED)
    n_max = max(DENSITIES.values())
    pick = rng.choice(idx.size, size=n_max, replace=True, p=weight)
    pix = idx[pick]
    r = pix // w
    c = pix % w
    # Jitter inside the source pixel so repeated picks spread organically (pixel = ~3 km).
    lon = -180.0 + (c + rng.random(n_max)) * 360.0 / w
    lat = 90.0 - (r + rng.random(n_max)) * 180.0 / h
    inten = flat[pix].astype(np.uint8)
    seed = rng.integers(0, 256, n_max, dtype=np.uint8)

    # 6 bytes per point: uint16 lon, uint16 lat, uint8 intensity, uint8 random seed (little-endian).
    rec = np.zeros(n_max, dtype=[("lon", "<u2"), ("lat", "<u2"), ("i", "u1"), ("s", "u1")])
    rec["lon"] = np.clip(np.round((lon + 180.0) / 360.0 * 65535.0), 0, 65535).astype(np.uint16)
    rec["lat"] = np.clip(np.round((lat + 90.0) / 180.0 * 65535.0), 0, 65535).astype(np.uint16)
    rec["i"] = inten
    rec["s"] = seed
    points = {}
    for key, n in DENSITIES.items():
        out = OUT / f"lights_{key}.bin"
        out.write_bytes(rec[:n].tobytes())  # the sample is random-ordered, so prefixes are valid subsets
        points[key] = {"file": out.name, "count": n, "bytes": out.stat().st_size}
        print(f"  {out.name}: {n:,} points, {out.stat().st_size / 1e6:.1f} MB")

    manifest = {
        "version": VERSION,
        "sources": shas,
        "projection": "Equirectangular EPSG:4326, north-up, lon -180..180 left to right",
        "day": day,
        "night": night,
        "points": points,
        "point_format": "uint16 lon (0..65535 -> -180..180), uint16 lat (0..65535 -> -90..90), uint8 intensity, uint8 seed",
        "light_threshold": LIGHT_THRESHOLD,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2))
    print("Wrote", manifest_path.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
