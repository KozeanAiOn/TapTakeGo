import unittest
from unittest.mock import Mock, patch
import numpy as np
from track_customers import open_capture


def capture(frame=None, opened=True):
    cap = Mock()
    cap.isOpened.return_value = opened
    cap.read.return_value = (frame is not None, frame)
    return cap


class CameraStartupTests(unittest.TestCase):
    def test_accepts_camera_with_real_image(self):
        frame = np.full((8, 8, 3), 80, dtype=np.uint8)
        cap = capture(frame)
        with patch('cv2.VideoCapture', return_value=cap) as factory:
            result, first, _ = open_capture(0)
        self.assertIs(result, cap)
        self.assertIs(first, frame)
        self.assertEqual(factory.call_count, 1)
        cap.release.assert_not_called()

    def test_black_camera_falls_back_to_other_backend(self):
        black = capture(np.zeros((8, 8, 3), dtype=np.uint8))
        good = capture(np.full((8, 8, 3), 80, dtype=np.uint8))
        with patch('cv2.VideoCapture', side_effect=[black, good]):
            result, _, _ = open_capture(0)
        self.assertIs(result, good)
        black.release.assert_called_once()

    def test_both_black_backends_give_actionable_error_and_close(self):
        caps = [capture(np.zeros((8, 8, 3), dtype=np.uint8)) for _ in range(2)]
        with patch('cv2.VideoCapture', side_effect=caps):
            with self.assertRaisesRegex(RuntimeError, 'Camo'):
                open_capture(0)
        for cap in caps:
            cap.release.assert_called_once()

    def test_unavailable_camera_is_closed(self):
        cap = capture(opened=False)
        with patch('cv2.VideoCapture', return_value=cap):
            with self.assertRaises(RuntimeError):
                open_capture(1, 'dshow')
        cap.release.assert_called_once()

    def test_video_may_legitimately_start_with_black(self):
        cap = capture(np.zeros((8, 8, 3), dtype=np.uint8))
        with patch('cv2.VideoCapture', return_value=cap):
            result, _, _ = open_capture('existing_sample.mp4')
        self.assertIs(result, cap)


if __name__ == '__main__':
    unittest.main()
