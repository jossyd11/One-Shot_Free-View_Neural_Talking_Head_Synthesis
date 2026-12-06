import type { Studio } from '../../app/Studio';
import { $, friendlyError, setStatus, toast } from '../dom';
import { tr } from '../../i18n';

export function bindOutputPanel(studio: Studio): void {
  const btn = $<HTMLButtonElement>('#btn-whip');
  studio.events.on('whip', ({ state, detail }) => {
    const labels = { idle: 'offline', connecting: 'connecting', live: 'live', error: 'error' } as const;
    setStatus('#st-whip', labels[state], state === 'live' ? 'on' : state === 'connecting' ? 'busy' : state === 'error' ? 'err' : '');
    $('#chip-live').hidden = state !== 'live';
    btn.textContent = state === 'idle' || state === 'error' ? tr('Go live') : tr('End stream');
    btn.classList.toggle('danger', state === 'live' || state === 'connecting');
    if (state === 'live') toast(tr('You are live!'), 'ok');
    if (state === 'error' && detail) toast(detail, 'error', 7000);
  });
  btn.addEventListener('click', async () => {
    if (studio.whip.state === 'live' || studio.whip.state === 'connecting') {
      await studio.whip.stop();
      return;
    }
    btn.disabled = true;
    try {
      await studio.goLive();
    } catch (err) {
      toast(friendlyError(err), 'error', 7000);
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-reset').addEventListener('click', () => {
    if (!confirm(tr('Reset all PIXELLOOM settings to defaults? Your keys in this tab are kept.'))) return;
    studio.store.reset();
    toast(tr('Settings reset'), 'ok');
  });

  window.addEventListener('beforeunload', (e) => {
    if (studio.recorder.recording || studio.whip.state === 'live') {
      e.preventDefault();
    }
  });
}
