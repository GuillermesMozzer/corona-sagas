import {
  CENTER_X,
  type CrestConfig,
  type ElementalStoneKind,
  type ResourceSize,
  type WeaponId,
  type WorldState,
} from '../types';
import { computeArmorBonuses, getIslandElementalPortalStone } from '../world/arsenal';
import { createDefaultElders, getIslandNativeElderId } from '../world/elders';
import {
  backfillIslandWoodAndStone,
  createDefaultForge,
  createDefaultPreciousMine,
  createDefaultStaffAltars,
  createDefaultWarehouses,
  createDefaultWeaponShrine,
  createDefaultYggdrasilTree,
  getPortalBaseHp,
} from '../world/initWorld';
import { ISLAND_DEFINITIONS, getIslandMapNode } from '../world/islands';

export const MAX_SAVE_SLOTS = 8;

const LEGACY_SAVE_KEY = 'corona_campaign_save_v1';
const SLOT_KEY_PREFIX = 'corona_campaign_slot_v2_';
const TUTORIAL_DONE_KEY = 'corona_tutorial_done_v2';

export function isTutorialCompleted(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialCompleted(): void {
  try {
    window.localStorage.setItem(TUTORIAL_DONE_KEY, '1');
  } catch {
    // Ignore
  }
}

export interface SavedCampaignSummary {
  slot: number;
  island: number;
  day: number;
  crest: CrestConfig;
  villagers: number;
  gold: number;
  bankGold: number;
  diamonds: number;
  archers: number;
  warriors: number;
  spearmen: number;
  builders: number;
  producers: number;
  citizens: number;
  elders: number;
  wood: number;
  stone: number;
  iron: number;
  preciousOres: number;
  yggdrasilWood: number;
  elementalStones: ElementalStoneKind[];
  weaponsCount: number;
  equippedWeapon: WeaponId | null;
  armorCount: number;
  godsCount: number;
  savedAt: number;
}

interface StoredPayload {
  version: 2;
  slot: number;
  savedAt: number;
  state: WorldState;
}

interface LegacyPayload {
  version: 1;
  savedAt: number;
  state: WorldState;
}

export interface StoredSlotRaw {
  slot: number;
  savedAt: number;
  payloadJson: string;
  island: number;
  day: number;
  kingdomLevel: number;
  villagers: number;
  gold: number;
  diamonds: number;
}

export interface CloudSaveHooks {
  onSaveSlot?: (raw: StoredSlotRaw) => void;
  onDeleteSlot?: (slot: number) => void;
}

let activeAccountUid: string | null = null;
let cloudHooks: CloudSaveHooks = {};

export function setCloudSaveHooks(hooks: CloudSaveHooks): void {
  cloudHooks = hooks;
}

export function setSaveAccountNamespace(uid: string | null): void {
  activeAccountUid = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : null;
}

function slotKey(slot: number, uidOverride?: string | null): string {
  const clamped = Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.floor(slot)));
  const ns = uidOverride !== undefined ? uidOverride : activeAccountUid;
  if (ns) return `corona_u_${ns}_slot_v2_${clamped}`;
  return `${SLOT_KEY_PREFIX}${clamped}`;
}

function sizeForVariant(v: number): ResourceSize {
  if (v === 0) return 'small';
  if (v === 1) return 'medium';
  return 'large';
}

