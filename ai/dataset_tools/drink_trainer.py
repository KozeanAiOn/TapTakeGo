"""
Tap Take Go - Soft-Drink Dataset Collector & RTX 3050 Fine-Tuner (Acrylic Shelf Ready)
Automatically resolves Iriun Webcam / USB Webcam, keeps un-mirrored orientation matching
live camera_ai_service.py, supports 1-key Undo (U) & safe backup archive (--fresh / D),
and exports CUDA FP16 ONNX immediately after fine-tuning for 30 FPS inference.
"""
import argparse
import os
import random
import re
import shutil
import subprocess
import time
from datetime import datetime
from pathlib import Path

os.environ.setdefault("OPENCV_VIDEOIO_MSMF_ENABLE_HW_TRANSFORMS", "0")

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


def detect_windows_cameras():
    cams = []
    try:
        proc = subprocess.run(
            ["ffmpeg", "-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"],
            capture_output=True,
            text=True,
            timeout=6,
            encoding="utf-8",
            errors="replace",
        )
        output = (proc.stderr or "") + "\n" + (proc.stdout or "")
        idx = 0
        for line in output.splitlines():
            m = re.search(r'"([^"]+)"\s*\(video\)', line)
            if m:
                cams.append({"index": idx, "name": m.group(1).strip()})
                idx += 1
    except Exception:
        pass
    return cams


def resolve_camera_source(requested):
    raw = str(requested or "iriun").strip().lower()
    if raw.isdecimal():
        return int(raw), f"Camera {raw}"
    cams = detect_windows_cameras()
    if raw in ("iriun", "auto"):
        iriun = sorted(
            [c for c in cams if "iriun" in c["name"].lower()],
            key=lambda x: ("#2" in x["name"], x["index"]),
        )
        if iriun:
            return iriun[0]["index"], iriun[0]["name"]
        return 3, "Iriun Webcam (fallback 3)"
    if raw == "usb":
        non_virt = [
            c for c in cams
            if not any(k in c["name"].lower() for k in ("iriun", "obs", "virtual", "camo", "droidcam"))
        ]
        if non_virt:
            return non_virt[0]["index"], non_virt[0]["name"]
        return 0, "USB Webcam (fallback 0)"
    return requested, str(requested)


def archive_old_raw_dataset():
    imgs = list((RAW_DIR / "images").glob("*.jpg")) if (RAW_DIR / "images").is_dir() else []
    if not imgs:
        return None
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_dir = RAW_DIR.parent / f"drinks_raw_backup_{stamp}"
    shutil.move(str(RAW_DIR), str(backup_dir))
    print(f"[DATASET] Da cat {len(imgs)} anh cu sang thu muc sao luu: {backup_dir}")
    return backup_dir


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
    return img_path, lbl_path, len(lines)


def build_yolo_dataset(classes, val_ratio=0.15, seed=42):
    images = sorted((RAW_DIR / "images").glob("*.jpg"))
    if len(images) < 10:
        raise RuntimeError(f"Can it nhat 10 anh de train (hien co {len(images)} anh trong {RAW_DIR / 'images'}).")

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
        copy_paste=0.20,
        erasing=0.25,
        fliplr=0.0,       # Giu chieu chu logo tren lon giong camera ke hang thuc te
        degrees=8.0,
        translate=0.15,
        scale=0.45,
        hsv_s=0.65,
        hsv_v=0.45,       # Chong choi den ban / phan chieu hop mica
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

    # Re-export CUDA FP16 ONNX ngay sau khi train de dat 30 FPS tuc thi
    onnx_path = MODELS_DIR / "products_best_fp16.onnx"
    if onnx_path.is_file():
        onnx_path.unlink(missing_ok=True)
    if torch.cuda.is_available():
        try:
            print("[TRAIN] Dang xuat CUDA FP16 ONNX de chay 30 FPS...")
            exp_m = YOLO(str(prod_path))
            exported = exp_m.export(format="onnx", imgsz=imgsz, half=True, simplify=False, device=0)
            exp_p = Path(exported)
            if exp_p.is_file() and exp_p.resolve() != onnx_path.resolve():
                exp_p.replace(onnx_path)
            print(f"[TRAIN] Da xuat ONNX FP16 thanh cong: {onnx_path}")
        except Exception as e:
            print(f"[TRAIN] Luu y xuat ONNX (se tu xuat lai khi bat Camera AI): {e}")

    print(f"[TRAIN] HOAN TAT! Da cap nhat model nuoc ngot moi tai: {prod_path}")
    return prod_path


def open_live_camera(source):
    live = isinstance(source, int)
    attempts = [cv2.CAP_DSHOW, cv2.CAP_MSMF, cv2.CAP_ANY] if live else [cv2.CAP_ANY]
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


