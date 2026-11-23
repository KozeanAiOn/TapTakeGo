"""Video recorder shared by the step 3 people test."""
import math
import json
import time
from datetime import datetime
from pathlib import Path

import cv2
from ultralytics import YOLO

# ========= CONFIGURATION =========
CAMERA_INDEX = 0  # Change to 1 if Camo uses source=1
PRODUCT_WEIGHTS = Path(r"C:\yolo_shelf\runs\vnproducts\coca_v3_30\weights\best.pt")
POSE_WEIGHTS = "yolo11n-pose.pt"
TRACKER_CONFIG = str(Path(__file__).with_name("botsort_shelf.yaml"))
DEVICE = 0
PRODUCT_CONF = 0.45  # Try 0.25 for additional (potentially false) detections
POSE_CONF = 0.35
IMGSZ = 640
WRIST_NEAR_PX = 45  # 2-D proximity, not verified physical contact

OUTPUT_DIR = Path(__file__).parent / "recordings"
RECORD_FPS = 20.0  # Fixed FPS; wall-clock synchronization maintains real-time duration
RECORD_MAX_SIDE = 1280  # Reduce file size; set to 0 for original resolution
SAVE_RAW_VIDEO = True  # Useful for repeatable regression tests on future models
# ================================


def point_to_box_distance(x, y, xyxy):
    x1, y1, x2, y2 = xyxy
    return math.hypot(max(x1 - x, 0, x - x2), max(y1 - y, 0, y - y2))


def open_camera(index):
    cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    if not cap.isOpened():
        cap.release()
        cap = cv2.VideoCapture(index)
    return cap


def output_size(frame):
    h, w = frame.shape[:2]
    scale = min(1.0, RECORD_MAX_SIDE / max(w, h)) if RECORD_MAX_SIDE > 0 else 1.0
    # Encoders generally work best with even dimensions.
    return max(2, int(w * scale) // 2 * 2), max(2, int(h * scale) // 2 * 2)


def resize_for_video(frame, size):
    if (frame.shape[1], frame.shape[0]) == size:
        return frame
    return cv2.resize(frame, size, interpolation=cv2.INTER_AREA)


class TestRecorder:
    """Synchronized annotated and raw MP4 files at a fixed real-time frame rate."""

    def __init__(self, frame, camera_index, metadata=None):
        self.metadata = metadata or {}
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        self.base = OUTPUT_DIR / f"smart_shelf_test_{timestamp}"
        self.annotated_path = Path(str(self.base) + "_annotated.mp4")
        self.raw_path = Path(str(self.base) + "_raw.mp4")
        self.notes_path = Path(str(self.base) + "_notes.txt")
        self.size = output_size(frame)
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")

        self.annotated_writer = cv2.VideoWriter(
            str(self.annotated_path), fourcc, RECORD_FPS, self.size
        )
        if not self.annotated_writer.isOpened():
            self.annotated_writer.release()
            raise RuntimeError("Cannot create annotated MP4. Check OUTPUT_DIR and disk space.")

        self.raw_writer = None
        if SAVE_RAW_VIDEO:
            self.raw_writer = cv2.VideoWriter(
                str(self.raw_path), fourcc, RECORD_FPS, self.size
            )
            if not self.raw_writer.isOpened():
                self.annotated_writer.release()
                self.raw_writer.release()
                raise RuntimeError("Cannot create raw MP4. Check MP4 codec and disk space.")

        self.start_datetime = datetime.now()
        self.start = time.perf_counter()
        self.frames_written = 0
        self.last_annotated = None
        self.last_raw = None
        self.camera_index = camera_index
        print(f"[REC] START: {self.annotated_path}")
        if SAVE_RAW_VIDEO:
            print(f"[REC] RAW:   {self.raw_path}")

    def _write(self, annotated, raw):
        self.annotated_writer.write(annotated)
        if self.raw_writer is not None:
            self.raw_writer.write(raw)
        self.frames_written += 1

    def add_frame(self, annotated, raw):
        annotated = resize_for_video(annotated, self.size)
        raw = resize_for_video(raw, self.size)
        self.last_annotated = annotated
        self.last_raw = raw
        # Timestamp sampling: drops extra frames if model is faster than RECORD_FPS;
        # duplicates the latest frame if model is slower. Playback stays close to
        # actual wall-clock time even if inference performance varies.
        desired_index = int((time.perf_counter() - self.start) * RECORD_FPS)
        while self.frames_written <= desired_index:
            self._write(annotated, raw)

    def close(self):
        # Fill the last brief interval before stop, if a frame is available.
        if self.last_annotated is not None:
            desired_index = int((time.perf_counter() - self.start) * RECORD_FPS)
            while self.frames_written <= desired_index:
                self._write(self.last_annotated, self.last_raw)
        self.annotated_writer.release()
        if self.raw_writer is not None:
            self.raw_writer.release()
        elapsed = time.perf_counter() - self.start
        self.notes_path.write_text(
            "Smart Shelf test recording\n"
            f"Effective runtime configuration: {json.dumps(self.metadata)}\n"
            "The following model defaults are informational; effective configuration above takes precedence.\n"
            f"Recording started: {self.start_datetime.isoformat(timespec='seconds')}\n"
            f"Duration, approx: {elapsed:.1f} s\n"
            f"Camera index: {self.camera_index}\n"
            f"Product weights: {PRODUCT_WEIGHTS}\n"
            f"Pose weights: {POSE_WEIGHTS}\n"
            f"Tracker configuration: {TRACKER_CONFIG}\n"
            "Step 3 conservative sessions; see the separate session event log. Camera association is not cart authorization.\n"
            f"Product confidence: {PRODUCT_CONF}\n"
            f"Pose confidence: {POSE_CONF}\n"
            f"Inference image size: {IMGSZ}\n"
            f"Video: {self.size[0]}x{self.size[1]}, {RECORD_FPS:g} FPS\n"
            f"Annotated video: {self.annotated_path.name}\n"
            f"Original camera video: {self.raw_path.name if SAVE_RAW_VIDEO else 'not saved'}\n"
            "Assessment: POSSIBLE_INTERACTION is only wrist proximity; it is NOT TAKE/RETURN.\n"
            "Test scenario / expected / observed / pass-fail (fill in):\n"
            "Scenario:\nExpected:\nObserved:\nResult:\n",
            encoding="utf-8",
        )
        print(f"[REC] STOP: {self.frames_written} frames, approx {elapsed:.1f}s")
        print(f"[REC] SAVED: {self.annotated_path}")
        if SAVE_RAW_VIDEO:
            print(f"[REC] SAVED: {self.raw_path}")
        print(f"[REC] NOTES: {self.notes_path}")