function hydrateState(state: WorldState, slot: number): WorldState | null {
  if (!state || !state.boat || !state.dock || !state.islands) return null;
  state.mode = 'playing';
  state.saveSlot = slot;
  state.tutorial = state.tutorial ?? null;
  state.selectedVillagerId = null;
  state.hasOrderedVillager = state.hasOrderedVillager ?? (state.day > 1);
  state.nextOrderSeq = state.nextOrderSeq ?? 1;
  state.priorityTask = state.priorityTask ?? null;
  state.priorityShopKind = state.priorityShopKind ?? null;
  state.discoveredHud = state.discoveredHud ?? {};
  state.completedActionClasses = state.completedActionClasses ?? {};
  if (state.appearance) {
    state.appearance.gender = state.appearance.gender ?? 'king';
    state.appearance.name = state.appearance.name ?? '';
  }
  state.activeCommand = 'none';
  state.touchCommandMode = 'none';
  state.commandFeedback = null;
  state.touchIndicator = null;
  state.nightWaveStage = state.nightWaveStage ?? 0;
  state.viewWidth = state.viewWidth ?? 480;
  state.viewHeight = state.viewHeight ?? 270;
  state.dayHalfMinutes = state.dayHalfMinutes ?? 3;
  state.currentIsland = state.currentIsland ?? 1;
  state.worldWidth = state.worldWidth ?? (state.hall?.x ? Math.max(2800, state.hall.x * 2) : 2800);
  state.centerX = state.centerX ?? state.hall?.x ?? CENTER_X;
  state.threatLevel = state.threatLevel ?? 1;
  state.worldMapContext = 'inspect';
  state.unlockedGods = state.unlockedGods ?? [];
  state.thorActivated = state.thorActivated ?? (state.unlockedGods.includes('thor') && state.activeGod === 'thor');
  state.unlockedMounts = state.unlockedMounts ?? ['starter'];
  state.flyingCoins = state.flyingCoins ?? [];
  state.fireTrails = state.fireTrails ?? [];
  state.lightningBolts = state.lightningBolts ?? [];
  state.godShrine = state.godShrine ?? null;
  state.mountShrine = state.mountShrine ?? null;
  state.puzzle = state.puzzle ?? null;
  state.rocks = (state.rocks ?? []).map((r) => ({ ...r, size: r.size ?? sizeForVariant(r.variant) }));
  state.trees = (state.trees ?? []).map((tr) => ({ ...tr, size: tr.size ?? sizeForVariant(tr.variant) }));
  state.farms = (state.farms ?? []).map((f) => ({
    ...f,
    storedFood: f.storedFood ?? 0,
    storedCoins: f.storedCoins ?? 0,
  }));
  state.banker = state.banker ?? {
    x: (state.centerX ?? CENTER_X) + ((state.worldWidth ?? 2800) >= 5000 ? 92 : 68),
    balance: 0,
    interestFraction: 0,
    lastDayYield: 0,
  };
  state.banker.walkX = state.banker.walkX ?? state.banker.x;
  state.banker.facing = state.banker.facing ?? -1;
  state.banker.animTime = state.banker.animTime ?? 0;
  state.banker.carriedCoins = state.banker.carriedCoins ?? 0;
  state.banker.phase = state.banker.phase ?? 'idle';
  state.banker.targetFarmId = state.banker.targetFarmId ?? null;

  if (state.hall) {
    state.hall.underConstruction = state.hall.underConstruction ?? false;
    state.hall.buildProgress = state.hall.buildProgress ?? 0;
    state.hall.targetLevel = state.hall.targetLevel ?? state.hall.level;
    state.hall.materialMetalId = state.hall.materialMetalId ?? null;
    state.hall.targetMaterialMetalId = state.hall.targetMaterialMetalId ?? null;
  }

  if (state.boat) {
    state.boat.waterDropProgress = state.boat.waterDropProgress ?? (state.boat.built ? 1 : 0);
    state.boat.attackCooldown = state.boat.attackCooldown ?? 0;
  }

  const seasonIdx = Math.floor((Math.max(1, state.day ?? 1) - 1) / 15) % 4;
  const seasonOrder = ['spring', 'summer', 'autumn', 'winter'] as const;
  state.season = seasonOrder[seasonIdx];

  if (!state.berryBushes || state.berryBushes.length === 0) {
    let bid = (state.nextId ?? 6000) + 1;
    const xs = [
      CENTER_X - 310,
      CENTER_X - 595,
      CENTER_X - 755,
      CENTER_X + 295,
      CENTER_X + 585,
      CENTER_X + 760,
    ];
    const bloomNow = state.season === 'winter' || state.season === 'spring';
    state.berryBushes = xs.map((bx) => ({
      id: bid++,
      x: bx,
      berries: bloomNow ? 3 : 0,
      marked: false,
      forageProgress: 0,
    }));
    state.nextId = bid + 1;
  }

  // Ensure the innermost camp on each side is eligible to become a Brewery!
  if (state.camps && state.camps.length > 0 && !state.camps.some((c) => c.isBrewerySite)) {
    const leftInner = state.camps
      .filter((c) => c.x < CENTER_X)
      .sort((a, b) => Math.abs(a.x - CENTER_X) - Math.abs(b.x - CENTER_X))[0];
    const rightInner = state.camps
      .filter((c) => c.x >= CENTER_X)
      .sort((a, b) => Math.abs(a.x - CENTER_X) - Math.abs(b.x - CENTER_X))[0];
    if (leftInner) leftInner.isBrewerySite = true;
    if (rightInner) rightInner.isBrewerySite = true;
  }
  const cx = state.centerX ?? CENTER_X;
  state.resources.preciousOres = state.resources.preciousOres ?? {};
  if (!state.forge) {
    state.forge = createDefaultForge(cx);
  } else {
    state.forge.armorCoinsPaid = state.forge.armorCoinsPaid ?? 0;
    state.forge.armorForgedSlot = state.forge.armorForgedSlot ?? null;
  }
  if (!state.warehouses || state.warehouses.length < 3) {
    const defaults = createDefaultWarehouses(() => {
      state.nextId = (state.nextId ?? 7400) + 1;
      return state.nextId;
    }, cx);
    const existing = state.warehouses ?? [];
    state.warehouses = defaults.map((d) => existing.find((wItem) => wItem.kind === d.kind) ?? d);
  }
  if (!state.weaponShrine) {
    state.weaponShrine = createDefaultWeaponShrine(state.currentIsland, cx);
  }
  if (!state.preciousMine) {
    state.preciousMine = createDefaultPreciousMine(
      state.currentIsland,
      () => {
        state.nextId = (state.nextId ?? 7000) + 1;
        return state.nextId;
      },
      cx
    );
  }
  const nativeElderId = getIslandNativeElderId(state.currentIsland);
  if (!state.elders || state.elders.length === 0) {
    state.elders = createDefaultElders(cx, [], state.currentIsland);
  } else {
    // Keep all already-rescued Elders + only the unrescued Elder native to this island
    const filtered = state.elders.filter((e) => e.rescued || e.id === nativeElderId);
    const hasNative = nativeElderId ? filtered.some((e) => e.id === nativeElderId) : true;
    if (!hasNative && nativeElderId) {
      const freshNative = createDefaultElders(cx, [], state.currentIsland).find((e) => e.id === nativeElderId);
      if (freshNative) filtered.push(freshNative);
    }
    state.elders = filtered;
  }
  state.resources.elementalStones = state.resources.elementalStones ?? {};
  state.resources.yggdrasilWood = state.resources.yggdrasilWood ?? 0;
  state.forgedStaves = state.forgedStaves ?? [];
  state.magicProjectiles = state.magicProjectiles ?? [];
  const prevAltars = state.staffAltars ?? [];
  state.staffAltars = createDefaultStaffAltars(cx, state.forgedStaves, state.currentIsland).map((defAltar) => {
    const prev = prevAltars.find((a) => a.staffId === defAltar.staffId);
    if (!prev) return defAltar;
    return {
      ...defAltar,
      diamondsPaid: defAltar.forged ? defAltar.diamondsPaid : prev.diamondsPaid,
      coinsPaid: defAltar.forged ? defAltar.coinsPaid : prev.coinsPaid,
      forged: defAltar.forged || prev.forged,
    };
  });
  if (state.currentIsland === 6 && !state.yggdrasilTree) {
    state.yggdrasilTree = createDefaultYggdrasilTree(
      6,
      () => {
        state.nextId = (state.nextId ?? 7600) + 1;
        return state.nextId;
      },
      cx
    );
  }
  // Backfill floating elemental stone on Islands 1/3/5 if stone hasn't been obtained yet and a portal still stands
  const islandStone = getIslandElementalPortalStone(state.currentIsland);
  if (
    islandStone &&
    !(state.resources.elementalStones[islandStone] ?? 0) &&
    !state.forgedStaves.includes(islandStone === 'fire' ? 'staff_fire' : islandStone === 'ice' ? 'staff_ice' : 'staff_thunder') &&
    state.portals &&
    !state.portals.some((p) => p.elementalStone === islandStone)
  ) {
    const standing = state.portals
      .filter((p) => !p.destroyed)
      .sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx));
    const chosen =
      standing.find((p) => (islandStone === 'ice' ? p.side === -1 : p.side === 1)) ?? standing[0];
    if (chosen) chosen.elementalStone = islandStone;
  }
  // Upgrade pre-v2.53 saved portals to 3x HP once, preserving current HP percentage
  const migratePortalList = (list: WorldState['portals'] | undefined, islandId: number) => {
    if (!list?.length) return;
    const minNewBase = getPortalBaseHp(islandId, state.difficulty ?? 'normal');
    for (const p of list) {
      if (p.maxHp > 0 && p.maxHp < minNewBase * 0.95) {
        p.maxHp = Math.round(p.maxHp * 3);
        p.hp = p.destroyed ? 0 : Math.min(p.maxHp, Math.round(p.hp * 3));
      }
    }
  };
  migratePortalList(state.portals, state.currentIsland);
  for (const isl of state.islands ?? []) {
    migratePortalList(isl.snapshot?.portals, isl.id);
  }
  // Ensure every island in existing saves has accessible Wood (trees) & Stone (rocks) inside inner portals
  const allocMigratedId = () => {
    state.nextId = (state.nextId ?? 7800) + 1;
    return state.nextId;
  };
  backfillIslandWoodAndStone(state.currentIsland, state, state.difficulty ?? 'normal', allocMigratedId);
  for (const isl of state.islands ?? []) {
    if (isl.snapshot) {
      if (!isl.snapshot.warehouses || isl.snapshot.warehouses.length < 3) {
        const sCx = isl.snapshot.centerX ?? Math.round((isl.snapshot.worldWidth || 2800) / 2);
        const defs = createDefaultWarehouses(allocMigratedId, sCx);
        const ex = isl.snapshot.warehouses ?? [];
        isl.snapshot.warehouses = defs.map((d) => ex.find((wItem) => wItem.kind === d.kind) ?? d);
      }
      backfillIslandWoodAndStone(isl.id, isl.snapshot, state.difficulty ?? 'normal', allocMigratedId);
    }
  }
  if (state.shops && !state.shops.some((s) => s.kind === 'spear')) {
    state.nextId = (state.nextId ?? 7500) + 1;
    state.shops.unshift({
      id: state.nextId,
      kind: 'spear',
      x: cx - 182,
      built: (state.hall?.level ?? 0) >= 1,
      stock: 0,
      maxStock: 4,
      coinsPaid: 0,
    });
  }
  if (state.boat) {
    state.boat.crewSpearmen = state.boat.crewSpearmen ?? 0;
  }
  if (state.godShrine) {
    state.godShrine.ritualActive = state.godShrine.ritualActive ?? false;
    state.godShrine.tributeNeeded = state.godShrine.tributeNeeded ?? 0;
    state.godShrine.tributeCompleted = state.godShrine.tributeCompleted ?? 0;
    state.godShrine.tributeQueueIds = state.godShrine.tributeQueueIds ?? [];
    state.godShrine.ascenderId = state.godShrine.ascenderId ?? null;
    state.godShrine.ascendProgress = state.godShrine.ascendProgress ?? 0;
  }
  if (!state.towers || state.towers.length === 0) {
    let tid = (state.nextId ?? 5000) + 1;
    state.towers = [
      { id: tid++, x: CENTER_X - 256, side: -1, tier: 'inner', level: 0, destroyed: false, previousLevel: 0, hp: 0, maxHp: 0, underConstruction: false, buildProgress: 0, targetLevel: 0, coinsPaid: 0, hitFlash: 0 },
      { id: tid++, x: CENTER_X + 256, side: 1, tier: 'inner', level: 0, destroyed: false, previousLevel: 0, hp: 0, maxHp: 0, underConstruction: false, buildProgress: 0, targetLevel: 0, coinsPaid: 0, hitFlash: 0 },
      { id: tid++, x: CENTER_X - 558, side: -1, tier: 'outer', level: 0, destroyed: false, previousLevel: 0, hp: 0, maxHp: 0, underConstruction: false, buildProgress: 0, targetLevel: 0, coinsPaid: 0, hitFlash: 0 },
      { id: tid++, x: CENTER_X + 558, side: 1, tier: 'outer', level: 0, destroyed: false, previousLevel: 0, hp: 0, maxHp: 0, underConstruction: false, buildProgress: 0, targetLevel: 0, coinsPaid: 0, hitFlash: 0 },
    ];
    state.nextId = tid + 1;
  }
  if (!state.islandBuffs) {
    state.islandBuffs =
      state.currentIsland >= 2
        ? [
            { kind: 'construction', x: CENTER_X - 495, active: false, coinsPaid: 0 },
            { kind: 'forge', x: CENTER_X + 518, active: false, coinsPaid: 0 },
          ]
        : [];
  }
  state.rockRegrowQueue = state.rockRegrowQueue ?? 0;
  state.rockRegrowTimer = state.rockRegrowTimer ?? 0;
  state.treeRegrowQueue = state.treeRegrowQueue ?? 0;
  state.treeRegrowTimer = state.treeRegrowTimer ?? 0;
  for (const def of ISLAND_DEFINITIONS) {
    const existing = state.islands.find((i) => i.id === def.id);
    if (!existing) {
      state.islands.push({
        id: def.id,
        colonized: false,
        visited: false,
        revealed: def.id === 1 || def.id === 2 || def.id === 3,
        conquered: false,
        dockBuilt: false,
        boatBuilt: false,
        hallLevel: 0,
        wallsBuilt: 0,
        diamondsCollected: 0,
        godUnlocked: false,
        mountUnlocked: false,
        constructionBuff: false,
        forgeBuff: false,
      });
    } else {
      existing.constructionBuff = existing.constructionBuff ?? false;
      existing.forgeBuff = existing.forgeBuff ?? false;
      const portalsCleared =
        existing.snapshot?.portals && existing.snapshot.portals.length > 0
          ? existing.snapshot.portals.every((p) => p.destroyed)
          : false;
      existing.conquered =
        existing.conquered ??
        (def.id === 1
          ? Boolean(existing.boatBuilt)
          : portalsCleared || (Boolean(existing.dockBuilt) && (existing.hallLevel ?? 0) >= 2));
      existing.revealed =
        existing.revealed ??
        Boolean(def.id === 1 || existing.visited || existing.conquered);
    }
  }
  state.islands.sort((a, b) => a.id - b.id);
  // Ensure at most 2 new unconquered islands are revealed from the clouds for migrated saves
  const byId = new Map(state.islands.map((isl) => [isl.id, isl]));
  const conqueredIds = new Set<number>([1]);
  for (const isl of state.islands) {
    if (isl.conquered) conqueredIds.add(isl.id);
  }
  const countOpenNew = () =>
    state.islands.filter((isl) => isl.id > 1 && isl.revealed && !isl.conquered).length;
  while (countOpenNew() < 2) {
    let pick: number | null = null;
    for (const src of Array.from(conqueredIds).sort((a, b) => b - a)) {
      for (const nxt of getIslandMapNode(src).connections) {
        const tIsl = byId.get(nxt);
        if (tIsl && !tIsl.revealed && !tIsl.conquered) {
          pick = nxt;
          break;
        }
      }
      if (pick !== null) break;
    }
    if (pick === null) break;
    const picked = byId.get(pick);
    if (!picked) break;
    picked.revealed = true;
  }
  for (const v of state.villagers ?? []) {
    v.assignedTowerId = v.assignedTowerId ?? null;
  }
  for (const m of state.monarchs ?? []) {
    m.flyTimer = m.flyTimer ?? 0;
    m.flyY = m.flyY ?? 0;
    m.roarTimer = m.roarTimer ?? 0;
    m.wolfBiteCooldown = m.wolfBiteCooldown ?? 0;
    m.weapon = m.weapon ?? null;
    m.weaponCooldown = m.weaponCooldown ?? 0;
    m.armor = m.armor ?? {};
    m.ridingElderId = m.ridingElderId ?? null;
    const armorBonus = computeArmorBonuses(m.armor);
    m.crownShieldReady = m.crownShieldReady ?? armorBonus.hasCrownShield;
    m.maxCoins = Math.max(30, 30 + Math.max(0, (state.hall?.level ?? 1) - 1) * 5 + armorBonus.pouchBonus);
  }
  return state;
}

