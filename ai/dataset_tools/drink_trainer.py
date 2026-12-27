"""
Tap Take Go - Soft-Drink Dataset Collector & RTX 3050 Fine-Tuner
Uses Camo (or any OpenCV camera) to quickly collect labeled soft-drink images
(rotated 360, side-by-side, stacked vertically, hand-occluded, negative desk backgrounds)
and fine-tunes YOLO11n into ai/models/products_best.pt.
"""
import argparse
import random
import shutil
import time
from pathlib import Path

import cv2
import torch
import yaml
from ultralytics import YOLO

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
MODELS_DIR = PROJECT_ROOT / "ai" / "models"
RAW_DIR = PROJECT_ROOT / "ai" / "datasets" / "drinks_raw"
DATASET_DIR = PROJECT_ROOT / "ai" / "datasets" / "drinks_custom"
RUNS_DIR = PROJECT_ROOT / "ai" / "runs" / "drinks_custom"

DEFAULT_CLASSES = ["Monster", "Monster_Zero", "Coca", "Coca_Zero", "Pepsi", "Sting"]

PALETTE = [
    (0, 230, 115),
    (255, 200, 0),
    (0, 140, 255),
    (255, 90, 200),
    (80, 220, 255),
    (120, 255, 80),
    (255, 130, 130),
    (200, 160, 255),
    (180, 255, 220),
]


def load_or_init_classes(cli_classes):
    classes_file = RAW_DIR / "classes.txt"
    if cli_classes:
        classes = [c.strip() for c in cli_classes.split(",") if c.strip()]
    elif classes_file.is_file():
        classes = [line.strip() for line in classes_file.read_text(encoding="utf-8").splitlines() if line.strip()]
    else:
        classes = list(DEFAULT_CLASSES)
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    (RAW_DIR / "images").mkdir(parents=True, exist_ok=True)
    (RAW_DIR / "labels").mkdir(parents=True, exist_ok=True)
    classes_file.write_text("\n".join(classes) + "\n", encoding="utf-8")
    return classes


def save_sample(frame, boxes, classes):
    ts = int(time.time() * 1000)
    img_path = RAW_DIR / "images" / f"drink_{ts}.jpg"
    lbl_path = RAW_DIR / "labels" / f"drink_{ts}.txt"
    h, w = frame.shape[:2]
    cv2.imwrite(str(img_path), frame)
    lines = []
    for cls_id, x1, y1, x2, y2 in boxes:
        cx = ((x1 + x2) / 2.0) / w
        cy = ((y1 + y2) / 2.0) / h
        bw = (x2 - x1) / float(w)
        bh = (y2 - y1) / float(h)
        if bw > 0.01 and bh > 0.01:
            lines.append(f"{cls_id} {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}")
    lbl_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
    return len(lines)


def build_yolo_dataset(classes, val_ratio=0.15, seed=42):
    images = sorted((RAW_DIR / "images").glob("*.jpg"))
    if len(images) < 10:
        raise RuntimeError(f"Can it nhat 10 anh de train (hien co {len(images)} anh trong {RAW_DIR / 'images'}).")

    # Keep only class IDs that actually appear at least once, or preserve full classes list
    if DATASET_DIR.exists():
        shutil.rmtree(DATASET_DIR)
    for split in ("train", "val"):
        (DATASET_DIR / "images" / split).mkdir(parents=True, exist_ok=True)
        (DATASET_DIR / "labels" / split).mkdir(parents=True, exist_ok=True)

    rng = random.Random(seed)
    shuffled = list(images)
    rng.shuffle(shuffled)
    val_count = max(2, int(round(len(shuffled) * val_ratio)))
    val_set = set(shuffled[:val_count])

    for img_path in shuffled:
        split = "val" if img_path in val_set else "train"
        lbl_path = RAW_DIR / "labels" / f"{img_path.stem}.txt"
        shutil.copy2(img_path, DATASET_DIR / "images" / split / img_path.name)
        if lbl_path.is_file():
            shutil.copy2(lbl_path, DATASET_DIR / "labels" / split / lbl_path.name)
        else:
            (DATASET_DIR / "labels" / split / f"{img_path.stem}.txt").write_text("", encoding="utf-8")

    data_yaml = {
        "path": str(DATASET_DIR.resolve()),
        "train": "images/train",
        "val": "images/val",
        "names": {i: name for i, name in enumerate(classes)},
    }
    yaml_path = DATASET_DIR / "data.yaml"
    yaml_path.write_text(yaml.safe_dump(data_yaml, sort_keys=False, allow_unicode=True), encoding="utf-8")
    return yaml_path, len(shuffled) - len(val_set), len(val_set)


