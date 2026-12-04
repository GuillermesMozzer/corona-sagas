import { sound } from '../audio/sound';
import { getLanguage, t } from '../i18n/translations';
import { markTutorialCompleted, saveCampaign } from '../storage/saveSystem';
import {
  applyClashCoinPayment,
  computeClashSpecialPrompt,
  stepKingdomClashMechanics,
  stepValhallaLobby,
} from './kingdomClash';
import {
  BELL_COST,
  BOAT_BUILD_COST,
  BOAT_SAIL_COST,
  DOCK_BUILD_COST,
  getButtonScale,
  getCenterX,
  getDifficultyConfig,
  getGroundScreenY,
  getWorldWidth,
  GROUND_Y,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAX_CREW_PER_CLASS,
  MAX_KINGDOM_LEVEL,
  type ArcherTower,
  type BaseStorageResourceKind,
  type BuilderTaskKind,
  type Coin,
  type CommandMode,
  type DroppedResource,
  type Elder,
  type ElderId,
  type ElementalStaffId,
  type Enemy,
  type EnemyKind,
  type FloatingPrompt,
  type FlyingCoin,
  type InputState,
  type Monarch,
  type Particle,
  type PreciousMetalId,
  type PromptTargetType,
  type ResourceCost,
  type ResourceShakeKey,
  type ResourceSize,
  type Season,
  type SpiritAdviceTopic,
  type SpiritAdvisorBaseline,
  type SpiritAdvisorState,
  type StorageResourceKind,
  type StorageWarehouse,
  type ToolShopKind,
  type Villager,
  type VillagerRole,
  type Wall,
  type WorldState,
} from '../types';
import {
  ARMOR_DEFS,
  computeArmorBonuses,
  ELEMENTAL_STAFF_ORDER,
  ELEMENTAL_STAFF_RECIPES,
  ELEMENTAL_STONE_DEFS,
  getIslandArmorSlot,
  getIslandMetalId,
  getTierMaterialPalette,
  PRECIOUS_METALS,
  WEAPON_DEFS,
} from '../world/arsenal';
import { canElderLeaveWalls, createDefaultElders, ELDER_DEFS, ELDER_ORDER } from '../world/elders';
import {
  createDefaultPreciousMine,
  createDefaultStaffAltars,
  createDefaultWarehouses,
  createDefaultWeaponShrine,
  createDefaultYggdrasilTree,
  generateIslandSnapshot,
  heightForTreeSize,
  sizeFromVariant,
} from '../world/initWorld';
import { getIslandDef, getIslandMapNode } from '../world/islands';
import { GOD_DEFS, MOUNT_DEFS } from '../world/mountsAndGods';

export const BREWERY_BUILD_COST: ResourceCost = { coins: 15, wood: 10, stone: 10, iron: 0 };
export const BREWERY_BEER_COST = 4;
export const BREWERY_MAX_BEERS = 4;

export interface SeasonModifiers {
  farm: number;
  animal: number;
  tree: number;
  rock: number;
  hasBerries: boolean;
}

export function getSeasonForDay(day: number): Season {
  // Realistic chronological seasonal cycle (15 days each): Spring -> Summer -> Autumn -> Winter
  const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'];
  const idx = Math.floor((Math.max(1, day) - 1) / 15) % 4;
  return seasons[idx];
}

export function getSeasonLabel(season: Season = 'spring'): string {
  switch (season) {
    case 'spring':
      return 'PRIMAVERA';
    case 'summer':
      return 'VERÃO';
    case 'autumn':
      return 'OUTONO';
    case 'winter':
      return 'INVERNO';
  }
}

export function getSeasonModifiers(season: Season = 'spring'): SeasonModifiers {
  switch (season) {
    case 'spring':
      return { farm: 1.55, animal: 1.5, tree: 1.5, rock: 1.0, hasBerries: true };
    case 'summer':
      return { farm: 1.1, animal: 1.55, tree: 1.5, rock: 0.75, hasBerries: false };
    case 'autumn':
      return { farm: 0.5, animal: 1.45, tree: 1.5, rock: 1.0, hasBerries: false };
    case 'winter':
      return { farm: 0, animal: 0.25, tree: 0.4, rock: 0.45, hasBerries: true };
  }
}

/**
 * Progressive economy tightening starting from Island 2 so each island takes ~30 minutes of strategic play.
 */
export function getIslandCoinDifficultyMult(islandId: number): number {
  if (islandId <= 1) return 1.0;
  return Math.max(0.42, 1.0 - (islandId - 1) * 0.11);
}

export interface RockHarvestSpec {
  stone: number;
  time: number; // seconds for 1 builder
  coins: number;
  sizeKey: 'size_s' | 'size_m' | 'size_l';
}

export interface TreeHarvestSpec {
  wood: number;
  time: number; // seconds for 1 builder
  coins: number;
  sizeKey: 'size_s' | 'size_m' | 'size_l';
}

export function getRockSpec(size: ResourceSize): RockHarvestSpec {
  if (size === 'small') return { stone: 5, time: 30, coins: 2, sizeKey: 'size_s' };
  if (size === 'medium') return { stone: 7, time: 45, coins: 3, sizeKey: 'size_m' };
  return { stone: 15, time: 90, coins: 5, sizeKey: 'size_l' };
}

export function getTreeSpec(size: ResourceSize): TreeHarvestSpec {
  if (size === 'small') return { wood: 4, time: 20, coins: 2, sizeKey: 'size_s' };
  if (size === 'medium') return { wood: 7, time: 35, coins: 3, sizeKey: 'size_m' };
  return { wood: 12, time: 60, coins: 4, sizeKey: 'size_l' };
}

export function getBankerDailyRatePct(hallLevel: number): number {
  if (hallLevel <= 0) return 0;
  return Math.max(1, Math.min(MAX_KINGDOM_LEVEL, hallLevel));
}

export function isConstructionBuffActive(w: WorldState): boolean {
  return w.islandBuffs.some((b) => b.kind === 'construction' && b.active);
}

export function isForgeBuffActive(w: WorldState): boolean {
  return w.islandBuffs.some((b) => b.kind === 'forge' && b.active);
}

export function getIslandMaxKingdomLevel(w: WorldState): number {
  if (w.currentIsland <= 1) return 2;
  let unlockedTiers = 0;
  for (const isl of w.islands) {
    if (isl.id < 2) continue;
    const isCur = isl.id === w.currentIsland;
    const hasCon = isCur ? isConstructionBuffActive(w) : Boolean(isl.constructionBuff);
    const hasFrg = isCur ? isForgeBuffActive(w) : Boolean(isl.forgeBuff);
    if (hasCon && hasFrg) unlockedTiers += 1;
  }
  return Math.min(MAX_KINGDOM_LEVEL, 2 + unlockedTiers);
}

export function isShopUnlocked(w: WorldState, kind: ToolShopKind): boolean {
  if (w.hall.level < 1) return false;
  if (kind === 'hammer' || kind === 'bow' || kind === 'spear') return true;
  if (kind === 'seed') return w.hall.level >= 2;
  if (kind === 'sword') return w.hall.level >= 2 || (w.currentIsland >= 3 && w.thorActivated);
  return false;
}

export function isFarmsUnlocked(w: WorldState): boolean {
  return w.hall.level >= 2;
}

export function getFarmMaxFarmers(level: number): number {
  if (level <= 0) return 0;
  return 2 + Math.min(MAX_KINGDOM_LEVEL, level); // Lv1: 3 .. Lv10: 12
}

export function getFarmStorageCap(level: number): number {
  if (level <= 0) return 0;
  return Math.min(MAX_KINGDOM_LEVEL, level) * 12; // Lv1: 12 .. Lv10: 120
}

export function getTowerArcherCap(level: number): number {
  if (level <= 0) return 0;
  return Math.min(4, 1 + Math.floor((level - 1) / 3)); // Lv1-3: 1, Lv4-6: 2, Lv7-9: 3, Lv10: 4
}

export function getTowerHeight(level: number): number {
  if (level <= 0) return 0;
  return 26 + Math.min(MAX_KINGDOM_LEVEL, level) * 4; // 30px at Lv1 -> 66px at Lv10
}

export function getWallHeight(level: number): number {
  if (level <= 0) return 0;
  return 20 + Math.min(MAX_KINGDOM_LEVEL, level) * 3; // 23px at Lv1 -> 50px at Lv10
}

export function getHallUpgradeResourceCost(level: number, currentIsland: number): ResourceCost {
  if (level >= MAX_KINGDOM_LEVEL) return { coins: 0, wood: 0, stone: 0, iron: 0 };
  const target = level + 1;
  if (target === 1) return { coins: 2, wood: 0, stone: 0, iron: 0 };
  if (target === 2) return { coins: 5, wood: 6, stone: 5, iron: 0 };
  const needsIron = currentIsland >= 2 || target >= 3;
  return {
    coins: 5 + target * 3,
    wood: 4 + target * 3,
    stone: 4 + target * 3,
    iron: needsIron ? (target - 2) * 3 : 0,
  };
}

export function getHallUpgradeCost(level: number, currentIsland = 1): number {
  return getHallUpgradeResourceCost(level, currentIsland).coins;
}

export function getWallUpgradeResourceCost(
  level: number,
  hallLevel: number,
  destroyed: boolean,
  previousLevel: number,
  currentIsland: number
): ResourceCost {
  if (destroyed) {
    const prev = Math.max(1, previousLevel);
    const needsIron = currentIsland >= 2 && hallLevel >= 3 && prev >= 3;
    return {
      coins: 1 + Math.floor(prev / 2),
      wood: Math.max(1, prev),
      stone: Math.max(1, prev),
      iron: needsIron ? Math.max(1, prev - 2) : 0,
    };
  }
  const target = level + 1;
  if (target > hallLevel || target > MAX_KINGDOM_LEVEL) {
    return { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  if (target === 1) return { coins: 2, wood: 2, stone: 1, iron: 0 };
  if (target === 2) return { coins: 4, wood: 4, stone: 3, iron: 0 };
  const needsIron = currentIsland >= 2 && hallLevel >= 3 && target >= 3;
  return {
    coins: 2 + target * 2,
    wood: target * 2 + 1,
    stone: target * 2 + 2,
    iron: needsIron ? (target - 2) * 2 : 0,
  };
}

export function getTowerUpgradeResourceCost(
  level: number,
  hallLevel: number,
  destroyed: boolean,
  previousLevel: number,
  currentIsland: number
): ResourceCost {
  if (destroyed) {
    const prev = Math.max(1, previousLevel);
    const needsIron = currentIsland >= 2 && hallLevel >= 3 && prev >= 3;
    return {
      coins: 2 + Math.floor(prev / 2),
      wood: Math.max(2, prev + 1),
      stone: Math.max(1, prev),
      iron: needsIron ? Math.max(1, prev - 2) : 0,
    };
  }
  const target = level + 1;
  if (target > hallLevel || target > MAX_KINGDOM_LEVEL) {
    return { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  if (target === 1) return { coins: 3, wood: 3, stone: 2, iron: 0 };
  if (target === 2) return { coins: 5, wood: 5, stone: 4, iron: 0 };
  const needsIron = currentIsland >= 2 && hallLevel >= 3 && target >= 3;
  return {
    coins: 3 + target * 2,
    wood: target * 2 + 2,
    stone: target * 2 + 1,
    iron: needsIron ? (target - 2) * 2 : 0,
  };
}

export function getFarmUpgradeResourceCost(
  level: number,
  hallLevel: number,
  currentIsland: number
): ResourceCost {
  const target = level + 1;
  if (hallLevel < 2 || target > hallLevel || target > MAX_KINGDOM_LEVEL) {
    return { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  if (target === 1) return { coins: 3, wood: 4, stone: 2, iron: 0 };
  if (target === 2) return { coins: 5, wood: 6, stone: 4, iron: 0 };
  const needsIron = currentIsland >= 2 && hallLevel >= 3 && target >= 3;
  return {
    coins: 2 + target * 2,
    wood: 3 + target * 2,
    stone: 2 + target * 2,
    iron: needsIron ? target - 2 : 0,
  };
}

export function getForgeBuildResourceCost(): ResourceCost {
  return { coins: 6, wood: 8, stone: 8, iron: 0 };
}

export function getForgeSmeltResourceCost(): ResourceCost {
  return { coins: 1, wood: 3, stone: 3, iron: 0 };
}

export function getForgeIronOutput(w: WorldState): number {
  return 2 + (isForgeBuffActive(w) ? 1 : 0) + (w.hall.level >= 5 ? 1 : 0) + (w.hall.level >= 8 ? 1 : 0);
}

export const MAX_WAREHOUSE_LEVEL = 5;

const PRECIOUS_METAL_ORDER: PreciousMetalId[] = [
  'copper',
  'bronze',
  'silver',
  'frost_steel',
  'mithril',
  'dwarf_gold',
  'obsidian',
  'jotun_iron',
  'asgard_uru',
];

export function isPreciousMetalStorageKind(kind: StorageResourceKind): kind is PreciousMetalId {
  return kind !== 'wood' && kind !== 'stone' && kind !== 'iron';
}

export function getStorageResourceLabel(kind: StorageResourceKind): string {
  if (kind === 'wood') return 'Madeira';
  if (kind === 'stone') return 'Pedra';
  if (kind === 'iron') return 'Ferro';
  return PRECIOUS_METALS[kind]?.name ?? 'Minério';
}

export function getStorageResourceAccent(kind: StorageResourceKind): { color: string; highlight: string } {
  if (kind === 'wood') return { color: '#b87d4b', highlight: '#e8bc82' };
  if (kind === 'stone') return { color: '#8f9fae', highlight: '#d4e0ec' };
  if (kind === 'iron') return { color: '#6da6d8', highlight: '#9ed2ff' };
  const metal = PRECIOUS_METALS[kind];
  return metal ? { color: metal.color, highlight: metal.highlight } : { color: '#d4a259', highlight: '#ffe09e' };
}

/**
 * Returns every warehouse resource icon that should appear above the Central Kingdom Hall:
 * - Wood & Stone always available once Kingdom Hall Lv.1+ is built.
 * - Iron appears once the Forge is built, Hall Lv.2+, or player owns Iron.
 * - Precious metals (Copper, Bronze, Silver, Gold, etc.) appear dynamically as soon as
 *   they can be produced/mined (current island's mine/forge unlocked or previously acquired).
 */
export function getAvailableWarehouseKinds(w: WorldState): StorageResourceKind[] {
  if (w.hall.level < 1) return [];
  const kinds: StorageResourceKind[] = ['wood', 'stone'];
  const builtKinds = new Set<StorageResourceKind>((w.warehouses ?? []).map((wh) => wh.kind));
  const canProduceIron =
    Boolean(w.forge?.built) || w.hall.level >= 2 || (w.resources.iron ?? 0) > 0 || builtKinds.has('iron');
  if (canProduceIron) {
    kinds.push('iron');
  }

  const curMetal = getIslandMetalId(w.currentIsland);
  const maxUnlockedIsland = Math.max(
    w.currentIsland,
    ...(w.islands ?? []).filter((isl) => isl.visited || isl.colonized || isl.conquered).map((isl) => isl.id)
  );
  for (const metalId of PRECIOUS_METAL_ORDER) {
    const def = PRECIOUS_METALS[metalId];
    const ownedQty = w.resources.preciousOres?.[metalId] ?? 0;
    const isCurrentIslandReady =
      metalId === curMetal &&
      (Boolean(w.forge?.built) ||
        w.hall.level >= 2 ||
        Boolean(w.preciousMine && (w.preciousMine.marked || w.preciousMine.coinsPaid > 0)));
    const isEarlierIslandReady =
      def.islandId < w.currentIsland && (Boolean(w.forge?.built) || def.islandId <= maxUnlockedIsland);
    if (isCurrentIslandReady || isEarlierIslandReady || ownedQty > 0 || builtKinds.has(metalId)) {
      kinds.push(metalId);
    }
  }
  return kinds;
}

export function getWarehouseCapacityForLevel(kind: StorageResourceKind, level: number): number {
  const table = kind === 'wood' || kind === 'stone' ? [25, 50, 85, 130, 185, 260] : [15, 35, 60, 95, 140, 200];
  const idx = Math.max(0, Math.min(table.length - 1, Math.floor(level)));
  return table[idx];
}

export function getResourceStorageCap(w: WorldState, kind: StorageResourceKind): number {
  const matching = (w.warehouses ?? []).filter((item) => item.kind === kind && item.level > 0);
  if (matching.length === 0) {
    return getWarehouseCapacityForLevel(kind, 0);
  }
  const baseCap = getWarehouseCapacityForLevel(kind, 0);
  let total = baseCap;
  for (const wh of matching) {
    total += getWarehouseCapacityForLevel(kind, wh.level) - baseCap;
  }
  return total;
}

export function getWarehouseUpgradeResourceCost(kind: StorageResourceKind, level: number): ResourceCost {
  if (level >= MAX_WAREHOUSE_LEVEL) return { coins: 0, wood: 0, stone: 0, iron: 0 };
  const target = level + 1;
  if (kind === 'wood') {
    const costs: ResourceCost[] = [
      { coins: 4, wood: 8, stone: 4, iron: 0 },
      { coins: 7, wood: 16, stone: 8, iron: 0 },
      { coins: 10, wood: 26, stone: 14, iron: 2 },
      { coins: 14, wood: 40, stone: 22, iron: 5 },
      { coins: 18, wood: 58, stone: 32, iron: 9 },
    ];
    return costs[target - 1] ?? { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  if (kind === 'stone') {
    const costs: ResourceCost[] = [
      { coins: 4, wood: 5, stone: 8, iron: 0 },
      { coins: 7, wood: 10, stone: 16, iron: 0 },
      { coins: 10, wood: 16, stone: 26, iron: 2 },
      { coins: 14, wood: 24, stone: 40, iron: 5 },
      { coins: 18, wood: 34, stone: 58, iron: 9 },
    ];
    return costs[target - 1] ?? { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  if (kind === 'iron') {
    const costs: ResourceCost[] = [
      { coins: 5, wood: 6, stone: 8, iron: 2 },
      { coins: 8, wood: 12, stone: 14, iron: 6 },
      { coins: 12, wood: 18, stone: 22, iron: 12 },
      { coins: 16, wood: 26, stone: 32, iron: 20 },
      { coins: 20, wood: 36, stone: 44, iron: 30 },
    ];
    return costs[target - 1] ?? { coins: 0, wood: 0, stone: 0, iron: 0 };
  }
  // Precious Metal Vaults (Copper, Bronze, Silver, Gold, Mithril, etc.)
  const costs: ResourceCost[] = [
    { coins: 5, wood: 6, stone: 8, iron: 1 },
    { coins: 8, wood: 12, stone: 14, iron: 4 },
    { coins: 12, wood: 18, stone: 22, iron: 8 },
    { coins: 16, wood: 26, stone: 32, iron: 14 },
    { coins: 20, wood: 36, stone: 44, iron: 22 },
  ];
  return costs[target - 1] ?? { coins: 0, wood: 0, stone: 0, iron: 0 };
}

export function getKingdomWarehouseBounds(w: WorldState): {
  left: number;
  right: number;
  hasLeftWall: boolean;
  hasRightWall: boolean;
} {
  const cx = w.hall?.x ?? getCenterX(w);
  const leftWall = getOuterDefensiveWall(w, -1);
  const rightWall = getOuterDefensiveWall(w, 1);
  return {
    left: leftWall ? leftWall.x + 22 : cx - 175,
    right: rightWall ? rightWall.x - 22 : cx + 175,
    hasLeftWall: Boolean(leftWall),
    hasRightWall: Boolean(rightWall),
  };
}

export type WarehousePlacementBlockReason = 'ok' | 'outside_kingdom' | 'tree' | 'rock' | 'structure';

export function canPlaceWarehouseAt(
  w: WorldState,
  x: number
): { ok: boolean; reason: WarehousePlacementBlockReason } {
  const bounds = getKingdomWarehouseBounds(w);
  if (x < bounds.left || x > bounds.right) {
    return { ok: false, reason: 'outside_kingdom' };
  }

  // Must not overlap live trees or unmined rocks (chopping trees / mining rocks opens space!)
  for (const t of w.trees) {
    if (!t.chopped && Math.abs(t.x - x) < 19) {
      return { ok: false, reason: 'tree' };
    }
  }
  for (const r of w.rocks) {
    if (!r.mined && Math.abs(r.x - x) < 21) {
      return { ok: false, reason: 'rock' };
    }
  }

  // Must not overlap Central Hall, shops, forge, walls, towers, farms, other warehouses, shrines, etc.
  if (Math.abs(w.hall.x - x) < 60) return { ok: false, reason: 'structure' };
  if (Math.abs(w.banker.x - x) < 22) return { ok: false, reason: 'structure' };
  if (w.forge && Math.abs(w.forge.x - x) < 32) return { ok: false, reason: 'structure' };
  for (const wh of w.warehouses ?? []) {
    if (Math.abs(wh.x - x) < 32) return { ok: false, reason: 'structure' };
  }
  for (const s of w.shops) {
    if (Math.abs(s.x - x) < 25) return { ok: false, reason: 'structure' };
  }
  for (const wall of w.walls) {
    if (Math.abs(wall.x - x) < 22) return { ok: false, reason: 'structure' };
  }
  for (const tw of w.towers ?? []) {
    if (Math.abs(tw.x - x) < 22) return { ok: false, reason: 'structure' };
  }
  for (const f of w.farms) {
    if (Math.abs(f.x - x) < 34) return { ok: false, reason: 'structure' };
  }
  for (const b of w.islandBuffs ?? []) {
    if (Math.abs(b.x - x) < 24) return { ok: false, reason: 'structure' };
  }
  if (w.preciousMine && Math.abs(w.preciousMine.x - x) < 30) return { ok: false, reason: 'structure' };
  if (w.yggdrasilTree && Math.abs(w.yggdrasilTree.x - x) < 28) return { ok: false, reason: 'structure' };
  if (w.godShrine && Math.abs(w.godShrine.x - x) < 28) return { ok: false, reason: 'structure' };
  if (w.weaponShrine && Math.abs(w.weaponShrine.x - x) < 26) return { ok: false, reason: 'structure' };
  if (w.mountShrine && Math.abs(w.mountShrine.x - x) < 28) return { ok: false, reason: 'structure' };
  if (w.puzzle && Math.abs(w.puzzle.x - x) < 26) return { ok: false, reason: 'structure' };
  if (Math.abs(w.boat.x - x) < 34) return { ok: false, reason: 'structure' };
  if (Math.abs(w.dock.x - x) < 32) return { ok: false, reason: 'structure' };

  return { ok: true, reason: 'ok' };
}

export function getValidWarehouseIntervals(w: WorldState): Array<{ startX: number; endX: number }> {
  const bounds = getKingdomWarehouseBounds(w);
  const intervals: Array<{ startX: number; endX: number }> = [];
  const step = 4;
  let curStart: number | null = null;
  let lastGood = bounds.left;
  for (let x = Math.ceil(bounds.left); x <= Math.floor(bounds.right); x += step) {
    if (canPlaceWarehouseAt(w, x).ok) {
      if (curStart === null) curStart = x;
      lastGood = x;
    } else if (curStart !== null) {
      intervals.push({ startX: curStart, endX: lastGood });
      curStart = null;
    }
  }
  if (curStart !== null) {
    intervals.push({ startX: curStart, endX: lastGood });
  }
  return intervals;
}

export function findNearestValidWarehouseX(w: WorldState, preferredX: number): number | null {
  const intervals = getValidWarehouseIntervals(w);
  if (intervals.length === 0) return null;
  let bestX = Math.round((intervals[0].startX + intervals[0].endX) / 2);
  let bestDist = Infinity;
  for (const iv of intervals) {
    const clamped = Math.max(iv.startX, Math.min(iv.endX, preferredX));
    const d = Math.abs(clamped - preferredX);
    if (d < bestDist) {
      bestDist = d;
      bestX = Math.round(clamped);
    }
  }
  return bestX;
}

export function placeWarehouseAt(
  w: WorldState,
  kind: StorageResourceKind,
  x: number
): { ok: boolean; startedImmediately: boolean; message: string } {
  const check = canPlaceWarehouseAt(w, x);
  if (!check.ok) {
    const reasonText =
      check.reason === 'outside_kingdom'
        ? 'Armazéns só podem ficar dentro dos limites do reino (entre as muralhas)!'
        : check.reason === 'tree'
          ? 'Corte as árvores neste ponto para abrir espaço para o armazém!'
          : check.reason === 'rock'
            ? 'Minere a pedra neste ponto para abrir espaço para o armazém!'
            : 'Já existe uma construção aqui! Escolha uma faixa VERDE livre no chão.';
    sound.playHit();
    return { ok: false, startedImmediately: false, message: reasonText };
  }

  const label = getStorageResourceLabel(kind);
  const accent = getStorageResourceAccent(kind);
  const wCost = getWarehouseUpgradeResourceCost(kind, 0);
  const m = w.monarchs[0];
  const canBuildNow = Boolean(m && m.coins >= wCost.coins && hasRequiredMaterials(w, wCost));

  const newWh: StorageWarehouse = {
    id: uid(w),
    kind,
    x: Math.round(x),
    level: 0,
    underConstruction: canBuildNow,
    buildProgress: 0,
    targetLevel: canBuildNow ? 1 : 0,
    coinsPaid: 0,
    orderedAt: canBuildNow ? stampOrderSeq(w) : undefined,
  };

  w.warehouses = w.warehouses ?? [];
  w.warehouses.push(newWh);

  if (canBuildNow && m) {
    m.coins = Math.max(0, m.coins - wCost.coins);
    w.resources.gold = m.coins;
    consumeMaterials(w, wCost);
    markActionClassCompleted(w, 'warehouse_build');
    sound.playHammer(newWh.x);
    spawnBurst(w, newWh.x, GROUND_Y - 12, 14, accent.highlight, 'spark', 46);
    showBanner(
      w,
      `ARMAZÉM DE ${label.toUpperCase()} EM OBRA!`,
      'Seus pedreiros já estão a caminho para erguer o armazém dentro do reino!',
      accent.highlight
    );
  } else {
    sound.playCoinDrop();
    spawnBurst(w, newWh.x, GROUND_Y - 10, 10, accent.highlight, 'spark', 36);
    showBanner(
      w,
      `FUNDAÇÃO DE ${label.toUpperCase()} POSICIONADA!`,
      `Aproxime-se e deposite ${wCost.coins}🪙 para erguer o Armazém Nv.1!`,
      accent.highlight
    );
  }

  saveCampaign(w);
  return {
    ok: true,
    startedImmediately: canBuildNow,
    message: canBuildNow
      ? `Armazém de ${label} em construção!`
      : `Fundação de ${label} posicionada! Deposite ${wCost.coins} moedas no local para erguer.`,
  };
}

export function getBuilderModeSpiritMessage(w: WorldState): string {
  const wp = w.warehousePlacement;
  if (!wp?.active) {
    return 'Toque em um ícone de recurso acima do Reino Central para escolher e posicionar um Armazém dentro das muralhas!';
  }
  const label = getStorageResourceLabel(wp.kind);
  const intervals = getValidWarehouseIntervals(w);
  if (intervals.length === 0) {
    return `Sem espaço livre no reino para o Armazém de ${label}! Aperte o botão X para sair, corte árvores dentro do reino ou construa muralhas mais distantes para expandir seu território.`;
  }
  const check = canPlaceWarehouseAt(w, wp.cursorX);
  if (!check.ok) {
    if (check.reason === 'outside_kingdom') {
      return `Passo 2: O Armazém de ${label} só pode ficar DENTRO dos limites do reino! Use ◀ ▶ ou arraste a tela até encontrar uma faixa VERDE no chão e toque nela.`;
    }
    if (check.reason === 'tree' || check.reason === 'rock') {
      return `Passo 2: Árvores ou pedras estão ocupando este terreno. Toque em qualquer faixa VERDE livre no solo — ou aperte X para sair e cortar mais árvores!`;
    }
    return `Passo 2: Já existe uma construção neste local. Percorra a ilha com ◀ ▶ ou arraste a tela e toque em uma faixa VERDE livre no chão!`;
  }
  return `Passo 3: Excelente! Esta faixa está VERDE dentro do reino. Toque em ✓ CONSTRUIR (ou aperte Enter) para erguer o Armazém de ${label} aqui, ou aperte X para cancelar!`;
}

function addStoredResource(w: WorldState, kind: BaseStorageResourceKind, amount: number, worldX?: number): number {
  if (amount <= 0) return 0;
  const cur = w.resources[kind] ?? 0;
  const cap = Math.max(cur, getResourceStorageCap(w, kind));
  const next = Math.min(cap, cur + amount);
  w.resources[kind] = next;
  const gained = next - cur;
  if (gained <= 0 && cur >= getResourceStorageCap(w, kind)) {
    triggerMissingResourcesFeedback(w, [kind], worldX);
  }
  return gained;
}

function addStoredResourceAny(w: WorldState, kind: StorageResourceKind, amount: number, worldX?: number): number {
  if (amount <= 0) return 0;
  if (isPreciousMetalStorageKind(kind)) {
    w.resources.preciousOres = w.resources.preciousOres ?? {};
    const cur = w.resources.preciousOres[kind] ?? 0;
    const cap = Math.max(cur, getResourceStorageCap(w, kind));
    const next = Math.min(cap, cur + amount);
    w.resources.preciousOres[kind] = next;
    const gained = next - cur;
    if (gained <= 0 && cur >= getResourceStorageCap(w, kind)) {
      triggerMissingResourcesFeedback(w, ['ore'], worldX);
    }
    return gained;
  }
  return addStoredResource(w, kind, amount, worldX);
}

function hasStorageRoomForResource(w: WorldState, kind: StorageResourceKind): boolean {
  const cap = getResourceStorageCap(w, kind);
  const cur = isPreciousMetalStorageKind(kind)
    ? w.resources.preciousOres?.[kind] ?? 0
    : w.resources[kind] ?? 0;
  return cur < cap;
}

function spawnDroppedResourceBundles(
  w: WorldState,
  kind: StorageResourceKind,
  totalAmount: number,
  x: number,
  y: number
): void {
  const cleanTotal = Math.max(0, Math.round(totalAmount));
  if (cleanTotal <= 0) return;
  w.droppedResources = w.droppedResources ?? [];

  // Split total harvest into 2..4 tactile physical bundles whose amounts sum cleanly to cleanTotal!
  const bundleCount = cleanTotal <= 1 ? 1 : Math.min(4, Math.max(2, Math.ceil(cleanTotal / 2)));
  const baseAmt = Math.floor(cleanTotal / bundleCount);
  let remainder = cleanTotal - baseAmt * bundleCount;

  for (let i = 0; i < bundleCount; i++) {
    const amt = baseAmt + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder--;
    if (amt <= 0) continue;
    const spread = bundleCount === 1 ? 0 : (i / (bundleCount - 1) - 0.5) * 2;
    const vx = spread * 34 + (Math.random() - 0.5) * 14;
    const vy = -56 - Math.random() * 24;
    const drop: DroppedResource = {
      id: uid(w),
      kind,
      amount: amt,
      x: x + spread * 4,
      y,
      vx,
      vy,
      grounded: false,
      age: 0,
      claimedById: null,
    };
    w.droppedResources.push(drop);
  }
}

function getResourceDeliveryTargetX(w: WorldState, kind: StorageResourceKind, fromX: number): number {
  const builtMatching = (w.warehouses ?? [])
    .filter((wh) => wh.kind === kind && wh.level > 0)
    .sort((a, b) => Math.abs(a.x - fromX) - Math.abs(b.x - fromX));
  if (builtMatching.length > 0) {
    return builtMatching[0].x;
  }
  // If no dedicated warehouse is built yet, haul to the Central Kingdom Hall base storage
  return w.hall.x;
}

function deliverCarriedResourceToWarehouse(w: WorldState, v: Villager, dt: number): boolean {
  const kind = v.carriedResourceKind;
  const amt = v.carriedResourceAmount ?? 0;
  if (!kind || amt <= 0) {
    v.carriedResourceKind = null;
    v.carriedResourceAmount = 0;
    return false;
  }

  const targetX = getResourceDeliveryTargetX(w, kind, v.x);
  v.state = 'returning_coins';
  if (moveToward(v, targetX, 54, dt)) {
    const gained = addStoredResourceAny(w, kind, amt, targetX);
    const leftover = amt - gained;
    v.carriedResourceKind = null;
    v.carriedResourceAmount = 0;
    const accent = getStorageResourceAccent(kind);
    const burstKind = kind === 'wood' ? 'wood' : kind === 'stone' ? 'stone' : 'spark';
    if (gained > 0) {
      sound.playCoinPickup(targetX);
      spawnBurst(w, targetX, GROUND_Y - 14, 7, accent.highlight, burstKind, 30);
    }
    if (leftover > 0) {
      // Warehouse is full — gently set the excess bundle down beside the warehouse so nothing is ever lost!
      spawnDroppedResourceBundles(w, kind, leftover, targetX + (v.x < targetX ? -12 : 12), GROUND_Y - 8);
    }
    v.state = 'idle';
  }
  return true;
}

const MAX_VILLAGER_CARRY_RESOURCES = 6;

function tryHaulDroppedResources(
  w: WorldState,
  v: Villager,
  dt: number,
  isNightTime: boolean,
  maxSearchDist = 1400
): boolean {
  const drops = w.droppedResources ?? [];
  const carriedKind = v.carriedResourceKind ?? null;
  const carriedAmt = v.carriedResourceAmount ?? 0;

  // 1. If already carrying a resource, grab any adjacent matching bundle (< 56px) up to carry cap, then deliver!
  if (carriedKind && carriedAmt > 0) {
    if (!isNightTime && carriedAmt < MAX_VILLAGER_CARRY_RESOURCES && hasStorageRoomForResource(w, carriedKind)) {
      let nearby: DroppedResource | null = null;
      let bestD = 56;
      for (const d of drops) {
        if (!d.grounded || d.kind !== carriedKind) continue;
        if (d.claimedById !== null && d.claimedById !== v.id) continue;
        const dist = Math.abs(d.x - v.x);
        if (dist < bestD) {
          bestD = dist;
          nearby = d;
        }
      }
      if (nearby) {
        nearby.claimedById = v.id;
        v.state = 'seeking_coin';
        if (moveToward(v, nearby.x, 54, dt)) {
          const idx = drops.indexOf(nearby);
          if (idx >= 0) drops.splice(idx, 1);
          v.carriedResourceAmount = carriedAmt + nearby.amount;
          sound.playHammer(nearby.x);
        }
        return true;
      }
    }
    return deliverCarriedResourceToWarehouse(w, v, dt);
  }

  if (drops.length === 0) return false;

  const safeBounds = isNightTime ? getKingdomSafeBounds(w) : null;
  let bestDrop: DroppedResource | null = null;
  let bestDist = maxSearchDist;

  for (const d of drops) {
    if (!d.grounded) continue;
    if (d.claimedById !== null && d.claimedById !== v.id) continue;
    if (!hasStorageRoomForResource(w, d.kind)) continue;
    if (safeBounds && (d.x < safeBounds.left || d.x > safeBounds.right)) continue;
    const dist = Math.abs(d.x - v.x);
    if (dist < bestDist) {
      bestDist = dist;
      bestDrop = d;
    }
  }

  if (bestDrop) {
    bestDrop.claimedById = v.id;
    v.state = 'seeking_coin';
    if (moveToward(v, bestDrop.x, 54, dt)) {
      const idx = drops.indexOf(bestDrop);
      if (idx >= 0) drops.splice(idx, 1);
      v.carriedResourceKind = bestDrop.kind;
      v.carriedResourceAmount = bestDrop.amount;
      sound.playHammer(bestDrop.x);
    }
    return true;
  }

  return false;
}

export function getIslandBuffResourceCost(kind: 'construction' | 'forge', islandId: number): ResourceCost {
  const tier = Math.max(1, islandId - 1);
  if (kind === 'construction') {
    return {
      coins: 5 + tier * 2,
      wood: 6 + tier * 3,
      stone: 6 + tier * 3,
      iron: islandId >= 3 ? (tier - 1) * 2 : 0,
    };
  }
  return {
    coins: 5 + tier * 2,
    wood: 5 + tier * 2,
    stone: 7 + tier * 3,
    iron: islandId >= 3 ? (tier - 1) * 2 : 0,
  };
}

export function getBoatBuildResourceCost(): ResourceCost {
  return { coins: BOAT_BUILD_COST, wood: 10, stone: 5, iron: 0 };
}

export function getDockBuildResourceCost(currentIsland = 2): ResourceCost {
  const extra = Math.max(0, currentIsland - 2);
  return {
    coins: DOCK_BUILD_COST + extra * 5,
    wood: 12 + extra * 3,
    stone: 10 + extra * 3,
    iron: 2 + extra * 2,
  };
}

export function getWallMaxHp(level: number, odinBlessed = false): number {
  if (level <= 0) return 0;
  const lv = Math.min(MAX_KINGDOM_LEVEL, level);
  const base = Math.round(50 + lv * 35 + lv * lv * 15); // Lv1: 100, Lv2: 180, Lv3: 290 .. Lv10: 1900
  return odinBlessed ? Math.round(base * 1.4) : base;
}

export function getTowerMaxHp(level: number, odinBlessed = false): number {
  if (level <= 0) return 0;
  const lv = Math.min(MAX_KINGDOM_LEVEL, level);
  const base = Math.round(60 + lv * 32 + lv * lv * 10); // Lv1: 102 .. Lv10: 1380
  return odinBlessed ? Math.round(base * 1.4) : base;
}

function hasRequiredMaterials(w: WorldState, cost: ResourceCost): boolean {
  return (
    w.resources.wood >= cost.wood &&
    w.resources.stone >= cost.stone &&
    w.resources.iron >= cost.iron
  );
}

function consumeMaterials(w: WorldState, cost: ResourceCost): void {
  w.resources.wood = Math.max(0, w.resources.wood - cost.wood);
  w.resources.stone = Math.max(0, w.resources.stone - cost.stone);
  w.resources.iron = Math.max(0, w.resources.iron - cost.iron);
}

function getMissingMaterialKeys(w: WorldState, cost: ResourceCost): ResourceShakeKey[] {
  const missing: ResourceShakeKey[] = [];
  if (w.resources.wood < cost.wood) missing.push('wood');
  if (w.resources.stone < cost.stone) missing.push('stone');
  if (w.resources.iron < cost.iron) missing.push('iron');
  return missing;
}

function triggerMissingResourcesFeedback(w: WorldState, keys: ResourceShakeKey[], worldX?: number): void {
  w.resourceShakeTimers = w.resourceShakeTimers ?? {};
  const list = keys.length > 0 ? keys : (['wood', 'stone', 'iron'] as ResourceShakeKey[]);
  for (const k of list) {
    w.resourceShakeTimers[k] = 0.45;
  }
  sound.playInsufficient(worldX);
}

export function computeThreatLevel(w: WorldState): number {
  const islandDef = getIslandDef(w.currentIsland);
  const bloodPassed = Math.floor(Math.max(0, w.day - 1) / 15);
  return Math.max(
    1,
    Math.round(
      Math.max(1, Math.ceil(w.day * 0.65)) +
        bloodPassed * 3 +
        Math.max(0, w.currentIsland - 1) * 3 +
        (islandDef.difficultyBase - 1) * 1.2 +
        (w.isBloodMoon ? 4 : 0)
    )
  );
}

function uid(w: WorldState): number {
  return w.nextId++;
}

function spawnParticle(w: WorldState, p: Particle): void {
  if (w.particles.length > 280) {
    const idx = w.particles.findIndex((item) => item.kind !== 'snow');
    if (idx >= 0) w.particles.splice(idx, 1);
  }
  w.particles.push(p);
}

function spawnBurst(
  w: WorldState,
  x: number,
  y: number,
  count: number,
  color: string,
  kind: Particle['kind'],
  speed = 40
): void {
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * Math.random();
    const mag = speed * (0.35 + Math.random() * 0.75);
    spawnParticle(w, {
      x,
      y,
      vx: Math.cos(angle) * mag + (Math.random() - 0.5) * 16,
      vy: Math.sin(angle) * mag - 10,
      size: Math.random() > 0.5 ? 2 : 1,
      color,
      alpha: 1,
      life: 0.4 + Math.random() * 0.45,
      maxLife: 0.85,
      kind,
    });
  }
}

export function spawnCoin(
  w: WorldState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  fromMonarch: boolean,
  pickupDelay = 0.25
): Coin {
  const coin: Coin = {
    id: uid(w),
    x,
    y,
    vx,
    vy,
    grounded: false,
    age: 0,
    fromMonarch,
    claimedById: null,
    pickupDelay,
  };
  w.coins.push(coin);
  return coin;
}

export function showBanner(w: WorldState, title: string, subtitle: string, accent = '#efc462'): void {
  w.banner = {
    title,
    subtitle,
    timer: 4.5,
    maxTimer: 4.5,
    accent,
  };
}

export function confirmCharacterSelection(w: WorldState): void {
  if (w.mode !== 'char_select') return;
  w.mode = 'crest_select';
  w.selectTimer = 30;
  sound.playCoinPickup();
}

export function confirmCrestAndStartCampaign(w: WorldState): void {
  if (w.mode !== 'crest_select') return;
  w.crest.locked = true;
  w.mode = 'playing';
  w.selectTimer = 0;
  sound.playHorn(false);
  const def = getIslandDef(w.currentIsland);
  const lang = getLanguage();
  showBanner(w, def.name[lang], def.subtitle[lang], w.crest.secondaryColor);
  saveCampaign(w);
}

/**
 * Ensures strictly at most 2 new (unconquered) islands are revealed from the clouds at any time,
 * following the non-sequential sea-route graph (`ISLAND_MAP_GRAPH`).
 * Already-conquered islands always remain revealed and available for re-exploration.
 */
export function refreshRevealedIslands(w: WorldState): number[] {
  const newlyRevealed: number[] = [];
  const byId = new Map(w.islands.map((isl) => [isl.id, isl]));

  const isl1 = byId.get(1);
  if (isl1) isl1.revealed = true;

  for (const isl of w.islands) {
    if (isl.visited || isl.conquered) isl.revealed = true;
  }

  const countOpenNew = (): number =>
    w.islands.filter((isl) => isl.id > 1 && isl.revealed && !isl.conquered).length;

  const conqueredIds = new Set<number>([1]);
  for (const isl of w.islands) {
    if (isl.conquered) conqueredIds.add(isl.id);
  }

  while (countOpenNew() < 2) {
    let candidateId: number | null = null;
    const sourceOrder = Array.from(conqueredIds).sort((a, b) => b - a);
    for (const srcId of sourceOrder) {
      const node = getIslandMapNode(srcId);
      for (const nextId of node.connections) {
        const nextIsl = byId.get(nextId);
        if (nextIsl && !nextIsl.revealed && !nextIsl.conquered) {
          candidateId = nextId;
          break;
        }
      }
      if (candidateId !== null) break;
    }
    if (candidateId === null) break;
    const picked = byId.get(candidateId);
    if (!picked) break;
    picked.revealed = true;
    newlyRevealed.push(candidateId);
  }

  return newlyRevealed;
}

export function isIslandSelectableOnMap(w: WorldState, islandId: number): boolean {
  const prog = w.islands.find((i) => i.id === islandId);
  if (!prog) return false;
  return Boolean(prog.revealed || prog.conquered || prog.visited || islandId === 1);
}

function syncCurrentIslandProgress(w: WorldState): void {
  const entry = w.islands.find((i) => i.id === w.currentIsland);
  if (!entry) return;
  const wasConquered = Boolean(entry.conquered);
  entry.visited = true;
  entry.revealed = true;
  entry.colonized = w.hall.level >= 1 || w.currentIsland === 1;
  entry.dockBuilt = w.dock.built;
  entry.boatBuilt = w.boat.built;
  entry.hallLevel = w.hall.level;
  entry.wallsBuilt = w.walls.filter((wall) => wall.level > 0 && !wall.destroyed).length;
  entry.godUnlocked = Boolean(w.godShrine?.unlocked);
  entry.mountUnlocked = Boolean(w.mountShrine?.unlocked);
  entry.constructionBuff = isConstructionBuffActive(w);
  entry.forgeBuff = isForgeBuffActive(w);

  // Determine island conquest:
  // - Island 1 (starter tutorial): conquered once the Drakkar is built
  // - Islands 2..9: conquered when all portals are destroyed OR when Dock is built + Kingdom Hall >= Lv.2
  const allPortalsCleared = w.portals.length > 0 && w.portals.every((p) => p.destroyed);
  const isNowConquered =
    wasConquered ||
    (w.currentIsland === 1 ? w.boat.built : allPortalsCleared || (w.dock.built && w.hall.level >= 2));

  if (isNowConquered) {
    entry.conquered = true;
  }

  const newlyRevealed = refreshRevealedIslands(w);
  if (!wasConquered && entry.conquered && w.currentIsland > 1) {
    if (newlyRevealed.length > 0) {
      showBanner(
        w,
        'ILHA CONQUISTADA!',
        'As nuvens se dissiparam — uma nova ilha secreta foi revelada no Mapa!',
        '#ffe58a'
      );
    } else {
      showBanner(
        w,
        'ILHA CONQUISTADA!',
        'Este território agora está livre para reexploração no Mapa das Ilhas!',
        '#7ef5ff'
      );
    }
  }

  if (w.monarchs[0]) {
    const armorBonus = computeArmorBonuses(w.monarchs[0].armor);
    w.monarchs[0].maxCoins = Math.max(30, 30 + Math.max(0, w.hall.level - 1) * 5 + armorBonus.pouchBonus);
  }
}

export function sailToIsland(w: WorldState, targetIslandId: number): boolean {
  if (targetIslandId === w.currentIsland) return false;
  const targetProgress = w.islands.find((i) => i.id === targetIslandId);
  if (!targetProgress) return false;
  // Cloud-covered islands cannot be sailed to until revealed!
  if (!isIslandSelectableOnMap(w, targetIslandId)) return false;

  // Save current island snapshot (excluding embarked crew & transient summoned spirits!)
  const embarkedCrew = w.villagers.filter((v) => v.state === 'embarked' && !v.isSummoned);
  const stayingVillagers = w.villagers.filter((v) => v.state !== 'embarked' && !v.isSummoned);

  syncCurrentIslandProgress(w);
  const rescuedElderIds: ElderId[] = (w.elders ?? []).filter((e) => e.rescued).map((e) => e.id);
  for (const mon of w.monarchs) {
    mon.ridingElderId = null;
  }

  // Deposit any coins currently carried by the Banker back into this island's local Banker vault
  const departingBankerBalance =
    (w.banker.balance ?? 0) + (w.banker.carriedCoins && w.banker.carriedCoins > 0 ? w.banker.carriedCoins : 0);

  // Drakkar cargo hold: transports up to 30 Wood and 30 Stone to the destination island!
  const MAX_BOAT_CARGO_WOOD = 30;
  const MAX_BOAT_CARGO_STONE = 30;
  const cargoWood = Math.min(MAX_BOAT_CARGO_WOOD, Math.max(0, Math.floor(w.resources.wood)));
  const cargoStone = Math.min(MAX_BOAT_CARGO_STONE, Math.max(0, Math.floor(w.resources.stone)));

  const curProgress = w.islands.find((i) => i.id === w.currentIsland);
  if (curProgress) {
    // Reset sail payment on departed island so future sailings cost 10 coins again
    const savedBoat = {
      ...w.boat,
      sailCoinsPaid: 0,
      bellRung: false,
      bellRingTimer: 0,
      crewArchers: 0,
      crewWarriors: 0,
      crewSpearmen: 0,
      crewProducers: 0,
      crewBuilders: 0,
    };
    curProgress.snapshot = {
      worldWidth: getWorldWidth(w),
      centerX: getCenterX(w),
      // Surplus wood/stone (above 30 carried aboard) & other local resources remain stored on this island!
      islandResources: {
        wood: Math.max(0, w.resources.wood - cargoWood),
        stone: Math.max(0, w.resources.stone - cargoStone),
        iron: w.resources.iron,
        food: w.resources.food,
        preciousOres: { ...(w.resources.preciousOres ?? {}) },
      },
      bankerBalance: departingBankerBalance,
      hall: { ...w.hall },
      forge: w.forge ? { ...w.forge } : null,
      warehouses: (w.warehouses ?? []).map((wh) => ({ ...wh })),
      shops: w.shops.map((s) => ({ ...s })),
      walls: w.walls.map((wall) => ({ ...wall })),
      towers: w.towers.map((tw) => ({ ...tw })),
      farms: w.farms.map((f) => ({ ...f })),
      islandBuffs: w.islandBuffs.map((b) => ({ ...b })),
      boat: savedBoat,
      dock: { ...w.dock },
      godShrine: w.godShrine ? { ...w.godShrine } : null,
      weaponShrine: w.weaponShrine ? { ...w.weaponShrine } : null,
      preciousMine: w.preciousMine ? { ...w.preciousMine } : null,
      yggdrasilTree: w.yggdrasilTree ? { ...w.yggdrasilTree } : null,
      staffAltars: (w.staffAltars ?? []).map((a) => ({ ...a })),
      mountShrine: w.mountShrine ? { ...w.mountShrine } : null,
      puzzle: w.puzzle ? { ...w.puzzle } : null,
      elders: (w.elders ?? []).map((e) => ({ ...e, ridingMonarchId: null, state: e.rescued ? 'walking' : 'cottage' })),
      camps: w.camps.map((c) => ({ ...c })),
      trees: w.trees.map((tr) => ({ ...tr })),
      rocks: w.rocks.map((r) => ({ ...r })),
      berryBushes: (w.berryBushes ?? []).map((b) => ({ ...b })),
      chests: w.chests.map((c) => ({ ...c })),
      portals: w.portals.map((p) => ({ ...p })),
      villagers: stayingVillagers.map((v) => ({ ...v })),
      rockRegrowQueue: w.rockRegrowQueue,
      rockRegrowTimer: w.rockRegrowTimer,
      treeRegrowQueue: w.treeRegrowQueue,
      treeRegrowTimer: w.treeRegrowTimer,
    };
  }

  // Switch to destination island!
  const isNewlyDiscoveredIsland = !targetProgress.visited && !targetProgress.snapshot;
  w.currentIsland = targetIslandId;
  targetProgress.visited = true;
  targetProgress.revealed = true;
  targetProgress.colonized = true;
  if (isNewlyDiscoveredIsland) {
    w.peacefulNightsRemaining = 2;
    w.isBloodMoon = false;
  }
  const forgedList: ElementalStaffId[] = Array.from(
    new Set([
      ...(w.forgedStaves ?? []),
      ...(w.staffAltars ?? []).filter((a) => a.forged).map((a) => a.staffId),
    ])
  );
  w.forgedStaves = forgedList;

  let nextSnap = targetProgress.snapshot;
  if (nextSnap) {
    // Restore colonized island, its local resources, and disembark crew!
    const destDef = getIslandDef(targetIslandId);
    w.worldWidth = nextSnap.worldWidth ?? destDef.worldWidth;
    w.centerX = nextSnap.centerX ?? nextSnap.hall.x;
    w.hall = { ...nextSnap.hall };
    w.forge = nextSnap.forge ? { ...nextSnap.forge } : null;
    w.warehouses = (nextSnap.warehouses ?? []).map((wh) => ({ ...wh }));
    w.shops = nextSnap.shops.map((s) => ({ ...s }));
    w.walls = nextSnap.walls.map((wall) => ({ ...wall }));
    w.towers = (nextSnap.towers ?? []).map((tw) => ({ ...tw }));
    w.farms = nextSnap.farms.map((f) => ({ ...f }));
    w.islandBuffs = (nextSnap.islandBuffs ?? []).map((b) => ({ ...b }));
    w.boat = {
      ...nextSnap.boat,
      built: true,
      sailCoinsPaid: 0,
      bellRung: false,
      crewArchers: 0,
      crewWarriors: 0,
      crewSpearmen: 0,
      crewProducers: 0,
      crewBuilders: 0,
      waterDropProgress: 1,
      attackCooldown: 0,
    };
    w.dock = { ...nextSnap.dock };
    w.godShrine = nextSnap.godShrine ? { ...nextSnap.godShrine } : null;
    w.weaponShrine = nextSnap.weaponShrine
      ? { ...nextSnap.weaponShrine }
      : createDefaultWeaponShrine(targetIslandId, w.centerX);
    w.preciousMine = nextSnap.preciousMine
      ? { ...nextSnap.preciousMine }
      : createDefaultPreciousMine(targetIslandId, () => uid(w), w.centerX);
    w.yggdrasilTree =
      nextSnap.yggdrasilTree !== undefined
        ? nextSnap.yggdrasilTree
          ? { ...nextSnap.yggdrasilTree }
          : null
        : createDefaultYggdrasilTree(targetIslandId, () => uid(w), w.centerX);
    w.staffAltars = createDefaultStaffAltars(w.centerX, forgedList, targetIslandId).map((defAltar) => {
      const prev = nextSnap?.staffAltars?.find((a) => a.staffId === defAltar.staffId);
      if (!prev) return defAltar;
      return {
        ...defAltar,
        diamondsPaid: defAltar.forged ? defAltar.diamondsPaid : prev.diamondsPaid,
        coinsPaid: defAltar.forged ? defAltar.coinsPaid : prev.coinsPaid,
        forged: defAltar.forged || prev.forged,
      };
    });
    w.mountShrine = nextSnap.mountShrine ? { ...nextSnap.mountShrine } : null;
    w.puzzle = nextSnap.puzzle ? { ...nextSnap.puzzle } : null;
    const destCx = w.centerX ?? getCenterX(w);
    const mergedRescued = new Set<ElderId>(rescuedElderIds);
    for (const se of nextSnap.elders ?? []) {
      if (se.rescued) mergedRescued.add(se.id);
    }
    w.elders = createDefaultElders(destCx, Array.from(mergedRescued), targetIslandId);
    w.camps = nextSnap.camps.map((c) => ({ ...c }));
    w.trees = nextSnap.trees.map((tr) => ({ ...tr }));
    w.rocks = nextSnap.rocks.map((r) => ({ ...r }));
    w.berryBushes = (nextSnap.berryBushes ?? []).map((b) => ({ ...b }));
    w.chests = nextSnap.chests.map((c) => ({ ...c }));
    w.portals = nextSnap.portals.map((p) => ({ ...p }));
    w.villagers = nextSnap.villagers.map((v) => ({ ...v }));
    w.rockRegrowQueue = nextSnap.rockRegrowQueue ?? 0;
    w.rockRegrowTimer = nextSnap.rockRegrowTimer ?? 0;
    w.treeRegrowQueue = nextSnap.treeRegrowQueue ?? 0;
    w.treeRegrowTimer = nextSnap.treeRegrowTimer ?? 0;

    // Restore this island's own saved resources + unload Drakkar cargo (up to 30 wood & 30 stone)!
    w.resources.wood = (nextSnap.islandResources?.wood ?? 0) + cargoWood;
    w.resources.stone = (nextSnap.islandResources?.stone ?? 0) + cargoStone;
    w.resources.iron = nextSnap.islandResources?.iron ?? 0;
    w.resources.food = nextSnap.islandResources?.food ?? 0;
    w.resources.preciousOres = { ...(nextSnap.islandResources?.preciousOres ?? {}) };
    w.banker.balance = nextSnap.bankerBalance ?? 0;

    embarkedCrew.forEach((member, idx) => {
      w.villagers.push({
        ...member,
        id: uid(w),
        x: w.boat.x - 18 - (idx % 6) * 8,
        y: GROUND_Y,
        vx: 0,
        state: 'idle',
        assignedFarmId: null,
        assignedTowerId: null,
        assaultPortalId: null,
        side: idx % 2 === 0 ? -1 : 1,
      });
    });
  } else {
    // Fresh unexplored island! Boat arrives with Gold, Diamonds, Crew, and up to 30 Wood + 30 Stone!
    const fresh = generateIslandSnapshot(
      targetIslandId,
      () => uid(w),
      embarkedCrew,
      rescuedElderIds,
      forgedList,
      w.difficulty ?? 'normal'
    );
    w.worldWidth = fresh.worldWidth;
    w.centerX = fresh.centerX;
    w.hall = fresh.hall;
    w.forge = fresh.forge;
    w.warehouses = fresh.warehouses ?? createDefaultWarehouses(() => uid(w), fresh.centerX);
    w.shops = fresh.shops;
    w.walls = fresh.walls;
    w.towers = fresh.towers;
    w.farms = fresh.farms;
    w.islandBuffs = fresh.islandBuffs;
    w.boat = { ...fresh.boat, waterDropProgress: fresh.boat.built ? 1 : 0, attackCooldown: 0, bellRingTimer: 0 };
    w.dock = fresh.dock;
    w.godShrine = fresh.godShrine;
    w.weaponShrine = fresh.weaponShrine ?? null;
    w.preciousMine = fresh.preciousMine ?? null;
    w.yggdrasilTree = fresh.yggdrasilTree ?? null;
    w.staffAltars = fresh.staffAltars ?? createDefaultStaffAltars(fresh.centerX ?? getCenterX(w), forgedList, targetIslandId);
    w.mountShrine = fresh.mountShrine;
    w.puzzle = fresh.puzzle;
    w.elders = fresh.elders ?? createDefaultElders(fresh.centerX ?? getCenterX(w), rescuedElderIds, targetIslandId);
    w.camps = fresh.camps;
    w.trees = fresh.trees;
    w.rocks = fresh.rocks;
    w.berryBushes = fresh.berryBushes ?? [];
    w.chests = fresh.chests;
    w.portals = fresh.portals;
    w.villagers = fresh.villagers;
    w.rockRegrowQueue = fresh.rockRegrowQueue;
    w.rockRegrowTimer = fresh.rockRegrowTimer;
    w.treeRegrowQueue = fresh.treeRegrowQueue;
    w.treeRegrowTimer = fresh.treeRegrowTimer;

    // Fresh island starts with the cargo unloaded from the Drakkar (up to 30 Wood & 30 Stone)!
    w.resources.wood = cargoWood;
    w.resources.stone = cargoStone;
    w.resources.iron = 0;
    w.resources.food = 0;
    w.resources.preciousOres = {};
    w.banker.balance = 0;
  }

  // Reveal HUD icons immediately if wood or stone arrived aboard the Drakkar
  w.discoveredHud = w.discoveredHud ?? {};
  if (w.resources.wood > 0) w.discoveredHud.wood = true;
  if (w.resources.stone > 0) w.discoveredHud.stone = true;

  // Sync berry bushes with active season on destination island
  const curSeasonMod = getSeasonModifiers(w.season);
  for (const bush of w.berryBushes) {
    if (curSeasonMod.hasBerries) {
      if (bush.berries <= 0) bush.berries = w.season === 'spring' ? 4 : 3;
    } else {
      bush.berries = 0;
      bush.marked = false;
      bush.forageProgress = 0;
    }
  }

  // Position Banker cleanly at the destination island center (respects both spaced-out & legacy islands)
  const destCx = getCenterX(w);
  const hammerShop = w.shops.find((s) => s.kind === 'hammer');
  const bankerOffset = hammerShop && Math.abs(hammerShop.x - destCx) > 125 ? 92 : 68;
  w.banker.x = destCx + bankerOffset;
  w.banker.walkX = w.banker.x;
  w.banker.carriedCoins = 0;
  w.banker.phase = 'idle';
  w.banker.targetFarmId = null;

  // Clear transient entities and spawn Monarch beside the arrived Drakkar!
  w.enemies = [];
  w.arrows = [];
  w.magicProjectiles = [];
  w.coins = [];
  w.droppedResources = [];
  w.flyingCoins = [];
  w.fireTrails = [];
  w.lightningBolts = [];
  w.activePrompt = null;
  w.priorityShopKind = null;
  w.timeOfDay = 0.04;
  w.isNight = false;
  w.nightWaveStage = 0;
  w.waveTriggeredTonight = false;
  w.threatLevel = computeThreatLevel(w);

  const monarch = w.monarchs[0];
  if (monarch) {
    const armorBonus = computeArmorBonuses(monarch.armor);
    monarch.x = w.boat.x - 16;
    monarch.vx = 0;
    monarch.facing = -1;
    monarch.flyTimer = 0;
    monarch.flyY = 0;
    monarch.roarTimer = 0;
    monarch.maxCoins = Math.max(30, 30 + Math.max(0, w.hall.level - 1) * 5 + armorBonus.pouchBonus);
    monarch.cameraX = Math.max(0, Math.min(getWorldWidth(w) - w.viewWidth, monarch.x - w.viewWidth / 2));
  }

  w.mode = 'playing';
  w.worldMapContext = 'inspect';
  sound.playHorn(false);
  const def = getIslandDef(targetIslandId);
  const lang = getLanguage();
  const dockCost = getDockBuildResourceCost(targetIslandId);
  showBanner(
    w,
    def.name[lang],
    w.dock.built
      ? 'Ouro, Diamantes e Tripulação a bordo · Recursos desta ilha restaurados!'
      : `Desembarque! Construa o Porto (${dockCost.coins}🪙 + Madeira/Pedra/Ferro) e explore os segredos da ilha!`,
    w.crest.secondaryColor
  );
  syncCurrentIslandProgress(w);
  saveCampaign(w);
  return true;
}

function getOuterDefensiveWall(w: WorldState, side: -1 | 1): Wall | null {
  const sideWalls = w.walls
    .filter((wall) => wall.side === side && wall.level > 0 && !wall.destroyed)
    .sort((a, b) => Math.abs(b.x - getCenterX(w)) - Math.abs(a.x - getCenterX(w)));
  return sideWalls[0] ?? null;
}

function countPendingFlyingCoins(w: WorldState, targetType: PromptTargetType, targetId: number): number {
  let count = 0;
  for (const fc of w.flyingCoins) {
    if (fc.targetType === targetType && fc.targetId === targetId) count++;
  }
  return count;
}

function countFarmersAssignedToFarm(w: WorldState, farmId: number): number {
  let c = 0;
  for (const v of w.villagers) {
    if (v.role === 'producer' && v.assignedFarmId === farmId && v.state !== 'embarked' && v.state !== 'boarding') {
      c++;
    }
  }
  return c;
}

export function countArchersAssignedToTower(w: WorldState, towerId: number): number {
  let c = 0;
  for (const v of w.villagers) {
    if (v.role === 'archer' && v.assignedTowerId === towerId && v.state !== 'embarked' && v.state !== 'boarding') {
      c++;
    }
  }
  return c;
}

function markActionClassCompleted(w: WorldState, actionClass: string): void {
  const map = (w.completedActionClasses = w.completedActionClasses ?? {});
  map[actionClass] = true;
}

function countInFlightCoinsToMonarch(w: WorldState, monarchIndex: number): number {
  let count = 0;
  for (const fc of w.flyingCoins) {
    if (fc.targetType === 'banker_withdraw' && monarchIndex === 0) count += 1;
    else if (fc.targetType === 'villager_tribute' && fc.targetId === monarchIndex) count += 1;
  }
  return count;
}

export function withdrawFromBanker(w: WorldState): boolean {
  const m = w.monarchs[0];
  if (!m || w.mode !== 'playing' || w.hall.level < 2) return false;
  if (Math.abs(m.x - w.banker.x) > 46) return false;
  if (w.banker.balance <= 0) return false;
  const inFlightToMonarch = countInFlightCoinsToMonarch(w, 0);
  const room = Math.max(0, m.maxCoins - (m.coins + inFlightToMonarch));
  if (room <= 0) {
    showBanner(w, 'BOLSA CHEIA', `Sua bolsa comporta até ${m.maxCoins} moedas!`, '#ffe066');
    return false;
  }
  const take = Math.min(w.banker.balance, room);
  w.banker.balance -= take;
  sound.playCoinDrop();
  spawnBurst(w, w.banker.x, GROUND_Y - 18, 8, '#ffe066', 'spark', 40);
  for (let i = 0; i < take; i++) {
    w.flyingCoins.push({
      id: uid(w),
      startX: w.banker.x + ((i % 3) - 1) * 3,
      startY: GROUND_Y - 18,
      targetX: m.x,
      targetY: GROUND_Y - 16 - m.flyY,
      progress: -i * 0.14,
      duration: 0.34,
      currency: 'coin',
      targetType: 'banker_withdraw',
      targetId: 0,
    });
  }
  return true;
}

function ringShipBell(w: WorldState): void {
  w.boat.bellRung = true;
  w.boat.bellRingTimer = 1.8;
  sound.playBell(w.boat.bellX);
  spawnBurst(w, w.boat.bellX + 2, GROUND_Y - 20, 12, '#ffe066', 'spark', 44);

  const limits: Array<{ role: VillagerRole; current: () => number }> = [
    { role: 'archer', current: () => w.boat.crewArchers },
    { role: 'warrior', current: () => w.boat.crewWarriors },
    { role: 'spearman', current: () => w.boat.crewSpearmen ?? 0 },
    { role: 'producer', current: () => w.boat.crewProducers },
    { role: 'builder', current: () => w.boat.crewBuilders },
  ];

  let called = 0;
  for (const item of limits) {
    const alreadyBoarding = w.villagers.filter((v) => v.role === item.role && v.state === 'boarding').length;
    const slotsLeft = MAX_CREW_PER_CLASS - item.current() - alreadyBoarding;
    if (slotsLeft <= 0) continue;

    const candidates = w.villagers
      .filter((v) => v.role === item.role && v.state !== 'boarding' && v.state !== 'embarked')
      .sort((a, b) => Math.abs(a.x - w.boat.x) - Math.abs(b.x - w.boat.x));

    for (let i = 0; i < Math.min(slotsLeft, candidates.length); i++) {
      candidates[i].state = 'boarding';
      candidates[i].assignedFarmId = null;
      candidates[i].assaultPortalId = null;
      candidates[i].orderFlashTimer = 2.0;
      candidates[i].orderDir = w.boat.x >= candidates[i].x ? 1 : -1;
      called++;
    }
  }

  showBanner(
    w,
    'SINO DO DRAKKAR TOCADO!',
    called > 0
      ? `${called} tripulantes marchando para o barco (máx 4 de cada classe)`
      : 'Tripulação máxima já embarcada ou sem tropas livres',
    '#ffe066'
  );
}

export function computeActivePrompt(w: WorldState, m: Monarch): FloatingPrompt | null {
  if (!m.hasCrown) return null;
  if (w.kingdomClash?.active) {
    const clashPrompt = computeClashSpecialPrompt(w, m);
    if (clashPrompt) {
      clashPrompt.pending = countPendingFlyingCoins(w, clashPrompt.targetType, clashPrompt.targetId);
      return clashPrompt;
    }
  }
  let best: FloatingPrompt | null = null;
  let bestDist = 36;
  const curMetalId = getIslandMetalId(w.currentIsland);
  const curMetal = PRECIOUS_METALS[curMetalId];
  const curOreHave = w.resources.preciousOres?.[curMetalId] ?? 0;

  // 1. Hall / Castle (Lv 0 -> 10, capped by Island 1 = Lv 2 and +1 per next island; Lv 4+ requires Ancião das Obras!)
  const hallDist = Math.abs(m.x - w.hall.x);
  if (!w.kingdomClash?.active && w.hall.level < MAX_KINGDOM_LEVEL && !w.hall.underConstruction && hallDist < 34 && hallDist < bestDist) {
    const maxAllowed = getIslandMaxKingdomLevel(w);
    const resCost = getHallUpgradeResourceCost(w.hall.level, w.currentIsland);
    const pending = countPendingFlyingCoins(w, 'hall', 0);
    if (w.hall.level >= maxAllowed) {
      bestDist = hallDist;
      let reason = 'Navegue para a próxima ilha!';
      if (w.currentIsland === 1) {
        reason = 'Ilha I: máx Nv.2 · Zarpe no Drakkar!';
      } else if (!isConstructionBuffActive(w) || !isForgeBuffActive(w)) {
        reason = 'Ative Buffs Construção e Forja nesta ilha!';
      }
      best = {
        x: w.hall.x,
        y: GROUND_Y - (w.hall.level === 0 ? 30 : 58),
        label: `REINO NV.${w.hall.level}/${maxAllowed}`,
        cost: 0,
        paid: 0,
        pending: 0,
        blockedReason: reason,
        targetType: 'hall',
        targetId: 0,
      };
    } else if (resCost.coins > 0 && w.hall.coinsPaid < resCost.coins) {
      bestDist = hallDist;
      const nextLv = w.hall.level + 1;
      const needsBuilderElder = nextLv >= 4;
      const oreNeeded = nextLv >= 7 ? 2 : nextLv >= 4 ? 1 : 0;
      let blockedReason: string | undefined;
      if (needsBuilderElder && m.ridingElderId !== 'builder_elder') {
        blockedReason = 'Exige Ancião das Obras no cavalo (1◆)';
      } else if (oreNeeded > 0 && curOreHave < oreNeeded) {
        blockedReason = `Falta ${oreNeeded - curOreHave} ${curMetal.name} (Mina)`;
      }
      const label =
        w.hall.level === 0
          ? t('prompt_light_fire')
          : `${t('prompt_jarl_hall')} Nv.${nextLv}${oreNeeded > 0 ? ` (+${oreNeeded} Minério)` : ''}`;
      best = {
        x: w.hall.x,
        y: GROUND_Y - (w.hall.level === 0 ? 30 : 58),
        label,
        actionClass: w.hall.level === 0 ? 'hall_fire' : 'hall_upgrade',
        cost: resCost.coins,
        paid: w.hall.coinsPaid,
        pending,
        woodCost: resCost.wood,
        stoneCost: resCost.stone,
        ironCost: resCost.iron,
        blockedReason,
        targetType: 'hall',
        targetId: 0,
      };
    }
  }

  // 1b. Castle Banker (unlocks at Kingdom Lv.2; accepts ALL coins & yields 2%..10%/day!)
  if (w.hall.level >= 2) {
    const bankDist = Math.abs(m.x - w.banker.x);
    if (bankDist < 26 && bankDist < bestDist) {
      const ratePct = getBankerDailyRatePct(w.hall.level);
      const pending = countPendingFlyingCoins(w, 'banker', 0);
      bestDist = bankDist;
      best = {
        x: w.banker.x,
        y: GROUND_Y - 38,
        label: t('prompt_banker'),
        actionClass: 'banker',
        cost: 1,
        paid: 0,
        pending,
        canWithdraw: w.banker.balance > 0,
        bankBalance: w.banker.balance,
        bankRatePct: ratePct,
        targetType: 'banker',
        targetId: 0,
      };
    }
  }

  // 1c. Forge (Ancião da Força required to forge Armors & convert Ores/Stone/Wood into other resources!)
  if (w.hall.level >= 1 && w.forge) {
    const forgeDist = Math.abs(m.x - w.forge.x);
    if (forgeDist < 26 && forgeDist < bestDist) {
      if (!w.forge.built && !w.forge.underConstruction) {
        const fCost = getForgeBuildResourceCost();
        const pending = countPendingFlyingCoins(w, 'forge_build', 0);
        if (w.forge.coinsPaid < fCost.coins) {
          bestDist = forgeDist;
          best = {
            x: w.forge.x,
            y: GROUND_Y - 42,
            label: t('prompt_forge_build'),
            actionClass: 'forge_build',
            cost: fCost.coins,
            paid: w.forge.coinsPaid,
            pending,
            woodCost: fCost.wood,
            stoneCost: fCost.stone,
            ironCost: fCost.iron,
            targetType: 'forge_build',
            targetId: 0,
          };
        }
      } else if (w.forge.built) {
        const hasForgeElder = m.ridingElderId === 'forge_elder';
        const armorSlot = getIslandArmorSlot(w.currentIsland);
        const armorDef = ARMOR_DEFS[armorSlot];
        const metalDef = PRECIOUS_METALS[armorDef.metalId];
        const alreadyForged = Boolean(m.armor?.[armorSlot]);
        const oreHave = w.resources.preciousOres?.[armorDef.metalId] ?? 0;
        const armorPaid = w.forge.armorCoinsPaid ?? 0;

        // Only switch the Forge to Armor Forging / Resource Transmutation when Ancião da Força is actually mounted!
        // Otherwise ALWAYS offer Iron Smelting (Wood + Stone -> Iron) so players are never softlocked on Islands 1-2.
        if (hasForgeElder && !alreadyForged && (oreHave >= armorDef.oreCost || armorPaid > 0)) {
          const pending = countPendingFlyingCoins(w, 'forge_armor', 0);
          if (armorPaid < armorDef.coinCost) {
            bestDist = forgeDist;
            best = {
              x: w.forge.x,
              y: GROUND_Y - 42,
              label: `Forjar ${armorDef.name} (${armorDef.oreCost} ${metalDef.name.split(' ')[0]})`,
              actionClass: 'forge_armor',
              cost: armorDef.coinCost,
              paid: armorPaid,
              pending,
              woodCost: armorDef.woodCost,
              stoneCost: armorDef.stoneCost,
              ironCost: 0,
              targetType: 'forge_armor',
              targetId: 0,
            };
          }
        } else if (hasForgeElder) {
          // Ancião da Força exclusive Resource Transmutation at the Forge!
          const pending = countPendingFlyingCoins(w, 'forge_convert', 0);
          bestDist = forgeDist;
          best = {
            x: w.forge.x,
            y: GROUND_Y - 42,
            label: 'Converter Recursos (Ancião da Força)',
            actionClass: 'forge_convert',
            cost: 1,
            paid: 0,
            pending,
            targetType: 'forge_convert',
            targetId: 0,
          };
        } else if (w.forge.smeltQueue < 5) {
          const sCost = getForgeSmeltResourceCost();
          const pending = countPendingFlyingCoins(w, 'forge_smelt', 0);
          if (w.forge.smeltCoinsPaid < sCost.coins) {
            const outIron = getForgeIronOutput(w);
            bestDist = forgeDist;
            best = {
              x: w.forge.x,
              y: GROUND_Y - 42,
              label: `${t('prompt_forge_smelt')} (+${outIron} Ferro)`,
              actionClass: 'forge_smelt',
              cost: sCost.coins,
              paid: w.forge.smeltCoinsPaid,
              pending,
              woodCost: sCost.wood,
              stoneCost: sCost.stone,
              ironCost: 0,
              targetType: 'forge_smelt',
              targetId: 0,
            };
          }
        }
      }
    }
  }

  // 1d. Resource Storage Warehouses (Wood, Stone, Iron — build & upgrade Lv.1..5 to expand storage capacity!)
  if (w.hall.level >= 1 && w.warehouses?.length) {
    for (const wh of w.warehouses) {
      if (wh.underConstruction || wh.level >= MAX_WAREHOUSE_LEVEL) continue;
      const whDist = Math.abs(m.x - wh.x);
      if (whDist < 24 && whDist < bestDist) {
        const wCost = getWarehouseUpgradeResourceCost(wh.kind, wh.level);
        if (wCost.coins <= 0) continue;
        const pending = countPendingFlyingCoins(w, 'warehouse_build', wh.id);
        if (wh.coinsPaid < wCost.coins) {
          const nextLv = wh.level + 1;
          const nextCap = getWarehouseCapacityForLevel(wh.kind, nextLv);
          const kindLabel = getStorageResourceLabel(wh.kind);
          bestDist = whDist;
          best = {
            x: wh.x,
            y: GROUND_Y - 40,
            label: `Armazém ${kindLabel} Nv.${nextLv} (${nextCap})`,
            actionClass: 'warehouse_build',
            cost: wCost.coins,
            paid: wh.coinsPaid,
            pending,
            woodCost: wCost.wood,
            stoneCost: wCost.stone,
            ironCost: wCost.iron,
            targetType: 'warehouse_build',
            targetId: wh.id,
          };
        }
      }
    }
  }

  // 2. Tool Shops (Hammer, Bow & Spear at Lv 1; Seed & Sword at Lv 2+)
  if (w.hall.level >= 1) {
    for (const shop of w.shops) {
      if (!isShopUnlocked(w, shop.kind)) continue;
      const d = Math.abs(m.x - shop.x);
      if (d < 22 && d < bestDist && shop.stock < shop.maxStock) {
        const pending = countPendingFlyingCoins(w, 'shop', shop.id);
        const shopCost = shop.kind === 'sword' ? 3 : 2;
        if (shop.coinsPaid < shopCost) {
          bestDist = d;
          const labelMap: Record<ToolShopKind, string> = {
            bow: t('prompt_bow'),
            hammer: t('prompt_hammer'),
            sword: t('prompt_sword'),
            spear: 'Tenda de Lanças',
            seed: t('prompt_seed'),
          };
          best = {
            x: shop.x,
            y: GROUND_Y - 38,
            label: labelMap[shop.kind],
            actionClass: `shop_${shop.kind}`,
            cost: shopCost,
            paid: shop.coinsPaid,
            pending,
            targetType: 'shop',
            targetId: shop.id,
          };
        }
      }
    }
  }

  // 3. Farms (Unlocked at Kingdom Lv >= 2; scales Lv 1..10; Lv 4+ requires Ancião das Obras!)
  if (isFarmsUnlocked(w)) {
    for (const farm of w.farms) {
      if (farm.underConstruction) continue;
      const fCost = getFarmUpgradeResourceCost(farm.level, w.hall.level, w.currentIsland);
      if (fCost.coins <= 0) continue;
      const d = Math.abs(m.x - farm.x);
      if (d < 26 && d < bestDist) {
        const pending = countPendingFlyingCoins(w, 'farm', farm.id);
        if (farm.coinsPaid < fCost.coins) {
          bestDist = d;
          const nextLv = farm.level + 1;
          let blockedReason: string | undefined;
          if (nextLv >= 4 && m.ridingElderId !== 'builder_elder') {
            blockedReason = 'Exige Ancião das Obras no cavalo (1◆)';
          } else if (nextLv >= 4 && curOreHave < 1) {
            blockedReason = `Falta 1 ${curMetal.name} (Mina)`;
          }
          best = {
            x: farm.x,
            y: GROUND_Y - 40,
            label:
              farm.level === 0
                ? t('prompt_farm_build')
                : `${t('prompt_farm_upgrade')} Nv.${nextLv}`,
            actionClass: farm.level === 0 ? 'farm_build' : 'farm_upgrade',
            cost: fCost.coins,
            paid: farm.coinsPaid,
            pending,
            woodCost: fCost.wood,
            stoneCost: fCost.stone,
            ironCost: fCost.iron,
            blockedReason,
            targetType: 'farm',
            targetId: farm.id,
          };
        }
      }
    }
  }

  // 3b. Archer Towers (Lv 1..10 matching Kingdom level; Lv 3+ requires Ancião das Obras!)
  if (w.hall.level >= 1) {
    for (const tower of w.towers) {
      if (tower.underConstruction) continue;
      const tCost = getTowerUpgradeResourceCost(
        tower.level,
        w.hall.level,
        tower.destroyed,
        tower.previousLevel,
        w.currentIsland
      );
      if (tCost.coins <= 0) continue;
      const d = Math.abs(m.x - tower.x);
      if (d < 24 && d < bestDist) {
        const pending = countPendingFlyingCoins(w, 'tower', tower.id);
        if (tower.coinsPaid < tCost.coins) {
          bestDist = d;
          const nextLv = tower.destroyed ? Math.max(1, tower.previousLevel) : tower.level + 1;
          let blockedReason: string | undefined;
          if (!tower.destroyed && nextLv >= 3 && m.ridingElderId !== 'builder_elder') {
            blockedReason = 'Exige Ancião das Obras no cavalo (1◆)';
          } else if (!tower.destroyed && nextLv >= 4 && curOreHave < 1) {
            blockedReason = `Falta 1 ${curMetal.name} (Mina)`;
          }
          const label = tower.destroyed
            ? t('prompt_tower_reform')
            : tower.level === 0
              ? t('prompt_tower_build')
              : `${t('prompt_tower_upgrade')} Nv.${nextLv}`;
          best = {
            x: tower.x,
            y: GROUND_Y - Math.max(34, getTowerHeight(tower.level) + 12),
            label,
            actionClass: tower.destroyed ? 'tower_reform' : tower.level === 0 ? 'tower_build' : 'tower_upgrade',
            cost: tCost.coins,
            paid: tower.coinsPaid,
            pending,
            woodCost: tCost.wood,
            stoneCost: tCost.stone,
            ironCost: tCost.iron,
            blockedReason,
            targetType: 'tower',
            targetId: tower.id,
          };
        }
      }
    }
  }

  // 3c. Island Construction & Forge Buff Altars (Islands 2..9)
  if (w.hall.level >= 1) {
    for (const buff of w.islandBuffs) {
      if (buff.active) continue;
      const d = Math.abs(m.x - buff.x);
      if (d < 28 && d < bestDist) {
        const bCost = getIslandBuffResourceCost(buff.kind, w.currentIsland);
        const targetType: PromptTargetType =
          buff.kind === 'construction' ? 'buff_construction' : 'buff_forge';
        const pending = countPendingFlyingCoins(w, targetType, 0);
        if (buff.coinsPaid < bCost.coins) {
          bestDist = d;
          best = {
            x: buff.x,
            y: GROUND_Y - 46,
            label:
              buff.kind === 'construction'
                ? t('prompt_buff_construction')
                : t('prompt_buff_forge'),
            actionClass: targetType,
            cost: bCost.coins,
            paid: buff.coinsPaid,
            pending,
            woodCost: bCost.wood,
            stoneCost: bCost.stone,
            ironCost: bCost.iron,
            targetType,
            targetId: 0,
          };
        }
      }
    }
  }

  // 4. Dock Construction (on Islands 2..9 before sailing again!)
  if (w.hall.level >= 1 && w.dock.required && !w.dock.built && !w.dock.underConstruction) {
    const d = Math.abs(m.x - w.dock.x);
    if (d < 34 && d < bestDist) {
      const dockCost = getDockBuildResourceCost(w.currentIsland);
      const pending = countPendingFlyingCoins(w, 'dock_build', 0);
      if (w.dock.coinsPaid < dockCost.coins) {
        bestDist = d;
        best = {
          x: w.dock.x,
          y: GROUND_Y - 40,
          label: t('prompt_dock_build'),
          actionClass: 'dock_build',
          cost: dockCost.coins,
          paid: w.dock.coinsPaid,
          pending,
          woodCost: dockCost.wood,
          stoneCost: dockCost.stone,
          ironCost: dockCost.iron,
          targetType: 'dock_build',
          targetId: 0,
        };
      }
    }
  }

  // 5. Drakkar Boat: Build (Island 1) OR Sail (10 coins once built & dock ready)
  if (w.hall.level >= 1) {
    const boatDist = Math.abs(m.x - w.boat.x);
    if (!w.boat.built && !w.boat.underConstruction && boatDist < 34 && boatDist < bestDist) {
      const boatCost = getBoatBuildResourceCost();
      const pending = countPendingFlyingCoins(w, 'boat_build', 0);
      if (w.boat.coinsPaid < boatCost.coins) {
        bestDist = boatDist;
        best = {
          x: w.boat.x,
          y: GROUND_Y - 48,
          label: t('prompt_boat_build'),
          actionClass: 'boat_build',
          cost: boatCost.coins,
          paid: w.boat.coinsPaid,
          pending,
          woodCost: boatCost.wood,
          stoneCost: boatCost.stone,
          ironCost: boatCost.iron,
          targetType: 'boat_build',
          targetId: 0,
        };
      }
    } else if (w.boat.built && w.dock.built && boatDist < 32 && boatDist < bestDist) {
      const pending = countPendingFlyingCoins(w, 'boat_sail', 0);
      if (w.boat.sailCoinsPaid < BOAT_SAIL_COST) {
        bestDist = boatDist;
        best = {
          x: w.boat.x,
          y: GROUND_Y - 52,
          label: t('prompt_boat_sail'),
          actionClass: 'boat_sail',
          cost: BOAT_SAIL_COST,
          paid: w.boat.sailCoinsPaid,
          pending,
          targetType: 'boat_sail',
          targetId: 0,
        };
      }
    }

    // 6. Ship Bell (1 coin to call up to 4 archers, 4 swordsmen, 4 farmers, 4 builders!)
    if (w.boat.built && w.dock.built) {
      const bellDist = Math.abs(m.x - w.boat.bellX);
      if (bellDist < 22 && bellDist < bestDist) {
        const pending = countPendingFlyingCoins(w, 'boat_bell', 0);
        bestDist = bellDist;
        best = {
          x: w.boat.bellX,
          y: GROUND_Y - 38,
          label: t('prompt_boat_bell'),
          actionClass: 'boat_bell',
          cost: BELL_COST,
          paid: 0,
          pending,
          targetType: 'boat_bell',
          targetId: 0,
        };
      }
    }
  }

  // 7. Walls (Lv 1..10 matching Kingdom level!)
  if (w.hall.level >= 1) {
    for (const wall of w.walls) {
      if (wall.underConstruction) continue;
      const wCost = getWallUpgradeResourceCost(
        wall.level,
        w.hall.level,
        wall.destroyed,
        wall.previousLevel,
        w.currentIsland
      );
      if (wCost.coins <= 0) continue;
      const d = Math.abs(m.x - wall.x);
      if (d < 26 && d < bestDist) {
        const pending = countPendingFlyingCoins(w, 'wall', wall.id);
        if (wall.coinsPaid < wCost.coins) {
          bestDist = d;
          const nextLv = wall.destroyed ? Math.max(1, wall.previousLevel) : wall.level + 1;
          let blockedReason: string | undefined;
          if (!wall.destroyed && nextLv >= 4 && m.ridingElderId !== 'builder_elder') {
            blockedReason = 'Exige Ancião das Obras no cavalo (1◆)';
          } else if (!wall.destroyed && nextLv >= 4 && curOreHave < 1) {
            blockedReason = `Falta 1 ${curMetal.name} (Mina)`;
          }
          const label = wall.destroyed
            ? t('prompt_wall_reform')
            : wall.level === 0
              ? t('prompt_wall_build')
              : `${t('prompt_wall_upgrade')} Nv.${nextLv}`;
          best = {
            x: wall.x,
            y: GROUND_Y - Math.max(30, getWallHeight(wall.level) + 12),
            label,
            actionClass: wall.destroyed ? 'wall_reform' : wall.level === 0 ? 'wall_build' : 'wall_upgrade',
            cost: wCost.coins,
            paid: wall.coinsPaid,
            pending,
            woodCost: wCost.wood,
            stoneCost: wCost.stone,
            ironCost: wCost.iron,
            blockedReason,
            targetType: 'wall',
            targetId: wall.id,
          };
        }
      }
    }
  }

  // 7b. God Shrine (Diamonds + Coins + Subject Tributes marching in queue to ascend!)
  if (w.godShrine && !w.godShrine.ritualActive) {
    const d = Math.abs(m.x - w.godShrine.x);
    if (d < 30 && d < bestDist) {
      const godDef = GOD_DEFS[w.godShrine.godId];
      const pending = countPendingFlyingCoins(w, 'god_shrine', 0);
      if (!w.godShrine.unlocked) {
        if (w.godShrine.diamondsPaid < godDef.diamondCost) {
          bestDist = d;
          best = {
            x: w.godShrine.x,
            y: GROUND_Y - 48,
            label: `${godDef.name.toUpperCase()} (${godDef.diamondCost}◆ · ${godDef.tributeCount} súd.)`,
            actionClass: 'god_unlock',
            cost: godDef.diamondCost,
            paid: w.godShrine.diamondsPaid,
            pending,
            currency: 'diamond',
            targetType: 'god_shrine',
            targetId: 0,
          };
        }
      } else if (w.activeGod !== w.godShrine.godId) {
        if (w.godShrine.coinsPaid < godDef.coinCost) {
          const availSubjects = getEligibleTributeSubjects(w).length;
          bestDist = d;
          best = {
            x: w.godShrine.x,
            y: GROUND_Y - 48,
            label: `INVOCAR ${godDef.name.toUpperCase()} (${godDef.tributeCount} súditos)`,
            actionClass: 'god_invoke',
            cost: godDef.coinCost,
            paid: w.godShrine.coinsPaid,
            pending,
            currency: 'coin',
            blockedReason:
              availSubjects < godDef.tributeCount
                ? `Precisa ${godDef.tributeCount} súditos (tem ${availSubjects})`
                : undefined,
            targetType: 'god_shrine',
            targetId: 0,
          };
        }
      }
    }
  }

  // 7b2. Divine Weapon / Magic Shrine (1 unique weapon per island, 1 weapon per Monarch, never duplicated!)
  if (w.weaponShrine) {
    const d = Math.abs(m.x - w.weaponShrine.x);
    if (d < 30 && d < bestDist && m.weapon !== w.weaponShrine.weaponId) {
      const wDef = WEAPON_DEFS[w.weaponShrine.weaponId];
      const heldByOther = w.monarchs.some((other) => other !== m && other.weapon === w.weaponShrine!.weaponId);
      const pending = countPendingFlyingCoins(w, 'weapon_shrine', 0);
      if (w.weaponShrine.coinsPaid < wDef.coinCost) {
        bestDist = d;
        best = {
          x: w.weaponShrine.x,
          y: GROUND_Y - 46,
          label: `${wDef.name.toUpperCase()} (${wDef.shortTag})`,
          actionClass: 'weapon_shrine',
          cost: wDef.coinCost,
          paid: w.weaponShrine.coinsPaid,
          pending,
          currency: 'coin',
          blockedReason: heldByOther ? 'Em uso por outro Monarca' : undefined,
          targetType: 'weapon_shrine',
          targetId: 0,
        };
      }
    }
  }

  // 7b3. Precious Metal Mine (Pay 2 coins to send Builders to mine precious ore for Forging Armor!)
  if (w.preciousMine && !w.preciousMine.marked) {
    const d = Math.abs(m.x - w.preciousMine.x);
    if (d < 30 && d < bestDist) {
      const metalDef = PRECIOUS_METALS[w.preciousMine.metalId];
      const pending = countPendingFlyingCoins(w, 'precious_mine', w.preciousMine.id);
      if (w.preciousMine.coinsPaid < 2) {
        bestDist = d;
        best = {
          x: w.preciousMine.x,
          y: GROUND_Y - 44,
          label: `Minerar ${metalDef.name} (+3)`,
          actionClass: 'precious_mine',
          cost: 2,
          paid: w.preciousMine.coinsPaid,
          pending,
          currency: 'coin',
          targetType: 'precious_mine',
          targetId: w.preciousMine.id,
        };
      }
    }
  }

  // 7b3b. Yggdrasil — Giant World Tree on Island 6 (Pay 3 coins for Builders to harvest +3 Sacred Yggdrasil Wood!)
  if (w.yggdrasilTree && !w.yggdrasilTree.marked) {
    const d = Math.abs(m.x - w.yggdrasilTree.x);
    if (d < 42 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'yggdrasil', w.yggdrasilTree.id);
      if (w.yggdrasilTree.coinsPaid < 3) {
        bestDist = d;
        best = {
          x: w.yggdrasilTree.x,
          y: GROUND_Y - 68,
          label: 'Colher Madeira de Yggdrasil (+3)',
          actionClass: 'yggdrasil',
          cost: 3,
          paid: w.yggdrasilTree.coinsPaid,
          pending,
          currency: 'coin',
          targetType: 'yggdrasil',
          targetId: w.yggdrasilTree.id,
        };
      }
    }
  }

  // 7b3c. 3 Elemental Staff Forging Altars (Fire, Ice, Thunder — Diamonds + Coins + Wood + Stone + Elemental Stone + Yggdrasil Wood!)
  if (w.hall.level >= 1) {
    for (const altar of w.staffAltars ?? []) {
      const d = Math.abs(m.x - altar.x);
      if (d >= 18 || d >= bestDist) continue;
      if (m.weapon === altar.staffId) continue;
      const rec = ELEMENTAL_STAFF_RECIPES[altar.staffId];
      const wDef = WEAPON_DEFS[altar.staffId];
      const stoneDef = ELEMENTAL_STONE_DEFS[rec.stoneKind];
      const altarIdx = ELEMENTAL_STAFF_ORDER.indexOf(altar.staffId);
      const heldByOther = w.monarchs.some((other) => other !== m && other.weapon === altar.staffId);
      const pending = countPendingFlyingCoins(w, 'staff_altar', altarIdx);

      if (altar.forged) {
        if (pending === 0) {
          bestDist = d;
          best = {
            x: altar.x,
            y: GROUND_Y - 40,
            label: `Equipar ${wDef.name}`,
            actionClass: 'staff_equip',
            cost: 1,
            paid: 0,
            pending,
            currency: 'coin',
            blockedReason: heldByOther ? 'Em uso por outro Monarca' : undefined,
            targetType: 'staff_altar',
            targetId: altarIdx,
          };
        }
        continue;
      }

      const stoneHave = w.resources.elementalStones?.[rec.stoneKind] ?? 0;
      const yggHave = w.resources.yggdrasilWood ?? 0;
      let blockedReason: string | undefined;
      if (heldByOther) {
        blockedReason = 'Em uso por outro Monarca';
      } else if (stoneHave < 1) {
        blockedReason = `Falta ${stoneDef.name} (Portal Ilha ${stoneDef.islandId})`;
      } else if (yggHave < rec.yggdrasilWoodCost) {
        blockedReason = `Falta ${rec.yggdrasilWoodCost - yggHave} Mad. Yggdrasil (Ilha VI)`;
      }

      if (altar.diamondsPaid < rec.diamondCost) {
        bestDist = d;
        best = {
          x: altar.x,
          y: GROUND_Y - 42,
          label: `Forjar ${wDef.name} (${rec.diamondCost}◆ · ${stoneDef.shortName} · ${rec.yggdrasilWoodCost} Ygg)`,
          actionClass: 'staff_forge',
          cost: rec.diamondCost,
          paid: altar.diamondsPaid,
          pending,
          currency: 'diamond',
          blockedReason,
          targetType: 'staff_altar',
          targetId: altarIdx,
        };
      } else if (altar.coinsPaid < rec.coinCost) {
        bestDist = d;
        best = {
          x: altar.x,
          y: GROUND_Y - 42,
          label: `Forjar ${wDef.name} (${stoneDef.shortName} + ${rec.yggdrasilWoodCost} Ygg)`,
          actionClass: 'staff_forge',
          cost: rec.coinCost,
          paid: altar.coinsPaid,
          pending,
          currency: 'coin',
          woodCost: rec.woodCost,
          stoneCost: rec.stoneCost,
          ironCost: 0,
          blockedReason,
          targetType: 'staff_altar',
          targetId: altarIdx,
        };
      }
    }
  }

  // 7b4. Nordic Elders (Resgatar na Cabana por 4🪙 · Chamar para montar atrás do cavalo por 1◆!)
  for (const elder of w.elders ?? []) {
    const def = ELDER_DEFS[elder.id];
    const eIdx = ELDER_ORDER.indexOf(elder.id);
    if (!elder.rescued) {
      const d = Math.abs(m.x - elder.cottageX);
      if (d < 30 && d < bestDist) {
        const pending = countPendingFlyingCoins(w, 'elder_rescue', eIdx);
        if (elder.rescueCoinsPaid < def.rescueCoins) {
          bestDist = d;
          best = {
            x: elder.cottageX,
            y: GROUND_Y - 42,
            label: `Resgatar ${def.name}`,
            actionClass: 'elder_rescue',
            cost: def.rescueCoins,
            paid: elder.rescueCoinsPaid,
            pending,
            currency: 'coin',
            targetType: 'elder_rescue',
            targetId: eIdx,
          };
        }
      }
    } else if (elder.state === 'walking') {
      const d = Math.abs(m.x - elder.x);
      if (d < 22 && d < bestDist) {
        const pending = countPendingFlyingCoins(w, 'elder_summon', eIdx);
        if (pending === 0) {
          bestDist = d;
          best = {
            x: elder.x,
            y: GROUND_Y - 32,
            label: `Montar ${def.name} (1◆)`,
            actionClass: 'elder_summon',
            cost: 1,
            paid: 0,
            pending,
            currency: 'diamond',
            targetType: 'elder_summon',
            targetId: eIdx,
          };
        }
      }
    }
  }

  // 7c. Special Mount Shrine
  if (w.mountShrine) {
    const d = Math.abs(m.x - w.mountShrine.x);
    if (d < 30 && d < bestDist) {
      const mountDef = MOUNT_DEFS[w.mountShrine.mountId];
      const lang = getLanguage();
      const pending = countPendingFlyingCoins(w, 'mount_shrine', 0);
      if (!w.mountShrine.unlocked) {
        if (w.mountShrine.diamondsPaid < mountDef.diamondCost) {
          bestDist = d;
          best = {
            x: w.mountShrine.x,
            y: GROUND_Y - 42,
            label: `${mountDef.name[lang].toUpperCase()} (${mountDef.diamondCost}◆)`,
            actionClass: 'mount_unlock',
            cost: mountDef.diamondCost,
            paid: w.mountShrine.diamondsPaid,
            pending,
            currency: 'diamond',
            targetType: 'mount_shrine',
            targetId: 0,
          };
        }
      } else if (m.mount !== w.mountShrine.mountId) {
        const alreadyTamed = w.unlockedMounts.includes(w.mountShrine.mountId);
        const coinCost = alreadyTamed ? 2 : mountDef.coinCost;
        if (w.mountShrine.coinsPaid < coinCost) {
          bestDist = d;
          best = {
            x: w.mountShrine.x,
            y: GROUND_Y - 42,
            label: `${alreadyTamed ? 'MONTAR' : 'DOMAR'} ${mountDef.name[lang].toUpperCase()}`,
            actionClass: 'mount_tame',
            cost: coinCost,
            paid: w.mountShrine.coinsPaid,
            pending,
            currency: 'coin',
            targetType: 'mount_shrine',
            targetId: 0,
          };
        }
      }
    }
  }

  // 7d. Island Rune Puzzle / Secret (3 coins -> +2 Diamonds & +4 Gold!)
  if (w.puzzle && !w.puzzle.solved) {
    const d = Math.abs(m.x - w.puzzle.x);
    if (d < 30 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'puzzle', 0);
      if (w.puzzle.coinsPaid < 3) {
        bestDist = d;
        best = {
          x: w.puzzle.x,
          y: GROUND_Y - 42,
          label: 'ENIGMA RÚNICO (+2◆)',
          actionClass: 'puzzle',
          cost: 3,
          paid: w.puzzle.coinsPaid,
          pending,
          currency: 'coin',
          targetType: 'puzzle',
          targetId: 0,
        };
      }
    }
  }

  // 7e. Breweries on first vagrant camp of each side (15 coins + Wood + Stone -> 4 coins per beer, max 4 beers!)
  if (w.hall.level >= 1) {
    for (const camp of w.camps) {
      if (!camp.isBrewerySite) continue;
      const d = Math.abs(m.x - camp.x);
      if (d >= 30 || d >= bestDist) continue;
      if (!camp.isBrewery && !camp.breweryUnderConstruction) {
        const paid = camp.breweryCoinsPaid ?? 0;
        const pending = countPendingFlyingCoins(w, 'brewery_build', camp.id);
        if (paid < BREWERY_BUILD_COST.coins) {
          bestDist = d;
          best = {
            x: camp.x,
            y: GROUND_Y - 46,
            label: 'CERVEJARIA',
            actionClass: 'brewery_build',
            cost: BREWERY_BUILD_COST.coins,
            paid,
            pending,
            woodCost: BREWERY_BUILD_COST.wood,
            stoneCost: BREWERY_BUILD_COST.stone,
            targetType: 'brewery_build',
            targetId: camp.id,
          };
        }
      } else if (camp.isBrewery && (camp.beerStock ?? 0) < BREWERY_MAX_BEERS) {
        const paid = camp.beerCoinsPaid ?? 0;
        const pending = countPendingFlyingCoins(w, 'brewery_beer', camp.id);
        if (paid < BREWERY_BEER_COST) {
          bestDist = d;
          best = {
            x: camp.x,
            y: GROUND_Y - 46,
            label: `CERVEJA (${camp.beerStock ?? 0}/${BREWERY_MAX_BEERS})`,
            actionClass: 'brewery_beer',
            cost: BREWERY_BEER_COST,
            paid,
            pending,
            targetType: 'brewery_beer',
            targetId: camp.id,
          };
        }
      }
    }
  }

  // 8. Nearest wanderer
  for (const v of w.villagers) {
    if (v.role !== 'wanderer') continue;
    const d = Math.abs(m.x - v.x);
    if (d < 28 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'wanderer', v.id);
      bestDist = d;
      best = {
        x: v.x,
        y: GROUND_Y - 32,
        label: t('prompt_recruit'),
        actionClass: 'wanderer',
        cost: 1,
        paid: 0,
        pending,
        targetType: 'wanderer',
        targetId: v.id,
      };
    }
  }

  // 8b. Berry bushes (Winter & Spring: pay 1 coin for farmers to harvest berries!)
  for (const bush of w.berryBushes ?? []) {
    if (bush.berries <= 0 || bush.marked) continue;
    const d = Math.abs(m.x - bush.x);
    if (d < 26 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'berry_bush', bush.id);
      bestDist = d;
      best = {
        x: bush.x,
        y: GROUND_Y - 28,
        label: 'COLHER FRUTINHAS',
        actionClass: 'berry_bush',
        cost: 1,
        paid: 0,
        pending,
        targetType: 'berry_bush',
        targetId: bush.id,
      };
    }
  }

  // 9. Rocks (3 sizes: P +5 / 30s, M +7 / 45s, G +15 / 90s)
  for (const rock of w.rocks) {
    if (rock.mined || rock.marked) continue;
    const d = Math.abs(m.x - rock.x);
    if (d < 26 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'rock', rock.id);
      const spec = getRockSpec(rock.size ?? sizeFromVariant(rock.variant));
      bestDist = d;
      best = {
        x: rock.x,
        y: GROUND_Y - 28,
        label: `${t('prompt_rock')} ${t(spec.sizeKey)} (+${spec.stone} · ${spec.time}s)`,
        actionClass: 'rock',
        cost: 1,
        paid: 0,
        pending,
        targetType: 'rock',
        targetId: rock.id,
      };
    }
  }

  // 10. Trees (3 sizes: P +4 / 20s, M +7 / 35s, G +12 / 60s)
  for (const tree of w.trees) {
    if (tree.chopped || tree.marked) continue;
    const d = Math.abs(m.x - tree.x);
    if (d < 26 && d < bestDist) {
      const pending = countPendingFlyingCoins(w, 'tree', tree.id);
      const spec = getTreeSpec(tree.size ?? sizeFromVariant(tree.variant));
      bestDist = d;
      best = {
        x: tree.x,
        y: GROUND_Y - 46,
        label: `${t('prompt_tree')} ${t(spec.sizeKey)} (+${spec.wood} · ${spec.time}s)`,
        actionClass: 'tree',
        cost: 1,
        paid: 0,
        pending,
        targetType: 'tree',
        targetId: tree.id,
      };
    }
  }

  return best;
}

function getSlotWorldPos(prompt: FloatingPrompt, slotIndex: number): { x: number; y: number } {
  if (prompt.targetType === 'banker') {
    return { x: prompt.x - 10, y: prompt.y - 4.5 };
  }
  if (prompt.cost > 10) {
    return { x: prompt.x, y: prompt.y - 4.5 };
  }
  const slotStep = 10;
  const slotsW = prompt.cost * slotStep - 3;
  const startX = prompt.x - slotsW / 2;
  return {
    x: startX + slotIndex * slotStep + 3.5,
    y: prompt.y - 4.5,
  };
}

function applyFlyingCoinArrival(w: WorldState, fc: FlyingCoin): void {
  if (fc.targetType === 'banker_withdraw') {
    const m = w.monarchs[0];
    if (m && m.coins < m.maxCoins) {
      m.coins += 1;
      w.resources.gold = m.coins;
      sound.playCoinPickup(fc.targetX);
      spawnBurst(w, m.x, GROUND_Y - 16 - m.flyY, 4, '#ffe066', 'spark', 24);
    } else {
      w.banker.balance += 1;
    }
    if (!w.flyingCoins.some((other) => other.targetType === 'banker_withdraw')) {
      saveCampaign(w);
    }
    return;
  }

  if (fc.targetType === 'villager_tribute') {
    const m = w.monarchs[fc.targetId] ?? w.monarchs[0];
    if (m && m.coins < m.maxCoins) {
      m.coins += 1;
      if (fc.targetId === 0 || m === w.monarchs[0]) {
        w.resources.gold = m.coins;
      }
      sound.playCoinPickup(fc.targetX);
      spawnBurst(w, m.x, GROUND_Y - 18 - m.flyY, 5, '#ffe066', 'spark', 28);
    } else if (m) {
      // Pouch filled mid-flight: drop gently on the ground so no coin is ever lost
      spawnCoin(w, m.x, GROUND_Y - 14 - m.flyY, (Math.random() - 0.5) * 28, -50, false, 0.28);
    }
    return;
  }

  sound.playCoinSlot(fc.targetX);
  spawnBurst(w, fc.targetX, fc.targetY, 6, fc.currency === 'diamond' ? '#7ef5ff' : '#ffe066', 'spark', 28);

  if (fc.targetType === 'banker') {
    w.banker.balance += 1;
    markActionClassCompleted(w, 'banker');
    spawnBurst(w, w.banker.x, GROUND_Y - 18, 5, '#ffe066', 'spark', 24);
    return;
  }

  if (
    fc.targetType === 'clash_campfire' ||
    fc.targetType === 'clash_statue' ||
    fc.targetType === 'clash_hall'
  ) {
    const payer = (fc.ownerUid ? w.monarchs.find((mon) => mon.playerUid === fc.ownerUid) : null) ?? w.monarchs[0];
    if (payer) {
      applyClashCoinPayment(w, payer, fc.targetType, fc.targetId);
    }
    return;
  }

  if (fc.targetType === 'wanderer') {
    const v = w.villagers.find((u) => u.id === fc.targetId && u.role === 'wanderer');
    if (v) {
      v.role = 'peasant';
      v.state = 'walking_to_center';
      if (w.kingdomClash?.active && fc.ownerUid) {
        v.ownerUid = fc.ownerUid;
      }
      w.stats.villagersRecruited += 1;
      markActionClassCompleted(w, 'wanderer');
      sound.playCoinPickup(fc.targetX);
      spawnBurst(w, v.x, GROUND_Y - 12, 8, '#f7d265', 'spark', 32);
    } else {
      spawnCoin(w, fc.targetX, GROUND_Y - 14, 0, -40, true, 0.2);
    }
    return;
  }

  if (fc.targetType === 'hall') {
    if (w.hall.underConstruction) return;
    const resCost = getHallUpgradeResourceCost(w.hall.level, w.currentIsland);
    const maxAllowed = getIslandMaxKingdomLevel(w);
    if (w.hall.level >= maxAllowed || resCost.coins <= 0) return;
    w.hall.coinsPaid += 1;
    if (w.hall.coinsPaid >= resCost.coins) {
      if (!hasRequiredMaterials(w, resCost)) {
        // Refund coin if materials changed mid-flight
        w.hall.coinsPaid = Math.max(0, w.hall.coinsPaid - 1);
        if (w.monarchs[0]) {
          w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
          w.resources.gold = w.monarchs[0].coins;
        }
        triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, resCost), fc.targetX);
        return;
      }
      const prevLevel = w.hall.level;
      const nextLv = prevLevel + 1;
      const oreNeeded = nextLv >= 7 ? 2 : nextLv >= 4 ? 1 : 0;
      const infusedMetalId = oreNeeded > 0 ? getIslandMetalId(w.currentIsland) : null;
      if (oreNeeded > 0 && infusedMetalId) {
        w.resources.preciousOres = w.resources.preciousOres ?? {};
        w.resources.preciousOres[infusedMetalId] = Math.max(0, (w.resources.preciousOres[infusedMetalId] ?? 0) - oreNeeded);
      }
      consumeMaterials(w, resCost);
      w.hall.coinsPaid = 0;

      // Lv 0 -> 1 lights the campfire immediately (builders cannot be recruited yet)
      if (prevLevel === 0) {
        w.hall.level = 1;
        w.hall.underConstruction = false;
        w.hall.buildProgress = 0;
        w.hall.targetLevel = 1;
        markActionClassCompleted(w, 'hall_fire');
        sound.playBuildComplete(fc.targetX);
        spawnBurst(w, w.hall.x, GROUND_Y - 26, 20, '#ffba52', 'ember', 60);
        for (const shop of w.shops) {
          if (shop.kind === 'hammer' || shop.kind === 'bow' || shop.kind === 'spear') shop.built = true;
        }
        showBanner(
          w,
          'REINO NV.1 — FOGUEIRA ACESA',
          'Tendas de Martelo, Arco e Lança liberadas!',
          w.crest.secondaryColor
        );
        syncCurrentIslandProgress(w);
        saveCampaign(w);
      } else {
        // Lv 1->2 .. Lv 9->10 enter an animated intermediate stage until builders finish the upgrade!
        w.hall.underConstruction = true;
        w.hall.buildProgress = 0;
        w.hall.targetLevel = nextLv;
        w.hall.orderedAt = stampOrderSeq(w);
        w.hall.targetMaterialMetalId = infusedMetalId;
        markActionClassCompleted(w, 'hall_upgrade');
        const nextPal = getTierMaterialPalette(nextLv, infusedMetalId);
        sound.playHammer(fc.targetX);
        spawnBurst(w, w.hall.x, GROUND_Y - 28, 14, nextPal.chipColor, nextPal.chipKind, 46);
        showBanner(
          w,
          `OBRA DO REINO NV.${nextLv} CONTRATADA!`,
          `Pedreiros acionados · Material: ${nextPal.name}`,
          nextPal.trim
        );
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'forge_build' && w.forge && !w.forge.built && !w.forge.underConstruction) {
    const fCost = getForgeBuildResourceCost();
    w.forge.coinsPaid += 1;
    if (w.forge.coinsPaid >= fCost.coins) {
      if (!hasRequiredMaterials(w, fCost)) {
        w.forge.coinsPaid = Math.max(0, w.forge.coinsPaid - 1);
        if (w.monarchs[0]) {
          w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
          w.resources.gold = w.monarchs[0].coins;
        }
        triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, fCost), fc.targetX);
        return;
      }
      consumeMaterials(w, fCost);
      w.forge.coinsPaid = 0;
      w.forge.underConstruction = true;
      w.forge.buildProgress = 0;
      w.forge.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'forge_build');
      sound.playHammer(fc.targetX);
      showBanner(w, 'FORJA EM CONSTRUÇÃO!', 'Construtores erguendo a Forja de Ferro!', '#ff9b52');
    }
    return;
  }

  if (fc.targetType === 'warehouse_build' && w.warehouses?.length) {
    const wh = w.warehouses.find((item) => item.id === fc.targetId);
    if (!wh || wh.underConstruction || wh.level >= MAX_WAREHOUSE_LEVEL) return;
    const wCost = getWarehouseUpgradeResourceCost(wh.kind, wh.level);
    wh.coinsPaid += 1;
    if (wh.coinsPaid >= wCost.coins) {
      if (!hasRequiredMaterials(w, wCost)) {
        wh.coinsPaid = Math.max(0, wh.coinsPaid - 1);
        if (w.monarchs[0]) {
          w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
          w.resources.gold = w.monarchs[0].coins;
        }
        triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, wCost), fc.targetX);
        return;
      }
      consumeMaterials(w, wCost);
      wh.coinsPaid = 0;
      wh.underConstruction = true;
      wh.buildProgress = 0;
      wh.targetLevel = wh.level + 1;
      wh.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'warehouse_build');
      sound.playHammer(fc.targetX);
    }
    return;
  }

  if (fc.targetType === 'forge_smelt' && w.forge && w.forge.built) {
    const sCost = getForgeSmeltResourceCost();
    w.forge.smeltCoinsPaid += 1;
    if (w.forge.smeltCoinsPaid >= sCost.coins) {
      if (!hasRequiredMaterials(w, sCost)) {
        w.forge.smeltCoinsPaid = Math.max(0, w.forge.smeltCoinsPaid - 1);
        if (w.monarchs[0]) {
          w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
          w.resources.gold = w.monarchs[0].coins;
        }
        triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, sCost), fc.targetX);
        return;
      }
      consumeMaterials(w, sCost);
      w.forge.smeltCoinsPaid = 0;
      w.forge.smeltQueue += 1;
      w.forge.smelting = true;
      markActionClassCompleted(w, 'forge_smelt');
      sound.playHammer(fc.targetX);
      spawnBurst(w, w.forge.x, GROUND_Y - 18, 10, '#ff8f3b', 'ember', 40);
    }
    return;
  }

  if (fc.targetType === 'buff_construction' || fc.targetType === 'buff_forge') {
    const kind = fc.targetType === 'buff_construction' ? 'construction' : 'forge';
    const buff = w.islandBuffs.find((b) => b.kind === kind);
    if (buff && !buff.active) {
      const bCost = getIslandBuffResourceCost(kind, w.currentIsland);
      buff.coinsPaid += 1;
      if (buff.coinsPaid >= bCost.coins) {
        if (!hasRequiredMaterials(w, bCost)) {
          buff.coinsPaid = Math.max(0, buff.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, bCost), fc.targetX);
          return;
        }
        consumeMaterials(w, bCost);
        buff.coinsPaid = 0;
        buff.active = true;
        markActionClassCompleted(w, fc.targetType);
        sound.playHorn(false, fc.targetX);
        spawnBurst(w, buff.x, GROUND_Y - 24, 24, kind === 'construction' ? '#7ef5ff' : '#ff9b52', 'spark', 70);
        syncCurrentIslandProgress(w);
        const bothActive = isConstructionBuffActive(w) && isForgeBuffActive(w);
        const newCap = getIslandMaxKingdomLevel(w);
        if (bothActive) {
          showBanner(
            w,
            `REINO NV.${newCap} DESBLOQUEADO!`,
            'Buffs de Construção e Forja ativos — evolua seu Castelo e construções!',
            '#ffe066'
          );
        } else {
          showBanner(
            w,
            kind === 'construction' ? 'BUFF DE CONSTRUÇÃO ATIVO!' : 'BUFF DE FORJA ATIVO!',
            kind === 'construction'
              ? 'Obras e coleta +35% mais rápidas! Ative o Buff de Forja para evoluir o Reino.'
              : 'Forja produz +1 Ferro extra! Ative o Buff de Construção para evoluir o Reino.',
            kind === 'construction' ? '#7ef5ff' : '#ff9b52'
          );
        }
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'shop') {
    const shop = w.shops.find((s) => s.id === fc.targetId);
    if (shop && isShopUnlocked(w, shop.kind) && shop.stock < shop.maxStock) {
      const shopCost = shop.kind === 'sword' ? 3 : 2;
      shop.coinsPaid += 1;
      if (shop.coinsPaid >= shopCost) {
        shop.coinsPaid = 0;
        shop.built = true;
        shop.stock += 1;
        markActionClassCompleted(w, `shop_${shop.kind}`);
        sound.playBuildComplete(fc.targetX);
        spawnBurst(w, shop.x, GROUND_Y - 18, 10, '#f3d478', 'spark', 36);
      }
    }
    return;
  }

  if (fc.targetType === 'farm') {
    const farm = w.farms.find((f) => f.id === fc.targetId);
    if (farm && !farm.underConstruction && isFarmsUnlocked(w)) {
      const fCost = getFarmUpgradeResourceCost(farm.level, w.hall.level, w.currentIsland);
      farm.coinsPaid += 1;
      if (fCost.coins > 0 && farm.coinsPaid >= fCost.coins) {
        if (!hasRequiredMaterials(w, fCost)) {
          farm.coinsPaid = Math.max(0, farm.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, fCost), fc.targetX);
          return;
        }
        consumeMaterials(w, fCost);
        farm.coinsPaid = 0;
        farm.underConstruction = true;
        farm.buildProgress = 0;
        farm.orderedAt = stampOrderSeq(w);
        markActionClassCompleted(w, farm.level === 0 ? 'farm_build' : 'farm_upgrade');
        sound.playHammer(fc.targetX);
      }
    }
    return;
  }

  if (fc.targetType === 'tower') {
    const tower = w.towers.find((tw) => tw.id === fc.targetId);
    if (tower && !tower.underConstruction) {
      const tCost = getTowerUpgradeResourceCost(
        tower.level,
        w.hall.level,
        tower.destroyed,
        tower.previousLevel,
        w.currentIsland
      );
      tower.coinsPaid += 1;
      if (tCost.coins > 0 && tower.coinsPaid >= tCost.coins) {
        if (!hasRequiredMaterials(w, tCost)) {
          tower.coinsPaid = Math.max(0, tower.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, tCost), fc.targetX);
          return;
        }
        consumeMaterials(w, tCost);
        tower.coinsPaid = 0;
        tower.underConstruction = true;
        tower.buildProgress = 0;
        tower.orderedAt = stampOrderSeq(w);
        tower.targetLevel = tower.destroyed ? Math.max(1, tower.previousLevel) : tower.level + 1;
        markActionClassCompleted(
          w,
          tower.destroyed ? 'tower_reform' : tower.level === 0 ? 'tower_build' : 'tower_upgrade'
        );
        sound.playHammer(fc.targetX);
        const hasBuilders = w.villagers.some((v) => v.role === 'builder');
        if (!hasBuilders) {
          showBanner(w, 'CONSTRUTOR NECESSÁRIO', 'Contrate um errante e forje um Martelo!', '#8fd3ff');
        }
      }
    }
    return;
  }

  if (fc.targetType === 'boat_build') {
    if (!w.boat.built && !w.boat.underConstruction) {
      const boatCost = getBoatBuildResourceCost();
      w.boat.coinsPaid = Math.min(boatCost.coins, w.boat.coinsPaid + 1);
      w.boat.buildProgress = Math.min(0.85, (w.boat.coinsPaid / boatCost.coins) * 0.85);
      if (w.boat.coinsPaid >= boatCost.coins) {
        if (!hasRequiredMaterials(w, boatCost)) {
          w.boat.coinsPaid = Math.max(0, w.boat.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, boatCost), fc.targetX);
          return;
        }
        consumeMaterials(w, boatCost);
        w.boat.underConstruction = true;
        w.boat.orderedAt = stampOrderSeq(w);
        markActionClassCompleted(w, 'boat_build');
        sound.playHammer(fc.targetX);
        showBanner(w, 'CASCO DO DRAKKAR PAGO!', 'Seus construtores estão finalizando o barco!', '#efc462');
      }
    }
    return;
  }

  if (fc.targetType === 'dock_build') {
    if (w.dock.required && !w.dock.built && !w.dock.underConstruction) {
      const dockCost = getDockBuildResourceCost(w.currentIsland);
      w.dock.coinsPaid = Math.min(dockCost.coins, w.dock.coinsPaid + 1);
      w.dock.buildProgress = Math.min(0.85, (w.dock.coinsPaid / dockCost.coins) * 0.85);
      if (w.dock.coinsPaid >= dockCost.coins) {
        if (!hasRequiredMaterials(w, dockCost)) {
          w.dock.coinsPaid = Math.max(0, w.dock.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, dockCost), fc.targetX);
          return;
        }
        consumeMaterials(w, dockCost);
        w.dock.underConstruction = true;
        w.dock.orderedAt = stampOrderSeq(w);
        markActionClassCompleted(w, 'dock_build');
        sound.playHammer(fc.targetX);
        showBanner(w, 'PORTO PAGO!', 'Seus construtores estão erguendo o cais!', '#efc462');
      }
    }
    return;
  }

  if (fc.targetType === 'boat_bell') {
    markActionClassCompleted(w, 'boat_bell');
    ringShipBell(w);
    return;
  }

  if (fc.targetType === 'boat_sail') {
    if (w.boat.built && w.dock.built) {
      w.boat.sailCoinsPaid = Math.min(BOAT_SAIL_COST, w.boat.sailCoinsPaid + 1);
      if (w.boat.sailCoinsPaid >= BOAT_SAIL_COST) {
        markActionClassCompleted(w, 'boat_sail');
        sound.playHorn(false, fc.targetX);
        syncCurrentIslandProgress(w);
        w.worldMapContext = 'sail';
        w.mode = 'world_map';
      }
    }
    return;
  }

  if (fc.targetType === 'forge_armor' && w.forge && w.forge.built) {
    const m =
      w.monarchs.length > 1
        ? w.monarchs.reduce((best, cur) =>
            Math.abs(cur.x - fc.targetX) < Math.abs(best.x - fc.targetX) ? cur : best
          )
        : w.monarchs[0];
    const armorSlot = getIslandArmorSlot(w.currentIsland);
    const armorDef = ARMOR_DEFS[armorSlot];
    const metalDef = PRECIOUS_METALS[armorDef.metalId];
    if (m && !m.armor?.[armorSlot]) {
      w.forge.armorCoinsPaid = (w.forge.armorCoinsPaid ?? 0) + 1;
      if (w.forge.armorCoinsPaid >= armorDef.coinCost) {
        const oreHave = w.resources.preciousOres?.[armorDef.metalId] ?? 0;
        const matCost: ResourceCost = {
          coins: armorDef.coinCost,
          wood: armorDef.woodCost,
          stone: armorDef.stoneCost,
          iron: 0,
        };
        if (oreHave < armorDef.oreCost || !hasRequiredMaterials(w, matCost)) {
          w.forge.armorCoinsPaid = Math.max(0, w.forge.armorCoinsPaid - 1);
          m.coins = Math.min(m.maxCoins, m.coins + 1);
          if (m === w.monarchs[0]) w.resources.gold = m.coins;
          const missing: ResourceShakeKey[] = getMissingMaterialKeys(w, matCost);
          if (oreHave < armorDef.oreCost) missing.push('ore');
          triggerMissingResourcesFeedback(w, missing, fc.targetX);
          return;
        }
        w.resources.preciousOres = w.resources.preciousOres ?? {};
        w.resources.preciousOres[armorDef.metalId] = Math.max(0, oreHave - armorDef.oreCost);
        consumeMaterials(w, matCost);
        w.forge.armorCoinsPaid = 0;
        w.forge.armorForgedSlot = armorSlot;
        m.armor = { ...(m.armor ?? {}), [armorSlot]: armorDef.metalId };
        const armorBonuses = computeArmorBonuses(m.armor);
        m.maxCoins = Math.max(30, 30 + Math.max(0, w.hall.level - 1) * 5 + armorBonuses.pouchBonus);
        if (armorDef.crownShield) m.crownShieldReady = true;
        markActionClassCompleted(w, 'forge_armor');
        sound.playHorn(false, fc.targetX);
        sound.playBuildComplete(fc.targetX);
        spawnBurst(w, w.forge.x, GROUND_Y - 26, 26, metalDef.highlight, 'spark', 72);
        showBanner(
          w,
          `ARMADURA FORJADA: ${armorDef.name.toUpperCase()}!`,
          `${metalDef.name} · ${armorDef.bonusDesc}`,
          metalDef.highlight
        );
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'weapon_shrine' && w.weaponShrine) {
    const m =
      w.monarchs.length > 1
        ? w.monarchs.reduce((best, cur) =>
            Math.abs(cur.x - fc.targetX) < Math.abs(best.x - fc.targetX) ? cur : best
          )
        : w.monarchs[0];
    const wDef = WEAPON_DEFS[w.weaponShrine.weaponId];
    if (m) {
      const heldByOther = w.monarchs.some((other) => other !== m && other.weapon === w.weaponShrine!.weaponId);
      if (heldByOther) {
        m.coins = Math.min(m.maxCoins, m.coins + 1);
        if (m === w.monarchs[0]) w.resources.gold = m.coins;
        showBanner(w, 'ARMA EM USO', 'Outro Monarca já porta esta arma divina!', '#ff9b52');
        return;
      }
      w.weaponShrine.coinsPaid += 1;
      if (w.weaponShrine.coinsPaid >= wDef.coinCost) {
        w.weaponShrine.coinsPaid = 0;
        w.weaponShrine.claimedByPlayerUid = m.playerUid ?? 'host';
        m.weapon = wDef.id;
        m.weaponCooldown = 0;
        markActionClassCompleted(w, 'weapon_shrine');
        sound.playHorn(false, fc.targetX);
        sound.playBuildComplete(fc.targetX);
        spawnBurst(w, w.weaponShrine.x, GROUND_Y - 26, 26, wDef.color, 'spark', 74);
        showBanner(
          w,
          `${wDef.name.toUpperCase()} EQUIPADO!`,
          `${wDef.desc} · Use tecla [F] ou o botão no HUD!`,
          wDef.color
        );
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'forge_convert' && w.forge && w.forge.built) {
    const m =
      w.monarchs.length > 1
        ? w.monarchs.reduce((best, cur) =>
            Math.abs(cur.x - fc.targetX) < Math.abs(best.x - fc.targetX) ? cur : best
          )
        : w.monarchs[0];
    if (m && m.ridingElderId === 'forge_elder') {
      const ok = performForgeElderConversion(w, m);
      if (!ok) {
        m.coins = Math.min(m.maxCoins, m.coins + 1);
        if (m === w.monarchs[0]) w.resources.gold = m.coins;
      }
    } else if (m) {
      m.coins = Math.min(m.maxCoins, m.coins + 1);
      if (m === w.monarchs[0]) w.resources.gold = m.coins;
      showBanner(w, 'EXIGE ANCIÃO DA FORÇA', 'Monte o Ancião da Força no cavalo (1◆) para converter recursos!', '#ff9b52');
    }
    return;
  }

  if (fc.targetType === 'precious_mine' && w.preciousMine && !w.preciousMine.marked) {
    const metalDef = PRECIOUS_METALS[w.preciousMine.metalId];
    w.preciousMine.coinsPaid += 1;
    if (w.preciousMine.coinsPaid >= 2) {
      w.preciousMine.coinsPaid = 0;
      w.preciousMine.marked = true;
      w.preciousMine.mineProgress = 0;
      w.preciousMine.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'precious_mine');
      sound.playHammer(fc.targetX);
      spawnBurst(w, w.preciousMine.x, GROUND_Y - 16, 12, metalDef.highlight, 'spark', 44);
      showBanner(
        w,
        `MINA DE ${metalDef.name.toUpperCase()} MARCADA!`,
        'Seus pedreiros irão coletar minério precioso para a Forja!',
        metalDef.highlight
      );
    }
    return;
  }

  if (fc.targetType === 'yggdrasil' && w.yggdrasilTree && !w.yggdrasilTree.marked) {
    w.yggdrasilTree.coinsPaid += 1;
    if (w.yggdrasilTree.coinsPaid >= 3) {
      w.yggdrasilTree.coinsPaid = 0;
      w.yggdrasilTree.marked = true;
      w.yggdrasilTree.harvestProgress = 0;
      w.yggdrasilTree.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'yggdrasil');
      sound.playHammer(fc.targetX);
      spawnBurst(w, w.yggdrasilTree.x, GROUND_Y - 34, 18, '#7eff9e', 'leaf', 52);
      showBanner(
        w,
        'YGGDRASIL MARCADA PARA COLHEITA!',
        'Seus pedreiros irão colher +3 Madeiras Sagradas de Yggdrasil!',
        '#7eff9e'
      );
    }
    return;
  }

  if (fc.targetType === 'staff_altar') {
    const staffId = ELEMENTAL_STAFF_ORDER[fc.targetId];
    const altar = (w.staffAltars ?? []).find((a) => a.staffId === staffId);
    const m =
      w.monarchs.length > 1
        ? w.monarchs.reduce((best, cur) =>
            Math.abs(cur.x - fc.targetX) < Math.abs(best.x - fc.targetX) ? cur : best
          )
        : w.monarchs[0];
    if (altar && m) {
      const rec = ELEMENTAL_STAFF_RECIPES[altar.staffId];
      const wDef = WEAPON_DEFS[altar.staffId];
      const stoneDef = ELEMENTAL_STONE_DEFS[rec.stoneKind];
      const heldByOther = w.monarchs.some((other) => other !== m && other.weapon === altar.staffId);
      if (heldByOther) {
        if (fc.currency === 'diamond') {
          m.diamonds += 1;
          if (m === w.monarchs[0]) w.resources.diamonds = m.diamonds;
        } else {
          m.coins = Math.min(m.maxCoins, m.coins + 1);
          if (m === w.monarchs[0]) w.resources.gold = m.coins;
        }
        showBanner(w, 'CAJADO EM USO', 'Outro Monarca já porta este cajado elemental!', '#ff9b52');
        return;
      }

      if (altar.forged) {
        m.weapon = altar.staffId;
        m.weaponCooldown = 0;
        sound.playHorn(false, fc.targetX);
        spawnBurst(w, altar.x, GROUND_Y - 24, 22, wDef.color, 'spark', 64);
        showBanner(w, `${wDef.name.toUpperCase()} EQUIPADO!`, `${wDef.desc} · Use [F] ou o botão no HUD!`, wDef.color);
        saveCampaign(w);
        return;
      }

      if (fc.currency === 'diamond') {
        altar.diamondsPaid = Math.min(rec.diamondCost, altar.diamondsPaid + 1);
        sound.playCoinPickup(fc.targetX);
        spawnBurst(w, altar.x, GROUND_Y - 24, 14, wDef.color, 'spark', 46);
        if (altar.diamondsPaid >= rec.diamondCost) {
          showBanner(
            w,
            `DIAMANTES OFERECIDOS AO ${wDef.name.toUpperCase()}!`,
            `Agora pague ${rec.coinCost}🪙 + ${rec.woodCost} Mad + ${rec.stoneCost} Ped + ${stoneDef.shortName} + ${rec.yggdrasilWoodCost} Yggdrasil!`,
            wDef.color
          );
        }
        return;
      }

      // Coin phase: complete forging when all coins + materials + elemental stone + Yggdrasil wood are present!
      altar.coinsPaid += 1;
      if (altar.coinsPaid >= rec.coinCost) {
        const matCost: ResourceCost = {
          coins: rec.coinCost,
          wood: rec.woodCost,
          stone: rec.stoneCost,
          iron: 0,
        };
        const stoneHave = w.resources.elementalStones?.[rec.stoneKind] ?? 0;
        const yggHave = w.resources.yggdrasilWood ?? 0;
        if (stoneHave < 1 || yggHave < rec.yggdrasilWoodCost || !hasRequiredMaterials(w, matCost)) {
          altar.coinsPaid = Math.max(0, altar.coinsPaid - 1);
          m.coins = Math.min(m.maxCoins, m.coins + 1);
          if (m === w.monarchs[0]) w.resources.gold = m.coins;
          const missing: ResourceShakeKey[] = getMissingMaterialKeys(w, matCost);
          if (stoneHave < 1) missing.push('elemental_stone');
          if (yggHave < rec.yggdrasilWoodCost) missing.push('yggdrasil');
          triggerMissingResourcesFeedback(w, missing, fc.targetX);
          return;
        }
        w.resources.elementalStones = w.resources.elementalStones ?? {};
        w.resources.elementalStones[rec.stoneKind] = Math.max(0, stoneHave - 1);
        w.resources.yggdrasilWood = Math.max(0, yggHave - rec.yggdrasilWoodCost);
        consumeMaterials(w, matCost);
        altar.forged = true;
        altar.coinsPaid = rec.coinCost;
        w.forgedStaves = Array.from(new Set([...(w.forgedStaves ?? []), altar.staffId]));
        m.weapon = altar.staffId;
        m.weaponCooldown = 0;
        markActionClassCompleted(w, 'staff_forge');
        sound.playHorn(true, fc.targetX);
        sound.playBuildComplete(fc.targetX);
        w.screenShake = 0.28;
        spawnBurst(w, altar.x, GROUND_Y - 28, 34, wDef.color, 'spark', 86);
        showBanner(
          w,
          `${wDef.name.toUpperCase()} FORJADO!`,
          `${wDef.desc} · Pressione [F] ou toque no botão no HUD!`,
          wDef.color
        );
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'elder_rescue') {
    const elderId = ELDER_ORDER[fc.targetId];
    const elder = (w.elders ?? []).find((e) => e.id === elderId);
    if (elder && !elder.rescued) {
      const def = ELDER_DEFS[elder.id];
      elder.rescueCoinsPaid += 1;
      if (elder.rescueCoinsPaid >= def.rescueCoins) {
        elder.rescueCoinsPaid = def.rescueCoins;
        elder.rescued = true;
        elder.state = 'walking';
        elder.x = elder.cottageX;
        elder.targetX = getCenterX(w);
        markActionClassCompleted(w, 'elder_rescue');
        sound.playHorn(false, fc.targetX);
        sound.playBuildComplete(fc.targetX);
        spawnBurst(w, elder.cottageX, GROUND_Y - 18, 22, def.accentColor, 'spark', 64);
        showBanner(
          w,
          `${def.name.toUpperCase()} RESGATADO!`,
          `${def.roleDesc} Pague 1◆ para ele montar atrás do seu cavalo!`,
          def.accentColor
        );
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'elder_summon') {
    const elderId = ELDER_ORDER[fc.targetId];
    const elder = (w.elders ?? []).find((e) => e.id === elderId);
    const m =
      w.monarchs.length > 1
        ? w.monarchs.reduce((best, cur) =>
            Math.abs(cur.x - fc.targetX) < Math.abs(best.x - fc.targetX) ? cur : best
          )
        : w.monarchs[0];
    if (elder && elder.rescued && elder.state === 'walking' && m) {
      // Gently dismount any elder currently riding behind this monarch
      if (m.ridingElderId) {
        const prev = (w.elders ?? []).find((e) => e.id === m.ridingElderId);
        if (prev) {
          prev.state = 'walking';
          prev.ridingMonarchId = null;
          const safe = getKingdomSafeBounds(w);
          prev.x = Math.max(safe.left, Math.min(safe.right, m.x));
          prev.targetX = prev.x;
        }
      }
      const def = ELDER_DEFS[elder.id];
      elder.state = 'riding';
      elder.ridingMonarchId = m.id;
      m.ridingElderId = elder.id;
      elder.x = m.x - m.facing * 7;
      markActionClassCompleted(w, 'elder_summon');
      sound.playHorn(false, fc.targetX);
      sound.playCoinPickup(fc.targetX);
      spawnBurst(w, m.x, GROUND_Y - 20, 20, def.accentColor, 'spark', 56);
      showBanner(
        w,
        `${def.name.toUpperCase()} MONTOU NO CAVALO!`,
        elder.id === 'builder_elder'
          ? 'Aproxime-se de construções para acelerar obras e ver dicas · [G] desmonta como Gerente de Obras'
          : `${def.powerName}: pressione [G] · ${def.canLeaveWalls ? 'Pode sair dos muros!' : 'Fica dentro dos muros.'}`,
        def.accentColor
      );
      saveCampaign(w);
    }
    return;
  }

  if (fc.targetType === 'god_shrine' && w.godShrine) {
    const godDef = GOD_DEFS[w.godShrine.godId];
    const lang = getLanguage();
    if (fc.currency === 'diamond' && !w.godShrine.unlocked) {
      w.godShrine.diamondsPaid += 1;
      if (w.godShrine.diamondsPaid >= godDef.diamondCost) {
        w.godShrine.diamondsPaid = godDef.diamondCost;
        w.godShrine.unlocked = true;
        markActionClassCompleted(w, 'god_unlock');
        if (!w.unlockedGods.includes(godDef.id)) w.unlockedGods.push(godDef.id);
        sound.playHorn(false, fc.targetX);
        spawnBurst(w, w.godShrine.x, GROUND_Y - 28, 22, godDef.color, 'spark', 65);
        showBanner(
          w,
          `ALTAR DE ${godDef.name.toUpperCase()} LIBERADO!`,
          `Pague ${godDef.coinCost}🪙 + ${godDef.tributeCount} súditos de tributo · ${godDef.buffDesc[lang]}`,
          godDef.color
        );
        syncCurrentIslandProgress(w);
        saveCampaign(w);
      }
    } else if (
      fc.currency === 'coin' &&
      w.godShrine.unlocked &&
      w.activeGod !== godDef.id &&
      !w.godShrine.ritualActive
    ) {
      w.godShrine.coinsPaid += 1;
      if (w.godShrine.coinsPaid >= godDef.coinCost) {
        const eligible = getEligibleTributeSubjects(w);
        if (eligible.length < godDef.tributeCount) {
          // Refund coin if not enough subjects available right now
          w.godShrine.coinsPaid = Math.max(0, w.godShrine.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          sound.playHit(fc.targetX);
          showBanner(
            w,
            'SÚDITOS INSUFICIENTES!',
            `Precisa de ${godDef.tributeCount} súditos para o ritual de ${godDef.name} (você tem ${eligible.length}).`,
            '#ff8a65'
          );
          return;
        }
        w.godShrine.coinsPaid = 0;
        startGodTributeRitual(w, w.godShrine, eligible.slice(0, godDef.tributeCount));
      }
    }
    return;
  }

  if (fc.targetType === 'mount_shrine' && w.mountShrine) {
    const mountDef = MOUNT_DEFS[w.mountShrine.mountId];
    const lang = getLanguage();
    const m = w.monarchs[0];
    if (fc.currency === 'diamond' && !w.mountShrine.unlocked) {
      w.mountShrine.diamondsPaid += 1;
      if (w.mountShrine.diamondsPaid >= mountDef.diamondCost) {
        w.mountShrine.diamondsPaid = mountDef.diamondCost;
        w.mountShrine.unlocked = true;
        markActionClassCompleted(w, 'mount_unlock');
        sound.playHorn(false, fc.targetX);
        spawnBurst(w, w.mountShrine.x, GROUND_Y - 24, 20, mountDef.accentColor, 'spark', 60);
        showBanner(
          w,
          `${mountDef.name[lang].toUpperCase()} LIBERADO!`,
          `Pague ${mountDef.coinCost} moedas para domar · ${mountDef.powerDesc[lang]}`,
          mountDef.accentColor
        );
        syncCurrentIslandProgress(w);
        saveCampaign(w);
      }
    } else if (fc.currency === 'coin' && w.mountShrine.unlocked && m) {
      const alreadyTamed = w.unlockedMounts.includes(mountDef.id);
      const coinCost = alreadyTamed ? 2 : mountDef.coinCost;
      w.mountShrine.coinsPaid += 1;
      if (w.mountShrine.coinsPaid >= coinCost) {
        w.mountShrine.coinsPaid = 0;
        m.mount = mountDef.id;
        m.mountPowerCooldown = 0;
        m.flyTimer = 0;
        m.flyY = 0;
        m.roarTimer = 0;
        markActionClassCompleted(w, 'mount_tame');
        if (!w.unlockedMounts.includes(mountDef.id)) w.unlockedMounts.push(mountDef.id);
        sound.playHorn(false, fc.targetX);
        spawnBurst(w, w.mountShrine.x, GROUND_Y - 24, 24, mountDef.accentColor, 'spark', 70);
        showBanner(
          w,
          `MONTARIA: ${mountDef.name[lang].toUpperCase()}!`,
          `Shift / ⚡: ${mountDef.powerDesc[lang]}`,
          mountDef.accentColor
        );
        syncCurrentIslandProgress(w);
        saveCampaign(w);
      }
    }
    return;
  }

  if (fc.targetType === 'puzzle' && w.puzzle && !w.puzzle.solved) {
    w.puzzle.coinsPaid += 1;
    if (w.puzzle.coinsPaid >= 3) {
      w.puzzle.solved = true;
      markActionClassCompleted(w, 'puzzle');
      const m = w.monarchs[0];
      const isl = w.islands.find((item) => item.id === w.currentIsland);
      const def = getIslandDef(w.currentIsland);
      const already = isl ? isl.diamondsCollected : 0;
      const grant = Math.max(0, Math.min(w.puzzle.diamondReward, def.maxDiamonds - already));
      if (m && grant > 0) {
        m.diamonds += grant;
        w.resources.diamonds = m.diamonds;
        if (isl) isl.diamondsCollected += grant;
      }
      for (let i = 0; i < 4; i++) {
        spawnCoin(w, w.puzzle.x, GROUND_Y - 14, (Math.random() - 0.5) * 70, -70 - Math.random() * 35, false, 0.3);
      }
      sound.playHorn(false, fc.targetX);
      spawnBurst(w, w.puzzle.x, GROUND_Y - 26, 24, '#7ef5ff', 'spark', 72);
      showBanner(
        w,
        'ENIGMA RÚNICO DECIFRADO!',
        `+${grant} diamantes e +4 moedas de ouro desbloqueados!`,
        '#7ef5ff'
      );
      syncCurrentIslandProgress(w);
      saveCampaign(w);
    }
    return;
  }

  if (fc.targetType === 'wall') {
    const wall = w.walls.find((item) => item.id === fc.targetId);
    if (wall && !wall.underConstruction) {
      const wCost = getWallUpgradeResourceCost(
        wall.level,
        w.hall.level,
        wall.destroyed,
        wall.previousLevel,
        w.currentIsland
      );
      wall.coinsPaid += 1;
      if (wCost.coins > 0 && wall.coinsPaid >= wCost.coins) {
        if (!hasRequiredMaterials(w, wCost)) {
          wall.coinsPaid = Math.max(0, wall.coinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, wCost), fc.targetX);
          return;
        }
        consumeMaterials(w, wCost);
        wall.coinsPaid = 0;
        wall.underConstruction = true;
        wall.buildProgress = 0;
        wall.orderedAt = stampOrderSeq(w);
        wall.targetLevel = wall.destroyed ? Math.max(1, wall.previousLevel) : wall.level + 1;
        markActionClassCompleted(
          w,
          wall.destroyed ? 'wall_reform' : wall.level === 0 ? 'wall_build' : 'wall_upgrade'
        );
        sound.playHammer(fc.targetX);
        const hasBuilders = w.villagers.some((v) => v.role === 'builder');
        if (!hasBuilders) {
          showBanner(w, 'CONSTRUTOR NECESSÁRIO', 'Contrate um errante e forje um Martelo!', '#8fd3ff');
        }
      }
    }
    return;
  }

  if (fc.targetType === 'tree') {
    const tree = w.trees.find((tr) => tr.id === fc.targetId);
    if (tree && !tree.chopped && !tree.marked) {
      tree.marked = true;
      tree.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'tree');
      sound.playHammer(fc.targetX);
      spawnBurst(w, tree.x, GROUND_Y - 18, 6, '#e5c16b', 'spark', 22);
    }
    return;
  }

  if (fc.targetType === 'rock') {
    const rock = w.rocks.find((r) => r.id === fc.targetId);
    if (rock && !rock.mined && !rock.marked) {
      rock.marked = true;
      rock.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'rock');
      sound.playHammer(fc.targetX);
      spawnBurst(w, rock.x, GROUND_Y - 12, 6, '#cfdbe6', 'stone', 24);
    }
    return;
  }

  if (fc.targetType === 'berry_bush') {
    const bush = (w.berryBushes ?? []).find((b) => b.id === fc.targetId);
    if (bush && bush.berries > 0 && !bush.marked) {
      bush.marked = true;
      bush.orderedAt = stampOrderSeq(w);
      markActionClassCompleted(w, 'berry_bush');
      sound.playCoinPickup(fc.targetX);
      spawnBurst(w, bush.x, GROUND_Y - 10, 6, '#ff5c7a', 'spark', 22);
    }
    return;
  }

  if (fc.targetType === 'brewery_build') {
    const camp = w.camps.find((c) => c.id === fc.targetId);
    if (camp && camp.isBrewerySite && !camp.isBrewery && !camp.breweryUnderConstruction) {
      camp.breweryCoinsPaid = (camp.breweryCoinsPaid ?? 0) + 1;
      if (camp.breweryCoinsPaid >= BREWERY_BUILD_COST.coins) {
        if (!hasRequiredMaterials(w, BREWERY_BUILD_COST)) {
          camp.breweryCoinsPaid = Math.max(0, camp.breweryCoinsPaid - 1);
          if (w.monarchs[0]) {
            w.monarchs[0].coins = Math.min(w.monarchs[0].maxCoins, w.monarchs[0].coins + 1);
            w.resources.gold = w.monarchs[0].coins;
          }
          triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, BREWERY_BUILD_COST), fc.targetX);
          return;
        }
        consumeMaterials(w, BREWERY_BUILD_COST);
        camp.breweryCoinsPaid = 0;
        camp.breweryUnderConstruction = true;
        camp.breweryBuildProgress = 0;
        camp.orderedAt = stampOrderSeq(w);
        markActionClassCompleted(w, 'brewery_build');
        sound.playHammer(fc.targetX);
        showBanner(w, 'CERVEJARIA ENCOMENDADA!', 'Construtores irão transformar a barraca em Cervejaria!', '#f5c469');
      }
    }
    return;
  }

  if (fc.targetType === 'brewery_beer') {
    const camp = w.camps.find((c) => c.id === fc.targetId);
    if (camp && camp.isBrewery && (camp.beerStock ?? 0) < BREWERY_MAX_BEERS) {
      camp.beerCoinsPaid = (camp.beerCoinsPaid ?? 0) + 1;
      if (camp.beerCoinsPaid >= BREWERY_BEER_COST) {
        camp.beerCoinsPaid = 0;
        camp.beerStock = Math.min(BREWERY_MAX_BEERS, (camp.beerStock ?? 0) + 1);
        markActionClassCompleted(w, 'brewery_beer');
        sound.playCoinPickup(fc.targetX);
        spawnBurst(w, camp.x, GROUND_Y - 18, 10, '#f7d265', 'spark', 32);
      }
    }
  }
}

function handleCoinDrop(w: WorldState, m: Monarch, promptOverride?: FloatingPrompt | null): void {
  if (m.dropCooldown > 0) return;

  const prompt = promptOverride !== undefined ? promptOverride : w.activePrompt;

  // Do not spend extra coins while the final coin is already jumping into the last slot
  if (prompt && prompt.targetType !== 'banker' && !prompt.blockedReason && prompt.paid + prompt.pending >= prompt.cost) {
    return;
  }

  // Prevent wasting coins on a locked Kingdom upgrade prompt (Spirit Advisor explains instead of text banners!)
  if (prompt && prompt.blockedReason) {
    m.dropCooldown = 0.55;
    sound.playHit(m.x);
    return;
  }

  // Prevent wasting coins when required wood/stone/iron are missing — vibrate missing icon + play sound!
  if (prompt && (prompt.woodCost || prompt.stoneCost || prompt.ironCost)) {
    const matCost: ResourceCost = {
      coins: prompt.cost,
      wood: prompt.woodCost ?? 0,
      stone: prompt.stoneCost ?? 0,
      iron: prompt.ironCost ?? 0,
    };
    if (!hasRequiredMaterials(w, matCost)) {
      m.dropCooldown = 0.45;
      triggerMissingResourcesFeedback(w, getMissingMaterialKeys(w, matCost), m.x);
      return;
    }
  }

  const needsDiamond = Boolean(prompt && prompt.currency === 'diamond');

  if (needsDiamond && prompt) {
    if (m.diamonds <= 0) {
      m.dropCooldown = 0.45;
      triggerMissingResourcesFeedback(w, ['diamond'], m.x);
      return;
    }
    m.diamonds -= 1;
    if (m === w.monarchs[0]) w.resources.diamonds = m.diamonds;
    m.dropCooldown = 0.15;
    sound.playCoinDrop();
    const nextSlotIndex = Math.min(prompt.cost - 1, prompt.paid + prompt.pending);
    const slotPos = getSlotWorldPos(prompt, nextSlotIndex);
    w.flyingCoins.push({
      id: uid(w),
      startX: m.x + m.facing * 4,
      startY: GROUND_Y - 16 - m.flyY,
      targetX: slotPos.x,
      targetY: slotPos.y,
      progress: 0,
      duration: 0.34,
      currency: 'diamond',
      targetType: prompt.targetType,
      targetId: prompt.targetId,
      ownerUid: m.playerUid,
    });
    return;
  }

  if (m.coins <= 0) {
    if (prompt) {
      m.dropCooldown = 0.45;
      triggerMissingResourcesFeedback(w, ['coin'], m.x);
    }
    return;
  }

  m.coins -= 1;
  if (m === w.monarchs[0]) w.resources.gold = m.coins;
  m.dropCooldown =
    prompt?.targetType === 'banker' ? 0.09 : prompt && prompt.cost >= 6 ? 0.105 : 0.135;
  sound.playCoinDrop();

  // ALWAYS animate the coin jumping from the monarch into the exact command slot!
  if (prompt) {
    const nextSlotIndex = Math.min(Math.max(0, prompt.cost - 1), prompt.paid + prompt.pending);
    const slotPos = getSlotWorldPos(prompt, nextSlotIndex);
    w.flyingCoins.push({
      id: uid(w),
      startX: m.x + m.facing * 4,
      startY: GROUND_Y - 16 - m.flyY,
      targetX: slotPos.x,
      targetY: slotPos.y,
      progress: 0,
      duration: prompt.targetType === 'banker' ? 0.24 : 0.34,
      currency: 'coin',
      targetType: prompt.targetType,
      targetId: prompt.targetId,
      ownerUid: m.playerUid,
    });
    return;
  }

  spawnCoin(
    w,
    m.x + m.facing * 8,
    GROUND_Y - 16 - m.flyY,
    m.vx * 0.25 + m.facing * (18 + Math.random() * 14),
    -58 - Math.random() * 18,
    true,
    0.55
  );
}

export function triggerCoinDrop(w: WorldState): void {
  const m = w.monarchs[0];
  if (!m || w.mode !== 'playing') return;
  w.activePrompt = computeActivePrompt(w, m);
  handleCoinDrop(w, m);
}

export function issueUnitCommand(w: WorldState, mode: CommandMode, targetSide: -1 | 1): void {
  const roleMap: Record<Exclude<CommandMode, 'none'>, VillagerRole> = {
    attack: 'warrior',
    spear: 'spearman',
    archer: 'archer',
    build: 'builder',
    produce: 'producer',
  };
  if (mode === 'none') return;
  const role = roleMap[mode];
  const labelMap: Record<Exclude<CommandMode, 'none'>, string> = {
    attack: t('role_warrior'),
    spear: 'Lanceiro',
    archer: t('role_archer'),
    build: t('role_builder'),
    produce: t('role_producer'),
  };

  const candidates = w.villagers
    .filter((v) => v.role === role && v.side !== targetSide && v.state !== 'embarked' && v.state !== 'boarding')
    .sort((a, b) => Math.abs(a.x - getCenterX(w)) - Math.abs(b.x - getCenterX(w)));

  const dirText = targetSide < 0 ? t('sent_left') : t('sent_right');
  if (candidates.length > 0) {
    const chosen = candidates[0];
    chosen.side = targetSide;
    chosen.assignedFarmId = null;
    chosen.assignedTowerId = null;
    chosen.assaultPortalId = null;
    chosen.orderFlashTimer = 1.8;
    chosen.orderDir = targetSide;
    chosen.actionTimer = 0;
    w.hasOrderedVillager = true;
    sound.playOrder(targetSide);
    spawnBurst(w, chosen.x, GROUND_Y - 18, 6, w.crest.secondaryColor, 'spark', 28);
    w.commandFeedback = {
      mode,
      side: targetSide,
      text: `${labelMap[mode]} ${t('unit_sent')} ${dirText}`,
      timer: 1.6,
    };
  } else {
    const totalOfRole = w.villagers.filter((v) => v.role === role && v.state !== 'embarked').length;
    w.commandFeedback = {
      mode,
      side: targetSide,
      text:
        totalOfRole === 0
          ? `${labelMap[mode]}: ${t('no_unit')}`
          : `${labelMap[mode]}: ${t('all_on_side')} ${dirText}`,
      timer: 1.4,
    };
  }
}

/**
 * Directly assigns a specific recruited villager (excluding wanderers) to the left (-1) or right (+1) side.
 */
export function orderSpecificVillager(w: WorldState, villagerId: number, targetSide: -1 | 1): boolean {
  const v = w.villagers.find(
    (item) => item.id === villagerId && item.role !== 'wanderer' && item.state !== 'embarked' && item.state !== 'boarding'
  );
  if (!v) {
    w.selectedVillagerId = null;
    return false;
  }

  v.side = targetSide;
  v.assignedFarmId = null;
  v.assignedTowerId = null;
  v.assaultPortalId = null;
  v.targetId = null;
  v.facing = targetSide;
  v.targetX = getCenterX(w) + targetSide * 95;
  v.orderFlashTimer = 2.0;
  v.orderDir = targetSide;
  v.actionTimer = 0;
  w.selectedVillagerId = null;
  w.hasOrderedVillager = true;

  const roleLabels: Record<VillagerRole, string> = {
    wanderer: t('role_peasant'),
    peasant: t('role_peasant'),
    builder: t('role_builder'),
    warrior: t('role_warrior'),
    spearman: 'Lanceiro',
    archer: t('role_archer'),
    producer: t('role_producer'),
  };
  const dirText = targetSide < 0 ? t('sent_left') : t('sent_right');
  sound.playOrder(targetSide);
  spawnBurst(w, v.x, GROUND_Y - 18, 8, w.crest.secondaryColor, 'spark', 32);
  w.commandFeedback = {
    mode:
      v.role === 'warrior'
        ? 'attack'
        : v.role === 'spearman'
          ? 'spear'
          : v.role === 'archer'
            ? 'archer'
            : v.role === 'builder'
              ? 'build'
              : v.role === 'producer'
                ? 'produce'
                : 'none',
    side: targetSide,
    text: `${roleLabels[v.role]} ${t('unit_sent')} ${dirText}`,
    timer: 1.6,
  };
  return true;
}

function stampOrderSeq(w: WorldState): number {
  w.nextOrderSeq = (w.nextOrderSeq ?? 0) + 1;
  return w.nextOrderSeq;
}

function findOrderedTaskX(w: WorldState, kind: BuilderTaskKind, id: number): number | null {
  if (kind === 'hall') {
    return w.hall.underConstruction ? w.hall.x : null;
  }
  if (kind === 'wall') {
    const item = w.walls.find((x) => x.id === id && x.underConstruction);
    return item ? item.x : null;
  }
  if (kind === 'tower') {
    const item = w.towers.find((x) => x.id === id && x.underConstruction);
    return item ? item.x : null;
  }
  if (kind === 'forge') {
    return w.forge && w.forge.underConstruction && !w.forge.built ? w.forge.x : null;
  }
  if (kind === 'warehouse') {
    const item = (w.warehouses ?? []).find((x) => x.id === id && x.underConstruction);
    return item ? item.x : null;
  }
  if (kind === 'boat') {
    return w.boat.underConstruction && !w.boat.built ? w.boat.x : null;
  }
  if (kind === 'dock') {
    return w.dock.underConstruction && !w.dock.built ? w.dock.x : null;
  }
  if (kind === 'farm') {
    const item = w.farms.find((x) => x.id === id && x.underConstruction);
    return item ? item.x : null;
  }
  if (kind === 'brewery') {
    const item = w.camps.find((x) => x.id === id && x.breweryUnderConstruction && !x.isBrewery);
    return item ? item.x : null;
  }
  if (kind === 'rock') {
    const item = w.rocks.find((x) => x.id === id && x.marked && !x.mined);
    return item ? item.x : null;
  }
  if (kind === 'tree') {
    const item = w.trees.find((x) => x.id === id && x.marked && !x.chopped);
    return item ? item.x : null;
  }
  if (kind === 'mine') {
    return w.preciousMine && w.preciousMine.id === id && w.preciousMine.marked ? w.preciousMine.x : null;
  }
  if (kind === 'yggdrasil') {
    return w.yggdrasilTree && w.yggdrasilTree.id === id && w.yggdrasilTree.marked ? w.yggdrasilTree.x : null;
  }
  return null;
}

/**
 * Toggles manual builder priority on an already-ordered tree, rock, or construction.
 */
export function togglePriorityTask(w: WorldState, kind: BuilderTaskKind, id: number): boolean {
  const tx = findOrderedTaskX(w, kind, id);
  if (tx === null) return false;

  if (w.priorityTask && w.priorityTask.kind === kind && w.priorityTask.id === id) {
    w.priorityTask = null;
    sound.playCoinDrop();
    return true;
  }

  w.priorityTask = { kind, id };
  w.selectedVillagerId = null;
  sound.playOrder(tx < getCenterX(w) ? -1 : 1);
  spawnBurst(w, tx, GROUND_Y - 22, 10, '#ffe066', 'spark', 36);
  w.commandFeedback = {
    mode: 'build',
    side: tx < getCenterX(w) ? -1 : 1,
    text: '▼ PRIORIDADE DEFINIDA!',
    timer: 1.5,
  };
  return true;
}

/**
 * Toggles priority on a recruitment tool shop (strictly one shop can be prioritized at a time).
 * Incoming recruited peasants will fetch tools from the prioritized shop first until its stock hits 0.
 */
export function togglePriorityShop(w: WorldState, kind: ToolShopKind): boolean {
  if (w.mode !== 'playing') return false;
  const shop = w.shops.find((s) => s.kind === kind);
  if (!shop || !isShopUnlocked(w, shop.kind)) return false;

  if (w.priorityShopKind === kind) {
    w.priorityShopKind = null;
    sound.playCoinDrop();
    return true;
  }

  w.priorityShopKind = kind;
  w.selectedVillagerId = null;
  const side: -1 | 1 = shop.x < getCenterX(w) ? -1 : 1;
  sound.playOrder(side);
  spawnBurst(w, shop.x, GROUND_Y - 34, 10, '#ffe066', 'spark', 36);
  w.commandFeedback = {
    mode: 'build',
    side,
    text: '▼ TENDA PRIORITÁRIA!',
    timer: 1.5,
  };
  return true;
}

/**
 * Finds the nearest already-ordered builder task (construction, marked tree/rock/mine/yggdrasil)
 * or unlocked tool shop near the monarch and marks/toggles it as prioritized.
 */
export function prioritizeNearestTask(w: WorldState, monarchIndex = 0): boolean {
  if (w.mode !== 'playing') return false;
  const m = w.monarchs[monarchIndex] ?? w.monarchs[0];
  if (!m) return false;

  const candidates: Array<{ kind: BuilderTaskKind; id: number; x: number }> = [];
  if (w.hall.underConstruction) {
    candidates.push({ kind: 'hall', id: 0, x: w.hall.x });
  }
  for (const tr of w.trees) {
    if (tr.marked && !tr.chopped) candidates.push({ kind: 'tree', id: tr.id, x: tr.x });
  }
  for (const r of w.rocks) {
    if (r.marked && !r.mined) candidates.push({ kind: 'rock', id: r.id, x: r.x });
  }
  for (const wall of w.walls) {
    if (wall.underConstruction) candidates.push({ kind: 'wall', id: wall.id, x: wall.x });
  }
  for (const tw of w.towers) {
    if (tw.underConstruction) candidates.push({ kind: 'tower', id: tw.id, x: tw.x });
  }
  for (const farm of w.farms) {
    if (farm.underConstruction) candidates.push({ kind: 'farm', id: farm.id, x: farm.x });
  }
  for (const camp of w.camps) {
    if (camp.breweryUnderConstruction && !camp.isBrewery) {
      candidates.push({ kind: 'brewery', id: camp.id, x: camp.x });
    }
  }
  if (w.forge && w.forge.underConstruction && !w.forge.built) {
    candidates.push({ kind: 'forge', id: 0, x: w.forge.x });
  }
  for (const wh of w.warehouses ?? []) {
    if (wh.underConstruction) {
      candidates.push({ kind: 'warehouse', id: wh.id, x: wh.x });
    }
  }
  if (w.boat.underConstruction && !w.boat.built) {
    candidates.push({ kind: 'boat', id: 0, x: w.boat.x });
  }
  if (w.dock.underConstruction && !w.dock.built) {
    candidates.push({ kind: 'dock', id: 0, x: w.dock.x });
  }
  if (w.preciousMine && w.preciousMine.marked) {
    candidates.push({ kind: 'mine', id: w.preciousMine.id, x: w.preciousMine.x });
  }
  if (w.yggdrasilTree && w.yggdrasilTree.marked) {
    candidates.push({ kind: 'yggdrasil', id: w.yggdrasilTree.id, x: w.yggdrasilTree.x });
  }

  let best: { kind: BuilderTaskKind; id: number; x: number } | null = null;
  let bestDist = 64;
  for (const cand of candidates) {
    const d = Math.abs(cand.x - m.x);
    if (d <= bestDist) {
      bestDist = d;
      best = cand;
    }
  }

  let bestShop: ToolShopKind | null = null;
  let bestShopDist = 28;
  for (const shop of w.shops) {
    if (!isShopUnlocked(w, shop.kind)) continue;
    const d = Math.abs(shop.x - m.x);
    if (d <= bestShopDist) {
      bestShopDist = d;
      bestShop = shop.kind;
    }
  }

  if (bestShop && (!best || bestShopDist < bestDist)) {
    return togglePriorityShop(w, bestShop);
  }
  if (!best) return false;
  return togglePriorityTask(w, best.kind, best.id);
}

function updateTacticalCommands(w: WorldState, input: InputState, dt: number): void {
  if (w.commandFeedback) {
    w.commandFeedback.timer -= dt;
    if (w.commandFeedback.timer <= 0) w.commandFeedback = null;
  }
  if (w.touchIndicator) {
    w.touchIndicator.timer -= dt;
    if (w.touchIndicator.timer <= 0) w.touchIndicator = null;
  }

  let mode: CommandMode = w.touchCommandMode;
  if (input.cmdZ) mode = 'attack';
  else if (input.cmdX) mode = 'archer';
  else if (input.cmdC) mode = 'build';
  else if (input.cmdV) mode = 'produce';
  else if (input.cmdB) mode = 'spear';

  w.activeCommand = mode;

  if (mode !== 'none') {
    if (input.leftJustPressed) issueUnitCommand(w, mode, -1);
    if (input.rightJustPressed) issueUnitCommand(w, mode, 1);
  }
}

export function triggerMountPower(w: WorldState, monarchIndex = 0): boolean {
  const m = w.monarchs[monarchIndex] ?? w.monarchs[0];
  if (!m || w.mode !== 'playing') return false;
  const def = MOUNT_DEFS[m.mount] ?? MOUNT_DEFS.starter;
  const lokiCdMult = w.activeGod === 'loki' ? 0.65 : 1.0;

  // Common starter horse: buff button / Shift triggers a lively gallop sprint!
  if (m.mount === 'starter') {
    if (m.exhausted) return false;
    m.sprintBurstTimer = 2.0;
    m.sprinting = true;
    m.vx = m.facing * def.sprintSpeed * (w.activeGod === 'loki' ? 1.25 : 1);
    sound.playHoof(true, m.x);
    spawnBurst(w, m.x - m.facing * 10, GROUND_Y - 4, 8, '#e3d5be', 'breath', 38);
    return true;
  }

  if (m.mount === 'harpy') {
    if (m.mountPowerCooldown > 0 || m.flyTimer > 0) return false;
    m.flyTimer = 2.6;
    m.flyY = Math.max(m.flyY, 22);
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    sound.playHorn(false);
    spawnBurst(w, m.x, GROUND_Y - 14, 14, '#d4a6ff', 'spark', 55);
    return true;
  }

  if (m.mount === 'wolf') {
    if (m.mountPowerCooldown > 0 || m.exhausted) return false;
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    m.sprintBurstTimer = 1.6;
    m.sprinting = true;
    m.vx = m.facing * def.sprintSpeed * (w.activeGod === 'loki' ? 1.25 : 1) * 1.15;
    spawnBurst(w, m.x + m.facing * 12, GROUND_Y - 10, 10, '#98b4cc', 'spark', 45);
    for (let i = w.enemies.length - 1; i >= 0; i--) {
      const e = w.enemies[i];
      if (e.kind === 'hel_crow') continue;
      if (Math.abs(e.x - m.x) < 30) {
        e.hp -= 16;
        e.hitFlash = 0.16;
        e.x += m.facing * 14;
        sound.playHit();
        spawnBurst(w, e.x, GROUND_Y - 12, 8, '#e8f4ff', 'spark', 42);
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
    return true;
  }

  if (m.mount === 'ice_horse') {
    if (m.mountPowerCooldown > 0) return false;
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    m.roarTimer = 0.65;
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 16, 22, '#7ef2ff', 'spark', 75);
    for (const e of w.enemies) {
      if (Math.abs(e.x - m.x) <= 155) {
        e.frozenTimer = 10; // Freezes enemies for 10 full seconds!
        e.hitFlash = 0.2;
        spawnBurst(w, e.x, e.y - 12, 6, '#aef7ff', 'spark', 32);
      }
    }
    return true;
  }

  if (m.mount === 'bear') {
    if (m.mountPowerCooldown > 0) return false;
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    m.roarTimer = 0.65;
    w.screenShake = 0.28;
    sound.playHorn(true);
    spawnBurst(w, m.x + m.facing * 16, GROUND_Y - 16, 20, '#ffba52', 'spark', 70);

    // Paw swipe kills 1 nearest enemy instantly; deadly roar pushes & stuns remaining nearby enemies!
    let closest: Enemy | null = null;
    let closestDist = 72;
    for (const e of w.enemies) {
      const d = Math.abs(e.x - m.x);
      if (d < closestDist) {
        closestDist = d;
        closest = e;
      }
    }
    if (closest) {
      handleEnemyKilled(w, closest);
    }
    for (const e of w.enemies) {
      const dx = e.x - m.x;
      if (Math.abs(dx) <= 145) {
        const pushDir = dx >= 0 ? 1 : -1;
        e.x = Math.max(155, Math.min(getWorldWidth(w) - 165, e.x + pushDir * 38));
        e.stunTimer = Math.max(e.stunTimer, 0.9);
        e.hitFlash = 0.2;
        spawnBurst(w, e.x, e.y - 10, 6, '#ffe082', 'spark', 35);
      }
    }
    return true;
  }

  if (m.mount === 'fire_horse') {
    if (m.mountPowerCooldown > 0) return false;
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    if (!m.exhausted) {
      m.sprintBurstTimer = 1.6;
      m.sprinting = true;
    }
    for (let step = 1; step <= 3; step++) {
      w.fireTrails.push({
        x: m.x - m.facing * (step * 12),
        life: 3.6,
        maxLife: 3.6,
      });
    }
    sound.playBuildComplete();
    spawnBurst(w, m.x - m.facing * 12, GROUND_Y - 6, 14, '#ff7d38', 'ember', 52);
    return true;
  }

  if (m.mount === 'sleipnir') {
    if (m.mountPowerCooldown > 0) return false;
    m.mountPowerCooldown = def.powerCooldown * lokiCdMult;
    if (!m.exhausted) {
      m.sprintBurstTimer = 1.4;
      m.sprinting = true;
    }
    // Prioritize aerial Hel Crows within 240px; fallback to nearest ground enemy within 210px!
    const flyers = w.enemies
      .filter((e) => e.kind === 'hel_crow' && Math.abs(e.x - m.x) <= 240)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))
      .slice(0, 2);

    const targets =
      flyers.length > 0
        ? flyers
        : w.enemies
            .filter((e) => Math.abs(e.x - m.x) <= 210)
            .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))
            .slice(0, 1);

    if (targets.length === 0) {
      // Visual lightning crackle into sky even if no target in range
      w.lightningBolts.push({
        fromX: m.x,
        fromY: GROUND_Y - 26,
        toX: m.x + m.facing * 44,
        toY: GROUND_Y - 68,
        life: 0.3,
      });
      sound.playHit();
      return true;
    }

    for (const target of targets) {
      w.lightningBolts.push({
        fromX: m.x,
        fromY: GROUND_Y - 26,
        toX: target.x,
        toY: target.y - 8,
        life: 0.36,
      });
      target.hp -= 32;
      target.hitFlash = 0.22;
      sound.playHit();
      spawnBurst(w, target.x, target.y - 8, 14, '#ffe58a', 'spark', 65);
      if (target.hp <= 0) handleEnemyKilled(w, target);
    }
    return true;
  }

  return false;
}

// =========================================================================
// GOD INVOCATION TRIBUTE RITUAL (Queued Subjects Ascending One by One!)
// =========================================================================

function getEligibleTributeSubjects(w: WorldState): Villager[] {
  // Prioritize toolless peasants first, then automatically fall back to any living recruited subject!
  const rolePriority: Record<VillagerRole, number> = {
    peasant: 0,
    producer: 1,
    builder: 2,
    archer: 3,
    spearman: 4,
    warrior: 5,
    wanderer: 99,
  };
  return w.villagers
    .filter(
      (v) =>
        v.role !== 'wanderer' &&
        !v.isSummoned &&
        v.state !== 'embarked' &&
        v.state !== 'boarding' &&
        v.state !== 'tribute_march' &&
        v.state !== 'tribute_ascending'
    )
    .sort((a, b) => rolePriority[a.role] - rolePriority[b.role]);
}

function startGodTributeRitual(w: WorldState, shrine: NonNullable<WorldState['godShrine']>, chosen: Villager[]): void {
  const godDef = GOD_DEFS[shrine.godId];
  shrine.ritualActive = true;
  shrine.tributeNeeded = godDef.tributeCount;
  shrine.tributeCompleted = 0;
  shrine.tributeQueueIds = chosen.map((v) => v.id);
  shrine.ascenderId = null;
  shrine.ascendProgress = 0;

  for (const v of chosen) {
    v.state = 'tribute_march';
    v.assignedFarmId = null;
    v.assignedTowerId = null;
    v.targetId = null;
    v.ascendY = 0;
    spawnBurst(w, v.x, GROUND_Y - 14, 8, godDef.color, 'spark', 36);
  }
  sound.playHorn(false);
  spawnBurst(w, shrine.x, GROUND_Y - 26, 18, godDef.color, 'spark', 55);
  showBanner(
    w,
    `RITUAL DE ${godDef.name.toUpperCase()} INICIADO!`,
    `${godDef.tributeCount} súditos formam fila para o tributo divino na estátua!`,
    godDef.color
  );
}

function completeGodBlessing(w: WorldState, shrine: NonNullable<WorldState['godShrine']>): void {
  const godDef = GOD_DEFS[shrine.godId];
  const lang = getLanguage();
  shrine.ritualActive = false;
  shrine.tributeQueueIds = [];
  shrine.ascenderId = null;
  shrine.ascendProgress = 0;
  shrine.blessed = true;
  w.activeGod = godDef.id;
  markActionClassCompleted(w, 'god_invoke');

  if (godDef.id === 'odin') {
    for (const wall of w.walls) {
      if (wall.level > 0 && !wall.destroyed) {
        const newMax = getWallMaxHp(wall.level, true);
        wall.hp += Math.max(0, newMax - wall.maxHp);
        wall.maxHp = newMax;
      }
    }
    for (const tower of w.towers) {
      if (tower.level > 0 && !tower.destroyed) {
        const newMax = getTowerMaxHp(tower.level, true);
        tower.hp += Math.max(0, newMax - tower.maxHp);
        tower.maxHp = newMax;
      }
    }
  } else if (godDef.id === 'thor') {
    w.thorActivated = true;
    for (const shop of w.shops) {
      if (shop.kind === 'sword') shop.built = true;
    }
    for (const v of w.villagers) {
      if (v.role === 'warrior') {
        v.maxHp = 86;
        v.hp = Math.min(86, v.hp + 22);
      }
    }
  }

  sound.playHorn(false);
  sound.playBuildComplete();
  w.screenShake = 0.25;
  spawnBurst(w, shrine.x, GROUND_Y - 34, 30, godDef.color, 'spark', 82);
  const extraNote = godDef.id === 'thor' ? ' · Tenda de Espadas desbloqueada!' : '';
  showBanner(
    w,
    `${godDef.name.toUpperCase()} INVOCADO!`,
    `${godDef.title[lang]} — ${godDef.buffDesc[lang]}${extraNote}`,
    godDef.color
  );
  syncCurrentIslandProgress(w);
  saveCampaign(w);
}

function updateGodTributeRitual(w: WorldState, dt: number): void {
  const shrine = w.godShrine;
  if (!shrine || !shrine.ritualActive) return;

  const godDef = GOD_DEFS[shrine.godId];
  const needed = shrine.tributeNeeded ?? godDef.tributeCount;
  const completed = shrine.tributeCompleted ?? 0;

  if (completed >= needed) {
    completeGodBlessing(w, shrine);
    return;
  }

  // Keep queue synced with living subjects (auto-draft replacement if one died en route)
  const queueIds = (shrine.tributeQueueIds ?? []).filter((id) => w.villagers.some((v) => v.id === id));
  const remainingNeeded = needed - completed;
  if (queueIds.length < remainingNeeded) {
    const replacements = getEligibleTributeSubjects(w).slice(0, remainingNeeded - queueIds.length);
    for (const rep of replacements) {
      rep.state = 'tribute_march';
      rep.assignedFarmId = null;
      rep.assignedTowerId = null;
      rep.ascendY = 0;
      queueIds.push(rep.id);
    }
  }
  shrine.tributeQueueIds = queueIds;

  // Ambient sacred sparks rising around the activated statue
  if (Math.random() < dt * 10) {
    spawnParticle(w, {
      x: shrine.x + (Math.random() - 0.5) * 20,
      y: GROUND_Y - 8,
      vx: (Math.random() - 0.5) * 6,
      vy: -24 - Math.random() * 24,
      size: 1.5,
      color: godDef.color,
      alpha: 0.85,
      life: 0.75,
      maxLife: 0.75,
      kind: 'spark',
    });
  }

  // Handle active ascension beam for the subject currently being raptured skyward!
  if (shrine.ascenderId !== null && shrine.ascenderId !== undefined) {
    const ascIdx = w.villagers.findIndex((v) => v.id === shrine.ascenderId);
    if (ascIdx < 0) {
      shrine.ascenderId = null;
      shrine.ascendProgress = 0;
    } else {
      const asc = w.villagers[ascIdx];
      asc.state = 'tribute_ascending';
      asc.vx = 0;
      asc.x += (shrine.x - asc.x) * Math.min(1, dt * 8);
      shrine.ascendProgress = Math.min(1, (shrine.ascendProgress ?? 0) + dt / 1.35);
      const p = shrine.ascendProgress;
      asc.ascendY = p * p * 82;

      if (Math.random() < dt * 26) {
        spawnParticle(w, {
          x: asc.x + (Math.random() - 0.5) * 10,
          y: GROUND_Y - 10 - (asc.ascendY ?? 0),
          vx: (Math.random() - 0.5) * 14,
          vy: -28 - Math.random() * 26,
          size: 2,
          color: Math.random() > 0.35 ? godDef.color : '#ffffff',
          alpha: 0.95,
          life: 0.55,
          maxLife: 0.55,
          kind: 'spark',
        });
      }

      if (p >= 1) {
        // Raptured into the heavens!
        spawnBurst(w, shrine.x, GROUND_Y - 82, 20, godDef.color, 'spark', 65);
        spawnBurst(w, shrine.x, GROUND_Y - 82, 10, '#ffffff', 'spark', 45);
        sound.playBuildComplete();
        w.villagers.splice(ascIdx, 1);
        shrine.tributeQueueIds = queueIds.filter((id) => id !== asc.id);
        shrine.ascenderId = null;
        shrine.ascendProgress = 0;
        shrine.tributeCompleted = completed + 1;
        if (shrine.tributeCompleted >= needed) {
          completeGodBlessing(w, shrine);
          return;
        }
      }
    }
  }

  // March all queued subjects into an orderly single-file line beside the activated statue!
  const queueSide: 1 | -1 = shrine.x < getCenterX(w) ? 1 : -1;
  let waitSlot = shrine.ascenderId ? 1 : 0;
  for (const qId of shrine.tributeQueueIds ?? []) {
    if (qId === shrine.ascenderId) continue;
    const v = w.villagers.find((u) => u.id === qId);
    if (!v) continue;
    v.state = 'tribute_march';
    const targetX = waitSlot === 0 ? shrine.x : shrine.x + queueSide * (18 * waitSlot);
    const arrived = moveToward(v, targetX, 46, dt);
    v.facing = shrine.x >= v.x ? 1 : -1;
    if (waitSlot === 0 && arrived && (shrine.ascenderId === null || shrine.ascenderId === undefined)) {
      shrine.ascenderId = v.id;
      shrine.ascendProgress = 0;
      v.state = 'tribute_ascending';
      v.ascendY = 0;
      sound.playCoinPickup();
      spawnBurst(w, shrine.x, GROUND_Y - 14, 14, godDef.color, 'spark', 46);
    }
    waitSlot += 1;
  }
}

// =========================================================================
// DIVINE WEAPONS & MAGICS (1 Unique Relic per Island, 1 Equipped per Monarch)
// =========================================================================

export function triggerMonarchWeapon(w: WorldState, monarchIndex = 0): boolean {
  const m = w.monarchs[monarchIndex];
  if (!m || w.mode !== 'playing' || !m.weapon) return false;
  if ((m.weaponCooldown ?? 0) > 0) return false;

  const wDef = WEAPON_DEFS[m.weapon];
  const armorBonuses = computeArmorBonuses(m.armor);
  const lokiCd = w.activeGod === 'loki' ? 0.8 : 1.0;
  const dmgMult = armorBonuses.damageMult;
  m.weaponCooldown = wDef.cooldown * armorBonuses.cooldownMult * lokiCd;

  // 1. MARTELO DE THOR (Mjölnir) — Chain lightning leaping across up to 5 enemies sequentially!
  if (m.weapon === 'thor_hammer') {
    const remaining = w.enemies.filter((e) => Math.abs(e.x - m.x) <= 270);
    if (remaining.length === 0) {
      // Dramatic thunder slam ahead even if no enemy in range
      w.lightningBolts.push({
        fromX: m.x + m.facing * 12,
        fromY: GROUND_Y - 22 - m.flyY,
        toX: m.x + m.facing * 95,
        toY: GROUND_Y - 12,
        life: 0.38,
      });
      sound.playHorn(false);
      spawnBurst(w, m.x + m.facing * 95, GROUND_Y - 12, 16, '#9cf2ff', 'spark', 55);
      return true;
    }

    const hitSet = new Set<number>();
    let prevX = m.x + m.facing * 10;
    let prevY = GROUND_Y - 22 - m.flyY;
    const hitOrder: Enemy[] = [];
    for (let step = 0; step < 5; step++) {
      let bestE: Enemy | null = null;
      let bestDist = step === 0 ? 270 : 170;
      for (const e of w.enemies) {
        if (hitSet.has(e.id) || e.hp <= 0) continue;
        const d = Math.abs(e.x - prevX);
        if (d < bestDist) {
          bestDist = d;
          bestE = e;
        }
      }
      if (!bestE) break;
      hitSet.add(bestE.id);
      hitOrder.push(bestE);
      w.lightningBolts.push({
        fromX: prevX,
        fromY: prevY,
        toX: bestE.x,
        toY: bestE.y - 8,
        life: 0.42 + step * 0.06,
      });
      prevX = bestE.x;
      prevY = bestE.y - 8;
    }

    w.screenShake = 0.24;
    sound.playHorn(false);
    for (const target of hitOrder) {
      target.hp -= Math.round(28 * dmgMult);
      target.hitFlash = 0.22;
      target.stunTimer = Math.max(target.stunTimer, 0.55);
      sound.playHit();
      spawnBurst(w, target.x, target.y - 8, 12, '#9cf2ff', 'spark', 56);
      if (target.hp <= 0) handleEnemyKilled(w, target);
    }
    return true;
  }

  // 2. ARCO DE FREYA — Fires up to 3 sequential golden arrows homing toward nearby enemies!
  if (m.weapon === 'freya_bow') {
    const targets = w.enemies
      .filter((e) => Math.abs(e.x - m.x) <= 280)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))
      .slice(0, 3);

    sound.playBowShot();
    spawnBurst(w, m.x + m.facing * 10, GROUND_Y - 18 - m.flyY, 10, '#ffe07d', 'spark', 36);
    for (let i = 0; i < 3; i++) {
      const tgt = targets[i] ?? targets[0] ?? null;
      const dir = tgt ? (tgt.x >= m.x ? 1 : -1) : m.facing;
      const dist = tgt ? Math.max(24, Math.abs(tgt.x - m.x)) : 140 + i * 28;
      const speed = 265 + i * 20;
      const flightT = dist / speed;
      const startY = GROUND_Y - 18 - m.flyY - i * 3;
      const targetY = tgt ? tgt.y - 8 : GROUND_Y - 10;
      const vy = (targetY - startY - 0.5 * 220 * flightT * flightT) / Math.max(0.15, flightT);
      w.arrows.push({
        id: uid(w),
        x: m.x + dir * (10 + i * 6),
        y: startY,
        vx: dir * speed,
        vy: Math.max(-180, Math.min(40, vy)),
        damage: Math.round(14 * dmgMult),
        alive: true,
        stuckTimer: 0,
      });
    }
    return true;
  }

  // 3. CAJADO DE LOKI — Summons 3 Spectral Archers + 3 Spectral Swordsmen!
  if (m.weapon === 'loki_staff') {
    // Limit simultaneous summoned allies to avoid flooding (replace oldest summons cleanly)
    w.villagers = w.villagers.filter((v) => !v.isSummoned);
    const roles: VillagerRole[] = ['archer', 'archer', 'archer', 'warrior', 'warrior', 'warrior'];
    roles.forEach((role, idx) => {
      const offset = (idx - 2.5) * 14;
      const sx = Math.max(160, Math.min(getWorldWidth(w) - 170, m.x + offset));
      w.villagers.push({
        id: uid(w),
        x: sx,
        y: GROUND_Y,
        vx: 0,
        facing: m.facing,
        role,
        state: 'defending',
        hp: role === 'warrior' ? 58 : 28,
        maxHp: role === 'warrior' ? 58 : 28,
        targetX: sx,
        targetId: null,
        homeCampId: null,
        assignedFarmId: null,
        assignedTowerId: null,
        side: m.facing,
        actionTimer: 0,
        animTime: idx * 0.6,
        carriedCoins: 0,
        orderFlashTimer: 1.2,
        orderDir: m.facing,
        isSummoned: true,
        summonLife: 40,
      });
      spawnBurst(w, sx, GROUND_Y - 14, 10, '#63f5b5', 'spark', 42);
    });
    sound.playHorn(false);
    showBanner(w, 'ILUSÃO DE LOKI!', '3 Arqueiros e 3 Espadachins espectrais invocados!', '#63f5b5');
    return true;
  }

  // 4. ESCUDO CIRCULAR DE TYR — Adds extra runic shield protection to an intact wall,
  // or substitutes a fallen wall for 1 full night (never replaces a standing wall!).
  if (m.weapon === 'tyr_shield') {
    const shieldHp = Math.round(280 * dmgMult);
    // Prefer the nearest active or fallen wall (fallen walls or standing built walls), falling back to an empty plot only if no walls exist
    const activeOrFallen = w.walls
      .filter((wall) => wall.destroyed || wall.level > 0)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x));
    const chosenWall =
      activeOrFallen[0] ??
      w.walls.slice().sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))[0];

    if (chosenWall) {
      const isFallenOrEmpty = chosenWall.destroyed || chosenWall.level <= 0;
      if (isFallenOrEmpty) {
        // Wall has fallen (or no built wall exists): substitute with Tyr's Spectral Shield for 1 full night!
        const wasDestroyed = chosenWall.destroyed;
        chosenWall.destroyed = false;
        chosenWall.spectralNightShield = true;
        chosenWall.extraShieldHp = 0;
        chosenWall.extraShieldMaxHp = 0;
        chosenWall.previousLevel = wasDestroyed ? Math.max(1, chosenWall.previousLevel || 1) : 0;
        chosenWall.level = Math.max(2, chosenWall.previousLevel || 2);
        chosenWall.maxHp = shieldHp;
        chosenWall.hp = shieldHp;
        chosenWall.hitFlash = 0.25;
        sound.playHorn(false);
        sound.playBuildComplete();
        spawnBurst(w, chosenWall.x, GROUND_Y - 22, 26, '#7ef5ff', 'spark', 72);
        showBanner(
          w,
          'ESCUDO DE TYR ERGUIDO!',
          'Barreira rúnica substitui a muralha caída por 1 noite inteira!',
          '#7ef5ff'
        );
        return true;
      } else if (chosenWall.spectralNightShield) {
        // Refresh an already-active spectral replacement shield
        chosenWall.maxHp = Math.max(chosenWall.maxHp, shieldHp);
        chosenWall.hp = chosenWall.maxHp;
        chosenWall.hitFlash = 0.25;
        sound.playHorn(false);
        sound.playBuildComplete();
        spawnBurst(w, chosenWall.x, GROUND_Y - 22, 24, '#7ef5ff', 'spark', 68);
        showBanner(
          w,
          'ESCUDO DE TYR RENOVADO!',
          'Barreira rúnica reforçada até o amanhecer!',
          '#7ef5ff'
        );
        return true;
      } else {
        // Standing intact wall: NEVER replace it — wrap it with extra runic shield protection!
        chosenWall.extraShieldMaxHp = shieldHp;
        chosenWall.extraShieldHp = shieldHp;
        chosenWall.hitFlash = 0.25;
        sound.playHorn(false);
        sound.playBuildComplete();
        spawnBurst(w, chosenWall.x, GROUND_Y - 22, 26, '#7ef5ff', 'spark', 72);
        showBanner(
          w,
          'ESCUDO DE TYR — PROTEÇÃO EXTRA!',
          `Barreira rúnica (+${shieldHp} HP) protege a muralha sem substituí-la!`,
          '#7ef5ff'
        );
        return true;
      }
    }
    return false;
  }

  // 5. LANÇA GUNGNIR DE ODIN — Piercing runic beam hitting & pushing all enemies ahead!
  if (m.weapon === 'odin_gungnir') {
    const beamEndX = Math.max(160, Math.min(getWorldWidth(w) - 160, m.x + m.facing * 240));
    w.lightningBolts.push({
      fromX: m.x + m.facing * 10,
      fromY: GROUND_Y - 18 - m.flyY,
      toX: beamEndX,
      toY: GROUND_Y - 18,
      life: 0.42,
    });
    sound.playHorn(false);
    for (const e of w.enemies.slice()) {
      const dx = (e.x - m.x) * m.facing;
      if (dx >= -10 && dx <= 245) {
        e.hp -= Math.round(34 * dmgMult);
        e.x = Math.max(155, Math.min(getWorldWidth(w) - 165, e.x + m.facing * 36));
        e.stunTimer = Math.max(e.stunTimer, 0.75);
        e.hitFlash = 0.22;
        spawnBurst(w, e.x, e.y - 10, 10, '#82bfff', 'spark', 50);
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
    return true;
  }

  // 6. RUNA DE YMIR — AoE glacial magic freezing nearby enemies!
  if (m.weapon === 'ymir_rune') {
    m.roarTimer = 0.65;
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 18, 24, '#a8f0ff', 'spark', 76);
    for (const e of w.enemies.slice()) {
      if (Math.abs(e.x - m.x) <= 200) {
        e.frozenTimer = Math.max(e.frozenTimer, 8);
        e.hp -= Math.round(16 * dmgMult);
        e.hitFlash = 0.2;
        spawnBurst(w, e.x, e.y - 10, 8, '#cff7ff', 'spark', 40);
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
    return true;
  }

  // 7. ESPADA DE SURTR — Solar fire wave igniting the ground ahead!
  if (m.weapon === 'surtr_blade') {
    for (let step = 1; step <= 6; step++) {
      const fx = Math.max(160, Math.min(getWorldWidth(w) - 165, m.x + m.facing * step * 22));
      w.fireTrails.push({ x: fx, life: 5.0, maxLife: 5.0 });
      spawnBurst(w, fx, GROUND_Y - 8, 6, '#ff7d38', 'ember', 44);
    }
    sound.playHorn(true);
    for (const e of w.enemies.slice()) {
      const dx = (e.x - m.x) * m.facing;
      if (dx >= -8 && dx <= 150) {
        e.hp -= Math.round(24 * dmgMult);
        e.hitFlash = 0.22;
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
    return true;
  }

  // 8. TROMPA GJALLARHORN DE HEIMDALL — Sonic pushback + instant cooldown reset for nearby allies!
  if (m.weapon === 'heimdall_horn') {
    m.roarTimer = 0.7;
    w.screenShake = 0.25;
    sound.playHorn(false);
    spawnBurst(w, m.x, GROUND_Y - 20, 26, '#ffd15c', 'spark', 80);
    for (const e of w.enemies.slice()) {
      const dx = e.x - m.x;
      if (Math.abs(dx) <= 210) {
        const pushDir = dx >= 0 ? 1 : -1;
        e.x = Math.max(155, Math.min(getWorldWidth(w) - 165, e.x + pushDir * 58));
        e.stunTimer = Math.max(e.stunTimer, 1.3);
        e.hp -= Math.round(14 * dmgMult);
        e.hitFlash = 0.2;
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
    for (const v of w.villagers) {
      if (Math.abs(v.x - m.x) <= 260 && (v.role === 'archer' || v.role === 'warrior')) {
        v.actionTimer = 0;
        v.orderFlashTimer = 1.4;
      }
    }
    return true;
  }

  // 9. CETRO SOLAR DE BALDR — Celestial sunbeams striking up to 6 enemies + healing nearby walls!
  if (m.weapon === 'baldr_scepter') {
    const targets = w.enemies
      .filter((e) => Math.abs(e.x - m.x) <= 320)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))
      .slice(0, 6);
    sound.playHorn(false);
    sound.playBuildComplete();
    for (const target of targets) {
      w.lightningBolts.push({
        fromX: target.x,
        fromY: GROUND_Y - 120,
        toX: target.x,
        toY: target.y - 8,
        life: 0.45,
      });
      target.hp -= Math.round(38 * dmgMult);
      target.hitFlash = 0.24;
      spawnBurst(w, target.x, target.y - 8, 12, '#fff2a6', 'spark', 58);
      if (target.hp <= 0) handleEnemyKilled(w, target);
    }
    for (const wall of w.walls) {
      if (wall.level > 0 && !wall.destroyed && Math.abs(wall.x - m.x) <= 280) {
        wall.hp = Math.min(wall.maxHp, wall.hp + 90);
        spawnBurst(w, wall.x, GROUND_Y - 18, 10, '#fff2a6', 'spark', 36);
      }
    }
    return true;
  }

  // 10. CAJADO DO FOGO — Dispara bola de fogo que explode no 1º inimigo e esparrama fogo no chão!
  if (m.weapon === 'staff_fire') {
    w.magicProjectiles = w.magicProjectiles ?? [];
    sound.playHorn(false);
    spawnBurst(w, m.x + m.facing * 12, GROUND_Y - 18 - m.flyY, 10, '#ff7838', 'ember', 44);
    w.magicProjectiles.push({
      id: uid(w),
      kind: 'fireball',
      x: m.x + m.facing * 12,
      y: GROUND_Y - 16 - m.flyY,
      vx: m.facing * 220,
      vy: 0,
      damage: Math.round(52 * dmgMult),
      life: 1.45,
      targetEnemyId: null,
    });
    return true;
  }

  // 11. CAJADO DO GELO — Bola de gelo explode no 1º inimigo congelando-o e deflagra 3 flocos letais!
  if (m.weapon === 'staff_ice') {
    w.magicProjectiles = w.magicProjectiles ?? [];
    sound.playHorn(false);
    spawnBurst(w, m.x + m.facing * 12, GROUND_Y - 18 - m.flyY, 10, '#7ef2ff', 'spark', 44);
    w.magicProjectiles.push({
      id: uid(w),
      kind: 'ice_orb',
      x: m.x + m.facing * 12,
      y: GROUND_Y - 16 - m.flyY,
      vx: m.facing * 210,
      vy: 0,
      damage: Math.round(42 * dmgMult),
      life: 1.5,
      targetEnemyId: null,
    });
    return true;
  }

  // 12. CAJADO DO TROVÃO — Dispara trovão arcano que destrói até 5 inimigos instantaneamente!
  if (m.weapon === 'staff_thunder') {
    const targets = w.enemies
      .filter((e) => Math.abs(e.x - m.x) <= 360)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))
      .slice(0, 5);

    sound.playHorn(true);
    sound.playHit();
    w.screenShake = 0.28;
    if (targets.length === 0) {
      w.lightningBolts.push({
        fromX: m.x + m.facing * 8,
        fromY: GROUND_Y - 22,
        toX: m.x + m.facing * 110,
        toY: GROUND_Y - 10,
        life: 0.4,
      });
      spawnBurst(w, m.x + m.facing * 110, GROUND_Y - 10, 14, '#ffe033', 'spark', 65);
      return true;
    }

    let prevX = m.x + m.facing * 8;
    let prevY = GROUND_Y - 22 - m.flyY;
    for (const target of targets) {
      w.lightningBolts.push({
        fromX: prevX,
        fromY: prevY,
        toX: target.x,
        toY: target.y - 10,
        life: 0.48,
      });
      w.lightningBolts.push({
        fromX: target.x,
        fromY: GROUND_Y - 135,
        toX: target.x,
        toY: target.y - 10,
        life: 0.42,
      });
      prevX = target.x;
      prevY = target.y - 10;
      target.hp = 0;
      target.hitFlash = 0.3;
      spawnBurst(w, target.x, target.y - 10, 18, '#ffe033', 'spark', 76);
      handleEnemyKilled(w, target);
    }
    return true;
  }

  return false;
}

function detonateFireball(w: WorldState, x: number, y: number, primaryEnemy: Enemy | null, damage: number): void {
  w.screenShake = Math.max(w.screenShake, 0.24);
  sound.playHit(x);
  spawnBurst(w, x, y, 28, '#ff6a2b', 'ember', 84);
  spawnBurst(w, x, y, 14, '#ffe066', 'spark', 60);

  if (primaryEnemy && primaryEnemy.hp > 0) {
    primaryEnemy.hp -= damage;
    primaryEnemy.hitFlash = 0.24;
    if (primaryEnemy.hp <= 0) handleEnemyKilled(w, primaryEnemy);
  }
  for (const e of [...w.enemies]) {
    if (e === primaryEnemy) continue;
    if (Math.abs(e.x - x) <= 38) {
      e.hp -= Math.round(damage * 0.55);
      e.hitFlash = 0.2;
      if (e.hp <= 0) handleEnemyKilled(w, e);
    }
  }
  // Spread burning fire patches across the ground!
  for (const offset of [-32, -16, 0, 16, 32]) {
    w.fireTrails.push({
      x: x + offset,
      life: 6.5,
      maxLife: 6.5,
    });
  }
}

function detonateIceOrb(w: WorldState, x: number, y: number, primaryEnemy: Enemy | null, damage: number): void {
  w.screenShake = Math.max(w.screenShake, 0.18);
  sound.playHit(x);
  spawnBurst(w, x, y, 24, '#7ef2ff', 'spark', 76);

  if (primaryEnemy && primaryEnemy.hp > 0) {
    primaryEnemy.frozenTimer = Math.max(primaryEnemy.frozenTimer, 4.8);
    primaryEnemy.hp -= damage;
    primaryEnemy.hitFlash = 0.24;
    if (primaryEnemy.hp <= 0) handleEnemyKilled(w, primaryEnemy);
  }

  // Deflagrate into 3 smaller homing Ice Flakes/Shards that eliminate other nearby enemies!
  w.magicProjectiles = w.magicProjectiles ?? [];
  const otherEnemies = w.enemies
    .filter((e) => e !== primaryEnemy && e.hp > 0 && Math.abs(e.x - x) <= 280)
    .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))
    .slice(0, 3);

  for (let i = 0; i < 3; i++) {
    const tgt = otherEnemies[i] ?? null;
    const angle = tgt ? Math.atan2((tgt.y - 10) - y, tgt.x - x) : -0.4 + i * 0.4;
    w.magicProjectiles.push({
      id: uid(w),
      kind: 'ice_shard',
      x,
      y: y - 4,
      vx: Math.cos(angle) * 255,
      vy: Math.sin(angle) * 255,
      damage: 999,
      life: 1.35,
      targetEnemyId: tgt ? tgt.id : null,
    });
  }
}

function updateMagicProjectiles(w: WorldState, dt: number): void {
  const projs = w.magicProjectiles;
  if (!projs || projs.length === 0) return;

  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    p.life -= dt;

    // Homing steering for the 3 smaller Ice Shards
    if (p.kind === 'ice_shard') {
      let tgt = p.targetEnemyId ? w.enemies.find((e) => e.id === p.targetEnemyId && e.hp > 0) : null;
      if (!tgt) {
        tgt = w.enemies
          .filter((e) => e.hp > 0 && Math.abs(e.x - p.x) <= 220)
          .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0] ?? null;
        p.targetEnemyId = tgt ? tgt.id : null;
      }
      if (tgt) {
        const dx = tgt.x - p.x;
        const dy = (tgt.y - 10) - p.y;
        const dist = Math.hypot(dx, dy) || 1;
        p.vx = (dx / dist) * 270;
        p.vy = (dy / dist) * 270;
      }
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Trail particles
    if (Math.random() < dt * 28) {
      spawnParticle(w, {
        x: p.x,
        y: p.y,
        vx: (Math.random() - 0.5) * 18,
        vy: -8 - Math.random() * 14,
        size: p.kind === 'ice_shard' ? 1 : 2,
        color: p.kind === 'fireball' ? '#ff8b38' : '#a8f4ff',
        alpha: 0.9,
        life: 0.25,
        maxLife: 0.25,
        kind: p.kind === 'fireball' ? 'ember' : 'spark',
      });
    }

    // Check enemy impact
    let hitEnemy: Enemy | null = null;
    for (const e of w.enemies) {
      if (e.hp <= 0) continue;
      if (Math.abs(e.x - p.x) < 16 && Math.abs((e.y - 10) - p.y) < 22) {
        hitEnemy = e;
        break;
      }
    }

    if (hitEnemy) {
      if (p.kind === 'fireball') {
        detonateFireball(w, hitEnemy.x, hitEnemy.y - 10, hitEnemy, p.damage);
      } else if (p.kind === 'ice_orb') {
        detonateIceOrb(w, hitEnemy.x, hitEnemy.y - 10, hitEnemy, p.damage);
      } else {
        // Ice shard eliminates hit enemy cleanly!
        hitEnemy.frozenTimer = 2.0;
        hitEnemy.hp = 0;
        hitEnemy.hitFlash = 0.24;
        sound.playHit(hitEnemy.x);
        spawnBurst(w, hitEnemy.x, hitEnemy.y - 10, 14, '#c4f7ff', 'spark', 64);
        handleEnemyKilled(w, hitEnemy);
      }
      projs.splice(i, 1);
      continue;
    }

    if (p.life <= 0) {
      if (p.kind === 'fireball') {
        detonateFireball(w, p.x, GROUND_Y - 6, null, p.damage);
      } else if (p.kind === 'ice_orb') {
        detonateIceOrb(w, p.x, GROUND_Y - 10, null, p.damage);
      }
      projs.splice(i, 1);
    }
  }
}

// =========================================================================
// NORDIC ELDERS (ANCIÕES) ENGINE — Bardo, Força, Obras, Feras & Guerra
// =========================================================================

function getKingdomSafeBounds(w: WorldState): { left: number; right: number } {
  const cx = getCenterX(w);
  const leftWall = getOuterDefensiveWall(w, -1);
  const rightWall = getOuterDefensiveWall(w, 1);
  return {
    left: leftWall ? leftWall.x + 12 : cx - 220,
    right: rightWall ? rightWall.x - 12 : cx + 220,
  };
}

function performForgeElderConversion(w: WorldState, m: Monarch): boolean {
  const metalId = getIslandMetalId(w.currentIsland);
  const metalDef = PRECIOUS_METALS[metalId];
  const oreHave = w.resources.preciousOres?.[metalId] ?? 0;
  w.resources.preciousOres = w.resources.preciousOres ?? {};

  // 1. Stone + Wood -> Iron + Island Precious Ore
  if (w.resources.stone >= 5 && w.resources.wood >= 5) {
    w.resources.stone -= 5;
    w.resources.wood -= 5;
    addStoredResource(w, 'iron', 3, m.x);
    w.resources.preciousOres[metalId] = oreHave + 2;
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 18, 20, metalDef.highlight, 'spark', 58);
    showBanner(
      w,
      'TRANSMUTAÇÃO DA FORJA!',
      `5 Mad + 5 Ped ➔ +3 Ferro e +2 ${metalDef.name}!`,
      metalDef.highlight
    );
    saveCampaign(w);
    return true;
  }

  // 2. Precious Ore -> Iron + Stone + Gold Coins
  if (oreHave >= 3) {
    w.resources.preciousOres[metalId] = oreHave - 3;
    addStoredResource(w, 'iron', 6, m.x);
    addStoredResource(w, 'stone', 4, m.x);
    for (let i = 0; i < 4; i++) {
      spawnCoin(w, m.x, GROUND_Y - 16, (i - 1.5) * 18, -68 - Math.random() * 14, false, 0.2);
    }
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 18, 20, '#ffd166', 'spark', 58);
    showBanner(
      w,
      'REFINO DE MINÉRIO PRECIOSO!',
      `3 ${metalDef.name} ➔ +6 Ferro, +4 Pedra e +4 Moedas!`,
      '#ffd166'
    );
    saveCampaign(w);
    return true;
  }

  // 3. Excess Wood -> Stone + Iron
  if (w.resources.wood >= 8) {
    w.resources.wood -= 8;
    addStoredResource(w, 'stone', 6, m.x);
    addStoredResource(w, 'iron', 2, m.x);
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 18, 16, '#cfdbe6', 'stone', 48);
    showBanner(w, 'CONVERSÃO DE MADEIRA!', '8 Madeira ➔ +6 Pedra e +2 Ferro!', '#cfdbe6');
    saveCampaign(w);
    return true;
  }

  // 4. Excess Stone -> Wood + Iron
  if (w.resources.stone >= 8) {
    w.resources.stone -= 8;
    addStoredResource(w, 'wood', 6, m.x);
    addStoredResource(w, 'iron', 2, m.x);
    sound.playBuildComplete();
    spawnBurst(w, m.x, GROUND_Y - 18, 16, '#e0b376', 'wood', 48);
    showBanner(w, 'CONVERSÃO DE PEDRA!', '8 Pedra ➔ +6 Madeira e +2 Ferro!', '#e0b376');
    saveCampaign(w);
    return true;
  }

  triggerMissingResourcesFeedback(w, ['wood', 'stone', 'ore'], m.x);
  return false;
}

function spawnPortalStoneChunks(
  w: WorldState,
  portalX: number,
  count: number,
  minH: number,
  maxH: number,
  speedMult = 1
): void {
  const stonePalette = ['#2c3442', '#3c4657', '#526075', '#6c7c94', '#1e2430'];
  for (let i = 0; i < count; i++) {
    const isBig = Math.random() < 0.45 * speedMult;
    const size = isBig ? (Math.random() < 0.35 ? 4 : 3) : 2;
    const ox = (Math.random() - 0.5) * 32;
    const oy = minH + Math.random() * Math.max(4, maxH - minH);
    const outDir = ox >= 0 ? 1 : -1;
    const life = 0.8 + Math.random() * 0.65;
    spawnParticle(w, {
      x: portalX + ox,
      y: GROUND_Y - oy,
      vx: outDir * (14 + Math.random() * 34) * speedMult + (Math.random() - 0.5) * 18,
      vy: (-18 - Math.random() * 44) * speedMult,
      size,
      color: stonePalette[Math.floor(Math.random() * stonePalette.length)],
      alpha: 1,
      life,
      maxLife: life,
      kind: 'stone',
    });
  }
}

function damagePortal(w: WorldState, portal: WorldState['portals'][number], dmg: number): void {
  if (portal.destroyed) return;
  const prevRatio = portal.hp / Math.max(1, portal.maxHp);
  portal.hp = Math.max(0, portal.hp - dmg);
  portal.hitFlash = 0.16;
  const nextRatio = portal.hp / Math.max(1, portal.maxHp);

  // Falling stone chips & chunks breaking off the portal on every single attack!
  const intactMaxH = Math.max(14, Math.round(14 + 34 * nextRatio));
  const hitChunkCount = dmg >= 18 ? 6 : dmg >= 10 ? 4 : 3;
  spawnPortalStoneChunks(w, portal.x, hitChunkCount, 8, intactMaxH, 0.85);

  // Larger structural stone sections shear off at progressive HP break stages!
  const breakThresholds = [0.85, 0.70, 0.52, 0.34, 0.18];
  for (const th of breakThresholds) {
    if (prevRatio > th && nextRatio <= th) {
      const stageTopH = Math.max(16, Math.round(16 + 34 * th));
      spawnPortalStoneChunks(w, portal.x, 10, Math.max(6, stageTopH - 14), stageTopH, 1.15);
      sound.playHammer(portal.x);
      w.screenShake = Math.max(w.screenShake, 0.14);
    }
  }

  // Portal summons emergency Draugr defenders when crossing 66% & 33% HP thresholds!
  if ((prevRatio > 0.66 && nextRatio <= 0.66) || (prevRatio > 0.33 && nextRatio <= 0.33)) {
    for (let i = 0; i < 2; i++) {
      spawnProgressiveEnemy(w, portal.x, portal.side, i === 0 ? 'draugr' : 'wolf_wraith');
    }
  }

  if (portal.hp <= 0) {
    portal.destroyed = true;
    portal.spawnQueue = 0;
    w.screenShake = 0.45;
    sound.playHorn(true, portal.x);
    sound.playBuildComplete(portal.x);
    spawnPortalStoneChunks(w, portal.x, 24, 4, 34, 1.45);
    spawnBurst(w, portal.x, GROUND_Y - 26, 36, '#7ef5ff', 'shadow', 92);
    spawnBurst(w, portal.x, GROUND_Y - 22, 24, '#ffe58a', 'spark', 75);
    for (let c = 0; c < 10; c++) {
      spawnCoin(w, portal.x, GROUND_Y - 18, (c - 4.5) * 14, -78 - Math.random() * 24, false, 0.25);
    }
    if (w.monarchs[0]) {
      w.monarchs[0].diamonds += 1;
      w.resources.diamonds = w.monarchs[0].diamonds;
    }
    // Release all troops that were assaulting this portal so they return home in triumph!
    for (const v of w.villagers) {
      if (v.assaultPortalId === portal.id) {
        v.assaultPortalId = null;
        v.state = 'idle';
      }
    }
    if (portal.elementalStone) {
      const stoneKind = portal.elementalStone;
      const stoneDef = ELEMENTAL_STONE_DEFS[stoneKind];
      portal.elementalStone = null;
      w.resources.elementalStones = w.resources.elementalStones ?? {};
      w.resources.elementalStones[stoneKind] = (w.resources.elementalStones[stoneKind] ?? 0) + 1;
      spawnBurst(w, portal.x, GROUND_Y - 38, 34, stoneDef.color, 'spark', 96);
      showBanner(
        w,
        `${stoneDef.name.toUpperCase()} OBTIDA!`,
        'Portal destruído (+10🪙 +1◆)! Leve com Madeira de Yggdrasil (Ilha VI) ao Altar dos Cajados!',
        stoneDef.highlight
      );
    } else {
      showBanner(
        w,
        'PORTAL SOMBRIO DESTRUÍDO!',
        'Sua companhia derrubou o portal! Recompensa: +10 Moedas e +1 Diamante!',
        '#ffe58a'
      );
    }
    syncCurrentIslandProgress(w);
    saveCampaign(w);
  }
}

/**
 * Clicking an intact Portal dispatches up to 2 of EACH combat class
 * (Swordsmen, Spearmen, Archers) from that Portal's respective side to march and attack it!
 */
export function orderPortalAttack(w: WorldState, portalId: number): boolean {
  if (w.mode !== 'playing') return false;
  const targetPortal = w.portals.find((p) => p.id === portalId && !p.destroyed);
  if (!targetPortal) return false;

  const portalSide: -1 | 1 = targetPortal.side ?? (targetPortal.x < getCenterX(w) ? -1 : 1);
  const combatRoles: VillagerRole[] = ['warrior', 'spearman', 'archer'];
  const company: Villager[] = [];

  for (const role of combatRoles) {
    const squad = w.villagers
      .filter(
        (v) =>
          v.role === role &&
          v.side === portalSide &&
          v.state !== 'embarked' &&
          v.state !== 'boarding' &&
          v.state !== 'tribute_march' &&
          v.state !== 'tribute_ascending' &&
          v.assaultPortalId !== targetPortal.id
      )
      .sort((a, b) => {
        // Prefer ground troops before pulling tower archers, then closest to the portal
        const towerDiff = (a.assignedTowerId ? 1 : 0) - (b.assignedTowerId ? 1 : 0);
        if (towerDiff !== 0) return towerDiff;
        return Math.abs(a.x - targetPortal.x) - Math.abs(b.x - targetPortal.x);
      })
      .slice(0, 2);
    company.push(...squad);
  }

  if (company.length === 0) {
    sound.playInsufficient(targetPortal.x);
    return false;
  }

  sound.playHorn(false, targetPortal.x);
  sound.playOrder(portalSide, targetPortal.x);
  targetPortal.hitFlash = Math.max(targetPortal.hitFlash, 0.14);
  spawnBurst(w, targetPortal.x, GROUND_Y - 30, 14, '#ffe066', 'spark', 54);

  for (const soldier of company) {
    soldier.side = portalSide;
    soldier.assignedTowerId = null;
    soldier.assignedFarmId = null;
    soldier.assaultPortalId = targetPortal.id;
    soldier.state = 'assaulting';
    soldier.orderFlashTimer = 2.6;
    soldier.orderDir = portalSide;
    spawnBurst(w, soldier.x, GROUND_Y - 16, 6, '#ffe066', 'spark', 32);
  }
  return true;
}

export function triggerElderPower(w: WorldState, monarchIndex = 0): boolean {
  const m = w.monarchs[monarchIndex];
  if (!m || w.mode !== 'playing' || !m.ridingElderId) return false;
  const elder = (w.elders ?? []).find((e) => e.id === m.ridingElderId && e.state === 'riding');
  if (!elder) return false;
  const def = ELDER_DEFS[elder.id];
  if (elder.activeCooldown > 0) {
    showBanner(w, `${def.name.toUpperCase()} EM RECARGA`, `Aguarde ${Math.ceil(elder.activeCooldown)}s`, '#9fb3c8');
    return false;
  }

  // 1. ANCIÃO BARDO — Balada Nórdica (rallies wanderers, refills stamina & showers morale coins)
  if (elder.id === 'bard') {
    elder.activeCooldown = def.powerCooldown;
    m.stamina = m.maxStamina;
    m.exhausted = false;
    sound.playHorn(false);
    spawnBurst(w, m.x, GROUND_Y - 22, 22, def.accentColor, 'spark', 64);
    for (let i = 0; i < 3; i++) {
      spawnCoin(w, m.x, GROUND_Y - 20, (i - 1) * 24, -68 - Math.random() * 14, false, 0.2);
    }
    for (const v of w.villagers) {
      if (v.role === 'wanderer' && Math.abs(v.x - m.x) < 420) {
        v.targetX = getCenterX(w) + (v.x < getCenterX(w) ? -65 : 65);
        v.actionTimer = 5;
      }
    }
    showBanner(
      w,
      'BALADA DO ANCIÃO BARDO!',
      'Fôlego restaurado, +3 moedas de moral e errantes próximos atraídos!',
      def.accentColor
    );
    return true;
  }

  // 2. ANCIÃO DA FORÇA — Converte minérios, pedras e madeiras em outros recursos!
  if (elder.id === 'forge_elder') {
    const converted = performForgeElderConversion(w, m);
    if (converted) elder.activeCooldown = def.powerCooldown;
    return converted;
  }

  // 3. ANCIÃO DAS OBRAS — Desmonta para atuar como Gerente de Obras autônomo (montado ativa por proximidade!)
  if (elder.id === 'builder_elder') {
    const safe = getKingdomSafeBounds(w);
    elder.state = 'walking';
    elder.ridingMonarchId = null;
    m.ridingElderId = null;
    elder.x = Math.max(safe.left, Math.min(safe.right, m.x));
    elder.targetX = elder.x;
    elder.vx = 0;
    elder.managerBubbleText = 'Gerente ativo!';
    elder.managerBubbleTimer = 2.6;
    w.builderElderTip = null;
    sound.playCoinDrop(elder.x);
    spawnBurst(w, elder.x, GROUND_Y - 18, 16, def.accentColor, 'spark', 46);
    showBanner(
      w,
      'ANCIÃO DAS OBRAS — GERENTE ATIVO!',
      'Coordenando pedreiros, marcando madeira/pedra e acelerando reformas automaticamente!',
      def.accentColor
    );
    return true;
  }

  // 4. ANCIÃO DAS FERAS — Encanta e atrai animais selvagens direto para dentro do reino!
  if (elder.id === 'beast_elder') {
    elder.activeCooldown = def.powerCooldown;
    sound.playHorn(false);
    spawnBurst(w, m.x, GROUND_Y - 18, 22, def.accentColor, 'leaf', 64);
    const cx = getCenterX(w);
    for (let i = 0; i < 4; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const spawnX = Math.max(320, Math.min(getWorldWidth(w) - 320, cx + side * (250 + i * 55)));
      const kind: 'deer' | 'rabbit' = i < 2 ? 'deer' : 'rabbit';
      w.wildlife.push({
        id: uid(w),
        kind,
        x: spawnX,
        y: GROUND_Y,
        vx: -side * (kind === 'deer' ? 38 : 30),
        facing: (-side) as 1 | -1,
        hp: kind === 'deer' ? 16 : 8,
        aiTimer: 8,
        animTime: i * 0.8,
        charmed: true,
      });
      spawnBurst(w, spawnX, GROUND_Y - 10, 8, '#98f582', 'spark', 36);
    }
    // Also charm any existing wildlife on the island toward the kingdom!
    for (const prey of w.wildlife) {
      prey.charmed = true;
    }
    showBanner(
      w,
      'CHAMADO DO ANCIÃO DAS FERAS!',
      'Cervos e lebres encantados correm para o reino — seus arqueiros vão caçá-los!',
      def.accentColor
    );
    return true;
  }

  // 5. ANCIÃO DE GUERRA — Toca a Trombeta e forma Companhia (até 3 Espadachins, 3 Arqueiros, 3 Lanceiros) contra Portal!
  if (elder.id === 'war_elder') {
    const activePortals = w.portals.filter((p) => !p.destroyed);
    if (activePortals.length === 0) {
      showBanner(w, 'TODOS OS PORTAIS DESTRUÍDOS!', 'Esta ilha já está livre de portais inimigos!', '#ffe58a');
      return false;
    }
    const facingPortals = activePortals
      .filter((p) => (p.x - m.x) * m.facing >= -40)
      .sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x));
    const targetPortal =
      facingPortals[0] ?? activePortals.sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))[0];

    const pickSquad = (role: VillagerRole, cap: number): Villager[] =>
      w.villagers
        .filter(
          (v) =>
            v.role === role &&
            v.state !== 'embarked' &&
            v.state !== 'boarding' &&
            v.state !== 'tribute_march' &&
            v.state !== 'tribute_ascending' &&
            v.assaultPortalId !== targetPortal.id
        )
        .sort((a, b) => Math.abs(a.x - targetPortal.x) - Math.abs(b.x - targetPortal.x))
        .slice(0, cap);

    const swords = pickSquad('warrior', 3);
    const archers = pickSquad('archer', 3);
    const spearmen = pickSquad('spearman', 3);
    const company = [...swords, ...spearmen, ...archers];

    if (company.length === 0) {
      showBanner(
        w,
        'SEM TROPAS DISPONÍVEIS!',
        'Recrute Espadachins, Arqueiros e Lanceiros antes de tocar a Trombeta!',
        '#ff8a65'
      );
      return false;
    }

    elder.activeCooldown = def.powerCooldown;
    sound.playHorn(true);
    w.screenShake = 0.18;
    spawnBurst(w, m.x, GROUND_Y - 22, 24, def.trimColor, 'spark', 72);

    const attackSide: -1 | 1 = targetPortal.x < getCenterX(w) ? -1 : 1;
    for (const soldier of company) {
      soldier.side = attackSide;
      soldier.assignedTowerId = null;
      soldier.assignedFarmId = null;
      soldier.assaultPortalId = targetPortal.id;
      soldier.state = 'assaulting';
      soldier.orderFlashTimer = 2.6;
      soldier.orderDir = attackSide;
      spawnBurst(w, soldier.x, GROUND_Y - 16, 6, def.trimColor, 'spark', 32);
    }

    showBanner(
      w,
      'TROMBETA DE GUERRA — COMPANHIA AO ATAQUE!',
      `${swords.length} Espadachins · ${archers.length} Arqueiros · ${spearmen.length} Lanceiros marchando contra o Portal!`,
      def.accentColor
    );
    return true;
  }

  return false;
}

/**
 * Computes a contextual construction upgrade tip when the Builder Elder is mounted behind the Monarch.
 */
function computeBuilderElderTip(w: WorldState, m: Monarch): string | null {
  const maxDist = 66;
  let bestDist = maxDist;
  let tip: string | null = null;

  // 1. Kingdom Hall
  const hallDist = Math.abs(m.x - w.hall.x);
  if (hallDist < bestDist) {
    bestDist = hallDist;
    const maxCap = getIslandMaxKingdomLevel(w);
    if (w.hall.underConstruction) {
      tip = `Obra do Reino Nv.${w.hall.targetLevel ?? w.hall.level + 1} acelerada por mim!`;
    } else if (w.hall.level >= MAX_KINGDOM_LEVEL) {
      tip = 'Salão Real no nível máximo (Nv.10)!';
    } else if (w.hall.level >= maxCap) {
      tip =
        w.currentIsland === 1
          ? 'Ilha I chega ao Nv.2 · Erga o Drakkar e zarpe para evoluir mais!'
          : 'Ative os altares de Construção e Forja desta ilha para liberar o próximo nível!';
    } else {
      const nextLv = w.hall.level + 1;
      const cost = getHallUpgradeResourceCost(w.hall.level, w.currentIsland);
      const oreNeeded = nextLv >= 7 ? 2 : nextLv >= 4 ? 1 : 0;
      const metal = PRECIOUS_METALS[getIslandMetalId(w.currentIsland)];
      const oreHave = w.resources.preciousOres?.[metal.id] ?? 0;
      if (oreNeeded > 0 && oreHave < oreNeeded) {
        tip = `Reino Nv.${nextLv}: minere ${oreNeeded - oreHave} ${metal.name} na mina para evoluir!`;
      } else if (cost.iron > 0 && w.resources.iron < cost.iron) {
        tip = `Reino Nv.${nextLv}: funda mais ${cost.iron - w.resources.iron} Ferro na Forja!`;
      } else if (w.resources.wood < cost.wood || w.resources.stone < cost.stone) {
        tip = `Reino Nv.${nextLv}: junte ${cost.wood} Madeiras e ${cost.stone} Pedras para subir de nível!`;
      } else {
        tip = `Reino pronto p/ Nv.${nextLv}! Invista ${cost.coins} moedas · [G] me desmonta p/ gerenciar!`;
      }
    }
  }

  // 2. Walls
  for (const wall of w.walls) {
    const d = Math.abs(m.x - wall.x);
    if (d < bestDist) {
      bestDist = d;
      if (wall.underConstruction) {
        tip = `Muro em obra p/ Nv.${wall.targetLevel}: acelerando os pedreiros!`;
      } else if (wall.destroyed) {
        tip = 'Muro caído! Pague para reconstruir ou me desmonte [G] para reformar automático!';
      } else if (wall.level > 0 && wall.hp < wall.maxHp) {
        tip = 'Muro avariado! Reparando a estrutura automaticamente...';
      } else if (wall.level === 0) {
        tip = 'Terreno de muralha: erga o muro para proteger o reino e estender as cercas!';
      } else if (wall.level < w.hall.level) {
        const nextLv = wall.level + 1;
        const wCost = getWallUpgradeResourceCost(wall.level, w.hall.level, false, wall.previousLevel, w.currentIsland);
        const pal = getTierMaterialPalette(nextLv);
        tip = `Muro Nv.${wall.level} → Nv.${nextLv} (${pal.name}): ${wCost.coins}🪙 ${wCost.wood} Mad ${wCost.stone} Ped${wCost.iron > 0 ? ` ${wCost.iron} Fer` : ''}`;
      } else {
        tip = `Muro Nv.${wall.level} no limite do Reino · Evolua o Salão para reforçar ainda mais!`;
      }
    }
  }

  // 3. Archer Towers
  for (const tw of w.towers) {
    const d = Math.abs(m.x - tw.x);
    if (d < bestDist) {
      bestDist = d;
      if (tw.underConstruction) {
        tip = `Torre em obra p/ Nv.${tw.targetLevel}: acelerando a construção!`;
      } else if (tw.destroyed) {
        tip = 'Torre derrubada! Reconstrua para recolocar seus arqueiros no alto!';
      } else if (tw.level > 0 && tw.hp < tw.maxHp) {
        tip = 'Torre danificada! Aplicando reparos rápidos...';
      } else if (tw.level === 0) {
        tip = 'Construa esta Torre para posicionar arqueiros com alcance elevado!';
      } else if (tw.level < w.hall.level) {
        const nextLv = tw.level + 1;
        const nextCap = getTowerArcherCap(nextLv);
        tip = `Torre Nv.${tw.level} → Nv.${nextLv}: aumenta altura e suporta até ${nextCap} arqueiro(s)!`;
      } else {
        tip = `Torre Nv.${tw.level} no máximo atual · Evolua o Reino para ampliar!`;
      }
    }
  }

  // 4. Farms
  for (const farm of w.farms) {
    const d = Math.abs(m.x - farm.x);
    if (d < bestDist) {
      bestDist = d;
      if (!isFarmsUnlocked(w)) {
        tip = 'Evolua o Reino para Nv.2 para liberar Fazendas e colheitas diárias!';
      } else if (farm.underConstruction) {
        tip = 'Fazenda em ampliação: acelerando a obra!';
      } else if (farm.level === 0) {
        tip = 'Erga a Fazenda para seus fazendeiros gerarem moedas todos os dias!';
      } else if (farm.level < w.hall.level) {
        tip = `Fazenda Nv.${farm.level} → Nv.${farm.level + 1}: comporta mais fazendeiros e rende mais moedas!`;
      } else {
        tip = `Fazenda Nv.${farm.level} no nível máximo do Reino!`;
      }
    }
  }

  // 5. Storage Warehouses
  for (const wh of w.warehouses ?? []) {
    const d = Math.abs(m.x - wh.x);
    if (d < bestDist) {
      bestDist = d;
      const rName = getStorageResourceLabel(wh.kind);
      if (wh.underConstruction) {
        tip = `Armazém de ${rName} em obra: acelerando ampliação!`;
      } else if (wh.level >= MAX_WAREHOUSE_LEVEL) {
        tip = `Armazém de ${rName} no nível máximo (${getResourceStorageCap(w, wh.kind)})!`;
      } else {
        const nextCap = getWarehouseCapacityForLevel(wh.kind, wh.level + 1);
        tip = `Armazém de ${rName} Nv.${wh.level} → Nv.${wh.level + 1}: amplia limite p/ ${nextCap}!`;
      }
    }
  }

  // 6. Forge
  if (w.forge) {
    const d = Math.abs(m.x - w.forge.x);
    if (d < bestDist) {
      bestDist = d;
      if (w.forge.underConstruction) {
        tip = 'Forja em construção: acelerando os pedreiros!';
      } else if (!w.forge.built) {
        tip = 'Construa a Forja para transformar Madeira + Pedra em Ferro!';
      } else {
        tip = `Forja pronta! Pague 1🪙 (3 Mad + 3 Ped) para fundir +${getForgeIronOutput(w)} Ferro!`;
      }
    }
  }

  // 7. Boat & Dock
  const boatDist = Math.abs(m.x - w.boat.x);
  if (boatDist < bestDist) {
    bestDist = boatDist;
    if (w.boat.underConstruction) {
      tip = 'Drakkar em construção: acelerando o casco!';
    } else if (!w.boat.built) {
      tip = 'Construa o Drakkar para levar tropas e até 30 Madeiras + 30 Pedras!';
    } else if (w.dock.required && !w.dock.built) {
      tip = w.dock.underConstruction
        ? 'Porto em construção: acelerando o cais!'
        : 'Construa o Porto ao lado (com Ferro da Forja) para navegar novamente!';
    }
  }

  // 8. Brewery Camp
  for (const camp of w.camps) {
    if (!camp.isBrewerySite) continue;
    const d = Math.abs(m.x - camp.x);
    if (d < bestDist) {
      bestDist = d;
      if (camp.breweryUnderConstruction) {
        tip = 'Cervejaria em obra: acelerando construção!';
      } else if (!camp.isBrewery) {
        tip = 'Transforme em Cervejaria para atrair errantes de ambos os lados!';
      }
    }
  }

  return tip;
}

/**
 * Accelerates nearby active constructions and repairs damaged walls/towers around the Builder Elder.
 * Returns true if he actively boosted or repaired something this frame.
 */
function applyBuilderElderProximityAura(
  w: WorldState,
  elderX: number,
  dt: number,
  isMounted: boolean
): boolean {
  const reach = isMounted ? 76 : 58;
  const buildBoost = dt * (isMounted ? 0.14 : 0.09);
  const repairRate = dt * (isMounted ? 34 : 26);
  let helped = false;

  if (w.hall.underConstruction && Math.abs(w.hall.x - elderX) <= reach) {
    w.hall.buildProgress = Math.min(0.99, (w.hall.buildProgress ?? 0) + buildBoost);
    helped = true;
  }
  for (const wall of w.walls) {
    if (Math.abs(wall.x - elderX) > reach) continue;
    if (wall.underConstruction) {
      wall.buildProgress = Math.min(0.99, wall.buildProgress + buildBoost);
      helped = true;
    } else if (wall.level > 0 && !wall.destroyed && wall.hp < wall.maxHp) {
      wall.hp = Math.min(wall.maxHp, wall.hp + repairRate);
      helped = true;
    }
  }
  for (const tw of w.towers) {
    if (Math.abs(tw.x - elderX) > reach) continue;
    if (tw.underConstruction) {
      tw.buildProgress = Math.min(0.99, tw.buildProgress + buildBoost);
      helped = true;
    } else if (tw.level > 0 && !tw.destroyed && tw.hp < tw.maxHp) {
      tw.hp = Math.min(tw.maxHp, tw.hp + repairRate);
      helped = true;
    }
  }
  for (const farm of w.farms) {
    if (farm.underConstruction && Math.abs(farm.x - elderX) <= reach) {
      farm.buildProgress = Math.min(0.99, farm.buildProgress + buildBoost);
      helped = true;
    }
  }
  for (const wh of w.warehouses ?? []) {
    if (wh.underConstruction && Math.abs(wh.x - elderX) <= reach) {
      wh.buildProgress = Math.min(0.99, wh.buildProgress + buildBoost);
      helped = true;
    }
  }
  if (w.forge && w.forge.underConstruction && !w.forge.built && Math.abs(w.forge.x - elderX) <= reach) {
    w.forge.buildProgress = Math.min(0.99, w.forge.buildProgress + buildBoost);
    helped = true;
  }
  if (w.boat.underConstruction && !w.boat.built && Math.abs(w.boat.x - elderX) <= reach) {
    w.boat.buildProgress = Math.min(0.99, w.boat.buildProgress + buildBoost);
    helped = true;
  }
  if (w.dock.underConstruction && !w.dock.built && Math.abs(w.dock.x - elderX) <= reach) {
    w.dock.buildProgress = Math.min(0.99, w.dock.buildProgress + buildBoost);
    helped = true;
  }
  for (const camp of w.camps) {
    if (camp.breweryUnderConstruction && !camp.isBrewery && Math.abs(camp.x - elderX) <= reach) {
      camp.breweryBuildProgress = Math.min(0.99, (camp.breweryBuildProgress ?? 0) + buildBoost);
      helped = true;
    }
  }

  return helped;
}

/**
 * Draws coins from the Builder Elder's manager pouch first, falling back directly to the Kingdom Bank.
 */
function spendBuilderElderCoins(w: WorldState, elder: Elder, amount: number): boolean {
  if (amount <= 0) return true;
  const pouch = elder.managerCoins ?? 0;
  const bankAvail = w.hall.level >= 2 ? Math.max(0, Math.floor(w.banker.balance)) : 0;
  if (pouch + bankAvail < amount) return false;
  const fromPouch = Math.min(pouch, amount);
  elder.managerCoins = pouch - fromPouch;
  const fromBank = amount - fromPouch;
  if (fromBank > 0) {
    w.banker.balance = Math.max(0, w.banker.balance - fromBank);
  }
  return true;
}

function updateElders(w: WorldState, dt: number): void {
  const elders = w.elders;
  if (!elders || elders.length === 0) {
    w.builderElderTip = null;
    return;
  }

  const safe = getKingdomSafeBounds(w);
  const cx = getCenterX(w);
  let activeBuilderTip: string | null = null;

  for (const elder of elders) {
    elder.activeCooldown = Math.max(0, elder.activeCooldown - dt);
    elder.animTime += dt * (Math.abs(elder.vx) > 4 ? 7 : 2.2);
    elder.abilityTimer -= dt;
    elder.managerActionTimer = Math.max(0, (elder.managerActionTimer ?? 0) - dt);
    if ((elder.managerBubbleTimer ?? 0) > 0) {
      elder.managerBubbleTimer = Math.max(0, (elder.managerBubbleTimer ?? 0) - dt);
      if (elder.managerBubbleTimer <= 0) elder.managerBubbleText = null;
    }

    if (!elder.rescued) {
      elder.state = 'cottage';
      elder.x = elder.cottageX;
      elder.vx = 0;
      continue;
    }

    if (elder.state === 'riding') {
      const m = w.monarchs.find((mon) => mon.id === elder.ridingMonarchId);
      if (!m || m.ridingElderId !== elder.id) {
        elder.state = 'walking';
        elder.ridingMonarchId = null;
        elder.x = Math.max(safe.left, Math.min(safe.right, elder.x));
        continue;
      }

      // Position seated behind Monarch on the horse
      elder.x = m.x - m.facing * 7;
      elder.vx = m.vx;
      elder.facing = m.facing;

      // STRICT RULE: If Monarch rides outside the safety of the walls, ONLY War Elder & Builder Elder stay mounted!
      const outsideWalls = m.x < safe.left - 14 || m.x > safe.right + 14;
      if (outsideWalls && !canElderLeaveWalls(elder.id)) {
        const def = ELDER_DEFS[elder.id];
        elder.state = 'walking';
        elder.ridingMonarchId = null;
        m.ridingElderId = null;
        elder.x = m.x < safe.left ? safe.left + 8 : safe.right - 8;
        elder.targetX = cx + (m.x < cx ? -45 : 45);
        elder.vx = 0;
        sound.playCoinDrop(elder.x);
        spawnBurst(w, elder.x, GROUND_Y - 14, 14, def.accentColor, 'spark', 42);
        showBanner(
          w,
          `${def.name.toUpperCase()} DESCEU NOS MUROS!`,
          'Apenas o Ancião de Guerra e o Ancião das Obras saem dos muros no cavalo!',
          def.accentColor
        );
        continue;
      }

      // Mounted Builder Elder: contextual proximity effect + live upgrade tips near any construction!
      if (elder.id === 'builder_elder') {
        const helped = applyBuilderElderProximityAura(w, m.x, dt, true);
        if (helped && elder.abilityTimer <= 0) {
          elder.abilityTimer = 0.85;
          spawnBurst(w, m.x, GROUND_Y - 22, 4, ELDER_DEFS.builder_elder.accentColor, 'spark', 28);
        }
        if (m === w.monarchs[0]) {
          activeBuilderTip = computeBuilderElderTip(w, m);
        }
      }

      // Subtle riding ambiance for Bard
      if (elder.id === 'bard' && elder.abilityTimer <= 0) {
        elder.abilityTimer = 2.4;
        spawnBurst(w, elder.x, GROUND_Y - 24, 2, ELDER_DEFS.bard.accentColor, 'spark', 18);
      }
      continue;
    }

    // --- DISMOUNTED BUILDER ELDER: AUTONOMOUS GERENTE DE OBRAS! ---
    if (elder.id === 'builder_elder') {
      const minX = Math.min(safe.left, cx - 60);
      const maxX = Math.max(safe.right, cx + 60);
      const helpedNearby = applyBuilderElderProximityAura(w, elder.x, dt, false);
      if (helpedNearby && elder.abilityTimer <= 0) {
        elder.abilityTimer = 1.0;
        spawnBurst(w, elder.x, GROUND_Y - 18, 4, ELDER_DEFS.builder_elder.accentColor, 'spark', 26);
        if (!elder.managerBubbleText) {
          elder.managerBubbleText = 'Acelerando!';
          elder.managerBubbleTimer = 1.6;
        }
      }

      // 1. Collect dropped player coins nearby to fund autonomous works
      const nearbyDroppedCoin =
        (elder.managerCoins ?? 0) < 30
          ? w.coins
              .filter(
                (c) =>
                  c.fromMonarch &&
                  c.pickupDelay <= 0 &&
                  c.x >= minX - 24 &&
                  c.x <= maxX + 24 &&
                  Math.abs(c.x - elder.x) < 110
              )
              .sort((a, b) => Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0] ?? null
          : null;

      // 2. Active construction sites or damaged defenses inside safe bounds
      const activeSites: number[] = [];
      if (w.hall.underConstruction) activeSites.push(w.hall.x);
      for (const wall of w.walls) {
        if (wall.x < minX - 20 || wall.x > maxX + 20) continue;
        if (wall.underConstruction || (wall.level > 0 && !wall.destroyed && wall.hp < wall.maxHp)) {
          activeSites.push(wall.x);
        }
      }
      for (const tw of w.towers) {
        if (tw.x < minX - 20 || tw.x > maxX + 20) continue;
        if (tw.underConstruction || (tw.level > 0 && !tw.destroyed && tw.hp < tw.maxHp)) {
          activeSites.push(tw.x);
        }
      }
      for (const farm of w.farms) {
        if (farm.underConstruction) activeSites.push(farm.x);
      }
      for (const wh of w.warehouses ?? []) {
        if (wh.underConstruction) activeSites.push(wh.x);
      }
      if (w.forge && w.forge.underConstruction && !w.forge.built) activeSites.push(w.forge.x);
      if (!w.isNight && w.boat.underConstruction && !w.boat.built) activeSites.push(w.boat.x);
      if (!w.isNight && w.dock.underConstruction && !w.dock.built) activeSites.push(w.dock.x);
      for (const camp of w.camps) {
        if (!w.isNight && camp.breweryUnderConstruction && !camp.isBrewery) activeSites.push(camp.x);
      }
      const nearestSiteX =
        activeSites.length > 0
          ? activeSites.sort((a, b) => Math.abs(a - elder.x) - Math.abs(b - elder.x))[0]
          : null;

      // 3. Withdraw directly from the Bank when manager pouch is low
      const needsBankWithdraw =
        (elder.managerCoins ?? 0) < 4 && w.hall.level >= 2 && Math.floor(w.banker.balance) >= 2;

      if (elder.x < minX - 18) {
        moveToward(elder, minX + 16, 44, dt);
      } else if (elder.x > maxX + 18) {
        moveToward(elder, maxX - 16, 44, dt);
      } else if (nearbyDroppedCoin) {
        moveToward(elder, nearbyDroppedCoin.x, 42, dt);
      } else if (nearestSiteX !== null) {
        const clampedSite = Math.max(minX, Math.min(maxX, nearestSiteX));
        if (Math.abs(elder.x - clampedSite) > 18) {
          moveToward(elder, clampedSite, 38, dt);
        } else {
          elder.vx = 0;
          elder.facing = nearestSiteX >= elder.x ? 1 : -1;
        }
      } else if (needsBankWithdraw) {
        if (moveToward(elder, w.banker.x, 38, dt)) {
          const take = Math.min(8, Math.floor(w.banker.balance), 30 - (elder.managerCoins ?? 0));
          if (take > 0) {
            w.banker.balance = Math.max(0, w.banker.balance - take);
            elder.managerCoins = (elder.managerCoins ?? 0) + take;
            sound.playCoinPickup(w.banker.x);
            spawnBurst(w, elder.x, GROUND_Y - 16, 8, '#ffe066', 'spark', 36);
            elder.managerBubbleText = `Banco +${take}`;
            elder.managerBubbleTimer = 2.0;
          }
        }
      } else {
        if (Math.abs(elder.x - elder.targetX) < 8 || Math.random() < dt * 0.22) {
          elder.targetX = minX + 14 + Math.random() * Math.max(24, maxX - minX - 28);
        }
        moveToward(elder, elder.targetX, 24, dt);
      }

      // 4. Autonomous Gerente de Obras actions: auto-mark Trees & Rocks + auto-reform/upgrade!
      if ((elder.managerActionTimer ?? 0) <= 0 && w.hall.level >= 1) {
        const hasBuilders = w.villagers.some((v) => v.role === 'builder' && v.state !== 'embarked');
        const availCoins = (elder.managerCoins ?? 0) + (w.hall.level >= 2 ? Math.floor(w.banker.balance) : 0);

        if (hasBuilders && availCoins >= 1) {
          let acted = false;

          // 4a. Auto-rebuild fallen walls & towers (reforms!)
          if (nearestSiteX === null) {
            const fallenWall = w.walls
              .filter((wall) => wall.destroyed && !wall.underConstruction)
              .sort((a, b) => Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0];
            if (fallenWall) {
              const cost = getWallUpgradeResourceCost(
                fallenWall.level,
                w.hall.level,
                true,
                fallenWall.previousLevel,
                w.currentIsland
              );
              if (cost.coins > 0 && hasRequiredMaterials(w, cost) && spendBuilderElderCoins(w, elder, cost.coins)) {
                consumeMaterials(w, cost);
                fallenWall.underConstruction = true;
                fallenWall.buildProgress = 0;
                fallenWall.targetLevel = Math.max(1, fallenWall.previousLevel || 1);
                fallenWall.orderedAt = stampOrderSeq(w);
                elder.targetX = Math.max(minX, Math.min(maxX, fallenWall.x));
                elder.managerBubbleText = 'Reforma Muro!';
                elder.managerBubbleTimer = 2.4;
                sound.playHammer(fallenWall.x);
                spawnBurst(w, fallenWall.x, GROUND_Y - 16, 10, '#84e8ff', 'spark', 40);
                acted = true;
              }
            }
          }

          if (!acted && nearestSiteX === null) {
            const fallenTower = w.towers
              .filter((tw) => tw.destroyed && !tw.underConstruction)
              .sort((a, b) => Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0];
            if (fallenTower) {
              const cost = getTowerUpgradeResourceCost(
                fallenTower.level,
                w.hall.level,
                true,
                fallenTower.previousLevel,
                w.currentIsland
              );
              if (cost.coins > 0 && hasRequiredMaterials(w, cost) && spendBuilderElderCoins(w, elder, cost.coins)) {
                consumeMaterials(w, cost);
                fallenTower.underConstruction = true;
                fallenTower.buildProgress = 0;
                fallenTower.targetLevel = Math.max(1, fallenTower.previousLevel || 1);
                fallenTower.orderedAt = stampOrderSeq(w);
                elder.targetX = Math.max(minX, Math.min(maxX, fallenTower.x));
                elder.managerBubbleText = 'Reforma Torre!';
                elder.managerBubbleTimer = 2.4;
                sound.playHammer(fallenTower.x);
                spawnBurst(w, fallenTower.x, GROUND_Y - 18, 10, '#84e8ff', 'spark', 40);
                acted = true;
              }
            }
          }

          // 4b. Daytime: automatically point out Trees & Rocks for builders to harvest!
          if (!acted && !w.isNight) {
            const mapW = getWorldWidth(w);
            const leftSafeRes = Math.max(
              260,
              ...w.portals.filter((p) => !p.destroyed && p.side === -1).map((p) => p.x + 85)
            );
            const rightSafeRes = Math.min(
              mapW - 260,
              ...w.portals.filter((p) => !p.destroyed && p.side === 1).map((p) => p.x - 85)
            );
            const woodCap = getResourceStorageCap(w, 'wood');
            const stoneCap = getResourceStorageCap(w, 'stone');
            const markedTrees = w.trees.filter((tr) => tr.marked && !tr.chopped).length;
            const markedRocks = w.rocks.filter((r) => r.marked && !r.mined).length;

            const preferStone = w.resources.stone < w.resources.wood && w.resources.stone < stoneCap && markedRocks < 2;
            if (!preferStone && w.resources.wood < woodCap && markedTrees < 3) {
              const candTree = w.trees
                .filter((tr) => !tr.chopped && !tr.marked && tr.x >= leftSafeRes && tr.x <= rightSafeRes)
                .sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
              if (candTree && spendBuilderElderCoins(w, elder, 1)) {
                candTree.marked = true;
                candTree.orderedAt = stampOrderSeq(w);
                elder.facing = candTree.x >= elder.x ? 1 : -1;
                elder.managerBubbleText = 'Produzir Madeira!';
                elder.managerBubbleTimer = 2.2;
                sound.playCoinDrop(candTree.x);
                spawnBurst(w, candTree.x, GROUND_Y - 20, 8, '#84e8ff', 'spark', 36);
                spawnBurst(w, elder.x, GROUND_Y - 18, 5, '#ffe066', 'spark', 24);
                acted = true;
              }
            }
            if (!acted && w.resources.stone < stoneCap && markedRocks < 2) {
              const candRock = w.rocks
                .filter((r) => !r.mined && !r.marked && r.x >= leftSafeRes && r.x <= rightSafeRes)
                .sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
              if (candRock && spendBuilderElderCoins(w, elder, 1)) {
                candRock.marked = true;
                candRock.orderedAt = stampOrderSeq(w);
                elder.facing = candRock.x >= elder.x ? 1 : -1;
                elder.managerBubbleText = 'Minerar Pedra!';
                elder.managerBubbleTimer = 2.2;
                sound.playCoinDrop(candRock.x);
                spawnBurst(w, candRock.x, GROUND_Y - 14, 8, '#84e8ff', 'spark', 36);
                spawnBurst(w, elder.x, GROUND_Y - 18, 5, '#ffe066', 'spark', 24);
                acted = true;
              }
            }
          }

          // 4c. Automatic Improvements: upgrade already-built Walls, Towers or Farms when spare resources & coins exist!
          if (!acted && nearestSiteX === null) {
            const woodReserve = 6;
            const stoneReserve = 6;
            const hasSpareMats = (c: ResourceCost) =>
              w.resources.wood >= c.wood + woodReserve &&
              w.resources.stone >= c.stone + stoneReserve &&
              w.resources.iron >= c.iron;

            const upWall = w.walls
              .filter((wall) => !wall.destroyed && !wall.underConstruction && wall.level >= 1 && wall.level < w.hall.level)
              .sort((a, b) => a.level - b.level || Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0];
            if (upWall) {
              const cost = getWallUpgradeResourceCost(upWall.level, w.hall.level, false, upWall.previousLevel, w.currentIsland);
              if (cost.coins > 0 && hasSpareMats(cost) && spendBuilderElderCoins(w, elder, cost.coins)) {
                consumeMaterials(w, cost);
                upWall.underConstruction = true;
                upWall.buildProgress = 0;
                upWall.targetLevel = upWall.level + 1;
                upWall.orderedAt = stampOrderSeq(w);
                elder.targetX = Math.max(minX, Math.min(maxX, upWall.x));
                elder.managerBubbleText = `Muro Nv.${upWall.targetLevel}!`;
                elder.managerBubbleTimer = 2.4;
                sound.playHammer(upWall.x);
                spawnBurst(w, upWall.x, GROUND_Y - 18, 10, '#84e8ff', 'spark', 42);
                acted = true;
              }
            }

            if (!acted) {
              const upTower = w.towers
                .filter((tw) => !tw.destroyed && !tw.underConstruction && tw.level >= 1 && tw.level < w.hall.level)
                .sort((a, b) => a.level - b.level || Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0];
              if (upTower) {
                const cost = getTowerUpgradeResourceCost(upTower.level, w.hall.level, false, upTower.previousLevel, w.currentIsland);
                if (cost.coins > 0 && hasSpareMats(cost) && spendBuilderElderCoins(w, elder, cost.coins)) {
                  consumeMaterials(w, cost);
                  upTower.underConstruction = true;
                  upTower.buildProgress = 0;
                  upTower.targetLevel = upTower.level + 1;
                  upTower.orderedAt = stampOrderSeq(w);
                  elder.targetX = Math.max(minX, Math.min(maxX, upTower.x));
                  elder.managerBubbleText = `Torre Nv.${upTower.targetLevel}!`;
                  elder.managerBubbleTimer = 2.4;
                  sound.playHammer(upTower.x);
                  spawnBurst(w, upTower.x, GROUND_Y - 20, 10, '#84e8ff', 'spark', 42);
                  acted = true;
                }
              }
            }

            if (!acted && isFarmsUnlocked(w)) {
              const upFarm = w.farms
                .filter((f) => !f.underConstruction && f.level >= 1 && f.level < w.hall.level)
                .sort((a, b) => a.level - b.level || Math.abs(a.x - elder.x) - Math.abs(b.x - elder.x))[0];
              if (upFarm) {
                const cost = getFarmUpgradeResourceCost(upFarm.level, w.hall.level, w.currentIsland);
                if (cost.coins > 0 && hasSpareMats(cost) && spendBuilderElderCoins(w, elder, cost.coins)) {
                  consumeMaterials(w, cost);
                  upFarm.underConstruction = true;
                  upFarm.buildProgress = 0;
                  upFarm.orderedAt = stampOrderSeq(w);
                  elder.targetX = Math.max(minX, Math.min(maxX, upFarm.x));
                  elder.managerBubbleText = `Fazenda Nv.${upFarm.level + 1}!`;
                  elder.managerBubbleTimer = 2.4;
                  sound.playHammer(upFarm.x);
                  spawnBurst(w, upFarm.x, GROUND_Y - 14, 10, '#84e8ff', 'spark', 40);
                  acted = true;
                }
              }
            }
          }

          elder.managerActionTimer = acted ? 5.2 : 3.0;
        } else {
          elder.managerActionTimer = 2.5;
        }
      }
      continue;
    }

    // Other rescued Elders walking safely inside the kingdom walls!
    const minX = Math.min(safe.left, cx - 40);
    const maxX = Math.max(safe.right, cx + 40);
    if (elder.x < minX) {
      moveToward(elder, minX + 18, 42, dt);
    } else if (elder.x > maxX) {
      moveToward(elder, maxX - 18, 42, dt);
    } else {
      if (Math.abs(elder.x - elder.targetX) < 8 || Math.random() < dt * 0.22) {
        elder.targetX = minX + 12 + Math.random() * Math.max(20, maxX - minX - 24);
      }
      moveToward(elder, elder.targetX, 22, dt);
    }

    // Passive kingdom perks while walking safely inside the walls!
    if (elder.abilityTimer <= 0) {
      if (elder.id === 'bard') {
        elder.abilityTimer = 14;
        spawnBurst(w, elder.x, GROUND_Y - 18, 6, ELDER_DEFS.bard.accentColor, 'spark', 28);
        if (!w.isNight && w.hall.level >= 1) {
          spawnCoin(w, elder.x, GROUND_Y - 14, (Math.random() - 0.5) * 26, -58, false, 0.25);
        }
      } else if (elder.id === 'beast_elder') {
        elder.abilityTimer = 15;
        if (!w.isNight && w.wildlife.length < 14) {
          const side: -1 | 1 = Math.random() > 0.5 ? 1 : -1;
          const spawnX = Math.max(320, Math.min(getWorldWidth(w) - 320, cx + side * 280));
          const kind: 'deer' | 'rabbit' = Math.random() < 0.45 ? 'deer' : 'rabbit';
          w.wildlife.push({
            id: uid(w),
            kind,
            x: spawnX,
            y: GROUND_Y,
            vx: -side * 30,
            facing: (-side) as 1 | -1,
            hp: kind === 'deer' ? 16 : 8,
            aiTimer: 7,
            animTime: 0,
            charmed: true,
          });
          spawnBurst(w, elder.x, GROUND_Y - 16, 6, '#98f582', 'leaf', 26);
        }
      } else {
        elder.abilityTimer = 8;
      }
    }
  }

  w.builderElderTip = activeBuilderTip;
}

function updateMonarch(
  w: WorldState,
  m: Monarch,
  input: InputState,
  dt: number,
  isHostPrimary = true
): void {
  m.dropCooldown = Math.max(0, m.dropCooldown - dt);
  m.hurtCooldown = Math.max(0, m.hurtCooldown - dt);
  m.mountPowerCooldown = Math.max(0, m.mountPowerCooldown - dt);
  m.weaponCooldown = Math.max(0, (m.weaponCooldown ?? 0) - dt);
  m.roarTimer = Math.max(0, m.roarTimer - dt);
  m.wolfBiteCooldown = Math.max(0, m.wolfBiteCooldown - dt);

  const mountDef = MOUNT_DEFS[m.mount] ?? MOUNT_DEFS.starter;
  const armorBonuses = computeArmorBonuses(m.armor);
  const lokiSpeedMult = w.activeGod === 'loki' ? 1.25 : 1.0;
  const lokiStaminaMult = w.activeGod === 'loki' ? 0.78 : 1.0;

  const isClash = Boolean(w.kingdomClash?.active);
  // Trigger mount active power via Shift / Mount Buff button (disabled in Disputa de Reinos!)
  if (input.powerJustPressed && !isClash) {
    const idx = w.monarchs.indexOf(m);
    triggerMountPower(w, idx >= 0 ? idx : 0);
  }
  // Trigger equipped divine weapon / magic via Ctrl / F / Q or HUD Attack button (disabled in Disputa de Reinos!)
  if (input.weaponJustPressed && !isClash) {
    const idx = w.monarchs.indexOf(m);
    triggerMonarchWeapon(w, idx >= 0 ? idx : 0);
  }
  // Trigger mounted Elder's active power via G or HUD button
  if (input.elderJustPressed && !isClash) {
    const idx = w.monarchs.indexOf(m);
    triggerElderPower(w, idx >= 0 ? idx : 0);
  }

  // Harpy smooth aerial elevation while flyTimer > 0 (do not interfere with Valhalla sky-drop!)
  if ((m.skyDropY ?? 0) > 0) {
    m.flyY = m.skyDropY ?? 0;
  } else if (m.flyTimer > 0) {
    m.flyTimer = Math.max(0, m.flyTimer - dt);
    m.flyY = Math.min(48, m.flyY + dt * 165);
  } else if (m.flyY > 0) {
    m.flyY = Math.max(0, m.flyY - dt * 135);
  }

  if ((m.sprintBurstTimer ?? 0) > 0) {
    m.sprintBurstTimer = Math.max(0, (m.sprintBurstTimer ?? 0) - dt);
  }

  const commanding = isHostPrimary && w.activeCommand !== 'none';
  const rawDir = commanding ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (rawDir !== 0) m.facing = rawDir as 1 | -1;

  const burstActive = !commanding && !m.exhausted && (m.sprintBurstTimer ?? 0) > 0;
  const dir = rawDir !== 0 ? rawDir : burstActive ? m.facing : 0;

  const wantsSprint = !commanding && !m.exhausted && dir !== 0 && (input.sprint || burstActive);
  if (wantsSprint) {
    m.sprinting = true;
    m.stamina = Math.max(0, m.stamina - dt * mountDef.staminaDrain * lokiStaminaMult);
    if (m.stamina <= 0.02) {
      m.exhausted = true;
      m.sprinting = false;
      m.sprintBurstTimer = 0;
    }
  } else {
    m.sprinting = false;
    if (m.exhausted) m.sprintBurstTimer = 0;
    const regenRate = dir === 0 ? 0.35 : 0.14;
    m.stamina = Math.min(m.maxStamina, m.stamina + dt * regenRate);
    if (m.exhausted && m.stamina >= 0.52) m.exhausted = false;
  }

  const maxSpeed =
    (m.sprinting ? mountDef.sprintSpeed : m.exhausted ? mountDef.trotSpeed * 0.62 : mountDef.trotSpeed) *
    lokiSpeedMult *
    armorBonuses.speedMult;
  const targetVx = dir * maxSpeed;
  const accel = dir !== 0 ? 440 : 380;
  if (m.vx < targetVx) m.vx = Math.min(targetVx, m.vx + accel * dt);
  if (m.vx > targetVx) m.vx = Math.max(targetVx, m.vx - accel * dt);

  m.x += m.vx * dt;
  m.x = Math.max(155, Math.min(getWorldWidth(w) - 165, m.x));

  // Giant Wolf passive sprint bite: injures ground enemies while continuing to run until tired!
  if (m.mount === 'wolf' && m.sprinting && Math.abs(m.vx) > 65 && m.wolfBiteCooldown <= 0) {
    for (let i = w.enemies.length - 1; i >= 0; i--) {
      const e = w.enemies[i];
      if (e.kind === 'hel_crow') continue;
      if (Math.abs(e.x - m.x) < 20) {
        e.hp -= 15;
        e.hitFlash = 0.16;
        e.x += m.facing * 12;
        m.wolfBiteCooldown = 0.28;
        sound.playHit(e.x);
        spawnBurst(w, e.x, GROUND_Y - 12, 8, '#dceeff', 'spark', 40);
        if (e.hp <= 0) handleEnemyKilled(w, e);
        break;
      }
    }
  }

  // Fire Steed passive fire trail while sprinting!
  if (m.mount === 'fire_horse' && m.sprinting && Math.abs(m.vx) > 55 && m.mountPowerCooldown <= 0) {
    w.fireTrails.push({
      x: m.x - m.facing * 13,
      life: 3.5,
      maxLife: 3.5,
    });
    m.mountPowerCooldown = 0.18 * (w.activeGod === 'loki' ? 0.65 : 1);
  }

  const speedAbs = Math.abs(m.vx);
  if (speedAbs > 6) {
    m.animTime += dt * (m.sprinting ? 12.5 : 8);
    if (m.flyY <= 2) sound.playHoof(m.sprinting, m.x);
    if (m.sprinting && Math.random() < dt * 12) {
      spawnParticle(w, {
        x: m.x - m.facing * 10,
        y: GROUND_Y - 1 - m.flyY,
        vx: -m.facing * (10 + Math.random() * 12),
        vy: -7 - Math.random() * 10,
        size: 2,
        color: m.mount === 'fire_horse' ? '#ff9347' : m.mount === 'ice_horse' ? '#a6f6ff' : '#c9dce8',
        alpha: 0.6,
        life: 0.32,
        maxLife: 0.32,
        kind: m.mount === 'fire_horse' ? 'ember' : 'breath',
      });
    }
  } else {
    m.animTime += dt * 2.0;
  }

  if (m.exhausted && Math.random() < dt * 5) {
    spawnParticle(w, {
      x: m.x + m.facing * 12,
      y: GROUND_Y - 16 - m.flyY,
      vx: m.facing * 10,
      vy: -12,
      size: 2,
      color: '#e2f1fa',
      alpha: 0.7,
      life: 0.45,
      maxLife: 0.45,
      kind: 'breath',
    });
  }

  const vw = w.viewWidth || 480;
  const desiredCam = m.x + m.facing * Math.min(32, vw * 0.08) - vw / 2;
  const clampedCam = Math.max(0, Math.min(getWorldWidth(w) - vw, desiredCam));
  m.cameraX += (clampedCam - m.cameraX) * Math.min(1, dt * 5.2);

  // Open wilderness chests (gold + diamonds up to 5 per island — all diamonds belong to the Host's campaign!)
  for (const chest of w.chests) {
    if (!chest.opened && Math.abs(m.x - chest.x) < 22) {
      chest.opened = true;
      sound.playBuildComplete(chest.x);
      spawnBurst(w, chest.x, GROUND_Y - 10, 12, '#f7d265', 'spark', 50);
      for (let i = 0; i < chest.coins; i++) {
        spawnCoin(w, chest.x, GROUND_Y - 10, (Math.random() - 0.5) * 90, -70 - Math.random() * 45, false, 0.35);
      }
      if (chest.diamonds > 0) {
        const isl = w.islands.find((item) => item.id === w.currentIsland);
        const def = getIslandDef(w.currentIsland);
        const already = isl ? isl.diamondsCollected : 0;
        const grant = Math.max(0, Math.min(chest.diamonds, def.maxDiamonds - already));
        if (grant > 0) {
          const hostM = w.monarchs[0] ?? m;
          hostM.diamonds += grant;
          w.resources.diamonds = hostM.diamonds;
          if (isl) isl.diamondsCollected += grant;
          spawnBurst(w, chest.x, GROUND_Y - 16, 12, '#7ef5ff', 'spark', 55);
          showBanner(w, 'BAÚ REAL ENCONTRADO!', `+${chest.coins} ouro e +${grant} diamantes!`, '#7ef5ff');
        }
      } else {
        showBanner(w, 'BAÚ DO NORTE ENCONTRADO', `+${chest.coins} moedas de ouro!`);
      }
    }
  }

  // Collect hall treasury coins (deposited by coin-sweeping workers + daily tribute!)
  if (w.hall.storedTaxCoins > 0 && Math.abs(m.x - w.hall.x) < 28 && m.coins < m.maxCoins) {
    const take = Math.min(w.hall.storedTaxCoins, m.maxCoins - m.coins);
    w.hall.storedTaxCoins -= take;
    m.coins += take;
    if (isHostPrimary) w.resources.gold = m.coins;
    sound.playCoinPickup(w.hall.x);
    spawnBurst(w, w.hall.x, GROUND_Y - 22, 6, '#f7d265', 'spark', 32);
  }

  // Note: Stored farm coins remain at each farm until full so the Banker collects them every morning!

  // Crown physics
  if (!m.hasCrown && m.crownStolenByEnemyId === null) {
    if (!m.crownGrounded) {
      m.crownVy += 260 * dt;
      m.crownX += m.crownVx * dt;
      m.crownY += m.crownVy * dt;
      if (m.crownY >= GROUND_Y - 3) {
        m.crownY = GROUND_Y - 3;
        m.crownVy *= -0.35;
        m.crownVx *= 0.65;
        if (Math.abs(m.crownVy) < 18) {
          m.crownVy = 0;
          m.crownVx = 0;
          m.crownGrounded = true;
        }
      }
    }
    if (m.hurtCooldown <= 0 && Math.abs(m.x - m.crownX) < 16) {
      m.hasCrown = true;
      m.crownGrounded = false;
      sound.playCoinPickup(m.x);
      spawnBurst(w, m.x, GROUND_Y - 22, 10, '#ffde6b', 'spark', 40);
      showBanner(w, 'COROA RECUPERADA!', 'Mantenha moedas na bolsa para se proteger');
    }
  } else if (m.hasCrown) {
    m.crownX = m.x;
    m.crownY = GROUND_Y - 24 - m.flyY;
  }

  if (isHostPrimary) {
    w.activePrompt = computeActivePrompt(w, m);
    if (input.dropJustPressed || (input.drop && m.dropCooldown <= 0)) {
      handleCoinDrop(w, m, w.activePrompt);
    }
  } else if (input.dropJustPressed || (input.drop && m.dropCooldown <= 0)) {
    const guestPrompt = computeActivePrompt(w, m);
    handleCoinDrop(w, m, guestPrompt);
  }
}

function updateFlyingCoins(w: WorldState, dt: number): void {
  const m0 = w.monarchs[0];
  for (let i = w.flyingCoins.length - 1; i >= 0; i--) {
    const fc = w.flyingCoins[i];
    if (fc.targetType === 'banker_withdraw' && m0) {
      fc.targetX = m0.x;
      fc.targetY = GROUND_Y - 16 - m0.flyY;
    } else if (fc.targetType === 'villager_tribute') {
      const targetM = w.monarchs[fc.targetId] ?? m0;
      if (targetM) {
        fc.targetX = targetM.x;
        fc.targetY = GROUND_Y - 18 - targetM.flyY;
      }
      if (fc.progress > 0 && fc.progress < 1 && Math.random() < dt * 26) {
        const p = fc.progress;
        const ease = 1 - Math.pow(1 - p, 2);
        const wx = fc.startX + (fc.targetX - fc.startX) * ease;
        const arcH = 26 + Math.min(18, Math.abs(fc.targetX - fc.startX) * 0.22);
        const wy = fc.startY + (fc.targetY - fc.startY) * ease - Math.sin(p * Math.PI) * arcH;
        spawnParticle(w, {
          x: wx,
          y: wy,
          vx: (Math.random() - 0.5) * 14,
          vy: -6 - Math.random() * 12,
          size: 1.5,
          color: '#ffe58a',
          alpha: 0.9,
          life: 0.28,
          maxLife: 0.28,
          kind: 'spark',
        });
      }
    }
    fc.progress += dt / fc.duration;
    if (fc.progress >= 1) {
      w.flyingCoins.splice(i, 1);
      applyFlyingCoinArrival(w, fc);
    }
  }
}

function updateForgeAndRegrowth(w: WorldState, dt: number): void {
  // 1. Forge smelting queue (Stone + Wood -> Iron)
  if (w.forge && w.forge.built && w.forge.smeltQueue > 0) {
    w.forge.smelting = true;
    const forgeBuffSpeed = isForgeBuffActive(w) ? 1.35 : 1.0;
    w.forge.smeltProgress += (dt / 3.2) * forgeBuffSpeed;
    if (Math.random() < dt * 8) {
      spawnParticle(w, {
        x: w.forge.x + (Math.random() - 0.5) * 10,
        y: GROUND_Y - 18,
        vx: (Math.random() - 0.5) * 14,
        vy: -18 - Math.random() * 18,
        size: Math.random() > 0.5 ? 2 : 1,
        color: Math.random() > 0.4 ? '#ff8f3b' : '#ffe066',
        alpha: 0.9,
        life: 0.5,
        maxLife: 0.5,
        kind: 'ember',
      });
    }
    if (w.forge.smeltProgress >= 1) {
      w.forge.smeltProgress = 0;
      w.forge.smeltQueue = Math.max(0, w.forge.smeltQueue - 1);
      w.forge.smelting = w.forge.smeltQueue > 0;
      const produced = getForgeIronOutput(w);
      spawnDroppedResourceBundles(w, 'iron', produced, w.forge.x, GROUND_Y - 14);
      sound.playBuildComplete(w.forge.x);
      spawnBurst(w, w.forge.x, GROUND_Y - 18, 12, '#b8d0e6', 'spark', 45);
      showBanner(w, 'FERRO FORJADO!', `+${produced} Ferro dropado! Súditos levando ao Armazém!`, '#b8d0e6');
    }
  }

  // 2. Rock & Tree spawning are now driven by idle Swordsmen (excavating rocks) and idle Builders (planting trees)!
  w.rockRegrowQueue = 0;
  w.treeRegrowQueue = 0;
}

function getBloodMoonsPassed(day: number): number {
  return Math.floor(Math.max(0, day - 1) / 15);
}

/**
 * Early-game gentle progression helper:
 * - Moons 1..5: weak & slow basic hordes growing gently moon by moon
 * - After Moon 5 (Day 6+): steady gradual climb
 * - After 1st Blood Moon (Day 16+): noticeable difficulty step-up, growing after every Blood Moon
 */
function getHordeStrengthMult(w: WorldState): { hp: number; dmg: number; speed: number } {
  const d = Math.max(1, w.day);
  const bloodPassed = getBloodMoonsPassed(d);
  const islandScale = Math.max(0, w.currentIsland - 1) * 0.2;
  const bloodNightHp = w.isBloodMoon ? 0.3 : 0;
  const bloodNightDmg = w.isBloodMoon ? 0.25 : 0;
  const bloodNightSpd = w.isBloodMoon ? 0.08 : 0;

  let baseHp = 1.0;
  let baseDmg = 1.0;
  let baseSpd = 1.0;

  if (d <= 2) {
    baseHp = 0.6;
    baseDmg = 0.55;
    baseSpd = 0.62;
  } else if (d === 3) {
    baseHp = 0.68;
    baseDmg = 0.63;
    baseSpd = 0.68;
  } else if (d === 4) {
    baseHp = 0.76;
    baseDmg = 0.71;
    baseSpd = 0.74;
  } else if (d === 5) {
    baseHp = 0.84;
    baseDmg = 0.8;
    baseSpd = 0.8;
  } else if (d <= 15) {
    // Gentle moon-by-moon climb between Moon 6 and 1st Blood Moon
    const step = d - 5; // 1..10
    baseHp = 0.86 + step * 0.032;
    baseDmg = 0.83 + step * 0.024;
    baseSpd = 0.82 + step * 0.018;
  } else {
    // Noticeable difficulty jump after the 1st Blood Moon, scaling with each Blood Moon!
    const postBlood = 0.34 + (bloodPassed - 1) * 0.2;
    const intraSeason = ((d - 1) % 15) * 0.015;
    baseHp = 1.18 + postBlood + intraSeason;
    baseDmg = 1.06 + postBlood * 0.85 + intraSeason * 0.6;
    baseSpd = Math.min(1.36, 1.08 + (bloodPassed - 1) * 0.06);
  }

  const diffCfg = getDifficultyConfig(w.difficulty);
  return {
    hp: (baseHp + islandScale + bloodNightHp) * diffCfg.enemyHpMult,
    dmg: (baseDmg + islandScale + bloodNightDmg) * diffCfg.enemyDmgMult,
    speed: Math.min(1.5, (baseSpd + Math.max(0, w.currentIsland - 1) * 0.03 + bloodNightSpd) * diffCfg.enemySpeedMult),
  };
}

function pickProgressiveEnemyKind(w: WorldState, indexInQueue: number): EnemyKind {
  const day = w.day;
  const bloodPassed = getBloodMoonsPassed(day);

  // Moons 1..5: strictly basic, weaker Draugr only — NO stronger enemies until AFTER the 5th moon!
  if (day <= 5 && !w.isBloodMoon) {
    return 'draugr';
  }

  // Heavy Frost Troll: only on Blood Moons or after the 1st Blood Moon (in small numbers)
  if (
    (w.isBloodMoon && indexInQueue === 0) ||
    (bloodPassed >= 1 && indexInQueue === 0 && Math.random() < Math.min(0.45, 0.22 + (bloodPassed - 1) * 0.08))
  ) {
    return 'frost_troll';
  }

  // Moons 6..9 (right after the 5th moon): first stronger enemy (Draugr Brute) appears ONLY in small quantity!
  if (day <= 9 && !w.isBloodMoon) {
    if (indexInQueue === 0 && Math.random() < (day <= 7 ? 0.4 : 0.55)) {
      return 'draugr_brute';
    }
    if (day >= 8 && indexInQueue === 1 && Math.random() < 0.22) {
      return 'wolf_wraith';
    }
    return 'draugr';
  }

  // Moons 10..15 (pre-1st Blood Moon): gradual introduction of Wolf Wraith & Hel Crow in modest numbers
  if (bloodPassed === 0 && !w.isBloodMoon) {
    if (indexInQueue === 0 && Math.random() < 0.55) {
      return 'draugr_brute';
    }
    const r = Math.random();
    if (r < 0.12) return 'hel_crow';
    if (r < 0.24) return 'draugr_brute';
    if (r < 0.38) return 'wolf_wraith';
    return 'draugr';
  }

  // Post-1st Blood Moon (Day 16+) & Blood Moon nights: harder, varied Nordic hordes!
  const eliteBonus = Math.min(0.18, bloodPassed * 0.045);
  if (Math.random() < 0.14 + eliteBonus * 0.7) {
    return 'hel_crow'; // Flying aerial enemy!
  }
  if (Math.random() < 0.2 + eliteBonus) {
    return 'draugr_brute';
  }
  if (Math.random() < 0.22 + eliteBonus * 0.8) {
    return 'wolf_wraith';
  }
  return 'draugr';
}

function spawnProgressiveEnemy(w: WorldState, portalX: number, side: -1 | 1, kind: EnemyKind): void {
  const mult = getHordeStrengthMult(w);
  const baseHpMap: Record<EnemyKind, number> = {
    draugr: 16,
    wolf_wraith: 14,
    draugr_brute: 44,
    hel_crow: 16,
    frost_troll: 118,
  };
  const hp = Math.max(8, Math.round(baseHpMap[kind] * mult.hp));

  const enemy: Enemy = {
    id: uid(w),
    kind,
    x: portalX + (side === -1 ? 10 : -10),
    y: kind === 'hel_crow' ? GROUND_Y - 38 : GROUND_Y,
    vx: 0,
    facing: side === -1 ? 1 : -1,
    hp,
    maxHp: hp,
    side,
    retreating: false,
    stolenLoot: 'none',
    attackCooldown: 0,
    animTime: Math.random() * 5,
    hitFlash: 0,
    frozenTimer: 0,
    stunTimer: 0,
  };
  w.enemies.push(enemy);
  spawnBurst(w, portalX, enemy.y - 16, 8, kind === 'frost_troll' ? '#9ef5ff' : '#7cf7ff', 'shadow', 35);
}

function canFirstNightBegin(w: WorldState): boolean {
  if (w.day > 1 || w.currentIsland > 1) return true;
  const fireLit = w.hall.level >= 1;
  const palisadeBuilt = w.walls.some((wall) => wall.level >= 1);
  const archerHired = w.villagers.some((v) => v.role === 'archer');
  const tutorialDone = !w.tutorial || !w.tutorial.active || w.tutorial.step === 'farewell';
  const orderingLearned = Boolean(w.hasOrderedVillager) || !w.tutorial?.active;
  return fireLit && palisadeBuilt && archerHired && tutorialDone && orderingLearned;
}

function updateDayNightAndWaves(w: WorldState, dt: number): void {
  const prevTime = w.timeOfDay;
  // Configurable Day/Night duration: 1..6 minutes each -> full cycle = dayHalfMinutes * 120 seconds!
  const cycleDuration = Math.max(1, Math.min(6, w.dayHalfMinutes || 3)) * 120;
  w.timeOfDay += dt / cycleDuration;

  // First night only arrives after campfire lit, palisade built, archer hired, and ghost ordering lesson completed!
  if (w.day === 1 && w.currentIsland === 1 && !canFirstNightBegin(w) && w.timeOfDay > 0.41) {
    w.timeOfDay = 0.41;
  }

  if (w.timeOfDay >= 1) {
    w.timeOfDay -= 1;
    w.day += 1;
    w.stats.daysSurvived = w.day;
    w.waveTriggeredTonight = false;
    w.nightWaveStage = 0;
    if ((w.peacefulNightsRemaining ?? 0) > 0) {
      w.peacefulNightsRemaining = Math.max(0, (w.peacefulNightsRemaining ?? 0) - 1);
    }

    // Tyr's Shield lasts 1 full night — dissolve gently at dawn without ever destroying an intact wall!
    for (const wall of w.walls) {
      if (wall.spectralNightShield) {
        wall.spectralNightShield = false;
        wall.hp = 0;
        wall.maxHp = 0;
        wall.level = 0;
        wall.destroyed = wall.previousLevel > 0;
        spawnBurst(w, wall.x, GROUND_Y - 18, 12, '#7ef5ff', 'spark', 44);
      } else if ((wall.extraShieldHp ?? 0) > 0) {
        wall.extraShieldHp = 0;
        wall.extraShieldMaxHp = 0;
        spawnBurst(w, wall.x, GROUND_Y - 18, 10, '#7ef5ff', 'spark', 36);
      }
    }
    // Recharge daily Crown Shield for Monarchs wearing forged Frost Helmet / Royal Uru Aegis
    for (const mon of w.monarchs) {
      if (computeArmorBonuses(mon.armor).hasCrownShield) {
        mon.crownShieldReady = true;
      }
    }

    // Blood Moons occur strictly every 15 days and mark climate/season transitions (never during the 2 peaceful landing nights!)
    w.isBloodMoon = (w.peacefulNightsRemaining ?? 0) <= 0 && w.day % 15 === 0;
    const prevSeason = w.season;
    const nextSeason = getSeasonForDay(w.day);
    w.season = nextSeason;
    const seasonChanged = nextSeason !== prevSeason;
    const seasonMod = getSeasonModifiers(w.season);
    const coinDiffMult = getIslandCoinDifficultyMult(w.currentIsland);

    // Update seasonal Berry Bushes (bloom in Winter & Spring; dormant in Summer & Autumn)
    for (const bush of w.berryBushes ?? []) {
      if (seasonMod.hasBerries) {
        if (w.season === 'spring') {
          bush.berries = 4;
        } else {
          // Winter: initial bloom of 3, gentle daily replenishment up to 3
          bush.berries = seasonChanged ? 3 : Math.min(3, bush.berries + 1);
        }
      } else {
        bush.berries = 0;
        bush.marked = false;
        bush.forageProgress = 0;
      }
    }

    w.threatLevel = computeThreatLevel(w);
    sound.playHorn(false);

    // 1. BANKER DAILY INTEREST (2% to 10% per day starting at Kingdom Lv.2!)
    let bankInterest = 0;
    if (w.hall.level >= 2 && w.banker.balance > 0) {
      const ratePct = getBankerDailyRatePct(w.hall.level);
      w.banker.interestFraction += w.banker.balance * (ratePct / 100);
      bankInterest = Math.floor(w.banker.interestFraction);
      w.banker.interestFraction -= bankInterest;
      w.banker.balance += bankInterest;
      w.banker.lastDayYield = bankInterest;
    } else {
      w.banker.lastDayYield = 0;
    }

    // 2. Passive Hall tribute (zero in harsh Winter; tighter on Island 2+)
    if (w.hall.level >= 2 && seasonMod.farm > 0) {
      const rawTribute = Math.min(18, 1 + w.hall.level * 1.5);
      const tribute = Math.max(1, Math.round(rawTribute * coinDiffMult * Math.min(1.2, seasonMod.farm)));
      w.hall.storedTaxCoins = Math.min(80, w.hall.storedTaxCoins + tribute);
    }

    // 3. DAILY FARM GENERATION:
    // - ZERO in Winter!
    // - Scaled by season (low in Autumn, high in Spring), Island 2+ difficulty, and Freya (+50%)
    // - Stored inside farm.storedCoins up to storageCap so full farms are collected by the Banker each morning!
    const freyaMult = w.activeGod === 'freya' ? 1.5 : 1.0;
    if (seasonMod.farm > 0) {
      for (const farm of w.farms) {
        if (farm.level <= 0) continue;
        const maxFarmers = getFarmMaxFarmers(farm.level);
        const farmersHere = Math.min(maxFarmers, countFarmersAssignedToFarm(w, farm.id));
        if (farmersHere <= 0) continue;
        const rawYield = farmersHere * (1 + farm.level * 0.78) * freyaMult * seasonMod.farm * coinDiffMult;
        const yieldCoins = Math.max(1, Math.round(rawYield));
        const storageCap = getFarmStorageCap(farm.level);
        farm.storedCoins = Math.min(storageCap, farm.storedCoins + yieldCoins);
        farm.storedFood = Math.min(storageCap, farm.storedFood + Math.max(1, Math.round(farmersHere * farm.level * seasonMod.farm)));
      }
    }

    // 4. Kick off Banker morning farm collection round (LEFT full farms -> Bank -> RIGHT full farms -> Bank)
    if (w.hall.level >= 2) {
      w.banker.walkX = w.banker.walkX ?? w.banker.x;
      w.banker.phase = 'left_sweep';
      w.banker.targetFarmId = null;
    }

    // 5. Resource renewal is driven by idle workers (Builders plant trees, Swordsmen excavate rocks, Trees spawn wildlife)
    w.rockRegrowQueue = 0;
    w.treeRegrowQueue = 0;

    for (const enemy of w.enemies) enemy.retreating = true;

    // 6. Declining natural vagrant spawns (progressively fewer & spaced further apart by day & island difficulty!)
    const spawnIntervalDays = Math.max(1, Math.floor(1 + (w.currentIsland - 1) * 0.9 + Math.floor(w.day / 7)));
    const campWandererCap = w.currentIsland === 1 && w.day <= 6 ? 2 : 1;
    for (const camp of w.camps) {
      if (!camp.active || camp.isBrewery) continue;
      camp.daysSinceSpawn = (camp.daysSinceSpawn ?? 0) + 1;
      if (camp.daysSinceSpawn < spawnIntervalDays) continue;
      const nearbyWanderers = w.villagers.filter(
        (v) => v.role === 'wanderer' && v.homeCampId === camp.id
      ).length;
      if (nearbyWanderers < campWandererCap) {
        camp.daysSinceSpawn = 0;
        w.villagers.push({
          id: uid(w),
          x: camp.x + (Math.random() - 0.5) * 28,
          y: GROUND_Y,
          vx: 0,
          facing: Math.random() > 0.5 ? 1 : -1,
          role: 'wanderer',
          state: 'wandering',
          hp: 20,
          maxHp: 20,
          targetX: camp.x,
          targetId: null,
          homeCampId: camp.id,
          assignedFarmId: null,
          assignedTowerId: null,
          side: camp.x < getCenterX(w) ? -1 : 1,
          actionTimer: 2,
          animTime: 0,
          carriedCoins: 0,
          orderFlashTimer: 0,
          orderDir: 0,
        });
      }
    }

    if (seasonChanged) {
      w.seasonTransition = {
        fromSeason: prevSeason ?? 'spring',
        toSeason: nextSeason,
        timer: 0,
        duration: 3.6,
      };
      w.banner = null;
      w.selectedVillagerId = null;
      w.touchCommandMode = 'none';
      w.activeCommand = 'none';
    }
    syncCurrentIslandProgress(w);
    saveCampaign(w);
  }

  w.isNight = w.timeOfDay >= 0.5 && w.timeOfDay < 0.98;
  w.threatLevel = computeThreatLevel(w);
  sound.setNightMood(w.isNight);

  // Campaign & Co-op rule: the first 2 nights after landing on ANY new island are completely peaceful (zero attacks!)
  const isPeacefulNight =
    !w.kingdomClash?.active &&
    ((w.peacefulNightsRemaining ?? 0) > 0 ||
      (w.peacefulNightsRemaining === undefined && w.currentIsland === 1 && w.day <= 2));

  if (prevTime < 0.47 && w.timeOfDay >= 0.47) {
    sound.playHorn(!isPeacefulNight);
  }
  if (prevTime < 0.5 && w.timeOfDay >= 0.5) {
    sound.advanceToNextTrack();
  }

  // Progressive Night Sub-Waves:
  // - Moons 1..3: small single sub-wave of slow, weak Draugr (1-3 per portal)
  // - Moons 4..5: gentle increase (2 light sub-waves, still basic Draugr only)
  // - Moon 6+: gradual growth + small numbers of stronger enemies
  // - After 1st Blood Moon (Day 16+): noticeable jump in horde count, speed, and strength!
  const queueSubWave = (multiplier: number) => {
    if (isPeacefulNight) return;
    const d = Math.max(1, w.day);
    const bloodPassed = getBloodMoonsPassed(d);
    const islandBonus = Math.max(0, w.currentIsland - 1) * 0.18;
    const bloodNightMult = w.isBloodMoon ? 1.45 : 1.0;
    const postBloodMult = bloodPassed >= 1 ? 1.32 + (bloodPassed - 1) * 0.18 : 1.0;

    let rawCount: number;
    if (d <= 2) {
      rawCount = 1.4; // 1st attack moon: 1-2 slow weak enemies per portal
    } else if (d === 3) {
      rawCount = 2.1; // 2nd attack moon: 2-3 enemies per portal
    } else if (d === 4) {
      rawCount = 2.0; // 3rd attack moon (2 light sub-waves -> ~3-4 per portal total)
    } else if (d === 5) {
      rawCount = 2.5; // 4th/5th moon (2 light sub-waves -> ~4-5 per portal total)
    } else if (d <= 15) {
      rawCount = 2.5 + (d - 5) * 0.34;
    } else {
      rawCount = (4.8 + ((d - 1) % 15) * 0.22) * postBloodMult;
    }

    const diffCfg = getDifficultyConfig(w.difficulty);
    const baseCount = Math.min(
      24,
      Math.max(1, Math.round(rawCount * (1 + islandBonus) * multiplier * bloodNightMult * diffCfg.enemyCountMult))
    );
    const activePortals = w.portals.filter((p) => !p.destroyed);
    for (const portal of activePortals) {
      const jitter = d <= 3 ? 0.9 + Math.random() * 0.25 : 0.82 + Math.random() * 0.36;
      portal.spawnQueue += Math.max(1, Math.round(baseCount * jitter));
      portal.spawnCooldown =
        Math.max(0.6, (d <= 5 ? 1.85 : 1.25) - w.currentIsland * 0.05) + Math.random() * 1.1;
    }
  };

  const bloodPassedNow = getBloodMoonsPassed(w.day);
  if (!isPeacefulNight && w.isNight && w.nightWaveStage === 0 && w.timeOfDay >= 0.51) {
    w.waveTriggeredTonight = true;
    queueSubWave(1.0);
    w.nightWaveStage = 1;
  } else if (
    !isPeacefulNight &&
    w.isNight &&
    w.nightWaveStage === 1 &&
    w.timeOfDay >= 0.68 &&
    (w.day >= 4 || w.isBloodMoon)
  ) {
    queueSubWave(w.day <= 5 ? 0.72 : 0.9);
    w.nightWaveStage = 2;
  } else if (
    !isPeacefulNight &&
    w.isNight &&
    w.nightWaveStage === 2 &&
    w.timeOfDay >= 0.8 &&
    (w.day >= 9 || bloodPassedNow >= 1 || w.isBloodMoon)
  ) {
    queueSubWave(bloodPassedNow >= 1 || w.isBloodMoon ? 1.0 : 0.75);
    w.nightWaveStage = 3;
  } else if (
    !isPeacefulNight &&
    w.isNight &&
    w.nightWaveStage === 3 &&
    w.timeOfDay >= 0.89 &&
    (bloodPassedNow >= 1 || w.isBloodMoon)
  ) {
    queueSubWave(0.9);
    w.nightWaveStage = 4;
  }

  for (const portal of w.portals) {
    portal.pulseTime += dt;
    portal.hitFlash = Math.max(0, portal.hitFlash - dt);
    if (portal.destroyed) continue;

    if (isPeacefulNight) {
      portal.spawnQueue = 0;
      continue;
    }

    if (portal.spawnQueue > 0 && w.isNight) {
      portal.spawnCooldown -= dt;
      if (portal.spawnCooldown <= 0) {
        portal.spawnQueue -= 1;
        const baseInterval = w.day <= 5 ? 1.95 - w.day * 0.1 : Math.max(0.55, 1.3 - w.threatLevel * 0.04);
        portal.spawnCooldown = baseInterval + Math.random() * 0.85;
        const kind = pickProgressiveEnemyKind(w, portal.spawnQueue);
        spawnProgressiveEnemy(w, portal.x, portal.side, kind);
      }
    }
  }
}

/**
 * Banker Morning Farm Collection Rounds:
 * Every morning, visits ALL full LEFT-side farms -> returns & deposits in Bank
 * -> visits ALL full RIGHT-side farms -> returns & deposits in Bank.
 * Only visits farms when they have reached their coin storage cap!
 */
function updateBanker(w: WorldState, dt: number): void {
  const b = w.banker;
  if (b.walkX === undefined) b.walkX = b.x;
  if (b.facing === undefined) b.facing = 1;
  if (b.animTime === undefined) b.animTime = 0;
  if (b.carriedCoins === undefined) b.carriedCoins = 0;
  if (!b.phase) b.phase = 'idle';

  if (w.hall.level < 2) {
    b.walkX = b.x;
    b.phase = 'idle';
    return;
  }

  const walkBankerToward = (targetX: number, speed: number): boolean => {
    const paced = speed * 0.74;
    const dx = targetX - (b.walkX ?? b.x);
    if (Math.abs(dx) <= Math.max(2, paced * dt)) {
      b.walkX = targetX;
      return true;
    }
    b.facing = dx > 0 ? 1 : -1;
    b.walkX = (b.walkX ?? b.x) + b.facing * paced * dt;
    b.animTime = (b.animTime ?? 0) + dt * 7.0;
    return false;
  };

  const depositAtVault = () => {
    if ((b.carriedCoins ?? 0) > 0) {
      b.balance += b.carriedCoins ?? 0;
      b.carriedCoins = 0;
      sound.playCoinPickup(b.x);
      spawnBurst(w, b.x, GROUND_Y - 16, 10, '#f7d265', 'spark', 36);
    }
  };

  // Return to vault safely before nightfall
  const isEveningOrNight = w.timeOfDay >= 0.45 && w.timeOfDay < 0.98;
  if (isEveningOrNight && b.phase !== 'idle') {
    if (walkBankerToward(b.x, 58)) {
      depositAtVault();
      b.phase = 'idle';
      b.targetFarmId = null;
    }
    return;
  }

  if (b.phase === 'idle') {
    if (Math.abs((b.walkX ?? b.x) - b.x) > 2) {
      walkBankerToward(b.x, 48);
    } else {
      b.walkX = b.x;
      b.animTime = (b.animTime ?? 0) + dt * 2;
    }
    return;
  }

  const isFarmFull = (f: WorldState['farms'][number]) =>
    f.level >= 1 && f.storedCoins >= getFarmStorageCap(f.level);

  if (b.phase === 'left_sweep') {
    const fullLeft = w.farms
      .filter((f) => f.side === -1 && isFarmFull(f))
      .sort((a, c) => Math.abs(a.x - (b.walkX ?? b.x)) - Math.abs(c.x - (b.walkX ?? b.x)))[0];
    if (fullLeft) {
      b.targetFarmId = fullLeft.id;
      if (walkBankerToward(fullLeft.x, 48)) {
        b.carriedCoins = (b.carriedCoins ?? 0) + fullLeft.storedCoins;
        fullLeft.storedCoins = 0;
        sound.playCoinPickup(fullLeft.x);
        spawnBurst(w, fullLeft.x, GROUND_Y - 14, 8, '#f7d265', 'spark', 32);
      }
    } else {
      b.targetFarmId = null;
      b.phase = (b.carriedCoins ?? 0) > 0 || Math.abs((b.walkX ?? b.x) - b.x) > 4 ? 'return_from_left' : 'right_sweep';
    }
    return;
  }

  if (b.phase === 'return_from_left') {
    if (walkBankerToward(b.x, 52)) {
      depositAtVault();
      b.phase = 'right_sweep';
    }
    return;
  }

  if (b.phase === 'right_sweep') {
    const fullRight = w.farms
      .filter((f) => f.side === 1 && isFarmFull(f))
      .sort((a, c) => Math.abs(a.x - (b.walkX ?? b.x)) - Math.abs(c.x - (b.walkX ?? b.x)))[0];
    if (fullRight) {
      b.targetFarmId = fullRight.id;
      if (walkBankerToward(fullRight.x, 48)) {
        b.carriedCoins = (b.carriedCoins ?? 0) + fullRight.storedCoins;
        fullRight.storedCoins = 0;
        sound.playCoinPickup(fullRight.x);
        spawnBurst(w, fullRight.x, GROUND_Y - 14, 8, '#f7d265', 'spark', 32);
      }
    } else {
      b.targetFarmId = null;
      b.phase = (b.carriedCoins ?? 0) > 0 || Math.abs((b.walkX ?? b.x) - b.x) > 4 ? 'return_from_right' : 'idle';
    }
    return;
  }

  if (b.phase === 'return_from_right') {
    if (walkBankerToward(b.x, 52)) {
      depositAtVault();
      b.phase = 'idle';
    }
  }
}

/**
 * Handles:
 * 1. Built Drakkar sliding/dropping into the fjord water and floating.
 * 2. Embarked archers & warriors attacking enemies passing near the boat.
 * 3. Built Breweries stocked with beer automatically attracting wanderers from BOTH sides of the map.
 */
function updateBoatAndBreweries(w: WorldState, dt: number): void {
  // 1. Boat launch animation into water
  if (w.boat.built) {
    const prevDrop = w.boat.waterDropProgress ?? 0;
    if (prevDrop < 1) {
      const nextDrop = Math.min(1, prevDrop + dt * 0.85);
      w.boat.waterDropProgress = nextDrop;
      if (prevDrop < 0.72 && nextDrop >= 0.72) {
        sound.playCoinPickup(w.boat.x);
        spawnBurst(w, w.boat.x, GROUND_Y + 6, 18, '#a6e4ff', 'breath', 52);
      }
    }

    // 2. Embarked crew defense (archers shoot passing enemies, warriors strike nearby ground enemies!)
    w.boat.attackCooldown = Math.max(0, (w.boat.attackCooldown ?? 0) - dt);
    if ((w.boat.bellRingTimer ?? 0) > 0) {
      w.boat.bellRingTimer = Math.max(0, (w.boat.bellRingTimer ?? 0) - dt);
    }
    if (w.boat.attackCooldown <= 0 && w.enemies.length > 0) {
      let attacked = false;

      if (w.boat.crewArchers > 0) {
        let bestEnemy: Enemy | null = null;
        let bestDist = 205;
        for (const e of w.enemies) {
          const d = Math.abs(e.x - w.boat.x);
          if (d < bestDist) {
            bestDist = d;
            bestEnemy = e;
          }
        }
        if (bestEnemy) {
          const shots = Math.min(2, w.boat.crewArchers);
          for (let s = 0; s < shots; s++) {
            const aimY = bestEnemy.kind === 'hel_crow' ? bestEnemy.y - 4 : GROUND_Y - 10;
            fireArrow(
              w,
              w.boat.x + (s === 0 ? -6 : 6),
              GROUND_Y - 10,
              bestEnemy.x + bestEnemy.vx * 0.18,
              aimY,
              12
            );
          }
          w.boat.attackCooldown = Math.max(0.35, 0.85 - w.boat.crewArchers * 0.1);
          attacked = true;
        }
      }

      if (w.boat.crewWarriors > 0) {
        let closeGroundEnemy: Enemy | null = null;
        let closeDist = 60;
        for (const e of w.enemies) {
          if (e.kind === 'hel_crow') continue;
          const d = Math.abs(e.x - w.boat.x);
          if (d < closeDist) {
            closeDist = d;
            closeGroundEnemy = e;
          }
        }
        if (closeGroundEnemy) {
          const dmg = (w.activeGod === 'thor' ? 20 : 14) * Math.min(2, w.boat.crewWarriors);
          closeGroundEnemy.hp -= dmg;
          closeGroundEnemy.hitFlash = 0.14;
          sound.playHit(closeGroundEnemy.x);
          spawnBurst(w, closeGroundEnemy.x, GROUND_Y - 12, 8, '#ffd15c', 'spark', 40);
          if (closeGroundEnemy.hp <= 0) handleEnemyKilled(w, closeGroundEnemy);
          if (!attacked) {
            w.boat.attackCooldown = Math.max(0.4, 0.78 - w.boat.crewWarriors * 0.08);
          }
        }
      }
    }
  }

  // 3. Built Breweries with beer stock attract fresh wanderers from both sides of the map!
  if (!w.isNight) {
    const stockedBreweries = w.camps.filter((c) => c.isBrewery && (c.beerStock ?? 0) > 0);
    if (stockedBreweries.length > 0) {
      const activeWanderers = w.villagers.filter((v) => v.role === 'wanderer').length;
      for (const brew of stockedBreweries) {
        brew.breweryAttractTimer = (brew.breweryAttractTimer ?? 0) + dt;
        if (brew.breweryAttractTimer >= 16 && activeWanderers < 4) {
          brew.breweryAttractTimer = 0;
          // Draw wanderer from either left or right far edge (alternating sides!)
          const spawnFromLeft = Math.random() < 0.5;
          const edgeX = spawnFromLeft ? 230 : getWorldWidth(w) - 230;
          w.villagers.push({
            id: uid(w),
            x: edgeX,
            y: GROUND_Y,
            vx: 0,
            facing: spawnFromLeft ? 1 : -1,
            role: 'wanderer',
            state: 'seeking_coin',
            hp: 20,
            maxHp: 20,
            targetX: brew.x,
            targetId: brew.id,
            homeCampId: brew.id,
            assignedFarmId: null,
            assignedTowerId: null,
            side: brew.x < getCenterX(w) ? -1 : 1,
            actionTimer: 2,
            animTime: 0,
            carriedCoins: 0,
            orderFlashTimer: 0,
            orderDir: 0,
          });
        }
      }
    }
  }
}

function moveToward(
  entity: { x: number; vx: number; facing: 1 | -1 },
  targetX: number,
  speed: number,
  dt: number
): boolean {
  const pacedSpeed = speed * 0.74;
  const dx = targetX - entity.x;
  if (Math.abs(dx) <= Math.max(2, pacedSpeed * dt)) {
    entity.vx = 0;
    return true;
  }
  entity.facing = dx > 0 ? 1 : -1;
  entity.vx = entity.facing * pacedSpeed;
  entity.x += entity.vx * dt;
  return false;
}

function pickBalancedSide(w: WorldState, role: VillagerRole): -1 | 1 {
  let left = 0;
  let right = 0;
  for (const v of w.villagers) {
    if (v.role === role && v.state !== 'embarked') {
      if (v.side === -1) left++;
      else right++;
    }
  }
  return left <= right ? -1 : 1;
}

function deliverCarriedCoinsToBanker(w: WorldState, v: Villager, dt: number): boolean {
  if (v.carriedCoins <= 0) return false;
  v.state = 'returning_coins';
  const useBanker = w.hall.level >= 2;
  const targetX = useBanker ? w.banker.x : w.hall.x;
  if (moveToward(v, targetX, 50, dt)) {
    if (useBanker) {
      w.banker.balance += v.carriedCoins;
    } else {
      w.hall.storedTaxCoins = Math.min(60, w.hall.storedTaxCoins + v.carriedCoins);
    }
    v.carriedCoins = 0;
    sound.playCoinPickup(targetX);
    spawnBurst(w, targetX, GROUND_Y - 16, 6, '#ffe066', 'spark', 26);
    v.state = 'idle';
  }
  return true;
}

function trySweepCoinsToBanker(w: WorldState, v: Villager, dt: number, isNightTime: boolean): boolean {
  // If already carrying coins, check if another loose coin is right nearby (< 42px) before heading to Banker
  if (v.carriedCoins > 0) {
    if (!isNightTime && v.carriedCoins < 5) {
      let nearbyCoin: Coin | null = null;
      let nearbyDist = 42;
      for (const c of w.coins) {
        if (!c.grounded) continue;
        if (c.claimedById !== null && c.claimedById !== v.id) continue;
        const nearWanderer =
          c.fromMonarch &&
          c.age < 5 &&
          w.villagers.some((o) => o.role === 'wanderer' && Math.abs(o.x - c.x) < 95);
        if (nearWanderer) continue;
        const d = Math.abs(c.x - v.x);
        if (d < nearbyDist) {
          nearbyDist = d;
          nearbyCoin = c;
        }
      }
      if (nearbyCoin) {
        nearbyCoin.claimedById = v.id;
        v.state = 'seeking_coin';
        if (moveToward(v, nearbyCoin.x, 52, dt)) {
          const idx = w.coins.indexOf(nearbyCoin);
          if (idx >= 0) w.coins.splice(idx, 1);
          v.carriedCoins += 1;
          sound.playCoinPickup(nearbyCoin.x);
        }
        return true;
      }
    }
    return deliverCarriedCoinsToBanker(w, v, dt);
  }

  if (isNightTime) return false;

  // Sweep the map for loose dropped coins (excluding coins dropped right next to unhired wanderers)
  let bestCoin: Coin | null = null;
  let bestDist = 1100;
  for (const c of w.coins) {
    if (!c.grounded) continue;
    if (c.claimedById !== null && c.claimedById !== v.id) continue;
    const nearWanderer =
      c.fromMonarch &&
      c.age < 5 &&
      w.villagers.some((o) => o.role === 'wanderer' && Math.abs(o.x - c.x) < 95);
    if (nearWanderer) continue;
    const d = Math.abs(c.x - v.x);
    if (d < bestDist) {
      bestDist = d;
      bestCoin = c;
    }
  }

  if (bestCoin) {
    bestCoin.claimedById = v.id;
    v.state = 'seeking_coin';
    if (moveToward(v, bestCoin.x, 52, dt)) {
      const idx = w.coins.indexOf(bestCoin);
      if (idx >= 0) w.coins.splice(idx, 1);
      v.carriedCoins += 1;
      sound.playCoinPickup(bestCoin.x);
    }
    return true;
  }

  return false;
}

interface ActiveBuilderTask {
  kind: BuilderTaskKind;
  id: number;
  x: number;
  side: -1 | 1;
  orderedAt: number;
}

function clearPriorityIfMatches(w: WorldState, kind: BuilderTaskKind, id: number): void {
  if (w.priorityTask && w.priorityTask.kind === kind && w.priorityTask.id === id) {
    w.priorityTask = null;
  }
}

/**
 * Assigns every available builder to an active ordered task:
 * - If the player manually prioritized a task (clicked it -> downward arrow ▼), builders on that side
 *   (and idle builders from the other side) focus on it first.
 * - Otherwise, tasks on each side are ordered strictly in FIFO contraction order (`orderedAt` ascending),
 *   and multiple builders on the same side automatically split across those tasks in order!
 */
function buildBuilderTaskAssignments(
  w: WorldState,
  isEveningOrNight: boolean
): Map<number, ActiveBuilderTask> {
  const tasks: ActiveBuilderTask[] = [];
  const hallTask: ActiveBuilderTask | null = w.hall.underConstruction
    ? {
        kind: 'hall',
        id: 0,
        x: w.hall.x,
        side: 1,
        orderedAt: w.hall.orderedAt ?? 0,
      }
    : null;
  if (hallTask) tasks.push(hallTask);

  for (const wall of w.walls) {
    if (wall.underConstruction && (!isEveningOrNight || Math.abs(wall.x - getCenterX(w)) < 460)) {
      tasks.push({
        kind: 'wall',
        id: wall.id,
        x: wall.x,
        side: wall.x < getCenterX(w) ? -1 : 1,
        orderedAt: wall.orderedAt ?? wall.id,
      });
    }
  }
  for (const tw of w.towers) {
    if (tw.underConstruction && (!isEveningOrNight || Math.abs(tw.x - getCenterX(w)) < 460)) {
      tasks.push({
        kind: 'tower',
        id: tw.id,
        x: tw.x,
        side: tw.x < getCenterX(w) ? -1 : 1,
        orderedAt: tw.orderedAt ?? tw.id,
      });
    }
  }
  if (w.forge && w.forge.underConstruction && !w.forge.built) {
    tasks.push({
      kind: 'forge',
      id: 0,
      x: w.forge.x,
      side: w.forge.x < getCenterX(w) ? -1 : 1,
      orderedAt: w.forge.orderedAt ?? 0,
    });
  }
  for (const wh of w.warehouses ?? []) {
    if (wh.underConstruction && (!isEveningOrNight || Math.abs(wh.x - getCenterX(w)) < 830)) {
      tasks.push({
        kind: 'warehouse',
        id: wh.id,
        x: wh.x,
        side: wh.x < getCenterX(w) ? -1 : 1,
        orderedAt: wh.orderedAt ?? wh.id,
      });
    }
  }
  if (w.boat.underConstruction && !w.boat.built && !isEveningOrNight) {
    tasks.push({
      kind: 'boat',
      id: 0,
      x: w.boat.x,
      side: w.boat.x < getCenterX(w) ? -1 : 1,
      orderedAt: w.boat.orderedAt ?? 0,
    });
  }
  if (w.dock.underConstruction && !w.dock.built && !isEveningOrNight) {
    tasks.push({
      kind: 'dock',
      id: 0,
      x: w.dock.x,
      side: w.dock.x < getCenterX(w) ? -1 : 1,
      orderedAt: w.dock.orderedAt ?? 0,
    });
  }
  for (const farm of w.farms) {
    if (farm.underConstruction) {
      tasks.push({
        kind: 'farm',
        id: farm.id,
        x: farm.x,
        side: farm.x < getCenterX(w) ? -1 : 1,
        orderedAt: farm.orderedAt ?? farm.id,
      });
    }
  }
  for (const camp of w.camps) {
    if (camp.breweryUnderConstruction && !camp.isBrewery && !isEveningOrNight) {
      tasks.push({
        kind: 'brewery',
        id: camp.id,
        x: camp.x,
        side: camp.x < getCenterX(w) ? -1 : 1,
        orderedAt: camp.orderedAt ?? camp.id,
      });
    }
  }
  if (!isEveningOrNight) {
    for (const r of w.rocks) {
      if (r.marked && !r.mined) {
        tasks.push({
          kind: 'rock',
          id: r.id,
          x: r.x,
          side: r.x < getCenterX(w) ? -1 : 1,
          orderedAt: r.orderedAt ?? r.id,
        });
      }
    }
    for (const tr of w.trees) {
      if (tr.marked && !tr.chopped) {
        tasks.push({
          kind: 'tree',
          id: tr.id,
          x: tr.x,
          side: tr.x < getCenterX(w) ? -1 : 1,
          orderedAt: tr.orderedAt ?? tr.id,
        });
      }
    }
    if (w.preciousMine && w.preciousMine.marked) {
      tasks.push({
        kind: 'mine',
        id: w.preciousMine.id,
        x: w.preciousMine.x,
        side: w.preciousMine.x < getCenterX(w) ? -1 : 1,
        orderedAt: w.preciousMine.orderedAt ?? w.preciousMine.id,
      });
    }
    if (w.yggdrasilTree && w.yggdrasilTree.marked) {
      tasks.push({
        kind: 'yggdrasil',
        id: w.yggdrasilTree.id,
        x: w.yggdrasilTree.x,
        side: w.yggdrasilTree.x < getCenterX(w) ? -1 : 1,
        orderedAt: w.yggdrasilTree.orderedAt ?? w.yggdrasilTree.id,
      });
    }
  }

  // Clear stale priority if that task has already finished (or check if still active anywhere even at night)
  if (w.priorityTask && findOrderedTaskX(w, w.priorityTask.kind, w.priorityTask.id) === null) {
    w.priorityTask = null;
  }

  const prioTask = w.priorityTask
    ? tasks.find((tk) => tk.kind === w.priorityTask!.kind && tk.id === w.priorityTask!.id) ?? null
    : null;

  const byOrder = (a: ActiveBuilderTask, b: ActiveBuilderTask) => a.orderedAt - b.orderedAt || a.id - b.id;
  const leftTasks = tasks.filter((tk) => tk.side === -1 || tk.kind === 'hall').sort(byOrder);
  const rightTasks = tasks.filter((tk) => tk.side === 1 || tk.kind === 'hall').sort(byOrder);

  const activeBuilders = w.villagers
    .filter(
      (v) =>
        v.role === 'builder' &&
        v.state !== 'embarked' &&
        v.state !== 'boarding' &&
        v.state !== 'tribute_march' &&
        v.state !== 'tribute_ascending'
    )
    .sort((a, b) => a.id - b.id);

  const leftBuilders = activeBuilders.filter((v) => v.side === -1);
  const rightBuilders = activeBuilders.filter((v) => v.side === 1);

  const assignments = new Map<number, ActiveBuilderTask>();

  const assignSide = (
    builders: Villager[],
    side: -1 | 1,
    ownTasks: ActiveBuilderTask[],
    otherTasks: ActiveBuilderTask[]
  ) => {
    if (builders.length === 0) return;

    // 1. If the manually prioritized task is on this side (or the central Hall), all builders execute it first!
    if (prioTask && (prioTask.side === side || prioTask.kind === 'hall')) {
      for (const b of builders) assignments.set(b.id, prioTask);
      return;
    }

    // 2. Otherwise, split builders across this side's tasks strictly in FIFO contraction order!
    if (ownTasks.length > 0) {
      for (let i = 0; i < builders.length; i++) {
        assignments.set(builders[i].id, ownTasks[i % ownTasks.length]);
      }
      return;
    }

    // 3. No tasks on this side: idle builders help the other side's priority task or FIFO tasks!
    if (prioTask) {
      for (const b of builders) assignments.set(b.id, prioTask);
      return;
    }
    if (otherTasks.length > 0) {
      for (let i = 0; i < builders.length; i++) {
        assignments.set(builders[i].id, otherTasks[i % otherTasks.length]);
      }
    }
  };

  assignSide(leftBuilders, -1, leftTasks, rightTasks);
  assignSide(rightBuilders, 1, rightTasks, leftTasks);

  return assignments;
}

function updateVillagers(w: WorldState, dt: number): void {
  const isEveningOrNight = w.timeOfDay >= 0.46 && w.timeOfDay < 0.98;
  const builderAssignments = buildBuilderTaskAssignments(w, isEveningOrNight);

  // Expire summoned spectral troops from Loki's Staff when their timer ends
  for (let i = w.villagers.length - 1; i >= 0; i--) {
    const sv = w.villagers[i];
    if (sv.isSummoned) {
      sv.summonLife = (sv.summonLife ?? 0) - dt;
      if (sv.summonLife <= 0) {
        spawnBurst(w, sv.x, GROUND_Y - 12, 8, '#38ef7d', 'spark', 36);
        w.villagers.splice(i, 1);
      }
    }
  }

  for (const v of w.villagers) {
    v.animTime += dt * (Math.abs(v.vx) > 5 ? 9 : 2.5);
    v.actionTimer = Math.max(0, v.actionTimer - dt);
    v.orderFlashTimer = Math.max(0, v.orderFlashTimer - dt);

    // Subjects marching to or ascending at a God Shrine are controlled by updateGodTributeRitual
    if (v.state === 'tribute_march' || v.state === 'tribute_ascending') {
      continue;
    }

    // Already embarked inside Drakkar
    if (v.state === 'embarked') {
      v.x = w.boat.x;
      v.vx = 0;
      continue;
    }

    // Marching to board Drakkar after Ship Bell was rung!
    if (v.state === 'boarding') {
      if (moveToward(v, w.boat.x, 56, dt)) {
        const canBoard =
          (v.role === 'archer' && w.boat.crewArchers < MAX_CREW_PER_CLASS) ||
          (v.role === 'warrior' && w.boat.crewWarriors < MAX_CREW_PER_CLASS) ||
          (v.role === 'spearman' && (w.boat.crewSpearmen ?? 0) < MAX_CREW_PER_CLASS) ||
          (v.role === 'producer' && w.boat.crewProducers < MAX_CREW_PER_CLASS) ||
          (v.role === 'builder' && w.boat.crewBuilders < MAX_CREW_PER_CLASS);
        if (canBoard) {
          v.state = 'embarked';
          if (v.role === 'archer') w.boat.crewArchers += 1;
          else if (v.role === 'warrior') w.boat.crewWarriors += 1;
          else if (v.role === 'spearman') w.boat.crewSpearmen = (w.boat.crewSpearmen ?? 0) + 1;
          else if (v.role === 'producer') w.boat.crewProducers += 1;
          else if (v.role === 'builder') w.boat.crewBuilders += 1;
          sound.playCoinPickup(w.boat.x);
          spawnBurst(w, w.boat.x, GROUND_Y - 16, 6, w.crest.secondaryColor, 'spark', 28);
        } else {
          v.state = 'idle';
        }
      }
      continue;
    }

    // Whenever ANY subject carrying coins crosses paths with a Monarch (either walks past the other)
    // and the Monarch has pouch space, animate the coins leaping in an arc from the subject to the King!
    if (v.role !== 'wanderer' && v.carriedCoins > 0) {
      for (let mi = 0; mi < w.monarchs.length; mi++) {
        const mTarget = w.monarchs[mi];
        if (!mTarget || Math.abs(v.x - mTarget.x) >= 28) continue;
        const inFlight = countInFlightCoinsToMonarch(w, mi);
        const room = Math.max(0, mTarget.maxCoins - (mTarget.coins + inFlight));
        if (room <= 0) continue;

        const give = Math.min(v.carriedCoins, room);
        v.carriedCoins -= give;
        if (v.carriedCoins <= 0 && v.state === 'returning_coins') {
          v.state = 'idle';
        }
        sound.playCoinDrop(v.x);
        spawnBurst(w, v.x, GROUND_Y - 15, 5, '#ffe066', 'spark', 28);
        for (let ci = 0; ci < give; ci++) {
          w.flyingCoins.push({
            id: uid(w),
            startX: v.x + ((ci % 3) - 1) * 2.5,
            startY: GROUND_Y - 14,
            targetX: mTarget.x,
            targetY: GROUND_Y - 18 - mTarget.flyY,
            progress: -ci * 0.14,
            duration: 0.36,
            currency: 'coin',
            targetType: 'villager_tribute',
            targetId: mi,
          });
        }
        break;
      }
    }

    // --- WANDERER (must be hired with 1 coin OR attracted by a Brewery beer -> becomes Peasant!) ---
    if (v.role === 'wanderer') {
      // 1. Breweries stocked with beer automatically attract wanderers from BOTH sides of the map!
      const nearestBrewery = w.camps
        .filter((c) => c.isBrewery && (c.beerStock ?? 0) > 0)
        .sort((a, b) => Math.abs(a.x - v.x) - Math.abs(b.x - v.x))[0];
      if (nearestBrewery) {
        v.state = 'seeking_coin';
        if (moveToward(v, nearestBrewery.x, 40, dt)) {
          if ((nearestBrewery.beerStock ?? 0) > 0) {
            nearestBrewery.beerStock = (nearestBrewery.beerStock ?? 1) - 1;
            v.role = 'peasant';
            v.state = 'walking_to_center';
            w.stats.villagersRecruited += 1;
            markActionClassCompleted(w, 'wanderer');
            sound.playCoinPickup(nearestBrewery.x);
            spawnBurst(w, nearestBrewery.x, GROUND_Y - 14, 10, '#f7d265', 'spark', 36);
          }
        }
        continue;
      }

      let nearestCoin: Coin | null = null;
      let nearestDist = 95;
      for (const c of w.coins) {
        if (!c.grounded || (c.claimedById !== null && c.claimedById !== v.id)) continue;
        const d = Math.abs(c.x - v.x);
        if (d < nearestDist) {
          nearestDist = d;
          nearestCoin = c;
        }
      }
      if (nearestCoin) {
        nearestCoin.claimedById = v.id;
        v.state = 'seeking_coin';
        if (moveToward(v, nearestCoin.x, 42, dt)) {
          const idx = w.coins.indexOf(nearestCoin);
          if (idx >= 0) w.coins.splice(idx, 1);
          v.role = 'peasant';
          v.state = 'walking_to_center';
          w.stats.villagersRecruited += 1;
          markActionClassCompleted(w, 'wanderer');
          sound.playCoinPickup(v.x);
          spawnBurst(w, v.x, GROUND_Y - 12, 8, '#f7d265', 'spark', 32);
        }
        continue;
      }

      const camp = w.camps.find((c) => c.id === v.homeCampId);
      const anchorX = camp ? camp.x : v.x;
      if (v.actionTimer <= 0) {
        v.targetX = anchorX + (Math.random() - 0.5) * 48;
        v.actionTimer = 2 + Math.random() * 3.5;
      }
      moveToward(v, v.targetX, 18, dt);
      continue;
    }

    // --- PEASANT (unemployed hired subject: hauls dropped resources to Warehouses, delivers coins, or picks up stocked tool/seed!) ---
    if (v.role === 'peasant') {
      // Finish delivering any carried resource or coins first so nothing is lost
      if ((v.carriedResourceAmount ?? 0) > 0 && tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;
      if (v.carriedCoins > 0 && deliverCarriedCoinsToBanker(w, v, dt)) continue;

      const prioShop = w.priorityShopKind
        ? w.shops.find((s) => s.kind === w.priorityShopKind && isShopUnlocked(w, s.kind) && s.stock > 0) ?? null
        : null;
      const stockedShop =
        prioShop ??
        w.shops
          .filter((s) => isShopUnlocked(w, s.kind) && s.stock > 0)
          .sort((a, b) => Math.abs(a.x - v.x) - Math.abs(b.x - v.x))[0];

      if (stockedShop) {
        v.state = 'seeking_tool';
        if (moveToward(v, stockedShop.x, 48, dt)) {
          if (stockedShop.stock > 0) {
            stockedShop.stock -= 1;
            markActionClassCompleted(w, `shop_${stockedShop.kind}`);
            if (stockedShop.kind === 'bow') {
              v.role = 'archer';
              v.hp = 24;
              v.maxHp = 24;
            } else if (stockedShop.kind === 'hammer') {
              v.role = 'builder';
              v.hp = 24;
              v.maxHp = 24;
            } else if (stockedShop.kind === 'sword') {
              v.role = 'warrior';
              const warriorHp = w.activeGod === 'thor' ? 86 : 64;
              v.hp = warriorHp;
              v.maxHp = warriorHp;
            } else if (stockedShop.kind === 'spear') {
              v.role = 'spearman';
              const spearHp = w.activeGod === 'thor' ? 66 : 48;
              v.hp = spearHp;
              v.maxHp = spearHp;
            } else {
              v.role = 'producer';
              v.hp = 22;
              v.maxHp = 22;
            }
            if (v.orderDir === 0) {
              v.side = pickBalancedSide(w, v.role);
            }
            v.state = 'idle';
            sound.playBuildComplete(v.x);
            spawnBurst(w, v.x, GROUND_Y - 14, 8, w.crest.secondaryColor, 'spark', 30);
          }
        }
        continue;
      }

      if (tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;
      if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;

      const homeAnchor = v.orderDir !== 0 ? getCenterX(w) + v.side * 75 : getCenterX(w);
      if (Math.abs(v.x - homeAnchor) > 70) {
        moveToward(v, homeAnchor + (Math.random() - 0.5) * 30, 44, dt);
      } else {
        if (v.actionTimer <= 0) {
          v.targetX = homeAnchor + (Math.random() - 0.5) * 70;
          v.actionTimer = 2.5 + Math.random() * 3;
        }
        moveToward(v, v.targetX, 20, dt);
      }
      continue;
    }

    // --- BUILDER (FIFO order + automatic side splitting + manual priority override, then hauls resources, repairs & sweeps coins!) ---
    if (v.role === 'builder') {
      // Finish hauling any resource bundle already in arms to its warehouse!
      if ((v.carriedResourceAmount ?? 0) > 0 && tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;

      const sideScore = (wx: number) => ((wx < getCenterX(w) ? -1 : 1) === v.side ? 0 : 1200);
      const odinMult = w.activeGod === 'odin' ? 1.5 : 1.0;
      const buildBuffMult = isConstructionBuffActive(w) ? 1.35 : 1.0;
      const builderElder = (w.elders ?? []).find((e) => e.id === 'builder_elder' && e.rescued);
      const elderMgrMult = builderElder && Math.abs(builderElder.x - v.x) < 120 ? 1.65 : 1.0;
      const workMult = odinMult * buildBuffMult * elderMgrMult;

      const assigned = builderAssignments.get(v.id);

      if (assigned?.kind === 'hall' && w.hall.underConstruction) {
        v.state = 'working';
        v.targetId = 0;
        const targetLv = Math.max(w.hall.level + 1, w.hall.targetLevel ?? w.hall.level + 1);
        const sideSign = v.side < 0 ? -1 : 1;
        const standX = w.hall.x + sideSign * (16 + (v.id % 3) * 6);
        if (moveToward(v, standX, 52, dt)) {
          v.facing = w.hall.x >= v.x ? 1 : -1;
          w.hall.buildProgress = (w.hall.buildProgress ?? 0) + dt * 0.12 * workMult;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.42;
            const pal = getTierMaterialPalette(targetLv, w.hall.targetMaterialMetalId);
            sound.playHammer(w.hall.x);
            spawnBurst(w, w.hall.x + sideSign * 10, GROUND_Y - 22, 4, pal.chipColor, pal.chipKind, 30);
          }
          if ((w.hall.buildProgress ?? 0) >= 1) {
            w.hall.underConstruction = false;
            w.hall.buildProgress = 0;
            w.hall.level = Math.min(MAX_KINGDOM_LEVEL, targetLv);
            if (w.hall.targetMaterialMetalId) {
              w.hall.materialMetalId = w.hall.targetMaterialMetalId;
            }
            w.hall.targetMaterialMetalId = null;
            w.hall.targetLevel = w.hall.level;
            clearPriorityIfMatches(w, 'hall', 0);
            const builtPal = getTierMaterialPalette(w.hall.level, w.hall.materialMetalId);
            sound.playBuildComplete(w.hall.x);
            spawnBurst(w, w.hall.x, GROUND_Y - 30, 24, builtPal.glow, 'spark', 64);
            if (w.hall.level === 2) {
              for (const shop of w.shops) {
                if (shop.kind === 'seed' || shop.kind === 'sword') shop.built = true;
              }
              showBanner(
                w,
                'REINO NV.2 — SALÃO DE MADEIRA',
                'Fazendas, Sementes, Espadas e Banqueiro (2%/dia) liberados!',
                w.crest.secondaryColor
              );
            } else {
              const rate = getBankerDailyRatePct(w.hall.level);
              showBanner(
                w,
                `REINO EVOLUÍDO PARA NV.${w.hall.level} (${builtPal.name.toUpperCase()})!`,
                `Reino & cercas em ${builtPal.name} · Muros até Nv.${w.hall.level} · Banco ${rate}%/dia!`,
                builtPal.trim
              );
            }
            syncCurrentIslandProgress(w);
            saveCampaign(w);
          }
        }
        continue;
      }

      if (assigned?.kind === 'wall') {
        const buildWall = w.walls.find((wall) => wall.id === assigned.id && wall.underConstruction);
        if (buildWall) {
          v.state = 'working';
          v.targetId = buildWall.id;
          const standX = buildWall.x - buildWall.side * (12 + (v.id % 3) * 3);
          if (moveToward(v, standX, 52, dt)) {
            v.facing = buildWall.side;
            buildWall.buildProgress += dt * 0.17 * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.42;
              const wPal = getTierMaterialPalette(Math.max(1, buildWall.targetLevel || buildWall.level));
              sound.playHammer(buildWall.x);
              spawnBurst(w, buildWall.x, GROUND_Y - 16, 4, wPal.chipColor, wPal.chipKind, 28);
            }
            if (buildWall.buildProgress >= 1) {
              buildWall.underConstruction = false;
              buildWall.destroyed = false;
              buildWall.buildProgress = 0;
              buildWall.level = Math.max(1, buildWall.targetLevel);
              buildWall.previousLevel = buildWall.level;
              buildWall.maxHp = getWallMaxHp(buildWall.level, w.activeGod === 'odin');
              buildWall.hp = buildWall.maxHp;
              w.stats.wallsBuilt += 1;
              clearPriorityIfMatches(w, 'wall', buildWall.id);
              sound.playBuildComplete(buildWall.x);
              spawnBurst(w, buildWall.x, GROUND_Y - 22, 14, '#f0c66c', 'spark', 45);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'tower') {
        const buildTower = w.towers.find((tw) => tw.id === assigned.id && tw.underConstruction);
        if (buildTower) {
          v.state = 'working';
          v.targetId = buildTower.id;
          const standX = buildTower.x - buildTower.side * (12 + (v.id % 3) * 3);
          if (moveToward(v, standX, 52, dt)) {
            v.facing = buildTower.side;
            buildTower.buildProgress += dt * 0.15 * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.42;
              const tPal = getTierMaterialPalette(Math.max(1, buildTower.targetLevel || buildTower.level));
              sound.playHammer(buildTower.x);
              spawnBurst(w, buildTower.x, GROUND_Y - 18, 4, tPal.chipColor, tPal.chipKind, 28);
            }
            if (buildTower.buildProgress >= 1) {
              buildTower.underConstruction = false;
              buildTower.destroyed = false;
              buildTower.buildProgress = 0;
              buildTower.level = Math.max(1, buildTower.targetLevel);
              buildTower.previousLevel = buildTower.level;
              buildTower.maxHp = getTowerMaxHp(buildTower.level, w.activeGod === 'odin');
              buildTower.hp = buildTower.maxHp;
              clearPriorityIfMatches(w, 'tower', buildTower.id);
              sound.playBuildComplete(buildTower.x);
              spawnBurst(w, buildTower.x, GROUND_Y - 26, 14, '#f0c66c', 'spark', 45);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'forge' && w.forge && w.forge.underConstruction && !w.forge.built) {
        v.state = 'working';
        v.targetId = 0;
        const standX = w.forge.x - 12 + (v.id % 3) * 4;
        if (moveToward(v, standX, 52, dt)) {
          v.facing = w.forge.x >= v.x ? 1 : -1;
          w.forge.buildProgress += dt * 0.14 * workMult;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.42;
            sound.playHammer(w.forge.x);
            spawnBurst(w, w.forge.x, GROUND_Y - 14, 4, '#bcc9d6', 'stone', 26);
          }
          if (w.forge.buildProgress >= 1) {
            w.forge.buildProgress = 1;
            w.forge.underConstruction = false;
            w.forge.built = true;
            clearPriorityIfMatches(w, 'forge', 0);
            sound.playBuildComplete(w.forge.x);
            spawnBurst(w, w.forge.x, GROUND_Y - 20, 16, '#ff9b52', 'ember', 50);
            showBanner(
              w,
              'FORJA PRONTA!',
              'Transforme Madeira + Pedra em Ferro para evoluir o Reino!',
              '#ff9b52'
            );
            saveCampaign(w);
          }
        }
        continue;
      }

      if (assigned?.kind === 'warehouse') {
        const wh = (w.warehouses ?? []).find((item) => item.id === assigned.id && item.underConstruction);
        if (wh) {
          v.state = 'working';
          v.targetId = wh.id;
          const standX = wh.x - 12 + (v.id % 3) * 4;
          if (moveToward(v, standX, 52, dt)) {
            v.facing = wh.x >= v.x ? 1 : -1;
            wh.buildProgress += dt * 0.14 * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.42;
              sound.playHammer(wh.x);
              const accent = getStorageResourceAccent(wh.kind);
              const chipColor = accent.color;
              const chipKind = wh.kind === 'wood' ? 'wood' : 'stone';
              spawnBurst(w, wh.x, GROUND_Y - 14, 4, chipColor, chipKind, 26);
            }
            if (wh.buildProgress >= 1) {
              wh.buildProgress = 1;
              wh.underConstruction = false;
              wh.level = Math.min(MAX_WAREHOUSE_LEVEL, Math.max(wh.level + 1, wh.targetLevel || wh.level + 1));
              clearPriorityIfMatches(w, 'warehouse', wh.id);
              sound.playBuildComplete(wh.x);
              const burstColor = getStorageResourceAccent(wh.kind).highlight;
              spawnBurst(w, wh.x, GROUND_Y - 20, 16, burstColor, 'spark', 50);
              saveCampaign(w);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'boat' && w.boat.underConstruction && !w.boat.built) {
        v.state = 'working';
        v.targetId = 0;
        if (moveToward(v, w.boat.x - 16 + (v.id % 3) * 3, 52, dt)) {
          v.facing = 1;
          w.boat.buildProgress += dt * 0.1 * workMult;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.4;
            sound.playHammer(w.boat.x);
            spawnBurst(w, w.boat.x, GROUND_Y - 16, 4, '#c7935b', 'wood', 30);
          }
          if (w.boat.buildProgress >= 1) {
            w.boat.buildProgress = 1;
            w.boat.underConstruction = false;
            w.boat.built = true;
            w.boat.waterDropProgress = 0;
            clearPriorityIfMatches(w, 'boat', 0);
            sound.playBuildComplete(w.boat.x);
            spawnBurst(w, w.boat.x, GROUND_Y - 24, 18, '#ffe066', 'spark', 55);
            showBanner(w, 'DRAKKAR NA ÁGUA!', 'Toque o Sino (1🪙) e pague 10🪙 para zarpar!', '#ffe066');
            syncCurrentIslandProgress(w);
            saveCampaign(w);
          }
        }
        continue;
      }

      if (assigned?.kind === 'dock' && w.dock.underConstruction && !w.dock.built) {
        v.state = 'working';
        v.targetId = 0;
        if (moveToward(v, w.dock.x - 14 + (v.id % 3) * 3, 52, dt)) {
          v.facing = 1;
          w.dock.buildProgress += dt * 0.11 * workMult;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.4;
            sound.playHammer(w.dock.x);
            spawnBurst(w, w.dock.x, GROUND_Y - 12, 4, '#c7935b', 'wood', 28);
          }
          if (w.dock.buildProgress >= 1) {
            w.dock.buildProgress = 1;
            w.dock.underConstruction = false;
            w.dock.built = true;
            clearPriorityIfMatches(w, 'dock', 0);
            sound.playBuildComplete(w.dock.x);
            spawnBurst(w, w.dock.x, GROUND_Y - 18, 16, '#ffe066', 'spark', 50);
            showBanner(w, 'PORTO CONSTRUÍDO!', 'Agora você pode navegar entre ilhas colonizadas ou novas!', '#ffe066');
            syncCurrentIslandProgress(w);
            saveCampaign(w);
          }
        }
        continue;
      }

      if (assigned?.kind === 'farm') {
        const buildFarm = w.farms.find((f) => f.id === assigned.id && f.underConstruction);
        if (buildFarm) {
          v.state = 'working';
          v.targetId = buildFarm.id;
          if (moveToward(v, buildFarm.x - buildFarm.side * (10 + (v.id % 3) * 3), 50, dt)) {
            v.facing = buildFarm.side;
            buildFarm.buildProgress += dt * 0.18 * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.45;
              sound.playHammer(buildFarm.x);
              spawnBurst(w, buildFarm.x, GROUND_Y - 10, 4, '#c7935b', 'wood', 24);
            }
            if (buildFarm.buildProgress >= 1) {
              buildFarm.underConstruction = false;
              buildFarm.buildProgress = 0;
              buildFarm.level += 1;
              clearPriorityIfMatches(w, 'farm', buildFarm.id);
              sound.playBuildComplete(buildFarm.x);
              spawnBurst(w, buildFarm.x, GROUND_Y - 16, 12, '#82e08a', 'spark', 40);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'brewery') {
        const buildBrew = w.camps.find((c) => c.id === assigned.id && c.breweryUnderConstruction && !c.isBrewery);
        if (buildBrew) {
          v.state = 'working';
          v.targetId = buildBrew.id;
          const brewSide = buildBrew.x < getCenterX(w) ? -1 : 1;
          if (moveToward(v, buildBrew.x - brewSide * (12 + (v.id % 3) * 3), 50, dt)) {
            v.facing = brewSide;
            buildBrew.breweryBuildProgress = (buildBrew.breweryBuildProgress ?? 0) + dt * 0.125 * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.45;
              sound.playHammer(buildBrew.x);
              spawnBurst(w, buildBrew.x, GROUND_Y - 14, 4, '#c7935b', 'wood', 26);
            }
            if ((buildBrew.breweryBuildProgress ?? 0) >= 1) {
              buildBrew.breweryUnderConstruction = false;
              buildBrew.breweryBuildProgress = 1;
              buildBrew.isBrewery = true;
              buildBrew.beerStock = 0;
              buildBrew.beerCoinsPaid = 0;
              clearPriorityIfMatches(w, 'brewery', buildBrew.id);
              sound.playBuildComplete(buildBrew.x);
              spawnBurst(w, buildBrew.x, GROUND_Y - 20, 16, '#f7d265', 'spark', 48);
              showBanner(
                w,
                'CERVEJARIA PRONTA!',
                'Pague 4🪙 por cerveja (máx. 4) para atrair errantes de ambos os lados!',
                '#f7d265'
              );
              saveCampaign(w);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'rock') {
        const markedRock = w.rocks.find((r) => r.id === assigned.id && r.marked && !r.mined);
        if (markedRock) {
          v.state = 'working';
          v.targetId = markedRock.id;
          const spreadOffset = ((v.id % 3) - 1) * 4;
          const standX = markedRock.x + (markedRock.x < getCenterX(w) ? 12 : -12) + spreadOffset;
          if (moveToward(v, standX, 48, dt)) {
            v.facing = markedRock.x < v.x ? -1 : 1;
            const spec = getRockSpec(markedRock.size ?? sizeFromVariant(markedRock.variant));
            markedRock.mineProgress += (dt / spec.time) * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.52;
              markedRock.hitShake = 0.16;
              sound.playHammer(markedRock.x);
              spawnBurst(w, markedRock.x, GROUND_Y - 8, 4, '#a6b5c4', 'stone', 32);
            }
            if (markedRock.mineProgress >= 1) {
              markedRock.mined = true;
              markedRock.marked = false;
              markedRock.mineProgress = 0;
              const stoneYield = Math.max(1, Math.round(spec.stone * getDifficultyConfig(w.difficulty).resourceYieldMult));
              spawnDroppedResourceBundles(w, 'stone', stoneYield, markedRock.x, GROUND_Y - 10);
              clearPriorityIfMatches(w, 'rock', markedRock.id);
              sound.playBuildComplete(markedRock.x);
              spawnBurst(w, markedRock.x, GROUND_Y - 10, 14, '#bcc9d6', 'stone', 50);
              for (let c = 0; c < spec.coins; c++) {
                const vx = ((c - (spec.coins - 1) / 2) * 18) + (Math.random() - 0.5) * 10;
                spawnCoin(w, markedRock.x, GROUND_Y - 10, vx, -64 - Math.random() * 18, false, 0.25);
              }
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'mine') {
        const mine = w.preciousMine;
        if (mine && mine.marked) {
          v.state = 'working';
          v.targetId = mine.id;
          const spreadOffset = ((v.id % 3) - 1) * 5;
          const standX = mine.x + (mine.x < getCenterX(w) ? 15 : -15) + spreadOffset;
          if (moveToward(v, standX, 48, dt)) {
            v.facing = mine.x < v.x ? -1 : 1;
            const metalDef = PRECIOUS_METALS[mine.metalId];
            mine.mineProgress += (dt / 6.5) * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.48;
              mine.hitShake = 0.16;
              sound.playHammer(mine.x);
              spawnBurst(w, mine.x, GROUND_Y - 12, 5, metalDef.highlight, 'spark', 36);
            }
            if (mine.mineProgress >= 1) {
              mine.mineProgress = 0;
              mine.marked = false;
              const hasOreWarehouse = (w.warehouses ?? []).some((wh) => wh.kind === mine.metalId && wh.level > 0);
              const oreGain = hasOreWarehouse ? 4 : 3;
              spawnDroppedResourceBundles(w, mine.metalId, oreGain, mine.x, GROUND_Y - 12);
              clearPriorityIfMatches(w, 'mine', mine.id);
              sound.playBuildComplete(mine.x);
              spawnBurst(w, mine.x, GROUND_Y - 14, 18, metalDef.highlight, 'spark', 56);
              showBanner(
                w,
                `+${oreGain} MINÉRIO DE ${metalDef.name.toUpperCase()}!`,
                hasOreWarehouse
                  ? 'Minério dropado! Seus súditos já estão levando para o Armazém!'
                  : 'Minério dropado! Seus súditos vão levá-lo ao Reino (construa o Armazém acima do Castelo)!',
                metalDef.highlight
              );
              saveCampaign(w);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'yggdrasil') {
        const ygg = w.yggdrasilTree;
        if (ygg && ygg.marked) {
          v.state = 'working';
          v.targetId = ygg.id;
          const spreadOffset = ((v.id % 3) - 1) * 6;
          const standX = ygg.x + (ygg.x < getCenterX(w) ? 24 : -24) + spreadOffset;
          if (moveToward(v, standX, 48, dt)) {
            v.facing = ygg.x < v.x ? -1 : 1;
            ygg.harvestProgress += (dt / 7.5) * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.5;
              ygg.hitShake = 0.16;
              sound.playHammer(ygg.x);
              spawnBurst(w, ygg.x, GROUND_Y - 26, 6, '#7eff9e', 'leaf', 38);
            }
            if (ygg.harvestProgress >= 1) {
              ygg.harvestProgress = 0;
              ygg.marked = false;
              w.resources.yggdrasilWood = (w.resources.yggdrasilWood ?? 0) + 3;
              clearPriorityIfMatches(w, 'yggdrasil', ygg.id);
              sound.playBuildComplete(ygg.x);
              spawnBurst(w, ygg.x, GROUND_Y - 36, 24, '#ffe58a', 'spark', 64);
              spawnBurst(w, ygg.x, GROUND_Y - 30, 16, '#7eff9e', 'leaf', 52);
              showBanner(
                w,
                '+3 MADEIRA SAGRADA DE YGGDRASIL!',
                'Use com as Pedras dos Portais nos Altares dos Cajados para forjar os Cajados Elementais!',
                '#7eff9e'
              );
              saveCampaign(w);
            }
          }
          continue;
        }
      }

      if (assigned?.kind === 'tree') {
        const markedTree = w.trees.find((tr) => tr.id === assigned.id && tr.marked && !tr.chopped);
        if (markedTree) {
          v.state = 'working';
          v.targetId = markedTree.id;
          const spreadOffset = ((v.id % 3) - 1) * 4;
          const standX = markedTree.x + (markedTree.x < getCenterX(w) ? 11 : -11) + spreadOffset;
          if (moveToward(v, standX, 48, dt)) {
            v.facing = markedTree.x < v.x ? -1 : 1;
            const spec = getTreeSpec(markedTree.size ?? sizeFromVariant(markedTree.variant));
            markedTree.chopProgress += (dt / spec.time) * workMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.52;
              markedTree.hitShake = 0.16;
              sound.playHammer(markedTree.x);
              spawnBurst(w, markedTree.x, GROUND_Y - 12, 4, '#b8834b', 'wood', 30);
            }
            if (markedTree.chopProgress >= 1) {
              markedTree.chopped = true;
              markedTree.marked = false;
              markedTree.chopProgress = 0;
              const woodYield = Math.max(1, Math.round(spec.wood * getDifficultyConfig(w.difficulty).resourceYieldMult));
              spawnDroppedResourceBundles(w, 'wood', woodYield, markedTree.x, GROUND_Y - 14);
              clearPriorityIfMatches(w, 'tree', markedTree.id);
              sound.playBuildComplete(markedTree.x);
              spawnBurst(w, markedTree.x, GROUND_Y - 22, 14, '#69946b', 'leaf', 48);
              for (let c = 0; c < spec.coins; c++) {
                const vx = ((c - (spec.coins - 1) / 2) * 16) + (Math.random() - 0.5) * 10;
                spawnCoin(w, markedTree.x, GROUND_Y - 14, vx, -62 - Math.random() * 18, false, 0.25);
              }
            }
          }
          continue;
        }
      }

      // Fallback 1: Repair damaged walls & towers when no ordered tasks are pending
      const damagedWall = w.walls
        .filter((wall) => wall.level > 0 && !wall.destroyed && wall.hp < wall.maxHp)
        .sort((a, b) => sideScore(a.x) + (a.hp / a.maxHp) * 100 - (sideScore(b.x) + (b.hp / b.maxHp) * 100))[0];
      if (damagedWall && (!isEveningOrNight || Math.abs(damagedWall.x - getCenterX(w)) < 460)) {
        v.state = 'working';
        const standX = damagedWall.x - damagedWall.side * 12;
        if (moveToward(v, standX, 48, dt)) {
          v.facing = damagedWall.side;
          damagedWall.hp = Math.min(damagedWall.maxHp, damagedWall.hp + dt * 22 * workMult);
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.5;
            sound.playHammer(damagedWall.x);
            spawnBurst(w, damagedWall.x, GROUND_Y - 14, 3, '#c7935b', 'wood', 22);
          }
        }
        continue;
      }

      const damagedTower = w.towers
        .filter((tw) => tw.level > 0 && !tw.destroyed && tw.hp < tw.maxHp)
        .sort((a, b) => sideScore(a.x) + (a.hp / a.maxHp) * 100 - (sideScore(b.x) + (b.hp / b.maxHp) * 100))[0];
      if (damagedTower && (!isEveningOrNight || Math.abs(damagedTower.x - getCenterX(w)) < 460)) {
        v.state = 'working';
        const standX = damagedTower.x - damagedTower.side * 12;
        if (moveToward(v, standX, 48, dt)) {
          v.facing = damagedTower.side;
          damagedTower.hp = Math.min(damagedTower.maxHp, damagedTower.hp + dt * 22 * workMult);
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.5;
            sound.playHammer(damagedTower.x);
            spawnBurst(w, damagedTower.x, GROUND_Y - 14, 3, '#c7935b', 'wood', 22);
          }
        }
        continue;
      }

      v.targetId = null;

      // Haul dropped wood, stone, iron & precious ores into the Kingdom's warehouses!
      if (tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;

      // Deliver any coins already carried to the Banker first
      if (v.carriedCoins > 0 && deliverCarriedCoinsToBanker(w, v, dt)) continue;

      // IDLE BUILDER TASK: Plant new trees at chopped tree spots (trees depend on builders to spawn!)
      if (!isEveningOrNight) {
        const plantSpot = w.trees
          .filter(
            (tr) =>
              tr.chopped &&
              !tr.marked &&
              !w.farms.some((f) => f.level > 0 && Math.abs(f.x - tr.x) < 26) &&
              !w.walls.some((wl) => wl.level > 0 && Math.abs(wl.x - tr.x) < 18) &&
              !w.towers.some((tw) => tw.level > 0 && Math.abs(tw.x - tr.x) < 18) &&
              !w.villagers.some((o) => o.id !== v.id && o.role === 'builder' && o.targetId === tr.id)
          )
          .sort((a, b) => sideScore(a.x) + Math.abs(a.x - v.x) - (sideScore(b.x) + Math.abs(b.x - v.x)))[0];

        if (plantSpot) {
          v.state = 'working';
          v.targetId = plantSpot.id;
          const standX = plantSpot.x + (v.x < plantSpot.x ? -8 : 8);
          if (moveToward(v, standX, 46, dt)) {
            v.facing = plantSpot.x >= v.x ? 1 : -1;
            const treeSeasonMult = getSeasonModifiers(w.season).tree;
            plantSpot.chopProgress += dt * 0.2 * workMult * treeSeasonMult * getDifficultyConfig(w.difficulty).regrowthSpeedMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.55;
              spawnBurst(w, plantSpot.x, GROUND_Y - 6, 4, '#6fa86f', 'leaf', 22);
            }
            if (plantSpot.chopProgress >= 1) {
              const roll = Math.random();
              const variant: 0 | 1 | 2 = roll < 0.5 ? 0 : roll < 0.85 ? 1 : 2;
              const size = sizeFromVariant(variant);
              plantSpot.variant = variant;
              plantSpot.size = size;
              plantSpot.height = heightForTreeSize(size, Math.random());
              plantSpot.chopped = false;
              plantSpot.marked = false;
              plantSpot.chopProgress = 0;
              plantSpot.hitShake = 0.22;
              v.targetId = null;
              sound.playBuildComplete(plantSpot.x);
              spawnBurst(w, plantSpot.x, GROUND_Y - 14, 10, '#78c272', 'leaf', 36);
            }
          }
          continue;
        }
      }

      // FALLBACK when nothing left to build/plant: collect dropped coins and deliver to the Banker!
      if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;

      v.targetId = null;
      v.state = isEveningOrNight ? 'fleeing' : 'idle';
      const anchor = getCenterX(w) + v.side * 95;
      if (Math.abs(v.x - anchor) > 65) {
        moveToward(v, anchor, 48, dt);
      } else {
        if (v.actionTimer <= 0) {
          v.targetX = anchor + (Math.random() - 0.5) * 80;
          v.actionTimer = 2.8 + Math.random() * 3;
        }
        moveToward(v, v.targetX, 20, dt);
      }
      continue;
    }

    // --- WARRIOR (defends kingdom; when idle in daytime, excavates new rocks, then sweeps coins to Banker!) ---
    // --- PORTAL ASSAULT COMPANY (dispatched by Ancião de Guerra's War Horn: 3 Swordsmen + 3 Archers + 3 Spearmen!) ---
    if (
      v.assaultPortalId != null &&
      (v.role === 'warrior' || v.role === 'spearman' || v.role === 'archer')
    ) {
      const targetPortal = w.portals.find((p) => p.id === v.assaultPortalId && !p.destroyed);
      if (!targetPortal) {
        v.assaultPortalId = null;
        v.state = 'idle';
      } else {
        v.state = 'assaulting';
        // Engage any enemy blocking the assault company first!
        const engageRange = v.role === 'archer' ? 185 : v.role === 'spearman' ? 125 : 115;
        let blocker: Enemy | null = null;
        let bDist = engageRange;
        for (const e of w.enemies) {
          if (e.kind === 'hel_crow' && v.role !== 'archer') continue;
          const d = Math.abs(e.x - v.x);
          if (d < bDist) {
            bDist = d;
            blocker = e;
          }
        }
        if (blocker) {
          if (v.role === 'archer') {
            v.vx = 0;
            v.facing = blocker.x >= v.x ? 1 : -1;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.72;
              const aimY = blocker.kind === 'hel_crow' ? blocker.y - 4 : GROUND_Y - 10;
              fireArrow(w, v.x, GROUND_Y - 14, blocker.x + blocker.vx * 0.18, aimY, 13);
            }
          } else {
            const reach = v.role === 'spearman' ? 24 : 14;
            if (bDist > reach) {
              moveToward(v, blocker.x, 58, dt);
            } else {
              v.vx = 0;
              v.facing = blocker.x >= v.x ? 1 : -1;
              if (v.actionTimer <= 0) {
                v.actionTimer = v.role === 'spearman' ? 0.62 : 0.65;
                const dmg =
                  v.role === 'spearman'
                    ? w.activeGod === 'thor'
                      ? 25
                      : 18
                    : w.activeGod === 'thor'
                      ? 21
                      : 14;
                blocker.hp -= dmg;
                blocker.hitFlash = 0.14;
                sound.playHit(blocker.x);
                spawnBurst(w, blocker.x, GROUND_Y - 12, 6, '#ffe066', 'shadow', 38);
                if (blocker.hp <= 0) handleEnemyKilled(w, blocker);
              }
            }
          }
          continue;
        }

        // Advance and strike / shoot the enemy Portal directly!
        const portalDist = Math.abs(targetPortal.x - v.x);
        const strikeRange = v.role === 'archer' ? 140 : v.role === 'spearman' ? 28 : 20;
        if (portalDist > strikeRange) {
          moveToward(v, targetPortal.x, v.role === 'archer' ? 54 : 58, dt);
        } else {
          v.vx = 0;
          v.facing = targetPortal.x >= v.x ? 1 : -1;
          if (v.actionTimer <= 0) {
            if (v.role === 'archer') {
              v.actionTimer = 0.78;
              fireArrow(w, v.x, GROUND_Y - 14, targetPortal.x, GROUND_Y - 22, 13);
            } else {
              v.actionTimer = v.role === 'spearman' ? 0.64 : 0.68;
              const dmg =
                v.role === 'spearman'
                  ? w.activeGod === 'thor'
                    ? 24
                    : 17
                  : w.activeGod === 'thor'
                    ? 20
                    : 14;
              sound.playHit(targetPortal.x);
              spawnBurst(w, targetPortal.x, GROUND_Y - 18, 6, '#7ef5ff', 'spark', 44);
              damagePortal(w, targetPortal, dmg);
            }
          }
        }
        continue;
      }
    }

    // --- SPEARMAN (Lanceiro: long-reach melee polearm defender; pairs with Swordsmen & Archers in War Companies!) ---
    if (v.role === 'spearman') {
      const defWall = getOuterDefensiveWall(w, v.side);
      const guardX = defWall
        ? defWall.x + v.side * (2 + (v.id % 3) * 5)
        : getCenterX(w) + v.side * (145 + (v.id % 3) * 12);

      let targetEnemy: Enemy | null = null;
      let bestDist = 125;
      for (const e of w.enemies) {
        if (e.kind === 'hel_crow') continue;
        const d = Math.abs(e.x - v.x);
        if (d < bestDist) {
          bestDist = d;
          targetEnemy = e;
        }
      }

      if (targetEnemy) {
        v.state = 'defending';
        if (bestDist > 24) {
          moveToward(v, targetEnemy.x, 56, dt);
        } else {
          v.vx = 0;
          v.facing = targetEnemy.x >= v.x ? 1 : -1;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.62;
            targetEnemy.hp -= w.activeGod === 'thor' ? 25 : 18;
            targetEnemy.hitFlash = 0.14;
            sound.playHit(targetEnemy.x);
            spawnBurst(w, targetEnemy.x, GROUND_Y - 12, 6, '#aef4ff', 'shadow', 40);
            if (targetEnemy.hp <= 0) handleEnemyKilled(w, targetEnemy);
          }
        }
        continue;
      }

      if (!isEveningOrNight && w.enemies.length === 0) {
        if (v.carriedCoins > 0 && deliverCarriedCoinsToBanker(w, v, dt)) continue;
        if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;
      }

      v.state = 'defending';
      moveToward(v, guardX, 52, dt);
      if (Math.abs(v.x - guardX) < 4) v.facing = v.side;
      continue;
    }

    if (v.role === 'warrior') {
      if (!isEveningOrNight && v.hp < v.maxHp) {
        v.hp = Math.min(v.maxHp, v.hp + dt * 4);
      }
      const defWall = getOuterDefensiveWall(w, v.side);
      const guardX = defWall
        ? defWall.x + v.side * (6 + (v.id % 3) * 6)
        : getCenterX(w) + v.side * (165 + (v.id % 3) * 14);

      let targetEnemy: Enemy | null = null;
      let bestDist = 115;
      for (const e of w.enemies) {
        if (e.kind === 'hel_crow') continue; // Aerial enemies are targeted by Archers & Sleipnir!
        const d = Math.abs(e.x - v.x);
        if (d < bestDist) {
          bestDist = d;
          targetEnemy = e;
        }
      }

      if (targetEnemy) {
        v.targetId = null;
        v.state = 'defending';
        if (bestDist > 13) {
          moveToward(v, targetEnemy.x, 54, dt);
        } else {
          v.vx = 0;
          v.facing = targetEnemy.x >= v.x ? 1 : -1;
          if (v.actionTimer <= 0) {
            v.actionTimer = 0.65;
            targetEnemy.hp -= w.activeGod === 'thor' ? 21 : 14;
            targetEnemy.hitFlash = 0.14;
            sound.playHit(targetEnemy.x);
            spawnBurst(w, targetEnemy.x, GROUND_Y - 12, 6, w.activeGod === 'thor' ? '#ffd15c' : '#7cf7ff', 'shadow', 38);
            if (targetEnemy.hp <= 0) handleEnemyKilled(w, targetEnemy);
          }
        }
        continue;
      }

      // IDLE DAYTIME SWORDSMAN TASKS (only when no enemies & not evening/night!)
      if (!isEveningOrNight && w.enemies.length === 0) {
        if (v.carriedCoins > 0 && deliverCarriedCoinsToBanker(w, v, dt)) continue;

        const sideScore = (wx: number) => ((wx < getCenterX(w) ? -1 : 1) === v.side ? 0 : 1200);
        const digSpot = w.rocks
          .filter(
            (r) =>
              r.mined &&
              !r.marked &&
              !w.villagers.some((o) => o.id !== v.id && o.role === 'warrior' && o.targetId === r.id)
          )
          .sort((a, b) => sideScore(a.x) + Math.abs(a.x - v.x) - (sideScore(b.x) + Math.abs(b.x - v.x)))[0];

        if (digSpot) {
          v.state = 'working';
          v.targetId = digSpot.id;
          const standX = digSpot.x + (v.x < digSpot.x ? -9 : 9);
          if (moveToward(v, standX, 48, dt)) {
            v.facing = digSpot.x >= v.x ? 1 : -1;
            const rockSeasonMult = getSeasonModifiers(w.season).rock;
            digSpot.mineProgress += dt * 0.18 * rockSeasonMult * getDifficultyConfig(w.difficulty).regrowthSpeedMult;
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.58;
              sound.playHammer(digSpot.x);
              spawnBurst(w, digSpot.x, GROUND_Y - 6, 4, '#b8c8d8', 'stone', 24);
            }
            if (digSpot.mineProgress >= 1) {
              const variant = Math.floor(Math.random() * 3) as 0 | 1 | 2;
              digSpot.variant = variant;
              digSpot.size = sizeFromVariant(variant);
              digSpot.mined = false;
              digSpot.marked = false;
              digSpot.mineProgress = 0;
              digSpot.hitShake = 0.22;
              v.targetId = null;
              sound.playBuildComplete(digSpot.x);
              spawnBurst(w, digSpot.x, GROUND_Y - 10, 10, '#cfdbe6', 'stone', 38);
            }
          }
          continue;
        }

        v.targetId = null;

        // FALLBACK when no mined rocks left to excavate: collect dropped coins and bring to Banker!
        if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;
      }

      v.targetId = null;
      v.state = 'defending';
      moveToward(v, guardX, 54, dt);
      if (Math.abs(v.x - guardX) < 4) v.facing = v.side;
      continue;
    }

    // --- ARCHER (hunts wildlife, garrisons Towers, shoots ground & aerial enemies; sweeps coins to Banker when idle!) ---
    if (v.role === 'archer') {
      const defWall = getOuterDefensiveWall(w, v.side);

      // Check/assign Archer Tower on this side during evening/night or when enemies exist
      let myTower: ArcherTower | null =
        w.towers.find((tw) => tw.id === v.assignedTowerId && tw.level > 0 && !tw.destroyed && tw.side === v.side) ?? null;
      if (!myTower && (isEveningOrNight || w.enemies.length > 0)) {
        const candidateTowers = w.towers
          .filter(
            (tw) =>
              tw.side === v.side &&
              tw.level > 0 &&
              !tw.destroyed &&
              countArchersAssignedToTower(w, tw.id) < getTowerArcherCap(tw.level)
          )
          .sort((a, b) => Math.abs(b.x - getCenterX(w)) - Math.abs(a.x - getCenterX(w)));
        myTower = candidateTowers[0] ?? null;
        v.assignedTowerId = myTower ? myTower.id : null;
      } else if (!isEveningOrNight && w.enemies.length === 0) {
        v.assignedTowerId = null;
        myTower = null;
      }

      const perchedOnTower = Boolean(myTower && Math.abs(v.x - myTower.x) < 10);
      const arrowRange = perchedOnTower && myTower ? 200 + myTower.level * 12 : 185;
      const arrowDmg = perchedOnTower && myTower ? 11 + myTower.level * 2 : 11;
      const arrowOriginY = perchedOnTower && myTower ? GROUND_Y - getTowerHeight(myTower.level) - 6 : GROUND_Y - 14;

      const defensePostX = myTower
        ? myTower.x + ((v.id % 3) - 1) * 3
        : defWall
          ? defWall.x - v.side * (12 + (v.id % 3) * 8)
          : getCenterX(w) + v.side * (75 + (v.id % 3) * 14);

      let targetEnemy: Enemy | null = null;
      let enemyDist = arrowRange;
      for (const e of w.enemies) {
        const d = Math.abs(e.x - v.x);
        if (d < enemyDist) {
          enemyDist = d;
          targetEnemy = e;
        }
      }

      if (targetEnemy) {
        v.state = 'defending';
        if (myTower && !perchedOnTower) {
          moveToward(v, defensePostX, 58, dt);
        } else if (!myTower && defWall && ((v.side === -1 && v.x < defWall.x + 8) || (v.side === 1 && v.x > defWall.x - 8))) {
          moveToward(v, defensePostX, 56, dt);
        } else {
          v.vx = 0;
          v.facing = targetEnemy.x >= v.x ? 1 : -1;
          if (v.actionTimer <= 0) {
            v.actionTimer = Math.max(0.55, 0.86 - (perchedOnTower && myTower ? myTower.level * 0.025 : 0)) + Math.random() * 0.18;
            const aimY = targetEnemy.kind === 'hel_crow' ? targetEnemy.y - 4 : GROUND_Y - 10;
            fireArrow(w, v.x, arrowOriginY, targetEnemy.x + targetEnemy.vx * 0.22, aimY, arrowDmg);
          }
        }
        continue;
      }

      if (isEveningOrNight) {
        v.state = 'defending';
        moveToward(v, defensePostX, 56, dt);
        v.facing = v.side;
        continue;
      }

      // Finish returning swept coins to Banker if already carrying
      if (v.state === 'returning_coins' && v.carriedCoins > 0 && deliverCarriedCoinsToBanker(w, v, dt)) {
        continue;
      }

      // IDLE DAYTIME ARCHER TASK: Hunt & kill animals (animals spawn from trees!)
      let targetPrey = null;
      let preyScore = 440;
      for (const prey of w.wildlife) {
        const sameSide = (prey.x < getCenterX(w) ? -1 : 1) === v.side;
        const d = Math.abs(prey.x - v.x);
        const score = d + (sameSide ? 0 : 180);
        if (score < preyScore) {
          preyScore = score;
          targetPrey = prey;
        }
      }
      if (targetPrey) {
        const preyDist = Math.abs(targetPrey.x - v.x);
        v.state = 'hunting';
        if (preyDist > 96) {
          moveToward(v, targetPrey.x, 46, dt);
        } else {
          v.vx = 0;
          v.facing = targetPrey.x >= v.x ? 1 : -1;
          if (v.actionTimer <= 0) {
            v.actionTimer = 1.0;
            fireArrow(w, v.x, GROUND_Y - 14, targetPrey.x + targetPrey.vx * 0.18, GROUND_Y - 5, 10);
          }
        }
        continue;
      }

      // FALLBACK when no animals to hunt: collect dropped coins and bring to the Banker!
      if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;

      v.state = 'hunting';
      const patrolAnchor = defWall ? defWall.x + v.side * 55 : getCenterX(w) + v.side * 160;
      if (Math.abs(v.x - v.targetX) < 10 || v.actionTimer <= 0) {
        v.targetX = Math.max(380, Math.min(getWorldWidth(w) - 380, patrolAnchor + (Math.random() - 0.5) * 140));
        v.actionTimer = 3 + Math.random() * 3.5;
      }
      moveToward(v, v.targetX, 34, dt);
      continue;
    }

    // --- PRODUCER (Farmers: harvest farms; in Winter/Spring forage marked Berry Bushes; in Winter become river Fishermen!) ---
    if (v.role === 'producer') {
      if ((v.carriedResourceAmount ?? 0) > 0 && tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;
      if (isEveningOrNight) {
        v.state = 'fleeing';
        moveToward(v, getCenterX(w) + v.side * 55, 48, dt);
        continue;
      }

      const seasonMod = getSeasonModifiers(w.season);
      const coinDiffMult = getIslandCoinDifficultyMult(w.currentIsland);
      const isWinter = w.season === 'winter';

      // 1. In Winter & Spring, forage any player-ordered Berry Bushes first!
      if (seasonMod.hasBerries) {
        const sideScore = (wx: number) => ((wx < getCenterX(w) ? -1 : 1) === v.side ? 0 : 1200);
        const markedBush = (w.berryBushes ?? [])
          .filter((b) => b.marked && b.berries > 0)
          .sort((a, b) => sideScore(a.x) + Math.abs(a.x - v.x) - (sideScore(b.x) + Math.abs(b.x - v.x)))[0];

        if (markedBush) {
          v.state = 'foraging';
          v.targetId = markedBush.id;
          const standX = markedBush.x + ((v.id % 3) - 1) * 5;
          if (moveToward(v, standX, 46, dt)) {
            v.facing = markedBush.x >= v.x ? 1 : -1;
            markedBush.forageProgress += dt * (w.season === 'spring' ? 0.34 : 0.24);
            if (v.actionTimer <= 0) {
              v.actionTimer = 0.65;
              spawnBurst(w, markedBush.x, GROUND_Y - 8, 4, '#ff5c7a', 'leaf', 20);
            }
            if (markedBush.forageProgress >= 1) {
              markedBush.forageProgress = 0;
              markedBush.berries = Math.max(0, markedBush.berries - 1);
              markedBush.marked = false;
              v.targetId = null;
              const berryCoins = w.season === 'spring' ? 3 : 2;
              w.resources.food += 1;
              for (let c = 0; c < berryCoins; c++) {
                spawnCoin(
                  w,
                  markedBush.x,
                  GROUND_Y - 10,
                  ((c - (berryCoins - 1) / 2) * 18) + (Math.random() - 0.5) * 10,
                  -60 - Math.random() * 18,
                  false,
                  0.2
                );
              }
              sound.playCoinPickup(markedBush.x);
              spawnBurst(w, markedBush.x, GROUND_Y - 12, 10, '#ff6b8a', 'spark', 34);
            }
          }
          continue;
        }
      }

      // 2. WINTER: Zero farm production! Farmers become river Fishermen casting rods into the fjord (1 coin/fish)!
      if (isWinter) {
        const defWall = getOuterDefensiveWall(w, v.side);
        const maxReach = defWall ? Math.max(95, Math.abs(defWall.x - getCenterX(w)) - 24) : 185;
        const fishOffset = Math.min(maxReach, 110 + (v.id % 5) * 24);
        const fishX = getCenterX(w) + v.side * fishOffset;
        v.state = 'fishing';
        v.targetId = null;
        if (moveToward(v, fishX, 44, dt)) {
          v.facing = v.side;
          if (v.actionTimer <= 0) {
            v.actionTimer = 17 + (w.currentIsland - 1) * 2.5;
            w.resources.food += 1;
            spawnCoin(w, v.x + v.facing * 10, GROUND_Y - 4, -v.facing * 14, -56, false, 0.2);
            sound.playCoinPickup(v.x);
            spawnBurst(w, v.x + v.facing * 12, GROUND_Y + 3, 6, '#9be2ff', 'breath', 24);
          }
        }
        continue;
      }

      // 3. NON-WINTER (Summer / Autumn / Spring): Work assigned farms and store coins up to cap for the Banker!
      let myFarm = w.farms.find((f) => f.id === v.assignedFarmId && f.level >= 1) ?? null;
      if (!myFarm) {
        const preferred = w.farms.find(
          (f) => f.side === v.side && f.level >= 1 && countFarmersAssignedToFarm(w, f.id) < getFarmMaxFarmers(f.level)
        );
        const fallback = w.farms.find(
          (f) => f.level >= 1 && countFarmersAssignedToFarm(w, f.id) < getFarmMaxFarmers(f.level)
        );
        myFarm = preferred ?? fallback ?? null;
        v.assignedFarmId = myFarm ? myFarm.id : null;
      }

      if (!myFarm) {
        if (tryHaulDroppedResources(w, v, dt, isEveningOrNight)) continue;
        if (trySweepCoinsToBanker(w, v, dt, isEveningOrNight)) continue;
        // No farm built yet: cast fishing rod into river for 1 coin each
        const fishX = getCenterX(w) + v.side * (120 + (v.id % 4) * 22);
        v.state = 'fishing';
        if (moveToward(v, fishX, 44, dt)) {
          v.facing = v.side;
          if (v.actionTimer <= 0) {
            v.actionTimer = 15 + (w.currentIsland - 1) * 2;
            w.resources.food += 1;
            spawnCoin(w, v.x + v.facing * 10, GROUND_Y - 4, -v.facing * 14, -56, false, 0.2);
            sound.playCoinPickup(v.x);
            spawnBurst(w, v.x + v.facing * 12, GROUND_Y + 3, 5, '#89dcff', 'breath', 24);
          }
        }
        continue;
      }

      const workX = myFarm.x + ((v.id % 5) - 2) * 8;
      v.state = 'producing';
      if (moveToward(v, workX, 44, dt)) {
        const freyaSpeed = w.activeGod === 'freya' ? 1.5 : 1.0;
        const cap = getFarmStorageCap(myFarm.level);
        if (myFarm.storedCoins < cap) {
          myFarm.cropProgress += dt * (0.036 + myFarm.level * 0.016) * freyaSpeed * seasonMod.farm * coinDiffMult;
          if (myFarm.cropProgress >= 1) {
            myFarm.cropProgress = 0;
            const diffYield = getDifficultyConfig(w.difficulty).resourceYieldMult;
            const foodGain = Math.max(1, Math.round(myFarm.level * seasonMod.farm * diffYield));
            const coinGain = Math.max(1, Math.round(myFarm.level * 0.7 * seasonMod.farm * coinDiffMult * diffYield));
            w.resources.food += foodGain;
            myFarm.storedFood = Math.min(cap, myFarm.storedFood + foodGain);
            myFarm.storedCoins = Math.min(cap, myFarm.storedCoins + coinGain);
            sound.playCoinPickup(myFarm.x);
            spawnBurst(w, myFarm.x, GROUND_Y - 12, 8, '#f7d265', 'spark', 32);
          }
        }
      }
    }
  }
}

function handleEnemyKilled(w: WorldState, e: Enemy): void {
  const monarch = w.monarchs[0];
  if (e.stolenLoot === 'crown' && monarch) {
    monarch.crownStolenByEnemyId = null;
    monarch.crownX = e.x;
    monarch.crownY = GROUND_Y - 16;
    monarch.crownVx = (Math.random() - 0.5) * 40;
    monarch.crownVy = -80;
    monarch.crownGrounded = false;
  } else if (e.stolenLoot === 'coin' || Math.random() < 0.4) {
    spawnCoin(w, e.x, Math.min(GROUND_Y - 8, e.y - 8), (Math.random() - 0.5) * 35, -62, false, 0.25);
  }
  w.stats.draugrSlain += 1;
  spawnBurst(w, e.x, e.y - 12, 12, '#64e8ff', 'shadow', 54);
  const idx = w.enemies.indexOf(e);
  if (idx >= 0) w.enemies.splice(idx, 1);
}

function fireArrow(
  w: WorldState,
  fromX: number,
  fromY: number,
  targetX: number,
  targetY: number,
  damage: number
): void {
  const dx = targetX - fromX;
  const dist = Math.max(20, Math.abs(dx));
  const flightTime = Math.min(0.85, Math.max(0.24, dist / 215));
  const gravity = 280;
  const vx = dx / flightTime;
  const vy = (targetY - fromY - 0.5 * gravity * flightTime * flightTime) / flightTime;

  w.arrows.push({
    id: uid(w),
    x: fromX,
    y: fromY,
    vx,
    vy,
    damage,
    alive: true,
    stuckTimer: 0,
  });
  sound.playBowShot(fromX);
}

function updateEnemies(w: WorldState, dt: number): void {
  const monarch = w.monarchs[0];

  for (let i = w.enemies.length - 1; i >= 0; i--) {
    const e = w.enemies[i];
    if (!e) continue;
    e.animTime += dt * (e.kind === 'frost_troll' ? 5.5 : e.kind === 'wolf_wraith' ? 14 : 10);
    e.attackCooldown = Math.max(0, e.attackCooldown - dt);
    e.hitFlash = Math.max(0, e.hitFlash - dt);

    if (e.frozenTimer > 0) {
      e.frozenTimer = Math.max(0, e.frozenTimer - dt);
      e.vx = 0;
      continue;
    }

    if (e.stunTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      e.vx = 0;
      continue;
    }

    const homePortal = w.portals.find((p) => p.side === e.side);
    const homeX = homePortal ? homePortal.x : e.side === -1 ? 200 : getWorldWidth(w) - 200;

    if (e.retreating) {
      const speed = e.kind === 'frost_troll' ? 34 : e.kind === 'hel_crow' ? 76 : 68;
      if (e.stolenLoot === 'crown' && monarch) {
        monarch.crownX = e.x;
        monarch.crownY = e.y - 19;
      }
      if (moveToward(e, homeX, speed, dt)) {
        if (e.stolenLoot === 'crown') {
          w.mode = 'gameover';
          sound.playCrownKnock();
        }
        w.enemies.splice(i, 1);
      }
      continue;
    }

    // Aerial Hel Crow hovers above ground & swoops at archers/monarch!
    if (e.kind === 'hel_crow') {
      e.y = GROUND_Y - 38 + Math.sin(w.elapsed * 5 + e.id) * 5;
      moveToward(e, getCenterX(w), 62, dt);
      if (monarch && monarch.hurtCooldown <= 0 && Math.abs(e.x - monarch.x) < 16) {
        monarch.hurtCooldown = 1.1;
        w.screenShake = 0.2;
        if (monarch.coins > 0) {
          monarch.coins -= 1;
          w.resources.gold = monarch.coins;
          e.stolenLoot = 'coin';
          e.retreating = true;
          sound.playHit(e.x);
        } else if (monarch.hasCrown) {
          if (monarch.crownShieldReady) {
            monarch.crownShieldReady = false;
            e.retreating = true;
            sound.playBuildComplete(monarch.x);
            spawnBurst(w, monarch.x, GROUND_Y - 22, 16, '#84e8ff', 'spark', 54);
          } else {
            monarch.hasCrown = false;
            monarch.crownX = monarch.x;
            monarch.crownY = GROUND_Y - 22;
            monarch.crownVx = (Math.random() - 0.5) * 60;
            monarch.crownVy = -100;
            monarch.crownGrounded = false;
            sound.playCrownKnock();
          }
        }
      }
      continue;
    }

    const looseCoin = w.coins.find((c) => c.grounded && Math.abs(c.x - e.x) < 18);
    if (looseCoin && (e.kind === 'draugr' || e.kind === 'wolf_wraith')) {
      const idx = w.coins.indexOf(looseCoin);
      if (idx >= 0) w.coins.splice(idx, 1);
      e.stolenLoot = 'coin';
      e.retreating = true;
      sound.playCoinPickup(e.x);
      continue;
    }

    if (
      monarch &&
      !monarch.hasCrown &&
      monarch.crownStolenByEnemyId === null &&
      Math.abs(e.x - monarch.crownX) < 16
    ) {
      e.stolenLoot = 'crown';
      e.retreating = true;
      monarch.crownStolenByEnemyId = e.id;
      sound.playCrownKnock();
      continue;
    }

    const enemyDmgScale = getHordeStrengthMult(w).dmg;

    const blockingWarrior = w.villagers.find(
      (v) =>
        (v.role === 'warrior' || v.role === 'spearman') &&
        v.state !== 'embarked' &&
        v.state !== 'tribute_ascending' &&
        Math.abs(v.x - e.x) < 16
    );
    if (blockingWarrior) {
      e.vx = 0;
      e.facing = blockingWarrior.x >= e.x ? 1 : -1;
      if (e.attackCooldown <= 0) {
        e.attackCooldown = e.kind === 'frost_troll' ? 1.3 : 0.9;
        const baseDmg = e.kind === 'frost_troll' ? 24 : e.kind === 'draugr_brute' ? 14 : 7;
        blockingWarrior.hp -= Math.round(baseDmg * enemyDmgScale);
        sound.playHit(blockingWarrior.x);
        spawnBurst(w, blockingWarrior.x, GROUND_Y - 12, 4, '#d9e3ed', 'spark', 26);
        if (blockingWarrior.hp <= 0) {
          blockingWarrior.role = 'peasant';
          blockingWarrior.hp = 20;
          blockingWarrior.maxHp = 20;
          e.stolenLoot = 'coin';
          e.retreating = true;
        }
      }
      continue;
    }

    const dirToCenter: 1 | -1 = e.x < getCenterX(w) ? 1 : -1;
    let blockingWall: Wall | null = null;
    for (const wall of w.walls) {
      if (wall.level <= 0 || wall.destroyed || wall.hp <= 0) continue;
      const dist = (wall.x - e.x) * dirToCenter;
      if (dist > 0 && dist < 16) {
        blockingWall = wall;
        break;
      }
    }

    if (blockingWall) {
      e.vx = 0;
      e.facing = dirToCenter;
      if (e.attackCooldown <= 0) {
        e.attackCooldown = e.kind === 'frost_troll' ? 1.4 : e.kind === 'draugr_brute' ? 1.1 : 0.85;
        const baseDmg = e.kind === 'frost_troll' ? 32 : e.kind === 'draugr_brute' ? 18 : 8;
        let incomingDmg = Math.round(baseDmg * enemyDmgScale);
        if ((blockingWall.extraShieldHp ?? 0) > 0) {
          const absorbed = Math.min(blockingWall.extraShieldHp ?? 0, incomingDmg);
          blockingWall.extraShieldHp = Math.max(0, (blockingWall.extraShieldHp ?? 0) - absorbed);
          incomingDmg -= absorbed;
          spawnBurst(w, blockingWall.x - dirToCenter * 6, GROUND_Y - 16, 6, '#7ef5ff', 'spark', 38);
          if ((blockingWall.extraShieldHp ?? 0) <= 0) {
            blockingWall.extraShieldMaxHp = 0;
            spawnBurst(w, blockingWall.x, GROUND_Y - 18, 14, '#7ef5ff', 'spark', 52);
          }
        }
        if (incomingDmg > 0) {
          blockingWall.hp -= incomingDmg;
          spawnBurst(w, blockingWall.x - dirToCenter * 4, GROUND_Y - 14, 5, '#c48f58', 'wood', 32);
        }
        blockingWall.hitFlash = 0.14;
        sound.playHit(blockingWall.x);
        if (blockingWall.hp <= 0) {
          blockingWall.hp = 0;
          if (!blockingWall.spectralNightShield) {
            blockingWall.previousLevel = Math.max(1, blockingWall.level);
          }
          blockingWall.level = 0;
          blockingWall.destroyed = blockingWall.previousLevel > 0;
          blockingWall.spectralNightShield = false;
          blockingWall.extraShieldHp = 0;
          blockingWall.extraShieldMaxHp = 0;
          blockingWall.maxHp = 0;
          w.screenShake = 0.25;
          spawnBurst(w, blockingWall.x, GROUND_Y - 16, 16, '#b57b42', 'wood', 58);
        }
      }
      continue;
    }

    // Archer Towers also block & absorb damage if outer wall fell!
    let blockingTower: ArcherTower | null = null;
    for (const tw of w.towers) {
      if (tw.level <= 0 || tw.destroyed || tw.hp <= 0) continue;
      const dist = (tw.x - e.x) * dirToCenter;
      if (dist > 0 && dist < 16) {
        blockingTower = tw;
        break;
      }
    }

    if (blockingTower) {
      e.vx = 0;
      e.facing = dirToCenter;
      if (e.attackCooldown <= 0) {
        e.attackCooldown = e.kind === 'frost_troll' ? 1.4 : e.kind === 'draugr_brute' ? 1.1 : 0.85;
        const baseDmg = e.kind === 'frost_troll' ? 30 : e.kind === 'draugr_brute' ? 16 : 7;
        blockingTower.hp -= Math.round(baseDmg * enemyDmgScale);
        blockingTower.hitFlash = 0.14;
        sound.playHit(blockingTower.x);
        spawnBurst(w, blockingTower.x - dirToCenter * 4, GROUND_Y - 16, 5, '#c48f58', 'wood', 30);
        if (blockingTower.hp <= 0) {
          blockingTower.hp = 0;
          blockingTower.previousLevel = Math.max(1, blockingTower.level);
          blockingTower.level = 0;
          blockingTower.destroyed = true;
          blockingTower.maxHp = 0;
          for (const v of w.villagers) {
            if (v.assignedTowerId === blockingTower.id) v.assignedTowerId = null;
          }
          w.screenShake = 0.25;
          spawnBurst(w, blockingTower.x, GROUND_Y - 18, 16, '#b57b42', 'wood', 58);
        }
      }
      continue;
    }

    if (monarch && monarch.flyY <= 18 && monarch.hurtCooldown <= 0 && Math.abs(e.x - monarch.x) < 15) {
      monarch.hurtCooldown = 1.05;
      w.screenShake = 0.22;
      if (monarch.coins > 0) {
        monarch.coins -= 1;
        w.resources.gold = monarch.coins;
        e.stolenLoot = 'coin';
        e.retreating = true;
        sound.playHit(monarch.x);
        spawnBurst(w, monarch.x, GROUND_Y - 16, 8, '#f7d265', 'spark', 46);
      } else if (monarch.hasCrown) {
        if (monarch.crownShieldReady) {
          monarch.crownShieldReady = false;
          e.retreating = true;
          sound.playBuildComplete(monarch.x);
          spawnBurst(w, monarch.x, GROUND_Y - 22, 16, '#84e8ff', 'spark', 54);
        } else {
          monarch.hasCrown = false;
          monarch.crownX = monarch.x;
          monarch.crownY = GROUND_Y - 22;
          monarch.crownVx = -dirToCenter * 52;
          monarch.crownVy = -105;
          monarch.crownGrounded = false;
          sound.playCrownKnock();
          spawnBurst(w, monarch.x, GROUND_Y - 22, 14, '#ffe169', 'spark', 58);
        }
      }
      continue;
    }

    for (const v of w.villagers) {
      if (
        v.role === 'wanderer' ||
        v.role === 'warrior' ||
        v.role === 'spearman' ||
        v.state === 'embarked' ||
        v.state === 'tribute_ascending'
      )
        continue;
      // Archers perched atop a standing tower are safe from ground melee!
      if (v.role === 'archer' && v.assignedTowerId) {
        const tw = w.towers.find((item) => item.id === v.assignedTowerId && item.level > 0 && !item.destroyed);
        if (tw && Math.abs(v.x - tw.x) < 12) continue;
      }
      if (Math.abs(v.x - e.x) < 12 && e.attackCooldown <= 0) {
        e.attackCooldown = 1.0;
        if (v.role === 'archer' || v.role === 'builder' || v.role === 'producer') {
          v.role = 'peasant';
          v.assignedFarmId = null;
          v.assignedTowerId = null;
          v.assaultPortalId = null;
          e.stolenLoot = 'coin';
          e.retreating = true;
          sound.playHit(v.x);
          spawnBurst(w, v.x, GROUND_Y - 12, 8, '#7cf7ff', 'shadow', 36);
        }
        break;
      }
    }

    const speedMap: Record<EnemyKind, number> = {
      draugr: 48,
      wolf_wraith: 70,
      draugr_brute: 32,
      hel_crow: 60,
      frost_troll: 24,
    };
    const enemySpd = speedMap[e.kind] * getHordeStrengthMult(w).speed;
    moveToward(e, getCenterX(w), enemySpd, dt);
  }
}

function updateArrows(w: WorldState, dt: number): void {
  for (let i = w.arrows.length - 1; i >= 0; i--) {
    const a = w.arrows[i];
    if (!a.alive) {
      a.stuckTimer -= dt;
      if (a.stuckTimer <= 0) w.arrows.splice(i, 1);
      continue;
    }

    a.vy += 280 * dt;
    a.x += a.vx * dt;
    a.y += a.vy * dt;

    let hit = false;
    for (let j = w.enemies.length - 1; j >= 0; j--) {
      const e = w.enemies[j];
      const hitH = e.kind === 'frost_troll' ? 32 : e.kind === 'draugr_brute' ? 24 : 18;
      const topY = e.kind === 'hel_crow' ? e.y - 12 : e.y - hitH;
      const botY = e.kind === 'hel_crow' ? e.y + 8 : e.y;
      if (Math.abs(a.x - e.x) < (e.kind === 'frost_troll' ? 14 : 10) && a.y >= topY && a.y <= botY) {
        e.hp -= a.damage;
        e.hitFlash = 0.14;
        sound.playHit(a.x);
        spawnBurst(w, a.x, a.y, 6, '#6bf3ff', 'shadow', 42);
        if (e.hp <= 0) handleEnemyKilled(w, e);
        w.arrows.splice(i, 1);
        hit = true;
        break;
      }
    }
    if (hit) continue;

    // Arrows fired by Assault Companies can strike & destroy Enemy Portals!
    for (const portal of w.portals) {
      if (portal.destroyed) continue;
      if (Math.abs(a.x - portal.x) < 18 && a.y >= GROUND_Y - 46 && a.y <= GROUND_Y) {
        sound.playHit(a.x);
        spawnBurst(w, a.x, a.y, 6, '#7ef5ff', 'spark', 38);
        damagePortal(w, portal, a.damage);
        w.arrows.splice(i, 1);
        hit = true;
        break;
      }
    }
    if (hit) continue;

    for (let j = w.wildlife.length - 1; j >= 0; j--) {
      const prey = w.wildlife[j];
      if (Math.abs(a.x - prey.x) < 9 && a.y >= GROUND_Y - 14 && a.y <= GROUND_Y) {
        prey.hp -= a.damage;
        sound.playHit(prey.x);
        sound.playAnimalSound(prey.kind, 'hit', prey.x);
        if (prey.hp <= 0) {
          const dropCount = prey.kind === 'deer' ? 2 : 1;
          w.resources.food += dropCount;
          for (let c = 0; c < dropCount; c++) {
            spawnCoin(w, prey.x, GROUND_Y - 8, (Math.random() - 0.5) * 40, -65 - Math.random() * 20, false, 0.2);
          }
          spawnBurst(w, prey.x, GROUND_Y - 6, 8, '#e8dbc6', 'breath', 30);
          w.wildlife.splice(j, 1);
        }
        w.arrows.splice(i, 1);
        hit = true;
        break;
      }
    }
    if (hit) continue;

    if (a.y >= GROUND_Y) {
      a.y = GROUND_Y;
      a.alive = false;
      a.stuckTimer = 1.6;
    }
  }
}

function updateCoins(w: WorldState, dt: number): void {
  for (let i = w.coins.length - 1; i >= 0; i--) {
    const c = w.coins[i];
    c.age += dt;
    c.pickupDelay = Math.max(0, c.pickupDelay - dt);

    if (!c.grounded) {
      c.vy += 290 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      if (c.y >= GROUND_Y - 2) {
        c.y = GROUND_Y - 2;
        c.vy *= -0.38;
        c.vx *= 0.62;
        if (Math.abs(c.vy) < 16) {
          c.vy = 0;
          c.vx = 0;
          c.grounded = true;
        }
      }
    }

    if (c.pickupDelay <= 0 && Math.abs(GROUND_Y - c.y) < 22) {
      // Dismounted Builder Elder collects nearby dropped coins from the Monarch to act as Gerente de Obras!
      const builderElder = (w.elders ?? []).find(
        (e) => e.id === 'builder_elder' && e.rescued && e.state === 'walking' && (e.managerCoins ?? 0) < 30
      );
      if (builderElder && c.fromMonarch && Math.abs(builderElder.x - c.x) < 22) {
        builderElder.managerCoins = (builderElder.managerCoins ?? 0) + 1;
        builderElder.managerBubbleText = `+1 (${builderElder.managerCoins})`;
        builderElder.managerBubbleTimer = 1.6;
        sound.playCoinPickup(c.x);
        spawnBurst(w, builderElder.x, GROUND_Y - 16, 6, '#84e8ff', 'spark', 28);
        w.coins.splice(i, 1);
        continue;
      }

      const wandererClaimed =
        c.fromMonarch &&
        c.age < 5 &&
        w.villagers.some((v) => v.role === 'wanderer' && Math.abs(v.x - c.x) < 95);
      const builderElderClaimed =
        c.fromMonarch &&
        c.age < 4 &&
        Boolean(builderElder && Math.abs(builderElder.x - c.x) < 62);
      if (!wandererClaimed && !builderElderClaimed) {
        let picked = false;
        for (let mi = 0; mi < w.monarchs.length; mi++) {
          const m = w.monarchs[mi];
          if (m.coins < m.maxCoins && Math.abs(m.x - c.x) < 16) {
            m.coins += 1;
            if (mi === 0) w.resources.gold = m.coins;
            sound.playCoinPickup(c.x);
            spawnBurst(w, c.x, c.y - 4, 4, '#ffe169', 'spark', 25);
            w.coins.splice(i, 1);
            picked = true;
            break;
          }
        }
        if (picked) continue;
      }
    }

    if (c.age > 90) w.coins.splice(i, 1);
  }
}

function updateDroppedResources(w: WorldState, dt: number): void {
  const drops = w.droppedResources;
  if (!drops || drops.length === 0) return;
  const maxX = getWorldWidth(w) - 18;

  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.age += dt;

    if (!d.grounded) {
      d.vy += 290 * dt;
      d.x = Math.max(18, Math.min(maxX, d.x + d.vx * dt));
      d.y += d.vy * dt;
      if (d.y >= GROUND_Y - 2) {
        d.y = GROUND_Y - 2;
        d.vy *= -0.34;
        d.vx *= 0.58;
        if (Math.abs(d.vy) < 16) {
          d.vy = 0;
          d.vx = 0;
          d.grounded = true;
        }
      }
    }

    // Release stale claims if the claiming subject died, became a wanderer, or moved onto another job
    if (d.claimedById !== null) {
      const claimer = w.villagers.find((v) => v.id === d.claimedById);
      if (!claimer || claimer.role === 'wanderer' || claimer.state !== 'seeking_coin') {
        d.claimedById = null;
      }
    }

    // Keep dropped resources on the ground generously (up to 10 minutes) so workers have plenty of time to haul them
    if (d.age > 600) {
      drops.splice(i, 1);
    }
  }
}

function updateWildlife(w: WorldState, dt: number): void {
  // New animals depend on standing trees to spawn and scale with the active season!
  const standingTrees = w.trees.filter((tr) => !tr.chopped);
  const seasonAnimalMult = getSeasonModifiers(w.season).animal;
  const maxWildlife =
    standingTrees.length > 0
      ? Math.min(10, Math.max(w.season === 'winter' ? 1 : 2, Math.round(Math.ceil(standingTrees.length / 2) * seasonAnimalMult)))
      : 0;
  const spawnRate = 0.45 * seasonAnimalMult * getIslandCoinDifficultyMult(w.currentIsland) * getDifficultyConfig(w.difficulty).regrowthSpeedMult;
  if (!w.isNight && standingTrees.length > 0 && w.wildlife.length < maxWildlife && Math.random() < dt * spawnRate) {
    const homeTree = standingTrees[Math.floor(Math.random() * standingTrees.length)];
    const spawnX = Math.max(320, Math.min(getWorldWidth(w) - 320, homeTree.x + (Math.random() - 0.5) * 30));
    const isDeer = (homeTree.size === 'large' || Math.abs(spawnX - getCenterX(w)) > 290) && Math.random() < 0.38;
    w.wildlife.push({
      id: uid(w),
      kind: isDeer ? 'deer' : 'rabbit',
      x: spawnX,
      y: GROUND_Y,
      vx: 0,
      facing: Math.random() > 0.5 ? 1 : -1,
      hp: isDeer ? 16 : 8,
      aiTimer: 1 + Math.random() * 2,
      animTime: 0,
    });
    spawnBurst(w, spawnX, GROUND_Y - 8, 4, '#79a86b', 'leaf', 18);
  }

  const cx = getCenterX(w);
  for (const prey of w.wildlife) {
    prey.animTime += dt * (Math.abs(prey.vx) > 2 ? 9 : 2);
    prey.aiTimer -= dt;
    if (prey.charmed) {
      // Charmed by Ancião das Feras: run directly into the kingdom hunting grounds!
      const goalX = cx + (prey.id % 2 === 0 ? -72 : 72);
      const dx = goalX - prey.x;
      if (Math.abs(dx) > 28) {
        prey.facing = dx >= 0 ? 1 : -1;
        prey.vx = prey.facing * (prey.kind === 'deer' ? 36 : 28);
      } else {
        prey.vx = 0;
        if (prey.aiTimer <= 0) prey.charmed = false;
      }
    } else if (prey.aiTimer <= 0) {
      prey.aiTimer = 1.4 + Math.random() * 2.8;
      if (Math.random() < 0.55) {
        prey.facing = Math.random() > 0.5 ? 1 : -1;
        prey.vx = prey.facing * (prey.kind === 'deer' ? 24 : 18);
      } else {
        prey.vx = 0;
      }
    }
    if (Math.abs(prey.vx) > 8 && Math.random() < dt * (prey.kind === 'deer' ? 0.55 : 0.45)) {
      sound.playAnimalSound(prey.kind, 'move', prey.x);
    }
    prey.x += prey.vx * dt;
    prey.x = Math.max(320, Math.min(getWorldWidth(w) - 320, prey.x));
  }
}

function updateParticlesAndAmbience(w: WorldState, dt: number): void {
  if (w.hall.level >= 1 && Math.random() < dt * 9) {
    spawnParticle(w, {
      x: w.hall.x + (Math.random() - 0.5) * 10,
      y: GROUND_Y - 12,
      vx: (Math.random() - 0.5) * 12,
      vy: -16 - Math.random() * 18,
      size: 1,
      color: Math.random() > 0.4 ? '#ffae42' : '#ffdf78',
      alpha: 0.9,
      life: 0.8 + Math.random() * 0.6,
      maxLife: 1.4,
      kind: 'ember',
    });
  }

  for (const portal of w.portals) {
    if (portal.destroyed) continue;
    if (Math.random() < dt * (w.isNight ? 9 : 3)) {
      spawnParticle(w, {
        x: portal.x + (Math.random() - 0.5) * 16,
        y: GROUND_Y - 10 - Math.random() * 28,
        vx: (Math.random() - 0.5) * 14,
        vy: -8 - Math.random() * 16,
        size: Math.random() > 0.6 ? 2 : 1,
        color: Math.random() > 0.4 ? '#6bf3ff' : '#c06bff',
        alpha: 0.85,
        life: 0.7 + Math.random() * 0.5,
        maxLife: 1.2,
        kind: 'shadow',
      });
    }
  }

  const snowW = w.viewWidth || 480;
  const snowH = getGroundScreenY(snowW, w.viewHeight || 270);
  for (let i = w.particles.length - 1; i >= 0; i--) {
    const p = w.particles[i];
    if (p.kind === 'snow') {
      p.x += (p.vx + Math.sin(w.elapsed * 1.4 + i) * 5) * dt;
      p.y += p.vy * dt;
      if (p.y > snowH) {
        p.y = -2;
        p.x = Math.random() * snowW;
      }
      if (p.x < 0) p.x += snowW;
      if (p.x > snowW) p.x -= snowW;
      continue;
    }

    p.life -= dt;
    if (p.life <= 0) {
      w.particles.splice(i, 1);
      continue;
    }

    if (p.kind === 'wood' || p.kind === 'leaf' || p.kind === 'stone') p.vy += 170 * dt;
    else if (p.kind === 'spark') p.vy += 120 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'stone' && p.y + p.size >= GROUND_Y) {
      p.y = GROUND_Y - p.size;
      if (Math.abs(p.vy) > 22) {
        p.vy = -p.vy * 0.34;
        p.vx *= 0.58;
      } else {
        p.vy = 0;
        p.vx *= 0.72;
      }
    }
    p.alpha = Math.max(0, p.life / p.maxLife);
  }

  for (const tr of w.trees) tr.hitShake = Math.max(0, tr.hitShake - dt);
  for (const r of w.rocks) r.hitShake = Math.max(0, r.hitShake - dt);
  for (const wall of w.walls) wall.hitFlash = Math.max(0, wall.hitFlash - dt);
  for (const tw of w.towers) tw.hitFlash = Math.max(0, tw.hitFlash - dt);
}

function updateFireTrailsAndLightning(w: WorldState, dt: number): void {
  for (let i = w.fireTrails.length - 1; i >= 0; i--) {
    const f = w.fireTrails[i];
    f.life -= dt;
    if (f.life <= 0) {
      w.fireTrails.splice(i, 1);
      continue;
    }
    if (Math.random() < dt * 8) {
      spawnParticle(w, {
        x: f.x + (Math.random() - 0.5) * 10,
        y: GROUND_Y - 3,
        vx: (Math.random() - 0.5) * 10,
        vy: -14 - Math.random() * 14,
        size: 1,
        color: Math.random() > 0.4 ? '#ff7d38' : '#ffe066',
        alpha: 0.9,
        life: 0.35,
        maxLife: 0.35,
        kind: 'ember',
      });
    }
    // Ground enemies walking over fire trail burn!
    for (let j = w.enemies.length - 1; j >= 0; j--) {
      const e = w.enemies[j];
      if (e.kind === 'hel_crow') continue;
      if (Math.abs(e.x - f.x) < 14) {
        e.hp -= 12 * dt;
        e.hitFlash = Math.max(e.hitFlash, 0.08);
        if (e.hp <= 0) handleEnemyKilled(w, e);
      }
    }
  }

  for (let i = w.lightningBolts.length - 1; i >= 0; i--) {
    w.lightningBolts[i].life -= dt;
    if (w.lightningBolts[i].life <= 0) {
      w.lightningBolts.splice(i, 1);
    }
  }
}

export function getTutorialTargetX(w: WorldState): number {
  const tut = w.tutorial;
  if (!tut) return getCenterX(w);
  if (tut.step === 'light_fire') return w.hall.x;
  if (tut.step === 'recruit_wanderers') {
    // Point to the nearest vagrant camp that still has wanderers (closest is getCenterX(w) - 425)
    const campWithWanderer = w.camps
      .filter((c) => w.villagers.some((v) => v.role === 'wanderer' && Math.abs(v.x - c.x) < 95))
      .sort((a, b) => Math.abs(a.x - getCenterX(w)) - Math.abs(b.x - getCenterX(w)))[0];
    return campWithWanderer ? campWithWanderer.x : (w.camps[0]?.x ?? getCenterX(w) - 425);
  }
  if (tut.step === 'buy_hammer') {
    return w.shops.find((s) => s.kind === 'hammer')?.x ?? getCenterX(w) + 80;
  }
  if (tut.step === 'build_right_wall') {
    return w.walls.find((wall) => wall.side === 1 && wall.tier === 'inner')?.x ?? getCenterX(w) + 270;
  }
  if (tut.step === 'build_left_wall') {
    return w.walls.find((wall) => wall.side === -1 && wall.tier === 'inner')?.x ?? getCenterX(w) - 270;
  }
  if (tut.step === 'buy_bow') {
    return w.shops.find((s) => s.kind === 'bow')?.x ?? getCenterX(w) - 80;
  }
  if (tut.step === 'order_villager') {
    const hired =
      w.villagers.find((v) => v.role === 'archer' && v.state !== 'embarked') ??
      w.villagers.find((v) => v.role !== 'wanderer' && v.state !== 'embarked');
    return hired ? hired.x : getCenterX(w);
  }
  return w.boat.x;
}

export const SPIRIT_AUTO_TEACH_INTERVAL = 5 * 60; // 5 minutes (300s) of active gameplay

export function getSpiritButtonScreenPos(_viewW: number, viewH: number): { x: number; y: number } {
  const s = getButtonScale();
  const pad = Math.round(11 * s + 7);
  return {
    x: pad,
    y: Math.round(Math.max(180, viewH) - pad),
  };
}

export function getSpiritButtonWorldPos(w: WorldState): { x: number; y: number } {
  const vw = Math.max(200, Math.round(w.viewWidth || LOGICAL_WIDTH));
  const vh = Math.max(180, Math.round(w.viewHeight || LOGICAL_HEIGHT));
  const worldOffsetY = getGroundScreenY(vw, vh) - GROUND_Y;
  const m = w.monarchs[0];
  const camX = m ? m.cameraX : Math.max(0, getCenterX(w) - vw / 2);
  const btn = getSpiritButtonScreenPos(vw, vh);
  return {
    x: camX + btn.x,
    y: btn.y - worldOffsetY,
  };
}

export function ensureSpiritAdvisor(w: WorldState): SpiritAdvisorState {
  if (!w.spiritAdvisor) {
    const btnPos = getSpiritButtonWorldPos(w);
    w.spiritAdvisor = {
      phase: 'docked',
      topic: null,
      message: '',
      targetX: getCenterX(w),
      spiritX: btnPos.x,
      spiritY: btnPos.y,
      spiritFacing: 1,
      spiritAlpha: 0,
      animProgress: 0,
      baseline: null,
      autoTeachTimer: 0,
      learnedTopics: {},
      activeTimer: 0,
      completedTimer: 0,
      manualSummon: false,
    };
  }
  return w.spiritAdvisor;
}

export function skipTutorial(w: WorldState): void {
  if (!w.tutorial || !w.tutorial.active) return;
  if (w.tutorial.returningToButton) return;
  w.tutorial.returningToButton = true;
  w.tutorial.returnProgress = 0;
  w.hasOrderedVillager = true;
  sound.playCoinDrop();
  spawnBurst(w, w.tutorial.spiritX, w.tutorial.spiritY, 12, '#7ef5ff', 'spark', 42);
}

function updateTutorial(w: WorldState, dt: number): void {
  const tut = w.tutorial;
  if (!tut || !tut.active) return;

  const m = w.monarchs[0];
  if (!m) return;

  // Handle graceful fly-back into the bottom-right blue button (on skip or farewell finish!)
  if (tut.returningToButton) {
    const btnPos = getSpiritButtonWorldPos(w);
    tut.returnProgress = Math.min(1, (tut.returnProgress ?? 0) + dt * 2.1);
    const p = tut.returnProgress;
    const ease = p * p * (3 - 2 * p);
    tut.spiritX += (btnPos.x - tut.spiritX) * Math.min(1, dt * (7 + ease * 10));
    tut.spiritY += (btnPos.y - tut.spiritY) * Math.min(1, dt * (7 + ease * 10));
    tut.spiritFacing = btnPos.x >= tut.spiritX ? 1 : -1;
    tut.spiritAlpha = Math.max(0.05, 1 - ease * 0.92);
    if (Math.random() < dt * 18) {
      spawnParticle(w, {
        x: tut.spiritX,
        y: tut.spiritY,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        size: 1.5,
        color: '#7ef5ff',
        alpha: 0.9,
        life: 0.4,
        maxLife: 0.4,
        kind: 'spark',
      });
    }
    if (p >= 1) {
      spawnBurst(w, btnPos.x, btnPos.y, 16, '#7ef5ff', 'spark', 46);
      tut.active = false;
      tut.returningToButton = false;
      markTutorialCompleted();
      saveCampaign(w);
    }
    return;
  }

  // Tutorial rule: NO enemies on the map during the first-playthrough tutorial!
  if (w.enemies.length > 0) w.enemies = [];
  if (w.timeOfDay > 0.34) w.timeOfDay = 0.34;
  w.isNight = false;

  const hammerShop = w.shops.find((s) => s.kind === 'hammer');
  const bowShop = w.shops.find((s) => s.kind === 'bow');
  const rightWall = w.walls.find((wall) => wall.side === 1 && wall.tier === 'inner');
  const leftWall = w.walls.find((wall) => wall.side === -1 && wall.tier === 'inner');

  // Step progression checks
  if (tut.step === 'light_fire' && w.hall.level >= 1) {
    tut.step = 'recruit_wanderers';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 12, '#7ef5ff', 'spark', 45);
  } else if (tut.step === 'recruit_wanderers' && w.stats.villagersRecruited >= 2) {
    tut.step = 'buy_hammer';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 12, '#7ef5ff', 'spark', 45);
  } else if (
    tut.step === 'buy_hammer' &&
    ((hammerShop && hammerShop.stock >= 1) || w.villagers.some((v) => v.role === 'builder'))
  ) {
    tut.step = 'build_right_wall';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 12, '#7ef5ff', 'spark', 45);
  } else if (
    tut.step === 'build_right_wall' &&
    rightWall &&
    (rightWall.level >= 1 || rightWall.underConstruction)
  ) {
    tut.step = 'build_left_wall';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 12, '#7ef5ff', 'spark', 45);
  } else if (
    tut.step === 'build_left_wall' &&
    leftWall &&
    (leftWall.level >= 1 || leftWall.underConstruction)
  ) {
    tut.step = 'buy_bow';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 14, '#7ef5ff', 'spark', 50);
    // Guarantee player can forge the Bow even if they spent coins elsewhere during steps 1..5
    if (!tut.bowTributeGiven && m.coins < 2 && bowShop) {
      tut.bowTributeGiven = true;
      for (let i = 0; i < 2; i++) {
        spawnCoin(w, bowShop.x + (i === 0 ? -8 : 8), GROUND_Y - 12, (i === 0 ? -16 : 16), -62, false, 0.2);
      }
    }
  } else if (tut.step === 'buy_bow' && w.villagers.some((v) => v.role === 'archer')) {
    tut.step = 'order_villager';
    tut.fadeCycle = 0;
    sound.playCoinPickup();
    spawnBurst(w, tut.spiritX, tut.spiritY, 16, '#7ef5ff', 'spark', 55);
  } else if (tut.step === 'order_villager' && w.hasOrderedVillager) {
    tut.step = 'farewell';
    tut.farewellTimer = 6.5;
    tut.fadeCycle = 0;
    sound.playHorn(false);
    spawnBurst(w, tut.spiritX, tut.spiritY, 18, '#7ef5ff', 'spark', 60);
  } else if (tut.step === 'farewell') {
    tut.farewellTimer -= dt;
    if (tut.farewellTimer <= 0) {
      tut.returningToButton = true;
      tut.returnProgress = 0;
      return;
    }
  }

  // Initial emerge swoop directly out of the bottom-right blue button!
  if ((tut.emergingProgress ?? 1) < 1) {
    const btnPos = getSpiritButtonWorldPos(w);
    if ((tut.emergingProgress ?? 0) === 0) {
      tut.spiritX = btnPos.x;
      tut.spiritY = btnPos.y;
      spawnBurst(w, btnPos.x, btnPos.y, 14, '#7ef5ff', 'spark', 42);
    }
    tut.emergingProgress = Math.min(1, (tut.emergingProgress ?? 0) + dt * 1.8);
    const p = tut.emergingProgress;
    const ease = 1 - Math.pow(1 - p, 3);
    const goalX = m.x + 44;
    const goalY = GROUND_Y - 38;
    const arcLift = Math.sin(p * Math.PI) * 28;
    tut.spiritX = btnPos.x + (goalX - btnPos.x) * ease;
    tut.spiritY = btnPos.y + (goalY - btnPos.y) * ease - arcLift;
    tut.spiritAlpha = 0.25 + 0.7 * ease;
    tut.spiritFacing = goalX >= btnPos.x ? 1 : -1;
    return;
  }

  // Spirit floating position & ethereal vanish/reappear ahead of the horse!
  const targetX = getTutorialTargetX(w);
  const dxToTarget = targetX - m.x;
  const dirToTarget: 1 | -1 = dxToTarget >= 0 ? 1 : -1;
  const nearTarget = tut.step !== 'farewell' && Math.abs(dxToTarget) < 58;

  if (tut.step === 'farewell') {
    const desiredX = m.x + m.facing * 42;
    const desiredY = GROUND_Y - 46 + Math.sin(w.elapsed * 3.2) * 4;
    tut.spiritX += (desiredX - tut.spiritX) * Math.min(1, dt * 4.5);
    tut.spiritY += (desiredY - tut.spiritY) * Math.min(1, dt * 5);
    tut.spiritFacing = 1; // Pointing east toward the Drakkar & distant islands!
    tut.spiritAlpha = 0.92;
  } else if (nearTarget) {
    // Hover directly above the campfire / camp / tent / palisade!
    const desiredX = targetX;
    const desiredY = GROUND_Y - 48 + Math.sin(w.elapsed * 3.4) * 3.5;
    tut.spiritX += (desiredX - tut.spiritX) * Math.min(1, dt * 5.2);
    tut.spiritY += (desiredY - tut.spiritY) * Math.min(1, dt * 5.2);
    tut.spiritFacing = dirToTarget;
    tut.spiritAlpha += (0.94 - tut.spiritAlpha) * Math.min(1, dt * 5);
    tut.fadeCycle = 0;
  } else {
    // Sometimes vanishes briefly, and always reappears a few frames ahead of the horse pointing where to go!
    const prevCycle = tut.fadeCycle;
    tut.fadeCycle = (tut.fadeCycle + dt) % 8.4;
    const leadDir: 1 | -1 = Math.abs(m.vx) > 8 ? m.facing : dirToTarget;
    const desiredX = m.x + leadDir * 44;
    const desiredY = GROUND_Y - 38 + Math.sin(w.elapsed * 3.8) * 4;

    // Reappear right ahead of the horse when emerging from mist
    if (prevCycle < 7.5 && tut.fadeCycle >= 7.5) {
      tut.spiritX = desiredX;
      tut.spiritY = desiredY;
      spawnBurst(w, tut.spiritX, tut.spiritY, 8, '#7ef5ff', 'spark', 28);
    }

    const vanished = tut.fadeCycle >= 6.2 && tut.fadeCycle < 7.5;
    const targetAlpha = vanished ? 0 : 0.88;
    tut.spiritAlpha += (targetAlpha - tut.spiritAlpha) * Math.min(1, dt * 4.5);
    tut.spiritX += (desiredX - tut.spiritX) * Math.min(1, dt * 4.8);
    tut.spiritY += (desiredY - tut.spiritY) * Math.min(1, dt * 5.0);
    tut.spiritFacing = dirToTarget; // Finger ALWAYS points toward the target direction!
  }

  // Gentle drifting cyan spirit wisps
  if (tut.spiritAlpha > 0.35 && Math.random() < dt * 7) {
    spawnParticle(w, {
      x: tut.spiritX + (Math.random() - 0.5) * 10,
      y: tut.spiritY + 4 + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 8,
      vy: -8 - Math.random() * 10,
      size: 1,
      color: Math.random() > 0.4 ? '#7ef5ff' : '#d4fbff',
      alpha: tut.spiritAlpha * 0.8,
      life: 0.55,
      maxLife: 0.55,
      kind: 'spark',
    });
  }
}

// =========================================================================
// SMART CONTEXT-AWARE SPIRIT ADVISOR (ON-DEMAND + EVERY 5 MIN TEACHING)
// =========================================================================

function captureAdvisorBaseline(w: WorldState): SpiritAdvisorBaseline {
  const m = w.monarchs[0];
  return {
    wood: w.resources.wood,
    stone: w.resources.stone,
    iron: w.resources.iron,
    bankerBalance: w.banker.balance,
    monarchCoins: m ? m.coins : 0,
    hallLevel: w.hall.level,
    totalWallLevels: w.walls.reduce((sum, wall) => sum + wall.level + (wall.underConstruction ? 0.5 : 0), 0),
    brokenWalls: w.walls.filter((wall) => wall.destroyed).length,
    archers: w.villagers.filter((v) => v.role === 'archer').length,
    builders: w.villagers.filter((v) => v.role === 'builder').length,
    warriors: w.villagers.filter((v) => v.role === 'warrior').length,
    farmers: w.villagers.filter((v) => v.role === 'producer').length,
    wanderersRecruited: w.stats.villagersRecruited,
    farmsBuilt: w.farms.filter((f) => f.level > 0 || f.underConstruction).length,
    breweriesBuilt: w.camps.filter((c) => c.isBrewery || c.breweryUnderConstruction).length,
    beersStocked: w.camps.reduce((sum, c) => sum + (c.beerStock ?? 0), 0),
    boatProgress: w.boat.coinsPaid + w.boat.buildProgress * 10,
    boatBuilt: w.boat.built,
    boatCrew: w.boat.crewArchers + w.boat.crewWarriors + w.boat.crewBuilders + w.boat.crewProducers,
    sailPaid: w.boat.sailCoinsPaid,
    portalsLeft: w.portals.filter((p) => !p.destroyed).length,
    berryMarkedCount: (w.berryBushes ?? []).filter((b) => b.marked).length,
    treesMarked: w.trees.filter((tr) => tr.marked || tr.chopped).length,
    rocksMarked: w.rocks.filter((rk) => rk.marked || rk.mined).length,
    forgeBuilt: Boolean(w.forge?.built || w.forge?.underConstruction),
    towersBuilt: w.towers.filter((tw) => tw.level > 0 || tw.underConstruction).length,
  };
}

function syncNaturallyLearnedTopics(w: WorldState, adv: SpiritAdvisorState): void {
  const learned = adv.learnedTopics;
  const done = w.completedActionClasses ?? {};
  if (done.tree || w.trees.some((tr) => tr.chopped || tr.marked)) learned.cut_trees = true;
  if (done.rock || w.rocks.some((rk) => rk.mined || rk.marked)) learned.mine_stone = true;
  if (w.hall.level >= 2) learned.upgrade_hall = true;
  if (w.farms.some((f) => f.level > 0 || f.underConstruction)) learned.build_farm = true;
  if (w.banker.balance > 0) learned.deposit_banker = true;
  if (w.towers.some((tw) => tw.level > 0 || tw.underConstruction)) learned.build_tower = true;
  if (w.camps.some((c) => c.isBrewery || c.breweryUnderConstruction)) learned.build_brewery = true;
  if (w.camps.some((c) => (c.beerStock ?? 0) > 0)) learned.brew_beer = true;
  if ((w.berryBushes ?? []).some((b) => b.marked)) learned.winter_berries = true;
  if (w.forge?.built || w.forge?.underConstruction) learned.build_forge = true;
  if (w.boat.built || w.boat.underConstruction || w.boat.coinsPaid > 0) learned.build_boat = true;
  if (w.boat.bellRung || w.boat.crewArchers + w.boat.crewWarriors > 0) learned.board_boat = true;
  if (w.currentIsland >= 2) learned.sail_island = true;
  if (w.portals.some((p) => p.destroyed)) learned.attack_portal = true;
}

function findNearestByX<T extends { x: number }>(items: T[], refX: number): T | undefined {
  let best: T | undefined;
  let bestDist = Infinity;
  for (const item of items) {
    const d = Math.abs(item.x - refX);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  return best;
}

interface SpiritRecommendation {
  topic: SpiritAdviceTopic;
  targetX: number;
  message: string;
}

function selectBestSpiritAdvice(w: WorldState, mode: 'manual' | 'auto_5min'): SpiritRecommendation | null {
  const m = w.monarchs[0];
  if (!m) return null;
  const adv = ensureSpiritAdvisor(w);
  syncNaturallyLearnedTopics(w, adv);
  const learned = adv.learnedTopics;

  const archers = w.villagers.filter((v) => v.role === 'archer' && v.state !== 'embarked').length;
  const builders = w.villagers.filter((v) => v.role === 'builder' && v.state !== 'embarked').length;
  const warriors = w.villagers.filter((v) => v.role === 'warrior' && v.state !== 'embarked').length;
  const farmers = w.villagers.filter((v) => v.role === 'producer' && v.state !== 'embarked').length;
  const totalWorkers = archers + builders + warriors + farmers + w.villagers.filter((v) => v.role === 'peasant').length;
  const wanderers = w.villagers.filter((v) => v.role === 'wanderer');
  const brokenWall = findNearestByX(w.walls.filter((wall) => wall.destroyed), m.x);
  const uncutTree = findNearestByX(w.trees.filter((tr) => !tr.chopped && !tr.marked), m.x);
  const unminedRock = findNearestByX(w.rocks.filter((rk) => !rk.mined && !rk.marked), m.x);
  const activePortals = w.portals.filter((p) => !p.destroyed);
  const nearestPortal = findNearestByX(activePortals, m.x);
  const unbuiltFarm = findNearestByX(w.farms.filter((f) => f.level === 0 && !f.underConstruction), m.x);
  const activeFarms = w.farms.filter((f) => f.level > 0).length;
  const brewerySite = findNearestByX(
    w.camps.filter((c) => c.active && c.isBrewerySite && !c.isBrewery && !c.breweryUnderConstruction),
    m.x
  );
  const activeBrewery = findNearestByX(
    w.camps.filter((c) => c.active && c.isBrewery && (c.beerStock ?? 0) < BREWERY_MAX_BEERS),
    m.x
  );
  const unbuiltTower = findNearestByX(w.towers.filter((tw) => tw.level === 0 && !tw.underConstruction), m.x);
  const ripeBerry = findNearestByX((w.berryBushes ?? []).filter((b) => b.berries > 0 && !b.marked), m.x);
  const bowShop = w.shops.find((s) => s.kind === 'bow');
  const hammerShop = w.shops.find((s) => s.kind === 'hammer');
  const seedShop = w.shops.find((s) => s.kind === 'seed');
  const swordShop = w.shops.find((s) => s.kind === 'sword');
  const embarkedTotal = w.boat.crewArchers + w.boat.crewWarriors + w.boat.crewBuilders + w.boat.crewProducers;
  const daysToBloodMoon = w.day % 15 === 0 ? 0 : 15 - (w.day % 15);
  const weakestWall = w.walls
    .filter((wall) => !wall.destroyed && wall.level < Math.min(w.hall.level, MAX_KINGDOM_LEVEL))
    .sort((a, b) => a.level - b.level || Math.abs(a.x - m.x) - Math.abs(b.x - m.x))[0];

  // =====================================================================
  // MODE A: AUTOMATIC 5-MINUTE LESSON — teaches something NEW not yet done!
  // =====================================================================
  if (mode === 'auto_5min') {
    if (!learned.cut_trees && uncutTree) {
      return {
        topic: 'cut_trees',
        targetX: uncutTree.x,
        message: 'Pague 1 moeda em árvores para seus construtores cortarem madeira e abrirem espaço para caça!',
      };
    }
    if (!learned.mine_stone && unminedRock) {
      return {
        topic: 'mine_stone',
        targetX: unminedRock.x,
        message: 'Minere pedras pagando moedas nas rochas! Pedra é essencial para evoluir muralhas e o Reino.',
      };
    }
    if (!learned.upgrade_hall && w.hall.level < 2) {
      return {
        topic: 'upgrade_hall',
        targetX: w.hall.x,
        message: 'Evolua seu Salão do Reino para Nv.2! Isso libera Fazendas, Torres e o Banqueiro.',
      };
    }
    if (!learned.build_farm && w.hall.level >= 2 && w.season !== 'winter' && unbuiltFarm) {
      return {
        topic: 'build_farm',
        targetX: unbuiltFarm.x,
        message: 'Construa uma Fazenda e contrate fazendeiros! Quando ela encher, o Banqueiro recolhe o ouro.',
      };
    }
    if (!learned.deposit_banker && w.hall.level >= 2 && m.coins >= 8) {
      return {
        topic: 'deposit_banker',
        targetX: w.banker.x,
        message: 'Guarde moedas extras no Banqueiro! Elas rendem juros todo dia e salvam seu reino no Inverno.',
      };
    }
    if (!learned.build_tower && w.hall.level >= 2 && unbuiltTower) {
      return {
        topic: 'build_tower',
        targetX: unbuiltTower.x,
        message: 'Construa uma Torre de Arqueiros! Arqueiros no alto atiram longe sem levar dano dos Draugrs.',
      };
    }
    if (!learned.build_brewery && w.hall.level >= 2 && brewerySite) {
      return {
        topic: 'build_brewery',
        targetX: brewerySite.x,
        message: 'Transforme a 1ª barraca em Cervejaria (15 moedas + madeira/pedra) para atrair vagabundos dos dois lados!',
      };
    }
    if (!learned.winter_berries && w.season === 'winter' && ripeBerry) {
      return {
        topic: 'winter_berries',
        targetX: ripeBerry.x,
        message: 'No Inverno as fazendas congelam! Pague moitas de frutinhas para seus fazendeiros coletarem e pescarem.',
      };
    }
    if (!learned.build_forge && w.currentIsland >= 2 && w.hall.level >= 3 && w.forge && !w.forge.built) {
      return {
        topic: 'build_forge',
        targetX: w.forge.x,
        message: 'Construa a Forja para fundir Ferro! Você vai precisar dele para muralhas e tropas avançadas.',
      };
    }
    if (!learned.build_boat && w.hall.level >= 2 && !w.boat.built) {
      return {
        topic: 'build_boat',
        targetX: w.boat.x,
        message: 'Construa o Barco Drakkar na margem! Quando ficar pronto, ele cai na água pronto para levar sua tropa.',
      };
    }
    if (!learned.board_boat && w.boat.built && embarkedTotal < 3) {
      return {
        topic: 'board_boat',
        targetX: w.boat.x,
        message: 'Toque o sino do Barco Drakkar para chamar arqueiros e guerreiros — eles até defendem do convés!',
      };
    }
    if (!learned.sail_island && w.boat.built && embarkedTotal >= 3) {
      return {
        topic: 'sail_island',
        targetX: w.boat.x,
        message: 'Deposite 10 moedas no Barco Drakkar para zarpar à próxima ilha e expandir seu império nórdico!',
      };
    }
    if (!learned.attack_portal && warriors >= 4 && archers >= 4 && nearestPortal) {
      return {
        topic: 'attack_portal',
        targetX: nearestPortal.x,
        message: 'Seu exército já está forte! Use o comando de Ataque [Z] para marchar e destruir o Portal Draugr!',
      };
    }
    return null;
  }

  // =====================================================================
  // MODE B: MANUAL SUMMON — real-time strategic recommendation for current state!
  // =====================================================================

  // 1. Emergency: Broken wall
  if (brokenWall) {
    return {
      topic: 'repair_wall',
      targetX: brokenWall.x,
      message: 'Alerta! Muralha destruída — reforme essa defesa imediatamente antes que a noite chegue!',
    };
  }

  // 2. Emergency: Blood Moon coming in <= 2 days
  if (daysToBloodMoon <= 2 && (archers < 3 + w.currentIsland || weakestWall)) {
    const tgt = weakestWall ? weakestWall.x : (bowShop?.x ?? w.hall.x);
    return {
      topic: 'blood_moon_prep',
      targetX: tgt,
      message:
        daysToBloodMoon === 0
          ? 'Lua de Sangue HOJE! Reforce muralhas e mantenha arqueiros e guerreiros em ambos os lados!'
          : `Lua de Sangue em ${daysToBloodMoon} dia(s)! Fortifique muralhas e recrute tropas agora!`,
    };
  }

  // 3. Overflowing coin pouch -> Deposit in Banker!
  if (w.hall.level >= 2 && m.coins >= Math.max(18, m.maxCoins - 4)) {
    return {
      topic: 'deposit_banker',
      targetX: w.banker.x,
      message: 'Você está com muitas moedas na bolsa! Guarde no Banqueiro para não perder ouro e render juros.',
    };
  }

  // 4. Winter survival logic
  if (w.season === 'winter') {
    if (w.hall.level >= 2 && m.coins <= 4 && w.banker.balance >= 4) {
      return {
        topic: 'withdraw_banker',
        targetX: w.banker.x,
        message: `Inverno rigoroso sem renda de fazendas! Saque moedas do Banqueiro (${w.banker.balance}g guardadas).`,
      };
    }
    if (ripeBerry && m.coins >= 1) {
      return {
        topic: 'winter_berries',
        targetX: ripeBerry.x,
        message: 'Inverno: fazendas paradas! Pague moitas de frutinhas para fazendeiros coletarem e pescarem no rio.',
      };
    }
  }

  // 5. Missing essential workers
  if (builders === 0) {
    const tgt = wanderers.length > 0 ? findNearestByX(wanderers, m.x)!.x : (hammerShop?.x ?? w.hall.x);
    return {
      topic: 'hire_builder',
      targetX: tgt,
      message: 'Você está sem Construtores! Recrute um vagabundo e forje um Martelo para construir e reparar.',
    };
  }
  if (archers < Math.min(5, 2 + w.currentIsland)) {
    const tgt =
      w.villagers.some((v) => v.role === 'peasant')
        ? (bowShop?.x ?? w.hall.x)
        : (findNearestByX(wanderers, m.x)?.x ?? bowShop?.x ?? w.hall.x);
    return {
      topic: 'hire_archer',
      targetX: tgt,
      message:
        w.season === 'summer' || w.season === 'spring'
          ? `Contrate mais Arqueiros (${archers})! Nesta estação há alta caça de animais para gerar ouro rápido.`
          : `Reforce seus Arqueiros (${archers}) para proteger os muros e caçar animais pelo reino!`,
    };
  }

  // 6. Low Wood or Stone -> Cut Trees / Mine Stone (season-aware!)
  if (w.resources.wood < 6 && uncutTree) {
    return {
      topic: 'cut_trees',
      targetX: uncutTree.x,
      message:
        w.season === 'autumn'
          ? 'Outono tem alta produção de árvores! Corte árvores agora para estocar madeira.'
          : 'Sua madeira está baixa! Marque árvores próximas para seus construtores cortarem.',
    };
  }
  if (w.resources.stone < 5 && unminedRock) {
    return {
      topic: 'mine_stone',
      targetX: unminedRock.x,
      message: 'Suas pedras estão baixas! Marque rochas para minerar e conseguir evoluir muralhas e o Reino.',
    };
  }

  // 7. Need more population -> Recruit wanderers or build/stock Brewery!
  if (totalWorkers < 6 + w.hall.level * 2) {
    const nearWanderer = findNearestByX(wanderers, m.x);
    if (nearWanderer) {
      return {
        topic: 'recruit_wanderers',
        targetX: nearWanderer.x,
        message: 'Há vagabundos esperando no acampamento! Pague 1 moeda para aumentar sua população.',
      };
    }
    if (activeBrewery && m.coins >= BREWERY_BEER_COST) {
      return {
        topic: 'brew_beer',
        targetX: activeBrewery.x,
        message: 'Abasteça sua Cervejaria (4 moedas/cerveja) para atrair novos vagabundos dos dois lados do mapa!',
      };
    }
    if (brewerySite && w.hall.level >= 2) {
      return {
        topic: 'build_brewery',
        targetX: brewerySite.x,
        message: 'Poucos vagabundos aparecendo! Transforme a 1ª barraca em Cervejaria (15 moedas + madeira/pedra).',
      };
    }
  }

  // 8. Economy: Farms & Farmers (Spring/Summer/Autumn)
  if (w.season !== 'winter' && w.hall.level >= 2) {
    if (unbuiltFarm) {
      return {
        topic: 'build_farm',
        targetX: unbuiltFarm.x,
        message:
          w.season === 'spring'
            ? 'Primavera dá alta produção nas fazendas! Construa fazendas agora para multiplicar seu ouro!'
            : 'Construa uma Fazenda para gerar renda estável — o Banqueiro recolhe tudo de manhã!',
      };
    }
    if (activeFarms > 0 && farmers < activeFarms * 2 && seedShop) {
      return {
        topic: 'hire_farmer',
        targetX: seedShop.x,
        message: 'Compre bolsas de sementes para colocar mais Fazendeiros produzindo moedas antes do Inverno!',
      };
    }
  }

  // 9. Fortify weak walls
  if (weakestWall) {
    return {
      topic: 'fortify_wall',
      targetX: weakestWall.x,
      message: `Fortifique sua muralha (Nv.${weakestWall.level} → Nv.${weakestWall.level + 1}) para segurar invasões mais pesadas!`,
    };
  }

  // 10. Strong enough to attack a Portal!
  if (warriors >= 4 && archers >= 5 && nearestPortal) {
    return {
      topic: 'attack_portal',
      targetX: nearestPortal.x,
      message: `Exército pronto (${warriors} guerreiros, ${archers} arqueiros)! Ataque o Portal Draugr com [Z] + direção!`,
    };
  }

  // 11. Boat construction / Boarding / Sailing to next island
  if (w.boat.built) {
    if (embarkedTotal < 4) {
      return {
        topic: 'board_boat',
        targetX: w.boat.x,
        message: 'Barco Drakkar na água! Toque o sino do barco para embarcar arqueiros e guerreiros antes de zarpar.',
      };
    }
    return {
      topic: 'sail_island',
      targetX: w.boat.x,
      message: 'Barco pronto e tripulado! Deposite 10 moedas no Drakkar para zarpar rumo à próxima ilha!',
    };
  }
  if (!w.boat.built && w.hall.level >= 2 && (w.day >= 4 || w.currentIsland >= 2)) {
    return {
      topic: 'build_boat',
      targetX: w.boat.x,
      message: 'Já é hora de montar o Barco Drakkar! Invista moedas no casco para poder avançar de ilha.',
    };
  }

  // 12. Forge / Towers / Warriors / Kingdom Hall upgrade
  if (w.currentIsland >= 2 && w.hall.level >= 3 && w.forge && !w.forge.built) {
    return {
      topic: 'build_forge',
      targetX: w.forge.x,
      message: 'Construa a Forja para fundir Ferro e desbloquear muralhas e tropas mais resistentes!',
    };
  }
  if (unbuiltTower && w.hall.level >= 2) {
    return {
      topic: 'build_tower',
      targetX: unbuiltTower.x,
      message: 'Construa uma Torre de Arqueiros para reforçar o fogo defensivo nas fronteiras do reino!',
    };
  }
  if (w.currentIsland >= 3 && warriors < 3 && swordShop) {
    return {
      topic: 'hire_warrior',
      targetX: swordShop.x,
      message: 'Forje Espadas para formar Guerreiros capazes de liderar ataques contra os Portais Draugr!',
    };
  }
  if (w.hall.level < MAX_KINGDOM_LEVEL) {
    return {
      topic: 'upgrade_hall',
      targetX: w.hall.x,
      message: `Evolua o Salão do Reino (Nv.${w.hall.level + 1}) para desbloquear muralhas e fazendas mais fortes!`,
    };
  }

  // 13. Seasonal best-practice fallback
  if (w.season === 'winter') {
    return {
      topic: 'winter_economy',
      targetX: w.banker.x,
      message: 'Inverno: sobreviva com o ouro do Banqueiro, frutinhas e peixes até a Primavera chegar!',
    };
  }
  if (w.season === 'autumn') {
    return {
      topic: 'autumn_wood',
      targetX: uncutTree?.x ?? w.hall.x,
      message: 'Outono: aproveite a alta produção de madeira e animais para preparar reservas para o Inverno!',
    };
  }
  if (w.season === 'spring') {
    return {
      topic: 'spring_boom',
      targetX: w.farms[0]?.x ?? w.hall.x,
      message: 'Primavera: alta produção em fazendas, animais e árvores! Acumule ouro no Banqueiro!',
    };
  }
  return {
    topic: 'summer_hunt',
    targetX: bowShop?.x ?? w.hall.x,
    message: 'Verão: ótima estação para caçar com arqueiros, expandir muralhas e estocar ouro!',
  };
}

function hasPlayerExecutedAdvice(w: WorldState, adv: SpiritAdvisorState): boolean {
  const b = adv.baseline;
  const topic = adv.topic;
  if (!b || !topic) return false;
  const m = w.monarchs[0];

  switch (topic) {
    case 'cut_trees':
    case 'autumn_wood':
      return w.resources.wood > b.wood || w.trees.filter((tr) => tr.marked || tr.chopped).length > b.treesMarked;
    case 'mine_stone':
      return w.resources.stone > b.stone || w.rocks.filter((rk) => rk.marked || rk.mined).length > b.rocksMarked;
    case 'recruit_wanderers':
      return w.stats.villagersRecruited > b.wanderersRecruited;
    case 'hire_archer':
    case 'summer_hunt':
      return w.villagers.filter((v) => v.role === 'archer').length > b.archers;
    case 'hire_builder':
      return w.villagers.filter((v) => v.role === 'builder').length > b.builders;
    case 'hire_warrior':
      return w.villagers.filter((v) => v.role === 'warrior').length > b.warriors;
    case 'hire_farmer':
      return w.villagers.filter((v) => v.role === 'producer').length > b.farmers;
    case 'build_farm':
    case 'spring_boom':
      return w.farms.filter((f) => f.level > 0 || f.underConstruction).length > b.farmsBuilt;
    case 'upgrade_hall':
      return w.hall.level > b.hallLevel;
    case 'fortify_wall':
    case 'blood_moon_prep':
      return w.walls.reduce((sum, wall) => sum + wall.level + (wall.underConstruction ? 0.5 : 0), 0) > b.totalWallLevels;
    case 'repair_wall':
      return w.walls.filter((wall) => wall.destroyed).length < b.brokenWalls;
    case 'deposit_banker':
      return w.banker.balance > b.bankerBalance;
    case 'withdraw_banker':
    case 'winter_economy':
      return w.banker.balance < b.bankerBalance || (m ? m.coins > b.monarchCoins + 1 : false);
    case 'winter_berries':
      return (w.berryBushes ?? []).filter((bush) => bush.marked).length > b.berryMarkedCount;
    case 'build_brewery':
      return w.camps.filter((c) => c.isBrewery || c.breweryUnderConstruction).length > b.breweriesBuilt;
    case 'brew_beer':
      return w.camps.reduce((sum, c) => sum + (c.beerStock ?? 0), 0) > b.beersStocked;
    case 'build_forge':
      return Boolean(w.forge?.built || w.forge?.underConstruction) && !b.forgeBuilt;
    case 'build_tower':
      return w.towers.filter((tw) => tw.level > 0 || tw.underConstruction).length > b.towersBuilt;
    case 'build_boat':
      return w.boat.coinsPaid + w.boat.buildProgress * 10 > b.boatProgress || (w.boat.built && !b.boatBuilt);
    case 'board_boat':
      return w.boat.crewArchers + w.boat.crewWarriors + w.boat.crewBuilders + w.boat.crewProducers > b.boatCrew;
    case 'sail_island':
      return w.boat.sailCoinsPaid > b.sailPaid;
    case 'attack_portal':
      return w.portals.filter((p) => !p.destroyed).length < b.portalsLeft || w.activeCommand === 'attack';
    default:
      return false;
  }
}

function launchSpiritAdvice(w: WorldState, rec: SpiritRecommendation, manualSummon: boolean): void {
  const adv = ensureSpiritAdvisor(w);
  const btnPos = getSpiritButtonWorldPos(w);
  adv.phase = 'emerging';
  adv.topic = rec.topic;
  adv.message = rec.message;
  adv.targetX = rec.targetX;
  adv.spiritX = btnPos.x;
  adv.spiritY = btnPos.y;
  adv.spiritAlpha = 0.2;
  adv.animProgress = 0;
  adv.baseline = captureAdvisorBaseline(w);
  adv.activeTimer = 0;
  adv.completedTimer = 0;
  adv.autoTeachTimer = 0;
  adv.manualSummon = manualSummon;
  sound.playCoinPickup();
  spawnBurst(w, btnPos.x, btnPos.y, 16, '#7ef5ff', 'spark', 46);
}

/**
 * Dismisses the active Spirit Advisor, swooping it smoothly back into the bottom-right blue button!
 */
export function dismissSpiritAdvisor(w: WorldState): void {
  if (w.tutorial?.active) {
    skipTutorial(w);
    return;
  }
  const adv = ensureSpiritAdvisor(w);
  if (adv.phase === 'docked' || adv.phase === 'returning') return;
  if (adv.topic && !adv.manualSummon) {
    adv.learnedTopics[adv.topic] = true;
  }
  adv.phase = 'returning';
  adv.animProgress = 0;
  adv.completedTimer = 0;
  sound.playCoinDrop();
  spawnBurst(w, adv.spiritX, adv.spiritY, 10, '#7ef5ff', 'spark', 36);
}

/**
 * Detects if the Monarch is currently passing near any interactive world component
 * and returns a contextual Spirit Advisor hint for that specific structure/feature.
 */
function detectNearbyComponentHint(
  w: WorldState
): { key: string; targetX: number; message: string } | null {
  const m = w.monarchs[0];
  if (!m) return null;

  // 1. If the player is right over a blocked Hall prompt (e.g. Kingdom max level on Island I)
  const pr = w.activePrompt;
  if (pr && pr.targetType === 'hall' && pr.blockedReason) {
    return {
      key: `hint_hall_cap_isl_${w.currentIsland}`,
      targetX: w.hall.x,
      message: `O Salão atingiu o limite desta ilha! ${pr.blockedReason} — construa o Drakkar na margem direita e zarpe para avançar!`,
    };
  }

  // 2. Active prompt targets (closest interactive component under the monarch)
  if (pr) {
    switch (pr.targetType) {
      case 'hall':
        return {
          key: 'hint_hall_upgrade',
          targetX: w.hall.x,
          message:
            w.hall.level === 0
              ? 'Deposite moedas na fogueira central para fundar seu Reino e abrir as primeiras lojas!'
              : 'Evolua o Salão do Reino para desbloquear muralhas mais fortes, fazendas, forja e novos súditos!',
        };
      case 'forge_build':
      case 'forge_smelt':
      case 'forge_armor':
      case 'forge_convert': {
        const metalDef = PRECIOUS_METALS[getIslandMetalId(w.currentIsland)];
        if (w.forge && !w.forge.built) {
          return {
            key: 'hint_forge_build',
            targetX: w.forge.x,
            message:
              'Construa a Forja para fundir Ferro (Madeira + Pedra) e forjar peças da Armadura Nórdica com minérios preciosos!',
          };
        }
        return {
          key: pr.targetType === 'forge_armor' ? `hint_forge_armor_${w.currentIsland}` : 'hint_forge_smelt',
          targetX: w.forge?.x ?? pr.x,
          message:
            pr.targetType === 'forge_armor'
              ? `Com 3 minérios de ${metalDef.name}, Madeira e Pedra você forja uma peça de Armadura permanente aqui na Forja!`
              : 'Na Forja, segure moedas para transformar Madeira e Pedra em barras de Ferro para evoluir muralhas e torres!',
        };
      }
      case 'boat_build':
        return {
          key: 'hint_boat_build',
          targetX: w.boat.x,
          message:
            'Segure moedas no casco para construir o Drakkar! Ao navegar, você leva ouro, diamantes, armas, anciões e tripulação.',
        };
      case 'boat_bell':
      case 'boat_sail':
        return {
          key: 'hint_boat_sail',
          targetX: w.boat.x,
          message:
            'Toque o Sino (1 moeda) para embarcar arqueiros, guerreiros e pedreiros; depois segure moedas no Drakkar para zarpar!',
        };
      case 'dock_build':
        return {
          key: 'hint_dock',
          targetX: w.dock.x,
          message:
            'Construa o Porto para ancorar seu Drakkar com segurança e poder revisitar qualquer ilha já conquistada!',
        };
      case 'banker':
        return {
          key: 'hint_banker',
          targetX: w.banker.x,
          message:
            'O Banqueiro guarda seu ouro com segurança e paga juros diários! Segure à esquerda para depositar e à direita para sacar.',
        };
      case 'shop': {
        const shop = w.shops.find((s) => s.id === pr.targetId);
        if (shop) {
          const shopHints: Record<ToolShopKind, string> = {
            hammer: 'Oficina de Martelos: equipa camponeses como Pedreiros para construir muralhas, cortar árvores e minerar pedras!',
            bow: 'Oficina de Arcos: equipa camponeses como Arqueiros para caçar animais de dia e defender muralhas à noite!',
            spear: 'Oficina de Lanças: equipa camponeses como Lanceiros de longo alcance, ótimos para segurar hordas nas muralhas!',
            sword: 'Oficina de Espadas: equipa Guerreiros pesados capazes de liderar ataques aos Portais e escavar novas pedras!',
            seed: 'Oficina de Sementes: equipa Fazendeiros que colhem ouro nas Fazendas e pescam no fiorde durante o Inverno!',
          };
          return {
            key: `hint_shop_${shop.kind}`,
            targetX: shop.x,
            message: shopHints[shop.kind],
          };
        }
        break;
      }
      case 'wall':
        return {
          key: 'hint_wall',
          targetX: pr.x,
          message:
            'Muralhas seguram as hordas noturnas! Segure moedas no slot para erguer ou evoluir — mais nível significa mais resistência.',
        };
      case 'tower':
        return {
          key: 'hint_tower',
          targetX: pr.x,
          message:
            'Torres abrigam Arqueiros no alto, protegidos de inimigos terrestres e letais contra corvos aéreos à noite!',
        };
      case 'farm':
        return {
          key: 'hint_farm',
          targetX: pr.x,
          message:
            'Fazendas geram grandes colheitas de ouro com Fazendeiros na Primavera, Verão e Outono — o Banqueiro coleta tudo pela manhã!',
        };
      case 'brewery_build':
      case 'brewery_beer':
        return {
          key: 'hint_brewery',
          targetX: pr.x,
          message:
            'Cervejarias abastecidas com cerveja atraem novos errantes automaticamente de ambos os lados da ilha!',
        };
      case 'god_shrine': {
        const gDef = w.godShrine ? GOD_DEFS[w.godShrine.godId] : null;
        if (w.godShrine && gDef) {
          return {
            key: `hint_god_${w.godShrine.godId}`,
            targetX: w.godShrine.x,
            message: `Altar de ${gDef.name}: desbloqueie com diamantes e ative com moedas para receber sua bênção divina em todo o reino!`,
          };
        }
        break;
      }
      case 'weapon_shrine': {
        const wDef = w.weaponShrine ? WEAPON_DEFS[w.weaponShrine.weaponId] : null;
        if (w.weaponShrine && wDef) {
          return {
            key: `hint_weapon_${w.weaponShrine.weaponId}`,
            targetX: w.weaponShrine.x,
            message: `Altar de ${wDef.name}: ${wDef.desc}. Depois de pegar, use pelo botão de ataque no canto inferior direito!`,
          };
        }
        break;
      }
      case 'precious_mine': {
        const metalDef = w.preciousMine ? PRECIOUS_METALS[w.preciousMine.metalId] : null;
        if (w.preciousMine && metalDef) {
          return {
            key: `hint_mine_${w.preciousMine.metalId}`,
            targetX: w.preciousMine.x,
            message: `Mina de ${metalDef.name}: pague moedas para enviar pedreiros e extrair minério precioso para forjar sua Armadura!`,
          };
        }
        break;
      }
      case 'yggdrasil':
        if (w.yggdrasilTree) {
          return {
            key: 'hint_yggdrasil',
            targetX: w.yggdrasilTree.x,
            message:
              'Yggdrasil, a Árvore do Mundo! Envie pedreiros para colher Madeira Sagrada e forjar os 3 Cajados Elementais!',
          };
        }
        break;
      case 'staff_altar': {
        const altar = (w.staffAltars ?? []).find((a) => Math.abs(a.x - pr.x) < 20);
        if (altar) {
          const wDef = WEAPON_DEFS[altar.staffId];
          return {
            key: `hint_staff_${altar.staffId}`,
            targetX: altar.x,
            message: `Forja do ${wDef.name}: combine a Pedra Elemental de um Portal + Madeira de Yggdrasil (Ilha VI) + Diamantes para forjá-lo!`,
          };
        }
        break;
      }
      case 'elder_rescue':
      case 'elder_summon': {
        const elder = (w.elders ?? []).find((e) => Math.abs(e.x - pr.x) < 40 || Math.abs(e.cottageX - pr.x) < 40);
        if (elder) {
          const eDef = ELDER_DEFS[elder.id];
          return {
            key: `hint_elder_${elder.id}`,
            targetX: pr.x,
            message: `${eDef.name} (${eDef.shortTitle}): ${eDef.roleDesc}. Recrute e leve na garupa para ativar ${eDef.powerName}!`,
          };
        }
        break;
      }
      case 'mount_shrine': {
        const mDef = w.mountShrine ? MOUNT_DEFS[w.mountShrine.mountId] : null;
        if (w.mountShrine && mDef) {
          return {
            key: `hint_mount_${w.mountShrine.mountId}`,
            targetX: w.mountShrine.x,
            message: `Montaria ${mDef.name.pt}: ${mDef.powerDesc.pt}. Desbloqueie com diamantes e monte com moedas!`,
          };
        }
        break;
      }
      case 'puzzle':
        if (w.puzzle) {
          return {
            key: 'hint_puzzle',
            targetX: w.puzzle.x,
            message: 'Enigma Rúnico antigo! Deposite moedas nas runas para decifrá-lo e conquistar diamantes e ouro!',
          };
        }
        break;
      case 'buff_construction':
      case 'buff_forge': {
        const isCon = pr.targetType === 'buff_construction';
        return {
          key: isCon ? 'hint_buff_construction' : 'hint_buff_forge',
          targetX: pr.x,
          message: isCon
            ? 'Altar das Obras: ative para acelerar permanentemente todas as construções e reparos desta ilha!'
            : 'Altar da Forja: ative para acelerar a fundição de Ferro e aumentar a produção da Forja nesta ilha!',
        };
      }
      case 'rock':
        return {
          key: 'hint_rock',
          targetX: pr.x,
          message: 'Marque pedras com moedas para seus pedreiros minerarem Pedra e evoluírem muralhas e a Forja!',
        };
      case 'tree':
        return {
          key: 'hint_tree',
          targetX: pr.x,
          message: 'Marque árvores com moedas para cortar Madeira — mas mantenha floresta em pé para os animais continuarem nascendo!',
        };
      case 'berry_bush':
        return {
          key: 'hint_berry_bush',
          targetX: pr.x,
          message: 'Arbusto de frutas silvestres! Marque com 1 moeda para seus Fazendeiros colherem ouro durante o Inverno e Primavera.',
        };
      case 'warehouse_build': {
        const wh = (w.warehouses ?? []).find((item) => item.id === pr.targetId);
        const rName = wh ? getStorageResourceLabel(wh.kind) : 'Recursos';
        return {
          key: `hint_warehouse_${wh?.kind ?? 'res'}`,
          targetX: pr.x,
          message:
            wh && wh.level <= 0
              ? `Fundação do Armazém de ${rName}! Deposite moedas aqui para seus pedreiros erguerem o armazém e ampliarem o estoque do reino.`
              : `Armazém de ${rName}! Evolua até o Nv.5 para expandir ainda mais o limite de estoque dentro do reino.`,
        };
      }
    }
  }

  // 2b. Near Central Kingdom Hall Lv.1+ with no warehouses yet: teach the floating Warehouse Builder Bar!
  if (w.hall.level >= 1 && (w.warehouses?.length ?? 0) === 0 && Math.abs(m.x - w.hall.x) <= 78) {
    return {
      key: 'hint_hall_warehouses_bar',
      targetX: w.hall.x,
      message:
        'Passo 1 (Armazéns): Veja os ícones flutuando acima do Reino Central (Madeira, Pedra e Minérios)! Toque em um deles para entrar no Modo Construtor, percorrer a ilha e encaixar o armazém nas faixas VERDES dentro das muralhas!',
    };
  }

  // 3. Also detect passing near an Enemy Portal (even without a coin prompt!)
  const nearPortal = w.portals.find((p) => !p.destroyed && Math.abs(p.x - m.x) <= 95);
  if (nearPortal) {
    return {
      key: nearPortal.elementalStone ? `hint_portal_stone_${nearPortal.elementalStone}` : 'hint_portal',
      targetX: nearPortal.x,
      message: nearPortal.elementalStone
        ? 'Portal Elemental! Destruí-lo com seus guerreiros ou a Companhia do Ancião de Guerra libera uma Pedra Elemental para os Cajados!'
        : 'Portal de Helheim! Daqui saem as hordas à noite — organize guerreiros ou use a Trombeta do Ancião de Guerra para destruí-lo!',
    };
  }

  return null;
}

/**
 * Bottom-left Blue Spirit Button click handler:
 * - While in Builder Placement Mode: toggles step-by-step Ghost guidance directly on the Builder HUD!
 * - If Spirit is docked: prioritizes any unseen contextual hint for the component the player is passing by!
 * - If Spirit is active/emerging (including initial tutorial): recalls it smoothly back into the blue button!
 */
export function summonOrDismissSpiritAdvisor(w: WorldState): 'summoned' | 'dismissed' {
  if (w.warehousePlacement?.active) {
    if (w.warehousePlacement.spiritMessage) {
      w.warehousePlacement.spiritMessage = null;
      sound.playCoinDrop();
      return 'dismissed';
    }
    w.warehousePlacement.spiritMessage = getBuilderModeSpiritMessage(w);
    sound.playCoinPickup();
    return 'summoned';
  }
  if (w.tutorial?.active) {
    skipTutorial(w);
    return 'dismissed';
  }
  const adv = ensureSpiritAdvisor(w);
  if (adv.phase === 'active' || adv.phase === 'emerging') {
    dismissSpiritAdvisor(w);
    return 'dismissed';
  }
  adv.seenContextHints = adv.seenContextHints ?? {};

  // 1. If standing near a component with a NEW hint (or a blocked component), explain it directly!
  const nearbyHint = adv.nearbyNewHint ?? detectNearbyComponentHint(w);
  if (nearbyHint && (!adv.seenContextHints[nearbyHint.key] || Boolean(w.activePrompt?.blockedReason))) {
    adv.seenContextHints[nearbyHint.key] = true;
    adv.nearbyNewHint = null;
    launchSpiritAdvice(
      w,
      {
        topic: 'upgrade_hall',
        targetX: nearbyHint.targetX,
        message: nearbyHint.message,
      },
      true
    );
    return 'summoned';
  }

  const rec = selectBestSpiritAdvice(w, 'manual');
  if (!rec) return 'dismissed';
  launchSpiritAdvice(w, rec, true);
  return 'summoned';
}

function updateSpiritAdvisor(w: WorldState, dt: number): void {
  if (w.tutorial?.active) return;
  const m = w.monarchs[0];
  if (!m) return;

  const adv = ensureSpiritAdvisor(w);
  adv.seenContextHints = adv.seenContextHints ?? {};
  const btnPos = getSpiritButtonWorldPos(w);

  // Track whether the player is passing by a world component with an UNSEEN hint -> animates the Spirit button!
  if (adv.phase === 'docked') {
    const candidate = detectNearbyComponentHint(w);
    adv.nearbyNewHint = candidate && !adv.seenContextHints[candidate.key] ? candidate : null;
  } else {
    adv.nearbyNewHint = null;
  }

  if (adv.phase === 'docked') {
    adv.spiritX = btnPos.x;
    adv.spiritY = btnPos.y;
    adv.spiritAlpha = 0;
    adv.autoTeachTimer += dt;
    // Every 5 minutes (300s) of active play, automatically emerge to teach something NEW not yet done!
    if (adv.autoTeachTimer >= SPIRIT_AUTO_TEACH_INTERVAL) {
      adv.autoTeachTimer = 0;
      const rec = selectBestSpiritAdvice(w, 'auto_5min');
      if (rec) {
        launchSpiritAdvice(w, rec, false);
      }
    }
    return;
  }

  if (adv.phase === 'emerging') {
    adv.animProgress = Math.min(1, adv.animProgress + dt * 1.9);
    const p = adv.animProgress;
    const ease = 1 - Math.pow(1 - p, 3);
    const dxToTarget = adv.targetX - m.x;
    const dir: 1 | -1 = dxToTarget >= 0 ? 1 : -1;
    const goalX = Math.abs(dxToTarget) < 58 ? adv.targetX : m.x + dir * 42;
    const goalY = GROUND_Y - 44;
    const arcLift = Math.sin(p * Math.PI) * 28;
    adv.spiritX = btnPos.x + (goalX - btnPos.x) * ease;
    adv.spiritY = btnPos.y + (goalY - btnPos.y) * ease - arcLift;
    adv.spiritFacing = dir;
    adv.spiritAlpha = 0.25 + 0.7 * ease;
    if (Math.random() < dt * 14) {
      spawnParticle(w, {
        x: adv.spiritX,
        y: adv.spiritY,
        vx: (Math.random() - 0.5) * 14,
        vy: -6 - Math.random() * 10,
        size: 1.4,
        color: '#7ef5ff',
        alpha: 0.85,
        life: 0.42,
        maxLife: 0.42,
        kind: 'spark',
      });
    }
    if (p >= 1) {
      adv.phase = 'active';
      adv.spiritAlpha = 0.94;
    }
    return;
  }

  if (adv.phase === 'returning') {
    adv.animProgress = Math.min(1, adv.animProgress + dt * 2.2);
    const p = adv.animProgress;
    const ease = p * p * (3 - 2 * p);
    adv.spiritX += (btnPos.x - adv.spiritX) * Math.min(1, dt * (7.5 + ease * 10));
    adv.spiritY += (btnPos.y - adv.spiritY) * Math.min(1, dt * (7.5 + ease * 10));
    adv.spiritFacing = btnPos.x >= adv.spiritX ? 1 : -1;
    adv.spiritAlpha = Math.max(0.05, 1 - ease * 0.92);
    if (Math.random() < dt * 18) {
      spawnParticle(w, {
        x: adv.spiritX,
        y: adv.spiritY,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        size: 1.5,
        color: '#7ef5ff',
        alpha: 0.9,
        life: 0.38,
        maxLife: 0.38,
        kind: 'spark',
      });
    }
    if (p >= 1) {
      spawnBurst(w, btnPos.x, btnPos.y, 16, '#7ef5ff', 'spark', 46);
      adv.phase = 'docked';
      adv.topic = null;
      adv.message = '';
      adv.baseline = null;
      adv.spiritAlpha = 0;
    }
    return;
  }

  // Phase === 'active'
  adv.activeTimer += dt;

  // Check if player executed the advised action!
  if (adv.completedTimer > 0) {
    adv.completedTimer -= dt;
    if (adv.completedTimer <= 0) {
      adv.phase = 'returning';
      adv.animProgress = 0;
    }
  } else if (hasPlayerExecutedAdvice(w, adv)) {
    if (adv.topic) adv.learnedTopics[adv.topic] = true;
    adv.message = 'Excelente, Majestade! Até a próxima invocação!';
    adv.completedTimer = 1.8;
    sound.playBuildComplete();
    spawnBurst(w, adv.spiritX, adv.spiritY, 18, '#7ef5ff', 'spark', 55);
  } else if (adv.activeTimer >= 45) {
    // Auto-return smoothly to the blue button after 45s if left unattended
    adv.phase = 'returning';
    adv.animProgress = 0;
  }

  // Hover & point toward targetX (or directly above target structure when nearby!)
  const dxToTarget = adv.targetX - m.x;
  const dirToTarget: 1 | -1 = dxToTarget >= 0 ? 1 : -1;
  const nearTarget = Math.abs(dxToTarget) < 58;
  const desiredX = nearTarget ? adv.targetX : m.x + dirToTarget * 44;
  const desiredY = (nearTarget ? GROUND_Y - 48 : GROUND_Y - 40) + Math.sin(w.elapsed * 3.5) * 3.5;
  adv.spiritX += (desiredX - adv.spiritX) * Math.min(1, dt * 5);
  adv.spiritY += (desiredY - adv.spiritY) * Math.min(1, dt * 5);
  adv.spiritFacing = dirToTarget;
  adv.spiritAlpha += (0.94 - adv.spiritAlpha) * Math.min(1, dt * 5);

  if (Math.random() < dt * 7) {
    spawnParticle(w, {
      x: adv.spiritX + (Math.random() - 0.5) * 10,
      y: adv.spiritY + 4 + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 8,
      vy: -8 - Math.random() * 10,
      size: 1,
      color: Math.random() > 0.4 ? '#7ef5ff' : '#d4fbff',
      alpha: adv.spiritAlpha * 0.8,
      life: 0.55,
      maxLife: 0.55,
      kind: 'spark',
    });
  }
}

const IDLE_REMOTE_INPUT: InputState = {
  left: false,
  right: false,
  leftJustPressed: false,
  rightJustPressed: false,
  sprint: false,
  powerJustPressed: false,
  weaponJustPressed: false,
  elderJustPressed: false,
  drop: false,
  dropJustPressed: false,
  cmdZ: false,
  cmdX: false,
  cmdC: false,
  cmdV: false,
  cmdB: false,
};

export function stepWorld(
  w: WorldState,
  input: InputState,
  dt: number,
  remoteInputs?: Map<string, InputState>
): void {
  w.elapsed += dt;
  w.screenShake = Math.max(0, w.screenShake - dt);

  if (w.banner) {
    w.banner.timer -= dt;
    if (w.banner.timer <= 0) w.banner = null;
  }

  if (w.seasonTransition) {
    w.seasonTransition.timer += dt;
    if (w.seasonTransition.timer >= w.seasonTransition.duration) {
      w.seasonTransition = null;
    }
  }

  if (w.resourceShakeTimers) {
    for (const key of Object.keys(w.resourceShakeTimers) as ResourceShakeKey[]) {
      const next = (w.resourceShakeTimers[key] ?? 0) - dt;
      if (next <= 0) {
        delete w.resourceShakeTimers[key];
      } else {
        w.resourceShakeTimers[key] = next;
      }
    }
  }

  if (w.mode === 'login') {
    updateParticlesAndAmbience(w, dt);
    return;
  }

  if (w.mode === 'char_select') {
    if (w.monarchs[0]) w.monarchs[0].animTime += dt * 4;
    return;
  }

  if (w.mode === 'crest_select') {
    return;
  }

  if (w.mode === 'valhalla_lobby') {
    stepValhallaLobby(w, input, dt, remoteInputs);
    return;
  }

  if (w.mode !== 'playing') return;

  updateTacticalCommands(w, input, dt);

  const syncSpatialListener = () => {
    const lm = (w.localPlayerUid ? w.monarchs.find((mon) => mon.playerUid === w.localPlayerUid) : null) ?? w.monarchs[0];
    if (lm) sound.setListener(lm.x, w.viewWidth || 480);
  };
  syncSpatialListener();

  const monarch = w.monarchs[0];
  if (monarch) updateMonarch(w, monarch, input, dt, true);

  // Step remote Co-op / Disputa de Reinos guest monarchs (up to 10 total players!)
  for (let i = 1; i < w.monarchs.length; i++) {
    const gm = w.monarchs[i];
    const gInput = (gm.playerUid ? remoteInputs?.get(gm.playerUid) : undefined) ?? IDLE_REMOTE_INPUT;
    updateMonarch(w, gm, gInput, dt, false);
  }
  syncSpatialListener();

  updateFlyingCoins(w, dt);
  updateForgeAndRegrowth(w, dt);
  if (w.preciousMine) {
    w.preciousMine.hitShake = Math.max(0, w.preciousMine.hitShake - dt);
  }
  if (w.yggdrasilTree) {
    w.yggdrasilTree.hitShake = Math.max(0, w.yggdrasilTree.hitShake - dt);
  }
  updateElders(w, dt);
  updateGodTributeRitual(w, dt);
  updateFireTrailsAndLightning(w, dt);
  updateMagicProjectiles(w, dt);
  updateDayNightAndWaves(w, dt);
  updateBanker(w, dt);
  updateBoatAndBreweries(w, dt);
  updateTutorial(w, dt);
  updateSpiritAdvisor(w, dt);
  updateVillagers(w, dt);
  updateEnemies(w, dt);
  updateArrows(w, dt);
  if (w.kingdomClash?.active) {
    stepKingdomClashMechanics(w, dt);
  }
  updateCoins(w, dt);
  updateDroppedResources(w, dt);
  updateWildlife(w, dt);
  updateParticlesAndAmbience(w, dt);
}
