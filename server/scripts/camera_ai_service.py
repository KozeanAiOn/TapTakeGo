"""
Tap Take Go - Camera AI Vision Streaming Service
Integrates with Camo Phone Camera (source 3) and YOLO Product/Customer Detection
Matching configuration from: run_shelf.cmd --source 3 --device 0 --imgsz 640 --product-imgsz 640
"""
import argparse
import json
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import threading
import time
import unicodedata

# Prevent OpenCV Windows Media Foundation (CAP_MSMF) from stalling 10-30s on camera open
os.environ.setdefault("OPENCV_VIDEOIO_MSMF_ENABLE_HW_TRANSFORMS", "0")

try:
    import cv2
    import numpy as np
    import torch
    from ultralytics import YOLO
except ImportError as err:
    print(f"[FATAL] Missing required library: {err}")
    print("Please ensure tap-take-go/ai/.venv is used.")
    sys.exit(1)

# Model Paths - Check local project models first, then fallback to external workspace
PROJECT_DIR = Path(__file__).resolve().parent.parent.parent
LOCAL_MODELS_DIR = PROJECT_DIR / "ai" / "models"
TRACKING_DIR = PROJECT_DIR / "ai" / "tracking"
if str(TRACKING_DIR) not in sys.path:
    sys.path.insert(0, str(TRACKING_DIR))

try:
    from customer_identity import CustomerIdentityManager, Person as ReIDPerson, normalize as reid_normalize, cosine as reid_cosine
    from ultralytics.trackers.utils.reid import ReID
    REID_AVAILABLE = True
except Exception as _reid_imp_err:
    print(f"[AI Vision] ReID module unavailable: {_reid_imp_err}", flush=True)
    REID_AVAILABLE = False

try:
    from face_features import FaceFeatures
    FACE_FEATURES_AVAILABLE = True
except Exception as _face_imp_err:
    print(f"[AI Vision] FaceFeatures unavailable: {_face_imp_err}", flush=True)
    FACE_FEATURES_AVAILABLE = False

YOLO_V5_DIR = Path(r"C:\yolo_shelf\Shelf_AI_v5_camera_fix_05")
YOLO_SHELF_DIR = Path(r"C:\yolo_shelf\Shelf_AI_v5 - Copy")

REID_MODEL_PATH = LOCAL_MODELS_DIR / "yolo26n-reid.onnx"
FACE_MODELS_DIR = LOCAL_MODELS_DIR / "face_models"
ENROLLED_FACES_PATH = LOCAL_MODELS_DIR / "enrolled_faces.json"
CUSTOMER_TRACKER_CFG = TRACKING_DIR / "customer_tracker.yaml"

if (LOCAL_MODELS_DIR / "products_best.pt").is_file():
    PRODUCTS_MODEL_PATH = LOCAL_MODELS_DIR / "products_best.pt"
elif (LOCAL_MODELS_DIR / "best.pt").is_file():
    PRODUCTS_MODEL_PATH = LOCAL_MODELS_DIR / "best.pt"
elif (YOLO_V5_DIR / "models" / "products_best.pt").is_file():
    PRODUCTS_MODEL_PATH = YOLO_V5_DIR / "models" / "products_best.pt"
elif (YOLO_SHELF_DIR / "models" / "products_best.pt").is_file():
    PRODUCTS_MODEL_PATH = YOLO_SHELF_DIR / "models" / "products_best.pt"
else:
    PRODUCTS_MODEL_PATH = Path(r"C:\yolo_shelf\shelf_friend_quickstart\best.pt")

if (LOCAL_MODELS_DIR / "yolo11n-pose.pt").is_file():
    PERSON_MODEL_PATH = LOCAL_MODELS_DIR / "yolo11n-pose.pt"
elif (LOCAL_MODELS_DIR / "yolo11n.pt").is_file():
    PERSON_MODEL_PATH = LOCAL_MODELS_DIR / "yolo11n.pt"
elif (YOLO_V5_DIR / "models" / "yolo11n.pt").is_file():
    PERSON_MODEL_PATH = YOLO_V5_DIR / "models" / "yolo11n.pt"
elif (YOLO_SHELF_DIR / "models" / "yolo11n.pt").is_file():
    PERSON_MODEL_PATH = YOLO_SHELF_DIR / "models" / "yolo11n.pt"
else:
    PERSON_MODEL_PATH = Path(r"C:\yolo_shelf\shelf_friend_quickstart\yolo11n.pt")

class AIState:
    def __init__(self):
        self.lock = threading.Lock()
        self.shelf_frame_lock = threading.Lock()
        self.person_frame_lock = threading.Lock()
        self.frame_cond = threading.Condition(self.shelf_frame_lock)
        self.person_frame_cond = threading.Condition(self.person_frame_lock)
        self.running = True
        self.camera_active = True
        self.camera_source = 2  # Resolved index for Shelf / Products
        self.source_profile = "iriun"  # "iriun" | "usb"
        self.dual_cam = False
        self.person_source = 3  # Resolved index for Customer Re-ID
        self.person_profile = "usb"  # "iriun" | "usb"
        self.model_mode = "both"  # "both", "products", "person"
        self.conf_threshold = 0.30
        self.imgsz = 640
        self.product_imgsz = 640
        self.fps = 0.0
        self.person_fps = 0.0
        self.ai_prod_fps = 0.0
        self.ai_person_fps = 0.0
        self.resolution = (1280, 720)
        self.person_resolution = (1280, 720)
        self.mirror = False
        self.shelf_mirror = False
        self.shelf_flip_v = False
        self.person_mirror = True
        self.person_flip_v = False
        self.cross_cam_invert = False  # Invert Left<->Right mapping between Shelf Cam and Person Cam
        self.device = "0" if torch.cuda.is_available() else "cpu"
        self.detections = []
        self.customer_detected = False
        self.customer_count = 0
        self.customers_present = []
        self.customer_labels = {}
        self.customer_user_ids = {}
        self.store_active_users = []  # Authoritative in-store RFID customers: [{"user_id", "name"}]
        self.session_faces = {}       # Temporary SFace vectors learned after RFID entry for current visit
        self.customer_sleeve_hists = {}  # Smoothed non-skin HSV sleeve/shirt color vectors per cid
        self.person_motion_state = {} # Track wrist motion per cid for grab/reach detection
        self.person_reach_memory = {} # Recent arm-reach timestamps & velocity bursts per cid
        self.enrolled_faces = {}
        self.face_encoder_ref = None
        self.face_infer_lock = threading.Lock()
        self.person_raw_lock = threading.Lock()
        self.last_person_raw_frame = None
        self.pending_entry_bindings = []
        self.recent_interactions = []
        self.recent_pickup_events = []
        self.last_frame_jpeg = None
        self.frame_counter = 0
        self.last_person_frame_jpeg = None
        self.person_frame_counter = 0
        self.shelf_roi = [0.08, 0.20, 0.92, 0.92]  # Normalized [x1, y1, x2, y2]
        self.product_names = {}
        self.reset_customers_requested = False
        self.available_cameras = []

state = AIState()


def load_enrolled_faces():
    """Load persistent customer Face ID (SFace 128-D) embeddings from disk."""
    if not ENROLLED_FACES_PATH.is_file():
        return
    try:
        raw = json.loads(ENROLLED_FACES_PATH.read_text(encoding="utf-8"))
        loaded = {}
        for uid, entry in (raw or {}).items():
            name = str(entry.get("name") or "").strip()
            embs = []
            for vec in entry.get("embeddings") or []:
                nv = reid_normalize(vec) if REID_AVAILABLE else None
                if nv is not None and nv.size >= 64:
                    embs.append(nv)
            if name and embs:
                loaded[str(uid)] = {"user_id": str(uid), "name": name, "embeddings": embs[:12]}
        with state.lock:
            state.enrolled_faces = loaded
        print(f"[AI Vision] Loaded {len(loaded)} persistent Face ID profiles from {ENROLLED_FACES_PATH.name}", flush=True)
    except Exception as e:
        print(f"[AI Vision] Enrolled faces load notice: {e}", flush=True)


def save_enrolled_faces():
    """Persist customer Face ID embeddings cleanly to disk."""
    try:
        with state.lock:
            serializable = {
                uid: {
                    "user_id": uid,
                    "name": entry["name"],
                    "embeddings": [[round(float(x), 5) for x in v.tolist()] for v in entry["embeddings"][:12]],
                }
                for uid, entry in state.enrolled_faces.items()
                if entry.get("name") and entry.get("embeddings")
            }
        ENROLLED_FACES_PATH.parent.mkdir(parents=True, exist_ok=True)
        ENROLLED_FACES_PATH.write_text(json.dumps(serializable, ensure_ascii=False), encoding="utf-8")
    except Exception as e:
        print(f"[AI Vision] Enrolled faces save notice: {e}", flush=True)


def match_enrolled_face(face_vec, enrolled_snapshot):
    """Match a live SFace 128-D vector against persistent enrolled customer faces."""
    if face_vec is None or not enrolled_snapshot or not REID_AVAILABLE:
        return None
    scored = []
    for uid, entry in enrolled_snapshot.items():
        embs = entry.get("embeddings") or []
        if not embs:
            continue
        best_sim = max(reid_cosine(face_vec, ref) for ref in embs)
        scored.append((best_sim, uid, entry["name"]))
    if not scored:
        return None
    scored.sort(key=lambda item: item[0], reverse=True)
    best_sim, best_uid, best_name = scored[0]
    second_sim = scored[1][0] if len(scored) > 1 else -1.0
    if best_sim >= 0.40 and (best_sim - second_sim) >= 0.06:
        return best_uid, best_name, best_sim
    return None


def enroll_face_from_live_camera(user_id, name, samples=4):
    """Capture 1..samples crisp SFace 128-D face embeddings from the active Person Camera for a customer."""
    enc = state.face_encoder_ref
    if enc is None:
        return False, "Bộ nhận diện khuôn mặt (YuNet + SFace) chưa sẵn sàng.", []

    collected = []
    seen_multi_face = False
    for attempt in range(max(4, int(samples) + 3)):
        with state.person_raw_lock:
            frame = state.last_person_raw_frame.copy() if state.last_person_raw_frame is not None else None
        if frame is None:
            time.sleep(0.12)
            continue
        try:
            height, width = frame.shape[:2]
            scale = min(1.0, 480.0 / max(height, width))
            small = cv2.resize(frame, (round(width * scale), round(height * scale)))
            with state.face_infer_lock:
                enc.detector.setInputSize((small.shape[1], small.shape[0]))
                _, faces = enc.detector.detect(small)
            if faces is not None and len(faces) > 0:
                valid_faces = []
                for det in faces:
                    f = det.copy()
                    f[:14] /= scale
                    if min(f[2:4]) >= 40 and np.linalg.norm(f[4:6] - f[6:8]) >= 14:
                        valid_faces.append(f)
                if len(valid_faces) > 1:
                    valid_faces.sort(key=lambda x: float(x[2] * x[3]), reverse=True)
                    # Require the foreground person enrolling to be clearly dominant, otherwise avoid mixing faces
                    if float(valid_faces[0][2] * valid_faces[0][3]) < 1.8 * float(valid_faces[1][2] * valid_faces[1][3]):
                        seen_multi_face = True
                        time.sleep(0.14)
                        continue
                if valid_faces:
                    target_face = valid_faces[0]
                    with state.face_infer_lock:
                        aligned = enc.recognizer.alignCrop(frame, target_face)
                        raw_feat = enc.recognizer.feature(aligned).copy()
                    norm_feat = reid_normalize(raw_feat)
                    if norm_feat is not None:
                        if not collected or all(reid_cosine(norm_feat, c) < 0.985 for c in collected):
                            collected.append(norm_feat)
                        if len(collected) >= int(samples):
                            break
        except Exception as e:
            print(f"[AI Vision] Enroll face frame notice: {e}", flush=True)
        time.sleep(0.14)

    if not collected:
        if seen_multi_face:
            return False, "Có nhiều hơn 1 khuôn mặt sát nhau trước camera. Hãy để đúng 1 khách đứng trước Camera Khách Hàng khi đăng ký!", []
        return False, "Không thấy khuôn mặt rõ trước Camera Khách Hàng. Hãy bật Camera AI và đứng nhìn thẳng vào Camera Khách Hàng!", []

    with state.lock:
        existing = state.enrolled_faces.get(str(user_id), {"user_id": str(user_id), "name": name, "embeddings": []})
        merged = list(existing.get("embeddings") or [])
        for vec in collected:
            if all(reid_cosine(vec, old) < 0.96 for old in merged):
                merged.append(vec.copy())
        if len(merged) > 12:
            merged = merged[-12:]
        state.enrolled_faces[str(user_id)] = {
            "user_id": str(user_id),
            "name": str(name),
            "embeddings": merged,
        }
        # Clear any stale pending entry with same name so real Face ID owns it cleanly
        norm_new = _ascii_label(name).lower().strip()
        state.pending_entry_bindings = [
            pb for pb in state.pending_entry_bindings
            if _ascii_label(pb.get("name", "")).lower().strip() != norm_new
        ]
        out_embs = [[round(float(x), 5) for x in v.tolist()] for v in merged]

    save_enrolled_faces()
    return True, f"Đã lưu Face ID thành công cho {name} ({len(out_embs)} góc mặt)!", out_embs


def detect_windows_cameras():
    """Return DirectShow video devices in exact OpenCV CAP_DSHOW index order."""
    cams = []
    try:
        proc = subprocess.run(
            ["ffmpeg", "-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"],
            capture_output=True,
            text=True,
            timeout=6,
            encoding="utf-8",
            errors="replace"
        )
        output = (proc.stderr or "") + "\n" + (proc.stdout or "")
        idx = 0
        for line in output.splitlines():
            m = re.search(r'"([^"]+)"\s*\(video\)', line)
            if m:
                cams.append({"index": idx, "name": m.group(1).strip()})
                idx += 1
    except Exception as e:
        print(f"[AI Vision] Camera enumeration via ffmpeg skipped: {e}", flush=True)
    return cams


def _is_virtual_cam(name):
    n = (name or "").lower()
    return any(k in n for k in ("iriun", "obs", "virtual", "camo", "droidcam", "snap"))


def _is_laptop_cam(name):
    n = (name or "").lower()
    return any(
        k in n
        for k in (
            "hp ",
            "wide vision",
            "integrated",
            "built-in",
            "facetime",
            "hd user facing",
            "lenovo",
            "asus",
            "acer",
            "dell",
            "realtek",
        )
    )


def infer_camera_profile(index, cams, fallback="usb"):
    cam = next((c for c in cams if int(c["index"]) == int(index)), None)
    if cam and "iriun" in cam["name"].lower():
        return "iriun"
    if cam:
        return "usb"
    return fallback


def resolve_named_camera(requested, cams, default_kind="iriun", exclude_index=None):
    """Resolve 'iriun', 'usb', 'auto', or numeric index into (resolved_index, profile)."""
    raw = str(requested if requested is not None else default_kind).strip().lower()
    if raw == "auto" or raw == "":
        raw = default_kind

    if raw == "iriun":
        iriun = sorted(
            [c for c in cams if "iriun" in c["name"].lower()],
            key=lambda x: ("#2" in x["name"], x["index"])
        )
        if exclude_index is not None:
            non_excl = [c for c in iriun if c["index"] != exclude_index]
            if non_excl:
                return non_excl[0]["index"], "iriun"
        if iriun:
            return iriun[0]["index"], "iriun"
        return 2, "iriun"

    if raw == "usb":
        # Priority 1: External USB Webcam; Priority 2: Integrated Laptop Webcam
        ext = [c for c in cams if not _is_virtual_cam(c["name"]) and not _is_laptop_cam(c["name"])]
        laptop = [c for c in cams if _is_laptop_cam(c["name"])]
        for pool in (ext, laptop):
            if exclude_index is not None:
                non_excl = [c for c in pool if c["index"] != exclude_index]
                if non_excl:
                    return non_excl[0]["index"], "usb"
            if pool:
                return pool[0]["index"], "usb"
        other = [c for c in cams if c["index"] != exclude_index]
        if other:
            return other[0]["index"], "usb"
        return 3, "usb"

    if raw.isdecimal():
        idx = int(raw)
        return idx, infer_camera_profile(idx, cams, fallback=default_kind)

    return requested, default_kind


def resolve_auto_cameras(cams, requested_shelf, requested_person):
    """Pick Shelf ('iriun' default) and Person ('usb' default) indices + profiles."""
    shelf_src, shelf_profile = resolve_named_camera(requested_shelf, cams, default_kind="iriun")
    person_src, person_profile = resolve_named_camera(
        requested_person,
        cams,
        default_kind="usb",
        exclude_index=shelf_src if str(requested_person).strip().lower() == "auto" else None
    )
    return shelf_src, person_src, shelf_profile, person_profile

# Whitelist only soft-drink / beverage classes from products_best.pt (excludes snacks, soap, noodles, etc.)
SOFT_DRINK_EXACT = {
    "Monster",
    "Monster_Zero",
    "Coca_Vanila",
    "coca_zero_vani",
    "coca_zero_nangcap",
}
SOFT_DRINK_PREFIXES = ("NUOC_", "NUOCCAM_", "TRA_")


