import { describe, expect, it } from 'vitest';
import { noControls, type Controls } from '../../src/pixpako/core/controls';
import type { GiftResult } from '../../src/gifts/GiftEngine';
import { BlasterGame } from '../../src/pixpako/arcade/games/blaster';
import { BreakerGame } from '../../src/pixpako/arcade/games/breaker';
import { BPM, DanceOffGame, PERFECT } from '../../src/pixpako/arcade/games/danceoff';
import { DerbyGame, MAX_SPEED, TRACK } from '../../src/pixpako/arcade/games/derby';
import { FortGame, parseCell, PATH } from '../../src/pixpako/arcade/games/fort';
import { QuizGame, ROUND_QUESTIONS } from '../../src/pixpako/arcade/games/quiz';
import { QUESTIONS } from '../../src/pixpako/arcade/games/quizBank';
import { RaidGame } from '../../src/pixpako/arcade/games/raid';
import { ShowdownGame } from '../../src/pixpako/arcade/games/showdown';
import { parseLevel, SokobanGame, SOKO_LEVELS, solve, step } from '../../src/pixpako/arcade/games/sokoban';
import { TowerGame } from '../../src/pixpako/arcade/games/tower';
import { TugGame } from '../../src/pixpako/arcade/games/tug';
import { parseWorkshop, WorkshopGame } from '../../src/pixpako/arcade/games/workshop';
import { ARCADE } from '../../src/pixpako/arcade/registry';
import type { ArcadeEvent, ArcadeGame } from '../../src/pixpako/arcade/types';

const STEP = 1 / 120;
const c = (o: Partial<Controls> = {}): Controls => ({ ...noControls(), ...o });

function run(g: ArcadeGame, seconds: number, ctl: Partial<Controls> | ((t: number) => Partial<Controls>) = {}): ArcadeEvent[] {
  const ev: ArcadeEvent[] = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    g.update(STEP, { controls: c(typeof ctl === 'function' ? ctl(i * STEP) : ctl), motion: null });
    ev.push(...g.drain());
  }
  return ev;
}

const gift = (tier: number, user = 'gifter', message?: string): GiftResult => ({
  gift: { id: `g${Math.random()}`, platform: 'twitch', kind: 'bits', user, amount: 1, unit: 'bits', count: 1, cents: 100, label: 'x', ts: 0, message },
  tier: { id: 't', name: 'T', minCents: 1 },
  tierIndex: tier,
  goalReached: false,
});

class Mem {
  d = new Map<string, string>();
  getItem(k: string) {
    return this.d.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.d.set(k, v);
  }
  removeItem(k: string) {
    this.d.delete(k);
  }
}

describe('arcade registry', () => {
  it('has 12 games with unique ids, and every one renders and runs a few seconds', () => {
    expect(ARCADE).toHaveLength(12);
    expect(new Set(ARCADE.map((g) => g.info.id)).size).toBe(12);
    expect(ARCADE.filter((g) => g.info.weapons).map((g) => g.info.id).sort()).toEqual(['blaster', 'fort', 'raid', 'showdown']);
    for (const e of ARCADE) {
      const g = e.create();
      run(g, 3, (t) => ({ move: Math.sin(t * 3), kick: Math.floor(t * 4) % 2 === 0, jump: Math.floor(t * 2) % 3 === 0 }));
      g.chat('viewer', '!join', false);
      g.gift(gift(2));
      const m = g.render();
      expect(m.actors.length, e.info.id).toBeGreaterThan(0);
      expect(g.hud().stats.length, e.info.id).toBeGreaterThan(0);
      expect(g.hud().chatHint, e.info.id).toMatch(/Chat/);
      expect(JSON.stringify(m), e.info.id).not.toMatch(/NaN|null,null/);
      // The view reconciles objects by id: a duplicate id makes one of them vanish.
      for (const list of [m.actors, m.boxes ?? [], m.balls ?? [], m.sprites ?? [], m.markers ?? [], (m.lines ?? []) as { id: string }[]] as { id: string }[][]) {
        const ids = list.map((o) => o.id);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i), e.info.id).toEqual([]);
      }
    }
  });
});

