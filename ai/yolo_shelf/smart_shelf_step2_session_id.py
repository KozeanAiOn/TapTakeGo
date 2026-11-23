"""Smart Shelf step 2 - pose tracking + product detection + demo shopping session ID.

Windows CMD with your active virtual environment (.venv):
    cd C:\\yolo_shelf
    python smart_shelf_step2_session_id.py

Controls (focus the Smart Shelf camera window):
    R     Start/stop recording (annotated + original camera video)
    Q/Esc Stop recording and exit

Recordings: C:\\yolo_shelf\\test_recordings

IMPORTANT: Session ID 01 is only a ONE-CUSTOMER demo label. It is NOT automatic
person re-identification. The underlying YOLO tracker ID is shown separately.
For multiple customers, a real session-to-person association is required.
The demo indicates POSSIBLE wrist proximity, not verified touch or TAKE/RETURN.
"""

import math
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
DEMO_SESSION_LABEL = "01"
DEVICE = 0
PRODUCT_CONF = 0.45  # Try 0.25 for additional (potentially false) detections
POSE_CONF = 0.35
IMGSZ = 640
WRIST_NEAR_PX = 45  # 2-D proximity, not verified physical contact

OUTPUT_DIR = Path(r"C:\yolo_shelf\test_recordings")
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

    def __init__(self, frame, camera_index):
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
            f"Recording started: {self.start_datetime.isoformat(timespec='seconds')}\n"
            f"Duration, approx: {elapsed:.1f} s\n"
            f"Camera index: {self.camera_index}\n"
            f"Product weights: {PRODUCT_WEIGHTS}\n"
            f"Pose weights: {POSE_WEIGHTS}\n"
            f"Tracker configuration: {TRACKER_CONFIG}\n"
            "Session label 01 is valid only for a controlled one-customer demo; not real re-ID.\n"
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