def resolve_soft_drink_ids(names_dict):
    """Return sorted class IDs belonging strictly to soft drinks when using the 156-class model."""
    if not names_dict or len(names_dict) <= 30:
        # Custom fine-tuned drink-only model: keep all classes
        return None
    ids = []
    for cid, cname in names_dict.items():
        if cname in SOFT_DRINK_EXACT or any(cname.startswith(p) for p in SOFT_DRINK_PREFIXES):
            ids.append(int(cid))
    return sorted(ids) if ids else None


def _ascii_label(text):
    """Strip Vietnamese diacritics for OpenCV Hershey font rendering."""
    if not text:
        return ""
    text = str(text).replace("đ", "d").replace("Đ", "D")
    norm = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in norm if not unicodedata.combining(ch))


def _bbox_iou(box_a, box_b):
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
    if inter <= 0:
        return 0.0
    area_a = max(1, (ax2 - ax1) * (ay2 - ay1))
    area_b = max(1, (bx2 - bx1) * (by2 - by1))
    return inter / float(area_a + area_b - inter)


def has_person_core(kp, bw, bh):
    """Accept visible torso/shoulders OR a clear close-up face/head; reject isolated arms/hands."""
    if bw < 40 or bh < 70:
        return False
    if kp is None or len(kp) < 13:
        return True
    nose, l_eye, r_eye = float(kp[0][2]), float(kp[1][2]), float(kp[2][2])
    l_ear, r_ear = float(kp[3][2]), float(kp[4][2])
    l_sh, r_sh = float(kp[5][2]), float(kp[6][2])
    l_hip, r_hip = float(kp[11][2]), float(kp[12][2])
    both_shoulders = (l_sh >= 0.35 and r_sh >= 0.35)
    shoulder_plus_anchor = (
        (l_sh >= 0.40 or r_sh >= 0.40)
        and (nose >= 0.35 or l_eye >= 0.35 or r_eye >= 0.35 or l_hip >= 0.35 or r_hip >= 0.35)
    )
    # Close-up customer face/head (shoulders clipped below camera edge): an isolated arm never has nose + eyes
    face_core = sum(1 for v in (nose, l_eye, r_eye) if v >= 0.45)
    face_any = sum(1 for v in (nose, l_eye, r_eye, l_ear, r_ear) if v >= 0.40)
    clear_head_face = (
        (face_core >= 2 or (nose >= 0.50 and face_any >= 2))
        and bw >= 55 and bh >= 75
    )
    return bool(both_shoulders or shoulder_plus_anchor or clear_head_face)


def extract_fused_appearance(frame, box, reid_vec, keypoints=None):
    """Fuse deep Re-ID vector with shoulder-anchored torso HSV clothing histogram."""
    base_vec = reid_normalize(reid_vec)
    if base_vec is None:
        return None
    x1, y1, x2, y2 = map(int, box)
    w = max(1, x2 - x1)
    h = max(1, y2 - y1)
    tx1 = max(0, x1 + int(0.18 * w))
    tx2 = min(frame.shape[1], x2 - int(0.18 * w))
    ty1 = max(0, y1 + int(0.28 * h))
    ty2 = min(frame.shape[0], y1 + int(0.85 * h))

    if keypoints is not None and len(keypoints) >= 13 and keypoints[5][2] >= 0.40 and keypoints[6][2] >= 0.40:
        sx_min = int(min(keypoints[5][0], keypoints[6][0]))
        sx_max = int(max(keypoints[5][0], keypoints[6][0]))
        sy_top = int(min(keypoints[5][1], keypoints[6][1]))
        sw = sx_max - sx_min
        if sw >= 18:
            pad_x = int(0.08 * sw)
            tx1 = max(0, sx_min + pad_x)
            tx2 = min(frame.shape[1], sx_max - pad_x)
            ty1 = max(0, sy_top)
            if keypoints[11][2] >= 0.35 or keypoints[12][2] >= 0.35:
                hip_y = int(max(
                    keypoints[11][1] if keypoints[11][2] >= 0.35 else sy_top,
                    keypoints[12][1] if keypoints[12][2] >= 0.35 else sy_top,
                ))
                ty2 = min(frame.shape[0], max(ty1 + 20, hip_y))
            else:
                ty2 = min(frame.shape[0], y2)

    crop = frame[ty1:ty2, tx1:tx2]
    if crop.size == 0 or crop.shape[0] < 8 or crop.shape[1] < 8:
        # Fallback to full person box (e.g. close-up head/face with shoulders clipped at bottom edge)
        fx1, fy1 = max(0, x1), max(0, y1)
        fx2, fy2 = min(frame.shape[1], x2), min(frame.shape[0], y2)
        crop = frame[fy1:fy2, fx1:fx2]
    if crop.size == 0 or crop.shape[0] < 4 or crop.shape[1] < 4:
        hsv_vec = np.zeros(152, dtype=np.float32)
    else:
        hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
        h_hs = cv2.calcHist([hsv], [0, 1], None, [18, 8], [0, 180, 0, 256]).flatten()
        h_v = cv2.calcHist([hsv], [2], None, [8], [0, 256]).flatten()
        hsv_vec = reid_normalize(np.concatenate([h_hs, 0.5 * h_v]).astype(np.float32))
        if hsv_vec is None:
            hsv_vec = np.zeros(152, dtype=np.float32)
    return reid_normalize(np.concatenate([0.62 * base_vec, 0.78 * hsv_vec]))


class LatestSlot:
    """Thread-safe 1-slot mailbox that always keeps only the newest frame/job (zero queue lag)."""

    def __init__(self):
        self._cond = threading.Condition()
        self._item = None
        self._seq = 0

    def put(self, item):
        with self._cond:
            self._item = item
            self._seq += 1
            self._cond.notify()

    def take(self, last_seq, timeout=0.05):
        with self._cond:
            if self._seq == last_seq:
                self._cond.wait(timeout=timeout)
            if self._seq == last_seq or self._item is None:
                return None, last_seq
            return self._item, self._seq

    def clear(self):
        with self._cond:
            self._item = None
            self._cond.notify_all()

    def wake(self):
        with self._cond:
            self._cond.notify_all()


def _has_ort_cuda():
    try:
        import onnxruntime as ort
        return "CUDAExecutionProvider" in ort.get_available_providers()
    except Exception:
        return False


def load_fast_yolo(pt_path, onnx_path, task, imgsz, use_cuda):
    """Load CUDA FP16 ONNX model (auto-exported & synced with .pt mtime), falling back safely to PyTorch."""
    pt_path = Path(pt_path)
    onnx_path = Path(onnx_path)
    if use_cuda and _has_ort_cuda():
        try:
            need_export = (not onnx_path.is_file()) or (
                pt_path.is_file() and pt_path.stat().st_mtime > onnx_path.stat().st_mtime
            )
            if need_export and pt_path.is_file():
                print(f"[AI Vision] Exporting FP16 ONNX ({imgsz}) for fast GPU inference: {onnx_path.name}...", flush=True)
                tmp_m = YOLO(str(pt_path))
                exported = tmp_m.export(format="onnx", imgsz=imgsz, half=False, simplify=True, device=0)
                exp_p = Path(exported)
                if exp_p.is_file() and exp_p.resolve() != onnx_path.resolve():
                    onnx_path.parent.mkdir(parents=True, exist_ok=True)
                    if onnx_path.is_file():
                        onnx_path.unlink(missing_ok=True)
                    exp_p.replace(onnx_path)
            if onnx_path.is_file():
                m = YOLO(str(onnx_path), task=task)
                print(f"[AI Vision] Loaded CUDA FP16 ONNX: {onnx_path.name} (imgsz={imgsz})", flush=True)
                return m, True
        except Exception as e:
            print(f"[AI Vision] ONNX load/export notice for {pt_path.name} (using PyTorch): {e}", flush=True)
    m = YOLO(str(pt_path))
    print(f"[AI Vision] Loaded PyTorch model: {pt_path.name}", flush=True)
    return m, False


def _hsv_clothing_hist_from_patch(bgr_patch):
    """Build a 32-D clothing/sleeve HSV color signature (18 Hue + 6 Sat + 8 Val) while rejecting glare & bare skin."""
    if bgr_patch is None or bgr_patch.size == 0 or bgr_patch.shape[0] < 6 or bgr_patch.shape[1] < 6:
        return None
    hsv = cv2.cvtColor(bgr_patch, cv2.COLOR_BGR2HSV)
    ycrcb = cv2.cvtColor(bgr_patch, cv2.COLOR_BGR2YCrCb)
    h_ch, s_ch, v_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    y_ch, cr_ch, cb_ch = ycrcb[:, :, 0], ycrcb[:, :, 1], ycrcb[:, :, 2]
    # Narrow bright-skin filter (YCrCb + HSV) so brown/beige/khaki sweatshirts are preserved!
    is_bright_skin = (
        (y_ch >= 125) & (cr_ch >= 136) & (cr_ch <= 170) & (cb_ch >= 84) & (cb_ch <= 124) &
        (h_ch <= 19) & (s_ch >= 32) & (s_ch <= 135)
    )
    is_glare = (v_ch >= 248) & (s_ch <= 20)
    valid = ~(is_bright_skin | is_glare)
    # If the garment itself is tan/beige/camel, fall back to all non-glare pixels instead of returning None
    if int(np.count_nonzero(valid)) < max(36, int(0.25 * h_ch.size)):
        valid = ~is_glare
    if int(np.count_nonzero(valid)) < 36:
        return None
    hv = h_ch[valid]
    sv = s_ch[valid]
    vv = v_ch[valid]
    # Hue histogram weighted toward chromatic clothing pixels
    chroma_mask = (sv >= 42) & (vv >= 35)
    if int(np.count_nonzero(chroma_mask)) >= 16:
        h_hist, _ = np.histogram(hv[chroma_mask], bins=18, range=(0, 180))
        h_hist = h_hist.astype(np.float32)
        h_hist /= max(1.0, float(h_hist.sum()))
        # Scale hue contribution by chromatic pixel fraction so black/gray/white sleeves rely on V/S
        chroma_ratio = min(1.0, float(np.count_nonzero(chroma_mask)) / max(1.0, float(hv.size)))
        h_hist *= (0.45 + 0.55 * chroma_ratio)
    else:
        h_hist = np.zeros(18, dtype=np.float32)
    s_hist, _ = np.histogram(sv, bins=6, range=(0, 256))
    s_hist = (s_hist.astype(np.float32) / max(1.0, float(s_hist.sum()))) * 0.65
    v_hist, _ = np.histogram(vv, bins=8, range=(0, 256))
    v_hist = (v_hist.astype(np.float32) / max(1.0, float(v_hist.sum()))) * 0.90
    vec = np.concatenate([h_hist, s_hist, v_hist])
    norm = float(np.linalg.norm(vec))
    return (vec / norm) if norm > 1e-6 else None


def extract_sleeve_color_hist(frame, kp=None, box=None, arm_only=False):
    """Extract non-skin sleeve/shirt HSV signature along visible arm segments or upper-torso sleeve bands."""
    fh, fw = frame.shape[:2]
    patches = []

    def _add_segment_patch(p1, p2, radius_px=16):
        x1, y1, c1 = float(p1[0]), float(p1[1]), float(p1[2])
        x2, y2, c2 = float(p2[0]), float(p2[1]), float(p2[2])
        if c1 < 0.32 or c2 < 0.32:
            return
        mx, my = int(round(0.5 * (x1 + x2))), int(round(0.5 * (y1 + y2)))
        rx = max(10, min(36, int(round(radius_px))))
        xa, xb = max(0, mx - rx), min(fw, mx + rx)
        ya, yb = max(0, my - rx), min(fh, my + rx)
        if (xb - xa) >= 10 and (yb - ya) >= 10:
            patches.append(frame[ya:yb, xa:xb])

    if kp is not None and len(kp) >= 11:
        seg_rad = 18 if arm_only else 20
        # Upper-arm sleeves (shoulder -> elbow) + forearms (elbow -> wrist)
        _add_segment_patch(kp[5], kp[7], seg_rad)
        _add_segment_patch(kp[6], kp[8], seg_rad)
        _add_segment_patch(kp[7], kp[9], seg_rad - 2)
        _add_segment_patch(kp[8], kp[10], seg_rad - 2)

    if not arm_only and box is not None:
        x1, y1, x2, y2 = [int(round(float(v))) for v in box]
        bw, bh = max(1, x2 - x1), max(1, y2 - y1)
        # Outer left & right sleeve/shoulder strips of upper torso
        sy1 = max(0, min(fh - 1, y1 + int(0.32 * bh)))
        sy2 = max(sy1 + 1, min(fh, y1 + int(0.76 * bh)))
        sw = max(10, int(0.24 * bw))
        lx1, lx2 = max(0, x1 + int(0.05 * bw)), min(fw, x1 + int(0.05 * bw) + sw)
        rx1, rx2 = max(0, x2 - int(0.05 * bw) - sw), min(fw, x2 - int(0.05 * bw))
        if (lx2 - lx1) >= 8 and (sy2 - sy1) >= 12:
            patches.append(frame[sy1:sy2, lx1:lx2])
        if (rx2 - rx1) >= 8 and (sy2 - sy1) >= 12:
            patches.append(frame[sy1:sy2, rx1:rx2])

    hists = [h for h in (_hsv_clothing_hist_from_patch(p) for p in patches) if h is not None]
    if not hists:
        return None
    avg = np.mean(hists, axis=0).astype(np.float32)
    norm = float(np.linalg.norm(avg))
    return (avg / norm) if norm > 1e-6 else None


def compare_sleeve_hist(h1, h2):
    """Cosine similarity in [0, 1] between two 32-D sleeve color signatures."""
    if h1 is None or h2 is None:
        return None
    val = float(np.dot(h1, h2))
    return max(0.0, min(1.0, val))


def compute_shelf_proximity_and_reach(cid, box, kp, fw, fh, now_wall):
    """Estimate whether a customer is standing near the shelf and extending/moving their arm to grab an item."""
    x1, y1, x2, y2 = [float(v) for v in box]
    bw = max(1.0, x2 - x1)
    bh = max(1.0, y2 - y1)
    height_ratio = bh / max(1.0, float(fh))
    area_ratio = (bw * bh) / max(1.0, float(fw * fh))
    proximity_score = round(min(1.0, 0.55 * (height_ratio / 0.65) + 0.45 * (area_ratio / 0.28)), 3)
    near_shelf = bool(height_ratio >= 0.36 or area_ratio >= 0.095)

    reaching = False
    reach_score = 0.0
    reach_velocity = 0.0
    reach_dir_x = 0
    reach_tier = "mid"
    if kp is not None and len(kp) >= 11:
        l_sh, r_sh = kp[5], kp[6]
        l_wr, r_wr = kp[9], kp[10]
        sh_w = max(25.0, abs(float(l_sh[0]) - float(r_sh[0]))) if (l_sh[2] >= 0.30 and r_sh[2] >= 0.30) else max(30.0, bw * 0.45)
        sh_y = min(float(l_sh[1]), float(r_sh[1])) if (l_sh[2] >= 0.30 and r_sh[2] >= 0.30) else (y1 + 0.28 * bh)
        sh_cx = 0.5 * (float(l_sh[0]) + float(r_sh[0])) if (l_sh[2] >= 0.30 and r_sh[2] >= 0.30) else (0.5 * (x1 + x2))

        prev_m = state.person_motion_state.get(cid)
        cur_wrists = {}
        for side, wr in (("L", l_wr), ("R", r_wr)):
            wx, wy, wc = float(wr[0]), float(wr[1]), float(wr[2])
            if wc < 0.35:
                continue
            cur_wrists[side] = (wx, wy)
            # Arm lifted toward shelf level (near or above torso/shoulder) OR extended outward past shoulder
            lifted = wy <= (sh_y + 0.55 * sh_w)
            extended_x = abs(wx - sh_cx) >= (0.62 * sh_w)
            moved = False
            move_dist = 0.0
            vel_norm = 0.0
            if prev_m and side in prev_m.get("wrists", {}) and 0.02 <= (now_wall - prev_m["ts"]) <= 0.6:
                dt = max(0.04, now_wall - prev_m["ts"])
                px, py = prev_m["wrists"][side]
                move_dist = ((wx - px) ** 2 + (wy - py) ** 2) ** 0.5
                vel_norm = (move_dist / dt) / max(35.0, sh_w)
                moved = move_dist >= max(16.0, 0.14 * sh_w)
            if near_shelf and (lifted or extended_x or moved):
                reaching = True
                sc = 0.45 + (0.25 if lifted else 0.0) + (0.20 if extended_x else 0.0) + min(0.25, move_dist / max(40.0, sh_w))
                if sc >= reach_score:
                    reach_score = round(min(1.0, sc), 3)
                    reach_dir_x = -1 if (wx - sh_cx) < (-0.20 * sh_w) else (1 if (wx - sh_cx) > (0.20 * sh_w) else 0)
                    reach_tier = "upper" if wy <= (sh_y + 0.18 * sh_w) else ("lower" if wy >= (sh_y + 0.72 * sh_w) else "mid")
                reach_velocity = max(reach_velocity, round(min(3.0, vel_norm), 3))
        state.person_motion_state[cid] = {"ts": now_wall, "wrists": cur_wrists}

    if reaching:
        prev_mem = state.person_reach_memory.get(cid)
        peak_vel = reach_velocity
        if prev_mem and (now_wall - prev_mem.get("ts", 0)) <= 1.2:
            peak_vel = max(peak_vel, float(prev_mem.get("reach_velocity", 0.0)) * 0.85)
        state.person_reach_memory[cid] = {
            "ts": now_wall,
            "reach_score": reach_score,
            "reach_velocity": round(peak_vel, 3),
            "reach_dir_x": reach_dir_x,
            "reach_tier": reach_tier,
            "proximity_score": proximity_score,
        }
    mem = state.person_reach_memory.get(cid)
    last_reach_age_s = round(now_wall - mem["ts"], 2) if mem else 999.0
    if not reaching and near_shelf and last_reach_age_s <= 1.2:
        reaching = True
        reach_score = max(reach_score, mem.get("reach_score", 0.5) * 0.85)
    return near_shelf, proximity_score, reaching, round(reach_score, 3), last_reach_age_s


