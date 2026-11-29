import unittest
import numpy as np
from customer_identity import Person
from face_customer_identity import FaceCustomerManager
from face_features import face_owner

A = (0,0,120,240)
B = (300,0,420,240)
F1, F2, F3 = (1,0,0), (0,1,0), (0,0,1)


def person(track=1, face=F1, body=F1, box=A):
    return Person(track,box,body,face_feature=face)


class FaceIdentityTests(unittest.TestCase):
    def setUp(self):
        self.m = FaceCustomerManager(stable_seconds=0.1,min_frames=3)

    def settle(self, people, start=0):
        for i in range(4):
            d = self.m.update(people,start+i*0.1)
        return d

    def test_return_new_track_changed_body_and_position(self):
        self.settle([person()])
        self.m.update([],0.4)
        d = self.settle([person(9,body=F3,box=B)],5)
        self.assertEqual(d[9].customer_id,'C001')
        self.assertEqual(len(self.m.customers),1)

    def test_two_people_same_clothes_different_faces(self):
        d = self.settle([person(),person(2,F2,F1,B)])
        self.assertEqual({v.customer_id for v in d.values()},{'C001','C002'})

    def test_simultaneous_returns_reversed_order(self):
        self.settle([person(),person(2,F2,F1,B)])
        self.m.update([],0.4)
        d = self.settle([person(8,F2,F3,A),person(9,F1,F3,B)],5)
        self.assertEqual(d[8].customer_id,'C002')
        self.assertEqual(d[9].customer_id,'C001')

    def test_tracker_swap_corrected_by_faces(self):
        self.settle([person(),person(2,F2,F1,B)])
        d = self.settle([person(1,F2,F1,A),person(2,F1,F1,B)],0.4)
        self.assertEqual(d[1].customer_id,'C002')
        self.assertEqual(d[2].customer_id,'C001')

    def test_new_person_does_not_inherit_absent_customer(self):
        self.settle([person()])
        self.m.update([],0.4)
        d = self.settle([person(9,F2,F1)],5)
        self.assertEqual(d[9].customer_id,'C002')

    def test_turning_back_and_standing_keep_continuous_id(self):
        self.settle([person()])
        for i in range(1,20):
            d = self.m.update([person(face=None,body=F3,box=(-40,-80,160,240))],0.3+i*0.1)
            self.assertEqual(d[1].customer_id,'C001')

    def test_no_face_on_return_waits_without_new_id(self):
        self.settle([person()])
        self.m.update([],0.4)
        d = self.settle([person(9,None,F3)],5)
        self.assertEqual(d[9].status,'WAIT_FACE')
        self.assertEqual(len(self.m.customers),1)
        d = self.settle([person(9,F1,F3)],5.4)
        self.assertEqual(d[9].customer_id,'C001')

    def test_one_face_frame_cannot_assign_a_return(self):
        self.settle([person()])
        self.m.update([],0.4)
        self.m.update([person(9,F1)],5)
        d = self.m.update([person(9,None)],5.2)
        self.assertIsNone(d[9].customer_id)

    def test_duplicate_face_tracks_never_create_two_ids(self):
        d = self.settle([person(),person(2,F1,F1,B)])
        self.assertFalse(self.m.customers)
        self.assertTrue(all(v.customer_id is None for v in d.values()))

    def test_competing_return_tracks_never_share_id(self):
        self.settle([person()])
        self.m.update([],0.4)
        d = self.settle([person(8),person(9,F1,F1,B)],5)
        self.assertTrue(all(v.customer_id is None for v in d.values()))

    def test_ambiguous_face_does_not_make_new_customer(self):
        self.settle([person()])
        self.m.update([],0.4)
        d = self.settle([person(9,(0.38,np.sqrt(1-.38**2),0))],5)
        self.assertIsNone(d[9].customer_id)
        self.assertEqual(len(self.m.customers),1)

    def test_missing_face_cannot_enroll(self):
        self.settle([person(face=None)])
        self.assertFalse(self.m.customers)

    def test_face_owner_rejects_ambiguous_boxes(self):
        face = (20,20,50,50)
        self.assertIsNone(face_owner(face,[person(),person(2,box=A)]))
        self.assertEqual(face_owner(face,[person(),person(2,box=B)]),1)

    def test_face_outside_upper_body_not_assigned(self):
        self.assertIsNone(face_owner((20,180,50,50),[person()]))

    def test_multiple_faces_dont_change_existing_anchors(self):
        self.settle([person()])
        before = self.m.customers['C001'].anchors[0].copy()
        self.m.update([person(face=F2)],0.4)
        np.testing.assert_array_equal(self.m.customers['C001'].anchors[0],before)

    def test_finite_monotonic_time_required(self):
        self.m.update([],1)
        for value in (1,0,float('nan')):
            with self.assertRaises(ValueError):
                self.m.update([],value)


if __name__ == '__main__':
    unittest.main()
