from pathlib import Path

import cv2
import numpy as np

from rehab.summary import Summary
from rehab.video_render import default_output, fit, open_writer


def test_default_output_name():
    assert default_output(Path("x/p1_mixed.MOV"), Path("outputs")) == Path("outputs/p1_mixed_overlay.mp4")


def test_fit_keeps_aspect_and_size():
    card = np.full((720, 1280, 3), 50, np.uint8)
    out = fit(card, 1080, 1920)                  # landscape card into a portrait video
    assert out.shape == (1920, 1080, 3)
    assert out[0, 0].tolist() == [50, 50, 50]   # padding uses the card's background


def test_summary_card_footer_is_optional():
    a = Summary().render(640, 360)
    b = Summary().render(640, 360, footer=None)
    assert a.shape == b.shape and not np.array_equal(a, b)


def test_writer_produces_a_readable_video(tmp_path):
    path = tmp_path / "out.mp4"
    w, codec = open_writer(path, 30.0, (320, 240))
    for i in range(30):
        w.write(np.full((240, 320, 3), i * 8, np.uint8))
    w.release()
    cap = cv2.VideoCapture(str(path))
    assert cap.isOpened() and int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) > 0
    cap.release()
    assert codec in ("H.264", "MPEG-4")


def test_input_plan_brings_any_video_to_the_standard():
    from rehab.video_render import input_plan
    assert input_plan(1080, 1920, 59.97) == ((720, 1280), 2, 59.97 / 2)    # iPhone portrait 60
    assert input_plan(3840, 2160, 60.0) == ((1280, 720), 2, 30.0)          # 4K 60
    assert input_plan(1920, 1080, 120.0) == ((1280, 720), 4, 30.0)         # slow-motion 120
    assert input_plan(1280, 720, 29.97) == ((1280, 720), 1, 29.97)         # already standard
    assert input_plan(1920, 1080, 30.5)[1] == 1                            # phone VFR ~30
    size, step, fps = input_plan(1044, 480, 25.0)                          # small: no upscale
    assert size == (1044, 480) and step == 1 and fps == 25.0


def test_normalized_frames_are_renumbered_with_real_time():
    from rehab.capture import Frame
    from rehab.video_render import normalized
    src = [Frame(i, i / 60, np.zeros((1920, 1080, 3), np.uint8)) for i in range(6)]
    out = list(normalized(src, (720, 1280), 2))
    assert [f.idx for f in out] == [0, 1, 2]
    assert [round(f.t, 4) for f in out] == [0.0, round(2 / 60, 4), round(4 / 60, 4)]
    assert out[0].bgr.shape == (1280, 720, 3)
