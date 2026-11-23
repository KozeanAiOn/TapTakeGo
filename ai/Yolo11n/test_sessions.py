import unittest
import numpy as np
from session_manager import SessionManager, Observation


A = (10, 10, 110, 210)
B = (310, 10, 410, 210)


def obs(tid=1, feature=(1,0,0), box=A, **kwargs):
    return Observation(tid, box, 0.95, feature, **kwargs)


class SafetyTests(unittest.TestCase):
    def setUp(self):
        self.m = SessionManager(stable_seconds=0.1, min_frames=2)

    def enroll(self, people=None):
        people = people or [obs()]
        self.m.update(people, 0)
        return self.m.update(people, 0.2)

    def test_stability_and_unique_sessions(self):
        d = self.enroll([obs(), obs(2, (0,1,0), B)])
        self.assertNotEqual(d[1].session, d[2].session)
        self.assertEqual(len(self.m.sessions), 2)

    def test_return_requires_confirmation_even_same_track(self):
        sid = self.enroll()[1].session
        self.m.update([], 0.3)
        self.m.update([obs()], 5)
        d = self.m.update([obs()], 5.2)[1]
        self.assertIsNone(d.session)
        self.assertEqual(d.candidate, sid)
        self.assertTrue(self.m.confirm(1))
        self.assertEqual(self.m.decisions[1].session, sid)

    def test_replacement_does_not_get_old_session(self):
        sid = self.enroll()[1].session
        self.m.update([], 0.3)
        self.m.update([obs(2,(0,1,0))], 5)
        d = self.m.update([obs(2,(0,1,0))], 5.2)[2]
        self.assertIsNone(d.session)
        self.assertIsNone(d.candidate)
        self.assertFalse(self.m.confirm(2))
        self.assertTrue(self.m.create(2))
        self.assertNotEqual(self.m.decisions[2].session, sid)

    def test_identical_appearance_still_requires_operator(self):
        self.enroll()
        self.m.update([], 0.3)
        self.m.update([obs(2)], 5)
        self.assertIsNone(self.m.update([obs(2)], 5.2)[2].session)

    def test_same_track_appearance_switch_revokes_immediately(self):
        self.enroll()
        d = self.m.update([obs(feature=(0,1,0))], 0.3)[1]
        self.assertIsNone(d.session)
        self.assertFalse(self.m.bindings)

    def test_crossing_blocks_both_then_does_not_auto_resume(self):
        self.enroll([obs(), obs(2,(0,1,0),B)])
        d = self.m.update([obs(), obs(2,(0,1,0),A)], 0.3)
        self.assertTrue(all(x.status == 'UNKNOWN' for x in d.values()))
        self.m.update([obs(), obs(2,(0,1,0),B)], 0.4)
        d = self.m.update([obs(), obs(2,(0,1,0),B)], 0.6)
        self.assertTrue(all(x.session is None for x in d.values()))

    def test_competing_tracks_cannot_propose_same_session(self):
        self.enroll()
        self.m.update([], 0.3)
        self.m.update([obs(2),obs(3,box=B)], 0.4)
        d = self.m.update([obs(2),obs(3,box=B)], 0.6)
        self.assertTrue(all(x.candidate is None for x in d.values()))

    def test_similar_old_sessions_are_ambiguous(self):
        self.enroll([obs(),obs(2,box=B)])
        self.m.update([], 0.3)
        self.m.update([obs(3)], 0.4)
        self.assertIsNone(self.m.update([obs(3)], 0.6)[3].candidate)

    def test_missing_or_invalid_features_fail_closed(self):
        self.enroll()
        for i, f in enumerate([None, [np.nan,0,0], [0,0,0]]):
            self.assertIsNone(self.m.update([obs(feature=f)], 0.3+i*0.1)[1].session)

    def test_duplicate_ids_and_poor_crop_block(self):
        self.enroll()
        self.assertEqual(self.m.update([obs(),obs(box=B)], 0.3)[1].status, 'UNKNOWN')
        self.assertEqual(self.m.update([obs(quality=False)], 0.4)[1].status, 'UNKNOWN')

    def test_brief_quality_drop_does_not_reset_enrollment(self):
        self.m.update([obs()], 0)
        self.assertEqual(self.m.update([obs(quality=False)], 0.1)[1].status, 'PENDING')
        self.assertEqual(self.m.update([obs()], 0.2)[1].status, 'ACTIVE')

    def test_hold_hides_session_and_recovers_only_same_appearance(self):
        sid = self.enroll()[1].session
        d = self.m.update([obs(quality=False)], 0.3)[1]
        self.assertEqual(d.status, 'HOLD')
        self.assertIsNone(d.session)
        self.assertEqual(self.m.update([obs()], 0.4)[1].session, sid)
        self.m.update([obs(quality=False)], 0.5)
        self.assertIsNone(self.m.update([obs(feature=(0,1,0))], 0.6)[1].session)

    def test_long_quality_drop_revokes_binding(self):
        self.enroll()
        self.m.update([obs(quality=False)], 0.3)
        self.m.update([obs(quality=False)], 0.8)
        self.assertFalse(self.m.bindings)

    def test_low_confidence_alone_cannot_create_session(self):
        o = obs()
        o.confidence = 0.5
        self.m.update([o], 0)
        self.m.update([o], 2)
        self.assertFalse(self.m.sessions)

    def test_gradual_pose_change_keeps_continuous_session(self):
        sid = self.enroll()[1].session
        for i in range(1, 81):
            angle = i*0.015
            d = self.m.update([obs(feature=(np.cos(angle),np.sin(angle),0))], 0.2+i*0.05)[1]
            self.assertEqual(d.session, sid)

    def test_single_appearance_outlier_is_quarantined_not_learned(self):
        sid = self.enroll()[1].session
        d = self.m.update([obs(feature=(0.8,0.6,0))], 0.3)[1]
        self.assertEqual(d.status, 'HOLD')
        self.assertIsNone(d.session)
        self.assertEqual(self.m.update([obs()], 0.4)[1].session, sid)

    def test_time_gap_and_teleport_suspend(self):
        self.enroll()
        self.assertIsNone(self.m.update([obs()], 2)[1].session)
        self.m.update([obs()], 2.2)
        self.m.confirm(1)
        self.assertIsNone(self.m.update([obs(box=B)], 2.3)[1].session)

    def test_expired_candidate_and_stale_confirmation(self):
        self.enroll()
        self.m.update([], 0.3)
        self.m.update([obs(2)], 121)
        self.assertIsNone(self.m.update([obs(2)], 121.2)[2].candidate)
        self.assertFalse(self.m.confirm(1))

    def test_camera_session_never_authorizes_cart(self):
        self.assertFalse(self.enroll()[1].cart_authorized)

    def test_order_does_not_change_bindings(self):
        d = self.enroll([obs(), obs(2,(0,1,0),B)])
        before = {t:v.session for t,v in d.items()}
        after = self.m.update([obs(2,(0,1,0),B),obs()], 0.3)
        self.assertEqual(before, {t:v.session for t,v in after.items()})


if __name__ == '__main__':
    unittest.main()