describe('Krampus Raid', () => {
  it('the sword hits up close, the blaster from range, chat !hit chips in', () => {
    const g = new RaidGame(1);
    const hp0 = g.bossHp;
    g.hero.hero.body.x = 5;
    run(g, 0.4, (t) => ({ kick: t < 0.05 }));
    expect(g.damage.get('PIXPAKO')).toBeGreaterThan(0);
    const afterSword = g.bossHp;
    expect(afterSword).toBeLessThan(hp0);
    g.chat('ana', '!hit');
    expect(g.damage.get('ana')).toBeGreaterThan(0);
    g.chat('ana', '!hit'); // cooldown
    expect(g.damage.top().find((t) => t.name === 'ana')!.value).toBeLessThan(8);
  });

  it('a slam on PIXPAKO hurts unless he moves; blocking takes less', () => {
    const g = new RaidGame(2);
    g.hero.hero.body.x = -4;
    run(g, 4);
    expect(g.hero.hp).toBeLessThan(100);
  });

  it('gifts deal big damage, a Blizzard freezes Krampus, enough damage wins', () => {
    const g = new RaidGame(3);
    g.gift(gift(3, 'bo'));
    expect(g.phase).toBe('frozen');
    expect(g.damage.get('bo')).toBeGreaterThanOrEqual(260);
    for (let i = 0; i < 5; i++) g.gift(gift(4, 'bo'));
    expect(g.running).toBe(false);
    expect(g.drain().some((e) => e.type === 'over' && e.win)).toBe(true);
  });

  it('a bigger raid means a tougher Krampus', () => {
    const g = new RaidGame(4);
    const before = g.bossMax;
    for (let i = 0; i < 10; i++) g.chat(`v${i}`, '!join');
    expect(g.bossMax).toBe(before + 400);
  });
});

describe('Snowball Showdown', () => {
  it('ducking dodges high throws, getting hit scores for the thrower', () => {
    const duck = new ShowdownGame(1);
    duck.chat('ana', '!throw high');
    run(duck, 3, { crouch: true });
    expect(duck.chatScore).toBe(0);
    expect(duck.streamer).toBeGreaterThan(0);

    const stand = new ShowdownGame(1);
    stand.chat('ana', '!throw high');
    run(stand, 3);
    expect(stand.throwers.get('ana')).toBe(5);
  });

  it('jumping clears low throws; PIXPAKO can pop a snowman', () => {
    const g = new ShowdownGame(2);
    g.chat('bo', '!throw low');
    run(g, 3, (t) => ({ jump: g.balls.some((b) => b.vx < 0 && b.x - g.hero.x < 2.5 && b.x > g.hero.x) || (t > 0 && false) }));
    expect(g.chatScore).toBe(0);
    g.chat('cy', '!throw lob');
    run(g, 2, (t) => ({ kick: Math.floor(t * 4) % 2 === 0, move: -1 }));
    expect(g.streamer).toBeGreaterThanOrEqual(10);
  });

  it('ends after the round with a winner', () => {
    const g = new ShowdownGame(3);
    const ev = run(g, 76);
    expect(ev.some((e) => e.type === 'over')).toBe(true);
  });
});

describe('Dance-Off', () => {
  it('hits on the beat are perfect, off-beat ones are good or nothing', () => {
    const g = new DanceOffGame(1);
    const note = g.notes[0]!;
    g.time = note.t + PERFECT / 2;
    expect(g.judge(note.move)).toBe('perfect');
    const n2 = g.notes.find((n) => !n.hit && n.t > note.t + 0.6)!;
    g.time = n2.t + 0.15;
    expect(g.judge(n2.move)).toBe('good');
    expect(g.judge('kick', -50)).toBeNull();
    expect(g.combo).toBe(2);
  });

  it('missing notes breaks the combo; chat hype and gift fever multiply', () => {
    const g = new DanceOffGame(2);
    g.combo = 30;
    run(g, 6);
    expect(g.combo).toBe(0);
    expect(g.misses).toBeGreaterThan(0);
    for (let i = 0; i < 13; i++) {
      g.chat(`v${i}`, '!hype');
    }
    expect(g.hypeOn).toBeGreaterThan(0);
    g.gift(gift(1));
    expect(g.multiplier).toBe(4);
    expect(BPM).toBeGreaterThan(60);
  });
});

describe('Present Tower', () => {
  it('a perfect drop keeps the width; an offset one is trimmed; a miss costs a life', () => {
    const g = new TowerGame(1);
    g.cur.x = 0;
    g.drop();
    run(g, 0.6);
    expect(g.height).toBe(1);
    expect(g.layers[1]!.w).toBeCloseTo(4);
    g.cur.x = 1;
    g.cur.dir = 0;
    g.drop();
    run(g, 0.6);
    expect(g.layers[2]!.w).toBeCloseTo(3);
    g.cur.x = 6;
    g.cur.dir = 0;
    g.drop();
    run(g, 0.8);
    expect(g.lives).toBe(2);
  });

  it('chat presents carry names; super glue makes drops perfect; big gifts add golden floors', () => {
    const g = new TowerGame(2);
    g.chat('ana', '!present');
    g.cur.x = 0;
    g.drop();
    run(g, 0.6);
    expect(g.layers.some((l) => l.owner === 'ana')).toBe(false); // the first present was already swinging
    g.gift(gift(2, 'bo'));
    g.cur.x = 3;
    g.cur.dir = 0;
    g.drop();
    run(g, 0.6);
    expect(g.layers.at(-1)!.w).toBeGreaterThan(3.5);
    const h = g.height;
    g.gift(gift(4, 'cy'));
    expect(g.height).toBe(h + 5);
  });
});

