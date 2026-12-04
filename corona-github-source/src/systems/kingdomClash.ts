import { arePlayersAllied } from '../cloud/coopSystem';
import { defaultAppearance, defaultCrest } from '../customization/presets';
import {
  GROUND_Y,
  type CharacterAppearance,
  type ClashCampfireSite,
  type ClashGodId,
  type ClashKingdom,
  type CrestConfig,
  type FloatingPrompt,
  type InputState,
  type Monarch,
  type Rock,
  type Tree,
  type VagrantCamp,
  type Villager,
  type Wildlife,
  type WorldState,
} from '../types';
import { createInitialWorld, heightForTreeSize, sizeFromVariant } from '../world/initWorld';
import { sound } from '../audio/sound';

// Exact 10x Island 1 width (Island 1 = 5600 -> Disputa de Reinos = 56000)
export const CLASH_WORLD_WIDTH = 56000;
export const CLASH_CENTER_X = CLASH_WORLD_WIDTH / 2;
export const VALHALLA_MIN_X = 48;
export const VALHALLA_MAX_X = 432;

export const CLASH_CAMPFIRE_COST = 3;
export const CLASH_STATUE_COST = 6;

export const CLASH_GOD_META: Record<
  ClashGodId,
  { name: string; title: string; auraColor: string; glowRgba: string }
> = {
  thor: {
    name: 'Thor',
    title: 'Adoradores de Thor',
    auraColor: '#4ecbff',
    glowRgba: 'rgba(78, 203, 255, 0.42)',
  },
  freya: {
    name: 'Freya',
    title: 'Adoradores de Freya',
    auraColor: '#ff74c6',
    glowRgba: 'rgba(255, 116, 198, 0.42)',
  },
  loki: {
    name: 'Loki',
    title: 'Adoradores de Loki',
    auraColor: '#48e878',
    glowRgba: 'rgba(72, 232, 120, 0.42)',
  },
};

export function getValhallaGodForX(x: number): ClashGodId {
  if (x < 176) return 'thor';
  if (x > 304) return 'loki';
  return 'freya';
}

export function getKingdomForOwner(w: WorldState, ownerUid?: string): ClashKingdom | null {
  if (!w.kingdomClash || !ownerUid) return null;
  return w.kingdomClash.kingdoms.find((k) => k.ownerUid === ownerUid && !k.eliminated) ?? null;
}

export function isPlayerWarUnlocked(w: WorldState, uid?: string): boolean {
  const k = getKingdomForOwner(w, uid);
  return Boolean(k && k.statueBuilt);
}

export function areHostileInClash(w: WorldState, attackerUid?: string, defenderUid?: string): boolean {
  if (!w.kingdomClash?.active) return false;
  if (!attackerUid || !defenderUid || attackerUid === defenderUid) return false;
  if (arePlayersAllied(w.kingdomClash.allies, attackerUid, defenderUid)) return false;
  // Rule: players CANNOT attack or steal crowns until they have raised their God Statue at their Main Kingdom!
  // The first player to raise their statue can immediately attack opponents.
  return isPlayerWarUnlocked(w, attackerUid);
}

/**
 * Creates the initial Salão de Valhalla lobby world for Disputa de Reinos.
 */
export function createValhallaLobbyWorld(
  appearance: CharacterAppearance = defaultAppearance(),
  crest: CrestConfig = defaultCrest(),
  hostUid = 'local_host',
  hostName = 'Monarca'
): WorldState {
  const w = createInitialWorld('valhalla_lobby', appearance, crest, 0);
  w.mode = 'valhalla_lobby';
  w.localPlayerUid = hostUid;
  w.tutorial = null;
  w.portals = [];
  w.enemies = [];
  w.godShrine = null;
  w.weaponShrine = null;
  w.mountShrine = null;
  w.elders = [];
  w.puzzle = null;
  w.preciousMine = null;
  w.yggdrasilTree = null;
  w.staffAltars = [];
  w.unlockedGods = [];
  w.unlockedMounts = ['starter'];

  const hostM = w.monarchs[0];
  if (hostM) {
    hostM.x = 240;
    hostM.y = GROUND_Y;
    hostM.vx = 0;
    hostM.facing = 1;
    hostM.coins = 10;
    hostM.diamonds = 0;
    hostM.mount = 'starter';
    hostM.weapon = null;
    hostM.playerUid = hostUid;
    hostM.playerName = appearance.name.trim() || hostName;
    hostM.appearance = { ...appearance };
    hostM.crest = { ...crest };
    hostM.clashGod = 'freya';
    hostM.skyDropY = 0;
    hostM.skyDropVy = 0;
    hostM.carryingEnemyCrownOfUid = null;
    hostM.defeatedByUid = null;
  }

  w.kingdomClash = {
    active: true,
    phase: 'valhalla',
    roomCode: '',
    hostUid,
    dropTimer: 0,
    winnerUid: null,
    winnerName: null,
    winnerGod: null,
    campfireSites: [],
    kingdoms: [],
    allies: {},
  };

  return w;
}

/**
 * Steps smooth left/right walking inside the Salão de Valhalla for all connected players (up to 10).
 * Automatically updates each player's divine allegiance & glowing aura (Thor left, Freya center, Loki right).
 */
export function stepValhallaLobby(
  w: WorldState,
  localInput: InputState,
  dt: number,
  remoteInputs?: Map<string, InputState>
): void {
  w.elapsed += dt;
  const speed = 96;

  for (let i = 0; i < w.monarchs.length; i++) {
    const m = w.monarchs[i];
    const inp = i === 0 ? localInput : (m.playerUid ? remoteInputs?.get(m.playerUid) : undefined);
    const dir = inp ? (inp.right && !inp.left ? 1 : inp.left && !inp.right ? -1 : 0) : 0;
    const mult = inp?.sprint ? 1.42 : 1;
    m.vx = dir * speed * mult;
    m.x = Math.max(VALHALLA_MIN_X, Math.min(VALHALLA_MAX_X, m.x + m.vx * dt));
    if (dir !== 0) {
      m.facing = dir as 1 | -1;
      m.animTime += dt * (inp?.sprint ? 13 : 9);
    } else {
      m.animTime += dt * 1.8;
    }
    m.clashGod = getValhallaGodForX(m.x);
  }
}

