# -*- coding: utf-8 -*-
"""Merge a Label Studio 'YOLO with images' ZIP into an existing YOLO dataset.

Windows default:
    python merge_project15_v4.py

The source dataset is never modified. This script does not train any model.
Requirement: python -m pip install pyyaml
"""
from __future__ import annotations

import argparse
import hashlib
import random
import re
import shutil
import tempfile
import unicodedata
import zipfile
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path, PurePosixPath

try:
    import yaml
except ImportError as exc:
    raise SystemExit("Missing PyYAML. Run: python -m pip install pyyaml") from exc

DEFAULT_BASE = r"C:\yolo_shelf\dataset_vnproducts_v3"
DEFAULT_NEW = r"C:\yolo_shelf\project15.zip"
DEFAULT_OUT = r"C:\yolo_shelf\dataset_vnproducts_v4"
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
VAL_FRACTION = 0.20
RANDOM_SEED = 42


def normalized(name: str) -> str:
    name = unicodedata.normalize("NFKD", name).casefold()
    return "".join(ch for ch in name if ch.isalnum())


def load_classes(yaml_file: Path) -> list[str]:
    if not yaml_file.is_file():
        raise FileNotFoundError(f"Old dataset data.yaml missing: {yaml_file}")
    content = yaml.safe_load(yaml_file.read_text(encoding="utf-8-sig"))
    names = content.get("names") if isinstance(content, dict) else None
    if isinstance(names, list):
        out = [str(n).strip() for n in names]
    elif isinstance(names, dict):
        indexed = {int(k): str(v).strip() for k, v in names.items()}
        if set(indexed) != set(range(len(indexed))):
            raise ValueError("Nonconsecutive IDs in old data.yaml names")
        out = [indexed[i] for i in range(len(indexed))]
    else:
        raise ValueError("Old data.yaml has no valid 'names' list/dict")
    if not out or any(not n for n in out):
        raise ValueError("Old class names are empty")
    simplified = [normalized(n) for n in out]
    if len(set(simplified)) != len(simplified):
        raise ValueError("Old dataset has duplicated class names after normalization; fix data.yaml before merge")
    return out


def bbox_iou(box_a, box_b) -> float:
    xa, ya, wa, ha = map(float, box_a[1:])
    xb, yb, wb, hb = map(float, box_b[1:])
    left = max(xa-wa/2, xb-wb/2)
    right = min(xa+wa/2, xb+wb/2)
    top = max(ya-ha/2, yb-hb/2)
    bottom = min(ya+ha/2, yb+hb/2)
    intersection = max(0.0, right-left) * max(0.0, bottom-top)
    union = wa*ha + wb*hb - intersection
    return intersection / union if union > 0 else 0.0


def compatible_labels(a, b) -> bool:
    """Allow minor bounding-box differences for the same exact image/class."""
    if len(a) != len(b):
        return False
    remaining = list(b)
    for box in a:
        match = next((i for i, other in enumerate(remaining)
                      if box[0] == other[0] and bbox_iou(box, other) >= 0.85), None)
        if match is None:
            return False
        remaining.pop(match)
    return True


def read_project(zip_path: Path):
    """Read and strictly validate Label Studio image/label pairs."""
    if not zip_path.is_file():
        raise FileNotFoundError(f"Project 15 ZIP not found: {zip_path}")
    records = []
    with zipfile.ZipFile(zip_path) as z:
        paths = set(z.namelist())
        classes_candidates = [n for n in paths if PurePosixPath(n).name == "classes.txt"]
        if len(classes_candidates) != 1:
            raise ValueError("ZIP must contain exactly one classes.txt")
        root = classes_candidates[0][:-len("classes.txt")]
        names = [s.strip() for s in z.read(classes_candidates[0]).decode("utf-8-sig").splitlines()]
        if not names or any(not s for s in names):
            raise ValueError("Invalid or empty classes.txt")
        imgs = sorted(n for n in paths if n.startswith(root + "images/")
                      and PurePosixPath(n).suffix.lower() in IMAGE_EXTENSIONS)
        if not imgs:
            raise ValueError("ZIP has no images/ files")
        seen_hashes = {}
        dup_count = 0
        total_boxes = 0
        for img in imgs:
            rel = PurePosixPath(img[len(root + "images/"):])
            label_name = root + "labels/" + str(rel.with_suffix(".txt"))
            if label_name not in paths:
                raise ValueError(f"Missing label for image: {img}")
            raw_image = z.read(img)
            raw_label = z.read(label_name).decode("utf-8-sig")
            clean_labels = []
            class_ids = set()
            for line_no, line in enumerate(raw_label.splitlines(), start=1):
                if not line.strip():
                    continue
                cols = line.split()
                if len(cols) != 5:
                    raise ValueError(f"{label_name}:{line_no}: expected class x y w h")
                try:
                    cls = int(cols[0])
                    x, y, w, h = map(float, cols[1:])
                except ValueError as exc:
                    raise ValueError(f"Invalid numeric label in {label_name}:{line_no}") from exc
                if not (0 <= cls < len(names)):
                    raise ValueError(f"Class ID {cls} out of range in {label_name}:{line_no}")
                if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1):
                    raise ValueError(f"Invalid YOLO box in {label_name}:{line_no}")
                if (x-w/2 < -0.001 or x+w/2 > 1.001 or y-h/2 < -0.001 or y+h/2 > 1.001):
                    raise ValueError(f"YOLO box outside image in {label_name}:{line_no}")
                clean_labels.append(cols)
                class_ids.add(cls)
            if not clean_labels:
                raise ValueError(f"No bounding boxes in {label_name}")
            digest = hashlib.sha256(raw_image).hexdigest()
            if digest in seen_hashes:
                # The provided export contains one exact duplicate with a small
                # difference in box coordinates. Keep the first only if IoU >= .85
                # and class IDs agree; reject genuinely conflicting annotations.
                if not compatible_labels(seen_hashes[digest], clean_labels):
                    raise ValueError(f"Identical images have conflicting labels: {img}")
                dup_count += 1
                continue
            seen_hashes[digest] = clean_labels
            total_boxes += len(clean_labels)
            records.append({"original": img, "suffix": rel.suffix.lower(),
                            "image": raw_image, "sha": digest,
                            "labels": clean_labels, "classes": class_ids})
    return names, records, total_boxes, dup_count


