"""
Tap Take Go - Camera AI Vision Streaming Service
Integrates with Camo Phone Camera (source 3) and YOLO Product/Customer Detection
Matching configuration from: run_shelf.cmd --source 3 --device 0 --imgsz 640 --product-imgsz 640
"""
import argparse
import json
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn
from pathlib import Path
import sys
import threading
import time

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
YOLO_V5_DIR = Path(r"C:\yolo_shelf\Shelf_AI_v5_camera_fix_05")
YOLO_SHELF_DIR = Path(r"C:\yolo_shelf\Shelf_AI_v5 - Copy")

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

if (LOCAL_MODELS_DIR / "yolo11n.pt").is_file():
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
        self.running = True
        self.camera_source = 3  # Default 3 for Camo Phone Camera
        self.model_mode = "both"  # "both", "products", "person"
        self.conf_threshold = 0.35
        self.imgsz = 640
        self.product_imgsz = 640
        self.fps = 0.0
        self.resolution = (1280, 720)
        self.device = "0" if torch.cuda.is_available() else "cpu"
        self.detections = []
        self.customer_detected = False
        self.customer_count = 0
        self.last_frame_jpeg = None
        self.frame_counter = 0
        self.shelf_roi = [0.08, 0.20, 0.92, 0.92]  # Normalized [x1, y1, x2, y2]
        self.product_names = {}

state = AIState()

def open_capture(source, backend='auto'):
    """Safe camera capture checking actual frames (handles Camo virtual camera)"""
    live = isinstance(source, int)
    backends = {'dshow': cv2.CAP_DSHOW, 'msmf': cv2.CAP_MSMF}
    attempts = [backends[backend]] if backend != 'auto' else [cv2.CAP_DSHOW, cv2.CAP_MSMF]
    if not live:
        attempts = [cv2.CAP_ANY]
    for api in attempts:
        cap = cv2.VideoCapture(source, api)
        if not cap.isOpened():
            cap.release()
            continue
        for _ in range(3 if live else 1):
            ok, frame = cap.read()
            if ok and frame is not None and frame.size and (not live or frame.max() > 3):
                return cap, frame, api
        cap.release()
    # Fallback to default index
    cap = cv2.VideoCapture(source)
    if cap.isOpened():
        ok, frame = cap.read()
        if ok and frame is not None and frame.size:
            return cap, frame, cv2.CAP_ANY
    return None, None, None