def train_model(classes, epochs=60, imgsz=640, batch=16):
    yaml_path, n_train, n_val = build_yolo_dataset(classes)
    base_weights = MODELS_DIR / "yolo11n.pt"
    if not base_weights.is_file():
        base_weights = "yolo11n.pt"

    device = "0" if torch.cuda.is_available() else "cpu"
    print(f"[TRAIN] Dataset: {n_train} train / {n_val} val | Classes: {classes} | Device: {device}")

    if RUNS_DIR.exists():
        shutil.rmtree(RUNS_DIR)

    model = YOLO(str(base_weights))
    model.train(
        data=str(yaml_path),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=device,
        project=str(RUNS_DIR.parent),
        name=RUNS_DIR.name,
        exist_ok=True,
        mosaic=1.0,
        mixup=0.15,
        erasing=0.35,
        degrees=10.0,
        scale=0.35,
        hsv_v=0.4,
        patience=20,
        workers=2,
    )

    trained_best = RUNS_DIR / "weights" / "best.pt"
    if not trained_best.is_file():
        raise RuntimeError("Khong tim thay file weights/best.pt sau khi train.")

    prod_path = MODELS_DIR / "products_best.pt"
    backup_path = MODELS_DIR / "products_best_156cls.pt.bak"
    if prod_path.is_file() and not backup_path.is_file():
        shutil.copy2(prod_path, backup_path)
        print(f"[TRAIN] Da sao luu model 156 class cu tai: {backup_path}")

    shutil.copy2(trained_best, prod_path)
    shutil.copy2(trained_best, MODELS_DIR / "best.pt")
    stale_onnx = MODELS_DIR / "products_best_fp16.onnx"
    if stale_onnx.is_file():
        stale_onnx.unlink(missing_ok=True)
    print(f"[TRAIN] HOAN TAT! Da cap nhat model nuoc ngot moi tai: {prod_path}")
    return prod_path


def open_live_camera(source):
    """Open camera preferring backends that actually produce non-black frames (fixes Camo DSHOW black screen)."""
    live = isinstance(source, int)
    attempts = [cv2.CAP_MSMF, cv2.CAP_DSHOW, cv2.CAP_ANY] if live else [cv2.CAP_ANY]
    for api in attempts:
        cap = cv2.VideoCapture(source, api)
        if not cap.isOpened():
            cap.release()
            continue
        if live:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
            cap.set(cv2.CAP_PROP_FPS, 30)
        for _ in range(10 if live else 1):
            ok, frame = cap.read()
            if ok and frame is not None and frame.size and (not live or int(frame.max()) > 3):
                return cap
        cap.release()
    return None