def map_classes(old_names: list[str], new_names: list[str], no_prompt: bool):
    result_names = list(old_names)
    key_to_id = {normalized(n): i for i, n in enumerate(result_names)}
    mapping = {}
    decisions = []
    for new_id, new_name in enumerate(new_names):
        key = normalized(new_name)
        if key in key_to_id:
            old_id = key_to_id[key]
            decisions.append(f"new {new_id} {new_name} => existing ID {old_id}: {result_names[old_id]}")
            mapping[new_id] = old_id
            continue
        neighbors = sorted(
            ((SequenceMatcher(None, key, normalized(old_name)).ratio(), i, old_name)
             for i, old_name in enumerate(old_names)), reverse=True
        )
        neighbors = [item for item in neighbors[:3] if item[0] >= 0.68]
        reuse = None
        print(f"\nNew ZIP class {new_id}: {new_name}")
        if neighbors:
            print("Similar OLD class names. Reuse an old class ONLY if it is the same physical SKU:")
            for _, candidate_id, candidate_name in neighbors:
                print(f"   {candidate_id}: {candidate_name}")
            if not no_prompt:
                while True:
                    answer = input("Type an old ID above to reuse it, or ENTER to create a new class: ").strip()
                    if not answer:
                        break
                    if answer.isdecimal() and int(answer) in {item[1] for item in neighbors}:
                        reuse = int(answer)
                        break
                    print("Invalid choice. Please choose an ID shown or press ENTER.")
            else:
                print("--no-prompt: keeping this as a NEW class")
        if reuse is None:
            reuse = len(result_names)
            result_names.append(new_name)
            key_to_id[key] = reuse
            decisions.append(f"new {new_id} {new_name} => NEW ID {reuse}")
        else:
            decisions.append(f"new {new_id} {new_name} => manually mapped to OLD ID {reuse}: {result_names[reuse]}")
        mapping[new_id] = reuse
    return result_names, mapping, decisions


def choose_validation(records, class_count):
    """Hold out about 20% of new images, with each class represented where possible."""
    rng = random.Random(RANDOM_SEED)
    indices = list(range(len(records)))
    rng.shuffle(indices)
    images_per_class = Counter(c for record in records for c in record["classes"])
    target = max(1, round(len(records) * VAL_FRACTION)) if len(records) > 1 else 0
    valid = set()

    def may_hold_out(i):
        return all(sum(1 for j in valid if c in records[j]["classes"]) < images_per_class[c] - 1
                   for c in records[i]["classes"])

    # Choose at least one validation image per class, while leaving train examples.
    for c in sorted(range(class_count), key=lambda x: images_per_class[x]):
        if images_per_class[c] <= 1 or any(c in records[j]["classes"] for j in valid):
            continue
        candidates = [i for i in indices if i not in valid and c in records[i]["classes"] and may_hold_out(i)]
        if candidates:
            valid.add(candidates[0])
    for i in indices:
        if len(valid) >= target:
            break
        if i not in valid and may_hold_out(i):
            valid.add(i)
    return valid


def hash_existing_eval_images(base: Path, val_name: str | None, has_test: bool) -> set[str]:
    """Prevent new images from leaking into pre-existing val/test."""
    hashes = set()
    for split in [val_name, "test" if has_test else None]:
        if split is None:
            continue
        folder = base / split / "images"
        for p in folder.rglob("*"):
            if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS:
                hashes.add(hashlib.sha256(p.read_bytes()).hexdigest())
    return hashes