/**
 * One-time migration from the single-slot v1 key into Slot 1 (index 0)
 * so existing players never lose their progress when upgrading to 8 slots.
 */
function migrateLegacySaveIfNeeded(): void {
  try {
    const rawLegacy = window.localStorage.getItem(LEGACY_SAVE_KEY);
    if (!rawLegacy) return;
    if (window.localStorage.getItem(slotKey(0))) return;
    const legacy = JSON.parse(rawLegacy) as LegacyPayload;
    if (!legacy || !legacy.state || !legacy.state.boat || !legacy.state.dock || !legacy.state.islands) return;
    const migrated: StoredPayload = {
      version: 2,
      slot: 0,
      savedAt: legacy.savedAt || Date.now(),
      state: { ...legacy.state, saveSlot: 0 },
    };
    window.localStorage.setItem(slotKey(0), JSON.stringify(migrated));
    window.localStorage.removeItem(LEGACY_SAVE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function buildRawSlotSummary(slot: number, payload: StoredPayload, payloadJson: string): StoredSlotRaw {
  const s = payload.state;
  return {
    slot,
    savedAt: payload.savedAt ?? Date.now(),
    payloadJson,
    island: s.currentIsland ?? 1,
    day: s.day ?? 1,
    kingdomLevel: s.hall?.level ?? 1,
    villagers: (s.villagers ?? []).filter((v) => v.role !== 'wanderer').length,
    gold: s.monarchs?.[0]?.coins ?? s.resources?.gold ?? 0,
    diamonds: s.monarchs?.[0]?.diamonds ?? s.resources?.diamonds ?? 0,
  };
}

export function saveCampaign(w: WorldState, slotOverride?: number): void {
  if (!w.crest.locked) return;
  const slot = Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.floor(slotOverride ?? w.saveSlot ?? 0)));
  w.saveSlot = slot;
  try {
    const pendingWithdrawCoins = (w.flyingCoins ?? []).filter(
      (fc) => fc.targetType === 'banker_withdraw'
    ).length;
    const pendingTributeCoins = (w.flyingCoins ?? []).filter(
      (fc) => fc.targetType === 'villager_tribute' && fc.targetId === 0
    ).length;
    const baseMonarch = w.monarchs[0];
    const tributeAdd = baseMonarch
      ? Math.min(pendingTributeCoins, Math.max(0, baseMonarch.maxCoins - baseMonarch.coins))
      : 0;
    const tributeOverflow = pendingTributeCoins - tributeAdd;
    const savedMonarch = baseMonarch
      ? { ...baseMonarch, coins: baseMonarch.coins + tributeAdd }
      : null;
    const extraBankerCoins = pendingWithdrawCoins + tributeOverflow;
    const cleanState: WorldState = {
      ...w,
      mode: 'playing',
      saveSlot: slot,
      monarchs: savedMonarch ? [savedMonarch] : [],
      resources: savedMonarch ? { ...w.resources, gold: savedMonarch.coins } : w.resources,
      banker:
        extraBankerCoins > 0
          ? { ...w.banker, balance: w.banker.balance + extraBankerCoins }
          : w.banker,
      activeCommand: 'none',
      touchCommandMode: 'none',
      commandFeedback: null,
      touchIndicator: null,
      activePrompt: null,
      flyingCoins: [],
    };
    const payload: StoredPayload = {
      version: 2,
      slot,
      savedAt: Date.now(),
      state: cleanState,
    };
    const serialized = JSON.stringify(payload);
    window.localStorage.setItem(slotKey(slot), serialized);
    cloudHooks.onSaveSlot?.(buildRawSlotSummary(slot, payload, serialized));
  } catch {
    // Ignore storage quota or sandbox restrictions gracefully
  }
}

export function loadCampaign(slotIndex?: number): WorldState | null {
  migrateLegacySaveIfNeeded();
  try {
    const targetSlot =
      typeof slotIndex === 'number'
        ? Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.floor(slotIndex)))
        : (getSavedCampaignSummary()?.slot ?? 0);
    const raw = window.localStorage.getItem(slotKey(targetSlot));
    if (!raw) return null;
    const payload = JSON.parse(raw) as StoredPayload;
    if (!payload || !payload.state) return null;
    return hydrateState(payload.state, targetSlot);
  } catch {
    return null;
  }
}

