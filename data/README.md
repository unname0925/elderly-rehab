# Test data: recording and labelling

Videos are **not** committed (too large). Put them on the team's shared drive and copy them
into `data/videos/` locally. Label CSVs in `data/labels/` **are** committed.

## Recording protocol

- Camera: side view, 2-3 m away, at about hip height, whole body (head to feet) in frame,
  good light, only one person in view. Landscape 1280x720, 30 fps.
- Chair: solid, no wheels, no armrests, about 43-45 cm (17") seat height.
- Start and end every clip **seated**, arms crossed on the chest. Sit still for about 2 s
  at the start and stand still for about 2 s once (this helps calibration).
- Per person, record separate clips:

| Clip | Reps | How to perform |
| --- | --- | --- |
| `pX_correct` | 10 | Lean forward ("nose over toes"), stand fully upright, sit down slowly (about 2 s) |
| `pX_incomplete_stand` | 5 | Stop rising at about 2/3 of the way, sit back down |
| `pX_not_seated` | 5 | Go down until just above the seat, rise again without sitting |
| `pX_not_upright` | 5 | Stand up but keep the trunk bent forward at the top |
| `pX_low_lean` | 5 | Rise with the trunk kept upright (push with the legs only) |
| `pX_arm_support` | 5 | Push on the thighs or the chair with the hands |
| `pX_fast_lowering` | 5 | Drop quickly onto the seat (safely!) |
| `pX_mixed` | 10 | Random mix, for the realistic accuracy number |

- File names must start with the person id (`p1_low_lean.mp4`): `evaluate.py` calibrates
  every clip of a person from that person's `pX_correct` clip, so record the correct clip first.
- Trim walking in and out of the frame (phone "Trim" is enough): every walk-in shows up as an
  extra rep. Keep the chair in place (back against a wall if it has wheels).

Also record 2-3 clips with different lighting / clothing / camera distance to show robustness.
Safety: have a second person next to the chair during every recording.

## Labelling

```
python scripts/label_tool.py data/videos/p1_correct.mp4
```

A rep starts when the person **begins to rise from the seat** and ends when the
**buttocks are back on the seat**. Label each rep with one of:

`correct`, `arm_support`, `incomplete_stand`, `not_seated`, `not_upright`, `low_lean`, `fast_lowering`

If a rep has more than one mistake, use the first one in this list (same priority as the app).
Label what the person **actually did**, not what the clip was meant to show.
