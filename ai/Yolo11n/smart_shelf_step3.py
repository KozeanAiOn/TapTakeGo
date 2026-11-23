"""People-first camera test. Run --help for camera, replay and product options."""
import argparse
import json
import time
import sys
from pathlib import Path
from datetime import datetime
sys.path.insert(0, str(Path(__file__).resolve().parent / '.deps'))
import cv2
import numpy as np
from ultralytics import YOLO
from session_manager import Observation, SessionManager
from recording_support import TestRecorder

ROOT = Path(__file__).resolve().parent


def observations_from_result(result, tracker, frame):
    """Use CURRENT features, never tracker-smoothed features contaminated by ID switches."""
    if result.boxes is None or result.boxes.id is None:
        return []
    features = {t.track_id: t.curr_feat for t in tracker.tracked_stracks
                if t.frame_id == tracker.frame_id and t.is_activated}
    h, w = frame.shape[:2]
    observations = []
    for b, tid, conf in zip(result.boxes.xyxy.cpu().tolist(),
                            result.boxes.id.int().cpu().tolist(), result.boxes.conf.cpu().tolist()):
        x1, y1, x2, y2 = b
        # Seated people and upper-body camera views naturally touch image edges.
        # A border touch alone is not evidence of an identity change.
        good = x2-x1 >= 48 and y2-y1 >= 100
        observations.append(Observation(tid, tuple(b), conf, features.get(tid), good))
    return observations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default='0', help='Camera index or recorded video')
    parser.add_argument('--device', default='0')
    parser.add_argument('--pose', default=r'C:\yolo_shelf\yolo11n-pose.pt')
    parser.add_argument('--products', action='store_true', help='Also show product detections (slower)')
    parser.add_argument('--tracker', default=str(ROOT/'botsort_reid.yaml'))
    parser.add_argument('--product-weights', default=r'C:\yolo_shelf\runs\vnproducts\coca_v3_30\weights\best.pt')
    parser.add_argument('--headless', action='store_true')
    parser.add_argument('--max-frames', type=int, default=0)
    parser.add_argument('--preview-out', help='Save final annotated frame for offline review')
    args = parser.parse_args()
    source = int(args.source) if args.source.isdecimal() else args.source
    if not Path(args.pose).is_file():
        raise FileNotFoundError(args.pose)
    pose = YOLO(args.pose)
    product = YOLO(args.product_weights) if args.products else None
    cap = cv2.VideoCapture(source, cv2.CAP_DSHOW) if isinstance(source, int) else cv2.VideoCapture(source)
    if not cap.isOpened() and isinstance(source, int):
        cap.release()
        cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        raise RuntimeError(f'Cannot open camera/video: {source}')
    fps_source = cap.get(cv2.CAP_PROP_FPS)
    fps_source = fps_source if np.isfinite(fps_source) and fps_source > 0 else 20.0
    log_dir = ROOT / 'session_logs'
    log_dir.mkdir(exist_ok=True)
    log_path = log_dir / (datetime.now().strftime('%Y%m%d_%H%M%S_%f')+'.jsonl')
    log = log_path.open('w', encoding='utf-8')
    def emit(event):
        log.write(json.dumps(event)+'\n')
        log.flush()
    manager = SessionManager(event_sink=emit)
    emit(dict(event='start', source=str(source), run_id=manager.run_id,
              policy='manual_resume', cart_authorized=False))
    selected = None
    display_boxes = []
    window = 'Smart Shelf - Session safety'
    def on_mouse(event, x, y, flags, param):
        nonlocal selected
        if event != cv2.EVENT_LBUTTONDOWN:
            return
        hits = [tid for tid, b in display_boxes if b[0] <= x <= b[2] and b[1] <= y <= b[3]]
        selected = None
        if len(hits) == 1:
            tid = hits[0]
            p, d = manager.pending.get(tid), manager.decisions.get(tid)
            if p and d and d.status == 'REVIEW':
                selected = (tid, p.since, d.candidate)
    if not args.headless:
        cv2.namedWindow(window)
        cv2.setMouseCallback(window, on_mouse)
    recorder, annotated = None, None
    frames, feature_frames, active_frames = 0, 0, 0
    started = time.perf_counter()
    last_wall = started
    previous_states = {}
    print('Click REVIEW person then C: confirm suggested old session; N: separate new session.')
    print('R: record; Q: quit. UNKNOWN/REVIEW never inherit a previous session automatically.')
    print(f'Events: {log_path}')
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            # Timestamp at capture, not after variable inference latency.
            now = time.perf_counter()-started if isinstance(source, int) else frames/fps_source
            result = pose.track(frame, persist=True, tracker=args.tracker,
                                conf=0.35, imgsz=640, device=args.device, verbose=False)[0]
            tracker = pose.predictor.trackers[0]
            if frames == 0:
                backend = getattr(getattr(tracker, 'encoder', None), 'model', None)
                session = getattr(backend, 'session', None)
                if session is not None:
                    providers = session.get_providers()
                    print(f'Actual ReID providers: {providers}')
                    emit(dict(event='reid_backend', providers=providers))
            obs = observations_from_result(result, tracker, frame)
            decisions = manager.update(obs, now)
            frames += 1
            feature_frames += int(any(o.feature is not None for o in obs))
            active_frames += int(any(d.status == 'ACTIVE' for d in decisions.values()))
            states = {tid: (d.status, d.session, d.candidate, d.reason) for tid, d in decisions.items()}
            if states != previous_states:
                emit(dict(event='states', time=now, people={str(t): vars(d) for t, d in decisions.items()}))
                previous_states = states
            annotated = result.plot(boxes=False)
            if product:
                pr = product.predict(frame, conf=0.45, imgsz=640, device=args.device, verbose=False)[0]
                annotated = pr.plot(img=annotated)
            display_boxes = []
            scale = min(1.0, 1280/frame.shape[1], 800/frame.shape[0])
            for o in obs:
                d = decisions[o.track]
                color = (0, 210, 0) if d.status == 'ACTIVE' else (0, 180, 255)
                label = manager.sessions[d.session].label if d.session else d.status
                label += f' | Track {o.track}'
                if d.status in ('UNKNOWN', 'PENDING', 'HOLD'):
                    label += f' | {d.reason}'
                if d.candidate:
                    label += f' | suggest {manager.sessions[d.candidate].label} {d.score:.2f}'
                x1, y1, x2, y2 = map(int, o.box)
                cv2.rectangle(annotated, (x1,y1), (x2,y2), color, 2)
                cv2.putText(annotated, label, (x1,max(95,y1-8)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 2)
                display_boxes.append((o.track, tuple(int(v*scale) for v in o.box)))
            wall = time.perf_counter()
            fps = 1/max(wall-last_wall, 1e-6)
            last_wall = wall
            lines = [f'FPS {fps:.1f} | People {len(obs)} | Manual resume',
                     'Click REVIEW: C = confirm suggestion; N = new session',
                     'R = record; Q = quit | Camera sessions only, no cart charge']
            if selected:
                tid, since, candidate = selected
                p, d = manager.pending.get(tid), decisions.get(tid)
                if p is None or p.since != since or d is None or d.candidate != candidate or d.status != 'REVIEW':
                    selected = None
                else:
                    lines.append(f'Selected Track {tid}; check person yourself before C or N')
            if obs and not any(o.feature is not None for o in obs):
                lines.append('NO APPEARANCE FEATURES: session assignment blocked')
            if recorder:
                lines.append('RECORDING')
            for i, line in enumerate(lines):
                cv2.putText(annotated, line, (12,24+i*24), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255,255,255), 2)
            if recorder:
                recorder.add_frame(annotated, frame)
            key = -1
            if not args.headless:
                cv2.imshow(window, cv2.resize(annotated, None, fx=scale, fy=scale))
                key = cv2.waitKey(1) & 0xff
            if key in (ord('q'), 27):
                break
            if key in (ord('c'), ord('n')) and selected:
                tid = selected[0]
                success = manager.confirm(tid) if key == ord('c') else manager.create(tid)
                emit(dict(event='operator_action', time=now, track=tid, key=chr(key), success=success))
                selected = None
            if key == ord('r'):
                if recorder:
                    recorder.close()
                    recorder = None
                else:
                    recorder = TestRecorder(frame, source, metadata=dict(
                        pose=args.pose, products_enabled=args.products, product_weights=args.product_weights,
                        tracker=args.tracker, session_log=str(log_path)))
                    emit(dict(event='recording', path=str(recorder.base)))
            if args.max_frames and frames >= args.max_frames:
                break
    finally:
        if recorder:
            recorder.close()
        cap.release()
        if not args.headless:
            cv2.destroyAllWindows()
        if args.preview_out and annotated is not None:
            cv2.imwrite(args.preview_out, annotated)
        summary = dict(event='summary', frames=frames, feature_frames=feature_frames,
                       active_frames=active_frames, sessions=len(manager.sessions),
                       elapsed_seconds=round(time.perf_counter()-started, 2))
        emit(summary)
        log.close()
        print(json.dumps(summary))


if __name__ == '__main__':
    main()