/**
 * Triggered when Host clicks Odin in the Salão de Valhalla!
 * Drops all players from the sky onto a 10x Island 1 continent (56,000 width) with:
 * - 10 coins each, no weapons, no mount buffs
 * - 3 Vagrant Camps per player (proportional)
 * - 2 Kingdom Campfire Founding Sites per player (proportional)
 * - Rich forests, stone rocks, berry bushes, and wildlife across the entire continent
 */
export function launchClashFromValhalla(w: WorldState): void {
  if (!w.kingdomClash) return;

  const playerCount = Math.max(1, w.monarchs.length);
  const ww = CLASH_WORLD_WIDTH;
  w.mode = 'playing';
  w.worldWidth = ww;
  w.centerX = CLASH_CENTER_X;
  w.day = 1;
  w.timeOfDay = 0.14;
  w.isNight = false;
  w.isBloodMoon = false;
  w.tutorial = null;

  // Clear campaign single-kingdom arrays
  w.walls = [];
  w.towers = [];
  w.farms = [];
  w.shops = [];
  w.warehouses = [];
  w.portals = [];
  w.enemies = [];
  w.villagers = [];
  w.coins = [];
  w.droppedResources = [];
  w.flyingCoins = [];
  w.arrows = [];
  w.chests = [];
  w.elders = [];
  w.godShrine = null;
  w.weaponShrine = null;
  w.mountShrine = null;
  w.puzzle = null;
  w.forge = null;
  w.preciousMine = null;
  w.yggdrasilTree = null;
  w.staffAltars = [];
  w.islandBuffs = [];
  w.hall = { x: CLASH_CENTER_X, level: 0, coinsPaid: 0, taxTimer: 0, storedTaxCoins: 0 };

  let idSeq = 5000;
  const uid = () => ++idSeq;

  // 1. Random scattered landing positions across the 56,000-wide continent
  // Mix of organic clustering (sometimes closer, sometimes far apart) while avoiding exact overlap!
  const landingXs: number[] = [];
  const margin = 1600;
  const usableW = ww - margin * 2;
  for (let i = 0; i < playerCount; i++) {
    let candidate = margin + Math.random() * usableW;
    // Slight chance to drop moderately near another player (tension!) or far away
    if (i > 0 && Math.random() < 0.35) {
      const refX = landingXs[Math.floor(Math.random() * landingXs.length)];
      const sign = Math.random() < 0.5 ? -1 : 1;
      candidate = Math.max(margin, Math.min(ww - margin, refX + sign * (750 + Math.random() * 1400)));
    }
    // Guarantee at least 380px separation at landing
    for (let attempt = 0; attempt < 25; attempt++) {
      if (landingXs.every((lx) => Math.abs(lx - candidate) > 380)) break;
      candidate = margin + Math.random() * usableW;
    }
    landingXs.push(Math.round(candidate));
  }

  // Place every Monarch in the sky above their landing X with EXACT equal starting setup
  w.monarchs.forEach((m, idx) => {
    const lx = landingXs[idx] ?? Math.round(CLASH_CENTER_X + idx * 900);
    m.x = lx;
    m.y = GROUND_Y;
    m.vx = 0;
    m.facing = idx % 2 === 0 ? 1 : -1;
    m.coins = 10; // Everyone starts with exactly 10 coins
    m.maxCoins = 40;
    m.diamonds = 0;
    m.mount = 'starter'; // No mount buffs
    m.mountPowerCooldown = 999;
    m.weapon = null; // No monarch weapons
    m.weaponCooldown = 999;
    m.armor = {};
    m.hasCrown = true;
    m.crownX = lx;
    m.crownY = GROUND_Y - 24;
    m.crownGrounded = false;
    m.crownStolenByEnemyId = null;
    m.carryingEnemyCrownOfUid = null;
    m.defeatedByUid = null;
    m.skyDropY = 260 + idx * 14; // Drop from Valhalla sky!
    m.skyDropVy = 0;
    m.flyY = m.skyDropY;
    m.cameraX = Math.max(0, Math.min(ww - (w.viewWidth || 480), lx - (w.viewWidth || 480) / 2));
    m.clashGod = m.clashGod ?? 'freya';
    m.crest = m.crest ?? { ...w.crest };
  });

  // 2. Proportional Kingdom Founding Campfire Sites: EXACTLY 2 per player!
  const campfireSites: ClashCampfireSite[] = [];
  const totalCampfires = playerCount * 2;
  // First 1 campfire near each player's landing zone (so they can settle quickly),
  // plus 1 extra contested campfire per player distributed across the continent!
  for (let i = 0; i < playerCount; i++) {
    const nearX = Math.max(
      1100,
      Math.min(ww - 1100, Math.round(landingXs[i] + (i % 2 === 0 ? 1 : -1) * (160 + Math.random() * 140)))
    );
    campfireSites.push({
      id: uid(),
      x: nearX,
      lit: false,
      ownerUid: null,
      coinsPaid: 0,
    });
  }
  const extraCount = totalCampfires - campfireSites.length;
  for (let i = 0; i < extraCount; i++) {
    const sliceW = usableW / Math.max(1, extraCount);
    let cx = Math.round(margin + (i + 0.25 + Math.random() * 0.5) * sliceW);
    for (let attempt = 0; attempt < 20; attempt++) {
      if (campfireSites.every((cf) => Math.abs(cf.x - cx) > 650)) break;
      cx = Math.round(margin + Math.random() * usableW);
    }
    campfireSites.push({
      id: uid(),
      x: cx,
      lit: false,
      ownerUid: null,
      coinsPaid: 0,
    });
  }
  campfireSites.sort((a, b) => a.x - b.x);

  // 3. Proportional Vagrant Camps: EXACTLY 3 per player!
  const camps: VagrantCamp[] = [];
  const totalCamps = playerCount * 3;
  // Place 1 camp moderately close to each player's founding area + remaining camps proportionally across the map
  for (let i = 0; i < totalCamps; i++) {
    let campX: number;
    if (i < playerCount) {
      const base = campfireSites[i]?.x ?? landingXs[i];
      const side = i % 2 === 0 ? -1 : 1;
      campX = Math.max(800, Math.min(ww - 800, Math.round(base + side * (420 + Math.random() * 260))));
    } else {
      const idx = i - playerCount;
      const sliceW = usableW / Math.max(1, totalCamps - playerCount);
      campX = Math.round(margin + (idx + 0.15 + Math.random() * 0.7) * sliceW);
    }
    for (let attempt = 0; attempt < 24; attempt++) {
      const farFromFires = campfireSites.every((cf) => Math.abs(cf.x - campX) > 260);
      const farFromCamps = camps.every((cp) => Math.abs(cp.x - campX) > 300);
      if (farFromFires && farFromCamps) break;
      campX = Math.round(margin + Math.random() * usableW);
    }
    const campId = uid();
    camps.push({
      id: campId,
      x: campX,
      spawnTimer: 16,
      active: true,
    });
    // Spawn 2 wanderers ready at every camp!
    for (let k = 0; k < 2; k++) {
      const wx = campX + (k === 0 ? -16 : 16);
      const v: Villager = {
        id: uid(),
        x: wx,
        y: GROUND_Y,
        vx: 0,
        facing: k === 0 ? 1 : -1,
        role: 'wanderer',
        state: 'idle',
        hp: 20,
        maxHp: 20,
        targetX: wx,
        targetId: null,
        homeCampId: campId,
        assignedFarmId: null,
        side: 1,
        actionTimer: 0,
        animTime: Math.random() * 6,
        carriedCoins: 0,
        orderFlashTimer: 0,
        orderDir: 0,
      };
      w.villagers.push(v);
    }
  }
  w.camps = camps;

  // 4. Generate rich Trees, Stone Rocks, Berry Bushes & Wildlife across the 56,000-wide continent
  // Keep arrays balanced for crisp 60fps & compact network snapshots while ensuring abundant resources near EVERY campfire!
  const trees: Tree[] = [];
  const rocks: Rock[] = [];
  const wildlife: Wildlife[] = [];
  const isClearForResource = (rx: number) =>
    campfireSites.every((cf) => Math.abs(cf.x - rx) > 135) &&
    camps.every((cp) => Math.abs(cp.x - rx) > 95);

  // Guaranteed nearby groves & stone boulders around every campfire site
  for (const cf of campfireSites) {
    const offsets = [-340, -290, -245, -185, 185, 245, 295, 345];
    for (const off of offsets) {
      const tx = Math.round(cf.x + off + (Math.random() * 24 - 12));
      if (tx < 300 || tx > ww - 300 || !isClearForResource(tx)) continue;
      if (trees.some((t) => Math.abs(t.x - tx) < 34)) continue;
      const variant = (Math.floor(Math.random() * 3) as 0 | 1 | 2);
      const size = sizeFromVariant(variant);
      trees.push({
        id: uid(),
        x: tx,
        variant,
        size,
        height: heightForTreeSize(size, Math.random()),
        marked: false,
        chopped: false,
        chopProgress: 0,
        swayOffset: Math.random() * Math.PI * 2,
        hitShake: 0,
      });
    }
    const rockOffsets = [-410, -210, 215, 415];
    for (const off of rockOffsets) {
      const rx = Math.round(cf.x + off + (Math.random() * 26 - 13));
      if (rx < 300 || rx > ww - 300 || !isClearForResource(rx)) continue;
      if (rocks.some((r) => Math.abs(r.x - rx) < 42)) continue;
      const variant = (Math.floor(Math.random() * 3) as 0 | 1 | 2);
      rocks.push({
        id: uid(),
        x: rx,
        variant,
        size: sizeFromVariant(variant),
        marked: false,
        mined: false,
        mineProgress: 0,
        hitShake: 0,
      });
    }
    // Wildlife near every region for archers to hunt
    for (const wOff of [-480, 480]) {
      const wx = Math.max(400, Math.min(ww - 400, Math.round(cf.x + wOff)));
      wildlife.push({
        id: uid(),
        kind: Math.random() < 0.65 ? 'rabbit' : 'deer',
        x: wx,
        y: GROUND_Y,
        vx: 0,
        facing: Math.random() < 0.5 ? -1 : 1,
        hp: 10,
        aiTimer: 1 + Math.random() * 3,
        animTime: Math.random() * 5,
      });
    }
  }

  // Wilderness filler forests & rocks across the continent
  const wildTrees = 120;
  for (let i = 0; i < wildTrees; i++) {
    const tx = Math.round(500 + (i / wildTrees) * (ww - 1000) + (Math.random() * 240 - 120));
    if (!isClearForResource(tx) || trees.some((t) => Math.abs(t.x - tx) < 38)) continue;
    const variant = (Math.floor(Math.random() * 3) as 0 | 1 | 2);
    const size = sizeFromVariant(variant);
    trees.push({
      id: uid(),
      x: tx,
      variant,
      size,
      height: heightForTreeSize(size, Math.random()),
      marked: false,
      chopped: false,
      chopProgress: 0,
      swayOffset: Math.random() * Math.PI * 2,
      hitShake: 0,
    });
  }
  const wildRocks = 55;
  for (let i = 0; i < wildRocks; i++) {
    const rx = Math.round(600 + (i / wildRocks) * (ww - 1200) + (Math.random() * 320 - 160));
    if (!isClearForResource(rx) || rocks.some((r) => Math.abs(r.x - rx) < 46)) continue;
    const variant = (Math.floor(Math.random() * 3) as 0 | 1 | 2);
    rocks.push({
      id: uid(),
      x: rx,
      variant,
      size: sizeFromVariant(variant),
      marked: false,
      mined: false,
      mineProgress: 0,
      hitShake: 0,
    });
  }

  w.trees = trees;
  w.rocks = rocks;
  w.wildlife = wildlife;
  w.berryBushes = [];
  w.nextId = idSeq + 100;

  w.kingdomClash.phase = 'dropping';
  w.kingdomClash.dropTimer = 3.2;
  w.kingdomClash.campfireSites = campfireSites;
  w.kingdomClash.kingdoms = [];
  w.kingdomClash.winnerUid = null;
  w.kingdomClash.winnerName = null;
  w.kingdomClash.winnerGod = null;

  w.banner = {
    title: '⚡ QUEDA DE VALHALLA!',
    subtitle: 'Acenda uma fogueira (3 moedas), erga seu reino e a Estátua do seu Deus!',
    timer: 5.5,
    maxTimer: 5.5,
    accent: '#ffe58a',
  };
  w.screenShake = 8;
  sound.playHorn(false);
}

