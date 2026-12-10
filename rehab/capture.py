"""Step 1: read frames from a webcam or a video file."""
import platform
import time
from dataclasses import dataclass
from typing import Iterator

import cv2
import numpy as np


@dataclass
class Frame:
    idx: int
    t: float            # seconds: video time for files, wall-clock for cameras
    bgr: np.ndarray


class Source:
    """Webcam (int index) or video file (path). Iterate to get Frames."""

    def __init__(self, source: str | int, width: int = 1280, height: int = 720):
        self.is_file = not (isinstance(source, int) or str(source).isdigit())
        if self.is_file:
            self.cap = cv2.VideoCapture(str(source))
        else:
            index = int(source)
            system = platform.system()
            if system == "Windows":
                # DirectShow opens in ~1 s; the default MSMF backend can take 10+ s.
                self.cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
                # MJPG must be set before the size, or 720p may fall back to a low fps.
                self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
            elif system == "Darwin":
                self.cap = cv2.VideoCapture(index, cv2.CAP_AVFOUNDATION)
            else:
                self.cap = cv2.VideoCapture(index)
            self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
            self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
        if not self.cap.isOpened():
            raise RuntimeError(f"Cannot open source {source!r}. "
                               "For a camera, try --source 1 or 2; for a file, check the path.")
        fps = self.cap.get(cv2.CAP_PROP_FPS)
        self.fps = fps if fps and fps > 1 else 30.0
        # Requests are silently ignored by some cameras: report what we actually got.
        self.width = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.height = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        self.frame_count = int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT)) if self.is_file else 0

    def __iter__(self) -> Iterator[Frame]:
        idx = 0
        t0 = time.perf_counter()
        while True:
            ok, bgr = self.cap.read()
            if not ok:
                break
            # File timestamps come from the frame index: CAP_PROP_POS_MSEC is unreliable.
            t = idx / self.fps if self.is_file else time.perf_counter() - t0
            yield Frame(idx, t, bgr)
            idx += 1

    def release(self) -> None:
        self.cap.release()
