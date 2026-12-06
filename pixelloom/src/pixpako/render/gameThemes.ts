import type { Ridge } from './backdrop';
import type { ParticleShape } from './particles';
import type { SurfaceKind } from './surfaces';

/**
 * A world look for each arcade game: sky gradient, mountains, floor, lighting and particles.
 * The page around the game stays black and white; the games themselves are vibrant, and each
 * one matches its card art in the menu. Dark mode uses the same palette at night (darker sky,
 * dimmer light), so the identity of each game survives the theme switch.
 */
export interface GameTheme {
  /** Sky from the top of the screen down to the horizon (3 stops). Fog uses the horizon. */
  sky: readonly [string, string, string];
  /** Far and near mountain layers. */
  far: string;
  near: string;
  /** Arena floor and its top edge. */
  floor: string;
  cap: string;
  /** Key light, hemisphere sky and ground light. */
  sun: string;
  hemiSky: string;
  hemiGround: string;
  /** Particle colours (snow, confetti, embers, stars...), picked at random per particle. */
  particles: readonly string[];
  /** Particle fall speed multiplier; negative rises (embers, bubbles). */
  fall: number;
  /** Particle size in metres. */
  size: number;
  /** The game's accent colour (menu card glow, pop-ups). */
  accent: string;
  /** Detail maps on the arena floor (bumps and roughness; see surfaces.ts). None when unset. */
  surface?: SurfaceKind;
  /** Shape of the ambient particles (flakes when unset). */
  shape?: ParticleShape;
  /** Mountain silhouette in the backdrop (peaks when unset). */
  ridge?: Ridge;
}

const SNOW = ['#ffffff'];

