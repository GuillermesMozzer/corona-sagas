import { defaultAppearance, defaultCrest } from '../customization/presets';
import { isTutorialCompleted } from '../storage/saveSystem';
import {
  CENTER_X,
  getDifficultyConfig,
  GROUND_Y,
  LOGICAL_WIDTH,
  WORLD_WIDTH,
  type ArcherTower,
  type BankerState,
  type BerryBush,
  type BoatState,
  type CharacterAppearance,
  type Chest,
  type CrestConfig,
  type DifficultyId,
  type DockState,
  type ElderId,
  type ElementalStaffId,
  type FarmPlot,
  type ForgeState,
  type GodShrine,
  type Hall,
  type IslandBuffAltar,
  type IslandProgress,
  type IslandSnapshot,
  type Monarch,
  type MountShrine,
  type Portal,
  type PreciousMine,
  type ResourceSize,
  type Rock,
  type RunePuzzle,
  type StaffAltar,
  type StorageWarehouse,
  type ToolShop,
  type Tree,
  type TutorialState,
  type VagrantCamp,
  type Villager,
  type Wall,
  type WeaponShrine,
  type Wildlife,
  type WorldState,
  type YggdrasilTree,
} from '../types';
import {
  ELEMENTAL_STAFF_RECIPES,
  getIslandElementalPortalStone,
  getIslandMetalId,
  getIslandStaffAltarId,
  getIslandWeaponId,
} from './arsenal';
import { createDefaultElders } from './elders';
import { ISLAND_DEFINITIONS, getIslandDef } from './islands';

const DAY_LEN_KEY = 'corona_daymin_v1';
const DIFFICULTY_KEY = 'corona_difficulty_v1';

export function getSavedDifficulty(): DifficultyId {
  try {
    const raw = window.localStorage.getItem(DIFFICULTY_KEY);
    if (raw === 'easy' || raw === 'normal' || raw === 'hard') return raw;
  } catch {
    // Ignore
  }
  return 'normal';
}

export function saveDifficulty(diff: DifficultyId): void {
  try {
    window.localStorage.setItem(DIFFICULTY_KEY, diff);
  } catch {
    // Ignore
  }
}

export function getSavedDayHalfMinutes(): number {
  try {
    const raw = window.localStorage.getItem(DAY_LEN_KEY);
    const val = Number(raw);
    if (Number.isInteger(val) && val >= 1 && val <= 6) return val;
  } catch {
    // Ignore
  }
  return 3; // Default 3 min Day + 3 min Night (configurable 1..6 min in Menu)
}

export function saveDayHalfMinutes(minutes: number): void {
  try {
    window.localStorage.setItem(DAY_LEN_KEY, String(minutes));
  } catch {
    // Ignore
  }
}

export function sizeFromVariant(variant: 0 | 1 | 2): ResourceSize {
  if (variant === 0) return 'small';
  if (variant === 1) return 'medium';
  return 'large';
}

export function heightForTreeSize(size: ResourceSize, randVal = 0.5): number {
  if (size === 'small') return 34 + Math.floor(randVal * 6);
  if (size === 'medium') return 48 + Math.floor(randVal * 8);
  return 64 + Math.floor(randVal * 10);
}

export function createDefaultTowers(uid: () => number, cx = CENTER_X): ArcherTower[] {
  const specs: Array<{ x: number; side: -1 | 1; tier: 'inner' | 'outer' }> = [
    { x: cx - 376, side: -1, tier: 'inner' },
    { x: cx + 376, side: 1, tier: 'inner' },
    { x: cx - 845, side: -1, tier: 'outer' },
    { x: cx + 845, side: 1, tier: 'outer' },
  ];
  return specs.map((s) => ({
    id: uid(),
    x: s.x,
    side: s.side,
    tier: s.tier,
    level: 0,
    destroyed: false,
    previousLevel: 0,
    hp: 0,
    maxHp: 0,
    underConstruction: false,
    buildProgress: 0,
    targetLevel: 0,
    coinsPaid: 0,
    hitFlash: 0,
  }));
}

export function createDefaultIslandBuffs(islandId: number, cx = CENTER_X): IslandBuffAltar[] {
  if (islandId < 2) return [];
  return [
    { kind: 'construction', x: cx - 735, active: false, coinsPaid: 0 },
    { kind: 'forge', x: cx + 745, active: false, coinsPaid: 0 },
  ];
}

export function createDefaultForge(_islandId: number, cx = CENTER_X): ForgeState | null {
  return {
    x: cx - 92,
    built: false,
    coinsPaid: 0,
    underConstruction: false,
    buildProgress: 0,
    smelting: false,
    smeltProgress: 0,
    smeltCoinsPaid: 0,
    smeltQueue: 0,
    armorCoinsPaid: 0,
    armorForgedSlot: null,
  };
}

export function createDefaultWarehouses(uid: () => number, cx = CENTER_X): StorageWarehouse[] {
  return [
    {
      id: uid(),
      kind: 'wood',
      x: cx - 468,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
    },
    {
      id: uid(),
      kind: 'stone',
      x: cx - 675,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
    },
    {
      id: uid(),
      kind: 'iron',
      x: cx - 792,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
    },
  ];
}

export function createDefaultWeaponShrine(islandId: number, cx = CENTER_X): WeaponShrine {
  return {
    weaponId: getIslandWeaponId(islandId),
    x: cx - 1350,
    coinsPaid: 0,
    claimedByPlayerUid: null,
  };
}