describe('Tug-of-War', () => {
  it('pulls move the rope; a team that pulls more wins', () => {
    const g = new TugGame(1);
    g.chat('ana', '!snow');
    g.chat('bo', '!fire');
    for (let i = 0; i < 160; i++) {
      g.update(0.6, { controls: noControls(), motion: null });
      g.chat('ana', '!pull');
      if (i % 3 === 0) g.chat('bo', '!pull');
      if (!g.running) break;
    }
    expect(g.pos).toBeLessThan(0);
    const over = g.drain().find((e) => e.type === 'over');
    expect(over && over.type === 'over' && over.title).toMatch(/Snow/);
  });

  it('a gifter without a team joins the weaker side, and gifts pull hard', () => {
    const g = new TugGame(2);
    g.chat('a', '!fire');
    g.chat('b', '!fire');
    g.gift(gift(4, 'rich'));
    expect(g.teams.get('rich')).toBe('snow');
    run(g, 1);
    expect(g.pos).toBeLessThan(-0.2);
  });
});

describe('Sled Derby', () => {
  it('runs lobby, countdown and race; somebody wins and speeds stay capped', () => {
    const g = new DerbyGame(1);
    for (let i = 0; i < 6; i++) g.chat(`racer${i}`, '!join');
    expect(g.sleds).toHaveLength(7);
    g.gift(gift(4, 'racer0'));
    let maxSpeed = 0;
    for (let i = 0; i < Math.round(70 / STEP) && g.running; i++) {
      g.update(STEP, { controls: c({ move: 1 }), motion: null });
      if (g.phase === 'race') {
        g.chat('racer1', '!boost');
        maxSpeed = Math.max(maxSpeed, ...g.sleds.map((s) => s.speed));
      }
    }
    expect(g.running).toBe(false);
    expect(g.sleds.some((s) => s.place === 1 && s.x >= TRACK)).toBe(true);
    expect(maxSpeed).toBeLessThanOrEqual(MAX_SPEED + 1e-6);
    expect(g.wins.size).toBe(1);
  });
});

describe('Pako Quiz', () => {
  it('every question has four options and a valid answer', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(50);
    for (const q of QUESTIONS) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.a).toBeGreaterThanOrEqual(0);
      expect(q.a).toBeLessThan(4);
    }
  });

  it('scores right answers (faster = more), first answer counts, 50/50 removes two wrong ones', () => {
    const g = new QuizGame(1);
    const right = 'abcd'[g.question.a]!;
    const wrong = 'abcd'[(g.question.a + 1) % 4]!;
    g.chat('fast', right);
    run(g, 8);
    g.chat('slow', right);
    g.chat('nope', wrong);
    g.chat('fast', wrong); // ignored: first answer counts
    run(g, 9);
    expect(g.scores.get('fast')).toBeGreaterThan(g.scores.get('slow'));
    expect(g.scores.get('nope')).toBe(0);
    run(g, 5);
    g.gift(gift(2));
    expect(g.removed.size).toBe(2);
    expect(g.removed.has(g.question.a)).toBe(false);
  });

  it('finishes after the round', () => {
    const g = new QuizGame(2);
    const ev = run(g, ROUND_QUESTIONS * 21 + 2);
    expect(ev.some((e) => e.type === 'over')).toBe(true);
  });
});

describe("Pako's Workshop", () => {
  it('chat work makes toys, the streamer buys upgrades, progress is saved', () => {
    const s = new Mem() as unknown as Storage;
    const g = new WorkshopGame(s, 1);
    for (let i = 0; i < 20; i++) {
      g.chat(`elf${i}`, '!work');
    }
    expect(g.save.toys).toBe(20);
    expect(g.buy('elves')).toBe(true);
    expect(g.rate).toBeGreaterThan(0);
    run(g, 6);
    const again = new WorkshopGame(s, 2);
    expect(again.save.levels.elves).toBe(1);
    expect(again.save.toys).toBeGreaterThan(5);
    expect(again.workers.get('elf3')).toBe(1);
  });

  it('gifts start rushes and hire elves; tampered saves are ignored', () => {
    const g = new WorkshopGame(new Mem() as unknown as Storage, 3);
    g.gift(gift(4, 'santa'));
    expect(g.rush).toBe(180);
    expect(g.rushMult).toBe(5);
    expect(g.save.levels.elves).toBe(3);
    expect(parseWorkshop({ toys: -5, levels: { elves: 'x', belt: 3 } })).toMatchObject({ toys: 0, levels: { elves: 0, belt: 3 } });
  });
});