def camera_inference_loop():
    print(f"[AI Vision] Initializing models on device: {state.device}...", flush=True)
    product_model = None
    person_model = None

    try:
        if PRODUCTS_MODEL_PATH.is_file():
            print(f"[AI Vision] Loading product model: {PRODUCTS_MODEL_PATH}", flush=True)
            product_model = YOLO(str(PRODUCTS_MODEL_PATH))
            state.product_names = product_model.names
        else:
            print(f"[AI Vision] Warning: Product model not found at {PRODUCTS_MODEL_PATH}", flush=True)
    except Exception as e:
        print(f"[AI Vision] Error loading product model: {e}", flush=True)

    try:
        if PERSON_MODEL_PATH.is_file():
            print(f"[AI Vision] Loading person model: {PERSON_MODEL_PATH}", flush=True)
            person_model = YOLO(str(PERSON_MODEL_PATH))
    except Exception as e:
        print(f"[AI Vision] Error loading person model: {e}", flush=True)

    current_source = state.camera_source
    print(f"[AI Vision] Opening camera source: {current_source} (Camo / Phone / USB)...", flush=True)
    cap, first_frame, api = open_capture(current_source)

    if cap is None:
        print(f"[AI Vision] Warning: Camera {current_source} could not be opened initially.", flush=True)

    last_time = time.perf_counter()
    fps_history = []

    print("[AI Vision] Starting capture & inference pipeline...", flush=True)

    while state.running:
        # Check if camera source changed dynamically
        if state.camera_source != current_source:
            print(f"[AI Vision] Switching camera from {current_source} to {state.camera_source}...", flush=True)
            if cap:
                cap.release()
            current_source = state.camera_source
            cap, _, _ = open_capture(current_source)

        if cap is None or not cap.isOpened():
            placeholder = create_no_camera_frame(
                "KHONG THE KET NOI CAMERA",
                f"Kiem tra app Camo tren dien thoai (Camera source {current_source})"
            )
            encode_and_store_frame(placeholder, [], False, 0.0)
            time.sleep(1.0)
            cap, _, _ = open_capture(current_source)
            continue

        ret, raw = cap.read()
        if not ret or raw is None:
            time.sleep(0.04)
            continue

        h, w = raw.shape[:2]
        with state.lock:
            state.resolution = (w, h)

        # Work on resized frame for high inference FPS
        target_w = 960
        if w > target_w:
            scale = target_w / w
            frame = cv2.resize(raw, (target_w, int(h * scale)))
        else:
            frame = raw.copy()

        fh, fw = frame.shape[:2]
        detections = []
        customer_present = False
        customer_count = 0

        # 1. Person Tracking (YOLO11)
        if person_model and state.model_mode in ("both", "person"):
            try:
                p_results = person_model.track(
                    frame,
                    persist=True,
                    classes=[0],  # Person
                    conf=state.conf_threshold,
                    imgsz=state.imgsz,
                    device=state.device,
                    verbose=False
                )[0]

                if p_results.boxes is not None and len(p_results.boxes) > 0:
                    customer_present = True
                    customer_count = len(p_results.boxes)
                    for box in p_results.boxes:
                        xyxy = box.xyxy[0].cpu().numpy().astype(int)
                        conf = float(box.conf[0].cpu().item())
                        track_id = int(box.id[0].cpu().item()) if box.id is not None else None

                        label = f"Khach #{track_id}" if track_id else "Khach hang"
                        label += f" ({conf*100:.0f}%)"

                        # Draw person bounding box (Vibrant Cyan)
                        cv2.rectangle(frame, (xyxy[0], xyxy[1]), (xyxy[2], xyxy[3]), (255, 200, 0), 2)
                        draw_badge(frame, label, xyxy[0], xyxy[1] - 8, (255, 200, 0), (20, 20, 20))
            except Exception:
                pass

        # 2. Product Detection (products_best.pt - 156 retail products)
        if product_model and state.model_mode in ("both", "products"):
            try:
                prod_results = product_model(
                    frame,
                    conf=state.conf_threshold,
                    imgsz=state.product_imgsz,
                    device=state.device,
                    verbose=False
                )[0]

                if prod_results.boxes is not None:
                    for box in prod_results.boxes:
                        xyxy = box.xyxy[0].cpu().numpy().astype(int)
                        cls_idx = int(box.cls[0].cpu().item())
                        conf = float(box.conf[0].cpu().item())
                        name = product_model.names.get(cls_idx, f"Product_{cls_idx}")

                        detections.append({
                            "name": name,
                            "confidence": round(conf, 2),
                            "box": [int(xyxy[0]), int(xyxy[1]), int(xyxy[2]), int(xyxy[3])]
                        })

                        # Draw product bounding box (Emerald Green)
                        cv2.rectangle(frame, (xyxy[0], xyxy[1]), (xyxy[2], xyxy[3]), (0, 230, 115), 2)
                        badge_text = f"{name} ({conf*100:.0f}%)"
                        draw_badge(frame, badge_text, xyxy[0], xyxy[1] - 6, (0, 230, 115), (0, 0, 0))
            except Exception:
                pass

        # Draw Shelf ROI guideline
        rx1 = int(state.shelf_roi[0] * fw)
        ry1 = int(state.shelf_roi[1] * fh)
        rx2 = int(state.shelf_roi[2] * fw)
        ry2 = int(state.shelf_roi[3] * fh)
        cv2.rectangle(frame, (rx1, ry1), (rx2, ry2), (255, 140, 0), 1, cv2.LINE_AA)
        cv2.putText(frame, "VUNG KE HANG (SHELF ROI)", (rx1 + 5, ry1 + 18), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 140, 0), 1)

        # FPS calculation
        now = time.perf_counter()
        dt = now - last_time
        last_time = now
        if dt > 0:
            current_fps = 1.0 / dt
            fps_history.append(current_fps)
            if len(fps_history) > 20:
                fps_history.pop(0)
            avg_fps = sum(fps_history) / len(fps_history)
        else:
            avg_fps = 30.0

        # Draw Top HUD
        draw_hud(frame, avg_fps, len(detections), customer_present, state.device, current_source)

        # Store latest frame as JPEG
        encode_and_store_frame(frame, detections, customer_present, avg_fps, customer_count)

    if cap:
        cap.release()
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
    cv2.putText(frame, f"CAMO AI VISION (SRC {source})", (10, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 220, 255), 2, cv2.LINE_AA)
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

