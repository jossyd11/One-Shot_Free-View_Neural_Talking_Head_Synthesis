// First import: picks the language and translates the page before any other module runs.
import { bindLanguagePicker } from '../i18n';
import '../styles.css';
import './pixpako.css';
import '../premium.css';
import { SecretStore, SettingsStore } from '../app/settings';
import { ChatHub, localMessage } from '../chat/ChatHub';
import { TwitchChat } from '../chat/TwitchChat';
import { normalizeTwitchChannel } from '../chat/irc';
import { $, toast } from '../ui/dom';
import { guardGpu, reportUnexpectedErrors } from '../ui/resilience';
import { setupPwa } from '../ui/pwa';
import { setupFx } from '../ui/fx';
import { bindTheme, resolveTheme } from '../ui/theme';
import { GiftEngine, type GiftResult } from '../gifts/GiftEngine';
import { SoundFx } from './audio/sfx';
import { COMMAND_HELP } from './core/commands';
import { mergeControls, noControls } from './core/controls';
import { Game, HERO_ID, STEP, type DeathCause, type GameEvent } from './core/Game';
import { LEVELS, levelById, levelIndex } from './core/levels';
import { GamepadInput, type PadAction } from './input/gamepad';
import { GestureRecognizer, bindTouch, type GestureName } from './input/gestures';
import { KeyboardInput } from './input/keyboard';
import { MotionControl, type CameraState } from './input/MotionControl';
import type { MotionStatus } from './input/motion';
import { adviceFor } from './input/setupCheck';
import { formatTime, isBetterRun, PrefStore } from './prefs';
import { GameView } from './render/GameView';
import { postFor } from './render/post';
import { AdaptiveQuality, initialTier, readDeviceHints, TIERS, useLiteCharacter, type Tier } from './render/quality';
import { bindGifts } from './ui/gifts';
import { ADVENTURE, ArcadeMode } from './ui/arcadeMode';
import { tr } from '../i18n';

type Mode = 'keys' | 'touch' | 'camera' | 'pad';
type Phase = 'loading' | 'menu' | 'playing' | 'paused' | 'done';

const params = new URLSearchParams(location.search);
const studio = new SettingsStore();
const prefs = new PrefStore();
const sfx = new SoundFx();
sfx.enabled = prefs.value.sound;

const stage = $<HTMLElement>('#pp-stage');
reportUnexpectedErrors(toast);
setupFx();
bindLanguagePicker(document.getElementById('lang-select') as HTMLSelectElement | null);
setupPwa(document.getElementById('btn-install') as HTMLButtonElement | null);
const view = new GameView($<HTMLCanvasElement>('#pp-canvas'), $('#pp-labels'));
// A graphics reset mid-game pauses the game, so nobody dies while the screen is black.
guardGpu(view.renderer.domElement, { onLost: () => phase === 'playing' && setPhase('paused') });
const keyboard = new KeyboardInput();
const gamepad = new GamepadInput();
const gestures = new GestureRecognizer(() => stage.clientWidth);
bindTouch(stage, gestures);
const isCoarse = matchMedia('(pointer: coarse)').matches;

// ---- Arcade ---------------------------------------------------------------------------------

if (params.get('game')) prefs.set('game', params.get('game')!.toLowerCase());
const arcade = new ArcadeMode(
  {
    renderer: view.renderer,
    sfx: (n) => sfx.play(n),
    rumble: (st, ms) => rumble(st, ms),
    feed: (t, k) => pushFeed(t, k),
    onOver: arcadeOver,
    escapeHtml: (s) => escapeHtml(s),
  },
  prefs.value.game,
);
function renderPicker(): void {
  arcade.renderPicker((id) => {
    prefs.set('game', id);
    renderLevels();
  });
}


let phase: Phase = 'loading';
let mode: Mode = isCoarse ? 'touch' : 'keys';
let game = newGame(levelById(prefs.value.level).id);
let doneTimer = 0;

function newGame(id: string): Game {
  const g = new Game(levelById(id), { maxPlayers: prefs.value.maxPlayers, rejoinCooldown: prefs.value.rejoinCooldown });
  g.heroActive = prefs.value.heroActive;
  return g;
}

// ---- Theme ---------------------------------------------------------------------------------