def run_person_recognition(
    frame,
    person_model,
    person_is_onnx,
    pose_imgsz,
    reid_encoder,
    face_encoder,
    identity_manager,
    face_gallery,
    last_track_cid,
    track_feat_cache,
    track_face_cache,
    reid_cache_lock,
    reid_slot,
    labels_map,
    conf_threshold,
    device,
    use_half,
):
    """RFID-gated pose tracking + Face ID / card-name binding + shelf-proximity & grab-reach detection."""
    person_boxes = []
    customer_present = False
    customer_count = 0
    customers_present = []
    fh, fw = max(1, frame.shape[0]), max(1, frame.shape[1])
    now_wall = time.time()

    with state.lock:
        store_active_users = [dict(u) for u in state.store_active_users]
        active_store_uids = {u["user_id"]: u["name"] for u in store_active_users if u.get("user_id")}

    def _safe_ts():
        t = time.perf_counter()
        if identity_manager is not None and t <= identity_manager.now:
            t = identity_manager.now + 1e-4
        return t

    # RULE 1: BEFORE ANY RFID CARD TAPS IN -> DO NOT CREATE/ASSIGN ANY CUSTOMER ID (NO "Khach C001"!)
    if not active_store_uids:
        if identity_manager is not None:
            identity_manager.update([], _safe_ts())
        pred_kw = {
            "classes": [0],
            "conf": min(0.35, float(conf_threshold)),
            "imgsz": pose_imgsz,
            "device": device,
            "verbose": False,
        }
        if not person_is_onnx:
            pred_kw["quantize"] = "fp16" if use_half else None
        p_idle = person_model.predict(frame, **pred_kw)[0]
        if p_idle.boxes is not None and len(p_idle.boxes) > 0:
            for box_arr in p_idle.boxes.xyxy.cpu().numpy():
                xyxy = box_arr.astype(int)
                if (xyxy[2] - xyxy[0]) >= 45 and (xyxy[3] - xyxy[1]) >= 75:
                    person_boxes.append((xyxy, "Cho quet the RFID...", (150, 155, 165)))
        return person_boxes, False, 0, []

    track_kwargs = {
        "persist": True,
        "classes": [0],
        "conf": min(0.32, float(conf_threshold)),
        "imgsz": pose_imgsz,
        "device": device,
        "verbose": False,
    }
    if not person_is_onnx:
        track_kwargs["quantize"] = "fp16" if use_half else None
    if CUSTOMER_TRACKER_CFG.is_file():
        track_kwargs["tracker"] = str(CUSTOMER_TRACKER_CFG)

    p_results = person_model.track(frame, **track_kwargs)[0]
    if p_results.boxes is None or len(p_results.boxes) == 0:
        if identity_manager is not None:
            identity_manager.update([], _safe_ts())
        return person_boxes, customer_present, customer_count, customers_present

    boxes_xyxy = p_results.boxes.xyxy.cpu().numpy()
    confs = p_results.boxes.conf.cpu().tolist()
    track_ids = (
        p_results.boxes.id.int().cpu().tolist()
        if p_results.boxes.id is not None
        else [None] * len(boxes_xyxy)
    )
    kpts_list = (
        p_results.keypoints.data.cpu().numpy()
        if getattr(p_results, "keypoints", None) is not None and p_results.keypoints is not None
        else [None] * len(boxes_xyxy)
    )

    if reid_encoder is None or identity_manager is None or p_results.boxes.id is None:
        if identity_manager is not None:
            identity_manager.update([], _safe_ts())
        only_user = store_active_users[0] if len(store_active_users) == 1 else None
        for box_arr, conf, tid, kp in zip(boxes_xyxy, confs, track_ids, kpts_list):
            xyxy = box_arr.astype(int)
            if only_user:
                cid_fb = f"T{tid}" if tid else "T1"
                near_sh, prox_sc, reach_flag, reach_sc, reach_age = compute_shelf_proximity_and_reach(
                    cid_fb, box_arr, kp, fw, fh, now_wall
                )
                tag = " [DANG BOC]" if reach_flag else (" [GAN KE]" if near_sh else "")
                label = f"{_ascii_label(only_user['name'])}{tag}"
                person_boxes.append((xyxy, label, (0, 215, 255) if reach_flag else (60, 230, 120)))
                customers_present.append({
                    "customer_id": cid_fb,
                    "enrolled_user_id": only_user["user_id"],
                    "display_name": only_user["name"],
                    "status": "ACTIVE",
                    "confidence": round(float(conf), 2),
                    "reason": "rfid_single_shopper",
                    "near_shelf": near_sh,
                    "proximity_score": prox_sc,
                    "reaching": reach_flag,
                    "reach_score": reach_sc,
                    "last_reach_age_s": reach_age,
                    "x_norm": round(float(0.5 * (box_arr[0] + box_arr[2]) / fw), 3),
                })
            else:
                person_boxes.append((xyxy, "Chua gan ten the", (150, 155, 165)))
        return person_boxes, len(customers_present) > 0, len(customers_present), customers_present

    now_ts = _safe_ts()
    xywh_all = p_results.boxes.xywh.cpu().numpy()

    # Check which quality tracks need a fresh ReID / SFace extraction (submitted async -> ZERO stream stall!)
    need_async_jobs = []
    people_obs = []
    kpts_by_track = {}
    with reid_cache_lock:
        for idx, (tid, box_arr, conf, kp) in enumerate(zip(track_ids, boxes_xyxy, confs, kpts_list)):
            bw = float(box_arr[2] - box_arr[0])
            bh = float(box_arr[3] - box_arr[1])
            quality = has_person_core(kp, bw, bh)
            tid_i = int(tid)
            kpts_by_track[tid_i] = kp
            cached = track_feat_cache.get(tid_i)
            cached_face = track_face_cache.get(tid_i)
            fused_feat = cached[1] if cached is not None else None
            face_feat = cached_face[1] if (cached_face is not None and (now_ts - cached_face[0]) <= 3.0) else None
            if quality:
                is_bound = tid_i in identity_manager.bindings
                refresh_sec = 0.45 if is_bound else 0.12
                if cached is None or (now_ts - cached[0]) >= refresh_sec:
                    need_async_jobs.append((
                        tid_i,
                        box_arr.copy(),
                        xywh_all[idx].copy(),
                        kp.copy() if kp is not None else None,
                    ))
            people_obs.append(ReIDPerson(
                track=tid_i,
                box=tuple(float(v) for v in box_arr),
                feature=fused_feat,
                confidence=float(conf),
                quality=quality,
                face_feature=face_feat,
            ))

    if need_async_jobs and reid_slot is not None:
        all_boxes_snap = [
            (obs.track, obs.box) for obs in people_obs if obs.quality
        ]
        reid_slot.put((frame.copy(), need_async_jobs, all_boxes_snap))

    decisions = identity_manager.update(people_obs, now_ts)

    # Face anchor rescue: if body angle was ambiguous/pending, re-link via stored SFace gallery
    if face_encoder is not None and face_gallery:
        for obs in people_obs:
            d = decisions.get(obs.track)
            if obs.face_feature is None or not obs.quality:
                continue
            if d and d.status in ('PENDING', 'UNCERTAIN'):
                ranked_f = sorted(
                    (max(reid_cosine(obs.face_feature, fv) for fv in fvs), cid)
                    for cid, fvs in face_gallery.items()
                    if fvs and identity_manager.customers.get(cid) and identity_manager.customers[cid].track is None
                )
                if ranked_f:
                    best_f, best_cid = ranked_f[-1]
                    second_f = ranked_f[-2][0] if len(ranked_f) > 1 else -1.0
                    if best_f >= 0.42 and (best_f - second_f) >= 0.08:
                        c_obj = identity_manager.customers[best_cid]
                        c_obj.track = obs.track
                        c_obj.last_track = obs.track
                        c_obj.last_seen = now_ts
                        c_obj.box = obs.box
                        if obs.feature is not None:
                            c_obj.add_view(obs.feature)
                        identity_manager.bindings[obs.track] = best_cid
                        identity_manager.pending.pop(obs.track, None)
                        d.status = 'ACTIVE'
                        d.customer_id = best_cid
                        d.reason = 'face_anchor_returned'
                        d.score = best_f

    valid_people = 0
    # Build combined active-store face gallery (enrolled Face ID + session faces learned after RFID entry)
    with state.lock:
        # Prune stale cid bindings whose user_id already exited the store
        for stale_cid in [k for k, v in state.customer_user_ids.items() if v not in active_store_uids]:
            state.customer_user_ids.pop(stale_cid, None)
            state.customer_labels.pop(stale_cid, None)
        active_face_pool = {}
        for uid, uname in active_store_uids.items():
            vecs = []
            if uid in state.enrolled_faces:
                vecs.extend(state.enrolled_faces[uid].get("embeddings") or [])
            if uid in state.session_faces:
                vecs.extend(state.session_faces[uid])
            if vecs:
                active_face_pool[uid] = {"user_id": uid, "name": uname, "embeddings": vecs}
        cid_uid_map = dict(state.customer_user_ids)
        labels_map.clear()
        labels_map.update(state.customer_labels)

    for obs in people_obs:
        d = decisions.get(obs.track)
        xyxy = np.array(obs.box, dtype=int)
        kp = kpts_by_track.get(obs.track)
        x_norm = round(float(0.5 * (obs.box[0] + obs.box[2]) / fw), 3)

        active_cid = None
        active_status = None
        if d and d.customer_id:
            active_cid = d.customer_id
            active_status = "ACTIVE"
            last_track_cid[obs.track] = active_cid
        elif d and d.status == 'HOLD' and obs.track in last_track_cid:
            active_cid = last_track_cid[obs.track]
            active_status = "HOLD"

        if active_cid:
            if obs.face_feature is not None:
                fvs = face_gallery.setdefault(active_cid, [])
                if len(fvs) < 12 and all(reid_cosine(obs.face_feature, v) < 0.94 for v in fvs):
                    fvs.append(obs.face_feature.copy())
                # Match against active in-store RFID users' faces (permanent Face ID + session visit face)
                if active_face_pool:
                    fmatch = match_enrolled_face(obs.face_feature, active_face_pool)
                    if fmatch is not None:
                        m_uid, m_name, _m_score = fmatch
                        with state.lock:
                            for other_cid in [k for k, v in state.customer_user_ids.items() if k != active_cid and v == m_uid]:
                                state.customer_user_ids.pop(other_cid, None)
                                state.customer_labels.pop(other_cid, None)
                            state.customer_labels[active_cid] = m_name
                            state.customer_user_ids[active_cid] = m_uid
                        labels_map[active_cid] = m_name
                        cid_uid_map[active_cid] = m_uid

            # Auto-bind unnamed track to RFID card name ONLY from unassigned in-store RFID customers!
            if active_cid not in cid_uid_map:
                with state.lock:
                    assigned_uids = set(state.customer_user_ids.values())
                    unassigned = [u for u in store_active_users if u["user_id"] not in assigned_uids]
                    target_u = None
                    if len(unassigned) == 1:
                        target_u = unassigned[0]
                    elif unassigned and state.pending_entry_bindings:
                        state.pending_entry_bindings = [
                            pb for pb in state.pending_entry_bindings
                            if (now_wall - pb.get("ts", 0)) <= 120.0 and pb.get("user_id") in active_store_uids
                        ]
                        recent_pb = next(
                            (pb for pb in reversed(state.pending_entry_bindings)
                             if pb.get("user_id") not in assigned_uids and (now_wall - pb.get("ts", 0)) <= 60.0),
                            None,
                        )
                        if recent_pb:
                            target_u = {"user_id": recent_pb["user_id"], "name": recent_pb["name"]}
                    if target_u:
                        state.customer_labels[active_cid] = target_u["name"]
                        state.customer_user_ids[active_cid] = target_u["user_id"]
                        state.pending_entry_bindings = [
                            pb for pb in state.pending_entry_bindings
                            if pb.get("user_id") != target_u["user_id"]
                        ]
                        labels_map[active_cid] = target_u["name"]
                        cid_uid_map[active_cid] = target_u["user_id"]

            bound_uid = cid_uid_map.get(active_cid)
            custom_name = active_store_uids.get(bound_uid) if bound_uid else labels_map.get(active_cid)

            # Learn session face automatically for bound RFID shopper so they keep their name across the whole visit!
            if bound_uid and obs.face_feature is not None:
                with state.lock:
                    s_vecs = state.session_faces.setdefault(bound_uid, [])
                    if len(s_vecs) < 8 and all(reid_cosine(obs.face_feature, v) < 0.94 for v in s_vecs):
                        s_vecs.append(obs.face_feature.copy())

            if bound_uid and custom_name:
                near_sh, prox_sc, reach_flag, reach_sc, reach_age = compute_shelf_proximity_and_reach(
                    active_cid, obs.box, kp, fw, fh, now_wall
                )
                # Update smoothed sleeve/shirt HSV signature for cross-camera hand attribution
                sleeve_h = extract_sleeve_color_hist(frame, kp=kp, box=obs.box, arm_only=False)
                if sleeve_h is not None:
                    with state.lock:
                        old_h = state.customer_sleeve_hists.get(active_cid)
                        if old_h is None:
                            state.customer_sleeve_hists[active_cid] = sleeve_h
                        else:
                            blended = 0.78 * old_h + 0.22 * sleeve_h
                            bn = float(np.linalg.norm(blended))
                            state.customer_sleeve_hists[active_cid] = (blended / bn) if bn > 1e-6 else sleeve_h
                rmem = state.person_reach_memory.get(active_cid) or {}
                short_name = _ascii_label(custom_name)
                if reach_flag:
                    label = f"{short_name} [DANG BOC]"
                    color = (0, 215, 255)
                elif near_sh:
                    label = f"{short_name} [GAN KE]"
                    color = (60, 230, 120)
                else:
                    label = f"{short_name}"
                    color = (255, 200, 0)
                valid_people += 1
                customers_present.append({
                    "customer_id": active_cid,
                    "enrolled_user_id": bound_uid,
                    "display_name": custom_name,
                    "status": active_status,
                    "confidence": round(obs.confidence, 2),
                    "reason": "rfid_face_verified" if bound_uid in active_face_pool else "rfid_card_bound",
                    "near_shelf": near_sh,
                    "proximity_score": prox_sc,
                    "reaching": reach_flag,
                    "reach_score": reach_sc,
                    "reach_velocity": round(float(rmem.get("reach_velocity", 0.0)), 3),
                    "reach_dir_x": int(rmem.get("reach_dir_x", 0)),
                    "reach_tier": str(rmem.get("reach_tier", "mid")),
                    "has_sleeve_sig": active_cid in state.customer_sleeve_hists,
                    "last_reach_age_s": reach_age,
                    "x_norm": x_norm,
                })
                person_boxes.append((xyxy, label, color))
            else:
                # Bystander without an unassigned RFID card -> DO NOT show "Khach C001" or allow billing!
                person_boxes.append((xyxy, "Chua quet the RFID", (150, 155, 165)))
        elif obs.quality:
            # Collecting initial 0.3s frames right after RFID tap -> never print C001
            person_boxes.append((xyxy, "Dang xac thuc the...", (0, 200, 255)))
        else:
            bw_obs = obs.box[2] - obs.box[0]
            bh_obs = obs.box[3] - obs.box[1]
            if bw_obs >= 35 and bh_obs >= 35:
                person_boxes.append((xyxy, "Chi thay tay / goc khuat", (180, 180, 180)))
            continue

    customer_present = valid_people > 0
    return person_boxes, customer_present, valid_people, customers_present


