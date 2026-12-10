"""Download MediaPipe Pose Landmarker models into models/.

Usage: python scripts/download_models.py [lite] [full] [heavy]   (default: lite full)
Commit the .task files (lite ~6 MB, full ~9 MB) so the demo laptop needs no internet.
"""
import sys
import urllib.request
from pathlib import Path

URL = ("https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
       "pose_landmarker_{v}/float16/latest/pose_landmarker_{v}.task")
MODELS_DIR = Path(__file__).resolve().parent.parent / "models"


def main() -> None:
    variants = sys.argv[1:] or ["lite", "full"]
    MODELS_DIR.mkdir(exist_ok=True)
    for v in variants:
        if v not in ("lite", "full", "heavy"):
            sys.exit(f"Unknown model variant: {v}")
        dest = MODELS_DIR / f"pose_landmarker_{v}.task"
        if dest.exists():
            print(f"{dest.name} already exists, skipping")
            continue
        print(f"Downloading {dest.name} ...")
        urllib.request.urlretrieve(URL.format(v=v), dest)
        print(f"  saved {dest.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
