import type { Studio } from '../../app/Studio';
import { localMessage } from '../../chat/ChatHub';
import type { ChatMessage } from '../../chat/types';
import { $, setStatus, toast } from '../dom';
import { tr } from '../../i18n';

const MAX_FEED = 80;

export function bindChatPanel(studio: Studio): { isOpen: (open: boolean) => void } {
  const feed = $('#feed');
  const badge = $('#chat-badge');
  let open = false;

  const render = (msg: ChatMessage, queued: boolean): void => {
    feed.querySelector('.empty')?.remove();
    const row = document.createElement('div');
    row.className = `msg${queued ? ' queued' : ''}`;
    row.dataset.p = msg.platform;
    const name = document.createElement('b');
    name.textContent = msg.user; // textContent everywhere: chat is untrusted input
    if (msg.color) name.style.color = msg.color;
    const body = document.createElement('span');
    body.textContent = msg.text;
    row.append(name, body);
    if (!msg.isHost) {
      const answer = document.createElement('button');
      answer.className = 'answer';
      answer.type = 'button';
      answer.textContent = tr('Answer');
      answer.title = tr('Have the AI co-host answer this on stream');
      answer.addEventListener('click', () => {
        if (!studio.brain.isEnabled) return toast(tr('Turn on the AI co-host in the AI tab first.'), 'error');
        studio.brain.answer(msg);
        row.classList.add('queued');
      });
      row.appendChild(answer);
    }
    const stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 40;
    feed.appendChild(row);
    while (feed.children.length > MAX_FEED) feed.firstElementChild?.remove();
    if (stick) feed.scrollTop = feed.scrollHeight;
    if (!open) badge.hidden = false;
  };
  studio.events.on('chat', ({ msg, queued }) => render(msg, queued));

  studio.events.on('chatState', ({ platform, state, detail }) => {
    if (platform === 'local') return;
    const id = platform === 'twitch' ? '#st-twitch' : '#st-youtube';
    const btn = $(platform === 'twitch' ? '#btn-twitch' : '#btn-youtube');
    const label = { idle: 'offline', connecting: 'connecting', connected: 'live', error: 'error' }[state];
    setStatus(id, label, state === 'connected' ? 'on' : state === 'connecting' ? 'busy' : state === 'error' ? 'err' : '');
    btn.textContent = state === 'idle' || state === 'error' ? tr('Connect') : tr('Disconnect');
    if (state === 'error' && detail) toast(detail, 'error', 6000);
    if (state === 'connected') toast(tr("{v} chat connected", { v: platform === 'twitch' ? 'Twitch' : 'YouTube' }), 'ok');
  });

  const toggle = (platform: 'twitch' | 'youtube', connect: () => void): void => {
    const btn = $(platform === 'twitch' ? '#btn-twitch' : '#btn-youtube');
    if (btn.textContent === 'Disconnect') studio.chat.detach(platform);
    else connect();
  };
  $('#twitch-form').addEventListener('submit', (e) => {
    e.preventDefault();
    toggle('twitch', () => studio.connectTwitch());
  });
  $('#youtube-form').addEventListener('submit', (e) => {
    e.preventDefault();
    toggle('youtube', () => studio.connectYouTube());
  });

  const testInput = $<HTMLInputElement>('#test-chat');
  $('#test-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = testInput.value.trim();
    if (!text) return;
    // Simulates a normal viewer so trigger rules (mention/command) apply.
    studio.chat.push(localMessage(text, 'TestViewer', false));
    testInput.value = '';
  });

  return {
    isOpen: (o) => {
      open = o;
      if (o) badge.hidden = true;
    },
  };
}