const theme = bindTheme(studio, $('#btn-theme'));
const currentTheme = (): 'light' | 'dark' => resolveTheme(studio.value.theme, matchMedia('(prefers-color-scheme: dark)').matches);
view.setTheme(currentTheme());
arcade.view.setTheme(currentTheme());
new MutationObserver(() => {
  view.setTheme(currentTheme());
  arcade.view.setTheme(currentTheme());
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---- Camera body control -------------------------------------------------------------------

const camBox = $<HTMLElement>('#pp-cam');
const motion = new MotionControl($<HTMLVideoElement>('#pp-video'), $<HTMLCanvasElement>('#pp-skel'), onCamState);
motion.classifier.setProfile(prefs.value.profile);
motion.classifier.mirror = prefs.value.mirror;
motion.classifier.sensitivity = prefs.value.sensitivity;
camBox.classList.toggle('mirror', prefs.value.mirror);

const CAM_STATUS: Record<MotionStatus, string> = {
  'no-person': tr('Step into view'),
  'step-back': tr('Step back so your hips are in view'),
  calibrating: tr('Stand still… calibrating'),
  ready: tr('Ready'),
};

function onCamState(s: CameraState, detail?: string): void {
  const on = s === 'on';
  const chip = $('#chip-cam');
  chip.className = `chip ${on ? 'on' : s === 'error' ? 'err' : s === 'off' ? '' : 'busy'}`;
  chip.lastChild!.textContent = on ? tr('Camera on') : s === 'error' ? tr('Camera error') : s === 'off' ? tr('Camera off') : tr('Camera…');
  const st = $('#st-cam');
  st.className = `status ${on ? 'on' : s === 'error' ? 'err' : s === 'off' ? '' : 'busy'}`;
  st.textContent = on ? 'on' : s === 'loading' ? 'loading' : s === 'starting' ? 'starting' : s === 'error' ? 'error' : 'off';
  camBox.hidden = s === 'off' || s === 'error';
  $<HTMLInputElement>('#cam-on').checked = s !== 'off' && s !== 'error';
  if (s === 'loading') $('#cam-status').textContent = tr('Loading pose tracking…');
  if (s === 'error' && detail) toast(detail, 'error', 6000);
  updateInputChip();
}

$<HTMLInputElement>('#cam-on').addEventListener('change', (e) => {
  if ((e.target as HTMLInputElement).checked) void motion.start();
  else motion.stop();
});
const profileNote = (): string =>
  prefs.value.profile === 'stand'
    ? tr('Stand back so your whole body shows. Step left/right to walk (further = run), jump to jump, squat then jump for a power jump, raise a knee or punch sideways to kick, hands up in front of your face to block, both hands over your head to dance.')
    : tr('Sit facing the camera. Lean to walk (further = run), raise one hand to jump, duck then raise a hand for a power jump, punch sideways to kick, hands in front of your face to block, both hands up to dance.');
function syncProfile(): void {
  document.querySelectorAll<HTMLButtonElement>('#seg-profile button').forEach((b) => b.classList.toggle('active', b.dataset.value === prefs.value.profile));
  $('#profile-note').textContent = profileNote();
}
document.querySelectorAll<HTMLButtonElement>('#seg-profile button').forEach((b) =>
  b.addEventListener('click', () => {
    const p = b.dataset.value === 'seat' ? 'seat' : 'stand';
    prefs.set('profile', p);
    motion.setProfile(p);
    syncProfile();
    renderHowTo();
  }),
);
const mirrorBox = $<HTMLInputElement>('#cam-mirror');
mirrorBox.checked = prefs.value.mirror;
mirrorBox.addEventListener('change', () => {
  prefs.set('mirror', mirrorBox.checked);
  motion.classifier.mirror = mirrorBox.checked;
  camBox.classList.toggle('mirror', mirrorBox.checked);
});
const sens = $<HTMLInputElement>('#cam-sens');
sens.value = String(prefs.value.sensitivity);
$('#out-sens').textContent = prefs.value.sensitivity.toFixed(2);
sens.addEventListener('input', () => {
  const v = Number(sens.value);
  prefs.set('sensitivity', v);
  motion.classifier.sensitivity = v;
  $('#out-sens').textContent = v.toFixed(2);
});
$('#btn-recal').addEventListener('click', () => {
  motion.classifier.recalibrate();
  toast(tr('Stand still in your spot for a second.'), 'info');
});
syncProfile();

// ---- Chat ----------------------------------------------------------------------------------

const hub = new ChatHub();
const giftEngine = new GiftEngine();
const secrets = new SecretStore();
let twitch: TwitchChat | null = null;
const channelInput = $<HTMLInputElement>('#twitch-channel');
channelInput.value = params.get('channel') ?? studio.value.twitchChannel;

function setChatState(state: string, detail?: string): void {
  const on = state === 'connected';
  $('#chip-chat').className = `chip ${on ? 'on' : state === 'error' ? 'err' : state === 'connecting' ? 'busy' : ''}`;
  $('#chip-chat').lastChild!.textContent = on ? (detail ? tr('Chat {channel}', { channel: detail }) : tr('Chat')) : state === 'connecting' ? tr('Chat…') : state === 'error' ? tr('Chat error') : tr('Chat off');
  const st = $('#st-chat');
  st.className = `status ${on ? 'on' : state === 'error' ? 'err' : state === 'connecting' ? 'busy' : ''}`;
  st.textContent = on ? 'live' : state === 'connecting' ? '…' : state === 'error' ? 'error' : 'off';
  $('#btn-twitch').textContent = on || state === 'connecting' ? tr('Disconnect') : tr('Connect');
  if (state === 'error' && detail) toast(detail, 'error');
}
hub.onState((p, s, d) => p === 'twitch' && setChatState(s, d));

function connectTwitch(): void {
  const ch = normalizeTwitchChannel(channelInput.value);
  if (!ch) return toast(tr('Enter your Twitch channel name.'), 'error');
  studio.set('twitchChannel', ch);
  // The same connection carries bits and subs to the Gift Engine.
  twitch = new TwitchChat(ch, hub.eventsFor('twitch'), () => giftEngine.values);
  hub.attach(twitch);
}
$('#btn-twitch').addEventListener('click', () => {
  if (twitch && twitch.state !== 'idle' && twitch.state !== 'error') {
    hub.detach('twitch');
    twitch = null;
    setChatState('idle');
  } else connectTwitch();
});
channelInput.addEventListener('keydown', (e) => e.key === 'Enter' && connectTwitch());

hub.onMessage((m) => {
  if (!prefs.value.chatPlay) return;
  // The active game gets the commands: an arcade game, or the platformer's chat racers.
  if (arcade.active) arcade.chat(m.user, m.text, m.isHost);
  else game.command(m.user, m.text, m.isHost);
});

const chatPlay = $<HTMLInputElement>('#chat-play');
chatPlay.checked = prefs.value.chatPlay;
chatPlay.addEventListener('change', () => {
  prefs.set('chatPlay', chatPlay.checked);
  if (!chatPlay.checked) for (const name of [...game.racers.keys()]) game.removeRacer(name, 'exit');
});
const bindRange = (id: string, out: string, key: 'maxPlayers' | 'rejoinCooldown', fmt: (v: number) => string): void => {
  const input = $<HTMLInputElement>(id);
  input.value = String(prefs.value[key]);
  $(out).textContent = fmt(prefs.value[key]);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    prefs.set(key, v);
    game.options[key] = v;
    $(out).textContent = fmt(v);
  });
};
bindRange('#max-players', '#out-max', 'maxPlayers', String);
bindRange('#rejoin', '#out-rejoin', 'rejoinCooldown', (v) => `${v} s`);
const heroActive = $<HTMLInputElement>('#hero-active');
heroActive.checked = prefs.value.heroActive;
heroActive.addEventListener('change', () => {
  prefs.set('heroActive', heroActive.checked);
  game.heroActive = heroActive.checked;
  if (heroActive.checked) game.restartHero();
});

