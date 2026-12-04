import type { Studio } from '../../app/Studio';
import { $, friendlyError, setChip, toast } from '../dom';
import { tr } from '../../i18n';

/** Stage area: output canvas fitting, hero, PiP, loading overlay, dock buttons, top-bar chips. */
export function bindStage(studio: Studio): { toggleCamera: () => void; toggleMic: () => void; toggleOutput: () => void; setClean: (on: boolean) => void } {
  const stage = $('#stage');
  const frame = $('#frame');
  const pip = $('#pip');
  const hero = $('#hero');
  frame.appendChild(studio.compositor.canvas);

  // Letterbox the fixed-resolution output into whatever space the stage has.
  const fit = (): void => {
    const { width, height } = studio.compositor;
    const clean = document.body.classList.contains('clean');
    const pad = clean ? 0 : 24;
    const sw = stage.clientWidth - pad;
    const sh = stage.clientHeight - pad;
    const scale = Math.max(0.05, Math.min(sw / width, sh / height));
    frame.style.width = `${Math.floor(width * scale)}px`;
    frame.style.height = `${Math.floor(height * scale)}px`;
  };
  new ResizeObserver(fit).observe(stage);
  studio.store.subscribe((_s, key) => key === 'resolution' && fit());

  const refreshPip = (): void => {
    const s = studio.store.value;
    pip.classList.toggle('show', studio.tracker.running && s.showPip && !document.body.classList.contains('clean'));
    pip.classList.toggle('mirror', s.mirror);
  };
  studio.store.subscribe((_s, key) => (key === 'showPip' || key === 'mirror') && refreshPip());

  const bar = $('#loading-progress');
  studio.events.on('loading', ({ text, progress }) => {
    $('#loading').hidden = text === null;
    if (text) $('#loading-text').textContent = text;
    bar.hidden = progress === undefined || progress === null;
    if (typeof progress === 'number') (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${Math.min(1, progress)})`;
  });

  // ---- camera
  studio.events.on('camera', ({ running }) => {
    $('#btn-cam').classList.toggle('active', running);
    setChip('#chip-cam', running ? tr('Camera live') : tr('Camera off'), running ? 'on' : '');
    if (!running) setChip('#chip-track', tr('Idle'), '');
    if (running) hero.classList.add('gone');
    refreshPip();
  });
  const startCamera = async (): Promise<void> => {
    try {
      await studio.audio.resume();
      await studio.startCamera();
    } catch (err) {
      toast(friendlyError(err), 'error', 6000);
      setChip('#chip-cam', tr('Camera error'), 'err');
    }
  };
  const toggleCamera = (): void => {
    if (studio.tracker.running) studio.stopCamera();
    else void startCamera();
  };

  // ---- mic
  studio.events.on('mic', ({ running }) => {
    $('#btn-mic').classList.toggle('active', running);
    setChip('#chip-mic', running ? tr('Mic live') : tr('Mic off'), running ? 'on' : '');
    if (running) hero.classList.add('gone');
  });
  const startMic = async (): Promise<boolean> => {
    try {
      await studio.startMic();
      return true;
    } catch (err) {
      toast(friendlyError(err), 'error', 6000);
      setChip('#chip-mic', tr('Mic error'), 'err');
      return false;
    }
  };
  const toggleMic = (): void => {
    if (studio.audio.micActive) studio.stopMic();
    else void startMic();
  };

  // ---- output window
  studio.events.on('outputWindow', ({ open }) => {
    $('#btn-output').classList.toggle('active', open);
    const label = $('#btn-output-2 span');
    label.textContent = open ? tr('Close output window') : tr('Open output window');
    if (open) toast(tr('Output window open. Capture "PIXELLOOM Output" in OBS.'), 'ok', 5000);
  });
  const toggleOutput = (): void => {
    try {
      if (studio.outputWindow.isOpen) studio.outputWindow.close();
      else studio.outputWindow.open();
    } catch (err) {
      toast(friendlyError(err), 'error', 6000);
    }
  };

  // ---- recording
  studio.events.on('recording', ({ on }) => {
    $('#btn-record').classList.toggle('recording', on);
    $('#chip-rec').hidden = !on;
    toast(on ? tr('Recording started') : tr('Recording saved to your downloads'), on ? 'info' : 'ok');
  });
  const toggleRecord = (): void => {
    try {
      studio.toggleRecording();
    } catch (err) {
      toast(friendlyError(err), 'error');
    }
  };

  const snapshot = (): void => {
    studio.snapshot().then(() => toast(tr('Snapshot saved'), 'ok'), (err) => toast(friendlyError(err), 'error'));
  };

  const setClean = (on: boolean): void => {
    document.body.classList.toggle('clean', on);
    refreshPip();
    requestAnimationFrame(fit);
    if (on) toast(tr('Clean view. Press Esc to exit.'));
  };

  // ---- AI hush button
  studio.events.on('brain', ({ state }) => {
    $('#btn-ai-stop').hidden = !(state === 'thinking' || state === 'speaking');
  });
  studio.events.on('speaking', ({ text }) => {
    if (text) $('#btn-ai-stop').hidden = false;
    else if (studio.brain.state !== 'thinking') $('#btn-ai-stop').hidden = true;
  });

  // ---- voice failures (e.g. no system voices installed): tell the user once, captions continue
  let lastSpeechToast = 0;
  studio.events.on('speechError', ({ message }) => {
    if (Date.now() - lastSpeechToast < 15_000) return;
    lastSpeechToast = Date.now();
    const browser = studio.store.value.ttsEngine === 'browser';
    toast(
      browser
        ? tr('This browser has no working voice, so lines are shown as captions. Try Cloud voice in the Voice tab.')
        : tr("Voice failed ({message}). Showing captions instead.", { message }),
      'error',
      6000,
    );
  });

  // ---- live stats
  const fmt = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const vu = $('#dock-vu');
  studio.events.on('stats', (st) => {
    const fpsChip = $('#chip-fps');
    fpsChip.hidden = !studio.store.value.showStats;
    fpsChip.textContent = studio.tracker.running
      ? tr("{fps} fps · {trackFps} track", { fps: st.fps.toFixed(0), trackFps: st.trackFps.toFixed(0) })
      : `${st.fps.toFixed(0)} fps`;
    if (studio.tracker.running) setChip('#chip-track', st.face ? tr('Face locked') : tr('Looking for face…'), st.face ? 'on' : 'warn');
    vu.style.transform = `scaleX(${Math.min(1, st.micLevel * 8).toFixed(3)})`;
    if (st.recSeconds) $('#rec-time').textContent = fmt(st.recSeconds);
  });

  // ---- buttons
  $('#btn-cam').addEventListener('click', toggleCamera);
  $('#btn-mic').addEventListener('click', toggleMic);
  $('#btn-record').addEventListener('click', toggleRecord);
  $('#btn-snap').addEventListener('click', snapshot);
  $('#btn-output').addEventListener('click', toggleOutput);
  $('#btn-output-2').addEventListener('click', toggleOutput);
  $('#btn-clean').addEventListener('click', () => setClean(true));
  $('#btn-ai-stop').addEventListener('click', () => studio.hush());
  $('#btn-hero-start').addEventListener('click', () => void startCamera());
  $('#btn-hero-voice').addEventListener('click', async () => {
    if (await startMic()) {
      studio.store.set('lipSyncMode', 'voice');
      toast(tr('Voice mode: your mic drives the mouth. Start the camera any time.'), 'ok', 5000);
    }
  });

  refreshPip();
  fit();
  return { toggleCamera, toggleMic, toggleOutput, setClean };
}
