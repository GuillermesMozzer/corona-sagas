import { sound } from '../audio/sound';
import { getLanguage } from '../i18n/translations';
import type { DifficultyId } from '../types';
import {
  getHordeUpgradeCost,
  HORDE_COLS,
  HORDE_ROWS,
  HORDE_TOTAL_WAVES,
  HORDE_UNIT_DEFS,
  HORDE_WAVE_INTERVAL,
  loadHordeProgress,
  saveHordeProgress,
  type HordeEnemy,
  type HordeEnemyType,
  type HordeQueuedSpawn,
  type HordeResourceCost,
  type HordeState,
  type HordeUnit,
  type HordeUnitType,
} from './hordeTypes';

function getDifficultyMult(diff: DifficultyId): { hp: number; dmg: number; count: number; goldBonus: number } {
  if (diff === 'easy') return { hp: 0.82, dmg: 0.8, count: 0.85, goldBonus: 1.2 };
  if (diff === 'hard') return { hp: 1.28, dmg: 1.22, count: 1.18, goldBonus: 0.92 };
  return { hp: 1.0, dmg: 1.0, count: 1.0, goldBonus: 1.0 };
}

export function createHordeState(islandId: number, difficulty: DifficultyId): HordeState {
  const safeIsland = Math.max(1, Math.min(9, Math.round(islandId)));
  const startGold = difficulty === 'easy' ? 70 : difficulty === 'hard' ? 50 : 60;
  const startWood = difficulty === 'easy' ? 35 : 25;
  const startStone = difficulty === 'easy' ? 20 : 15;
  const lang = getLanguage();
  const introBanner =
    lang === 'en'
      ? `ISLAND ${safeIsland} · PREPARE YOUR DEFENSES!`
      : lang === 'es'
      ? `ISLA ${safeIsland} · ¡PREPARA TUS DEFENSAS!`
      : `ILHA ${safeIsland} · PREPARE SUAS DEFESAS!`;

  return {
    islandId: safeIsland,
    difficulty,
    phase: 'prep',
    paused: false,
    speedMult: 1,
    elapsed: 0,

    kingdomHp: 100,
    kingdomMaxHp: 100,
    kingdomHitFlash: 0,
    screenShake: 0,

    gold: startGold,
    wood: startWood,
    stone: startStone,

    wave: 0,
    totalWaves: HORDE_TOTAL_WAVES,
    nextWaveTimer: HORDE_WAVE_INTERVAL,
    waveElapsed: 0,
    spawnQueue: [],
    waveBannerText: introBanner,
    waveBannerTimer: 3.4,

    nextId: 1,
    units: [],
    enemies: [],
    projectiles: [],
    floatTexts: [],
    particles: [],
    kills: 0,

    cooldowns: {
      farmer: 0,
      builder: 0,
      archer: 0,
      spearman: 0,
      swordsman: 0,
      wall: 0,
    },

    selectedTool: 'farmer',
    selectedUnitId: null,
    hoverCell: null,
    statusMsg: '',
    statusMsgTimer: 0,
  };
}

export function canAffordHorde(h: HordeState, cost: HordeResourceCost): boolean {
  return h.gold >= cost.gold && h.wood >= cost.wood && h.stone >= cost.stone;
}

function spendHorde(h: HordeState, cost: HordeResourceCost): void {
  h.gold = Math.max(0, h.gold - cost.gold);
  h.wood = Math.max(0, h.wood - cost.wood);
  h.stone = Math.max(0, h.stone - cost.stone);
}

function setStatus(h: HordeState, msg: string, dur = 2.2): void {
  h.statusMsg = msg;
  h.statusMsgTimer = dur;
}

function addFloatText(h: HordeState, x: number, y: number, text: string, color: string): void {
  h.floatTexts.push({
    id: h.nextId++,
    x,
    y,
    text,
    color,
    timer: 1.25,
    maxTimer: 1.25,
  });
}