function sendTest(): void {
  const user = ($<HTMLInputElement>('#test-user').value.trim() || 'viewer1').toLowerCase().replace(/\s+/g, '_');
  const msg = $<HTMLInputElement>('#test-msg');
  const text = msg.value.trim() || 'join';
  if (!prefs.value.chatPlay) toast(tr('Turn on "Viewers can play" first.'), 'error');
  hub.push(localMessage(text, user, false));
  msg.value = '';
  msg.focus();
}
$('#btn-test').addEventListener('click', sendTest);
$<HTMLInputElement>('#test-msg').addEventListener('keydown', (e) => e.key === 'Enter' && sendTest());
$('#cmd-list').innerHTML = COMMAND_HELP.map((l) => `<span class="mono">${l}</span>`).join('');

// ---- Touch guide, gesture feedback ---------------------------------------------------------

const hapticsBox = $<HTMLInputElement>('#haptics-on');
hapticsBox.checked = prefs.value.haptics;
hapticsBox.addEventListener('change', () => prefs.set('haptics', hapticsBox.checked));
// Only shown where the browser can vibrate (Android); iPhones and desktops have no API for it.
$('#haptics-row').hidden = typeof navigator.vibrate !== 'function' || !isCoarse;
const guideBox = $<HTMLInputElement>('#touch-guide-on');
guideBox.checked = prefs.value.touchGuide;
guideBox.addEventListener('change', () => {
  prefs.set('touchGuide', guideBox.checked);
  syncGuide();
});
let gesturesSeen = 0;
const portraitPhone = matchMedia('(orientation: portrait) and (pointer: coarse)');
portraitPhone.addEventListener?.('change', () => syncGuide());
function syncGuide(): void {
  // Upright phones have a dedicated thumb pad under the game, so its labels stay; elsewhere the
  // guide fades out after a few gestures.
  const fresh = gesturesSeen < 4 || portraitPhone.matches;
  $('#touch-guide').hidden = !(mode === 'touch' && prefs.value.touchGuide && phase === 'playing' && fresh);
}

const GESTURE_TEXT: Record<GestureName, string> = {
  'tap-kick': tr('Tap · Kick'),
  'two-finger-dance': tr('Two-finger tap · Dance'),
  'swipe-jump': tr('Swipe ↑ · Jump'),
  'swipe-jump-left': tr('Swipe ↖ · Jump left'),
  'swipe-jump-right': tr('Swipe ↗ · Jump right'),
  'swipe-run-left': tr('Swipe ← · Run'),
  'swipe-run-right': tr('Swipe → · Run'),
  'swipe-block': tr('Swipe ↓ · Block'),
  'hold-walk-left': tr('Hold · Walk left'),
  'hold-walk-right': tr('Hold · Walk right'),
  'hold-charge': tr('Hold · Charging power…'),
  'release-power-jump': tr('Release · Power jump'),
};
let lastGestureT = 0;
const flash = $('#gesture-flash');
function showGesture(): void {
  const g = gestures.last;
  if (!g || g.t === lastGestureT) return;
  lastGestureT = g.t;
  gesturesSeen++;
  if (mode !== 'touch') setMode('touch');
  flash.textContent = GESTURE_TEXT[g.name];
  flash.classList.remove('show');
  void flash.offsetWidth;
  flash.classList.add('show');
  syncGuide();
}

// ---- Input mode, how-to ---------------------------------------------------------------------

const HOWTO: Record<Mode, () => string[][]> = {
  keys: () => [
    ['← → / A D', tr('walk · hold Shift to run')],
    [tr('Space / W / ↑'), tr('jump · hold for higher')],
    [tr('S / ↓ then jump'), tr('power jump')],
    ['J / F', tr('kick · or land on monsters')],
    ['K / G', 'block'],
    ['E', 'dance'],
  ],
  touch: () => [
    [tr('Hold left / right'), tr('walk · drag further to run')],
    [tr('Swipe ↑ (↖ ↗)'), tr('jump (that way)')],
    [tr('Hold middle, release'), tr('power jump')],
    [tr('Tap'), tr('kick · or land on monsters')],
    [tr('Swipe ↓ and hold'), 'block'],
    [tr('Two-finger tap'), 'dance'],
  ],
  pad: () => [
    [tr('Left stick / D-pad'), tr('walk · full tilt or X / RT to run')],
    ['A (✕)', tr('jump · hold for higher')],
    [tr('Down, then A'), tr('power jump')],
    ['B (○)', tr('kick · or land on monsters')],
    [tr('RB / LB'), 'block'],
    ['Y (△)', tr('dance · Start pauses')],
  ],
  camera: () =>
    prefs.value.profile === 'stand'
      ? [
          [tr('Step left / right'), tr('walk · further to run')],
          [tr('Jump!'), 'jump'],
          [tr('Squat, then jump'), tr('power jump')],
          [tr('Knee up / punch'), 'kick'],
          [tr('Hands before face'), 'block'],
          [tr('Both hands up'), 'dance'],
        ]
      : [
          [tr('Lean left / right'), tr('walk · further to run')],
          [tr('Raise one hand'), 'jump'],
          [tr('Duck, then raise'), tr('power jump')],
          [tr('Punch sideways'), 'kick'],
          [tr('Hands before face'), 'block'],
          [tr('Both hands up'), 'dance'],
        ],
};
function renderHowTo(): void {
  $('#howto').innerHTML = HOWTO[mode]()
    .map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`)
    .join('');
}
function setMode(m: Mode): void {
  mode = m;
  document.querySelectorAll<HTMLButtonElement>('.pp-mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  renderHowTo();
  updateInputChip();
  syncGuide();
}
function updateInputChip(): void {
  const base = mode === 'touch' ? tr('Touch') : mode === 'pad' ? tr('Controller') : tr('Keyboard');
  $('#chip-input-text').textContent = motion.running ? (mode === 'camera' ? tr('Body') : tr("Body + {base}", { base })) : mode === 'camera' ? tr('Keyboard') : base;
}
document.querySelectorAll<HTMLButtonElement>('.pp-mode').forEach((b) =>
  b.addEventListener('click', () => {
    const m = b.dataset.mode as Mode;
    setMode(m);
    if (m === 'camera' && !motion.running) void motion.start();
  }),
);
setMode(mode);

// ---- Levels ---------------------------------------------------------------------------------

function renderLevels(): void {
  const grid = $('#level-grid');
  grid.innerHTML = '';
  LEVELS.forEach((l, i) => {
    const locked = i > prefs.value.unlocked;
    const best = prefs.value.best[l.id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pp-lvl${l.id === game.level.id ? ' active' : ''}${locked ? ' locked' : ''}`;
    b.disabled = locked;
    b.setAttribute('role', 'listitem');
    b.innerHTML = `<i>${i + 1}</i><b>${l.name}</b><span>${locked ? tr('Finish the level before') : best ? tr('Best {time}', { time: formatTime(best.time) }) + (best.time <= l.par ? ' ★' : '') : l.tagline}</span>`;
    b.addEventListener('click', () => {
      loadLevel(l.id);
      renderLevels();
    });
    grid.append(b);
  });
}