def score_hand_to_shoppers(
    active_cids,
    arm_origin_x_norm,
    hand_sleeve_hist,
    reid_scores,
    invert_horizontal,
):
    """Fuse 4 cross-camera cues (sleeve HSV color, Person Cam reach burst, arm entry vector, Re-ID) for multi-shopper attribution."""
    with state.lock:
        sleeve_map = {k: v.copy() for k, v in state.customer_sleeve_hists.items()}

    scored = []
    for c in active_cids:
        cid = c["customer_id"]
        num = 0.0
        den = 0.0
        parts = {}

        # 1. Sleeve / shirt non-skin HSV match (strongest visual bridge across disconnected cameras!)
        s_sleeve = compare_sleeve_hist(hand_sleeve_hist, sleeve_map.get(cid))
        if s_sleeve is not None:
            num += 0.38 * s_sleeve
            den += 0.38
            parts["sleeve"] = round(s_sleeve, 3)

        # 2. Person Cam active reach & velocity burst recency
        age = float(c.get("last_reach_age_s", 999.0))
        r_sc = float(c.get("reach_score", 0.0))
        r_vel = min(1.0, float(c.get("reach_velocity", 0.0)) / 1.4)
        if c.get("reaching"):
            s_reach = min(1.0, 0.55 + 0.30 * r_sc + 0.15 * r_vel)
        elif age <= 5.0:
            s_reach = min(1.0, (0.65 * max(0.35, r_sc) + 0.35 * r_vel) * float(np.exp(-age / 2.2)))
        else:
            s_reach = 0.05
        num += 0.34 * s_reach
        den += 0.34
        parts["reach"] = round(s_reach, 3)

        # 3. Horizontal arm-entry side alignment (elbow/shoulder origin vs orientation-corrected shopper x_norm)
        px = float(c.get("x_norm", 0.5))
        if invert_horizontal:
            px = 1.0 - px
        s_side = max(0.0, 1.0 - min(1.0, abs(px - arm_origin_x_norm) * 1.25))
        num += 0.18 * s_side
        den += 0.18
        parts["side"] = round(s_side, 3)

        # 4. Re-ID upper-torso appearance match if available
        if reid_scores and cid in reid_scores:
            s_reid = max(0.0, min(1.0, float(reid_scores[cid])))
            num += 0.10 * s_reid
            den += 0.10
            parts["reid"] = round(s_reid, 3)

        total = (num / den) if den > 1e-6 else 0.0
        scored.append((round(total, 4), c, parts))

    scored.sort(key=lambda item: item[0], reverse=True)
    if not scored:
        return None, 0.0, 0.0, "none"
    best_sc, best_c, best_parts = scored[0]
    second_sc = scored[1][0] if len(scored) > 1 else 0.0
    margin = round(best_sc - second_sc, 4)

    # Anti-misbill guard: if 2+ shoppers are virtually tied with weak confidence, do NOT guess blindly!
    if len(scored) >= 2 and margin < 0.075 and best_sc < 0.60:
        return None, best_sc, margin, "ambiguous_tie"

    top_cue = max(best_parts.items(), key=lambda kv: kv[1])[0] if best_parts else "fused"
    return best_c, best_sc, margin, f"fused_{top_cue}"


def detect_shelf_hands(
    frame,
    hand_model,
    hand_is_onnx,
    pose_imgsz,
    reid_encoder,
    identity_manager,
    customers_from_person_cam,
    labels_map,
    conf_threshold,
    device,
    use_half,
    product_dets=None,
):
    """Detect wrists/hands interacting with the shelf (rejecting background seated bystanders) and attribute via 4-cue fusion."""
    hand_points = []  # list of (wx, wy, linked_cid, display_label, match_score, match_margin, match_reason)
    # Only attribute shelf hands to bound in-store RFID customers (prioritizing those near the shelf)
    bound_cids = [
        c for c in (customers_from_person_cam or [])
        if c.get("customer_id") and c.get("enrolled_user_id") and c.get("display_name")
    ]
    if not bound_cids:
        return hand_points
    near_cids = [c for c in bound_cids if c.get("near_shelf")]
    active_cids = near_cids if near_cids else bound_cids
    active_cid_set = {c["customer_id"] for c in active_cids}

    fh, fw = max(1, frame.shape[0]), max(1, frame.shape[1])
    pred_kw = {
        "classes": [0],
        "conf": max(0.24, float(conf_threshold) - 0.06),
        "imgsz": pose_imgsz,
        "device": device,
        "verbose": False,
    }
    if not hand_is_onnx:
        pred_kw["quantize"] = "fp16" if use_half else None
    res = hand_model.predict(frame, **pred_kw)[0]

    if res.boxes is None or len(res.boxes) == 0:
        return hand_points

    # Build tight active product envelope to reject distant teammates sitting behind a transparent acrylic shelf!
    prod_boxes = [d["box"] for d in (product_dets or []) if d.get("box")]
    if prod_boxes:
        env_x1 = max(0, min(b[0] for b in prod_boxes) - 90)
        env_y1 = max(0, min(b[1] for b in prod_boxes) - 70)
        env_x2 = min(fw, max(b[2] for b in prod_boxes) + 90)
        env_y2 = min(fh, max(b[3] for b in prod_boxes) + 80)
    else:
        rx1_n, ry1_n, rx2_n, ry2_n = state.shelf_roi
        env_x1, env_y1 = int(rx1_n * fw), int(ry1_n * fh)
        env_x2, env_y2 = int(rx2_n * fw), int(ry2_n * fh)

    boxes_xyxy = res.boxes.xyxy.cpu().numpy()
    xywh = res.boxes.xywh.cpu().numpy()
    kpts_list = (
        res.keypoints.data.cpu().numpy()
        if getattr(res, "keypoints", None) is not None and res.keypoints is not None
        else [None] * len(boxes_xyxy)
    )
    invert_horizontal = (bool(state.person_mirror) != bool(state.shelf_mirror)) ^ bool(state.cross_cam_invert)

    for idx, (box_arr, kp) in enumerate(zip(boxes_xyxy, kpts_list)):
        if kp is None or len(kp) < 11:
            continue

        # Collect valid wrists INSIDE the active product/shelf envelope (filters out room background!)
        valid_wrists = []
        for k_idx, elb_idx, sh_idx in ((9, 7, 5), (10, 8, 6)):
            wx, wy, wc = float(kp[k_idx][0]), float(kp[k_idx][1]), float(kp[k_idx][2])
            if wc >= 0.45 and 6 <= wx <= (fw - 6) and 6 <= wy <= (fh - 6):
                if env_x1 <= wx <= env_x2 and env_y1 <= wy <= env_y2:
                    near_any_prod = (not prod_boxes) or any(
                        (pb[0] - 60) <= wx <= (pb[2] + 60) and (pb[1] - 55) <= wy <= (pb[3] + 55)
                        for pb in prod_boxes
                    )
                    valid_wrists.append((wx, wy, elb_idx, sh_idx, near_any_prod))

        if not valid_wrists:
            continue

        # Reject distant background people sitting behind a transparent acrylic shelf whose wrists aren't near any product
        bh = float(box_arr[3] - box_arr[1])
        nose_vis = float(kp[0][2]) >= 0.45
        if prod_boxes and nose_vis and bh < (0.64 * fh) and not any(vw[4] for vw in valid_wrists):
            continue

        # Trace arm entry origin (shoulder -> elbow -> wrist) so diagonal reaches still identify true shopper side
        origin_xs = []
        for wx, wy, elb_idx, sh_idx, _ in valid_wrists:
            if float(kp[sh_idx][2]) >= 0.35:
                origin_xs.append(float(kp[sh_idx][0]) / fw)
            elif float(kp[elb_idx][2]) >= 0.35:
                # Extrapolate slightly behind elbow away from wrist to get arm entry edge
                ex = float(kp[elb_idx][0])
                origin_xs.append(max(0.0, min(1.0, (ex + 0.35 * (ex - wx)) / fw)))
            else:
                origin_xs.append(wx / fw)
        arm_origin_x_norm = float(sum(origin_xs) / len(origin_xs))

        linked_entry = None
        match_score = 1.0
        match_margin = 1.0
        match_reason = "single_shopper"

        if len(active_cids) == 1:
            linked_entry = active_cids[0]
        else:
            # Extract forearm/sleeve HSV signature (skin-masked) + optional Re-ID body scores
            hand_sleeve_hist = extract_sleeve_color_hist(frame, kp=kp, box=box_arr, arm_only=True)
            reid_scores = {}
            bw = float(box_arr[2] - box_arr[0])
            candidate_pool = (
                {cid: c for cid, c in identity_manager.customers.items() if cid in active_cid_set}
                if (identity_manager is not None and active_cid_set)
                else {}
            )
            if candidate_pool and reid_encoder is not None and has_person_core(kp, bw, bh):
                try:
                    rv = reid_encoder(frame, xywh[idx:idx+1])[0]
                    fused = extract_fused_appearance(frame, box_arr, rv, keypoints=kp)
                    if fused is not None:
                        for cid, c_obj in candidate_pool.items():
                            reid_scores[cid] = c_obj.score(fused)
                except Exception:
                    pass

            linked_entry, match_score, match_margin, match_reason = score_hand_to_shoppers(
                active_cids, arm_origin_x_norm, hand_sleeve_hist, reid_scores, invert_horizontal
            )

        if not linked_entry:
            # Draw neutral unresolved marker instead of attributing to wrong shopper
            for wx, wy, _, _, _ in valid_wrists:
                hand_points.append((int(wx), int(wy), None, "? (2 khach)", match_score, match_margin, "ambiguous"))
            continue

        linked_cid = linked_entry["customer_id"]
        custom_name = linked_entry.get("display_name") or labels_map.get(linked_cid)
        disp = _ascii_label(custom_name) if custom_name else "Tay khach"
        for wx, wy, _, _, _ in valid_wrists:
            hand_points.append((int(wx), int(wy), linked_cid, disp, match_score, match_margin, match_reason))
    return hand_points


def update_hold_state(now_wall, hand_ran, frame_touched_keys, hold_candidates, active_holds, labels_map):
    """Require >=2 hand-detection hits spanning >=0.35s to confirm hold; clear 1.8s after release."""
    if hand_ran:
        for ev_key in frame_touched_keys:
            cand = hold_candidates.get(ev_key)
            if cand is None or (now_wall - cand["last_ts"]) > 0.8:
                hold_candidates[ev_key] = {"first_ts": now_wall, "last_ts": now_wall, "hits": 1}
            else:
                cand["hits"] += 1
                cand["last_ts"] = now_wall

            cand = hold_candidates[ev_key]
            if cand["hits"] >= 2 and (now_wall - cand["first_ts"]) >= 0.35:
                if ev_key not in active_holds:
                    active_holds[ev_key] = {
                        "customer_id": ev_key[0],
                        "display_name": labels_map.get(ev_key[0]),
                        "product": ev_key[1],
                        "action": "Có cầm",
                        "time": time.strftime("%H:%M:%S"),
                        "first_ts": now_wall,
                        "last_ts": now_wall,
                    }
                else:
                    active_holds[ev_key]["last_ts"] = now_wall
                    active_holds[ev_key]["display_name"] = labels_map.get(ev_key[0])

        for ev_key in [k for k, v in hold_candidates.items() if (now_wall - v["last_ts"]) > 0.8]:
            del hold_candidates[ev_key]

    for ev_key in [k for k, v in active_holds.items() if (now_wall - v["last_ts"]) >= 1.8]:
        del active_holds[ev_key]

    ordered = sorted(active_holds.values(), key=lambda x: x["first_ts"], reverse=True)
    return [
        {
            "customer_id": item["customer_id"],
            "display_name": item["display_name"],
            "product": item["product"],
            "action": item["action"],
            "time": item["time"],
        }
        for item in ordered[:20]
    ]


class ProductOcclusionTracker:
    """Dual-threshold IoU tracker with class voting and occlusion hold for touching/side-by-side cans."""

    def __init__(self):
        self.tracks = {}
        self.next_id = 1

    def reset(self):
        self.tracks.clear()
        self.next_id = 1

    def update(self, raw_dets, confirm_conf, customer_present=False, now=None, hand_points=None):
        if now is None:
            now = time.perf_counter()
        hand_xy = [(hp[0], hp[1]) for hp in (hand_points or [])]

        # Match existing tracks first (allow lower-conf detections to sustain partially occluded tracks)
        unmatched_tracks = set(self.tracks.keys())
        used_dets = set()
        candidates = []

        for tid, tr in self.tracks.items():
            tx1, ty1, tx2, ty2 = tr["box"]
            tcx = 0.5 * (tx1 + tx2)
            tcy = 0.5 * (ty1 + ty2)
            tw = max(1.0, tx2 - tx1)
            th = max(1.0, ty2 - ty1)

            for di, det in enumerate(raw_dets):
                dx1, dy1, dx2, dy2 = det["box"]
                iou = _bbox_iou(tr["box"], det["box"])
                dcx = 0.5 * (dx1 + dx2)
                dcy = 0.5 * (dy1 + dy2)
                dist = ((dcx - tcx) ** 2 + (dcy - tcy) ** 2) ** 0.5
                norm_dist = dist / max(tw, th)

                if iou >= 0.25 or (norm_dist <= 0.45 and det["name"] == tr["name"]):
                    same_cls_bonus = 0.20 if det["name"] == tr["name"] else 0.0
                    score = iou + same_cls_bonus + max(0.0, 0.30 - 0.5 * norm_dist)
                    candidates.append((score, tid, di))

        candidates.sort(key=lambda x: x[0], reverse=True)
        for _, tid, di in candidates:
            if tid not in unmatched_tracks or di in used_dets:
                continue
            unmatched_tracks.remove(tid)
            used_dets.add(di)
            det = raw_dets[di]
            tr = self.tracks[tid]

            # Smooth box coordinates only on full-confidence detections and prevent a giant merged box from stretching a locked single can
            prev_box = list(tr["box"])
            if det["confidence"] >= confirm_conf:
                old_b = tr["box"]
                new_b = det["box"]
                old_area = max(1.0, (old_b[2] - old_b[0]) * (old_b[3] - old_b[1]))
                new_area = max(1.0, (new_b[2] - new_b[0]) * (new_b[3] - new_b[1]))
                if tr["hits"] < 4 or new_area <= (1.85 * old_area):
                    alpha = 0.65
                    tr["box"] = [
                        int(round((1 - alpha) * old_b[k] + alpha * new_b[k]))
                        for k in range(4)
                    ]
            tr["conf"] = det["confidence"]
            tr["hits"] += 1
            tr["missed"] = 0
            tr["last_seen"] = now
            tr["occluded"] = False
            tr["occluded_since"] = None

            # Update resting anchor ONLY when product sits still and no wrist is nearby
            bx1, by1, bx2, by2 = tr["box"]
            pcx = 0.5 * (prev_box[0] + prev_box[2])
            pcy = 0.5 * (prev_box[1] + prev_box[3])
            ncx = 0.5 * (bx1 + bx2)
            ncy = 0.5 * (by1 + by2)
            step_move = ((ncx - pcx) ** 2 + (ncy - pcy) ** 2) ** 0.5
            hand_near = any(
                (bx1 - 65) <= hx <= (bx2 + 65) and (by1 - 65) <= hy <= (by2 + 65)
                for hx, hy in hand_xy
            )
            if not hand_near and step_move <= 8.0:
                tr["still_frames"] = tr.get("still_frames", 0) + 1
                if tr["still_frames"] >= 8:
                    tr["anchor_box"] = list(tr["box"])
            else:
                tr["still_frames"] = 0

            # Class voting window (prevents 1-frame flip between Monster & Monster_Zero)
            hist = tr["cls_hist"]
            hist.append((det["name"], det["confidence"]))
            if len(hist) > 10:
                hist.pop(0)
            votes = {}
            for cname, cconf in hist:
                votes[cname] = votes.get(cname, 0.0) + cconf
            tr["name"] = max(votes.items(), key=lambda kv: kv[1])[0]

        # Create new tracks ONLY from detections meeting full confirm_conf
        for di, det in enumerate(raw_dets):
            if di in used_dets:
                continue
            if det["confidence"] < confirm_conf:
                continue
            # Avoid spawning duplicate overlapping track on same spot (keep higher threshold so side-by-side/stacked cans both spawn!)
            dup = any(
                _bbox_iou(tr["box"], det["box"]) >= (0.55 if tr["name"] == det["name"] else 0.70)
                for tr in self.tracks.values()
            )
            if dup:
                continue
            tid = self.next_id
            self.next_id += 1
            self.tracks[tid] = {
                "id": tid,
                "box": list(det["box"]),
                "anchor_box": list(det["box"]),
                "still_frames": 0,
                "name": det["name"],
                "conf": det["confidence"],
                "hits": 1,
                "missed": 0,
                "last_seen": now,
                "occluded": False,
                "occluded_since": None,
                "cls_hist": [(det["name"], det["confidence"])],
            }

        # Handle unmatched tracks: smoothly bridge brief glare flicker without flashing false [BI CHE] when no hand is near
        expired = []
        for tid in unmatched_tracks:
            tr = self.tracks[tid]
            tr["missed"] += 1
            tr["still_frames"] = 0
            if tr.get("occluded_since") is None:
                tr["occluded_since"] = now
            elapsed = now - tr["last_seen"]
            bx1, by1, bx2, by2 = tr["box"]
            hand_near = any(
                (bx1 - 65) <= hx <= (bx2 + 65) and (by1 - 65) <= hy <= (by2 + 65)
                for hx, hy in hand_xy
            )
            if tr["hits"] >= 4:
                hold_sec = 1.8 if hand_near else (1.0 if customer_present else 0.75)
                if elapsed <= hold_sec:
                    # Only display [BI CHE] when a hand is actually near OR miss persists beyond brief glare flicker (>0.45s)
                    tr["occluded"] = bool(hand_near or elapsed >= 0.45)
                else:
                    expired.append(tid)
            elif tr["hits"] >= 2 and elapsed <= 0.30:
                tr["occluded"] = bool(hand_near)
            else:
                expired.append(tid)

        for tid in expired:
            del self.tracks[tid]

        # Emit confirmed tracks (or high-confidence single frame)
        outputs = []
        for tr in self.tracks.values():
            if tr["hits"] >= 2 or tr["conf"] >= 0.65:
                ax1, ay1, ax2, ay2 = tr.get("anchor_box", tr["box"])
                aw = max(1.0, ax2 - ax1)
                ah = max(1.0, ay2 - ay1)
                acx, acy = 0.5 * (ax1 + ax2), 0.5 * (ay1 + ay2)
                bx1, by1, bx2, by2 = tr["box"]
                bcx, bcy = 0.5 * (bx1 + bx2), 0.5 * (by1 + by2)
                shift = ((bcx - acx) ** 2 + (bcy - acy) ** 2) ** 0.5
                lift_up = acy - bcy
                is_moved = (shift >= 0.16 * max(aw, ah)) or (lift_up >= 0.10 * ah)
                occ_since = tr.get("occluded_since")
                is_occluded_grip = bool(
                    tr["occluded"] and tr["missed"] >= 3 and occ_since is not None and (now - occ_since) >= 0.25
                )
                outputs.append({
                    "id": tr["id"],
                    "name": tr["name"],
                    "confidence": round(tr["conf"], 2),
                    "box": tr["box"],
                    "occluded": tr["occluded"],
                    "moved": is_moved,
                    "grip_occluded": is_occluded_grip,
                })
        return outputs