/**
 * Establishes a player's Main Kingdom when they light an unlit ClashCampfireSite.
 */
export function foundClashKingdomAtCampfire(
  w: WorldState,
  monarch: Monarch,
  site: ClashCampfireSite
): ClashKingdom | null {
  if (!w.kingdomClash || site.lit || !monarch.playerUid) return null;
  const ownerUid = monarch.playerUid;
  // Prevent founding a second main kingdom if this player already owns an active one
  if (getKingdomForOwner(w, ownerUid)) return null;

  site.lit = true;
  site.ownerUid = ownerUid;
  site.coinsPaid = CLASH_CAMPFIRE_COST;

  const cx = site.x;
  const godId: ClashGodId = monarch.clashGod ?? 'freya';
  const crest: CrestConfig = monarch.crest ? { ...monarch.crest } : { ...w.crest };

  const kingdom: ClashKingdom = {
    ownerUid,
    ownerName: monarch.playerName || monarch.appearance?.name || 'Monarca',
    godId,
    crest,
    hallX: cx,
    hallLevel: 1,
    hallCoinsPaid: 0,
    statueX: cx - 44,
    statueBuilt: false,
    statueCoinsPaid: 0,
    resources: { gold: monarch.coins, diamonds: 0, wood: 8, stone: 6, iron: 2, food: 4 },
    eliminated: false,
    conqueredByUid: null,
    attackDir: 0,
  };
  w.kingdomClash.kingdoms.push(kingdom);

  // Spawn personal Tool Shops (Hammer, Bow, Sword, Spear)
  const shopSpecs: Array<{ kind: 'hammer' | 'bow' | 'sword' | 'spear'; offset: number }> = [
    { kind: 'hammer', offset: -86 },
    { kind: 'bow', offset: 86 },
    { kind: 'sword', offset: -128 },
    { kind: 'spear', offset: 128 },
  ];
  for (const s of shopSpecs) {
    w.shops.push({
      id: ++w.nextId,
      kind: s.kind,
      x: cx + s.offset,
      built: true,
      stock: 0,
      maxStock: 6,
      coinsPaid: 0,
      ownerUid,
    });
  }

  // Spawn personal Walls (inner & outer on both flanks)
  const wallSpecs: Array<{ offset: number; side: -1 | 1; tier: 'inner' | 'outer' }> = [
    { offset: -220, side: -1, tier: 'inner' },
    { offset: 220, side: 1, tier: 'inner' },
    { offset: -540, side: -1, tier: 'outer' },
    { offset: 540, side: 1, tier: 'outer' },
  ];
  for (const ws of wallSpecs) {
    w.walls.push({
      id: ++w.nextId,
      x: cx + ws.offset,
      side: ws.side,
      tier: ws.tier,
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
      ownerUid,
    });
  }

  // Spawn personal Archer Towers
  for (const side of [-1, 1] as const) {
    w.towers.push({
      id: ++w.nextId,
      x: cx + side * 300,
      side,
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
      ownerUid,
    });
  }

  // Spawn personal Farm Plots
  for (const side of [-1, 1] as const) {
    w.farms.push({
      id: ++w.nextId,
      x: cx + side * 168,
      side,
      level: 0,
      underConstruction: false,
      buildProgress: 0,
      coinsPaid: 0,
      cropProgress: 0,
      storedFood: 0,
      storedCoins: 0,
      ownerUid,
    });
  }

  // Clear trees/rocks right inside the newly cleared town center
  w.trees = w.trees.filter((t) => Math.abs(t.x - cx) > 165);
  w.rocks = w.rocks.filter((r) => Math.abs(r.x - cx) > 155);

  sound.playBuildComplete();
  w.banner = {
    title: `🔥 REINO DE ${kingdom.ownerName.toUpperCase()} FUNDADO!`,
    subtitle: `Erga a Estátua de ${CLASH_GOD_META[godId].name} (${CLASH_STATUE_COST} moedas) para liberar ataques!`,
    timer: 4.2,
    maxTimer: 4.2,
    accent: CLASH_GOD_META[godId].auraColor,
  };

  return kingdom;
}