export function deleteCampaignSlot(slotIndex: number): void {
  const clamped = Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.floor(slotIndex)));
  try {
    window.localStorage.removeItem(slotKey(clamped));
  } catch {
    // Ignore
  }
  cloudHooks.onDeleteSlot?.(clamped);
}

/**
 * Lists raw serialized campaign payloads for the currently active account namespace.
 */
export function listRawSlotPayloads(): StoredSlotRaw[] {
  migrateLegacySaveIfNeeded();
  const out: StoredSlotRaw[] = [];
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    try {
      const raw = window.localStorage.getItem(slotKey(i));
      if (!raw) continue;
      const payload = JSON.parse(raw) as StoredPayload;
      if (!payload || !payload.state || !payload.state.boat || !payload.state.islands) continue;
      out.push(buildRawSlotSummary(i, payload, raw));
    } catch {
      // Ignore corrupt slot
    }
  }
  return out;
}

/**
 * Writes a campaign payload downloaded from Google Cloud (Firestore) into the active account namespace.
 */
export function applyCloudSlotPayload(slot: number, payloadJson: string): boolean {
  const clamped = Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.floor(slot)));
  try {
    const payload = JSON.parse(payloadJson) as StoredPayload;
    if (!payload || !payload.state || !payload.state.boat || !payload.state.islands) return false;
    payload.slot = clamped;
    payload.state.saveSlot = clamped;
    window.localStorage.setItem(slotKey(clamped), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * On a player's very first Google sign-in on this device, migrates any pre-existing local guest
 * campaigns into the Google account namespace if the account has no campaigns yet.
 */
export function migrateGuestSlotsIfEmpty(): StoredSlotRaw[] {
  if (!activeAccountUid) return [];
  migrateLegacySaveIfNeeded();
  const migrated: StoredSlotRaw[] = [];
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    try {
      if (window.localStorage.getItem(slotKey(i))) continue;
      const guestRaw = window.localStorage.getItem(slotKey(i, null));
      if (!guestRaw) continue;
      const payload = JSON.parse(guestRaw) as StoredPayload;
      if (!payload || !payload.state || !payload.state.boat || !payload.state.islands) continue;
      window.localStorage.setItem(slotKey(i), guestRaw);
      migrated.push(buildRawSlotSummary(i, payload, guestRaw));
    } catch {
      // Ignore
    }
  }
  return migrated;
}

export function listCampaignSlots(): Array<SavedCampaignSummary | null> {
  migrateLegacySaveIfNeeded();
  const list: Array<SavedCampaignSummary | null> = [];
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    try {
      const raw = window.localStorage.getItem(slotKey(i));
      if (!raw) {
        list.push(null);
        continue;
      }
      const payload = JSON.parse(raw) as StoredPayload;
      if (!payload || !payload.state || !payload.state.boat || !payload.state.islands) {
        list.push(null);
        continue;
      }
      const s = payload.state;
      const vList = (s.villagers ?? []).filter((v) => v.role !== 'wanderer');
      let archers = 0;
      let warriors = 0;
      let spearmen = 0;
      let builders = 0;
      let producers = 0;
      let citizens = 0;
      for (const v of vList) {
        if (v.role === 'archer') archers++;
        else if (v.role === 'warrior') warriors++;
        else if (v.role === 'spearman') spearmen++;
        else if (v.role === 'builder') builders++;
        else if (v.role === 'producer') producers++;
        else citizens++;
      }

      const monarch = s.monarchs?.[0];
      const rescuedElderIds = new Set<string>(
        (s.elders ?? []).filter((e) => e.rescued).map((e) => e.id)
      );
      const weaponSet = new Set<string>(s.forgedStaves ?? []);
      if (s.weaponShrine?.claimedByPlayerUid) weaponSet.add(s.weaponShrine.weaponId);
      if (monarch?.weapon) weaponSet.add(monarch.weapon);

      let totalWood = Math.floor(s.resources?.wood ?? 0);
      let totalStone = Math.floor(s.resources?.stone ?? 0);
      let totalIron = Math.floor(s.resources?.iron ?? 0);
      let totalBankGold = Math.floor(s.banker?.balance ?? 0);
      let preciousOres = Object.values(s.resources?.preciousOres ?? {}).reduce(
        (sum, n) => sum + (Number(n) || 0),
        0
      );

      for (const isl of s.islands ?? []) {
        const snap = isl.snapshot;
        if (!snap) continue;
        for (const se of snap.elders ?? []) {
          if (se.rescued) rescuedElderIds.add(se.id);
        }
        if (snap.weaponShrine?.claimedByPlayerUid) {
          weaponSet.add(snap.weaponShrine.weaponId);
        }
        if (isl.id !== (s.currentIsland ?? 1)) {
          if (snap.islandResources) {
            totalWood += Math.floor(snap.islandResources.wood ?? 0);
            totalStone += Math.floor(snap.islandResources.stone ?? 0);
            totalIron += Math.floor(snap.islandResources.iron ?? 0);
            preciousOres += Object.values(snap.islandResources.preciousOres ?? {}).reduce(
              (sum, n) => sum + (Number(n) || 0),
              0
            );
          }
          totalBankGold += Math.floor(snap.bankerBalance ?? 0);
        }
      }

      const elementalStones = (['fire', 'ice', 'thunder'] as const).filter(
        (k) => (s.resources?.elementalStones?.[k] ?? 0) > 0
      );

      const armorCount = Object.keys(monarch?.armor ?? {}).length;

      list.push({
        slot: i,
        island: s.currentIsland ?? 1,
        day: s.day ?? 1,
        crest: s.crest,
        villagers: vList.length,
        gold: monarch?.coins ?? s.resources?.gold ?? 0,
        bankGold: totalBankGold,
        diamonds: monarch?.diamonds ?? s.resources?.diamonds ?? 0,
        archers,
        warriors,
        spearmen,
        builders,
        producers,
        citizens,
        elders: rescuedElderIds.size,
        wood: totalWood,
        stone: totalStone,
        iron: totalIron,
        preciousOres: Math.floor(preciousOres),
        yggdrasilWood: Math.floor(s.resources?.yggdrasilWood ?? 0),
        elementalStones,
        weaponsCount: weaponSet.size,
        equippedWeapon: monarch?.weapon ?? null,
        armorCount,
        godsCount: (s.unlockedGods ?? []).length,
        savedAt: payload.savedAt ?? Date.now(),
      });
    } catch {
      list.push(null);
    }
  }
  return list;
}

