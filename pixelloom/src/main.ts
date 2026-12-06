// First import: picks the language and translates the page before any other module runs.
import { bindLanguagePicker } from './i18n';
import './styles.css';
import './premium.css';
import { Studio } from './app/Studio';
import { bindSettings, bindTabs } from './ui/Controls';
import { $ } from './ui/dom';
import { bindStage } from './ui/panels/stagePanel';
import { bindAvatarPanel } from './ui/panels/avatarPanel';
import { bindDevicePanels } from './ui/panels/devicesPanel';
import { bindChatPanel } from './ui/panels/chatPanel';
import { bindAiPanel } from './ui/panels/aiPanel';
import { bindOutputPanel } from './ui/panels/outputPanel';
import { bindTheme } from './ui/theme';
import { bindMusicPanel } from './ui/panels/musicPanel';
import { bindVibesPanel } from './ui/panels/vibesPanel';
import { bindBodyPanel } from './ui/panels/bodyPanel';
import { guardGpu, reportUnexpectedErrors } from './ui/resilience';
import { setupPwa } from './ui/pwa';
import { setupFx } from './ui/fx';
import { toast } from './ui/dom';

reportUnexpectedErrors(toast);
setupFx();
bindLanguagePicker(document.getElementById('lang-select') as HTMLSelectElement | null);
setupPwa(document.getElementById('btn-install') as HTMLButtonElement | null);
const studio = new Studio($<HTMLVideoElement>('#cam'));
guardGpu(studio.stage.canvas);

bindSettings(studio.store, studio.secrets);
const theme = bindTheme(studio.store, document.getElementById('btn-theme'));
const stage = bindStage(studio);
bindAvatarPanel(studio);
bindDevicePanels(studio);
const chat = bindChatPanel(studio);
bindAiPanel(studio);
bindOutputPanel(studio);

const TABS = ['avatar', 'tracking', 'voice', 'chat', 'ai', 'music', 'output'];
const selectTab = bindTabs((tab) => {
  chat.isOpen(tab === 'chat');
  document.dispatchEvent(new CustomEvent('pixelloom:tab', { detail: tab }));
});
selectTab('avatar');
const musicUi = bindMusicPanel(studio, selectTab);
bindVibesPanel(studio);
bindBodyPanel(studio);
$('#btn-help').addEventListener('click', () => selectTab('output'));

// Keyboard shortcuts (ignored while typing).
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.matches('input, select, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '7') return selectTab(TABS[Number(k) - 1]!);
  switch (k) {
    case ' ':
      e.preventDefault();
      stage.toggleCamera();
      break;
    case 'm': stage.toggleMic(); break;
    case 'r': $('#btn-record').click(); break;
    case 's': $('#btn-snap').click(); break;
    case 'o': stage.toggleOutput(); break;
    case 'c': stage.setClean(!document.body.classList.contains('clean')); break;
    case 'x': studio.hush(); break;
    case 't': theme.toggle(); break;
    case 'd': musicUi.toggleDance(); break;
    case 'p': void studio.music.toggle(); break;
    case 'escape': stage.setClean(false); break;
    case '?': selectTab('output'); break;
  }
});

studio.start();

// Handy for debugging in the console; not part of any public API.
(window as unknown as { pixelloom: Studio }).pixelloom = studio;