/**
 * Raises the God Statue at a player's Main Kingdom, immediately unlocking PvP attacks for them!
 */
export function raiseClashGodStatue(w: WorldState, kingdom: ClashKingdom): void {
  if (kingdom.statueBuilt) return;
  kingdom.statueBuilt = true;
  kingdom.statueCoinsPaid = CLASH_STATUE_COST;
  const meta = CLASH_GOD_META[kingdom.godId];

  // Celebratory divine sparks
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    w.particles.push({
      x: kingdom.statueX,
      y: GROUND_Y - 26,
      vx: Math.cos(a) * (35 + Math.random() * 55),
      vy: Math.sin(a) * (35 + Math.random() * 55) - 28,
      size: 2,
      color: meta.auraColor,
      alpha: 1,
      life: 0.7 + Math.random() * 0.5,
      maxLife: 1.2,
      kind: 'spark',
    });
  }

  w.screenShake = Math.max(w.screenShake, 7);
  sound.playHorn(true);
  w.banner = {
    title: `⚡ ESTÁTUA DE ${meta.name.toUpperCase()} ERGUIDA!`,
    subtitle: `${kingdom.ownerName} despertou seu deus e já pode atacar reinos rivais!`,
    timer: 5.0,
    maxTimer: 5.0,
    accent: meta.auraColor,
  };
}

/**
 * Transfers ALL villagers, structures, and resources of a defeated kingdom to the conqueror
 * when the conqueror delivers the stolen crown to their own Main Kingdom Hall!
 */
