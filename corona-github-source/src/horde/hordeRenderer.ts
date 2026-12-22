import { getLanguage } from '../i18n/translations';
import type { WorldState } from '../types';
import { getIslandDef, ISLAND_DEFINITIONS, type RGBTuple } from '../world/islands';
import { canAffordHorde, getUnitEffectiveStats } from './hordeEngine';
import {
  getHordeUpgradeCost,
  HORDE_COLS,
  HORDE_ROWS,
  HORDE_UNIT_DEFS,
  HORDE_UNIT_ORDER,
  loadHordeProgress,
  type HordeEnemy,
  type HordeState,
  type HordeUnit,
  type HordeUnitType,
} from './hordeTypes';

export interface HordeHitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HordeBoardLayout {
  gridX: number;
  gridY: number;
  gridW: number;
  gridH: number;
  cellW: number;
  cellH: number;
  fortX: number;
  fortW: number;
  portalX: number;
  portalW: number;
  topHudH: number;
  bottomHudY: number;
  bottomHudH: number;
}

function rgbStr(c: RGBTuple, alpha = 1): string {
  return alpha >= 1 ? `rgb(${c.r},${c.g},${c.b})` : `rgba(${c.r},${c.g},${c.b},${alpha})`;
}

function mixRgb(a: RGBTuple, b: RGBTuple, t: number): RGBTuple {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

export function computeHordeLayout(viewW: number, viewH: number, _topRightReserve: number): HordeBoardLayout {
  const isCompactH = viewH < 250;
  const topHudH = isCompactH ? 24 : 28;
  const bottomHudH = isCompactH ? 42 : 48;
  const sidePad = 4;
  const skyStripH = Math.max(10, Math.min(22, Math.round(viewH * 0.065)));

  const availW = Math.max(180, viewW - sidePad * 2);
  const availH = Math.max(96, viewH - topHudH - bottomHudH - skyStripH - 4);

  // Total horizontal units = 1.45 (Kingdom Fort left) + 12 (Grid cols) + 0.85 (Enemy Portal edge right) = 14.3
  const cellW = Math.max(10, Math.floor(availW / (HORDE_COLS + 2.3)));
  const cellH = Math.max(10, Math.floor(availH / HORDE_ROWS));

  // Keep tiles pleasantly balanced horizontally while filling horizontal screen space cleanly
  const finalCellH = Math.min(cellH, Math.round(cellW * 1.15));
  const finalCellW = Math.min(cellW, Math.round(finalCellH * 1.38));

  const fortW = Math.max(18, Math.round(finalCellW * 1.42));
  const portalW = Math.max(12, Math.round(finalCellW * 0.85));
  const gridW = finalCellW * HORDE_COLS;
  const gridH = finalCellH * HORDE_ROWS;
  const totalW = fortW + gridW + portalW;

  const fortX = Math.max(sidePad, Math.floor((viewW - totalW) / 2));
  const gridX = fortX + fortW;
  const portalX = gridX + gridW;
  const bottomHudY = viewH - bottomHudH;
  const gridY = topHudH + skyStripH + Math.max(0, Math.floor((availH - gridH) / 2));

  return {
    gridX,
    gridY,
    gridW,
    gridH,
    cellW: finalCellW,
    cellH: finalCellH,
    fortX,
    fortW,
    portalX,
    portalW,
    topHudH,
    bottomHudY,
    bottomHudH,
  };
}

export function hitTestHordeGridCell(
  lx: number,
  ly: number,
  viewW: number,
  viewH: number,
  topRightReserve: number
): { row: number; col: number } | null {
  const lay = computeHordeLayout(viewW, viewH, topRightReserve);
  if (lx < lay.gridX || lx >= lay.gridX + lay.gridW || ly < lay.gridY || ly >= lay.gridY + lay.gridH) {
    return null;
  }
  const col = Math.floor((lx - lay.gridX) / lay.cellW);
  const row = Math.floor((ly - lay.gridY) / lay.cellH);
  if (row < 0 || row >= HORDE_ROWS || col < 0 || col >= HORDE_COLS) return null;
  return { row, col };
}

export function renderHordeSelectScreen(
  ctx: CanvasRenderingContext2D,
  w: WorldState,
  viewW: number,
  viewH: number,
  topRightReserve: number,
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  const lang = getLanguage();
  const progress = loadHordeProgress();

  // Deep Nordic night sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, '#070d1b');
  grad.addColorStop(0.55, '#101d33');
  grad.addColorStop(1, '#08101c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Subtle aurora ribbons
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = '#4ae8bc';
  ctx.fillRect(0, Math.round(viewH * 0.12), viewW, 10);
  ctx.fillStyle = '#ff9642';
  ctx.fillRect(0, Math.round(viewH * 0.17), viewW, 5);
  ctx.restore();

  const cx = Math.round((viewW - topRightReserve * 0.35) / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe58a';
  ctx.font = 'bold 12px "Silkscreen", monospace';
  ctx.fillText(
    lang === 'en' ? 'HORDE MODE — DEFEND THE KINGDOM' : lang === 'es' ? 'MODO HORDA — DEFIENDE EL REINO' : 'MODO HORDA — DEFENDA O REINO',
    cx,
    20
  );

  ctx.fillStyle = '#a8c2da';
  ctx.font = '6px "Silkscreen", monospace';
  ctx.fillText(
    lang === 'en'
      ? 'GRID 12x8 · 10 WAVES PER ISLAND · 40s INTERVAL · FARMERS, MASONS, ARCHERS, SPEARMEN & SWORDSMEN'
      : lang === 'es'
      ? 'MAPA 12x8 · 10 HORDAS POR ISLA · 40s ENTRE HORDAS · GRANJEROS, CANTEROS, ARQUEROS, LANCEROS Y ESPADACHINES'
      : 'MAPA 12x8 · 10 HORDAS POR ILHA · 40s ENTRE HORDAS · FAZENDEIROS, PEDREIROS, ARQUEIROS, LANCEIROS E ESPADACHINS',
    cx,
    31,
    viewW - 24
  );

  // Back button top-left
  const backW = 54;
  const backH = 17;
  ctx.fillStyle = '#152238';
  ctx.fillRect(8, 7, backW, backH);
  ctx.strokeStyle = '#efc462';
  ctx.lineWidth = 1;
  ctx.strokeRect(8.5, 7.5, backW - 1, backH - 1);
  ctx.fillStyle = '#ffe58a';
  ctx.font = 'bold 6.5px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(lang === 'en' ? '← MENU' : '← VOLTAR', 8 + backW / 2, 18);
  addHit('horde_select_back', 6, 5, backW + 4, backH + 4);

  // 3x3 grid of the 9 Nordic islands
  const cols = viewW < 340 ? 2 : 3;
  const rows = Math.ceil(ISLAND_DEFINITIONS.length / cols);
  const padX = 12;
  const startY = 40;
  const availW = viewW - padX * 2 - Math.max(0, topRightReserve - 16);
  const availH = Math.max(120, viewH - startY - 14);
  const gap = 6;
  const cardW = Math.floor((availW - gap * (cols - 1)) / cols);
  const cardH = Math.max(36, Math.min(62, Math.floor((availH - gap * (rows - 1)) / rows)));
  const gridLeft = Math.floor((viewW - (cardW * cols + gap * (cols - 1))) / 2);

  ISLAND_DEFINITIONS.forEach((isl, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const x = gridLeft + c * (cardW + gap);
    const y = startY + r * (cardH + gap);

    const unlocked = isl.id <= progress.maxUnlockedIsland;
    const rec = progress.completedIslands[isl.id];
    const theme = isl.theme;

    // Card background
    ctx.fillStyle = unlocked ? 'rgba(15, 25, 42, 0.92)' : 'rgba(10, 14, 22, 0.72)';
    ctx.fillRect(x, y, cardW, cardH);

    // Mini biome strip on top of card
    const stripH = Math.max(7, Math.round(cardH * 0.22));
    ctx.fillStyle = unlocked ? rgbStr(theme.skyDayTop) : '#1a2230';
    ctx.fillRect(x + 1, y + 1, cardW - 2, Math.ceil(stripH * 0.55));
    ctx.fillStyle = unlocked ? rgbStr(theme.grassDay) : '#222b38';
    ctx.fillRect(x + 1, y + 1 + Math.ceil(stripH * 0.55), cardW - 2, Math.floor(stripH * 0.45));

    // Border
    ctx.strokeStyle = rec
      ? '#7be39b'
      : unlocked
      ? '#efc462'
      : 'rgba(120, 140, 165, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cardW - 1, cardH - 1);

    // Title
    const nameStr = lang === 'en' ? isl.name.en : lang === 'es' ? isl.name.es : isl.name.pt;
    ctx.textAlign = 'left';
    ctx.fillStyle = unlocked ? '#fff3cc' : '#65758a';
    ctx.font = 'bold 6.2px "Silkscreen", monospace';
    ctx.fillText(nameStr, x + 5, y + stripH + 10, cardW - 10);

    // Difficulty & waves info
    ctx.fillStyle = unlocked ? '#a9c5de' : '#4b5a6d';
    ctx.font = '5.2px "Silkscreen", monospace';
    const diffLabel =
      lang === 'en'
        ? `10 Waves · Threat Lv.${isl.id}`
        : lang === 'es'
        ? `10 Hordas · Nivel ${isl.id}`
        : `10 Hordas · Dificuldade ${isl.id}`;
    ctx.fillText(diffLabel, x + 5, y + stripH + 19, cardW - 10);

    // Status badge bottom
    if (rec) {
      const starsStr = '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars);
      ctx.fillStyle = '#7be39b';
      ctx.font = 'bold 6px "Silkscreen", monospace';
      ctx.fillText(`${starsStr}  (${rec.bestHpPct}% HP)`, x + 5, y + cardH - 5, cardW - 10);
    } else if (unlocked) {
      ctx.fillStyle = '#ffe58a';
      ctx.font = 'bold 5.8px "Silkscreen", monospace';
      ctx.fillText(lang === 'en' ? '▶ PLAY ISLAND' : lang === 'es' ? '▶ JUGAR ISLA' : '▶ JOGAR ILHA', x + 5, y + cardH - 5, cardW - 10);
    } else {
      ctx.fillStyle = '#6d7c90';
      ctx.font = '5.4px "Silkscreen", monospace';
      ctx.fillText(
        lang === 'en' ? `🔒 Beat Island ${isl.id - 1}` : `🔒 Vença a Ilha ${isl.id - 1}`,
        x + 5,
        y + cardH - 5,
        cardW - 10
      );
    }

    if (unlocked) {
      addHit(`horde_island_${isl.id}`, x, y, cardW, cardH);
    }
  });

  // Subtle difficulty note at bottom
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6c85a1';
  ctx.font = '5.2px "Silkscreen", monospace';
  ctx.fillText(
    `${lang === 'en' ? 'Difficulty' : 'Dificuldade'}: ${(w.difficulty ?? 'normal').toUpperCase()}`,
    cx,
    viewH - 4
  );
}

export function renderHordeBattleScreen(
  ctx: CanvasRenderingContext2D,
  w: WorldState,
  h: HordeState,
  viewW: number,
  viewH: number,
  topRightReserve: number,
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  const lang = getLanguage();
  const islandDef = getIslandDef(h.islandId);
  const theme = islandDef.theme;
  const lay = computeHordeLayout(viewW, viewH, topRightReserve);

  const shakeX = h.screenShake > 0 ? Math.round((Math.random() - 0.5) * 4 * h.screenShake) : 0;
  const shakeY = h.screenShake > 0 ? Math.round((Math.random() - 0.5) * 3 * h.screenShake) : 0;

  // 1. Background sky + distant Nordic mountains above the 12x8 grid
  const skyH = lay.gridY;
  const skyGrad = ctx.createLinearGradient(0, 0, 0, skyH + 14);
  const isWaveActive = h.phase === 'wave';
  skyGrad.addColorStop(0, rgbStr(isWaveActive ? mixRgb(theme.skyDayTop, theme.skyNightTop, 0.52) : theme.skyDayTop));
  skyGrad.addColorStop(1, rgbStr(isWaveActive ? mixRgb(theme.skyDayBot, theme.skyNightBot, 0.45) : theme.skyDayBot));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Subtle aurora shimmer when a wave is active
  if (isWaveActive) {
    ctx.save();
    ctx.globalAlpha = 0.22 + Math.sin(h.elapsed * 2.2) * 0.07;
    ctx.fillStyle = rgbStr(theme.auroraPrimary);
    ctx.fillRect(0, lay.topHudH + 2, viewW, 5);
    ctx.fillStyle = rgbStr(theme.auroraSecondary);
    ctx.fillRect(0, lay.topHudH + 8, viewW, 3);
    ctx.restore();
  }

  // Far mountain silhouette strip sitting right behind the top of the battlefield
  ctx.fillStyle = rgbStr(isWaveActive ? theme.farMountainNight : theme.farMountainDay);
  ctx.beginPath();
  ctx.moveTo(0, lay.gridY + 2);
  for (let mx = 0; mx <= viewW + 24; mx += 22) {
    const peak = 5 + ((mx * 17 + h.islandId * 31) % 13);
    ctx.lineTo(mx, lay.gridY - peak);
    ctx.lineTo(mx + 11, lay.gridY - Math.floor(peak * 0.35));
  }
  ctx.lineTo(viewW, lay.gridY + 2);
  ctx.closePath();
  ctx.fill();

  // Dark soil floor under everything
  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, lay.gridY, viewW, viewH - lay.gridY);

  ctx.save();
  ctx.translate(shakeX, shakeY);

  // 2. Left side: THE KINGDOM WALL & CITADEL (objective to protect!)
  drawKingdomFortress(ctx, w, h, lay, theme);

  // 3. Center: 12x8 HORIZONTAL TACTICAL GRID (8 lanes x 12 columns)
  const grassA = theme.grassDay;
  const grassB = mixRgb(theme.grassDay, theme.grassAccentDay, 0.46);
  const grassDark = mixRgb(theme.grassDay, theme.soilDay, 0.35);

  for (let r = 0; r < HORDE_ROWS; r++) {
    for (let c = 0; c < HORDE_COLS; c++) {
      const cx = lay.gridX + c * lay.cellW;
      const cy = lay.gridY + r * lay.cellH;
      const isAlt = (r + c) % 2 === 0;
      ctx.fillStyle = rgbStr(isAlt ? grassA : grassB);
      ctx.fillRect(cx, cy, lay.cellW, lay.cellH);

      // Subtle lane divider at bottom of every row so all 8 horizontal lanes read clearly
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(cx, cy + lay.cellH - 1, lay.cellW, 1);

      // Deterministic pixel grass tufts / pebbles matching the island
      const hash = (r * 37 + c * 19 + h.islandId * 13) % 11;
      if (hash === 0 || hash === 4) {
        ctx.fillStyle = rgbStr(grassDark, 0.55);
        ctx.fillRect(cx + 3, cy + lay.cellH - 4, 2, 2);
        ctx.fillRect(cx + 5, cy + lay.cellH - 5, 1, 3);
      } else if (hash === 7) {
        ctx.fillStyle = rgbStr(theme.grassAccentDay, 0.7);
        ctx.fillRect(cx + lay.cellW - 5, cy + 4, 2, 1);
      }
    }
  }

  // Subtle vertical grid lines
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.lineWidth = 1;
  for (let c = 0; c <= HORDE_COLS; c++) {
    const gx = lay.gridX + c * lay.cellW + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, lay.gridY);
    ctx.lineTo(gx, lay.gridY + lay.gridH);
    ctx.stroke();
  }

  // 4. Right side: DARK FOREST & DRAUGR INVASION PORTALS
  drawEnemyPortalEdge(ctx, h, lay, theme);

  // 5. Hover cell & tactical attack range preview (1 tile / 3 tiles / full 12-tile lane!)
  if (h.hoverCell && !h.paused && (h.phase === 'prep' || h.phase === 'wave')) {
    const { row, col } = h.hoverCell;
    const hx = lay.gridX + col * lay.cellW;
    const hy = lay.gridY + row * lay.cellH;
    const occupied = h.units.some((u) => u.row === row && u.col === col);

    if (h.selectedTool && h.selectedTool !== 'remove' && !occupied) {
      const def = HORDE_UNIT_DEFS[h.selectedTool];
      const affordable = canAffordHorde(h, def.cost) && h.cooldowns[def.type] <= 0.05;

      // Range highlight along the horizontal lane!
      if (def.rangeCols > 0) {
        const endCol = Math.min(HORDE_COLS - 1, col + def.rangeCols);
        const rangeW = (endCol - col + 1) * lay.cellW;
        ctx.fillStyle =
          def.type === 'swordsman'
            ? 'rgba(255, 120, 84, 0.24)'
            : def.type === 'spearman'
            ? 'rgba(105, 200, 255, 0.22)'
            : 'rgba(123, 227, 155, 0.16)';
        ctx.fillRect(hx, hy, rangeW, lay.cellH);
      }

      ctx.fillStyle = affordable ? 'rgba(255, 232, 138, 0.25)' : 'rgba(255, 82, 82, 0.28)';
      ctx.fillRect(hx, hy, lay.cellW, lay.cellH);
      ctx.strokeStyle = affordable ? '#ffe58a' : '#ff6b6b';
      ctx.lineWidth = 1;
      ctx.strokeRect(hx + 0.5, hy + 0.5, lay.cellW - 1, lay.cellH - 1);

      // Ghost sprite preview
      ctx.save();
      ctx.globalAlpha = 0.55;
      drawHordeUnitSprite(
        ctx,
        {
          id: 0,
          type: def.type,
          row,
          col,
          level: 1,
          hp: def.maxHp,
          maxHp: def.maxHp,
          attackTimer: 0,
          farmTimer: 0,
          animTime: h.elapsed * 4,
          attackFlash: 0,
          hitFlash: 0,
        },
        hx,
        hy,
        lay.cellW,
        lay.cellH,
        w
      );
      ctx.restore();
    } else if (h.selectedTool === 'remove' && occupied) {
      ctx.fillStyle = 'rgba(255, 78, 78, 0.35)';
      ctx.fillRect(hx, hy, lay.cellW, lay.cellH);
      ctx.strokeStyle = '#ff6b6b';
      ctx.strokeRect(hx + 0.5, hy + 0.5, lay.cellW - 1, lay.cellH - 1);
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.strokeRect(hx + 0.5, hy + 0.5, lay.cellW - 1, lay.cellH - 1);
    }
  }

  // Highlight currently selected placed unit + its attack range
  const selUnit = h.selectedUnitId ? h.units.find((u) => u.id === h.selectedUnitId) ?? null : null;
  if (selUnit) {
    const ux = lay.gridX + selUnit.col * lay.cellW;
    const uy = lay.gridY + selUnit.row * lay.cellH;
    const def = HORDE_UNIT_DEFS[selUnit.type];
    if (def.rangeCols > 0) {
      const endCol = Math.min(HORDE_COLS - 1, selUnit.col + def.rangeCols);
      ctx.fillStyle = 'rgba(255, 229, 138, 0.14)';
      ctx.fillRect(ux, uy, (endCol - selUnit.col + 1) * lay.cellW, lay.cellH);
    }
    ctx.strokeStyle = '#ffe58a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ux + 1, uy + 1, lay.cellW - 2, lay.cellH - 2);
  }

  // 6. Render Units & Enemies row-by-row for clean depth ordering
  for (let r = 0; r < HORDE_ROWS; r++) {
    for (const u of h.units) {
      if (u.row !== r) continue;
      const ux = lay.gridX + u.col * lay.cellW;
      const uy = lay.gridY + u.row * lay.cellH;
      drawHordeUnitSprite(ctx, u, ux, uy, lay.cellW, lay.cellH, w);
    }

    const rowEnemies = h.enemies.filter((e) => e.row === r).sort((a, b) => a.x - b.x);
    for (const e of rowEnemies) {
      const ex = lay.gridX + e.x * lay.cellW;
      const ey = lay.gridY + e.row * lay.cellH;
      drawHordeEnemySprite(ctx, e, ex, ey, lay.cellW, lay.cellH);
    }
  }

  // 7. Render Projectiles (arrows, spear thrusts, dark bolts)
  for (const p of h.projectiles) {
    const px = lay.gridX + p.x * lay.cellW;
    const py = lay.gridY + (p.row + 0.5) * lay.cellH;
    if (p.kind === 'arrow') {
      ctx.fillStyle = '#8b5a2b';
      ctx.fillRect(Math.round(px - 6), Math.round(py - 1), 8, 2);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(Math.round(px + 1), Math.round(py - 1), 3, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(px - 7), Math.round(py - 2), 2, 1);
      ctx.fillRect(Math.round(px - 7), Math.round(py + 1), 2, 1);
    } else if (p.kind === 'spear_wave') {
      ctx.fillStyle = 'rgba(105, 200, 255, 0.85)';
      ctx.fillRect(Math.round(px - 10), Math.round(py - 1), 14, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(px + 2), Math.round(py - 2), 4, 4);
    } else {
      ctx.fillStyle = '#c77dff';
      ctx.fillRect(Math.round(px - 3), Math.round(py - 1), 7, 2);
      ctx.fillStyle = '#ff70e5';
      ctx.fillRect(Math.round(px - 4), Math.round(py - 1), 2, 2);
    }
  }

  // 8. Particles
  for (const pt of h.particles) {
    const alpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.fillRect(
      Math.round(lay.gridX + pt.x * lay.cellW),
      Math.round(lay.gridY + pt.y * lay.cellH),
      Math.max(1, Math.round(pt.size)),
      Math.max(1, Math.round(pt.size))
    );
  }
  ctx.globalAlpha = 1;

  // 9. Floating resource & combat texts (+8g, +6M +4P, -6 REINO!)
  ctx.textAlign = 'center';
  ctx.font = 'bold 6px "Silkscreen", monospace';
  for (const ft of h.floatTexts) {
    const alpha = Math.max(0, Math.min(1, ft.timer / ft.maxTimer));
    const fx = Math.round(lay.gridX + ft.x * lay.cellW);
    const fy = Math.round(lay.gridY + ft.y * lay.cellH);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#000000';
    ctx.fillText(ft.text, fx + 1, fy + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, fx, fy);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // 10. Boss HP Bar (Wave 10!)
  const activeBoss = h.enemies.find((e) => e.type === 'boss' && e.hp > 0);
  if (activeBoss) {
    const bw = Math.min(200, viewW - 80);
    const bx = Math.round((viewW - bw) / 2);
    const by = lay.topHudH + 3;
    ctx.fillStyle = 'rgba(14, 8, 22, 0.88)';
    ctx.fillRect(bx - 2, by - 2, bw + 4, 12);
    ctx.strokeStyle = '#c77dff';
    ctx.strokeRect(bx - 1.5, by - 1.5, bw + 3, 11);
    const pct = Math.max(0, activeBoss.hp / Math.max(1, activeBoss.maxHp));
    ctx.fillStyle = '#9d4edd';
    ctx.fillRect(bx, by, Math.round(bw * pct), 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 5.5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`JARL DRAUGR · ${Math.ceil(activeBoss.hp)}/${activeBoss.maxHp}`, bx + bw / 2, by + 6.5);
  }

  // 11. Wave / Status Banner
  if (h.waveBannerTimer > 0 && h.waveBannerText) {
    const alpha = Math.min(1, h.waveBannerTimer * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    const bw = Math.min(viewW - 24, 270);
    const bx = Math.round((viewW - bw) / 2);
    const by = lay.gridY + 6;
    ctx.fillStyle = 'rgba(10, 16, 28, 0.9)';
    ctx.fillRect(bx, by, bw, 18);
    ctx.strokeStyle = h.wave === h.totalWaves ? '#c77dff' : '#efc462';
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 17);
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 6.5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(h.waveBannerText, bx + bw / 2, by + 11.5, bw - 10);
    ctx.restore();
  }

  if (h.statusMsgTimer > 0 && h.statusMsg) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, h.statusMsgTimer * 1.5);
    const bw = Math.min(viewW - 30, 190);
    const bx = Math.round((viewW - bw) / 2);
    const by = lay.bottomHudY - 18;
    ctx.fillStyle = 'rgba(34, 12, 12, 0.9)';
    ctx.fillRect(bx, by, bw, 14);
    ctx.strokeStyle = '#ff6b6b';
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 13);
    ctx.fillStyle = '#ffd1d1';
    ctx.font = 'bold 5.5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(h.statusMsg, bx + bw / 2, by + 9.5, bw - 8);
    ctx.restore();
  }

  // 12. Top HUD Bar (Resources, Kingdom HP, Wave X/10, 40s Timer, Call Wave Early, Speed, Islands)
  drawHordeTopHud(ctx, h, viewW, topRightReserve, lay, lang, addHit);

  // 13. Bottom Tactical Card Deck + Selected Unit Upgrade Bar
  drawHordeBottomDeck(ctx, w, h, selUnit, viewW, lay, lang, addHit);

  // 14. Victory / Defeat / Pause Overlays
  if (h.phase === 'victory' || h.phase === 'defeat') {
    drawHordeEndOverlay(ctx, h, viewW, viewH, lang, addHit);
  } else if (h.paused) {
    drawHordePauseOverlay(ctx, h, viewW, viewH, lang, addHit);
  }
}