function spawnParticles(h: HordeState, x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = 0.6 + Math.random() * 1.9;
    h.particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - 0.6,
      color,
      size: 1.5 + Math.random() * 1.8,
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.6,
    });
  }
}

export function getUnitEffectiveStats(u: HordeUnit): {
  damage: number;
  maxHp: number;
  farmGold: number;
  farmWood: number;
  farmStone: number;
} {
  const def = HORDE_UNIT_DEFS[u.type];
  const dmgMult = u.level === 1 ? 1 : u.level === 2 ? 1.48 : 2.05;
  const hpMult = u.level === 1 ? 1 : u.level === 2 ? 1.45 : 2.05;
  const farmMult = u.level === 1 ? 1 : u.level === 2 ? 1.5 : 2.15;
  return {
    damage: Math.round(def.damage * dmgMult),
    maxHp: Math.round(def.maxHp * hpMult),
    farmGold: Math.round(def.farmGold * farmMult),
    farmWood: Math.round(def.farmWood * farmMult),
    farmStone: Math.round(def.farmStone * farmMult),
  };
}

function buildWaveSpawns(islandId: number, wave: number, difficulty: DifficultyId): HordeQueuedSpawn[] {
  const diff = getDifficultyMult(difficulty);
  const queue: HordeQueuedSpawn[] = [];
  // Progressive count across waves 1..10 and across islands 1..9
  const baseCount = Math.round((4 + wave * 2.4 + (islandId - 1) * 2.2) * diff.count);
  const waveDuration = Math.min(30, 12 + wave * 1.8);

  // Determine how many distinct lanes get pressured this wave (always randomized across 8 rows!)
  const laneOrder = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = laneOrder.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = laneOrder[i];
    laneOrder[i] = laneOrder[j];
    laneOrder[j] = tmp;
  }
  const activeLaneCount = Math.min(HORDE_ROWS, Math.max(2, Math.min(8, 2 + Math.floor(wave * 0.75) + Math.floor((islandId - 1) * 0.5))));

  const pickEnemyType = (idx: number): HordeEnemyType => {
    const r = Math.random();
    const powerTier = wave + Math.floor((islandId - 1) * 0.75);
    if (powerTier >= 7 && r < 0.16) return 'brute';
    if (powerTier >= 5 && r < 0.30) return 'ranger';
    if (powerTier >= 3 && r < 0.50) return 'shield';
    if (powerTier >= 2 && r < 0.72) return 'runner';
    // Guarantee at least one elite on mid/late waves
    if (wave >= 6 && idx === baseCount - 1) return 'brute';
    if (wave >= 4 && idx === Math.floor(baseCount / 2)) return 'shield';
    return 'draugr';
  };

  for (let i = 0; i < baseCount; i++) {
    const tNorm = baseCount <= 1 ? 0 : i / (baseCount - 1);
    // Slight clusters/bursts for exciting defense waves
    const burstJitter = (Math.random() - 0.5) * 1.1;
    const delay = Math.max(0.2, tNorm * waveDuration + burstJitter);
    const row = laneOrder[i % activeLaneCount];
    queue.push({ delay, type: pickEnemyType(i), row });
  }

  // Wave 10 Boss (Jarl Draugr) + extra bosses on higher islands!
  if (wave === HORDE_TOTAL_WAVES) {
    const bossCount = islandId >= 7 ? 2 : 1;
    for (let b = 0; b < bossCount; b++) {
      const bossRow = b === 0 ? 3 + Math.floor(Math.random() * 2) : (b * 4 + 1) % HORDE_ROWS;
      queue.push({
        delay: 4.5 + b * 6.0,
        type: 'boss',
        row: bossRow,
      });
    }
  }

  queue.sort((a, b) => a.delay - b.delay);
  return queue;
}