function executeTotalConquest(
  w: WorldState,
  conqueror: Monarch,
  victimUid: string
): void {
  const clash = w.kingdomClash;
  if (!clash || !conqueror.playerUid) return;
  const conquerorUid = conqueror.playerUid;
  const myKingdom = getKingdomForOwner(w, conquerorUid);
  const victimKingdom = clash.kingdoms.find((k) => k.ownerUid === victimUid && !k.eliminated);
  const victimMonarch = w.monarchs.find((m) => m.playerUid === victimUid);

  // Transfer EVERY villager (súditos)
  for (const v of w.villagers) {
    if (v.ownerUid === victimUid) {
      v.ownerUid = conquerorUid;
    }
  }
  // Transfer EVERY wall, tower, farm, shop, warehouse
  for (const wall of w.walls) {
    if (wall.ownerUid === victimUid) wall.ownerUid = conquerorUid;
  }
  for (const tower of w.towers) {
    if (tower.ownerUid === victimUid) tower.ownerUid = conquerorUid;
  }
  for (const farm of w.farms) {
    if (farm.ownerUid === victimUid) farm.ownerUid = conquerorUid;
  }
  for (const shop of w.shops) {
    if (shop.ownerUid === victimUid) shop.ownerUid = conquerorUid;
  }
  for (const wh of w.warehouses ?? []) {
    if (wh.ownerUid === victimUid) wh.ownerUid = conquerorUid;
  }
  // Transfer all resources from the defeated kingdom!
  if (victimKingdom && myKingdom) {
    myKingdom.resources.wood += victimKingdom.resources.wood;
    myKingdom.resources.stone += victimKingdom.resources.stone;
    myKingdom.resources.iron += victimKingdom.resources.iron;
    myKingdom.resources.food += victimKingdom.resources.food;
    victimKingdom.resources.wood = 0;
    victimKingdom.resources.stone = 0;
    victimKingdom.resources.iron = 0;
    victimKingdom.resources.food = 0;
  }
  if (victimKingdom) {
    victimKingdom.eliminated = true;
    victimKingdom.conqueredByUid = conquerorUid;
    // Re-banner the conquered hall visually with the conqueror's crest!
    victimKingdom.crest = conqueror.crest ? { ...conqueror.crest } : { ...w.crest };
  }
  if (victimMonarch) {
    victimMonarch.defeatedByUid = conquerorUid;
    victimMonarch.hasCrown = false;
    victimMonarch.crownGrounded = false;
  }

  conqueror.carryingEnemyCrownOfUid = null;
  conqueror.coins = Math.min(conqueror.maxCoins, conqueror.coins + 10);

  const victimName = victimMonarch?.playerName || victimKingdom?.ownerName || 'Rival';
  const conquerorName = conqueror.playerName || myKingdom?.ownerName || 'Conquistador';

  sound.playHorn(true);
  w.screenShake = 10;
  w.banner = {
    title: `👑 ${conquerorName.toUpperCase()} CONQUISTOU ${victimName.toUpperCase()}!`,
    subtitle: 'Todos os súditos, recursos e construções agora pertencem ao conquistador!',
    timer: 6.0,
    maxTimer: 6.0,
    accent: '#ffe58a',
  };

  // Check if only 1 unconquered monarch remains (Victory!)
  const remaining = w.monarchs.filter((m) => !m.defeatedByUid);
  if (w.monarchs.length > 1 && remaining.length === 1) {
    const champ = remaining[0];
    clash.phase = 'victory';
    clash.winnerUid = champ.playerUid ?? null;
    clash.winnerName = champ.playerName ?? 'Campeão';
    clash.winnerGod = champ.clashGod ?? 'freya';
    w.banner = {
      title: `🏆 VITÓRIA SUPREMA DE ${clash.winnerName.toUpperCase()}!`,
      subtitle: `${CLASH_GOD_META[clash.winnerGod].title} dominou toda Midgard!`,
      timer: 12,
      maxTimer: 12,
      accent: CLASH_GOD_META[clash.winnerGod].auraColor,
    };
  }
}

function hitMonarchInClash(w: WorldState, victim: Monarch, attackerUid: string, knockDir: -1 | 1): void {
  if (victim.hurtCooldown > 0 || victim.defeatedByUid) return;
  if (!areHostileInClash(w, attackerUid, victim.playerUid)) return;
  victim.hurtCooldown = 1.05;
  w.screenShake = Math.max(w.screenShake, 4);
  sound.playHit();

  // If victim was carrying someone else's stolen crown, drop that stolen crown back to ground!
  if (victim.carryingEnemyCrownOfUid) {
    const stolenOwner = w.monarchs.find((m) => m.playerUid === victim.carryingEnemyCrownOfUid);
    if (stolenOwner) {
      stolenOwner.crownGrounded = true;
      stolenOwner.crownX = victim.x;
      stolenOwner.crownY = GROUND_Y - 12;
      stolenOwner.crownVx = knockDir * 42;
      stolenOwner.crownVy = -85;
    }
    victim.carryingEnemyCrownOfUid = null;
  }

  if (victim.coins > 1) {
    const dropCount = Math.min(3, victim.coins);
    victim.coins -= dropCount;
    for (let i = 0; i < dropCount; i++) {
      w.coins.push({
        id: ++w.nextId,
        x: victim.x,
        y: GROUND_Y - 18,
        vx: knockDir * (26 + i * 18),
        vy: -75 - Math.random() * 30,
        grounded: false,
        pickupDelay: 0.55,
        age: 0,
        fromMonarch: false,
        claimedById: null,
      });
    }
  } else if (victim.hasCrown) {
    // KNOCK OFF THE CROWN!
    victim.coins = 0;
    victim.hasCrown = false;
    victim.crownGrounded = false;
    victim.crownX = victim.x;
    victim.crownY = GROUND_Y - 26;
    victim.crownVx = knockDir * 56;
    victim.crownVy = -115;
    w.banner = {
      title: `👑 COROA DE ${(victim.playerName || 'REI').toUpperCase()} DERRUBADA!`,
      subtitle: 'Leve a coroa inimiga até seu Reino Principal para conquistar tudo!',
      timer: 4.0,
      maxTimer: 4.0,
      accent: '#ff646c',
    };
    sound.playHorn(true);
  }
}

