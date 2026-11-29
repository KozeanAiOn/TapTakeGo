"""Conservative camera-local sessions. Appearance is evidence, never authentication."""
from dataclasses import dataclass, field
from collections import Counter
from uuid import uuid4
import math
import numpy as np


def unit(value):
    if value is None:
        return None
    v = np.asarray(value, dtype=float).reshape(-1)
    n = np.linalg.norm(v)
    return v / n if v.size and np.isfinite(v).all() and n > 1e-8 else None


def similarity(a, b):
    return float(np.dot(a, b)) if a is not None and b is not None and a.shape == b.shape else -1.0


def overlap(a, b):
    area = max(0, min(a[2], b[2])-max(a[0], b[0])) * max(0, min(a[3], b[3])-max(a[1], b[1]))
    small = min((a[2]-a[0])*(a[3]-a[1]), (b[2]-b[0])*(b[3]-b[1]))
    return area / max(small, 1)


@dataclass
class Observation:
    track: int
    box: tuple
    confidence: float
    feature: object = None
    quality: bool = True


@dataclass
class Pending:
    since: float
    last: float
    box: tuple
    feature: object
    frames: int = 1
    samples: list = field(default_factory=list)


@dataclass
class Session:
    sid: str
    label: str
    track: object
    last: float
    box: tuple
    anchor: object
    recent: object
    references: list = field(default_factory=list)


@dataclass
class Decision:
    status: str
    session: object = None
    candidate: object = None
    score: float = -1.0
    reason: str = ""
    # Camera-only association is never authorization to charge a shopping cart.
    cart_authorized: bool = False


