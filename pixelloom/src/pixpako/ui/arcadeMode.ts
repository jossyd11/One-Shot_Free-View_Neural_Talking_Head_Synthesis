import type { WebGLRenderer } from 'three';
import type { GiftResult } from '../../gifts/GiftEngine';
import { $ } from '../../ui/dom';
import { arcadeById, ARCADE } from '../arcade/registry';
import type { ArcadeEvent, ArcadeGame, ArcadeInput } from '../arcade/types';
import type { Sfx } from '../audio/sfx';
import { ArcadeView } from '../render/ArcadeView';
import { ArcadeHud } from './arcadeHud';
import { tr } from '../../i18n';
import { GAME_THEMES } from '../render/gameThemes';

export const ADVENTURE = 'adventure';
const STEP = 1 / 120;

export interface ArcadeDeps {
  renderer: WebGLRenderer;
  sfx: (name: Sfx) => void;
  rumble: (strength: number, ms: number) => void;
  feed: (text: string, kind?: 'gift') => void;
  /** The round ended: show the results card. */
  onOver: (title: string, lines: string[], win: boolean) => void;
  escapeHtml: (s: string) => string;
}

/**
 * Runs whichever arcade game is selected: picker cards, fixed-step updates (with hit-stop),
 * game-feel events, the HUD and rendering. The platformer ("Adventure") is the default game and
 * stays in main.ts; this module takes over when an arcade game is chosen.
 */
export class ArcadeMode {
  readonly view: ArcadeView;
  game: ArcadeGame | null = null;
  selected: string;
  private readonly hud: ArcadeHud;
  private acc = 0;
  private hitstop = 0;
  private events: ArcadeEvent[] = [];
  private bannerT = 0;

  constructor(
    private readonly d: ArcadeDeps,
    selected: string,
  ) {
    this.view = new ArcadeView(d.renderer, $('#pp-labels'), $('#pp-pops'));
    this.hud = new ArcadeHud($('#arcade-hud'));
    this.selected = selected === ADVENTURE || arcadeById(selected) ? selected : ADVENTURE;
  }

  get active(): boolean {
    return this.game !== null;
  }

  // ---- Picker -------------------------------------------------------------------------------

  renderPicker(onPick: (id: string) => void): void {
    const esc = this.d.escapeHtml;
    const cards = [
      { id: ADVENTURE, icon: '🎅', title: tr('Adventure'), genre: tr('Platformer · 4 levels'), art: 'linear-gradient(135deg,#0b1d4a,#3b5bdb 55%,#a5d8ff)', glow: '#4c6ef5', weapons: false },
      ...ARCADE.map((g) => ({ id: g.info.id, icon: g.info.icon, title: g.info.title, genre: g.info.genre, art: g.info.art, glow: GAME_THEMES[g.info.id]?.accent ?? '#868e96', weapons: g.info.weapons })),
    ];
    const grid = $('#game-grid');
    grid.innerHTML = cards
      .map(
        (c) => `<button type="button" class="pp-game${c.id === this.selected ? ' active' : ''}" data-game="${esc(c.id)}" style="--art:${c.art};--glow-c:${c.glow}">
          <span class="pp-game-icon" aria-hidden="true">${c.icon}</span>
          <b>${esc(c.title)}</b><span>${esc(c.genre)}</span>${c.weapons ? `<em>${esc(tr('Weapons'))}</em>` : ''}
        </button>`,
      )
      .join('');
    grid.querySelectorAll<HTMLButtonElement>('[data-game]').forEach((b) =>
      b.addEventListener('click', () => {
        this.selected = b.dataset.game!;
        this.renderPicker(onPick);
        onPick(this.selected);
      }),
    );
    const detail = $('#game-detail');
    const g = arcadeById(this.selected);
    $('#level-grid').hidden = !!g;
    detail.hidden = !g;
    if (g) {
      const i = g.info;
      detail.style.setProperty('--art', i.art);
      detail.style.setProperty('--glow-c', GAME_THEMES[i.id]?.accent ?? '#868e96');
      detail.innerHTML = `<p class="pp-pitch">${esc(i.pitch)}</p>
        <div class="pp-detail-rows">
          <div><i>${esc(tr('You'))}</i><span>${esc(i.controls)}</span></div>
          <div><i>${esc(tr('Chat'))}</i><span>${esc(i.chat)}</span></div>
          <div><i>${esc(tr('Gifts'))}</i><span>${esc(i.gifts)}</span></div>
        </div>`;
    }
  }

