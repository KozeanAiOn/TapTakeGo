"""Integration check with real model features from an EXISTING one-person clip.

Disappearance and track changes are deliberately simulated. This is not evidence
of real multi-person camera accuracy and does not record any video.
"""
import argparse
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).parent / '.deps'))
import cv2
from ultralytics import YOLO
from ultralytics.trackers.utils.reid import ReID
from customer_identity import Person
from face_features import FaceFeatures
from face_customer_identity import FaceCustomerManager


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',required=True)
    args = parser.parse_args()
    root = Path(__file__).parent
    detector = YOLO(r'C:\yolo_shelf\yolo11n.pt')
    body = ReID(str(root/'yolo26n-reid.onnx'),device='cuda:0')
    face = FaceFeatures()
    events = []
    manager = FaceCustomerManager(event_sink=events.append)
    cap = cv2.VideoCapture(args.source)
    results = []
    try:
        for segment,start in enumerate((0,180,230)):
            if segment:
                manager.update([],segment*10-1)
            cap.set(cv2.CAP_PROP_POS_FRAMES,start)
            ids,face_frames = set(),0
            for index in range(31):
                ok,frame = cap.read()
                if not ok:
                    raise RuntimeError('Sample clip too short')
                prediction = detector.predict(frame,classes=[0],conf=0.5,verbose=False,device=0)[0]
                boxes = prediction.boxes
                if len(boxes) != 1:
                    raise RuntimeError('This controlled check needs exactly one detected person per frame')
                features = body(frame,boxes.xywh.cpu().numpy())
                tid = 1000*segment+1
                people = [Person(tid,tuple(boxes.xyxy[0].cpu().tolist()),features[0],float(boxes.conf[0]))]
                face.assign(frame,people)
                face_frames += int(people[0].face_feature is not None)
                decision = manager.update(people,segment*10+index*0.05)[tid]
                if decision.customer_id:
                    ids.add(decision.customer_id)
            results.append(dict(segment=segment,track=tid,ids=sorted(ids),face_frames=face_frames))
        passed = all(r['ids']==['C001'] for r in results) and len(manager.customers)==1
        report = dict(passed=passed,kind='real_model_features_with_simulated_absence_and_track_changes',
                      segments=results,events=events)
        (root/'face_reentry_check.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
        print(json.dumps(report))
        if not passed:
            raise RuntimeError('Face reentry integration check failed')
    finally:
        cap.release()


if __name__ == '__main__':
    main()