export function createDefaultPreciousMine(
  islandId: number,
  uid: () => number,
  cx = CENTER_X
): PreciousMine {
  return {
    id: uid(),
    metalId: getIslandMetalId(islandId),
    x: cx + 1350,
    marked: false,
    mineProgress: 0,
    coinsPaid: 0,
    hitShake: 0,
  };
}

export function createDefaultStaffAltars(
  cx = CENTER_X,
  forgedStaves: ElementalStaffId[] = [],
  islandId = 1
): StaffAltar[] {
  const staffId = getIslandStaffAltarId(islandId);
  if (!staffId) return [];
  const forgedSet = new Set(forgedStaves);
  const rec = ELEMENTAL_STAFF_RECIPES[staffId];
  return [
    {
      staffId,
      x: cx + rec.altarOffset,
      diamondsPaid: forgedSet.has(staffId) ? rec.diamondCost : 0,
      coinsPaid: forgedSet.has(staffId) ? rec.coinCost : 0,
      forged: forgedSet.has(staffId),
    },
  ];
}

export function createDefaultYggdrasilTree(
  islandId: number,
  uid: () => number,
  cx = CENTER_X
): YggdrasilTree | null {
  if (islandId !== 6) return null;
  return {
    id: uid(),
    x: cx + 1840,
    marked: false,
    harvestProgress: 0,
    coinsPaid: 0,
    hitShake: 0,
  };
}

export function getPortalBaseHp(islandId: number, difficulty: DifficultyId = 'normal'): number {
  const diffCfg = getDifficultyConfig(difficulty);
  return Math.round((140 + (islandId - 1) * 40) * 3 * diffCfg.portalHpMult);
}

/**
 * Ensures any island (including already-saved campaigns) has accessible Rocks (Stone)
 * and Trees (Wood) on both sides inside the inner portals without overlapping structures.
 */
export function backfillIslandWoodAndStone(
  islandId: number,
  target: {
    centerX?: number;
    worldWidth?: number;
    boat?: { x: number };
    dock?: { x: number };
    godShrine?: { x: number } | null;
    weaponShrine?: { x: number } | null;
    preciousMine?: { x: number } | null;
    yggdrasilTree?: { x: number } | null;
    elders?: Array<{ cottageX: number }>;
    mountShrine?: { x: number } | null;
    puzzle?: { x: number } | null;
    islandBuffs?: Array<{ x: number }>;
    warehouses?: Array<{ x: number }>;
    towers?: Array<{ x: number }>;
    walls?: Array<{ x: number }>;
    camps?: Array<{ x: number }>;
    chests?: Array<{ x: number }>;
    portals?: Portal[];
    rocks?: Rock[];
    trees?: Tree[];
  },
  difficulty: DifficultyId,
  uid: () => number
): void {
  const def = getIslandDef(islandId);
  const mapW = target.worldWidth || def.worldWidth || WORLD_WIDTH;
  const cx = target.centerX ?? Math.round(mapW / 2);
  const portals = target.portals ?? [];
  const rocks = (target.rocks = target.rocks ?? []);
  const trees = (target.trees = target.trees ?? []);

  // Scale courtyard clearance safely for both new spacious islands and legacy 2800px saves
  const isExpandedLayout = mapW >= 5000 && !(target.walls ?? []).some((w) => Math.abs(Math.abs(w.x - cx) - 284) < 12);
  const centerClearR = isExpandedLayout ? 350 : 235;
  const innerZoneOffset = isExpandedLayout ? 390 : 260;

  const clearance: Array<{ x: number; r: number }> = [
    { x: cx, r: centerClearR },
    ...(target.boat ? [{ x: target.boat.x, r: 40 }] : []),
    ...(target.dock ? [{ x: target.dock.x, r: 28 }] : []),
    ...(target.godShrine ? [{ x: target.godShrine.x, r: 30 }] : []),
    ...(target.weaponShrine ? [{ x: target.weaponShrine.x, r: 30 }] : []),
    ...(target.preciousMine ? [{ x: target.preciousMine.x, r: 36 }] : []),
    ...(target.yggdrasilTree ? [{ x: target.yggdrasilTree.x, r: 64 }] : []),
    ...(target.elders ?? []).map((el) => ({ x: el.cottageX, r: 28 })),
    ...(target.mountShrine ? [{ x: target.mountShrine.x, r: 30 }] : []),
    ...(target.puzzle ? [{ x: target.puzzle.x, r: 30 }] : []),
    ...(target.islandBuffs ?? []).map((b) => ({ x: b.x, r: 24 })),
    ...(target.warehouses ?? []).map((wh) => ({ x: wh.x, r: 26 })),
    ...(target.towers ?? []).map((tw) => ({ x: tw.x, r: 20 })),
    ...(target.walls ?? []).map((w) => ({ x: w.x, r: 26 })),
    ...(target.camps ?? []).map((c) => ({ x: c.x, r: 32 })),
    ...(target.chests ?? []).map((c) => ({ x: c.x, r: 22 })),
    ...portals.map((p) => ({ x: p.x, r: 58 })),
  ];

  const leftPortalEdge = Math.max(260, ...portals.filter((p) => p.side === -1).map((p) => p.x + 62));
  const rightPortalEdge = Math.min(mapW - 260, ...portals.filter((p) => p.side === 1).map((p) => p.x - 62));

  const occupied: Array<{ x: number; r: number }> = [
    ...rocks.map((r) => ({ x: r.x, r: 22 })),
    ...trees.map((tr) => ({ x: tr.x, r: 16 })),
  ];

  const pickSpot = (minX: number, maxX: number, minGap: number): number | null => {
    let bestX: number | null = null;
    let bestScore = -1;
    for (let cand = Math.round(minX); cand <= Math.round(maxX); cand += 8) {
      if (clearance.some((z) => Math.abs(cand - z.x) < z.r)) continue;
      if (occupied.some((o) => Math.abs(cand - o.x) < Math.max(minGap, o.r))) continue;
      let nearestStruct = 9999;
      for (const z of clearance) nearestStruct = Math.min(nearestStruct, Math.abs(cand - z.x) - z.r);
      let nearestOcc = 9999;
      for (const o of occupied) nearestOcc = Math.min(nearestOcc, Math.abs(cand - o.x));
      const score = Math.min(nearestStruct, 40) * 1.4 + Math.min(nearestOcc, 60);
      if (score > bestScore) {
        bestScore = score;
        bestX = cand;
      }
    }
    return bestX;
  };

  const minRocksPerSide = difficulty === 'hard' ? 3 : 4;
  for (const side of [-1, 1] as const) {
    const minX = side < 0 ? leftPortalEdge : cx + innerZoneOffset;
    const maxX = side < 0 ? cx - innerZoneOffset : rightPortalEdge;
    let count = rocks.filter((r) => r.x >= minX && r.x <= maxX).length;
    let attempt = 0;
    while (count < minRocksPerSide && attempt < 12) {
      attempt += 1;
      const spot = pickSpot(minX, maxX, 30);
      if (spot === null) break;
      const variant = ((count + islandId + (side > 0 ? 1 : 0)) % 3) as 0 | 1 | 2;
      rocks.push({
        id: uid(),
        x: spot,
        variant,
        size: sizeFromVariant(variant),
        marked: false,
        mined: false,
        mineProgress: 0,
        hitShake: 0,
      });
      occupied.push({ x: spot, r: 22 });
      count += 1;
    }
  }

  const minTreesPerSide = difficulty === 'hard' ? 4 : 6;
  for (const side of [-1, 1] as const) {
    const minX = side < 0 ? leftPortalEdge : cx + innerZoneOffset;
    const maxX = side < 0 ? cx - innerZoneOffset : rightPortalEdge;
    let count = trees.filter((tr) => tr.x >= minX && tr.x <= maxX).length;
    let attempt = 0;
    while (count < minTreesPerSide && attempt < 18) {
      attempt += 1;
      const spot = pickSpot(minX, maxX, 18);
      if (spot === null) break;
      const variant = ((count + islandId) % 3) as 0 | 1 | 2;
      const size = sizeFromVariant(variant);
      trees.push({
        id: uid(),
        x: spot,
        variant,
        size,
        height: heightForTreeSize(size, ((count * 37 + islandId * 13) % 100) / 100),
        marked: false,
        chopped: false,
        chopProgress: 0,
        swayOffset: ((count * 19 + islandId) % 62) * 0.1,
        hitShake: 0,
      });
      occupied.push({ x: spot, r: 16 });
      count += 1;
    }
  }
}