def main():
    if not PRODUCT_WEIGHTS.is_file():
        print(f"ERROR: Product weights not found: {PRODUCT_WEIGHTS}")
        return

    cap = open_camera(CAMERA_INDEX)
    if not cap.isOpened():
        print(f"ERROR: Cannot open camera {CAMERA_INDEX} - check Camo / CAMERA_INDEX")
        return

    if not Path(TRACKER_CONFIG).is_file():
        print(f"ERROR: Tracker YAML missing: {TRACKER_CONFIG}")
        return

    print("Loading YOLO product and pose models...")
    product_model = YOLO(str(PRODUCT_WEIGHTS))
    pose_model = YOLO(POSE_WEIGHTS)
    print(f"Loaded product classes: {len(product_model.names)}")
    print("One-customer demo: Session 01 remains the same during this run, even if Track ID changes.")
    print("This does NOT identify returning people. Multiple people get NO verified session ID.")
    print("Press R in the video window to record/stop. Q/Esc to exit safely.")

    recorder = None
    previous_time = time.perf_counter()
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("Camera stopped sending frames.")
                break

            pose_result = pose_model.track(
                frame, persist=True, tracker=TRACKER_CONFIG,
                conf=POSE_CONF, imgsz=IMGSZ, device=DEVICE, verbose=False,
            )[0]
            product_result = product_model.predict(
                frame, conf=PRODUCT_CONF, imgsz=IMGSZ, device=DEVICE, verbose=False,
            )[0]

            # Let YOLO render the pose skeleton, but draw our own person labels.
            # Raw Track ID and demo shopping-session ID are DIFFERENT concepts.
            annotated = pose_result.plot(boxes=False)
            person_boxes = pose_result.boxes
            detected_persons = len(person_boxes) if person_boxes is not None else 0
            raw_track_ids = (
                person_boxes.id.int().cpu().tolist()
                if person_boxes is not None and person_boxes.id is not None else []
            )
            if person_boxes is not None:
                for i, person_box in enumerate(person_boxes):
                    x1, y1, x2, y2 = map(int, person_box.xyxy[0].tolist())
                    track_id = raw_track_ids[i] if i < len(raw_track_ids) else "?"
                    if detected_persons == 1:
                        label = f"Session {DEMO_SESSION_LABEL} | Track {track_id} (demo)"
                        color = (255, 100, 0)
                    else:
                        # Never choose a shopper session by arbitrary detection order.
                        label = f"Track {track_id} | session unknown"
                        color = (120, 120, 255)
                    cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
                    cv2.putText(annotated, label, (x1, max(25, y1 - 8)),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.56, color, 2)

            product_boxes = []
            if product_result.boxes is not None:
                for box in product_result.boxes:
                    x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                    class_id = int(box.cls[0].item())
                    score = float(box.conf[0].item())
                    label = str(product_model.names[class_id])
                    product_boxes.append((x1, y1, x2, y2, label))
                    cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 180, 255), 2)
                    cv2.putText(
                        annotated, f"{label} {score:.2f}", (x1, max(24, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 180, 255), 2,
                    )

            near_events = []
            if pose_result.keypoints is not None and pose_result.boxes is not None:
                keypoints = pose_result.keypoints.data.cpu().numpy()
                boxes = pose_result.boxes
                ids = boxes.id.int().cpu().tolist() if boxes.id is not None else []
                for person_idx, joints in enumerate(keypoints):
                    track_id = ids[person_idx] if person_idx < len(ids) else "?"
                    person_id = (f"Session {DEMO_SESSION_LABEL}" if detected_persons == 1
                                 else f"Track {track_id} (unverified)")
                    for joint_idx, hand_side in ((9, "L"), (10, "R")):
                        if joint_idx >= len(joints):
                            continue
                        wrist = joints[joint_idx]
                        x, y = float(wrist[0]), float(wrist[1])
                        confidence = float(wrist[2]) if len(wrist) >= 3 else 1.0
                        if confidence < 0.5 or (x == 0 and y == 0):
                            continue
                        x, y = int(x), int(y)
                        cv2.circle(annotated, (x, y), 7, (255, 255, 0), -1)
                        if product_boxes:
                            nearest = min(product_boxes, key=lambda p: point_to_box_distance(x, y, p[:4]))
                            distance = point_to_box_distance(x, y, nearest[:4])
                            if distance <= WRIST_NEAR_PX:
                                near_events.append(f"Person {person_id} {hand_side} wrist near {nearest[4]}")
                                box_cx = (nearest[0] + nearest[2]) // 2
                                box_cy = (nearest[1] + nearest[3]) // 2
                                cv2.line(annotated, (x, y), (box_cx, box_cy), (0, 255, 255), 2)

            now = time.perf_counter()
            fps = 1.0 / max(now - previous_time, 0.001)
            previous_time = now
            cv2.putText(
                annotated, f"FPS: {fps:.1f} | Products: {len(product_boxes)}",
                (15, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2,
            )
            if near_events:
                cv2.putText(
                    annotated, "POSSIBLE INTERACTION (not confirmed)",
                    (15, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 255, 255), 2,
                )
                cv2.putText(
                    annotated, near_events[0][:70], (15, 85),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 2,
                )

            # Explicitly mark that stable session assignment is just a one-shopper demo.
            if detected_persons > 1:
                cv2.putText(annotated, "MULTIPLE PEOPLE - NO SESSION ASSIGNMENT", (15, 155),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.58, (0, 100, 255), 2)
            else:
                cv2.putText(annotated, "ONE-SHOPPER DEMO: session ID is NOT re-identification", (15, 155),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.50, (255, 255, 255), 2)

            if recorder is not None:
                elapsed = time.perf_counter() - recorder.start
                cv2.circle(annotated, (25, 115), 8, (0, 0, 255), -1)
                cv2.putText(
                    annotated, f"REC {elapsed:.1f}s", (42, 123),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2,
                )
                recorder.add_frame(annotated, frame)
            else:
                cv2.putText(
                    annotated, "R: start recording | Q: quit", (15, 120),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.58, (255, 255, 255), 2,
                )

            # Resize only the preview window, not the recorded image stream.
            h, w = annotated.shape[:2]
            scale = min(1.0, 1280 / w, 800 / h)
            preview = cv2.resize(annotated, (int(w * scale), int(h * scale))) if scale < 1 else annotated
            cv2.imshow("Smart Shelf - Products + People + Wrists", preview)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("r"), ord("R")):
                if recorder is None:
                    try:
                        recorder = TestRecorder(frame, CAMERA_INDEX)
                    except Exception as error:
                        print(f"Recording failed: {error}")
                else:
                    recorder.close()
                    recorder = None
            elif key in (ord("q"), ord("Q"), 27):
                break
    finally:
        if recorder is not None:
            recorder.close()
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