function loadLevel(id: string): void {
  const hadRacers = game.racers.size > 0;
  game = newGame(id);
  prefs.set('level', game.level.id);
  view.setGame(game);
  $('#hud-level').textContent = game.level.name;
  feed.length = 0;
  renderFeed();
  if (hadRacers) toast(tr('New level! Chat: type join to play again.'), 'info');
}

// ---- Phases and overlays ------------------------------------------------------------------

function show(id: string | null): void {
  for (const ov of ['#ov-start', '#ov-pause', '#ov-done']) $(ov).hidden = ov !== id;
}
function setPhase(p: Phase): void {
  // The press that started or resumed the game (A, Enter, a tap) must not also jump or kick.
  if (p === 'playing' && phase !== 'playing') gateArmed = true;
  phase = p;
  show(p === 'menu' ? '#ov-start' : p === 'paused' ? '#ov-pause' : p === 'done' ? '#ov-done' : null);
  stage.classList.toggle('playing', p === 'playing');
  syncGuide();
}
function play(): void {
  sfx.unlock();
  if (phase === 'menu' || phase === 'done') {
    if (arcade.selected !== ADVENTURE) {
      // Starting from the menu always begins a fresh round of the chosen game.
      if (phase === 'menu' || !arcade.active) arcade.start();
      else arcade.restart();
    } else {
      arcade.stop();
      if (phase === 'done' || game.hero.won) game.restartHero();
    }
  }
  setPhase('playing');
  stage.focus({ preventScroll: true });
}
/** Play again: the same game from the top. */
function replay(): void {
  if (arcade.active) arcade.restart();
  else game.restartHero();
  setPhase('playing');
}
$('#btn-play').addEventListener('click', play);
$('#btn-resume').addEventListener('click', () => setPhase('playing'));
$('#btn-pause').addEventListener('click', () => phase === 'playing' && setPhase('paused'));
$('#btn-restart').addEventListener('click', replay);
const toMenu = (): void => {
  renderLevels();
  renderPicker();
  setPhase('menu');
};
$('#btn-levels').addEventListener('click', toMenu);
$('#btn-done-levels').addEventListener('click', toMenu);
$('#btn-replay').addEventListener('click', replay);
$('#btn-next').addEventListener('click', () => {
  if (arcade.active) return replay();
  const i = levelIndex(game.level.id);
  loadLevel(LEVELS[(i + 1) % LEVELS.length]!.id);
  setPhase('playing');
});

function finish(time: number, deaths: number, jumps: number): void {
  const l = game.level;
  const i = levelIndex(l.id);
  const run = { time, deaths, jumps };
  const prev = prefs.value.best[l.id];
  const record = isBetterRun(run, prev);
  if (record) prefs.value.best[l.id] = run;
  if (i + 1 < LEVELS.length && prefs.value.unlocked < i + 1) prefs.value.unlocked = i + 1;
  prefs.save();
  doneLayout(false);
  $('#done-title').textContent = l.name;
  $('#done-time').textContent = formatTime(time);
  $('#done-deaths').textContent = String(deaths);
  $('#done-jumps').textContent = String(jumps);
  const star = time <= l.par ? tr(" ★ Under {v}!", { v: formatTime(l.par) }) : tr(" Beat {v} for a ★", { v: formatTime(l.par) });
  $('#done-best').textContent = record ? (prev ? tr("New best! (was {v})", { v: formatTime(prev.time) }) : tr('First clear!')) + star : tr("Best: {v}.{star}", { v: formatTime(prev!.time), star });
  $('#btn-next').textContent = i + 1 < LEVELS.length ? tr('Next level') : tr('Back to level 1');
  renderLevels();
  setPhase('done');
}

/** The results card shows level stats for Adventure, result lines for arcade games. */
function doneLayout(arcadeRound: boolean): void {
  $('#done-results').hidden = arcadeRound;
  $('#done-best').hidden = arcadeRound;
  $('#done-lines').hidden = !arcadeRound;
  $('#btn-replay').hidden = arcadeRound;
  $('#btn-done-levels').textContent = arcadeRound ? tr('All games') : tr('Levels');
}

function arcadeOver(title: string, lines: string[], win: boolean): void {
  doneLayout(true);
  $('.pp-small .pp-kicker', $('#ov-done')).textContent = win ? tr('Round won') : tr('Round over');
  $('#done-title').textContent = title;
  const ul = $('#done-lines');
  ul.replaceChildren(
    ...lines.map((l) => {
      const li = document.createElement('li');
      li.textContent = l;
      return li;
    }),
  );
  $('#btn-next').textContent = tr('Play again');
  // Let the final hit / fireworks land before the card.
  setTimeout(() => phase === 'playing' && setPhase('done'), 1400);
}

// ---- HUD ------------------------------------------------------------------------------------

