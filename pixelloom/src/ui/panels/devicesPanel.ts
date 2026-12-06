import type { Studio } from '../../app/Studio';
import { BrowserSpeech } from '../../audio/speech';
import { Meters } from '../Controls';
import { $, fillSelect, toast } from '../dom';
import { tr } from '../../i18n';

/** Tracking + Voice tabs: device pickers, meters, voices, and the "say" box. */
export function bindDevicePanels(studio: Studio): void {
  const meters = new Meters($('#meters'));
  const camSelect = $<HTMLSelectElement>('#camera-select');
  const micSelect = $<HTMLSelectElement>('#mic-select');
  const voiceSelect = $<HTMLSelectElement>('#voice-select');

  const refreshDevices = async (): Promise<void> => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const label = (d: MediaDeviceInfo, i: number, kind: string): string => d.label || `${kind} ${i + 1}`;
    fillSelect(
      camSelect,
      devices.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d, i) => ({ value: d.deviceId, label: label(d, i, tr('Camera')) })),
      studio.store.value.cameraId,
    );
    fillSelect(
      micSelect,
      devices.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ value: d.deviceId, label: label(d, i, tr('Microphone')) })),
      studio.store.value.micId,
    );
  };
  // Labels are only exposed after permission is granted, so refresh when devices start.
  studio.events.on('camera', () => void refreshDevices());
  studio.events.on('mic', () => void refreshDevices());
  navigator.mediaDevices?.addEventListener?.('devicechange', () => void refreshDevices());
  void refreshDevices();

  const refreshVoices = (): void => {
    const voices = BrowserSpeech.voices()
      .slice()
      .sort((a, b) => Number(b.lang.startsWith(navigator.language.slice(0, 2))) - Number(a.lang.startsWith(navigator.language.slice(0, 2))) || a.name.localeCompare(b.name));
    fillSelect(voiceSelect, voices.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})` })), studio.store.value.ttsVoice);
  };
  if (BrowserSpeech.supported) {
    refreshVoices();
    speechSynthesis.addEventListener('voiceschanged', refreshVoices);
  }

  // Live level meter with gate marker.
  const level = $('#mic-level');
  const gate = $('#mic-gate-mark');
  const placeGate = (): void => {
    gate.style.left = `${Math.min(100, studio.store.value.micGate * 8 * 100)}%`;
  };
  studio.store.subscribe((_s, k) => k === 'micGate' && placeGate());
  placeGate();
  let trackingTabOpen = true;
  studio.events.on('stats', (st) => {
    level.style.transform = `scaleX(${Math.min(1, st.micLevel * 8).toFixed(3)})`;
    if (trackingTabOpen && studio.tracker.running) meters.update(st.blendshapes);
  });
  document.addEventListener('pixelloom:tab', (e) => (trackingTabOpen = (e as CustomEvent<string>).detail === 'tracking'));

  // Say box: Enter speaks, Shift+Enter adds a newline.
  const form = $<HTMLFormElement>('#say-form');
  const text = $<HTMLTextAreaElement>('#say-text');
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const line = text.value.trim();
    if (!line) return;
    if (studio.store.value.ttsEngine === 'cloud' && studio.store.value.aiMode === 'proxy' && !studio.proxy.tts) {
      toast(tr('Cloud voice isn’t configured on the server. Showing captions with the browser voice instead.'), 'error', 5000);
      studio.store.set('ttsEngine', 'browser');
    }
    studio.say(line);
    text.value = '';
  });
}