export function generateIslandSnapshot(
  islandId: number,
  uid: () => number,
  arrivingCrew: Villager[] = [],
  rescuedElders: ElderId[] = [],
  forgedStaves: ElementalStaffId[] = [],
  difficulty: DifficultyId = 'normal'
): IslandSnapshot {
  const def = getIslandDef(islandId);
  const diffCfg = getDifficultyConfig(difficulty);
  const mapW = def.worldWidth || WORLD_WIDTH;
  const cx = Math.round(mapW / 2);

  // 5 Tool Shops — Hammer, Bow & Spear unlock at Kingdom Lv 1; Seed at Lv 2; Sword at Island 3+ after Thor!
  const shops: ToolShop[] = [
    { id: uid(), kind: 'spear', x: cx - 258, built: false, stock: 0, maxStock: 4, coinsPaid: 0 },
    { id: uid(), kind: 'sword', x: cx - 204, built: false, stock: 0, maxStock: 4, coinsPaid: 0 },
    { id: uid(), kind: 'bow', x: cx - 148, built: false, stock: 0, maxStock: 4, coinsPaid: 0 },
    { id: uid(), kind: 'hammer', x: cx + 152, built: false, stock: 0, maxStock: 4, coinsPaid: 0 },
    { id: uid(), kind: 'seed', x: cx + 216, built: false, stock: 0, maxStock: 4, coinsPaid: 0 },
  ];

  // 2 Farm plots (unlock at Kingdom Lv 2; scale Lv 1..10 with Hall level!)
  const farms: FarmPlot[] = [
    {
      id: uid(),
      x: cx - 318,
      side: -1,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      coinsPaid: 0,
      cropProgress: 0,
      storedFood: 0,
      storedCoins: 0,
    },
    {
      id: uid(),
      x: cx + 298,
      side: 1,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      coinsPaid: 0,
      cropProgress: 0,
      storedFood: 0,
      storedCoins: 0,
    },
  ];

  // 4 Archer Towers positioned right behind inner & outer walls!
  const towers: ArcherTower[] = createDefaultTowers(uid, cx);

  const walls: Wall[] = [
    {
      id: uid(),
      x: cx - 412,
      side: -1,
      tier: 'inner',
      level: 0,
      destroyed: false,
      previousLevel: 0,
      hp: 0,
      maxHp: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
      hitFlash: 0,
    },
    {
      id: uid(),
      x: cx + 412,
      side: 1,
      tier: 'inner',
      level: 0,
      destroyed: false,
      previousLevel: 0,
      hp: 0,
      maxHp: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
      hitFlash: 0,
    },
    {
      id: uid(),
      x: cx - 880,
      side: -1,
      tier: 'outer',
      level: 0,
      destroyed: false,
      previousLevel: 0,
      hp: 0,
      maxHp: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
      hitFlash: 0,
    },
    {
      id: uid(),
      x: cx + 880,
      side: 1,
      tier: 'outer',
      level: 0,
      destroyed: false,
      previousLevel: 0,
      hp: 0,
      maxHp: 0,
      underConstruction: false,
      buildProgress: 0,
      targetLevel: 0,
      coinsPaid: 0,
      hitFlash: 0,
    },
  ];

  const forge = createDefaultForge(islandId, cx);
  const warehouses = createDefaultWarehouses(uid, cx);
  const islandBuffs = createDefaultIslandBuffs(islandId, cx);

  // Harbor Cove on the East side (Boat on Island 1 needs 30 coins to build; Islands 2..9 arrive with boat ashore and need Dock!)
  const boatX = cx + 515;
  const boat: BoatState = {
    x: boatX,
    bellX: boatX - 37,
    built: islandId > 1,
    coinsPaid: islandId > 1 ? 30 : 0,
    buildProgress: islandId > 1 ? 1 : 0,
    underConstruction: false,
    sailCoinsPaid: 0,
    bellRung: false,
    crewArchers: 0,
    crewWarriors: 0,
    crewSpearmen: 0,
    crewProducers: 0,
    crewBuilders: 0,
    waterDropProgress: islandId > 1 ? 1 : 0,
    attackCooldown: 0,
  };

  const dock: DockState = {
    x: boatX + 50,
    required: islandId > 1,
    built: islandId === 1,
    coinsPaid: 0,
    underConstruction: false,
    buildProgress: islandId === 1 ? 1 : 0,
  };

  const camps: VagrantCamp[] = [
    {
      id: uid(),
      x: cx - 610,
      spawnTimer: 16,
      active: true,
      isBrewerySite: true,
      isBrewery: false,
      breweryCoinsPaid: 0,
      breweryUnderConstruction: false,
      breweryBuildProgress: 0,
      beerStock: 0,
      beerCoinsPaid: 0,
      breweryAttractTimer: 0,
      daysSinceSpawn: 0,
    },
    {
      id: uid(),
      x: cx + 650,
      spawnTimer: 16,
      active: true,
      isBrewerySite: true,
      isBrewery: false,
      breweryCoinsPaid: 0,
      breweryUnderConstruction: false,
      breweryBuildProgress: 0,
      beerStock: 0,
      beerCoinsPaid: 0,
      breweryAttractTimer: 0,
      daysSinceSpawn: 0,
    },
    { id: uid(), x: cx - 1220, spawnTimer: 22, active: true, isBrewerySite: false, daysSinceSpawn: 0 },
    { id: uid(), x: cx + 1220, spawnTimer: 22, active: true, isBrewerySite: false, daysSinceSpawn: 0 },
  ];

  // Spacious islands (5600+) feature additional frontier vagrant camps across the wider wilderness!
  if (mapW >= 5600) {
    camps.push({ id: uid(), x: cx - 1720, spawnTimer: 24, active: true, isBrewerySite: false, daysSinceSpawn: 0 });
    camps.push({ id: uid(), x: cx + 1720, spawnTimer: 24, active: true, isBrewerySite: false, daysSinceSpawn: 0 });
  }
  if (mapW >= 6400) {
    camps.push({ id: uid(), x: cx - 2180, spawnTimer: 26, active: true, isBrewerySite: false, daysSinceSpawn: 0 });
    camps.push({ id: uid(), x: cx + 2180, spawnTimer: 26, active: true, isBrewerySite: false, daysSinceSpawn: 0 });
  }

  // God Shrine (strictly 1 per island where present, none on Island 1)
  const godShrine: GodShrine | null = def.godId
    ? {
        godId: def.godId,
        x: cx - 535,
        unlocked: false,
        diamondsPaid: 0,
        blessed: false,
        coinsPaid: 0,
      }
    : null;

  // 1 Unique Divine Weapon / Magic Shrine per island (Islands 1..9)
  const weaponShrine = createDefaultWeaponShrine(islandId, cx);

  // 1 Unique Precious Metal Mine per island (Islands 1..9 -> Builders mine ore to forge Armor!)
  const preciousMine = createDefaultPreciousMine(islandId, uid, cx);

  // 1 Exclusive Unrescued Elder on Islands 2, 3, 4, 5, 8 (plus any already-rescued Elders!)
  const elders = createDefaultElders(cx, rescuedElders, islandId);

  // Giant World Tree Yggdrasil (exclusively on Island 6 -> source of Sacred Yggdrasil Wood!)
  const yggdrasilTree = createDefaultYggdrasilTree(islandId, uid, cx);

  // 1 Exclusive Elemental Staff Forge on Islands 6 (Fire), 7 (Ice), 9 (Thunder) — never overlapping an Elder!
  const staffAltars = createDefaultStaffAltars(cx, forgedStaves, islandId);

  // Special Mount Shrine
  const mountShrine: MountShrine | null = def.mountId
    ? {
        mountId: def.mountId,
        x: cx + 965,
        unlocked: false,
        diamondsPaid: 0,
        coinsPaid: 0,
      }
    : null;

  // Island Rune Puzzle / Secret (on Islands 2..9: awards +2 Diamonds + 4 Gold)
  const puzzle: RunePuzzle | null =
    def.maxDiamonds > 0
      ? {
          x: cx - 965,
          solved: false,
          coinsPaid: 0,
          diamondReward: 2,
        }
      : null;

  // Chests: Island 1 is the basic starter island (coins only, NO diamond chests!); Islands 2..9 grant diamonds!
  const chestBaseCoins = Math.max(3, Math.round(6 * diffCfg.chestCoinsMult));
  const outerChestCoins = Math.max(4, Math.round(8 * diffCfg.chestCoinsMult));
  const chests: Chest[] = [
    {
      id: uid(),
      x: cx - 1090,
      opened: false,
      coins: chestBaseCoins,
      diamonds: def.maxDiamonds > 0 ? 2 : 0,
    },
    {
      id: uid(),
      x: cx + 1090,
      opened: false,
      coins: chestBaseCoins,
      diamonds: def.maxDiamonds > 0 ? Math.max(1, def.maxDiamonds - 4) : 0,
    },
  ];
  if (mapW >= 5600) {
    chests.push({ id: uid(), x: cx - 1960, opened: false, coins: outerChestCoins, diamonds: 0 });
    chests.push({ id: uid(), x: cx + 1960, opened: false, coins: outerChestCoins, diamonds: 0 });
  }

  // Progressively more enemy portals as islands grow wider (Island 1: 2 -> Island 9: 8!), 3x tougher!
  const portalHp = getPortalBaseHp(islandId, difficulty);
  const totalPortals = Math.max(2, def.portalCount);
  const leftCount = Math.floor(totalPortals / 2);
  const rightCount = totalPortals - leftCount;
  const portals: Portal[] = [];

  const leftOuter = 265; // Just inland from the Western Beach / Ocean edge
  const leftInner = Math.max(leftOuter + 180, cx - 1560);
  for (let i = 0; i < leftCount; i++) {
    const frac = leftCount === 1 ? 0 : i / (leftCount - 1);
    const px = Math.round(leftOuter + frac * (leftInner - leftOuter));
    portals.push({
      id: uid(),
      x: px,
      side: -1,
      hp: portalHp + (leftCount - 1 - i) * 60,
      maxHp: portalHp + (leftCount - 1 - i) * 60,
      destroyed: false,
      pulseTime: i * 1.1,
      spawnQueue: 0,
      spawnCooldown: 0,
      hitFlash: 0,
      elementalStone: null,
    });
  }

  const rightOuter = mapW - 265; // Just before the Eastern Mountain Cliff wall
  const rightInner = Math.min(rightOuter - 180, cx + 1560);
  for (let i = 0; i < rightCount; i++) {
    // When rightCount === 1 (Island 1), place symmetrically at rightOuter matching leftOuter!
    const frac = rightCount === 1 ? 1 : i / (rightCount - 1);
    const px = Math.round(rightInner + frac * (rightOuter - rightInner));
    portals.push({
      id: uid(),
      x: px,
      side: 1,
      hp: portalHp + i * 60,
      maxHp: portalHp + i * 60,
      destroyed: false,
      pulseTime: 1.7 + i * 1.1,
      spawnQueue: 0,
      spawnCooldown: 0,
      hitFlash: 0,
      elementalStone: null,
    });
  }

  // Strictly 3 Elemental Portals across the entire saga (Island 1: Red Fire, Island 3: Blue Ice, Island 5: Yellow Thunder!)
  const islandStone = getIslandElementalPortalStone(islandId);
  if (islandStone && portals.length > 0) {
    // Pick the innermost right portal on Island 1/5, innermost left portal on Island 3
    const preferred =
      islandStone === 'ice'
        ? portals.filter((p) => p.side === -1).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0]
        : portals.filter((p) => p.side === 1).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
    if (preferred) preferred.elementalStone = islandStone;
  }

  let seed = 4219 + islandId * 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const structureClearance = [
    { x: cx, r: 350 },
    { x: boatX, r: 40 },
    { x: dock.x, r: 28 },
    ...(godShrine ? [{ x: godShrine.x, r: 30 }] : []),
    { x: weaponShrine.x, r: 30 },
    { x: preciousMine.x, r: 36 },
    ...(yggdrasilTree ? [{ x: yggdrasilTree.x, r: 64 }] : []),
    ...elders.map((el) => ({ x: el.cottageX, r: 28 })),
    ...staffAltars.map((al) => ({ x: al.x, r: 24 })),
    ...(mountShrine ? [{ x: mountShrine.x, r: 30 }] : []),
    ...(puzzle ? [{ x: puzzle.x, r: 30 }] : []),
    ...islandBuffs.map((b) => ({ x: b.x, r: 24 })),
    ...warehouses.map((wh) => ({ x: wh.x, r: 26 })),
    ...towers.map((tw) => ({ x: tw.x, r: 20 })),
    ...walls.map((w) => ({ x: w.x, r: 26 })),
    ...camps.map((c) => ({ x: c.x, r: 32 })),
    ...chests.map((c) => ({ x: c.x, r: 22 })),
    ...portals.map((p) => ({ x: p.x, r: 58 })),
  ];

  // Helper to pick the cleanest non-overlapping X inside [minX, maxX]
  const pickCleanSpot = (
    minX: number,
    maxX: number,
    occupied: Array<{ x: number; r: number }>,
    minItemGap: number
  ): number | null => {
    let bestX: number | null = null;
    let bestScore = -1;
    for (let cand = Math.round(minX); cand <= Math.round(maxX); cand += 8) {
      if (structureClearance.some((z) => Math.abs(cand - z.x) < z.r)) continue;
      if (occupied.some((o) => Math.abs(cand - o.x) < Math.max(minItemGap, o.r))) continue;
      let nearestStruct = 9999;
      for (const z of structureClearance) {
        nearestStruct = Math.min(nearestStruct, Math.abs(cand - z.x) - z.r);
      }
      let nearestOcc = 9999;
      for (const o of occupied) {
        nearestOcc = Math.min(nearestOcc, Math.abs(cand - o.x));
      }
      const score = Math.min(nearestStruct, 40) * 1.4 + Math.min(nearestOcc, 60);
      if (score > bestScore) {
        bestScore = score;
        bestX = cand;
      }
    }
    return bestX;
  };

  // Rocks with 3 sizes: scaled by difficulty (more outcrops on Easy, scarcer on Hard!)
  const rockSpecs: Array<{ x: number; variant: 0 | 1 | 2 }> = [
    { x: cx - 570, variant: 0 },
    { x: cx + 605, variant: 1 },
    { x: cx - 705, variant: 1 },
    { x: cx + 920, variant: 2 },
    { x: cx - 920, variant: 2 },
    { x: cx - 1045, variant: 0 },
    { x: cx + 1045, variant: 1 },
    { x: cx - 1150, variant: 2 },
    { x: cx + 1150, variant: 0 },
    { x: cx - 1290, variant: 1 },
    { x: cx + 1290, variant: 2 },
    { x: cx - 1420, variant: 0 },
    { x: cx + 1420, variant: 1 },
  ];
  if (difficulty === 'easy') {
    rockSpecs.push(
      { x: cx - 500, variant: 1 },
      { x: cx + 455, variant: 1 },
      { x: cx - 825, variant: 2 },
      { x: cx + 820, variant: 2 }
    );
  }
  // Extra rocky outcrops across the wide frontier (Islands 1..9)
  const rockStep = difficulty === 'easy' ? 235 : difficulty === 'hard' ? 370 : 290;
  for (let offset = 1620; cx - offset > 320; offset += rockStep) {
    const vLeft = ((Math.floor(offset / rockStep) + islandId) % 3) as 0 | 1 | 2;
    const vRight = ((Math.floor(offset / rockStep) + islandId + 1) % 3) as 0 | 1 | 2;
    const lx = cx - offset;
    const rx = cx + offset;
    if (!structureClearance.some((z) => Math.abs(lx - z.x) < z.r)) {
      rockSpecs.push({ x: lx, variant: vLeft });
    }
    if (!structureClearance.some((z) => Math.abs(rx - z.x) < z.r)) {
      rockSpecs.push({ x: rx, variant: vRight });
    }
  }

  const rocks: Rock[] = [];
  const rockOccupied: Array<{ x: number; r: number }> = [];
  const filteredRocks = rockSpecs.filter((spec, idx) => {
    if (structureClearance.some((z) => Math.abs(spec.x - z.x) < z.r)) return false;
    return idx < 4 || rand() <= diffCfg.rockSpawnChance;
  });
  for (const spec of filteredRocks) {
    if (rockOccupied.some((o) => Math.abs(spec.x - o.x) < 28)) continue;
    rocks.push({
      id: uid(),
      x: spec.x,
      variant: spec.variant,
      size: sizeFromVariant(spec.variant),
      marked: false,
      mined: false,
      mineProgress: 0,
      hitShake: 0,
    });
    rockOccupied.push({ x: spec.x, r: 22 });
  }

  // Guarantee accessible Rocks (Stone) on BOTH sides inside inner portals on EVERY island!
  const leftPortalEdge = Math.max(
    260,
    ...portals.filter((p) => p.side === -1).map((p) => p.x + 62)
  );
  const rightPortalEdge = Math.min(
    mapW - 260,
    ...portals.filter((p) => p.side === 1).map((p) => p.x - 62)
  );
  const minRocksPerSide = difficulty === 'hard' ? 3 : 4;
  for (const side of [-1, 1] as const) {
    const minX = side < 0 ? leftPortalEdge : cx + 390;
    const maxX = side < 0 ? cx - 390 : rightPortalEdge;
    let count = rocks.filter((r) => r.x >= minX && r.x <= maxX).length;
    let attempt = 0;
    while (count < minRocksPerSide && attempt < 12) {
      attempt += 1;
      const spot = pickCleanSpot(minX, maxX, rockOccupied, 32);
      if (spot === null) break;
      const variant = ((count + islandId + (side > 0 ? 1 : 0)) % 3) as 0 | 1 | 2;
      rocks.push({
        id: uid(),
        x: spot,
        variant,
        size: sizeFromVariant(variant),
        marked: false,
        mined: false,
        mineProgress: 0,
        hitShake: 0,
      });
      rockOccupied.push({ x: spot, r: 22 });
      count += 1;
    }
  }

  const trees: Tree[] = [];
  const treeOccupied: Array<{ x: number; r: number }> = [...rockOccupied];
  for (let x = 250; x <= mapW - 250; x += diffCfg.treeDensityStep + Math.floor(rand() * 14)) {
    const blocked =
      structureClearance.some((z) => Math.abs(x - z.x) < z.r) ||
      treeOccupied.some((z) => Math.abs(x - z.x) < z.r);
    if (blocked) continue;
    const roll = rand();
    const variant: 0 | 1 | 2 = roll < 0.36 ? 0 : roll < 0.72 ? 1 : 2;
    const size = sizeFromVariant(variant);
    trees.push({
      id: uid(),
      x,
      variant,
      size,
      height: heightForTreeSize(size, rand()),
      marked: false,
      chopped: false,
      chopProgress: 0,
      swayOffset: rand() * Math.PI * 2,
      hitShake: 0,
    });
    treeOccupied.push({ x, r: 16 });
  }

  // Guarantee accessible Trees (Wood) on BOTH sides inside inner portals on EVERY island!
  const minTreesPerSide = difficulty === 'hard' ? 4 : 6;
  for (const side of [-1, 1] as const) {
    const minX = side < 0 ? leftPortalEdge : cx + 390;
    const maxX = side < 0 ? cx - 390 : rightPortalEdge;
    let count = trees.filter((tr) => tr.x >= minX && tr.x <= maxX).length;
    let attempt = 0;
    while (count < minTreesPerSide && attempt < 18) {
      attempt += 1;
      const spot = pickCleanSpot(minX, maxX, treeOccupied, 18);
      if (spot === null) break;
      const variant = ((count + islandId) % 3) as 0 | 1 | 2;
      const size = sizeFromVariant(variant);
      trees.push({
        id: uid(),
        x: spot,
        variant,
        size,
        height: heightForTreeSize(size, rand()),
        marked: false,
        chopped: false,
        chopProgress: 0,
        swayOffset: rand() * Math.PI * 2,
        hitShake: 0,
      });
      treeOccupied.push({ x: spot, r: 16 });
      count += 1;
    }
  }

  const villagers: Villager[] = [];
  for (const camp of camps) {
    for (let i = 0; i < 2; i++) {
      const offset = (i === 0 ? -16 : 16) + (rand() - 0.5) * 8;
      villagers.push({
        id: uid(),
        x: camp.x + offset,
        y: GROUND_Y,
        vx: 0,
        facing: i === 0 ? 1 : -1,
        role: 'wanderer',
        state: 'wandering',
        hp: 20,
        maxHp: 20,
        targetX: camp.x + offset,
        targetId: null,
        homeCampId: camp.id,
        assignedFarmId: null,
        assignedTowerId: null,
        side: camp.x < cx ? -1 : 1,
        actionTimer: 1 + rand() * 3,
        animTime: rand() * 5,
        carriedCoins: 0,
        orderFlashTimer: 0,
        orderDir: 0,
      });
    }
  }

  // Disembark arriving crew near the boat on the new island!
  arrivingCrew.forEach((member, idx) => {
    villagers.push({
      ...member,
      id: uid(),
      x: boatX - 18 - (idx % 6) * 8,
      y: GROUND_Y,
      vx: 0,
      state: 'idle',
      homeCampId: null,
      assignedFarmId: null,
      assignedTowerId: null,
      side: idx % 2 === 0 ? -1 : 1,
      actionTimer: 0,
      carriedCoins: 0,
      orderFlashTimer: 0,
      orderDir: 0,
    });
  });

  const hall: Hall = {
    x: cx,
    level: 0,
    coinsPaid: 0,
    taxTimer: 0,
    storedTaxCoins: 0,
    underConstruction: false,
    buildProgress: 0,
    targetLevel: 0,
    materialMetalId: null,
    targetMaterialMetalId: null,
  };

  // Berry bushes bloom in Winter and Spring (dormant in Summer/Autumn)
  const berryBushPositions = [
    cx - 500,
    cx - 920,
    cx - 1290,
    cx + 448,
    cx + 920,
    cx + 1290,
  ];
  if (mapW >= 5600) {
    berryBushPositions.push(cx - 1500, cx + 1500);
  }
  const berryBushes: BerryBush[] = berryBushPositions.map((bx) => ({
    id: uid(),
    x: bx,
    berries: 0,
    marked: false,
    forageProgress: 0,
  }));

  return {
    worldWidth: mapW,
    centerX: cx,
    islandResources: { wood: 0, stone: 0, iron: 0, food: 0, preciousOres: {} },
    bankerBalance: 0,
    hall,
    forge,
    warehouses,
    shops,
    walls,
    towers,
    farms,
    islandBuffs,
    boat,
    dock,
    godShrine,
    weaponShrine,
    preciousMine,
    yggdrasilTree,
    staffAltars,
    mountShrine,
    puzzle,
    elders,
    camps,
    trees,
    rocks,
    berryBushes,
    chests,
    portals,
    villagers,
    rockRegrowQueue: 0,
    rockRegrowTimer: 0,
    treeRegrowQueue: 0,
    treeRegrowTimer: 0,
  };
}

