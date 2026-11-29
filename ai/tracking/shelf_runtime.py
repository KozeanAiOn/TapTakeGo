"""Adapter from Ultralytics pose/product results to shelf interaction candidates."""
from itertools import combinations

from shelf_actions import ShopperPose, Product, ShelfActions


def spans_two_products(box, rows):
    """Recognize a wide detection crossing two confident, separate product boxes."""
    x1, y1, x2, y2, score, cls = box
    width, height = x2 - x1, y2 - y1
    if width <= 0 or height <= 0:
        return False
    supports = []
    for a, b, c, d, confidence, label in rows:
        other_width, other_height = c - a, d - b
        if (not 0 < other_width <= 0.70 * width or not 0.80 * height <= other_height <= 1.20 * height
                or confidence < max(0.55, score - 0.08)):
            continue
        covered_width = min(x2, c) - max(x1, a)
        covered_height = min(y2, d) - max(y1, b)
        if covered_width >= 0.50 * other_width and covered_height >= 0.85 * other_height:
            supports.append((a, c, other_width, covered_width, label))

    for (a, c, w1, covered1, label1), (e, g, w2, covered2, label2) in combinations(supports, 2):
        if cls not in (label1, label2):
            continue
        overlap = max(0, min(c, g) - max(a, e))
        if overlap <= 0.15 * min(w1, w2) and covered1 + covered2 - overlap >= 0.72 * width:
            return True
    return False


def product_box_indices(rows):
    """Keep distinct products and drop oversized detections with stronger local evidence."""
    by_class = {}
    for i, (x1, y1, x2, y2, score, cls) in enumerate(rows):
        width, height = x2 - x1, y2 - y1
        by_class.setdefault(cls, []).append((i, (x1, y1, x2, y2), width, height, width * height, score))

    discarded = set()
    for candidates in by_class.values():
        for i, large, lw, lh, area, score in candidates:
            for j, tight, tw, th, small_area, small_score in candidates:
                if j == i or not 0.55 * area <= small_area <= 0.80 * area:
                    continue
                if small_area <= 0 or small_score < score - 0.10:
                    continue
                iw = min(large[2], tight[2]) - max(large[0], tight[0])
                ih = min(large[3], tight[3]) - max(large[1], tight[1])
                if iw <= 0 or ih <= 0 or iw * ih < 0.90 * small_area:
                    continue
                # One dimension should agree. Also require the other dimension
                # to share an edge, as when a box extends past the top of a can.
                aligned_width = tw >= 0.80 * lw and min(abs(large[1] - tight[1]),
                                                        abs(large[3] - tight[3])) <= 0.12 * th
                aligned_height = th >= 0.80 * lh and min(abs(large[0] - tight[0]),
                                                         abs(large[2] - tight[2])) <= 0.12 * tw
                if aligned_width or aligned_height:
                    discarded.add(i)
                    break
    candidates = [i for i in range(len(rows)) if i not in discarded]
    tight_rows = [rows[i] for i in candidates]
    return [i for i in candidates if not spans_two_products(rows[i], tight_rows)]


def poses_from_result(result, decisions):
    if result.boxes is None or result.boxes.id is None or result.keypoints is None:
        return []
    data = result.keypoints.data.cpu().tolist()
    boxes = result.boxes.xyxy.cpu().tolist()
    ids = result.boxes.id.int().cpu().tolist()
    if len(data)!=len(ids):
        raise RuntimeError('Pose rows do not match person tracks')
    people = []
    for tid,box,points in zip(ids,boxes,data):
        d = decisions.get(tid)
        cid = d.customer_id if d and d.status=='ACTIVE' else None
        wrists = {name:tuple(points[index]) for name,index in [('left',9),('right',10)]
                  if len(points)>index and len(points[index])==3}
        people.append(ShopperPose(tid,cid,tuple(box),wrists))
    return people


