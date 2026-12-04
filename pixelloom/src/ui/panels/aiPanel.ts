import type { Studio } from '../../app/Studio';
import { DEFAULT_SYSTEM_PROMPT } from '../../app/settings';
import { $, setChip, toast } from '../dom';
import { tr } from '../../i18n';

export function bindAiPanel(studio: Studio): void {
  const toggle = $<HTMLInputElement>('#ai-enabled');
  const hero = toggle.closest('.ai-hero')!;
  const statusText = $('#ai-status-text');
  const proxyStatus = $('#proxy-status');
  const idleText = statusText.textContent ?? '';

  const describeProxy = (): void => {
    const p = studio.proxy;
    if (!p.available) {
      proxyStatus.textContent = tr('No proxy on this host. Deploy to Netlify (or run "netlify dev") and set LLM_API_KEY, or switch to Direct.');
      proxyStatus.classList.add('warn');
    } else if (!p.llm) {
      proxyStatus.textContent = tr('Proxy found, but LLM_API_KEY is not set in the Netlify environment.');
      proxyStatus.classList.add('warn');
    } else {
      proxyStatus.textContent = [tr('Server ready'), p.model ? tr('default model {model}', { model: p.model }) : '', p.tts ? tr('cloud voice on') : '', p.tokenRequired ? tr('access token required') : ''].filter(Boolean).join(' · ') + '.';
      proxyStatus.classList.remove('warn');
    }
  };
  void studio.checkProxy().then(describeProxy);

  toggle.addEventListener('change', () => {
    const s = studio.store.value;
    if (toggle.checked && s.aiMode === 'proxy' && !studio.proxy.llm) {
      toast(tr('The AI proxy isn’t configured. See the Connection section below.'), 'error', 6000);
    }
    void studio.audio.resume();
    studio.brain.setEnabled(toggle.checked);
  });

  studio.events.on('brain', ({ state, detail }) => {
    hero.classList.toggle('on', state !== 'off');
    const labels = { off: tr('AI off'), listening: tr('AI listening'), thinking: tr('AI thinking…'), speaking: tr('AI speaking'), error: tr('AI error') } as const;
    const tones = { off: '', listening: 'on', thinking: 'busy', speaking: 'busy', error: 'err' } as const;
    setChip('#chip-ai', labels[state], tones[state]);
    if (state === 'off') statusText.textContent = idleText;
    else if (state === 'listening') {
      const t = studio.store.value.triggerMode;
      const how = t === 'all' ? tr('every message') : t === 'command' ? tr("messages starting with {commandPrefix}", { commandPrefix: studio.store.value.commandPrefix }) : `@${studio.store.value.personaName}`;
      statusText.textContent = tr("Listening to {how}.", { how });
    } else if (state === 'error') {
      statusText.textContent = detail ?? tr('Something went wrong.');
      if (detail) toast(detail, 'error', 7000);
    } else statusText.textContent = state === 'thinking' ? tr('Thinking…') : tr('Speaking…');
  });

  const form = $<HTMLFormElement>('#ask-form');
  const text = $<HTMLTextAreaElement>('#ask-text');
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = text.value.trim();
    if (!q) return;
    if (!studio.brain.isEnabled) {
      toggle.checked = true;
      studio.brain.setEnabled(true);
    }
    studio.ask(q);
    text.value = '';
  });

  $('#btn-reset-prompt').addEventListener('click', () => {
    studio.store.set('systemPrompt', DEFAULT_SYSTEM_PROMPT);
    toast(tr('Personality reset'), 'ok');
  });
  $('#btn-clear-memory').addEventListener('click', () => {
    studio.brain.clearMemory();
    toast(tr('Conversation memory cleared'), 'ok');
  });
}