/**
 * Steps all Disputa de Reinos mechanics every fixed simulation tick:
 * - Valhalla sky-drop landing
 * - Enforces no monarch weapons & no mount buffs
 * - Syncs local player's HUD resources to their personal ClashKingdom
 * - Rival troop combat, wall sieges, crown knock-off, crown carrying, and total conquest!
 */
export function stepKingdomClashMechanics(w: WorldState, dt: number): void {
  const clash = w.kingdomClash;
  if (!clash?.active) return;

  // 1. Sky-drop descent animation & pure strategy rule enforcement
  let anyDropping = false;
  for (const m of w.monarchs) {
    // Strictly enforce: NO weapons and NO mount buffs in Disputa de Reinos!
    m.weapon = null;
    m.weaponCooldown = 999;
    m.mount = 'starter';
    m.mountPowerCooldown = 999;

    if ((m.skyDropY ?? 0) > 0) {
      anyDropping = true;
      m.skyDropVy = (m.skyDropVy ?? 0) + 420 * dt;
      m.skyDropY = Math.max(0, (m.skyDropY ?? 0) - m.skyDropVy * dt);
      m.flyY = m.skyDropY;
      // Bifrost light trail particles
      if (Math.random() < 0.55) {
        const meta = CLASH_GOD_META[m.clashGod ?? 'freya'];
        w.particles.push({
          x: m.x + (Math.random() * 10 - 5),
          y: GROUND_Y - m.skyDropY - 12,
          vx: (Math.random() - 0.5) * 18,
          vy: -30 - Math.random() * 25,
          size: 2,
          color: meta.auraColor,
          alpha: 0.9,
          life: 0.35,
          maxLife: 0.35,
          kind: 'spark',
        });
      }
      if (m.skyDropY <= 0) {
        m.skyDropY = 0;
        m.skyDropVy = 0;
        m.flyY = 0;
        w.screenShake = Math.max(w.screenShake, 5);
        sound.playHit();
        for (let k = 0; k < 10; k++) {
          w.particles.push({
            x: m.x + (Math.random() * 18 - 9),
            y: GROUND_Y - 2,
            vx: (Math.random() - 0.5) * 75,
            vy: -25 - Math.random() * 35,
            size: 2,
            color: '#e8d8b8',
            alpha: 0.85,
            life: 0.45,
            maxLife: 0.45,
            kind: 'wood',
          });
        }
      }
    }

    // Physics for knocked-off Monarch crowns
    if (!m.hasCrown && !m.defeatedByUid) {
      const carriedBy = w.monarchs.find((other) => other.carryingEnemyCrownOfUid === m.playerUid);
      if (carriedBy) {
        m.crownX = carriedBy.x - carriedBy.facing * 6;
        m.crownY = GROUND_Y - 34;
        m.crownGrounded = false;
      } else if (!m.crownGrounded) {
        m.crownVy += 340 * dt;
        m.crownX = Math.max(60, Math.min(CLASH_WORLD_WIDTH - 60, m.crownX + m.crownVx * dt));
        m.crownY += m.crownVy * dt;
        if (m.crownY >= GROUND_Y - 4) {
          m.crownY = GROUND_Y - 4;
          m.crownVx *= 0.3;
          m.crownVy = 0;
          m.crownGrounded = true;
        }
      }
    }
  }
  if (clash.phase === 'dropping' && !anyDropping) {
    clash.phase = 'playing';
  }

  // 2. Sync local player's Hall/Resources view for HUD readability
  const localUid = w.localPlayerUid || w.monarchs[0]?.playerUid;
  const localKingdom = getKingdomForOwner(w, localUid);
  if (localKingdom) {
    w.hall.x = localKingdom.hallX;
    w.hall.level = localKingdom.hallLevel;
    w.resources.wood = localKingdom.resources.wood;
    w.resources.stone = localKingdom.resources.stone;
    w.resources.iron = localKingdom.resources.iron;
    w.resources.food = localKingdom.resources.food;
  }

  // 3. Crown pickup (victim recovery OR hostile war-ready conqueror capture!) & delivery to Hall
  for (const victim of w.monarchs) {
    if (victim.hasCrown || victim.defeatedByUid || !victim.crownGrounded) continue;
    // Check if victim recovers their own crown
    if (Math.abs(victim.x - victim.crownX) < 22 && victim.hurtCooldown <= 0.3) {
      victim.hasCrown = true;
      victim.crownGrounded = false;
      sound.playCoinPickup();
      continue;
    }
    // Check if a hostile war-ready Monarch steals the dropped crown!
    for (const attacker of w.monarchs) {
      if (attacker.defeatedByUid || attacker.carryingEnemyCrownOfUid) continue;
      if (!areHostileInClash(w, attacker.playerUid, victim.playerUid)) continue;
      if (Math.abs(attacker.x - victim.crownX) < 24) {
        attacker.carryingEnemyCrownOfUid = victim.playerUid ?? null;
        victim.crownGrounded = false;
        sound.playHorn(false);
        w.banner = {
          title: `⚔ ${(attacker.playerName || 'REI').toUpperCase()} CAPTUROU A COROA!`,
          subtitle: 'Retorne ao seu Reino Principal para conquistar todo o império inimigo!',
          timer: 4.0,
          maxTimer: 4.0,
          accent: '#ffe58a',
        };
        break;
      }
    }
  }

  // Check Conquest Delivery: Monarch carrying an enemy crown reaches their own Main Kingdom Hall!
  for (const m of w.monarchs) {
    if (!m.carryingEnemyCrownOfUid || m.defeatedByUid) continue;
    const myK = getKingdomForOwner(w, m.playerUid);
    if (myK && Math.abs(m.x - myK.hallX) < 52) {
      executeTotalConquest(w, m, m.carryingEnemyCrownOfUid);
    }
  }

  // 4. Direct Monarch-vs-Monarch charge clash (if war is unlocked by statue)
  for (let i = 0; i < w.monarchs.length; i++) {
    const a = w.monarchs[i];
    if (a.defeatedByUid || (a.skyDropY ?? 0) > 2) continue;
    for (let j = i + 1; j < w.monarchs.length; j++) {
      const b = w.monarchs[j];
      if (b.defeatedByUid || (b.skyDropY ?? 0) > 2) continue;
      if (Math.abs(a.x - b.x) > 18) continue;
      const aHostile = areHostileInClash(w, a.playerUid, b.playerUid);
      const bHostile = areHostileInClash(w, b.playerUid, a.playerUid);
      if (aHostile && Math.abs(a.vx) > Math.abs(b.vx) + 20) {
        hitMonarchInClash(w, b, a.playerUid!, a.x < b.x ? 1 : -1);
      } else if (bHostile && Math.abs(b.vx) > Math.abs(a.vx) + 20) {
        hitMonarchInClash(w, a, b.playerUid!, b.x < a.x ? 1 : -1);
      }
    }
  }

  // 5. Rival PvP Army Combat: Warriors, Spearmen & Archers attack hostile units, walls, and rival Monarchs!
  const soldiers = w.villagers.filter(
    (v) =>
      v.ownerUid &&
      (v.role === 'warrior' || v.role === 'spearman' || v.role === 'archer')
  );

  for (const unit of soldiers) {
    const myUid = unit.ownerUid!;
    if (!isPlayerWarUnlocked(w, myUid)) continue;

    const myK = getKingdomForOwner(w, myUid);
    const isMelee = unit.role === 'warrior' || unit.role === 'spearman';
    const sightRange = unit.role === 'archer' ? 230 : 280;

    // Look for nearest hostile soldier, wall, or rival monarch
    let bestTargetX: number | null = null;
    let bestDist = sightRange;
    let targetWallId: number | null = null;
    let targetUnitId: number | null = null;
    let targetMonarchUid: string | null = null;

    for (const other of soldiers) {
      if (!areHostileInClash(w, myUid, other.ownerUid)) continue;
      const d = Math.abs(other.x - unit.x);
      if (d < bestDist) {
        bestDist = d;
        bestTargetX = other.x;
        targetUnitId = other.id;
        targetWallId = null;
        targetMonarchUid = null;
      }
    }
    for (const wall of w.walls) {
      if (wall.level <= 0 || wall.destroyed || wall.hp <= 0) continue;
      if (!areHostileInClash(w, myUid, wall.ownerUid)) continue;
      const d = Math.abs(wall.x - unit.x);
      if (d < bestDist) {
        bestDist = d;
        bestTargetX = wall.x;
        targetWallId = wall.id;
        targetUnitId = null;
        targetMonarchUid = null;
      }
    }
    for (const rival of w.monarchs) {
      if (rival.defeatedByUid || (rival.skyDropY ?? 0) > 2) continue;
      if (!areHostileInClash(w, myUid, rival.playerUid)) continue;
      const d = Math.abs(rival.x - unit.x);
      if (d < bestDist) {
        bestDist = d;
        bestTargetX = rival.x;
        targetMonarchUid = rival.playerUid ?? null;
        targetUnitId = null;
        targetWallId = null;
      }
    }

    // If marching under kingdom attack command & no immediate target, march in attackDir!
    if (bestTargetX === null && myK && myK.attackDir !== 0 && isMelee) {
      unit.facing = myK.attackDir;
      unit.vx = myK.attackDir * 44;
      unit.x = Math.max(80, Math.min(CLASH_WORLD_WIDTH - 80, unit.x + unit.vx * dt));
      unit.animTime += dt * 7;
      continue;
    }

    if (bestTargetX === null) continue;

    unit.facing = bestTargetX >= unit.x ? 1 : -1;
    const attackRange = unit.role === 'archer' ? 190 : unit.role === 'spearman' ? 28 : 20;

    if (bestDist > attackRange) {
      if (isMelee) {
        unit.vx = unit.facing * 52;
        unit.x = Math.max(80, Math.min(CLASH_WORLD_WIDTH - 80, unit.x + unit.vx * dt));
        unit.animTime += dt * 8;
      }
    } else if (unit.actionTimer <= 0) {
      if (unit.role === 'archer') {
        unit.actionTimer = 1.15;
        const dx = bestTargetX - unit.x;
        const dist = Math.max(20, Math.abs(dx));
        const speed = 260;
        const flightT = dist / speed;
        w.arrows.push({
          id: ++w.nextId,
          x: unit.x,
          y: GROUND_Y - 12,
          vx: (dx / dist) * speed,
          vy: -0.5 * 220 * flightT - 12,
          damage: 14,
          alive: true,
          stuckTimer: 0,
          ownerUid: myUid,
        });
      } else {
        unit.actionTimer = unit.role === 'spearman' ? 0.95 : 0.72;
        const dmg = unit.role === 'warrior' ? 18 : 14;
        if (targetUnitId !== null) {
          const foe = w.villagers.find((v) => v.id === targetUnitId);
          if (foe) {
            foe.hp -= dmg;
            if (foe.hp <= 0) {
              foe.role = 'peasant';
              foe.hp = 16;
            }
          }
        } else if (targetWallId !== null) {
          const wall = w.walls.find((wl) => wl.id === targetWallId);
          if (wall && wall.hp > 0) {
            wall.hp = Math.max(0, wall.hp - dmg);
            wall.hitFlash = 0.25;
            if (wall.hp <= 0) {
              wall.destroyed = true;
              wall.previousLevel = wall.level;
              wall.level = 0;
              sound.playHit();
            }
          }
        } else if (targetMonarchUid !== null) {
          const rival = w.monarchs.find((m) => m.playerUid === targetMonarchUid);
          if (rival) {
            hitMonarchInClash(w, rival, myUid, unit.facing);
          }
        }
      }
    }
  }

  // 6. PvP Arrows hitting hostile walls, soldiers, and Monarchs
  for (const arrow of w.arrows) {
    if (!arrow.alive || !arrow.ownerUid) continue;
    const shooterUid = arrow.ownerUid;
    if (!isPlayerWarUnlocked(w, shooterUid)) continue;

    // Hit hostile wall
    for (const wall of w.walls) {
      if (wall.level <= 0 || wall.destroyed || wall.hp <= 0) continue;
      if (!areHostileInClash(w, shooterUid, wall.ownerUid)) continue;
      if (Math.abs(arrow.x - wall.x) < 10 && arrow.y > GROUND_Y - 46) {
        wall.hp = Math.max(0, wall.hp - arrow.damage);
        wall.hitFlash = 0.2;
        if (wall.hp <= 0) {
          wall.destroyed = true;
          wall.previousLevel = wall.level;
          wall.level = 0;
        }
        arrow.alive = false;
        break;
      }
    }
    if (!arrow.alive) continue;

    // Hit hostile soldier
    for (const foe of soldiers) {
      if (!areHostileInClash(w, shooterUid, foe.ownerUid)) continue;
      if (Math.abs(arrow.x - foe.x) < 9 && arrow.y > GROUND_Y - 18) {
        foe.hp -= arrow.damage;
        if (foe.hp <= 0) {
          foe.role = 'peasant';
          foe.hp = 16;
        }
        arrow.alive = false;
        break;
      }
    }
    if (!arrow.alive) continue;

    // Hit hostile Monarch
    for (const rival of w.monarchs) {
      if (rival.defeatedByUid || (rival.skyDropY ?? 0) > 2) continue;
      if (!areHostileInClash(w, shooterUid, rival.playerUid)) continue;
      if (Math.abs(arrow.x - rival.x) < 14 && arrow.y > GROUND_Y - 28) {
        hitMonarchInClash(w, rival, shooterUid, arrow.vx >= 0 ? 1 : -1);
        arrow.alive = false;
        break;
      }
    }
  }
}

