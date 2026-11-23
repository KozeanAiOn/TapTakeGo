"""Face-anchored camera-only test: face establishes/re-establishes a customer;
body tracking keeps that ID while the face is turned away. Nothing is persisted.
"""
from collections import Counter, deque
from dataclasses import dataclass, field
import math
import uuid
import numpy as np
from customer_identity import Assignment, normalize, cosine, near, overlap, valid_box


@dataclass
class Customer:
    customer_id: str
    track: object
    last: float
    box: tuple
    body: object
    anchors: list
    faces: deque = field(default_factory=lambda: deque(maxlen=12))

    def face_score(self, face):
        return max(cosine(face, sample) for sample in [*self.anchors, *self.faces])


@dataclass
class PendingFace:
    since: float
    last: float
    box: tuple
    frames: int = 0
    samples: deque = field(default_factory=lambda: deque(maxlen=8))
    last_face: float = -math.inf


class FaceCustomerManager:
    def __init__(self, stable_seconds=0.6, min_frames=5, face_threshold=0.45,
                 new_threshold=0.30, margin=0.10, event_sink=None):
        if not (0 <= new_threshold < face_threshold <= 1) or margin <= 0:
            raise ValueError('Invalid face thresholds')
        if stable_seconds < 0 or min_frames < 1:
            raise ValueError('Invalid enrollment timing')
        self.stable_seconds, self.min_frames = stable_seconds, min_frames
        self.face_threshold, self.new_threshold, self.margin = face_threshold, new_threshold, margin
        self.customers, self.bindings, self.pending = {}, {}, {}
        self.now, self.run_id = -math.inf, uuid.uuid4().hex[:12]
        self.sink = event_sink or (lambda event: None)

    def emit(self, event, **data):
        self.sink(dict(event=event, time=self.now, run_id=self.run_id, **data))

    def detach(self, track, reason):
        cid = self.bindings.pop(track, None)
        if cid:
            self.customers[cid].track = None
            self.emit('customer_lost', customer_id=cid, track=track, reason=reason)

    def update(self, people, now):
        if not math.isfinite(now) or now <= self.now:
            raise ValueError('Timestamps must strictly increase')
        self.now = now
        people = list(people)
        counts = Counter(p.track for p in people)
        current = {p.track:p for p in people}
        faces = {t:normalize(p.face_feature) for t,p in current.items()}
        bodies = {t:normalize(p.feature) for t,p in current.items()}
        invalid = {t for t,p in current.items() if counts[t] != 1 or not valid_box(p.box)}
        crowded = set()
        for i,a in enumerate(people):
            for b in people[i+1:]:
                if valid_box(a.box) and valid_box(b.box) and overlap(a.box,b.box) > 0.35:
                    crowded.update((a.track,b.track))
        for track in list(self.bindings):
            if track not in current:
                self.detach(track, 'left_view')
        for track in list(self.pending):
            if track not in current:
                del self.pending[track]

        decisions, continuing = {}, []
        for t,p in current.items():
            face, body = faces[t], bodies[t]
            cid = self.bindings.get(t)
            if t in invalid or p.confidence < 0.4 or not p.quality:
                self.pending.pop(t, None)
                if cid and now-self.customers[cid].last > 1:
                    self.detach(t,'poor_image')
                decisions[t] = Assignment('HOLD', reason='poor_image')
                continue
            if cid:
                c = self.customers[cid]
                own = c.face_score(face) if face is not None else -1
                rival = max((v.face_score(face) for k,v in self.customers.items() if k != cid), default=-1)
                face_ok = face is not None and own >= self.face_threshold and own-rival >= self.margin
                conflict = face is not None and (own < self.new_threshold or rival > own+self.margin)
                motion_ok = now-c.last <= 1 and near(p.box,c.box) and t not in crowded
                body_rival = max((cosine(body,v.body) for k,v in self.customers.items() if k != cid), default=-1)
                body_conflict = body is not None and body_rival > max(0.88, cosine(body,c.body)+0.15)
                if face_ok or (motion_ok and not conflict and not body_conflict):
                    decisions[t] = Assignment('ACTIVE', cid, 'face_verified' if face_ok else 'continuous_track', own if face_ok else None)
                    continuing.append((t,cid,face_ok))
                    continue
                self.detach(t, 'identity_needs_recheck')
            pending = self.pending.get(t)
            if pending is None or now-pending.last > 1 or not near(p.box,pending.box):
                pending = self.pending[t] = PendingFace(now, now, p.box)
            pending.last, pending.box = now, p.box
            pending.frames += 1
            if face is not None:
                if (now-pending.last_face > 0.7 or
                        (pending.samples and cosine(face,pending.samples[-1]) < self.new_threshold)):
                    pending.samples.clear()
                pending.samples.append(face)
                pending.last_face = now
            decisions[t] = Assignment('WAIT_FACE' if face is None else 'PENDING', reason='look_at_camera')

        # Update only after checking everyone against the same old state.
        for t,cid,face_ok in continuing:
            c = self.customers[cid]
            c.last, c.box = now, current[t].box
            if bodies[t] is not None:
                c.body = bodies[t].copy()
            if face_ok and all(cosine(faces[t],f) < 0.95 for f in [*c.anchors,*c.faces]):
                c.faces.append(faces[t].copy())
            self.pending.pop(t,None)

        # A return requires a face observed NOW, plus several consistent views.
        # No new customer is invented just because a different shirt/pose looks new.
        tracks = sorted(t for t in self.pending if t in decisions and faces[t] is not None
                        and decisions[t].status == 'PENDING')
        scores = {t:{cid:float(np.median([c.face_score(f) for f in list(self.pending[t].samples)[-3:]]))
                     for cid,c in self.customers.items()} for t in tracks}
        proposals, new_people = [], []
        for t in tracks:
            p = self.pending[t]
            if len(p.samples) < 3 or p.frames < self.min_frames or now-p.since < self.stable_seconds:
                continue
            ranked = sorted(((score,cid) for cid,score in scores[t].items()), reverse=True)
            if not ranked or ranked[0][0] < self.new_threshold:
                # Two simultaneous tracks that show the same face are ambiguous,
                # not two independently-enrolled people.
                duplicate = any(t != other and max(cosine(faces[t], f) for f in self.pending[other].samples)
                                >= self.face_threshold for other in tracks)
                if not duplicate:
                    new_people.append(t)
                else:
                    decisions[t] = Assignment('UNCERTAIN', reason='duplicate_face_tracks')
                continue
            best,cid = ranked[0]
            second = ranked[1][0] if len(ranked)>1 else -1
            competitor = max((scores[other][cid] for other in tracks if other != t), default=-1)
            if (best >= self.face_threshold and best-second >= self.margin
                    and best-competitor >= self.margin and self.customers[cid].track is None):
                proposals.append((t,cid,best))
            else:
                decisions[t] = Assignment('UNCERTAIN', reason='face_not_distinct', score=best)
        for t,cid,score in proposals:
            c,p = self.customers[cid],current[t]
            c.track,c.last,c.box,c.body = t,now,p.box,bodies[t]
            self.bindings[t] = cid
            del self.pending[t]
            decisions[t] = Assignment('ACTIVE',cid,'returned_by_face',score)
            self.emit('customer_returned',customer_id=cid,track=t,method='face',similarity=score)
        for t in new_people:
            p = current[t]
            cid = f'C{len(self.customers)+1:03d}'
            self.customers[cid] = Customer(cid,t,now,p.box,bodies[t],list(self.pending[t].samples)[-3:])
            self.bindings[t] = cid
            del self.pending[t]
            decisions[t] = Assignment('ACTIVE',cid,'new_face_customer')
            self.emit('customer_created',customer_id=cid,track=t,method='face')
        return decisions
