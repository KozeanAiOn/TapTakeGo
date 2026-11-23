"""Smart Shelf - step 1: product detection + person pose tracking + wrist proximity.

Run (from activated .venv in C:\\yolo_shelf):
    python smart_shelf_step1.py

Edit CAMERA_INDEX to the camera index Camo uses (0/1/2).
Press Q or Esc to exit.
"""

import math
import time
from pathlib import Path

import cv2
from ultralytics import YOLO

# === CHANGE ONLY THESE SETTINGS FIRST ===
CAMERA_INDEX = 0  # Camo can be 0, 1, or 2 depending on your PC
PRODUCT_WEIGHTS = Path(r"C:\yolo_shelf\runs\vnproducts\coca_v3_30\weights\best.pt")
POSE_WEIGHTS = "yolo11n-pose.pt"
DEVICE = 0  # NVIDIA GPU; use 'cpu' only if CUDA is unavailable
PRODUCT_CONF = 0.25
POSE_CONF = 0.35
IMGSZ = 640
WRIST_NEAR_PX = 45  # Image-plane heuristic; not proof of physical contact
# ========================================


def point_to_box_distance(x, y, xyxy):
    x1, y1, x2, y2 = xyxy
    dx = max(x1 - x, 0, x - x2)
    dy = max(y1 - y, 0, y - y2)
    return math.hypot(dx, dy)


def open_camera(index):
    # On Windows this normally finds the Camo virtual camera.
    capture = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    if not capture.isOpened():
        capture.release()
        capture = cv2.VideoCapture(index)
    return capture


def main():
    if not PRODUCT_WEIGHTS.is_file():
        print(f"ERROR: Cannot find product model: {PRODUCT_WEIGHTS}")
        print("Check PRODUCT_WEIGHTS near the top of this file.")
        return

    cap = open_camera(CAMERA_INDEX)
    if not cap.isOpened():
        print(f"ERROR: Cannot open camera {CAMERA_INDEX}.")
        print("Change CAMERA_INDEX to 1 or 2, and make sure Camo is connected.")
        return

    print("Loading product model and pose model...")
    product_model = YOLO(str(PRODUCT_WEIGHTS))
    pose_model = YOLO(POSE_WEIGHTS)
    print(f"Product classes: {len(product_model.names)}")
    print("Q or Esc = quit. No video is saved.")

    previous_time = time.perf_counter()
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("Camera stopped sending frames.")
                break

            # Track people and their pose with consistent IDs between frames.
            pose_result = pose_model.track(
                frame,
                persist=True,
                tracker="bytetrack.yaml",
                conf=POSE_CONF,
                imgsz=IMGSZ,
                device=DEVICE,
                verbose=False,
            )[0]

            # Detect retail SKUs using your fine-tuned weights.
            product_result = product_model.predict(
                frame,
                conf=PRODUCT_CONF,
                imgsz=IMGSZ,
                device=DEVICE,
                verbose=False,
            )[0]

            display = pose_result.plot()  # Person boxes, IDs, keypoint skeletons
            product_boxes = []

            if product_result.boxes is not None:
                for box in product_result.boxes:
                    x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                    class_id = int(box.cls[0].item())
                    score = float(box.conf[0].item())
                    label = str(product_model.names[class_id])
                    product_boxes.append((x1, y1, x2, y2, label))
                    cv2.rectangle(display, (x1, y1), (x2, y2), (0, 180, 255), 2)
                    cv2.putText(
                        display, f"{label} {score:.2f}",
                        (x1, max(24, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 180, 255), 2,
                    )

            # COCO pose indices: 9 = left wrist; 10 = right wrist.
            near_events = []
            if pose_result.keypoints is not None and pose_result.boxes is not None:
                kpts = pose_result.keypoints.data.cpu().numpy()
                boxes = pose_result.boxes
                ids = boxes.id.int().cpu().tolist() if boxes.id is not None else []

                for person_idx, person_kpts in enumerate(kpts):
                    person_id = ids[person_idx] if person_idx < len(ids) else "?"
                    for wrist_idx, side in ((9, "L"), (10, "R")):
                        if wrist_idx >= len(person_kpts):
                            continue
                        wrist = person_kpts[wrist_idx]
                        x, y = float(wrist[0]), float(wrist[1])
                        confidence = float(wrist[2]) if len(wrist) >= 3 else 1.0
                        if confidence < 0.5 or (x == 0 and y == 0):
                            continue
                        x, y = int(x), int(y)
                        cv2.circle(display, (x, y), 7, (255, 255, 0), -1)

                        if not product_boxes:
                            continue
                        closest = min(
                            product_boxes,
                            key=lambda p: point_to_box_distance(x, y, p[:4]),
                        )
                        distance = point_to_box_distance(x, y, closest[:4])
                        if distance <= WRIST_NEAR_PX:
                            near_events.append(f"Person {person_id} {side} wrist near {closest[4]}")
                            bx = (closest[0] + closest[2]) // 2
                            by = (closest[1] + closest[3]) // 2
                            cv2.line(display, (x, y), (bx, by), (0, 255, 255), 2)

            now = time.perf_counter()
            fps = 1.0 / max(now - previous_time, 0.001)
            previous_time = now
            cv2.putText(display, f"FPS: {fps:.1f} | Products: {len(product_boxes)}",
                        (15, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
            if near_events:
                # Do not infer TAKE/RETURN merely from overlapping boxes.
                cv2.putText(display, "POSSIBLE INTERACTION (not confirmed)",
                            (15, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 255, 255), 2)
                cv2.putText(display, near_events[0][:70],
                            (15, 85), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 2)

            # Keep portrait camera streams within a normal screen size.
            h, w = display.shape[:2]
            scale = min(1.0, 1280.0 / w, 800.0 / h)
            if scale < 1.0:
                display = cv2.resize(display, (int(w * scale), int(h * scale)))
            cv2.imshow("Smart Shelf - Products + People + Wrists", display)
            if (cv2.waitKey(1) & 0xFF) in (ord("q"), 27):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