class ThreadedCapture:
    """Continuously reads frames in a background thread so inference never blocks on camera I/O."""

    def __init__(self, cap, initial_frame=None):
        self._cap = cap
        self._cond = threading.Condition()
        self._frame = initial_frame
        self._seq = 1 if initial_frame is not None else 0
        self._stopped = False
        self._ok = cap is not None and cap.isOpened()
        self._thread = threading.Thread(target=self._reader_loop, daemon=True)
        self._thread.start()

    def _reader_loop(self):
        while not self._stopped and self._cap is not None and self._cap.isOpened():
            ok, frame = self._cap.read()
            if not ok or frame is None:
                self._ok = False
                time.sleep(0.01)
                continue
            with self._cond:
                self._frame = frame
                self._seq += 1
                self._ok = True
                self._cond.notify_all()

    def isOpened(self):
        return self._ok and self._cap is not None and self._cap.isOpened()

    def read_latest(self, last_seq, timeout=0.05):
        with self._cond:
            if self._seq == last_seq:
                self._cond.wait(timeout=timeout)
            if self._frame is None or self._seq == last_seq:
                return False, None, last_seq
            return True, self._frame, self._seq

    def release(self):
        self._stopped = True
        with self._cond:
            self._cond.notify_all()
        if self._thread.is_alive():
            self._thread.join(timeout=0.5)
        if self._cap is not None:
            self._cap.release()
            self._cap = None


def open_capture(source, backend='auto', profile='auto', req_w=1280, req_h=720):
    """Safe high-FPS camera capture (MSMF 30 FPS for USB cam 0; DSHOW 30/60 FPS for Iriun)."""
    live = isinstance(source, int)
    backends = {'dshow': cv2.CAP_DSHOW, 'msmf': cv2.CAP_MSMF}
    if not live:
        attempts = [cv2.CAP_ANY]
    elif backend != 'auto':
        attempts = [backends[backend]]
    elif profile == 'usb' and source == 0:
        # Windows Media Foundation delivers full 30.0 FPS on USB Camera 0 (DirectShow drops to ~25.8 FPS)
        attempts = [cv2.CAP_MSMF, cv2.CAP_DSHOW]
    else:
        attempts = [cv2.CAP_DSHOW, cv2.CAP_MSMF]

    for api in attempts:
        cap = cv2.VideoCapture(source, api)
        if not cap.isOpened():
            cap.release()
            continue
        if live:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            if profile != 'iriun':
                try:
                    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
                except Exception:
                    pass
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, int(req_w))
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, int(req_h))
            # Request 60 FPS on Iriun (delivers 30 or 60 depending on phone), 30 FPS on UVC USB cams
            cap.set(cv2.CAP_PROP_FPS, 60 if profile == 'iriun' else 30)
        last_valid = None
        for _ in range(10 if live else 1):
            ok, frame = cap.read()
            if ok and frame is not None and frame.size:
                last_valid = frame
                if not live or frame.max() > 3:
                    return ThreadedCapture(cap, frame), frame, api
            if live:
                time.sleep(0.025)
        if last_valid is not None:
            return ThreadedCapture(cap, last_valid), last_valid, api
        cap.release()
    # Fallback to default index
    cap = cv2.VideoCapture(source)
    if cap.isOpened():
        ok, frame = cap.read()
        if ok and frame is not None and frame.size:
            return ThreadedCapture(cap, frame), frame, cv2.CAP_ANY
    return None, None, None


def dedup_cross_class(raw_dets, iou_thresh=0.72):
    """Merge duplicate detections of DIFFERENT classes on the exact same physical can without suppressing adjacent/stacked cans."""
    if len(raw_dets) <= 1:
        return raw_dets
    ordered = sorted(raw_dets, key=lambda d: d["confidence"], reverse=True)
    kept = []
    for det in ordered:
        is_dup = any(_bbox_iou(det["box"], k["box"]) >= iou_thresh for k in kept)
        if not is_dup:
            kept.append(det)
    return kept


