"""Camera-local customer identities, independent of detector/tracker implementation.

Track numbers are hints. Return matching uses appearance, temporal evidence and
one-to-one competition. Unknown observations never carry a customer ID.
"""
from collections import Counter, deque
from dataclasses import dataclass, field
import math
import uuid

import numpy as np


def normalize(value):
    if value is None:
        return None
    a = np.asarray(value, dtype=np.float32).reshape(-1)
    n = float(np.linalg.norm(a))
    return a / n if a.size and np.isfinite(a).all() and n > 1e-8 else None


def cosine(a, b):
    return float(np.dot(a, b)) if a is not None and b is not None and a.shape == b.shape else -1.0


def valid_box(box):
    return len(box) == 4 and all(math.isfinite(x) for x in box) and box[2] > box[0] and box[3] > box[1]


def overlap(a, b):
    intersection = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return intersection / max(1, min((a[2]-a[0])*(a[3]-a[1]), (b[2]-b[0])*(b[3]-b[1])))


def box_iou(a, b):
    intersection = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    if intersection <= 0:
        return 0.0
    area_a = max(1, (a[2]-a[0])*(a[3]-a[1]))
    area_b = max(1, (b[2]-b[0])*(b[3]-b[1]))
    return intersection / float(area_a + area_b - intersection)


def heavily_occluded(a, b):
    """Block only heavy/same-axis occlusion, not side-by-side shoulder overlap."""
    if box_iou(a, b) >= 0.58:
        return True
    if overlap(a, b) < 0.78:
        return False
    w_min = max(1.0, min(a[2]-a[0], b[2]-b[0]))
    cx_a = 0.5 * (a[0] + a[2])
    cx_b = 0.5 * (b[0] + b[2])
    return abs(cx_a - cx_b) <= 0.35 * w_min


def near(a, b):
    distance = math.hypot((a[0]+a[2]-b[0]-b[2])/2, (a[1]+a[3]-b[1]-b[3])/2)
    ratio = (a[2]-a[0])*(a[3]-a[1]) / max(1, (b[2]-b[0])*(b[3]-b[1]))
    return distance <= 0.65 * max(1, b[3]-b[1]) and 0.25 <= ratio <= 4.0


@dataclass
class Person:
    track: int
    box: tuple
    feature: object
    confidence: float = 0.95
    quality: bool = True
    face_feature: object = None


@dataclass
class Identity:
    customer_id: str
    track: object
    last_seen: float
    box: tuple
    recent: object
    enrollment: list
    latest: object = None
    gallery: list = field(default_factory=list)
    face_views: list = field(default_factory=list)
    last_sample: float = 0.0
    last_track: object = None
    geometry_after: float = -math.inf

    def score(self, feature):
        return max(cosine(feature, ref) for ref in [self.recent, self.latest, *self.enrollment, *self.gallery])

    def face_score(self, face_feature):
        if face_feature is None or not self.face_views:
            return None
        return max(cosine(face_feature, ref) for ref in self.face_views)

    def add_face(self, face_feature):
        f = normalize(face_feature)
        if f is None:
            return
        if any(cosine(f, ref) >= 0.94 for ref in self.face_views):
            return
        if len(self.face_views) >= 12:
            self.face_views.pop(0)
        self.face_views.append(f.copy())

    def add_view(self, feature):
        # Retain diverse views instead of deleting a seated/side view after
        # a few seconds of very similar standing views.
        if any(cosine(feature, ref) >= 0.97 for ref in self.gallery):
            return
        if len(self.gallery) >= 48:
            redundancy = [max(cosine(a, b) for j, b in enumerate(self.gallery) if i != j)
                          for i, a in enumerate(self.gallery)]
            self.gallery.pop(int(np.argmax(redundancy)))
        self.gallery.append(feature.copy())


@dataclass
class Evidence:
    since: float
    last: float
    box: tuple
    samples: deque = field(default_factory=lambda: deque(maxlen=12))
    face_samples: deque = field(default_factory=lambda: deque(maxlen=8))
    frames: int = 0

    def mean(self):
        return normalize(np.mean(self.samples, axis=0))


@dataclass
class Assignment:
    status: str
    customer_id: object = None
    reason: str = ""
    score: object = None


