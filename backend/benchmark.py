"""Offline validation and opt-in Roboflow evaluation for single-class YOLO datasets."""
import argparse
import asyncio
import hashlib
import json
import math
import os
import re
import statistics
import time
from pathlib import Path

from dotenv import dotenv_values
from fastapi import HTTPException
from inference_sdk import InferenceConfiguration
from starlette.datastructures import Headers, UploadFile

from .main import MODEL_ID, detect, encoded_image, make_client

FLOOR = 0.05
TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


def corners(x, y, w, h):
    return max(0, x-w/2), max(0, y-h/2), min(1, x+w/2), min(1, y+h/2)


def labels(path):
    boxes = []
    for line, row in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        if not row.strip():
            continue
        try:
            category, *coords = row.split()
            x, y, w, h = map(float, coords)
            if category != "0" or not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1):
                raise ValueError
            if w/2 > min(x, 1-x) + 1e-5 or h/2 > min(y, 1-y) + 1e-5:
                raise ValueError
            boxes.append(corners(x, y, w, h))
        except ValueError:
            raise ValueError(f"Invalid class-0 YOLO box at {path}:{line}") from None
    return boxes


def prepare(path):
    with path.open("rb") as f:
        return encoded_image(UploadFile(f, size=path.stat().st_size, headers=Headers(
            {"content-type": TYPES[path.suffix.lower()]})))


def dataset(root):
    seen = set()
    splits = {}
    for name in ("valid", "test"):
        folder = root / name
        if name == "valid" and not folder.exists():
            folder = root / "val"
        files = sorted(p for p in (folder / "images").iterdir() if p.suffix.lower() in TYPES)
        stems = {p.stem for p in files}
        if len(files) != len(stems) or stems != {p.stem for p in (folder / "labels").glob("*.txt")}:
            raise ValueError(f"Expected one matching label file per image in {folder}")
        samples = []
        for path in files:
            truth = labels(folder / "labels" / (path.stem + ".txt"))
            photo, _ = prepare(path)
            digest = hashlib.sha256(photo.encode()).hexdigest()
            if digest in seen:
                raise ValueError(f"Repeated preprocessed image: {path}")
            seen.add(digest)
            samples.append((path, truth, digest))
        if not any(truth for _, truth, _ in samples):
            raise ValueError(f"No labeled potholes in {folder}")
        splits[name] = samples
    return splits


def iou(a, b):
    def area(rect):
        return (rect[2]-rect[0]) * (rect[3]-rect[1])
    overlap = math.prod(max(0, min(a[i+2], b[i+2])-max(a[i], b[i])) for i in (0, 1))
    return overlap / (area(a) + area(b) - overlap)


def curve(samples, overlap):
    # Match in descending confidence order, once per ground-truth box per image.
    total = sum(len(truth) for truth, _ in samples)
    ranked = []
    for truth, predictions in samples:
        available = set(range(len(truth)))
        for score, box in sorted(predictions, key=lambda p: -p[0])[:100]:
            quality, index = max(((iou(box, truth[i]), i) for i in available), default=(0, -1))
            hit = quality >= overlap
            if hit:
                available.remove(index)
            ranked.append((score, hit))
    rows = []
    tp = 0
    for n, (score, hit) in enumerate(sorted(ranked, key=lambda p: -p[0]), 1):
        tp += hit
        rows.append((score, tp, tp/n))
    # 101-point interpolated precision envelope.
    envelope = [0.0] * 101
    for _, matches, precision in rows:
        k = matches * 100 // total
        envelope[k] = max(envelope[k], precision)
    for k in reversed(range(100)):
        envelope[k] = max(envelope[k], envelope[k+1])
    return total, rows, statistics.mean(envelope)


def metrics(samples, fixed=None):
    total, rows, ap50 = curve(samples, 0.5)

    def point(threshold):
        count = sum(score >= threshold for score, _, _ in rows)
        tp = rows[count-1][1] if count else 0
        return dict(threshold=threshold, tp=tp, fp=count-tp, fn=total-tp,
                    precision=tp/max(count, 1), recall=tp/total, f1=2*tp/(count+total))

    if fixed is None:
        sweep = [point(i/100) for i in range(5, 100, 5)]
        best = max(sweep, key=lambda p: (p["f1"], p["recall"], p["threshold"]))
        if not best["tp"]:
            raise ValueError("No validation matches at IoU 0.50. Cannot recommend a threshold.")
    else:
        best = point(fixed)
        sweep = []
    aps = [ap50] + [curve(samples, n/100)[2] for n in range(55, 100, 5)]
    scores = [score for score, _, _ in rows]
    audit = dict(predictions=len(scores), distinct=len(set(scores)),
                 minimum=min(scores, default=None), maximum=max(scores, default=None))
    if sweep:
        # A tie across the entire sweep is not evidence for a production cutoff.
        informative = len({p["f1"] for p in sweep}) > 1 and audit["distinct"] > 1
        audit["recommended_threshold"] = best["threshold"] if informative else None
    return dict(images=len(samples), objects=total, at_iou50=best, sweep=sweep, confidence_audit=audit,
                map50=ap50, map50_95=statistics.mean(aps))


async def benchmark(splits, infer, *, model_id=MODEL_ID):
    report = dict(model=model_id, confidence_floor=FLOOR)
    threshold = None
    for name in ("valid", "test"):
        samples, times = [], []
        for path, truth, digest in splits[name]:
            photo, size = prepare(path)
            if hashlib.sha256(photo.encode()).hexdigest() != digest:
                raise ValueError(f"Image changed after validation: {path}")
            start = time.perf_counter()
            result = await infer(photo, size)
            times.append((time.perf_counter()-start)*1000)
            w, h = result.image.width, result.image.height
            predictions = [(b.confidence, corners(b.x/w, b.y/h, b.width/w, b.height/h))
                           for b in result.predictions if b.confidence >= FLOOR]
            samples.append((truth, predictions))
        summary = metrics(samples, threshold)
        threshold = summary["at_iou50"]["threshold"]
        summary["latency_ms"] = dict(median=statistics.median(times),
                                     p95=sorted(times)[math.ceil(.95*len(times))-1])
        report[name] = summary
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--model", default=MODEL_ID, help="Roboflow project/version for this run only")
    parser.add_argument("--send-to-roboflow", action="store_true",
                        help="Upload validation and test images for hosted inference (uses credits)")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9_-]+/[1-9][0-9]*", args.model):
        parser.error("Expected a Roboflow project/version identifier.")
    try:
        splits = dataset(args.root)
        if not args.send_to_roboflow:
            print("Offline check passed. No images sent.")
            for name, samples in splits.items():
                print(name, len(samples), "images,", sum(len(s[1]) for s in samples), "boxes")
            return
        key = os.getenv("ROBOFLOW_API_KEY") or dotenv_values(Path(__file__).with_name(".env")).get("ROBOFLOW_API_KEY")
        if not key:
            parser.error("Configure ROBOFLOW_API_KEY in backend/.env")
        client = make_client(key).configure(InferenceConfiguration(
            api_key_transport="header", confidence_threshold=FLOOR))
        report = asyncio.run(benchmark(
            splits, lambda photo, size: detect(client, photo, size, model_id=args.model),
            model_id=args.model))
        print(json.dumps(report, indent=2))
    except HTTPException as exc:
        parser.error(str(exc.detail))
    except (ValueError, OSError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
