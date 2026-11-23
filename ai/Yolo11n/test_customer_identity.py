"""Deterministic identity tests; no camera, tracker or neural model required."""
import unittest
import numpy as np
from customer_identity import CustomerIdentityManager, Person

A = (10, 10, 110, 210)
B = (310, 10, 410, 210)
C = (610, 10, 710, 210)
FA, FB, FC = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def person(track=1, feature=FA, box=A, **kwargs):
    return Person(track, box, feature, **kwargs)


class CustomerTests(unittest.TestCase):
    def setUp(self):
        self.events = []
        self.m = CustomerIdentityManager(stable_seconds=0.1, min_frames=2, event_sink=self.events.append)

    def enroll(self, people=None):
        people = [person(), person(2, FB, B)] if people is None else people
        self.m.update(people, 0)
        return self.m.update(people, 0.2)

    def settle(self, people, start=2, duration=0.2):
        self.m.update(people, start)
        for delta in np.arange(0.2, duration+0.01, 0.2):
            result = self.m.update(people, start+float(delta))
        return result

    def test_multiple_people_have_separate_ids(self):
        d = self.enroll()
        self.assertEqual({x.customer_id for x in d.values()}, {'C001', 'C002'})

    def test_one_returns_new_track_while_other_stays(self):
        self.enroll()
        self.m.update([person(2, FB, B)], 0.3)
        self.m.update([person(9), person(2, FB, B)], 0.4)
        d = self.m.update([person(2, FB, B), person(9)], 0.6)
        self.assertEqual(d[9].customer_id, 'C001')
        self.assertEqual(d[2].customer_id, 'C002')
        self.assertEqual(len(self.m.customers), 2)

    def test_simultaneous_returns_reversed_positions_and_order(self):
        self.enroll()
        self.m.update([], 0.3)
        d = self.settle([person(10, FB, A), person(11, FA, B)])
        self.assertEqual(d[10].customer_id, 'C002')
        self.assertEqual(d[11].customer_id, 'C001')

    def test_track_swap_corrected_by_appearance(self):
        self.enroll()
        self.m.update([person(1, FB, A), person(2, FA, B)], 0.3)
        d = self.m.update([person(2, FA, B), person(1, FB, A)], 0.5)
        self.assertEqual(d[1].customer_id, 'C002')
        self.assertEqual(d[2].customer_id, 'C001')

    def test_new_customer_while_others_absent(self):
        self.enroll()
        self.m.update([], 0.3)
        self.assertEqual(self.settle([person(8, FC)], duration=1.6)[8].customer_id, 'C003')

    def test_no_assignment_on_first_sighting(self):
        self.assertIsNone(self.m.update([person()], 0)[1].customer_id)

    def test_competing_returns_wait(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        d = self.settle([person(8), person(9, FA, B)])
        self.assertTrue(all(x.status == 'UNCERTAIN' for x in d.values()))
        self.assertEqual(len(self.m.customers), 1)

    def test_two_similar_old_people_remain_ambiguous(self):
        self.enroll([person(), person(2, FA, B)])
        self.m.update([], 0.3)
        self.assertEqual(self.settle([person(9)])[9].status, 'UNCERTAIN')

    def test_gray_zone_does_not_create_new_id(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        d = self.settle([person(9, (0.75, np.sqrt(1-0.75**2), 0))])[9]
        self.assertEqual(d.status, 'UNCERTAIN')
        self.assertEqual(len(self.m.customers), 1)

    def test_overlap_hides_ids_and_does_not_learn(self):
        self.enroll()
        old = self.m.customers['C001'].recent.copy()
        d = self.m.update([person(1, FC), person(2, FC, A)], 0.3)
        self.assertTrue(all(x.customer_id is None for x in d.values()))
        np.testing.assert_array_equal(old, self.m.customers['C001'].recent)
        d = self.m.update([person(), person(2, FB, B)], 0.4)
        self.assertEqual(d[1].customer_id, 'C001')

    def test_same_tracker_number_cannot_bypass_return_check(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        self.assertEqual(self.settle([person(1, FB)], duration=1.6)[1].customer_id, 'C002')

    def test_missing_features_never_create_id(self):
        for i, f in enumerate((None, (0,0,0), (np.nan,0,0))):
            self.assertIsNone(self.m.update([person(feature=f)], i)[1].customer_id)
        self.assertFalse(self.m.customers)

    def test_low_quality_and_duplicate_tracks_hide_ids(self):
        self.enroll()
        d = self.m.update([person(quality=False), person(2, FB, B)], 0.3)
        self.assertIsNone(d[1].customer_id)
        d = self.m.update([person(), person(1, FB, B)], 0.4)
        self.assertIsNone(d[1].customer_id)

    def test_default_remembers_long_absence(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        self.assertEqual(self.settle([person(99)], 4000)[99].customer_id, 'C001')

    def test_optional_expiry_creates_new_id(self):
        self.m.memory_seconds = 10
        self.enroll([person()])
        self.m.update([], 0.3)
        self.assertEqual(self.settle([person(99)], 20)[99].customer_id, 'C002')

    def test_gradual_pose_change_keeps_id(self):
        self.enroll([person()])
        for i in range(1, 80):
            d = self.m.update([person(feature=(np.cos(i*0.015), np.sin(i*0.015), 0))], 0.2+i*0.05)
            self.assertEqual(d[1].customer_id, 'C001')

    def test_event_log_links_new_track_to_same_customer(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        self.settle([person(9)])
        returns = [e for e in self.events if e['event'] == 'customer_returned']
        self.assertEqual((returns[0]['customer_id'], returns[0]['track']), ('C001', 9))

    def test_fast_smooth_turn_does_not_outpace_average(self):
        self.enroll([person()])
        for i in range(1, 18):
            angle = i*0.09
            d = self.m.update([person(feature=(np.cos(angle), np.sin(angle), 0))], 0.2+i*0.05)
            self.assertEqual(d[1].customer_id, 'C001')

    def test_timestamp_validation(self):
        self.m.update([], 1)
        for t in (1, 0, float('nan')):
            with self.assertRaises(ValueError):
                self.m.update([], t)

    def test_permutations_do_not_change_results(self):
        for reverse in (False, True):
            self.setUp()
            self.enroll()
            self.m.update([], 0.3)
            people = [person(8, FB), person(9, FA, B), person(10, FC, C)]
            d = self.settle(people[::-1] if reverse else people, duration=1.6)
            self.assertEqual({t: x.customer_id for t, x in d.items()}, {8:'C002', 9:'C001', 10:'C003'})

    def test_sitting_to_standing_keeps_id_despite_new_view(self):
        self.enroll()
        standing = (10, -150, 120, 210)
        for i in range(1, 10):
            d = self.m.update([person(1, FC, standing), person(2, FB, B)], 0.2+i*0.1)
            self.assertEqual(d[1].customer_id, 'C001')
            self.assertEqual(d[2].customer_id, 'C002')
        self.assertEqual(len(self.m.customers), 2)

    def test_reaching_widens_box_without_new_customer(self):
        self.enroll([person()])
        d = self.m.update([person(1, FC, (-60, 10, 180, 210))], 0.3)
        self.assertEqual(d[1].customer_id, 'C001')

    def test_single_pose_outlier_does_not_enter_gallery(self):
        self.enroll([person()])
        self.m.update([person(1, FC)], 0.3)
        self.assertLess(self.m.customers['C001'].score(np.array(FC)), 0.1)
        self.assertEqual(self.m.update([person()], 0.4)[1].customer_id, 'C001')

    def test_learned_side_view_returns_after_different_track_and_position(self):
        self.enroll()
        for i in range(1, 8):
            self.m.update([person(1, FC), person(2, FB, B)], 0.2+i*0.1)
        self.m.update([], 1)
        d = self.settle([person(8, FC, B), person(9, FB, A)], start=4)
        self.assertEqual(d[8].customer_id, 'C001')
        self.assertEqual(d[9].customer_id, 'C002')

    def test_pending_does_not_restart_for_each_pose(self):
        self.m = CustomerIdentityManager(stable_seconds=0.6, min_frames=5)
        for i in range(9):
            d = self.m.update([person(feature=FA if i%2 else FC)], i*0.1)
        self.assertEqual(d[1].customer_id, 'C001')

    def test_gallery_keeps_diverse_view_across_repeated_front_views(self):
        self.enroll([person()])
        c = self.m.customers['C001']
        c.add_view(np.array(FC, dtype=float))
        for _ in range(100):
            c.add_view(np.array(FA, dtype=float))
        self.assertGreater(c.score(np.array(FC)), 0.99)
        self.assertLessEqual(len(c.gallery), 48)

    def test_brief_track_break_uses_motion_and_moderate_appearance(self):
        self.enroll([person()])
        f = (0.6, 0, 0.8)
        self.m.update([], 0.3)
        self.m.update([person(9, f)], 0.4)
        self.assertEqual(self.m.update([person(9, f)], 0.6)[9].customer_id, 'C001')

    def test_long_absence_cannot_use_position_to_force_match(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        d = self.settle([person(9, (0.7, 0, np.sqrt(0.51)))], start=10, duration=1.6)
        self.assertIsNone(d[9].customer_id)

    def test_moderate_return_requires_extended_separated_evidence(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        f = (0.79, 0, np.sqrt(1-0.79**2))
        d = self.settle([person(9, f)], duration=0.2)
        self.assertIsNone(d[9].customer_id)
        for i in range(1, 8):
            d = self.m.update([person(9, f)], 2.2+i*0.2)
        self.assertEqual(d[9].customer_id, 'C001')

    def test_no_spatial_bridge_during_crossing(self):
        self.enroll()
        d = self.m.update([person(1, FC), person(2, FB, (90,10,190,210))], 0.3)
        self.assertIsNone(d[1].customer_id)

    def test_spatial_and_appearance_candidates_cannot_share_id(self):
        self.enroll([person()])
        self.m.update([], 0.3)
        p = [person(9, (0.6, 0, 0.8)), person(10, FA, B)]
        self.m.update(p, 0.4)
        d = self.m.update(p, 0.6)
        ids = [v.customer_id for v in d.values() if v.customer_id]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(d[10].customer_id, 'C001')

    def test_brief_weak_image_does_not_restart_pending(self):
        self.m.update([person()], 0)
        self.m.update([person(quality=False)], 0.1)
        self.assertEqual(self.m.update([person()], 0.2)[1].customer_id, 'C001')


if __name__ == '__main__':
    unittest.main()