class ShelfRuntime:
    def __init__(self, weights, tracker, device, imgsz=640, confidence=0.45, roi=None):
        from ultralytics import YOLO
        self.model = YOLO(weights)
        if self.model.task!='detect':
            raise ValueError('Product weights must be a detection model')
        # Registered before model.track adds its callback. Save the current
        # detector boxes before ByteTrack replaces them with filtered geometry.
        self.model.add_callback('on_predict_postprocess_end', self._prepare_product_boxes)
        self.detection_boxes = []
        self.tracker,self.device,self.imgsz,self.confidence = tracker,device,imgsz,confidence
        self.roi = roi
        self.actions = ShelfActions()
        self.shape = None

    def _prepare_product_boxes(self, predictor):
        result = predictor.results[0]
        self.detection_boxes = []
        if result.boxes is not None and len(result.boxes):
            rows = result.boxes.data.cpu().tolist()
            keep = product_box_indices(rows)
            if len(keep) != len(rows):
                predictor.results[0] = result[keep]
            self.detection_boxes = [rows[i][:4] for i in keep]

    def set_roi(self,roi):
        if roi is not None and not (0<=roi[0]<roi[2]<=1 and 0<=roi[1]<roi[3]<=1):
            raise ValueError('Shelf ROI must be normalized x1 y1 x2 y2 in [0,1]')
        self.roi = roi
        self.shape = None

    def update(self,frame,pose_result,decisions,now):
        h,w = frame.shape[:2]
        if self.shape!=(h,w):
            box = tuple(v*(w if i%2==0 else h) for i,v in enumerate(self.roi)) if self.roi else None
            self.actions = ShelfActions(box)
            self.shape = (h,w)
        result = self.model.track(frame,persist=True,tracker=self.tracker,device=self.device,
                                  imgsz=self.imgsz,conf=self.confidence,verbose=False)[0]
        products = []
        current_boxes = {}
        if result.boxes is not None and result.boxes.id is not None:
            tracker = self.model.predictor.trackers[0]
            current_boxes = {track.track_id: self.detection_boxes[int(track.idx)]
                             for track in tracker.tracked_stracks
                             if track.is_activated and track.frame_id == tracker.frame_id}
            for tid,cls,conf,box in zip(result.boxes.id.int().cpu().tolist(),result.boxes.cls.int().cpu().tolist(),
                                        result.boxes.conf.cpu().tolist(),result.boxes.xyxy.cpu().tolist()):
                products.append(Product(tid,cls,self.model.names[cls],tuple(box),conf))
        observations,events = self.actions.update(products,poses_from_result(pose_result,decisions),now)
        for item in observations:
            current_box = current_boxes.get(item['product_track'])
            if current_box is not None:
                item['detection_box'] = current_box
        return observations,events

    def draw(self,frame,observations):
        import cv2
        if self.actions.shelf_box:
            a,b,c,d = map(int,self.actions.shelf_box)
            cv2.rectangle(frame,(a,b),(c,d),(255,180,50),2)
            cv2.putText(frame,'SHELF',(a,max(95,b-8)),cv2.FONT_HERSHEY_SIMPLEX,0.6,(255,180,50),2)
        labels = []
        for item in observations:
            a,b,c,d = map(int,item.get('detection_box', item['box']))
            color = (40,230,230) if item['customer_id'] else (210,160,60)
            label = f"{item['name']} #{item['product_track']}"
            detail = ''
            if item['customer_id']:
                short = {'NEAR_PRODUCT':'NEAR','MOVING_WITH_HAND':'MOVING',
                         'POSSIBLE_TAKE':'POSSIBLE TAKE','POSSIBLE_RETURN':'POSSIBLE RETURN'}
                detail = f"{item['customer_id']} | {short.get(item['status'],item['status'])}"
            elif item['status'] in ('AMBIGUOUS_HAND','WAIT_CUSTOMER_ID'):
                detail = 'CHECK PERSON'
            cv2.rectangle(frame,(a,b),(c,d),color,2)
            labels.append((a, b, d, color, [label, detail] if detail else [label]))
        placed = []
        for a, b, d, color, lines in sorted(labels, key=lambda label: label[0]):
            width = max(cv2.getTextSize(line, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)[0][0]
                        for line in lines) + 6
            height = 18 * len(lines)
            x = max(0, min(a, frame.shape[1] - width))
            y = b - height - 4
            if y < 0:
                y = max(0, min(d + 4, frame.shape[0] - height))
            while y >= height + 3 and any(
                    x < right and x + width > left and y < bottom and y + height > top
                    for left, top, right, bottom in placed):
                y -= height + 3
            placed.append((x, y, x + width, y + height))
            cv2.rectangle(frame, (x, y), (x + width, y + height), (25, 25, 25), -1)
            for i, line in enumerate(lines):
                cv2.putText(frame, line, (x + 3, y + 13 + 18 * i),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1)
        return frame