const feed: { text: string; t: number; kind?: 'gift' }[] = [];
const CAUSE: Record<DeathCause, string> = {
  icicles: tr('hit the icicles'),
  fell: 'fell',
  goblin: tr('was caught by a goblin'),
  mushroom: tr('bumped a mushroom'),
  skeleton: tr('met a skeleton'),
  eye: tr('was spotted by the eye'),
};
function pushFeed(text: string, kind?: 'gift'): void {
  feed.push({ text, t: performance.now(), kind });
  if (feed.length > 5) feed.shift();
  renderFeed();
}
function renderFeed(): void {
  $('#hud-feed').innerHTML = feed.map((f) => `<div class="${f.kind ?? ''}">${escapeHtml(f.text)}</div>`).join('');
}
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const hud = {
  time: $('#hud-time'),
  deaths: $('#hud-deaths'),
  jumps: $('#hud-jumps'),
  clock: [...document.querySelectorAll<HTMLElement>('#hud-clock span')],
  power: $('#hud-power'),
  powerFill: $<HTMLElement>('#hud-power-fill'),
  powerVal: $('#hud-power-val'),
  party: $('#hud-party'),
  count: $('#hud-count'),
  players: $('#hud-players'),
  winnersCard: $('#hud-winners-card'),
  winners: $('#hud-winners'),
  camStatus: $('#cam-status'),
  camMoves: $('#cam-moves'),
  lean: $<HTMLElement>('#cam-lean'),
  camStats: $('#cam-stats'),
};
let partyKey = '';
let lastSlot = -1;

function updateHud(): void {
  const h = game.hero;
  hud.time.textContent = formatTime(game.runTime);
  hud.deaths.textContent = String(h.deaths);
  hud.jumps.textContent = String(h.jumps);
  const slot = game.slot;
  if (slot !== lastSlot) {
    hud.clock.forEach((s, i) => s.classList.toggle('on', i === slot));
    lastSlot = slot;
  }
  const power = h.chargePower;
  hud.power.hidden = !(power > 0 && h.crouching) && !(h.charge > 0 && power > 0);
  if (!hud.power.hidden) {
    hud.powerFill.style.width = `${power * 10}%`;
    hud.powerVal.textContent = String(power);
  }

  const showParty = prefs.value.chatPlay && (game.racers.size > 0 || game.winners.size > 0 || !!twitch);
  const showSupporters = prefs.value.giftOverlay && giftEngine.top(1).length > 0;
  hud.party.hidden = !showParty && !showSupporters;
  $('#hud-players-card').hidden = !showParty;
  if (showParty) {
    const racers = [...game.racers.values()];
    const key = racers.map((r) => `${r.name}:${r.won ? 1 : 0}`).join(',') + '|' + game.scoreboard(8).map((w) => `${w.name}${w.jumps}`).join(',');
    if (key !== partyKey) {
      partyKey = key;
      hud.count.textContent = `${racers.length}/${game.options.maxPlayers}`;
      hud.players.innerHTML = racers.length
        ? racers
            .slice(0, 24)
            .map((r) => `<span class="${r.won ? 'won' : ''}">${escapeHtml(r.name)}</span>`)
            .join('')
        : `<span class="muted">${tr('Type <b>join</b> in chat')}</span>`;
      const board = game.scoreboard(8);
      hud.winnersCard.hidden = board.length === 0;
      hud.winners.innerHTML = board.map((w) => `<li><span>${escapeHtml(w.name)}</span><b class="mono">${w.jumps}</b></li>`).join('');
    }
  }

  const r = motion.reading;
  if (motion.running) {
    hud.camStatus.textContent = r ? (r.status === 'ready' && r.moves.length ? r.moves.map((m) => tr(m)).join(' · ') : CAM_STATUS[r.status]) : tr('Step into view');
    hud.camStatus.className = `pp-cam-status ${r?.status === 'ready' ? 'ok' : ''}`;
    if (r?.hint === 'low-light' && !r.moves.length) {
      hud.camStatus.textContent = tr('Low light: face a lamp or window');
      hud.camStatus.className = 'pp-cam-status warn';
    }
    const st = motion.stats;
    hud.camStats.textContent = st.backend ? tr("{backend} · {fps} fps · {v} ms", { backend: st.backend, fps: st.fps, v: Math.round(st.latency) }) : '';
    const o = Math.max(-1.5, Math.min(1.5, r?.offset ?? 0));
    hud.lean.style.left = `${50 + (o / 1.5) * 50}%`;
  }
  const now = performance.now();
  if (feed.length && now - feed[0]!.t > 7000) {
    feed.shift();
    renderFeed();
  }
}

// ---- Events -> sound, feed, results ---------------------------------------------------------

function handle(events: readonly GameEvent[]): void {
  for (const e of events) {
    switch (e.type) {
      case 'jump':
        if (e.who === HERO_ID) sfx.play(e.power > 0 ? 'power' : 'jump');
        if (e.who === HERO_ID && e.power > 0) rumble(0.25 + e.power * 0.04, 120);
        break;
      case 'land':
        if (e.who === HERO_ID && e.hard) {
          sfx.play('land');
          rumble(0.3, 60);
        }
        break;
      case 'kick':
        sfx.play('kick');
        break;
      case 'monster-down':
        sfx.play('stomp');
        if (e.by === HERO_ID) rumble(0.5, 90);
        if (e.by !== HERO_ID && e.how === 'stomp') pushFeed(stompLine(e.by, e.kind));
        break;
      case 'support':
        if (e.cleared) pushFeed(e.cleared === 1 ? tr("{user}'s snowstorm cleared 1 monster!", { user: e.user }) : tr("{user}'s snowstorm cleared {n} monsters!", { user: e.user, n: e.cleared }), 'gift');
        break;
      case 'blocked':
        sfx.play('block');
        break;
      case 'die':
        if (e.who === HERO_ID) {
          sfx.play('die');
          rumble(0.9, 280);
        } else pushFeed(`${e.who} ${CAUSE[e.cause]}`);
        break;
      case 'checkpoint':
        sfx.play('checkpoint');
        break;
      case 'win':
        sfx.play('win');
        if (e.who === HERO_ID) {
          doneTimer = 1.8;
          rumble(0.6, 400);
        }
        else pushFeed(tr("{who} made it in {jumps} jumps!", { who: e.who, jumps: e.jumps }));
        break;
      case 'join': {
        sfx.play('join');
        pushFeed(`${e.who} joined`);
        // Viewers who already supported the stream get their star when they join.
        const r = game.racers.get(e.who);
        if (r && giftEngine.top(500).some((s) => s.user.toLowerCase() === e.who.toLowerCase())) r.supporter = true;
        break;
      }
      case 'reject':
        pushFeed(e.reason === 'full' ? tr("{who}: the game is full", { who: e.who }) : tr("{who}: wait a few seconds to re-join", { who: e.who }));
        break;
      case 'leave':
        if (e.reason === 'afk') pushFeed(tr("{who} left (idle)", { who: e.who }));
        break;
      default:
        break;
    }
  }
}