  /** Steps through the picker (controller D-pad on the menu). */
  cycle(dir: 1 | -1, onPick: (id: string) => void): void {
    const ids = [ADVENTURE, ...ARCADE.map((g) => g.info.id)];
    const i = ids.indexOf(this.selected);
    this.selected = ids[(i + dir + ids.length) % ids.length]!;
    this.renderPicker(onPick);
    onPick(this.selected);
  }

  // ---- Lifecycle ----------------------------------------------------------------------------

  /** Starts the selected arcade game (or stops arcade mode for Adventure). Returns true if arcade. */
  start(): boolean {
    const entry = arcadeById(this.selected);
    this.stop();
    if (!entry) return false;
    this.game = entry.create();
    this.view.reset();
    this.hud.reset();
    this.acc = 0;
    this.hitstop = 0;
    $('#arcade-hud').hidden = false;
    $('#pp-stage').classList.add('arcade');
    return true;
  }

  restart(): void {
    this.game?.restart();
    this.view.reset();
    this.hud.reset();
  }

  stop(): void {
    if (!this.game) return;
    (this.game as { persist?: () => void }).persist?.();
    this.game = null;
    this.view.reset();
    $('#arcade-hud').hidden = true;
    $('#arcade-banner').hidden = true;
    $('#pp-stage').classList.remove('arcade');
  }

  // ---- Input --------------------------------------------------------------------------------

  chat(user: string, text: string, isHost: boolean): boolean {
    return this.game?.chat(user, text, isHost) ?? false;
  }

  gift(r: GiftResult): void {
    this.game?.gift(r);
  }

  /** Fixed-step update. Hit-stop freezes the game briefly on big hits (the "crunch"). */
  step(dt: number, input: ArcadeInput, playing: boolean): void {
    const g = this.game;
    if (!g) return;
    if (this.hitstop > 0) {
      this.hitstop -= dt * 1000;
      return;
    }
    this.acc += dt;
    while (this.acc >= STEP) {
      g.update(STEP, playing ? input : { controls: NO_INPUT, motion: null });
      this.acc -= STEP;
      // Collect events every step, so a hit-stop takes effect at once.
      const ev = g.drain();
      if (ev.length) {
        this.events.push(...ev);
        if (ev.some((e) => e.type === 'hitstop')) break;
      }
    }
  }

  // ---- Output -------------------------------------------------------------------------------

  frame(dt: number): void {
    const g = this.game;
    if (!g) return;
    const ev = [...this.events, ...g.drain()];
    this.events = [];
    for (const e of ev) this.handle(e);
    this.view.react(ev);
    this.view.frame(g, dt);
    this.hud.render(g.hud());
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('#arcade-banner').hidden = true;
  }

  private handle(e: ArcadeEvent): void {
    switch (e.type) {
      case 'sfx':
        this.d.sfx(e.name);
        break;
      case 'hitstop':
        this.hitstop = Math.max(this.hitstop, e.ms);
        break;
      case 'rumble':
        this.d.rumble(e.strength, e.ms);
        break;
      case 'feed':
        this.d.feed(e.text, e.gift ? 'gift' : undefined);
        break;
      case 'flash': {
        const f = $('#pp-flash');
        f.style.background = e.color;
        f.style.transition = 'none';
        f.style.opacity = '1';
        requestAnimationFrame(() => {
          f.style.transition = `opacity ${e.ms}ms ease-out`;
          f.style.opacity = '0';
        });
        break;
      }
      case 'banner': {
        const b = $('#arcade-banner');
        b.className = `pp-arcade-banner ${e.tone ?? 'info'}`;
        b.replaceChildren();
        const t = document.createElement('b');
        t.textContent = e.title;
        b.append(t);
        if (e.sub) {
          const s = document.createElement('span');
          s.textContent = e.sub;
          b.append(s);
        }
        b.hidden = false;
        // Re-trigger the entrance animation.
        b.style.animation = 'none';
        void b.offsetWidth;
        b.style.animation = '';
        this.bannerT = e.tone === 'gold' ? 2.6 : 2;
        break;
      }
      case 'over':
        this.d.onOver(e.title, e.lines, e.win);
        break;
      default:
        break;
    }
  }
}

const NO_INPUT = Object.freeze({ move: 0, run: false, jump: false, crouch: false, kick: false, block: false, dance: false });