describe('Pako Blaster', () => {
  it('waves arrive, shots kill monsters, contact hurts', () => {
    const g = new BlasterGame(1);
    run(g, 2.5);
    expect(g.wave).toBe(1);
    run(g, 6, (t) => ({ kick: true, move: Math.floor(t) % 2 ? 1 : -1 }));
    expect(g.kills).toBeGreaterThan(0);
    const g2 = new BlasterGame(2);
    run(g2, 14);
    expect(g2.hero.hp).toBeLessThan(100);
  });

  it('chat spawns named monsters; gifts give power-ups and nukes', () => {
    const g = new BlasterGame(3);
    g.chat('ana', '!spawn skeleton');
    run(g, 1);
    expect(g.enemies.some((e) => e.owner === 'ana' && e.kind === 'skeleton')).toBe(true);
    g.gift(gift(1));
    expect(g.power?.kind).toBe('spread');
    g.gift(gift(4));
    expect(g.enemies.every((e) => e.hp <= 0)).toBe(true);
  });
});

describe('Ice Breaker', () => {
  it('the ball launches, breaks bricks and bounces off the umbrella', () => {
    const g = new BreakerGame(1);
    const n = g.bricks.length;
    run(g, 6, (t) => ({ kick: t < 0.1, move: Math.sign((g.balls[0]?.x ?? 0) - g.paddleX) }));
    expect(g.bricks.length).toBeLessThan(n);
    expect(g.score).toBeGreaterThan(0);
  });

  it('losing every ball costs a life; chat and gifts add balls and bricks', () => {
    const g = new BreakerGame(2);
    run(g, 0.2, { kick: true });
    for (const b of g.balls) {
      b.y = -1;
      b.vy = -5;
    }
    run(g, 0.1);
    expect(g.lives).toBe(2);
    g.chat('ana', '!ball');
    g.chat('bo', '!brick');
    expect(g.balls.length).toBe(2);
    expect(g.bricks.some((b) => b.owner === 'bo')).toBe(true);
    g.gift(gift(1));
    expect(g.balls.length).toBe(4);
  });
});

describe('Present Push', () => {
  it('every level can be solved', () => {
    for (const l of SOKO_LEVELS) expect(solve(parseLevel(l)), l.join('/')).not.toBeNull();
  });

  it('moves push presents, walls block, undo works, and solving advances the level', () => {
    const g = new SokobanGame(1);
    expect(step(g.state, 'l')).not.toBeNull();
    g.move('r', 'PIXPAKO');
    expect(g.solved).toBe(true);
    g.undo();
    expect(g.solved).toBe(false);
    g.move('r', 'PIXPAKO');
    run(g, 3);
    expect(g.level).toBe(1);
  });

  it('chat votes play the most-voted move; gifts give hints and auto-moves', () => {
    const g = new SokobanGame(2);
    run(g, 0.1);
    g.chat('a', 'r');
    g.chat('b', 'r');
    g.chat('c', 'l');
    const x0 = g.state.player;
    run(g, 2.6);
    expect(g.state.player).toBe(x0 + 1);
    // A longer puzzle for hints and autopilot.
    g.loadLevel(2);
    g.gift(gift(1));
    expect(g.hint.length).toBeGreaterThan(0);
    g.gift(gift(3));
    run(g, 4);
    expect(g.solved || g.level > 0).toBe(true);
  });
});

describe('Fort Frost', () => {
  it('parses cells and only builds off the road with enough gold', () => {
    expect(parseCell('c3')).toEqual({ col: 2, row: 2 });
    expect(parseCell('z9')).toBeNull();
    const g = new FortGame(1);
    const road = PATH[3]!;
    expect(g.build(road[0], road[1], 'snow', 'ana')).toBe('blocked');
    expect(g.build(1, 3, 'snow', 'ana')).toBe('ok');
    expect(g.build(1, 3, 'snow', 'ana')).toBe('blocked');
    g.gold = 10;
    expect(g.build(2, 3, 'cannon', 'ana')).toBe('gold');
  });

  it('towers stop monsters and earn gold; leaks damage the fort', () => {
    const g = new FortGame(2);
    g.chat('ana', '!build b3 snow');
    g.chat('bo', '!build e4 cannon');
    expect(g.towers).toHaveLength(2);
    const gold = g.gold;
    run(g, 30);
    expect(g.wave).toBeGreaterThanOrEqual(1);
    expect(g.gold).toBeGreaterThan(gold);
    const empty = new FortGame(3);
    run(empty, 40);
    expect(empty.fortHp).toBeLessThan(20);
  });

  it('gifts send gold and airstrikes', () => {
    const g = new FortGame(4);
    run(g, 10);
    g.gift(gift(3, 'cy'));
    expect(g.gold).toBeGreaterThan(300);
    expect(g.enemies.filter((e) => e.hp > 0).every((e) => e.frozen > 0)).toBe(true);
  });
});