export const GAME_THEMES: Readonly<Record<string, GameTheme>> = Object.freeze({
  // Krampus Raid: a blood-red sunset with rising embers.
  raid: {
    sky: ['#1a0610', '#7a1236', '#ff8a3d'],
    far: '#5a1030',
    near: '#2e0a1c',
    floor: '#241018',
    cap: '#ffd6c2',
    sun: '#ffb27a',
    hemiSky: '#ff9a6b',
    hemiGround: '#3b0d1e',
    particles: ['#ffb703', '#ff7b00', '#ffd166', '#ff4d6d'],
    fall: -0.55,
    size: 0.08,
    accent: '#ff6b3d',
    surface: 'rock',
    ridge: 'spires',
    shape: 'ember',
  },
  // Snowball Showdown: a crisp, bright winter noon.
  showdown: {
    sky: ['#1c5fd4', '#4dabf7', '#e7f5ff'],
    far: '#a5d8ff',
    near: '#74c0fc',
    floor: '#dbe9f7',
    cap: '#ffffff',
    sun: '#ffffff',
    hemiSky: '#cfe8ff',
    hemiGround: '#5b7fa6',
    particles: SNOW,
    fall: 1,
    size: 0.1,
    accent: '#4dabf7',
    surface: 'snow',
    ridge: 'peaks',
    shape: 'flake',
  },
  // Pako Blaster: synthwave night with neon stars.
  blaster: {
    sky: ['#0a0021', '#3b0f6e', '#ff4fa3'],
    far: '#5b2a9e',
    near: '#2a0e57',
    floor: '#140a2e',
    cap: '#66d9e8',
    sun: '#a5b4ff',
    hemiSky: '#ff6ec7',
    hemiGround: '#1b0b3a',
    particles: ['#66d9e8', '#ff6ec7', '#b197fc', '#ffffff'],
    fall: 0.35,
    size: 0.07,
    accent: '#ff4fa3',
    surface: 'ice',
    ridge: 'mesas',
    shape: 'spark',
  },
  // Fort Frost: a teal winter dusk.
  fort: {
    sky: ['#062a40', '#0f6e8c', '#9ee7ff'],
    far: '#3d8fb0',
    near: '#1f6382',
    floor: '#cfe6f2',
    cap: '#ffffff',
    sun: '#dff6ff',
    hemiSky: '#9ee7ff',
    hemiGround: '#1d4b63',
    particles: SNOW,
    fall: 0.9,
    size: 0.09,
    accent: '#3bc9db',
    surface: 'snow',
    ridge: 'peaks',
    shape: 'flake',
  },
  // Tug-of-War: a stadium split between Team Snow blue and Team Fire red.
  tug: {
    sky: ['#1c3fa8', '#7d4bd6', '#ff7a6b'],
    far: '#6a4bc4',
    near: '#3b2f8f',
    floor: '#2a2350',
    cap: '#ffe3e0',
    sun: '#fff1e6',
    hemiSky: '#ffb3a7',
    hemiGround: '#1f2a6b',
    particles: ['#4dabf7', '#ff6b6b', '#ffffff'],
    fall: 0.6,
    size: 0.08,
    accent: '#ff6b6b',
    surface: 'wood',
    ridge: 'hills',
    shape: 'confetti',
  },
  // Present Tower: golden-hour candy sky with confetti.
  tower: {
    sky: ['#c2255c', '#f76707', '#ffe066'],
    far: '#f08c00',
    near: '#d9480f',
    floor: '#7a2e12',
    cap: '#fff3bf',
    sun: '#fff0c2',
    hemiSky: '#ffd8a8',
    hemiGround: '#7a2e12',
    particles: ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2', '#ffffff'],
    fall: 0.55,
    size: 0.11,
    accent: '#f59f00',
    surface: 'wood',
    ridge: 'hills',
    shape: 'confetti',
  },
  // Dance-Off: a disco club under purple and pink lights.
  danceoff: {
    sky: ['#12002e', '#5f3dc4', '#f06595'],
    far: '#7048e8',
    near: '#3b1d8f',
    floor: '#1a0b3d',
    cap: '#ffd43b',
    sun: '#f3d9fa',
    hemiSky: '#f783ac',
    hemiGround: '#24104d',
    particles: ['#ffd43b', '#f783ac', '#63e6be', '#74c0fc', '#ffffff'],
    fall: 0.4,
    size: 0.12,
    accent: '#f06595',
    surface: 'ice',
    ridge: 'mesas',
    shape: 'confetti',
  },
  // Sled Derby: an aurora over a frozen mountain pass.
  derby: {
    sky: ['#041b2d', '#0b7285', '#63e6be'],
    far: '#1c7c7d',
    near: '#0d4f5c',
    floor: '#d3f9f5',
    cap: '#ffffff',
    sun: '#e3fafc',
    hemiSky: '#96f2d7',
    hemiGround: '#0b3a46',
    particles: SNOW,
    fall: 1.2,
    size: 0.09,
    accent: '#20c997',
    surface: 'ice',
    ridge: 'peaks',
    shape: 'spark',
  },
  // Pako Quiz: a game-show stage in violet and blue.
  quiz: {
    sky: ['#0c2a6b', '#5f3dc4', '#e599f7'],
    far: '#7c5ce0',
    near: '#4527a0',
    floor: '#21124d',
    cap: '#ffe066',
    sun: '#f3f0ff',
    hemiSky: '#d0bfff',
    hemiGround: '#1c1050',
    particles: ['#ffe066', '#ffffff', '#e599f7'],
    fall: 0.25,
    size: 0.07,
    accent: '#7048e8',
    surface: 'wood',
    ridge: 'mesas',
    shape: 'confetti',
  },
  // Ice Breaker: a sunlit glacier cave in aqua.
  breaker: {
    sky: ['#05506b', '#15aabf', '#e3fafc'],
    far: '#66d9e8',
    near: '#22b8cf',
    floor: '#0b5b6e',
    cap: '#e3fafc',
    sun: '#ffffff',
    hemiSky: '#c5f6fa',
    hemiGround: '#0b4a5a',
    particles: ['#ffffff', '#c5f6fa', '#99e9f2'],
    fall: 0.5,
    size: 0.07,
    accent: '#15aabf',
    surface: 'ice',
    ridge: 'spires',
    shape: 'flake',
  },
  // Present Push: a spring meadow with drifting petals.
  sokoban: {
    sky: ['#3d7a1a', '#94d82d', '#fff9db'],
    far: '#a9e34b',
    near: '#74b816',
    floor: '#e9f5c9',
    cap: '#ffffff',
    sun: '#fffbe6',
    hemiSky: '#fff3bf',
    hemiGround: '#5c940d',
    particles: ['#ffc9de', '#ffffff', '#fff3bf'],
    fall: 0.35,
    size: 0.08,
    accent: '#82c91e',
    surface: 'snow',
    ridge: 'hills',
    shape: 'confetti',
  },
  // Pako's Workshop: a warm, cozy workshop evening.
  workshop: {
    sky: ['#0f3d24', '#2b8a3e', '#ffe8a3'],
    far: '#40916c',
    near: '#1f6b45',
    floor: '#5c3d1e',
    cap: '#fff3bf',
    sun: '#ffe8b3',
    hemiSky: '#ffe8a3',
    hemiGround: '#2a3b1f',
    particles: ['#ffe8a3', '#ffffff', '#ffd43b'],
    fall: 0.7,
    size: 0.08,
    accent: '#40c057',
    surface: 'wood',
    ridge: 'hills',
    shape: 'flake',
  },
});