function drawKingdomFortress(
  ctx: CanvasRenderingContext2D,
  w: WorldState,
  h: HordeState,
  lay: HordeBoardLayout,
  theme: ReturnType<typeof getIslandDef>['theme']
): void {
  const { fortX, fortW, gridY, gridH, cellH } = lay;
  const hitGlow = h.kingdomHitFlash > 0;

  // Stone courtyard backing
  ctx.fillStyle = hitGlow ? '#5a2222' : '#26303d';
  ctx.fillRect(fortX, gridY, fortW, gridH);

  // Main fortified stone wall along the right edge of the Kingdom (facing the 8 lanes)
  const wallThick = Math.max(7, Math.round(fortW * 0.34));
  const wallX = fortX + fortW - wallThick;
  ctx.fillStyle = hitGlow ? '#993838' : '#5e6b7c';
  ctx.fillRect(wallX, gridY, wallThick, gridH);
  ctx.fillStyle = hitGlow ? '#c45252' : '#8596ab';
  ctx.fillRect(wallX, gridY, 2, gridH);
  ctx.fillStyle = '#2d3745';
  ctx.fillRect(wallX + wallThick - 2, gridY, 2, gridH);

  // Battlements & wooden spikes for each of the 8 horizontal lanes
  for (let r = 0; r < HORDE_ROWS; r++) {
    const ry = gridY + r * cellH;
    ctx.fillStyle = '#3a4657';
    ctx.fillRect(wallX + 2, ry + 2, wallThick - 4, 2);
    // Sharpened palisade stakes facing right
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(wallX + wallThick - 1, ry + Math.round(cellH * 0.25), 3, 2);
    ctx.fillRect(wallX + wallThick - 1, ry + Math.round(cellH * 0.65), 3, 2);
  }

  // Nordic Citadel Keep in the center of the left fortress
  const keepW = Math.max(10, fortW - wallThick - 2);
  const keepX = fortX + 1;
  const keepY = gridY + Math.round(gridH * 0.28);
  const keepH = Math.round(gridH * 0.44);
  ctx.fillStyle = '#3b2e26';
  ctx.fillRect(keepX, keepY, keepW, keepH);
  ctx.fillStyle = '#5a4332';
  ctx.fillRect(keepX + 1, keepY + 2, keepW - 2, keepH - 4);
  // Roof
  ctx.fillStyle = rgbStr(theme.cliffRockDay);
  ctx.fillRect(keepX, keepY - 4, keepW, 5);
  ctx.fillStyle = '#efc462';
  ctx.fillRect(keepX + Math.floor(keepW / 2) - 1, keepY - 7, 2, 4);

  // Royal Crest Banner hanging on the citadel
  const crestX = keepX + Math.max(2, Math.floor((keepW - 8) / 2));
  const crestY = keepY + Math.floor(keepH / 2) - 5;
  ctx.fillStyle = w.crest.primaryColor || '#1e3a5f';
  ctx.fillRect(crestX, crestY, 8, 10);
  ctx.fillStyle = w.crest.secondaryColor || '#f7c948';
  ctx.fillRect(crestX + 2, crestY + 2, 4, 6);

  // Animated Nordic Braziers at top & bottom towers
  const flicker = Math.sin(h.elapsed * 14) > 0 ? 1 : 0;
  [gridY + 5, gridY + gridH - 9].forEach((ty) => {
    ctx.fillStyle = '#3e4a59';
    ctx.fillRect(keepX + 2, ty + 2, 5, 4);
    ctx.fillStyle = '#ff7b29';
    ctx.fillRect(keepX + 3, ty - flicker, 3, 3 + flicker);
    ctx.fillStyle = '#ffe58a';
    ctx.fillRect(keepX + 4, ty + 1, 1, 2);
  });

  // Vertical Kingdom HP indicator bar on far left edge
  const hpPct = Math.max(0, h.kingdomHp / Math.max(1, h.kingdomMaxHp));
  const barH = gridH - 8;
  const fillH = Math.round(barH * hpPct);
  ctx.fillStyle = '#140b0b';
  ctx.fillRect(fortX + 1, gridY + 4, 3, barH);
  ctx.fillStyle = hpPct > 0.5 ? '#59d988' : hpPct > 0.25 ? '#f7c948' : '#ff4d4d';
  ctx.fillRect(fortX + 1, gridY + 4 + (barH - fillH), 3, fillH);
}