export function createInitialWorld(
  mode: WorldState['mode'] = 'login',
  appearance: CharacterAppearance = defaultAppearance(),
  crest: CrestConfig = defaultCrest(),
  saveSlot = 0,
  difficulty: DifficultyId = getSavedDifficulty()
): WorldState {
  let nextId = 1;
  const uid = () => nextId++;
  const diffCfg = getDifficultyConfig(difficulty);

  const enableTutorial = mode !== 'login' && !isTutorialCompleted();
  const startX = enableTutorial ? CENTER_X - 180 : CENTER_X;

  const tutorial: TutorialState | null = enableTutorial
    ? {
        active: true,
        step: 'light_fire',
        spiritX: startX + 200,
        spiritY: GROUND_Y + 24,
        spiritFacing: 1,
        spiritAlpha: 0.2,
        fadeCycle: 0,
        farewellTimer: 0,
        bowTributeGiven: false,
        emergingProgress: 0,
        returningToButton: false,
        returnProgress: 0,
      }
    : null;

  const monarch: Monarch = {
    id: uid(),
    x: startX,
    y: GROUND_Y,
    vx: 0,
    facing: 1,
    stamina: 1,
    maxStamina: 1,
    exhausted: false,
    sprinting: false,
    coins: diffCfg.startCoins,
    maxCoins: 30,
    diamonds: 0,
    mount: 'starter',
    mountPowerCooldown: 0,
    flyTimer: 0,
    flyY: 0,
    roarTimer: 0,
    wolfBiteCooldown: 0,
    weapon: null,
    weaponCooldown: 0,
    armor: {},
    crownShieldReady: false,
    ridingElderId: null,
    hasCrown: true,
    crownX: startX,
    crownY: GROUND_Y - 22,
    crownVx: 0,
    crownVy: 0,
    crownGrounded: false,
    crownStolenByEnemyId: null,
    animTime: 0,
    dropCooldown: 0,
    hurtCooldown: 0,
    cameraX: startX - LOGICAL_WIDTH / 2,
  };

  const island1 = generateIslandSnapshot(1, uid, [], [], [], difficulty);

  const islands: IslandProgress[] = ISLAND_DEFINITIONS.map((def) => ({
    id: def.id,
    colonized: def.id === 1,
    visited: def.id === 1,
    // Strictly 2 new islands revealed at the start (2 and 3); Islands 4..9 remain shrouded in clouds until conquest!
    revealed: def.id === 1 || def.id === 2 || def.id === 3,
    conquered: false,
    dockBuilt: def.id === 1,
    boatBuilt: false,
    hallLevel: 0,
    wallsBuilt: 0,
    diamondsCollected: 0,
    godUnlocked: false,
    mountUnlocked: false,
    constructionBuff: false,
    forgeBuff: false,
  }));

  const banker: BankerState = {
    x: CENTER_X + 92,
    walkX: CENTER_X + 92,
    facing: 1,
    animTime: 0,
    carriedCoins: 0,
    phase: 'idle',
    targetFarmId: null,
    balance: 0,
    interestFraction: 0,
    lastDayYield: 0,
  };

  const wildlife: Wildlife[] = [
    { id: uid(), kind: 'rabbit', x: CENTER_X - 265, y: GROUND_Y, vx: 0, facing: 1, hp: 8, aiTimer: 1.2, animTime: 0 },
    { id: uid(), kind: 'rabbit', x: CENTER_X + 265, y: GROUND_Y, vx: 0, facing: -1, hp: 8, aiTimer: 2.1, animTime: 1.5 },
  ];

  const particles: WorldState['particles'] = [];
  for (let i = 0; i < 52; i++) {
    particles.push({
      x: Math.random() * LOGICAL_WIDTH,
      y: Math.random() * GROUND_Y,
      vx: -6 - Math.random() * 10,
      vy: 10 + Math.random() * 14,
      size: Math.random() > 0.72 ? 2 : 1,
      color: '#dcebf7',
      alpha: 0.35 + Math.random() * 0.45,
      life: 10,
      maxLife: 10,
      kind: 'snow',
    });
  }

  return {
    mode,
    saveSlot,
    difficulty,
    tutorial,
    selectedVillagerId: null,
    hasOrderedVillager: false,
    worldMapContext: 'inspect',
    viewWidth: LOGICAL_WIDTH,
    viewHeight: 270,
    selectTimer: mode === 'char_select' ? 20 : mode === 'crest_select' ? 30 : 0,
    appearance: { ...appearance },
    crest: { ...crest },
    activeCommand: 'none',
    touchCommandMode: 'none',
    commandFeedback: null,
    touchIndicator: null,
    currentIsland: 1,
    islands,
    unlockedGods: [],
    activeGod: null,
    thorActivated: false,
    unlockedMounts: ['starter'],
    day: 1,
    season: 'spring',
    dayHalfMinutes: getSavedDayHalfMinutes(),
    timeOfDay: 0.03,
    threatLevel: 1,
    isNight: false,
    isBloodMoon: false,
    nightWaveStage: 0,
    waveTriggeredTonight: false,
    elapsed: 0,
    nextId,
    resources: {
      gold: monarch.coins,
      diamonds: 0,
      wood: diffCfg.startWood,
      stone: diffCfg.startStone,
      iron: 0,
      food: 0,
      preciousOres: {},
      elementalStones: {},
      yggdrasilWood: 0,
    },
    forgedStaves: [],
    monarchs: [monarch],
    banker,
    ...island1,
    enemies: [],
    coins: [],
    flyingCoins: [],
    fireTrails: [],
    lightningBolts: [],
    magicProjectiles: [],
    arrows: [],
    wildlife,
    particles,
    activePrompt: null,
    banner:
      mode === 'playing'
        ? {
            title: `ILHA I — COSTA DE MIDGARD (${diffCfg.labelPt})`,
            subtitle: `Você tem ${diffCfg.startCoins} moedas: acenda a fogueira, contrate errantes e forje ferramentas!`,
            timer: 5.0,
            maxTimer: 5.0,
            accent: crest.secondaryColor,
          }
        : null,
    screenShake: 0,
    stats: {
      daysSurvived: 1,
      draugrSlain: 0,
      villagersRecruited: 0,
      wallsBuilt: 0,
    },
  };
}
