import { EMPTY_FRAME, type TrackingFrame } from '../tracking/types';

/** Synthetic "alive" motion (breathing sway, blinks) used when no face is tracked. */
export class IdleDriver {
  private nextBlink = 1.5;
  private blinkStart = -10;

  frame(t: number): TrackingFrame {
    if (t >= this.nextBlink) {
      this.blinkStart = t;
      this.nextBlink = t + 2 + Math.random() * 3.5;
    }
    const k = (t - this.blinkStart) / 0.18;
    const blink = k >= 0 && k <= 1 ? Math.sin(k * Math.PI) : 0;
    return {
      ...EMPTY_FRAME,
      blendshapes: { eyeBlinkLeft: blink, eyeBlinkRight: blink, mouthSmileLeft: 0.12, mouthSmileRight: 0.12 },
      head: { pitch: Math.sin(t * 0.9) * 0.025, yaw: Math.sin(t * 0.45) * 0.07, roll: Math.sin(t * 0.3) * 0.02 },
    };
  }
}
