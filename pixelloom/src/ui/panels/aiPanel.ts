import type { Studio } from '../../app/Studio';
import { DEFAULT_SYSTEM_PROMPT } from '../../app/settings';
import { $, setChip, toast } from '../dom';

export function bindAiPanel(studio: Studio): void {
  const toggle = $<HTMLInputElement>('#ai-enabled');
  const hero = toggle.closest('.ai-hero')!;
  const statusText = $('#ai-status-text');
  const proxyStatus = $('#proxy-status');
  const idleText = statusText.textContent ?? '';

  const describeProxy = (): void => {
    const p = studio.proxy;
    if (!p.available) {
      proxyStatus.textContent = 'No proxy on this host. Deploy to Netlify (or run "netlify dev") and set LLM_API_KEY, or switch to Direct.';
      proxyStatus.classList.add('warn');
    } else if (!p.llm) {
      proxyStatus.textContent = 'Proxy found, but LLM_API_KEY is not set in the Netlify environment.';
      proxyStatus.classList.add('warn');
    } else {
      proxyStatus.textContent = `Server ready${p.model ? ` · default model ${p.model}` : ''}${p.tts ? ' · cloud voice on' : ''}${p.tokenRequired ? ' · access token required' : ''}.`;
      proxyStatus.classList.remove('warn');
    }
  };
  void studio.checkProxy().then(describeProxy);

  toggle.addEventListener('change', () => {
    const s = studio.store.value;
    if (toggle.checked && s.aiMode === 'proxy' && !studio.proxy.llm) {
      toast('The AI proxy isn\u2019t configured. See the Connection section below.', 'error', 6000);
    }
    void studio.audio.resume();
    studio.brain.setEnabled(toggle.checked);
  });

  studio.events.on('brain', ({ state, detail }) => {
    hero.classList.toggle('on', state !== 'off');
    const labels = { off: 'AI off', listening: 'AI listening', thinking: 'AI thinking…', speaking: 'AI speaking', error: 'AI error' } as const;
    const tones = { off: '', listening: 'on', thinking: 'busy', speaking: 'busy', error: 'err' } as const;
    setChip('#chip-ai', labels[state], tones[state]);
    if (state === 'off') statusText.textContent = idleText;
    else if (state === 'listening') {
      const t = studio.store.value.triggerMode;
      const how = t === 'all' ? 'every message' : t === 'command' ? `messages starting with ${studio.store.value.commandPrefix}` : `@${studio.store.value.personaName}`;
      statusText.textContent = `Listening to ${how}.`;
    } else if (state === 'error') {
      statusText.textContent = detail ?? 'Something went wrong.';
      if (detail) toast(detail, 'error', 7000);
    } else statusText.textContent = state === 'thinking' ? 'Thinking…' : 'Speaking…';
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
    toast('Personality reset', 'ok');
  });
  $('#btn-clear-memory').addEventListener('click', () => {
    studio.brain.clearMemory();
    toast('Conversation memory cleared', 'ok');
  });
}