function createEnemyEntity(
  id: number,
  type: HordeEnemyType,
  row: number,
  islandId: number,
  wave: number,
  difficulty: DifficultyId
): HordeEnemy {
  const diff = getDifficultyMult(difficulty);
  const islandHpMult = 1 + (islandId - 1) * 0.25;
  const waveHpMult = 1 + (wave - 1) * 0.11;
  const islandSpdMult = 1 + (islandId - 1) * 0.04;
  const hpScale = islandHpMult * waveHpMult * diff.hp;
  const dmgScale = (1 + (islandId - 1) * 0.16 + (wave - 1) * 0.05) * diff.dmg;

  let baseHp = 54;
  let speed = 0.48;
  let damage = 11;
  let attackCooldown = 1.15;
  let rangeCols = 0.38;
  let rewardGold = 4;

  if (type === 'runner') {
    baseHp = 38;
    speed = 0.88;
    damage = 9;
    attackCooldown = 0.85;
    rewardGold = 5;
  } else if (type === 'shield') {
    baseHp = 132;
    speed = 0.38;
    damage = 14;
    attackCooldown = 1.25;
    rewardGold = 7;
  } else if (type === 'ranger') {
    baseHp = 62;
    speed = 0.44;
    damage = 12;
    attackCooldown = 1.75;
    rangeCols = 4.1;
    rewardGold = 8;
  } else if (type === 'brute') {
    baseHp = 235;
    speed = 0.30;
    damage = 28;
    attackCooldown = 1.5;
    rewardGold = 12;
  } else if (type === 'boss') {
    baseHp = 680;
    speed = 0.24;
    damage = 44;
    attackCooldown = 1.55;
    rewardGold = 35;
  }

  const maxHp = Math.max(20, Math.round(baseHp * hpScale));
  return {
    id,
    type,
    row,
    x: HORDE_COLS + 0.35 + Math.random() * 0.25,
    hp: maxHp,
    maxHp,
    speed: speed * islandSpdMult,
    damage: Math.max(4, Math.round(damage * dmgScale)),
    attackCooldown,
    attackTimer: 0.3,
    rangeCols,
    rewardGold: Math.max(3, Math.round(rewardGold * diff.goldBonus)),
    animTime: Math.random() * 6,
    hitFlash: 0,
    attackFlash: 0,
    engagedUnitId: null,
  };
}

export function startNextHordeWave(h: HordeState): void {
  if (h.phase === 'victory' || h.phase === 'defeat') return;
  if (h.wave >= h.totalWaves) return;

  h.wave += 1;
  h.phase = 'wave';
  h.waveElapsed = 0;
  h.nextWaveTimer = HORDE_WAVE_INTERVAL;
  h.spawnQueue = buildWaveSpawns(h.islandId, h.wave, h.difficulty);

  const lang = getLanguage();
  const isBoss = h.wave === h.totalWaves;
  h.waveBannerText = isBoss
    ? lang === 'en'
      ? `FINAL WAVE ${h.wave}/${h.totalWaves} · JARL DRAUGR BOSS!`
      : lang === 'es'
      ? `HORDA FINAL ${h.wave}/${h.totalWaves} · ¡JEFE JARL DRAUGR!`
      : `HORDA FINAL ${h.wave}/${h.totalWaves} · CHEFE JARL DRAUGR!`
    : lang === 'en'
    ? `WAVE ${h.wave}/${h.totalWaves} APPROACHING!`
    : lang === 'es'
    ? `¡HORDA ${h.wave}/${h.totalWaves} AVANZANDO!`
    : `HORDA ${h.wave}/${h.totalWaves} A CAMINHO!`;
  h.waveBannerTimer = 3.2;
  sound.playHorn(true);
}

export function callNextHordeWaveEarly(h: HordeState): boolean {
  if (h.phase !== 'prep' || h.paused) return false;
  const bonus = Math.max(4, Math.min(12, Math.round(h.nextWaveTimer * 0.28)));
  h.gold += bonus;
  addFloatText(h, 2.2, 1.2, `+${bonus}g`, '#ffe58a');
  sound.playCoinPickup();
  startNextHordeWave(h);
  return true;
}

