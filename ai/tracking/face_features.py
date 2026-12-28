"""Local YuNet detection + aligned SFace embeddings; no network/image storage."""
from pathlib import Path
import numpy as np
from customer_identity import normalize, valid_box


def face_owner(face, people):
    """Assign a face to its person box, disambiguating slightly overlapping side-by-side boxes."""
    x, y, w, h = map(float, face[:4])
    cx, cy = x + w / 2.0, y + h / 2.0
    owners = []
    for p in people:
        if not valid_box(p.box):
            continue
        a, b, c, d = p.box
        intersection = max(0, min(x + w, c) - max(x, a)) * max(0, min(y + h, d) - max(y, b))
        # Allow close-up head/face boxes (where shoulders are clipped at bottom edge) up to 0.80 of box height
        if a <= cx <= c and b <= cy <= b + 0.80 * (d - b) and intersection / max(1, w * h) >= 0.70:
            bw = max(1.0, c - a)
            bh = max(1.0, d - b)
            hx = 0.5 * (a + c)
            hy = b + 0.28 * bh
            norm_dist = (((cx - hx) / bw) ** 2 + ((cy - hy) / bh) ** 2) ** 0.5
            owners.append((norm_dist, p.track))
    if not owners:
        return None
    if len(owners) == 1:
        return owners[0][1]
    owners.sort(key=lambda item: item[0])
    if owners[0][0] <= 0.78 * owners[1][0]:
        return owners[0][1]
    return None


class FaceFeatures:
    def __init__(self, model_dir=None):
        import cv2
        if model_dir:
            root = Path(model_dir)
        elif (Path(__file__).parent / 'face_models').is_dir():
            root = Path(__file__).parent / 'face_models'
        else:
            root = Path(__file__).parent.parent / 'models' / 'face_models'
        detector = root / 'face_detection_yunet_2026may.onnx'
        recognizer = root / 'face_recognition_sface_2021dec.onnx'
        for path in (detector, recognizer):
            if not path.is_file():
                raise FileNotFoundError(f'{path}; run setup_face_models.py once')
        self.detector = cv2.FaceDetectorYN.create(str(detector), '', (320,320), 0.9, 0.3, 5000)
        self.recognizer = cv2.FaceRecognizerSF.create(str(recognizer), '')

    def assign(self, frame, people):
        import cv2
        if not people:
            return []
        height, width = frame.shape[:2]
        scale = min(1.0, 480/max(height,width))
        small = cv2.resize(frame, (round(width*scale), round(height*scale)))
        self.detector.setInputSize((small.shape[1], small.shape[0]))
        _, faces = self.detector.detect(small)
        if faces is None:
            return []
        by_track = {}
        for detected in faces:
            face = detected.copy()
            face[:14] /= scale
            # Stable landmarks and sufficient original resolution for recognition.
            if min(face[2:4]) < 36 or np.linalg.norm(face[4:6]-face[6:8]) < 12:
                continue
            owner = face_owner(face, people)
            if owner is not None:
                by_track.setdefault(owner, []).append(face)
        display = []
        for p in people:
            candidates = by_track.get(p.track, [])
            if len(candidates) != 1:
                continue
            face = candidates[0]
            aligned = self.recognizer.alignCrop(frame, face)
            p.face_feature = normalize(self.recognizer.feature(aligned).copy())
            if p.face_feature is not None:
                display.append((p.track, tuple(float(v) for v in face[:4])))
        return display