// ---- Global shortcuts ---------------------------------------------------------------------

const toggleSound = (): void => {
  prefs.set('sound', !prefs.value.sound);
  sfx.enabled = prefs.value.sound;
  syncSound();
};
function syncSound(): void {
  const b = $('#btn-sound');
  b.setAttribute('aria-pressed', String(prefs.value.sound));
  b.setAttribute('aria-label', prefs.value.sound ? tr('Sound on') : tr('Sound off'));
  b.classList.toggle('off', !prefs.value.sound);
}
$('#btn-sound').addEventListener('click', toggleSound);
syncSound();

const toggleClean = (): void => {
  document.body.classList.toggle('clean');
  setTimeout(() => view.resize(), 0);
};
$('#btn-clean').addEventListener('click', toggleClean);

const panelBtn = $('#btn-panel');
panelBtn.addEventListener('click', () => {
  const open = document.body.classList.toggle('panel-open');
  panelBtn.setAttribute('aria-expanded', String(open));
});

const fullBtn = $<HTMLButtonElement>('#btn-full');
if (!document.fullscreenEnabled) fullBtn.hidden = true;
fullBtn.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void stage.requestFullscreen?.().catch(() => toast(tr('Full screen is not available here.'), 'error'));
});
document.addEventListener('fullscreenchange', () => setTimeout(() => view.resize(), 50));

document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  sfx.unlock();
  if (mode !== 'keys' && !e.repeat && ['ArrowLeft', 'ArrowRight', 'Space', 'KeyA', 'KeyD', 'KeyW'].includes(e.code)) setMode('keys');
  if (!checkBox.hidden && e.code === 'Escape') return closeCheck();
  switch (e.code) {
    case 'Escape':
    case 'KeyP':
      if (phase === 'playing') setPhase('paused');
      else if (phase === 'paused') setPhase('playing');
      else if (document.body.classList.contains('clean')) toggleClean();
      break;
    case 'Enter':
      // A focused button or link handles Enter itself; doing both would start the game twice.
      if (t.closest('button, a, summary, [role="button"]')) break;
      if (phase === 'menu') play();
      else if (phase === 'done') $<HTMLButtonElement>('#btn-next').click();
      else if (phase === 'paused') setPhase('playing');
      break;
    case 'KeyR':
      if (phase === 'playing' && !arcade.active) game.respawnHero();
      break;
    case 'KeyM':
      toggleSound();
      break;
    case 'KeyT':
      theme.toggle();
      break;
    case 'KeyC':
      toggleClean();
      break;
  }
});
stage.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  // Clicking the game takes keyboard focus away from the panel's text fields.
  if (!(e.target as HTMLElement).closest('button, input, a')) stage.focus({ preventScroll: true });
});
document.addEventListener('visibilitychange', () => {
  // Hidden tab: pause the game and stop running the pose model (saves battery on phones).
  motion.setPaused(document.hidden);
  if (document.hidden && phase === 'playing') setPhase('paused');
});

// ---- Graphics quality ----------------------------------------------------------------------

const hints = readDeviceHints();
const startTier = initialTier(hints);
const adaptive = new AdaptiveQuality(startTier);
const FIXED: Record<'low' | 'medium' | 'high', Tier> = { low: 0, medium: 1, high: 2 };
function applyQuality(t: Tier): void {
  view.setQuality(t);
  arcade.view.setQuality(TIERS[t]);
  const auto = prefs.value.graphics === 'auto';
  $('#graphics-note').textContent = auto
    ? tr("Auto: now {v}. Lowers detail by itself if the game slows down.", { v: TIERS[t].label.toLowerCase() })
    : `${TIERS[t].label}${t === 2 && hints.coarse ? ': may run hot on phones' : ''}.`;
}
function syncGraphics(): void {
  document.querySelectorAll<HTMLButtonElement>('#seg-graphics button').forEach((b) => b.classList.toggle('active', b.dataset.value === prefs.value.graphics));
  const g = prefs.value.graphics;
  applyQuality(g === 'auto' ? adaptive.tier : FIXED[g]);
}
document.querySelectorAll<HTMLButtonElement>('#seg-graphics button').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.set('graphics', b.dataset.value as typeof prefs.value.graphics);
    syncGraphics();
  }),
);
syncGraphics();

// ---- Game controllers -----------------------------------------------------------------------