export function selectHordeTool(h: HordeState, tool: HordeUnitType | 'remove' | null): void {
  if (h.selectedTool === tool) {
    h.selectedTool = null;
  } else {
    h.selectedTool = tool;
    h.selectedUnitId = null;
  }
  sound.playCoinSlot();
}

export function clickHordeCell(h: HordeState, row: number, col: number): boolean {
  if (h.phase === 'victory' || h.phase === 'defeat' || h.paused) return false;
  if (row < 0 || row >= HORDE_ROWS || col < 0 || col >= HORDE_COLS) return false;

  const existing = h.units.find((u) => u.row === row && u.col === col);
  const lang = getLanguage();

  // Remove tool
  if (h.selectedTool === 'remove') {
    if (!existing) return false;
    removeUnitById(h, existing.id);
    return true;
  }

  // Clicking an existing unit when no placement card is active (or clicking same cell) -> inspect/select for upgrade
  if (existing) {
    if (h.selectedTool === null || h.selectedUnitId === existing.id) {
      h.selectedUnitId = h.selectedUnitId === existing.id ? null : existing.id;
      sound.playCoinSlot();
      return true;
    }
    // Occupied cell while trying to place -> select existing unit instead and inform gently
    h.selectedTool = null;
    h.selectedUnitId = existing.id;
    sound.playCoinSlot();
    return true;
  }

  // Placing a new unit
  if (!h.selectedTool) {
    h.selectedUnitId = null;
    return false;
  }

  const def = HORDE_UNIT_DEFS[h.selectedTool];
  if (h.cooldowns[def.type] > 0.05) {
    sound.playInsufficient();
    setStatus(
      h,
      lang === 'en'
        ? `Recharging (${Math.ceil(h.cooldowns[def.type])}s)...`
        : `Recarregando (${Math.ceil(h.cooldowns[def.type])}s)...`
    );
    return false;
  }

  if (!canAffordHorde(h, def.cost)) {
    sound.playInsufficient();
    const parts: string[] = [];
    if (h.gold < def.cost.gold) parts.push(`${def.cost.gold}g`);
    if (h.wood < def.cost.wood) parts.push(`${def.cost.wood} Mad`);
    if (h.stone < def.cost.stone) parts.push(`${def.cost.stone} Ped`);
    setStatus(
      h,
      lang === 'en' ? `Need: ${parts.join(' · ')}` : `Falta: ${parts.join(' · ')}`
    );
    return false;
  }

  spendHorde(h, def.cost);
  h.cooldowns[def.type] = def.cooldown;
  const newUnit: HordeUnit = {
    id: h.nextId++,
    type: def.type,
    row,
    col,
    level: 1,
    hp: def.maxHp,
    maxHp: def.maxHp,
    attackTimer: def.attackCooldown * 0.25,
    farmTimer: def.farmInterval * 0.55,
    animTime: Math.random() * 5,
    attackFlash: 0,
    hitFlash: 0,
  };
  h.units.push(newUnit);
  h.selectedUnitId = null;
  spawnParticles(h, col + 0.5, row + 0.65, def.accentColor, 8);
  sound.playBuildComplete();
  return true;
}

export function upgradeSelectedHordeUnit(h: HordeState): boolean {
  if (!h.selectedUnitId || h.paused) return false;
  const unit = h.units.find((u) => u.id === h.selectedUnitId);
  if (!unit || unit.level >= 3) return false;
  const cost = getHordeUpgradeCost(unit.type, unit.level);
  if (!cost) return false;
  if (!canAffordHorde(h, cost)) {
    sound.playInsufficient();
    setStatus(
      h,
      getLanguage() === 'en' ? 'Not enough resources to upgrade!' : 'Recursos insuficientes para evoluir!'
    );
    return false;
  }
  spendHorde(h, cost);
  unit.level = (unit.level + 1) as 2 | 3;
  const stats = getUnitEffectiveStats(unit);
  const hpGain = stats.maxHp - unit.maxHp;
  unit.maxHp = stats.maxHp;
  unit.hp = Math.min(unit.maxHp, unit.hp + Math.max(hpGain, Math.round(unit.maxHp * 0.45)));
  addFloatText(h, unit.col + 0.5, unit.row + 0.2, `NV.${unit.level}!`, '#ffe58a');
  spawnParticles(h, unit.col + 0.5, unit.row + 0.5, '#ffe58a', 12);
  sound.playBuildComplete();
  return true;
}