def encode_and_store_frame(frame, detections, customer_present, fps, customer_count=0):
    ok, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
    if ok:
        with state.lock:
            state.last_frame_jpeg = buf.tobytes()
            state.detections = detections
            state.customer_detected = customer_present
            state.customer_count = customer_count
            state.fps = round(fps, 1)
            state.frame_counter += 1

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

    def do_GET(self):
        if self.path == '/video_feed':
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Content-Type', 'multipart/x-mixed-replace; boundary=frame')
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Expires', '0')
            self.end_headers()
            try:
                while state.running:
                    with state.lock:
                        jpeg_bytes = state.last_frame_jpeg
                    if jpeg_bytes:
                        header = (
                            b'--frame\r\n'
                            b'Content-Type: image/jpeg\r\n'
                            + f'Content-Length: {len(jpeg_bytes)}\r\n\r\n'.encode('ascii')
                        )
                        self.wfile.write(header)
                        self.wfile.write(jpeg_bytes)
                        self.wfile.write(b'\r\n')
                    time.sleep(0.04)
            except (ConnectionResetError, BrokenPipeError):
                pass
            return

        elif self.path in ('/snapshot', '/frame.jpg'):
            with state.lock:
                jpeg_bytes = state.last_frame_jpeg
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
            return

        elif self.path in ('/api/status', '/status'):
            with state.lock:
                counts = {}
                for d in state.detections:
                    name = d['name']
                    counts[name] = counts.get(name, 0) + 1

                payload = {
                    "running": state.running,
                    "fps": state.fps,
                    "resolution": state.resolution,
                    "device": state.device,
                    "source": state.camera_source,
                    "model_mode": state.model_mode,
                    "customer_detected": state.customer_detected,
                    "customer_count": state.customer_count,
                    "detections_count": len(state.detections),
                    "product_counts": counts,
                    "detections": state.detections[:30],
                    "timestamp": time.time()
                }
            self.send_json_response(200, payload)
            return
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == '/api/control':
            try:
                content_len = int(self.headers.get('Content-Length', 0))
                body = self.rfile.read(content_len).decode('utf-8')
                data = json.loads(body)
                with state.lock:
                    if 'source' in data:
                        state.camera_source = int(data['source']) if str(data['source']).isdecimal() else data['source']
                    if 'model_mode' in data and data['model_mode'] in ('both', 'products', 'person'):
                        state.model_mode = data['model_mode']
                    if 'conf' in data:
                        state.conf_threshold = max(0.1, min(0.9, float(data['conf'])))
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
    parser = argparse.ArgumentParser(description="Tap Take Go Camera AI Service (Camo Phone Camera)")
    parser.add_argument('--port', type=int, default=5001, help='Port to serve video feed (default 5001)')
    parser.add_argument('--source', default='3', help='Camera index (default 3 for Camo Phone App)')
    parser.add_argument('--device', default='0', help='CUDA device number (0) or cpu')
    parser.add_argument('--mode', default='both', choices=['both', 'products', 'person'], help='Inference mode')
    parser.add_argument('--imgsz', type=int, default=640, help='Inference image size')
    parser.add_argument('--product-imgsz', type=int, default=640, help='Product inference image size')
    args = parser.parse_args()

    state.camera_source = int(args.source) if args.source.isdecimal() else args.source
    state.device = ('0' if torch.cuda.is_available() else 'cpu') if args.device == 'auto' else args.device
    state.model_mode = args.mode
    state.imgsz = args.imgsz
    state.product_imgsz = args.product_imgsz

    cam_thread = threading.Thread(target=camera_inference_loop, daemon=True)
    cam_thread.start()

    server = ThreadedHTTPServer(('0.0.0.0', args.port), RequestHandler)
    print("=" * 65, flush=True)
    print(f"  TAP TAKE GO - CAMO CAMERA AI SERVICE RUNNING", flush=True)
    print(f"  Camera Source:     {state.camera_source} (Camo App)")
    print(f"  Inference Device:  {state.device} (CUDA: {torch.cuda.is_available()})")
    print(f"  Live Video Stream: http://127.0.0.1:{args.port}/video_feed")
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
