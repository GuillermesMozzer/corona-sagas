import type { DifficultyId } from '../types';

export const HORDE_ROWS = 8; // 8 horizontal lanes to defend (PvZ / Fort Commander style)
export const HORDE_COLS = 12; // 12 horizontal columns -> optimal widescreen 16:9 battlefield
export const HORDE_TOTAL_WAVES = 10; // 10 waves per island/stage
export const HORDE_WAVE_INTERVAL = 40; // 40 seconds between waves
export const HORDE_STORAGE_KEY = 'corona_horde_progress_v1';

export type HordeUnitType =
  | 'farmer'
  | 'builder'
  | 'archer'
  | 'spearman'
  | 'swordsman'
  | 'wall';

export type HordeEnemyType =
  | 'draugr'
  | 'runner'
  | 'shield'
  | 'ranger'
  | 'brute'
  | 'boss';

export interface HordeResourceCost {
  gold: number;
  wood: number;
  stone: number;
}

export interface HordeUnitDef {
  type: HordeUnitType;
  hotkey: string;
  namePt: string;
  nameEn: string;
  nameEs: string;
  shortRolePt: string;
  shortRoleEn: string;
  shortRoleEs: string;
  cost: HordeResourceCost;
  cooldown: number; // seconds between hires
  maxHp: number;
  damage: number;
  rangeCols: number; // 0 = economy/wall, 1 = swordsman, 3 = spearman, 12 = archer
  attackCooldown: number; // seconds
  pierceCount: number; // enemies hit per strike
  farmInterval: number; // seconds (farmer / builder)
  farmGold: number;
  farmWood: number;
  farmStone: number;
  accentColor: string;
}

export const HORDE_UNIT_ORDER: HordeUnitType[] = [
  'farmer',
  'builder',
  'archer',
  'spearman',
  'swordsman',
  'wall',
];

export const HORDE_UNIT_DEFS: Record<HordeUnitType, HordeUnitDef> = {
  farmer: {
    type: 'farmer',
    hotkey: '1',
    namePt: 'Fazendeiro',
    nameEn: 'Farmer',
    nameEs: 'Granjero',
    shortRolePt: '+8 Moedas',
    shortRoleEn: '+8 Gold',
    shortRoleEs: '+8 Monedas',
    cost: { gold: 15, wood: 0, stone: 0 },
    cooldown: 3.5,
    maxHp: 60,
    damage: 0,
    rangeCols: 0,
    attackCooldown: 0,
    pierceCount: 0,
    farmInterval: 6.5,
    farmGold: 8,
    farmWood: 0,
    farmStone: 0,
    accentColor: '#f7c948',
  },
  builder: {
    type: 'builder',
    hotkey: '2',
    namePt: 'Pedreiro',
    nameEn: 'Mason',
    nameEs: 'Cantero',
    shortRolePt: '+6 Mad/+4 Ped',
    shortRoleEn: '+6 Wd/+4 St',
    shortRoleEs: '+6 Mad/+4 Pie',
    cost: { gold: 20, wood: 0, stone: 0 },
    cooldown: 4.0,
    maxHp: 75,
    damage: 0,
    rangeCols: 0,
    attackCooldown: 0,
    pierceCount: 0,
    farmInterval: 7.0,
    farmGold: 0,
    farmWood: 6,
    farmStone: 4,
    accentColor: '#d99a56',
  },
  archer: {
    type: 'archer',
    hotkey: '3',
    namePt: 'Arqueiro',
    nameEn: 'Archer',
    nameEs: 'Arquero',
    shortRolePt: 'Alcance Total',
    shortRoleEn: 'Full Lane',
    shortRoleEs: 'Todo el Mapa',
    cost: { gold: 25, wood: 10, stone: 0 },
    cooldown: 3.0,
    maxHp: 68,
    damage: 17,
    rangeCols: 12,
    attackCooldown: 1.12,
    pierceCount: 1,
    farmInterval: 0,
    farmGold: 0,
    farmWood: 0,
    farmStone: 0,
    accentColor: '#7be39b',
  },
  spearman: {
    type: 'spearman',
    hotkey: '4',
    namePt: 'Lanceiro',
    nameEn: 'Spearman',
    nameEs: 'Lancero',
    shortRolePt: 'Até 3 Casas',
    shortRoleEn: '3-Tile Reach',
    shortRoleEs: 'Hasta 3 Cas.',
    cost: { gold: 30, wood: 10, stone: 5 },
    cooldown: 4.0,
    maxHp: 145,
    damage: 28,
    rangeCols: 3,
    attackCooldown: 1.18,
    pierceCount: 2,
    farmInterval: 0,
    farmGold: 0,
    farmWood: 0,
    farmStone: 0,
    accentColor: '#69c8ff',
  },
  swordsman: {
    type: 'swordsman',
    hotkey: '5',
    namePt: 'Espadachim',
    nameEn: 'Swordsman',
    nameEs: 'Espadachín',
    shortRolePt: '1 Casa · Forte',
    shortRoleEn: '1 Tile · Heavy',
    shortRoleEs: '1 Cas. · Fuerte',
    cost: { gold: 35, wood: 5, stone: 12 },
    cooldown: 4.5,
    maxHp: 260,
    damage: 48,
    rangeCols: 1,
    attackCooldown: 1.05,
    pierceCount: 1,
    farmInterval: 0,
    farmGold: 0,
    farmWood: 0,
    farmStone: 0,
    accentColor: '#ff7854',
  },
  wall: {
    type: 'wall',
    hotkey: '6',
    namePt: 'Paliçada',
    nameEn: 'Palisade',
    nameEs: 'Empalizada',
    shortRolePt: 'Bloqueio',
    shortRoleEn: 'Wall Tank',
    shortRoleEs: 'Muro',
    cost: { gold: 10, wood: 15, stone: 15 },
    cooldown: 5.5,
    maxHp: 460,
    damage: 0,
    rangeCols: 0,
    attackCooldown: 0,
    pierceCount: 0,
    farmInterval: 0,
    farmGold: 0,
    farmWood: 0,
    farmStone: 0,
    accentColor: '#a6b8c9',
  },
};