function drawEnemyPortalEdge(
  ctx: CanvasRenderingContext2D,
  h: HordeState,
  lay: HordeBoardLayout,
  theme: ReturnType<typeof getIslandDef>['theme']
): void {
  const { portalX, portalW, gridY, gridH, cellH } = lay;
  ctx.fillStyle = '#120d1c';
  ctx.fillRect(portalX, gridY, portalW, gridH);

  // Dark pines + eerie Draugr portal rift along the right border
  const pulse = 0.5 + 0.5 * Math.sin(h.elapsed * 4.5);
  for (let r = 0; r < HORDE_ROWS; r++) {
    const ry = gridY + r * cellH;
    // Dark tree silhouette
    ctx.fillStyle = rgbStr(theme.treeDarkDay);
    ctx.fillRect(portalX + 2, ry + 2, portalW - 4, cellH - 4);
    // Glowing purple Draugr portal runes on alternating lanes
    if (r % 2 === 0 || h.phase === 'wave') {
      ctx.fillStyle = `rgba(176, 86, 255, ${0.22 + pulse * 0.28})`;
      ctx.fillRect(portalX + 1, ry + Math.round(cellH * 0.28), 3, Math.round(cellH * 0.44));
    }
  }
}

function drawHordeUnitSprite(
  ctx: CanvasRenderingContext2D,
  u: HordeUnit,
  x: number,
  y: number,
  cw: number,
  ch: number,
  w: WorldState
): void {
  const cx = Math.round(x + cw * 0.48);
  const by = Math.round(y + ch * 0.86);
  const bob = u.type === 'wall' ? 0 : Math.round(Math.sin(u.animTime) * 0.9);
  const lunge = u.attackFlash > 0 ? Math.round(u.attackFlash * 3) : 0;

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(cx - 5, by - 1, 10, 2);

  if (u.type === 'wall') {
    // Palisade / Stone Fortress Wall (visually upgrades at Lv.2 & Lv.3)
    const wallW = Math.min(cw - 4, 14);
    const wallH = Math.min(ch - 5, 16);
    const wx = Math.round(x + (cw - wallW) / 2);
    const wy = by - wallH;
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : u.level === 1 ? '#7c5331' : u.level === 2 ? '#6f7e91' : '#8597ad';
    ctx.fillRect(wx, wy + 2, wallW, wallH - 2);
    // Spikes / crenelations
    ctx.fillStyle = u.level === 1 ? '#a17045' : u.level === 2 ? '#98a9bd' : '#f7c948';
    for (let sx = wx; sx < wx + wallW; sx += 4) {
      ctx.fillRect(sx, wy, 2, 3);
    }
    // Crossbeam
    ctx.fillStyle = u.level === 3 ? '#f7c948' : '#4a321e';
    ctx.fillRect(wx + 1, wy + Math.round(wallH * 0.5), wallW - 2, 2);
  } else if (u.type === 'farmer') {
    // Wheat patch behind farmer
    ctx.fillStyle = '#d9a432';
    ctx.fillRect(cx - 7, by - 6, 2, 5);
    ctx.fillRect(cx - 4, by - 7, 2, 6);
    ctx.fillStyle = '#ffe58a';
    ctx.fillRect(cx - 7, by - 7, 2, 2);
    ctx.fillRect(cx - 4, by - 8, 2, 2);
    // Farmer body
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : '#5b8a42';
    ctx.fillRect(cx - 2, by - 8 + bob, 5, 5);
    ctx.fillStyle = '#3b2c1e';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    // Head + Straw hat
    ctx.fillStyle = '#f2c89b';
    ctx.fillRect(cx - 2, by - 11 + bob, 4, 3);
    ctx.fillStyle = u.level >= 2 ? '#ffe58a' : '#e0b34c';
    ctx.fillRect(cx - 4, by - 12 + bob, 8, 2);
    ctx.fillRect(cx - 2, by - 14 + bob, 4, 2);
    // Scythe
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(cx + 3, by - 12 + bob, 1, 9);
    ctx.fillStyle = '#cfd9e5';
    ctx.fillRect(cx + 4, by - 12 + bob, 3, 2);
  } else if (u.type === 'builder') {
    // Wood & stone pile beside mason
    ctx.fillStyle = '#8b5a2b';
    ctx.fillRect(cx - 7, by - 4, 4, 3);
    ctx.fillStyle = '#9aa8b8';
    ctx.fillRect(cx - 6, by - 6, 3, 2);
    // Mason body (leather apron)
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : '#9c6334';
    ctx.fillRect(cx - 2, by - 8 + bob, 5, 5);
    ctx.fillStyle = '#332820';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    // Head & headband
    ctx.fillStyle = '#f2c89b';
    ctx.fillRect(cx - 2, by - 11 + bob, 4, 3);
    ctx.fillStyle = u.level >= 2 ? '#ffe58a' : '#c95c38';
    ctx.fillRect(cx - 2, by - 12 + bob, 4, 1);
    // Hammer swinging
    const swing = u.attackFlash > 0 ? -2 : 0;
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(cx + 3, by - 10 + bob + swing, 1, 6);
    ctx.fillStyle = '#b9c7d6';
    ctx.fillRect(cx + 2, by - 12 + bob + swing, 4, 2);
  } else if (u.type === 'archer') {
    // Ranger tunic & green hood
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : '#2e7d47';
    ctx.fillRect(cx - 3, by - 9 + bob, 5, 6);
    ctx.fillStyle = '#253129';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    // Head & hood
    ctx.fillStyle = '#f2c89b';
    ctx.fillRect(cx - 1, by - 12 + bob, 3, 3);
    ctx.fillStyle = u.level >= 2 ? '#45b86d' : '#1f5c33';
    ctx.fillRect(cx - 3, by - 13 + bob, 5, 2);
    ctx.fillRect(cx - 3, by - 11 + bob, 2, 3);
    // Bow facing right
    ctx.fillStyle = u.level === 3 ? '#ffe58a' : '#a86b32';
    ctx.fillRect(cx + 3 + lunge, by - 11 + bob, 1, 7);
    ctx.fillRect(cx + 2 + lunge, by - 12 + bob, 1, 1);
    ctx.fillRect(cx + 2 + lunge, by - 4 + bob, 1, 1);
    if (u.attackFlash > 0.3) {
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(cx + 4 + lunge, by - 8 + bob, 4, 1);
    }
  } else if (u.type === 'spearman') {
    // Nordic steel-blue armor
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : '#2f6c96';
    ctx.fillRect(cx - 3, by - 9 + bob, 6, 6);
    ctx.fillStyle = '#1f2d3a';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    // Head & winged helmet
    ctx.fillStyle = '#f2c89b';
    ctx.fillRect(cx - 1, by - 12 + bob, 3, 3);
    ctx.fillStyle = u.level === 3 ? '#f7c948' : '#b7c7d9';
    ctx.fillRect(cx - 2, by - 14 + bob, 5, 2);
    ctx.fillStyle = '#69c8ff';
    ctx.fillRect(cx - 3, by - 15 + bob, 1, 2);
    // Long Nordic spear reaching right!
    ctx.fillStyle = '#8b5a2b';
    ctx.fillRect(cx - 1 + lunge * 2, by - 8 + bob, 10, 1);
    ctx.fillStyle = '#8ae4ff';
    ctx.fillRect(cx + 9 + lunge * 2, by - 9 + bob, 4, 3);
  } else if (u.type === 'swordsman') {
    // Heavy armored tank warrior
    ctx.fillStyle = u.hitFlash > 0 ? '#ffffff' : '#a33b2e';
    ctx.fillRect(cx - 4, by - 10 + bob, 7, 7);
    ctx.fillStyle = '#2b2020';
    ctx.fillRect(cx - 3, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    // Horned Viking helm
    ctx.fillStyle = '#f2c89b';
    ctx.fillRect(cx - 2, by - 13 + bob, 4, 3);
    ctx.fillStyle = u.level === 3 ? '#f7c948' : '#9aa8b8';
    ctx.fillRect(cx - 3, by - 15 + bob, 6, 2);
    ctx.fillStyle = '#f2f5f7';
    ctx.fillRect(cx - 4, by - 16 + bob, 1, 2);
    ctx.fillRect(cx + 3, by - 16 + bob, 1, 2);
    // Round Nordic shield in front (with player crest color!)
    ctx.fillStyle = w.crest.primaryColor || '#26466d';
    ctx.fillRect(cx + 1, by - 10 + bob, 4, 6);
    ctx.fillStyle = w.crest.secondaryColor || '#f7c948';
    ctx.fillRect(cx + 2, by - 8 + bob, 2, 2);
    // Heavy Broadsword slash!
    if (u.attackFlash > 0.2) {
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(cx + 4, by - 11 + bob, 7, 2);
      ctx.fillStyle = 'rgba(255, 160, 80, 0.75)';
      ctx.fillRect(cx + 8, by - 14 + bob, 4, 9);
    } else {
      ctx.fillStyle = '#dce6f2';
      ctx.fillRect(cx + 4, by - 15 + bob, 2, 7);
      ctx.fillStyle = '#f7c948';
      ctx.fillRect(cx + 3, by - 9 + bob, 4, 1);
    }
  }

  // Level chevrons (Lv.2 / Lv.3)
  if (u.level > 1) {
    ctx.fillStyle = u.level === 3 ? '#ffe58a' : '#7be39b';
    for (let lv = 0; lv < u.level - 1; lv++) {
      ctx.fillRect(x + 2 + lv * 3, y + 2, 2, 2);
    }
  }

  // Unit HP bar (shown when damaged)
  if (u.hp < u.maxHp) {
    const bw = Math.max(10, cw - 6);
    const bx = Math.round(x + (cw - bw) / 2);
    const byBar = y + ch - 3;
    const pct = Math.max(0, u.hp / Math.max(1, u.maxHp));
    ctx.fillStyle = '#180d0d';
    ctx.fillRect(bx, byBar, bw, 2);
    ctx.fillStyle = pct > 0.5 ? '#66e088' : pct > 0.25 ? '#f7c948' : '#ff5252';
    ctx.fillRect(bx, byBar, Math.round(bw * pct), 2);
  }
}

function drawHordeEnemySprite(
  ctx: CanvasRenderingContext2D,
  e: HordeEnemy,
  ex: number,
  ey: number,
  cw: number,
  ch: number
): void {
  const cx = Math.round(ex);
  const by = Math.round(ey + ch * 0.86);
  const bob = Math.round(Math.sin(e.animTime) * 1.1);
  const strike = e.attackFlash > 0 ? -Math.round(e.attackFlash * 3) : 0;

  // Shadow
  const shadowW = e.type === 'boss' ? 16 : e.type === 'brute' ? 12 : 9;
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.fillRect(cx - Math.floor(shadowW / 2), by - 1, shadowW, 2);

  if (e.type === 'runner') {
    // Shadow Wolf / Fast Raider
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#2a183b';
    ctx.fillRect(cx - 5 + strike, by - 7 + bob, 10, 4);
    ctx.fillRect(cx - 7 + strike, by - 9 + bob, 4, 3);
    ctx.fillStyle = '#ff4d8d';
    ctx.fillRect(cx - 7 + strike, by - 8 + bob, 2, 1);
    ctx.fillStyle = '#190e24';
    ctx.fillRect(cx - 4 + bob, by - 3, 2, 3);
    ctx.fillRect(cx + 2 - bob, by - 3, 2, 3);
  } else if (e.type === 'boss') {
    // JARL DRAUGR — Colossal Wave 10 Boss!
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#32144d';
    ctx.fillRect(cx - 7 + strike, by - 17 + bob, 14, 13);
    // Cape
    ctx.fillStyle = '#7a1949';
    ctx.fillRect(cx + 4, by - 16 + bob, 4, 12);
    // Legs
    ctx.fillStyle = '#1c0b2b';
    ctx.fillRect(cx - 5, by - 4, 3, 4);
    ctx.fillRect(cx + 2, by - 4, 3, 4);
    // Glowing skull head + dark crown
    ctx.fillStyle = '#4c266e';
    ctx.fillRect(cx - 5 + strike, by - 22 + bob, 9, 5);
    ctx.fillStyle = '#ff5ef7';
    ctx.fillRect(cx - 4 + strike, by - 20 + bob, 2, 2);
    ctx.fillRect(cx - 1 + strike, by - 20 + bob, 2, 2);
    // Crown
    ctx.fillStyle = '#c77dff';
    ctx.fillRect(cx - 5 + strike, by - 25 + bob, 2, 3);
    ctx.fillRect(cx - 1 + strike, by - 26 + bob, 2, 4);
    ctx.fillRect(cx + 3 + strike, by - 25 + bob, 2, 3);
    // Giant battleaxe
    ctx.fillStyle = '#c77dff';
    ctx.fillRect(cx - 11 + strike, by - 18 + bob, 4, 7);
    ctx.fillStyle = '#4f3a61';
    ctx.fillRect(cx - 9 + strike, by - 15 + bob, 2, 10);
  } else if (e.type === 'brute') {
    // Frost Troll / Heavy Berserker
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#3a4b63';
    ctx.fillRect(cx - 6 + strike, by - 14 + bob, 12, 10);
    ctx.fillStyle = '#202b3a';
    ctx.fillRect(cx - 4, by - 4, 3, 4);
    ctx.fillRect(cx + 1, by - 4, 3, 4);
    ctx.fillStyle = '#536c8a';
    ctx.fillRect(cx - 4 + strike, by - 18 + bob, 7, 4);
    ctx.fillStyle = '#ff5c5c';
    ctx.fillRect(cx - 3 + strike, by - 17 + bob, 2, 1);
    // Ice Club
    ctx.fillStyle = '#99d9ff';
    ctx.fillRect(cx - 9 + strike, by - 15 + bob, 3, 8);
  } else if (e.type === 'ranger') {
    // Spectral Draugr Archer
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#381e5c';
    ctx.fillRect(cx - 3 + strike, by - 10 + bob, 6, 7);
    ctx.fillStyle = '#1b0f2e';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    ctx.fillStyle = '#5a2e8c';
    ctx.fillRect(cx - 3 + strike, by - 14 + bob, 6, 4);
    ctx.fillStyle = '#6cf7ff';
    ctx.fillRect(cx - 2 + strike, by - 12 + bob, 2, 1);
    // Dark bow facing left
    ctx.fillStyle = '#c77dff';
    ctx.fillRect(cx - 5 + strike, by - 11 + bob, 1, 6);
  } else {
    // Standard Draugr & Shield Draugr
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.type === 'shield' ? '#362e4d' : '#2e1d42';
    ctx.fillRect(cx - 3 + strike, by - 10 + bob, 6, 7);
    ctx.fillStyle = '#160d21';
    ctx.fillRect(cx - 2, by - 3, 2, 3);
    ctx.fillRect(cx + 1, by - 3, 2, 3);
    ctx.fillStyle = '#473063';
    ctx.fillRect(cx - 3 + strike, by - 13 + bob, 5, 3);
    // Glowing Draugr eyes
    ctx.fillStyle = '#e066ff';
    ctx.fillRect(cx - 2 + strike, by - 12 + bob, 2, 1);
    if (e.type === 'shield') {
      ctx.fillStyle = '#6c7a89';
      ctx.fillRect(cx - 6 + strike, by - 11 + bob, 4, 8);
      ctx.fillStyle = '#a5b5c7';
      ctx.fillRect(cx - 5 + strike, by - 10 + bob, 1, 6);
    } else {
      // Rusty axe
      ctx.fillStyle = '#8b9bb0';
      ctx.fillRect(cx - 6 + strike, by - 11 + bob, 3, 3);
    }
  }

  // Enemy HP bar
  if (e.hp < e.maxHp && e.type !== 'boss') {
    const bw = Math.max(9, Math.min(cw - 4, e.type === 'brute' ? 16 : 12));
    const bx = Math.round(cx - bw / 2);
    const byBar = by - (e.type === 'brute' ? 21 : 16);
    const pct = Math.max(0, e.hp / Math.max(1, e.maxHp));
    ctx.fillStyle = '#180a1c';
    ctx.fillRect(bx, byBar, bw, 2);
    ctx.fillStyle = '#e056fd';
    ctx.fillRect(bx, byBar, Math.round(bw * pct), 2);
  }
}

function drawHordeTopHud(
  ctx: CanvasRenderingContext2D,
  h: HordeState,
  viewW: number,
  topRightReserve: number,
  lay: HordeBoardLayout,
  lang: 'pt' | 'en' | 'es',
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  const usableW = Math.max(200, viewW - topRightReserve);
  ctx.fillStyle = 'rgba(8, 14, 24, 0.92)';
  ctx.fillRect(0, 0, viewW, lay.topHudH);
  ctx.fillStyle = 'rgba(239, 196, 98, 0.35)';
  ctx.fillRect(0, lay.topHudH - 1, viewW, 1);

  // Left block: Kingdom HP + 3 Resources (Gold, Wood, Stone)
  const yMid = Math.round(lay.topHudH * 0.56);
  let rx = 6;

  // Kingdom HP pill
  const hpPct = Math.max(0, h.kingdomHp / Math.max(1, h.kingdomMaxHp));
  ctx.fillStyle = hpPct > 0.35 ? '#1b3828' : '#4a1818';
  ctx.fillRect(rx, 4, 48, lay.topHudH - 8);
  ctx.strokeStyle = hpPct > 0.35 ? '#59d988' : '#ff5252';
  ctx.strokeRect(rx + 0.5, 4.5, 47, lay.topHudH - 9);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 6.2px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`♥ ${h.kingdomHp}`, rx + 24, yMid + 1);
  rx += 53;

  // Gold / Wood / Stone compact counters
  const resItems = [
    { icon: '🪙', val: `${h.gold}`, color: '#ffe58a', bg: '#2c2310', label: 'g' },
    { icon: '🪵', val: `${h.wood}`, color: '#e2b07a', bg: '#281d13', label: 'M' },
    { icon: '🪨', val: `${h.stone}`, color: '#c4d4e6', bg: '#1a232e', label: 'P' },
  ];
  const pillW = usableW < 340 ? 34 : 42;
  for (const item of resItems) {
    ctx.fillStyle = item.bg;
    ctx.fillRect(rx, 4, pillW, lay.topHudH - 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.strokeRect(rx + 0.5, 4.5, pillW - 1, lay.topHudH - 9);
    ctx.fillStyle = item.color;
    ctx.font = 'bold 6px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${item.val}${item.label}`, rx + pillW / 2, yMid + 1);
    rx += pillW + 3;
  }

  // Center/Right block: Island + Wave X/10 + 40s countdown OR active enemies count
  const waveText =
    lang === 'en'
      ? `ISL ${h.islandId} · W${Math.max(1, h.wave)}/${h.totalWaves}`
      : `ILHA ${h.islandId} · H${Math.max(1, h.wave)}/${h.totalWaves}`;

  const rightBtnsW = 52;
  const centerAvailLeft = rx + 2;
  const centerAvailRight = usableW - rightBtnsW - 4;
  const centerX = Math.round((centerAvailLeft + centerAvailRight) / 2);

  if (h.phase === 'prep') {
    const secs = Math.max(0, Math.ceil(h.nextWaveTimer));
    const btnW = Math.min(118, Math.max(70, centerAvailRight - centerAvailLeft - 4));
    const bx = Math.round(centerX - btnW / 2);
    ctx.fillStyle = '#2b200e';
    ctx.fillRect(bx, 3, btnW, lay.topHudH - 6);
    ctx.strokeStyle = '#f7c948';
    ctx.strokeRect(bx + 0.5, 3.5, btnW - 1, lay.topHudH - 7);
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 5.8px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      lang === 'en' ? `⚡ WAVE ${h.wave + 1} (${secs}s)` : `⚡ HORDA ${h.wave + 1} (${secs}s)`,
      centerX,
      yMid + 1,
      btnW - 6
    );
    addHit('horde_call_early', bx, 2, btnW, lay.topHudH - 4);
  } else {
    const remaining = h.enemies.length + h.spawnQueue.length;
    ctx.textAlign = 'center';
    ctx.fillStyle = h.wave === h.totalWaves ? '#e0aaff' : '#ffe58a';
    ctx.font = 'bold 6.2px "Silkscreen", monospace';
    ctx.fillText(waveText, centerX, lay.topHudH * 0.44);
    ctx.fillStyle = '#ff9494';
    ctx.font = '5.3px "Silkscreen", monospace';
    ctx.fillText(
      lang === 'en' ? `Enemies: ${remaining}` : `Inimigos: ${remaining}`,
      centerX,
      lay.topHudH * 0.8
    );
  }

  // Right utility buttons (left of the DOM ☰ menu button): Speed 1x/2x + Islands map
  const spX = usableW - rightBtnsW;
  ctx.fillStyle = h.speedMult === 2 ? '#36270e' : '#142033';
  ctx.fillRect(spX, 4, 22, lay.topHudH - 8);
  ctx.strokeStyle = h.speedMult === 2 ? '#ffe58a' : '#4a627d';
  ctx.strokeRect(spX + 0.5, 4.5, 21, lay.topHudH - 9);
  ctx.fillStyle = h.speedMult === 2 ? '#ffe58a' : '#c9d8e8';
  ctx.font = 'bold 6px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${h.speedMult}x`, spX + 11, yMid + 1);
  addHit('horde_speed', spX, 3, 22, lay.topHudH - 6);

  const mapX = spX + 25;
  ctx.fillStyle = '#142033';
  ctx.fillRect(mapX, 4, 24, lay.topHudH - 8);
  ctx.strokeStyle = '#4a627d';
  ctx.strokeRect(mapX + 0.5, 4.5, 23, lay.topHudH - 9);
  ctx.fillStyle = '#c9d8e8';
  ctx.font = 'bold 5.5px "Silkscreen", monospace';
  ctx.fillText(lang === 'en' ? 'ISL' : 'ILHA', mapX + 12, yMid + 1);
  addHit('horde_open_select', mapX, 3, 24, lay.topHudH - 6);
}