def run_collector(source, classes, epochs, mirror=True):
    cap = open_live_camera(source)
    if cap is None:
        raise RuntimeError(f"Khong mo duoc camera source {source} (hoac camera chi tra anh den). Hay tat Camera AI tren Web va kiem tra Camo Studio!")

    # Optional pre-annotator from existing model
    helper_model = None
    helper_map = {}
    prod_weights = MODELS_DIR / "products_best.pt"
    if prod_weights.is_file():
        helper_model = YOLO(str(prod_weights))
        norm_target = {c.lower(): i for i, c in enumerate(classes)}
        for cid, cname in helper_model.names.items():
            if cname.lower() in norm_target:
                helper_map[int(cid)] = norm_target[cname.lower()]

    active_cls = 0
    mirror_view = mirror
    boxes = []  # list of [cls_id, x1, y1, x2, y2] in 960px display space
    drag_start = None
    drag_now = None
    burst_left = 0
    last_burst_ts = 0.0
    status_note = "Keo chuot khoanh lon -> Nhan S luu 1 anh, B chup 20 anh khi xoay/che tay, T de Train!"
    total_saved = len(list((RAW_DIR / "images").glob("*.jpg")))

    win = "Tap Take Go - Drink Dataset Collector"
    cv2.namedWindow(win, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(win, 1120, 680)

    def on_mouse(event, x, y, flags, param):
        nonlocal drag_start, drag_now, boxes
        if event == cv2.EVENT_LBUTTONDOWN:
            drag_start = (x, y)
            drag_now = (x, y)
        elif event == cv2.EVENT_MOUSEMOVE and drag_start is not None:
            drag_now = (x, y)
        elif event == cv2.EVENT_LBUTTONUP and drag_start is not None:
            x1, y1 = min(drag_start[0], x), min(drag_start[1], y)
            x2, y2 = max(drag_start[0], x), max(drag_start[1], y)
            drag_start = None
            drag_now = None
            if (x2 - x1) >= 16 and (y2 - y1) >= 20:
                boxes.append([active_cls, x1, y1, x2, y2])

    cv2.setMouseCallback(win, on_mouse)

    try:
        while True:
            ok, raw = cap.read()
            if not ok or raw is None:
                continue

            if mirror_view:
                raw = cv2.flip(raw, 1)

            h, w = raw.shape[:2]
            target_w = 960
            if w > target_w:
                scale = target_w / float(w)
                frame = cv2.resize(raw, (target_w, int(round(h * scale))))
            else:
                frame = raw.copy()

            clean_frame = frame.copy()
            vis = frame.copy()

            # Burst recording (captures 20 occluded/moving-hand frames automatically)
            now = time.perf_counter()
            if burst_left > 0 and (now - last_burst_ts) >= 0.18:
                save_sample(clean_frame, boxes, classes)
                total_saved += 1
                burst_left -= 1
                last_burst_ts = now
                status_note = f"Dang chup lien tiep... con {burst_left} anh (Hay dua tay che/xoay nhe lon)"
                if burst_left == 0:
                    status_note = f"Da luu xong chuoi 20 anh! Tong: {total_saved} anh."

            for idx, (cid, x1, y1, x2, y2) in enumerate(boxes):
                col = PALETTE[cid % len(PALETTE)]
                cv2.rectangle(vis, (x1, y1), (x2, y2), col, 2)
                cv2.putText(vis, f"{classes[cid]} #{idx+1}", (x1, max(20, y1 - 6)),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2, cv2.LINE_AA)

            if drag_start and drag_now:
                col = PALETTE[active_cls % len(PALETTE)]
                cv2.rectangle(vis, drag_start, drag_now, col, 2)

            # HUD header + class bar
            cv2.rectangle(vis, (0, 0), (vis.shape[1], 56), (20, 20, 26), -1)
            cls_bar = "  ".join(
                f"[{i+1}:{name}]" if i == active_cls else f"{i+1}:{name}"
                for i, name in enumerate(classes[:9])
            )
            cv2.putText(vis, f"Dang chon: {classes[active_cls]} | Tong anh: {total_saved} | Lat guong(M): {'BAT' if mirror_view else 'TAT'} | {cls_bar}",
                        (10, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 230, 255), 1, cv2.LINE_AA)
            cv2.putText(vis, "S: Luu 1 | B: Chup 20 | N: Nen trong | M: Lat trai/phai | A: Goi y | X/C: Xoa | T: TRAIN | Q: Thoat",
                        (10, 44), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (220, 220, 220), 1, cv2.LINE_AA)

            cv2.rectangle(vis, (0, vis.shape[0] - 28), (vis.shape[1], vis.shape[0]), (20, 20, 26), -1)
            cv2.putText(vis, status_note, (10, vis.shape[0] - 9), cv2.FONT_HERSHEY_SIMPLEX, 0.46, (120, 255, 160), 1, cv2.LINE_AA)

            cv2.imshow(win, vis)
            key = cv2.waitKey(15) & 0xFF
            if key == ord("q") or key == 27:
                break
            elif ord("1") <= key <= ord("9"):
                idx = key - ord("1")
                if idx < len(classes):
                    active_cls = idx
                    status_note = f"Da chuyen sang loai: {classes[active_cls]}"
            elif key == ord("x") and boxes:
                boxes.pop()
                status_note = "Da xoa box vua ve."
            elif key == ord("c"):
                boxes.clear()
                status_note = "Da xoa tat ca box tren khung."
            elif key in (ord("s"), 32):
                if boxes:
                    save_sample(clean_frame, boxes, classes)
                    total_saved += 1
                    status_note = f"Da luu 1 anh ({len(boxes)} box). Tong: {total_saved} anh."
                else:
                    status_note = "Chua co box nao! Keo chuot khoanh lon hoac nhan N de luu anh nen trong."
            elif key == ord("n"):
                save_sample(clean_frame, [], classes)
                total_saved += 1
                status_note = f"Da luu anh NEN TRONG (khong co lon). Tong: {total_saved} anh."
            elif key == ord("b"):
                if boxes:
                    burst_left = 20
                    last_burst_ts = 0.0
                else:
                    status_note = "Hay khoanh box quanh lon truoc khi nhan B!"
            elif key == ord("a") and helper_model is not None and helper_map:
                res = helper_model(clean_frame, conf=0.30, classes=list(helper_map.keys()), verbose=False)[0]
                boxes.clear()
                if res.boxes is not None:
                    for b in res.boxes:
                        cid = helper_map.get(int(b.cls[0].item()))
                        if cid is not None:
                            x1, y1, x2, y2 = [int(v) for v in b.xyxy[0].tolist()]
                            boxes.append([cid, x1, y1, x2, y2])
                status_note = f"Tu goi y duoc {len(boxes)} box (ban co the chinh/xoa bang X)."
            elif key == ord("m"):
                mirror_view = not mirror_view
                boxes.clear()
                status_note = f"Da {'BAT' if mirror_view else 'TAT'} lat guong trai/phai."
            elif key == ord("t"):
                cap.release()
                cv2.destroyAllWindows()
                train_model(classes, epochs=epochs)
                return
    finally:
        cap.release()
        cv2.destroyAllWindows()


def main():
    parser = argparse.ArgumentParser(description="Tap Take Go Soft-Drink Collector & Trainer")
    parser.add_argument("--source", default="1", help="Camera index (default 1 for Camo)")
    parser.add_argument("--classes", default="", help="Comma-separated drink classes")
    parser.add_argument("--train", action="store_true", help="Train directly from collected images")
    parser.add_argument("--epochs", type=int, default=60, help="Training epochs")
    parser.add_argument("--no-mirror", action="store_true", help="Disable horizontal mirror flip")
    args = parser.parse_args()

    classes = load_or_init_classes(args.classes)
    if args.train:
        train_model(classes, epochs=args.epochs)
    else:
        src = int(args.source) if str(args.source).isdecimal() else args.source
        run_collector(src, classes, args.epochs, mirror=(not args.no_mirror))


if __name__ == "__main__":
    main()