export function removeUnitById(h: HordeState, unitId: number): boolean {
  const idx = h.units.findIndex((u) => u.id === unitId);
  if (idx < 0) return false;
  const unit = h.units[idx];
  const base = HORDE_UNIT_DEFS[unit.type].cost;
  const refundGold = Math.round(base.gold * 0.5 * unit.level);
  const refundWood = Math.round(base.wood * 0.5 * unit.level);
  const refundStone = Math.round(base.stone * 0.5 * unit.level);
  h.gold += refundGold;
  h.wood += refundWood;
  h.stone += refundStone;
  h.units.splice(idx, 1);
  if (h.selectedUnitId === unitId) h.selectedUnitId = null;
  addFloatText(h, unit.col + 0.5, unit.row + 0.35, `+${refundGold}g`, '#ffd76a');
  spawnParticles(h, unit.col + 0.5, unit.row + 0.5, '#c2b39c', 7);
  sound.playHammer();
  return true;
}

export function removeSelectedHordeUnit(h: HordeState): boolean {
  if (!h.selectedUnitId || h.paused) return false;
  return removeUnitById(h, h.selectedUnitId);
}

function completeIslandVictory(h: HordeState): void {
  h.phase = 'victory';
  const hpPct = h.kingdomHp / Math.max(1, h.kingdomMaxHp);
  const stars = hpPct >= 0.85 ? 3 : hpPct >= 0.45 ? 2 : 1;
  const progress = loadHordeProgress();
  const prev = progress.completedIslands[h.islandId];
  progress.completedIslands[h.islandId] = {
    stars: Math.max(prev?.stars ?? 0, stars),
    bestHpPct: Math.max(prev?.bestHpPct ?? 0, Math.round(hpPct * 100)),
  };
  if (h.islandId >= progress.maxUnlockedIsland && h.islandId < 9) {
    progress.maxUnlockedIsland = h.islandId + 1;
  }
  saveHordeProgress(progress);
  sound.playHorn(false);
  sound.playBuildComplete();
}