function drawHordeBottomDeck(
  ctx: CanvasRenderingContext2D,
  w: WorldState,
  h: HordeState,
  selUnit: HordeUnit | null,
  viewW: number,
  lay: HordeBoardLayout,
  lang: 'pt' | 'en' | 'es',
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  const { bottomHudY, bottomHudH } = lay;
  ctx.fillStyle = 'rgba(8, 14, 24, 0.95)';
  ctx.fillRect(0, bottomHudY, viewW, bottomHudH);
  ctx.fillStyle = 'rgba(239, 196, 98, 0.35)';
  ctx.fillRect(0, bottomHudY, viewW, 1);

  // If a placed unit is selected, show its upgrade / remove bar cleanly on the right side
  const inspectW = selUnit ? Math.min(138, Math.round(viewW * 0.32)) : 0;
  const deckAvailW = viewW - inspectW - 8;
  const totalSlots = HORDE_UNIT_ORDER.length + 1; // 6 units + Remove button
  const gap = 3;
  const cardW = Math.max(36, Math.min(72, Math.floor((deckAvailW - gap * (totalSlots - 1)) / totalSlots)));
  const cardH = bottomHudH - 6;
  const startX = Math.max(4, Math.floor((deckAvailW - (cardW * totalSlots + gap * (totalSlots - 1))) / 2));
  const cardY = bottomHudY + 3;

  HORDE_UNIT_ORDER.forEach((uType: HordeUnitType, idx: number) => {
    const def = HORDE_UNIT_DEFS[uType];
    const cx = startX + idx * (cardW + gap);
    const isSel = h.selectedTool === uType;
    const cd = h.cooldowns[uType];
    const affordable = canAffordHorde(h, def.cost);

    ctx.fillStyle = isSel ? '#2d2311' : affordable ? '#131e30' : '#10141c';
    ctx.fillRect(cx, cardY, cardW, cardH);

    // Cooldown curtain
    if (cd > 0.05) {
      const cdPct = Math.min(1, cd / Math.max(0.1, def.cooldown));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
      ctx.fillRect(cx + 1, cardY + 1, cardW - 2, Math.round((cardH - 2) * cdPct));
    }

    ctx.strokeStyle = isSel ? '#ffe58a' : affordable ? def.accentColor : 'rgba(120,135,155,0.28)';
    ctx.lineWidth = isSel ? 1.5 : 1;
    ctx.strokeRect(cx + 0.5, cardY + 0.5, cardW - 1, cardH - 1);

    // Hotkey badge
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(cx + 2, cardY + 2, 8, 8);
    ctx.fillStyle = '#a8c2da';
    ctx.font = 'bold 5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(def.hotkey, cx + 6, cardY + 8);

    // Mini unit sprite icon inside card
    drawHordeUnitSprite(
      ctx,
      {
        id: 0,
        type: uType,
        row: 0,
        col: 0,
        level: 1,
        hp: def.maxHp,
        maxHp: def.maxHp,
        attackTimer: 0,
        farmTimer: 0,
        animTime: 0,
        attackFlash: 0,
        hitFlash: 0,
      },
      cx + Math.floor(cardW / 2) - 8,
      cardY + 1,
      16,
      18,
      w
    );

    // Name
    const name = lang === 'en' ? def.nameEn : lang === 'es' ? def.nameEs : def.namePt;
    ctx.textAlign = 'center';
    ctx.fillStyle = affordable ? '#fff4d4' : '#748394';
    ctx.font = 'bold 5.2px "Silkscreen", monospace';
    ctx.fillText(name, cx + cardW / 2, cardY + cardH - 15, cardW - 4);

    // Cost line (compact: e.g. 30g 10M 5P)
    const cParts: string[] = [];
    if (def.cost.gold > 0) cParts.push(`${def.cost.gold}g`);
    if (def.cost.wood > 0) cParts.push(`${def.cost.wood}M`);
    if (def.cost.stone > 0) cParts.push(`${def.cost.stone}P`);
    ctx.fillStyle = affordable ? '#ffe58a' : '#d47474';
    ctx.font = 'bold 5px "Silkscreen", monospace';
    ctx.fillText(cParts.join(' '), cx + cardW / 2, cardY + cardH - 8.5, cardW - 4);

    // Short tactical range/role tag
    const role = lang === 'en' ? def.shortRoleEn : lang === 'es' ? def.shortRoleEs : def.shortRolePt;
    ctx.fillStyle = def.accentColor;
    ctx.font = '4.6px "Silkscreen", monospace';
    ctx.fillText(role, cx + cardW / 2, cardY + cardH - 2.5, cardW - 4);

    addHit(`horde_card_${uType}`, cx, cardY, cardW, cardH);
  });

  // Remove tool card ('X')
  const remX = startX + HORDE_UNIT_ORDER.length * (cardW + gap);
  const remSel = h.selectedTool === 'remove';
  ctx.fillStyle = remSel ? '#451818' : '#1b141a';
  ctx.fillRect(remX, cardY, cardW, cardH);
  ctx.strokeStyle = remSel ? '#ff6b6b' : 'rgba(255,110,110,0.45)';
  ctx.lineWidth = remSel ? 1.5 : 1;
  ctx.strokeRect(remX + 0.5, cardY + 0.5, cardW - 1, cardH - 1);
  ctx.fillStyle = '#ff8585';
  ctx.font = 'bold 10px "Silkscreen", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('✖', remX + cardW / 2, cardY + 17);
  ctx.font = 'bold 5.2px "Silkscreen", monospace';
  ctx.fillText(lang === 'en' ? 'REMOVE' : 'REMOVER', remX + cardW / 2, cardY + cardH - 11, cardW - 4);
  ctx.fillStyle = '#c89b9b';
  ctx.font = '4.6px "Silkscreen", monospace';
  ctx.fillText('+50%', remX + cardW / 2, cardY + cardH - 4);
  addHit('horde_card_remove', remX, cardY, cardW, cardH);

  // Selected placed unit panel (Upgrade Lv.2/3 + Remove)
  if (selUnit && inspectW > 0) {
    const ix = viewW - inspectW - 3;
    const def = HORDE_UNIT_DEFS[selUnit.type];
    const stats = getUnitEffectiveStats(selUnit);
    const upCost = getHordeUpgradeCost(selUnit.type, selUnit.level);
    ctx.fillStyle = '#111d2e';
    ctx.fillRect(ix, cardY, inspectW, cardH);
    ctx.strokeStyle = '#ffe58a';
    ctx.strokeRect(ix + 0.5, cardY + 0.5, inspectW - 1, cardH - 1);

    const name = lang === 'en' ? def.nameEn : lang === 'es' ? def.nameEs : def.namePt;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 5.6px "Silkscreen", monospace';
    ctx.fillText(`${name} NV.${selUnit.level}`, ix + 4, cardY + 9, inspectW - 8);
    ctx.fillStyle = '#b9d1e8';
    ctx.font = '4.8px "Silkscreen", monospace';
    const statLine =
      stats.damage > 0
        ? `HP ${Math.ceil(selUnit.hp)}/${selUnit.maxHp} · ATK ${stats.damage}`
        : `HP ${Math.ceil(selUnit.hp)}/${selUnit.maxHp}`;
    ctx.fillText(statLine, ix + 4, cardY + 17, inspectW - 8);

    const btnY = cardY + cardH - 18;
    const btnH = 15;
    if (upCost) {
      const canUp = canAffordHorde(h, upCost);
      const upW = Math.round(inspectW * 0.66) - 4;
      ctx.fillStyle = canUp ? '#24472c' : '#262020';
      ctx.fillRect(ix + 3, btnY, upW, btnH);
      ctx.strokeStyle = canUp ? '#7be39b' : '#705858';
      ctx.strokeRect(ix + 3.5, btnY + 0.5, upW - 1, btnH - 1);
      ctx.fillStyle = canUp ? '#e6ffec' : '#968080';
      ctx.font = 'bold 4.8px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `⬆ ${upCost.gold}g ${upCost.wood}M ${upCost.stone}P`,
        ix + 3 + upW / 2,
        btnY + 10,
        upW - 4
      );
      addHit('horde_unit_upgrade', ix + 3, btnY, upW, btnH);
    } else {
      ctx.fillStyle = '#ffe58a';
      ctx.font = 'bold 5px "Silkscreen", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('★ MAX NV.3', ix + 5, btnY + 10);
    }

    const delW = Math.round(inspectW * 0.3) - 2;
    const delX = ix + inspectW - delW - 3;
    ctx.fillStyle = '#471a1a';
    ctx.fillRect(delX, btnY, delW, btnH);
    ctx.strokeStyle = '#ff6b6b';
    ctx.strokeRect(delX + 0.5, btnY + 0.5, delW - 1, btnH - 1);
    ctx.fillStyle = '#ffd1d1';
    ctx.font = 'bold 5.5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('✖', delX + delW / 2, btnY + 10);
    addHit('horde_unit_remove', delX, btnY, delW, btnH);
  }
}

