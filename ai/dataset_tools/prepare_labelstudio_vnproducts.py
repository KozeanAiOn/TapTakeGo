r"""Convert a Roboflow/Ultralytics YOLO detect dataset into editable Label Studio tasks.

Run in the existing YOLO .venv on Windows, which already includes PyYAML & Pillow:
    cd /d C:\yolo_shelf
    .venv\Scripts\activate
    python prepare_labelstudio_vnproducts.py

Inputs (read only):
    C:\yolo_shelf\dataset_vnproducts\data.yaml
    C:\yolo_shelf\dataset_vnproducts\{train,valid,test}\{images,labels}

Outputs:
    C:\yolo_shelf\labelstudio_import\label_config.xml
    C:\yolo_shelf\labelstudio_import\tasks_all.json
    C:\yolo_shelf\labelstudio_import\image_review.csv
    C:\yolo_shelf\labelstudio_import\warnings.txt
"""

import csv
import json
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

try:
    import yaml
    from PIL import Image
except ImportError as exc:
    raise SystemExit(
        "Missing dependency: run this script from the YOLO11 virtual environment "
        "or install PyYAML and Pillow. Original error: " + str(exc)
    )

BASE = Path(r"C:\yolo_shelf")
DATASET = BASE / "dataset_vnproducts"
OUTPUT = BASE / "labelstudio_import"
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def main():
    yaml_file = DATASET / "data.yaml"
    if not yaml_file.is_file():
        raise SystemExit(f"Missing {yaml_file}. Edit DATASET in the script if needed.")
    data_cfg = yaml.safe_load(yaml_file.read_text(encoding="utf-8-sig"))
    raw_names = data_cfg["names"]
    if isinstance(raw_names, dict):
        names = {int(index): str(label) for index, label in raw_names.items()}
    elif isinstance(raw_names, list):
        names = dict(enumerate(str(label) for label in raw_names))
    else:
        raise SystemExit("Unexpected names format in YAML")
    if len(names) != len(set(names.values())):
        raise SystemExit("Duplicate label names: Label Studio requires unique labels")
    if data_cfg.get("nc") is not None and data_cfg["nc"] != len(names):
        raise SystemExit(f"nc={data_cfg['nc']} differs from {len(names)} names")

    OUTPUT.mkdir(parents=True, exist_ok=True)
    xml_lines = [
        '<View>',
        '  <Image name="image" value="$image" zoom="true"/>',
        '  <RectangleLabels name="label" toName="image">',
    ]
    for index in sorted(names):
        xml_lines.append('    <Label value="' + escape(names[index], {'"': '&quot;'}) + '"/>')
    xml_lines += ['  </RectangleLabels>', '</View>']
    (OUTPUT / "label_config.xml").write_text("\n".join(xml_lines) + "\n", encoding="utf-8")

    tasks = []
    rows = []
    warnings = []
    total_boxes = 0

    for split in ("train", "valid", "test"):
        img_dir = DATASET / split / "images"
        lab_dir = DATASET / split / "labels"
        if not img_dir.is_dir():
            warnings.append(f"Missing images folder: {img_dir}")
            continue
        imgs = sorted((p for p in img_dir.iterdir()
                       if p.is_file() and p.suffix.lower() in ALLOWED_EXTENSIONS),
                      key=lambda p: p.name.lower())
        for img_path in imgs:
            label_path = lab_dir / (img_path.stem + ".txt")
            # Local file URL is relative to LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT=C:\yolo_shelf
            rel = f"dataset_vnproducts/{split}/images/{quote(img_path.name, safe='')}"
            task = {
                "data": {
                    "image": f"/data/local-files/?d={rel}",
                    "split": split,
                    "original_filename": img_path.name,
                }
            }
            regions = []
            if label_path.is_file():
                text = label_path.read_text(encoding="utf-8-sig").strip()
                if text:
                    try:
                        with Image.open(img_path) as image:
                            width, height = image.size
                    except Exception as exc:
                        warnings.append(f"Cannot read image {img_path}: {exc}")
                        width, height = 0, 0
                    for rownum, line in enumerate(text.splitlines(), start=1):
                        parts = line.split()
                        if len(parts) < 5:
                            warnings.append(f"Bad line {label_path}:{rownum}: {line}")
                            continue
                        try:
                            clsid = int(parts[0])
                            xc, yc, w, h = map(float, parts[1:5])
                        except (ValueError, TypeError):
                            warnings.append(f"Bad values {label_path}:{rownum}: {line}")
                            continue
                        if clsid not in names or not (0 <= xc <= 1 and 0 <= yc <= 1
                            and 0 < w <= 1 and 0 < h <= 1) or width <= 0 or height <= 0:
                            warnings.append(f"Invalid YOLO bbox {label_path}:{rownum}: {line}")
                            continue
                        x = 100 * (xc - w / 2)
                        y = 100 * (yc - h / 2)
                        if x < -0.01 or y < -0.01 or x + w * 100 > 100.01 or y + h * 100 > 100.01:
                            warnings.append(f"Bounding box exceeds image at {label_path}:{rownum}: {line}")
                            continue
                        regions.append({
                            "id": f"{split}_{len(tasks)}_{rownum}",
                            "type": "rectanglelabels",
                            "from_name": "label",
                            "to_name": "image",
                            "original_width": width,
                            "original_height": height,
                            "image_rotation": 0,
                            "value": {
                                "rotation": 0,
                                "x": max(0, x),
                                "y": max(0, y),
                                "width": 100 * w,
                                "height": 100 * h,
                                "rectanglelabels": [names[clsid]],
                            },
                        })
            if regions:
                # Actual annotations, not read-only predictions, so boxes can be edited.
                task["annotations"] = [{"result": regions}]
            task["data"]["yolo_status"] = "HAS_BOXES" if regions else "NO_BOXES"
            tasks.append(task)
            rows.append({
                "split": split,
                "file": img_path.name,
                "boxes": len(regions),
                "status": task["data"]["yolo_status"],
                "label_file_exists": label_path.is_file(),
            })
            total_boxes += len(regions)

    (OUTPUT / "tasks_all.json").write_text(
        json.dumps(tasks, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    with (OUTPUT / "image_review.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["split", "file", "boxes", "status", "label_file_exists"])
        writer.writeheader()
        writer.writerows(rows)
    (OUTPUT / "warnings.txt").write_text("\n".join(warnings) + "\n", encoding="utf-8")
    no_boxes = sum(1 for row in rows if not row["boxes"])
    print(f"DONE: {len(tasks)} images; {total_boxes} bounding boxes; {len(names)} classes")
    print(f"Review required: {no_boxes} images without valid boxes; {len(warnings)} warnings")
    print(f"Output folder: {OUTPUT}")
    print("1) Paste label_config.xml into Label Studio project's Labeling Interface -> Code")
    print("2) Import tasks_all.json through the project's Data Manager -> Import")
    print("3) Images must be served from LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT=C:\\yolo_shelf")


if __name__ == "__main__":
    main()