def verify_monster_variant(raw_hd, x1_hd, y1_hd, x2_hd, y2_hd, pred_name):
    """Physics + graphic texture safeguard: rejects plain/foreign objects (remotes, phones, blank boxes) and separates Monster vs Monster_Zero."""
    if pred_name not in ("Monster", "Monster_Zero"):
        return pred_name
    rh, rw = raw_hd.shape[:2]
    bx1 = max(0, min(rw - 1, int(round(x1_hd))))
    by1 = max(0, min(rh - 1, int(round(y1_hd))))
    bx2 = max(bx1 + 1, min(rw, int(round(x2_hd))))
    by2 = max(by1 + 1, min(rh, int(round(y2_hd))))
    ch, cw = by2 - by1, bx2 - bx1
    if ch < 20 or cw < 12:
        return None

    # Focus on inner can body (exclude transparent acrylic background margins)
    iy1 = by1 + int(ch * 0.12)
    iy2 = by1 + int(ch * 0.88)
    ix1 = bx1 + int(cw * 0.15)
    ix2 = bx1 + int(cw * 0.85)
    inner = raw_hd[iy1:iy2, ix1:ix2]
    if inner.size == 0 or inner.shape[0] < 8 or inner.shape[1] < 6:
        return None

    # Scale-normalized 120px crop so Canny edges & Laplacian detail stay consistent across 640p/720p/1080p
    scale_h = 120.0 / float(inner.shape[0])
    norm_w = max(12, int(round(inner.shape[1] * scale_h)))
    inner_norm = cv2.resize(
        inner,
        (norm_w, 120),
        interpolation=cv2.INTER_AREA if scale_h < 1.0 else cv2.INTER_LINEAR,
    )

    hsv = cv2.cvtColor(inner_norm, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(inner_norm, cv2.COLOR_BGR2GRAY)
    h = hsv[:, :, 0]
    s = hsv[:, :, 1]
    v = hsv[:, :, 2]

    med_v = float(np.median(v))
    p10_v = float(np.percentile(v, 10))
    p90_v = float(np.percentile(v, 90))
    std_v = float(np.std(v))
    dyn_v = p90_v - p10_v
    dark_pct = float(np.mean(v < 55)) * 100.0
    green_pct = float(np.mean((h >= 32) & (h <= 88) & (s >= 50) & (v >= 38))) * 100.0
    foreign_color_pct = float(np.mean(((h < 25) | (h > 98)) & (s >= 115) & (v >= 65))) * 100.0
    edge_pct = float(np.mean(cv2.Canny(gray, 45, 130) > 0)) * 100.0
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    # 1) Reject matte / featureless foreign objects (e.g. black TV/AC remote, phone back, blank box)
    if std_v < 11.5 or dyn_v < 24.0 or edge_pct < 4.5 or lap_var < 90.0:
        return None
    # 2) Reject vivid non-Monster colored packages (red, blue, yellow, orange foreign items)
    if foreign_color_pct > 45.0:
        return None

    # 3) Variant separation: jet-black Monster vs white/silver Monster_Zero
    if pred_name == "Monster" and dark_pct < 18.0 and green_pct < 0.8 and med_v >= 65.0:
        pred_name = "Monster_Zero"
    elif pred_name == "Monster_Zero" and ((dark_pct > 35.0 and med_v < 58.0) or (dark_pct > 28.0 and green_pct >= 2.0)):
        pred_name = "Monster"

    # 4) Reject dark flat objects masquerading as Monster_Zero or dim featureless objects as Monster
    if pred_name == "Monster_Zero" and (med_v < 68.0 or p90_v < 85.0):
        return None
    if pred_name == "Monster" and p90_v < 78.0:
        return None

    return pred_name


def camera_inference_loop():
    """Decoupled multi-threaded 30+ FPS AI Vision pipeline (independent Shelf & Person stream + async GPU/CPU AI workers)."""
    print(f"[AI Vision] Initializing high-FPS ONNX/CUDA pipeline on device: {state.device}...", flush=True)
    use_cuda = (state.device != 'cpu' and torch.cuda.is_available())
    if use_cuda:
        torch.backends.cudnn.benchmark = True

    product_model = None
    product_is_onnx = False
    person_model = None
    person_is_onnx = False
    shelf_hand_model = None
    hand_is_onnx = False
    drink_class_ids = None
    prod_imgsz = 640
    pose_imgsz = 384

    try:
        if PRODUCTS_MODEL_PATH.is_file():
            prod_onnx = LOCAL_MODELS_DIR / "products_best_fp16.onnx"
            product_model, product_is_onnx = load_fast_yolo(
                PRODUCTS_MODEL_PATH, prod_onnx, task="detect", imgsz=prod_imgsz, use_cuda=use_cuda
            )
            state.product_names = product_model.names
            drink_class_ids = resolve_soft_drink_ids(product_model.names)
            print(f"[AI Vision] Product classes ({len(product_model.names)}): {list(product_model.names.values())[:10]}", flush=True)
        else:
            print(f"[AI Vision] Warning: Product model not found at {PRODUCTS_MODEL_PATH}", flush=True)
    except Exception as e:
        print(f"[AI Vision] Error loading product model: {e}", flush=True)

    try:
        if PERSON_MODEL_PATH.is_file():
            pose_onnx = LOCAL_MODELS_DIR / "yolo11n-pose_384_fp16.onnx"
            person_model, person_is_onnx = load_fast_yolo(
                PERSON_MODEL_PATH, pose_onnx, task="pose", imgsz=pose_imgsz, use_cuda=use_cuda
            )
            shelf_hand_model, hand_is_onnx = load_fast_yolo(
                PERSON_MODEL_PATH, pose_onnx, task="pose", imgsz=pose_imgsz, use_cuda=use_cuda
            )
    except Exception as e:
        print(f"[AI Vision] Error loading pose models: {e}", flush=True)

    def _new_identity_manager():
        return CustomerIdentityManager(
            stable_seconds=0.30,
            min_frames=2,
            max_gap=1.5,
            return_threshold=0.60,
            new_threshold=0.42,
            margin=0.05,
            continuity_threshold=0.52,
            memory_seconds=0,
            uncertain_enroll_seconds=2.0,
        )

    reid_encoder = None
    face_encoder = None
    identity_manager = None
    face_gallery = {}
    last_track_cid = {}
    track_feat_cache = {}
    track_face_cache = {}
    reid_cache_lock = threading.Lock()
    identity_lock = threading.Lock()

    if REID_AVAILABLE and REID_MODEL_PATH.is_file():
        try:
            reid_dev = f"cuda:{state.device}" if str(state.device).isdecimal() and torch.cuda.is_available() else "cpu"
            print(f"[AI Vision] Loading Customer Re-ID model: {REID_MODEL_PATH} on {reid_dev}", flush=True)
            reid_encoder = ReID(str(REID_MODEL_PATH), device=reid_dev)
            identity_manager = _new_identity_manager()
            if FACE_FEATURES_AVAILABLE and FACE_MODELS_DIR.is_dir():
                try:
                    face_encoder = FaceFeatures(FACE_MODELS_DIR)
                    state.face_encoder_ref = face_encoder
                    load_enrolled_faces()
                    print(f"[AI Vision] Async Face anchor + Persistent Face ID enabled (YuNet + SFace)", flush=True)
                except Exception as fe:
                    print(f"[AI Vision] Face anchor disabled: {fe}", flush=True)
        except Exception as e:
            print(f"[AI Vision] Re-ID init notice (falling back to track IDs): {e}", flush=True)
            reid_encoder = None
            identity_manager = None

    # Warmup GPU models before opening streams so first frames are instant
    dummy_frame = np.zeros((540, 960, 3), dtype=np.uint8)
    try:
        if product_model is not None:
            kw = dict(imgsz=prod_imgsz, device=state.device, verbose=False)
            if not product_is_onnx:
                kw["quantize"] = "fp16" if use_cuda else None
            product_model.predict(dummy_frame, **kw)
        if person_model is not None:
            kw = dict(classes=[0], imgsz=pose_imgsz, device=state.device, verbose=False)
            if not person_is_onnx:
                kw["quantize"] = "fp16" if use_cuda else None
            person_model.predict(dummy_frame, **kw)
    except Exception:
        pass

    # Shared non-blocking AI state between capture streams and background AI workers
    ai_shared_lock = threading.Lock()
    ai_shared = {
        "person_boxes": [],
        "customer_present": False,
        "customer_count": 0,
        "customers_present": [],
        "shelf_hands": [],
        "shelf_hand_seq": 0,
        "product_dets": [],
        "hold_candidates": {},
        "active_holds": {},
        "pickup_memory": [],
    }

    shelf_ai_slot = LatestSlot()
    shelf_hand_slot = LatestSlot()
    person_ai_slot = LatestSlot()
    reid_slot = LatestSlot()

    product_tracker = ProductOcclusionTracker()
    product_tracker_lock = threading.Lock()

    # Camera swap coordination between shelf_stream_loop and person_stream_loop
    cam_coord_lock = threading.Lock()
    cam_owner = {"shelf": None, "person": None}

    def handle_reset_if_needed():
        nonlocal identity_manager
        if not state.reset_customers_requested:
            return
        with identity_lock:
            if identity_manager is not None:
                identity_manager = _new_identity_manager()
            face_gallery.clear()
            last_track_cid.clear()
        with reid_cache_lock:
            track_feat_cache.clear()
            track_face_cache.clear()
        with ai_shared_lock:
            ai_shared["person_boxes"] = []
            ai_shared["customer_present"] = False
            ai_shared["customer_count"] = 0
            ai_shared["customers_present"] = []
            ai_shared["shelf_hands"] = []
            ai_shared["hold_candidates"].clear()
            ai_shared["active_holds"].clear()
            ai_shared["pickup_memory"].clear()
        with state.lock:
            state.recent_interactions.clear()
            state.recent_pickup_events.clear()
            state.customers_present = []
            state.customer_count = 0
            state.customer_detected = False
            state.customer_labels.clear()
            state.customer_user_ids.clear()
            state.session_faces.clear()
            state.customer_sleeve_hists.clear()
            state.person_motion_state.clear()
            state.person_reach_memory.clear()
            state.pending_entry_bindings.clear()
            state.reset_customers_requested = False
        print("[AI Vision] Reset customer IDs, face gallery, and interaction log.", flush=True)

    # -------------------------------------------------------------------------
    # WORKER 1: Async Re-ID + YuNet/SFace CPU Worker (NEVER blocks streams!)
    # -------------------------------------------------------------------------
    def reid_face_worker():
        last_seq = 0
        while state.running:
            job, last_seq = reid_slot.take(last_seq, timeout=0.1)
            if job is None or reid_encoder is None:
                continue
            frame_copy, items, all_boxes_snap = job
            if not items:
                continue
            try:
                now_ts = time.perf_counter()
                sub_xywh = np.array([it[2] for it in items], dtype=np.float32)
                sub_feats = reid_encoder(frame_copy, sub_xywh)
                obs_for_face = []
                extracted_feats = {}
                target_tids = set()
                for (tid_i, box_arr, _xywh, kp), feat in zip(items, sub_feats):
                    fused = extract_fused_appearance(frame_copy, box_arr, feat, keypoints=kp)
                    extracted_feats[tid_i] = fused
                    target_tids.add(tid_i)
                    obs_for_face.append(ReIDPerson(
                        track=tid_i,
                        box=tuple(float(v) for v in box_arr),
                        feature=fused,
                        confidence=0.9,
                        quality=True,
                    ))
                # Include all other currently visible people as context boxes so side-by-side face_owner stays exact
                for other_tid, other_box in all_boxes_snap:
                    if other_tid not in target_tids:
                        obs_for_face.append(ReIDPerson(
                            track=other_tid,
                            box=other_box,
                            feature=None,
                            confidence=0.9,
                            quality=True,
                        ))
                if face_encoder is not None and obs_for_face:
                    try:
                        with state.face_infer_lock:
                            face_encoder.assign(frame_copy, obs_for_face)
                    except Exception:
                        pass
                with reid_cache_lock:
                    for obs in obs_for_face:
                        if obs.track in extracted_feats:
                            track_feat_cache[obs.track] = (now_ts, extracted_feats.get(obs.track))
                        if obs.face_feature is not None:
                            track_face_cache[obs.track] = (now_ts, obs.face_feature)
                    # Prune very old tracks (>30s)
                    if len(track_feat_cache) > 64:
                        stale = [k for k, v in track_feat_cache.items() if (now_ts - v[0]) > 30.0]
                        for k in stale:
                            track_feat_cache.pop(k, None)
                            track_face_cache.pop(k, None)
            except Exception as e:
                print(f"[AI Vision] Async ReID/Face notice: {e}", flush=True)

    # -------------------------------------------------------------------------
    # WORKER 2: Async Person Pose + Tracking Worker (~30-75 Hz)
    # -------------------------------------------------------------------------
    def person_ai_worker():
        last_seq = 0
        fps_hist = []
        last_t = time.perf_counter()
        while state.running:
            handle_reset_if_needed()
            job, last_seq = person_ai_slot.take(last_seq, timeout=0.1)
            if job is None or person_model is None:
                continue
            p_frame = job
            with state.lock:
                labels_map = dict(state.customer_labels)
                conf_thr = state.conf_threshold
            try:
                with identity_lock:
                    p_boxes, c_pres, c_cnt, c_list = run_person_recognition(
                        p_frame, person_model, person_is_onnx, pose_imgsz,
                        reid_encoder, face_encoder, identity_manager,
                        face_gallery, last_track_cid, track_feat_cache, track_face_cache,
                        reid_cache_lock, reid_slot, labels_map, conf_thr, state.device, use_cuda,
                    )
                with ai_shared_lock:
                    ai_shared["person_boxes"] = p_boxes
                    ai_shared["customer_present"] = c_pres
                    ai_shared["customer_count"] = c_cnt
                    ai_shared["customers_present"] = c_list
                with state.lock:
                    state.customer_detected = bool(c_pres)
                    state.customer_count = int(c_cnt)
                    state.customers_present = list(c_list)
                now_t = time.perf_counter()
                dt = now_t - last_t
                last_t = now_t
                if 0 < dt < 1.0:
                    fps_hist.append(1.0 / dt)
                    if len(fps_hist) > 15:
                        fps_hist.pop(0)
                    state.ai_person_fps = round(sum(fps_hist) / len(fps_hist), 1)
            except Exception as e:
                print(f"[AI Vision] Person AI worker notice: {e}", flush=True)

    # -------------------------------------------------------------------------
    # WORKER 3: Async Shelf Hand-Linking Worker (NEVER blocks products!)
    # -------------------------------------------------------------------------
    def shelf_hand_worker():
        last_seq = 0
        last_run = 0.0
        while state.running:
            job, last_seq = shelf_hand_slot.take(last_seq, timeout=0.1)
            if job is None or shelf_hand_model is None:
                continue
            with ai_shared_lock:
                c_pres = ai_shared["customer_present"]
                c_list = list(ai_shared["customers_present"])
                p_dets = list(ai_shared["product_dets"])
            interval = 0.18 if c_pres else 0.85
            now_t = time.perf_counter()
            if (now_t - last_run) < interval:
                continue
            last_run = now_t
            with state.lock:
                labels_map = dict(state.customer_labels)
                conf_thr = state.conf_threshold
            try:
                hands = detect_shelf_hands(
                    job, shelf_hand_model, hand_is_onnx, pose_imgsz,
                    reid_encoder, identity_manager, c_list, labels_map,
                    conf_thr, state.device, use_cuda, product_dets=p_dets,
                )
                with ai_shared_lock:
                    ai_shared["shelf_hands"] = hands
                    ai_shared["shelf_hand_seq"] += 1
            except Exception as e:
                print(f"[AI Vision] Shelf hand worker notice: {e}", flush=True)

    # -------------------------------------------------------------------------
    # WORKER 4: Async Shelf Product AI Worker (HD ROI Crop + FP16 ONNX ~80 Hz)
    # -------------------------------------------------------------------------
    def shelf_ai_worker():
        last_seq = 0
        last_hand_seq = -1
        fps_hist = []
        last_t = time.perf_counter()
        while state.running:
            job, last_seq = shelf_ai_slot.take(last_seq, timeout=0.1)
            if job is None or product_model is None:
                continue
            if state.model_mode not in ("both", "products"):
                with ai_shared_lock:
                    ai_shared["product_dets"] = []
                continue

            raw_hd, disp_w, disp_h = job
            rh, rw = raw_hd.shape[:2]
            scale_x = disp_w / float(rw)
            scale_y = disp_h / float(rh)

            # Crop directly from crisp HD frame around padded SHELF ROI so cans match training scale (0.26 -> 0.60+!)
            rx1_n, ry1_n, rx2_n, ry2_n = state.shelf_roi
            cx1 = max(0, int((rx1_n - 0.04) * rw))
            cy1 = max(0, int((ry1_n - 0.06) * rh))
            cx2 = min(rw, int((rx2_n + 0.04) * rw))
            cy2 = min(rh, int((ry2_n + 0.05) * rh))
            if (cx2 - cx1) < 120 or (cy2 - cy1) < 120:
                cx1, cy1, cx2, cy2 = 0, 0, rw, rh
            roi_crop = raw_hd[cy1:cy2, cx1:cx2]

            confirm_conf = state.conf_threshold
            low_conf = max(0.18, confirm_conf - 0.14)
            raw_dets = []
            try:
                pred_kw = {
                    "conf": low_conf,
                    "iou": 0.65,
                    "agnostic_nms": False,
                    "classes": drink_class_ids,
                    "max_det": 25,
                    "imgsz": prod_imgsz,
                    "device": state.device,
                    "verbose": False,
                }
                if not product_is_onnx:
                    pred_kw["quantize"] = "fp16" if use_cuda else None
                prod_results = product_model.predict(roi_crop, **pred_kw)[0]

                frame_area = float(disp_w * disp_h)
                if prod_results.boxes is not None:
                    for box in prod_results.boxes:
                        xyxy_c = box.xyxy[0].cpu().numpy()
                        x1 = int(round((xyxy_c[0] + cx1) * scale_x))
                        y1 = int(round((xyxy_c[1] + cy1) * scale_y))
                        x2 = int(round((xyxy_c[2] + cx1) * scale_x))
                        y2 = int(round((xyxy_c[3] + cy1) * scale_y))
                        x1 = max(0, min(disp_w - 1, x1))
                        y1 = max(0, min(disp_h - 1, y1))
                        x2 = max(x1 + 1, min(disp_w, x2))
                        y2 = max(y1 + 1, min(disp_h, y2))
                        bw = x2 - x1
                        bh = y2 - y1
                        # Relaxed filter: supports close-up, side-by-side, slightly tilted cans & bottles while rejecting oversized merged shelf blobs
                        if bw < 16 or bh < 22 or (bw * bh) > (0.36 * frame_area) or bh < (bw * 0.75):
                            continue
                        cls_idx = int(box.cls[0].cpu().item())
                        conf = float(box.conf[0].cpu().item())
                        name = product_model.names.get(cls_idx, f"Product_{cls_idx}")
                        name = verify_monster_variant(
                            raw_hd,
                            xyxy_c[0] + cx1,
                            xyxy_c[1] + cy1,
                            xyxy_c[2] + cx1,
                            xyxy_c[3] + cy1,
                            name,
                        )
                        if not name:
                            continue
                        raw_dets.append({
                            "name": name,
                            "confidence": conf,
                            "box": [x1, y1, x2, y2],
                        })
                raw_dets = dedup_cross_class(raw_dets, iou_thresh=0.72)
            except Exception as e:
                print(f"[AI Vision] Product AI worker notice: {e}", flush=True)

            with ai_shared_lock:
                c_pres = ai_shared["customer_present"]
                hands = list(ai_shared["shelf_hands"])
                hand_seq = ai_shared["shelf_hand_seq"]
            hand_ran = (hand_seq != last_hand_seq)
            last_hand_seq = hand_seq

            with product_tracker_lock:
                tracked = product_tracker.update(
                    raw_dets, confirm_conf=confirm_conf, customer_present=c_pres, hand_points=hands
                )

            dets_out = [
                {
                    "name": item["name"],
                    "confidence": item["confidence"],
                    "box": item["box"],
                    "occluded": item["occluded"],
                    "moved": item.get("moved", False),
                    "grip_occluded": item.get("grip_occluded", False),
                }
                for item in tracked
            ]

            # Update touch / hold interaction memory cleanly
            now_wall = time.time()
            frame_touched_keys = set()
            rx1_px, ry1_px = int(rx1_n * disp_w), int(ry1_n * disp_h)
            rx2_px, ry2_px = int(rx2_n * disp_w), int(ry2_n * disp_h)
            with state.lock:
                labels_map = dict(state.customer_labels)
                is_dual = state.dual_cam and (state.person_source != state.camera_source)

            with ai_shared_lock:
                ai_shared["product_dets"] = dets_out
                if is_dual:
                    if hands:
                        for hp in hands:
                            wx, wy, linked_cid, _disp = hp[0], hp[1], hp[2], hp[3]
                            m_score = hp[4] if len(hp) > 4 else 1.0
                            m_margin = hp[5] if len(hp) > 5 else 1.0
                            m_reason = hp[6] if len(hp) > 6 else "hand"
                            if not linked_cid:
                                continue
                            touched_name = None
                            held_name = None
                            best_dist = float("inf")
                            for det_item in dets_out:
                                bx1, by1, bx2, by2 = det_item["box"]
                                pad_x = min(22, max(10, int(0.18 * (bx2 - bx1))))
                                pad_y = min(20, max(10, int(0.14 * (by2 - by1))))
                                if (bx1 - pad_x) <= wx <= (bx2 + pad_x) and (by1 - pad_y) <= wy <= (by2 + pad_y):
                                    cx = 0.5 * (bx1 + bx2)
                                    cy = 0.5 * (by1 + by2)
                                    dist = (wx - cx) ** 2 + (wy - cy) ** 2
                                    if dist < best_dist:
                                        best_dist = dist
                                        touched_name = det_item["name"]
                                        held_name = det_item["name"] if (det_item.get("moved") or det_item.get("grip_occluded")) else None
                            if held_name and linked_cid:
                                frame_touched_keys.add((linked_cid, held_name))
                            if linked_cid and (held_name or touched_name):
                                ev_prod = held_name or touched_name or ""
                                ev_kind = "pickup" if held_name else "reach"
                                pm_list = ai_shared["pickup_memory"]
                                pm_list[:] = [
                                    pm for pm in pm_list
                                    if not (pm["customer_id"] == linked_cid and pm["product"] == ev_prod and pm["event_type"] == ev_kind)
                                ]
                                pm_list.insert(0, {
                                    "customer_id": linked_cid,
                                    "display_name": labels_map.get(linked_cid),
                                    "product": ev_prod,
                                    "event_type": ev_kind,
                                    "match_score": m_score,
                                    "match_margin": m_margin,
                                    "match_reason": m_reason,
                                    "ts": now_wall,
                                })
                    elif dets_out:
                        # Close-up foreground hand fallback (when hand is very close to shelf cam so Pose sees no torso!)
                        with ai_shared_lock:
                            c_now = list(ai_shared["customers_present"])
                        near_now = [c for c in c_now if c.get("customer_id") and c.get("enrolled_user_id") and c.get("near_shelf")]
                        if len(near_now) >= 2:
                            inv_h = (bool(state.person_mirror) != bool(state.shelf_mirror)) ^ bool(state.cross_cam_invert)
                            for det_item in dets_out:
                                if not (det_item.get("moved") or det_item.get("grip_occluded")):
                                    continue
                                bx1, by1, bx2, by2 = det_item["box"]
                                # Map display coords back to raw_hd coords and inspect padded halo around moved can
                                hx1 = max(0, int((bx1 - 65) / max(1e-6, scale_x)))
                                hy1 = max(0, int((by1 - 45) / max(1e-6, scale_y)))
                                hx2 = min(rw, int((bx2 + 65) / max(1e-6, scale_x)))
                                hy2 = min(rh, int((by2 + 45) / max(1e-6, scale_y)))
                                if (hx2 - hx1) >= 40 and (hy2 - hy1) >= 40:
                                    halo_hist = _hsv_clothing_hist_from_patch(raw_hd[hy1:hy2, hx1:hx2])
                                    cx_norm = float(0.5 * (bx1 + bx2) / max(1, disp_w))
                                    win_c, win_sc, win_mg, win_rsn = score_hand_to_shoppers(
                                        near_now, cx_norm, halo_hist, {}, inv_h
                                    )
                                    if win_c and win_mg >= 0.14 and win_sc >= 0.50:
                                        w_cid = win_c["customer_id"]
                                        ev_prod = det_item["name"]
                                        pm_list = ai_shared["pickup_memory"]
                                        pm_list[:] = [
                                            pm for pm in pm_list
                                            if not (pm["customer_id"] == w_cid and pm["product"] == ev_prod and pm["event_type"] == "pickup")
                                        ]
                                        pm_list.insert(0, {
                                            "customer_id": w_cid,
                                            "display_name": labels_map.get(w_cid),
                                            "product": ev_prod,
                                            "event_type": "pickup",
                                            "match_score": win_sc,
                                            "match_margin": win_mg,
                                            "match_reason": f"closeup_{win_rsn}",
                                            "ts": now_wall,
                                        })
                    updated_holds = update_hold_state(
                        now_wall, hand_ran, frame_touched_keys,
                        ai_shared["hold_candidates"], ai_shared["active_holds"], labels_map,
                    )
                    pm_list = ai_shared["pickup_memory"]
                    for uh in updated_holds:
                        pm_list[:] = [
                            pm for pm in pm_list
                            if not (pm["customer_id"] == uh["customer_id"] and pm["product"] == uh["product"] and pm["event_type"] == "confirmed_hold")
                        ]
                        pm_list.insert(0, {
                            "customer_id": uh["customer_id"],
                            "display_name": uh.get("display_name"),
                            "product": uh["product"],
                            "event_type": "confirmed_hold",
                            "ts": now_wall,
                        })
                    pm_list[:] = [pm for pm in pm_list if (now_wall - pm["ts"]) <= 12.0][:15]
                    pm_snap = list(pm_list)
                else:
                    ai_shared["hold_candidates"].clear()
                    ai_shared["active_holds"].clear()
                    ai_shared["pickup_memory"].clear()
                    updated_holds = []
                    pm_snap = []

            with state.lock:
                state.recent_interactions = updated_holds
                state.recent_pickup_events = pm_snap

            now_t = time.perf_counter()
            dt = now_t - last_t
            last_t = now_t
            if 0 < dt < 1.0:
                fps_hist.append(1.0 / dt)
                if len(fps_hist) > 20:
                    fps_hist.pop(0)
                state.ai_prod_fps = round(sum(fps_hist) / len(fps_hist), 1)

    # -------------------------------------------------------------------------
    # STREAM THREAD 2: Independent Person Camera Loop (Locked 30+ FPS!)
    # -------------------------------------------------------------------------
    def person_stream_loop():
        cap_person = None
        current_dual = None
        current_psrc = None
        current_pprof = None
        last_person_seq = 0
        last_person_time = time.perf_counter()
        person_fps_history = []
        target_w = 640

        while state.running:
            if not state.camera_active:
                if cap_person is not None:
                    cap_person.release()
                    cap_person = None
                    with cam_coord_lock:
                        cam_owner["person"] = None
                    print("[AI Vision] Person camera released (stopped).", flush=True)
                current_dual = None
                current_psrc = None
                current_pprof = None
                person_fps_history.clear()
                with state.lock:
                    state.person_fps = 0.0
                    state.ai_person_fps = 0.0
                with state.person_frame_cond:
                    state.last_person_frame_jpeg = None
                    state.person_frame_cond.notify_all()
                time.sleep(0.12)
                continue

            want_dual = bool(state.dual_cam) and (state.person_source != state.camera_source)
            want_src = state.person_source
            want_prof = state.person_profile

            if not want_dual:
                if cap_person is not None:
                    cap_person.release()
                    cap_person = None
                    with cam_coord_lock:
                        cam_owner["person"] = None
                current_dual = False
                current_psrc = None
                time.sleep(0.08)
                continue

            if (want_dual != current_dual) or (want_src != current_psrc) or (want_prof != current_pprof):
                if cap_person is not None:
                    cap_person.release()
                    cap_person = None
                    with cam_coord_lock:
                        cam_owner["person"] = None
                # Wait briefly if shelf thread is releasing this exact index during a camera swap
                for _ in range(30):
                    with cam_coord_lock:
                        if cam_owner["shelf"] != want_src:
                            break
                    time.sleep(0.05)
                current_dual = want_dual
                current_psrc = want_src
                current_pprof = want_prof
                last_person_seq = 0
                person_fps_history.clear()
                print(f"[AI Vision] Opening dedicated person camera source: {current_psrc} (profile={current_pprof}, 640x480 low-latency)...", flush=True)
                cap_person, _, _ = open_capture(current_psrc, profile=current_pprof, req_w=640, req_h=480)
                if cap_person is not None:
                    with cam_coord_lock:
                        cam_owner["person"] = current_psrc

            if cap_person is None or not cap_person.isOpened():
                placeholder_p = create_no_camera_frame(
                    "KHONG MO DUOC CAM KHACH HANG",
                    f"Kiem tra Camera nguoi (source {current_psrc})"
                )
                encode_and_store_person_frame(placeholder_p, 0.0, (640, 480))
                time.sleep(0.8)
                last_person_seq = 0
                cap_person, _, _ = open_capture(current_psrc, profile=current_pprof, req_w=640, req_h=480)
                if cap_person is not None:
                    with cam_coord_lock:
                        cam_owner["person"] = current_psrc
                continue

            ret_p, raw_p, last_person_seq = cap_person.read_latest(last_person_seq, timeout=0.05)
            if not ret_p or raw_p is None:
                continue

            if state.person_mirror and state.person_flip_v:
                raw_p = cv2.flip(raw_p, -1)
            elif state.person_mirror:
                raw_p = cv2.flip(raw_p, 1)
            elif state.person_flip_v:
                raw_p = cv2.flip(raw_p, 0)

            ph_raw, pw_raw = raw_p.shape[:2]
            if pw_raw > target_w:
                sc_p = target_w / float(pw_raw)
                p_frame = cv2.resize(raw_p, (target_w, int(round(ph_raw * sc_p))))
            else:
                p_frame = raw_p.copy()

            # Save clean raw BGR frame for instant 1-click Face ID enrollment
            with state.person_raw_lock:
                state.last_person_raw_frame = p_frame.copy()

            # Submit latest frame to async PersonAIWorker (non-blocking, ~0.01 ms!)
            if person_model is not None:
                person_ai_slot.put(p_frame.copy())

            with ai_shared_lock:
                p_boxes = list(ai_shared["person_boxes"])
                c_cnt = ai_shared["customer_count"]

            for xyxy, label, box_color in p_boxes:
                cv2.rectangle(p_frame, (xyxy[0], xyxy[1]), (xyxy[2], xyxy[3]), box_color, 2)
                draw_badge(p_frame, label, xyxy[0], xyxy[1] - 8, box_color, (20, 20, 20))

            now_p = time.perf_counter()
            person_fps_history.append(now_p)
            if len(person_fps_history) > 25:
                person_fps_history.pop(0)
            span_p = (person_fps_history[-1] - person_fps_history[0]) if len(person_fps_history) >= 2 else 0.0
            avg_p_fps = ((len(person_fps_history) - 1) / span_p) if span_p > 0.05 else 0.0
            draw_person_hud(p_frame, avg_p_fps, c_cnt, state.device, current_psrc)
            encode_and_store_person_frame(p_frame, avg_p_fps, (pw_raw, ph_raw))

        if cap_person is not None:
            cap_person.release()
            with cam_coord_lock:
                cam_owner["person"] = None

    # Launch background AI workers + dedicated Person camera stream thread
    workers = [
        threading.Thread(target=reid_face_worker, name="ReIDFaceWorker", daemon=True),
        threading.Thread(target=person_ai_worker, name="PersonAIWorker", daemon=True),
        threading.Thread(target=shelf_hand_worker, name="ShelfHandWorker", daemon=True),
        threading.Thread(target=shelf_ai_worker, name="ShelfAIWorker", daemon=True),
        threading.Thread(target=person_stream_loop, name="PersonStreamLoop", daemon=True),
    ]
    for t in workers:
        t.start()

    # -------------------------------------------------------------------------
    # STREAM THREAD 1 (Current Thread): Independent Shelf Camera Loop (30+ FPS!)
    # -------------------------------------------------------------------------
    current_source = None
    current_profile = None
    cap = None
    last_cam_seq = 0
    last_time = time.perf_counter()
    fps_history = []
    target_w = 854

    print(f"[AI Vision] Decoupled high-FPS pipeline active (device={state.device}, onnx_prod={product_is_onnx}, onnx_pose={person_is_onnx}, dual_cam={state.dual_cam})", flush=True)

    while state.running:
        handle_reset_if_needed()

        if not state.camera_active:
            if cap is not None:
                cap.release()
                cap = None
                with cam_coord_lock:
                    cam_owner["shelf"] = None
                if use_cuda and torch.cuda.is_available():
                    try:
                        torch.cuda.empty_cache()
                    except Exception:
                        pass
                print("[AI Vision] Shelf camera released (stopped).", flush=True)
            current_source = None
            current_profile = None
            fps_history.clear()
            with product_tracker_lock:
                product_tracker.reset()
            with ai_shared_lock:
                ai_shared["product_dets"] = []
                ai_shared["person_boxes"] = []
                ai_shared["shelf_hands"] = []
                ai_shared["customer_present"] = False
                ai_shared["customer_count"] = 0
                ai_shared["customers_present"] = []
                ai_shared["hold_candidates"].clear()
                ai_shared["active_holds"].clear()
            with state.lock:
                state.fps = 0.0
                state.ai_prod_fps = 0.0
                state.detections = []
                state.customer_detected = False
                state.customer_count = 0
                state.customers_present = []
                state.recent_interactions = []
            with state.frame_cond:
                state.last_frame_jpeg = None
                state.frame_cond.notify_all()
            time.sleep(0.12)
            continue

        want_src = state.camera_source
        want_prof = state.source_profile
        if want_src != current_source or want_prof != current_profile:
            if cap is not None:
                cap.release()
                cap = None
                with cam_coord_lock:
                    cam_owner["shelf"] = None
            # Wait briefly if person thread is releasing this exact index during a camera swap
            for _ in range(30):
                with cam_coord_lock:
                    if cam_owner["person"] != want_src:
                        break
                time.sleep(0.05)
            print(f"[AI Vision] Opening shelf camera source: {want_src} (profile={want_prof})...", flush=True)
            current_source = want_src
            current_profile = want_prof
            last_cam_seq = 0
            fps_history.clear()
            with product_tracker_lock:
                product_tracker.reset()
            cap, _, _ = open_capture(current_source, profile=current_profile)
            if cap is not None:
                with cam_coord_lock:
                    cam_owner["shelf"] = current_source

        if cap is None or not cap.isOpened():
            placeholder = create_no_camera_frame(
                "KHONG THE KET NOI CAMERA",
                f"Kiem tra Iriun Webcam hoac Webcam Laptop (SRC {current_source})"
            )
            encode_and_store_frame(placeholder, [], False, 0.0)
            time.sleep(0.8)
            last_cam_seq = 0
            cap, _, _ = open_capture(current_source, profile=current_profile)
            if cap is not None:
                with cam_coord_lock:
                    cam_owner["shelf"] = current_source
            continue

        ret, raw, last_cam_seq = cap.read_latest(last_cam_seq, timeout=0.05)
        if not ret or raw is None:
            continue

        if state.shelf_mirror and state.shelf_flip_v:
            raw = cv2.flip(raw, -1)
        elif state.shelf_mirror:
            raw = cv2.flip(raw, 1)
        elif state.shelf_flip_v:
            raw = cv2.flip(raw, 0)

        h, w = raw.shape[:2]
        with state.lock:
            state.resolution = (w, h)

        if w > target_w:
            scale = target_w / float(w)
            frame = cv2.resize(raw, (target_w, int(round(h * scale))))
        else:
            frame = raw.copy()
        fh, fw = frame.shape[:2]

        is_dual = bool(state.dual_cam) and (state.person_source != current_source)

        # Dispatch latest frames to async AI workers (non-blocking, ~0.02 ms!)
        if product_model is not None and state.model_mode in ("both", "products"):
            shelf_ai_slot.put((raw, fw, fh))
        if is_dual and shelf_hand_model is not None:
            shelf_hand_slot.put(frame)
        elif (not is_dual) and person_model is not None and state.model_mode in ("both", "person"):
            with state.person_raw_lock:
                state.last_person_raw_frame = frame.copy()
            person_ai_slot.put(frame.copy())

        # Read latest AI overlay state without blocking capture/stream
        with ai_shared_lock:
            detections = list(ai_shared["product_dets"])
            hands = list(ai_shared["shelf_hands"]) if is_dual else []
            customer_present = ai_shared["customer_present"]
            customer_count = ai_shared["customer_count"]
            customers_present = list(ai_shared["customers_present"])
            single_person_boxes = [] if is_dual else list(ai_shared["person_boxes"])

        # Draw single-cam person boxes if not in dual-cam mode
        for xyxy, label, box_color in single_person_boxes:
            cv2.rectangle(frame, (xyxy[0], xyxy[1]), (xyxy[2], xyxy[3]), box_color, 2)
            draw_badge(frame, label, xyxy[0], xyxy[1] - 8, box_color, (20, 20, 20))

        # Draw product boxes
        for item in detections:
            xyxy = item["box"]
            name = item["name"]
            conf = item["confidence"]
            occluded = item["occluded"]
            if occluded:
                box_color = (0, 190, 255)
                badge_text = f"{name} [BI CHE]"
            else:
                box_color = (0, 230, 115)
                badge_text = f"{name} ({conf*100:.0f}%)"
            cv2.rectangle(frame, (xyxy[0], xyxy[1]), (xyxy[2], xyxy[3]), box_color, 2)
            draw_badge(frame, badge_text, xyxy[0], xyxy[1] - 6, box_color, (0, 0, 0))

        # Draw linked shelf wrists/hands
        for hp in hands:
            wx, wy, _linked_cid, disp = hp[0], hp[1], hp[2], hp[3]
            dot_col = (0, 215, 255) if _linked_cid else (140, 145, 160)
            cv2.circle(frame, (wx, wy), 7, dot_col, -1)
            touched_name = None
            held_name = None
            best_dist = float("inf")
            for det_item in detections:
                bx1, by1, bx2, by2 = det_item["box"]
                pad_x = min(22, max(10, int(0.18 * (bx2 - bx1))))
                pad_y = min(20, max(10, int(0.14 * (by2 - by1))))
                if (bx1 - pad_x) <= wx <= (bx2 + pad_x) and (by1 - pad_y) <= wy <= (by2 + pad_y):
                    cx = 0.5 * (bx1 + bx2)
                    cy = 0.5 * (by1 + by2)
                    dist = (wx - cx) ** 2 + (wy - cy) ** 2
                    if dist < best_dist:
                        best_dist = dist
                        touched_name = det_item["name"]
                        held_name = det_item["name"] if (det_item.get("moved") or det_item.get("grip_occluded")) else None
            if held_name:
                wrist_badge = f"Tay {disp} -> CAM {held_name}"
                badge_bg = (0, 215, 255)
            elif touched_name:
                wrist_badge = f"Tay {disp} (gan {touched_name})"
                badge_bg = (180, 180, 180)
            else:
                wrist_badge = f"Tay {disp}"
                badge_bg = (0, 215, 255)
            draw_badge(frame, wrist_badge, wx + 8, wy - 6, badge_bg, (15, 15, 15))

        # Draw Shelf ROI guideline
        rx1 = int(state.shelf_roi[0] * fw)
        ry1 = int(state.shelf_roi[1] * fh)
        rx2 = int(state.shelf_roi[2] * fw)
        ry2 = int(state.shelf_roi[3] * fh)
        cv2.rectangle(frame, (rx1, ry1), (rx2, ry2), (255, 140, 0), 1, cv2.LINE_AA)
        cv2.putText(frame, "VUNG KE HANG (SHELF ROI)", (rx1 + 5, ry1 + 18), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 140, 0), 1)
        if is_dual:
            active_names = []
            for c in customers_present:
                if c.get("customer_id") and c.get("display_name"):
                    tag = " [BOC]" if c.get("reaching") else (" [GAN KE]" if c.get("near_shelf") else "")
                    active_names.append(f"{_ascii_label(c['display_name'])}{tag}")
            if active_names:
                draw_badge(frame, "Khach RFID: " + ", ".join(active_names), 10, fh - 12, (35, 160, 80), (255, 255, 255))
            else:
                with state.lock:
                    has_rfid = len(state.store_active_users) > 0
                if not has_rfid:
                    draw_badge(frame, "Cho quet the RFID vao cua hang...", 10, fh - 12, (70, 75, 85), (220, 225, 235))

        # Accurate sliding-window FPS calculation
        now = time.perf_counter()
        fps_history.append(now)
        if len(fps_history) > 25:
            fps_history.pop(0)
        span_s = (fps_history[-1] - fps_history[0]) if len(fps_history) >= 2 else 0.0
        avg_fps = ((len(fps_history) - 1) / span_s) if span_s > 0.05 else 0.0

        draw_hud(frame, avg_fps, len(detections), customer_present, state.device, current_source)
        encode_and_store_frame(frame, detections, customer_present, avg_fps, customer_count, customers_present)

    if cap is not None:
        cap.release()
        with cam_coord_lock:
            cam_owner["shelf"] = None
    shelf_ai_slot.wake()
    shelf_hand_slot.wake()
    person_ai_slot.wake()
    reid_slot.wake()
    print("[AI Vision] Pipeline stopped.", flush=True)

