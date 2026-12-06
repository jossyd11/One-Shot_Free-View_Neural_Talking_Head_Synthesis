import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, clock, command, Cooldowns, Scores } from '../base';
import type { ActorModel, ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

export type Team = 'snow' | 'fire';
const ROUND = 90;
/** One chat pull with a single player; divided by sqrt(players) so big chats don't end it instantly. */
const PULL = 0.07;
const GIFT_PULL = [0.03, 0.08, 0.18, 0.4, 0.8];
const ROPE = 9;

/**
 * Tug-of-War: Team Snow vs Team Fire. Chat joins a team and spams !pull; gifts are big pulls for
 * the gifter's team (a new gifter joins the losing team: built-in comebacks). PIXPAKO holds the
 * middle of the rope; the streamer can surge either side once in a while. First to drag the rope
 * over their line, or ahead when time runs out, wins.
 */
export class TugGame extends BaseGame {
  readonly info = {
    id: 'tug',
    title: tr('Tug-of-War'),
    genre: tr('Team rivalry'),
    icon: '🪢',
    art: 'linear-gradient(90deg,#1c7ed6,#4dabf7 45%,#ff8787 55%,#e03131)',
    pitch: tr('Team Snow vs Team Fire. Chat pulls the rope.'),
    chat: tr('!snow or !fire to join, then !pull'),
    gifts: tr('Huge pulls for your team'),
    controls: tr('Hold left or right and kick: a surge for that side (every 8 s)'),
    weapons: false,
  };

  /** Rope position: -1 = Snow wins (left), 1 = Fire wins (right). */
  pos = 0;
  vel = 0;
  readonly teams = new Map<string, Team>();
  readonly pullers = new Scores();
  pulls = { snow: 0, fire: 0 };
  private readonly cd = new Cooldowns(1.2);
  private surgeCd = 0;
  private prevKick = false;
  private flash = { snow: 0, fire: 0 };

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.pos = this.vel = 0;
    this.pulls = { snow: 0, fire: 0 };
    this.pullers.clear();
    this.cd.clear();
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr('Tug-of-War!'), sub: tr('Chat: !snow or !fire'), tone: 'info' });
  }

  count(team: Team): number {
    let n = 0;
    for (const t of this.teams.values()) if (t === team) n++;
    return n;
  }

  /** Team for a newcomer with no preference: the smaller (or losing) side. */
  private weakerTeam(): Team {
    const s = this.count('snow');
    const f = this.count('fire');
    if (s !== f) return s < f ? 'snow' : 'fire';
    return this.pos < 0 ? 'fire' : 'snow';
  }

  /** Strength of one chat pull at the current audience size. */
  get chatPull(): number {
    return PULL / Math.sqrt(Math.max(1, this.teams.size));
  }

  join(name: string, team: Team): void {
    const key = name.toLowerCase();
    if (this.teams.get(key) === team) return;
    this.teams.set(key, team);
    this.feed(tr("{name} joined Team {v}", { name, v: team === 'snow' ? tr('Snow') : tr('Fire') }));
    this.sfx('join');
  }

  pull(team: Team, strength: number, who: string): void {
    if (!this.running) return;
    // Small comeback help for the team being dragged (keeps it close and exciting).
    const losing = (team === 'snow' && this.pos > 0.4) || (team === 'fire' && this.pos < -0.4);
    const s = strength * (losing ? 1.25 : 1);
    this.vel += team === 'snow' ? -s : s;
    this.pulls[team]++;
    this.flash[team] = 0.2;
    this.pullers.add(who, 1);
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    this.surgeCd -= dt;
    this.flash.snow -= dt;
    this.flash.fire -= dt;
    const c = input.controls;
    if (c.kick && !this.prevKick && this.surgeCd <= 0 && c.move !== 0) {
      this.surgeCd = 8;
      const team: Team = c.move < 0 ? 'snow' : 'fire';
      this.pull(team, 0.1, 'PIXPAKO');
      this.emit({ type: 'banner', title: tr("PIXPAKO surges for {v}!", { v: team === 'snow' ? tr('Snow') : tr('Fire') }), tone: 'info' });
      this.sfx('whoosh');
    }
    this.prevKick = c.kick;

    this.pos += this.vel * dt;
    this.vel *= Math.exp(-dt * 2.2);
    // A slow drift back to the middle stops one early burst from deciding the game.
    this.pos -= this.pos * 0.02 * dt;
    if (Math.abs(this.pos) >= 1 || this.time >= ROUND) {
      const winner: Team = Math.abs(this.pos) >= 1 ? (this.pos < 0 ? 'snow' : 'fire') : this.pos <= 0 ? 'snow' : 'fire';
      this.pos = Math.max(-1, Math.min(1, this.pos));
      const top = this.pullers.top(3);
      this.finish(tr("Team {v} wins!", { v: winner === 'snow' ? tr('Snow') : tr('Fire') }), [
        tr("{snow} Snow pulls vs {fire} Fire pulls", { snow: this.pulls.snow, fire: this.pulls.fire }),
        ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} pulls`),
      ], true);
      this.emit({ type: 'burst', x: winner === 'snow' ? -ROPE : ROPE, y: 3, kind: 'fireworks', color: winner === 'snow' ? '#4dabf7' : '#ff6b6b', size: 6 });
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    const name = cleanName(user);
    const key = name.toLowerCase();
    if (cmd === 'snow' || cmd === 'fire' || cmd === 'blue' || cmd === 'red') {
      const team: Team = cmd === 'snow' || cmd === 'blue' ? 'snow' : 'fire';
      this.join(name, team);
      if (this.cd.take(name, this.time)) this.pull(team, this.chatPull, name);
      return true;
    }
    if (cmd === 'pull' || cmd === 'tug') {
      let team = this.teams.get(key);
      if (!team) {
        team = this.weakerTeam();
        this.join(name, team);
      }
      if (this.cd.take(name, this.time)) this.pull(team, this.chatPull, name);
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const key = name.toLowerCase();
    const msg = (r.gift.message ?? '').toLowerCase();
    let team = this.teams.get(key) ?? (/\b(snow|blue)\b/.test(msg) ? 'snow' : /\b(fire|red)\b/.test(msg) ? 'fire' : this.weakerTeam());
    if (!this.teams.has(key)) this.join(name, team);
    team = this.teams.get(key)!;
    const s = GIFT_PULL[Math.min(4, r.tierIndex)]!;
    this.pull(team, s, name);
    this.pullers.add(name, Math.round(s * 100));
    this.emit({ type: 'banner', title: tr("{name} pulls HARD for {v}!", { name, v: team === 'snow' ? tr('Snow') : tr('Fire') }), tone: 'gold' });
    this.emit({ type: 'burst', x: team === 'snow' ? -4 : 4, y: 1.5, kind: r.tierIndex >= 2 ? 'fireworks' : 'sparkle', color: team === 'snow' ? '#4dabf7' : '#ff6b6b', size: 3 + r.tierIndex });
    this.shake(0.15 + r.tierIndex * 0.08);
    this.sfx('whoosh');
  }

  render(): RenderModel {
    const off = this.pos * ROPE * 0.6;
    const pulling = Math.abs(this.vel) > 0.02;
    const actors: ActorModel[] = [
      { id: 'hero', x: off, y: 0, anim: !this.running ? 'dance' : pulling ? 'hurt' : 'idle', facing: this.vel < 0 ? -1 : 1, label: 'PIXPAKO', labelClass: 'is-hero' },
    ];
    // Up to 3 named pullers per side (tinted PIXPAKOs).
    const recent = (team: Team): string[] =>
      this.pullers
        .top(40)
        .filter((p) => this.teams.get(p.name.toLowerCase()) === team)
        .slice(0, 3)
        .map((p) => p.name);
    recent('snow').forEach((n, i) => actors.push({ id: `s-${n}`, x: off - 3 - i * 1.6, y: 0, anim: 'block', facing: 1, tint: '#4dabf7', scale: 0.8, label: n, labelClass: 'is-racer' }));
    recent('fire').forEach((n, i) => actors.push({ id: `f-${n}`, x: off + 3 + i * 1.6, y: 0, anim: 'block', facing: -1, tint: '#ff6b6b', scale: 0.8, label: n, labelClass: 'is-racer' }));
    const boxes: BoxModel[] = [
      { id: 'line-snow', x: -ROPE * 0.6, y: 0.03, z: 0, w: 0.25, h: 0.06, d: 3, color: '#4dabf7', glow: 0.8, flat: true },
      { id: 'line-fire', x: ROPE * 0.6, y: 0.03, z: 0, w: 0.25, h: 0.06, d: 3, color: '#ff6b6b', glow: 0.8, flat: true },
      { id: 'flag', x: off, y: 0.9, z: 0.2, w: 0.12, h: 0.5, d: 0.05, color: '#ffd43b', glow: 0.5 },
      { id: 'base-snow', x: -ROPE - 1.2, y: 1.5, w: 1.6, h: 3, d: 2, color: '#1c7ed6', glow: this.flash.snow > 0 ? 0.9 : 0.25, label: tr("Team Snow · {v}", { v: this.count('snow') }) },
      { id: 'base-fire', x: ROPE + 1.2, y: 1.5, w: 1.6, h: 3, d: 2, color: '#e03131', glow: this.flash.fire > 0 ? 0.9 : 0.25, label: tr("Team Fire · {v}", { v: this.count('fire') }) },
    ];
    return {
      camera: { x: 0, y: 2.2, dist: 18 },
      arena: { width: ROPE * 2 + 8 },
      actors,
      boxes,
      // Floodlights burn hotter the further the rope is from the middle.
      scenery: { kind: 'floodlights', energy: Math.min(1, Math.abs(this.pos) * 1.5) },
      lines: [{ id: 'rope', from: [-ROPE - 0.5, 0.9, 0.2], to: [ROPE + 0.5, 0.9, 0.2], color: '#c9a36a', width: 0.07 }],
    };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Time'), value: clock(Math.max(0, ROUND - this.time)) },
        { label: tr('Snow'), value: String(this.count('snow')) },
        { label: tr('Fire'), value: String(this.count('fire')) },
        { label: tr('Surge'), value: this.surgeCd > 0 ? `${Math.ceil(this.surgeCd)}s` : 'ready' },
      ],
      bars: [
        {
          label: tr('Rope'),
          value: (1 - this.pos) / 2,
          color: '',
          versus: { left: tr("Snow · {snow} pulls", { snow: this.pulls.snow }), right: tr("Fire · {fire} pulls", { fire: this.pulls.fire }), leftColor: '#4dabf7', rightColor: '#ff6b6b' },
        },
      ],
      board: { title: tr('Strongest pullers'), rows: this.pullers.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      chatHint: tr('Chat: !snow or !fire to pick a team, then !pull'),
    };
  }
}