function drawHordeEndOverlay(
  ctx: CanvasRenderingContext2D,
  h: HordeState,
  viewW: number,
  viewH: number,
  lang: 'pt' | 'en' | 'es',
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  const isWin = h.phase === 'victory';
  ctx.fillStyle = 'rgba(4, 8, 16, 0.78)';
  ctx.fillRect(0, 0, viewW, viewH);

  const pw = Math.min(260, viewW - 28);
  const ph = 122;
  const px = Math.round((viewW - pw) / 2);
  const py = Math.round((viewH - ph) / 2);

  ctx.fillStyle = '#0e1726';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = isWin ? '#7be39b' : '#ff6b6b';
  ctx.lineWidth = 2;
  ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

  ctx.textAlign = 'center';
  ctx.fillStyle = isWin ? '#7be39b' : '#ff7b7b';
  ctx.font = 'bold 11px "Silkscreen", monospace';
  ctx.fillText(
    isWin
      ? lang === 'en'
        ? `ISLAND ${h.islandId} DEFENDED!`
        : `ILHA ${h.islandId} DEFENDIDA!`
      : lang === 'en'
      ? 'THE KINGDOM FELL!'
      : 'O REINO CAIU!',
    viewW / 2,
    py + 24
  );

  ctx.fillStyle = '#d4e3f2';
  ctx.font = '6.2px "Silkscreen", monospace';
  ctx.fillText(
    lang === 'en'
      ? `Waves: ${h.wave}/${h.totalWaves} · Kills: ${h.kills} · Kingdom HP: ${h.kingdomHp}%`
      : `Hordas: ${h.wave}/${h.totalWaves} · Abates: ${h.kills} · Reino: ${h.kingdomHp}%`,
    viewW / 2,
    py + 44,
    pw - 16
  );

  if (isWin) {
    const stars = h.kingdomHp >= 85 ? 3 : h.kingdomHp >= 45 ? 2 : 1;
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 12px "Silkscreen", monospace';
    ctx.fillText('★'.repeat(stars) + '☆'.repeat(3 - stars), viewW / 2, py + 64);
  }

  const btnW = Math.floor((pw - 26) / 2);
  const btnH = 22;
  const btnY = py + ph - 32;

  // Left button: Next Island (if victory & island < 9) or Retry
  const leftId = isWin && h.islandId < 9 ? 'horde_next_island' : 'horde_retry';
  const leftLabel =
    isWin && h.islandId < 9
      ? lang === 'en'
        ? `ISLAND ${h.islandId + 1} →`
        : `ILHA ${h.islandId + 1} →`
      : lang === 'en'
      ? 'PLAY AGAIN'
      : 'TENTAR NOVAMENTE';

  ctx.fillStyle = isWin ? '#1f452d' : '#3d1c1c';
  ctx.fillRect(px + 9, btnY, btnW, btnH);
  ctx.strokeStyle = isWin ? '#7be39b' : '#ff8a8a';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 9.5, btnY + 0.5, btnW - 1, btnH - 1);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 6px "Silkscreen", monospace';
  ctx.fillText(leftLabel, px + 9 + btnW / 2, btnY + 13.5, btnW - 6);
  addHit(leftId, px + 9, btnY, btnW, btnH);

  // Right button: Islands Menu
  ctx.fillStyle = '#18263b';
  ctx.fillRect(px + 17 + btnW, btnY, btnW, btnH);
  ctx.strokeStyle = '#efc462';
  ctx.strokeRect(px + 17.5 + btnW, btnY + 0.5, btnW - 1, btnH - 1);
  ctx.fillStyle = '#ffe58a';
  ctx.fillText(lang === 'en' ? 'ISLANDS' : 'ILHAS', px + 17 + btnW + btnW / 2, btnY + 13.5, btnW - 6);
  addHit('horde_open_select', px + 17 + btnW, btnY, btnW, btnH);
}