export function stepHorde(h: HordeState, rawDt: number): void {
  if (h.paused || h.phase === 'victory' || h.phase === 'defeat') return;

  const dt = Math.min(0.05, rawDt) * h.speedMult;
  h.elapsed += dt;
  if (h.kingdomHitFlash > 0) h.kingdomHitFlash = Math.max(0, h.kingdomHitFlash - dt * 2.5);
  if (h.screenShake > 0) h.screenShake = Math.max(0, h.screenShake - dt * 3.5);
  if (h.waveBannerTimer > 0) h.waveBannerTimer = Math.max(0, h.waveBannerTimer - rawDt);
  if (h.statusMsgTimer > 0) h.statusMsgTimer = Math.max(0, h.statusMsgTimer - rawDt);

  // 1. Card cooldowns
  (Object.keys(h.cooldowns) as HordeUnitType[]).forEach((k) => {
    if (h.cooldowns[k] > 0) h.cooldowns[k] = Math.max(0, h.cooldowns[k] - dt);
  });

  // 2. Wave phase management (40s between waves, 10 waves total)
  if (h.phase === 'prep') {
    h.nextWaveTimer -= dt;
    if (h.nextWaveTimer <= 0) {
      startNextHordeWave(h);
    }
  } else if (h.phase === 'wave') {
    h.waveElapsed += dt;
    while (h.spawnQueue.length > 0 && h.spawnQueue[0].delay <= h.waveElapsed) {
      const next = h.spawnQueue.shift()!;
      h.enemies.push(createEnemyEntity(h.nextId++, next.type, next.row, h.islandId, h.wave, h.difficulty));
    }
    if (h.spawnQueue.length === 0 && h.enemies.length === 0) {
      if (h.wave >= h.totalWaves) {
        completeIslandVictory(h);
        return;
      }
      // Wave cleared! Start 40-second breather + wave clear bonus!
      h.phase = 'prep';
      h.nextWaveTimer = HORDE_WAVE_INTERVAL;
      const clearGold = 12 + h.wave * 3;
      const clearWood = 6 + h.wave;
      const clearStone = 4 + Math.floor(h.wave * 0.8);
      h.gold += clearGold;
      h.wood += clearWood;
      h.stone += clearStone;
      const lang = getLanguage();
      h.waveBannerText =
        lang === 'en'
          ? `WAVE ${h.wave} CLEARED! +${clearGold}g +${clearWood}W +${clearStone}S`
          : lang === 'es'
          ? `¡HORDA ${h.wave} SUPERADA! +${clearGold}g +${clearWood}M +${clearStone}P`
          : `HORDA ${h.wave} VENCIDA! +${clearGold}g +${clearWood}Mad +${clearStone}Ped`;
      h.waveBannerTimer = 3.0;
      sound.playCoinPickup();
    }
  }

  // 3. Units: Economy farming, Mason passive repair, and Combat (Archer 12 / Spearman 3 / Swordsman 1)
  for (const u of h.units) {
    u.animTime += dt * 4.5;
    if (u.attackFlash > 0) u.attackFlash = Math.max(0, u.attackFlash - dt * 3.8);
    if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 4.0);

    const def = HORDE_UNIT_DEFS[u.type];
    const stats = getUnitEffectiveStats(u);

    // Farmer & Builder resource production
    if (def.farmInterval > 0) {
      u.farmTimer -= dt;
      if (u.farmTimer <= 0) {
        u.farmTimer = def.farmInterval;
        u.attackFlash = 0.7;
        if (stats.farmGold > 0) {
          h.gold += stats.farmGold;
          addFloatText(h, u.col + 0.5, u.row + 0.15, `+${stats.farmGold}g`, '#ffe58a');
          spawnParticles(h, u.col + 0.5, u.row + 0.35, '#ffe58a', 4);
        }
        if (stats.farmWood > 0 || stats.farmStone > 0) {
          h.wood += stats.farmWood;
          h.stone += stats.farmStone;
          addFloatText(h, u.col + 0.5, u.row + 0.12, `+${stats.farmWood}M +${stats.farmStone}P`, '#d8b484');
          spawnParticles(h, u.col + 0.5, u.row + 0.35, '#c29b68', 4);
          // Mason also repairs damaged adjacent units/walls!
          const repairAmt = 10 * u.level;
          for (const ally of h.units) {
            if (ally.id === u.id || ally.hp >= ally.maxHp) continue;
            const dRow = Math.abs(ally.row - u.row);
            const dCol = Math.abs(ally.col - u.col);
            if (dRow <= 1 && dCol <= 1) {
              ally.hp = Math.min(ally.maxHp, ally.hp + repairAmt);
              addFloatText(h, ally.col + 0.5, ally.row + 0.2, `+${repairAmt}HP`, '#7be39b');
              break;
            }
          }
        }
      }
      continue;
    }

    // Combat units
    if (def.damage <= 0) continue;
    u.attackTimer -= dt;
    if (u.attackTimer > 0) continue;

    // Find enemies in same horizontal lane within this unit's exact range
    const maxReachX =
      u.type === 'archer'
        ? HORDE_COLS + 0.65
        : u.type === 'spearman'
        ? u.col + 3.48 // up to 3 tiles ahead
        : u.col + 1.48; // swordsman: 1 tile ahead (melee)
    const minReachX = u.col - 0.18;

    const targets = h.enemies
      .filter((e) => e.row === u.row && e.hp > 0 && e.x >= minReachX && e.x <= maxReachX)
      .sort((a, b) => a.x - b.x);

    if (targets.length === 0) continue;

    u.attackTimer = def.attackCooldown;
    u.attackFlash = 1.0;

    if (u.type === 'archer') {
      // Shoot full-lane arrow projectile
      h.projectiles.push({
        id: h.nextId++,
        fromEnemy: false,
        kind: 'arrow',
        row: u.row,
        x: u.col + 0.72,
        vx: 10.5,
        damage: stats.damage,
        life: 2.0,
      });
      sound.playBowShot();
    } else if (u.type === 'spearman') {
      // Mid-range piercing thrust (up to 3 tiles ahead, pierces up to 2 enemies!)
      const hitTargets = targets.slice(0, def.pierceCount);
      for (const target of hitTargets) {
        damageEnemy(h, target, stats.damage, '#69c8ff');
      }
      // Visual spear energy wave travelling out to target
      const furthestX = Math.min(u.col + 3.35, hitTargets[hitTargets.length - 1].x);
      h.projectiles.push({
        id: h.nextId++,
        fromEnemy: false,
        kind: 'spear_wave',
        row: u.row,
        x: u.col + 0.75,
        vx: 13.5,
        damage: 0,
        maxX: furthestX,
        life: 0.24,
      });
      sound.playHit();
    } else if (u.type === 'swordsman') {
      // Heavy close-range Nordic broadsword cleave (1 tile, highest damage!)
      const primary = targets[0];
      damageEnemy(h, primary, stats.damage, '#ff9c63');
      spawnParticles(h, primary.x, primary.row + 0.5, '#ffe58a', 6);
      sound.playHit();
    }
  }

  // 4. Projectiles
  for (let i = h.projectiles.length - 1; i >= 0; i--) {
    const p = h.projectiles[i];
    p.x += p.vx * dt;
    p.life -= dt;
    if (p.life <= 0 || p.x < -0.5 || p.x > HORDE_COLS + 1.0 || (p.maxX !== undefined && p.x >= p.maxX)) {
      h.projectiles.splice(i, 1);
      continue;
    }

    if (!p.fromEnemy && p.damage > 0) {
      const hit = h.enemies.find((e) => e.row === p.row && e.hp > 0 && Math.abs(e.x - p.x) < 0.36);
      if (hit) {
        damageEnemy(h, hit, p.damage, '#ffe58a');
        h.projectiles.splice(i, 1);
      }
    } else if (p.fromEnemy && p.damage > 0) {
      const hitUnit = h.units.find((u) => u.row === p.row && u.hp > 0 && Math.abs(u.col + 0.5 - p.x) < 0.38);
      if (hitUnit) {
        damageUnit(h, hitUnit, p.damage);
        h.projectiles.splice(i, 1);
      } else if (p.x <= 0.12) {
        damageKingdom(h, Math.max(2, Math.round(p.damage * 0.45)));
        h.projectiles.splice(i, 1);
      }
    }
  }

  // 5. Enemies march right -> left, engage blocking units, or batter the Kingdom Wall on the left
  for (let i = h.enemies.length - 1; i >= 0; i--) {
    const e = h.enemies[i];
    if (e.hp <= 0) {
      h.enemies.splice(i, 1);
      continue;
    }
    e.animTime += dt * (3.2 + e.speed * 3.5);
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 4.2);
    if (e.attackFlash > 0) e.attackFlash = Math.max(0, e.attackFlash - dt * 3.5);

    // Look for closest defender in front (to the left) within enemy's attack range
    let blockingUnit: HordeUnit | null = null;
    let bestDist = Infinity;
    for (const u of h.units) {
      if (u.row !== e.row || u.hp <= 0) continue;
      const dist = e.x - (u.col + 0.65);
      if (dist >= -0.25 && dist <= e.rangeCols && dist < bestDist) {
        bestDist = dist;
        blockingUnit = u;
      }
    }

    if (blockingUnit) {
      e.engagedUnitId = blockingUnit.id;
      e.attackTimer -= dt;
      if (e.attackTimer <= 0) {
        e.attackTimer = e.attackCooldown;
        e.attackFlash = 1.0;
        if (e.type === 'ranger') {
          h.projectiles.push({
            id: h.nextId++,
            fromEnemy: true,
            kind: 'dark_bolt',
            row: e.row,
            x: e.x - 0.2,
            vx: -7.2,
            damage: e.damage,
            life: 1.5,
          });
          sound.playBowShot();
        } else {
          damageUnit(h, blockingUnit, e.damage);
        }
      }
    } else if (e.x <= 0.15) {
      // Reached the Kingdom Wall on the left!
      e.x = 0.15;
      e.engagedUnitId = null;
      e.attackTimer -= dt;
      if (e.attackTimer <= 0) {
        e.attackTimer = e.attackCooldown;
        e.attackFlash = 1.0;
        const wallDmg = e.type === 'boss' ? 18 : e.type === 'brute' ? 10 : 6;
        damageKingdom(h, wallDmg);
        // Normal raiders burn some HP slamming into the fortified wall spikes too
        if (e.type !== 'boss') {
          e.hp -= 8;
        }
      }
    } else {
      e.engagedUnitId = null;
      e.x -= e.speed * dt;
    }
  }

  // Clean up dead units
  for (let i = h.units.length - 1; i >= 0; i--) {
    if (h.units[i].hp <= 0) {
      const dead = h.units[i];
      if (h.selectedUnitId === dead.id) h.selectedUnitId = null;
      spawnParticles(h, dead.col + 0.5, dead.row + 0.5, '#ff7854', 10);
      h.units.splice(i, 1);
    }
  }

  // Clean up dead enemies (in case wall spikes finished one)
  for (let i = h.enemies.length - 1; i >= 0; i--) {
    if (h.enemies[i].hp <= 0) {
      h.enemies.splice(i, 1);
    }
  }

  // 6. Float texts & particles
  for (let i = h.floatTexts.length - 1; i >= 0; i--) {
    const ft = h.floatTexts[i];
    ft.timer -= dt;
    ft.y -= dt * 0.55;
    if (ft.timer <= 0) h.floatTexts.splice(i, 1);
  }
  for (let i = h.particles.length - 1; i >= 0; i--) {
    const pt = h.particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 2.6 * dt;
    if (pt.life <= 0) h.particles.splice(i, 1);
  }
}