/**
 * Computes Clash-specific floating prompts when a Monarch stands near:
 * - Unlit Campfire Founding Site (to start their kingdom)
 * - Their own God Statue pedestal (to unlock PvP attacks!)
 * - Their own Clash Main Hall (to upgrade kingdom tier)
 */
export function computeClashSpecialPrompt(w: WorldState, m: Monarch): FloatingPrompt | null {
  const clash = w.kingdomClash;
  if (!clash?.active || m.defeatedByUid || (m.skyDropY ?? 0) > 2) return null;
  const myUid = m.playerUid;
  const myKingdom = getKingdomForOwner(w, myUid);

  // 1. If player has NOT founded a kingdom yet, highlight nearest unlit campfire site
  if (!myKingdom) {
    let bestSite: ClashCampfireSite | null = null;
    let bestDist = 42;
    for (const site of clash.campfireSites) {
      if (site.lit) continue;
      const d = Math.abs(site.x - m.x);
      if (d < bestDist) {
        bestDist = d;
        bestSite = site;
      }
    }
    if (bestSite) {
      return {
        x: bestSite.x,
        y: GROUND_Y - 34,
        label: 'ACENDER FOGUEIRA (REINO)',
        cost: CLASH_CAMPFIRE_COST,
        paid: bestSite.coinsPaid,
        pending: 0,
        targetType: 'clash_campfire',
        targetId: bestSite.id,
      };
    }
  }

  // 2. If player owns a kingdom & hasn't raised their God Statue yet
  if (myKingdom && !myKingdom.statueBuilt && Math.abs(m.x - myKingdom.statueX) < 34) {
    const meta = CLASH_GOD_META[myKingdom.godId];
    return {
      x: myKingdom.statueX,
      y: GROUND_Y - 42,
      label: `ERGUER ESTÁTUA DE ${meta.name.toUpperCase()}`,
      cost: CLASH_STATUE_COST,
      paid: myKingdom.statueCoinsPaid,
      pending: 0,
      targetType: 'clash_statue',
      targetId: Math.round(myKingdom.hallX),
    };
  }

  // 3. Upgrade own Main Kingdom Hall (up to Lv 6)
  if (myKingdom && myKingdom.hallLevel < 6 && Math.abs(m.x - myKingdom.hallX) < 34) {
    const cost = 4 + myKingdom.hallLevel * 3;
    return {
      x: myKingdom.hallX,
      y: GROUND_Y - 56,
      label: `MELHORAR REINO NV.${myKingdom.hallLevel + 1}`,
      cost,
      paid: myKingdom.hallCoinsPaid,
      pending: 0,
      targetType: 'clash_hall',
      targetId: Math.round(myKingdom.hallX),
    };
  }

  return null;
}