let padNames = '';
function syncPads(): void {
  const names = gamepad.connected.join('|');
  if (names === padNames) return;
  const added = gamepad.connected.length > (padNames ? padNames.split('|').length : 0);
  padNames = names;
  const n = gamepad.connected.length;
  const st = $('#st-pad');
  st.className = `status ${n ? 'on' : ''}`;
  st.textContent = n ? (n > 1 ? `${n} on` : 'on') : 'none';
  const short = (id: string): string => id.replace(/\s*\(.*$/, '').trim() || 'Controller';
  $('#pad-name').textContent = n ? short(gamepad.connected[0]!) : tr('Xbox / PS / Switch');
  $('#pad-note').textContent = n
    ? tr("Connected: {v}.", { v: gamepad.connected.map(short).join(', ') })
    : tr('Connect an Xbox, PlayStation or Switch Pro controller (USB or Bluetooth) and press any button.');
  if (added) {
    toast(`${short(gamepad.connected.at(-1)!)} connected`, 'ok');
    setMode('pad');
  } else if (!n && mode === 'pad') setMode(isCoarse ? 'touch' : 'keys');
}
addEventListener('gamepadconnected', () => syncPads());
addEventListener('gamepaddisconnected', () => syncPads());

/** Menu navigation with a controller: A confirms, B goes back, Start pauses, D-pad picks a level. */
function onPadAction(a: PadAction): void {
  sfx.unlock();
  if (mode !== 'pad' && gamepad.connected.length) setMode('pad');
  if (motion.check || !$('#ov-check').hidden) {
    if (a === 'back') closeCheck();
    else if (a === 'confirm' && !$('#check-actions').hidden) closeCheck();
    return;
  }
  switch (phase) {
    case 'menu':
      if (a === 'confirm' || a === 'pause') play();
      else if ((a === 'left' || a === 'right') && arcade.selected !== ADVENTURE) {
        arcade.cycle(a === 'right' ? 1 : -1, (id) => prefs.set('game', id));
        renderLevels();
      } else if (a === 'left' || a === 'right') {
        const unlocked = LEVELS.slice(0, prefs.value.unlocked + 1);
        const i = unlocked.findIndex((l) => l.id === game.level.id);
        const next = unlocked[(i + (a === 'right' ? 1 : unlocked.length - 1)) % unlocked.length]!;
        loadLevel(next.id);
        renderLevels();
      }
      break;
    case 'playing':
      if (a === 'pause') setPhase('paused');
      else if (a === 'checkpoint' && !arcade.active) game.respawnHero();
      break;
    case 'paused':
      if (a === 'confirm' || a === 'pause') setPhase('playing');
      else if (a === 'back') toMenu();
      break;
    case 'done':
      if (a === 'confirm') $<HTMLButtonElement>('#btn-next').click();
      else if (a === 'back') toMenu();
      break;
    default:
      break;
  }
}

// ---- Check my moves (camera setup check) ------------------------------------------------------

const checkBox = $('#ov-check');
let checkRendered = '';
let phaseBeforeCheck: Phase = 'menu';
function openCheck(): void {
  if (!motion.running) {
    toast(tr('Turn on the camera first.'), 'error');
    return;
  }
  // The game waits (and no menu covers the camera view) while the player checks their moves.
  if (checkBox.hidden) phaseBeforeCheck = phase === 'playing' ? 'paused' : phase;
  phase = 'paused';
  show(null);
  stage.classList.remove('playing');
  motion.startCheck();
  checkRendered = '';
  checkBox.hidden = false;
  $('#check-results').hidden = true;
  $('#check-actions').hidden = true;
  $('#btn-check-cancel').hidden = false;
  document.body.classList.remove('panel-open');
}
function closeCheck(): void {
  motion.cancelCheck();
  checkBox.hidden = true;
  setPhase(phaseBeforeCheck);
}
function renderCheck(): void {
  if (checkBox.hidden) return;
  const st = motion.checkState;
  const steps = motion.check?.steps ?? (st?.results.map((r) => r.step) ?? []);
  if (motion.check && st) {
    const step = st.step;
    $('#check-step').textContent = step ? tr("· {v} of {n}", { v: Math.min(st.index + 1, steps.length), n: steps.length }) : '';
    $('#check-prompt').textContent = step ? step.prompt : tr('Done');
    const total = step?.seconds ?? 1;
    $<HTMLElement>('#check-bar').style.width = `${Math.round((1 - st.left / total) * 100)}%`;
    const dots = steps.map((_, i) => (i < st.results.length ? (st.results[i]!.passed ? 'ok' : 'bad') : i === st.index ? 'now' : '')).join(',');
    if (dots !== checkRendered) {
      checkRendered = dots;
      $('#check-dots').innerHTML = dots.split(',').map((c) => `<i class="${c}"></i>`).join('');
    }
    return;
  }
  // Finished: show results once.
  const rec = motion.lastRecording;
  if (!rec || $('#check-results').hidden === false) return;
  const results = st?.results ?? [];
  const passed = results.filter((r) => r.passed).length;
  $('#check-prompt').textContent = passed === results.length ? tr('All moves work!') : tr("{passed} of {n} moves work", { passed, n: results.length });
  $('#check-step').textContent = '';
  $<HTMLElement>('#check-bar').style.width = '100%';
  const tips = adviceFor(results);
  $('#check-results').innerHTML =
    results.map((r) => `<div class="${r.passed ? 'ok' : 'bad'}">${r.passed ? '✓' : '✗'} ${escapeHtml(r.step.prompt)}</div>`).join('') +
    (tips.length ? `<ul>${tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : '');
  $('#check-results').hidden = false;
  $('#check-actions').hidden = false;
  $('#btn-check-cancel').hidden = true;
}
$('#btn-check').addEventListener('click', openCheck);
$('#btn-check-cancel').addEventListener('click', closeCheck);
$('#btn-check-done').addEventListener('click', closeCheck);
$('#btn-check-again').addEventListener('click', openCheck);
$('#btn-check-save').addEventListener('click', () => {
  const rec = motion.lastRecording;
  if (!rec) return;
  const blob = new Blob([JSON.stringify(rec)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pixpako-moves-${rec.profile}-${rec.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---- Gifts ----------------------------------------------------------------------------------

/** Sound and controller rumble scale with the gift tier. */
function celebrate(r: GiftResult): void {
  sfx.play(r.goalReached || r.tierIndex >= 2 ? 'win' : r.tierIndex === 1 ? 'checkpoint' : 'join');
  if (r.tierIndex >= 1) rumble(Math.min(1, 0.3 + r.tierIndex * 0.15), 150 + r.tierIndex * 80);
}
const giftsUi = bindGifts({
  engine: giftEngine,
  hub,
  support: (r) => (arcade.active ? arcade.gift(r) : game.support(r.tierIndex, r.gift.user)),
  prefs,
  studio,
  secrets,
  feed: pushFeed,
  celebrate,
  escapeHtml,
});

// ---- Loop -----------------------------------------------------------------------------------

const controls = noControls();
const scratch = noControls();

/** Feed line for a viewer stomping a monster (one full sentence per monster, for translations). */
function stompLine(by: string, kind: string): string {
  switch (kind) {
    case 'goblin':
      return tr('{by} stomped a goblin!', { by });
    case 'mushroom':
      return tr('{by} stomped a mushroom!', { by });
    case 'skeleton':
      return tr('{by} stomped a skeleton!', { by });
    case 'eye':
      return tr('{by} stomped a flying eye!', { by });
    default:
      return tr('{by} stomped a monster!', { by });
  }
}

// ---- Input gate and haptics ------------------------------------------------------------------

const GATED = ['jump', 'kick', 'dance', 'block', 'crouch'] as const;
let gateArmed = false;
const gated = new Set<(typeof GATED)[number]>();
/** Masks buttons that were already down when the game started or resumed, until let go. */
function applyGate(c: typeof controls): void {
  if (gateArmed) {
    gateArmed = false;
    gated.clear();
    for (const b of GATED) if (c[b]) gated.add(b);
  }
  for (const b of gated) {
    if (c[b]) c[b] = false;
    else gated.delete(b);
  }
}

/**
 * Climbing: tells the camera when a ladder is at hand (hand raises climb instead of jumping), and
 * shows how to climb, once per input type, the first time PIXPAKO reaches one.
 */
const climbHintShown = new Set<Mode>();
function climbHelp(): void {
  const hero = game.hero;
  const near = !arcade.active && phase === 'playing' && (hero.climbing || !!hero.reachable());
  motion.climbContext = near;
  if (!near || climbHintShown.has(mode)) return;
  climbHintShown.add(mode);
  const text =
    mode === 'camera'
      ? tr('Ladder: raise your left and right hands in turn to climb.')
      : mode === 'touch'
        ? tr('Ladder: swipe up and hold to climb. Swipe diagonally to jump off.')
        : mode === 'pad'
          ? tr('Ladder: push up to climb, A to jump off.')
          : tr('Ladder: hold ↑ to climb, Space to jump off.');
  toast(text, 'info', 4500);
}

/** Controller rumble, plus a short phone vibration when playing by touch (Android; iOS has no API). */
function rumble(strength: number, ms: number): void {
  gamepad.rumble(strength, ms);
  if (mode === 'touch' && prefs.value.haptics && strength >= 0.3 && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(Math.round(Math.min(ms, 140) * Math.min(1, 0.4 + strength * 0.6)));
    } catch {
      /* blocked until the first tap, or not allowed: haptics are optional */
    }
  }
}
let acc = 0;
let last = performance.now();

function frame(now: number): void {
  // The real interval (for quality, which ignores stalls itself), and a capped step for the game.
  const frameMs = now - last;
  const dt = Math.min(0.1, frameMs / 1000);
  last = now;
  motion.frame(now);
  gestures.update(now);

  // Inputs are merged: a player can walk with the keyboard and jump for real at the same time.
  Object.assign(controls, noControls());
  for (const sample of [
    (c: typeof scratch) => keyboard.sample(c),
    (c: typeof scratch) => gestures.sample(c, now),
    (c: typeof scratch) => motion.sample(c),
  ]) {
    Object.assign(scratch, noControls());
    sample(scratch);
    mergeControls(controls, scratch);
  }
  Object.assign(scratch, noControls());
  const padActions = gamepad.sample(scratch);
  mergeControls(controls, scratch);
  applyGate(controls);
  syncPads();
  for (const a of padActions) onPadAction(a);
  showGesture();
  climbHelp();
  if (prefs.value.graphics === 'auto') {
    const t = adaptive.sample(frameMs);
    if (t !== null) applyQuality(t);
  }

  if (arcade.active) {
    // Paused or on the menu: the arcade game is frozen (not just input-less).
    if (phase === 'playing' || phase === 'done') arcade.step(dt, { controls, motion: motion.reading }, phase === 'playing');
    arcade.frame(dt);
    renderCheck();
    giftsUi.frame(now);
    requestAnimationFrame(frame);
    return;
  }

  // The world keeps running behind the results card (chat racers, the victory dance).
  const running = phase === 'playing' || phase === 'done';
  if (running) {
    acc += dt;
    const input = phase === 'playing' ? controls : noControls();
    while (acc >= STEP) {
      game.step(input);
      // Climb steps are a pulse: they count once per frame, not once per physics step.
      input.climbSteps = 0;
      acc -= STEP;
    }
  } else acc = 0;

  const events = game.drainEvents();
  handle(events);
  for (const e of events) {
    if (e.type === 'tick' && running && game.level.movers.length && prefs.value.chatPlay && game.racers.size) sfx.play('tick');
  }
  if (doneTimer > 0 && (doneTimer -= dt) <= 0 && phase === 'playing') finish(game.runTime, game.hero.deaths, game.hero.jumps);
  // The in-world command board only shows once chat play is actually in use.
  view.frame(game, events, dt, prefs.value.chatPlay && (twitch?.state === 'connected' || game.racers.size > 0));
  updateHud();
  renderCheck();
  giftsUi.frame(now);
  requestAnimationFrame(frame);
}

// ---- Boot -----------------------------------------------------------------------------------

const resize = (): void => {
  view.resize();
  arcade.view.resize(stage.clientWidth || 1, stage.clientHeight || 1);
  $('#rotate-hint').hidden = !(isCoarse && innerHeight > innerWidth);
};
new ResizeObserver(resize).observe(stage);
addEventListener('orientationchange', () => setTimeout(resize, 200));
resize();
view.setGame(game);
$('#hud-level').textContent = game.level.name;
renderLevels();
renderPicker();
requestAnimationFrame(frame);

Promise.all([
  view.load(useLiteCharacter(hints, startTier), (f) => {
    $<HTMLElement>('#pp-loading-bar').style.width = `${Math.round(f * 100)}%`;
  }),
  arcade.view.load(useLiteCharacter(hints, startTier)),
])
  .then(() => {
    view.setGame(game);
    $('#pp-loading').hidden = true;
    // OBS browser source: ?clean=1 skips the menu and starts straight away.
    if (params.get('clean') === '1') {
      document.body.classList.add('clean');
      setTimeout(() => view.resize(), 0);
      phase = 'menu';
      play();
    } else setPhase('menu');
    if (params.get('channel')) connectTwitch();
  })
  .catch((err: unknown) => {
    $('#pp-loading-text').textContent = tr("Could not load PIXPAKO: {v}", { v: err instanceof Error ? err.message : String(err) });
    $('#pp-loading').classList.add('err');
  });

// Debug / automation hook, like window.pixelloom in the studio.
(window as unknown as { pixpako: unknown }).pixpako = {
  get game() {
    return game;
  },
  view,
  post: postFor(view.renderer),
  motion,
  gestures,
  gifts: giftEngine,
  hub,
  arcade,
  loadLevel,
  play,
};
