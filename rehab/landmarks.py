"""BlazePose landmark indices and side selection (no MediaPipe import, so it is testable)."""
from .datatypes import PoseFrame

NOSE = 0
L_SHOULDER, R_SHOULDER = 11, 12
L_ELBOW, R_ELBOW = 13, 14
L_WRIST, R_WRIST = 15, 16
L_HIP, R_HIP = 23, 24
L_KNEE, R_KNEE = 25, 26
L_ANKLE, R_ANKLE = 27, 28
L_HEEL, R_HEEL = 29, 30
L_FOOT, R_FOOT = 31, 32

# Indices are the PERSON's left/right. Pose runs on the un-mirrored frame,
# so never flip the image before pose estimation (left and right would swap).
SIDE_IDX = {
    "left": dict(shoulder=L_SHOULDER, elbow=L_ELBOW, wrist=L_WRIST, hip=L_HIP,
                 knee=L_KNEE, ankle=L_ANKLE, heel=L_HEEL, foot=L_FOOT),
    "right": dict(shoulder=R_SHOULDER, elbow=R_ELBOW, wrist=R_WRIST, hip=R_HIP,
                  knee=R_KNEE, ankle=R_ANKLE, heel=R_HEEL, foot=R_FOOT),
}


class SidePicker:
    """Choose the body side facing the camera, with hysteresis so it does not flicker."""

    def __init__(self, margin: float):
        self.margin = margin
        self.side: str | None = None

    def update(self, pose: PoseFrame) -> str:
        def score(side: str) -> float:
            idx = SIDE_IDX[side]
            return float(sum(pose.visibility[idx[k]] for k in ("shoulder", "hip", "knee", "ankle")))

        left, right = score("left"), score("right")
        best = "left" if left >= right else "right"
        if self.side is None or abs(left - right) > self.margin:
            self.side = best
        return self.side