/**
 * Applies a coin dropped by a Monarch onto a Clash-specific target (campfire, god statue, clash hall).
 */
export function applyClashCoinPayment(
  w: WorldState,
  monarch: Monarch,
  targetType: 'clash_campfire' | 'clash_statue' | 'clash_hall',
  targetId: number
): boolean {
  const clash = w.kingdomClash;
  if (!clash?.active || !monarch.playerUid) return false;

  if (targetType === 'clash_campfire') {
    const site = clash.campfireSites.find((s) => s.id === targetId && !s.lit);
    if (!site) return false;
    site.coinsPaid += 1;
    if (site.coinsPaid >= CLASH_CAMPFIRE_COST) {
      foundClashKingdomAtCampfire(w, monarch, site);
    }
    return true;
  }

  if (targetType === 'clash_statue') {
    const k = getKingdomForOwner(w, monarch.playerUid);
    if (!k || k.statueBuilt) return false;
    k.statueCoinsPaid += 1;
    if (k.statueCoinsPaid >= CLASH_STATUE_COST) {
      raiseClashGodStatue(w, k);
    }
    return true;
  }

  if (targetType === 'clash_hall') {
    const k = getKingdomForOwner(w, monarch.playerUid);
    if (!k || k.hallLevel >= 6) return false;
    const cost = 4 + k.hallLevel * 3;
    k.hallCoinsPaid += 1;
    if (k.hallCoinsPaid >= cost) {
      k.hallLevel += 1;
      k.hallCoinsPaid = 0;
      sound.playBuildComplete();
      w.banner = {
        title: `🏰 REINO NV.${k.hallLevel}!`,
        subtitle: `${k.ownerName} fortaleceu sua fortaleza!`,
        timer: 3.2,
        maxTimer: 3.2,
        accent: '#ffe58a',
      };
    }
    return true;
  }

  return false;
}