def merge(base: Path, zip_path: Path, out: Path, no_prompt: bool) -> None:
    base = base.resolve()
    zip_path = zip_path.resolve()
    out = out.resolve()
    if base == out or base in out.parents or out in base.parents:
        raise ValueError("Output must not be the old dataset or its parent/child")
    if out.exists():
        raise FileExistsError(f"Output already exists; will NOT overwrite: {out}")
    if not (base / "train" / "images").is_dir() or not (base / "train" / "labels").is_dir():
        raise FileNotFoundError("Old dataset must contain train/images and train/labels")
    val_name = "val" if (base / "val" / "images").is_dir() else "valid" if (base / "valid" / "images").is_dir() else None
    if val_name is None or not (base / val_name / "labels").is_dir():
        raise FileNotFoundError("Old dataset must contain val (or valid)/images and labels")
    has_test = (base / "test" / "images").is_dir() and (base / "test" / "labels").is_dir()
    old_names = load_classes(base / "data.yaml")
    new_names, records, boxes, dup_count = read_project(zip_path)
    print(f"Old classes: {len(old_names)} | New ZIP: {len(records)} unique images, {boxes} boxes, {len(new_names)} classes")
    new_class_names, mapping, decisions = map_classes(old_names, new_names, no_prompt)
    print("\nCLASS MAPPING:\n" + "\n".join(decisions))
    print(f"Resulting number of classes: {len(new_class_names)}")

    seen_in_evaluation = hash_existing_eval_images(base, val_name, has_test)
    overlaps = [r["original"] for r in records if r["sha"] in seen_in_evaluation]
    if overlaps:
        raise ValueError("These new images also exist in OLD val/test (data leakage risk):\n" + "\n".join(overlaps))

    val_indices = choose_validation(records, len(new_names))
    split_counts = Counter("val" if i in val_indices else "train" for i in range(len(records)))
    print(f"New images -> train: {split_counts['train']}, val: {split_counts['val']}")
    print(f"Copying existing dataset to a NEW folder. This requires free disk space ~ size of old dataset.")
    stage = Path(tempfile.mkdtemp(prefix="_project15_build_", dir=str(out.parent)))
    try:
        shutil.copytree(base / "train", stage / "train")
        shutil.copytree(base / val_name, stage / "val")
        if has_test:
            shutil.copytree(base / "test", stage / "test")
        for i, rec in enumerate(records):
            split = "val" if i in val_indices else "train"
            basename = f"project15_{rec['sha'][:20]}"
            img_dest = stage / split / "images" / (basename + rec["suffix"])
            label_dest = stage / split / "labels" / (basename + ".txt")
            if img_dest.exists() or label_dest.exists():
                raise FileExistsError(f"Filename collision: {img_dest}")
            img_dest.write_bytes(rec["image"])
            remapped = [" ".join([str(mapping[int(cols[0])]), *cols[1:]])
                        for cols in rec["labels"]]
            label_dest.write_text("\n".join(remapped) + "\n", encoding="utf-8")

        meta = {
            "path": out.as_posix(),
            "train": "train/images",
            "val": "val/images",
            "nc": len(new_class_names),
            "names": {i: name for i, name in enumerate(new_class_names)},
        }
        if has_test:
            meta["test"] = "test/images"
        (stage / "data.yaml").write_text(
            yaml.safe_dump(meta, sort_keys=False, allow_unicode=True), encoding="utf-8")
        report = (
            f"Old dataset: {base}\nNew ZIP: {zip_path}\nMerged dataset: {out}\n"
            f"Old classes: {len(old_names)} | Final classes: {len(new_class_names)}\n"
            f"New ZIP classes: {len(new_names)}\n" + "\n".join(decisions) + "\n"
            f"New images in train: {split_counts['train']}\n"
            f"New images in val: {split_counts['val']}\n"
            f"New image duplicates skipped: {dup_count}\n"
            f"New boxes: {boxes}\nOriginal data in old train/val/test preserved.\n"
            f"No training performed; best.pt not modified.\n"
        )
        (stage / "merge_report.txt").write_text(report, encoding="utf-8")
        stage.rename(out)
    except Exception:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    print("\nDONE! New dataset:", out)
    print("New data.yaml:", out / "data.yaml")
    print("Merge log:", out / "merge_report.txt")


def main():
    parser = argparse.ArgumentParser(description="Safely merge Project 15 into existing YOLO dataset")
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--zip", default=DEFAULT_NEW)
    parser.add_argument("--out", default=DEFAULT_OUT)
    parser.add_argument("--no-prompt", action="store_true", help="Keep any non-exact matches as NEW classes without asking")
    args = parser.parse_args()
    merge(Path(args.base), Path(args.zip), Path(args.out), args.no_prompt)


if __name__ == "__main__":
    main()
