import { BlasterGame } from './games/blaster';
import { BreakerGame } from './games/breaker';
import { DanceOffGame } from './games/danceoff';
import { DerbyGame } from './games/derby';
import { FortGame } from './games/fort';
import { QuizGame } from './games/quiz';
import { RaidGame } from './games/raid';
import { ShowdownGame } from './games/showdown';
import { SokobanGame } from './games/sokoban';
import { TowerGame } from './games/tower';
import { TugGame } from './games/tug';
import { WorkshopGame } from './games/workshop';
import type { ArcadeGame, ArcadeGameInfo } from './types';

export interface ArcadeEntry {
  info: ArcadeGameInfo;
  create: () => ArcadeGame;
}

const make = <T extends ArcadeGame>(G: new () => T): ArcadeEntry => {
  let info: ArcadeGameInfo | null = null;
  return {
    get info() {
      info ??= new G().info;
      return info;
    },
    create: () => new G(),
  };
};

/** The PIXPAKO Arcade lineup, in the order shown on the game picker. */
export const ARCADE: readonly ArcadeEntry[] = [
  make(RaidGame),
  make(ShowdownGame),
  make(BlasterGame),
  make(FortGame),
  make(TugGame),
  make(TowerGame),
  make(DanceOffGame),
  make(DerbyGame),
  make(QuizGame),
  make(BreakerGame),
  make(SokobanGame),
  make(WorkshopGame),
];

export const arcadeById = (id: string): ArcadeEntry | undefined => ARCADE.find((g) => g.info.id === id);