function drawHordePauseOverlay(
  ctx: CanvasRenderingContext2D,
  _h: HordeState,
  viewW: number,
  viewH: number,
  lang: 'pt' | 'en' | 'es',
  addHit: (id: string, x: number, y: number, w: number, h: number) => void
): void {
  ctx.fillStyle = 'rgba(4, 8, 16, 0.72)';
  ctx.fillRect(0, 0, viewW, viewH);

  const pw = Math.min(200, viewW - 36);
  const ph = 78;
  const px = Math.round((viewW - pw) / 2);
  const py = Math.round((viewH - ph) / 2);
  ctx.fillStyle = '#0e1726';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#efc462';
  ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe58a';
  ctx.font = 'bold 10px "Silkscreen", monospace';
  ctx.fillText(lang === 'en' ? 'PAUSED' : 'PAUSADO', viewW / 2, py + 22);

  const bw = pw - 28;
  const bh = 20;
  ctx.fillStyle = '#22382b';
  ctx.fillRect(px + 14, py + 38, bw, bh);
  ctx.strokeStyle = '#7be39b';
  ctx.strokeRect(px + 14.5, py + 38.5, bw - 1, bh - 1);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 6.5px "Silkscreen", monospace';
  ctx.fillText(lang === 'en' ? 'RESUME' : 'CONTINUAR', viewW / 2, py + 50.5);
  addHit('horde_resume', px + 14, py + 38, bw, bh);
}
