import type { Studio } from '../../app/Studio';
import type { Landmark } from '../../body/types';
import { $, setStatus } from '../dom';
import { tr } from '../../i18n';

// Pose skeleton (MediaPipe indices): torso, arms, legs, hands.
const BONES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [15, 19], [15, 17], [16, 20], [16, 18],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
];
const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const LABEL = { off: 'off', waiting: tr('needs camera'), loading: 'loading', tracking: 'tracking', lost: tr('step into view'), error: 'error' } as const;

export function bindBodyPanel(studio: Studio): void {
  const canvas = $<HTMLCanvasElement>('#pip-skeleton');
  const ctx = canvas.getContext('2d');
  const parts = $('#body-parts');
  const note = $('#body-note');

  studio.events.on('bodyStatus', ({ status, parts: p }) => {
    setStatus('#st-body', LABEL[status], status === 'tracking' ? 'on' : status === 'loading' ? 'busy' : status === 'error' ? 'err' : '');
    const chip = (text: string, ok: boolean): HTMLElement => {
      const el = document.createElement('span');
      el.className = `cap${ok ? '' : ' no'}`;
      el.textContent = text;
      return el;
    };
    const full = studio.store.value.bodyMode === 'full';
    const hands = studio.store.value.bodyHands;
    parts.replaceChildren(
      chip(p.torso ? tr('Torso') : tr('No torso'), p.torso),
      chip(tr("Arms {arms}/2", { arms: p.arms }), p.arms > 0),
      ...(hands ? [chip(tr("Hands {hands}/2", { hands: p.hands }), p.hands > 0)] : []),
      ...(full ? [chip(tr("Legs {legs}/2", { legs: p.legs }), p.legs > 0)] : []),
    );
    const caps = studio.stage.current?.capabilities?.body;
    const msgs: string[] = [];
    if (status === 'waiting') msgs.push(tr('Start the camera to begin body tracking.'));
    if (status === 'loading') msgs.push(tr('Downloading the body model (first time only, 6–17 MB)…'));
    if (status === 'lost') msgs.push(full ? tr('Step back until your whole body is in view.') : tr('Make sure your shoulders and arms are in view.'));
    if (caps && !caps.arms) msgs.push(tr("This character has no arms to drive: it follows your torso's twist and lean."));
    if (caps && hands && caps.arms && !caps.fingers) msgs.push(tr("This character's rig has no named finger bones, so hands turn but fingers stay still."));
    if (caps && full && !caps.legs) msgs.push(tr('No leg bones were found on this character.'));
    note.textContent = msgs.join(' ');
  });

  const clear = (): void => {
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  };
  const line = (pts: Landmark[], bones: [number, number][], color: string, width: number): void => {
    if (!ctx) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [a, b] of bones) {
      const p = pts[a];
      const q = pts[b];
      if (!p || !q || (p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
      ctx.moveTo(p.x * canvas.width, p.y * canvas.height);
      ctx.lineTo(q.x * canvas.width, q.y * canvas.height);
    }
    ctx.stroke();
  };
  studio.events.on('bodyFrame', ({ image, hands }) => {
    clear();
    if (!studio.store.value.bodySkeleton) return;
    line(image, BONES, 'rgba(255,255,255,0.95)', 3);
    for (const h of hands) line(h, HAND_BONES, 'rgba(61,220,151,0.95)', 1.5);
  });
  studio.store.subscribe((s, k) => {
    if (k === 'bodyTracking' && !s.bodyTracking) clear();
    if (k === 'bodySkeleton' && !s.bodySkeleton) clear();
  });
  studio.events.on('camera', ({ running }) => !running && clear());

  $('#btn-body-calibrate').addEventListener('click', () => studio.body.calibrate());
}