class CustomerIdentityManager:
    def __init__(self, stable_seconds=0.6, min_frames=5, max_gap=1.0,
                 return_threshold=0.83, new_threshold=0.65, margin=0.06,
                 continuity_threshold=0.72, memory_seconds=0, event_sink=None,
                 uncertain_enroll_seconds=0.0):
        if not (0 <= new_threshold < return_threshold <= 1):
            raise ValueError('Require 0 <= new_threshold < return_threshold <= 1')
        if stable_seconds < 0 or min_frames < 1 or max_gap <= 0 or margin <= 0 or memory_seconds < 0:
            raise ValueError('Invalid timing, frame count or matching margin')
        self.stable_seconds, self.min_frames, self.max_gap = stable_seconds, min_frames, max_gap
        self.return_threshold, self.new_threshold, self.margin = return_threshold, new_threshold, margin
        self.continuity_threshold, self.memory_seconds = continuity_threshold, memory_seconds
        self.uncertain_enroll_seconds = max(0.0, float(uncertain_enroll_seconds))
        self.customers, self.bindings, self.pending = {}, {}, {}
        self.pose_evidence = {}
        self.run_id = uuid.uuid4().hex[:12]
        self.now = -math.inf
        self.emit_event = event_sink or (lambda event: None)

    def emit(self, event, **data):
        self.emit_event(dict(event=event, time=self.now, run_id=self.run_id, **data))

    def detach(self, track, reason):
        self.pose_evidence.pop(track, None)
        cid = self.bindings.pop(track, None)
        if cid is not None:
            self.customers[cid].track = None
            self.emit('customer_lost', customer_id=cid, track=track, reason=reason)

    def remember(self, identity):
        return self.memory_seconds == 0 or self.now - identity.last_seen <= self.memory_seconds

    def unique_geometry(self, track, customer, current):
        """Only bridge pose changes when no other visible trajectory can explain them."""
        box = current[track].box
        if self.now < customer.geometry_after or overlap(box, customer.box) < 0.35:
            return False
        for other_track, person in current.items():
            if other_track != track and valid_box(person.box) and near(person.box, customer.box):
                return False
        for other in self.customers.values():
            if other.customer_id != customer.customer_id and self.now-other.last_seen <= self.max_gap:
                if near(box, other.box):
                    return False
        return True

    def update(self, people, now):
        if not math.isfinite(now) or now <= self.now:
            raise ValueError('Timestamps must strictly increase')
        people = list(people)
        self.now = now
        counts = Counter(p.track for p in people)
        current = {p.track: p for p in people}
        features = {t: normalize(p.feature) for t, p in current.items()}
        face_features = {t: normalize(p.face_feature) for t, p in current.items()}
        blocked = {t for t, p in current.items() if counts[t] != 1 or not valid_box(p.box)}
        good_boxes = [p for p in people if valid_box(p.box)]
        for i, a in enumerate(good_boxes):
            for b in good_boxes[i+1:]:
                if heavily_occluded(a.box, b.box):
                    blocked.update((a.track, b.track))
        for track in list(self.bindings):
            if track not in current:
                self.detach(track, 'out_of_view')
        for track in list(self.pending):
            if track not in current:
                del self.pending[track]

        result, continuing = {}, []
        # Evaluate all existing bindings against the same pre-update gallery.
        for track, p in current.items():
            f = features[track]
            ff = face_features[track]
            cid = self.bindings.get(track)
            if track in blocked or not p.quality or p.confidence < 0.40 or f is None:
                reason = 'occluded_or_invalid' if track in blocked else 'weak_image'
                evidence = self.pending.get(track)
                if evidence is None or now-evidence.last > self.max_gap:
                    self.pending.pop(track, None)
                self.pose_evidence.pop(track, None)
                if cid and track in blocked:
                    self.customers[cid].geometry_after = now + self.max_gap
                if cid and now - self.customers[cid].last_seen <= self.max_gap:
                    result[track] = Assignment('HOLD', reason=reason)
                else:
                    self.detach(track, reason)
                    result[track] = Assignment('UNKNOWN', reason=reason)
                continue
            if cid:
                c = self.customers[cid]
                # A rolling average can lag behind a smooth, fast turn. Check
                # the last trusted view as well, never an uncertain observation.
                own = c.score(f)
                rival = max((other.score(f) for key, other in self.customers.items()
                             if key != cid and self.remember(other)), default=-1)
                continuous = now-c.last_seen <= self.max_gap and near(p.box, c.box)
                if continuous and own >= self.continuity_threshold and rival < own + self.margin:
                    continuing.append((track, cid, f, ff, True))
                    self.pose_evidence.pop(track, None)
                    result[track] = Assignment('ACTIVE', cid, 'continuous', own)
                    continue
                strong_rival = rival >= self.return_threshold and rival >= own + self.margin
                if continuous and not strong_rival and self.unique_geometry(track, c, current):
                    # The same isolated trajectory can sit, stand or reach
                    # without re-enrolling. Learn its new view only after a
                    # short run of mutually consistent observations.
                    pose = self.pose_evidence.get(track)
                    if pose is None or now-pose.last > self.max_gap or cosine(f, pose.samples[-1]) < 0.65:
                        pose = self.pose_evidence[track] = Evidence(now, now, p.box)
                    pose.samples.append(f)
                    pose.frames += 1
                    pose.last = now
                    learn = pose.frames >= 4 and now-pose.since >= 0.3
                    continuing.append((track, cid, f, ff, learn))
                    result[track] = Assignment('ACTIVE', cid, 'motion_continuity', own)
                    continue
                # Do not learn a brief pose outlier, nor expose an ID for actions.
                if continuous and own >= 0.55 and rival < own + self.margin:
                    result[track] = Assignment('HOLD', reason='checking_appearance')
                    continue
                self.detach(track, 'track_changed_person_or_gap')
            evidence = self.pending.get(track)
            # Enrollment stability is trajectory stability, not a requirement
            # to stand still with exactly the same appearance for 0.6 seconds.
            if evidence is None or now-evidence.last > self.max_gap or not near(p.box, evidence.box):
                evidence = self.pending[track] = Evidence(now, now, p.box)
            evidence.last, evidence.box = now, p.box
            evidence.samples.append(f)
            if ff is not None:
                evidence.face_samples.append(ff)
            evidence.frames += 1
            result[track] = Assignment('PENDING', reason='collecting_views')

        for track, cid, f, ff, learn in continuing:
            c = self.customers[cid]
            c.last_seen, c.box = now, current[track].box
            c.last_track = track
            if learn:
                if c.recent is not None and c.recent.shape == f.shape:
                    c.recent = normalize(0.85*c.recent + 0.15*f)
                else:
                    c.recent = f.copy()
                c.latest = f.copy()
                if ff is not None:
                    c.add_face(ff)
            if learn and now-c.last_sample >= 0.3:
                c.add_view(f)
                c.last_sample = now

        # Compare each new track with every remembered customer, including live
        # customers as distractors. No greedy "first detection wins" assignment.
        tracks = sorted(t for t in self.pending if t in result and result[t].status == 'PENDING')
        ids = sorted(cid for cid, c in self.customers.items() if self.remember(c))
        # Match individual views before combining their scores. Averaging
        # unrelated front/side embeddings can match neither learned view.
        scores = {}
        face_ruled_out = {}
        for t in tracks:
            scores[t] = {}
            face_ruled_out[t] = set()
            ev_samples = list(self.pending[t].samples)[-5:]
            ev_faces = list(self.pending[t].face_samples)
            for cid in ids:
                c = self.customers[cid]
                body_score = float(np.median([c.score(f) for f in ev_samples]))
                if ev_faces and c.face_views:
                    f_sim = max(c.face_score(ff) for ff in ev_faces)
                    if f_sim < 0.28:
                        # Clear SFace face mismatch rules out matching same-color clothing
                        scores[t][cid] = min(body_score, max(0.0, self.new_threshold - 0.05))
                        face_ruled_out[t].add(cid)
                    elif f_sim >= 0.42:
                        scores[t][cid] = max(body_score, min(0.99, self.return_threshold + 0.05))
                    else:
                        scores[t][cid] = body_score
                else:
                    scores[t][cid] = body_score

        proposals, new_tracks = [], []
        visible = {d.customer_id for d in result.values() if d.status == 'ACTIVE'} | {
            cid for cid, c in self.customers.items() if c.track is not None
        }
        for track in tracks:
            evidence = self.pending[track]
            if evidence.frames < self.min_frames or now-evidence.since < self.stable_seconds:
                continue
            ranked = sorted(((s, cid) for cid, s in scores[track].items()), reverse=True)
            inactive_pairs = [(s, cid) for s, cid in ranked if cid not in visible]
            inactive = [s for s, _ in inactive_pairs]
            # A brief tracker interruption is different from a long return.
            spatial = [cid for cid in ids if self.customers[cid].track is None
                       and self.customers[cid].last_track not in current
                       and now-self.customers[cid].last_seen <= 0.7
                       and near(current[track].box, self.customers[cid].box)
                       and scores[track][cid] >= 0.55
                       and cid not in face_ruled_out[track]
                       and self.unique_geometry(track, self.customers[cid], current)]
            if len(spatial) == 1:
                cid = spatial[0]
                competitors = [t for t in tracks if t != track and near(current[t].box, self.customers[cid].box)]
                rival = max((s for key, s in scores[track].items() if key != cid), default=-1)
                competitor_score = max((scores[t][cid] for t in tracks if t != track), default=-1)
                if (not competitors and scores[track][cid]-competitor_score >= self.margin
                        and rival < max(scores[track][cid] + self.margin, self.return_threshold)):
                    proposals.append((track, cid, scores[track][cid]))
                    continue
            if not inactive or max(inactive) < self.new_threshold:
                all_inactive_face_ruled_out = bool(inactive_pairs) and all(
                    cid in face_ruled_out[track] for _, cid in inactive_pairs
                )
                if inactive and not all_inactive_face_ruled_out and now-evidence.since < max(1.5, self.stable_seconds):
                    result[track] = Assignment('PENDING', reason='checking_new_customer')
                    continue
                new_tracks.append(track)
                continue
            score, cid = ranked[0]
            row_runner = ranked[1][0] if len(ranked) > 1 else -1
            col_runner = max((scores[t][cid] for t in tracks if t != track), default=-1)
            # Moderate matches need longer evidence and a larger separation
            # from EVERY competing customer/track, rather than a global loose threshold.
            extended = (now-evidence.since >= 1.5 and evidence.frames >= 8
                        and score >= max(self.new_threshold + 0.1, self.return_threshold - 0.06)
                        and score-row_runner >= 2*self.margin and score-col_runner >= 2*self.margin)
            if (self.customers[cid].track is None and (score >= self.return_threshold or extended)
                    and score-row_runner >= self.margin and score-col_runner >= self.margin):
                proposals.append((track, cid, score))
            elif (
                self.uncertain_enroll_seconds > 0
                and now - evidence.since >= self.uncertain_enroll_seconds
                and evidence.frames >= max(6, self.min_frames + 2)
                and max(inactive) < self.return_threshold
            ):
                # Prevent live multi-person scenes with similar clothing from staying stuck in PENDING forever
                new_tracks.append(track)
            else:
                result[track] = Assignment('UNCERTAIN', reason='appearance_ambiguous', score=score)

        # Only commit after all candidates have been compared.
        counts = Counter(cid for _, cid, _ in proposals)
        for track, cid, score in proposals:
            if counts[cid] != 1:
                result[track] = Assignment('UNCERTAIN', reason='competing_tracks', score=score)
                continue
            c, p = self.customers[cid], current[track]
            c.track, c.last_track, c.last_seen, c.box = track, track, now, p.box
            c.recent = self.pending[track].mean()
            c.latest = features[track].copy()
            for f in self.pending[track].samples:
                c.add_view(f)
            for ff in self.pending[track].face_samples:
                c.add_face(ff)
            self.bindings[track] = cid
            del self.pending[track]
            result[track] = Assignment('ACTIVE', cid, 'returned', score)
            self.emit('customer_returned', customer_id=cid, track=track, similarity=score)
        for track in new_tracks:
            p, evidence = current[track], self.pending[track]
            cid = f'C{len(self.customers)+1:03d}'
            ident = Identity(cid, track, now, p.box, evidence.mean(),
                             list(evidence.samples)[::3], latest=features[track].copy(),
                             last_sample=now, last_track=track)
            for ff in evidence.face_samples:
                ident.add_face(ff)
            self.customers[cid] = ident
            self.bindings[track] = cid
            del self.pending[track]
            result[track] = Assignment('ACTIVE', cid, 'new_customer')
            self.emit('customer_created', customer_id=cid, track=track)
        return result