def draw_badge(img, text, x, y, bg_color, text_color):
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.45
    thick = 1
    (tw, th), _ = cv2.getTextSize(text, font, scale, thick)
    x = max(0, min(x, img.shape[1] - tw - 4))
    y = max(th + 4, y)
    cv2.rectangle(img, (x, y - th - 4), (x + tw + 6, y + 2), bg_color, -1)
    cv2.putText(img, text, (x + 3, y - 2), font, scale, text_color, thick, cv2.LINE_AA)

def draw_hud(frame, fps, prod_count, customer_present, device, source):
    h, w = frame.shape[:2]
    cv2.rectangle(frame, (0, 0), (w, 28), (20, 20, 25), -1)
    cv2.putText(frame, f"TAP TAKE GO AI VISION (SRC {source})", (10, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 220, 255), 2, cv2.LINE_AA)
    info_str = f"FPS: {fps:.1f} | Dev: {device} | SP: {prod_count}"
    cv2.putText(frame, info_str, (w - 240, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (220, 220, 220), 1, cv2.LINE_AA)
    if customer_present:
        cv2.rectangle(frame, (w - 380, 4), (w - 250, 24), (0, 180, 0), -1)
        cv2.putText(frame, "KHACH HANG [ON]", (w - 375, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (255, 255, 255), 1)

def create_no_camera_frame(title, subtitle):
    img = 30 * np.ones((480, 640, 3), dtype=np.uint8)
    cv2.putText(img, title, (110, 230), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 100, 255), 2)
    cv2.putText(img, subtitle, (80, 270), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (180, 180, 180), 1)
    return img

def draw_person_hud(frame, fps, customer_count, device, source):
    h, w = frame.shape[:2]
    cv2.rectangle(frame, (0, 0), (w, 28), (20, 24, 34), -1)
    cv2.putText(frame, f"PERSON RE-ID CAM (SRC {source})", (10, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 200, 0), 2, cv2.LINE_AA)
    info_str = f"FPS: {fps:.1f} | Dev: {device} | Khach: {customer_count}"
    cv2.putText(frame, info_str, (w - 255, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (220, 220, 220), 1, cv2.LINE_AA)


def encode_and_store_person_frame(frame, fps, resolution):
    ok, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 68])
    if ok:
        with state.lock:
            state.person_fps = round(fps, 1)
            state.person_resolution = resolution
        with state.person_frame_cond:
            state.last_person_frame_jpeg = buf.tobytes()
            state.person_frame_counter += 1
            state.person_frame_cond.notify_all()


def encode_and_store_frame(frame, detections, customer_present, fps, customer_count=0, customers_present=None):
    ok, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 72])
    if ok:
        with state.lock:
            state.detections = detections
            state.customer_detected = customer_present
            state.customer_count = customer_count
            state.customers_present = list(customers_present) if customers_present else []
            state.fps = round(fps, 1)
        with state.frame_cond:
            state.last_frame_jpeg = buf.tobytes()
            state.frame_counter += 1
            state.frame_cond.notify_all()

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

class RequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def _stream_mjpeg(self, cond, counter_attr, jpeg_attr):
        # Cap kernel send buffer to 64KB + disable Nagle so stale frames never pile up over Tailscale/Wi-Fi
        try:
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 65536)
            self.connection.settimeout(3.0)
        except Exception:
            pass
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Type', 'multipart/x-mixed-replace; boundary=frame')
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('X-Accel-Buffering', 'no')
        self.end_headers()
        try:
            last_sent_counter = -1
            while state.running and state.camera_active:
                with cond:
                    cur_counter = getattr(state, counter_attr)
                    if cur_counter == last_sent_counter:
                        cond.wait(timeout=0.1)
                        cur_counter = getattr(state, counter_attr)
                    if not state.camera_active:
                        break
                    if cur_counter == last_sent_counter:
                        continue
                    jpeg_bytes = getattr(state, jpeg_attr)
                    last_sent_counter = cur_counter
                if jpeg_bytes:
                    header = (
                        b'--frame\r\n'
                        b'Content-Type: image/jpeg\r\n'
                        + f'Content-Length: {len(jpeg_bytes)}\r\n\r\n'.encode('ascii')
                    )
                    self.wfile.write(header)
                    self.wfile.write(jpeg_bytes)
                    self.wfile.write(b'\r\n')
                    self.wfile.flush()
        except (ConnectionResetError, BrokenPipeError, OSError):
            pass

    def _send_jpeg_snapshot(self, jpeg_bytes):
        if jpeg_bytes:
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Content-Type', 'image/jpeg')
            self.send_header('Content-Length', str(len(jpeg_bytes)))
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.end_headers()
            self.wfile.write(jpeg_bytes)
        else:
            self.send_response(503)
            self.send_header('Content-Type', 'text/plain')
            self.end_headers()
            self.wfile.write(b'Frame not ready')

    def do_GET(self):
        if self.path in ('/video_feed', '/video_feed_shelf'):
            self._stream_mjpeg(state.frame_cond, 'frame_counter', 'last_frame_jpeg')
            return

        elif self.path == '/video_feed_person':
            self._stream_mjpeg(state.person_frame_cond, 'person_frame_counter', 'last_person_frame_jpeg')
            return

        elif self.path in ('/snapshot', '/frame.jpg'):
            with state.shelf_frame_lock:
                jpeg_bytes = state.last_frame_jpeg
            self._send_jpeg_snapshot(jpeg_bytes)
            return

        elif self.path == '/snapshot_person':
            with state.person_frame_lock:
                jpeg_bytes = state.last_person_frame_jpeg
            self._send_jpeg_snapshot(jpeg_bytes)
            return

        elif self.path in ('/api/status', '/status'):
            with state.lock:
                counts = {}
                for d in state.detections:
                    name = d['name']
                    counts[name] = counts.get(name, 0) + 1

                payload = {
                    "running": bool(state.running and state.camera_active),
                    "camera_active": bool(state.camera_active),
                    "service_online": bool(state.running),
                    "fps": state.fps if state.camera_active else 0.0,
                    "person_fps": state.person_fps if state.camera_active else 0.0,
                    "ai_prod_fps": state.ai_prod_fps if state.camera_active else 0.0,
                    "ai_person_fps": state.ai_person_fps if state.camera_active else 0.0,
                    "resolution": state.resolution,
                    "person_resolution": state.person_resolution,
                    "device": state.device,
                    "source": state.camera_source,
                    "source_profile": state.source_profile,
                    "dual_cam": state.dual_cam,
                    "person_source": state.person_source,
                    "person_profile": state.person_profile,
                    "model_mode": state.model_mode,
                    "shelf_mirror": state.shelf_mirror,
                    "shelf_flip_v": state.shelf_flip_v,
                    "person_mirror": state.person_mirror,
                    "person_flip_v": state.person_flip_v,
                    "cross_cam_invert": state.cross_cam_invert,
                    "customer_detected": state.customer_detected,
                    "customer_count": state.customer_count,
                    "customers_present": state.customers_present,
                    "customer_labels": state.customer_labels,
                    "customer_user_ids": state.customer_user_ids,
                    "store_active_count": len(state.store_active_users),
                    "enrolled_face_count": len(state.enrolled_faces),
                    "recent_interactions": state.recent_interactions,
                    "recent_pickup_events": state.recent_pickup_events,
                    "detections_count": len(state.detections),
                    "product_counts": counts,
                    "detections": state.detections[:30],
                    "available_cameras": state.available_cameras,
                    "timestamp": time.time()
                }
            self.send_json_response(200, payload)
            return
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == '/api/stop':
            with state.lock:
                state.camera_active = False
            with state.frame_cond:
                state.last_frame_jpeg = None
                state.frame_cond.notify_all()
            with state.person_frame_cond:
                state.last_person_frame_jpeg = None
                state.person_frame_cond.notify_all()
            print("[AI Vision] Received /api/stop -> releasing cameras.", flush=True)
            self.send_json_response(200, {"success": True, "running": False, "camera_active": False, "message": "Đã tắt Camera AI và giải phóng thiết bị camera"})
            return

        if self.path == '/api/start':
            with state.lock:
                state.camera_active = True
            print("[AI Vision] Received /api/start -> activating cameras.", flush=True)
            self.send_json_response(200, {"success": True, "running": True, "camera_active": True, "message": "Đã bật lại Camera AI"})
            return

        if self.path == '/api/enroll-face':
            try:
                content_len = int(self.headers.get('Content-Length', 0))
                body = self.rfile.read(content_len).decode('utf-8')
                data = json.loads(body or '{}')
                uid = str(data.get('user_id') or '').strip()
                name = str(data.get('name') or '').strip()
                samples = max(1, min(6, int(data.get('samples') or 4)))
                if not uid or not name:
                    self.send_json_response(400, {"success": False, "error": "Thiếu user_id hoặc tên khách hàng"})
                    return
                ok, msg, embs = enroll_face_from_live_camera(uid, name, samples=samples)
                self.send_json_response(200 if ok else 400, {
                    "success": ok,
                    "user_id": uid,
                    "name": name,
                    "sample_count": len(embs),
                    "embeddings": embs,
                    "message": msg,
                    "error": None if ok else msg,
                })
            except Exception as e:
                self.send_json_response(500, {"success": False, "error": str(e)})
            return

        if self.path == '/api/control':
            try:
                content_len = int(self.headers.get('Content-Length', 0))
                body = self.rfile.read(content_len).decode('utf-8')
                data = json.loads(body)
                cams_for_resolve = None
                if 'source' in data or 'person_source' in data or data.get('refresh_cameras'):
                    fresh = detect_windows_cameras()
                    if fresh:
                        cams_for_resolve = fresh
                with state.lock:
                    if cams_for_resolve is not None:
                        state.available_cameras = cams_for_resolve
                    cams_list = state.available_cameras
                    if 'camera_active' in data:
                        active_flag = bool(data['camera_active'])
                        state.camera_active = active_flag
                        if not active_flag:
                            with state.frame_cond:
                                state.last_frame_jpeg = None
                                state.frame_cond.notify_all()
                            with state.person_frame_cond:
                                state.last_person_frame_jpeg = None
                                state.person_frame_cond.notify_all()
                            print("[AI Vision] camera_active=False -> releasing cameras.", flush=True)
                        else:
                            print("[AI Vision] camera_active=True -> resuming cameras.", flush=True)
                    if 'source' in data:
                        s_idx, s_prof = resolve_named_camera(data['source'], cams_list, default_kind="iriun")
                        state.camera_source = s_idx
                        state.source_profile = s_prof
                    if 'dual_cam' in data:
                        state.dual_cam = bool(data['dual_cam'])
                    if 'person_source' in data:
                        p_idx, p_prof = resolve_named_camera(data['person_source'], cams_list, default_kind="usb")
                        state.person_source = p_idx
                        state.person_profile = p_prof
                    if 'model_mode' in data and data['model_mode'] in ('both', 'products', 'person'):
                        state.model_mode = data['model_mode']
                    if 'conf' in data:
                        state.conf_threshold = max(0.1, min(0.9, float(data['conf'])))
                    if 'mirror' in data:
                        state.mirror = bool(data['mirror'])
                        state.shelf_mirror = bool(data['mirror'])
                    if 'shelf_mirror' in data:
                        state.shelf_mirror = bool(data['shelf_mirror'])
                    if 'shelf_flip_v' in data:
                        state.shelf_flip_v = bool(data['shelf_flip_v'])
                    if 'person_mirror' in data:
                        state.person_mirror = bool(data['person_mirror'])
                    if 'person_flip_v' in data:
                        state.person_flip_v = bool(data['person_flip_v'])
                    if 'cross_cam_invert' in data:
                        state.cross_cam_invert = bool(data['cross_cam_invert'])
                    if 'customer_labels' in data and isinstance(data['customer_labels'], dict):
                        for k, v in data['customer_labels'].items():
                            if v and str(v).strip():
                                state.customer_labels[str(k)] = str(v).strip()
                            else:
                                state.customer_labels.pop(str(k), None)
                    if 'customer_id' in data and 'customer_name' in data:
                        cid_key = str(data['customer_id']).strip()
                        cname_val = str(data['customer_name'] or '').strip()
                        cuid_val = str(data.get('user_id') or '').strip()
                        if cid_key:
                            if cname_val:
                                norm_new = _ascii_label(cname_val).lower().strip()
                                for other_cid in [k for k, v in state.customer_labels.items() if k != cid_key and _ascii_label(v).lower().strip() == norm_new]:
                                    state.customer_labels.pop(other_cid, None)
                                    state.customer_user_ids.pop(other_cid, None)
                                state.customer_labels[cid_key] = cname_val
                                if cuid_val:
                                    state.customer_user_ids[cid_key] = cuid_val
                                state.pending_entry_bindings = [
                                    pb for pb in state.pending_entry_bindings
                                    if _ascii_label(pb.get("name", "")).lower().strip() != norm_new
                                ]
                            else:
                                state.customer_labels.pop(cid_key, None)
                                state.customer_user_ids.pop(cid_key, None)
                    if isinstance(data.get('sync_enrolled_faces'), dict):
                        synced = {}
                        for uid_k, entry in data['sync_enrolled_faces'].items():
                            ename = str(entry.get('name') or '').strip()
                            vecs = []
                            for vec in entry.get('embeddings') or []:
                                nv = reid_normalize(vec) if REID_AVAILABLE else None
                                if nv is not None and nv.size >= 64:
                                    vecs.append(nv)
                            if ename and vecs:
                                synced[str(uid_k)] = {"user_id": str(uid_k), "name": ename, "embeddings": vecs[:12]}
                        state.enrolled_faces = synced
                        threading.Thread(target=save_enrolled_faces, daemon=True).start()
                    if data.get('delete_enrolled_face'):
                        del_uid = str(data['delete_enrolled_face']).strip()
                        state.enrolled_faces.pop(del_uid, None)
                        for other_cid in [k for k, v in state.customer_user_ids.items() if v == del_uid]:
                            state.customer_user_ids.pop(other_cid, None)
                        threading.Thread(target=save_enrolled_faces, daemon=True).start()
                    if data.get('reset_customers'):
                        state.reset_customers_requested = True
                    if isinstance(data.get('sync_store_users'), list):
                        clean_users = []
                        for item in data['sync_store_users']:
                            if isinstance(item, dict) and item.get('user_id') and item.get('name'):
                                clean_users.append({
                                    "user_id": str(item['user_id']).strip(),
                                    "name": str(item['name']).strip(),
                                })
                        was_non_empty = len(state.store_active_users) > 0
                        state.store_active_users = clean_users
                        valid_uids = {u["user_id"] for u in clean_users}
                        for uid_k in [k for k in list(state.session_faces.keys()) if k not in valid_uids]:
                            state.session_faces.pop(uid_k, None)
                        for cid_k in [k for k, v in list(state.customer_user_ids.items()) if v not in valid_uids]:
                            state.customer_user_ids.pop(cid_k, None)
                            state.customer_labels.pop(cid_k, None)
                        if was_non_empty and len(clean_users) == 0:
                            state.reset_customers_requested = True
                    if isinstance(data.get('bind_customer_entry'), dict):
                        entry_info = data['bind_customer_entry']
                        ename = str(entry_info.get('name') or '').strip()
                        euid = str(entry_info.get('user_id') or '').strip()
                        if ename and euid:
                            if not any(u.get("user_id") == euid for u in state.store_active_users):
                                state.store_active_users.append({"user_id": euid, "name": ename})
                            already_cid = next((c for c, uid_v in state.customer_user_ids.items() if uid_v == euid), None)
                            if not already_cid:
                                state.pending_entry_bindings = [
                                    pb for pb in state.pending_entry_bindings if pb.get("user_id") != euid
                                ]
                                state.pending_entry_bindings.append({"user_id": euid, "name": ename, "ts": time.time()})
                    if isinstance(data.get('unbind_customer_exit'), dict):
                        exit_info = data['unbind_customer_exit']
                        ex_name = str(exit_info.get('name') or '').strip()
                        ex_uid = str(exit_info.get('user_id') or '').strip()
                        if ex_uid:
                            state.store_active_users = [
                                u for u in state.store_active_users if u.get("user_id") != ex_uid
                            ]
                            state.session_faces.pop(ex_uid, None)
                            for cid_k in [k for k, v in list(state.customer_user_ids.items()) if v == ex_uid]:
                                state.customer_user_ids.pop(cid_k, None)
                                state.customer_labels.pop(cid_k, None)
                        if ex_name or ex_uid:
                            state.pending_entry_bindings = [
                                pb for pb in state.pending_entry_bindings
                                if pb.get("name") != ex_name and pb.get("user_id") != ex_uid
                            ]
                        for ex_cid in (exit_info.get('customer_ids') or []):
                            state.customer_labels.pop(str(ex_cid), None)
                            state.customer_user_ids.pop(str(ex_cid), None)
                        if len(state.store_active_users) == 0:
                            state.reset_customers_requested = True
                self.send_json_response(200, {"success": True, "message": "Updated settings"})
            except Exception as e:
                self.send_json_response(400, {"success": False, "error": str(e)})
            return
        else:
            self.send_response(404)
            self.end_headers()

    def send_json_response(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def main():
    parser = argparse.ArgumentParser(description="Tap Take Go Camera AI Service (USB Webcam, Laptop & Iriun)")
    parser.add_argument('--port', type=int, default=5001, help='Port to serve video feed (default 5001)')
    parser.add_argument('--source', default='auto', help='Shelf camera index or "auto" (prefers USB Webcam)')
    parser.add_argument('--device', default='0', help='CUDA device number (0) or cpu')
    parser.add_argument('--mode', default='both', choices=['both', 'products', 'person'], help='Inference mode')
    parser.add_argument('--imgsz', type=int, default=640, help='Inference image size')
    parser.add_argument('--product-imgsz', type=int, default=640, help='Product inference image size')
    parser.add_argument('--dual-cam', action='store_true', help='Enable dedicated second camera for customer Re-ID')
    parser.add_argument('--person-source', default='auto', help='Person camera index or "auto" (prefers Laptop Webcam)')
    parser.add_argument('--no-mirror', action='store_true', help='Disable horizontal mirror flip')
    args = parser.parse_args()

    detected_cams = detect_windows_cameras()
    state.available_cameras = detected_cams
    resolved_shelf, resolved_person, shelf_prof, person_prof = resolve_auto_cameras(
        detected_cams, args.source, args.person_source
    )

    state.camera_source = resolved_shelf
    state.source_profile = shelf_prof
    state.dual_cam = bool(args.dual_cam)
    state.person_source = resolved_person
    state.person_profile = person_prof
    state.device = '0' if (args.device != 'cpu' and torch.cuda.is_available()) else 'cpu'
    state.model_mode = args.mode
    state.imgsz = args.imgsz
    state.product_imgsz = args.product_imgsz
    if args.no_mirror:
        state.mirror = False
        state.shelf_mirror = False
        state.person_mirror = False

    cam_thread = threading.Thread(target=camera_inference_loop, daemon=True)
    cam_thread.start()

    shelf_name = next((c["name"] for c in detected_cams if c["index"] == state.camera_source), f"Camera {state.camera_source}")
    person_name = next((c["name"] for c in detected_cams if c["index"] == state.person_source), f"Camera {state.person_source}")

    server = ThreadedHTTPServer(('0.0.0.0', args.port), RequestHandler)
    print("=" * 65, flush=True)
    print(f"  TAP TAKE GO - CAMERA AI SERVICE RUNNING", flush=True)
    if detected_cams:
        print("  Detected Cameras:  " + ", ".join(f"[{c['index']}] {c['name']}" for c in detected_cams), flush=True)
    print(f"  Shelf Camera:      SRC {state.camera_source} ({shelf_name})", flush=True)
    print(f"  Person Camera:     SRC {state.person_source} ({person_name}) (dual_cam={state.dual_cam})", flush=True)
    print(f"  Inference Device:  {state.device} (CUDA: {torch.cuda.is_available()})", flush=True)
    print(f"  Live Video Stream: http://127.0.0.1:{args.port}/video_feed", flush=True)
    print("=" * 65, flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        state.running = False
        server.server_close()

if __name__ == '__main__':
    main()