export function countSavedCampaigns(): number {
  return listCampaignSlots().filter((s) => s !== null).length;
}

export function findFirstEmptySlot(): number {
  const slots = listCampaignSlots();
  return slots.findIndex((s) => s === null);
}

export function getSavedCampaignSummary(): SavedCampaignSummary | null {
  const filled = listCampaignSlots().filter((s): s is SavedCampaignSummary => s !== null);
  if (filled.length === 0) return null;
  filled.sort((a, b) => b.savedAt - a.savedAt);
  return filled[0];
}

export function hasSavedCampaign(): boolean {
  return getSavedCampaignSummary() !== null;
}

/**
 * Exports all 8 campaign slots to a portable JSON backup file so players can
 * preserve their campaigns forever across browsers and devices.
 */
export function exportAllSavesJson(): string {
  migrateLegacySaveIfNeeded();
  const slots: Record<string, StoredPayload> = {};
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    try {
      const raw = window.localStorage.getItem(slotKey(i));
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredPayload;
      if (parsed && parsed.state) {
        slots[String(i)] = parsed;
      }
    } catch {
      // Ignore corrupt slot
    }
  }
  return JSON.stringify(
    {
      app: 'corona-sagas',
      backupVersion: 2,
      exportedAt: new Date().toISOString(),
      slots,
    },
    null,
    2
  );
}

/**
 * Imports campaign slots from a previously exported JSON backup.
 * Returns the number of slots successfully restored.
 */
export function importAllSavesJson(rawJson: string): number {
  try {
    const data = JSON.parse(rawJson) as {
      app?: string;
      slots?: Record<string, StoredPayload>;
    };
    if (!data || data.app !== 'corona-sagas' || !data.slots || typeof data.slots !== 'object') {
      return 0;
    }
    let imported = 0;
    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      const entry = data.slots[String(i)];
      if (entry && entry.state && entry.state.boat && entry.state.islands) {
        const clean: StoredPayload = {
          version: 2,
          slot: i,
          savedAt: entry.savedAt || Date.now(),
          state: { ...entry.state, saveSlot: i },
        };
        window.localStorage.setItem(slotKey(i), JSON.stringify(clean));
        imported++;
      }
    }
    return imported;
  } catch {
    return 0;
  }
}