function damageEnemy(h: HordeState, enemy: HordeEnemy, dmg: number, sparkColor: string): void {
  enemy.hp -= dmg;
  enemy.hitFlash = 1.0;
  spawnParticles(h, enemy.x, enemy.row + 0.5, sparkColor, 4);
  if (enemy.hp <= 0) {
    h.kills += 1;
    h.gold += enemy.rewardGold;
    addFloatText(h, Math.min(HORDE_COLS - 0.3, enemy.x), enemy.row + 0.25, `+${enemy.rewardGold}g`, '#ffe58a');
    spawnParticles(h, enemy.x, enemy.row + 0.5, '#c77dff', enemy.type === 'boss' ? 22 : 9);
    sound.playCoinPickup();
  }
}

function damageUnit(h: HordeState, unit: HordeUnit, dmg: number): void {
  unit.hp -= dmg;
  unit.hitFlash = 1.0;
  spawnParticles(h, unit.col + 0.5, unit.row + 0.5, '#ff5e5e', 4);
  sound.playHit();
}

function damageKingdom(h: HordeState, dmg: number): void {
  h.kingdomHp = Math.max(0, h.kingdomHp - dmg);
  h.kingdomHitFlash = 1.0;
  h.screenShake = 1.0;
  addFloatText(h, 0.25, 3.8, `-${dmg} REINO!`, '#ff5c5c');
  sound.playCrownKnock();
  if (h.kingdomHp <= 0) {
    h.phase = 'defeat';
    sound.playHorn(true);
  }
}