class SessionManager:
    def __init__(self, stable_seconds=1.0, min_frames=8, max_gap=0.5,
                 continuity=0.85, candidate_threshold=0.85, margin=0.08,
                 overlap_limit=0.20, candidate_ttl=120.0, event_sink=None):
        self.stable_seconds, self.min_frames = stable_seconds, min_frames
        self.max_gap, self.continuity = max_gap, continuity
        self.candidate_threshold, self.margin = candidate_threshold, margin
        self.overlap_limit, self.candidate_ttl = overlap_limit, candidate_ttl
        self.sessions, self.bindings, self.pending = {}, {}, {}
        self.current, self.decisions = {}, {}
        self.run_id = uuid4().hex[:12]
        self.event_sink = event_sink or (lambda event: None)
        self.now = -math.inf

    def emit(self, kind, **data):
        self.event_sink(dict(event=kind, time=self.now, **data))

    def detach(self, track, reason):
        sid = self.bindings.pop(track, None)
        if sid:
            self.sessions[sid].track = None
            self.emit("suspend", session=sid, track=track, reason=reason)
        self.pending.pop(track, None)

    def continuous(self, box, old_box):
        cx, cy = (box[0]+box[2])/2, (box[1]+box[3])/2
        ox, oy = (old_box[0]+old_box[2])/2, (old_box[1]+old_box[3])/2
        scale = max(1, old_box[3]-old_box[1])
        area = max(1, (box[2]-box[0])*(box[3]-box[1]))
        old_area = max(1, (old_box[2]-old_box[0])*(old_box[3]-old_box[1]))
        return math.hypot(cx-ox, cy-oy)/scale <= 0.35 and 0.5 <= area/old_area <= 2.0

    def update(self, observations, now):
        if not math.isfinite(now) or now <= self.now:
            raise ValueError("Frame timestamps must increase monotonically")
        self.now = now
        counts = Counter(o.track for o in observations)
        self.current = {o.track: o for o in observations}
        for tid in list(self.bindings):
            if tid not in self.current:
                self.detach(tid, "missing_detection")
        for tid in list(self.pending):
            if tid not in self.current:
                self.pending.pop(tid)
        blocked = {o.track for o in observations if counts[o.track] > 1}
        for i, a in enumerate(observations):
            for b in observations[i+1:]:
                if overlap(a.box, b.box) >= self.overlap_limit:
                    blocked.update((a.track, b.track))
        decisions = {}
        for tid, o in self.current.items():
            f = unit(o.feature)
            valid_box = len(o.box) == 4 and all(math.isfinite(x) for x in o.box) and o.box[2] > o.box[0] and o.box[3] > o.box[1]
            if tid in blocked or not valid_box:
                reason = "overlap_or_duplicate" if tid in blocked else "invalid_box"
                self.detach(tid, reason)
                decisions[tid] = Decision("UNKNOWN", reason=reason)
                continue
            if not o.quality or o.confidence < 0.55 or f is None:
                reason = 'small_crop' if not o.quality else ('low_detection_confidence' if o.confidence < 0.55 else 'missing_feature')
                sid = self.bindings.get(tid)
                p = self.pending.get(tid)
                # No public session during weak evidence. Preserve internal history
                # for at most max_gap, and recheck appearance + motion on recovery.
                if sid and now-self.sessions[sid].last <= self.max_gap:
                    decisions[tid] = Decision('HOLD', reason=reason)
                elif p and now-p.last <= self.max_gap:
                    decisions[tid] = Decision('PENDING', reason=reason)
                else:
                    self.detach(tid, reason)
                    decisions[tid] = Decision('UNKNOWN', reason=reason)
                continue
            sid = self.bindings.get(tid)
            if sid:
                s = self.sessions[sid]
                recent_score = similarity(f, s.recent)
                rival_score = max((similarity(f, other.recent) for other in self.sessions.values()
                                   if other.sid != sid and other.track is not None), default=-1.0)
                good = (now-s.last <= self.max_gap and self.continuous(o.box, s.box)
                        # Continuous tracking must tolerate gradual pose changes.
                        # Fixed enrollment views are for return proposals only.
                        and recent_score >= self.continuity
                        and rival_score < recent_score + self.margin)
                if good:
                    s.last, s.box = now, o.box
                    s.recent = unit(0.8*s.recent + 0.2*f)
                    decisions[tid] = Decision("ACTIVE", session=sid, reason="continuous_observation")
                    continue
                if (now-s.last <= self.max_gap and self.continuous(o.box, s.box)
                        and 0.60 <= recent_score < self.continuity
                        and rival_score < recent_score + self.margin):
                    # A single pose/lighting outlier is quarantined, not learned.
                    # Expose no session until it matches the last trusted view again.
                    decisions[tid] = Decision('HOLD', reason='appearance_recheck')
                    continue
                self.emit("continuity_evidence", track=tid, anchor_similarity=similarity(f,s.anchor),
                          recent_similarity=similarity(f,s.recent), gap=now-s.last,
                          motion_ok=self.continuous(o.box,s.box))
                self.detach(tid, "continuity_broken")
            p = self.pending.get(tid)
            if (p is None or now-p.last > self.max_gap or not self.continuous(o.box, p.box)
                    or similarity(f, p.feature) < self.continuity):
                p = self.pending[tid] = Pending(now, now, o.box, f)
            else:
                p.frames += 1
                p.last, p.box = now, o.box
                p.feature = unit(0.9*p.feature + 0.1*f)
            p.samples.append(f)
            p.samples = p.samples[-20:]
            ready = now-p.since >= self.stable_seconds and p.frames >= self.min_frames
            decisions[tid] = Decision("REVIEW" if ready else "PENDING", reason="stable_unbound" if ready else "collecting_evidence")
        # Decide proposals as a batch: no two tracks may propose the same session.
        proposals = {}
        for tid, d in decisions.items():
            if d.status != "REVIEW":
                continue
            f = unit(self.current[tid].feature)
            ranked = sorted(((max(similarity(f, ref) for ref in s.references + [s.recent]), sid) for sid, s in self.sessions.items()
                             if s.track is None and now-s.last <= self.candidate_ttl), reverse=True)
            if ranked and ranked[0][0] >= self.candidate_threshold:
                score, sid = ranked[0]
                if len(ranked) == 1 or score-ranked[1][0] >= self.margin:
                    proposals[tid] = (sid, score)
        proposed_counts = Counter(sid for sid, score in proposals.values())
        for tid, (sid, score) in proposals.items():
            if proposed_counts[sid] == 1:
                decisions[tid].candidate, decisions[tid].score = sid, score
                decisions[tid].reason = "operator_confirmation_required"
            else:
                decisions[tid].reason = "competing_tracks"
        # Auto-enroll only while there are no unresolved old sessions at all.
        # Old sessions are never silently reused or expired into a new shopper.
        self.decisions = decisions
        has_lost = any(s.track is None for s in self.sessions.values())
        if not has_lost:
            for tid, d in list(decisions.items()):
                if d.status == "REVIEW":
                    self.create(tid, operator=False)
        return self.decisions

    def create(self, track, operator=True):
        d = self.decisions.get(track)
        if d is None or d.status != "REVIEW":
            return False
        o = self.current[track]
        number = len(self.sessions)+1
        sid = f"{self.run_id}-S{number:03d}"
        f = unit(o.feature)
        references = list(self.pending[track].samples) or [f]
        self.sessions[sid] = Session(sid, f"S{number:03d}", track, self.now, o.box, f, f, references)
        self.bindings[track] = sid
        self.decisions[track] = Decision("ACTIVE", session=sid, reason="new_session")
        self.pending.pop(track, None)
        self.emit("create", session=sid, track=track, operator=operator)
        return True

    def confirm(self, track):
        d = self.decisions.get(track)
        if d is None or d.status != "REVIEW" or not d.candidate:
            return False
        s = self.sessions[d.candidate]
        if s.track is not None or self.now-s.last > self.candidate_ttl:
            return False
        o = self.current[track]
        s.track, s.last, s.box = track, self.now, o.box
        s.recent = unit(o.feature)
        self.bindings[track] = s.sid
        self.pending.pop(track, None)
        self.decisions[track] = Decision("ACTIVE", session=s.sid, reason="operator_confirmed")
        self.emit("resume", session=s.sid, track=track, operator=True)
        return True