export interface HordeUnit {
  id: number;
  type: HordeUnitType;
  row: number; // 0..7
  col: number; // 0..11
  level: 1 | 2 | 3;
  hp: number;
  maxHp: number;
  attackTimer: number;
  farmTimer: number;
  animTime: number;
  attackFlash: number; // >0 while swinging/shooting
  hitFlash: number;
}

export interface HordeEnemy {
  id: number;
  type: HordeEnemyType;
  row: number; // 0..7
  x: number; // continuous grid X in [0 .. HORDE_COLS + 0.8]
  hp: number;
  maxHp: number;
  speed: number; // tiles per second
  damage: number;
  attackCooldown: number;
  attackTimer: number;
  rangeCols: number; // 0.35 for melee, 4.0 for ranger
  rewardGold: number;
  animTime: number;
  hitFlash: number;
  attackFlash: number;
  engagedUnitId: number | null;
}

export interface HordeProjectile {
  id: number;
  fromEnemy: boolean;
  kind: 'arrow' | 'spear_wave' | 'dark_bolt';
  row: number;
  x: number;
  vx: number;
  damage: number;
  maxX?: number;
  hitIds?: number[];
  life: number;
}

export interface HordeFloatText {
  id: number;
  x: number; // grid x (0..12)
  y: number; // grid row (0..8)
  text: string;
  color: string;
  timer: number;
  maxTimer: number;
}

export interface HordeParticle {
  x: number; // grid x
  y: number; // grid row
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

export interface HordeQueuedSpawn {
  delay: number; // seconds from wave start
  type: HordeEnemyType;
  row: number;
}

export type HordePhase = 'prep' | 'wave' | 'victory' | 'defeat';

export interface HordeState {
  islandId: number; // 1..9
  difficulty: DifficultyId;
  phase: HordePhase;
  paused: boolean;
  speedMult: 1 | 2;
  elapsed: number;

  // Kingdom defense (left side)
  kingdomHp: number;
  kingdomMaxHp: number;
  kingdomHitFlash: number;
  screenShake: number;

  // Resources
  gold: number;
  wood: number;
  stone: number;

  // Waves (1..10)
  wave: number; // 0 before wave 1 starts, then 1..10
  totalWaves: number;
  nextWaveTimer: number; // 40s countdown between waves
  waveElapsed: number;
  spawnQueue: HordeQueuedSpawn[];
  waveBannerText: string;
  waveBannerTimer: number;

  // Entities
  nextId: number;
  units: HordeUnit[];
  enemies: HordeEnemy[];
  projectiles: HordeProjectile[];
  floatTexts: HordeFloatText[];
  particles: HordeParticle[];
  kills: number;

  // Card cooldowns
  cooldowns: Record<HordeUnitType, number>;

  // Selection & hover
  selectedTool: HordeUnitType | 'remove' | null;
  selectedUnitId: number | null;
  hoverCell: { row: number; col: number } | null;
  statusMsg: string;
  statusMsgTimer: number;
}

export interface HordeProgressData {
  maxUnlockedIsland: number; // 1..9
  completedIslands: Record<number, { stars: number; bestHpPct: number }>;
}

export function loadHordeProgress(): HordeProgressData {
  const fallback: HordeProgressData = { maxUnlockedIsland: 1, completedIslands: {} };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(HORDE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HordeProgressData>;
    return {
      maxUnlockedIsland: Math.max(1, Math.min(9, Math.round(Number(parsed.maxUnlockedIsland) || 1))),
      completedIslands: parsed.completedIslands && typeof parsed.completedIslands === 'object' ? parsed.completedIslands : {},
    };
  } catch {
    return fallback;
  }
}

export function saveHordeProgress(data: HordeProgressData): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(HORDE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

export function getHordeUpgradeCost(type: HordeUnitType, currentLevel: 1 | 2 | 3): HordeResourceCost | null {
  if (currentLevel >= 3) return null;
  const base = HORDE_UNIT_DEFS[type].cost;
  const mult = currentLevel === 1 ? 1.35 : 2.1;
  return {
    gold: Math.max(15, Math.round(base.gold * mult)),
    wood: Math.max(8, Math.round((base.wood + 6) * mult)),
    stone: Math.max(6, Math.round((base.stone + 5) * mult)),
  };
}