def run_collector(source, cam_label, classes, epochs, mirror=False):
    cap = open_live_camera(source)
    if cap is None:
        raise RuntimeError(
            f"Khong mo duoc camera {cam_label} (index {source}). Hay tat Camera AI dang chay tren Web/PowerShell truoc!"
        )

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
    boxes = []
    saved_history = []  # stack of lists of (img_path, lbl_path) for 1-key Undo (U)
    drag_start = None
    drag_now = None
    burst_left = 0
    burst_batch = []
    last_burst_ts = 0.0
    status_note = f"Cam: {cam_label} | Keo chuot khoanh TUNG LON RIENG -> Nhan S luu, B chup 10 anh, U hoan tac, T de Train!"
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

            # Safe burst recording (10 frames; keep cans strictly inside boxes!)
            now = time.perf_counter()
            if burst_left > 0 and (now - last_burst_ts) >= 0.25:
                ip, lp, _ = save_sample(clean_frame, boxes, classes)
                burst_batch.append((ip, lp))
                total_saved += 1
                burst_left -= 1
                last_burst_ts = now
                status_note = f"DANG CHUP LIEN TIEP ({10 - burst_left}/10) - GIU YEN VI TRI LON TRONG KHUNG!"
                if burst_left == 0:
                    saved_history.append(list(burst_batch))
                    burst_batch.clear()
                    status_note = f"Da luu 10 anh (nhan U neu muon hoan tac). Tong: {total_saved} anh."

            if burst_left > 0:
                cv2.rectangle(vis, (2, 58), (vis.shape[1] - 3, vis.shape[0] - 30), (0, 0, 255), 3)

            for idx, (cid, x1, y1, x2, y2) in enumerate(boxes):
                col = PALETTE[cid % len(PALETTE)]
                cv2.rectangle(vis, (x1, y1), (x2, y2), col, 2)
                cv2.putText(vis, f"{classes[cid]} #{idx+1}", (x1, max(20, y1 - 6)),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2, cv2.LINE_AA)

            if drag_start and drag_now:
                col = PALETTE[active_cls % len(PALETTE)]
                cv2.rectangle(vis, drag_start, drag_now, col, 2)

            cv2.rectangle(vis, (0, 0), (vis.shape[1], 56), (20, 20, 26), -1)
            cls_bar = "  ".join(
                f"[{i+1}:{name}]" if i == active_cls else f"{i+1}:{name}"
                for i, name in enumerate(classes[:9])
            )
            cv2.putText(
                vis,
                f"Loai: {classes[active_cls]} | Tong: {total_saved} anh | Lat(M): {'BAT' if mirror_view else 'TAT'} | {cls_bar}",
                (10, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.44, (0, 230, 255), 1, cv2.LINE_AA,
            )
            cv2.putText(
                vis,
                "S: Luu 1 | B: Chup 10 | N: Ke trong | U: Hoan tac | A: Goi y | X/C: Xoa box | T: TRAIN | Q: Thoat",
                (10, 44), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (220, 220, 220), 1, cv2.LINE_AA,
            )

            cv2.rectangle(vis, (0, vis.shape[0] - 28), (vis.shape[1], vis.shape[0]), (20, 20, 26), -1)
            cv2.putText(vis, status_note, (10, vis.shape[0] - 9), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (120, 255, 160), 1, cv2.LINE_AA)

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
            elif key == ord("u"):
                if saved_history:
                    last_batch = saved_history.pop()
                    removed = 0
                    for ip, lp in last_batch:
                        if ip.is_file():
                            ip.unlink(missing_ok=True)
                            removed += 1
                        if lp.is_file():
                            lp.unlink(missing_ok=True)
                    total_saved = max(0, total_saved - removed)
                    status_note = f"Da hoan tac xoa {removed} anh vua chup! Con lai: {total_saved} anh."
                else:
                    status_note = "Khong co anh vua chup nao de hoan tac."
            elif key in (ord("s"), 32):
                if boxes:
                    ip, lp, n_b = save_sample(clean_frame, boxes, classes)
                    saved_history.append([(ip, lp)])
                    total_saved += 1
                    status_note = f"Da luu 1 anh ({n_b} box). Tong: {total_saved} anh."
                else:
                    status_note = "Chua khoanh lon nao! Keo chuot khoanh tung lon hoac nhan N de luu ke trong."
            elif key == ord("n"):
                ip, lp, _ = save_sample(clean_frame, [], classes)
                saved_history.append([(ip, lp)])
                total_saved += 1
                status_note = f"Da luu anh KE MICA TRONG (0 lon). Tong: {total_saved} anh."
            elif key == ord("b"):
                if boxes:
                    burst_left = 10
                    burst_batch.clear()
                    last_burst_ts = 0.0
                else:
                    status_note = "Hay khoanh box quanh tung lon truoc khi nhan B!"
            elif key == ord("a") and helper_model is not None and helper_map:
                res = helper_model(clean_frame, conf=0.25, iou=0.65, classes=list(helper_map.keys()), verbose=False)[0]
                boxes.clear()
                if res.boxes is not None:
                    for b in res.boxes:
                        cid = helper_map.get(int(b.cls[0].item()))
                        if cid is not None:
                            x1, y1, x2, y2 = [int(v) for v in b.xyxy[0].tolist()]
                            boxes.append([cid, x1, y1, x2, y2])
                status_note = f"Goi y duoc {len(boxes)} box (kiem tra ky va xoa box lech bang X/C!)."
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
    parser.add_argument("--source", default="iriun", help='Camera source: "iriun", "usb", or numeric index')
    parser.add_argument("--classes", default="", help="Comma-separated drink classes")
    parser.add_argument("--train", action="store_true", help="Train directly from collected images")
    parser.add_argument("--fresh", action="store_true", help="Archive existing drinks_raw to backup before collecting fresh shelf data")
    parser.add_argument("--epochs", type=int, default=60, help="Training epochs")
    parser.add_argument("--mirror", action="store_true", help="Enable horizontal mirror flip (off by default to match live shelf cam)")
    args = parser.parse_args()

    if args.fresh:
        archive_old_raw_dataset()

    classes = load_or_init_classes(args.classes)
    if args.train:
        train_model(classes, epochs=args.epochs)
    else:
        src, cam_label = resolve_camera_source(args.source)
        run_collector(src, cam_label, classes, args.epochs, mirror=args.mirror)


if __name__ == "__main__":
    main()
