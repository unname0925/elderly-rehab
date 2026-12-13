# mobile/tools

Build/verification utilities for the mobile PWA (not shipped to the browser).

## export_golden_vectors.py

Generates the committed golden-vector fixtures used by
`mobile/js/tests/golden.test.js` to prove the Python reference engine and the
JS core engine produce the same results from the same landmark input
("two implementations, one spec", `mobile/README.md` next step 1).

```bash
# regenerate mobile/js/tests/fixtures/golden_demo30s.json and golden_edge.json
python3 mobile/tools/export_golden_vectors.py

# then verify the JS engine against the Python expectations
node mobile/js/tests/golden.test.js
```

What it does:

1. Ports the deterministic synthetic pose generator
   (`mobile/js/core/synthetic.js`) 1:1 to pure stdlib Python (json/math only;
   no numpy/mediapipe in this script).
2. Renders two scenarios (the 30 s 7-rep demo script plus a dropout /
   abandoned-rep / rebound / side-switch edge script) into 33-point pixel
   landmarks, rounded to 6 decimals (byte-stable output).
3. Feeds the SAME rounded landmarks through the real Python reference engine
   (`rehab.angles` -> `rehab.counter` -> `rehab.assess`, read-only imports,
   no mediapipe) with the exact calibration values used by
   `mobile/js/tests/core.test.js`.
4. Writes the landmarks plus the Python engine's expected per-frame features,
   rep boundaries, and priority-ordered assessments into
   `mobile/js/tests/fixtures/*.json`, after a margin audit that guarantees
   every decision quantity sits far from its rule threshold (so last-ulp
   float differences cannot flip a comparison).

Regenerate the fixtures only after an intentional, synced threshold change on
BOTH sides (`mobile/js/config.js` + `rehab/config.py`), and commit the
resulting JSON.
