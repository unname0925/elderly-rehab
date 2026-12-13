/** Wires pose -> features -> rep counter -> assessment -> session. */
import { FeatureExtractor } from "./features.js";
import { SitToStandCounter } from "./counter.js";
import { assess } from "./assess.js";
import { Session } from "./session.js";

export class AssessmentPipeline {
  constructor(config, { mode = "train", calib = null } = {}) {
    this.config = config;
    this.mode = mode;
    this.calib = calib;
    this.extractor = new FeatureExtractor(config);
    this.counter = new SitToStandCounter(config.counter, calib);
    this.session = new Session(mode);
  }

  setCalibration(calib) {
    this.calib = calib;
    this.counter.setCalibration(calib);
  }

  /**
   * Start a fresh counting session without throwing away the smoothing state.
   * Used after calibration so the warm-up frames do not pollute the session.
   */
  beginSession(mode = this.mode, calib = this.calib) {
    this.mode = mode;
    this.calib = calib;
    if (calib) this.counter.setCalibration(calib);
    else {
      this.counter.sitThreshold = this.config.counter.sitThreshold;
      this.counter.standThreshold = this.config.counter.standThreshold;
      this.counter.calib = null;
    }
    this.counter.reset();
    this.session = new Session(mode);
  }

  reset(mode = this.mode, calib = this.calib) {
    this.mode = mode;
    this.calib = calib;
    this.extractor = new FeatureExtractor(this.config);
    this.counter = new SitToStandCounter(this.config.counter, calib);
    this.session = new Session(mode);
  }

  update(pose, frameIdx, t) {
    const features = this.extractor.update(pose, frameIdx, t);
    this.session.totalFrames += 1;
    if (features.valid) this.session.validFrames += 1;

    const rep = this.counter.update(features);
    let assessment = null;
    if (rep) {
      assessment = assess(rep, this.config.rules, this.calib, this.mode);
      this.session.add(assessment);
    }
    return { features, rep, assessment };
  }
}
