import {
  CREST_BG_COLORS,
  CREST_FG_COLORS,
  CROWN_PRESETS,
  HAIR_PRESETS,
  HORSE_PRESETS,
  OUTFIT_PRESETS,
  SHIELD_PATTERNS,
  SHIELD_SHAPES,
  drawShieldEmblem,
} from '../customization/presets';
import { isPlayerAuthorizedToPlay } from '../cloud/googleAuthCloud';
import { coopState, MAX_CLASH_PLAYERS } from '../cloud/coopSystem';
import { isWhatsappRewardClaimed } from '../cloud/referralSystem';
import {
  CLASH_GOD_META,
  CLASH_WORLD_WIDTH,
  getKingdomForOwner,
  VALHALLA_MAX_X,
  VALHALLA_MIN_X,
} from '../systems/kingdomClash';
import { getLanguage, t } from '../i18n/translations';
import { renderHordeBattleScreen, renderHordeSelectScreen } from '../horde/hordeRenderer';
import { feedbackUi, isFeedbackAnswered } from '../storage/feedbackSystem';
import {
  MAX_SAVE_SLOTS,
  countSavedCampaigns,
  getSavedCampaignSummary,
  listCampaignSlots,
} from '../storage/saveSystem';
import {
  DIFFICULTY_CONFIGS,
  getButtonScale,
  getCenterX,
  getCustomGroundRatio,
  getGroundScreenY,
  getSeasonTransitionHudAlpha,
  getWorldWidth,
  GROUND_Y,
  isSquareViewport,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type CommandMode,
  type DifficultyId,
  type ElderId,
  type Enemy,
  type Monarch,
  type ResourceShakeKey,
  type Season,
  type StorageResourceKind,
  type Villager,
  type WorldState,
} from '../types';
import {
  ELEMENTAL_STAFF_RECIPES,
  ELEMENTAL_STONE_DEFS,
  PRECIOUS_METALS,
  WEAPON_DEFS,
  getIslandMetalId,
  getTierMaterialPalette,
} from '../world/arsenal';
import { ELDER_DEFS } from '../world/elders';
import {
  canPlaceWarehouseAt,
  countArchersAssignedToTower,
  getAvailableWarehouseKinds,
  getBankerDailyRatePct,
  getFarmMaxFarmers,
  getFarmStorageCap,
  getKingdomWarehouseBounds,
  getResourceStorageCap,
  getSeasonForDay,
  getSpiritButtonScreenPos,
  getStorageResourceAccent,
  getStorageResourceLabel,
  getTowerArcherCap,
  getTowerHeight,
  getTutorialTargetX,
  getValidWarehouseIntervals,
  getWallHeight,
  getWarehouseUpgradeResourceCost,
  isFarmsUnlocked,
  isIslandSelectableOnMap,
  isPreciousMetalStorageKind,
  isShopUnlocked,
} from '../systems/simulation';
import { ISLAND_DEFINITIONS, getIslandDef, getIslandMapNode, type IslandTheme } from '../world/islands';
import { GOD_DEFS, MOUNT_DEFS } from '../world/mountsAndGods';

export interface UiHitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RGB {
  r: number;
  g: number;
  b: number;
}

function lerp(a: number, b: number, tVal: number): number {
  return a + (b - a) * tVal;
}

function lerpRGB(c1: RGB, c2: RGB, tVal: number): RGB {
  return {
    r: Math.round(lerp(c1.r, c2.r, tVal)),
    g: Math.round(lerp(c1.g, c2.g, tVal)),
    b: Math.round(lerp(c1.b, c2.b, tVal)),
  };
}

function rgbStr(c: RGB, alpha = 1): string {
  return alpha >= 1
    ? `rgb(${c.r},${c.g},${c.b})`
    : `rgba(${c.r},${c.g},${c.b},${alpha.toFixed(3)})`;
}

const SKY_BOT_BLOOD: RGB = { r: 78, g: 24, b: 36 };

export class PixelRenderer {
  private reflectionCanvas: HTMLCanvasElement;
  private reflectionCtx: CanvasRenderingContext2D;
  private stars: Array<{ rx: number; ry: number; phase: number; size: number }>;
  public hitRegions: UiHitRegion[] = [];
  public charSelectFocusRow = 0;
  public crestSelectFocusRow = 0;
  public selectedMapIsland = 1;
  public pendingDeleteSlot: number | null = null;
  public squareHudDrawer: 'none' | 'resources' | 'citizens' = 'none';
  public horizonAdjustActive = false;
  public horizonDragging = false;
  public charNameBoxRect: { x: number; y: number; w: number; h: number } | null = null;

  // Live responsive logical viewport dimensions (adapts to 100% of any device!)
  private viewW = LOGICAL_WIDTH;
  private viewH = LOGICAL_HEIGHT;
  private renderScale = 1;
  private groundScreenY = GROUND_Y;
  private waterScreenY = GROUND_Y + 6;
  private worldOffsetY = 0;

  // Screen-space bounding box of the currently rendered coin/banker/blocked floating prompt
  // so floating buttons (such as the Warehouse Builder Bar) ALWAYS position strictly above it without overlap.
  private lastPromptBounds: { left: number; top: number; right: number; bottom: number } | null = null;

  // Tracks HUD worker icon coordinates for smooth center-of-screen fly-out animation
  private hudCmdIconPos: Partial<Record<Exclude<CommandMode, 'none'>, { x: number; y: number }>> = {};
  private cmdFlyAnim: {
    cmd: Exclude<CommandMode, 'none'>;
    icon: 'sword' | 'spear' | 'hammer' | 'bow' | 'seed';
    fromX: number;
    fromY: number;
    progress: number;
    closing: boolean;
    lastTime: number;
  } | null = null;

  constructor() {
    this.reflectionCanvas = document.createElement('canvas');
    this.reflectionCanvas.width = LOGICAL_WIDTH;
    this.reflectionCanvas.height = GROUND_Y + 6;
    const rCtx = this.reflectionCanvas.getContext('2d');
    if (!rCtx) throw new Error('Failed to create reflection canvas context');
    this.reflectionCtx = rCtx;
    this.reflectionCtx.imageSmoothingEnabled = false;

    // Normalized star positions (0..1) so they cover portrait, landscape & ultrawide naturally
    this.stars = [];
    for (let i = 0; i < 80; i++) {
      this.stars.push({
        rx: ((i * 97 + 23) % 1000) / 1000,
        ry: 0.03 + (((i * 53 + 11) % 500) / 1000),
        phase: i * 0.7,
        size: i % 5 === 0 ? 2 : 1,
      });
    }
  }

  /** Logical horizontal width reserved on the top-right for DOM Menu (☰) & Fullscreen buttons (adapts to button scale 1–5). */
  public getTopRightRailReserve(): number {
    const scale = getButtonScale();
    const winW = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : this.viewW * this.renderScale;
    const cssRailW = 8 + 38 * scale + 8;
    const logicalRailW = Math.ceil(cssRailW * (this.viewW / Math.max(200, winW)));
    return Math.max(this.viewW < 380 ? 42 : 28, logicalRailW);
  }

  /** Logical vertical height occupied on the top-right by DOM Menu (☰) + Fullscreen buttons. */
  private getTopRightRailBottom(): number {
    const scale = getButtonScale();
    const winH = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : this.viewH * this.renderScale;
    const cssRailH = 8 + 78 * scale + 6;
    return Math.max(36, Math.ceil(cssRailH * (this.viewH / Math.max(180, winH))));
  }

  public setViewport(logicalW: number, logicalH: number, renderScale: number): void {
    this.viewW = Math.max(200, Math.round(logicalW));
    this.viewH = Math.max(180, Math.round(logicalH));
    this.renderScale = Math.max(1, renderScale);
  }

  public hitTest(lx: number, ly: number): string | null {
    for (let i = this.hitRegions.length - 1; i >= 0; i--) {
      const r = this.hitRegions[i];
      if (lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  }

  private addHit(id: string, x: number, y: number, w: number, h: number): void {
    this.hitRegions.push({ id, x, y, w, h });
  }

  private syncViewport(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const cw = Math.max(200, Math.round(w.viewWidth || this.viewW || ctx.canvas.width));
    const ch = Math.max(180, Math.round(w.viewHeight || this.viewH || ctx.canvas.height));
    this.viewW = cw;
    this.viewH = ch;
    this.renderScale = Math.max(1, ctx.canvas.width / cw);
    this.groundScreenY = getGroundScreenY(cw, ch);
    this.waterScreenY = this.groundScreenY + 6;
    this.worldOffsetY = this.groundScreenY - GROUND_Y;

    if (
      this.reflectionCanvas.width !== cw ||
      this.reflectionCanvas.height !== this.waterScreenY
    ) {
      this.reflectionCanvas.width = cw;
      this.reflectionCanvas.height = this.waterScreenY;
      this.reflectionCtx.imageSmoothingEnabled = false;
    }
  }

  private getSkyColors(
    tVal: number,
    isBloodMoon: boolean,
    theme: IslandTheme
  ): { top: RGB; bot: RGB; nightFactor: number } {
    let top: RGB;
    let bot: RGB;
    let nightFactor = 0;

    const dawnTop = lerpRGB(theme.skyDuskTop, theme.skyDayTop, 0.35);
    const dawnBot = lerpRGB(theme.skyDuskBot, { r: 238, g: 164, b: 120 }, 0.45);
    const nightBot = isBloodMoon ? SKY_BOT_BLOOD : theme.skyNightBot;

    if (tVal < 0.05) {
      const k = tVal / 0.05;
      top = lerpRGB(dawnTop, theme.skyDayTop, k);
      bot = lerpRGB(dawnBot, theme.skyDayBot, k);
      nightFactor = lerp(0.35, 0, k);
    } else if (tVal < 0.43) {
      top = theme.skyDayTop;
      bot = theme.skyDayBot;
      nightFactor = 0;
    } else if (tVal < 0.49) {
      const k = (tVal - 0.43) / 0.06;
      top = lerpRGB(theme.skyDayTop, theme.skyDuskTop, k);
      bot = lerpRGB(theme.skyDayBot, theme.skyDuskBot, k);
      nightFactor = lerp(0, 0.48, k);
    } else if (tVal < 0.54) {
      const k = (tVal - 0.49) / 0.05;
      top = lerpRGB(theme.skyDuskTop, theme.skyNightTop, k);
      bot = lerpRGB(theme.skyDuskBot, nightBot, k);
      nightFactor = lerp(0.48, 1, k);
    } else if (tVal < 0.95) {
      top = theme.skyNightTop;
      bot = nightBot;
      nightFactor = 1;
    } else {
      const k = (tVal - 0.95) / 0.05;
      top = lerpRGB(theme.skyNightTop, dawnTop, k);
      bot = lerpRGB(nightBot, dawnBot, k);
      nightFactor = lerp(1, 0.35, k);
    }

    return { top, bot, nightFactor };
  }

  private getLocalMonarch(w: WorldState): Monarch | undefined {
    if (w.localPlayerUid) {
      const found = w.monarchs.find((m) => m.playerUid === w.localPlayerUid);
      if (found) return found;
    }
    return w.monarchs[0];
  }

  public render(ctx: CanvasRenderingContext2D, w: WorldState): void {
    this.syncViewport(ctx, w);
    ctx.setTransform(this.renderScale, 0, 0, this.renderScale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    this.hitRegions = [];
    this.charNameBoxRect = null;

    if (w.mode === 'slot_select') {
      this.drawSlotSelectScreen(ctx, w);
      return;
    }
    if (w.mode === 'char_select') {
      this.drawCharSelectScreen(ctx, w);
      return;
    }
    if (w.mode === 'crest_select') {
      this.drawCrestSelectScreen(ctx, w);
      return;
    }
    if (w.mode === 'valhalla_lobby') {
      this.drawValhallaLobbyScreen(ctx, w);
      return;
    }
    if (w.mode === 'world_map') {
      this.drawWorldMapScreen(ctx, w);
      return;
    }
    if (w.mode === 'horde_select') {
      renderHordeSelectScreen(ctx, w, this.viewW, this.viewH, this.getTopRightRailReserve(), (id, x, y, bw, bh) =>
        this.addHit(id, x, y, bw, bh)
      );
      return;
    }
    if (w.mode === 'horde_playing' && w.horde) {
      renderHordeBattleScreen(ctx, w, w.horde, this.viewW, this.viewH, this.getTopRightRailReserve(), (id, x, y, bw, bh) =>
        this.addHit(id, x, y, bw, bh)
      );
      return;
    }

    const islandDef = getIslandDef(w.currentIsland);
    const theme = islandDef.theme;

    const monarch = this.getLocalMonarch(w);
    const placementActive = Boolean(w.warehousePlacement?.active);
    const shakeX = !placementActive && w.screenShake > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;
    const shakeY = !placementActive && w.screenShake > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;
    const fallbackCam = Math.max(0, Math.round(getCenterX(w) - this.viewW / 2));
    const camX = placementActive
      ? Math.round(w.warehousePlacement!.cameraX)
      : Math.round((monarch ? monarch.cameraX : fallbackCam) + shakeX);

    const { top, bot, nightFactor } = this.getSkyColors(w.timeOfDay, w.isBloodMoon, theme);

    ctx.save();
    ctx.translate(0, shakeY);

    // 1. Full-height dynamic Island Sky
    const grad = ctx.createLinearGradient(0, 0, 0, this.waterScreenY);
    grad.addColorStop(0, rgbStr(top));
    grad.addColorStop(1, rgbStr(bot));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.viewW, this.waterScreenY);

    if (nightFactor > 0.15) this.drawStarsAndAurora(ctx, w, nightFactor, theme);
    this.drawCelestial(ctx, w);
    if (theme.hasRainbow !== 'none') this.drawIslandRainbow(ctx, w, camX, nightFactor, theme);
    this.drawClouds(ctx, w, camX, nightFactor);

    // 2. World plane shifted smoothly by worldOffsetY (0 on landscape, >0 on tall portrait)
    ctx.save();
    ctx.translate(0, this.worldOffsetY);

    this.drawParallaxMountains(ctx, w, camX, nightFactor, theme);
    this.drawMonumentalGodStatue(ctx, w, camX, nightFactor, theme);
    this.drawParallaxForest(ctx, w, camX, nightFactor, theme);
    this.drawStorytellingScenery(ctx, w, camX, nightFactor, theme);
    this.drawGround(ctx, w, camX, nightFactor, theme);
    this.drawWorldEdges(ctx, w, camX, nightFactor, theme);

    this.drawTrees(ctx, w, camX, nightFactor, theme);
    this.drawYggdrasil(ctx, w, camX);
    this.drawRocks(ctx, w, camX, nightFactor);
    this.drawBerryBushes(ctx, w, camX);
    this.drawCamps(ctx, w, camX);
    this.drawChests(ctx, w, camX);
    this.drawPortals(ctx, w, camX);
    this.drawBackgroundFences(ctx, w, camX, nightFactor);
    if (w.kingdomClash?.active) {
      this.drawClashWorldObjects(ctx, w, camX);
    } else {
      this.drawHall(ctx, w, camX);
      this.drawBanker(ctx, w, camX);
      this.drawForge(ctx, w, camX);
    }
    this.drawWarehouses(ctx, w, camX);
    this.drawShops(ctx, w, camX);
    this.drawFarms(ctx, w, camX);
    this.drawStaffAltars(ctx, w, camX);
    if (!w.kingdomClash?.active) {
      this.drawBoatAndDock(ctx, w, camX);
      this.drawShrinesAndPuzzle(ctx, w, camX);
      this.drawElderCottages(ctx, w, camX);
      this.drawIslandBuffs(ctx, w, camX);
    }
    this.drawTowers(ctx, w, camX);
    this.drawWalls(ctx, w, camX);
    this.drawOrderedTaskTargetsAndPriorityArrow(ctx, w, camX);
    this.drawWildlife(ctx, w, camX);
    this.drawVillagers(ctx, w, camX);
    this.drawElders(ctx, w, camX);
    this.drawEnemies(ctx, w, camX);
    for (const m of w.monarchs) {
      if (m !== monarch) {
        this.drawMonarch(ctx, w, m, camX, 1, Math.round(m.x - camX), GROUND_Y);
      }
    }
    if (monarch) this.drawMonarch(ctx, w, monarch, camX, 1, Math.round(monarch.x - camX), GROUND_Y);
    if (w.kingdomClash?.active) {
      this.drawClashCrownsAndBeams(ctx, w, camX);
    }
    this.drawFireTrailsAndLightning(ctx, w, camX);
    this.drawMagicProjectiles(ctx, w, camX);
    this.drawCoins(ctx, w, camX);
    this.drawDroppedResources(ctx, w, camX);
    this.drawArrows(ctx, w, camX);
    this.drawWorldParticles(ctx, w, camX);
    if (placementActive) {
      this.drawWarehousePlacementWorld(ctx, w, camX);
    }

    ctx.restore();

    if (nightFactor > 0.08) this.drawLighting(ctx, w, camX, nightFactor);

    // 3. Fjord Water Reflection filling 100% of bottom + Floating Drakkar on water surface
    this.drawWaterReflection(ctx, w, nightFactor);
    if (!w.kingdomClash?.active && w.boat.built) {
      ctx.save();
      ctx.translate(0, this.worldOffsetY);
      this.drawFloatingBoat(ctx, w, camX);
      ctx.restore();
    }
    this.drawSnowParticles(ctx, w);

    const seasonHudAlpha = w.mode === 'playing' ? getSeasonTransitionHudAlpha(w.seasonTransition) : 1;

    // 4. Floating Coin Placeholder first (records exact screen bounds), then Warehouse Builder Bar cleanly ABOVE it!
    this.lastPromptBounds = null;
    if (!placementActive && w.mode === 'playing' && w.activePrompt && seasonHudAlpha > 0.95) {
      this.drawFloatingPrompt(ctx, w, camX);
    }
    if (!placementActive && w.mode === 'playing' && !this.horizonAdjustActive && seasonHudAlpha > 0.95) {
      this.drawHallWarehouseBar(ctx, w, camX);
    }
    this.drawFlyingCoins(ctx, w, camX);
    if (!placementActive && w.mode === 'playing') {
      ctx.save();
      ctx.translate(0, this.worldOffsetY);
      this.drawTutorialSpirit(ctx, w, camX);
      ctx.restore();
    }

    ctx.restore();

    // 5. Screen Overlays & HUD
    if (w.mode === 'login') {
      if (!this.horizonAdjustActive) {
        this.drawLoginOverlay(ctx, w);
      }
    } else if (placementActive) {
      this.drawWarehousePlacementHud(ctx, w);
    } else {
      if (seasonHudAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = seasonHudAlpha;
        this.drawHud(ctx, w);
        if (w.kingdomClash?.active && w.mode === 'playing') {
          this.drawClashTopHud(ctx, w);
        }
        ctx.restore();
      }
      if (w.mode === 'playing' && w.selectedVillagerId && seasonHudAlpha > 0.95) {
        this.drawSelectedVillagerPicker(ctx, w);
      }
      const spiritSpeaking =
        w.mode === 'playing' &&
        seasonHudAlpha > 0.95 &&
        (Boolean(w.tutorial?.active) || Boolean(w.spiritAdvisor && w.spiritAdvisor.phase === 'active'));
      if (spiritSpeaking) {
        this.drawTutorialDialogue(ctx, w, camX);
      }
      if (w.banner && seasonHudAlpha > 0.95 && !(w.mode === 'playing' && w.tutorial?.active)) {
        this.drawBanner(ctx, w);
      }
      if (w.mode === 'playing' && w.seasonTransition) {
        this.drawSeasonTransitionCarousel(ctx, w);
      }
      if (w.mode === 'paused' && !this.horizonAdjustActive) this.drawPauseOverlay(ctx);
      if (w.mode === 'gameover') this.drawGameOverOverlay(ctx, w);
    }

    if (this.horizonAdjustActive) {
      this.drawHorizonAdjustOverlay(ctx, w);
    }

    // 6. Pixel-Art Feedback / Evaluation Modal (top-most layer)
    if (feedbackUi.open) {
      this.drawFeedbackPopup(ctx, w);
    }
  }

  // =========================================================================
  // LOGIN SCREEN (Minimalist 3-Mode Selector: Campanha · Novo Jogo · Disputa de Reinos)
  // =========================================================================
  private drawLoginOverlay(ctx: CanvasRenderingContext2D, w: WorldState): void {
    // Calm dark translucent veil over the animated world
    ctx.fillStyle = 'rgba(4, 7, 13, 0.62)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const isPortrait = this.viewW < 380;
    const isEn = getLanguage() === 'en';
    const cx = Math.round(this.viewW / 2);
    const saved = getSavedCampaignSummary();
    const footerTopY = this.viewH - 36;

    const titleY = isPortrait
      ? Math.max(72, Math.min(118, Math.round(this.viewH * 0.2)))
      : Math.max(54, Math.min(82, Math.round(this.viewH * 0.24)));

    // Minimalist Golden Crown Emblem
    ctx.fillStyle = '#f7c948';
    ctx.fillRect(cx - 11, titleY - 38, 22, 5);
    ctx.fillRect(cx - 11, titleY - 45, 4, 7);
    ctx.fillRect(cx - 2, titleY - 49, 4, 11);
    ctx.fillRect(cx + 7, titleY - 45, 4, 7);
    ctx.fillStyle = '#fff5bd';
    ctx.fillRect(cx - 9, titleY - 36, 18, 1);

    // Crisp Pixel-Art CORONA Title
    const titleMaxW = this.viewW - 18;
    ctx.textAlign = 'center';
    ctx.font = 'bold 31px "Silkscreen", monospace';
    ctx.fillStyle = '#201205';
    ctx.fillText('CORONA', cx + 1.5, titleY + 2.5, titleMaxW);
    ctx.fillStyle = '#f7c948';
    ctx.fillText('CORONA', cx, titleY, titleMaxW);
    ctx.fillStyle = '#fff5c4';
    ctx.fillText('CORONA', cx, titleY - 0.5, titleMaxW);

    ctx.fillStyle = 'rgba(216, 197, 163, 0.8)';
    ctx.font = '7.5px "Silkscreen", monospace';
    ctx.fillText(t('subtitle'), cx, titleY + 14, titleMaxW);

    if (isPlayerAuthorizedToPlay()) {
      const savedCount = countSavedCampaigns();
      const alreadyAnswered = isFeedbackAnswered();
      const waClaimed = isWhatsappRewardClaimed();

      const drawMinimalMenuBtn = (
        x: number,
        y: number,
        bw: number,
        bh: number,
        featured: boolean
      ) => {
        const rx = Math.round(x);
        const ry = Math.round(y);
        const rw = Math.round(bw);
        const rh = Math.round(bh);

        ctx.fillStyle = featured ? 'rgba(30, 22, 13, 0.84)' : 'rgba(13, 17, 25, 0.76)';
        ctx.fillRect(rx, ry, rw, rh);

        ctx.strokeStyle = featured ? 'rgba(239, 196, 98, 0.88)' : 'rgba(186, 172, 148, 0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);

        if (featured) {
          ctx.fillStyle = 'rgba(255, 228, 140, 0.2)';
          ctx.fillRect(rx + 1, ry + 1, rw - 2, 1);
        }
      };

      const btnW = isPortrait ? Math.min(228, this.viewW - 30) : Math.min(232, this.viewW - 44);
      const bx = Math.round(cx - btnW / 2);
      const startY = titleY + (isPortrait ? 26 : 22);
      const availH = Math.max(122, footerTopY - startY - 10);

      const btnH = isPortrait
        ? Math.max(21, Math.min(28, Math.round(availH * 0.132)))
        : Math.max(18, Math.min(23, Math.round(availH * 0.145)));
      const gap = isPortrait ? Math.max(4, Math.min(8, Math.round(availH * 0.032))) : Math.max(4, Math.min(6, Math.round(availH * 0.034)));
      const diffH = 14;
      const totalStackH = btnH * 5 + gap * 4 + 7 + diffH;
      let curY = startY + Math.max(0, Math.round((availH - totalStackH) * 0.3));

      // 1. CONTINUAR CAMPANHAS
      const hasSaved = savedCount > 0;
      drawMinimalMenuBtn(bx, curY, btnW, btnH, hasSaved);
      ctx.textAlign = 'center';
      ctx.fillStyle = hasSaved ? '#fff2c6' : '#d6d0c4';
      ctx.font = `bold ${isPortrait ? 8.0 : 7.6}px "Silkscreen", monospace`;
      const campLabel = isEn ? 'CONTINUE CAMPAIGNS' : 'CONTINUAR CAMPANHAS';
      if (saved) {
        ctx.fillText(campLabel, cx, curY + Math.round(btnH * 0.46), btnW - 18);
        ctx.fillStyle = '#c2aa82';
        ctx.font = '5.3px "Silkscreen", monospace';
        ctx.fillText(
          `${savedCount}/${MAX_SAVE_SLOTS} · ${t('day_short')} ${saved.day} · ${saved.gold}g`,
          cx,
          curY + Math.round(btnH * 0.82),
          btnW - 18
        );
      } else {
        ctx.fillText(campLabel, cx, curY + Math.round(btnH * 0.63), btnW - 18);
      }
      this.addHit('login_slots', bx - 2, curY - 1, btnW + 4, btnH + 2);
      curY += btnH + gap;

      // 2. NOVO JOGO (Pure-black Character & Crest flow)
      drawMinimalMenuBtn(bx, curY, btnW, btnH, !hasSaved);
      ctx.textAlign = 'center';
      ctx.fillStyle = !hasSaved ? '#fff2c6' : '#ebe3d3';
      ctx.font = `bold ${isPortrait ? 8.1 : 7.7}px "Silkscreen", monospace`;
      ctx.fillText(isEn ? 'NEW GAME' : 'NOVO JOGO', cx, curY + Math.round(btnH * 0.63), btnW - 18);
      this.addHit('login_new', bx - 2, curY - 1, btnW + 4, btnH + 2);
      curY += btnH + gap;

      // 3. CO-OP ONLINE (Campaign Co-op with Room Code — top placeholder on mobile/tablet)
      drawMinimalMenuBtn(bx, curY, btnW, btnH, false);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ebe3d3';
      ctx.font = `bold ${isPortrait ? 8.0 : 7.6}px "Silkscreen", monospace`;
      ctx.fillText(isEn ? 'CO-OP ONLINE' : 'CO-OP ONLINE', cx, curY + Math.round(btnH * 0.63), btnW - 18);
      this.addHit('login_coop', bx - 2, curY - 1, btnW + 4, btnH + 2);
      curY += btnH + gap;

      // 4. DISPUTA DE REINOS (New 10-Player Valhalla Kingdom Clash mode!)
      drawMinimalMenuBtn(bx, curY, btnW, btnH, false);
      ctx.strokeStyle = 'rgba(239, 196, 98, 0.56)';
      ctx.strokeRect(Math.round(bx) + 0.5, Math.round(curY) + 0.5, Math.round(btnW) - 1, Math.round(btnH) - 1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe58a';
      ctx.font = `bold ${isPortrait ? 8.0 : 7.6}px "Silkscreen", monospace`;
      ctx.fillText(isEn ? 'KINGDOM CLASH' : 'DISPUTA DE REINOS', cx, curY + Math.round(btnH * 0.63), btnW - 18);
      this.addHit('login_clash', bx - 2, curY - 1, btnW + 4, btnH + 2);
      curY += btnH + gap;

      // 5. HORDA (Fort Commander / PvZ 12x8 tactical lane defense!)
      drawMinimalMenuBtn(bx, curY, btnW, btnH, false);
      ctx.fillStyle = 'rgba(42, 18, 14, 0.86)';
      ctx.fillRect(Math.round(bx), Math.round(curY), Math.round(btnW), Math.round(btnH));
      ctx.strokeStyle = 'rgba(255, 136, 77, 0.85)';
      ctx.strokeRect(Math.round(bx) + 0.5, Math.round(curY) + 0.5, Math.round(btnW) - 1, Math.round(btnH) - 1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffbe7b';
      ctx.font = `bold ${isPortrait ? 8.0 : 7.6}px "Silkscreen", monospace`;
      ctx.fillText(isEn ? '⚔ HORDE' : '⚔ HORDA', cx, curY + Math.round(btnH * 0.63), btnW - 18);
      this.addHit('login_horde', bx - 2, curY - 1, btnW + 4, btnH + 2);
      curY += btnH + 7;

      // Subtle inline Difficulty selector (FÁCIL · REGULAR · DIFÍCIL) — zero boxes!
      const lang = getLanguage();
      const activeDiff: DifficultyId = w.difficulty ?? 'normal';
      const opts: DifficultyId[] = ['easy', 'normal', 'hard'];
      const segW = Math.floor(btnW / 3);
      opts.forEach((optId, idx) => {
        const sx = bx + idx * segW;
        const sw = idx === 2 ? btnW - segW * 2 : segW;
        const midX = sx + Math.floor(sw / 2);
        const cfg = DIFFICULTY_CONFIGS[optId];
        const label = lang === 'en' ? cfg.labelEn : lang === 'es' ? cfg.labelEs : cfg.labelPt;
        const isSelected = activeDiff === optId;

        ctx.textAlign = 'center';
        ctx.fillStyle = isSelected ? '#f7c948' : 'rgba(176, 168, 154, 0.56)';
        ctx.font = `${isSelected ? 'bold ' : ''}6.2px "Silkscreen", monospace`;
        ctx.fillText(label, midX, curY + 10, sw - 6);
        if (isSelected) {
          ctx.fillStyle = '#f7c948';
          ctx.fillRect(midX - 10, curY + 13, 20, 1);
        }
        this.addHit(`login_diff_${optId}`, sx, curY - 2, sw, diffH + 5);
      });

      // Quiet single-line bottom utility links (Wiki · WhatsApp · Convide · Avaliar)
      const utilLinks: Array<{ id: string; label: string }> = [
        { id: 'login_wiki', label: 'WIKI' },
        { id: 'login_whatsapp', label: waClaimed ? 'WHATSAPP' : 'WHATSAPP +3' },
        { id: 'login_invite', label: isEn ? 'INVITE' : 'CONVIDE' },
        { id: 'login_feedback', label: alreadyAnswered ? (isEn ? 'RATE' : 'AVALIAR') : (isEn ? 'RATE +3' : 'AVALIAR +3') },
      ];
      const utilY = this.viewH - 27;
      ctx.font = '5.5px "Silkscreen", monospace';
      const linkGap = isPortrait ? 10 : 14;
      const widths = utilLinks.map((u) => Math.ceil(ctx.measureText(u.label).width));
      const totalLinksW = widths.reduce((a, b) => a + b, 0) + linkGap * (utilLinks.length - 1);
      const scaleRow = totalLinksW > this.viewW - 18 ? (this.viewW - 18) / totalLinksW : 1;
      let lx = Math.round(cx - (totalLinksW * scaleRow) / 2);

      utilLinks.forEach((u, i) => {
        const wItem = Math.round(widths[i] * scaleRow);
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(204, 192, 172, 0.66)';
        ctx.fillText(u.label, lx, utilY, wItem);
        this.addHit(u.id, lx - 3, utilY - 9, wItem + 6, 13);
        if (i < utilLinks.length - 1) {
          ctx.fillStyle = 'rgba(204, 192, 172, 0.28)';
          ctx.fillText('·', lx + wItem + Math.round((linkGap * scaleRow) / 2) - 1, utilY);
        }
        lx += wItem + Math.round(linkGap * scaleRow);
      });
    }

    // Ultra-minimalist Google credit (no background box, just crisp Google "G" logo + concise text)
    const gText = t('google_tech_disclaimer');
    const isNarrow = this.viewW < 260;
    ctx.font = isNarrow ? '5.5px "Silkscreen", monospace' : '6px "Silkscreen", monospace';
    const gTextW = Math.ceil(ctx.measureText(gText).width);
    const logoW = 9;
    const logoGap = 4;
    const totalRowW = Math.min(this.viewW - 14, logoW + logoGap + gTextW);
    const rowX = Math.round(cx - totalRowW / 2);
    const gBaselineY = this.viewH - 14;

    this.drawPixelGoogleLogo(ctx, rowX, gBaselineY - 7);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(232, 222, 205, 0.78)';
    ctx.fillText(gText, rowX + logoW + logoGap, gBaselineY, totalRowW - logoW - logoGap);

    // Ultra-minimalist single-line creator & inspiration credit
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(196, 184, 165, 0.5)';
    ctx.font = '5px "Silkscreen", monospace';
    ctx.fillText(
      'Por Guillermes Mozzer · Inspirado em Kingdom Two Crowns',
      cx,
      this.viewH - 5,
      this.viewW - 14
    );
    ctx.textAlign = 'left';
  }

  private drawPixelGoogleLogo(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    // Minimalist transparent-background 7x7 iconic 4-color pixel-art Google "G" (with 1px soft shadow)
    const drawG = (ox: number, oy: number, shadow: boolean) => {
      // Red (#EA4335) — top arc
      ctx.fillStyle = shadow ? 'rgba(0, 0, 0, 0.55)' : '#EA4335';
      ctx.fillRect(ox + 2, oy, 4, 1);
      ctx.fillRect(ox + 1, oy + 1, 2, 1);
      ctx.fillRect(ox + 6, oy + 1, 1, 1);

      // Yellow (#FBBC05) — left arc
      ctx.fillStyle = shadow ? 'rgba(0, 0, 0, 0.55)' : '#FBBC05';
      ctx.fillRect(ox + 1, oy + 2, 2, 2);

      // Green (#34A853) — bottom-left & bottom arc
      ctx.fillStyle = shadow ? 'rgba(0, 0, 0, 0.55)' : '#34A853';
      ctx.fillRect(ox + 1, oy + 4, 2, 1);
      ctx.fillRect(ox + 2, oy + 5, 2, 1);
      ctx.fillRect(ox + 3, oy + 6, 3, 1);

      // Blue (#4285F4) — right crossbar & lower-right arc
      ctx.fillStyle = shadow ? 'rgba(0, 0, 0, 0.55)' : '#4285F4';
      ctx.fillRect(ox + 4, oy + 3, 4, 1);
      ctx.fillRect(ox + 7, oy + 4, 1, 1);
      ctx.fillRect(ox + 6, oy + 5, 2, 1);
      ctx.fillRect(ox + 6, oy + 6, 1, 1);
    };
    drawG(rx + 1, ry + 1, true);
    drawG(rx, ry, false);
  }

  private drawPixelStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, s = 1, glow = false): void {
    const x = Math.round(cx);
    const y = Math.round(cy);
    if (glow) {
      ctx.fillStyle = 'rgba(255, 218, 92, 0.25)';
      ctx.fillRect(x - 4 * s, y - 4 * s, 9 * s, 9 * s);
    }
    ctx.fillStyle = '#d48b1e';
    ctx.fillRect(x - 3 * s, y - 1 * s, 7 * s, 2 * s);
    ctx.fillRect(x - 2 * s, y + 1 * s, 5 * s, 2 * s);
    ctx.fillRect(x - 3 * s, y + 3 * s, 2 * s, 1 * s);
    ctx.fillRect(x + 2 * s, y + 3 * s, 2 * s, 1 * s);
    ctx.fillStyle = '#ffd659';
    ctx.fillRect(x, y - 4 * s, 1 * s, 7 * s);
    ctx.fillRect(x - 1 * s, y - 2 * s, 3 * s, 4 * s);
    ctx.fillRect(x - 3 * s, y - 1 * s, 7 * s, 1 * s);
    ctx.fillRect(x - 2 * s, y + 2 * s, 2 * s, 1 * s);
    ctx.fillRect(x + 1 * s, y + 2 * s, 2 * s, 1 * s);
    ctx.fillStyle = '#fff7c8';
    ctx.fillRect(x, y - 2 * s, 1 * s, 2 * s);
  }

  private drawPixelDiamondIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, s = 1, elapsed = 0): void {
    const x = Math.round(cx);
    const y = Math.round(cy);
    const shimmer = 0.65 + 0.35 * Math.sin(elapsed * 5 + cx * 0.2);
    ctx.fillStyle = `rgba(92, 232, 255, ${(0.22 * shimmer).toFixed(2)})`;
    ctx.fillRect(x - 4 * s, y - 4 * s, 9 * s, 9 * s);
    // Outer facet
    ctx.fillStyle = '#1f98c7';
    ctx.fillRect(x - 1 * s, y - 4 * s, 3 * s, 1 * s);
    ctx.fillRect(x - 2 * s, y - 3 * s, 5 * s, 1 * s);
    ctx.fillRect(x - 3 * s, y - 2 * s, 7 * s, 3 * s);
    ctx.fillRect(x - 2 * s, y + 1 * s, 5 * s, 1 * s);
    ctx.fillRect(x - 1 * s, y + 2 * s, 3 * s, 1 * s);
    ctx.fillRect(x, y + 3 * s, 1 * s, 1 * s);
    // Bright cyan inner facet
    ctx.fillStyle = '#6cf0ff';
    ctx.fillRect(x - 1 * s, y - 3 * s, 3 * s, 5 * s);
    ctx.fillRect(x - 2 * s, y - 1 * s, 5 * s, 2 * s);
    // Specular pixel gleam
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1 * s, y - 2 * s, 1 * s, 2 * s);
    if (shimmer > 0.85) {
      ctx.fillRect(x + 1 * s, y - 3 * s, 1 * s, 1 * s);
    }
  }

  // =========================================================================
  // PIXEL-ART FEEDBACK POPUP (Every 30 min if unanswered · +3 Diamonds)
  // =========================================================================
  private drawFeedbackPopup(ctx: CanvasRenderingContext2D, w: WorldState): void {
    // Fullscreen dark backdrop (intercepts clicks so nothing behind is triggered)
    ctx.fillStyle = 'rgba(3, 7, 15, 0.74)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    this.addHit('feedback_backdrop', 0, 0, this.viewW, this.viewH);

    const pw = Math.min(242, this.viewW - 16);
    const innerMaxW = pw - 20;

    // Pre-wrap description lines so card height adapts cleanly with zero overlap
    ctx.font = '6.2px "Silkscreen", monospace';
    let descLines: string[];
    if (feedbackUi.loginGrantedNotice) {
      descLines = [
        ...this.wrapCanvasLines(ctx, t('fb_reward_banner_title'), innerMaxW, 2),
        ...this.wrapCanvasLines(ctx, t('fb_saved_for_next'), innerMaxW, 2),
      ];
    } else if (feedbackUi.awaitingConfirm) {
      descLines = [
        ...this.wrapCanvasLines(ctx, t('fb_wait_desc1'), innerMaxW, 2),
        ...this.wrapCanvasLines(ctx, t('fb_wait_desc2'), innerMaxW, 2),
      ];
    } else {
      descLines = [
        ...this.wrapCanvasLines(ctx, t('fb_desc1'), innerMaxW, 2),
        ...this.wrapCanvasLines(ctx, t('fb_desc2'), innerMaxW, 2),
      ];
    }

    const descStep = 9;
    const descBlockH = Math.max(18, descLines.length * descStep);
    const stripH = 26;
    const ctaH = 26;
    const footerH = feedbackUi.awaitingConfirm ? 20 : 16;
    const ph = Math.min(this.viewH - 16, 44 + descBlockH + 8 + stripH + 8 + ctaH + footerH + 6);
    const px = Math.round((this.viewW - pw) / 2);
    const py = Math.round((this.viewH - ph) / 2);
    const cx = Math.round(px + pw / 2);

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.fillRect(px + 3, py + 4, pw, ph);

    // Outer pixel border (dark navy) + metallic gold double frame
    ctx.fillStyle = '#08121f';
    ctx.fillRect(px - 1, py - 1, pw + 2, ph + 2);

    const bgGrad = ctx.createLinearGradient(px, py, px, py + ph);
    bgGrad.addColorStop(0, '#132438');
    bgGrad.addColorStop(1, '#09131f');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(px, py, pw, ph);

    // Gold pixel border
    ctx.strokeStyle = '#efc462';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
    ctx.strokeStyle = 'rgba(104, 184, 214, 0.35)';
    ctx.strokeRect(px + 3.5, py + 3.5, pw - 7, ph - 7);

    // Pixel corner rivets
    ctx.fillStyle = '#fff0b3';
    ctx.fillRect(px + 2, py + 2, 2, 2);
    ctx.fillRect(px + pw - 4, py + 2, 2, 2);
    ctx.fillRect(px + 2, py + ph - 4, 2, 2);
    ctx.fillRect(px + pw - 4, py + ph - 4, 2, 2);

    // Top-right [X] Close Button (ergonomic pixel-art square with generous tap hit box)
    const xSize = 18;
    const xBtnX = px + pw - xSize - 5;
    const xBtnY = py + 5;
    ctx.fillStyle = '#471b24';
    ctx.fillRect(xBtnX, xBtnY, xSize, xSize);
    ctx.strokeStyle = '#e07a85';
    ctx.strokeRect(xBtnX + 0.5, xBtnY + 0.5, xSize - 1, xSize - 1);
    // Crisp pixel X centered inside 18x18 button
    ctx.fillStyle = '#ffe2e6';
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(xBtnX + 5 + i, xBtnY + 5 + i, 1, 1);
      ctx.fillRect(xBtnX + 12 - i, xBtnY + 5 + i, 1, 1);
    }
    this.addHit('feedback_close', xBtnX - 4, xBtnY - 4, xSize + 8, xSize + 8);

    // 5 Pixel-Art Golden Stars across the top (shifted slightly left of close button if tight)
    const starSpacing = 14;
    const starStartX = cx - starSpacing * 2;
    for (let i = 0; i < 5; i++) {
      const bounce = Math.round(Math.sin(w.elapsed * 3.5 + i * 0.6) * 0.8);
      this.drawPixelStar(ctx, starStartX + i * starSpacing, py + 16 + bounce, 1, true);
    }

    // Modal Title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 9.5px "Silkscreen", monospace';
    ctx.fillText(t('fb_title'), cx, py + 35, innerMaxW);

    // Description lines
    let descY = py + 47;
    descLines.forEach((ln, idx) => {
      if (feedbackUi.loginGrantedNotice && idx === 0) {
        ctx.fillStyle = '#7ff7c4';
        ctx.font = 'bold 6.8px "Silkscreen", monospace';
      } else {
        ctx.fillStyle = feedbackUi.loginGrantedNotice ? '#c8e9ff' : '#d3e6f7';
        ctx.font = '6.2px "Silkscreen", monospace';
      }
      ctx.fillText(ln, cx, descY, innerMaxW);
      descY += descStep;
    });

    // 3 Pixel-Art Diamonds Reward Strip
    const stripW = pw - 22;
    const stripX = px + 11;
    const stripY = descY + 2;
    ctx.fillStyle = 'rgba(9, 32, 46, 0.92)';
    ctx.fillRect(stripX, stripY, stripW, stripH);
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.65)';
    ctx.strokeRect(stripX + 0.5, stripY + 0.5, stripW - 1, stripH - 1);

    // Draw 3 glowing pixel-art diamonds on the left of the strip
    const dBaseX = stripX + 14;
    const dY = stripY + Math.round(stripH / 2);
    for (let i = 0; i < 3; i++) {
      const bob = Math.round(Math.sin(w.elapsed * 4 + i * 1.1) * 1);
      this.drawPixelDiamondIcon(ctx, dBaseX + i * 12, dY + bob, 1, w.elapsed);
    }
    const labelX = dBaseX + 38;
    const labelMaxW = Math.max(48, stripX + stripW - labelX - 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8ef6ff';
    ctx.font = 'bold 7.2px "Silkscreen", monospace';
    ctx.fillText(t('fb_reward_label'), labelX, stripY + 16, labelMaxW);

    // Primary CTA Button
    const ctaW = pw - 22;
    const ctaX = px + 11;
    const ctaY = stripY + stripH + 8;
    ctx.textAlign = 'center';

    if (feedbackUi.loginGrantedNotice) {
      ctx.fillStyle = '#1f5e42';
      ctx.fillRect(ctaX, ctaY, ctaW, ctaH);
      ctx.strokeStyle = '#7ff7c4';
      ctx.strokeRect(ctaX + 0.5, ctaY + 0.5, ctaW - 1, ctaH - 1);
      ctx.fillStyle = '#e8fff5';
      ctx.font = 'bold 8px "Silkscreen", monospace';
      ctx.fillText('OK', cx, ctaY + 16, ctaW - 12);
      this.addHit('feedback_close', ctaX, ctaY, ctaW, ctaH);
    } else if (feedbackUi.awaitingConfirm) {
      const glow = 0.8 + 0.2 * Math.sin(w.elapsed * 6);
      ctx.fillStyle = `rgba(28, 96, 66, ${glow.toFixed(2)})`;
      ctx.fillRect(ctaX, ctaY, ctaW, ctaH);
      ctx.strokeStyle = '#7ff7c4';
      ctx.strokeRect(ctaX + 0.5, ctaY + 0.5, ctaW - 1, ctaH - 1);
      ctx.fillStyle = '#f2fff8';
      ctx.font = 'bold 7px "Silkscreen", monospace';
      ctx.fillText(t('fb_claim_btn'), cx, ctaY + 16, ctaW - 12);
      this.addHit('feedback_claim', ctaX, ctaY, ctaW, ctaH);

      // Reopen link below
      ctx.fillStyle = '#9ec4e0';
      ctx.font = '6px "Silkscreen", monospace';
      ctx.fillText(t('fb_reopen_btn'), cx, ctaY + ctaH + 12, innerMaxW);
      this.addHit('feedback_open', ctaX + 10, ctaY + ctaH + 3, ctaW - 20, 15);
    } else {
      ctx.fillStyle = '#473610';
      ctx.fillRect(ctaX, ctaY, ctaW, ctaH);
      ctx.strokeStyle = '#ffe066';
      ctx.strokeRect(ctaX + 0.5, ctaY + 0.5, ctaW - 1, ctaH - 1);
      ctx.fillStyle = '#fff2b0';
      ctx.font = 'bold 7.5px "Silkscreen", monospace';
      ctx.fillText(t('fb_open_btn'), cx, ctaY + 16, ctaW - 12);
      this.addHit('feedback_open', ctaX, ctaY, ctaW, ctaH);
    }

    // Footer hint or configuration notice
    if (feedbackUi.noUrlNotice) {
      ctx.fillStyle = '#ffb380';
      ctx.font = '6px "Silkscreen", monospace';
      ctx.fillText(t('fb_not_configured'), cx, py + ph - 8, innerMaxW);
    } else if (!feedbackUi.awaitingConfirm) {
      ctx.fillStyle = 'rgba(162, 188, 212, 0.85)';
      ctx.font = '6px "Silkscreen", monospace';
      ctx.fillText(t('fb_later_hint'), cx, py + ph - 8, innerMaxW);
    }

    ctx.textAlign = 'left';
  }

  private drawSlotBadgeIcon(
    ctx: CanvasRenderingContext2D,
    kind:
      | 'villager'
      | 'archer'
      | 'warrior'
      | 'spearman'
      | 'builder'
      | 'producer'
      | 'elder'
      | 'wood'
      | 'stone'
      | 'iron'
      | 'ore'
      | 'yggdrasil'
      | 'stone_fire'
      | 'stone_ice'
      | 'stone_thunder'
      | 'weapon'
      | 'armor'
      | 'god',
    x: number,
    y: number,
    accentColor?: string
  ): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (kind === 'wood' || kind === 'stone' || kind === 'iron') {
      this.drawMaterialIcon(ctx, kind, rx, ry + 1);
      return;
    }
    if (kind === 'villager') {
      // Nordic subject silhouette (head + tunic)
      ctx.fillStyle = '#f2caa0';
      ctx.fillRect(rx + 2, ry, 3, 3);
      ctx.fillStyle = '#5c7c9e';
      ctx.fillRect(rx + 1, ry + 3, 5, 4);
      ctx.fillStyle = '#9ec4e6';
      ctx.fillRect(rx + 2, ry + 3, 3, 2);
      return;
    }
    if (kind === 'archer') {
      // Compact Bow & Arrow (7x7)
      ctx.fillStyle = '#c48d4e';
      ctx.fillRect(rx + 1, ry, 2, 1);
      ctx.fillRect(rx, ry + 1, 2, 5);
      ctx.fillRect(rx + 1, ry + 6, 2, 1);
      ctx.fillStyle = '#efe8d5';
      ctx.fillRect(rx + 3, ry + 1, 1, 5);
      ctx.fillStyle = '#8fd8ff';
      ctx.fillRect(rx + 2, ry + 3, 5, 1);
      return;
    }
    if (kind === 'warrior') {
      // Compact Sword (7x7)
      ctx.fillStyle = '#e6f2ff';
      ctx.fillRect(rx + 3, ry, 1, 4);
      ctx.fillStyle = '#a4b8cc';
      ctx.fillRect(rx + 2, ry + 1, 1, 3);
      ctx.fillStyle = '#efc462';
      ctx.fillRect(rx + 1, ry + 4, 5, 1);
      ctx.fillStyle = '#7a4b2a';
      ctx.fillRect(rx + 3, ry + 5, 1, 2);
      return;
    }
    if (kind === 'spearman') {
      // Compact Nordic Spear (7x7)
      ctx.fillStyle = '#8a5d32';
      ctx.fillRect(rx + 3, ry + 3, 1, 4);
      ctx.fillStyle = '#e6f4ff';
      ctx.fillRect(rx + 2, ry, 3, 3);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(rx + 3, ry + 3, 1, 1);
      return;
    }
    if (kind === 'builder') {
      // Compact Builder Hammer (7x7)
      ctx.fillStyle = '#9e7040';
      ctx.fillRect(rx + 3, ry + 3, 1, 4);
      ctx.fillStyle = '#bcc9d6';
      ctx.fillRect(rx + 1, ry + 1, 5, 2);
      ctx.fillStyle = '#eef6ff';
      ctx.fillRect(rx + 1, ry + 1, 5, 1);
      return;
    }
    if (kind === 'producer') {
      // Compact Seed & Sprout (7x7)
      ctx.fillStyle = '#d9b25f';
      ctx.fillRect(rx + 2, ry + 4, 3, 3);
      ctx.fillStyle = '#6fd472';
      ctx.fillRect(rx + 3, ry + 1, 1, 3);
      ctx.fillRect(rx + 1, ry + 1, 2, 2);
      ctx.fillRect(rx + 4, ry + 2, 2, 1);
      return;
    }
    if (kind === 'elder') {
      // Nordic Elder (hooded sage with white beard & rune gleam)
      ctx.fillStyle = '#7b5cd6';
      ctx.fillRect(rx + 2, ry, 3, 2);
      ctx.fillRect(rx + 1, ry + 4, 5, 3);
      ctx.fillStyle = '#f2caa0';
      ctx.fillRect(rx + 2, ry + 2, 3, 1);
      ctx.fillStyle = '#f5f8ff';
      ctx.fillRect(rx + 2, ry + 3, 3, 3);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(rx + 6, ry + 1, 1, 5);
      return;
    }
    if (kind === 'ore') {
      // Precious Metal Ore Nugget
      ctx.fillStyle = '#c47b22';
      ctx.fillRect(rx + 1, ry + 1, 5, 5);
      ctx.fillStyle = '#ffcf5c';
      ctx.fillRect(rx + 2, ry + 2, 3, 3);
      ctx.fillStyle = '#fff6cc';
      ctx.fillRect(rx + 2, ry + 2, 1, 1);
      return;
    }
    if (kind === 'yggdrasil') {
      // Sacred Yggdrasil World Tree Timber & Leaf
      ctx.fillStyle = '#805226';
      ctx.fillRect(rx + 2, ry + 3, 3, 4);
      ctx.fillStyle = '#52d87a';
      ctx.fillRect(rx + 1, ry, 5, 4);
      ctx.fillStyle = '#ffe57a';
      ctx.fillRect(rx + 2, ry + 1, 2, 1);
      return;
    }
    if (kind === 'stone_fire' || kind === 'stone_ice' || kind === 'stone_thunder') {
      const stKey = kind === 'stone_fire' ? 'fire' : kind === 'stone_ice' ? 'ice' : 'thunder';
      const stDef = ELEMENTAL_STONE_DEFS[stKey];
      ctx.fillStyle = stDef.color;
      ctx.fillRect(rx + 1, ry + 1, 5, 5);
      ctx.fillRect(rx + 2, ry, 3, 7);
      ctx.fillStyle = stDef.highlight;
      ctx.fillRect(rx + 2, ry + 2, 2, 2);
      return;
    }
    if (kind === 'weapon') {
      // Divine Weapon / Elemental Staff Icon
      ctx.fillStyle = '#7d522a';
      ctx.fillRect(rx + 3, ry + 2, 1, 5);
      ctx.fillStyle = accentColor ?? '#ffd257';
      ctx.fillRect(rx + 1, ry, 5, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx + 2, ry + 1, 2, 1);
      return;
    }
    if (kind === 'armor') {
      // Forged Nordic Armor Breastplate
      ctx.fillStyle = '#9bb2c9';
      ctx.fillRect(rx + 1, ry + 1, 5, 5);
      ctx.fillStyle = '#dce8f5';
      ctx.fillRect(rx + 2, ry + 1, 3, 4);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(rx + 2, ry + 2, 3, 1);
      ctx.fillRect(rx + 3, ry + 2, 1, 3);
      return;
    }
    // god — Runic Crown / Star
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(rx + 3, ry, 1, 7);
    ctx.fillRect(rx, ry + 3, 7, 1);
    ctx.fillRect(rx + 2, ry + 2, 3, 3);
    ctx.fillStyle = '#fff8cf';
    ctx.fillRect(rx + 3, ry + 3, 1, 1);
  }

  // =========================================================================
  // 8-SLOT CAMPAIGN SAVE MANAGER SCREEN (Ultra-Clean Minimalist Grid)
  // =========================================================================
  private drawSlotSelectScreen(ctx: CanvasRenderingContext2D, _w: WorldState): void {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, this.viewH);
    bgGrad.addColorStop(0, '#060c16');
    bgGrad.addColorStop(1, '#0a1526');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const isPortrait = this.viewW < 380;
    const cx = Math.round(this.viewW / 2);
    const titleMaxW = isPortrait ? this.viewW - 56 : this.viewW - 80;
    const titleCenterX = isPortrait ? Math.round((this.viewW - 22) / 2) : cx;

    // Minimalist header: single short title + subtle golden hairline
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = isPortrait ? 'bold 10px "Silkscreen", monospace' : 'bold 12px "Silkscreen", monospace';
    ctx.fillText(t('slots_title'), titleCenterX, 22, titleMaxW);

    const ruleW = Math.min(isPortrait ? 120 : 180, this.viewW - 60);
    ctx.fillStyle = 'rgba(239, 196, 98, 0.22)';
    ctx.fillRect(Math.round(titleCenterX - ruleW / 2), 28, ruleW, 1);

    const slots = listCampaignSlots();
    // Identify the most recently played campaign slot so it stands out with a bright yellow border!
    let latestSlotIdx = -1;
    let latestSavedAt = -1;
    for (let s = 0; s < slots.length; s++) {
      const sl = slots[s];
      if (sl && (sl.savedAt ?? 0) > latestSavedAt) {
        latestSavedAt = sl.savedAt ?? 0;
        latestSlotIdx = s;
      }
    }

    const cols = isPortrait ? 2 : 4;
    const rows = isPortrait ? 4 : 2;
    const padX = isPortrait ? 10 : 18;
    const gapX = isPortrait ? 8 : 10;
    const gapY = isPortrait ? 8 : 10;
    const backH = 18;
    const backY = this.viewH - backH - 10; // Always sits comfortably inside viewport, never clipped!
    const topBound = 36;
    const availH = Math.max(100, backY - topBound - 10);

    const cardW = Math.floor((this.viewW - padX * 2 - gapX * (cols - 1)) / cols);
    const cardH = Math.min(
      isPortrait ? 84 : 80,
      Math.floor((availH - gapY * (rows - 1)) / rows)
    );
    const gridH = rows * cardH + (rows - 1) * gapY;
    const topY = Math.round(topBound + (availH - gridH) / 2);

    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padX + col * (cardW + gapX);
      const y = topY + row * (cardH + gapY);
      const info = slots[i];
      const slotNum = String(i + 1).padStart(2, '0');
      const isLastPlayed = Boolean(info) && i === latestSlotIdx;

      if (info) {
        const islandDef = getIslandDef(info.island);

        // Clean card surface with soft border (entire card clickable — no repeated Play buttons!)
        ctx.fillStyle = isLastPlayed ? 'rgba(26, 28, 36, 0.95)' : 'rgba(13, 23, 38, 0.90)';
        ctx.fillRect(x, y, cardW, cardH);

        // Subtle biome accent hairline along top edge
        ctx.fillStyle = isLastPlayed ? '#ffe14d' : islandDef.skyTint;
        ctx.globalAlpha = isLastPlayed ? 0.92 : 0.65;
        ctx.fillRect(x + 1, y + 1, cardW - 2, 2);
        ctx.globalAlpha = 1;

        if (isLastPlayed) {
          // Bright yellow outline clearly differentiating the last played campaign!
          ctx.strokeStyle = '#ffe14d';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1, y + 1, cardW - 2, cardH - 2);
          ctx.lineWidth = 1;
        } else {
          ctx.strokeStyle = 'rgba(239, 196, 98, 0.34)';
          ctx.strokeRect(x + 0.5, y + 0.5, cardW - 1, cardH - 1);
        }

        // Click anywhere on card to resume campaign
        this.addHit(`slot_load_${i}`, x, y, cardW, cardH);

        // Quiet slot number top-left (+ subtle yellow ÚLTIMA tag on last played campaign)
        ctx.textAlign = 'left';
        ctx.fillStyle = isLastPlayed ? '#ffe14d' : 'rgba(154, 182, 208, 0.55)';
        ctx.font = 'bold 5.5px "Silkscreen", monospace';
        ctx.fillText(isLastPlayed ? `${slotNum} · ÚLTIMA` : slotNum, x + 6, y + 11);

        // Prominent Heraldic Crest on the left (main visual identifier)
        const crestRadius = isPortrait ? 9.5 : 10.5;
        const crestX = x + 18;
        const crestY = y + Math.round(cardH * 0.58);
        const crestGlow = ctx.createRadialGradient(crestX, crestY, 2, crestX, crestY, crestRadius + 7);
        crestGlow.addColorStop(0, 'rgba(239, 196, 98, 0.14)');
        crestGlow.addColorStop(1, 'rgba(239, 196, 98, 0)');
        ctx.fillStyle = crestGlow;
        ctx.fillRect(crestX - crestRadius - 7, crestY - crestRadius - 7, (crestRadius + 7) * 2, (crestRadius + 7) * 2);
        drawShieldEmblem(ctx, info.crest, crestX, crestY, crestRadius);

        // Right column: clean typography — strictly Identity (Island + Season), Day, and max 3 key numbers
        const textX = x + 34;
        const maxTextW = Math.max(24, x + cardW - textX - 6);

        // Line 1: ILHA II + Season icon
        const islRoman = this.toRoman(info.island);
        const islTxt = `ILHA ${islRoman}`;
        ctx.fillStyle = '#f2f7fc';
        ctx.font = 'bold 7px "Silkscreen", monospace';
        ctx.fillText(islTxt, textX, y + Math.round(cardH * 0.42), maxTextW - 12);
        const islW = Math.min(maxTextW - 12, Math.ceil(ctx.measureText(islTxt).width));
        const slotSeason = getSeasonForDay(info.day);
        this.drawSeasonPixelIcon(ctx, slotSeason, textX + islW + 4, y + Math.round(cardH * 0.42) - 7);

        // Line 2: DIA 31
        ctx.fillStyle = '#92b6d6';
        ctx.font = 'bold 6px "Silkscreen", monospace';
        ctx.fillText(`${t('day_short')} ${info.day}`, textX, y + Math.round(cardH * 0.59), maxTextW);

        // Line 3: Minimalist stat strip (Total Gold + Diamonds + Villagers — max 3 clean items, no inventory soup!)
        const statY = y + Math.round(cardH * 0.80);
        let curX = textX;
        const maxStatX = x + cardW - 5;
        ctx.font = 'bold 5.8px "Silkscreen", monospace';

        const totalGold = (info.gold ?? 0) + (info.bankGold ?? 0);
        const goldTxt = `${totalGold}`;
        this.drawMinimalCoinIcon(ctx, curX, statY - 6);
        ctx.fillStyle = '#ffe58a';
        ctx.fillText(goldTxt, curX + 8, statY, Math.max(12, maxStatX - curX - 8));
        curX += 8 + Math.ceil(ctx.measureText(goldTxt).width) + 6;

        if (info.diamonds > 0 && curX + 16 < maxStatX) {
          const diamTxt = `${info.diamonds}`;
          this.drawMinimalDiamondIcon(ctx, curX, statY - 6);
          ctx.fillStyle = '#8cf5ff';
          ctx.fillText(diamTxt, curX + 8, statY, Math.max(10, maxStatX - curX - 8));
          curX += 8 + Math.ceil(ctx.measureText(diamTxt).width) + 6;
        }

        if (info.villagers > 0 && curX + 16 < maxStatX) {
          const vilTxt = `${info.villagers}`;
          this.drawSlotBadgeIcon(ctx, 'villager', curX, statY - 6);
          ctx.fillStyle = '#b4cde2';
          ctx.fillText(vilTxt, curX + 8, statY, Math.max(10, maxStatX - curX - 8));
        }

        // Discreet delete control top-right (2-step confirm: quiet geometric X -> bright OK?)
        const confirming = this.pendingDeleteSlot === i;
        if (confirming) {
          const delW = 24;
          const delH = 11;
          const delX = x + cardW - delW - 4;
          const delY = y + 5;
          ctx.fillStyle = '#8a1f2d';
          ctx.fillRect(delX, delY, delW, delH);
          ctx.strokeStyle = '#ff6b78';
          ctx.strokeRect(delX + 0.5, delY + 0.5, delW - 1, delH - 1);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#fff0f2';
          ctx.font = 'bold 6px "Silkscreen", monospace';
          ctx.fillText('OK?', delX + delW / 2, delY + 8, delW - 2);
          ctx.textAlign = 'left';
          this.addHit(`slot_del_${i}`, delX - 3, delY - 3, delW + 6, delH + 6);
        } else {
          const delSize = 10;
          const delX = x + cardW - delSize - 4;
          const delY = y + 5;
          ctx.save();
          ctx.strokeStyle = 'rgba(210, 148, 158, 0.45)';
          ctx.lineWidth = 1.3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(delX + 2.5, delY + 2.5);
          ctx.lineTo(delX + delSize - 2.5, delY + delSize - 2.5);
          ctx.moveTo(delX + delSize - 2.5, delY + 2.5);
          ctx.lineTo(delX + 2.5, delY + delSize - 2.5);
          ctx.stroke();
          ctx.restore();
          this.addHit(`slot_del_${i}`, delX - 4, delY - 4, delSize + 8, delSize + 8);
        }
      } else {
        // Serene empty slot card
        ctx.fillStyle = 'rgba(9, 15, 24, 0.54)';
        ctx.fillRect(x, y, cardW, cardH);
        ctx.strokeStyle = 'rgba(128, 158, 188, 0.18)';
        ctx.strokeRect(x + 0.5, y + 0.5, cardW - 1, cardH - 1);

        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(110, 134, 158, 0.42)';
        ctx.font = 'bold 5.5px "Silkscreen", monospace';
        ctx.fillText(slotNum, x + 6, y + 11);

        // Centered subtle '+' plus icon & label
        const plusX = Math.round(x + cardW / 2);
        const plusY = Math.round(y + cardH * 0.44);
        ctx.fillStyle = 'rgba(148, 186, 218, 0.52)';
        ctx.fillRect(plusX - 4, plusY - 1, 9, 2);
        ctx.fillRect(plusX - 1, plusY - 4, 2, 9);

        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(148, 186, 218, 0.65)';
        ctx.font = 'bold 5.8px "Silkscreen", monospace';
        ctx.fillText(t('slot_new'), plusX, y + Math.round(cardH * 0.72), cardW - 12);
        ctx.textAlign = 'left';

        this.addHit(`slot_new_${i}`, x, y, cardW, cardH);
      }
    }

    // Back button comfortably anchored inside the bottom margin (never clipped!)
    const backW = Math.min(106, this.viewW - 28);
    const backX = Math.round(cx - backW / 2);
    ctx.fillStyle = 'rgba(18, 28, 44, 0.92)';
    ctx.fillRect(backX, backY, backW, backH);
    ctx.strokeStyle = 'rgba(239, 196, 98, 0.45)';
    ctx.strokeRect(backX + 0.5, backY + 0.5, backW - 1, backH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 7px "Silkscreen", monospace';
    ctx.fillText(t('slot_back'), cx, backY + 12, backW - 10);
    this.addHit('slot_back', backX - 4, backY - 4, backW + 8, backH + 8);
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // CHARACTER SELECT SCREEN (Minimalist Pure Black, Breathing + Grazing, No Timer)
  // =========================================================================
  private drawCharSelectMonarchGrazing(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    screenX: number,
    groundY: number,
    scale: number
  ): void {
    const app = w.appearance;
    const outfit = OUTFIT_PRESETS[app.outfitIndex] ?? OUTFIT_PRESETS[0];
    const hair = HAIR_PRESETS[app.hairIndex] ?? HAIR_PRESETS[0];
    const horse = HORSE_PRESETS[app.horseIndex] ?? HORSE_PRESETS[0];
    const primary = w.crest.primaryColor;
    const secondary = w.crest.secondaryColor;
    const isQueen = app.gender === 'queen';

    // Smooth grazing state machine (7.6s serene loop)
    // 0.0-2.1s: calm idle | 2.1-3.1s: lower head | 3.1-5.2s: graze & nibble | 5.2-6.2s: raise head | 6.2-7.6s: calm idle
    const cycle = w.elapsed % 7.6;
    let grazeT = 0;
    let nibbling = false;
    if (cycle >= 2.1 && cycle < 3.1) {
      const p = (cycle - 2.1) / 1.0;
      grazeT = p * p * (3 - 2 * p);
    } else if (cycle >= 3.1 && cycle < 5.2) {
      grazeT = 1;
      nibbling = true;
    } else if (cycle >= 5.2 && cycle < 6.2) {
      const p = (cycle - 5.2) / 1.0;
      grazeT = 1 - p * p * (3 - 2 * p);
    }

    const nibbleBob = nibbling ? Math.sin((cycle - 3.1) * 10.5) * 0.75 : 0;
    const tailSway = Math.sin(w.elapsed * 2.4) * 0.8;
    // Minimalist slow monarch breathing (subtle chest/head lift)
    const breathWave = (Math.sin(w.elapsed * 2.15) + 1) * 0.5;
    const breathLift = breathWave * 0.85;
    const horseBreath = (Math.sin(w.elapsed * 1.9 + 0.7) + 1) * 0.5 * 0.35;

    ctx.save();
    ctx.translate(screenX, groundY);
    ctx.scale(scale, scale);

    // Minimalist dark ground line & shadow
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(-30, 0, 60, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fillRect(-22, 1, 44, 1);

    // Minimalist pixel grass tuft right in front of the horse
    const grassX = 14;
    const grassShake = nibbling ? Math.round(Math.sin(w.elapsed * 14) * 0.8) : 0;
    ctx.fillStyle = '#2d5a34';
    ctx.fillRect(grassX - 2, -2, 6, 2);
    ctx.fillStyle = '#47874b';
    ctx.fillRect(grassX - 2 + grassShake, -4, 1, 3);
    ctx.fillRect(grassX, -5, 1, 4);
    ctx.fillRect(grassX + 2 - grassShake, -4, 1, 3);
    ctx.fillStyle = '#6fb86a';
    ctx.fillRect(grassX + 1 + grassShake, -4, 1, 2);
    ctx.fillRect(grassX + 4, -3, 1, 3);
    if (nibbling && Math.sin(w.elapsed * 16) > 0.35) {
      ctx.fillStyle = '#8ad67a';
      ctx.fillRect(grassX + 1, -6, 1, 1);
    }

    // Horse Legs (planted steadily on the ground)
    ctx.fillStyle = horse.legs;
    ctx.fillRect(-7, -7, 2, 7);
    ctx.fillRect(-4, -7, 2, 7);
    ctx.fillRect(3, -7, 2, 7);
    ctx.fillRect(6, -7, 2, 7);

    // Horse Body + gentle breath
    ctx.fillStyle = horse.coat;
    ctx.fillRect(-9, -14 - horseBreath, 18, 7);

    // Horse Tail (gentle idle sway)
    ctx.fillStyle = horse.mane;
    ctx.fillRect(-11, -13 - horseBreath, 3, 5);
    ctx.fillRect(-12 + Math.round(tailSway * 0.5), -10 - horseBreath, 2, 3);

    // Horse Neck & Head (smoothly pivots downward from shoulder to graze grass!)
    ctx.save();
    ctx.translate(7.5, -12.5 - horseBreath);
    const neckAngle = grazeT * 1.42 + nibbleBob * 0.05;
    ctx.rotate(neckAngle);
    // Neck
    ctx.fillStyle = horse.coat;
    ctx.fillRect(-2, -7, 5, 8);
    // Mane along back of neck
    ctx.fillStyle = horse.mane;
    ctx.fillRect(-3, -7, 2, 6);
    // Head / Muzzle
    ctx.fillStyle = horse.coat;
    ctx.fillRect(1, -8, 6, 4);
    // Ear
    ctx.fillStyle = horse.coat;
    ctx.fillRect(0, -10, 2, 2);
    // Eye
    ctx.fillStyle = '#14110f';
    ctx.fillRect(3, -7, 1, 1);
    ctx.restore();

    // Saddle cloth (kingdom colors)
    ctx.fillStyle = primary;
    ctx.fillRect(-4, -14 - horseBreath, 8, 5);
    ctx.fillStyle = secondary;
    ctx.fillRect(-4, -10 - horseBreath, 8, 1);

    // Monarch Rider (minimalist calm breathing lift)
    const ry = -horseBreath - breathLift;
    const capeSway = Math.sin(w.elapsed * 1.6) * 0.6;

    // Flowing Royal Cape
    ctx.fillStyle = primary;
    ctx.fillRect(-7 - capeSway * 0.5, -21 + ry, 5, isQueen ? 8 : 7);

    // Tunic / Royal Gown
    ctx.fillStyle = outfit.tunic;
    ctx.fillRect(-3, -21 + ry, 6, 8);
    if (isQueen) {
      ctx.fillStyle = primary;
      ctx.fillRect(-3, -15 + ry, 6, 3);
      ctx.fillStyle = secondary;
      ctx.fillRect(-3, -16 + ry, 6, 1);
      ctx.fillRect(-2, -13 + ry, 4, 1);
    } else {
      ctx.fillStyle = secondary;
      ctx.fillRect(-3, -15 + ry, 6, 1);
    }

    // Head & Hair
    ctx.fillStyle = outfit.skin;
    ctx.fillRect(-2, -25 + ry, 4, 4);
    ctx.fillStyle = hair.color;
    if (isQueen) {
      ctx.fillRect(-3, -25 + ry, 1, 5);
      ctx.fillRect(2, -25 + ry, 1, 4);
      ctx.fillRect(-5, -24 + ry, 3, 5);
      ctx.fillRect(-4, -19 + ry, 2, 3);
    } else {
      ctx.fillRect(-3, -25 + ry, 1, 4);
      ctx.fillRect(0, -22 + ry, 3, 3);
      if (outfit.hasBeard) {
        ctx.fillRect(1, -20 + ry, 2, 1);
      }
    }
    if (outfit.hasHood) {
      ctx.fillStyle = outfit.tunic;
      ctx.fillRect(-3, -26 + ry, 6, 2);
    }

    // Crown
    this.drawCrownSprite(ctx, w, 0, -27 + ry);

    ctx.restore();
  }

  private drawMinimalGenderGlyph(
    ctx: CanvasRenderingContext2D,
    kind: 'male' | 'female',
    cx: number,
    cy: number,
    active: boolean,
    label: string,
    hitId: string
  ): void {
    const r = 17;
    // Soft halo for active gender
    if (active) {
      ctx.fillStyle = 'rgba(239, 196, 98, 0.12)';
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = active ? 'rgba(28, 22, 14, 0.92)' : 'rgba(14, 16, 22, 0.65)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = active ? '#efc462' : 'rgba(130, 144, 166, 0.34)';
    ctx.lineWidth = active ? 1.5 : 1;
    ctx.stroke();
    ctx.lineWidth = 1;

    // Crisp minimalist vector/pixel symbol (♂ / ♀)
    const col = active ? '#fff0b3' : '#738196';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.8;

    if (kind === 'male') {
      // Mars symbol ♂
      ctx.beginPath();
      ctx.arc(cx - 2, cy + 2, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 1.5, cy - 1.5);
      ctx.lineTo(cx + 6.5, cy - 6.5);
      ctx.moveTo(cx + 2.5, cy - 6.5);
      ctx.lineTo(cx + 6.5, cy - 6.5);
      ctx.lineTo(cx + 6.5, cy - 2.5);
      ctx.stroke();
    } else {
      // Venus symbol ♀
      ctx.beginPath();
      ctx.arc(cx, cy - 2.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + 2.3);
      ctx.lineTo(cx, cy + 8.2);
      ctx.moveTo(cx - 3.4, cy + 5.6);
      ctx.lineTo(cx + 3.4, cy + 5.6);
      ctx.stroke();
    }
    ctx.lineWidth = 1;

    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#efc462' : '#586475';
    ctx.font = '5.8px "Silkscreen", monospace';
    ctx.fillText(label, cx, cy + r + 10);
    ctx.textAlign = 'left';

    this.addHit(hitId, cx - r - 6, cy - r - 6, (r + 6) * 2, (r + 6) * 2 + 12);
  }

  private drawPixelEyedropperIcon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    swatchHex: string
  ): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    // Bulb (top-right)
    ctx.fillStyle = '#efc462';
    ctx.fillRect(rx + 6, ry, 3, 2);
    ctx.fillRect(rx + 7, ry + 1, 3, 2);
    // Collar
    ctx.fillStyle = '#c8d4e3';
    ctx.fillRect(rx + 5, ry + 2, 3, 1);
    ctx.fillRect(rx + 6, ry + 3, 2, 1);
    // Glass barrel (diagonal)
    ctx.fillStyle = '#dce6f2';
    ctx.fillRect(rx + 4, ry + 3, 2, 2);
    ctx.fillRect(rx + 3, ry + 4, 2, 2);
    ctx.fillRect(rx + 2, ry + 5, 2, 2);
    // Liquid inside tip matching active color
    ctx.fillStyle = swatchHex;
    ctx.fillRect(rx + 2, ry + 6, 2, 1);
    ctx.fillRect(rx + 1, ry + 7, 2, 2);
    // Tip droplet
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx, ry + 9, 1, 1);
  }

  private drawCharSelectScreen(ctx: CanvasRenderingContext2D, w: WorldState): void {
    // Pure black minimalist canvas — zero countdown timer!
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const cx = Math.round(this.viewW / 2);
    const isPortrait = this.viewW < 380;
    const isEn = getLanguage() === 'en';
    const padX = isPortrait ? 14 : 24;

    // Subtle top-left Back link
    const backW = 58;
    const backH = 18;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#758294';
    ctx.font = '6.5px "Silkscreen", monospace';
    ctx.fillText(isEn ? '← BACK' : '← VOLTAR', 10, 17);
    this.addHit('char_back', 4, 4, backW, backH + 4);

    // Top centered question: QUAL SEU NOME?
    const questionY = isPortrait
      ? Math.max(46, Math.round(this.viewH * 0.13))
      : Math.max(36, Math.round(this.viewH * 0.14));
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff2c9';
    ctx.font = isPortrait ? 'bold 11.5px "Silkscreen", monospace' : 'bold 13.5px "Silkscreen", monospace';
    ctx.fillText(isEn ? 'WHAT IS YOUR NAME?' : 'QUAL SEU NOME?', cx, questionY, this.viewW - 24);

    // Subtle thin gold divider dot under question
    ctx.fillStyle = 'rgba(239, 196, 98, 0.35)';
    ctx.fillRect(cx - 18, questionY + 7, 36, 1);

    // Centered Monarch + Horse stage with subtle spotlight
    const previewY = isPortrait
      ? Math.round(this.viewH * 0.48)
      : Math.round(this.viewH * 0.51);
    const previewScale = isPortrait
      ? Math.max(2.3, Math.min(3.1, this.viewW / 108))
      : Math.max(2.6, Math.min(3.2, this.viewH / 92));

    const spot = ctx.createRadialGradient(cx, previewY - 26, 6, cx, previewY - 22, 82);
    spot.addColorStop(0, 'rgba(239, 196, 98, 0.11)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(cx - 88, previewY - 104, 176, 120);

    this.drawCharSelectMonarchGrazing(ctx, w, cx, previewY, previewScale);

    // Flanking minimalist Gender Icons (♂ left = King, ♀ right = Queen)
    const genderOffset = isPortrait
      ? Math.max(66, Math.min(106, Math.round(this.viewW * 0.32)))
      : Math.max(88, Math.min(138, Math.round(this.viewW * 0.24)));
    const genderY = previewY - Math.round(previewScale * 13);
    this.drawMinimalGenderGlyph(
      ctx,
      'male',
      cx - genderOffset,
      genderY,
      w.appearance.gender === 'king',
      t('gender_king'),
      'char_gender_king'
    );
    this.drawMinimalGenderGlyph(
      ctx,
      'female',
      cx + genderOffset,
      genderY,
      w.appearance.gender === 'queen',
      t('gender_queen'),
      'char_gender_queen'
    );

    // Below the Monarch: Minimalist clickable Name Placeholder (triggers fullscreen top-pinned input!)
    const nameW = Math.min(isPortrait ? this.viewW - padX * 2 : 244, 260);
    const nameH = isPortrait ? 30 : 28;
    const nameX = Math.round(cx - nameW / 2);
    const nameY = Math.min(this.viewH - 96, previewY + (isPortrait ? 20 : 18));

    const rawName = w.appearance.name.trim();
    ctx.fillStyle = '#0a0c12';
    ctx.fillRect(nameX, nameY, nameW, nameH);
    ctx.strokeStyle = rawName ? '#efc462' : 'rgba(239, 196, 98, 0.52)';
    ctx.lineWidth = 1;
    ctx.strokeRect(nameX + 0.5, nameY + 0.5, nameW - 1, nameH - 1);
    // Subtle bottom gold accent line
    ctx.fillStyle = rawName ? '#efc462' : 'rgba(239, 196, 98, 0.35)';
    ctx.fillRect(nameX + 1, nameY + nameH - 2, nameW - 2, 1);

    const blinkOn = Math.floor(w.elapsed * 2.2) % 2 === 0;
    ctx.textAlign = 'center';
    if (rawName) {
      ctx.fillStyle = '#fff4cf';
      ctx.font = isPortrait ? 'bold 9.5px "Silkscreen", monospace' : 'bold 9px "Silkscreen", monospace';
      ctx.fillText(rawName.toUpperCase(), cx, nameY + Math.round(nameH * 0.64), nameW - 24);
    } else {
      ctx.fillStyle = '#6f7c8f';
      ctx.font = isPortrait ? '7.5px "Silkscreen", monospace' : '7.5px "Silkscreen", monospace';
      const phText = isEn ? 'Tap to enter name...' : 'Toque para digitar...';
      ctx.fillText(blinkOn ? `${phText} |` : phText, cx, nameY + Math.round(nameH * 0.64), nameW - 24);
    }
    this.addHit('char_open_name_input', nameX - 2, nameY - 2, nameW + 4, nameH + 4);

    // Subtle minimalist 1-line appearance pills (Outfit · Hair · Horse · Crown · Random)
    const styleY = nameY + nameH + 10;
    const styleItems: Array<{ id: string; label: string }> = [
      { id: 'char_next_outfit', label: isEn ? 'OUTFIT' : 'ROUPA' },
      { id: 'char_next_hair', label: isEn ? 'HAIR' : 'CABELO' },
      { id: 'char_next_horse', label: isEn ? 'HORSE' : 'CAVALO' },
      { id: 'char_next_crown', label: isEn ? 'CROWN' : 'COROA' },
      { id: 'char_random', label: '✦' },
    ];
    const pillGap = 4;
    const totalPillW = Math.min(this.viewW - padX * 2, 276);
    const randPillW = 24;
    const eachPillW = Math.floor((totalPillW - randPillW - pillGap * (styleItems.length - 1)) / 4);
    const pillH = 18;
    let pxCur = Math.round(cx - (eachPillW * 4 + randPillW + pillGap * 4) / 2);

    styleItems.forEach((item, idx) => {
      const wPill = idx === styleItems.length - 1 ? randPillW : eachPillW;
      ctx.fillStyle = 'rgba(20, 24, 34, 0.72)';
      ctx.fillRect(pxCur, styleY, wPill, pillH);
      ctx.strokeStyle = 'rgba(130, 145, 168, 0.25)';
      ctx.strokeRect(pxCur + 0.5, styleY + 0.5, wPill - 1, pillH - 1);
      ctx.textAlign = 'center';
      ctx.fillStyle = idx === styleItems.length - 1 ? '#efc462' : '#9aa8bc';
      ctx.font = '5.8px "Silkscreen", monospace';
      ctx.fillText(item.label, pxCur + wPill / 2, styleY + 12, wPill - 4);
      this.addHit(item.id, pxCur - 1, styleY - 2, wPill + 2, pillH + 4);
      pxCur += wPill + pillGap;
    });

    // Bottom minimalist Primary CTA: CONTINUAR →
    const confW = Math.min(nameW, 210);
    const confH = isPortrait ? 30 : 26;
    const confX = Math.round(cx - confW / 2);
    const confY = Math.min(this.viewH - confH - 12, styleY + pillH + (isPortrait ? 16 : 12));

    ctx.fillStyle = '#241a0d';
    ctx.fillRect(confX, confY, confW, confH);
    ctx.fillStyle = 'rgba(255, 224, 130, 0.2)';
    ctx.fillRect(confX + 1, confY + 1, confW - 2, 1);
    ctx.strokeStyle = '#efc462';
    ctx.strokeRect(confX + 0.5, confY + 0.5, confW - 1, confH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff0b3';
    ctx.font = isPortrait ? 'bold 8.5px "Silkscreen", monospace' : 'bold 8px "Silkscreen", monospace';
    ctx.fillText(isEn ? 'CONTINUE →' : 'CONTINUAR →', cx, confY + Math.round(confH * 0.64), confW - 14);
    this.addHit('char_confirm', confX - 2, confY - 2, confW + 4, confH + 4);

    ctx.textAlign = 'left';
  }

  // =========================================================================
  // CREST SELECT SCREEN (Minimalist Pure Black, HD Pixel Emblems, Hex Eyedropper, No Timer)
  // =========================================================================
  private drawCrestSelectScreen(ctx: CanvasRenderingContext2D, w: WorldState): void {
    // Pure black minimalist canvas — zero countdown timer!
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const cx = Math.round(this.viewW / 2);
    const isPortrait = this.viewW < 395;
    const isEn = getLanguage() === 'en';
    const padX = isPortrait ? 12 : 20;

    // Subtle top-left Back link -> returns to Character Select
    ctx.textAlign = 'left';
    ctx.fillStyle = '#758294';
    ctx.font = '6.5px "Silkscreen", monospace';
    ctx.fillText(isEn ? '← BACK' : '← VOLTAR', 10, 17);
    this.addHit('crest_back', 4, 4, 62, 22);

    // Centered Minimalist Title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff2c9';
    ctx.font = isPortrait ? 'bold 10px "Silkscreen", monospace' : 'bold 11.5px "Silkscreen", monospace';
    ctx.fillText(isEn ? 'KINGDOM CREST' : 'BRASÃO DO REINO', cx, isPortrait ? 31 : 22, this.viewW - 120);
    ctx.textAlign = 'left';

    const topContentY = isPortrait ? 39 : 30;
    const availPortraitH = Math.max(240, this.viewH - topContentY - 8);
    const shieldZoneH = isPortrait
      ? Math.max(70, Math.min(104, Math.round(availPortraitH * 0.24)))
      : 0;

    const shieldY = isPortrait
      ? Math.round(topContentY + shieldZoneH / 2)
      : Math.round(this.viewH * 0.44);
    const shieldR = isPortrait
      ? Math.max(28, Math.min(40, Math.floor((shieldZoneH - 8) / 2)))
      : Math.max(38, Math.min(48, Math.round(this.viewH * 0.165)));

    const halo = ctx.createRadialGradient(cx, shieldY, 8, cx, shieldY, shieldR + 24);
    halo.addColorStop(0, 'rgba(239, 196, 98, 0.11)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(cx - shieldR - 24, shieldY - shieldR - 24, (shieldR + 24) * 2, (shieldR + 24) * 2);

    // CENTERED HD PIXEL-ART SHIELD
    drawShieldEmblem(ctx, w.crest, cx, shieldY, shieldR);

    const shapeName = SHIELD_SHAPES.find((s) => s.id === w.crest.shape)?.name ?? '';
    const patIdx = Math.max(0, SHIELD_PATTERNS.findIndex((p) => p.id === w.crest.pattern));
    const patternName = `${patIdx + 1}/${SHIELD_PATTERNS.length} · ${SHIELD_PATTERNS[patIdx]?.name ?? ''}`;

    const drawSelectorBox = (
      x: number,
      y: number,
      width: number,
      height: number,
      title: string,
      value: string,
      prevId: string,
      nextId: string,
      focused: boolean
    ) => {
      ctx.fillStyle = focused ? '#111620' : '#080b10';
      ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = focused ? '#efc462' : 'rgba(130, 146, 170, 0.28)';
      ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);

      const arrowW = isPortrait ? Math.max(28, Math.min(36, Math.round(width * 0.15))) : 20;
      const arrowH = height - 4;
      const rightBtnX = x + width - arrowW - 2;

      ctx.fillStyle = 'rgba(28, 36, 48, 0.68)';
      ctx.fillRect(x + 2, y + 2, arrowW, arrowH);
      ctx.fillRect(rightBtnX, y + 2, arrowW, arrowH);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe078';
      ctx.font = isPortrait ? 'bold 9.5px "Silkscreen", monospace' : 'bold 8px "Silkscreen", monospace';
      ctx.fillText('◀', x + 2 + arrowW / 2, y + Math.round(height * 0.64));
      ctx.fillText('▶', rightBtnX + arrowW / 2, y + Math.round(height * 0.64));

      const innerMaxW = Math.max(40, width - arrowW * 2 - 12);
      const midX = Math.round(x + width / 2);
      ctx.fillStyle = '#7b8ca3';
      ctx.font = '5.5px "Silkscreen", monospace';
      ctx.fillText(title, midX, y + Math.round(height * 0.36), innerMaxW);
      ctx.fillStyle = '#f2f7fc';
      ctx.font = isPortrait ? 'bold 7.2px "Silkscreen", monospace' : 'bold 6.8px "Silkscreen", monospace';
      ctx.fillText(value, midX, y + Math.round(height * 0.78), innerMaxW);
      ctx.textAlign = 'left';

      this.addHit(prevId, x - 2, y - 1, arrowW + 8, height + 2);
      this.addHit(nextId, rightBtnX - 4, y - 1, arrowW + 8, height + 2);
    };

    const drawColorPalette = (
      x: number,
      y: number,
      width: number,
      height: number,
      title: string,
      colors: Array<{ name: string; hex: string }>,
      activeHex: string,
      prefix: string,
      hexHitId: string,
      focused: boolean
    ) => {
      ctx.fillStyle = focused ? '#111620' : '#080b10';
      ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = focused ? '#efc462' : 'rgba(130, 146, 170, 0.28)';
      ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);

      // Header row: palette label on left + clickable Eyedropper (Conta-Gotas) hex pill on right
      const headerH = 15;
      const eyeW = isPortrait ? 66 : 58;
      const eyeH = 13;
      const eyeX = x + width - eyeW - 4;
      const eyeY = y + 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#7b8ca3';
      ctx.font = '5.5px "Silkscreen", monospace';
      ctx.fillText(title, x + 6, y + 11, Math.max(30, width - eyeW - 14));

      // Eyedropper button (Conta-Gotas -> opens Hex input overlay!)
      ctx.fillStyle = '#151b26';
      ctx.fillRect(eyeX, eyeY, eyeW, eyeH);
      ctx.strokeStyle = 'rgba(239, 196, 98, 0.65)';
      ctx.strokeRect(eyeX + 0.5, eyeY + 0.5, eyeW - 1, eyeH - 1);
      this.drawPixelEyedropperIcon(ctx, eyeX + 3, eyeY + 2, activeHex);
      ctx.fillStyle = '#ffe58a';
      ctx.font = '5.5px "Silkscreen", monospace';
      ctx.fillText(activeHex.toUpperCase(), eyeX + 16, eyeY + 9, eyeW - 18);
      this.addHit(hexHitId, eyeX - 3, eyeY - 2, eyeW + 6, eyeH + 4);

      // 14 swatches neatly arranged in 2 rows of 7
      const padInner = 5;
      const availW = width - padInner * 2;
      const topSwY = y + headerH + 3;
      const availH = Math.max(18, height - headerH - 7);
      const cols = 7;
      const rowsCount = Math.ceil(colors.length / cols);
      const gapX = 3;
      const gapY = 3;
      const sw = Math.max(10, Math.floor((availW - gapX * (cols - 1)) / cols));
      const sh = Math.max(10, Math.floor((availH - gapY * (rowsCount - 1)) / rowsCount));
      const totalGridW = cols * sw + (cols - 1) * gapX;
      const startSwX = Math.round(x + (width - totalGridW) / 2);

      const normalizedActive = activeHex.toUpperCase();
      colors.forEach((c, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const sx = startSwX + col * (sw + gapX);
        const sy = topSwY + row * (sh + gapY);
        const isSel = c.hex.toUpperCase() === normalizedActive;
        ctx.fillStyle = c.hex;
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = isSel ? 1.8 : 1;
        ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
        if (isSel) {
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(sx + sw - 4, sy + 2, 2, 2);
        }
        this.addHit(`${prefix}_${i}`, sx - 1, sy - 1, sw + 2, sh + 2);
      });
      ctx.lineWidth = 1;
    };

    let confirmY: number;
    let cbH: number;
    let cbW: number;

    if (isPortrait) {
      const boxW = this.viewW - padX * 2;
      const controlsY = topContentY + shieldZoneH + 4;
      const controlsH = Math.max(195, availPortraitH - shieldZoneH - 4);
      const gap = controlsH >= 290 ? 7 : 5;
      const btnGapTop = gap + 3;

      cbH = Math.max(28, Math.min(34, Math.round(controlsH * 0.115)));
      const selH = Math.max(30, Math.min(38, Math.round(controlsH * 0.13)));
      const palAvail = controlsH - selH * 2 - cbH - gap * 3 - btnGapTop;
      const palH = Math.max(50, Math.min(68, Math.floor(palAvail / 2)));
      const usedStackH = selH * 2 + palH * 2 + cbH + gap * 3 + btnGapTop;
      let curY = controlsY + Math.max(0, Math.round((controlsH - usedStackH) * 0.25));

      drawSelectorBox(padX, curY, boxW, selH, t('shield_shape'), shapeName, 'crest_prev_shape', 'crest_next_shape', this.crestSelectFocusRow === 0);
      curY += selH + gap;
      drawSelectorBox(padX, curY, boxW, selH, t('nordic_pattern'), patternName, 'crest_prev_pattern', 'crest_next_pattern', this.crestSelectFocusRow === 1);
      curY += selH + gap;
      drawColorPalette(padX, curY, boxW, palH, t('color_bg'), CREST_BG_COLORS, w.crest.primaryColor, 'crest_bg', 'crest_hex_bg', this.crestSelectFocusRow === 2);
      curY += palH + gap;
      drawColorPalette(padX, curY, boxW, palH, t('color_fg'), CREST_FG_COLORS, w.crest.secondaryColor, 'crest_fg', 'crest_hex_fg', this.crestSelectFocusRow === 3);
      curY += palH + btnGapTop;

      confirmY = Math.min(this.viewH - cbH - 8, curY);
      cbW = Math.min(boxW, 224);
    } else {
      const sideW = Math.min(176, Math.max(134, Math.round(this.viewW * 0.34)));
      const rightX = this.viewW - padX - sideW;
      const rowY = Math.max(42, Math.round(this.viewH * 0.2));
      drawSelectorBox(padX, rowY, sideW, 36, t('shield_shape'), shapeName, 'crest_prev_shape', 'crest_next_shape', this.crestSelectFocusRow === 0);
      drawSelectorBox(padX, rowY + 46, sideW, 36, t('nordic_pattern'), patternName, 'crest_prev_pattern', 'crest_next_pattern', this.crestSelectFocusRow === 1);
      drawColorPalette(rightX, rowY, sideW, 56, t('color_bg'), CREST_BG_COLORS, w.crest.primaryColor, 'crest_bg', 'crest_hex_bg', this.crestSelectFocusRow === 2);
      drawColorPalette(rightX, rowY + 64, sideW, 56, t('color_fg'), CREST_FG_COLORS, w.crest.secondaryColor, 'crest_fg', 'crest_hex_fg', this.crestSelectFocusRow === 3);

      // Subtle banner preview under centered shield
      const flagY = shieldY + shieldR + 14;
      ctx.fillStyle = '#7a6855';
      ctx.fillRect(cx - 16, flagY, 2, 18);
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(cx - 14, flagY + 1, 28, 11);
      ctx.fillStyle = w.crest.secondaryColor;
      ctx.fillRect(cx - 14, flagY + 5, 28, 3);
      ctx.fillRect(cx - 4, flagY + 1, 3, 11);

      cbH = 26;
      cbW = Math.min(206, this.viewW - padX * 2);
      confirmY = Math.min(this.viewH - cbH - 12, Math.max(flagY + 26, rowY + 130));
    }

    const cbX = Math.round(cx - cbW / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#241a0d';
    ctx.fillRect(cbX, confirmY, cbW, cbH);
    ctx.fillStyle = 'rgba(255, 224, 130, 0.2)';
    ctx.fillRect(cbX + 1, confirmY + 1, cbW - 2, 1);
    ctx.strokeStyle = '#efc462';
    ctx.strokeRect(cbX + 0.5, confirmY + 0.5, cbW - 1, cbH - 1);
    ctx.fillStyle = '#fff0b3';
    ctx.font = isPortrait ? 'bold 8.5px "Silkscreen", monospace' : 'bold 8px "Silkscreen", monospace';
    ctx.fillText(t('seal_crest'), cx, confirmY + Math.round(cbH * 0.64), cbW - 14);
    this.addHit('crest_confirm', cbX - 2, confirmY - 2, cbW + 4, cbH + 4);
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // SALÃO DE VALHALLA LOBBY (Disputa de Reinos — up to 10 players!)
  // =========================================================================
  private drawValhallaLobbyScreen(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const cx = Math.round(this.viewW / 2);
    const isPortrait = this.viewW < 380;
    const isHost = !coopState.active || coopState.role === 'host';
    const roomCode = coopState.roomCode || w.kingdomClash?.roomCode || 'LOCAL';
    const floorY = isPortrait ? Math.round(this.viewH * 0.72) : Math.round(this.viewH * 0.78);

    // 1. Grand Asgardian Sky & Vaulted Golden Hall backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, floorY);
    sky.addColorStop(0, '#070a18');
    sky.addColorStop(0.55, '#13162a');
    sky.addColorStop(1, '#261d19');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Radiant celestial light shafts descending behind Odin
    const beamAlpha = 0.08 + Math.sin(w.elapsed * 1.4) * 0.025;
    ctx.fillStyle = `rgba(255, 224, 138, ${beamAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx - 26, 0);
    ctx.lineTo(cx + 26, 0);
    ctx.lineTo(cx + 88, floorY);
    ctx.lineTo(cx - 88, floorY);
    ctx.closePath();
    ctx.fill();

    // Towering golden Valhalla columns
    const colXs = [
      Math.round(this.viewW * 0.07),
      Math.round(this.viewW * 0.31),
      Math.round(this.viewW * 0.69),
      Math.round(this.viewW * 0.93),
    ];
    for (const px of colXs) {
      ctx.fillStyle = '#201b24';
      ctx.fillRect(px - 6, 26, 12, floorY - 26);
      ctx.fillStyle = '#3b302b';
      ctx.fillRect(px - 4, 26, 8, floorY - 26);
      ctx.fillStyle = '#d9ac52';
      ctx.fillRect(px - 8, 26, 16, 4);
      ctx.fillRect(px - 8, floorY - 5, 16, 5);
      // Warm torch brazier on column
      const flame = Math.sin(w.elapsed * 9 + px) * 1.5;
      ctx.fillStyle = '#ff9838';
      ctx.fillRect(px - 2, Math.round(floorY * 0.56 - flame), 4, 5);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(px - 1, Math.round(floorY * 0.56 + 1 - flame * 0.5), 2, 3);
    }

    // Carved marble & gold-inlaid Valhalla floor
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, this.viewH);
    floorGrad.addColorStop(0, '#2a2220');
    floorGrad.addColorStop(1, '#100d12');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorY, this.viewW, this.viewH - floorY);
    ctx.fillStyle = 'rgba(239, 196, 98, 0.32)';
    ctx.fillRect(0, floorY, this.viewW, 1);

    // Subtle colored territory carpet glow on floor (Thor Blue Left | Freya Pink Center | Loki Green Right)
    const zoneW = Math.round(this.viewW / 3);
    ctx.fillStyle = 'rgba(78, 203, 255, 0.12)';
    ctx.fillRect(0, floorY + 1, zoneW, 4);
    ctx.fillStyle = 'rgba(255, 116, 198, 0.14)';
    ctx.fillRect(zoneW, floorY + 1, zoneW, 4);
    ctx.fillStyle = 'rgba(72, 232, 120, 0.12)';
    ctx.fillRect(zoneW * 2, floorY + 1, this.viewW - zoneW * 2, 4);

    // Positions of the 4 Gods
    const odinX = cx;
    const odinDaisY = floorY - 22; // Elevated throne dais showing Odin's supremacy!
    const thorX = Math.round(this.viewW * 0.18);
    const freyaX = Math.round(cx + (isPortrait ? 0 : -46));
    const lokiX = Math.round(this.viewW * 0.82);
    const godScale = isPortrait ? 1.55 : 1.75;

    // --- 2. ODIN AT CENTER (Slightly Elevated on Golden Throne) ---
    ctx.save();
    ctx.translate(odinX, odinDaisY);
    ctx.scale(godScale, godScale);
    // Stepped golden dais
    ctx.fillStyle = '#4a3520';
    ctx.fillRect(-28, 0, 56, 14);
    ctx.fillStyle = '#c89b3c';
    ctx.fillRect(-26, 0, 52, 2);
    ctx.fillRect(-20, -4, 40, 4);
    ctx.fillStyle = '#ffe58a';
    ctx.fillRect(-20, -4, 40, 1);
    // High golden throne back
    ctx.fillStyle = '#362414';
    ctx.fillRect(-14, -40, 28, 36);
    ctx.fillStyle = '#d9ac52';
    ctx.fillRect(-15, -42, 3, 38);
    ctx.fillRect(12, -42, 3, 38);
    ctx.fillRect(-14, -44, 28, 4);
    ctx.fillStyle = '#fff0b3';
    ctx.fillRect(-11, -43, 22, 1);
    // Ravens Huginn & Muninn on throne finials
    ctx.fillStyle = '#151822';
    ctx.fillRect(-16, -47, 4, 4);
    ctx.fillRect(12, -47, 4, 4);
    ctx.fillStyle = '#ffe58a';
    ctx.fillRect(-14, -46, 1, 1);
    ctx.fillRect(14, -46, 1, 1);
    // Odin seated (royal blue/gold cloak, white beard, glowing eye, Gungnir spear)
    ctx.fillStyle = '#1d3258';
    ctx.fillRect(-9, -24, 18, 18);
    ctx.fillStyle = '#efc462';
    ctx.fillRect(-9, -24, 18, 2);
    ctx.fillRect(-3, -22, 6, 14);
    // Head & long white beard
    ctx.fillStyle = '#e8c4a0';
    ctx.fillRect(-4, -32, 8, 7);
    ctx.fillStyle = '#eef4fa';
    ctx.fillRect(-5, -27, 10, 8);
    ctx.fillRect(-3, -19, 6, 3);
    // Golden winged helm + single glowing wisdom eye
    ctx.fillStyle = '#d9ac52';
    ctx.fillRect(-5, -36, 10, 4);
    ctx.fillRect(-8, -38, 3, 3);
    ctx.fillRect(5, -38, 3, 3);
    ctx.fillStyle = '#7ef5ff';
    ctx.fillRect(1, -30, 2, 1);
    // Gungnir spear planted beside throne
    ctx.fillStyle = '#f4d17c';
    ctx.fillRect(10, -44, 2, 40);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(9, -48, 4, 5);
    ctx.restore();

    // Pulsing interactive halo on Odin for the Host to start the match!
    const odinPulse = 0.35 + Math.sin(w.elapsed * 4) * 0.2;
    if (isHost) {
      ctx.strokeStyle = `rgba(255, 229, 138, ${odinPulse.toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(odinX, odinDaisY - Math.round(22 * godScale), Math.round(28 * godScale), 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      this.addHit(
        'valhalla_start_odin',
        odinX - Math.round(34 * godScale),
        odinDaisY - Math.round(52 * godScale),
        Math.round(68 * godScale),
        Math.round(64 * godScale)
      );
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 7px "Silkscreen", monospace';
    ctx.fillText('ODIN', odinX, odinDaisY - Math.round(51 * godScale));
    ctx.fillStyle = isHost ? '#fff4cf' : '#9eb0c4';
    ctx.font = '5.5px "Silkscreen", monospace';
    ctx.fillText(
      isHost ? '⚡ TOQUE EM ODIN PARA INICIAR' : 'AGUARDANDO O HOST TOCAR EM ODIN...',
      odinX,
      odinDaisY - Math.round(51 * godScale) - 9,
      this.viewW - 24
    );

    // --- 3. THOR ON THE LEFT (Flexing Muscles + Displaying Mjölnir, Blue Aura) ---
    const thorAura = ctx.createRadialGradient(thorX, floorY - 26, 4, thorX, floorY - 26, 44);
    thorAura.addColorStop(0, 'rgba(78, 203, 255, 0.35)');
    thorAura.addColorStop(1, 'rgba(78, 203, 255, 0)');
    ctx.fillStyle = thorAura;
    ctx.fillRect(thorX - 46, floorY - 72, 92, 74);

    ctx.save();
    ctx.translate(thorX, floorY - 2);
    ctx.scale(godScale, godScale);
    const flexBob = Math.sin(w.elapsed * 3.5) * 0.6;
    // Red Nordic cape
    ctx.fillStyle = '#9e242c';
    ctx.fillRect(-10, -26, 20, 22);
    // Broad muscular torso & armor plates
    ctx.fillStyle = '#2d3b4e';
    ctx.fillRect(-7, -26, 14, 15);
    ctx.fillStyle = '#8aa8c7';
    ctx.fillRect(-6, -24, 5, 4);
    ctx.fillRect(1, -24, 5, 4);
    // Legs
    ctx.fillStyle = '#252830';
    ctx.fillRect(-6, -11, 5, 11);
    ctx.fillRect(1, -11, 5, 11);
    // Left flexed muscular arm!
    ctx.fillStyle = '#e5b893';
    ctx.fillRect(-12, -25 - flexBob, 5, 6);
    ctx.fillRect(-14, -30 - flexBob, 4, 6);
    ctx.fillStyle = '#b0c4d8';
    ctx.fillRect(-14, -31 - flexBob, 4, 2);
    // Right muscular arm holding Mjölnir proudly!
    ctx.fillStyle = '#e5b893';
    ctx.fillRect(7, -26 + flexBob * 0.5, 6, 5);
    ctx.fillRect(11, -31 + flexBob * 0.5, 4, 6);
    // Mjölnir Hammer with crackling blue lightning
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(12, -37 + flexBob * 0.5, 2, 8);
    ctx.fillStyle = '#c4d8ec';
    ctx.fillRect(8, -42 + flexBob * 0.5, 10, 6);
    ctx.fillStyle = '#4ecbff';
    ctx.fillRect(10, -40 + flexBob * 0.5, 6, 2);
    if (Math.floor(w.elapsed * 10) % 2 === 0) {
      ctx.fillRect(7, -44, 2, 2);
      ctx.fillRect(18, -39, 2, 2);
    }
    // Head + golden-red beard & blonde hair
    ctx.fillStyle = '#e5b893';
    ctx.fillRect(-4, -34, 8, 8);
    ctx.fillStyle = '#e6b84c';
    ctx.fillRect(-5, -36, 10, 4);
    ctx.fillStyle = '#c9722c';
    ctx.fillRect(-4, -29, 8, 5);
    ctx.restore();
    ctx.fillStyle = '#4ecbff';
    ctx.font = 'bold 6.8px "Silkscreen", monospace';
    ctx.fillText('THOR', thorX, floorY + 11);

    // --- 4. FREYA NEAR CENTER BESIDE ODIN (Pink Aura, Valkyrie Cloak) ---
    const freyaY = isPortrait ? floorY - 2 : floorY - 2;
    const freyaAura = ctx.createRadialGradient(freyaX, freyaY - 24, 4, freyaX, freyaY - 24, 40);
    freyaAura.addColorStop(0, 'rgba(255, 116, 198, 0.34)');
    freyaAura.addColorStop(1, 'rgba(255, 116, 198, 0)');
    ctx.fillStyle = freyaAura;
    ctx.fillRect(freyaX - 42, freyaY - 68, 84, 70);

    ctx.save();
    ctx.translate(freyaX, freyaY);
    ctx.scale(godScale * 0.94, godScale * 0.94);
    const wingLift = Math.sin(w.elapsed * 2.5) * 1.1;
    // Feathered rose-gold Valkyrie wings
    ctx.fillStyle = '#ff9cd6';
    ctx.fillRect(-13, -28 - wingLift, 6, 11);
    ctx.fillRect(7, -28 - wingLift, 6, 11);
    ctx.fillStyle = '#fff0f8';
    ctx.fillRect(-12, -27 - wingLift, 4, 6);
    ctx.fillRect(8, -27 - wingLift, 4, 6);
    // Flowing Valkyrie gown
    ctx.fillStyle = '#8c2a64';
    ctx.fillRect(-6, -24, 12, 24);
    ctx.fillStyle = '#f7c948';
    ctx.fillRect(-5, -24, 10, 3);
    ctx.fillRect(-2, -21, 4, 18);
    // Head + flowing golden hair + rose circlet
    ctx.fillStyle = '#f2cfb0';
    ctx.fillRect(-3, -32, 6, 7);
    ctx.fillStyle = '#f5d26b';
    ctx.fillRect(-5, -33, 10, 3);
    ctx.fillRect(-5, -30, 2, 10);
    ctx.fillRect(3, -30, 2, 10);
    ctx.fillStyle = '#ff74c6';
    ctx.fillRect(-3, -34, 6, 2);
    ctx.restore();
    ctx.fillStyle = '#ff74c6';
    ctx.font = 'bold 6.8px "Silkscreen", monospace';
    ctx.fillText('FREYA', freyaX, floorY + 11);

    // --- 5. LOKI ON THE RIGHT (Arrogant Posture + Horned Staff, Green Aura) ---
    const lokiAura = ctx.createRadialGradient(lokiX, floorY - 26, 4, lokiX, floorY - 26, 44);
    lokiAura.addColorStop(0, 'rgba(72, 232, 120, 0.34)');
    lokiAura.addColorStop(1, 'rgba(72, 232, 120, 0)');
    ctx.fillStyle = lokiAura;
    ctx.fillRect(lokiX - 46, floorY - 72, 92, 74);

    ctx.save();
    ctx.translate(lokiX, floorY - 2);
    ctx.scale(godScale, godScale);
    // Swept arrogant emerald cloak
    ctx.fillStyle = '#15472a';
    ctx.fillRect(-7, -26, 17, 23);
    // Lean dark-green & gold armor tunic (leaning slightly back arrogantly)
    ctx.fillStyle = '#1e6639';
    ctx.fillRect(-5, -26, 10, 15);
    ctx.fillStyle = '#efc462';
    ctx.fillRect(-5, -26, 10, 2);
    ctx.fillRect(-4, -15, 8, 2);
    // Legs (confident wide stance)
    ctx.fillStyle = '#122119';
    ctx.fillRect(-5, -11, 4, 11);
    ctx.fillRect(2, -11, 4, 11);
    // Raised haughty head & iconic curved golden horns
    ctx.fillStyle = '#e6c8ac';
    ctx.fillRect(-3, -35, 6, 8);
    ctx.fillStyle = '#1a1c20';
    ctx.fillRect(-4, -35, 2, 7);
    ctx.fillRect(2, -35, 2, 7);
    ctx.fillStyle = '#efc462';
    ctx.fillRect(-4, -37, 8, 2);
    ctx.fillRect(-6, -42, 2, 6);
    ctx.fillRect(4, -42, 2, 6);
    ctx.fillRect(-8, -44, 3, 2);
    ctx.fillRect(5, -44, 3, 2);
    // Arrogant outstretched arm holding Loki's Serpent Staff!
    ctx.fillStyle = '#1e6639';
    ctx.fillRect(-10, -24, 6, 3);
    ctx.fillStyle = '#efc462';
    ctx.fillRect(-12, -40, 2, 40);
    ctx.fillRect(-15, -43, 8, 3);
    // Glowing emerald orb atop Loki's staff
    ctx.fillStyle = '#48e878';
    ctx.fillRect(-13, -45, 4, 4);
    ctx.fillStyle = '#d4ffe0';
    ctx.fillRect(-12, -44, 2, 2);
    ctx.restore();
    ctx.fillStyle = '#48e878';
    ctx.font = 'bold 6.8px "Silkscreen", monospace';
    ctx.fillText('LOKI', lokiX, floorY + 11);

    // --- 6. ALL CONNECTED PLAYERS WALKING IN VALHALLA (with Divine Aura + Custom Crest!) ---
    const spanNorm = Math.max(1, VALHALLA_MAX_X - VALHALLA_MIN_X);
    const padFloorX = 28;
    const usableFloorW = Math.max(80, this.viewW - padFloorX * 2);

    const godCounts = { thor: 0, freya: 0, loki: 0 };
    for (const m of w.monarchs) {
      const god = m.clashGod ?? 'freya';
      godCounts[god] += 1;
      const norm = (m.x - VALHALLA_MIN_X) / spanNorm;
      const sx = Math.round(padFloorX + norm * usableFloorW);
      const sy = floorY + 3;
      const meta = CLASH_GOD_META[god];

      // Radiant golden-edged divine aura representing the chosen god (Blue / Pink / Green)!
      const pAura = ctx.createRadialGradient(sx, sy - 18, 3, sx, sy - 18, 28);
      pAura.addColorStop(0, meta.glowRgba);
      pAura.addColorStop(0.6, `${meta.auraColor}33`);
      pAura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pAura;
      ctx.fillRect(sx - 30, sy - 46, 60, 50);

      // Subtle golden aura ring at feet
      ctx.strokeStyle = meta.auraColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 13, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;

      this.drawMonarch(ctx, w, m, 0, 1.15, sx, sy);

      // Mini custom crest + player name above monarch
      const pCrest = m.crest ?? w.crest;
      drawShieldEmblem(ctx, pCrest, sx, sy - 42, 6);
      ctx.textAlign = 'center';
      ctx.fillStyle = meta.auraColor;
      ctx.font = 'bold 5.8px "Silkscreen", monospace';
      ctx.fillText((m.playerName || 'MONARCA').slice(0, 12), sx, sy - 51, 74);
    }

    // --- 7. TOP VALHALLA HUD BAR (Leave · Room Code · Player Count · Voice/Chat) ---
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(10, 13, 22, 0.82)';
    ctx.fillRect(6, 6, 54, 18);
    ctx.strokeStyle = 'rgba(180, 166, 140, 0.35)';
    ctx.strokeRect(6.5, 6.5, 53, 17);
    ctx.fillStyle = '#c8d4e3';
    ctx.font = 'bold 6px "Silkscreen", monospace';
    ctx.fillText('← SAIR', 12, 18);
    this.addHit('valhalla_leave', 4, 4, 58, 22);

    // Centered Room Code & Capacity Pill (tap to copy code!)
    const codeW = isPortrait ? 132 : 178;
    const codeX = Math.round(cx - codeW / 2);
    ctx.fillStyle = 'rgba(16, 13, 10, 0.86)';
    ctx.fillRect(codeX, 6, codeW, 20);
    ctx.strokeStyle = '#efc462';
    ctx.strokeRect(codeX + 0.5, 6.5, codeW - 1, 19);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 6.5px "Silkscreen", monospace';
    ctx.fillText(
      `VALHALLA · ${roomCode} (${w.monarchs.length}/${MAX_CLASH_PLAYERS})`,
      cx,
      18,
      codeW - 10
    );
    this.addHit('valhalla_copy_code', codeX - 2, 4, codeW + 4, 24);

    // Voice & Chat quick button on top-right (left of menu gear)
    const commW = isPortrait ? 64 : 84;
    const commX = this.viewW - commW - 44;
    ctx.fillStyle = 'rgba(16, 26, 40, 0.88)';
    ctx.fillRect(commX, 6, commW, 18);
    ctx.strokeStyle = '#5ce1e6';
    ctx.strokeRect(commX + 0.5, 6.5, commW - 1, 17);
    ctx.fillStyle = '#bff6ff';
    ctx.font = 'bold 5.8px "Silkscreen", monospace';
    ctx.fillText(isPortrait ? '🎤 VOZ/CHAT' : '🎤 VOZ & CHAT', commX + commW / 2, 17, commW - 6);
    this.addHit('valhalla_open_comms', commX - 2, 4, commW + 4, 22);

    // Bottom Faction Counter & Walk Instruction
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(235, 226, 205, 0.86)';
    ctx.font = '5.8px "Silkscreen", monospace';
    ctx.fillText(
      `THOR ${godCounts.thor}  ·  FREYA ${godCounts.freya}  ·  LOKI ${godCounts.loki}`,
      cx,
      this.viewH - 18,
      this.viewW - 20
    );
    ctx.fillStyle = 'rgba(162, 176, 196, 0.72)';
    ctx.font = '5.2px "Silkscreen", monospace';
    ctx.fillText(
      'Caminhe ← → para escolher seu Deus (Azul: Thor · Rosa: Freya · Verde: Loki)',
      cx,
      this.viewH - 7,
      this.viewW - 16
    );
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // DISPUTA DE REINOS IN-GAME OBJECTS (Campfires, Multi-Halls, God Statues, Crowns)
  // =========================================================================
  private drawClashWorldObjects(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const clash = w.kingdomClash;
    if (!clash?.active) return;

    // 1. Unlit Campfire Founding Sites (2x players across the 56,000 continent)
    for (const site of clash.campfireSites) {
      if (site.lit) continue;
      const sx = Math.round(site.x - camX);
      if (sx < -60 || sx > this.viewW + 60) continue;
      // Ring of hearth stones + unlit crossed logs
      ctx.fillStyle = '#4a5564';
      ctx.fillRect(sx - 12, GROUND_Y - 3, 24, 3);
      ctx.fillStyle = '#6f7e91';
      ctx.fillRect(sx - 10, GROUND_Y - 5, 5, 3);
      ctx.fillRect(sx + 5, GROUND_Y - 5, 5, 3);
      ctx.fillStyle = '#5e3d24';
      ctx.fillRect(sx - 7, GROUND_Y - 7, 14, 3);
      ctx.fillStyle = '#855834';
      ctx.fillRect(sx - 5, GROUND_Y - 9, 10, 2);
      // Subtle beacon ember sparkle so players spot founding sites
      const pulse = (Math.sin(w.elapsed * 3.5 + site.id) + 1) * 0.5;
      ctx.fillStyle = `rgba(255, 200, 96, ${(0.25 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx - 1, GROUND_Y - 14 - Math.round(pulse * 3), 2, 3);
    }

    // 2. Founded Player Kingdoms (Each Player's Main Hall + Custom Crest + God Statue!)
    for (const k of clash.kingdoms) {
      const hx = Math.round(k.hallX - camX);
      if (hx >= -160 && hx <= this.viewW + 160) {
        const meta = CLASH_GOD_META[k.godId];
        const hLv = Math.max(1, k.hallLevel);
        const bw = 44 + hLv * 6;
        const bh = 26 + hLv * 6;

        // Warm lit central hearth flame
        const fl = Math.sin(w.elapsed * 11 + k.hallX) * 2;
        ctx.fillStyle = '#ff8428';
        ctx.fillRect(hx - 6, GROUND_Y - 12 - fl * 0.4, 12, 12);
        ctx.fillStyle = '#ffe58a';
        ctx.fillRect(hx - 3, GROUND_Y - 9, 6, 7);

        // Timber/Stone Nordic Longhouse scaled by Hall Level
        ctx.fillStyle = hLv >= 3 ? '#3b4554' : '#4a3220';
        ctx.fillRect(hx - Math.round(bw / 2), GROUND_Y - bh, bw, bh);
        ctx.fillStyle = k.crest.primaryColor;
        ctx.fillRect(hx - Math.round(bw / 2) - 3, GROUND_Y - bh - 8, bw + 6, 8);
        ctx.fillStyle = k.crest.secondaryColor;
        ctx.fillRect(hx - Math.round(bw / 2), GROUND_Y - bh - 2, bw, 2);

        // Custom Crest Shield mounted proudly on the Hall facade!
        drawShieldEmblem(ctx, k.crest, hx, GROUND_Y - Math.round(bh * 0.58), 10);

        // Owner Nameplate & Kingdom Level
        ctx.textAlign = 'center';
        ctx.fillStyle = meta.auraColor;
        ctx.font = 'bold 6px "Silkscreen", monospace';
        ctx.fillText(
          `${k.ownerName.slice(0, 12).toUpperCase()} · NV.${hLv}`,
          hx,
          GROUND_Y - bh - 13
        );
        ctx.textAlign = 'left';
      }

      // God Statue Pedestal / Awakened God Statue right beside Main Hall
      const stx = Math.round(k.statueX - camX);
      if (stx >= -80 && stx <= this.viewW + 80) {
        const meta = CLASH_GOD_META[k.godId];
        // Stone pedestal
        ctx.fillStyle = '#535e6e';
        ctx.fillRect(stx - 10, GROUND_Y - 10, 20, 10);
        ctx.fillStyle = '#7e8da1';
        ctx.fillRect(stx - 8, GROUND_Y - 12, 16, 2);

        if (k.statueBuilt) {
          // Towering Illuminated Statue of Thor / Freya / Loki!
          const glow = ctx.createRadialGradient(stx, GROUND_Y - 30, 4, stx, GROUND_Y - 30, 32);
          glow.addColorStop(0, meta.glowRgba);
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(stx - 32, GROUND_Y - 62, 64, 62);

          ctx.fillStyle = '#a8b7c9';
          ctx.fillRect(stx - 5, GROUND_Y - 34, 10, 22);
          ctx.fillStyle = '#dce6f2';
          ctx.fillRect(stx - 3, GROUND_Y - 41, 6, 7);
          // God's signature aura emblem
          ctx.fillStyle = meta.auraColor;
          ctx.fillRect(stx - 7, GROUND_Y - 32, 14, 2);
          ctx.fillRect(stx - 2, GROUND_Y - 45, 4, 4);
        } else {
          // Unbuilt broken stone base waiting for 6 coins
          ctx.fillStyle = '#38424f';
          ctx.fillRect(stx - 5, GROUND_Y - 18, 10, 6);
          ctx.fillStyle = meta.auraColor;
          ctx.fillRect(stx - 2, GROUND_Y - 21, 4, 2);
        }
      }
    }
  }

  private drawClashCrownsAndBeams(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const clash = w.kingdomClash;
    if (!clash?.active) return;

    for (const m of w.monarchs) {
      const mx = Math.round(m.x - camX);
      const meta = CLASH_GOD_META[m.clashGod ?? 'freya'];

      // Sky-drop Bifrost beam descending from Valhalla!
      if ((m.skyDropY ?? 0) > 2 && mx >= -60 && mx <= this.viewW + 60) {
        const beamGrad = ctx.createLinearGradient(mx, 0, mx, GROUND_Y);
        beamGrad.addColorStop(0, `${meta.auraColor}66`);
        beamGrad.addColorStop(1, `${meta.auraColor}11`);
        ctx.fillStyle = beamGrad;
        ctx.fillRect(mx - 10, 0, 20, GROUND_Y);
      }

      // Subtle divine aura & nameplate over rival Monarchs
      if (mx >= -40 && mx <= this.viewW + 40 && !m.defeatedByUid) {
        const my = GROUND_Y - (m.flyY ?? 0);
        ctx.fillStyle = meta.auraColor;
        ctx.textAlign = 'center';
        ctx.font = 'bold 5.5px "Silkscreen", monospace';
        ctx.fillText((m.playerName || 'REI').slice(0, 12), mx, my - 35);
        ctx.textAlign = 'left';

        // If carrying a stolen enemy crown, render the golden captured crown floating right beside/above them!
        if (m.carryingEnemyCrownOfUid) {
          const bob = Math.round(Math.sin(w.elapsed * 8) * 2);
          ctx.fillStyle = '#ff646c';
          ctx.fillRect(mx - 7, my - 46 + bob, 14, 2);
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(mx - 5, my - 49 + bob, 10, 4);
          ctx.fillRect(mx - 5, my - 52 + bob, 2, 3);
          ctx.fillRect(mx - 1, my - 53 + bob, 2, 4);
          ctx.fillRect(mx + 3, my - 52 + bob, 2, 3);
        }
      }

      // Dropped rival crown lying on the ground (ready to be captured!)
      if (!m.hasCrown && !m.defeatedByUid && m.crownGrounded) {
        const cxPos = Math.round(m.crownX - camX);
        if (cxPos >= -30 && cxPos <= this.viewW + 30) {
          const pulse = Math.sin(w.elapsed * 7) * 1.5;
          ctx.fillStyle = 'rgba(255, 229, 138, 0.32)';
          ctx.beginPath();
          ctx.arc(cxPos, m.crownY - 3, 9 + pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f7c948';
          ctx.fillRect(cxPos - 5, m.crownY - 5, 10, 4);
          ctx.fillRect(cxPos - 5, m.crownY - 8, 2, 3);
          ctx.fillRect(cxPos - 1, m.crownY - 9, 2, 4);
          ctx.fillRect(cxPos + 3, m.crownY - 8, 2, 3);
        }
      }
    }
  }

  private drawClashTopHud(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const clash = w.kingdomClash;
    if (!clash?.active) return;

    const cx = Math.round(this.viewW / 2);
    const barW = Math.min(200, Math.max(120, this.viewW - 140));
    const barX = Math.round(cx - barW / 2);
    const barY = 7;

    // Compact Continent Radar Bar (56,000 width)
    ctx.fillStyle = 'rgba(8, 12, 20, 0.72)';
    ctx.fillRect(barX, barY, barW, 10);
    ctx.strokeStyle = 'rgba(239, 196, 98, 0.42)';
    ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, 9);

    // Draw unlit campfires as dim amber dots
    for (const cf of clash.campfireSites) {
      if (cf.lit) continue;
      const rx = barX + 2 + Math.round((cf.x / CLASH_WORLD_WIDTH) * (barW - 4));
      ctx.fillStyle = 'rgba(255, 196, 92, 0.45)';
      ctx.fillRect(rx, barY + 4, 2, 2);
    }

    // Draw all founded kingdoms in their deity's color
    for (const k of clash.kingdoms) {
      const rx = barX + 2 + Math.round((k.hallX / CLASH_WORLD_WIDTH) * (barW - 4));
      ctx.fillStyle = k.eliminated ? '#555d68' : CLASH_GOD_META[k.godId].auraColor;
      ctx.fillRect(rx - 1, barY + 2, 3, 6);
    }

    // Draw local player's position indicator (bright white marker)
    const lm = this.getLocalMonarch(w);
    if (lm) {
      const px = barX + 2 + Math.round((lm.x / CLASH_WORLD_WIDTH) * (barW - 4));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, barY + 1, 2, 8);
    }

    // Concise War Status Pill directly beneath the radar bar
    const myK = lm ? getKingdomForOwner(w, lm.playerUid) : null;
    const statusTxt = !myK
      ? '🔥 ACENDA UMA FOGUEIRA (3 MOEDAS)'
      : !myK.statueBuilt
        ? `🛡 ERGA A ESTÁTUA DE ${CLASH_GOD_META[myK.godId].name.toUpperCase()} PARA ATACAR`
        : lm?.carryingEnemyCrownOfUid
          ? '👑 LEVE A COROA AO SEU REINO PRINCIPAL!'
          : '⚔ GUERRA LIBERADA · CONQUISTE AS COROAS!';
    ctx.textAlign = 'center';
    ctx.fillStyle = myK?.statueBuilt ? '#ffe58a' : '#bfe8ff';
    ctx.font = 'bold 5.4px "Silkscreen", monospace';
    ctx.fillText(statusTxt, cx, barY + 18, this.viewW - 96);
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // SKY, PARALLAX & WORLD LAYERS (Responsive width/height)
  // =========================================================================
  private drawStarsAndAurora(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    for (const s of this.stars) {
      const twinkle = 0.45 + 0.55 * Math.sin(w.elapsed * 2.4 + s.phase);
      ctx.fillStyle = `rgba(225, 240, 255, ${(nightFactor * twinkle * 0.85).toFixed(2)})`;
      ctx.fillRect(Math.round(s.rx * this.viewW), Math.round(s.ry * this.waterScreenY), s.size, s.size);
    }

    const auroraAlpha = Math.max(0, (nightFactor - 0.35) / 0.65) * (w.isBloodMoon ? 0.35 : 0.72);
    if (auroraAlpha <= 0.02) return;

    const p1 = theme.auroraPrimary;
    const p2 = theme.auroraSecondary;
    const auroraBaseY = Math.round(this.waterScreenY * 0.24);
    for (let x = 0; x < this.viewW; x += 3) {
      const wave1 = Math.sin(x * 0.018 + w.elapsed * 0.45) * 14;
      const wave2 = Math.cos(x * 0.032 - w.elapsed * 0.32) * 8;
      const baseY = auroraBaseY + wave1 + wave2;
      const colHeight = 26 + Math.sin(x * 0.05 + w.elapsed * 0.9) * 12;
      const shimmer = 0.55 + 0.45 * Math.sin(x * 0.09 + w.elapsed * 1.6);

      const g = ctx.createLinearGradient(0, baseY - colHeight, 0, baseY + 12);
      if (w.isBloodMoon) {
        g.addColorStop(0, 'rgba(255, 80, 120, 0)');
        g.addColorStop(0.55, `rgba(255, 92, 122, ${(auroraAlpha * shimmer * 0.45).toFixed(3)})`);
        g.addColorStop(1, 'rgba(130, 30, 80, 0)');
      } else {
        g.addColorStop(0, `rgba(${p1.r}, ${p1.g}, ${p1.b}, 0)`);
        g.addColorStop(0.45, `rgba(${p1.r}, ${p1.g}, ${p1.b}, ${(auroraAlpha * shimmer * 0.48).toFixed(3)})`);
        g.addColorStop(0.76, `rgba(${p2.r}, ${p2.g}, ${p2.b}, ${(auroraAlpha * shimmer * 0.34).toFixed(3)})`);
        g.addColorStop(1, `rgba(${p2.r}, ${p2.g}, ${p2.b}, 0)`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, Math.round(baseY - colHeight), 3, Math.round(colHeight + 12));
    }
  }

  private drawCelestial(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const tVal = w.timeOfDay;
    const skyH = this.groundScreenY;
    if (tVal < 0.5) {
      const p = tVal / 0.5;
      const x = Math.round(32 + p * (this.viewW - 64));
      const y = Math.round(skyH * 0.62 - Math.sin(p * Math.PI) * (skyH * 0.44));
      ctx.fillStyle = 'rgba(255, 224, 150, 0.18)';
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff0b8';
      ctx.fillRect(x - 6, y - 6, 12, 12);
      ctx.fillStyle = '#fffbe3';
      ctx.fillRect(x - 4, y - 4, 8, 8);
    } else {
      const p = (tVal - 0.5) / 0.5;
      const x = Math.round(40 + p * (this.viewW - 80));
      const y = Math.round(skyH * 0.56 - Math.sin(p * Math.PI) * (skyH * 0.36));
      ctx.fillStyle = w.isBloodMoon ? 'rgba(255, 70, 80, 0.28)' : 'rgba(180, 220, 255, 0.18)';
      ctx.beginPath();
      ctx.arc(x, y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = w.isBloodMoon ? '#ff6464' : '#e6f2ff';
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.fillStyle = w.isBloodMoon ? '#ff9c8a' : '#ffffff';
      ctx.fillRect(x - 3, y - 4, 6, 6);
    }
  }

  private drawIslandRainbow(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const isBifrost = theme.hasRainbow === 'bifrost';
    const dayVis = isBifrost ? lerp(0.55, 0.36, nightFactor) : Math.max(0, (1 - nightFactor * 1.15) * 0.38);
    if (dayVis <= 0.02) return;

    const worldMid = getCenterX(w);
    const arcCx = Math.round(this.viewW * 0.54 - (camX - (worldMid - this.viewW / 2)) * 0.05);
    const arcCy = this.groundScreenY + 12;
    const baseR = Math.min(this.viewW * 0.56, this.groundScreenY * 0.96);
    const bands = ['#ff6b6b', '#ffad54', '#ffe869', '#6fe87b', '#63d8ff', '#8f8cff', '#d98aff'];

    const drawArc = (radius: number, alpha: number, bandW: number) => {
      ctx.save();
      ctx.lineWidth = bandW;
      for (let i = 0; i < bands.length; i++) {
        const pulse = isBifrost ? 0.8 + 0.2 * Math.sin(w.elapsed * 2.8 + i * 0.65) : 1;
        ctx.globalAlpha = alpha * pulse;
        ctx.strokeStyle = bands[i];
        ctx.beginPath();
        ctx.arc(arcCx, arcCy, Math.max(24, radius - i * bandW), Math.PI * 1.04, Math.PI * 1.96);
        ctx.stroke();
      }
      ctx.restore();
    };

    drawArc(baseR, dayVis, isBifrost ? 3.2 : 2.4);
    if (theme.hasRainbow === 'double') {
      drawArc(baseR + 24, dayVis * 0.52, 1.8);
    }
    if (isBifrost) {
      // Shimmering Bifrost celestial motes floating along the bridge
      for (let i = 0; i < 16; i++) {
        const angle = Math.PI * 1.08 + ((i / 15) * 0.84 + ((w.elapsed * 0.03 + i * 0.17) % 0.08)) * Math.PI;
        const r = baseR - (i % 6) * 3;
        const px = Math.round(arcCx + Math.cos(angle) * r);
        const py = Math.round(arcCy + Math.sin(angle) * r);
        ctx.fillStyle = `rgba(255, 250, 214, ${(dayVis * 1.1).toFixed(2)})`;
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }

  private drawClouds(ctx: CanvasRenderingContext2D, w: WorldState, camX: number, nightFactor: number): void {
    const cloudCol = lerpRGB({ r: 220, g: 232, b: 242 }, { r: 34, g: 52, b: 74 }, nightFactor);
    ctx.fillStyle = rgbStr(cloudCol, 0.48);
    const wrapW = this.viewW + 120;
    for (let i = 0; i < 7; i++) {
      const worldOffset = (i * 110 + w.elapsed * (3 + (i % 3)) - camX * 0.08) % wrapW;
      const cx = Math.round(((worldOffset + wrapW) % wrapW) - 60);
      const cy = Math.round(this.groundScreenY * 0.18) + (i % 3) * 20;
      const cw = 36 + (i % 3) * 18;
      ctx.fillRect(cx, cy, cw, 5);
      ctx.fillRect(cx + 8, cy - 4, cw - 16, 4);
    }
  }

  private drawParallaxMountains(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const farBase = lerpRGB(
      theme.farMountainDay,
      w.isBloodMoon ? { r: 44, g: 22, b: 36 } : theme.farMountainNight,
      nightFactor
    );
    const capCol = lerpRGB(theme.mountainCapDay, theme.mountainCapNight, nightFactor);
    const midCol = lerpRGB(theme.midRidgeDay, theme.midRidgeNight, nightFactor);
    const style = theme.mountainStyle;

    // 1. Optional Distant Sea-Stack Islands & Fjord Horizon Silhouettes
    if (theme.hasDistantIslands) {
      const islCol = lerpRGB(
        lerpRGB(theme.farMountainDay, theme.skyDayBot, 0.45),
        lerpRGB(theme.farMountainNight, theme.skyNightBot, 0.4),
        nightFactor
      );
      const islSpan = 190;
      const islScroll = Math.floor(camX * 0.06);
      const islBase = Math.floor(islScroll / islSpan);
      const islOff = ((islScroll % islSpan) + islSpan) % islSpan;
      ctx.fillStyle = rgbStr(islCol, 0.72);
      for (let i = -1; i < Math.ceil(this.viewW / islSpan) + 2; i++) {
        const idx = islBase + i;
        if (Math.abs(idx * 5) % 2 === 1 && style !== 'misty_archipelago') continue;
        const ix = i * islSpan - islOff + 35;
        const iw = 44 + (Math.abs(idx * 17) % 3) * 18;
        const ih = 16 + (Math.abs(idx * 23) % 3) * 9;
        ctx.beginPath();
        ctx.moveTo(ix, GROUND_Y - 6);
        ctx.lineTo(ix + iw * 0.25, GROUND_Y - 6 - ih * 0.8);
        ctx.lineTo(ix + iw * 0.55, GROUND_Y - 6 - ih);
        ctx.lineTo(ix + iw * 0.85, GROUND_Y - 6 - ih * 0.65);
        ctx.lineTo(ix + iw, GROUND_Y - 6);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 2. Far Mountain Range (9 distinct silhouettes!)
    const span = style === 'emerald_valleys' ? 148 : style === 'glacier_spires' ? 92 : 120;
    const farScroll = Math.floor(camX * 0.12);
    const farBaseIdx = Math.floor(farScroll / span);
    const offset = ((farScroll % span) + span) % span;

    for (let i = -1; i < Math.ceil(this.viewW / span) + 2; i++) {
      const worldIdx = farBaseIdx + i;
      const bx = i * span - offset;
      const hVar = Math.abs(worldIdx * 37 + 11) % 3;

      if (style === 'emerald_valleys') {
        // Sweeping broad emerald highland valleys + high mist summits
        const peakH = 54 + hVar * 16;
        const peakY = GROUND_Y - 22 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 22, GROUND_Y);
        ctx.quadraticCurveTo(bx + span * 0.28, peakY + 8, bx + span * 0.52, peakY);
        ctx.quadraticCurveTo(bx + span * 0.78, peakY + 10, bx + span + 24, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        if (theme.hasWaterfalls && Math.abs(worldIdx) % 2 === 0) {
          this.drawDistantWaterfall(ctx, w, bx + span * 0.52, peakY + 18, GROUND_Y - 12, nightFactor);
        }
      } else if (style === 'volcanic_calderas') {
        // Flat-rimmed smoking volcano calderas with molten crater rims & rising smoke
        const peakH = 68 + hVar * 16;
        const peakY = GROUND_Y - 24 - peakH;
        const cxPeak = bx + span * 0.5;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 18, GROUND_Y);
        ctx.lineTo(cxPeak - 16, peakY);
        ctx.lineTo(cxPeak + 16, peakY);
        ctx.lineTo(bx + span + 18, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        // Glowing lava crater lip + molten vein
        const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * 2.4 + worldIdx);
        ctx.fillStyle = `rgba(255, 118, 52, ${(pulse * 0.85).toFixed(2)})`;
        ctx.fillRect(Math.round(cxPeak - 13), Math.round(peakY), 26, 3);
        ctx.fillStyle = `rgba(255, 198, 92, ${(pulse * 0.75).toFixed(2)})`;
        ctx.fillRect(Math.round(cxPeak - 8), Math.round(peakY + 1), 16, 2);
        // Drifting volcanic smoke plume
        for (let s = 0; s < 4; s++) {
          const drift = ((w.elapsed * 6 + s * 14 + worldIdx * 7) % 44);
          const sx = Math.round(cxPeak - 6 + drift * 0.45 + Math.sin(w.elapsed + s) * 3);
          const sy = Math.round(peakY - 4 - drift);
          ctx.fillStyle = `rgba(72, 46, 50, ${Math.max(0.06, 0.36 - drift * 0.007).toFixed(2)})`;
          ctx.fillRect(sx, sy, 12 + s * 3, 5);
        }
      } else if (style === 'dwarven_crags') {
        // Stepped flat-topped basalt mesas & dwarven stone monolith ridges
        const peakH = 62 + hVar * 18;
        const peakY = GROUND_Y - 22 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 12, GROUND_Y);
        ctx.lineTo(bx + 18, peakY + 24);
        ctx.lineTo(bx + 32, peakY);
        ctx.lineTo(bx + span - 30, peakY);
        ctx.lineTo(bx + span - 14, peakY + 22);
        ctx.lineTo(bx + span + 14, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        // Warm carved forge windows high in the dwarven cliff face
        ctx.fillStyle = `rgba(255, 168, 68, ${lerp(0.45, 0.85, nightFactor).toFixed(2)})`;
        ctx.fillRect(Math.round(bx + 44), Math.round(peakY + 18), 4, 7);
        ctx.fillRect(Math.round(bx + 56), Math.round(peakY + 18), 4, 7);
        ctx.fillRect(Math.round(bx + 68), Math.round(peakY + 18), 4, 7);
      } else if (style === 'glacier_spires') {
        // Razor crystalline glacier needles with brilliant pale ice facets
        const peakH = 82 + hVar * 20;
        const peakX = bx + span * 0.46;
        const peakY = GROUND_Y - 26 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 10, GROUND_Y);
        ctx.lineTo(peakX - 18, peakY + 34);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(peakX + 22, peakY + 28);
        ctx.lineTo(bx + span + 12, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = rgbStr(capCol, 0.92);
        ctx.beginPath();
        ctx.moveTo(peakX, peakY);
        ctx.lineTo(peakX - 16, peakY + 36);
        ctx.lineTo(peakX, peakY + 46);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'asgard_spires') {
        // Majestic golden-capped mountain peaks + distant celestial Asgardian citadel spires
        const peakH = 74 + hVar * 18;
        const peakX = bx + 54;
        const peakY = GROUND_Y - 26 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 16, GROUND_Y);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(bx + span + 18, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        // Golden Valhalla spire rising from summit
        ctx.fillStyle = rgbStr(capCol);
        ctx.fillRect(Math.round(peakX - 4), Math.round(peakY - 12), 8, 16);
        ctx.fillRect(Math.round(peakX - 2), Math.round(peakY - 22), 4, 10);
        ctx.fillRect(Math.round(peakX - 1), Math.round(peakY - 28), 2, 6);
        if (theme.hasWaterfalls && Math.abs(worldIdx) % 2 === 1) {
          this.drawDistantWaterfall(ctx, w, peakX + 16, peakY + 26, GROUND_Y - 10, nightFactor);
        }
      } else if (style === 'misty_archipelago') {
        // Layered rounded misty islands & coastal crags
        const peakH = 44 + hVar * 16;
        const peakY = GROUND_Y - 18 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 16, GROUND_Y);
        ctx.lineTo(bx + 24, peakY + 12);
        ctx.lineTo(bx + 54, peakY);
        ctx.lineTo(bx + 86, peakY + 14);
        ctx.lineTo(bx + span + 14, GROUND_Y);
        ctx.closePath();
        ctx.fill();
        if (theme.hasWaterfalls && Math.abs(worldIdx) % 3 === 0) {
          this.drawDistantWaterfall(ctx, w, bx + 56, peakY + 14, GROUND_Y - 8, nightFactor);
        }
      } else {
        // fjord_peaks, jagged_thunder, titan_canyon — dramatic Nordic peaks with sharp caps
        const peakH = (style === 'titan_canyon' ? 84 : 72) + hVar * 18;
        const peakX = bx + 54;
        const peakY = GROUND_Y - 26 - peakH;
        ctx.fillStyle = rgbStr(farBase);
        ctx.beginPath();
        ctx.moveTo(bx - 16, GROUND_Y);
        ctx.lineTo(peakX - 22, peakY + 28);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(peakX + 24, peakY + 24);
        ctx.lineTo(bx + span + 18, GROUND_Y);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = rgbStr(capCol);
        ctx.beginPath();
        ctx.moveTo(peakX, peakY);
        ctx.lineTo(peakX - 18, peakY + 26);
        ctx.lineTo(peakX - 4, peakY + 20);
        ctx.lineTo(peakX + 8, peakY + 28);
        ctx.lineTo(peakX + 14, peakY + 20);
        ctx.closePath();
        ctx.fill();

        if (theme.hasWaterfalls && Math.abs(worldIdx) % 3 === 1) {
          this.drawDistantWaterfall(ctx, w, peakX + 12, peakY + 28, GROUND_Y - 12, nightFactor);
        }
      }
    }

    // 3. Mid-ground Ridge Line
    const midSpan = style === 'emerald_valleys' ? 116 : 96;
    const midScroll = Math.floor(camX * 0.26);
    const midBaseIdx = Math.floor(midScroll / midSpan);
    const midOff = ((midScroll % midSpan) + midSpan) % midSpan;
    ctx.fillStyle = rgbStr(midCol);
    for (let i = -1; i < Math.ceil(this.viewW / midSpan) + 2; i++) {
      const worldIdx = midBaseIdx + i;
      const bx = i * midSpan - midOff;
      const h = (style === 'emerald_valleys' ? 32 : 42) + (Math.abs(worldIdx * 19 + 7) % 3) * 12;
      ctx.beginPath();
      ctx.moveTo(bx - 10, GROUND_Y);
      if (style === 'emerald_valleys' || style === 'misty_archipelago') {
        ctx.quadraticCurveTo(bx + midSpan * 0.5, GROUND_Y - h * 1.35, bx + midSpan + 14, GROUND_Y);
      } else {
        ctx.lineTo(bx + 42, GROUND_Y - h);
        ctx.lineTo(bx + midSpan + 14, GROUND_Y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawDistantWaterfall(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    x: number,
    topY: number,
    botY: number,
    nightFactor: number
  ): void {
    const rx = Math.round(x);
    const h = Math.max(8, Math.round(botY - topY));
    ctx.fillStyle = `rgba(176, 228, 248, ${lerp(0.55, 0.25, nightFactor).toFixed(2)})`;
    ctx.fillRect(rx - 2, Math.round(topY), 5, h);
    ctx.fillStyle = `rgba(240, 252, 255, ${lerp(0.75, 0.35, nightFactor).toFixed(2)})`;
    const foamShift = Math.floor((w.elapsed * 22) % 8);
    for (let y = Math.round(topY) + foamShift; y < Math.round(botY); y += 8) {
      ctx.fillRect(rx - 1, y, 3, 3);
    }
    // Misty splash pool at waterfall base
    ctx.fillStyle = `rgba(220, 246, 255, ${lerp(0.45, 0.18, nightFactor).toFixed(2)})`;
    ctx.fillRect(rx - 8, Math.round(botY - 3), 16, 4);
  }

  // =========================================================================
  // COLOSSAL MONUMENTAL GOD STATUES (1 Unique Towering Landmark per Island!)
  // =========================================================================
  private drawMonumentalGodStatue(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const cxWorld = getCenterX(w);
    // Anchored majestically slightly off-center behind the kingdom heart at 0.38x parallax!
    const anchorWorldX = cxWorld + (w.currentIsland % 2 === 0 ? -90 : 110);
    const sx = Math.round(this.viewW * 0.5 + (anchorWorldX - (camX + this.viewW * 0.5)) * 0.38);
    if (sx < -140 || sx > this.viewW + 140) return;

    const baseY = GROUND_Y - 8;
    const stoneDark = lerpRGB(lerpRGB(theme.midRidgeDay, { r: 62, g: 72, b: 84 }, 0.5), { r: 16, g: 22, b: 34 }, nightFactor);
    const stoneMid = lerpRGB(lerpRGB(theme.cliffRockDay, { r: 112, g: 124, b: 138 }, 0.45), { r: 30, g: 40, b: 56 }, nightFactor);
    const stoneLight = lerpRGB(lerpRGB(theme.mountainCapDay, { r: 186, g: 198, b: 212 }, 0.5), { r: 58, g: 76, b: 98 }, nightFactor);
    const pulse = 0.6 + 0.4 * Math.sin(w.elapsed * 2.2);

    ctx.save();

    // Shared colossal stone plinth
    ctx.fillStyle = rgbStr(stoneDark);
    ctx.fillRect(sx - 34, baseY - 18, 68, 22);
    ctx.fillStyle = rgbStr(stoneMid);
    ctx.fillRect(sx - 28, baseY - 24, 56, 8);
    ctx.fillStyle = rgbStr(stoneLight, 0.55);
    ctx.fillRect(sx - 28, baseY - 24, 56, 2);

    const god = theme.monumentGod;

    if (god === 'midgard_runestone') {
      // Ilha I: Colossal Ancient Viking Wayfinder Monolith & Twin Standing Stones
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 30, baseY - 62, 12, 42);
      ctx.fillRect(sx + 18, baseY - 58, 12, 38);
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.beginPath();
      ctx.moveTo(sx - 16, baseY - 22);
      ctx.lineTo(sx - 12, baseY - 96);
      ctx.lineTo(sx, baseY - 110);
      ctx.lineTo(sx + 12, baseY - 96);
      ctx.lineTo(sx + 16, baseY - 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgbStr(stoneLight, 0.7);
      ctx.fillRect(sx - 11, baseY - 94, 4, 68);
      // Glowing Elder Futhark rune spiral carved down the center
      ctx.fillStyle = `rgba(124, 247, 255, ${(0.35 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx - 1, baseY - 92, 2, 54);
      ctx.fillRect(sx - 6, baseY - 82, 12, 2);
      ctx.fillRect(sx - 5, baseY - 68, 10, 2);
      ctx.fillRect(sx - 4, baseY - 54, 8, 2);
    } else if (god === 'freya') {
      // Ilha II: Colossal Statue of Freya — Winged Falcon Cloak, Crown & Glowing Golden Chalice
      // Wide carved stone falcon wings
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.beginPath();
      ctx.moveTo(sx - 12, baseY - 68);
      ctx.lineTo(sx - 66, baseY - 102);
      ctx.lineTo(sx - 56, baseY - 58);
      ctx.lineTo(sx - 16, baseY - 40);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx + 12, baseY - 68);
      ctx.lineTo(sx + 66, baseY - 102);
      ctx.lineTo(sx + 56, baseY - 58);
      ctx.lineTo(sx + 16, baseY - 40);
      ctx.closePath();
      ctx.fill();
      // Wing feather highlights
      ctx.fillStyle = rgbStr(stoneLight, 0.5);
      ctx.fillRect(sx - 56, baseY - 92, 24, 2);
      ctx.fillRect(sx - 48, baseY - 82, 22, 2);
      ctx.fillRect(sx + 32, baseY - 92, 24, 2);
      ctx.fillRect(sx + 26, baseY - 82, 22, 2);
      // Draped robe & crowned head
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx - 15, baseY - 78, 30, 56);
      ctx.fillRect(sx - 9, baseY - 98, 18, 20);
      // Moss draping shoulders & golden floral crown
      ctx.fillStyle = 'rgba(72, 152, 76, 0.65)';
      ctx.fillRect(sx - 16, baseY - 76, 32, 6);
      ctx.fillStyle = '#efc462';
      ctx.fillRect(sx - 10, baseY - 103, 20, 4);
      ctx.fillRect(sx - 2, baseY - 109, 4, 6);
      // Radiant golden amber chalice held before chest
      ctx.fillStyle = `rgba(255, 224, 118, ${(0.5 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx - 5, baseY - 66, 10, 8);
      ctx.fillRect(sx - 2, baseY - 58, 4, 5);
    } else if (god === 'thor') {
      // Ilha III: Colossal Statue of Thor — Bearded Thunder God raising Mjölnir to the Storm Sky
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx - 20, baseY - 82, 40, 60); // Broad armored torso
      ctx.fillRect(sx - 12, baseY - 102, 24, 20); // Head & helmet
      // Winged thunder helm
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx - 18, baseY - 106, 6, 10);
      ctx.fillRect(sx + 12, baseY - 106, 6, 10);
      // Flowing braided beard
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 8, baseY - 84, 16, 16);
      // Raised right arm holding colossal Mjölnir!
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx + 16, baseY - 114, 10, 38);
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx + 18, baseY - 126, 6, 16); // Handle
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx + 4, baseY - 142, 34, 18); // Giant Hammer Head
      ctx.fillStyle = rgbStr(stoneLight, 0.8);
      ctx.fillRect(sx + 6, baseY - 140, 30, 3);
      // Periodic crackling blue-gold lightning around Mjölnir
      if (Math.sin(w.elapsed * 3.8) > 0.55) {
        ctx.fillStyle = '#9cf2ff';
        ctx.fillRect(sx + 20, baseY - 156, 2, 14);
        ctx.fillRect(sx + 16, baseY - 148, 8, 2);
        ctx.fillRect(sx + 38, baseY - 136, 10, 2);
      }
      ctx.fillStyle = `rgba(148, 224, 255, ${(0.35 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx + 14, baseY - 135, 14, 4);
    } else if (god === 'odin') {
      // Ilha IV: Colossal Statue of Odin — Hooded Allfather, Spear Gungnir & Twin Ravens Huginn/Muninn
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.beginPath();
      ctx.moveTo(sx - 24, baseY - 22);
      ctx.lineTo(sx - 18, baseY - 94);
      ctx.lineTo(sx, baseY - 114);
      ctx.lineTo(sx + 18, baseY - 94);
      ctx.lineTo(sx + 24, baseY - 22);
      ctx.closePath();
      ctx.fill();
      // Deep shadow inside hood
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 9, baseY - 98, 18, 16);
      // Single glowing cyan all-seeing eye!
      ctx.fillStyle = `rgba(124, 247, 255, ${(0.6 + pulse * 0.4).toFixed(2)})`;
      ctx.fillRect(sx + 2, baseY - 92, 4, 3);
      // Tall glacial spear Gungnir standing beside him
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx - 26, baseY - 134, 4, 112);
      ctx.beginPath();
      ctx.moveTo(sx - 24, baseY - 148);
      ctx.lineTo(sx - 30, baseY - 132);
      ctx.lineTo(sx - 18, baseY - 132);
      ctx.closePath();
      ctx.fill();
      // Huginn & Muninn silhouette ravens perched on shoulders
      ctx.fillStyle = '#0c1524';
      ctx.fillRect(sx - 21, baseY - 90, 7, 5);
      ctx.fillRect(sx - 23, baseY - 92, 3, 3);
      ctx.fillRect(sx + 15, baseY - 90, 7, 5);
      ctx.fillRect(sx + 20, baseY - 92, 3, 3);
    } else if (god === 'loki') {
      // Ilha V: Colossal Statue of Loki — Curved Horned Crown & Twin Coiling Serpents
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx - 15, baseY - 82, 30, 60);
      ctx.fillRect(sx - 9, baseY - 102, 18, 20);
      // Iconic sweeping curved Loki horns
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx - 16, baseY - 114, 5, 16);
      ctx.fillRect(sx - 22, baseY - 124, 6, 12);
      ctx.fillRect(sx + 11, baseY - 114, 5, 16);
      ctx.fillRect(sx + 16, baseY - 124, 6, 12);
      // Twin stone serpents coiling around the plinth with emerald eyes
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 32, baseY - 66, 14, 42);
      ctx.fillRect(sx + 18, baseY - 66, 14, 42);
      ctx.fillStyle = `rgba(92, 245, 168, ${(0.5 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx - 28, baseY - 60, 4, 3);
      ctx.fillRect(sx + 24, baseY - 60, 4, 3);
      ctx.fillRect(sx - 4, baseY - 94, 3, 2);
      ctx.fillRect(sx + 2, baseY - 94, 3, 2);
    } else if (god === 'nidavellir_smith') {
      // Ilha VI: Colossal Dwarven Master Smith Brokkr — Braided Beard, Titanic Hammer & Blazing Furnace Chest
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx - 26, baseY - 80, 52, 58);
      ctx.fillRect(sx - 15, baseY - 102, 30, 22);
      // Broad dwarven crown & twin braided beard columns
      ctx.fillStyle = '#d49a4a';
      ctx.fillRect(sx - 16, baseY - 107, 32, 5);
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx - 12, baseY - 82, 8, 28);
      ctx.fillRect(sx + 4, baseY - 82, 8, 28);
      // Blazing furnace heart built into the statue's chest!
      ctx.fillStyle = `rgba(255, 128, 38, ${(0.55 + pulse * 0.4).toFixed(2)})`;
      ctx.fillRect(sx - 8, baseY - 58, 16, 16);
      ctx.fillStyle = `rgba(255, 226, 118, ${(0.7 + pulse * 0.3).toFixed(2)})`;
      ctx.fillRect(sx - 4, baseY - 54, 8, 10);
      // Resting giant forge hammer on the right
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx + 24, baseY - 96, 8, 74);
      ctx.fillRect(sx + 14, baseY - 110, 28, 16);
    } else if (god === 'surtr') {
      // Ilha VII: Colossal Fire Giant Surtr — Obsidian Horns & Towering Blazing Molten Sword
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 22, baseY - 86, 44, 64);
      ctx.fillRect(sx - 13, baseY - 108, 26, 22);
      // Giant curved demon/fire-giant horns
      ctx.fillRect(sx - 22, baseY - 120, 8, 18);
      ctx.fillRect(sx - 28, baseY - 130, 8, 14);
      ctx.fillRect(sx + 14, baseY - 120, 8, 18);
      ctx.fillRect(sx + 20, baseY - 130, 8, 14);
      // Burning eyes & magma cracks across torso
      ctx.fillStyle = `rgba(255, 96, 36, ${(0.65 + pulse * 0.35).toFixed(2)})`;
      ctx.fillRect(sx - 6, baseY - 98, 4, 3);
      ctx.fillRect(sx + 3, baseY - 98, 4, 3);
      ctx.fillRect(sx - 10, baseY - 68, 20, 3);
      ctx.fillRect(sx - 6, baseY - 52, 12, 3);
      // Colossal flaming sword thrust toward the sky!
      ctx.fillStyle = '#ff6a26';
      ctx.fillRect(sx + 22, baseY - 148, 8, 92);
      ctx.fillStyle = '#ffe07d';
      ctx.fillRect(sx + 24, baseY - 144, 4, 84);
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx + 14, baseY - 60, 24, 6);
    } else if (god === 'ymir') {
      // Ilha VIII: Colossal Frost Giant Ymir — Seated on Ancient Glacier Throne with Jagged Ice Crown
      // Massive glacier throne backrest
      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(sx - 38, baseY - 116, 76, 94);
      ctx.fillStyle = rgbStr(stoneLight, 0.72);
      ctx.beginPath();
      ctx.moveTo(sx - 38, baseY - 116);
      ctx.lineTo(sx - 24, baseY - 134);
      ctx.lineTo(sx - 10, baseY - 116);
      ctx.lineTo(sx, baseY - 142);
      ctx.lineTo(sx + 10, baseY - 116);
      ctx.lineTo(sx + 24, baseY - 134);
      ctx.lineTo(sx + 38, baseY - 116);
      ctx.closePath();
      ctx.fill();
      // Titanic frost giant silhouette seated within
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(sx - 20, baseY - 84, 40, 62);
      ctx.fillRect(sx - 12, baseY - 104, 24, 20);
      ctx.fillStyle = `rgba(140, 238, 255, ${(0.5 + pulse * 0.45).toFixed(2)})`;
      ctx.fillRect(sx - 6, baseY - 96, 4, 3);
      ctx.fillRect(sx + 3, baseY - 96, 4, 3);
    } else {
      // Ilha IX: Colossal Golden-Marble Heimdall & Gates of Asgard
      // Twin golden celestial archway pillars
      ctx.fillStyle = lerpRGB({ r: 198, g: 172, b: 108 }, { r: 78, g: 68, b: 96 }, nightFactor)
        ? rgbStr(lerpRGB({ r: 198, g: 172, b: 108 }, { r: 78, g: 68, b: 96 }, nightFactor))
        : '#c6ac6c';
      ctx.fillRect(sx - 44, baseY - 118, 12, 96);
      ctx.fillRect(sx + 32, baseY - 118, 12, 96);
      ctx.fillRect(sx - 48, baseY - 126, 96, 10);
      // Radiant golden portal shimmer behind Heimdall
      ctx.fillStyle = `rgba(255, 232, 138, ${(0.18 + pulse * 0.22).toFixed(2)})`;
      ctx.fillRect(sx - 32, baseY - 116, 64, 92);
      // Guardian Heimdall with horned golden helm & raised Gjallarhorn!
      ctx.fillStyle = rgbStr(stoneLight);
      ctx.fillRect(sx - 14, baseY - 82, 28, 60);
      ctx.fillRect(sx - 9, baseY - 102, 18, 20);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(sx - 15, baseY - 110, 4, 12);
      ctx.fillRect(sx + 11, baseY - 110, 4, 12);
      // Gjallarhorn lifted triumphantly
      ctx.fillRect(sx + 12, baseY - 98, 14, 5);
      ctx.fillRect(sx + 24, baseY - 102, 6, 10);
    }

    ctx.restore();
  }

  private drawParallaxForest(
    ctx: CanvasRenderingContext2D,
    _w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const pineCol = lerpRGB(theme.forestFarDay, { r: 9, g: 16, b: 25 }, nightFactor);
    const style = theme.vegetationStyle;
    const step = style === 'lush_vale' || style === 'golden_yggdrasil' ? 24 : 20;
    const forestScroll = Math.floor(camX * 0.5);
    const forestBaseIdx = Math.floor(forestScroll / step);
    const off = ((forestScroll % step) + step) % step;

    ctx.fillStyle = rgbStr(pineCol);
    for (let i = -1; i < Math.ceil(this.viewW / step) + 2; i++) {
      const worldIdx = forestBaseIdx + i;
      const tx = i * step - off;
      const h = 24 + (Math.abs(worldIdx * 13 + 5) % 4) * 7;
      const topY = GROUND_Y - h;

      if (style === 'lush_vale' || style === 'golden_yggdrasil') {
        // Broad rounded ancient oaks / golden Yggdrasil canopies
        ctx.fillRect(tx + 10, topY + 6, 4, h - 6);
        ctx.fillRect(tx + 2, topY + 2, 20, 10);
        ctx.fillRect(tx + 5, topY - 4, 14, 8);
      } else if (style === 'ash_deadwood') {
        // Stark jagged volcanic deadwood spires
        ctx.fillRect(tx + 8, topY, 3, h);
        ctx.fillRect(tx + 3, topY + 6, 6, 2);
        ctx.fillRect(tx + 11, topY + 10, 6, 2);
      } else {
        ctx.fillRect(tx + 8, topY, 3, h);
        ctx.beginPath();
        ctx.moveTo(tx + 9, topY - 4);
        ctx.lineTo(tx, GROUND_Y - 4);
        ctx.lineTo(tx + 19, GROUND_Y - 4);
        ctx.closePath();
        ctx.fill();
      }
    }

    const mc = theme.mistColor;
    const mistGrad = ctx.createLinearGradient(0, GROUND_Y - 28, 0, GROUND_Y);
    mistGrad.addColorStop(0, `rgba(${mc.r}, ${mc.g}, ${mc.b}, 0)`);
    mistGrad.addColorStop(1, `rgba(${mc.r}, ${mc.g}, ${mc.b}, ${lerp(0.2, 0.06, nightFactor).toFixed(2)})`);
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, GROUND_Y - 28, this.viewW, 28);
  }

  // =========================================================================
  // ENVIRONMENTAL STORYTELLING LANDMARKS (Silent History Across Each Island!)
  // =========================================================================
  private drawStorytellingScenery(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const mapW = getWorldWidth(w);
    const cxWorld = getCenterX(w);
    const isl = w.currentIsland;
    const stoneCol = rgbStr(lerpRGB(theme.cliffRockDay, { r: 22, g: 30, b: 42 }, nightFactor));
    const stoneHi = rgbStr(lerpRGB(theme.mountainCapDay, { r: 58, g: 72, b: 92 }, nightFactor), 0.6);
    const woodCol = rgbStr(lerpRGB({ r: 86, g: 62, b: 44 }, { r: 24, g: 20, b: 24 }, nightFactor));

    // Deterministic world-space lore landmarks spaced cleanly outside the immediate town hall
    const spacing = 420;
    const centerExclude = mapW >= 5000 ? 420 : 260;
    for (let wx = 340; wx <= mapW - 340; wx += spacing) {
      if (Math.abs(wx - cxWorld) < centerExclude) continue;
      const sx = Math.round(wx - camX);
      if (sx < -60 || sx > this.viewW + 60) continue;
      const variant = Math.abs(Math.floor(wx / spacing) + isl) % 3;

      if (isl === 1) {
        // Midgard: Viking landing cairns, mossy stone arch, weathered old runestone
        if (variant === 0) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 8, GROUND_Y - 12, 16, 12);
          ctx.fillRect(sx - 5, GROUND_Y - 20, 10, 8);
          ctx.fillRect(sx - 3, GROUND_Y - 25, 6, 5);
        } else if (variant === 1) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 14, GROUND_Y - 24, 5, 24);
          ctx.fillRect(sx + 9, GROUND_Y - 24, 5, 24);
          ctx.fillRect(sx - 16, GROUND_Y - 29, 32, 6);
          ctx.fillStyle = 'rgba(72, 138, 72, 0.55)';
          ctx.fillRect(sx - 14, GROUND_Y - 30, 28, 2);
        } else {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 5, GROUND_Y - 26, 10, 26);
          ctx.fillStyle = 'rgba(124, 247, 255, 0.45)';
          ctx.fillRect(sx - 1, GROUND_Y - 21, 2, 12);
        }
      } else if (isl === 2) {
        // Vale de Freya: Overgrown flower dolmens, ancient battle shields, offering arches
        if (variant === 0) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 14, GROUND_Y - 20, 6, 20);
          ctx.fillRect(sx + 8, GROUND_Y - 20, 6, 20);
          ctx.fillRect(sx - 18, GROUND_Y - 26, 36, 7);
          ctx.fillStyle = '#f5a8c8';
          ctx.fillRect(sx - 12, GROUND_Y - 28, 4, 2);
          ctx.fillRect(sx + 6, GROUND_Y - 28, 4, 2);
        } else if (variant === 1) {
          // Ancient planted Viking shields & spear from past battle
          ctx.fillStyle = woodCol;
          ctx.fillRect(sx - 1, GROUND_Y - 26, 2, 26);
          ctx.fillStyle = '#5c9c6b';
          ctx.fillRect(sx - 9, GROUND_Y - 12, 12, 12);
          ctx.fillStyle = '#efc462';
          ctx.fillRect(sx - 5, GROUND_Y - 8, 4, 4);
        } else {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 8, GROUND_Y - 16, 16, 16);
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(sx - 4, GROUND_Y - 19, 8, 3);
        }
      } else if (isl === 3) {
        // Picos do Trovão: Lightning-split giant stump, warrior oath stones, cracked shields
        if (variant === 0) {
          ctx.fillStyle = woodCol;
          ctx.fillRect(sx - 8, GROUND_Y - 18, 16, 18);
          ctx.fillRect(sx - 10, GROUND_Y - 24, 6, 8);
          ctx.fillRect(sx + 4, GROUND_Y - 22, 5, 6);
        } else if (variant === 1) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 12, GROUND_Y - 30, 7, 30);
          ctx.fillRect(sx + 4, GROUND_Y - 22, 7, 22);
          ctx.fillStyle = `rgba(146, 218, 255, ${(0.35 + 0.35 * Math.sin(w.elapsed * 3 + wx)).toFixed(2)})`;
          ctx.fillRect(sx - 9, GROUND_Y - 24, 2, 14);
        } else {
          ctx.fillStyle = '#8e98ad';
          ctx.fillRect(sx - 10, GROUND_Y - 10, 20, 10);
          ctx.fillStyle = '#ffd15c';
          ctx.fillRect(sx - 2, GROUND_Y - 22, 4, 14);
        }
      } else if (isl === 4) {
        // Fiorde Glacial: Half-buried frozen Drakkar wreck, whalebone arch, frozen spears
        if (variant === 0) {
          // Tilted frozen Viking shipwreck hull!
          ctx.fillStyle = woodCol;
          ctx.beginPath();
          ctx.moveTo(sx - 22, GROUND_Y);
          ctx.lineTo(sx - 16, GROUND_Y - 14);
          ctx.lineTo(sx + 18, GROUND_Y - 6);
          ctx.lineTo(sx + 24, GROUND_Y);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = stoneHi;
          ctx.fillRect(sx - 14, GROUND_Y - 14, 18, 3);
        } else if (variant === 1) {
          // Giant curved whalebone ribs arch
          ctx.fillStyle = stoneHi;
          ctx.fillRect(sx - 16, GROUND_Y - 24, 3, 24);
          ctx.fillRect(sx - 13, GROUND_Y - 28, 10, 3);
          ctx.fillRect(sx + 13, GROUND_Y - 24, 3, 24);
          ctx.fillRect(sx + 3, GROUND_Y - 28, 10, 3);
        } else {
          ctx.fillStyle = '#8ad6f5';
          ctx.fillRect(sx - 6, GROUND_Y - 28, 12, 28);
          ctx.fillStyle = '#e8f9ff';
          ctx.fillRect(sx - 4, GROUND_Y - 26, 3, 22);
        }
      } else if (isl === 5) {
        // Bosque de Fenrir: Broken chains of Fenrir anchored to boulders, leaning misty tower, wolf totem
        if (variant === 0) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 14, GROUND_Y - 16, 28, 16);
          ctx.fillStyle = '#485463';
          for (let c = 0; c < 5; c++) {
            ctx.fillRect(sx - 12 + c * 6, GROUND_Y - 20 - (c % 2) * 3, 4, 4);
          }
        } else if (variant === 1) {
          // Ruined leaning watchtower in the fog
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 9, GROUND_Y - 38, 18, 38);
          ctx.fillRect(sx - 11, GROUND_Y - 42, 6, 5);
          ctx.fillRect(sx + 5, GROUND_Y - 40, 6, 4);
          ctx.fillStyle = `rgba(104, 242, 178, ${(0.35 + 0.35 * Math.sin(w.elapsed * 2 + wx)).toFixed(2)})`;
          ctx.fillRect(sx - 2, GROUND_Y - 28, 4, 6);
        } else {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 6, GROUND_Y - 26, 12, 26);
          ctx.fillRect(sx - 8, GROUND_Y - 30, 4, 5);
          ctx.fillRect(sx + 4, GROUND_Y - 30, 4, 5);
        }
      } else if (isl === 6) {
        // Forjas de Nidavellir: Dwarven stone aqueduct arches, giant cracked anvil, glowing vents
        if (variant === 0) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 20, GROUND_Y - 34, 7, 34);
          ctx.fillRect(sx + 13, GROUND_Y - 34, 7, 34);
          ctx.fillRect(sx - 24, GROUND_Y - 40, 48, 8);
          ctx.fillStyle = '#d49a4a';
          ctx.fillRect(sx - 22, GROUND_Y - 38, 44, 2);
        } else if (variant === 1) {
          // Colossal ancient anvil monument
          ctx.fillStyle = '#383238';
          ctx.fillRect(sx - 10, GROUND_Y - 12, 20, 12);
          ctx.fillRect(sx - 16, GROUND_Y - 20, 32, 8);
          ctx.fillStyle = '#ff9c42';
          ctx.fillRect(sx - 8, GROUND_Y - 21, 16, 2);
        } else {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 10, GROUND_Y - 18, 20, 18);
          ctx.fillStyle = `rgba(255, 148, 54, ${(0.45 + 0.35 * Math.sin(w.elapsed * 3 + wx)).toFixed(2)})`;
          ctx.fillRect(sx - 4, GROUND_Y - 12, 8, 8);
        }
      } else if (isl === 7) {
        // Muspelheim: Charred ship ribs, obsidian sword monoliths, glowing lava crack
        if (variant === 0) {
          ctx.fillStyle = '#261b1e';
          for (let r = -2; r <= 2; r++) {
            ctx.fillRect(sx + r * 6, GROUND_Y - 16 + Math.abs(r) * 2, 2, 16 - Math.abs(r) * 2);
          }
          ctx.fillRect(sx - 16, GROUND_Y - 3, 32, 3);
        } else if (variant === 1) {
          ctx.fillStyle = '#22171d';
          ctx.fillRect(sx - 4, GROUND_Y - 34, 8, 34);
          ctx.fillRect(sx - 10, GROUND_Y - 24, 20, 4);
          ctx.fillStyle = `rgba(255, 102, 42, ${(0.5 + 0.4 * Math.sin(w.elapsed * 4 + wx)).toFixed(2)})`;
          ctx.fillRect(sx - 1, GROUND_Y - 30, 2, 22);
        } else {
          ctx.fillStyle = '#ff6a26';
          ctx.fillRect(sx - 12, GROUND_Y - 3, 24, 2);
          ctx.fillStyle = '#ffe07d';
          ctx.fillRect(sx - 6, GROUND_Y - 3, 12, 1);
        }
      } else if (isl === 8) {
        // Abismo de Jotunheim: Colossal frost-giant ribcage, shattered ice bridge pillars, giant frozen axe
        if (variant === 0) {
          ctx.fillStyle = stoneHi;
          for (let r = -2; r <= 2; r++) {
            const rx = sx + r * 8;
            ctx.fillRect(rx, GROUND_Y - 26, 3, 26);
            ctx.fillRect(rx - 2, GROUND_Y - 28, 7, 3);
          }
        } else if (variant === 1) {
          ctx.fillStyle = stoneCol;
          ctx.fillRect(sx - 12, GROUND_Y - 38, 10, 38);
          ctx.fillRect(sx + 8, GROUND_Y - 26, 10, 26);
          ctx.fillStyle = stoneHi;
          ctx.fillRect(sx - 12, GROUND_Y - 38, 10, 3);
        } else {
          // Colossal frost-giant axe embedded in the permafrost
          ctx.fillStyle = woodCol;
          ctx.fillRect(sx - 2, GROUND_Y - 34, 4, 34);
          ctx.fillStyle = '#92d6f5';
          ctx.fillRect(sx + 2, GROUND_Y - 32, 12, 14);
        }
      } else {
        // Portões de Asgard: Golden marble colonnades, luminous crystal obelisks, sunlit temple arches
        if (variant === 0) {
          ctx.fillStyle = '#d9c58e';
          ctx.fillRect(sx - 16, GROUND_Y - 36, 6, 36);
          ctx.fillRect(sx + 10, GROUND_Y - 36, 6, 36);
          ctx.fillRect(sx - 20, GROUND_Y - 41, 40, 6);
          ctx.fillStyle = '#fff5bd';
          ctx.fillRect(sx - 18, GROUND_Y - 40, 36, 2);
        } else if (variant === 1) {
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(sx - 4, GROUND_Y - 32, 8, 32);
          ctx.fillStyle = `rgba(148, 240, 255, ${(0.55 + 0.4 * Math.sin(w.elapsed * 3 + wx)).toFixed(2)})`;
          ctx.fillRect(sx - 2, GROUND_Y - 26, 4, 18);
        } else {
          ctx.fillStyle = '#d9c58e';
          ctx.fillRect(sx - 10, GROUND_Y - 18, 20, 18);
          ctx.fillStyle = '#ffe58a';
          ctx.fillRect(sx - 6, GROUND_Y - 22, 12, 4);
        }
      }
    }
  }

  private drawGround(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const season = w.season ?? 'spring';
    // Blend each island's distinct biome ground palette with the active season!
    const seasonGrass =
      season === 'winter'
        ? lerpRGB(theme.grassDay, { r: 196, g: 218, b: 232 }, 0.62)
        : season === 'autumn'
          ? lerpRGB(theme.grassDay, { r: 162, g: 114, b: 56 }, 0.48)
          : season === 'spring'
            ? lerpRGB(theme.grassDay, { r: 96, g: 166, b: 92 }, 0.35)
            : theme.grassDay;
    const seasonAccent =
      season === 'winter'
        ? lerpRGB(theme.grassAccentDay, { r: 232, g: 244, b: 252 }, 0.68)
        : season === 'autumn'
          ? lerpRGB(theme.grassAccentDay, { r: 212, g: 132, b: 52 }, 0.45)
          : theme.grassAccentDay;

    const grassTop = lerpRGB(seasonGrass, { r: 24, g: 38, b: 46 }, nightFactor);
    const accentEdge = lerpRGB(seasonAccent, { r: 66, g: 90, b: 108 }, nightFactor);
    const soil = lerpRGB(theme.soilDay, { r: 17, g: 17, b: 24 }, nightFactor);
    const stoneBank = lerpRGB(theme.cliffRockDay, { r: 22, g: 30, b: 40 }, nightFactor);

    ctx.fillStyle = rgbStr(grassTop);
    ctx.fillRect(0, GROUND_Y - 2, this.viewW, 3);
    ctx.fillStyle = rgbStr(soil);
    ctx.fillRect(0, GROUND_Y + 1, this.viewW, 4);
    ctx.fillStyle = rgbStr(stoneBank);
    ctx.fillRect(0, GROUND_Y + 4, this.viewW, 2);

    const startTile = Math.floor(camX / 24);
    for (let tile = startTile; tile <= startTile + Math.ceil(this.viewW / 24) + 1; tile++) {
      const sx = tile * 24 - camX;
      if (Math.abs(tile * 7) % 3 === 0) {
        ctx.fillStyle = rgbStr(accentEdge);
        ctx.fillRect(sx + 2, GROUND_Y - 2, season === 'winter' ? 14 : 10, 2);
      }
      if (Math.abs(tile * 11) % 4 === 0) {
        ctx.fillStyle = rgbStr(grassTop);
        ctx.fillRect(sx + 14, GROUND_Y - 4, 2, 2);
        ctx.fillRect(sx + 17, GROUND_Y - 3, 1, 2);
        if (season === 'spring' || w.currentIsland === 2 || w.currentIsland === 9) {
          ctx.fillStyle = w.currentIsland === 9 ? '#ffe58a' : Math.abs(tile) % 2 === 0 ? '#f7b2d4' : '#ffe588';
          ctx.fillRect(sx + 14, GROUND_Y - 5, 2, 1);
        }
      }
    }
  }

  // =========================================================================
  // NATURAL MAP BOUNDARIES: WESTERN BEACH / OCEAN (LEFT) & MOUNTAIN WALL (RIGHT)
  // =========================================================================
  private drawWorldEdges(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const mapW = getWorldWidth(w);

    // 1. LEFT EDGE (x = 0..230): PRAIA / COSTA DO MAR (Beach sloping into animated ocean surf!)
    const beachEndSX = Math.round(230 - camX);
    if (beachEndSX > -20) {
      const sandMain = lerpRGB(theme.beachSandDay, { r: 46, g: 52, b: 64 }, nightFactor);
      const sandLight = lerpRGB(
        {
          r: Math.min(255, theme.beachSandDay.r + 24),
          g: Math.min(255, theme.beachSandDay.g + 22),
          b: Math.min(255, theme.beachSandDay.b + 18),
        },
        { r: 72, g: 82, b: 96 },
        nightFactor
      );
      const oceanCol = lerpRGB(theme.waterTintDay, { r: 8, g: 16, b: 28 }, nightFactor);
      const foamCol = rgbStr(lerpRGB({ r: 232, g: 248, b: 255 }, { r: 102, g: 134, b: 162 }, nightFactor), 0.85);
      const rockCol = rgbStr(lerpRGB(theme.cliffRockDay, { r: 22, g: 30, b: 42 }, nightFactor));

      // Sandy beach stretch from x = 115..230 blending smoothly into grass
      const sandLeft = Math.round(108 - camX);
      const sandW = Math.max(0, beachEndSX - sandLeft);
      ctx.fillStyle = rgbStr(sandMain);
      ctx.fillRect(sandLeft, GROUND_Y - 2, sandW, 6);
      ctx.fillStyle = rgbStr(sandLight);
      ctx.fillRect(sandLeft + 10, GROUND_Y - 3, Math.max(0, sandW - 24), 2);

      // Open ocean sea water from x = 0..145 with animated rolling surf waves!
      const seaRight = Math.round(146 - camX);
      if (seaRight > 0) {
        ctx.fillStyle = rgbStr(oceanCol);
        ctx.fillRect(0, GROUND_Y - 2, seaRight, 9);
        const waveShift = Math.round(Math.sin(w.elapsed * 2.4) * 5);
        ctx.fillStyle = foamCol;
        ctx.fillRect(Math.max(0, seaRight - 14 + waveShift), GROUND_Y - 2, 16, 2);
        ctx.fillRect(Math.max(0, seaRight - 36 - waveShift), GROUND_Y - 1, 14, 1);
        ctx.fillRect(Math.max(0, seaRight - 68 + waveShift), GROUND_Y - 2, 18, 2);
      }

      // Coastal sea rocks, driftwood & weathered shore post marking the Western Beach
      const rx1 = Math.round(126 - camX);
      ctx.fillStyle = rockCol;
      ctx.fillRect(rx1 - 8, GROUND_Y - 8, 16, 9);
      ctx.fillRect(rx1 - 5, GROUND_Y - 12, 10, 5);
      const rx2 = Math.round(166 - camX);
      ctx.fillStyle = '#5c4430';
      ctx.fillRect(rx2 - 6, GROUND_Y - 4, 14, 3);
      ctx.fillRect(rx2 - 2, GROUND_Y - 11, 2, 9);
      // Tall sea stack rising out of the western ocean
      const stackX = Math.round(58 - camX);
      if (stackX > -40) {
        ctx.fillStyle = rockCol;
        ctx.beginPath();
        ctx.moveTo(stackX - 24, GROUND_Y + 2);
        ctx.lineTo(stackX - 14, GROUND_Y - 38);
        ctx.lineTo(stackX + 4, GROUND_Y - 48);
        ctx.lineTo(stackX + 18, GROUND_Y - 24);
        ctx.lineTo(stackX + 26, GROUND_Y + 2);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 2. RIGHT EDGE (x = mapW - 225..mapW): MURALHA DE MONTANHAS / PENHASCO (Impassable Towering Cliff!)
    const cliffStartSX = Math.round(mapW - 225 - camX);
    if (cliffStartSX < this.viewW + 20) {
      const cliffDark = lerpRGB(theme.midRidgeDay, theme.midRidgeNight, nightFactor);
      const cliffMid = lerpRGB(theme.cliffRockDay, { r: 22, g: 30, b: 44 }, nightFactor);
      const cliffLight = lerpRGB(theme.mountainCapDay, theme.mountainCapNight, nightFactor);
      const rightEdge = this.viewW + 40;

      // Towering sheer mountain cliff face closing the Eastern end of the island
      ctx.fillStyle = rgbStr(cliffDark);
      ctx.beginPath();
      ctx.moveTo(cliffStartSX + 26, GROUND_Y + 4);
      ctx.lineTo(cliffStartSX + 42, GROUND_Y - 54);
      ctx.lineTo(cliffStartSX + 62, GROUND_Y - 118);
      ctx.lineTo(cliffStartSX + 96, GROUND_Y - 172);
      ctx.lineTo(rightEdge, GROUND_Y - 185);
      ctx.lineTo(rightEdge, GROUND_Y + 6);
      ctx.closePath();
      ctx.fill();

      // Craggy mid-rock ledges & carved cliff striations
      ctx.fillStyle = rgbStr(cliffMid);
      ctx.beginPath();
      ctx.moveTo(cliffStartSX + 44, GROUND_Y + 4);
      ctx.lineTo(cliffStartSX + 58, GROUND_Y - 46);
      ctx.lineTo(cliffStartSX + 82, GROUND_Y - 98);
      ctx.lineTo(cliffStartSX + 118, GROUND_Y - 150);
      ctx.lineTo(rightEdge, GROUND_Y - 158);
      ctx.lineTo(rightEdge, GROUND_Y + 6);
      ctx.closePath();
      ctx.fill();

      // Highlight ridges / snow or lava trim along cliff ledges
      ctx.fillStyle = theme.hasVolcanoGlow
        ? `rgba(255, 118, 46, ${lerp(0.65, 0.85, nightFactor).toFixed(2)})`
        : rgbStr(cliffLight, 0.72);
      ctx.fillRect(cliffStartSX + 44, GROUND_Y - 52, 26, 3);
      ctx.fillRect(cliffStartSX + 64, GROUND_Y - 96, 34, 3);
      ctx.fillRect(cliffStartSX + 92, GROUND_Y - 138, 42, 4);

      // Foreground boulders at cliff foot blocking passage cleanly at x ≈ mapW - 165
      ctx.fillStyle = rgbStr(cliffMid);
      ctx.fillRect(cliffStartSX + 38, GROUND_Y - 18, 22, 20);
      ctx.fillRect(cliffStartSX + 54, GROUND_Y - 30, 26, 32);
      ctx.fillStyle = rgbStr(cliffDark);
      ctx.fillRect(cliffStartSX + 44, GROUND_Y - 12, 16, 14);
    }
  }

  private drawTrees(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number,
    theme: IslandTheme
  ): void {
    const season = w.season ?? 'spring';
    const vStyle = theme.vegetationStyle;
    const dayDark =
      season === 'autumn'
        ? lerpRGB(theme.treeDarkDay, { r: 122, g: 64, b: 32 }, 0.55)
        : season === 'winter'
          ? lerpRGB(theme.treeDarkDay, { r: 30, g: 56, b: 68 }, 0.5)
          : season === 'spring'
            ? lerpRGB(theme.treeDarkDay, { r: 36, g: 88, b: 52 }, 0.35)
            : theme.treeDarkDay;
    const dayMid =
      season === 'autumn'
        ? lerpRGB(theme.treeMidDay, { r: 176, g: 102, b: 42 }, 0.55)
        : season === 'winter'
          ? lerpRGB(theme.treeMidDay, { r: 48, g: 82, b: 92 }, 0.5)
          : season === 'spring'
            ? lerpRGB(theme.treeMidDay, { r: 58, g: 126, b: 70 }, 0.35)
            : theme.treeMidDay;
    const darkGreen = lerpRGB(dayDark, { r: 11, g: 22, b: 28 }, nightFactor);
    const midGreen = lerpRGB(dayMid, { r: 16, g: 31, b: 38 }, nightFactor);
    const snow = lerpRGB({ r: 218, g: 234, b: 244 }, { r: 72, g: 98, b: 118 }, nightFactor);

    for (const tr of w.trees) {
      const sx = Math.round(tr.x - camX);
      if (sx < -36 || sx > this.viewW + 36) continue;

      if (tr.chopped) {
        // Growing sapling while an idle Builder plants a new tree!
        if (tr.chopProgress > 0) {
          const sproutH = Math.max(3, Math.round(tr.chopProgress * 12));
          ctx.fillStyle = '#4d3625';
          ctx.fillRect(sx - 1, GROUND_Y - sproutH, 2, sproutH);
          ctx.fillStyle = rgbStr(dayMid);
          ctx.fillRect(sx - 3, GROUND_Y - sproutH - 2, 6, 3);
          ctx.fillStyle = rgbStr(theme.grassAccentDay);
          ctx.fillRect(sx - 1, GROUND_Y - sproutH - 3, 2, 2);
        }
        continue;
      }

      const shake = tr.hitShake > 0 ? Math.round(Math.sin(w.elapsed * 60) * 2) : 0;
      const sway = Math.round(Math.sin(w.elapsed * 1.1 + tr.swayOffset) * 1);
      const bx = sx + shake;
      const sz = tr.size ?? (tr.variant === 0 ? 'small' : tr.variant === 1 ? 'medium' : 'large');
      const trunkW = sz === 'large' ? 6 : sz === 'medium' ? 4 : 3;
      const trunkH = sz === 'large' ? 18 : sz === 'medium' ? 14 : 11;

      // Distinct bark tint per biome (white birch in Vale de Freya, charcoal in Muspel, golden oak in Asgard!)
      ctx.fillStyle =
        vStyle === 'lush_vale'
          ? '#8c7e70'
          : vStyle === 'ash_deadwood'
            ? '#2a2224'
            : vStyle === 'golden_yggdrasil'
              ? '#6e5232'
              : '#3d2c24';
      ctx.fillRect(bx - Math.floor(trunkW / 2), GROUND_Y - trunkH, trunkW, trunkH);

      const tiers = sz === 'large' ? 4 : sz === 'medium' ? 3 : 2;
      const baseHalfW = sz === 'large' ? 16 : sz === 'medium' ? 13 : 9;

      if (vStyle === 'lush_vale' || vStyle === 'golden_yggdrasil') {
        // Broad leafy Nordic birch / golden Yggdrasil canopy clusters!
        for (let tier = 0; tier < tiers; tier++) {
          const ty = GROUND_Y - trunkH - tier * Math.floor((tr.height - trunkH) / (tiers + 0.2));
          const cw = Math.max(10, Math.round((baseHalfW * 2.05) - tier * 4));
          const ch = sz === 'large' ? 12 : 10;
          const shift = Math.round((sway * (tier + 1)) / tiers);
          ctx.fillStyle = rgbStr(tier % 2 === 0 ? darkGreen : midGreen);
          ctx.fillRect(Math.round(bx + shift - cw / 2), Math.round(ty - ch), cw, ch);
          if (vStyle === 'golden_yggdrasil') {
            ctx.fillStyle = 'rgba(255, 232, 128, 0.45)';
            ctx.fillRect(Math.round(bx + shift - cw / 3), Math.round(ty - ch), Math.round(cw * 0.6), 2);
          } else if (season === 'winter') {
            ctx.fillStyle = rgbStr(snow, 0.85);
            ctx.fillRect(Math.round(bx + shift - cw / 2 + 2), Math.round(ty - ch), cw - 4, 2);
          }
        }
      } else {
        for (let tier = 0; tier < tiers; tier++) {
          const ty = GROUND_Y - (trunkH - 2) - tier * Math.floor((tr.height - trunkH) / tiers);
          const halfW = Math.max(4, baseHalfW - tier * 2.5);
          const topY = ty - (sz === 'large' ? 18 : sz === 'medium' ? 15 : 13);
          const shift = Math.round((sway * (tier + 1)) / tiers);

          ctx.fillStyle = rgbStr(tier % 2 === 0 ? darkGreen : midGreen);
          ctx.beginPath();
          ctx.moveTo(bx + shift, topY);
          ctx.lineTo(bx - halfW, ty);
          ctx.lineTo(bx + halfW, ty);
          ctx.closePath();
          ctx.fill();

          if (season === 'winter' || vStyle === 'frost_spruce' || vStyle === 'glacial_pine') {
            ctx.fillStyle = rgbStr(snow, 0.88);
            ctx.fillRect(bx + shift - 2, topY + 2, 4, 2);
            ctx.fillRect(bx + shift - Math.floor(halfW * 0.55), topY + 6, Math.floor(halfW * 0.5), 2);
          } else if (vStyle === 'ash_deadwood') {
            ctx.fillStyle = 'rgba(255, 118, 52, 0.55)';
            ctx.fillRect(bx + shift - 1, topY + 2, 2, 2);
          } else if (season === 'autumn' || vStyle === 'amber_cedar') {
            ctx.fillStyle = 'rgba(235, 165, 62, 0.65)';
            ctx.fillRect(bx + shift - 2, topY + 3, 4, 2);
          } else if (season === 'spring') {
            ctx.fillStyle = 'rgba(146, 224, 134, 0.55)';
            ctx.fillRect(bx + shift - 1, topY + 2, 3, 2);
          }
        }
      }

      if (tr.marked) {
        const bob = Math.round(Math.sin(w.elapsed * 6) * 1.5);
        ctx.fillStyle = '#f7d265';
        ctx.fillRect(bx - 3, GROUND_Y - 22 + bob, 6, 6);
        ctx.fillStyle = '#805212';
        ctx.fillRect(bx - 2, GROUND_Y - 21 + bob, 4, 4);
        ctx.fillStyle = '#fff3b8';
        ctx.fillRect(bx - 1, GROUND_Y - 20 + bob, 2, 2);

        if (tr.chopProgress > 0) {
          const workers = w.villagers.filter((v) => v.role === 'builder' && v.targetId === tr.id && Math.abs(v.x - tr.x) < 26).length;
          ctx.fillStyle = 'rgba(10,14,20,0.82)';
          ctx.fillRect(bx - 12, GROUND_Y - 31, 24, 4);
          ctx.fillStyle = '#7bd468';
          ctx.fillRect(bx - 11, GROUND_Y - 30, Math.max(1, Math.round(22 * Math.min(1, tr.chopProgress))), 2);
          if (workers > 1) {
            ctx.fillStyle = '#ffe58a';
            ctx.font = 'bold 6px "Silkscreen", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`x${workers}`, bx, GROUND_Y - 33);
            ctx.textAlign = 'left';
          }
        }
      }
    }
  }

  private drawRocks(ctx: CanvasRenderingContext2D, w: WorldState, camX: number, nightFactor: number): void {
    const stoneDark = lerpRGB({ r: 68, g: 78, b: 88 }, { r: 22, g: 28, b: 36 }, nightFactor);
    const stoneMid = lerpRGB({ r: 102, g: 114, b: 126 }, { r: 36, g: 46, b: 56 }, nightFactor);
    const snow = lerpRGB({ r: 215, g: 230, b: 240 }, { r: 75, g: 98, b: 118 }, nightFactor);

    for (const r of w.rocks) {
      const sx = Math.round(r.x - camX);
      if (sx < -28 || sx > this.viewW + 28) continue;

      if (r.mined) {
        // Rising stone outcrop while an idle Swordsman excavates a new rock!
        if (r.mineProgress > 0) {
          const riseH = Math.max(2, Math.round(r.mineProgress * 9));
          const riseW = Math.max(6, Math.round(6 + r.mineProgress * 8));
          ctx.fillStyle = rgbStr(stoneDark);
          ctx.fillRect(sx - Math.floor(riseW / 2), GROUND_Y - riseH, riseW, riseH);
          ctx.fillStyle = rgbStr(stoneMid);
          ctx.fillRect(sx - Math.floor(riseW / 2) + 1, GROUND_Y - riseH, Math.max(2, riseW - 2), Math.max(1, riseH - 1));
        }
        continue;
      }

      const shake = r.hitShake > 0 ? Math.round(Math.sin(w.elapsed * 60) * 2) : 0;
      const bx = sx + shake;
      const sz = r.size ?? (r.variant === 0 ? 'small' : r.variant === 1 ? 'medium' : 'large');
      // Visually distinct Small (P), Medium (M), Large (G) rocks!
      const rw = sz === 'small' ? 14 : sz === 'medium' ? 20 : 28;
      const rh = sz === 'small' ? 10 : sz === 'medium' ? 15 : 22;

      ctx.fillStyle = rgbStr(stoneDark);
      ctx.fillRect(bx - Math.floor(rw / 2), GROUND_Y - rh + 3, rw, rh - 3);
      ctx.fillStyle = rgbStr(stoneMid);
      ctx.fillRect(bx - Math.floor(rw / 2) + 2, GROUND_Y - rh, rw - 5, rh - 2);
      if (sz === 'large') {
        ctx.fillRect(bx - Math.floor(rw / 2) + 5, GROUND_Y - rh - 3, rw - 11, 4);
      }
      ctx.fillStyle = rgbStr(snow);
      ctx.fillRect(bx - Math.floor(rw / 2) + 3, GROUND_Y - rh - (sz === 'large' ? 3 : 0), rw - 7, 2);
      ctx.fillStyle = '#dce8f2';
      ctx.fillRect(bx + 1, GROUND_Y - Math.floor(rh * 0.55), 2, 2);

      if (r.marked) {
        const bob = Math.round(Math.sin(w.elapsed * 6) * 1.5);
        ctx.fillStyle = '#f7d265';
        ctx.fillRect(bx - 3, GROUND_Y - rh - 10 + bob, 6, 6);
        ctx.fillStyle = '#5c3c10';
        ctx.fillRect(bx - 2, GROUND_Y - rh - 9 + bob, 4, 4);
        ctx.fillStyle = '#fff3b8';
        ctx.fillRect(bx - 1, GROUND_Y - rh - 8 + bob, 2, 2);

        if (r.mineProgress > 0) {
          const workers = w.villagers.filter((v) => v.role === 'builder' && v.targetId === r.id && Math.abs(v.x - r.x) < 28).length;
          ctx.fillStyle = 'rgba(10,14,20,0.82)';
          ctx.fillRect(bx - 13, GROUND_Y - rh - 17, 26, 4);
          ctx.fillStyle = '#a8c8e8';
          ctx.fillRect(bx - 12, GROUND_Y - rh - 16, Math.max(1, Math.round(24 * Math.min(1, r.mineProgress))), 2);
          if (workers > 1) {
            ctx.fillStyle = '#ffe58a';
            ctx.font = 'bold 6px "Silkscreen", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`x${workers}`, bx, GROUND_Y - rh - 19);
            ctx.textAlign = 'left';
          }
        }
      }
    }
  }

  private drawBerryBushes(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const bushes = w.berryBushes ?? [];
    if (bushes.length === 0) return;
    const isWinter = w.season === 'winter';

    for (const bush of bushes) {
      if (bush.berries <= 0) continue;
      const sx = Math.round(bush.x - camX);
      if (sx < -24 || sx > this.viewW + 24) continue;

      // Leafy berry bush mound
      ctx.fillStyle = isWinter ? '#2b4d44' : '#2d6e3e';
      ctx.fillRect(sx - 9, GROUND_Y - 7, 18, 7);
      ctx.fillStyle = isWinter ? '#3e6b5c' : '#459452';
      ctx.fillRect(sx - 7, GROUND_Y - 10, 14, 5);
      ctx.fillRect(sx - 4, GROUND_Y - 12, 8, 3);
      if (isWinter) {
        ctx.fillStyle = '#dceef8';
        ctx.fillRect(sx - 4, GROUND_Y - 12, 6, 2);
      }

      // Ripe berries (crimson/magenta pixel clusters)
      const berryOffsets = [
        [-6, -5],
        [-2, -9],
        [3, -6],
        [6, -4],
        [0, -4],
        [-4, -8],
      ];
      const count = Math.min(berryOffsets.length, bush.berries * 2);
      for (let i = 0; i < count; i++) {
        const [ox, oy] = berryOffsets[i];
        ctx.fillStyle = i % 2 === 0 ? '#e6395a' : '#ff7096';
        ctx.fillRect(sx + ox, GROUND_Y + oy, 2, 2);
      }

      // Marked with coin to forage
      if (bush.marked) {
        const bob = Math.round(Math.sin(w.elapsed * 6) * 1.5);
        ctx.fillStyle = '#f7d265';
        ctx.fillRect(sx - 3, GROUND_Y - 20 + bob, 6, 6);
        ctx.fillStyle = '#805212';
        ctx.fillRect(sx - 2, GROUND_Y - 19 + bob, 4, 4);
        ctx.fillStyle = '#fff3b8';
        ctx.fillRect(sx - 1, GROUND_Y - 18 + bob, 2, 2);

        if (bush.forageProgress > 0) {
          ctx.fillStyle = 'rgba(10,14,20,0.82)';
          ctx.fillRect(sx - 10, GROUND_Y - 27, 20, 3);
          ctx.fillStyle = '#ff6b8a';
          ctx.fillRect(sx - 9, GROUND_Y - 26, Math.max(1, Math.round(18 * Math.min(1, bush.forageProgress))), 1);
        }
      }
    }
  }

  private drawCamps(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const camp of w.camps) {
      const sx = Math.round(camp.x - camX);
      if (sx < -44 || sx > this.viewW + 44) continue;

      if (camp.isBrewery) {
        // Upgraded Nordic Brewery Tavern (attracts wanderers from both sides!)
        ctx.fillStyle = '#5c3c24';
        ctx.fillRect(sx - 18, GROUND_Y - 20, 36, 20);
        ctx.fillStyle = '#3d2717';
        ctx.fillRect(sx - 18, GROUND_Y - 20, 3, 20);
        ctx.fillRect(sx + 15, GROUND_Y - 20, 3, 20);
        // Gabled tavern roof
        ctx.fillStyle = '#36414f';
        ctx.beginPath();
        ctx.moveTo(sx - 22, GROUND_Y - 19);
        ctx.lineTo(sx, GROUND_Y - 32);
        ctx.lineTo(sx + 22, GROUND_Y - 19);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#d9a738';
        ctx.fillRect(sx - 20, GROUND_Y - 20, 40, 2);
        // Warm doorway & glowing tavern window
        ctx.fillStyle = '#241710';
        ctx.fillRect(sx - 11, GROUND_Y - 12, 7, 12);
        ctx.fillStyle = '#ffae42';
        ctx.fillRect(sx + 2, GROUND_Y - 15, 9, 6);
        ctx.fillStyle = '#4a311f';
        ctx.fillRect(sx + 6, GROUND_Y - 15, 1, 6);
        // Oak beer barrel outside
        ctx.fillStyle = '#7a4f2d';
        ctx.fillRect(sx - 23, GROUND_Y - 8, 6, 8);
        ctx.fillStyle = '#3d4754';
        ctx.fillRect(sx - 23, GROUND_Y - 6, 6, 1);
        ctx.fillRect(sx - 23, GROUND_Y - 3, 6, 1);

        // Beer Mug sign on gable
        ctx.fillStyle = '#f5b82e';
        ctx.fillRect(sx - 2, GROUND_Y - 28, 4, 5);
        ctx.fillStyle = '#fff9e6';
        ctx.fillRect(sx - 2, GROUND_Y - 29, 4, 2);

        // Stocked Golden Beer Mugs (0..4) displayed cleanly above bar counter!
        const beers = camp.beerStock ?? 0;
        for (let b = 0; b < 4; b++) {
          const mx = sx - 11 + b * 6;
          const my = GROUND_Y - 38;
          if (b < beers) {
            ctx.fillStyle = '#f5b82e';
            ctx.fillRect(mx, my + 1, 4, 5);
            ctx.fillStyle = '#fff9e6';
            ctx.fillRect(mx, my, 4, 2);
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.fillRect(mx, my + 1, 4, 5);
          }
        }
        continue;
      }

      // Standard Vagrant Camp
      ctx.fillStyle = '#5c4638';
      ctx.beginPath();
      ctx.moveTo(sx - 18, GROUND_Y);
      ctx.lineTo(sx - 6, GROUND_Y - 18);
      ctx.lineTo(sx + 6, GROUND_Y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#36271f';
      ctx.fillRect(sx - 8, GROUND_Y - 8, 4, 8);

      ctx.fillStyle = '#47362b';
      ctx.fillRect(sx + 8, GROUND_Y - 2, 8, 2);
      const flick = Math.floor(w.elapsed * 10) % 2;
      ctx.fillStyle = '#ff7d29';
      ctx.fillRect(sx + 10, GROUND_Y - 6 - flick, 4, 4 + flick);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx + 11, GROUND_Y - 5, 2, 3);

      // Subtle barrel hint on Brewery-eligible first camp of each side
      if (camp.isBrewerySite) {
        ctx.fillStyle = '#7a4f2d';
        ctx.fillRect(sx - 22, GROUND_Y - 6, 5, 6);
        ctx.fillStyle = '#4c5764';
        ctx.fillRect(sx - 22, GROUND_Y - 4, 5, 1);
      }

      if (camp.breweryUnderConstruction) {
        const prog = Math.min(1, camp.breweryBuildProgress ?? 0);
        ctx.fillStyle = 'rgba(10,14,20,0.82)';
        ctx.fillRect(sx - 14, GROUND_Y - 26, 28, 4);
        ctx.fillStyle = '#f5c469';
        ctx.fillRect(sx - 13, GROUND_Y - 25, Math.max(1, Math.round(26 * prog)), 2);
      }
    }
  }

  private drawChests(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const chest of w.chests) {
      const sx = Math.round(chest.x - camX);
      if (sx < -24 || sx > this.viewW + 24) continue;

      ctx.fillStyle = '#5c3b21';
      ctx.fillRect(sx - 7, GROUND_Y - 9, 14, 9);
      ctx.fillStyle = '#d9a738';
      ctx.fillRect(sx - 7, GROUND_Y - 6, 14, 2);
      ctx.fillRect(sx - 1, GROUND_Y - 7, 2, 4);

      if (!chest.opened) {
        ctx.fillStyle = '#7a4f2d';
        ctx.fillRect(sx - 8, GROUND_Y - 11, 16, 3);
        if (Math.floor(w.elapsed * 3 + chest.id) % 3 === 0) {
          ctx.fillStyle = '#fff4b8';
          ctx.fillRect(sx + 3, GROUND_Y - 12, 2, 2);
        }
      } else {
        ctx.fillStyle = '#241810';
        ctx.fillRect(sx - 6, GROUND_Y - 10, 12, 3);
      }
    }
  }

  private drawYggdrasil(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const ygg = w.yggdrasilTree;
    if (!ygg) return;
    const shakeX = ygg.hitShake > 0 ? Math.round(Math.sin(w.elapsed * 55) * 2) : 0;
    const sx = Math.round(ygg.x - camX) + shakeX;
    if (sx < -120 || sx > this.viewW + 120) return;

    const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * 2.6);

    ctx.save();
    // Ethereal golden-emerald sacred aura behind the World Tree
    const aura = ctx.createRadialGradient(sx, GROUND_Y - 70, 12, sx, GROUND_Y - 70, 74);
    aura.addColorStop(0, `rgba(126, 255, 168, ${(0.24 * pulse).toFixed(2)})`);
    aura.addColorStop(0.55, `rgba(255, 224, 110, ${(0.12 * pulse).toFixed(2)})`);
    aura.addColorStop(1, 'rgba(20, 60, 40, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(sx - 76, GROUND_Y - 146, 152, 146);

    // Massive spreading gnarled ancient roots
    ctx.fillStyle = '#3b2517';
    ctx.fillRect(sx - 34, GROUND_Y - 8, 68, 8);
    ctx.fillRect(sx - 26, GROUND_Y - 16, 52, 10);
    ctx.fillStyle = '#523420';
    ctx.fillRect(sx - 20, GROUND_Y - 22, 40, 10);

    // Colossal ancient trunk rising toward the heavens
    ctx.fillStyle = '#472d1c';
    ctx.fillRect(sx - 16, GROUND_Y - 82, 32, 66);
    ctx.fillStyle = '#5e3c25';
    ctx.fillRect(sx - 12, GROUND_Y - 86, 24, 68);
    ctx.fillStyle = '#754c30';
    ctx.fillRect(sx - 5, GROUND_Y - 82, 7, 62);

    // Glowing Golden-Emerald Runes carved along Yggdrasil's trunk!
    ctx.fillStyle = '#7eff9e';
    ctx.fillRect(sx - 2, GROUND_Y - 66, 4, 2);
    ctx.fillRect(sx - 1, GROUND_Y - 64, 2, 14);
    ctx.fillRect(sx - 4, GROUND_Y - 58, 8, 2);
    ctx.fillStyle = '#ffe58a';
    ctx.fillRect(sx - 1, GROUND_Y - 46, 2, 12);
    ctx.fillRect(sx - 4, GROUND_Y - 40, 8, 2);

    // Thick outstretched upper boughs
    ctx.fillStyle = '#472d1c';
    ctx.fillRect(sx - 38, GROUND_Y - 88, 76, 8);
    ctx.fillRect(sx - 28, GROUND_Y - 102, 56, 8);

    // Monumental layered sacred emerald-teal & golden foliage canopy
    const canopyLayers = [
      { ox: -48, oy: -96, w: 96, h: 24, col: '#184a36' },
      { ox: -42, oy: -112, w: 84, h: 24, col: '#1f6144' },
      { ox: -32, oy: -124, w: 64, h: 20, col: '#2d7d56' },
      { ox: -20, oy: -132, w: 40, h: 14, col: '#47a872' },
    ];
    for (const c of canopyLayers) {
      ctx.fillStyle = c.col;
      ctx.fillRect(sx + c.ox, GROUND_Y + c.oy, c.w, c.h);
    }

    // Luminescent hanging golden leaves & rising spirit motes
    for (let i = 0; i < 9; i++) {
      const lx = sx - 36 + i * 9;
      const sway = Math.round(Math.sin(w.elapsed * 2.2 + i) * 1.5);
      ctx.fillStyle = i % 2 === 0 ? '#7eff9e' : '#ffe58a';
      ctx.fillRect(lx + sway, GROUND_Y - 76 + (i % 3) * 5, 2, 6);
    }

    // Pure visual Yggdrasil (no floating text plate; Spirit Advisor explains when nearby)

    // Harvest progress bar when Builders are gathering Sacred Wood
    if (ygg.marked) {
      const barW = 42;
      ctx.fillStyle = 'rgba(8, 14, 24, 0.88)';
      ctx.fillRect(sx - 21, GROUND_Y - 152, barW, 4);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(sx - 20, GROUND_Y - 151, Math.round((barW - 2) * Math.min(1, ygg.harvestProgress)), 2);
    }
    ctx.restore();
  }

  private drawStaffAltars(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1) return;
    for (const altar of w.staffAltars ?? []) {
      const sx = Math.round(altar.x - camX);
      if (sx < -36 || sx > this.viewW + 36) continue;
      const rec = ELEMENTAL_STAFF_RECIPES[altar.staffId];
      const stoneDef = ELEMENTAL_STONE_DEFS[rec.stoneKind];
      const floatY = Math.round(Math.sin(w.elapsed * 3.6 + altar.x) * 1.5);
      const isEquipped = w.monarchs.some((m) => m.weapon === altar.staffId);

      // Compact Carved Elemental Forge Pedestal
      ctx.fillStyle = '#2d3744';
      ctx.fillRect(sx - 9, GROUND_Y - 4, 18, 4);
      ctx.fillStyle = '#3f4d5e';
      ctx.fillRect(sx - 7, GROUND_Y - 11, 14, 7);
      ctx.fillStyle = altar.forged ? stoneDef.color : '#607185';
      ctx.fillRect(sx - 4, GROUND_Y - 9, 8, 2);

      // Subtle elemental aura & floating Elemental Staff above pedestal
      if (!isEquipped) {
        ctx.fillStyle = altar.forged ? `${stoneDef.color}3c` : `${stoneDef.color}1c`;
        ctx.beginPath();
        ctx.arc(sx, GROUND_Y - 22 + floatY, altar.forged ? 10 : 7, 0, Math.PI * 2);
        ctx.fill();

        // Sacred Yggdrasil wood staff shaft + glowing Red/Blue/Yellow crystal orb!
        ctx.fillStyle = altar.forged ? '#7a5229' : '#4f3a26';
        ctx.fillRect(sx - 1, GROUND_Y - 24 + floatY, 2, 12);
        ctx.fillStyle = altar.forged ? stoneDef.color : `${stoneDef.color}88`;
        ctx.fillRect(sx - 3, GROUND_Y - 29 + floatY, 6, 5);
        ctx.fillStyle = altar.forged ? '#ffffff' : stoneDef.highlight;
        ctx.fillRect(sx - 1, GROUND_Y - 28 + floatY, 2, 2);
      }

      // Pure visual staff pedestal (no text label)
    }
  }

  private drawMagicProjectiles(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const p of w.magicProjectiles ?? []) {
      const sx = Math.round(p.x - camX);
      const sy = Math.round(p.y);
      if (sx < -24 || sx > this.viewW + 24) continue;

      if (p.kind === 'fireball') {
        // Blazing Fireball with glowing halo & core
        ctx.fillStyle = 'rgba(255, 100, 30, 0.42)';
        ctx.beginPath();
        ctx.arc(sx, sy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff5824';
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe066';
        ctx.beginPath();
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      } else if (p.kind === 'ice_orb') {
        // Crystalline Frost Orb with icicle halo
        ctx.fillStyle = 'rgba(92, 232, 255, 0.4)';
        ctx.beginPath();
        ctx.arc(sx, sy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#36d8ff';
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e0fbff';
        ctx.fillRect(sx - 5, sy - 1, 10, 2);
        ctx.fillRect(sx - 1, sy - 5, 2, 10);
      } else {
        // Spinning lethal smaller Ice Crystal Flake/Shard!
        ctx.fillStyle = 'rgba(130, 240, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7ef2ff';
        ctx.fillRect(sx - 3, sy - 1, 6, 2);
        ctx.fillRect(sx - 1, sy - 3, 2, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      }
    }
  }

  private drawPortals(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const p of w.portals) {
      const shakeX = p.hitFlash > 0 && !p.destroyed ? Math.round(Math.sin(w.elapsed * 78 + p.id) * 1.5) : 0;
      const sx = Math.round(p.x - camX) + shakeX;
      if (sx < -48 || sx > this.viewW + 48) continue;

      if (p.destroyed) {
        // Collapsed portal stone ruins & scattered broken blocks
        ctx.fillStyle = '#252c38';
        ctx.fillRect(sx - 19, GROUND_Y - 5, 38, 5);
        ctx.fillStyle = '#3b4454';
        ctx.fillRect(sx - 17, GROUND_Y - 9, 10, 6);
        ctx.fillRect(sx + 7, GROUND_Y - 8, 11, 5);
        ctx.fillRect(sx - 6, GROUND_Y - 6, 12, 4);
        ctx.fillStyle = '#556275';
        ctx.fillRect(sx - 16, GROUND_Y - 9, 7, 2);
        ctx.fillRect(sx + 8, GROUND_Y - 8, 8, 2);
        ctx.fillRect(sx - 4, GROUND_Y - 6, 5, 1);
        ctx.fillStyle = '#2d3544';
        ctx.fillRect(sx - 23, GROUND_Y - 3, 4, 3);
        ctx.fillRect(sx + 19, GROUND_Y - 3, 4, 3);
        continue;
      }

      const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
      const dmgFrac = 1 - hpRatio;
      const pulseSpeed = 3.5 + dmgFrac * 5.5;
      const flicker = dmgFrac > 0.45 && Math.sin(w.elapsed * 26 + p.id) > 0.72 ? 0.55 : 1;
      const pulse = (0.65 + 0.35 * Math.sin(p.pulseTime * pulseSpeed)) * flicker;
      const stoneDef = p.elementalStone ? ELEMENTAL_STONE_DEFS[p.elementalStone] : null;
      const runeColor = stoneDef ? stoneDef.color : w.isBloodMoon ? '#ff5e6c' : '#6cf4ff';

      // Inner dark-energy vortex shrinks & destabilizes as the stone arch crumbles
      const vortexH = dmgFrac >= 0.82 ? 15 : dmgFrac >= 0.66 ? 22 : dmgFrac >= 0.48 ? 30 : 36;
      const vortexW = dmgFrac >= 0.82 ? 14 : dmgFrac >= 0.66 ? 18 : 22;
      ctx.fillStyle = `rgba(92, 42, 138, ${(0.55 * pulse).toFixed(2)})`;
      ctx.fillRect(sx - Math.floor(vortexW / 2), GROUND_Y - vortexH - 2, vortexW, vortexH);
      const innerH = Math.max(8, vortexH - 8);
      const innerW = Math.max(8, vortexW - 8);
      ctx.fillStyle = stoneDef ? `${stoneDef.color}77` : `rgba(82, 226, 255, ${(0.45 * pulse).toFixed(2)})`;
      ctx.fillRect(sx - Math.floor(innerW / 2), GROUND_Y - innerH - 4, innerW, innerH);
      const coreH = Math.max(5, Math.round(14 * (0.4 + 0.6 * hpRatio)));
      ctx.fillStyle = stoneDef ? stoneDef.highlight : '#d8fbff';
      ctx.fillRect(sx - 2, GROUND_Y - innerH - 1 + Math.round(Math.sin(p.pulseTime * 5) * 2), 4, coreH);

      // Stone architecture — progressively loses crown, lintel & pillar blocks as damage accumulates!
      const stoneMain = p.hitFlash > 0 ? '#ffffff' : '#2c3442';
      const stoneHi = p.hitFlash > 0 ? '#ffffff' : '#434f63';
      const stoneCrack = p.hitFlash > 0 ? '#dbe7f5' : '#11161f';

      // Pillar heights shorten progressively after 52% damage
      const leftPillarH = dmgFrac >= 0.82 ? 17 : dmgFrac >= 0.66 ? 28 : 40;
      const rightPillarH = dmgFrac >= 0.82 ? 14 : dmgFrac >= 0.66 ? 23 : dmgFrac >= 0.48 ? 35 : 40;

      // Left & right main stone pillars
      ctx.fillStyle = stoneMain;
      ctx.fillRect(sx - 18, GROUND_Y - leftPillarH, 7, leftPillarH);
      ctx.fillRect(sx + 11, GROUND_Y - rightPillarH, 7, rightPillarH);

      // Jagged chipped tops when pillars are snapped
      if (dmgFrac >= 0.66) {
        ctx.fillStyle = stoneHi;
        ctx.fillRect(sx - 17, GROUND_Y - leftPillarH - 2, 4, 2);
        ctx.fillRect(sx + 12, GROUND_Y - rightPillarH - 2, 4, 2);
      }

      // Upper lintel beam (breaks from right to center to fully collapsed)
      ctx.fillStyle = stoneMain;
      if (dmgFrac < 0.15) {
        // Intact full lintel + intact keystone crown
        ctx.fillRect(sx - 16, GROUND_Y - 46, 32, 8);
        ctx.fillRect(sx - 10, GROUND_Y - 50, 20, 4);
      } else if (dmgFrac < 0.30) {
        // Stage 1: right chunk of crown broken off, small notch on right lintel
        ctx.fillRect(sx - 16, GROUND_Y - 46, 28, 8);
        ctx.fillRect(sx + 12, GROUND_Y - 43, 4, 5);
        ctx.fillRect(sx - 10, GROUND_Y - 50, 13, 4);
      } else if (dmgFrac < 0.48) {
        // Stage 2: keystone crown gone, both outer corners of lintel chipped
        ctx.fillRect(sx - 14, GROUND_Y - 46, 26, 7);
        ctx.fillRect(sx - 16, GROUND_Y - 42, 4, 4);
        ctx.fillRect(sx + 12, GROUND_Y - 42, 3, 4);
      } else if (dmgFrac < 0.66) {
        // Stage 3: center lintel bridge collapsed — only jagged broken left & right overhangs remain!
        ctx.fillRect(sx - 16, GROUND_Y - 44, 12, 6);
        ctx.fillRect(sx - 4, GROUND_Y - 42, 3, 3);
        ctx.fillRect(sx + 6, GROUND_Y - 42, 10, 5);
      }

      // Chipped gouges & deep cracks carved into remaining pillars
      if (dmgFrac >= 0.15) {
        ctx.fillStyle = stoneCrack;
        // Crack on upper left pillar
        ctx.fillRect(sx - 15, GROUND_Y - Math.min(leftPillarH - 2, 36), 3, 1);
        ctx.fillRect(sx - 13, GROUND_Y - Math.min(leftPillarH - 3, 35), 2, 2);
      }
      if (dmgFrac >= 0.30) {
        // Chunk notched out of mid-right pillar & diagonal fissure
        ctx.fillStyle = stoneCrack;
        ctx.fillRect(sx + 15, GROUND_Y - Math.min(rightPillarH - 2, 26), 3, 4);
        ctx.fillRect(sx - 18, GROUND_Y - Math.min(leftPillarH - 4, 24), 2, 3);
        ctx.fillStyle = runeColor;
        ctx.fillRect(sx - 14, GROUND_Y - Math.min(leftPillarH - 4, 34), 1, 3);
      }
      if (dmgFrac >= 0.48) {
        ctx.fillStyle = stoneCrack;
        ctx.fillRect(sx + 11, GROUND_Y - Math.min(rightPillarH - 3, 16), 4, 2);
        ctx.fillRect(sx - 16, GROUND_Y - Math.min(leftPillarH - 3, 14), 4, 2);
        ctx.fillStyle = runeColor;
        ctx.fillRect(sx + 12, GROUND_Y - Math.min(rightPillarH - 4, 15), 2, 1);
      }

      // Glowing runes (extinguish/break away as upper pillars crumble)
      ctx.fillStyle = runeColor;
      if (leftPillarH >= 32) ctx.fillRect(sx - 15, GROUND_Y - 30, 2, 5);
      if (leftPillarH >= 20) ctx.fillRect(sx - 15, GROUND_Y - 18, 2, 5);
      if (rightPillarH >= 32 && dmgFrac < 0.48) ctx.fillRect(sx + 13, GROUND_Y - 30, 2, 5);
      if (rightPillarH >= 20) ctx.fillRect(sx + 13, GROUND_Y - 18, 2, 5);

      // Accumulating fallen stone rubble pile at the base as pieces break off!
      if (dmgFrac >= 0.15) {
        ctx.fillStyle = '#3b4454';
        ctx.fillRect(sx + 16, GROUND_Y - 3, 4, 3);
        ctx.fillStyle = '#56647a';
        ctx.fillRect(sx + 16, GROUND_Y - 3, 3, 1);
      }
      if (dmgFrac >= 0.30) {
        ctx.fillStyle = '#2d3544';
        ctx.fillRect(sx - 21, GROUND_Y - 4, 5, 4);
        ctx.fillStyle = '#56647a';
        ctx.fillRect(sx - 20, GROUND_Y - 4, 3, 1);
      }
      if (dmgFrac >= 0.48) {
        ctx.fillStyle = '#3b4454';
        ctx.fillRect(sx - 9, GROUND_Y - 3, 5, 3);
        ctx.fillRect(sx + 5, GROUND_Y - 4, 6, 4);
        ctx.fillStyle = '#606f85';
        ctx.fillRect(sx + 6, GROUND_Y - 4, 4, 1);
      }
      if (dmgFrac >= 0.66) {
        ctx.fillStyle = '#2c3442';
        ctx.fillRect(sx - 14, GROUND_Y - 6, 7, 6);
        ctx.fillRect(sx + 14, GROUND_Y - 6, 8, 6);
        ctx.fillStyle = '#5c6b82';
        ctx.fillRect(sx - 13, GROUND_Y - 6, 5, 1);
        ctx.fillRect(sx + 15, GROUND_Y - 6, 5, 1);
      }
      if (dmgFrac >= 0.82) {
        ctx.fillStyle = '#3b4454';
        ctx.fillRect(sx - 4, GROUND_Y - 5, 8, 5);
        ctx.fillRect(sx - 24, GROUND_Y - 3, 4, 3);
        ctx.fillRect(sx + 21, GROUND_Y - 3, 4, 3);
      }

      // FLOATING ELEMENTAL STONE hovering above the 3 special Portals (Red Fire, Blue Ice, Yellow Thunder!)
      if (stoneDef) {
        const bob = Math.round(Math.sin(w.elapsed * 3.6 + p.id) * 3);
        const stoneY = GROUND_Y - 68 + bob;

        // Radiant colored halo
        ctx.fillStyle = `${stoneDef.color}48`;
        ctx.beginPath();
        ctx.arc(sx, stoneY, Math.round(12 + pulse * 4), 0, Math.PI * 2);
        ctx.fill();

        // Faceted Diamond Elemental Stone sprite
        ctx.fillStyle = stoneDef.color;
        ctx.beginPath();
        ctx.moveTo(sx, stoneY - 9);
        ctx.lineTo(sx + 7, stoneY);
        ctx.lineTo(sx, stoneY + 9);
        ctx.lineTo(sx - 7, stoneY);
        ctx.closePath();
        ctx.fill();

        // Bright inner highlight facet
        ctx.fillStyle = stoneDef.highlight;
        ctx.beginPath();
        ctx.moveTo(sx, stoneY - 6);
        ctx.lineTo(sx + 3, stoneY - 1);
        ctx.lineTo(sx, stoneY + 3);
        ctx.lineTo(sx - 3, stoneY - 1);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, stoneY - 4, 2, 2);

        // Orbiting elemental sparkles
        const orbX = sx + Math.round(Math.cos(w.elapsed * 4.5) * 11);
        const orbY = stoneY + Math.round(Math.sin(w.elapsed * 4.5) * 5);
        ctx.fillStyle = stoneDef.highlight;
        ctx.fillRect(orbX, orbY, 2, 2);

        // Pure visual floating elemental stone (no text plate)
      }

      // Live HP bar when portal is taking damage from an Assault Company!
      if (p.hp < p.maxHp) {
        const pct = Math.max(0, p.hp / Math.max(1, p.maxHp));
        ctx.fillStyle = 'rgba(8, 14, 24, 0.88)';
        ctx.fillRect(sx - 16, GROUND_Y - 56, 32, 4);
        ctx.fillStyle = stoneDef ? stoneDef.color : '#ff5e6c';
        ctx.fillRect(sx - 15, GROUND_Y - 55, Math.round(30 * pct), 2);
      }

      // Subtle pulsing crossed-sword assault icon when troops are marching to attack this portal
      const assaultingHere = w.villagers.some((v) => v.assaultPortalId === p.id);
      if (assaultingHere) {
        const bob = Math.round(Math.sin(w.elapsed * 6.5) * 1.5);
        const iy = (stoneDef ? GROUND_Y - 86 : GROUND_Y - 64) + bob;
        ctx.fillStyle = '#ffe066';
        for (let step = 0; step < 5; step++) {
          ctx.fillRect(sx - 3 + step, iy - 3 + step, 2, 1);
          ctx.fillRect(sx + 2 - step, iy - 3 + step, 2, 1);
        }
        ctx.fillStyle = '#ff6b78';
        ctx.fillRect(sx - 1, iy - 1, 2, 2);
      }

      // Clicking any intact portal orders 2 of each combat class from its side to attack!
      if (w.mode === 'playing') {
        this.addHit(`portal_attack_${p.id}`, sx - 24, GROUND_Y - 54 + this.worldOffsetY, 48, 58);
      }
    }
  }

  private drawBackgroundFences(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    camX: number,
    nightFactor: number
  ): void {
    const lvl = w.hall.level;
    const isBuilding = !!w.hall.underConstruction;
    if (lvl < 1 && !isBuilding) return;

    const cxWorld = w.hall.x;

    // Extend background fence independently per side all the way to the protection walls!
    const getSideFenceSpan = (side: -1 | 1): number => {
      const sideWalls = w.walls.filter((wall) => wall.side === side);
      const inner = sideWalls.find((wall) => wall.tier === 'inner');
      const outer = sideWalls.find((wall) => wall.tier === 'outer');
      const innerDist = inner ? Math.max(120, Math.abs(inner.x - cxWorld) - 6) : 406;
      const outerDist = outer ? Math.max(innerDist, Math.abs(outer.x - cxWorld) - 6) : 874;

      if (outer && outer.level > 0 && !outer.destroyed) {
        return outerDist;
      }
      if (outer && outer.underConstruction && outer.level === 0) {
        const p = Math.max(0, Math.min(1, outer.buildProgress ?? 0));
        return Math.round(innerDist + (outerDist - innerDist) * p);
      }
      return innerDist;
    };

    const leftSpan = getSideFenceSpan(-1);
    const rightSpan = getSideFenceSpan(1);

    const heightForLevel = (level: number): number => {
      if (level <= 1) return 10;
      if (level === 2) return 14;
      if (level === 3) return 17;
      return Math.min(25, 18 + Math.floor((level - 3) * 1.1));
    };

    const drawFenceBand = (
      spanL: number,
      spanR: number,
      level: number,
      pal: ReturnType<typeof getTierMaterialPalette>,
      alpha = 1
    ) => {
      if ((spanL <= 10 && spanR <= 10) || level <= 0) return;
      const leftWorld = cxWorld - spanL;
      const rightWorld = cxWorld + spanR;
      const leftSX = Math.max(-24, Math.round(leftWorld - camX));
      const rightSX = Math.min(this.viewW + 24, Math.round(rightWorld - camX));
      if (rightSX <= leftSX) return;

      const h = heightForLevel(level);
      const yTop = GROUND_Y - h;

      ctx.save();
      ctx.globalAlpha = alpha;

      if (level === 1) {
        // Lv 1: Rustic wooden post-and-rail farmstead fence
        const railY1 = GROUND_Y - 7;
        const railY2 = GROUND_Y - 3;
        ctx.fillStyle = pal.dark;
        ctx.fillRect(leftSX, railY1, rightSX - leftSX, 2);
        ctx.fillRect(leftSX, railY2, rightSX - leftSX, 2);
        ctx.fillStyle = pal.body;
        ctx.fillRect(leftSX, railY1, rightSX - leftSX, 1);

        const firstPost = Math.floor(leftWorld / 14) * 14;
        for (let wx = firstPost; wx <= rightWorld; wx += 14) {
          if (wx < leftWorld) continue;
          const px = Math.round(wx - camX);
          if (px < -8 || px > this.viewW + 8) continue;
          ctx.fillStyle = pal.dark;
          ctx.fillRect(px - 1, yTop, 3, h);
          ctx.fillStyle = pal.body;
          ctx.fillRect(px - 1, yTop, 2, h);
          ctx.fillStyle = pal.light;
          ctx.fillRect(px - 1, yTop, 1, 2);
        }
      } else if (level === 2) {
        // Lv 2: Full timber palisade fence with pointed oak stakes & crossbeams
        const firstStake = Math.floor(leftWorld / 6) * 6;
        for (let wx = firstStake; wx <= rightWorld; wx += 6) {
          if (wx < leftWorld) continue;
          const px = Math.round(wx - camX);
          if (px < -8 || px > this.viewW + 8) continue;
          const jitter = Math.abs(Math.floor(wx / 6)) % 2;
          const sh = h - jitter;
          ctx.fillStyle = pal.dark;
          ctx.fillRect(px, GROUND_Y - sh, 5, sh);
          ctx.fillStyle = pal.body;
          ctx.fillRect(px + 1, GROUND_Y - sh, 3, sh);
          ctx.fillStyle = pal.light;
          ctx.fillRect(px + 2, GROUND_Y - sh - 2, 1, 2);
        }
        // Horizontal wooden crossbeams & golden nail rivets
        ctx.fillStyle = pal.dark;
        ctx.fillRect(leftSX, GROUND_Y - h + 4, rightSX - leftSX, 2);
        ctx.fillRect(leftSX, GROUND_Y - 5, rightSX - leftSX, 2);
        ctx.fillStyle = pal.trim;
        ctx.fillRect(leftSX, GROUND_Y - h + 4, rightSX - leftSX, 1);

        // Occasional banner posts along the wooden palisade
        const firstPillar = Math.floor(leftWorld / 64) * 64;
        for (let wx = firstPillar; wx <= rightWorld; wx += 64) {
          if (wx < leftWorld || Math.abs(wx - cxWorld) < 52) continue;
          const px = Math.round(wx - camX);
          if (px < -10 || px > this.viewW + 10) continue;
          ctx.fillStyle = pal.dark;
          ctx.fillRect(px - 2, yTop - 4, 5, h + 4);
          ctx.fillStyle = pal.trim;
          ctx.fillRect(px - 2, yTop - 5, 5, 2);
          ctx.fillStyle = w.crest.primaryColor;
          ctx.fillRect(px - 1, yTop + 1, 3, 6);
        }
      } else {
        // Lv 3..10: Fortified curtain fence/parapet in Stone & Iron or Infused Kingdom Ore!
        // Subtle atmospheric depth wash so foreground structures pop cleanly
        ctx.fillStyle = pal.dark;
        ctx.fillRect(leftSX, yTop, rightSX - leftSX, h);
        ctx.fillStyle = pal.body;
        ctx.fillRect(leftSX, yTop + 1, rightSX - leftSX, h - 2);

        // Masonry brick courses
        ctx.fillStyle = pal.dark;
        for (let rowY = yTop + 5; rowY < GROUND_Y - 2; rowY += 5) {
          ctx.fillRect(leftSX, rowY, rightSX - leftSX, 1);
        }

        // Top parapet coping & ore/metal trim bands
        ctx.fillStyle = pal.light;
        ctx.fillRect(leftSX, yTop, rightSX - leftSX, 2);
        ctx.fillStyle = pal.trim;
        ctx.fillRect(leftSX, yTop + 3, rightSX - leftSX, 2);
        if (pal.hasOreGlow) {
          ctx.fillStyle = pal.glow;
          ctx.fillRect(leftSX, yTop + 3, rightSX - leftSX, 1);
          ctx.fillStyle = pal.trim;
          ctx.fillRect(leftSX, GROUND_Y - 4, rightSX - leftSX, 1);
        }

        // Crenellations (merlons) along top edge
        const merlonStep = 10;
        const firstMerlon = Math.floor(leftWorld / merlonStep) * merlonStep;
        for (let wx = firstMerlon; wx <= rightWorld - 4; wx += merlonStep) {
          if (wx < leftWorld) continue;
          const px = Math.round(wx - camX);
          if (px < -10 || px > this.viewW + 10) continue;
          ctx.fillStyle = pal.body;
          ctx.fillRect(px, yTop - 3, 6, 3);
          ctx.fillStyle = pal.light;
          ctx.fillRect(px, yTop - 3, 6, 1);
          if (pal.hasOreGlow && Math.abs(Math.floor(wx / merlonStep)) % 3 === 0) {
            ctx.fillStyle = pal.trim;
            ctx.fillRect(px + 2, yTop - 2, 2, 1);
          }
        }

        // Vertical fortified buttress piers + lanterns/runes every 56px
        const pillarStep = 56;
        const firstPier = Math.floor(leftWorld / pillarStep) * pillarStep;
        for (let wx = firstPier; wx <= rightWorld; wx += pillarStep) {
          if (wx < leftWorld || Math.abs(wx - cxWorld) < 56) continue;
          const px = Math.round(wx - camX);
          if (px < -12 || px > this.viewW + 12) continue;
          ctx.fillStyle = pal.dark;
          ctx.fillRect(px - 3, yTop - 5, 7, h + 5);
          ctx.fillStyle = pal.body;
          ctx.fillRect(px - 2, yTop - 4, 5, h + 4);
          ctx.fillStyle = pal.trim;
          ctx.fillRect(px - 3, yTop - 5, 7, 2);
          if (pal.hasOreGlow) {
            // Glowing infused ore rune inlay on pier
            ctx.fillStyle = pal.glow;
            ctx.fillRect(px - 1, yTop + 4, 3, 4);
          }
          // Warm or ore-tinted lantern atop pier (glows strongly at dusk/night)
          if (nightFactor > 0.15 || level >= 4) {
            const fl = Math.floor(w.elapsed * 7 + wx * 0.1) % 2;
            ctx.fillStyle = pal.hasOreGlow ? pal.glow : '#ffae42';
            ctx.fillRect(px - 1, yTop - 8 - fl, 3, 3 + fl);
            if (nightFactor > 0.25) {
              ctx.fillStyle = pal.hasOreGlow ? `${pal.trim}33` : 'rgba(255, 174, 66, 0.22)';
              ctx.fillRect(px - 5, yTop - 11, 11, 9);
            }
          }
        }
      }

      ctx.restore();
    };

    // 1. Render current Kingdom level's background fence reaching flush to each side's protection wall
    if (lvl >= 1) {
      const curPal = getTierMaterialPalette(lvl, w.hall.materialMetalId);
      drawFenceBand(leftSpan, rightSpan, lvl, curPal, 0.9);
    }

    // 2. While the Kingdom is upgrading, animate rising new fence material & wooden scaffolding up to the protection walls!
    if (isBuilding) {
      const targetLv = Math.max(lvl + 1, w.hall.targetLevel ?? lvl + 1);
      const prog = Math.max(0, Math.min(1, w.hall.buildProgress ?? 0));
      const nextPal = getTierMaterialPalette(targetLv, w.hall.targetMaterialMetalId);

      if (prog > 0.05) {
        drawFenceBand(
          Math.round(leftSpan * prog),
          Math.round(rightSpan * prog),
          targetLv,
          nextPal,
          0.35 + prog * 0.45
        );
      }

      // Timber scaffolding posts along the background fence up to the protection walls
      const leftWorld = cxWorld - leftSpan;
      const rightWorld = cxWorld + rightSpan;
      const scaffH = heightForLevel(targetLv) + 4;
      const firstScaff = Math.floor(leftWorld / 36) * 36;
      for (let wx = firstScaff; wx <= rightWorld; wx += 36) {
        if (wx < leftWorld || Math.abs(wx - cxWorld) < 52) continue;
        const px = Math.round(wx - camX);
        if (px < -10 || px > this.viewW + 10) continue;
        ctx.fillStyle = 'rgba(184, 138, 82, 0.72)';
        ctx.fillRect(px - 1, GROUND_Y - scaffH, 2, scaffH);
        ctx.fillRect(px - 5, GROUND_Y - Math.round(scaffH * 0.6), 10, 1);
      }
    }
  }

  private drawHall(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const sx = Math.round(w.hall.x - camX);
    if (sx < -110 || sx > this.viewW + 110) return;

    const lvl = w.hall.level;
    const isBuilding = !!w.hall.underConstruction;
    const prog = Math.max(0, Math.min(1, w.hall.buildProgress ?? 0));
    const targetLv = Math.max(lvl + 1, w.hall.targetLevel ?? lvl + 1);
    const primary = w.crest.primaryColor;
    const secondary = w.crest.secondaryColor;
    const pal = getTierMaterialPalette(lvl, w.hall.materialMetalId);

    if (lvl >= 1) {
      const wave = Math.round(Math.sin(w.elapsed * 4.5) * 1.5);
      const flagOffset = lvl >= 6 ? 48 : lvl >= 3 ? 42 : 36;
      for (const fx of [-flagOffset, flagOffset]) {
        ctx.fillStyle = pal.hasMetalTrim ? pal.trim : '#5e4633';
        ctx.fillRect(sx + fx, GROUND_Y - 34, 2, 34);
        ctx.fillStyle = primary;
        ctx.fillRect(sx + fx + 2, GROUND_Y - 33, 12, 8);
        ctx.fillRect(sx + fx + 12, GROUND_Y - 33 + wave, 4, 7);
        ctx.fillStyle = pal.hasOreGlow ? pal.glow : secondary;
        ctx.fillRect(sx + fx + 2, GROUND_Y - 30, 12, 2);
        ctx.fillRect(sx + fx + 6, GROUND_Y - 33, 2, 8);
      }
    }

    if (lvl >= 2) {
      const hallW = Math.min(92, 54 + (lvl - 2) * 5);
      const hallH = Math.min(58, 30 + (lvl - 2) * 3.5);
      const isAsgard = lvl >= 10;

      // Flanking Castle turrets from Lv 4+
      if (lvl >= 4) {
        const turretH = hallH + (lvl >= 7 ? 16 : 10);
        const turretW = 12;
        for (const side of [-1, 1]) {
          const tx = sx + side * Math.round(hallW / 2 + 2) - Math.floor(turretW / 2);
          ctx.fillStyle = pal.body;
          ctx.fillRect(tx, GROUND_Y - turretH, turretW, turretH);
          ctx.fillStyle = pal.dark;
          ctx.fillRect(tx, GROUND_Y - turretH, 2, turretH);
          ctx.fillStyle = pal.trim;
          ctx.fillRect(tx - 1, GROUND_Y - turretH - 3, turretW + 2, 3);
          for (let cx = 0; cx < turretW; cx += 4) {
            ctx.fillStyle = pal.light;
            ctx.fillRect(tx + cx, GROUND_Y - turretH - 6, 3, 3);
          }
          // Glowing turret window tinted by infused ore
          ctx.fillStyle = pal.glow;
          ctx.fillRect(tx + 4, GROUND_Y - turretH + 7, 4, 5);
          // Horizontal ore reinforcement band on turret
          ctx.fillStyle = pal.trim;
          ctx.fillRect(tx, GROUND_Y - Math.round(turretH * 0.45), turretW, 2);
        }
      }

      // Main keep body (colored by current Kingdom material / infused ore!)
      ctx.fillStyle = pal.body;
      ctx.fillRect(sx - hallW / 2, GROUND_Y - hallH, hallW, hallH);

      ctx.fillStyle = pal.dark;
      for (let bx = -hallW / 2 + 6; bx < hallW / 2; bx += 12) {
        ctx.fillRect(sx + bx, GROUND_Y - hallH, 2, hallH);
      }

      // Metal / ore masonry bands on keep body from Lv 3+
      if (pal.hasMetalTrim) {
        ctx.fillStyle = pal.trim;
        ctx.fillRect(sx - hallW / 2, GROUND_Y - Math.round(hallH * 0.42), hallW, 2);
        if (pal.hasOreGlow) {
          ctx.fillStyle = pal.glow;
          ctx.fillRect(sx - hallW / 2, GROUND_Y - Math.round(hallH * 0.42), hallW, 1);
          // Decorative vertical ore corner trims
          ctx.fillStyle = pal.trim;
          ctx.fillRect(sx - hallW / 2, GROUND_Y - hallH, 2, hallH);
          ctx.fillRect(sx + hallW / 2 - 2, GROUND_Y - hallH, 2, hallH);
        }
      }

      // Roof / Spire
      const roofPeak = 16 + Math.min(18, (lvl - 2) * 2.5);
      ctx.fillStyle = pal.roof;
      ctx.beginPath();
      ctx.moveTo(sx - hallW / 2 - 6, GROUND_Y - hallH + 4);
      ctx.lineTo(sx, GROUND_Y - hallH - roofPeak);
      ctx.lineTo(sx + hallW / 2 + 6, GROUND_Y - hallH + 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.hasOreGlow ? pal.trim : secondary;
      ctx.fillRect(sx - hallW / 2 - 4, GROUND_Y - hallH + 3, hallW + 8, 2);
      if (pal.hasOreGlow) {
        ctx.fillStyle = pal.glow;
        ctx.fillRect(sx - hallW / 2 - 4, GROUND_Y - hallH + 3, hallW + 8, 1);
      }

      // Snow or ore finial on roof peak
      ctx.fillStyle = pal.hasOreGlow ? pal.glow : '#d4e6f2';
      ctx.fillRect(sx - 6, GROUND_Y - hallH - roofPeak, 12, 3);
      if (lvl >= 6) {
        ctx.fillStyle = pal.trim;
        ctx.fillRect(sx - 1, GROUND_Y - hallH - roofPeak - (isAsgard ? 8 : 5), 2, isAsgard ? 8 : 5);
        ctx.fillStyle = isAsgard ? '#7ef5ff' : pal.glow;
        ctx.fillRect(sx - 2, GROUND_Y - hallH - roofPeak - (isAsgard ? 10 : 7), 4, 3);
      }

      // Banners & Emblem
      ctx.fillStyle = primary;
      ctx.fillRect(sx - 18, GROUND_Y - hallH + 6, 8, 15);
      ctx.fillRect(sx + 10, GROUND_Y - hallH + 6, 8, 15);
      ctx.fillStyle = secondary;
      ctx.fillRect(sx - 15, GROUND_Y - hallH + 6, 2, 13);
      ctx.fillRect(sx + 13, GROUND_Y - hallH + 6, 2, 13);

      drawShieldEmblem(ctx, w.crest, sx, GROUND_Y - hallH - 2, 7);

      // Warm castle entrance gate
      ctx.fillStyle = '#241710';
      ctx.fillRect(sx - 6, GROUND_Y - 16, 12, 16);
      ctx.fillStyle = pal.hasOreGlow ? pal.glow : '#ffae42';
      ctx.fillRect(sx - 4, GROUND_Y - 13, 8, 13);

      if (lvl >= 3) {
        for (const ox of [-26, 26]) {
          drawShieldEmblem(ctx, w.crest, sx + ox, GROUND_Y - hallH + 11, 4.5);
        }
      }
    }

    // Animated Intermediate Upgrade Stage while Builders construct the next Kingdom level!
    if (isBuilding) {
      const nextPal = getTierMaterialPalette(targetLv, w.hall.targetMaterialMetalId);
      const nextW = Math.min(92, 54 + Math.max(0, targetLv - 2) * 5);
      const nextH = Math.min(58, 30 + Math.max(0, targetLv - 2) * 3.5);
      const scaffHalfW = Math.round(nextW / 2 + 9);
      const scaffTopY = GROUND_Y - nextH - 8;

      // 1. Rising silhouette / masonry shell of the next Kingdom stage climbing with buildProgress
      const riseH = Math.max(6, Math.round(nextH * prog));
      ctx.save();
      ctx.globalAlpha = 0.28 + prog * 0.42;
      ctx.fillStyle = nextPal.body;
      ctx.fillRect(sx - Math.round(nextW / 2), GROUND_Y - riseH, nextW, riseH);
      ctx.fillStyle = nextPal.trim;
      ctx.fillRect(sx - Math.round(nextW / 2), GROUND_Y - riseH, nextW, 2);
      if (nextPal.hasOreGlow) {
        ctx.fillStyle = nextPal.glow;
        ctx.fillRect(sx - Math.round(nextW / 2), GROUND_Y - riseH, nextW, 1);
      }
      // Rising turret outlines for Lv 4+ upgrades
      if (targetLv >= 4) {
        const riseTurretH = Math.max(8, Math.round((nextH + 10) * prog));
        for (const side of [-1, 1]) {
          const tx = sx + side * Math.round(nextW / 2 + 2) - 6;
          ctx.fillStyle = nextPal.body;
          ctx.fillRect(tx, GROUND_Y - riseTurretH, 12, riseTurretH);
          ctx.fillStyle = nextPal.trim;
          ctx.fillRect(tx, GROUND_Y - riseTurretH, 12, 2);
        }
      }
      ctx.restore();

      // 2. Timber scaffolding frame (poles, plank walkways, cross-braces & builder ladder)
      ctx.fillStyle = '#7a542f';
      ctx.fillRect(sx - scaffHalfW, scaffTopY, 3, GROUND_Y - scaffTopY);
      ctx.fillRect(sx + scaffHalfW - 3, scaffTopY, 3, GROUND_Y - scaffTopY);
      ctx.fillRect(sx - Math.round(scaffHalfW * 0.48), scaffTopY + 6, 2, GROUND_Y - scaffTopY - 6);
      ctx.fillRect(sx + Math.round(scaffHalfW * 0.48) - 2, scaffTopY + 6, 2, GROUND_Y - scaffTopY - 6);

      // Horizontal scaffolding plank decks
      const deck1Y = GROUND_Y - Math.round(nextH * 0.42);
      const deck2Y = GROUND_Y - Math.round(nextH * 0.82);
      ctx.fillStyle = '#c4955c';
      ctx.fillRect(sx - scaffHalfW - 2, deck1Y, scaffHalfW * 2 + 4, 2);
      ctx.fillRect(sx - scaffHalfW - 2, deck2Y, scaffHalfW * 2 + 4, 2);
      ctx.fillStyle = '#8c6239';
      ctx.fillRect(sx - scaffHalfW - 2, deck1Y + 2, scaffHalfW * 2 + 4, 1);
      ctx.fillRect(sx - scaffHalfW - 2, deck2Y + 2, scaffHalfW * 2 + 4, 1);

      // Builder wooden ladder on left side of scaffolding
      const ladderX = sx - scaffHalfW + 5;
      ctx.fillStyle = '#b0824a';
      ctx.fillRect(ladderX, deck2Y, 1, GROUND_Y - deck2Y);
      ctx.fillRect(ladderX + 5, deck2Y, 1, GROUND_Y - deck2Y);
      for (let ry = deck2Y + 3; ry < GROUND_Y - 2; ry += 4) {
        ctx.fillRect(ladderX + 1, ry, 4, 1);
      }

      // 3. Animated wooden crane boom & swinging pulley lifting a block of the new material!
      const craneBaseX = sx + scaffHalfW - 2;
      const craneTopY = scaffTopY - 12;
      ctx.fillStyle = '#8a5f36';
      ctx.fillRect(craneBaseX - 1, craneTopY, 3, 14);
      ctx.fillRect(craneBaseX - 16, craneTopY, 18, 2);
      ctx.fillStyle = '#d6b27c';
      ctx.fillRect(craneBaseX - 14, craneTopY + 1, 14, 1);

      const hoistSwing = Math.sin(w.elapsed * 3.4);
      const ropeLen = 10 + Math.round((1 - prog) * 10 + hoistSwing * 3);
      const ropeX = craneBaseX - 14 + Math.round(Math.sin(w.elapsed * 2.2));
      ctx.fillStyle = '#e0c99d';
      ctx.fillRect(ropeX, craneTopY + 2, 1, ropeLen);
      // Hoisted stone/ore block suspended on the crane rope
      ctx.fillStyle = nextPal.dark;
      ctx.fillRect(ropeX - 3, craneTopY + 2 + ropeLen, 7, 5);
      ctx.fillStyle = nextPal.trim;
      ctx.fillRect(ropeX - 2, craneTopY + 3 + ropeLen, 5, 3);
      if (nextPal.hasOreGlow) {
        ctx.fillStyle = nextPal.glow;
        ctx.fillRect(ropeX - 1, craneTopY + 3 + ropeLen, 3, 1);
      }

      // 4. Hammer-work shimmer pulses when builders are actively working at the Hall
      const pulse = Math.sin(w.elapsed * 9);
      if (pulse > 0.35) {
        ctx.fillStyle = nextPal.glow;
        ctx.fillRect(sx - Math.round(nextW * 0.25), GROUND_Y - riseH - 2, 3, 2);
        ctx.fillRect(sx + Math.round(nextW * 0.2), GROUND_Y - riseH - 1, 2, 2);
      }

      // 5. Crisp construction progress bar above the Hall scaffolding
      const barW = 44;
      const barX = Math.round(sx - barW / 2);
      const barY = scaffTopY - 16;
      ctx.fillStyle = 'rgba(8, 12, 20, 0.88)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, 6);
      ctx.fillStyle = '#242e3b';
      ctx.fillRect(barX, barY, barW, 4);
      ctx.fillStyle = nextPal.trim;
      ctx.fillRect(barX, barY, Math.round(barW * prog), 4);
      ctx.fillStyle = nextPal.glow;
      ctx.fillRect(barX, barY, Math.round(barW * prog), 1);
    }

    // Campfire pit
    ctx.fillStyle = '#5a6470';
    ctx.fillRect(sx - 10, GROUND_Y - 3, 20, 3);
    ctx.fillStyle = '#3b281c';
    ctx.fillRect(sx - 7, GROUND_Y - 5, 14, 3);

    if (lvl >= 1) {
      const f1 = Math.floor(w.elapsed * 12) % 3;
      const f2 = Math.floor(w.elapsed * 9 + 1) % 2;
      ctx.fillStyle = '#e85d1a';
      ctx.fillRect(sx - 5, GROUND_Y - 12 - f1, 10, 8 + f1);
      ctx.fillStyle = '#ffae33';
      ctx.fillRect(sx - 3, GROUND_Y - 10 - f2, 6, 6 + f2);
      ctx.fillStyle = '#fff2a6';
      ctx.fillRect(sx - 1, GROUND_Y - 8, 2, 4);

      // Pure visual castle architecture reflects level without floating text pills
    }

    if (w.hall.storedTaxCoins > 0) {
      const pile = Math.min(5, w.hall.storedTaxCoins);
      for (let i = 0; i < pile; i++) {
        ctx.fillStyle = '#f7d265';
        ctx.fillRect(sx + 14 + (i % 3) * 3, GROUND_Y - 3 - Math.floor(i / 3) * 3, 3, 3);
      }
    }
  }

  private drawBanker(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 2) return;

    // 1. Fixed wooden vault stand & coin stacks at w.banker.x
    const deskX = Math.round(w.banker.x - camX);
    if (deskX >= -32 && deskX <= this.viewW + 32) {
      ctx.fillStyle = '#4a311f';
      ctx.fillRect(deskX - 11, GROUND_Y - 10, 22, 10);
      ctx.fillStyle = '#d9a738';
      ctx.fillRect(deskX - 11, GROUND_Y - 10, 22, 2);
      ctx.fillRect(deskX - 1, GROUND_Y - 8, 2, 8);

      // Coin stacks proportional to balance
      const stacks = Math.min(5, Math.ceil(w.banker.balance / 10));
      for (let i = 0; i < stacks; i++) {
        ctx.fillStyle = '#f7d265';
        ctx.fillRect(deskX + 5 + (i % 2) * 3, GROUND_Y - 12 - Math.floor(i / 2) * 2, 2, 2);
      }
    }

    // 2. Banker NPC (stands behind desk when idle; walks to full farms every morning!)
    const walkWorldX = w.banker.walkX ?? w.banker.x;
    const bx = Math.round(walkWorldX - camX);
    if (bx < -24 || bx > this.viewW + 24) return;

    const isWalking = Math.abs(walkWorldX - w.banker.x) > 3 || (w.banker.phase && w.banker.phase !== 'idle');
    const anim = w.banker.animTime ?? w.elapsed * 2.5;
    const bob = isWalking ? Math.round(Math.abs(Math.sin(anim)) * 1.5) : Math.round(Math.sin(w.elapsed * 2.5) * 0.6);
    const stride = isWalking ? Math.round(Math.sin(anim) * 2) : 0;
    const face = w.banker.facing ?? 1;

    if (isWalking) {
      // Walking boots on the ground
      ctx.fillStyle = '#2b1e16';
      ctx.fillRect(bx - 2 + stride, GROUND_Y - 4, 2, 4);
      ctx.fillRect(bx + 1 - stride, GROUND_Y - 4, 2, 4);
    }

    const baseY = isWalking ? GROUND_Y - 4 : GROUND_Y - 10;
    ctx.fillStyle = '#2d4b3c';
    ctx.fillRect(bx - 3, baseY - 7 - bob, 6, 7);
    ctx.fillStyle = '#efc462';
    ctx.fillRect(bx - 3, baseY - 3 - bob, 6, 1);
    ctx.fillStyle = '#e5be9e';
    ctx.fillRect(bx - 2, baseY - 11 - bob, 4, 4);
    ctx.fillStyle = '#1f362b';
    ctx.fillRect(bx - 3, baseY - 13 - bob, 6, 2);

    // Golden coin pouch when carrying collected farm coins back to the Bank!
    if ((w.banker.carriedCoins ?? 0) > 0) {
      ctx.fillStyle = '#c48f29';
      ctx.fillRect(bx + face * 3, baseY - 6 - bob, 4, 4);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(bx + face * 3 + 1, baseY - 5 - bob, 2, 2);
    }
  }

  private drawForge(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1 || !w.forge) return;
    const sx = Math.round(w.forge.x - camX);
    if (sx < -36 || sx > this.viewW + 36) return;

    if (!w.forge.built) {
      // Unbuilt stone foundation + anvil site
      ctx.fillStyle = '#4c5764';
      ctx.fillRect(sx - 14, GROUND_Y - 5, 28, 5);
      ctx.fillStyle = '#6f7d8c';
      ctx.fillRect(sx - 10, GROUND_Y - 8, 20, 3);
      ctx.fillStyle = '#ff8f3b';
      ctx.fillRect(sx - 2, GROUND_Y - 7, 4, 2);
    } else {
      // Stone furnace + chimney + glowing hearth + iron anvil
      ctx.fillStyle = '#434d59';
      ctx.fillRect(sx - 13, GROUND_Y - 22, 18, 22);
      ctx.fillStyle = '#2e3640';
      ctx.fillRect(sx - 9, GROUND_Y - 30, 8, 10);
      ctx.fillStyle = '#5e6b7a';
      ctx.fillRect(sx - 15, GROUND_Y - 24, 22, 3);

      // Glowing furnace mouth
      const glow = Math.floor(w.elapsed * 10) % 2;
      ctx.fillStyle = w.forge.smelting ? '#ff6a1a' : '#c94c16';
      ctx.fillRect(sx - 9, GROUND_Y - 12, 10, 9);
      ctx.fillStyle = w.forge.smelting ? '#ffe066' : '#ff9b3d';
      ctx.fillRect(sx - 7, GROUND_Y - 10 - glow, 6, 5 + glow);

      // Anvil beside furnace
      ctx.fillStyle = '#8b99a8';
      ctx.fillRect(sx + 7, GROUND_Y - 9, 8, 3);
      ctx.fillRect(sx + 9, GROUND_Y - 6, 4, 6);
      ctx.fillStyle = '#cddbe8';
      ctx.fillRect(sx + 7, GROUND_Y - 9, 8, 1);

      if (w.forge.smelting) {
        ctx.fillStyle = 'rgba(10,14,20,0.85)';
        ctx.fillRect(sx - 13, GROUND_Y - 36, 26, 4);
        ctx.fillStyle = '#ff9b52';
        ctx.fillRect(sx - 12, GROUND_Y - 35, Math.max(1, Math.round(24 * w.forge.smeltProgress)), 2);
      }
    }

    if (w.forge.underConstruction) {
      ctx.fillStyle = 'rgba(10,14,20,0.82)';
      ctx.fillRect(sx - 12, GROUND_Y - 28, 24, 4);
      ctx.fillStyle = '#ff9b52';
      ctx.fillRect(sx - 11, GROUND_Y - 27, Math.round(22 * w.forge.buildProgress), 2);
    }
  }

  private drawWarehouses(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1 || !w.warehouses?.length) return;
    for (const wh of w.warehouses) {
      const sx = Math.round(wh.x - camX);
      if (sx < -36 || sx > this.viewW + 36) continue;

      const isPrecious = isPreciousMetalStorageKind(wh.kind);
      const curQty = isPreciousMetalStorageKind(wh.kind)
        ? w.resources.preciousOres?.[wh.kind] ?? 0
        : w.resources[wh.kind] ?? 0;
      const cap = Math.max(1, getResourceStorageCap(w, wh.kind));
      const fillFrac = Math.max(0, Math.min(1, curQty / cap));
      const isWood = wh.kind === 'wood';
      const isStone = wh.kind === 'stone';
      const isIron = wh.kind === 'iron';
      const accentObj = getStorageResourceAccent(wh.kind);
      const accent = accentObj.highlight;

      if (wh.level <= 0) {
        // Unbuilt storage plot: foundation pad + tiny stockpile + resource signpost
        ctx.fillStyle = isWood ? '#4e3522' : isStone ? '#47525e' : '#313d4d';
        ctx.fillRect(sx - 13, GROUND_Y - 4, 26, 4);
        ctx.fillStyle = isWood ? '#6e4c30' : isStone ? '#667585' : isPrecious ? accentObj.color : '#4a5a70';
        ctx.fillRect(sx - 11, GROUND_Y - 6, 22, 2);

        // Small wooden signpost displaying the warehouse's resource icon
        ctx.fillStyle = '#3b2516';
        ctx.fillRect(sx - 1, GROUND_Y - 17, 2, 13);
        ctx.fillStyle = '#5c3b22';
        ctx.fillRect(sx - 5, GROUND_Y - 22, 10, 8);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - 5 + 0.5, GROUND_Y - 22 + 0.5, 9, 7);
        this.drawMaterialIcon(ctx, wh.kind, sx - 3, GROUND_Y - 20);
      } else {
        // Built & upgradeable Nordic Storage Warehouse (Lv.1..5)
        const lv = wh.level;
        const bodyW = 22 + Math.min(4, lv - 1);
        const halfW = Math.floor(bodyW / 2);
        const bodyH = 14 + lv * 2;
        const topY = GROUND_Y - bodyH;

        // Main structure walls
        if (isWood) {
          ctx.fillStyle = '#5c3c24';
          ctx.fillRect(sx - halfW, topY, bodyW, bodyH);
          ctx.fillStyle = '#7a5232';
          ctx.fillRect(sx - halfW + 1, topY + 2, bodyW - 2, bodyH - 3);
        } else if (isStone) {
          ctx.fillStyle = '#4a5664';
          ctx.fillRect(sx - halfW, topY, bodyW, bodyH);
          ctx.fillStyle = '#687788';
          ctx.fillRect(sx - halfW + 1, topY + 2, bodyW - 2, bodyH - 3);
        } else {
          ctx.fillStyle = '#26303d';
          ctx.fillRect(sx - halfW, topY, bodyW, bodyH);
          ctx.fillStyle = isIron ? '#475970' : '#384659';
          ctx.fillRect(sx - halfW + 1, topY + 2, bodyW - 2, bodyH - 3);
          // Metallic rivets / ore trim on metal vault
          ctx.fillStyle = accent;
          ctx.fillRect(sx - halfW + 2, topY + 3, 1, 1);
          ctx.fillRect(sx + halfW - 3, topY + 3, 1, 1);
          if (isPrecious) {
            ctx.fillStyle = accentObj.color;
            ctx.fillRect(sx - halfW + 1, topY + 1, bodyW - 2, 1);
          }
        }

        // Open storage bay interior showing live stacked resources rising with fillFrac!
        const bayW = bodyW - 8;
        const bayH = Math.max(8, bodyH - 5);
        const bayX = sx - Math.floor(bayW / 2);
        const bayY = GROUND_Y - bayH;
        ctx.fillStyle = '#131922';
        ctx.fillRect(bayX, bayY, bayW, bayH);

        const pileRows = fillFrac > 0 ? Math.max(1, Math.round(fillFrac * Math.floor(bayH / 2.6))) : 0;
        for (let r = 0; r < pileRows; r++) {
          const ry = GROUND_Y - 3 - r * 3;
          if (ry < bayY) break;
          if (isWood) {
            // Stacked circular cut logs
            for (let lx = bayX + 1; lx < bayX + bayW - 2; lx += 4) {
              ctx.fillStyle = '#8a582e';
              ctx.fillRect(lx, ry, 3, 2);
              ctx.fillStyle = '#e8bc82';
              ctx.fillRect(lx + 1, ry, 1, 1);
            }
          } else if (isStone) {
            // Stacked quarried granite blocks
            for (let lx = bayX + 1; lx < bayX + bayW - 3; lx += 5) {
              ctx.fillStyle = '#8b9bab';
              ctx.fillRect(lx, ry, 4, 2);
              ctx.fillStyle = '#dce7f2';
              ctx.fillRect(lx, ry, 3, 1);
            }
          } else {
            // Stacked gleaming metal ingots (Iron or Precious Metal!)
            for (let lx = bayX + 1; lx < bayX + bayW - 3; lx += 5) {
              ctx.fillStyle = accentObj.color;
              ctx.fillRect(lx, ry, 4, 2);
              ctx.fillStyle = accentObj.highlight;
              ctx.fillRect(lx + 1, ry, 2, 1);
            }
          }
        }

        // Pitched Nordic roof
        const roofColor = isWood ? '#3d2515' : isStone ? '#333e4a' : '#1c2432';
        const roofTrim = lv >= 3 ? '#efc462' : accent;
        ctx.fillStyle = roofColor;
        ctx.fillRect(sx - halfW - 2, topY - 3, bodyW + 4, 4);
        ctx.fillRect(sx - halfW + 1, topY - 6, bodyW - 2, 3);
        ctx.fillRect(sx - halfW + 4, topY - 8, Math.max(6, bodyW - 8), 2);
        ctx.fillStyle = roofTrim;
        ctx.fillRect(sx - halfW - 2, topY, bodyW + 4, 1);

        // Resource emblem plaque mounted cleanly on the gable
        ctx.fillStyle = '#182230';
        ctx.fillRect(sx - 4, topY - 7, 8, 7);
        this.drawMaterialIcon(ctx, wh.kind, sx - 3, topY - 6);

        // Tiny gold level pips on roof edge (1..5)
        for (let i = 0; i < lv; i++) {
          const px = sx - Math.floor((lv * 3 - 1) / 2) + i * 3;
          ctx.fillStyle = '#ffe066';
          ctx.fillRect(px, topY - 10, 2, 1);
        }

        // Subtle base fill bar (turns warm amber when warehouse is full!)
        ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
        ctx.fillRect(sx - halfW + 1, GROUND_Y - 2, bodyW - 2, 2);
        ctx.fillStyle = fillFrac >= 0.99 ? '#ffba52' : accent;
        ctx.fillRect(sx - halfW + 1, GROUND_Y - 2, Math.round((bodyW - 2) * fillFrac), 2);
      }

      if (wh.underConstruction) {
        const barY = wh.level > 0 ? GROUND_Y - (14 + wh.level * 2) - 16 : GROUND_Y - 28;
        ctx.fillStyle = 'rgba(10,14,20,0.84)';
        ctx.fillRect(sx - 12, barY, 24, 4);
        ctx.fillStyle = accent;
        ctx.fillRect(sx - 11, barY + 1, Math.round(22 * wh.buildProgress), 2);
      }
    }
  }

  private drawIslandBuffs(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1 || !w.islandBuffs.length) return;
    for (const buff of w.islandBuffs) {
      const sx = Math.round(buff.x - camX);
      if (sx < -36 || sx > this.viewW + 36) continue;
      const isCon = buff.kind === 'construction';
      const accent = isCon ? '#7ef5ff' : '#ff9b52';
      const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * 3.5);

      if (buff.active) {
        ctx.fillStyle = isCon
          ? `rgba(126, 245, 255, ${(0.18 * pulse).toFixed(2)})`
          : `rgba(255, 155, 82, ${(0.2 * pulse).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, GROUND_Y - 18, 18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Carved stone pillar
      ctx.fillStyle = '#3b4654';
      ctx.fillRect(sx - 10, GROUND_Y - 4, 20, 4);
      ctx.fillStyle = '#4e5c6e';
      ctx.fillRect(sx - 6, GROUND_Y - 28, 12, 24);
      ctx.fillStyle = '#68788c';
      ctx.fillRect(sx - 5, GROUND_Y - 31, 10, 4);

      // Rune symbol
      ctx.fillStyle = buff.active ? accent : '#8da3b8';
      ctx.fillRect(sx - 2, GROUND_Y - 23, 4, 10);
      ctx.fillRect(sx - 4, GROUND_Y - 20, 8, 2);

      // Pure visual runic buff obelisk (glow & active rune signify status without text)
    }
  }

  private drawTowers(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1) return;
    for (const tw of w.towers) {
      const sx = Math.round(tw.x - camX);
      if (sx < -32 || sx > this.viewW + 32) continue;

      if (tw.destroyed) {
        ctx.fillStyle = '#4a3221';
        ctx.fillRect(sx - 7, GROUND_Y - 6, 5, 6);
        ctx.fillRect(sx + 2, GROUND_Y - 4, 5, 4);
        ctx.fillStyle = '#697482';
        ctx.fillRect(sx - 4, GROUND_Y - 3, 8, 3);
      } else if (tw.level === 0) {
        // Subtle tower plot marker
        ctx.fillStyle = '#4f4237';
        ctx.fillRect(sx - 7, GROUND_Y - 3, 14, 3);
        ctx.fillStyle = '#7a634c';
        ctx.fillRect(sx - 5, GROUND_Y - 6, 2, 4);
        ctx.fillRect(sx + 3, GROUND_Y - 6, 2, 4);
      } else {
        const h = getTowerHeight(tw.level);
        const pal = getTierMaterialPalette(tw.level);
        const bodyCol = tw.hitFlash > 0 ? '#ffffff' : pal.body;
        const darkCol = tw.hitFlash > 0 ? '#e8e8e8' : pal.dark;

        // Support stilts / stone shaft
        ctx.fillStyle = bodyCol;
        ctx.fillRect(sx - 7, GROUND_Y - h, 14, h);
        ctx.fillStyle = darkCol;
        ctx.fillRect(sx - 7, GROUND_Y - h, 2, h);
        ctx.fillRect(sx + 5, GROUND_Y - h, 2, h);

        if (pal.hasMetalTrim && tw.hitFlash <= 0) {
          ctx.fillStyle = pal.trim;
          ctx.fillRect(sx - 7, GROUND_Y - Math.floor(h * 0.48), 14, 2);
          if (pal.hasOreGlow) {
            ctx.fillStyle = pal.glow;
            ctx.fillRect(sx - 7, GROUND_Y - Math.floor(h * 0.48), 14, 1);
          }
        }

        // Platform deck & parapet
        ctx.fillStyle = pal.hasOreGlow ? pal.trim : darkCol;
        ctx.fillRect(sx - 10, GROUND_Y - h - 2, 20, 4);
        ctx.fillStyle = bodyCol;
        ctx.fillRect(sx - 10, GROUND_Y - h - 6, 3, 4);
        ctx.fillRect(sx + 7, GROUND_Y - h - 6, 3, 4);

        // Roof canopy on higher towers (Lv 4+)
        if (tw.level >= 4) {
          ctx.fillStyle = w.crest.primaryColor;
          ctx.fillRect(sx - 10, GROUND_Y - h - 20, 20, 3);
          ctx.fillStyle = pal.hasOreGlow ? pal.glow : w.crest.secondaryColor;
          ctx.fillRect(sx - 10, GROUND_Y - h - 18, 20, 1);
          ctx.fillStyle = darkCol;
          ctx.fillRect(sx - 9, GROUND_Y - h - 18, 2, 16);
          ctx.fillRect(sx + 7, GROUND_Y - h - 18, 2, 16);
        }

        // Proximity-only visual archer garrison icons (zero "T2 0/1" text!)
        const badgeY = GROUND_Y - h - (tw.level >= 4 ? 28 : 16);
        const localMon = this.getLocalMonarch(w);
        if (localMon && Math.abs(localMon.x - tw.x) <= 64) {
          const cap = getTowerArcherCap(tw.level);
          const occ = countArchersAssignedToTower(w, tw.id);
          const stepX = 8;
          const rowW = (cap - 1) * stepX;
          for (let i = 0; i < cap; i++) {
            const ix = Math.round(sx - rowW / 2 + i * stepX);
            const iy = Math.round(badgeY - 2);
            const occupied = i < occ;
            if (occupied) {
              ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
              ctx.fillRect(ix - 3, iy - 1, 7, 9);
              // Archer hood & feather
              ctx.fillStyle = '#4c8c58';
              ctx.fillRect(ix - 2, iy - 1, 4, 2);
              ctx.fillStyle = '#ffe066';
              ctx.fillRect(ix + 1, iy - 1, 1, 1);
              // Face
              ctx.fillStyle = '#f2caa0';
              ctx.fillRect(ix - 1, iy + 1, 3, 2);
              // Tunic + mini bow arc
              ctx.fillStyle = '#3b6e46';
              ctx.fillRect(ix - 2, iy + 3, 4, 4);
              ctx.fillStyle = '#d4a259';
              ctx.fillRect(ix + 2, iy + 2, 1, 4);
            } else {
              // Empty archer slot silhouette
              ctx.fillStyle = 'rgba(8, 12, 18, 0.48)';
              ctx.fillRect(ix - 3, iy - 1, 7, 9);
              ctx.fillStyle = 'rgba(210, 224, 238, 0.34)';
              ctx.fillRect(ix - 2, iy - 1, 4, 2);
              ctx.fillStyle = 'rgba(210, 224, 238, 0.22)';
              ctx.fillRect(ix - 1, iy + 1, 3, 2);
              ctx.fillRect(ix - 2, iy + 3, 4, 4);
              ctx.fillStyle = 'rgba(10, 16, 26, 0.65)';
              ctx.fillRect(ix, iy + 2, 1, 1);
              ctx.fillRect(ix - 1, iy + 4, 2, 2);
            }
          }
        }

        if (tw.hp < tw.maxHp) {
          const ratio = Math.max(0, tw.hp / tw.maxHp);
          ctx.fillStyle = 'rgba(10,14,20,0.75)';
          ctx.fillRect(sx - 10, badgeY - 6, 20, 3);
          ctx.fillStyle = ratio > 0.4 ? '#6fd48c' : '#ff5e6c';
          ctx.fillRect(sx - 9, badgeY - 5, Math.round(18 * ratio), 1);
        }
      }

      if (tw.underConstruction) {
        ctx.fillStyle = 'rgba(196, 152, 92, 0.75)';
        ctx.fillRect(sx - 10, GROUND_Y - 24, 2, 24);
        ctx.fillRect(sx + 8, GROUND_Y - 24, 2, 24);
        ctx.fillStyle = 'rgba(10,14,20,0.82)';
        ctx.fillRect(sx - 12, GROUND_Y - 31, 24, 4);
        ctx.fillStyle = '#efc462';
        ctx.fillRect(sx - 11, GROUND_Y - 30, Math.round(22 * tw.buildProgress), 2);
      }
    }
  }

  private drawShops(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.hall.level < 1) return;

    for (const shop of w.shops) {
      if (!isShopUnlocked(w, shop.kind)) continue;
      const sx = Math.round(shop.x - camX);
      if (sx < -32 || sx > this.viewW + 32) continue;

      const isPriorityShop = w.priorityShopKind === shop.kind;
      if (w.mode === 'playing') {
        this.addHit(`shop_prio_${shop.kind}`, sx - 15, GROUND_Y - 40 + this.worldOffsetY, 30, 42);
      }

      // Wooden signboard mounted above the tent with the respective tool pixel icon!
      const signX = sx - 8;
      const signY = GROUND_Y - 38;
      // Vertical wooden support posts connecting roof to signboard
      ctx.fillStyle = '#4e3524';
      ctx.fillRect(sx - 5, GROUND_Y - 27, 2, 4);
      ctx.fillRect(sx + 3, GROUND_Y - 27, 2, 4);
      // Wooden plaque border & oak plank fill (gold rim when prioritized!)
      ctx.fillStyle = isPriorityShop ? '#ffe066' : '#3b2414';
      ctx.fillRect(signX - 1, signY - 1, 18, 14);
      ctx.fillStyle = '#7c5230';
      ctx.fillRect(signX, signY, 16, 12);
      ctx.fillStyle = '#9c6c42';
      ctx.fillRect(signX, signY, 16, 2);
      ctx.fillStyle = '#5e3c20';
      ctx.fillRect(signX, signY + 10, 16, 2);
      // Tiny iron corner nails
      ctx.fillStyle = isPriorityShop ? '#fff6b8' : '#c8d4e0';
      ctx.fillRect(signX + 1, signY + 1, 1, 1);
      ctx.fillRect(signX + 14, signY + 1, 1, 1);
      // Respective tool pixel icon centered on the wooden sign
      this.drawPixelIcon(ctx, shop.kind, sx - 4, signY + 2);

      if (isPriorityShop) {
        this.drawPriorityDownArrow(ctx, w, sx, signY - 5);
      }

      // Tent wooden poles & clan-colored awning
      ctx.fillStyle = '#4e3524';
      ctx.fillRect(sx - 13, GROUND_Y - 22, 3, 22);
      ctx.fillRect(sx + 10, GROUND_Y - 22, 3, 22);
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(sx - 15, GROUND_Y - 24, 30, 4);
      ctx.fillStyle = w.crest.secondaryColor;
      ctx.fillRect(sx - 15, GROUND_Y - 21, 30, 1);
      ctx.fillStyle = '#cde0ed';
      ctx.fillRect(sx - 14, GROUND_Y - 25, 28, 1);

      ctx.fillStyle = '#2d2018';
      ctx.fillRect(sx - 11, GROUND_Y - 16, 22, 3);

      for (let i = 0; i < shop.stock; i++) {
        const tx = sx - 9 + i * 6;
        if (shop.kind === 'bow') {
          ctx.fillStyle = '#c48d4e';
          ctx.fillRect(tx, GROUND_Y - 15, 2, 10);
          ctx.fillStyle = '#e8e2d5';
          ctx.fillRect(tx + 2, GROUND_Y - 14, 1, 8);
        } else if (shop.kind === 'hammer') {
          ctx.fillStyle = '#9e7040';
          ctx.fillRect(tx + 1, GROUND_Y - 13, 2, 8);
          ctx.fillStyle = '#9aa8b8';
          ctx.fillRect(tx - 1, GROUND_Y - 16, 5, 3);
        } else if (shop.kind === 'sword') {
          ctx.fillStyle = '#c9d7e6';
          ctx.fillRect(tx + 1, GROUND_Y - 16, 2, 8);
          ctx.fillStyle = w.crest.secondaryColor;
          ctx.fillRect(tx, GROUND_Y - 9, 4, 2);
          ctx.fillStyle = '#6b472b';
          ctx.fillRect(tx + 1, GROUND_Y - 7, 2, 3);
        } else if (shop.kind === 'spear') {
          ctx.fillStyle = '#8a5d32';
          ctx.fillRect(tx + 1, GROUND_Y - 15, 1, 11);
          ctx.fillStyle = '#dce8f5';
          ctx.fillRect(tx, GROUND_Y - 18, 3, 4);
          ctx.fillStyle = '#ffe066';
          ctx.fillRect(tx + 1, GROUND_Y - 14, 1, 1);
        } else {
          ctx.fillStyle = '#8c6943';
          ctx.fillRect(tx, GROUND_Y - 11, 4, 5);
          ctx.fillStyle = '#7bd468';
          ctx.fillRect(tx + 1, GROUND_Y - 14, 2, 3);
        }
      }
    }
  }

  private drawFarms(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (!isFarmsUnlocked(w)) return;
    for (const farm of w.farms) {
      const sx = Math.round(farm.x - camX);
      if (sx < -44 || sx > this.viewW + 44) continue;

      if (farm.level === 0) {
        ctx.fillStyle = '#473628';
        ctx.fillRect(sx - 18, GROUND_Y - 2, 36, 3);
        ctx.fillStyle = '#6da658';
        ctx.fillRect(sx - 8, GROUND_Y - 5, 2, 3);
        ctx.fillRect(sx + 6, GROUND_Y - 5, 2, 3);
      } else {
        const span = Math.min(34, 18 + farm.level * 2);
        ctx.fillStyle = '#4a3524';
        ctx.fillRect(sx - span, GROUND_Y - 3, span * 2, 3);
        ctx.fillStyle = farm.level >= 5 ? '#6d7885' : '#6b4c32';
        ctx.fillRect(sx - span, GROUND_Y - 10, 2, 10);
        ctx.fillRect(sx + span - 2, GROUND_Y - 10, 2, 10);
        ctx.fillRect(sx - span, GROUND_Y - 7, span * 2, 2);

        if (w.season === 'winter') {
          // Dormant snow-dusted farmland in Winter (ZERO farm production!)
          ctx.fillStyle = '#c8deed';
          ctx.fillRect(sx - span + 2, GROUND_Y - 4, span * 2 - 4, 2);
        } else {
          const stalkH = Math.max(2, Math.round(3 + farm.cropProgress * 9));
          for (let bx = -span + 4; bx <= span - 6; bx += 4) {
            ctx.fillStyle =
              w.season === 'autumn'
                ? '#d49a42'
                : farm.cropProgress > 0.7
                  ? '#e6c050'
                  : '#73b359';
            ctx.fillRect(sx + bx, GROUND_Y - 3 - stalkH, 2, stalkH);
          }
        }

        if (farm.level >= 2) {
          const barnH = Math.min(24, 14 + farm.level);
          ctx.fillStyle = farm.level >= 6 ? '#53606e' : '#5c412c';
          ctx.fillRect(sx - 9, GROUND_Y - barnH - 3, 18, barnH);
          ctx.fillStyle = w.crest.primaryColor;
          ctx.fillRect(sx - 11, GROUND_Y - barnH - 6, 22, 4);
          if (farm.level >= 3) {
            ctx.fillStyle = w.crest.secondaryColor;
            ctx.fillRect(sx - 11, GROUND_Y - barnH - 7, 22, 1);
            ctx.fillStyle = '#ffae42';
            ctx.fillRect(sx - 2, GROUND_Y - 12, 4, 5);
          }
          // Grain silo at Lv 5+
          if (farm.level >= 5) {
            ctx.fillStyle = '#788694';
            ctx.fillRect(sx + 10, GROUND_Y - barnH - 4, 6, barnH + 1);
            ctx.fillStyle = '#efc462';
            ctx.fillRect(sx + 10, GROUND_Y - barnH - 6, 6, 2);
          }
        }

        // Proximity-only visual farmer occupancy icons (zero "F2 2/4" text!):
        // Filled colorful mini-farmers for occupied slots, translucent outline silhouettes for available slots!
        const localMon = this.getLocalMonarch(w);
        const nearFarm = Boolean(localMon && Math.abs(localMon.x - farm.x) <= 64);
        if (nearFarm) {
          const maxF = getFarmMaxFarmers(farm.level);
          const count = w.villagers.filter(
            (v) => v.role === 'producer' && v.assignedFarmId === farm.id && v.state !== 'embarked'
          ).length;
          const perRow = Math.min(6, maxF);
          const rows = Math.ceil(maxF / perRow);
          const iconStepX = 8;
          const iconStepY = 10;
          const baseTopY =
            (farm.level >= 2 ? GROUND_Y - Math.min(24, 14 + farm.level) - 18 : GROUND_Y - 26) -
            (rows - 1) * iconStepY;

          for (let i = 0; i < maxF; i++) {
            const row = Math.floor(i / perRow);
            const col = i % perRow;
            const colsInRow = row === rows - 1 ? maxF - row * perRow : perRow;
            const rowW = (colsInRow - 1) * iconStepX;
            const ix = Math.round(sx - rowW / 2 + col * iconStepX);
            const iy = Math.round(baseTopY + row * iconStepY);
            const occupied = i < count;

            if (occupied) {
              // Subtle dark backing for crisp readability over sky
              ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
              ctx.fillRect(ix - 3, iy - 1, 7, 9);
              // Straw hat
              ctx.fillStyle = '#e8c460';
              ctx.fillRect(ix - 2, iy, 5, 1);
              ctx.fillRect(ix - 1, iy - 1, 3, 1);
              // Head
              ctx.fillStyle = '#f2caa0';
              ctx.fillRect(ix - 1, iy + 1, 3, 2);
              // Green farmer tunic
              ctx.fillStyle = '#6fd678';
              ctx.fillRect(ix - 2, iy + 3, 5, 3);
              ctx.fillStyle = '#489950';
              ctx.fillRect(ix - 1, iy + 6, 1, 1);
              ctx.fillRect(ix + 1, iy + 6, 1, 1);
            } else {
              // Empty available slot silhouette (translucent hollow farmer)
              ctx.fillStyle = 'rgba(8, 12, 18, 0.48)';
              ctx.fillRect(ix - 3, iy - 1, 7, 9);
              ctx.fillStyle = 'rgba(210, 224, 238, 0.36)';
              ctx.fillRect(ix - 2, iy, 5, 1);
              ctx.fillRect(ix - 1, iy - 1, 3, 1);
              ctx.fillStyle = 'rgba(210, 224, 238, 0.22)';
              ctx.fillRect(ix - 1, iy + 1, 3, 2);
              ctx.fillRect(ix - 2, iy + 3, 5, 3);
              // Hollow inner cutout so empty slots are unmistakably distinct from occupied ones
              ctx.fillStyle = 'rgba(10, 16, 26, 0.65)';
              ctx.fillRect(ix, iy + 2, 1, 1);
              ctx.fillRect(ix - 1, iy + 4, 3, 1);
            }
          }
        }

        // Stored coins pile visual (grows up to full cap ready for Banker morning rounds!)
        if (farm.storedCoins > 0) {
          const cap = Math.max(1, getFarmStorageCap(farm.level));
          const ratio = Math.min(1, farm.storedCoins / cap);
          const coinsDraw = Math.max(1, Math.ceil(ratio * 4));
          for (let c = 0; c < coinsDraw; c++) {
            ctx.fillStyle = ratio >= 1 ? '#fff08a' : '#f7d265';
            ctx.fillRect(sx - 15 + (c % 2) * 3, GROUND_Y - 5 - Math.floor(c / 2) * 2, 2, 2);
          }
        }
      }

      if (farm.underConstruction) {
        ctx.fillStyle = 'rgba(10,14,20,0.8)';
        ctx.fillRect(sx - 12, GROUND_Y - 34, 24, 4);
        ctx.fillStyle = '#82e08a';
        ctx.fillRect(sx - 11, GROUND_Y - 33, Math.round(22 * farm.buildProgress), 2);
      }
    }
  }

  private drawBoatAndDock(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    // 1. Harbor Dock (Required on Islands 2..7 before sailing freely!)
    if (w.dock.required) {
      const dx = Math.round(w.dock.x - camX);
      if (dx > -48 && dx < this.viewW + 48) {
        if (!w.dock.built) {
          // Unbuilt dock pilings on the shore
          ctx.fillStyle = '#523b2a';
          ctx.fillRect(dx - 16, GROUND_Y - 8, 3, 12);
          ctx.fillRect(dx, GROUND_Y - 10, 3, 14);
          ctx.fillRect(dx + 14, GROUND_Y - 8, 3, 12);
          if (w.dock.coinsPaid > 0 || w.dock.underConstruction) {
            ctx.fillStyle = 'rgba(10,14,20,0.8)';
            ctx.fillRect(dx - 16, GROUND_Y - 18, 32, 4);
            ctx.fillStyle = '#efc462';
            ctx.fillRect(dx - 15, GROUND_Y - 17, Math.round(30 * w.dock.buildProgress), 2);
          }
        } else {
          // Completed Nordic Harbor Pier with lantern & clan flag!
          ctx.fillStyle = '#5c3f28';
          ctx.fillRect(dx - 20, GROUND_Y - 7, 40, 4);
          ctx.fillStyle = '#3d2818';
          ctx.fillRect(dx - 18, GROUND_Y - 3, 3, 9);
          ctx.fillRect(dx - 2, GROUND_Y - 3, 3, 9);
          ctx.fillRect(dx + 14, GROUND_Y - 3, 3, 9);
          // Pier lantern post
          ctx.fillStyle = '#4a3220';
          ctx.fillRect(dx + 14, GROUND_Y - 24, 2, 17);
          ctx.fillStyle = '#ffbe4f';
          ctx.fillRect(dx + 12, GROUND_Y - 22, 4, 4);
          ctx.fillStyle = w.crest.primaryColor;
          ctx.fillRect(dx - 18, GROUND_Y - 20, 10, 6);
          ctx.fillStyle = w.crest.secondaryColor;
          ctx.fillRect(dx - 18, GROUND_Y - 18, 10, 2);
        }
      }
    }

    // 2. Unbuilt Drakkar Viking Longship on shore (once built, drawFloatingBoat renders it in the fjord water!)
    const bx = Math.round(w.boat.x - camX);
    if (!w.boat.built && bx > -64 && bx < this.viewW + 64) {
      const prog = w.boat.buildProgress;
      // Hull on land while under construction
      ctx.fillStyle = '#4e331f';
      ctx.fillRect(bx - 22, GROUND_Y - 8, 44, 8);
      if (prog > 0.25) {
        ctx.fillStyle = '#6e492c';
        ctx.fillRect(bx - 26, GROUND_Y - 11, 52, 5);
        ctx.fillRect(bx - 29, GROUND_Y - 17, 4, 8);
        ctx.fillRect(bx + 25, GROUND_Y - 17, 4, 8);
      }
      if (prog > 0.6) {
        ctx.fillStyle = '#8c603a';
        ctx.fillRect(bx + 27, GROUND_Y - 22, 5, 6);
        ctx.fillStyle = w.crest.secondaryColor;
        ctx.fillRect(bx + 29, GROUND_Y - 21, 2, 2);
        ctx.fillStyle = '#4a311e';
        ctx.fillRect(bx - 1, GROUND_Y - 38, 3, 28);
      }
      if (w.boat.coinsPaid > 0 || w.boat.underConstruction) {
        ctx.fillStyle = 'rgba(10,14,20,0.82)';
        ctx.fillRect(bx - 18, GROUND_Y - 22, 36, 4);
        ctx.fillStyle = '#efc462';
        ctx.fillRect(bx - 17, GROUND_Y - 21, Math.round(34 * prog), 2);
      }
    }

    // 3. Ship Crew Bell (Sino — 1 coin to ring the brass bell & call up to 4 of each class!)
    if (w.boat.built && w.dock.built) {
      const bellX = Math.round(w.boat.bellX - camX);
      if (bellX > -28 && bellX < this.viewW + 28) {
        const ringT = w.boat.bellRingTimer ?? 0;
        const ringingNow = ringT > 0;
        const ringAmp = ringingNow ? Math.min(2.6, 0.8 + ringT * 1.4) : w.boat.bellRung ? 0.8 : 0;
        const swing = ringAmp > 0 ? Math.round(Math.sin(w.elapsed * (ringingNow ? 22 : 7)) * ringAmp) : 0;
        const clapperSwing = ringAmp > 0 ? Math.round(Math.sin(w.elapsed * (ringingNow ? 22 : 7) - 0.5) * (ringAmp + 0.8)) : 0;

        // Carved timber bell post, stone foot, top crossbeam & diagonal brace
        ctx.fillStyle = '#5c6a78';
        ctx.fillRect(bellX - 5, GROUND_Y - 3, 10, 3);
        ctx.fillStyle = '#3f2818';
        ctx.fillRect(bellX - 7, GROUND_Y - 29, 3, 27);
        ctx.fillRect(bellX - 8, GROUND_Y - 30, 17, 3);
        ctx.fillStyle = '#634127';
        ctx.fillRect(bellX - 6, GROUND_Y - 29, 1, 25);
        ctx.fillRect(bellX - 7, GROUND_Y - 30, 15, 1);
        // Diagonal brace
        ctx.fillStyle = '#4e3320';
        ctx.fillRect(bellX - 4, GROUND_Y - 27, 2, 2);
        ctx.fillRect(bellX - 3, GROUND_Y - 25, 2, 2);

        // Iron hanging ring & yoke
        const bx = bellX + 2 + swing;
        const by = GROUND_Y - 26;
        ctx.fillStyle = '#252e3a';
        ctx.fillRect(bx - 1, by - 1, 3, 2);

        // Classic flared brass/gold Ship Bell silhouette
        ctx.fillStyle = '#b87d14'; // Bronze outer outline / deep shade
        ctx.fillRect(bx - 2, by + 1, 5, 2);
        ctx.fillRect(bx - 4, by + 3, 9, 4);
        ctx.fillRect(bx - 5, by + 7, 11, 3);
        ctx.fillRect(bx - 6, by + 10, 13, 2);

        ctx.fillStyle = '#f5c742'; // Bright warm brass body
        ctx.fillRect(bx - 2, by + 1, 4, 2);
        ctx.fillRect(bx - 3, by + 3, 7, 4);
        ctx.fillRect(bx - 4, by + 7, 9, 3);
        ctx.fillRect(bx - 5, by + 10, 10, 2);

        ctx.fillStyle = '#fff5bd'; // Golden metallic specular gleam on left curve
        ctx.fillRect(bx - 2, by + 3, 2, 4);
        ctx.fillRect(bx - 3, by + 7, 2, 3);
        ctx.fillRect(bx - 4, by + 10, 3, 1);

        // Dark bell mouth underside & swinging brass clapper
        ctx.fillStyle = '#4f3309';
        ctx.fillRect(bx - 4, by + 12, 9, 1);
        ctx.fillStyle = '#ffe27a';
        ctx.fillRect(bx - 1 + clapperSwing, by + 12, 3, 2);

        // Animated golden acoustic sound-wave arcs while ringing!
        if (ringingNow) {
          const waveP = (w.elapsed * 3.2) % 1;
          const waveAlpha = Math.max(0, (1 - waveP) * Math.min(1, ringT));
          ctx.save();
          ctx.strokeStyle = `rgba(255, 232, 128, ${(waveAlpha * 0.9).toFixed(2)})`;
          ctx.lineWidth = 1.2;
          const rWave = 7 + waveP * 9;
          ctx.beginPath();
          ctx.arc(bx, by + 7, rWave, -0.55, 0.55);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bx, by + 7, rWave, Math.PI - 0.55, Math.PI + 0.55);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private drawFloatingBoat(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const bx = Math.round(w.boat.x - camX);
    if (bx < -72 || bx > this.viewW + 72) return;

    // Smooth launch drop into fjord water + gentle floating bob on the waves!
    const dropP = Math.max(0, Math.min(1, w.boat.waterDropProgress ?? 1));
    const easeDrop = dropP < 0.72 ? (dropP / 0.72) * (dropP / 0.72) : 1 + Math.sin(((dropP - 0.72) / 0.28) * Math.PI) * 0.12;
    const waveBob = dropP >= 0.85 ? Math.sin(w.elapsed * 2.6) * 1.6 : 0;
    const baseY = Math.round(GROUND_Y + easeDrop * 15 + waveBob);

    // Water shadow & floating foam ripples underneath the Drakkar
    if (dropP > 0.55) {
      ctx.fillStyle = 'rgba(8, 22, 36, 0.38)';
      ctx.fillRect(bx - 26, baseY, 52, 4);
      const rippleShift = Math.round(Math.sin(w.elapsed * 3.5) * 3);
      ctx.fillStyle = 'rgba(204, 238, 255, 0.58)';
      ctx.fillRect(bx - 29 + rippleShift, baseY - 1, 14, 1);
      ctx.fillRect(bx + 15 - rippleShift, baseY - 1, 14, 1);
      ctx.fillRect(bx - 18 - rippleShift, baseY + 2, 36, 1);
    }

    // Hull & curved Nordic prows
    ctx.fillStyle = '#4e331f';
    ctx.fillRect(bx - 22, baseY - 8, 44, 8);
    ctx.fillStyle = '#6e492c';
    ctx.fillRect(bx - 26, baseY - 11, 52, 5);
    ctx.fillRect(bx - 29, baseY - 17, 4, 8);
    ctx.fillRect(bx + 25, baseY - 17, 4, 8);

    // Dragon head prow + Mast
    ctx.fillStyle = '#8c603a';
    ctx.fillRect(bx + 27, baseY - 22, 5, 6);
    ctx.fillStyle = w.crest.secondaryColor;
    ctx.fillRect(bx + 29, baseY - 21, 2, 2);
    ctx.fillStyle = '#4a311e';
    ctx.fillRect(bx - 1, baseY - 38, 3, 28);

    // Striped Clan-Colored Viking Sail
    ctx.fillStyle = w.crest.primaryColor;
    ctx.fillRect(bx - 14, baseY - 35, 28, 18);
    ctx.fillStyle = w.crest.secondaryColor;
    for (let sx = -10; sx <= 10; sx += 8) {
      ctx.fillRect(bx + sx, baseY - 35, 3, 18);
    }

    // Mini shields lining the Drakkar hull
    for (let sx = -16; sx <= 16; sx += 8) {
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(bx + sx - 2, baseY - 11, 5, 5);
      ctx.fillStyle = w.crest.secondaryColor;
      ctx.fillRect(bx + sx - 1, baseY - 10, 3, 3);
    }

    // Visible embarked defenders standing on deck (archers & warriors who defend the boat!)
    if (w.boat.crewArchers > 0) {
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(bx - 16, baseY - 17, 4, 6);
      ctx.fillStyle = '#e5be9e';
      ctx.fillRect(bx - 15, baseY - 20, 3, 3);
      ctx.fillStyle = '#c48d4e';
      ctx.fillRect(bx - 18, baseY - 18, 2, 5);
    }
    if (w.boat.crewWarriors > 0) {
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(bx + 12, baseY - 17, 4, 6);
      ctx.fillStyle = '#9aa8b8';
      ctx.fillRect(bx + 12, baseY - 20, 4, 3);
      ctx.fillStyle = '#d4e2f0';
      ctx.fillRect(bx + 16, baseY - 20, 2, 6);
    }

    // Whenever the player passes by the built boat, show Bow, Sword, Hammer, Seed icons + count of each embarked worker!
    const localMonarch = this.getLocalMonarch(w);
    if (localMonarch && Math.abs(localMonarch.x - w.boat.x) < 68) {
      const crewItems: Array<{ kind: 'bow' | 'sword' | 'hammer' | 'seed'; count: number }> = [
        { kind: 'bow', count: w.boat.crewArchers },
        { kind: 'sword', count: w.boat.crewWarriors },
        { kind: 'hammer', count: w.boat.crewBuilders },
        { kind: 'seed', count: w.boat.crewProducers },
      ];
      const itemGap = 20;
      const totalW = (crewItems.length - 1) * itemGap + 14;
      const startX = Math.round(bx - totalW / 2);
      const rowY = baseY - 49;

      ctx.font = 'bold 7px "Silkscreen", monospace';
      ctx.textAlign = 'left';
      for (let i = 0; i < crewItems.length; i++) {
        const item = crewItems[i];
        const ix = startX + i * itemGap;
        this.drawPixelIcon(ctx, item.kind, ix, rowY);
        const countTxt = String(item.count);
        ctx.fillStyle = 'rgba(4, 8, 16, 0.85)';
        ctx.fillText(countTxt, ix + 10.5, rowY + 8);
        ctx.fillStyle = item.count > 0 ? '#ffe58a' : '#b8c8d8';
        ctx.fillText(countTxt, ix + 10, rowY + 7.5);
      }
    }
  }

  private drawShrinesAndPuzzle(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    // 1. Nordic God Shrine (Thor, Freya, Odin, Loki — 1 per island!)
    if (w.godShrine) {
      const sx = Math.round(w.godShrine.x - camX);
      if (sx > -64 && sx < this.viewW + 64) {
        const def = GOD_DEFS[w.godShrine.godId];
        const isActive = w.activeGod === w.godShrine.godId;
        const isRitual = Boolean(w.godShrine.ritualActive);
        const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * (isRitual ? 7.5 : 3.5));

        // Celestial Rapture Beam reaching down from the sky during Tribute Sacrifice Ritual!
        if (isRitual) {
          ctx.save();
          const beamW = Math.round(18 + Math.sin(w.elapsed * 9) * 3);
          const grad = ctx.createLinearGradient(sx, GROUND_Y - 190, sx, GROUND_Y);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
          grad.addColorStop(0.55, `${def.color}55`);
          grad.addColorStop(1, `${def.color}bb`);
          ctx.fillStyle = grad;
          ctx.fillRect(sx - Math.floor(beamW / 2), GROUND_Y - 190, beamW, 190);

          // Intense inner white rapture column
          ctx.fillStyle = `rgba(255, 252, 232, ${(0.35 + pulse * 0.25).toFixed(2)})`;
          ctx.fillRect(sx - 3, GROUND_Y - 190, 6, 190);

          // Rising celestial motes inside beam
          for (let i = 0; i < 6; i++) {
            const prog = ((w.elapsed * 0.9 + i * 0.17) % 1);
            const my = Math.round(GROUND_Y - 10 - prog * 165);
            const mx = sx + Math.round(Math.sin(w.elapsed * 5 + i * 2.1) * 6);
            ctx.fillStyle = i % 2 === 0 ? '#ffffff' : def.color;
            ctx.fillRect(mx, my, 2, 2);
          }
          ctx.restore();
        }

        // Sacred aura when blessed, unlocked, or ritual in progress
        if (w.godShrine.unlocked || isRitual) {
          ctx.fillStyle = isRitual
            ? `${def.color}48`
            : isActive
              ? `rgba(255, 224, 110, ${(0.22 * pulse).toFixed(2)})`
              : `rgba(126, 245, 255, ${(0.14 * pulse).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, GROUND_Y - 22, isRitual ? 28 : isActive ? 24 : 18, 0, Math.PI * 2);
          ctx.fill();
        }

        // Carved Nordic stone dais + standing monolith
        ctx.fillStyle = '#475261';
        ctx.fillRect(sx - 15, GROUND_Y - 5, 30, 5);
        ctx.fillStyle = '#5c697a';
        ctx.fillRect(sx - 11, GROUND_Y - 9, 22, 4);
        ctx.fillStyle = '#38424f';
        ctx.fillRect(sx - 8, GROUND_Y - 36, 16, 27);
        ctx.fillStyle = '#68778a';
        ctx.fillRect(sx - 6, GROUND_Y - 40, 12, 5);

        // Glowing God Rune Emblem
        ctx.fillStyle = w.godShrine.unlocked || isRitual ? def.color : '#8da3b8';
        ctx.fillRect(sx - 3, GROUND_Y - 30, 6, 12);
        ctx.fillStyle = isActive || isRitual ? '#ffffff' : '#182230';
        ctx.fillRect(sx - 1, GROUND_Y - 27, 2, 6);

        // Visual tribute progress orbs during active ritual (zero text labels!)
        if (isRitual) {
          const done = w.godShrine.tributeCompleted ?? 0;
          const need = w.godShrine.tributeNeeded ?? def.tributeCount;
          const step = 6;
          const startOrbX = Math.round(sx - ((need - 1) * step) / 2);
          for (let i = 0; i < need; i++) {
            const ox = startOrbX + i * step;
            ctx.fillStyle = 'rgba(8, 12, 18, 0.75)';
            ctx.fillRect(ox - 2, GROUND_Y - 50, 5, 5);
            ctx.fillStyle = i < done ? '#ffe58a' : 'rgba(255, 229, 138, 0.22)';
            ctx.fillRect(ox - 1, GROUND_Y - 49, 3, 3);
          }
        }
      }
    }

    // 2. Special Mount Shrine (1 per island 2..7!)
    if (w.mountShrine) {
      const sx = Math.round(w.mountShrine.x - camX);
      if (sx > -48 && sx < this.viewW + 48) {
        const def = MOUNT_DEFS[w.mountShrine.mountId];
        // Nordic wooden archway stable
        ctx.fillStyle = '#4f3622';
        ctx.fillRect(sx - 16, GROUND_Y - 28, 3, 28);
        ctx.fillRect(sx + 13, GROUND_Y - 28, 3, 28);
        ctx.fillStyle = '#3b4a5c';
        ctx.fillRect(sx - 19, GROUND_Y - 32, 38, 5);
        ctx.fillStyle = def.accentColor;
        ctx.fillRect(sx - 18, GROUND_Y - 28, 36, 2);

        // Mount emblem silhouette inside stable
        const bob = Math.round(Math.sin(w.elapsed * 3) * 1);
        ctx.fillStyle = w.mountShrine.unlocked ? def.accentColor : '#6e7f91';
        if (w.mountShrine.mountId === 'harpy') {
          ctx.fillRect(sx - 5, GROUND_Y - 15 + bob, 10, 6);
          ctx.fillRect(sx - 11, GROUND_Y - 18 + bob, 6, 4);
          ctx.fillRect(sx + 5, GROUND_Y - 18 + bob, 6, 4);
        } else if (w.mountShrine.mountId === 'bear') {
          ctx.fillRect(sx - 8, GROUND_Y - 15, 16, 9);
          ctx.fillRect(sx - 7, GROUND_Y - 6, 4, 6);
          ctx.fillRect(sx + 3, GROUND_Y - 6, 4, 6);
        } else {
          ctx.fillRect(sx - 7, GROUND_Y - 13, 14, 6);
          ctx.fillRect(sx - 6, GROUND_Y - 7, 2, 7);
          ctx.fillRect(sx + 4, GROUND_Y - 7, 2, 7);
          ctx.fillRect(sx + 4, GROUND_Y - 18, 4, 6);
        }

        // Pure visual mount archway (no text plate)
      }
    }

    // 3. Island Rune Puzzle (3 Standing Stones -> +2 Diamonds & +4 Gold!)
    if (w.puzzle) {
      const sx = Math.round(w.puzzle.x - camX);
      if (sx > -48 && sx < this.viewW + 48) {
        const offsets = [-13, 0, 13];
        const heights = [20, 26, 20];
        offsets.forEach((ox, idx) => {
          const lit = w.puzzle!.solved || idx < w.puzzle!.coinsPaid;
          const h = heights[idx];
          ctx.fillStyle = '#333e4d';
          ctx.fillRect(sx + ox - 4, GROUND_Y - h, 8, h);
          ctx.fillStyle = '#4e5d70';
          ctx.fillRect(sx + ox - 3, GROUND_Y - h - 2, 6, 3);
          ctx.fillStyle = lit ? '#7ef5ff' : '#1b2633';
          ctx.fillRect(sx + ox - 1, GROUND_Y - h + 4, 2, Math.max(6, h - 10));
        });
        if (w.puzzle.solved) {
          ctx.fillStyle = 'rgba(126, 245, 255, 0.16)';
          ctx.fillRect(sx - 16, GROUND_Y - 46, 32, 46);
        }
      }
    }

    // 4. Divine Weapon & Magic Relic Altar (1 unique relic per island!)
    if (w.weaponShrine) {
      const sx = Math.round(w.weaponShrine.x - camX);
      if (sx > -56 && sx < this.viewW + 56) {
        const def = WEAPON_DEFS[w.weaponShrine.weaponId];
        const heldBySomeone = w.monarchs.some((m) => m.weapon === w.weaponShrine!.weaponId);
        const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * 4.2);
        const floatY = Math.round(Math.sin(w.elapsed * 3.4) * 2);

        // Runic aura behind relic
        ctx.fillStyle = heldBySomeone ? 'rgba(120, 145, 168, 0.12)' : `${def.color}36`;
        ctx.beginPath();
        ctx.arc(sx, GROUND_Y - 26 + floatY, Math.round(14 + pulse * 4), 0, Math.PI * 2);
        ctx.fill();

        // Carved Obsidian & Runic Altar Pedestal
        ctx.fillStyle = '#394452';
        ctx.fillRect(sx - 14, GROUND_Y - 5, 28, 5);
        ctx.fillStyle = '#4d5c6e';
        ctx.fillRect(sx - 10, GROUND_Y - 12, 20, 7);
        ctx.fillStyle = '#252f3d';
        ctx.fillRect(sx - 7, GROUND_Y - 17, 14, 5);
        // Glowing rune bar on altar front
        ctx.fillStyle = heldBySomeone ? '#586a7d' : def.color;
        ctx.fillRect(sx - 5, GROUND_Y - 10, 10, 2);

        // Floating Pixel Weapon Sprite above Altar (dimmed if already claimed by a player)
        if (!heldBySomeone) {
          const wy = GROUND_Y - 28 + floatY;
          const wid = w.weaponShrine.weaponId;
          if (wid === 'thor_hammer') {
            ctx.fillStyle = '#8a5d32';
            ctx.fillRect(sx - 1, wy + 1, 2, 8);
            ctx.fillStyle = '#b4c8dc';
            ctx.fillRect(sx - 6, wy - 4, 12, 6);
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 4, wy - 2, 8, 2);
          } else if (wid === 'freya_bow') {
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 3, wy - 5, 2, 12);
            ctx.fillRect(sx - 1, wy - 6, 3, 2);
            ctx.fillRect(sx - 1, wy + 6, 3, 2);
            ctx.fillStyle = '#fff3d6';
            ctx.fillRect(sx + 1, wy - 5, 1, 12);
            ctx.fillRect(sx - 5, wy, 10, 1);
          } else if (wid === 'tyr_shield') {
            ctx.fillStyle = '#5f768c';
            ctx.beginPath();
            ctx.arc(sx, wy, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = def.color;
            ctx.beginPath();
            ctx.arc(sx, wy, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sx - 1, wy - 1, 2, 2);
          } else if (wid === 'loki_staff' || wid === 'baldr_scepter') {
            ctx.fillStyle = '#734b28';
            ctx.fillRect(sx - 1, wy - 3, 2, 12);
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 3, wy - 7, 6, 5);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sx - 1, wy - 5, 2, 2);
          } else if (wid === 'ymir_rune') {
            ctx.fillStyle = '#47657a';
            ctx.fillRect(sx - 4, wy - 6, 8, 12);
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 2, wy - 4, 4, 8);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sx - 1, wy - 2, 2, 4);
          } else if (wid === 'heimdall_horn') {
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 5, wy + 1, 8, 3);
            ctx.fillRect(sx + 2, wy - 3, 4, 6);
            ctx.fillStyle = '#fff2c4';
            ctx.fillRect(sx + 4, wy - 3, 2, 6);
          } else {
            // Gungnir spear or Surtr flaming blade
            ctx.fillStyle = '#7a5230';
            ctx.fillRect(sx - 1, wy + 2, 2, 7);
            ctx.fillStyle = def.color;
            ctx.fillRect(sx - 2, wy - 7, 4, 9);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sx - 1, wy - 6, 2, 6);
          }
        }

        // Pure visual weapon relic altar (no text plate)
      }
    }

    // 5. Precious Metal Mine (1 unique precious metal per island — mined by Builders!)
    if (w.preciousMine) {
      const mine = w.preciousMine;
      const shakeX = mine.hitShake > 0 ? Math.round(Math.sin(w.elapsed * 55) * 1.5) : 0;
      const sx = Math.round(mine.x - camX) + shakeX;
      if (sx > -64 && sx < this.viewW + 64) {
        const metalDef = PRECIOUS_METALS[mine.metalId];

        // Rocky outcrop mound behind mineshaft
        ctx.fillStyle = '#3d4754';
        ctx.fillRect(sx - 24, GROUND_Y - 22, 48, 22);
        ctx.fillStyle = '#4e5b6b';
        ctx.fillRect(sx - 20, GROUND_Y - 29, 40, 10);
        ctx.fillStyle = '#5e6d80';
        ctx.fillRect(sx - 14, GROUND_Y - 34, 28, 7);

        // Sparkling Precious Metal Ore Veins embedded in rock face
        const glisten = Math.floor(w.elapsed * 6) % 2 === 0;
        ctx.fillStyle = metalDef.color;
        ctx.fillRect(sx - 18, GROUND_Y - 19, 5, 4);
        ctx.fillRect(sx + 13, GROUND_Y - 22, 5, 4);
        ctx.fillRect(sx - 7, GROUND_Y - 31, 6, 3);
        ctx.fillStyle = glisten ? '#ffffff' : metalDef.highlight;
        ctx.fillRect(sx - 17, GROUND_Y - 18, 2, 2);
        ctx.fillRect(sx + 14, GROUND_Y - 21, 2, 2);
        ctx.fillRect(sx - 5, GROUND_Y - 30, 2, 2);

        // Dark Tunnel Entrance + Heavy Nordic Timber Arch
        ctx.fillStyle = '#0d121a';
        ctx.fillRect(sx - 9, GROUND_Y - 19, 18, 19);
        ctx.fillStyle = '#5c3c22';
        ctx.fillRect(sx - 12, GROUND_Y - 21, 3, 21);
        ctx.fillRect(sx + 9, GROUND_Y - 21, 3, 21);
        ctx.fillRect(sx - 14, GROUND_Y - 24, 28, 4);
        ctx.fillStyle = '#78502f';
        ctx.fillRect(sx - 13, GROUND_Y - 24, 26, 1);

        // Minecart Wooden Ties & Iron Rails
        ctx.fillStyle = '#5c3c22';
        ctx.fillRect(sx - 6, GROUND_Y - 2, 12, 2);
        ctx.fillStyle = '#8fa3b8';
        ctx.fillRect(sx - 5, GROUND_Y - 3, 10, 1);

        // Hanging Warm Miner Lantern
        const lanternFlick = Math.floor(w.elapsed * 10) % 2;
        ctx.fillStyle = '#332215';
        ctx.fillRect(sx + 7, GROUND_Y - 20, 1, 3);
        ctx.fillStyle = lanternFlick ? '#ffe58a' : '#ffad42';
        ctx.fillRect(sx + 6, GROUND_Y - 17, 3, 4);
        ctx.fillStyle = 'rgba(255, 210, 100, 0.22)';
        ctx.beginPath();
        ctx.arc(sx + 7.5, GROUND_Y - 15, 7, 0, Math.PI * 2);
        ctx.fill();

        // Pure visual precious ore mine (sparkling veins identify the metal without text)

        // Active Mining Progress Bar when marked for Builders
        if (mine.marked) {
          const barW = 28;
          ctx.fillStyle = 'rgba(8, 14, 24, 0.85)';
          ctx.fillRect(sx - 14, GROUND_Y - 52, barW, 4);
          ctx.fillStyle = metalDef.highlight;
          ctx.fillRect(sx - 13, GROUND_Y - 51, Math.round((barW - 2) * Math.min(1, mine.mineProgress)), 2);
        }
      }
    }
  }

  private drawElderCottages(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const elder of w.elders ?? []) {
      const sx = Math.round(elder.cottageX - camX);
      if (sx < -52 || sx > this.viewW + 52) continue;
      const def = ELDER_DEFS[elder.id];

      // Cozy timber-and-stone Nordic hermit cottage
      ctx.fillStyle = '#473322';
      ctx.fillRect(sx - 16, GROUND_Y - 19, 32, 19);
      ctx.fillStyle = '#5c432d';
      ctx.fillRect(sx - 14, GROUND_Y - 18, 28, 17);

      // Stone chimney on right + gentle rising smoke when Elder is still home
      ctx.fillStyle = '#556170';
      ctx.fillRect(sx + 8, GROUND_Y - 34, 5, 16);
      if (!elder.rescued) {
        const puff = Math.floor(w.elapsed * 4) % 4;
        ctx.fillStyle = 'rgba(218, 232, 245, 0.45)';
        ctx.fillRect(sx + 9, GROUND_Y - 37 - puff * 2, 3, 2);
        ctx.fillRect(sx + 10, GROUND_Y - 42 - puff * 2, 2, 2);
      }

      // Steep pitched roof trimmed in that Elder's signature color
      ctx.fillStyle = '#2d3744';
      ctx.beginPath();
      ctx.moveTo(sx - 20, GROUND_Y - 18);
      ctx.lineTo(sx, GROUND_Y - 33);
      ctx.lineTo(sx + 20, GROUND_Y - 18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = def.cloakColor;
      ctx.fillRect(sx - 17, GROUND_Y - 20, 34, 3);
      ctx.fillStyle = def.trimColor;
      ctx.fillRect(sx - 16, GROUND_Y - 18, 32, 1);

      // Doorway & glowing lantern window
      ctx.fillStyle = elder.rescued ? '#141922' : '#301d12';
      ctx.fillRect(sx - 4, GROUND_Y - 12, 8, 12);
      ctx.fillStyle = elder.rescued ? '#3c4a5c' : '#ffd873';
      ctx.fillRect(sx - 12, GROUND_Y - 14, 5, 5);
      ctx.fillRect(sx + 7, GROUND_Y - 14, 5, 5);

      // Signature Elder emblem on roof gable
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(sx - 2, GROUND_Y - 27, 4, 4);

      // If still waiting to be rescued, peek the Elder outside the doorway (no text plate)
      if (!elder.rescued) {
        this.drawElderSprite(ctx, w, elder.id, sx - 10, GROUND_Y, 1, 0, false);
      }
    }
  }

  private drawElders(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const localMon = this.getLocalMonarch(w);
    for (const elder of w.elders ?? []) {
      if (!elder.rescued || elder.state !== 'walking') continue;
      const sx = Math.round(elder.x - camX);
      if (sx < -24 || sx > this.viewW + 24) continue;
      const moving = Math.abs(elder.vx) > 3;
      const bob = moving ? Math.round(Math.abs(Math.sin(elder.animTime)) * 1.5) : 0;
      const stride = moving ? Math.round(Math.sin(elder.animTime) * 2) : 0;
      this.drawElderSprite(ctx, w, elder.id, sx, GROUND_Y - bob, elder.facing, stride, false);

      if (elder.id === 'builder_elder') {
        if (localMon && Math.abs(localMon.x - elder.x) < 70 && (elder.managerCoins ?? 0) > 0) {
          // Subtle pouch coin indicator when monarch approaches dismounted Gerente de Obras
          const coinTxt = `${elder.managerCoins}`;
          ctx.save();
          ctx.font = 'bold 5.5px "Silkscreen", monospace';
          const tw = Math.ceil(ctx.measureText(coinTxt).width);
          const startX = Math.round(sx - (tw + 8) / 2);
          this.drawMinimalCoinIcon(ctx, startX, GROUND_Y - 28);
          ctx.fillStyle = '#ffe58a';
          ctx.fillText(coinTxt, startX + 8, GROUND_Y - 22);
          ctx.restore();
        }
      }
    }
  }

  private drawElderSprite(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    id: ElderId,
    sx: number,
    baseY: number,
    facing: -1 | 1,
    stride: number,
    mounted: boolean
  ): void {
    const def = ELDER_DEFS[id];

    // Boots (tucked when seated behind Monarch on horseback)
    if (!mounted) {
      ctx.fillStyle = '#2a221d';
      ctx.fillRect(sx - 2 + stride, baseY - 4, 2, 4);
      ctx.fillRect(sx + 1 - stride, baseY - 4, 2, 4);
    } else {
      ctx.fillStyle = '#2a221d';
      ctx.fillRect(sx - 1, baseY - 3, 2, 4);
    }

    // Cloak & Tunic (distinct proportions & trim per Elder)
    const bodyW = id === 'forge_elder' || id === 'war_elder' ? 8 : 6;
    const halfW = Math.floor(bodyW / 2);
    ctx.fillStyle = def.cloakColor;
    ctx.fillRect(sx - halfW, baseY - 12, bodyW, 8);
    ctx.fillStyle = def.trimColor;
    ctx.fillRect(sx - halfW, baseY - 7, bodyW, 1);

    // Distinct body details
    if (id === 'forge_elder') {
      // Heavy dark blacksmith leather apron
      ctx.fillStyle = '#33221a';
      ctx.fillRect(sx - 2, baseY - 11, 4, 7);
    } else if (id === 'beast_elder') {
      // White wolf-pelt mantle across shoulders
      ctx.fillStyle = '#e6eef5';
      ctx.fillRect(sx - 4, baseY - 12, 8, 3);
    } else if (id === 'builder_elder') {
      // Rolled white architectural blueprint on back
      ctx.fillStyle = '#eef6ff';
      ctx.fillRect(sx - facing * 4, baseY - 13, 2, 7);
    }

    // Face & Elder's White/Silver Beard
    ctx.fillStyle = '#e5be9e';
    ctx.fillRect(sx - 2, baseY - 16, 4, 4);
    ctx.fillStyle = id === 'forge_elder' ? '#d98a4e' : '#e6eef7';
    ctx.fillRect(sx - 2, baseY - 13, 4, 3);
    ctx.fillRect(sx - 1, baseY - 10, 2, 2);

    // Headgear & Signature Prop — EVERY ELDER IS COMPLETELY UNIQUE!
    if (id === 'bard') {
      // Feathered Purple Bard Cap + Golden Plume
      ctx.fillStyle = '#531e6e';
      ctx.fillRect(sx - 3, baseY - 18, 6, 3);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx - facing * 3, baseY - 21, 2, 4);
      // Golden Nordic Harp held in front + floating musical note
      ctx.fillStyle = '#f7d265';
      ctx.fillRect(sx + facing * 3, baseY - 13, 3, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx + facing * 4, baseY - 12, 1, 4);
      const noteY = Math.round(Math.sin(w.elapsed * 5 + sx) * 2);
      ctx.fillStyle = def.accentColor;
      ctx.font = 'bold 6px "Silkscreen", monospace';
      ctx.fillText('♪', sx + facing * 5, baseY - 17 + noteY);
    } else if (id === 'forge_elder') {
      // Iron Blacksmith Headband
      ctx.fillStyle = '#8fa3b8';
      ctx.fillRect(sx - 3, baseY - 17, 6, 2);
      ctx.fillStyle = '#ff9d42';
      ctx.fillRect(sx - 1, baseY - 17, 2, 1);
      // Glowing Golden Forge Hammer
      ctx.fillStyle = '#7a4d28';
      ctx.fillRect(sx + facing * 4, baseY - 12, 1, 6);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(sx + facing * 4 - 2, baseY - 15, 5, 3);
    } else if (id === 'builder_elder') {
      // Tall Square Nordic Master Mason Cap
      ctx.fillStyle = '#15435c';
      ctx.fillRect(sx - 3, baseY - 19, 6, 3);
      ctx.fillStyle = '#84e8ff';
      ctx.fillRect(sx - 4, baseY - 17, 8, 1);
      // Golden Architect Compass / Square
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx + facing * 3, baseY - 13, 2, 6);
      ctx.fillRect(sx + facing * 3, baseY - 13, 4, 1);
    } else if (id === 'beast_elder') {
      // Iconic Branching Stag Antler Headdress
      ctx.fillStyle = '#8a623c';
      ctx.fillRect(sx - 4, baseY - 19, 2, 3);
      ctx.fillRect(sx + 2, baseY - 19, 2, 3);
      ctx.fillRect(sx - 5, baseY - 21, 2, 2);
      ctx.fillRect(sx + 3, baseY - 21, 2, 2);
      // Gnarled Nature Staff with Glowing Emerald Crystal
      ctx.fillStyle = '#6b4726';
      ctx.fillRect(sx + facing * 4, baseY - 16, 1, 13);
      ctx.fillStyle = '#6fe87b';
      ctx.fillRect(sx + facing * 4 - 1, baseY - 18, 3, 3);
    } else if (id === 'war_elder') {
      // Iconic Winged Norse War Helm (Steel + Gold Wings)
      ctx.fillStyle = '#a8b8c9';
      ctx.fillRect(sx - 3, baseY - 18, 6, 3);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx - 5, baseY - 20, 2, 3);
      ctx.fillRect(sx + 3, baseY - 20, 2, 3);
      // Curved Ivory-Brass War Horn (Trombeta) held forward!
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(sx + facing * 3, baseY - 12, 4, 2);
      ctx.fillStyle = '#fff8dc';
      ctx.fillRect(sx + facing * 6, baseY - 14, 2, 4);
    }
  }

  private drawFireTrailsAndLightning(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    // Fire Steed burning ground trails
    for (const f of w.fireTrails) {
      const sx = Math.round(f.x - camX);
      if (sx < -20 || sx > this.viewW + 20) continue;
      const ratio = Math.min(1, f.life / f.maxLife);
      const flick = Math.floor(w.elapsed * 16 + f.x) % 3;
      ctx.fillStyle = 'rgba(255, 92, 24, 0.85)';
      ctx.fillRect(sx - 6, GROUND_Y - Math.round((7 + flick) * ratio), 12, Math.round((7 + flick) * ratio));
      ctx.fillStyle = '#ffbe42';
      ctx.fillRect(sx - 4, GROUND_Y - Math.round((5 + (flick % 2)) * ratio), 8, Math.round((5 + (flick % 2)) * ratio));
      ctx.fillStyle = '#fff5ad';
      ctx.fillRect(sx - 2, GROUND_Y - Math.round(3 * ratio), 4, Math.round(3 * ratio));
    }

    // Sleipnir Lightning Bolts
    for (const bolt of w.lightningBolts) {
      const x1 = Math.round(bolt.fromX - camX);
      const y1 = Math.round(bolt.fromY);
      const x2 = Math.round(bolt.toX - camX);
      const y2 = Math.round(bolt.toY);
      const midX = Math.round((x1 + x2) / 2 + (Math.sin(w.elapsed * 70) > 0 ? 7 : -7));
      const midY = Math.round((y1 + y2) / 2 - 4);

      ctx.save();
      ctx.strokeStyle = '#7ef5ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(midX, midY);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#fff8c4';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(midX, midY);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // Ice Horse Frost Wave / Bear Roar Shockwave Ring
    const m = w.monarchs[0];
    if (m && m.roarTimer > 0) {
      const sx = Math.round(m.x - camX);
      const prog = 1 - m.roarTimer / 0.65;
      const radius = 14 + prog * 125;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - prog) * 0.85);
      ctx.strokeStyle = m.mount === 'ice_horse' ? '#7ef2ff' : '#ffba52';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sx, GROUND_Y - 14, radius, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // =========================================================================
  /**
   * Word-wraps text cleanly to fit inside `maxW` logical pixels using the active `ctx.font`,
   * capping at `maxLines` so labels stay legible on narrow mobile viewports without overflowing.
   */
  private wrapCanvasLines(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxW: number,
    maxLines: number
  ): string[] {
    const clean = text.trim();
    if (!clean) return [];
    const safeMaxW = Math.max(40, maxW);
    if (ctx.measureText(clean).width <= safeMaxW || maxLines <= 1) {
      return [clean];
    }
    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width > safeMaxW && current) {
        lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) {
          const rest = words.slice(i).join(' ');
          current = rest;
          break;
        }
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  // KINGDOM TWO CROWNS STYLE WORLD MAP (7 NORDIC ISLANDS)
  // =========================================================================
  private drawWorldMapScreen(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const isPortrait = this.viewW < 380;

    // Deep dark Nordic ocean chart backdrop
    const seaGrad = ctx.createLinearGradient(0, 0, 0, this.viewH);
    seaGrad.addColorStop(0, '#07101c');
    seaGrad.addColorStop(0.5, '#0b1b2d');
    seaGrad.addColorStop(1, '#060c15');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Subtle nautical grid lines
    ctx.strokeStyle = 'rgba(130, 175, 210, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 24; x < this.viewW; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.viewH);
      ctx.stroke();
    }
    for (let y = 24; y < this.viewH; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.viewW, y);
      ctx.stroke();
    }

    // Ensure selectedMapIsland is always a revealed island (and prefers a valid destination in sail mode)
    if (!isIslandSelectableOnMap(w, this.selectedMapIsland)) {
      const firstOpen = w.islands.find((i) => i.id !== w.currentIsland && isIslandSelectableOnMap(w, i.id));
      this.selectedMapIsland = firstOpen ? firstOpen.id : w.currentIsland;
    }

    // Header (keep clear of top-right Menu button on mobile portrait!)
    const headerLeftSafe = 10;
    const headerRightSafe = isPortrait ? 38 : 46;
    const headerMaxW = Math.max(120, this.viewW - headerLeftSafe - headerRightSafe);
    const headerCenterX = isPortrait
      ? Math.round(headerLeftSafe + headerMaxW / 2)
      : Math.round(this.viewW / 2);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = isPortrait ? 'bold 9px "Silkscreen", monospace' : 'bold 12px "Silkscreen", monospace';
    ctx.fillText(t('map_title'), headerCenterX, 18, headerMaxW);

    const openNewCount = w.islands.filter((i) => i.id > 1 && i.revealed && !i.conquered).length;
    const cloudCount = w.islands.filter((i) => !isIslandSelectableOnMap(w, i.id)).length;
    ctx.fillStyle = '#9ec4e0';
    ctx.font = isPortrait ? '5.8px "Silkscreen", monospace' : '6.2px "Silkscreen", monospace';
    const subHint =
      w.worldMapContext === 'sail'
        ? cloudCount > 0
          ? `${openNewCount} novas rotas abertas · Conquiste uma ilha para revelar as nuvens`
          : 'Escolha uma ilha para zarpar · Segredos só revelados ao desembarcar'
        : cloudCount > 0
          ? `${openNewCount} novas rotas abertas · ${cloudCount} territórios sob nuvens`
          : 'Todas as rotas reveladas · Ilhas conquistadas livres para reexploração';
    const subMaxW = Math.max(140, this.viewW - 18);
    const subLines = this.wrapCanvasLines(ctx, subHint, subMaxW, isPortrait ? 2 : 1);
    const subLineStep = isPortrait ? 8.5 : 9;
    subLines.forEach((line, idx) => {
      ctx.fillText(line, Math.round(this.viewW / 2), 29 + idx * subLineStep, subMaxW);
    });

    // Pre-measure Bottom Island Details Card so chartBottom adapts cleanly with zero overlap!
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
    const selDef = getIslandDef(this.selectedMapIsland);
    const selProg = w.islands.find((item) => item.id === selDef.id);
    const selConquered = Boolean(selProg?.conquered);
    const selCurrent = selDef.id === w.currentIsland;
    const selRoman = romans[selDef.id - 1] ?? String(selDef.id);

    const cardW = Math.min(358, this.viewW - 14);
    const cardX = Math.round((this.viewW - cardW) / 2);
    const cardInnerPad = 8;
    const cardContentW = Math.max(120, cardW - cardInnerPad * 2);

    const line1 = selCurrent
      ? selDef.id === 1
        ? 'Ilha inicial básica · Construa o Drakkar e zarpe para desbravar novas terras.'
        : 'Você está nesta ilha · Conquiste-a para dissipar as nuvens sobre novas rotas.'
      : selConquered
        ? 'Ilha já conquistada e liberada para reexploração · Seus recursos locais aguardam lá.'
        : 'Segredos ocultos na névoa — deuses, anciões, montarias e forjas só se revelam ao desembarcar!';
    const line2 =
      w.worldMapContext === 'sail'
        ? 'No Drakkar vão Ouro, Diamantes, Tripulação e até 30 Madeiras + 30 Pedras.'
        : 'Toque em uma ilha revelada para ver seu status · Ilhas sob nuvens abrem após conquista.';

    const line1Font = isPortrait ? '5.6px "Silkscreen", monospace' : '6px "Silkscreen", monospace';
    const line2Font = isPortrait ? '5.4px "Silkscreen", monospace' : '5.8px "Silkscreen", monospace';
    ctx.font = line1Font;
    const line1Lines = this.wrapCanvasLines(ctx, line1, cardContentW, isPortrait ? 3 : 2);
    ctx.font = line2Font;
    const line2Lines = this.wrapCanvasLines(ctx, line2, cardContentW, isPortrait ? 3 : 2);

    const line1Step = isPortrait ? 8.2 : 8.8;
    const line2Step = isPortrait ? 8.0 : 8.5;
    const titleBlockH = 19;
    const line1BlockH = line1Lines.length * line1Step;
    const line2BlockH = line2Lines.length * line2Step;
    const btnRowH = 20;
    const cardH = Math.ceil(titleBlockH + line1BlockH + 3 + line2BlockH + 6 + btnRowH + 7);
    const cardY = Math.max(84, this.viewH - cardH - 6);

    const chartTop = Math.round(29 + subLines.length * subLineStep + 6);
    const chartBottom = cardY - 8;
    const chartH = Math.max(76, chartBottom - chartTop);
    const padX = isPortrait ? 22 : 28;
    const chartW = Math.max(120, this.viewW - padX * 2);

    const getPosById = (id: number) => {
      const node = getIslandMapNode(id);
      const nx = isPortrait ? node.portraitX : node.mapX;
      const ny = isPortrait ? node.portraitY : node.mapY;
      return {
        x: Math.max(padX, Math.min(this.viewW - padX, Math.round(padX + nx * chartW))),
        y: Math.round(chartTop + 8 + ny * Math.max(36, chartH - 18)),
      };
    };

    // Non-sequential branching sea-route web!
    // Draw golden dashed routes between revealed islands, and misty fading stubs into cloud-covered neighbors
    const drawnPairs = new Set<string>();
    for (const def of ISLAND_DEFINITIONS) {
      const node = getIslandMapNode(def.id);
      const revA = isIslandSelectableOnMap(w, def.id);
      const pA = getPosById(def.id);

      for (const nextId of node.connections) {
        const key = def.id < nextId ? `${def.id}-${nextId}` : `${nextId}-${def.id}`;
        if (drawnPairs.has(key)) continue;
        drawnPairs.add(key);

        const revB = isIslandSelectableOnMap(w, nextId);
        if (!revA && !revB) continue; // Both hidden under clouds -> draw nothing

        const pB = getPosById(nextId);
        const midX = (pA.x + pB.x) / 2 + ((def.id + nextId) % 2 === 0 ? 10 : -10);
        const midY = (pA.y + pB.y) / 2 + ((def.id * 3 + nextId) % 2 === 0 ? -8 : 8);

        if (revA && revB) {
          ctx.strokeStyle = 'rgba(239, 196, 98, 0.42)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.quadraticCurveTo(midX, midY, pB.x, pB.y);
          ctx.stroke();
        } else {
          // Faint misty route leading from a revealed island into the clouds
          const from = revA ? pA : pB;
          const to = revA ? pB : pA;
          const stopX = from.x + (to.x - from.x) * 0.62;
          const stopY = from.y + (to.y - from.y) * 0.62;
          ctx.strokeStyle = 'rgba(130, 175, 210, 0.22)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(stopX, stopY);
          ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 1;

    ISLAND_DEFINITIONS.forEach((def, idx) => {
      const pos = getPosById(def.id);
      const prog = w.islands.find((item) => item.id === def.id);
      const revealed = isIslandSelectableOnMap(w, def.id);
      const isCurrent = def.id === w.currentIsland;
      const isSelected = revealed && def.id === this.selectedMapIsland;
      const conquered = Boolean(prog?.conquered);
      const isOpenNew = revealed && !conquered && def.id > 1;

      if (!revealed) {
        // Animated swirling pixel-art Cloud Bank hiding this unrevealed island!
        const driftX = Math.sin(w.elapsed * 0.7 + def.id * 1.9) * 2.5;
        const driftY = Math.cos(w.elapsed * 0.55 + def.id * 1.3) * 1.2;
        const cxCloud = Math.max(18, Math.min(this.viewW - 18, Math.round(pos.x + driftX)));
        const cyCloud = Math.round(pos.y + driftY);

        // Deep shadow cloud base
        ctx.fillStyle = 'rgba(18, 30, 48, 0.92)';
        ctx.fillRect(cxCloud - 16, cyCloud - 4, 32, 11);
        ctx.fillRect(cxCloud - 12, cyCloud - 9, 24, 6);
        ctx.fillRect(cxCloud - 10, cyCloud + 6, 20, 4);

        // Mid silver-blue cloud puffs
        ctx.fillStyle = 'rgba(72, 98, 128, 0.85)';
        ctx.fillRect(cxCloud - 14, cyCloud - 6, 12, 8);
        ctx.fillRect(cxCloud - 5, cyCloud - 10, 13, 10);
        ctx.fillRect(cxCloud + 4, cyCloud - 5, 11, 8);

        // Soft misty top highlight
        ctx.fillStyle = 'rgba(155, 188, 218, 0.58)';
        ctx.fillRect(cxCloud - 11, cyCloud - 7, 8, 3);
        ctx.fillRect(cxCloud - 3, cyCloud - 10, 9, 3);
        ctx.fillRect(cxCloud + 6, cyCloud - 5, 6, 2);

        // Mystical "???" shimmer (no spoiler!)
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(195, 220, 242, 0.72)';
        ctx.font = 'bold 6px "Silkscreen", monospace';
        ctx.fillText('???', cxCloud, cyCloud + 14, 28);
        return; // Unclickable while covered in clouds!
      }

      // Beacon pulse on the 2 newly open unconquered routes
      if (isOpenNew) {
        const pulseR = 14 + Math.sin(w.elapsed * 3.4 + def.id) * 2;
        ctx.strokeStyle = 'rgba(126, 245, 255, 0.52)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Selection ring
      if (isSelected) {
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 16 + Math.sin(w.elapsed * 4) * 1.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      // Island silhouette mound (emerald if conquered, misty slate-teal if unexplored secret route)
      ctx.fillStyle = conquered ? '#2b5e49' : '#243a4f';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 3, 13, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = conquered ? '#549674' : '#3d5e7a';
      ctx.beginPath();
      ctx.moveTo(pos.x - 9, pos.y + 3);
      ctx.lineTo(pos.x, pos.y - 7);
      ctx.lineTo(pos.x + 9, pos.y + 3);
      ctx.closePath();
      ctx.fill();

      // Clan Flag on conquered islands + Golden Crown on current island + "?" crest on untouched secret routes
      if (conquered) {
        ctx.fillStyle = '#c4a478';
        ctx.fillRect(pos.x + 2, pos.y - 13, 1, 9);
        ctx.fillStyle = w.crest.primaryColor;
        ctx.fillRect(pos.x + 3, pos.y - 13, 6, 4);
        ctx.fillStyle = w.crest.secondaryColor;
        ctx.fillRect(pos.x + 3, pos.y - 11, 6, 1);
      } else if (!isCurrent) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#8ef5ff';
        ctx.font = 'bold 6.5px "Silkscreen", monospace';
        ctx.fillText('?', pos.x, pos.y - 9, 16);
      }
      if (isCurrent) {
        this.drawCrownSprite(ctx, w, pos.x - 3, pos.y - 13);
      }

      // Roman numeral label
      ctx.textAlign = 'center';
      ctx.fillStyle = isSelected ? '#ffe58a' : isOpenNew ? '#aef6ff' : '#d6e5f2';
      ctx.font = 'bold 6.5px "Silkscreen", monospace';
      ctx.fillText(romans[idx] ?? String(def.id), pos.x, pos.y + 15, 28);

      this.addHit(`map_island_${def.id}`, pos.x - 16, pos.y - 16, 32, 34);
    });

    // Bottom Island Details Card — STRICTLY ZERO SPOILERS (no Gods, Buffs, Cavalry, Staves, Elders, or Weapons revealed!)
    ctx.fillStyle = 'rgba(8, 14, 24, 0.95)';
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.strokeStyle = 'rgba(239, 196, 98, 0.65)';
    ctx.strokeRect(cardX + 0.5, cardY + 0.5, cardW - 1, cardH - 1);

    const statusTxt = selCurrent
      ? t('map_current')
      : selConquered
        ? 'REEXPLORAR'
        : 'NOVA ROTA';
    const statusMaxW = Math.min(78, Math.floor(cardContentW * 0.36));
    ctx.font = 'bold 6px "Silkscreen", monospace';
    const statusActualW = Math.min(statusMaxW, Math.ceil(ctx.measureText(statusTxt).width));

    ctx.textAlign = 'right';
    ctx.fillStyle = selCurrent ? '#ffe066' : selConquered ? '#7ee08f' : '#7ef5ff';
    ctx.fillText(statusTxt, cardX + cardW - cardInnerPad, cardY + 13, statusMaxW);

    const titleMaxW = Math.max(76, cardContentW - statusActualW - 8);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe58a';
    ctx.font = isPortrait ? 'bold 7.2px "Silkscreen", monospace' : 'bold 8px "Silkscreen", monospace';
    const cardTitle = selCurrent
      ? `ILHA ${selRoman} · BASE ATUAL`
      : selConquered
        ? `ILHA ${selRoman} · CONQUISTADA`
        : `ILHA ${selRoman} · SECRETA`;
    ctx.fillText(cardTitle, cardX + cardInnerPad, cardY + 13, titleMaxW);

    let textY = cardY + titleBlockH + 4;
    ctx.fillStyle = '#c8dceb';
    ctx.font = line1Font;
    for (const ln of line1Lines) {
      ctx.fillText(ln, cardX + cardInnerPad, textY, cardContentW);
      textY += line1Step;
    }

    textY += 3;
    ctx.fillStyle = '#f7d265';
    ctx.font = line2Font;
    for (const ln of line2Lines) {
      ctx.fillText(ln, cardX + cardInnerPad, textY, cardContentW);
      textY += line2Step;
    }

    // Action buttons: Sail (if in sail context, revealed, & different island) + Close (responsive widths, zero overflow)
    const canSailHere =
      w.worldMapContext === 'sail' &&
      selDef.id !== w.currentIsland &&
      isIslandSelectableOnMap(w, selDef.id);
    const btnY = cardY + cardH - btnRowH - 6;
    const btnGap = 8;
    const closeW = canSailHere
      ? Math.floor((cardContentW - btnGap) * 0.45)
      : Math.min(114, cardContentW);

    if (canSailHere) {
      const sailW = cardContentW - btnGap - closeW;
      const bx = cardX + cardW - cardInnerPad - sailW;
      ctx.fillStyle = '#2b2412';
      ctx.fillRect(bx, btnY, sailW, btnRowH);
      ctx.strokeStyle = '#efc462';
      ctx.strokeRect(bx + 0.5, btnY + 0.5, sailW - 1, btnRowH - 1);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe58a';
      ctx.font = isPortrait ? 'bold 6.8px "Silkscreen", monospace' : 'bold 7.5px "Silkscreen", monospace';
      ctx.fillText(t('map_sail_btn'), bx + sailW / 2, btnY + 13, sailW - 8);
      this.addHit('map_sail_confirm', bx, btnY, sailW, btnRowH);
    }

    const closeX = cardX + cardInnerPad;
    ctx.fillStyle = '#162030';
    ctx.fillRect(closeX, btnY, closeW, btnRowH);
    ctx.strokeStyle = 'rgba(180, 210, 235, 0.45)';
    ctx.strokeRect(closeX + 0.5, btnY + 0.5, closeW - 1, btnRowH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d4e4f2';
    ctx.font = isPortrait ? 'bold 6.6px "Silkscreen", monospace' : 'bold 7px "Silkscreen", monospace';
    ctx.fillText(t('map_close'), closeX + closeW / 2, btnY + 13, closeW - 8);
    this.addHit('map_close', closeX, btnY, closeW, btnRowH);
    ctx.textAlign = 'left';
  }

  private drawWalls(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const wall of w.walls) {
      const sx = Math.round(wall.x - camX);
      if (sx < -30 || sx > this.viewW + 30) continue;

      if (wall.destroyed) {
        ctx.fillStyle = '#4a3221';
        ctx.fillRect(sx - 9, GROUND_Y - 7, 5, 7);
        ctx.fillRect(sx + 3, GROUND_Y - 5, 6, 5);
        ctx.fillStyle = '#697482';
        ctx.fillRect(sx - 5, GROUND_Y - 4, 10, 4);
      } else if (wall.spectralNightShield) {
        // Tyr's Spectral Circular Nordic Shield Wall (replaces fallen wall for 1 night!)
        const pulse = 0.72 + 0.28 * Math.sin(w.elapsed * 6.5);
        const h = 34;
        ctx.save();
        // Translucent golden-cyan rune barrier pillar
        ctx.fillStyle = `rgba(116, 224, 255, ${(0.28 * pulse).toFixed(2)})`;
        ctx.fillRect(sx - 10, GROUND_Y - h, 20, h);
        ctx.strokeStyle = wall.hitFlash > 0 ? '#ffffff' : '#9eeeff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx - 9.5, GROUND_Y - h + 0.5, 19, h - 1);

        // Glowing Circular Nordic Shield Emblem centered on the barrier
        const cy = GROUND_Y - 17;
        ctx.fillStyle = wall.hitFlash > 0 ? '#ffffff' : '#2d5878';
        ctx.beginPath();
        ctx.arc(sx, cy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffd966';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, cy, 9, 0, Math.PI * 2);
        ctx.stroke();
        // Inner Nordic spokes + Tyr rune boss
        ctx.fillStyle = '#9eeeff';
        ctx.fillRect(sx - 7, cy - 1, 14, 2);
        ctx.fillRect(sx - 1, cy - 7, 2, 14);
        ctx.fillStyle = '#fff5cc';
        ctx.fillRect(sx - 2, cy - 2, 4, 4);
        ctx.restore();

        if (wall.hp < wall.maxHp) {
          const pct = Math.max(0, wall.hp / Math.max(1, wall.maxHp));
          ctx.fillStyle = 'rgba(8, 14, 24, 0.85)';
          ctx.fillRect(sx - 10, GROUND_Y - h - 7, 20, 3);
          ctx.fillStyle = '#7ef5ff';
          ctx.fillRect(sx - 9, GROUND_Y - h - 6, Math.round(18 * pct), 1);
        }
      } else if (wall.level === 0) {
        ctx.fillStyle = '#5c4e43';
        ctx.fillRect(sx - 10, GROUND_Y - 4, 20, 4);
        ctx.fillStyle = '#75828f';
        ctx.fillRect(sx - 6, GROUND_Y - 6, 12, 3);
      } else {
        // Walls strictly change material ONLY when upgraded individually (based on wall.level, never hall.level)
        const h = getWallHeight(wall.level);
        const pal = getTierMaterialPalette(wall.level);
        const baseColor = wall.hitFlash > 0 ? '#ffffff' : pal.body;
        const darkColor = wall.hitFlash > 0 ? '#e8e8e8' : pal.dark;

        ctx.fillStyle = baseColor;
        ctx.fillRect(sx - 8, GROUND_Y - h, 16, h);
        ctx.fillStyle = darkColor;
        ctx.fillRect(sx - 8, GROUND_Y - h, 3, h);
        ctx.fillRect(sx + 1, GROUND_Y - h, 2, h);

        if (pal.hasMetalTrim && wall.hitFlash <= 0) {
          ctx.fillStyle = pal.trim;
          ctx.fillRect(sx - 8, GROUND_Y - Math.floor(h * 0.3), 16, 2);
          ctx.fillRect(sx - 8, GROUND_Y - Math.floor(h * 0.72), 16, 2);
          if (pal.hasOreGlow) {
            ctx.fillStyle = pal.glow;
            ctx.fillRect(sx - 8, GROUND_Y - Math.floor(h * 0.72), 16, 1);
          }
        }

        ctx.fillStyle = baseColor;
        for (let px = -7; px <= 5; px += 4) {
          ctx.fillRect(sx + px, GROUND_Y - h - 4, 3, 4);
        }
        if (pal.hasOreGlow && wall.hitFlash <= 0) {
          ctx.fillStyle = pal.trim;
          ctx.fillRect(sx - 7, GROUND_Y - h - 4, 15, 1);
        }

        if (wall.level >= 2) {
          drawShieldEmblem(ctx, w.crest, sx, GROUND_Y - Math.floor(h * 0.54), 5.0);
          const fl = Math.floor(w.elapsed * 10 + wall.id) % 2;
          ctx.fillStyle = pal.hasOreGlow ? pal.trim : '#ff982b';
          ctx.fillRect(sx - 1, GROUND_Y - h - 7 - fl, 3, 4 + fl);
          ctx.fillStyle = pal.hasOreGlow ? pal.glow : '#fff099';
          ctx.fillRect(sx, GROUND_Y - h - 6, 1, 2);

          // Pure visual wall materials & torch flame signify level without numeric badges
        }

        if (wall.hp < wall.maxHp) {
          const ratio = Math.max(0, wall.hp / wall.maxHp);
          ctx.fillStyle = 'rgba(10,14,20,0.75)';
          ctx.fillRect(sx - 10, GROUND_Y - h - 11, 20, 3);
          ctx.fillStyle = ratio > 0.4 ? '#6fd48c' : '#ff5e6c';
          ctx.fillRect(sx - 9, GROUND_Y - h - 10, Math.round(18 * ratio), 1);
        }

        // Tyr's Extra Runic Shield Protection wrapping an intact wall (without replacing it!)
        if ((wall.extraShieldHp ?? 0) > 0 && (wall.extraShieldMaxHp ?? 0) > 0) {
          const pulse = 0.72 + 0.28 * Math.sin(w.elapsed * 6.5);
          const shH = h + 6;
          ctx.save();
          // Translucent cyan-gold protective energy shell wrapping the wall
          ctx.fillStyle = `rgba(116, 224, 255, ${(0.22 * pulse).toFixed(2)})`;
          ctx.fillRect(sx - 11, GROUND_Y - shH, 22, shH);
          ctx.strokeStyle = wall.hitFlash > 0 ? '#ffffff' : '#9eeeff';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(sx - 10.5, GROUND_Y - shH + 0.5, 21, shH - 1);

          // Glowing circular Tyr shield crest hovering on the outward-facing side of the wall
          const crestX = sx + wall.side * 8;
          const crestY = GROUND_Y - Math.round(h * 0.5);
          ctx.fillStyle = wall.hitFlash > 0 ? '#ffffff' : 'rgba(45, 88, 120, 0.88)';
          ctx.beginPath();
          ctx.arc(crestX, crestY, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd966';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(crestX, crestY, 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#9eeeff';
          ctx.fillRect(crestX - 4, crestY - 1, 8, 2);
          ctx.fillRect(crestX - 1, crestY - 4, 2, 8);
          ctx.fillStyle = '#fff5cc';
          ctx.fillRect(crestX - 1, crestY - 1, 2, 2);
          ctx.restore();

          // Dedicated cyan extra-shield durability bar above the wall
          const shieldPct = Math.max(0, (wall.extraShieldHp ?? 0) / Math.max(1, wall.extraShieldMaxHp ?? 1));
          const barY = wall.hp < wall.maxHp ? GROUND_Y - h - 15 : GROUND_Y - h - 11;
          ctx.fillStyle = 'rgba(8, 14, 24, 0.85)';
          ctx.fillRect(sx - 10, barY, 20, 3);
          ctx.fillStyle = '#7ef5ff';
          ctx.fillRect(sx - 9, barY + 1, Math.round(18 * shieldPct), 1);
        }
      }

      if (wall.underConstruction) {
        const nextPal = getTierMaterialPalette(Math.max(1, wall.targetLevel || wall.level + 1));
        ctx.fillStyle = 'rgba(196, 152, 92, 0.75)';
        ctx.fillRect(sx - 11, GROUND_Y - 22, 2, 22);
        ctx.fillRect(sx + 9, GROUND_Y - 22, 2, 22);
        ctx.fillRect(sx - 11, GROUND_Y - 12, 22, 2);

        ctx.fillStyle = 'rgba(10,14,20,0.8)';
        ctx.fillRect(sx - 12, GROUND_Y - 29, 24, 4);
        ctx.fillStyle = nextPal.trim;
        ctx.fillRect(sx - 11, GROUND_Y - 28, Math.round(22 * wall.buildProgress), 2);
      }
    }
  }

  private drawWildlife(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const prey of w.wildlife) {
      const sx = Math.round(prey.x - camX);
      if (sx < -20 || sx > this.viewW + 20) continue;
      const hop = Math.abs(prey.vx) > 2 ? Math.abs(Math.round(Math.sin(prey.animTime) * 2)) : 0;

      if (prey.kind === 'rabbit') {
        ctx.fillStyle = '#dce4ec';
        ctx.fillRect(sx - 3, GROUND_Y - 4 - hop, 6, 4);
        ctx.fillRect(sx + prey.facing * 2, GROUND_Y - 7 - hop, 2, 3);
      } else {
        ctx.fillStyle = '#8c694a';
        ctx.fillRect(sx - 5, GROUND_Y - 10 - hop, 10, 5);
        ctx.fillRect(sx - 4, GROUND_Y - 5, 2, 5);
        ctx.fillRect(sx + 2, GROUND_Y - 5, 2, 5);
        ctx.fillRect(sx + prey.facing * 4, GROUND_Y - 14 - hop, 3, 5);
        ctx.fillStyle = '#d9cbb8';
        ctx.fillRect(sx + prey.facing * 5, GROUND_Y - 17 - hop, 2, 3);
      }
    }
  }

  private drawPriorityDownArrow(ctx: CanvasRenderingContext2D, w: WorldState, cx: number, tipY: number): void {
    const bob = Math.round(Math.sin(w.elapsed * 7) * 2);
    const x = Math.round(cx);
    const y = Math.round(tipY + bob);

    // Subtle warm golden glow behind the downward arrow
    ctx.fillStyle = 'rgba(255, 214, 89, 0.28)';
    ctx.fillRect(x - 6, y - 13, 13, 14);

    // Dark pixel outline for strong readability over any sky/tree/snow
    ctx.fillStyle = '#1b1104';
    ctx.fillRect(x - 3, y - 12, 7, 6);
    ctx.fillRect(x - 6, y - 7, 13, 2);
    ctx.fillRect(x - 5, y - 5, 11, 2);
    ctx.fillRect(x - 3, y - 3, 7, 2);
    ctx.fillRect(x - 1, y - 1, 3, 2);

    // Bright metallic gold arrow pointing straight down
    ctx.fillStyle = '#ffcf40';
    ctx.fillRect(x - 2, y - 11, 5, 5);
    ctx.fillRect(x - 5, y - 6, 11, 2);
    ctx.fillRect(x - 3, y - 4, 7, 2);
    ctx.fillRect(x - 1, y - 2, 3, 2);
    ctx.fillRect(x, y, 1, 1);

    // Crisp specular highlight
    ctx.fillStyle = '#fff9cc';
    ctx.fillRect(x - 1, y - 10, 2, 5);
    ctx.fillRect(x - 2, y - 5, 4, 1);
  }

  private drawOrderedTaskTargetsAndPriorityArrow(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    if (w.mode !== 'playing') return;

    const prio = w.priorityTask;
    const registerTarget = (
      kind: 'hall' | 'wall' | 'tower' | 'forge' | 'warehouse' | 'boat' | 'dock' | 'farm' | 'brewery' | 'rock' | 'tree' | 'mine' | 'yggdrasil',
      id: number,
      worldX: number,
      halfW: number,
      height: number
    ) => {
      const sx = Math.round(worldX - camX);
      if (sx < -halfW - 12 || sx > this.viewW + halfW + 12) return;
      const topY = GROUND_Y - height;
      this.addHit(`task_prio_${kind}_${id}`, sx - halfW, topY + this.worldOffsetY, halfW * 2, height + 4);
      if (prio && prio.kind === kind && prio.id === id) {
        this.drawPriorityDownArrow(ctx, w, sx, topY - 4);
      }
    };

    if (w.hall.underConstruction) {
      const targetLv = Math.max(w.hall.level + 1, w.hall.targetLevel ?? w.hall.level + 1);
      const nextH = Math.min(58, 30 + Math.max(0, targetLv - 2) * 3.5);
      registerTarget('hall', 0, w.hall.x, 42, Math.round(nextH + 24));
    }

    for (const tr of w.trees) {
      if (tr.marked && !tr.chopped) {
        registerTarget('tree', tr.id, tr.x, 12, Math.max(24, tr.height));
      }
    }
    for (const r of w.rocks) {
      if (r.marked && !r.mined) {
        const rh = r.size === 'large' ? 22 : r.size === 'medium' ? 17 : 13;
        registerTarget('rock', r.id, r.x, 13, rh);
      }
    }
    for (const wall of w.walls) {
      if (wall.underConstruction) {
        const wh = Math.max(24, getWallHeight(Math.max(1, wall.targetLevel || wall.level)));
        registerTarget('wall', wall.id, wall.x, 13, wh);
      }
    }
    for (const tw of w.towers) {
      if (tw.underConstruction) {
        const th = Math.max(28, getTowerHeight(Math.max(1, tw.targetLevel || tw.level)));
        registerTarget('tower', tw.id, tw.x, 14, th);
      }
    }
    for (const farm of w.farms) {
      if (farm.underConstruction) {
        registerTarget('farm', farm.id, farm.x, 22, 24);
      }
    }
    for (const camp of w.camps) {
      if (camp.breweryUnderConstruction && !camp.isBrewery) {
        registerTarget('brewery', camp.id, camp.x, 20, 26);
      }
    }
    if (w.forge && w.forge.underConstruction && !w.forge.built) {
      registerTarget('forge', 0, w.forge.x, 18, 28);
    }
    for (const wh of w.warehouses ?? []) {
      if (wh.underConstruction) {
        registerTarget('warehouse', wh.id, wh.x, 16, Math.max(26, 18 + wh.level * 2));
      }
    }
    if (w.boat.underConstruction && !w.boat.built) {
      registerTarget('boat', 0, w.boat.x, 26, 30);
    }
    if (w.dock.underConstruction && !w.dock.built) {
      registerTarget('dock', 0, w.dock.x, 24, 24);
    }
    if (w.preciousMine && w.preciousMine.marked) {
      registerTarget('mine', w.preciousMine.id, w.preciousMine.x, 22, 36);
    }
    if (w.yggdrasilTree && w.yggdrasilTree.marked) {
      registerTarget('yggdrasil', w.yggdrasilTree.id, w.yggdrasilTree.x, 24, 52);
    }
  }

  private drawVillagers(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const v of w.villagers) {
      if (v.state === 'embarked') continue;
      const sx = Math.round(v.x - camX);
      if (sx < -20 || sx > this.viewW + 20) continue;
      this.drawSingleVillager(ctx, w, v, sx);
    }
  }

  private drawSingleVillager(ctx: CanvasRenderingContext2D, w: WorldState, v: Villager, sx: number): void {
    let baseY = GROUND_Y;
    if (v.role === 'archer' && v.assignedTowerId) {
      const tw = w.towers.find((item) => item.id === v.assignedTowerId && item.level > 0 && !item.destroyed);
      if (tw && Math.abs(v.x - tw.x) < 11) {
        baseY = GROUND_Y - getTowerHeight(tw.level) - 2;
      }
    }

    const isAscending = v.state === 'tribute_ascending';
    const isMarchingTribute = v.state === 'tribute_march';
    if (isAscending) {
      baseY -= Math.round(v.ascendY ?? 0);
    }

    const walkBob = isAscending
      ? Math.round(Math.sin(w.elapsed * 12) * 1.5)
      : Math.abs(v.vx) > 4
        ? Math.round(Math.abs(Math.sin(v.animTime)) * 1.5)
        : 0;
    const stride = isAscending ? 0 : Math.abs(v.vx) > 4 ? Math.round(Math.sin(v.animTime) * 2) : 0;
    const primary = v.isSummoned ? '#38ef7d' : w.crest.primaryColor;
    const secondary = v.isSummoned ? '#b8ffd2' : w.crest.secondaryColor;

    ctx.save();
    if (isAscending) {
      const fade = Math.max(0.25, 1 - (v.ascendY ?? 0) / 140);
      ctx.globalAlpha = fade;
      // Glowing celestial rapture halo surrounding the ascending subject
      const godCol = w.godShrine ? GOD_DEFS[w.godShrine.godId].color : '#ffe58a';
      ctx.fillStyle = `${godCol}66`;
      ctx.beginPath();
      ctx.arc(sx, baseY - 9, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 240, 0.5)';
      ctx.fillRect(sx - 4, baseY - 17, 8, 17);
    } else if (v.isSummoned) {
      // Spectral emerald shimmer around Loki's summoned archers & warriors
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = 'rgba(56, 239, 125, 0.24)';
      ctx.beginPath();
      ctx.arc(sx, baseY - 9, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (isMarchingTribute) {
      // Sacred tribute halo above queuing subject's head
      const godCol = w.godShrine ? GOD_DEFS[w.godShrine.godId].color : '#ffe58a';
      ctx.strokeStyle = godCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(sx, baseY - 19 - walkBob, 4, 1.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = v.isSummoned ? '#164d2c' : '#2d2522';
    ctx.fillRect(sx - 2 + stride, baseY - 4, 2, 4);
    ctx.fillRect(sx + 1 - stride, baseY - 4, 2, 4);

    if (v.isSummoned) ctx.fillStyle = '#25b863';
    else if (v.role === 'wanderer') ctx.fillStyle = '#6c5a4c';
    else if (v.role === 'peasant') ctx.fillStyle = '#9c866d';
    else if (v.role === 'warrior') ctx.fillStyle = primary;
    else if (v.role === 'spearman') ctx.fillStyle = '#365678';
    else if (v.role === 'archer') ctx.fillStyle = primary;
    else if (v.role === 'builder') ctx.fillStyle = '#4e5d6c';
    else ctx.fillStyle = '#5c734b';

    ctx.fillRect(sx - 3, baseY - 11 - walkBob, 6, 7);

    if (v.role !== 'wanderer' && v.role !== 'peasant') {
      ctx.fillStyle = secondary;
      ctx.fillRect(sx - 3, baseY - 7 - walkBob, 6, 1);
    }

    ctx.fillStyle = v.isSummoned ? '#a8ffcb' : '#e5be9e';
    ctx.fillRect(sx - 2, baseY - 15 - walkBob, 4, 4);

    if (v.state === 'assaulting') {
      // War-Elder Assault Company golden battle chevron above marching soldiers!
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(sx - 1, baseY - 21 - walkBob, 3, 2);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx, baseY - 22 - walkBob, 1, 2);
    }

    if (v.role === 'warrior') {
      ctx.fillStyle = v.isSummoned ? '#6fffab' : '#9aa8b8';
      ctx.fillRect(sx - 3, baseY - 17 - walkBob, 6, 3);
      ctx.fillStyle = secondary;
      ctx.fillRect(sx - 1, baseY - 16 - walkBob, 2, 1);
      ctx.fillStyle = v.isSummoned ? '#d4ffe5' : '#d4e2f0';
      ctx.fillRect(sx + v.facing * 4, baseY - 16 - walkBob, 2, 7);
      ctx.fillStyle = primary;
      ctx.fillRect(sx - v.facing * 4 - 1, baseY - 12 - walkBob, 4, 6);
      ctx.fillStyle = secondary;
      ctx.fillRect(sx - v.facing * 4, baseY - 10 - walkBob, 2, 2);
    } else if (v.role === 'spearman') {
      // Pointed Nordic Spangenhelm + Tall Polearm Spear!
      ctx.fillStyle = '#8fa3b8';
      ctx.fillRect(sx - 3, baseY - 17 - walkBob, 6, 2);
      ctx.fillStyle = '#c4d6e8';
      ctx.fillRect(sx - 1, baseY - 19 - walkBob, 2, 2);
      // Long angled Nordic wooden spear shaft & gleaming steel/gold tip
      ctx.fillStyle = '#8a5d32';
      ctx.fillRect(sx + v.facing * 3, baseY - 19 - walkBob, 1, 14);
      ctx.fillStyle = '#e6f2ff';
      ctx.fillRect(sx + v.facing * 3 - 1, baseY - 23 - walkBob, 3, 4);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx + v.facing * 3, baseY - 19 - walkBob, 1, 1);
    } else if (v.role === 'archer') {
      ctx.fillStyle = primary;
      ctx.fillRect(sx - 3, baseY - 16 - walkBob, 6, 2);
      ctx.fillStyle = v.isSummoned ? '#9affc3' : '#c48d4e';
      ctx.fillRect(sx + v.facing * 3, baseY - 13 - walkBob, 2, 7);
    } else if (v.role === 'builder') {
      ctx.fillStyle = primary;
      ctx.fillRect(sx - 3, baseY - 16 - walkBob, 6, 2);
      ctx.fillStyle = '#9aa8b8';
      ctx.fillRect(sx + v.facing * 3, baseY - 14 - walkBob, 3, 2);
      ctx.fillStyle = '#8c6036';
      ctx.fillRect(sx + v.facing * 3, baseY - 12 - walkBob, 1, 5);
    } else if (v.role === 'producer') {
      ctx.fillStyle = '#c9a66b';
      ctx.fillRect(sx - 4, baseY - 16 - walkBob, 8, 2);
      ctx.fillStyle = primary;
      ctx.fillRect(sx - 2, baseY - 11 - walkBob, 4, 2);
      if (v.state === 'fishing' && Math.abs(v.vx) < 2) {
        // Pixel fishing rod casting into the fjord river!
        const dir = v.facing;
        const rodTipX = sx + dir * 14;
        const rodTipY = baseY - 17;
        ctx.strokeStyle = '#9c6e3b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx + dir * 2, baseY - 9);
        ctx.lineTo(rodTipX, rodTipY);
        ctx.stroke();

        // Fishing line dropping down into water with bobbing float
        const bob = Math.round(Math.sin(w.elapsed * 4 + v.id) * 1);
        const floatY = GROUND_Y + 9 + bob;
        ctx.strokeStyle = 'rgba(220, 240, 255, 0.72)';
        ctx.beginPath();
        ctx.moveTo(rodTipX, rodTipY);
        ctx.lineTo(rodTipX + dir * 2, floatY);
        ctx.stroke();

        ctx.fillStyle = '#ff5768';
        ctx.fillRect(rodTipX + dir * 2 - 1, floatY - 1, 2, 2);
        ctx.fillStyle = 'rgba(205, 240, 255, 0.6)';
        ctx.fillRect(rodTipX + dir * 2 - 3, floatY + 1, 6, 1);
      } else {
        ctx.fillStyle = '#7bd468';
        ctx.fillRect(sx + v.facing * 3, baseY - 10 - walkBob, 2, 3);
      }
    } else if (v.role === 'wanderer') {
      ctx.fillStyle = '#4a3d34';
      ctx.fillRect(sx - 2, baseY - 16 - walkBob, 4, 2);
    }

    if (v.carriedCoins > 0) {
      ctx.fillStyle = '#f7d265';
      ctx.fillRect(sx - 1, baseY - 20 - walkBob, 3, 3);
    }

    if (v.carriedResourceKind && (v.carriedResourceAmount ?? 0) > 0) {
      const carryX = sx + v.facing * 2 - 3;
      const carryY = baseY - 19 - walkBob;
      ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
      ctx.fillRect(carryX - 1, carryY - 1, 8, 6);
      this.drawMaterialIcon(ctx, v.carriedResourceKind, carryX, carryY - 1);
    }

    if (v.orderFlashTimer > 0) {
      ctx.fillStyle = secondary;
      ctx.font = 'bold 8px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(v.orderDir < 0 ? '◀' : '▶', sx, baseY - 22 - walkBob);
      ctx.textAlign = 'left';
    }

    ctx.restore();

    // Recruited villagers (everyone except wanderers) can be tapped/clicked to choose left/right!
    if (
      w.mode === 'playing' &&
      v.role !== 'wanderer' &&
      !v.isSummoned &&
      v.state !== 'embarked' &&
      v.state !== 'boarding' &&
      !isAscending &&
      !isMarchingTribute
    ) {
      const screenY = baseY + this.worldOffsetY;
      this.addHit(`villager_pick_${v.id}`, sx - 9, screenY - 22, 18, 25);

      if (w.selectedVillagerId === v.id) {
        const pulse = 0.65 + 0.35 * Math.sin(w.elapsed * 7);
        ctx.strokeStyle = `rgba(255, 229, 138, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - 6.5, baseY - 19.5 - walkBob, 13, 21);
      }
    }
  }

  private drawSelectedVillagerPicker(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const v = w.villagers.find(
      (item) => item.id === w.selectedVillagerId && item.role !== 'wanderer' && item.state !== 'embarked'
    );
    if (!v) return;

    const isPortrait = this.viewH > this.viewW;
    const cx = Math.round(this.viewW / 2);
    const cy = Math.round(this.viewH / 2);

    const triW = isPortrait ? 24 : 20;
    const triH = isPortrait ? 26 : 22;
    const gap = isPortrait ? 26 : 22;

    const leftX = Math.round(cx - gap / 2 - triW);
    const rightX = Math.round(cx + gap / 2);
    const topY = Math.round(cy - triH / 2);

    const drawDirectionTriangle = (
      x: number,
      y: number,
      width: number,
      height: number,
      dir: -1 | 1,
      selected: boolean
    ) => {
      const midY = y + height / 2;

      const traceTriangle = (ox = 0, oy = 0) => {
        ctx.beginPath();
        if (dir < 0) {
          // Pure triangle pointing LEFT (◀)
          ctx.moveTo(x + ox, midY + oy);
          ctx.lineTo(x + width + ox, y + oy);
          ctx.lineTo(x + width + ox, y + height + oy);
        } else {
          // Pure triangle pointing RIGHT (▶)
          ctx.moveTo(x + width + ox, midY + oy);
          ctx.lineTo(x + ox, y + oy);
          ctx.lineTo(x + ox, y + height + oy);
        }
        ctx.closePath();
      };

      ctx.save();
      // Subtle warm gold glow behind the active triangle
      if (selected) {
        const pulse = 0.22 + 0.1 * Math.sin(w.elapsed * 5);
        const glow = ctx.createRadialGradient(
          x + width / 2,
          midY,
          2,
          x + width / 2,
          midY,
          Math.max(width, height) * 0.78
        );
        glow.addColorStop(0, `rgba(255, 212, 76, ${pulse.toFixed(2)})`);
        glow.addColorStop(1, 'rgba(255, 212, 76, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x + width / 2, midY, Math.max(width, height) * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft drop shadow so triangles stay crisp over bright snow or dark night
      traceTriangle(1, 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fill();

      // Main triangle body (rich gold when selected, neutral gray when unselected)
      traceTriangle(0, 0);
      const bodyGrad = ctx.createLinearGradient(0, y, 0, y + height);
      if (selected) {
        bodyGrad.addColorStop(0, '#fff099');
        bodyGrad.addColorStop(0.45, '#f5c138');
        bodyGrad.addColorStop(1, '#b87e12');
      } else {
        bodyGrad.addColorStop(0, '#b0b8c2');
        bodyGrad.addColorStop(0.5, '#7f8994');
        bodyGrad.addColorStop(1, '#545d68');
      }
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Crisp dark contour outline
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = selected ? '#4a2f04' : '#1a2028';
      ctx.stroke();

      ctx.restore();
    };

    const leftActive = v.side === -1;
    const rightActive = v.side === 1;

    drawDirectionTriangle(leftX, topY, triW, triH, -1, leftActive);
    this.addHit('villager_dir_left', leftX - 8, topY - 8, triW + 16, triH + 16);

    drawDirectionTriangle(rightX, topY, triW, triH, 1, rightActive);
    this.addHit('villager_dir_right', rightX - 8, topY - 8, triW + 16, triH + 16);
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const e of w.enemies) {
      const sx = Math.round(e.x - camX);
      if (sx < -24 || sx > this.viewW + 24) continue;
      this.drawSingleEnemy(ctx, w, e, sx);
    }
  }

  private drawSingleEnemy(ctx: CanvasRenderingContext2D, w: WorldState, e: Enemy, sx: number): void {
    const frozen = e.frozenTimer > 0;

    // 1. Aerial Hel Crow (flying enemy hovering above walls!)
    if (e.kind === 'hel_crow') {
      const sy = Math.round(e.y);
      const wing = Math.round(Math.sin(e.animTime * 1.8) * 4);
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : frozen ? '#8ce8ff' : '#1d1629';
      ctx.fillRect(sx - 5, sy - 3, 10, 5);
      // Flapping wings
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#322447';
      ctx.fillRect(sx - 10, sy - 4 - wing, 6, 3);
      ctx.fillRect(sx + 4, sy - 4 + wing, 6, 3);
      // Glowing cyan eye & beak
      ctx.fillStyle = '#6bf7ff';
      ctx.fillRect(sx + e.facing * 3, sy - 2, 2, 1);
      ctx.fillStyle = '#a89cb8';
      ctx.fillRect(sx + e.facing * 5, sy - 1, 2, 2);
      return;
    }

    // 2. Fast Spectral Wolf
    if (e.kind === 'wolf_wraith') {
      const stride = Math.round(Math.sin(e.animTime) * 3);
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : frozen ? '#8ce8ff' : '#263a4d';
      ctx.fillRect(sx - 6, GROUND_Y - 9, 12, 5);
      ctx.fillRect(sx + e.facing * 5 - (e.facing < 0 ? 3 : 0), GROUND_Y - 12, 4, 4);
      ctx.fillStyle = '#182430';
      ctx.fillRect(sx - 5 + stride, GROUND_Y - 4, 2, 4);
      ctx.fillRect(sx + 3 - stride, GROUND_Y - 4, 2, 4);
      ctx.fillStyle = '#6bf7ff';
      ctx.fillRect(sx + e.facing * 7, GROUND_Y - 11, 2, 1);
      return;
    }

    // 3. Giant Frost Troll (boss wall-smasher!)
    if (e.kind === 'frost_troll') {
      const bob = Math.round(Math.abs(Math.sin(e.animTime)) * 2);
      const stride = Math.round(Math.sin(e.animTime) * 3);
      const baseY = GROUND_Y - bob;
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#2d4759';
      ctx.fillRect(sx - 6 + stride, GROUND_Y - 8, 4, 8);
      ctx.fillRect(sx + 2 - stride, GROUND_Y - 8, 4, 8);
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : frozen ? '#9bf0ff' : '#4a6e82';
      ctx.fillRect(sx - 9, baseY - 26, 18, 18);
      // Frosty shoulders & horned head
      ctx.fillStyle = '#b9e0f2';
      ctx.fillRect(sx - 9, baseY - 26, 18, 3);
      ctx.fillStyle = '#3b596b';
      ctx.fillRect(sx - 4, baseY - 32, 8, 6);
      ctx.fillStyle = '#6bf7ff';
      ctx.fillRect(sx + (e.facing > 0 ? 1 : -3), baseY - 30, 2, 2);
      // Heavy club
      ctx.fillStyle = '#5c4128';
      ctx.fillRect(sx + e.facing * 9, baseY - 24, 4, 15);
      return;
    }

    // 4. Draugr Raider & Draugr Brute
    const isBrute = e.kind === 'draugr_brute';
    const bob = Math.round(Math.abs(Math.sin(e.animTime)) * 2);
    const stride = Math.round(Math.sin(e.animTime) * 2.5);
    const bodyW = isBrute ? 10 : 7;
    const bodyH = isBrute ? 12 : 8;
    const baseY = GROUND_Y - bob;

    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#1b2633';
    ctx.fillRect(sx - 3 + stride, GROUND_Y - 5, 2, 5);
    ctx.fillRect(sx + 1 - stride, GROUND_Y - 5, 2, 5);

    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : frozen ? '#8ce8ff' : isBrute ? '#2f4557' : '#253847';
    ctx.fillRect(sx - Math.floor(bodyW / 2), baseY - 5 - bodyH, bodyW, bodyH);

    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : '#85a6b5';
    ctx.fillRect(sx - 2, baseY - 9 - bodyH, 5, 4);
    ctx.fillStyle = '#26303d';
    ctx.fillRect(sx - 3, baseY - 11 - bodyH, 7, 2);
    if (isBrute) {
      ctx.fillStyle = '#c8d6e0';
      ctx.fillRect(sx - 4, baseY - 13 - bodyH, 2, 3);
      ctx.fillRect(sx + 3, baseY - 13 - bodyH, 2, 3);
    }

    ctx.fillStyle = '#6bf7ff';
    ctx.fillRect(sx + (e.facing > 0 ? 1 : -2), baseY - 8 - bodyH, 2, 1);

    ctx.fillStyle = '#8fa3b5';
    ctx.fillRect(sx + e.facing * (isBrute ? 5 : 4), baseY - 12, isBrute ? 3 : 2, isBrute ? 8 : 5);

    if (e.stolenLoot === 'coin') {
      ctx.fillStyle = '#f7d265';
      ctx.fillRect(sx - 2, baseY - 15 - bodyH, 4, 4);
    } else if (e.stolenLoot === 'crown') {
      this.drawCrownSprite(ctx, w, sx, baseY - 16 - bodyH);
    }
  }

  private drawCrownSprite(ctx: CanvasRenderingContext2D, w: WorldState, x: number, y: number): void {
    const preset = CROWN_PRESETS[w.appearance.crownIndex] ?? CROWN_PRESETS[0];
    ctx.fillStyle = preset.gold;
    ctx.fillRect(x - 3, y, 7, 3);
    ctx.fillStyle = preset.shine;
    ctx.fillRect(x - 3, y - 2, 2, 2);
    ctx.fillRect(x, y - 3, 1, 3);
    ctx.fillRect(x + 2, y - 2, 2, 2);
  }

  private drawMonarch(
    ctx: CanvasRenderingContext2D,
    w: WorldState,
    m: Monarch,
    camX: number,
    scale: number,
    screenX: number,
    groundY: number
  ): void {
    const app = m.appearance ?? w.appearance;
    const outfit = OUTFIT_PRESETS[app.outfitIndex] ?? OUTFIT_PRESETS[0];
    const hair = HAIR_PRESETS[app.hairIndex] ?? HAIR_PRESETS[0];
    const horse = HORSE_PRESETS[app.horseIndex] ?? HORSE_PRESETS[0];
    const crestCfg = m.crest ?? w.crest;
    const primary = crestCfg.primaryColor;
    const secondary = crestCfg.secondaryColor;

    const f = m.facing;
    const moving = Math.abs(m.vx) > 6;
    const gallop = moving ? Math.sin(m.animTime) : 0;
    const bob = moving ? Math.round(Math.abs(gallop) * (m.sprinting ? 2.5 : 1.5)) : 0;
    const legA = moving ? Math.round(gallop * 4) : 0;
    const legB = moving ? Math.round(-gallop * 4) : 0;
    const flyOffset = scale === 1 ? Math.round(m.flyY) : 0;

    ctx.save();
    ctx.translate(screenX, groundY);
    ctx.scale(scale, scale);

    // Ground shadow stays on ground even while Harpy flies overhead!
    ctx.fillStyle = flyOffset > 4 ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.28)';
    const shadowW = Math.max(10, 22 - Math.round(flyOffset * 0.2));
    ctx.fillRect(-Math.round(shadowW / 2), -1, shadowW, 2);

    ctx.translate(0, -flyOffset);

    let riderYOffset = 0;

    if (m.mount === 'harpy') {
      // Feathered Winged Harpy (flies high over enemies!)
      const wing = Math.round(Math.sin(w.elapsed * (flyOffset > 2 ? 18 : 6)) * (flyOffset > 2 ? 6 : 2));
      ctx.fillStyle = '#c49648';
      ctx.fillRect(-3, -6, 2, 6);
      ctx.fillRect(2, -6, 2, 6);
      // Wings
      ctx.fillStyle = '#6c428f';
      ctx.fillRect(-14, -15 - bob - wing, 10, 5);
      ctx.fillRect(4, -15 - bob - wing, 10, 5);
      ctx.fillStyle = '#d4a6ff';
      ctx.fillRect(-13, -15 - bob - wing, 8, 2);
      ctx.fillRect(5, -15 - bob - wing, 8, 2);
      // Body & feathered head
      ctx.fillStyle = '#533070';
      ctx.fillRect(-7, -14 - bob, 14, 8);
      ctx.fillStyle = '#d4a6ff';
      ctx.fillRect(f * 5 - (f < 0 ? 4 : 0), -18 - bob, 5, 6);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(f * 9 - (f < 0 ? 3 : 0), -17 - bob, 3, 2);
    } else if (m.mount === 'wolf') {
      // Sleek Giant Nordic Wolf
      ctx.fillStyle = '#526578';
      ctx.fillRect(-8 + legA, -6, 2, 6);
      ctx.fillRect(-5 + legB, -6, 2, 6);
      ctx.fillRect(4 + legB, -6, 2, 6);
      ctx.fillRect(7 + legA, -6, 2, 6);
      ctx.fillStyle = '#7e97b0';
      ctx.fillRect(-10, -13 - bob, 20, 7);
      // Bushy tail
      ctx.fillStyle = '#a7c2db';
      ctx.fillRect(-f * 13 - (f < 0 ? 2 : 0), -14 - bob, 5, 4);
      // Snout + ears + icy eye
      ctx.fillStyle = '#7e97b0';
      ctx.fillRect(f * 7 - (f < 0 ? 4 : 0), -17 - bob, 6, 5);
      ctx.fillRect(f * 11 - (f < 0 ? 3 : 0), -15 - bob, 4, 3);
      ctx.fillStyle = '#cde4f7';
      ctx.fillRect(f * 7, -19 - bob, 2, 2);
      ctx.fillStyle = '#7ef5ff';
      ctx.fillRect(f * 10, -16 - bob, 2, 1);
      riderYOffset = 1;
    } else if (m.mount === 'bear') {
      // Heavy Armored Nordic War-Bear
      ctx.fillStyle = '#4a321e';
      ctx.fillRect(-9 + legA, -7, 4, 7);
      ctx.fillRect(-4 + legB, -7, 4, 7);
      ctx.fillRect(2 + legB, -7, 4, 7);
      ctx.fillRect(6 + legA, -7, 4, 7);
      ctx.fillStyle = '#6e492c';
      ctx.fillRect(-11, -17 - bob, 22, 11);
      // Steel shoulder armor plates
      ctx.fillStyle = '#9aa8b8';
      ctx.fillRect(-7, -17 - bob, 14, 4);
      ctx.fillStyle = '#c9935b';
      ctx.fillRect(-7, -15 - bob, 14, 1);
      // Bear head & snout
      ctx.fillStyle = '#6e492c';
      ctx.fillRect(f * 8 - (f < 0 ? 6 : 0), -18 - bob, 7, 7);
      ctx.fillStyle = '#4a321e';
      ctx.fillRect(f * 13 - (f < 0 ? 3 : 0), -15 - bob, 3, 3);
      ctx.fillStyle = '#ffd15c';
      ctx.fillRect(f * 11, -17 - bob, 2, 1);
      riderYOffset = -2;
    } else if (m.mount === 'sleipnir') {
      // Odin's 8-Legged Steed (Sleipnir!)
      const legC = moving ? Math.round(Math.sin(m.animTime + 1.4) * 4) : 0;
      const legD = moving ? Math.round(-Math.sin(m.animTime + 1.4) * 4) : 0;
      ctx.fillStyle = '#b4c5d6';
      ctx.fillRect(-8 + legA, -7, 2, 7);
      ctx.fillRect(-6 + legC, -7, 2, 7);
      ctx.fillRect(-4 + legB, -7, 2, 7);
      ctx.fillRect(-2 + legD, -7, 2, 7);
      ctx.fillRect(2 + legB, -7, 2, 7);
      ctx.fillRect(4 + legD, -7, 2, 7);
      ctx.fillRect(6 + legA, -7, 2, 7);
      ctx.fillRect(8 + legC, -7, 2, 7);
      // Majestic silver-white coat + golden rune mane
      ctx.fillStyle = '#e2edf7';
      ctx.fillRect(-10, -14 - bob, 20, 7);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(-f * 12, -13 - bob, 4, 6);
      ctx.fillStyle = '#e2edf7';
      ctx.fillRect(f * 6 - (f < 0 ? 4 : 0), -20 - bob, 5, 7);
      ctx.fillRect(f * 9 - (f < 0 ? 5 : 0), -21 - bob, 5, 4);
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(f * 5 - (f < 0 ? 2 : 0), -20 - bob, 2, 6);
      ctx.fillStyle = '#7ef5ff';
      ctx.fillRect(f * 10, -20 - bob, 2, 1);
    } else {
      // Starter Horse, Ice Horse, or Fire Horse
      const isIce = m.mount === 'ice_horse';
      const isFire = m.mount === 'fire_horse';
      const legCol = isIce ? '#66c9e0' : isFire ? '#40211c' : horse.legs;
      const coatCol = isIce ? '#b8f4ff' : isFire ? '#362321' : horse.coat;
      const maneCol = isIce ? '#3ed4f7' : isFire ? (Math.floor(w.elapsed * 12) % 2 === 0 ? '#ff7d38' : '#ffe066') : horse.mane;

      ctx.fillStyle = legCol;
      ctx.fillRect(-7 + legA, -7, 2, 7);
      ctx.fillRect(-4 + legB, -7, 2, 7);
      ctx.fillRect(3 + legB, -7, 2, 7);
      ctx.fillRect(6 + legA, -7, 2, 7);
      if (isFire || isIce) {
        ctx.fillStyle = isFire ? '#ff9838' : '#d6fbff';
        ctx.fillRect(-7 + legA, -2, 2, 2);
        ctx.fillRect(6 + legA, -2, 2, 2);
      }

      ctx.fillStyle = coatCol;
      ctx.fillRect(-9, -14 - bob, 18, 7);
      ctx.fillStyle = maneCol;
      ctx.fillRect(-f * 11, -13 - bob, 3, 5);
      ctx.fillStyle = coatCol;
      ctx.fillRect(f * 6 - (f < 0 ? 4 : 0), -19 - bob, 5, 7);
      ctx.fillRect(f * 9 - (f < 0 ? 5 : 0), -20 - bob, 5, 4);
      ctx.fillStyle = maneCol;
      ctx.fillRect(f * 5 - (f < 0 ? 2 : 0), -19 - bob, 2, 5);
    }

    // Saddle cloth + Mounted Elder (seated behind the Monarch on the horse's back!) + Monarch Rider
    ctx.fillStyle = primary;
    ctx.fillRect(-4, -14 - bob + riderYOffset, 8, 5);
    ctx.fillStyle = secondary;
    ctx.fillRect(-4, -10 - bob + riderYOffset, 8, 1);

    if (m.ridingElderId && scale === 1) {
      this.drawElderSprite(
        ctx,
        w,
        m.ridingElderId,
        -f * 7,
        -10 - bob + riderYOffset,
        f,
        0,
        true
      );
    }

    const isQueen = app.gender === 'queen';

    const capeSway = moving ? (m.sprinting ? 5 : 3) : 1;
    const armor = m.armor ?? {};
    const cloakMetal = armor.cloak ? PRECIOUS_METALS[armor.cloak] : null;
    const chestMetal = armor.chestplate
      ? PRECIOUS_METALS[armor.chestplate]
      : armor.royal_aegis
        ? PRECIOUS_METALS[armor.royal_aegis]
        : null;
    const pauldronMetal = armor.pauldrons ? PRECIOUS_METALS[armor.pauldrons] : null;
    const helmetMetal = armor.helmet ? PRECIOUS_METALS[armor.helmet] : null;

    ctx.fillStyle = cloakMetal ? cloakMetal.color : primary;
    ctx.fillRect(-f * (4 + capeSway) - (f > 0 ? 4 : 0), -21 - bob + riderYOffset, 6 + capeSway, isQueen ? 8 : 7);
    if (cloakMetal) {
      ctx.fillStyle = cloakMetal.highlight;
      ctx.fillRect(-f * (4 + capeSway) - (f > 0 ? 4 : 0), -15 - bob + riderYOffset, 6 + capeSway, 1);
    }

    // Body / Tunic or Royal Gown (+ Forged Precious-Metal Chestplate & Pauldrons!)
    ctx.fillStyle = chestMetal ? chestMetal.color : outfit.tunic;
    ctx.fillRect(-3, -21 - bob + riderYOffset, 6, 8);
    if (chestMetal) {
      ctx.fillStyle = chestMetal.highlight;
      ctx.fillRect(-2, -20 - bob + riderYOffset, 4, 2);
      ctx.fillRect(-1, -18 - bob + riderYOffset, 2, 3);
    }
    if (pauldronMetal) {
      ctx.fillStyle = pauldronMetal.highlight;
      ctx.fillRect(-4, -22 - bob + riderYOffset, 2, 3);
      ctx.fillRect(2, -22 - bob + riderYOffset, 2, 3);
    }
    if (isQueen) {
      // Refined royal waist & flowing skirt hem
      ctx.fillStyle = primary;
      ctx.fillRect(-3, -15 - bob + riderYOffset, 6, 3);
      ctx.fillStyle = secondary;
      ctx.fillRect(-3, -16 - bob + riderYOffset, 6, 1);
      ctx.fillRect(-2, -13 - bob + riderYOffset, 4, 1);
    } else {
      ctx.fillStyle = armor.belt ? PRECIOUS_METALS[armor.belt].highlight : secondary;
      ctx.fillRect(-3, -15 - bob + riderYOffset, 6, 1);
    }

    // Head & Hair (Queen: long flowing hair/braid, no beard; King: Nordic beard)
    ctx.fillStyle = outfit.skin;
    ctx.fillRect(-2, -25 - bob + riderYOffset, 4, 4);
    ctx.fillStyle = hair.color;
    if (isQueen) {
      const hairFlow = moving ? 2 : 1;
      // Crown-framed top hair + flowing mane behind shoulder
      ctx.fillRect(-3, -25 - bob + riderYOffset, 1, 5);
      ctx.fillRect(2, -25 - bob + riderYOffset, 1, 4);
      ctx.fillRect(f > 0 ? -4 - hairFlow : 2, -24 - bob + riderYOffset, 2 + hairFlow, 5);
      ctx.fillRect(f > 0 ? -4 - hairFlow : 3, -19 - bob + riderYOffset, 2, 3);
    } else {
      ctx.fillRect(-3, -25 - bob + riderYOffset, 1, 4);
      // King always sports a regal Nordic beard
      ctx.fillRect(f > 0 ? 0 : -2, -22 - bob + riderYOffset, 3, 3);
      if (outfit.hasBeard) {
        ctx.fillRect(f > 0 ? 1 : -2, -20 - bob + riderYOffset, 2, 1);
      }
    }
    if (helmetMetal) {
      ctx.fillStyle = helmetMetal.color;
      ctx.fillRect(-3, -26 - bob + riderYOffset, 6, 2);
      ctx.fillStyle = helmetMetal.highlight;
      ctx.fillRect(-2, -26 - bob + riderYOffset, 4, 1);
    } else if (outfit.hasHood) {
      ctx.fillStyle = outfit.tunic;
      ctx.fillRect(-3, -26 - bob + riderYOffset, 6, 2);
    }

    if (m.hasCrown) {
      if (m.crownShieldReady) {
        ctx.strokeStyle = 'rgba(132, 232, 255, 0.72)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, -27 - bob + riderYOffset, 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      this.drawCrownSprite(ctx, w, 0, -27 - bob + riderYOffset);
    }

    // Equipped Divine Weapon / Magic Relic held visibly at the Monarch's side!
    if (m.weapon) {
      const wDef = WEAPON_DEFS[m.weapon];
      const wx = f * 5;
      const wy = -19 - bob + riderYOffset;
      const glowReady = (m.weaponCooldown ?? 0) <= 0;
      if (glowReady) {
        ctx.fillStyle = `${wDef.color}3a`;
        ctx.beginPath();
        ctx.arc(wx, wy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (m.weapon === 'thor_hammer') {
        ctx.fillStyle = '#7d522a';
        ctx.fillRect(wx, wy - 1, 1, 6);
        ctx.fillStyle = '#c4d8eb';
        ctx.fillRect(wx - 2, wy - 4, 5, 3);
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx - 1, wy - 3, 3, 1);
      } else if (m.weapon === 'freya_bow') {
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx, wy - 4, 1, 8);
        ctx.fillStyle = '#fff5d6';
        ctx.fillRect(wx + f, wy - 3, 1, 6);
      } else if (m.weapon === 'tyr_shield') {
        ctx.fillStyle = '#3b5873';
        ctx.beginPath();
        ctx.arc(-f * 4, wy + 1, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = wDef.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(-f * 4, wy + 1, 4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (m.weapon === 'loki_staff' || m.weapon === 'baldr_scepter') {
        ctx.fillStyle = '#6b4626';
        ctx.fillRect(wx, wy - 3, 1, 9);
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx - 1, wy - 6, 3, 3);
      } else if (m.weapon === 'staff_fire' || m.weapon === 'staff_ice' || m.weapon === 'staff_thunder') {
        // Sacred Yggdrasil Elemental Staff with pulsing crystal orb
        ctx.fillStyle = '#785028';
        ctx.fillRect(wx, wy - 4, 1, 11);
        ctx.fillStyle = '#d4a650';
        ctx.fillRect(wx - 1, wy - 5, 3, 1);
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx - 1, wy - 8, 3, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(wx, wy - 7, 1, 1);
      } else if (m.weapon === 'ymir_rune') {
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx - 1, wy - 3, 3, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(wx, wy - 2, 1, 3);
      } else if (m.weapon === 'heimdall_horn') {
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx - 1, wy - 1, 4, 2);
        ctx.fillRect(wx + f * 2, wy - 2, 2, 4);
      } else {
        // Gungnir spear / Surtr blade
        ctx.fillStyle = '#734b28';
        ctx.fillRect(wx, wy, 1, 5);
        ctx.fillStyle = wDef.color;
        ctx.fillRect(wx, wy - 6, 2, 6);
      }
    }

    // Subtle pixel name tag in Co-op so teammates recognize each other
    if (scale === 1 && w.monarchs.length > 1) {
      const tag = (m.playerName || app.name || '').trim();
      if (tag) {
        ctx.textAlign = 'center';
        ctx.font = 'bold 5.5px "Silkscreen", monospace';
        ctx.fillStyle = m.playerUid === w.localPlayerUid ? '#ffe58a' : '#8ef7ff';
        ctx.fillText(tag.slice(0, 14), 0, -34 - bob + riderYOffset);
        ctx.textAlign = 'left';
      }
    }

    // Nighttime Torch carried in front hand (always active at dusk/night in gameplay!)
    const carryTorch = scale === 1 && (w.isNight || (w.timeOfDay >= 0.45 && w.timeOfDay < 0.99));
    if (carryTorch) {
      const tx = f * 5;
      const ty = -20 - bob + riderYOffset;
      const flick = Math.floor(w.elapsed * 14) % 3;
      // Arm & wooden torch shaft
      ctx.fillStyle = outfit.tunic;
      ctx.fillRect(f > 0 ? 2 : -4, ty + 2, 3, 2);
      ctx.fillStyle = '#734824';
      ctx.fillRect(tx, ty - 2, 2, 6);
      ctx.fillStyle = '#4a4e57';
      ctx.fillRect(tx - 1, ty - 3, 4, 2);
      // Warm pixel halo directly around flame
      ctx.fillStyle = 'rgba(255, 178, 64, 0.34)';
      ctx.fillRect(tx - 3, ty - 9, 8, 8);
      // 3-layer flickering pixel flame
      ctx.fillStyle = '#ff5e1f';
      ctx.fillRect(tx - 1, ty - 6 - (flick === 1 ? 1 : 0), 4, 3 + (flick === 1 ? 1 : 0));
      ctx.fillStyle = '#ffb52e';
      ctx.fillRect(tx, ty - 7 - (flick === 2 ? 1 : 0), 2, 4);
      ctx.fillStyle = '#fff8bf';
      ctx.fillRect(tx, ty - 5, 2, 2);
      // Rising pixel spark
      const sparkY = ty - 9 - ((Math.floor(w.elapsed * 10) % 4));
      ctx.fillStyle = '#ffe58a';
      ctx.fillRect(tx + (flick === 0 ? 1 : 0), sparkY, 1, 1);
    }

    ctx.restore();

    if (scale === 1) {
      if (!m.hasCrown && m.crownStolenByEnemyId === null) {
        const cx = Math.round(m.crownX - camX);
        const cy = Math.round(m.crownY);
        ctx.fillStyle = 'rgba(255, 224, 102, 0.28)';
        ctx.beginPath();
        ctx.arc(cx, cy - 1, 9, 0, Math.PI * 2);
        ctx.fill();
        this.drawCrownSprite(ctx, w, cx, cy - 2);
      }

      if (m.stamina < 0.98) {
        ctx.fillStyle = 'rgba(8, 14, 24, 0.65)';
        ctx.fillRect(screenX - 10, GROUND_Y + 3, 20, 2);
        ctx.fillStyle = m.exhausted ? '#ff7c7c' : '#a8dcff';
        ctx.fillRect(screenX - 10, GROUND_Y + 3, Math.round(20 * m.stamina), 2);
      }
    }
  }

  private drawCoins(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const c of w.coins) {
      const sx = Math.round(c.x - camX);
      if (sx < -8 || sx > this.viewW + 8) continue;
      const sy = Math.round(c.y);
      ctx.fillStyle = '#b87f14';
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(sx - 1, sy - 2, 2, 3);
    }
  }

  private drawDroppedResources(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const drops = w.droppedResources;
    if (!drops || drops.length === 0) return;
    for (const d of drops) {
      const sx = Math.round(d.x - camX);
      if (sx < -12 || sx > this.viewW + 12) continue;
      const sy = Math.round(d.y);

      // Subtle dark grounding shadow
      ctx.fillStyle = 'rgba(8, 12, 18, 0.55)';
      ctx.fillRect(sx - 4, GROUND_Y - 1, 8, 2);

      if (d.kind === 'wood') {
        // Tactile stacked cut timber logs
        ctx.fillStyle = '#3b2211';
        ctx.fillRect(sx - 4, sy - 4, 8, 5);
        ctx.fillStyle = '#8a582e';
        ctx.fillRect(sx - 3, sy - 3, 6, 3);
        ctx.fillStyle = '#c48d4e';
        ctx.fillRect(sx - 3, sy - 3, 2, 3);
        ctx.fillStyle = '#e8bc82';
        ctx.fillRect(sx - 2, sy - 2, 1, 1);
        ctx.fillStyle = '#6b4220';
        ctx.fillRect(sx - 1, sy - 2, 4, 1);
      } else if (d.kind === 'stone') {
        // Faceted quarried granite chunk
        ctx.fillStyle = '#2f3740';
        ctx.fillRect(sx - 4, sy - 4, 8, 5);
        ctx.fillStyle = '#7e8c9c';
        ctx.fillRect(sx - 3, sy - 3, 6, 3);
        ctx.fillStyle = '#c4d2e0';
        ctx.fillRect(sx - 2, sy - 4, 4, 2);
        ctx.fillStyle = '#eef5fc';
        ctx.fillRect(sx - 2, sy - 4, 2, 1);
      } else if (d.kind === 'iron') {
        // Gleaming steel-iron ingot
        ctx.fillStyle = '#202b38';
        ctx.fillRect(sx - 4, sy - 3, 8, 4);
        ctx.fillStyle = '#6da6d8';
        ctx.fillRect(sx - 3, sy - 2, 6, 2);
        ctx.fillStyle = '#e0f3ff';
        ctx.fillRect(sx - 2, sy - 3, 4, 1);
      } else {
        // Sparkling precious metal ore/ingot (Copper, Bronze, Silver, Gold, Mithril, etc.)
        const accent = getStorageResourceAccent(d.kind);
        ctx.fillStyle = '#181e28';
        ctx.fillRect(sx - 4, sy - 4, 8, 5);
        ctx.fillStyle = accent.color;
        ctx.fillRect(sx - 3, sy - 3, 6, 3);
        ctx.fillStyle = accent.highlight;
        ctx.fillRect(sx - 2, sy - 4, 4, 2);
        // Periodic metallic glint
        if (Math.sin(w.elapsed * 6 + d.id) > 0.55) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 1, sy - 4, 2, 1);
        }
      }
    }
  }

  private drawFlyingCoins(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const fc of w.flyingCoins) {
      if (fc.progress < 0) continue;
      const p = Math.min(1, fc.progress);
      const ease = 1 - Math.pow(1 - p, 2);
      const wx = lerp(fc.startX, fc.targetX, ease);
      const arcH = 26 + Math.min(18, Math.abs(fc.targetX - fc.startX) * 0.22);
      const wy = lerp(fc.startY, fc.targetY, ease) - Math.sin(p * Math.PI) * arcH;
      const sx = Math.round(wx - camX);
      const sy = Math.round(wy + this.worldOffsetY);
      const spinThin = Math.sin(p * Math.PI * 5) > 0.72;

      if (fc.currency === 'diamond') {
        ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
        ctx.fillRect(sx - 3, sy - 4, 6, 8);
        ctx.fillStyle = '#2da8c4';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
        ctx.fillStyle = '#7ef5ff';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 2, 2, 2);
      } else {
        const halfW = spinThin ? 2 : 3;
        const fullW = spinThin ? 4 : 6;
        ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
        ctx.fillRect(sx - halfW - 1, sy - 3, fullW + 2, 6);
        ctx.fillRect(sx - halfW, sy - 4, fullW, 8);
        ctx.fillStyle = '#b87f14';
        ctx.fillRect(sx - halfW, sy - 3, fullW, 6);
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(sx - halfW + 1, sy - 2, Math.max(2, fullW - 2), 4);
        ctx.fillStyle = '#fff9d6';
        ctx.fillRect(sx - halfW + 1, sy - 2, 2, 2);
      }
    }
  }

  private drawArrows(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const a of w.arrows) {
      const sx = Math.round(a.x - camX);
      if (sx < -12 || sx > this.viewW + 12) continue;
      const sy = Math.round(a.y);
      const angle = Math.atan2(a.vy, a.vx);
      const dx = Math.cos(angle) * 5;
      const dy = Math.sin(angle) * 5;
      ctx.strokeStyle = '#e8dfc8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx - dx, sy - dy);
      ctx.lineTo(sx + dx, sy + dy);
      ctx.stroke();
    }
  }

  private drawWorldParticles(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    for (const p of w.particles) {
      if (p.kind === 'snow') continue;
      const sx = Math.round(p.x - camX);
      if (sx < -8 || sx > this.viewW + 8) continue;
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(sx, Math.round(p.y), p.size, p.size);
      if (p.kind === 'stone' && p.size >= 3) {
        ctx.fillStyle = 'rgba(215, 228, 244, 0.38)';
        ctx.fillRect(sx, Math.round(p.y), p.size - 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawLighting(ctx: CanvasRenderingContext2D, w: WorldState, camX: number, nightFactor: number): void {
    ctx.fillStyle = w.isBloodMoon
      ? `rgba(26, 6, 14, ${(nightFactor * 0.34).toFixed(2)})`
      : `rgba(6, 14, 28, ${(nightFactor * 0.36).toFixed(2)})`;
    ctx.fillRect(0, 0, this.viewW, this.waterScreenY);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const drawGlow = (worldX: number, y: number, radius: number, color: string) => {
      const sx = Math.round(worldX - camX);
      const sy = Math.round(y + this.worldOffsetY);
      if (sx < -radius || sx > this.viewW + radius) return;
      const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, radius);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
    };

    if (w.isNight || (w.timeOfDay >= 0.45 && w.timeOfDay < 0.99)) {
      const torchFlick = Math.sin(w.elapsed * 15) * 3.5 + Math.cos(w.elapsed * 23) * 1.5;
      for (const monarch of w.monarchs) {
        const torchWorldX = monarch.x + monarch.facing * 6;
        const torchY = GROUND_Y - 23 - Math.round(monarch.flyY);
        drawGlow(
          torchWorldX,
          torchY,
          74 + torchFlick,
          `rgba(255, 168, 68, ${(0.36 * nightFactor).toFixed(2)})`
        );
        drawGlow(
          torchWorldX,
          torchY,
          28 + torchFlick * 0.4,
          `rgba(255, 224, 132, ${(0.28 * nightFactor).toFixed(2)})`
        );
      }
    }

    if (w.hall.level >= 1) {
      const flick = Math.sin(w.elapsed * 11) * 4;
      drawGlow(w.hall.x, GROUND_Y - 12, (w.hall.level >= 2 ? 78 : 56) + flick, `rgba(255, 160, 58, ${(0.32 * nightFactor).toFixed(2)})`);
    }
    for (const c of w.camps) {
      drawGlow(c.x + 12, GROUND_Y - 6, 36, `rgba(255, 138, 46, ${(0.25 * nightFactor).toFixed(2)})`);
    }
    for (const wall of w.walls) {
      if (wall.level >= 2 && !wall.destroyed) {
        drawGlow(wall.x, GROUND_Y - 34, 42, `rgba(255, 165, 65, ${(0.26 * nightFactor).toFixed(2)})`);
      }
    }
    for (const portal of w.portals) {
      if (!portal.destroyed) {
        drawGlow(portal.x, GROUND_Y - 22, 64, `rgba(88, 224, 255, ${(0.26 * nightFactor).toFixed(2)})`);
      }
    }

    ctx.restore();
  }

  private drawWaterReflection(ctx: CanvasRenderingContext2D, w: WorldState, nightFactor: number): void {
    this.reflectionCtx.imageSmoothingEnabled = false;
    this.reflectionCtx.clearRect(0, 0, this.viewW, this.waterScreenY);
    this.reflectionCtx.drawImage(
      ctx.canvas,
      0,
      0,
      Math.round(this.viewW * this.renderScale),
      Math.round(this.waterScreenY * this.renderScale),
      0,
      0,
      this.viewW,
      this.waterScreenY
    );

    const waterH = Math.max(10, this.viewH - this.waterScreenY);
    const waterGrad = ctx.createLinearGradient(0, this.waterScreenY, 0, this.viewH);
    const islWater = getIslandDef(w.currentIsland).theme.waterTintDay;
    const wTop = lerpRGB(islWater, { r: 7, g: 16, b: 28 }, nightFactor);
    const wBot = lerpRGB(
      { r: Math.round(islWater.r * 0.45), g: Math.round(islWater.g * 0.45), b: Math.round(islWater.b * 0.5) },
      { r: 3, g: 8, b: 16 },
      nightFactor
    );
    waterGrad.addColorStop(0, rgbStr(wTop));
    waterGrad.addColorStop(1, rgbStr(wBot));
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, this.waterScreenY, this.viewW, waterH);

    ctx.save();
    const reflScale = Math.min(1.45, Math.max(0.88, (this.waterScreenY - 6) / Math.max(1, waterH)));
    for (let dy = 0; dy < waterH; dy += 2) {
      const srcY = Math.max(0, this.waterScreenY - 4 - Math.floor(dy * reflScale));
      const depthRatio = dy / Math.max(1, waterH);
      const waveAmp = Math.min(4.5, 1 + dy * 0.032);
      const wave = Math.round(Math.sin(w.elapsed * 2.8 + dy * 0.28) * waveAmp);
      ctx.globalAlpha = Math.max(0.08, 0.44 * (1 - depthRatio * 0.65));
      ctx.drawImage(
        this.reflectionCanvas,
        0,
        srcY,
        this.viewW,
        2,
        wave,
        this.waterScreenY + dy,
        this.viewW,
        2
      );
    }
    ctx.restore();

    ctx.fillStyle = `rgba(185, 225, 250, ${lerp(0.16, 0.1, nightFactor).toFixed(2)})`;
    for (let i = 0; i < 16; i++) {
      const sx = Math.round(((i * 73 + w.elapsed * (8 + (i % 3) * 4)) % (this.viewW + 40)) - 20);
      const sy = this.waterScreenY + 4 + ((i * 11) % Math.max(6, waterH - 8));
      ctx.fillRect(sx, sy, 12 + (i % 4) * 5, 1);
    }

    ctx.fillStyle = `rgba(190, 224, 242, ${lerp(0.32, 0.14, nightFactor).toFixed(2)})`;
    ctx.fillRect(0, this.waterScreenY, this.viewW, 1);
  }

  private drawSnowParticles(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const season = w.season ?? 'spring';
    for (let i = 0; i < w.particles.length; i++) {
      const p = w.particles[i];
      if (p.kind !== 'snow') continue;
      if (season === 'winter') {
        ctx.globalAlpha = Math.min(1, p.alpha * 1.15);
        ctx.fillStyle = '#e4f2fc';
      } else if (season === 'autumn') {
        ctx.globalAlpha = p.alpha * 0.85;
        ctx.fillStyle = i % 2 === 0 ? '#e8933d' : '#c95c2b';
      } else if (season === 'spring') {
        if (i % 2 === 1) continue;
        ctx.globalAlpha = p.alpha * 0.65;
        ctx.fillStyle = i % 4 === 0 ? '#ffd1e6' : '#fff3b0';
      } else {
        // Summer: light sparse warm pollen/firefly motes
        if (i % 3 !== 0) continue;
        ctx.globalAlpha = p.alpha * 0.42;
        ctx.fillStyle = '#ffe999';
      }
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawMaterialIcon(
    ctx: CanvasRenderingContext2D,
    kind: StorageResourceKind | 'bank',
    x: number,
    y: number
  ): void {
    if (kind === 'wood') {
      ctx.fillStyle = '#8a5a32';
      ctx.fillRect(x, y + 1, 6, 4);
      ctx.fillStyle = '#c48d4e';
      ctx.fillRect(x, y + 1, 2, 4);
      ctx.fillStyle = '#5c381c';
      ctx.fillRect(x + 2, y + 2, 4, 1);
    } else if (kind === 'stone') {
      ctx.fillStyle = '#7e8c9c';
      ctx.fillRect(x, y + 1, 6, 4);
      ctx.fillStyle = '#b4c2d0';
      ctx.fillRect(x + 1, y, 4, 3);
    } else if (kind === 'iron') {
      ctx.fillStyle = '#6f8296';
      ctx.fillRect(x, y + 2, 6, 3);
      ctx.fillStyle = '#d2e2f2';
      ctx.fillRect(x + 1, y + 1, 4, 2);
    } else if (kind === 'bank') {
      ctx.fillStyle = '#d9a738';
      ctx.fillRect(x, y + 1, 6, 4);
      ctx.fillStyle = '#fff2a6';
      ctx.fillRect(x + 1, y + 2, 4, 1);
    } else {
      // Gleaming precious ore / metal ingot icon (Copper, Bronze, Silver, Gold, Mithril, etc.)
      const accent = getStorageResourceAccent(kind);
      ctx.fillStyle = '#181e28';
      ctx.fillRect(x, y + 1, 6, 4);
      ctx.fillStyle = accent.color;
      ctx.fillRect(x, y + 2, 6, 3);
      ctx.fillRect(x + 1, y + 1, 4, 2);
      ctx.fillStyle = accent.highlight;
      ctx.fillRect(x + 1, y + 1, 3, 1);
      ctx.fillRect(x + 1, y + 2, 2, 1);
    }
  }

  private drawWithdrawCoinIcon(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    topY: number,
    enabled: boolean
  ): void {
    ctx.save();
    if (!enabled) ctx.globalAlpha = 0.36;
    const coinX = Math.round(centerX - 3.5);
    const coinY = Math.round(topY - 1);
    this.drawMinimalCoinIcon(ctx, coinX, coinY);

    // Crisp downward pixel arrow directly below the coin (sacar moedas)
    const ax = Math.round(centerX);
    const ay = coinY + 8;
    ctx.fillStyle = 'rgba(8, 12, 18, 0.8)';
    ctx.fillRect(ax - 3, ay - 1, 7, 2);
    ctx.fillRect(ax - 2, ay + 1, 5, 2);
    ctx.fillRect(ax - 1, ay + 3, 3, 1);

    ctx.fillStyle = enabled ? '#7cf78c' : '#9fb2c4';
    ctx.fillRect(ax - 2, ay, 5, 1);
    ctx.fillRect(ax - 1, ay + 1, 3, 1);
    ctx.fillRect(ax, ay + 2, 1, 1);
    ctx.restore();
  }

  private drawFloatingPrompt(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const pr = w.activePrompt;
    if (!pr) return;
    const sx = Math.round(pr.x - camX);
    const bob = Math.round(Math.sin(w.elapsed * 5) * 1.2);
    const sy = Math.round(pr.y + this.worldOffsetY + bob);

    const isDiamond = pr.currency === 'diamond';
    const isBanker = pr.targetType === 'banker';
    const isBlocked = Boolean(pr.blockedReason);
    const isMobile =
      this.viewW < 420 ||
      (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));

    const rightRailW = this.getTopRightRailReserve();
    const rightRailBottom = this.getTopRightRailBottom();
    const minPromptRowY = isBanker ? 38 : 26;

    // Fixed coin slot row anchored at sy - 8 so flying coins land dead-center inside each slot!
    // Only clamps if user dragged the horizon extremely high so it never overlaps top HUD bars.
    const coinRowY = Math.max(minPromptRowY, sy - (isMobile ? 10 : 8));
    const nearRightRail = coinRowY - (isBanker ? 18 : 6) < rightRailBottom;
    const rightClampLimit = nearRightRail ? this.viewW - rightRailW - 6 : this.viewW - 8;

    // 1. BLOCKED PROMPT — minimalist pixel padlock only (zero text phrases; the Spirit Advisor explains!)
    if (isBlocked) {
      const lx = Math.round(Math.max(18, Math.min(rightClampLimit - 10, sx)));
      const ly = Math.round(coinRowY);
      ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
      ctx.fillRect(lx - 5, ly - 5, 10, 11);
      // Shackle
      ctx.fillStyle = '#c4a878';
      ctx.fillRect(lx - 2, ly - 4, 4, 1);
      ctx.fillRect(lx - 3, ly - 3, 1, 3);
      ctx.fillRect(lx + 2, ly - 3, 1, 3);
      // Padlock body
      ctx.fillStyle = '#b08646';
      ctx.fillRect(lx - 4, ly, 8, 5);
      ctx.fillStyle = '#332215';
      ctx.fillRect(lx - 1, ly + 2, 2, 2);
      this.lastPromptBounds = { left: lx - 6, top: ly - 6, right: lx + 6, bottom: ly + 7 };
      return;
    }

    // 2. BANKER PROMPT (ONLY shown when passing near Banker — enlarged touch targets on mobile!)
    //    Row 1: [Coin icon] [Total Gold]  [+X% in green]
    //    Row 2: [Deposit Coin Slot]   [Withdraw Coin + Down Arrow Button]
    if (isBanker) {
      const marginX = isMobile ? 46 : 38;
      const centerX = Math.max(marginX, Math.min(rightClampLimit - marginX + 8, sx));
      const balance = pr.bankBalance ?? w.banker.balance;
      const ratePct = pr.bankRatePct ?? getBankerDailyRatePct(w.hall.level);
      const balTxt = `${balance}`;
      const pctTxt = `+${ratePct}%`;

      ctx.font = 'bold 8px "Silkscreen", monospace';
      const balW = Math.ceil(ctx.measureText(balTxt).width);
      ctx.font = 'bold 7.5px "Silkscreen", monospace';
      const pctW = Math.ceil(ctx.measureText(pctTxt).width);
      const infoTotalW = 8 + balW + 7 + pctW;
      const infoStartX = Math.round(centerX - infoTotalW / 2);
      const infoY = coinRowY - (isMobile ? 9 : 6);

      // Coin icon + total coins in the bank
      this.drawMinimalCoinIcon(ctx, infoStartX, infoY - 6);
      ctx.textAlign = 'left';
      ctx.font = 'bold 8px "Silkscreen", monospace';
      ctx.fillStyle = '#ffe58a';
      ctx.fillText(balTxt, infoStartX + 9, infoY);

      // Green yield percentage right beside it
      ctx.font = 'bold 7.5px "Silkscreen", monospace';
      ctx.fillStyle = '#6fe87b';
      ctx.fillText(pctTxt, infoStartX + 9 + balW + 6, infoY);

      const btnOffset = isMobile ? 20 : 10;
      const depCenterX = centerX - btnOffset;
      const wdCenterX = centerX + btnOffset;

      // Left control: Deposit Slot (1 coin per click, jumping from monarch into this slot!)
      const depSize = isMobile ? 11 : 7;
      const depSlotX = Math.round(depCenterX - depSize / 2);
      ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
      ctx.fillRect(depSlotX - 1, coinRowY - 1, depSize + 2, depSize + 2);
      ctx.fillStyle = pr.pending > 0 ? 'rgba(255, 224, 102, 0.35)' : 'rgba(247, 210, 101, 0.16)';
      ctx.fillRect(depSlotX, coinRowY, depSize, depSize);
      ctx.strokeStyle = pr.pending > 0 ? '#fff5bd' : '#f7d265';
      ctx.lineWidth = 1;
      ctx.strokeRect(depSlotX + 0.5, coinRowY + 0.5, depSize - 1, depSize - 1);
      const bankerHitTop = isMobile ? coinRowY - 8 : coinRowY - 5;
      const bankerHitH = isMobile ? 38 : 21;
      if (isMobile) {
        this.addHit('prompt_coin_slot', depCenterX - 19, bankerHitTop, 38, bankerHitH);
      } else {
        this.addHit('prompt_coin_slot', depCenterX - 9, bankerHitTop, 18, bankerHitH);
      }

      // Right control: Withdraw Button (coin icon + downward arrow -> coins jump out to monarch!)
      this.drawWithdrawCoinIcon(ctx, wdCenterX, isMobile ? coinRowY + 1 : coinRowY, balance > 0);
      if (isMobile) {
        this.addHit('prompt_bank_withdraw', wdCenterX - 19, bankerHitTop, 38, bankerHitH);
      } else {
        this.addHit('prompt_bank_withdraw', wdCenterX - 9, bankerHitTop, 18, bankerHitH);
      }

      const bankerVisualTop = Math.min(infoY - 8, bankerHitTop);
      const bankerLeft = Math.min(infoStartX - 2, depCenterX - (isMobile ? 14 : 9));
      const bankerRight = Math.max(infoStartX + infoTotalW + 2, wdCenterX + (isMobile ? 14 : 9));
      this.lastPromptBounds = {
        left: bankerLeft,
        top: bankerVisualTop,
        right: bankerRight,
        bottom: coinRowY + depSize + 6,
      };

      ctx.textAlign = 'left';
      return;
    }

    // 3. STANDARD COMMAND PROMPTS — pure iconic coin/diamond slots & material icons (zero floating text phrases or dark backing box!)
    const isLargeCost = pr.cost > 10;
    const slotSize = isMobile ? 10 : 7;
    const slotStep = isMobile ? 13 : 10;
    const slotsW = isLargeCost ? (isMobile ? 96 : 78) : pr.cost * slotStep - (slotStep - slotSize);

    const matItems: Array<{ kind: 'wood' | 'stone' | 'iron'; need: number; have: number }> = [];
    if (pr.woodCost && pr.woodCost > 0) matItems.push({ kind: 'wood', need: pr.woodCost, have: w.resources.wood });
    if (pr.stoneCost && pr.stoneCost > 0) matItems.push({ kind: 'stone', need: pr.stoneCost, have: w.resources.stone });
    if (pr.ironCost && pr.ironCost > 0) matItems.push({ kind: 'iron', need: pr.ironCost, have: w.resources.iron });
    const matItemW = 24;
    const matsW = matItems.length * matItemW;

    const spanW = Math.max(slotsW, matsW, isMobile ? 42 : 24);
    const halfSpan = Math.ceil(spanW / 2);
    const centerX = Math.max(
      halfSpan + 8,
      Math.min(rightClampLimit - halfSpan, sx)
    );

    // Generous tappable hit area directly over & below the floating coin slots (compact top padding so it never overlaps buttons above!)
    const hitW = isMobile ? Math.max(spanW + 34, 86) : spanW + 16;
    const hitTopPad = isMobile ? 8 : 5;
    const hitH = isMobile
      ? Math.max(26 + (matItems.length > 0 ? 14 : 0) + 12, 48)
      : 18 + (matItems.length > 0 ? 12 : 0);
    const hitTop = coinRowY - hitTopPad;
    this.addHit('prompt_coin_slot', Math.round(centerX - hitW / 2), hitTop, hitW, hitH);

    // Floating Coin / Diamond Slots (vibrate gently if coin/diamond is missing!)
    const curShake = this.getResourceShake(w, isDiamond ? 'diamond' : 'coin');
    if (isLargeCost) {
      const barW = isMobile ? 58 : 46;
      const barH = isMobile ? 9 : 5;
      const barX = Math.round(centerX - barW / 2 - 10 + curShake.dx);
      const barY = Math.round(coinRowY + curShake.dy);
      this.drawMinimalCoinIcon(ctx, barX - 10, barY + (isMobile ? 1 : 0));

      ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
      ctx.fillRect(barX - 1, barY, barW + 2, barH + 2);
      ctx.fillStyle = curShake.active ? 'rgba(255, 110, 110, 0.28)' : 'rgba(247, 210, 101, 0.2)';
      ctx.fillRect(barX, barY + 1, barW, barH);
      ctx.fillStyle = curShake.active ? '#ff8e7a' : '#f7d265';
      ctx.fillRect(barX, barY + 1, Math.round(barW * Math.min(1, pr.paid / pr.cost)), barH);

      ctx.textAlign = 'left';
      ctx.fillStyle = curShake.active ? '#ff8e7a' : '#ffe58a';
      ctx.font = 'bold 7px "Silkscreen", monospace';
      ctx.fillText(`${pr.paid}/${pr.cost}`, barX + barW + 4, barY + (isMobile ? 8 : 6));
    } else {
      const startX = Math.round(centerX - slotsW / 2 + curShake.dx);
      const slotY = Math.round(coinRowY + curShake.dy);
      const fullCol = curShake.active ? '#ff857a' : isDiamond ? '#7ef5ff' : '#f7d265';
      const shineCol = isDiamond ? '#ebfeff' : '#fff5bd';
      const emptyCol = curShake.active
        ? 'rgba(255, 110, 110, 0.28)'
        : isDiamond
          ? 'rgba(126, 245, 255, 0.20)'
          : 'rgba(247, 210, 101, 0.20)';
      for (let i = 0; i < pr.cost; i++) {
        const cx = startX + i * slotStep;
        // Subtle 1px dark pixel contour tightly hugging each slot so it stays readable over bright sky
        ctx.fillStyle = 'rgba(8, 12, 18, 0.75)';
        ctx.fillRect(cx - 1, slotY - 1, slotSize + 2, slotSize + 2);
        if (i < pr.paid) {
          ctx.fillStyle = fullCol;
          ctx.fillRect(cx, slotY, slotSize, slotSize);
          ctx.fillStyle = shineCol;
          ctx.fillRect(cx + 1, slotY + 1, isMobile ? 3 : 2, isMobile ? 3 : 2);
        } else {
          ctx.fillStyle = emptyCol;
          ctx.fillRect(cx, slotY, slotSize, slotSize);
          ctx.strokeStyle = i < pr.paid + pr.pending ? shineCol : fullCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(cx + 0.5, slotY + 0.5, slotSize - 1, slotSize - 1);
        }
      }
    }

    // Material requirements row (Wood / Stone / Iron icons + required amounts; missing items vibrate gently!)
    if (matItems.length > 0) {
      let mx = Math.round(centerX - matsW / 2 + 2);
      const my = coinRowY + slotSize + (isMobile ? 7 : 4);
      ctx.textAlign = 'left';
      ctx.font = 'bold 6.5px "Silkscreen", monospace';
      for (const item of matItems) {
        const sh = this.getResourceShake(w, item.kind);
        const ix = Math.round(mx + sh.dx);
        const iy = Math.round(my + sh.dy);
        this.drawMaterialIcon(ctx, item.kind, ix, iy);
        ctx.fillStyle = item.have >= item.need ? '#a7f0ad' : sh.active ? '#ff5c5c' : '#ff7b7b';
        ctx.fillText(`${item.need}`, ix + 8, iy + 5);
        mx += matItemW;
      }
    }

    this.lastPromptBounds = {
      left: Math.round(centerX - halfSpan) - 3,
      top: coinRowY - 3,
      right: Math.round(centerX + halfSpan) + 3,
      bottom: coinRowY + slotSize + (matItems.length > 0 ? (isMobile ? 16 : 12) : 3),
    };
    ctx.textAlign = 'left';
  }

  private getResourceShake(
    w: WorldState,
    key: ResourceShakeKey
  ): { dx: number; dy: number; active: boolean } {
    const rem = w.resourceShakeTimers?.[key] ?? 0;
    if (rem <= 0) return { dx: 0, dy: 0, active: false };
    const decay = Math.min(1, rem / 0.45);
    return {
      dx: Math.round(Math.sin(rem * 54) * 2.2 * decay * 2) / 2,
      dy: Math.round(Math.cos(rem * 42) * 0.65 * decay * 2) / 2,
      active: true,
    };
  }

  // =========================================================================
  // TOP HUD (Adapts to Portrait + Landscape & Reserves Top-Right for Menu Btn)
  // =========================================================================
  private drawPixelIcon(
    ctx: CanvasRenderingContext2D,
    kind: 'hammer' | 'sword' | 'spear' | 'bow' | 'seed',
    x: number,
    y: number
  ): void {
    if (kind === 'hammer') {
      ctx.fillStyle = '#9e7040';
      ctx.fillRect(x + 3, y + 3, 2, 7);
      ctx.fillStyle = '#bcc9d6';
      ctx.fillRect(x + 1, y + 1, 7, 3);
      ctx.fillStyle = '#e6f0f8';
      ctx.fillRect(x + 1, y + 1, 7, 1);
    } else if (kind === 'sword') {
      ctx.fillStyle = '#dce7f2';
      ctx.fillRect(x + 4, y + 0, 2, 6);
      ctx.fillStyle = '#9aa8b8';
      ctx.fillRect(x + 5, y + 1, 1, 5);
      ctx.fillStyle = '#efc462';
      ctx.fillRect(x + 2, y + 6, 6, 2);
      ctx.fillStyle = '#7a4b2a';
      ctx.fillRect(x + 4, y + 8, 2, 2);
    } else if (kind === 'spear') {
      ctx.fillStyle = '#8a5d32';
      ctx.fillRect(x + 4, y + 3, 1, 7);
      ctx.fillStyle = '#e6f2ff';
      ctx.fillRect(x + 3, y + 0, 3, 4);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(x + 4, y + 3, 1, 1);
    } else if (kind === 'bow') {
      ctx.fillStyle = '#c48d4e';
      ctx.fillRect(x + 2, y + 1, 2, 2);
      ctx.fillRect(x + 1, y + 3, 2, 4);
      ctx.fillRect(x + 2, y + 7, 2, 2);
      ctx.fillStyle = '#e6e1d3';
      ctx.fillRect(x + 4, y + 1, 1, 8);
      ctx.fillStyle = '#9ec4e0';
      ctx.fillRect(x + 3, y + 4, 5, 1);
    } else {
      ctx.fillStyle = '#d9b25f';
      ctx.fillRect(x + 3, y + 5, 4, 4);
      ctx.fillStyle = '#fff0b3';
      ctx.fillRect(x + 4, y + 6, 1, 2);
      ctx.fillStyle = '#6fd472';
      ctx.fillRect(x + 4, y + 2, 2, 3);
      ctx.fillRect(x + 2, y + 1, 2, 2);
      ctx.fillRect(x + 6, y + 2, 2, 2);
    }
  }

  private toRoman(num: number): string {
    const n = Math.max(1, Math.floor(num));
    const table: Array<[number, string]> = [
      [1000, 'M'],
      [900, 'CM'],
      [500, 'D'],
      [400, 'CD'],
      [100, 'C'],
      [90, 'XC'],
      [50, 'L'],
      [40, 'XL'],
      [10, 'X'],
      [9, 'IX'],
      [5, 'V'],
      [4, 'IV'],
      [1, 'I'],
    ];
    let rem = n;
    let out = '';
    for (const [val, sym] of table) {
      while (rem >= val) {
        out += sym;
        rem -= val;
      }
    }
    return out;
  }

  private drawMinimalCoinIcon(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
    ctx.fillRect(rx + 1, ry, 5, 7);
    ctx.fillRect(rx, ry + 1, 7, 5);
    ctx.fillStyle = '#c98d1e';
    ctx.fillRect(rx + 1, ry + 1, 5, 5);
    ctx.fillStyle = '#f7d265';
    ctx.fillRect(rx + 1, ry + 1, 4, 4);
    ctx.fillStyle = '#fff6c4';
    ctx.fillRect(rx + 2, ry + 1, 2, 2);
  }

  private drawMinimalDiamondIcon(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
    ctx.fillRect(rx + 2, ry - 1, 3, 9);
    ctx.fillRect(rx + 1, ry, 5, 7);
    ctx.fillRect(rx, ry + 2, 7, 3);
    ctx.fillStyle = '#1f98c7';
    ctx.fillRect(rx + 2, ry, 3, 7);
    ctx.fillRect(rx + 1, ry + 1, 5, 5);
    ctx.fillRect(rx, ry + 2, 7, 3);
    ctx.fillStyle = '#6cf0ff';
    ctx.fillRect(rx + 2, ry + 1, 3, 5);
    ctx.fillRect(rx + 1, ry + 2, 5, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx + 2, ry + 1, 1, 2);
  }

  private drawSeasonPixelIcon(
    ctx: CanvasRenderingContext2D,
    season: Season,
    x: number,
    y: number,
    grayscale = false
  ): void {
    const rx = Math.round(x);
    const ry = Math.round(y);

    // Subtle dark pixel contour behind icon so it reads clearly against bright skies & dark nights
    ctx.fillStyle = grayscale ? 'rgba(8, 12, 18, 0.52)' : 'rgba(8, 12, 18, 0.72)';
    ctx.fillRect(rx + 1, ry, 7, 9);
    ctx.fillRect(rx, ry + 1, 9, 7);

    if (season === 'spring') {
      // Primavera: 5-petal pink blossom + golden center + emerald leaf
      ctx.fillStyle = grayscale ? '#848d96' : '#ff7ec2';
      ctx.fillRect(rx + 3, ry + 1, 3, 2); // top petal
      ctx.fillRect(rx + 1, ry + 3, 2, 3); // left petal
      ctx.fillRect(rx + 6, ry + 3, 2, 3); // right petal
      ctx.fillRect(rx + 2, ry + 6, 3, 2); // bottom-left petal
      ctx.fillStyle = grayscale ? '#b8c0c9' : '#ffcce6';
      ctx.fillRect(rx + 4, ry + 1, 1, 1);
      ctx.fillRect(rx + 2, ry + 3, 1, 1);
      ctx.fillRect(rx + 6, ry + 3, 1, 1);
      ctx.fillStyle = grayscale ? '#cfd6de' : '#ffe866';
      ctx.fillRect(rx + 3, ry + 3, 3, 3); // golden pollen center
      ctx.fillStyle = grayscale ? '#6f7882' : '#6fe87b';
      ctx.fillRect(rx + 6, ry + 6, 2, 2); // spring leaf
      return;
    }

    if (season === 'summer') {
      // Verão: radiant golden sun with 8-way rays
      ctx.fillStyle = grayscale ? '#78818a' : '#ff9f24';
      ctx.fillRect(rx + 4, ry, 1, 2);     // N ray
      ctx.fillRect(rx + 4, ry + 7, 1, 2); // S ray
      ctx.fillRect(rx, ry + 4, 2, 1);     // W ray
      ctx.fillRect(rx + 7, ry + 4, 2, 1); // E ray
      ctx.fillRect(rx + 1, ry + 1, 1, 1); // NW
      ctx.fillRect(rx + 7, ry + 1, 1, 1); // NE
      ctx.fillRect(rx + 1, ry + 7, 1, 1); // SW
      ctx.fillRect(rx + 7, ry + 7, 1, 1); // SE
      ctx.fillStyle = grayscale ? '#9ea7b0' : '#ffd84d';
      ctx.fillRect(rx + 2, ry + 2, 5, 5); // sun disk
      ctx.fillStyle = grayscale ? '#d2d8df' : '#fff8c2';
      ctx.fillRect(rx + 3, ry + 3, 3, 3); // bright core
      return;
    }

    if (season === 'autumn') {
      // Outono: warm maple/oak autumn leaf in burnt-orange & amber + stem
      ctx.fillStyle = grayscale ? '#626a73' : '#c23e18';
      ctx.fillRect(rx + 2, ry + 2, 5, 4);
      ctx.fillRect(rx + 1, ry + 3, 7, 2);
      ctx.fillStyle = grayscale ? '#8a939e' : '#f07b24';
      ctx.fillRect(rx + 3, ry + 1, 3, 5);
      ctx.fillRect(rx + 2, ry + 2, 5, 3);
      ctx.fillStyle = grayscale ? '#bcc4ce' : '#ffbe47';
      ctx.fillRect(rx + 4, ry + 2, 2, 2);
      ctx.fillStyle = grayscale ? '#4f5760' : '#7a4218';
      ctx.fillRect(rx + 4, ry + 6, 1, 2); // stem
      ctx.fillRect(rx + 5, ry + 7, 1, 1);
      return;
    }

    // Inverno: crystalline glacial snowflake (cyan + pure white)
    ctx.fillStyle = grayscale ? '#8d96a1' : '#7ef2ff';
    ctx.fillRect(rx + 4, ry + 1, 1, 7); // vertical axis
    ctx.fillRect(rx + 1, ry + 4, 7, 1); // horizontal axis
    ctx.fillRect(rx + 2, ry + 2, 1, 1); // diagonals
    ctx.fillRect(rx + 6, ry + 2, 1, 1);
    ctx.fillRect(rx + 2, ry + 6, 1, 1);
    ctx.fillRect(rx + 6, ry + 6, 1, 1);
    ctx.fillStyle = grayscale ? '#c8d0d9' : '#ffffff';
    ctx.fillRect(rx + 4, ry + 3, 1, 3);
    ctx.fillRect(rx + 3, ry + 4, 3, 1);
  }

  /**
   * Cinematic text-free Vertical 4-Season Carousel shown when seasons change:
   * - All 4 seasons appear vertically stacked at the center of the screen
   * - Departing season glides smoothly to the LEFT and fades to grayscale
   * - Incoming season glides into the exact center and blooms into full color with a soft seasonal aura
   */
  private drawSeasonTransitionCarousel(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const st = w.seasonTransition;
    if (!st) return;

    const tSec = Math.max(0, Math.min(st.duration, st.timer));
    const d = Math.max(1, st.duration);

    // Smooth overlay fade-in & fade-out envelope
    let overlayAlpha = 1;
    if (tSec < 0.55) {
      const p = tSec / 0.55;
      overlayAlpha = 1 - Math.pow(1 - p, 2);
    } else if (tSec > d - 0.6) {
      const p = (tSec - (d - 0.6)) / 0.6;
      overlayAlpha = Math.max(0, 1 - p * p);
    }
    if (overlayAlpha <= 0.01) return;

    // Smooth cubic ease-in-out for the carousel scroll & left-exit / center-entry transition
    const shiftStart = 0.72;
    const shiftDur = 1.62;
    const rawShift = Math.max(0, Math.min(1, (tSec - shiftStart) / shiftDur));
    const shift =
      rawShift < 0.5
        ? 4 * rawShift * rawShift * rawShift
        : 1 - Math.pow(-2 * rawShift + 2, 3) / 2;

    const isPortrait = this.viewH > this.viewW;
    const cx = Math.round(this.viewW / 2);
    const cy = Math.round(this.viewH / 2);
    const itemGap = isPortrait ? 34 : 28;
    const leftDrift = isPortrait ? 24 : 20;
    const activeScale = isPortrait ? 3.2 : 2.8;
    const inactiveScale = isPortrait ? 1.8 : 1.6;

    const seasonAccent: Record<Season, string> = {
      spring: '#ff96cf',
      summer: '#ffd84d',
      autumn: '#f08a30',
      winter: '#7ef2ff',
    };

    const ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];
    const fromIdx = Math.max(0, ORDER.indexOf(st.fromSeason));

    ctx.save();

    // Gentle atmospheric vignette behind the vertical carousel so icons shine crisply
    const vigR = Math.max(this.viewW, this.viewH) * 0.58;
    const vig = ctx.createRadialGradient(cx, cy, 12, cx, cy, vigR);
    vig.addColorStop(0, `rgba(5, 11, 20, ${(0.56 * overlayAlpha).toFixed(3)})`);
    vig.addColorStop(0.55, `rgba(5, 11, 20, ${(0.28 * overlayAlpha).toFixed(3)})`);
    vig.addColorStop(1, 'rgba(5, 11, 20, 0)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Subtle vertical carousel rail connecting the 4 stacked season icons
    ctx.fillStyle = `rgba(205, 224, 242, ${(0.14 * overlayAlpha).toFixed(3)})`;
    ctx.fillRect(cx, Math.round(cy - itemGap * 1.65), 1, Math.round(itemGap * 3.3));

    // Soft glowing aura around the active centered season (crossfades from old season accent to new season accent)
    const drawSeasonAura = (season: Season, ax: number, ay: number, strength: number) => {
      if (strength <= 0.02) return;
      const pulse = 0.24 + 0.08 * Math.sin(w.elapsed * 4.5);
      const rAura = isPortrait ? 28 : 24;
      const grad = ctx.createRadialGradient(ax, ay, 3, ax, ay, rAura);
      const col = seasonAccent[season];
      const alphaHex = Math.round(Math.min(1, pulse * strength * overlayAlpha) * 255)
        .toString(16)
        .padStart(2, '0');
      grad.addColorStop(0, `${col}${alphaHex}`);
      grad.addColorStop(1, `${col}00`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ax, ay, rAura, 0, Math.PI * 2);
      ctx.fill();
    };

    // Build all 4 stacked season descriptors relative to fromIdx:
    // rel = -1 (above), 0 (fromSeason at center), +1 (toSeason below center), +2 (bottom of stack)
    const items = [-1, 0, 1, 2].map((baseSlot) => {
      const season = ORDER[(fromIdx + baseSlot + 4) % 4];
      const slot = baseSlot - shift; // scrolls smoothly upward by 1 full slot
      const y = cy + slot * itemGap;

      const isFrom = baseSlot === 0;
      const isTo = baseSlot === 1;

      let x = cx;
      let scale = inactiveScale;
      let colorMix = 0;
      let alpha = 0.56;

      if (isFrom) {
        // Departing season: glides LEFT + upward, shrinks, and turns GRAY
        x = cx - leftDrift * shift;
        scale = activeScale + (inactiveScale - activeScale) * shift;
        colorMix = 1 - shift;
        alpha = 1 - 0.36 * shift;
      } else if (isTo) {
        // Incoming season: sweeps from below/slightly right into EXACT CENTER, grows, and blooms COLORFUL
        x = cx + leftDrift * 0.35 * (1 - shift);
        scale = inactiveScale + (activeScale - inactiveScale) * shift;
        colorMix = shift;
        alpha = 0.64 + 0.36 * shift;
      } else {
        // Outer stacked seasons stay subtly dimmed in grayscale
        const distFromCenter = Math.abs(slot);
        alpha = Math.max(0.18, 0.52 - Math.max(0, distFromCenter - 1) * 0.28);
        scale = inactiveScale * 0.9;
      }

      return { season, x, y, scale, colorMix, alpha, isFrom, isTo };
    });

    // Draw inactive outer seasons first, then departing, then incoming on top
    items.sort((a, b) => a.colorMix - b.colorMix);

    for (const it of items) {
      if (it.colorMix > 0.04) {
        drawSeasonAura(it.season, it.x, it.y, it.colorMix);
      }

      const finalAlpha = Math.max(0, Math.min(1, it.alpha * overlayAlpha));
      if (finalAlpha <= 0.01) continue;

      ctx.save();
      ctx.translate(Math.round(it.x), Math.round(it.y));
      ctx.scale(it.scale, it.scale);

      // Base crisp grayscale pixel icon
      ctx.globalAlpha = finalAlpha;
      this.drawSeasonPixelIcon(ctx, it.season, -4.5, -4.5, true);

      // Smooth crossfade to full vibrant color as colorMix approaches 1
      if (it.colorMix > 0.01) {
        ctx.globalAlpha = finalAlpha * it.colorMix;
        this.drawSeasonPixelIcon(ctx, it.season, -4.5, -4.5, false);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private drawHud(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const monarch = this.getLocalMonarch(w);
    if (!monarch) return;

    const isNarrow = this.viewW < 380;
    const menuReserve = this.getTopRightRailReserve(); // Safe clearance for top-right Menu button (☰) at any button scale 1–5

    const countRole = (role: Villager['role']) => {
      let left = 0;
      let right = 0;
      for (const v of w.villagers) {
        if (v.role === role && v.state !== 'embarked') {
          if (v.side === -1) left++;
          else right++;
        }
      }
      return { left, right, total: left + right };
    };

    const warriors = countRole('warrior');
    const spearmen = countRole('spearman');
    const builders = countRole('builder');
    const archers = countRole('archer');
    const producers = countRole('producer');

    // Track progressive discovery: icons only appear once the player has obtained at least 1!
    const disc = (w.discoveredHud = w.discoveredHud ?? {});
    if (monarch.diamonds > 0) disc.diamond = true;
    if (monarch.coins > 0) disc.coin = true;
    if (w.resources.wood > 0) disc.wood = true;
    if (w.resources.stone > 0) disc.stone = true;
    if (w.resources.iron > 0) disc.iron = true;
    if (warriors.total > 0) disc.sword = true;
    if (spearmen.total > 0) disc.spear = true;
    if (builders.total > 0) disc.hammer = true;
    if (archers.total > 0) disc.bow = true;
    if (producers.total > 0) disc.seed = true;

    // 1. TOP-RIGHT: Pixel-art Season Icon + Current Day Roman Numeral directly to the left of the Menu button
    const dayRoman = this.toRoman(w.day);
    ctx.font = 'bold 10px "Silkscreen", monospace';
    const romanW = Math.ceil(ctx.measureText(dayRoman).width);
    const romanRightX = this.viewW - menuReserve - 4;
    const activeSeason: Season = w.season ?? getSeasonForDay(w.day);
    const seasonIconX = romanRightX - romanW - 12;
    this.drawSeasonPixelIcon(ctx, activeSeason, seasonIconX, 8);

    ctx.textAlign = 'right';
    ctx.fillStyle = w.isBloodMoon ? '#ff6b78' : w.isNight ? '#a8d8ff' : '#ffe89c';
    ctx.fillText(dayRoman, romanRightX, 16);
    ctx.textAlign = 'left';

    const isSquareHud = isSquareViewport(this.viewW, this.viewH);
    const isMobileHud =
      isSquareHud ||
      this.viewW < 420 ||
      (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    const rightLimit = seasonIconX - 8;
    const row1Y = 15;
    const row2Y = 30;
    let cx = 8;
    let cy = row1Y;

    const ensureRoom = (neededW: number) => {
      if (cx > 8 && cx + neededW > rightLimit) {
        cx = 8;
        cy = row2Y;
      }
    };

    // Mobile/square vertical stack cursor: starts at top-left (Diamonds above Coins, then materials, then workers)
    let stackX = 8;
    const stackStartY = row1Y;
    let stackY = stackStartY;
    const stackStep = isSquareHud ? 14 : 16;
    const advanceStack = (extraGap = 0) => {
      stackY += stackStep + extraGap;
      if (stackY > this.viewH - 42) {
        stackX += 46;
        stackY = stackStartY;
      }
    };

    // Crisp pixel chevron (▾ collapsed / ▴ expanded) for square-screen HUD drawers
    const drawHudChevron = (x: number, y: number, open: boolean, color: string) => {
      ctx.fillStyle = color;
      if (open) {
        ctx.fillRect(x + 2, y, 1, 1);
        ctx.fillRect(x + 1, y + 1, 3, 1);
        ctx.fillRect(x, y + 2, 5, 1);
      } else {
        ctx.fillRect(x, y, 5, 1);
        ctx.fillRect(x + 1, y + 1, 3, 1);
        ctx.fillRect(x + 2, y + 2, 1, 1);
      }
    };

    // Miniature themed citizen icon wearing the Kingdom's crest colors (primary tunic + secondary trim)
    const drawThemedCitizenIcon = (x: number, y: number) => {
      // Hair / hood
      ctx.fillStyle = w.crest.secondaryColor;
      ctx.fillRect(x + 2, y, 4, 2);
      // Face
      ctx.fillStyle = '#e5be9e';
      ctx.fillRect(x + 2, y + 2, 4, 2);
      // Kingdom-themed tunic & belt
      ctx.fillStyle = w.crest.primaryColor;
      ctx.fillRect(x + 1, y + 4, 6, 4);
      ctx.fillStyle = w.crest.secondaryColor;
      ctx.fillRect(x + 1, y + 6, 6, 1);
      // Tiny boots
      ctx.fillStyle = '#2a221d';
      ctx.fillRect(x + 2, y + 8, 1, 2);
      ctx.fillRect(x + 5, y + 8, 1, 2);
    };

    // 2. TOP-LEFT GROUP 1: Diamond & Coin at the top (NO dark backgrounds!)
    let drewGroup1 = false;
    ctx.font = 'bold 8.5px "Silkscreen", monospace';
    const coinShake = this.getResourceShake(w, 'coin');
    const diamShake = this.getResourceShake(w, 'diamond');
    const showCoin = disc.coin || coinShake.active;
    const showDiam = disc.diamond || diamShake.active;

    if (isMobileHud) {
      // Mobile / Square: Diamond stacked cleanly ABOVE Coin in the left vertical HUD column!
      if (showDiam) {
        const txt = `${monarch.diamonds}`;
        this.drawMinimalDiamondIcon(ctx, stackX + diamShake.dx, stackY - 6 + diamShake.dy);
        ctx.fillStyle = diamShake.active ? '#ff7b7b' : '#a8f8ff';
        ctx.fillText(txt, stackX + 9 + diamShake.dx, stackY + diamShake.dy);
        advanceStack();
        drewGroup1 = true;
      }
      if (showCoin) {
        const txt = `${monarch.coins}`;
        this.drawMinimalCoinIcon(ctx, stackX + coinShake.dx, stackY - 6 + coinShake.dy);
        ctx.fillStyle = coinShake.active ? '#ff7b7b' : '#ffe58a';
        ctx.fillText(txt, stackX + 9 + coinShake.dx, stackY + coinShake.dy);
        advanceStack();
        drewGroup1 = true;
      }
    } else {
      if (showDiam) {
        const txt = `${monarch.diamonds}`;
        const wItem = 9 + Math.ceil(ctx.measureText(txt).width);
        ensureRoom(wItem);
        this.drawMinimalDiamondIcon(ctx, cx + diamShake.dx, cy - 6 + diamShake.dy);
        ctx.fillStyle = diamShake.active ? '#ff7b7b' : '#a8f8ff';
        ctx.fillText(txt, cx + 9 + diamShake.dx, cy + diamShake.dy);
        cx += wItem + 8;
        drewGroup1 = true;
      }

      if (showCoin) {
        const txt = `${monarch.coins}`;
        const wItem = 9 + Math.ceil(ctx.measureText(txt).width);
        ensureRoom(wItem);
        this.drawMinimalCoinIcon(ctx, cx + coinShake.dx, cy - 6 + coinShake.dy);
        ctx.fillStyle = coinShake.active ? '#ff7b7b' : '#ffe58a';
        ctx.fillText(txt, cx + 9 + coinShake.dx, cy + coinShake.dy);
        cx += wItem + 6;
        drewGroup1 = true;
      }
    }

    // 3. GROUP 2: Wood, Stone, Iron icons + count/cap (also briefly appear & vibrate if missing or full!)
    const resItems: Array<{ kind: 'wood' | 'stone' | 'iron'; count: number; cap: number; color: string }> = [];
    if (disc.wood || (w.resourceShakeTimers?.wood ?? 0) > 0) {
      resItems.push({ kind: 'wood', count: w.resources.wood, cap: getResourceStorageCap(w, 'wood'), color: '#e8bc82' });
    }
    if (disc.stone || (w.resourceShakeTimers?.stone ?? 0) > 0) {
      resItems.push({ kind: 'stone', count: w.resources.stone, cap: getResourceStorageCap(w, 'stone'), color: '#d4e0ec' });
    }
    if (disc.iron || (w.resourceShakeTimers?.iron ?? 0) > 0) {
      resItems.push({ kind: 'iron', count: w.resources.iron, cap: getResourceStorageCap(w, 'iron'), color: '#9ed2ff' });
    }

    // Island Precious Ore & Forged Armor compact indicators (progressive: shown once obtained or shaking)
    const curMetalId = getIslandMetalId(w.currentIsland);
    const curMetal = PRECIOUS_METALS[curMetalId];
    const curOreQty = w.resources.preciousOres?.[curMetalId] ?? 0;
    const oreShake = this.getResourceShake(w, 'ore');
    const showOre = curOreQty > 0 || oreShake.active;
    const armorCount = Object.keys(monarch.armor ?? {}).length;

    // Sacred Yggdrasil Wood & Elemental Stones compact indicators (progressive: shown once obtained or shaking)
    const yggQty = w.resources.yggdrasilWood ?? 0;
    const yggShake = this.getResourceShake(w, 'yggdrasil');
    const showYgg = yggQty > 0 || yggShake.active;
    const elemShake = this.getResourceShake(w, 'elemental_stone');
    const ownedStones = (['fire', 'ice', 'thunder'] as const).filter(
      (k) => (w.resources.elementalStones?.[k] ?? 0) > 0
    );

    const hasAnyResourceItem = resItems.length > 0 || showOre || armorCount > 0 || showYgg || ownedStones.length > 0;
    const anyResourceShaking =
      (w.resourceShakeTimers?.wood ?? 0) > 0 ||
      (w.resourceShakeTimers?.stone ?? 0) > 0 ||
      (w.resourceShakeTimers?.iron ?? 0) > 0 ||
      oreShake.active ||
      yggShake.active ||
      elemShake.active;

    // On square viewports, resources are folded behind a clean icon+chevron toggle (mutually exclusive with citizens!)
    const showResourcesRows = !isSquareHud || this.squareHudDrawer === 'resources';
    const drawerBtnScale = Math.max(0.82, Math.min(1.42, getButtonScale()));
    if (isSquareHud && hasAnyResourceItem) {
      const openRes = this.squareHudDrawer === 'resources';
      const btnX = stackX - 2;
      const btnY = stackY - 9;
      const btnW = 24;
      const btnH = 14;
      const hitW = Math.round(btnW * drawerBtnScale);
      const hitH = Math.round(btnH * drawerBtnScale);
      this.addHit('hud_toggle_resources', btnX - 3, btnY - 2, hitW + 8, hitH + 4);

      ctx.save();
      ctx.translate(btnX, btnY);
      ctx.scale(drawerBtnScale, drawerBtnScale);
      ctx.fillStyle = openRes ? 'rgba(20, 34, 52, 0.88)' : 'rgba(10, 18, 30, 0.72)';
      ctx.fillRect(0, 0, btnW, btnH);
      ctx.strokeStyle = anyResourceShaking
        ? '#ff7b7b'
        : openRes
          ? 'rgba(239, 196, 98, 0.78)'
          : 'rgba(154, 182, 208, 0.42)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, btnW - 1, btnH - 1);

      // Miniature stacked wood + stone bundle icon
      this.drawMaterialIcon(ctx, 'wood', 3, 2);
      this.drawMaterialIcon(ctx, 'stone', 7, 6);
      drawHudChevron(16, 6, openRes, anyResourceShaking ? '#ff7b7b' : openRes ? '#ffe58a' : '#cde2f5');
      ctx.restore();
      advanceStack(Math.max(2, Math.round(hitH - 11)));
    }

    if (showResourcesRows) {
      if (resItems.length > 0) {
        ctx.font = 'bold 7px "Silkscreen", monospace';
        if (isMobileHud) {
          for (const item of resItems) {
            const sh = this.getResourceShake(w, item.kind);
            const isFull = item.count >= item.cap;
            this.drawMaterialIcon(ctx, item.kind, stackX + sh.dx, stackY - 5 + sh.dy);
            ctx.fillStyle = sh.active ? '#ff7b7b' : isFull ? '#ffba52' : item.color;
            ctx.fillText(`${item.count}/${item.cap}`, stackX + 9 + sh.dx, stackY + sh.dy);
            advanceStack();
          }
        } else {
          if (drewGroup1 && cx > 8) cx += isNarrow ? 10 : 16; // Respiro maior
          const group2EstW = resItems.reduce(
            (acc, it) => acc + 8 + Math.ceil(ctx.measureText(`${it.count}/${it.cap}`).width) + 7,
            0
          );
          if (cx > 8 && cx + group2EstW > rightLimit) {
            cx = 8;
            cy = row2Y;
          }
          for (const item of resItems) {
            const txt = `${item.count}/${item.cap}`;
            const wItem = 8 + Math.ceil(ctx.measureText(txt).width);
            ensureRoom(wItem);
            const sh = this.getResourceShake(w, item.kind);
            const isFull = item.count >= item.cap;
            this.drawMaterialIcon(ctx, item.kind, cx + sh.dx, cy - 5 + sh.dy);
            ctx.fillStyle = sh.active ? '#ff7b7b' : isFull ? '#ffba52' : item.color;
            ctx.fillText(txt, cx + 8 + sh.dx, cy + sh.dy);
            cx += wItem + 7;
          }
        }
      }

      if (showOre || armorCount > 0) {
        ctx.font = 'bold 7px "Silkscreen", monospace';
        if (isMobileHud) {
          if (showOre) {
            const ox = stackX + oreShake.dx;
            const oy = stackY + oreShake.dy;
            ctx.fillStyle = curMetal.color;
            ctx.fillRect(ox + 1, oy - 5, 5, 4);
            ctx.fillStyle = curMetal.highlight;
            ctx.fillRect(ox + 2, oy - 4, 2, 2);
            ctx.fillStyle = oreShake.active ? '#ff7b7b' : curMetal.highlight;
            ctx.fillText(`${curOreQty}`, ox + 9, oy);
            advanceStack();
          }
          if (armorCount > 0) {
            ctx.fillStyle = '#c4d4e6';
            ctx.fillRect(stackX + 1, stackY - 6, 5, 5);
            ctx.fillStyle = '#ffe58a';
            ctx.fillRect(stackX + 2, stackY - 5, 3, 2);
            ctx.fillStyle = '#ffe58a';
            ctx.fillText(`${armorCount}/9`, stackX + 9, stackY);
            advanceStack();
          }
        } else {
          if ((drewGroup1 || resItems.length > 0) && cx > 8) cx += 6;
          if (showOre) {
            const txt = `${curOreQty}`;
            const wItem = 8 + Math.ceil(ctx.measureText(txt).width);
            ensureRoom(wItem);
            const ox = cx + oreShake.dx;
            const oy = cy + oreShake.dy;
            ctx.fillStyle = curMetal.color;
            ctx.fillRect(ox + 1, oy - 5, 5, 4);
            ctx.fillStyle = curMetal.highlight;
            ctx.fillRect(ox + 2, oy - 4, 2, 2);
            ctx.fillStyle = oreShake.active ? '#ff7b7b' : curMetal.highlight;
            ctx.fillText(txt, ox + 8, oy);
            cx += wItem + 6;
          }
          if (armorCount > 0) {
            const txt = `${armorCount}/9`;
            const wItem = 8 + Math.ceil(ctx.measureText(txt).width);
            ensureRoom(wItem);
            ctx.fillStyle = '#c4d4e6';
            ctx.fillRect(cx + 1, cy - 6, 5, 5);
            ctx.fillStyle = '#ffe58a';
            ctx.fillRect(cx + 2, cy - 5, 3, 2);
            ctx.fillStyle = '#ffe58a';
            ctx.fillText(txt, cx + 8, cy);
            cx += wItem + 6;
          }
        }
      }

      if (showYgg || ownedStones.length > 0) {
        ctx.font = 'bold 7px "Silkscreen", monospace';
        if (isMobileHud) {
          if (showYgg) {
            const yx = stackX + yggShake.dx;
            const yy = stackY + yggShake.dy;
            ctx.fillStyle = '#805226';
            ctx.fillRect(yx + 2, yy - 4, 3, 4);
            ctx.fillStyle = '#62e088';
            ctx.fillRect(yx + 1, yy - 6, 5, 3);
            ctx.fillStyle = '#ffe27a';
            ctx.fillRect(yx + 2, yy - 6, 2, 1);
            ctx.fillStyle = yggShake.active ? '#ff7b7b' : '#9cf5b8';
            ctx.fillText(`${yggQty}`, yx + 9, yy);
            advanceStack();
          }
          if (ownedStones.length > 0) {
            let gx = stackX + elemShake.dx;
            const gy = stackY + elemShake.dy;
            for (const st of ownedStones) {
              const stDef = ELEMENTAL_STONE_DEFS[st];
              ctx.fillStyle = stDef.color;
              ctx.fillRect(gx + 1, gy - 6, 4, 5);
              ctx.fillRect(gx + 2, gy - 7, 2, 7);
              ctx.fillStyle = stDef.highlight;
              ctx.fillRect(gx + 2, gy - 5, 1, 2);
              gx += 7;
            }
            advanceStack();
          }
        } else {
          if (cx > 8) cx += 5;
          if (showYgg) {
            const txt = `${yggQty}`;
            const wItem = 8 + Math.ceil(ctx.measureText(txt).width);
            ensureRoom(wItem);
            const yx = cx + yggShake.dx;
            const yy = cy + yggShake.dy;
            ctx.fillStyle = '#805226';
            ctx.fillRect(yx + 2, yy - 4, 3, 4);
            ctx.fillStyle = '#62e088';
            ctx.fillRect(yx + 1, yy - 6, 5, 3);
            ctx.fillStyle = '#ffe27a';
            ctx.fillRect(yx + 2, yy - 6, 2, 1);
            ctx.fillStyle = yggShake.active ? '#ff7b7b' : '#9cf5b8';
            ctx.fillText(txt, yx + 8, yy);
            cx += wItem + 5;
          }
          if (ownedStones.length > 0) {
            const wGems = ownedStones.length * 7 + 2;
            ensureRoom(wGems);
            for (const st of ownedStones) {
              const stDef = ELEMENTAL_STONE_DEFS[st];
              const gx = cx + elemShake.dx;
              const gy = cy + elemShake.dy;
              ctx.fillStyle = stDef.color;
              ctx.fillRect(gx + 1, gy - 6, 4, 5);
              ctx.fillRect(gx + 2, gy - 7, 2, 7);
              ctx.fillStyle = stDef.highlight;
              ctx.fillRect(gx + 2, gy - 5, 1, 2);
              cx += 7;
            }
            cx += 3;
          }
        }
      }
    }

    // 4. GROUP 3: Sword, Spear, Hammer, Bow, Seed with LEFT count & RIGHT count!
    const unitItems: Array<{
      id: string;
      icon: 'sword' | 'spear' | 'hammer' | 'bow' | 'seed';
      cmd: CommandMode;
      counts: { left: number; right: number; total: number };
    }> = [];
    if (disc.sword) unitItems.push({ id: 'hud_cmd_attack', icon: 'sword', cmd: 'attack', counts: warriors });
    if (disc.spear) unitItems.push({ id: 'hud_cmd_spear', icon: 'spear', cmd: 'spear', counts: spearmen });
    if (disc.hammer) unitItems.push({ id: 'hud_cmd_build', icon: 'hammer', cmd: 'build', counts: builders });
    if (disc.bow) unitItems.push({ id: 'hud_cmd_archer', icon: 'bow', cmd: 'archer', counts: archers });
    if (disc.seed) unitItems.push({ id: 'hud_cmd_produce', icon: 'seed', cmd: 'produce', counts: producers });

    if (unitItems.length > 0) {
      ctx.font = 'bold 7px "Silkscreen", monospace';
      const measureUnit = (u: (typeof unitItems)[number]) => {
        const lw = Math.ceil(ctx.measureText(`${u.counts.left}`).width);
        const rw = Math.ceil(ctx.measureText(`${u.counts.right}`).width);
        return { lw, rw, totalW: lw + 1 + 9 + 1 + rw };
      };

      if (isSquareHud) {
        // Square screen: Kingdom-themed Citizen icon + chevron (strictly 1 drawer open at a time!)
        const openCit = this.squareHudDrawer === 'citizens';
        const btnX = stackX - 2;
        const btnY = stackY - 8;
        const btnW = 24;
        const btnH = 14;
        const hitW = Math.round(btnW * drawerBtnScale);
        const hitH = Math.round(btnH * drawerBtnScale);
        this.addHit('hud_toggle_citizens', btnX - 3, btnY - 2, hitW + 8, hitH + 4);

        ctx.save();
        ctx.translate(btnX, btnY);
        ctx.scale(drawerBtnScale, drawerBtnScale);
        ctx.fillStyle = openCit ? 'rgba(20, 34, 52, 0.88)' : 'rgba(10, 18, 30, 0.72)';
        ctx.fillRect(0, 0, btnW, btnH);
        ctx.strokeStyle = openCit ? 'rgba(132, 232, 255, 0.82)' : 'rgba(154, 182, 208, 0.42)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, btnW - 1, btnH - 1);
        drawThemedCitizenIcon(4, 2);
        drawHudChevron(16, 6, openCit, openCit ? '#aef4ff' : '#cde2f5');
        ctx.restore();
        advanceStack(Math.max(3, Math.round(hitH - 10)));

        if (openCit) {
          for (const u of unitItems) {
            const { lw, totalW } = measureUnit(u);
            const active = w.activeCommand === u.cmd;
            const isDetached = w.touchCommandMode === u.cmd;

            const iconX = stackX + lw + 1;
            if (u.cmd !== 'none') {
              this.hudCmdIconPos[u.cmd] = { x: iconX + 4.5, y: stackY - 2.5 };
            }

            this.addHit(u.id, stackX - 4, stackY - 9, Math.max(totalW + 12, 38), 16);

            ctx.save();
            if (isDetached) ctx.globalAlpha = 0.24;
            ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
            ctx.fillText(`${u.counts.left}`, stackX, stackY);
            this.drawPixelIcon(ctx, u.icon, iconX, stackY - 7);
            ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
            ctx.fillText(`${u.counts.right}`, iconX + 10, stackY);
            if (active && !isDetached) {
              ctx.fillStyle = '#ffe066';
              ctx.fillRect(stackX, stackY + 2, totalW, 1);
            }
            ctx.restore();

            advanceStack(1);
          }
        }
      } else if (isMobileHud) {
        if (stackY > stackStartY) {
          // Clean spacing between Resources group and Workers group (no divider line)
          stackY += 14;
          if (stackY > this.viewH - 42) {
            stackX += 46;
            stackY = stackStartY;
          }
        }
        for (const u of unitItems) {
          const { lw, totalW } = measureUnit(u);
          const active = w.activeCommand === u.cmd;
          const isDetached = w.touchCommandMode === u.cmd;

          const iconX = stackX + lw + 1;
          if (u.cmd !== 'none') {
            this.hudCmdIconPos[u.cmd] = { x: iconX + 4.5, y: stackY - 2.5 };
          }

          // Generous thumb-friendly hit area on the left vertical HUD stack
          this.addHit(u.id, stackX - 4, stackY - 10, Math.max(totalW + 12, 38), 18);

          ctx.save();
          if (isDetached) ctx.globalAlpha = 0.24;

          ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
          ctx.fillText(`${u.counts.left}`, stackX, stackY);

          this.drawPixelIcon(ctx, u.icon, iconX, stackY - 7);

          ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
          ctx.fillText(`${u.counts.right}`, iconX + 10, stackY);

          if (active && !isDetached) {
            ctx.fillStyle = '#ffe066';
            ctx.fillRect(stackX, stackY + 2, totalW, 1);
          }
          ctx.restore();

          advanceStack(3);
        }
      } else {
        if ((drewGroup1 || resItems.length > 0) && cx > 8) cx += isNarrow ? 10 : 18; // Respiro maior
        const unitGap = isNarrow ? 11 : 13;
        const group3EstW = Math.max(
          0,
          unitItems.reduce((acc, u) => acc + measureUnit(u).totalW + unitGap, 0) - unitGap
        );
        if (cx > 8 && cx + group3EstW > rightLimit) {
          cx = 8;
          cy = cy === row1Y ? row2Y : row2Y + 14;
        }

        for (const u of unitItems) {
          const { lw, totalW } = measureUnit(u);
          ensureRoom(totalW);
          const active = w.activeCommand === u.cmd;
          const isDetached = w.touchCommandMode === u.cmd;

          // Tappable hit area directly over the transparent icon + numbers (zero dark box!)
          this.addHit(u.id, cx - 2, cy - 10, totalW + 4, 15);

          const iconX = cx + lw + 1;
          if (u.cmd !== 'none') {
            this.hudCmdIconPos[u.cmd] = { x: iconX + 4.5, y: cy - 2.5 };
          }

          ctx.save();
          if (isDetached) ctx.globalAlpha = 0.24;

          // Left count (to the LEFT of the icon)
          ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
          ctx.fillText(`${u.counts.left}`, cx, cy);

          // Pixel icon centered between the two numbers
          this.drawPixelIcon(ctx, u.icon, iconX, cy - 7);

          // Right count (to the RIGHT of the icon)
          ctx.fillStyle = active ? '#ffe58a' : '#dcebf7';
          ctx.fillText(`${u.counts.right}`, iconX + 10, cy);

          // Subtle golden pixel underline only when actively giving a tactical command
          if (active && !isDetached) {
            ctx.fillStyle = '#ffe066';
            ctx.fillRect(cx, cy + 2, totalW, 1);
          }
          ctx.restore();

          cx += totalW + unitGap;
        }
      }
    }

    // Animated Worker Command Icon gliding smoothly from HUD to the Center of the Screen!
    // Tap left/right of screen to send workers; tap the central icon or [×] to close & glide back.
    const activeTouchCmd = w.mode === 'playing' ? w.touchCommandMode : 'none';
    const cmdToIcon: Record<Exclude<CommandMode, 'none'>, 'sword' | 'spear' | 'hammer' | 'bow' | 'seed'> = {
      attack: 'sword',
      spear: 'spear',
      build: 'hammer',
      archer: 'bow',
      produce: 'seed',
    };
    const nowSec = w.elapsed;

    if (activeTouchCmd !== 'none') {
      const origin = this.hudCmdIconPos[activeTouchCmd] ?? { x: 20, y: 80 };
      if (!this.cmdFlyAnim || this.cmdFlyAnim.cmd !== activeTouchCmd) {
        this.cmdFlyAnim = {
          cmd: activeTouchCmd,
          icon: cmdToIcon[activeTouchCmd],
          fromX: origin.x,
          fromY: origin.y,
          progress: 0,
          closing: false,
          lastTime: nowSec,
        };
      } else {
        this.cmdFlyAnim.fromX = origin.x;
        this.cmdFlyAnim.fromY = origin.y;
        this.cmdFlyAnim.closing = false;
      }
    } else if (this.cmdFlyAnim && !this.cmdFlyAnim.closing) {
      this.cmdFlyAnim.closing = true;
      this.cmdFlyAnim.lastTime = nowSec;
    }

    if (this.cmdFlyAnim) {
      const anim = this.cmdFlyAnim;
      const dtAnim = Math.max(0, Math.min(0.08, nowSec - anim.lastTime));
      anim.lastTime = nowSec;
      if (anim.closing) {
        anim.progress = Math.max(0, anim.progress - dtAnim / 0.18);
        if (anim.progress <= 0.001) {
          this.cmdFlyAnim = null;
        }
      } else {
        anim.progress = Math.min(1, anim.progress + dtAnim / 0.24);
      }

      if (this.cmdFlyAnim) {
        const tRaw = anim.progress;
        const ease = 1 - Math.pow(1 - tRaw, 3);
        const isPortrait = this.viewH > this.viewW;
        const targetX = Math.round(this.viewW / 2);
        const targetY = Math.round(this.viewH / 2);
        const curX = anim.fromX + (targetX - anim.fromX) * ease;
        const curY = anim.fromY + (targetY - anim.fromY) * ease;
        const targetScale = isPortrait ? 2.6 : 2.2;
        const curScale = 1 + (targetScale - 1) * ease;
        const medR = Math.round((isPortrait ? 19 : 16) * (0.55 + 0.45 * ease));

        ctx.save();

        // Crisp enlarged pixel-art worker icon centered at (curX, curY) — no circle around it!
        ctx.save();
        ctx.translate(Math.round(curX), Math.round(curY));
        ctx.scale(curScale, curScale);
        this.drawPixelIcon(ctx, anim.icon, -4.5, -5);
        ctx.restore();

        // Once settled near center (and not closing), show live flanking left/right counts + crisp [×] close button!
        if (!anim.closing && ease > 0.65) {
          const uiAlpha = Math.min(1, (ease - 0.65) / 0.35);
          ctx.globalAlpha = uiAlpha;

          const activeUnit = unitItems.find((it) => it.cmd === anim.cmd);
          const leftCnt = activeUnit?.counts.left ?? 0;
          const rightCnt = activeUnit?.counts.right ?? 0;
          const sideOff = medR + (isPortrait ? 18 : 15);

          ctx.font = isPortrait ? 'bold 8px "Silkscreen", monospace' : 'bold 7.5px "Silkscreen", monospace';
          ctx.textAlign = 'right';
          ctx.fillStyle = '#a8e4ff';
          ctx.fillText(`◀ ${leftCnt}`, Math.round(curX - medR - 6), Math.round(curY + 3));

          ctx.textAlign = 'left';
          ctx.fillStyle = '#a8e4ff';
          ctx.fillText(`${rightCnt} ▶`, Math.round(curX + medR + 6), Math.round(curY + 3));

          // Close [X] button centered directly above the worker icon with crisp geometric diagonal X
          const xSize = isPortrait ? 14 : 13;
          const xBtnX = Math.round(curX - xSize / 2);
          const xBtnY = Math.round(curY - medR - xSize - 2);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
          ctx.fillRect(xBtnX + 1, xBtnY + 1, xSize, xSize);
          ctx.fillStyle = '#471b24';
          ctx.fillRect(xBtnX, xBtnY, xSize, xSize);
          ctx.strokeStyle = '#ff8a96';
          ctx.lineWidth = 1;
          ctx.strokeRect(xBtnX + 0.5, xBtnY + 0.5, xSize - 1, xSize - 1);

          // Crisp geometric diagonal X (unmistakable at any resolution)
          const pad = isPortrait ? 3.5 : 3.2;
          const x0 = xBtnX + pad;
          const y0 = xBtnY + pad;
          const x1 = xBtnX + xSize - pad;
          const y1 = xBtnY + xSize - pad;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#24090f';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.moveTo(x1, y0);
          ctx.lineTo(x0, y1);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.moveTo(x1, y0);
          ctx.lineTo(x0, y1);
          ctx.stroke();
          ctx.restore();

          // Clicking either the central icon OR the [X] button closes the mode cleanly!
          this.addHit('hud_cmd_close', Math.round(curX - medR - 4), Math.round(curY - medR - 4), (medR + 4) * 2, (medR + 4) * 2);
          this.addHit('hud_cmd_close', xBtnX - 5, xBtnY - 5, xSize + 10, xSize + 10);

          // Prevent unused var warning
          void sideOff;
        }

        ctx.restore();
        ctx.textAlign = 'left';
      }
    }

    // Minimalist Floating Tactical Command Feedback (shows dispatch feedback or keyboard hint cleanly at top)
    if (w.commandFeedback || (w.activeCommand !== 'none' && w.touchCommandMode === 'none')) {
      const msgY = isMobileHud ? row1Y + 15 : cy + 14;
      const leftSafe = isMobileHud ? 46 : 12;
      const rightSafe = isMobileHud ? menuReserve + 4 : 12;
      const laneW = Math.max(84, this.viewW - leftSafe - rightSafe);
      const laneCenterX = Math.round(leftSafe + laneW / 2);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe58a';
      ctx.font = isNarrow ? 'bold 6.4px "Silkscreen", monospace' : 'bold 7px "Silkscreen", monospace';
      const feedbackTxt = w.commandFeedback ? w.commandFeedback.text : t('cmd_hint');
      ctx.fillText(feedbackTxt, laneCenterX, msgY, laneW);
      ctx.textAlign = 'left';
    }

    // Visual Touch / Mouse directional ripple feedback
    if (w.touchIndicator && w.mode === 'playing') {
      const ti = w.touchIndicator;
      const alpha = Math.min(0.65, ti.timer * 2.2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ti.sprinting ? '#ffe066' : '#cbe4f7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ti.x, ti.y, 10 + (0.35 - ti.timer) * 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = ti.sprinting ? '#ffe066' : '#e6f2ff';
      ctx.font = 'bold 9px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      const arrow = ti.side < 0 ? (ti.sprinting ? '««' : '◀') : ti.sprinting ? '»»' : '▶';
      ctx.fillText(arrow, ti.x, ti.y + 3);
      ctx.restore();
      ctx.textAlign = 'left';
    }

    const showActionButtons = w.mode === 'playing' || (w.mode === 'paused' && this.horizonAdjustActive);
    const rawBtnScale = getButtonScale();
    const isActionPortrait = this.viewH > this.viewW;
    const baseActionSize = isSquareHud ? 34 : isActionPortrait ? 42 : 34;
    const maxActionFitScale = Math.min(
      (this.viewW * 0.62) / Math.max(1, baseActionSize * 2.12),
      (this.viewH * 0.56) / Math.max(1, baseActionSize * (isSquareHud ? 2.15 : 1.35))
    );
    const actionBtnScale = Math.max(0.68, Math.min(rawBtnScale, maxActionFitScale));
    const actionSize = Math.round(baseActionSize * actionBtnScale);
    const actionBgR = Math.round(actionSize * 0.48);
    const actionGap = Math.max(4, Math.round(4 * actionBtnScale));
    const actionRightMargin = Math.max(6, Math.round((isSquareHud ? 8 : 10) * actionBtnScale));
    const weaponBtnX = Math.round(this.viewW - actionRightMargin - actionBgR);
    const mountBtnX = Math.round(weaponBtnX - actionBgR * 2 - actionGap);
    const coinBaseR = 13;
    const coinBtnR = Math.round(coinBaseR * actionBtnScale);
    const coinBgR = coinBtnR + Math.max(2, Math.round(2 * actionBtnScale));
    const coinBottomMargin = Math.max(6, Math.round(7 * actionBtnScale));
    const coinBtnX = Math.round((mountBtnX + weaponBtnX) / 2);
    const coinBtnY = Math.round(this.viewH - coinBottomMargin - coinBgR);
    const actionBtnY = isSquareHud
      ? Math.round(coinBtnY - coinBgR - actionGap - actionBgR)
      : Math.round(this.viewH - (isActionPortrait ? 46 : 38) - actionBgR);

    // Clickable Mounted Elder Active Power Button ([G]) — NOT shown for Builder Elder (who activates by proximity!)
    if (monarch.ridingElderId && monarch.ridingElderId !== 'builder_elder' && showActionButtons) {
      const ridingElder = (w.elders ?? []).find((e) => e.id === monarch.ridingElderId);
      const eDef = ELDER_DEFS[monarch.ridingElderId];
      const eCd = ridingElder?.activeCooldown ?? 0;
      const eReady = eCd <= 0;
      const eScale = Math.max(0.75, Math.min(1.45, actionBtnScale));
      const eBtnW = Math.round(38 * eScale);
      const eBtnH = Math.round(22 * eScale);
      const rawBy = Math.round(this.viewH - eBtnH - 12);
      const overlapsActionRow = rawBy < actionBtnY + actionBgR + 4;
      const rightAnchor = isSquareHud || overlapsActionRow ? mountBtnX - actionBgR - 6 : this.viewW - actionRightMargin;
      const bx = Math.max(44, Math.round(rightAnchor - eBtnW));
      const by = overlapsActionRow && !isSquareHud ? Math.round(actionBtnY - eBtnH / 2) : rawBy;

      this.addHit('hud_elder_power', bx - 2, by - 2, eBtnW + 4, eBtnH + 4);

      ctx.save();
      ctx.fillStyle = eReady ? 'rgba(14, 22, 36, 0.9)' : 'rgba(10, 16, 26, 0.72)';
      ctx.fillRect(bx, by, eBtnW, eBtnH);
      ctx.strokeStyle = eReady ? eDef.accentColor : '#48596b';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, eBtnW - 1, eBtnH - 1);
      if (eReady) {
        ctx.fillStyle = `${eDef.cloakColor}88`;
        ctx.fillRect(bx + 1, by + 1, eBtnW - 2, Math.max(3, Math.round(3 * eScale)));
      }

      const eFontPx = (5.5 * eScale).toFixed(1);
      ctx.textAlign = 'center';
      ctx.fillStyle = eReady ? eDef.accentColor : '#7e91a6';
      ctx.font = `bold ${eFontPx}px "Silkscreen", monospace`;
      ctx.fillText(eDef.powerShortTag.slice(0, 6), bx + Math.floor(eBtnW / 2), by + Math.round(10 * eScale), eBtnW - 6);

      ctx.fillStyle = eReady ? '#ffe58a' : '#9bb0c4';
      ctx.font = `bold ${eFontPx}px "Silkscreen", monospace`;
      ctx.fillText(eReady ? '[G] USAR' : `${Math.ceil(eCd)}s`, bx + Math.floor(eBtnW / 2), by + Math.round(18 * eScale), eBtnW - 6);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // Elevated Square Tactile Weapon Attack Button ([F]) above the bottom-right controls!
    if (monarch.weapon && showActionButtons) {
      const wDef = WEAPON_DEFS[monarch.weapon];
      const cd = monarch.weaponCooldown ?? 0;
      const ready = cd <= 0;
      const isPortrait = isActionPortrait;
      const size = actionSize;
      const half = Math.floor(size / 2);
      const jx = weaponBtnX;
      const jy = actionBtnY;
      const bx = jx - half;
      const by = jy - half;

      // Generous thumb-friendly hit zone around the floating weapon icon
      this.addHit('hud_weapon_power', bx - 5, by - 5, size + 10, size + 10);

      ctx.save();

      // Subtle borderless translucent gray circular backdrop behind the weapon button
      ctx.fillStyle = 'rgba(142, 148, 156, 0.26)';
      ctx.beginPath();
      ctx.arc(jx, jy, actionBgR, 0, Math.PI * 2);
      ctx.fill();

      // Clean horizontal cooldown progress bar beneath the weapon icon when recharging
      if (!ready && wDef.cooldown > 0) {
        const progress = Math.max(0, Math.min(1, 1 - cd / wDef.cooldown));
        const barW = Math.max(12, size - Math.round(12 * actionBtnScale));
        const barH = Math.max(2, Math.round(2.5 * actionBtnScale));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(Math.round(jx - barW / 2), by + size - barH - 2, barW, barH);
        ctx.fillStyle = '#9fd4ff';
        ctx.fillRect(Math.round(jx - barW / 2), by + size - barH - 2, Math.round(barW * progress), barH);
      }

      // Dynamic crisp 14x14 Pixel-Art Icon matching the currently equipped weapon
      const pxS = (isPortrait ? 1.8 : 1.5) * actionBtnScale;
      const iconSpan = Math.round(14 * pxS);
      const sx = Math.round(jx - iconSpan / 2);
      const sy = Math.round(jy - iconSpan / 2);
      const pRect = (gx: number, gy: number, gw: number, gh: number) => {
        ctx.fillRect(
          Math.round(sx + gx * pxS),
          Math.round(sy + gy * pxS),
          Math.max(1, Math.round(gw * pxS)),
          Math.max(1, Math.round(gh * pxS))
        );
      };

      ctx.save();
      if (!ready) ctx.globalAlpha = 0.28;
      const hi = ready ? '#f6fbff' : '#9fb0c2';
      const steel = ready ? '#bfd4e8' : '#6c7c8c';
      const gold = ready ? '#e6bc5c' : '#7a6c52';
      const goldHi = ready ? '#fff3bf' : '#9a8c72';
      const wood = '#7c4e29';
      const woodDark = '#4f3018';
      const accent = ready ? wDef.color : '#5a6a7a';

      if (wDef.iconKind === 'bow') {
        // Curved Nordic Bow + taut bowstring + nocked arrow pointing up-right!
        // Bowstring (diagonal from top-left to bottom-right)
        ctx.fillStyle = ready ? '#e6eef5' : '#7d8c9c';
        for (let i = 0; i < 8; i++) {
          pRect(2 + i, 3 + i, 1, 1);
        }
        // Wooden bow limbs (curved arch on upper-left / top-right)
        ctx.fillStyle = woodDark;
        pRect(1, 2, 3, 2);
        pRect(3, 1, 4, 2);
        pRect(7, 2, 3, 2);
        pRect(9, 4, 2, 3);
        pRect(10, 7, 2, 4);
        pRect(9, 10, 2, 2);
        ctx.fillStyle = wood;
        pRect(2, 2, 2, 1);
        pRect(4, 1, 3, 2);
        pRect(7, 2, 2, 2);
        pRect(9, 4, 2, 2);
        pRect(10, 6, 1, 4);
        // Gold bow tips & center grip wrap
        ctx.fillStyle = gold;
        pRect(1, 2, 1, 2);
        pRect(9, 11, 2, 1);
        pRect(8, 3, 2, 2);
        // Arrow shaft (diagonal from lower-left to upper-right)
        ctx.fillStyle = ready ? '#f2d9a0' : '#8a826e';
        for (let step = 0; step < 9; step++) {
          pRect(2 + step, 11 - step, 2, 1);
        }
        // Arrowhead (top-right glowing steel/gold tip)
        ctx.fillStyle = accent;
        pRect(10, 1, 3, 1);
        pRect(11, 2, 2, 2);
        ctx.fillStyle = hi;
        pRect(11, 1, 2, 2);
        // Arrow fletching feathers (bottom-left)
        ctx.fillStyle = accent;
        pRect(0, 11, 2, 2);
        pRect(1, 12, 2, 2);
        ctx.fillStyle = hi;
        pRect(1, 11, 1, 1);
      } else if (wDef.iconKind === 'shield') {
        // Round Nordic Rune Shield (bronze rim + iron plates + glowing center rune)
        ctx.fillStyle = gold;
        pRect(4, 1, 6, 12);
        pRect(2, 2, 10, 10);
        pRect(1, 4, 12, 6);
        ctx.fillStyle = '#24354a';
        pRect(4, 2, 6, 10);
        pRect(3, 3, 8, 8);
        pRect(2, 4, 10, 6);
        // Cross iron bands
        ctx.fillStyle = steel;
        pRect(6, 2, 2, 10);
        pRect(2, 6, 10, 2);
        // Center glowing rune boss
        ctx.fillStyle = accent;
        pRect(5, 5, 4, 4);
        ctx.fillStyle = hi;
        pRect(6, 6, 2, 2);
        // Rim rivets
        ctx.fillStyle = goldHi;
        pRect(4, 2, 1, 1);
        pRect(9, 2, 1, 1);
        pRect(4, 11, 1, 1);
        pRect(9, 11, 1, 1);
      } else if (wDef.iconKind === 'spear') {
        // Long diagonal Gungnir Spear with ornate runic spearhead
        // Shaft
        ctx.fillStyle = wood;
        for (let step = 0; step < 9; step++) {
          pRect(1 + step, 12 - step, 2, 1);
        }
        ctx.fillStyle = gold;
        pRect(8, 5, 2, 2);
        pRect(1, 12, 2, 2);
        // Broad leaf spearhead (top-right)
        ctx.fillStyle = steel;
        pRect(9, 2, 3, 3);
        pRect(11, 0, 3, 3);
        ctx.fillStyle = accent;
        pRect(10, 3, 2, 1);
        pRect(11, 1, 2, 1);
        ctx.fillStyle = hi;
        pRect(12, 0, 2, 2);
      } else if (wDef.iconKind === 'staff') {
        // Carved Magic Staff + golden cradle + glowing elemental orb!
        // Dark twisted shaft (bottom-left to upper-right)
        ctx.fillStyle = woodDark;
        for (let step = 0; step < 8; step++) {
          pRect(1 + step, 12 - step, 2, 2);
        }
        ctx.fillStyle = wood;
        for (let step = 0; step < 8; step++) {
          pRect(1 + step, 12 - step, 1, 1);
        }
        // Golden collar & claw cradle around orb
        ctx.fillStyle = gold;
        pRect(7, 5, 3, 2);
        pRect(6, 3, 2, 3);
        pRect(9, 6, 3, 2);
        // Glowing Elemental Orb (Fire / Ice / Thunder / Loki Emerald)
        ctx.fillStyle = accent;
        pRect(8, 1, 5, 5);
        pRect(9, 0, 3, 7);
        pRect(7, 2, 7, 3);
        ctx.fillStyle = hi;
        pRect(9, 2, 2, 2);
        // Tiny orbiting arcane spark
        ctx.fillStyle = goldHi;
        pRect(6, 1, 1, 1);
        pRect(12, 6, 1, 1);
      } else if (wDef.iconKind === 'hammer') {
        // Iconic Thor's Mjölnir warhammer
        // Short leather-wrapped handle
        ctx.fillStyle = wood;
        pRect(6, 7, 2, 6);
        ctx.fillStyle = gold;
        pRect(5, 12, 4, 2);
        pRect(6, 9, 2, 1);
        // Heavy Norse hammer head
        ctx.fillStyle = steel;
        pRect(2, 2, 10, 5);
        pRect(3, 1, 8, 7);
        ctx.fillStyle = hi;
        pRect(3, 2, 8, 1);
        // Lightning rune inlay on head
        ctx.fillStyle = accent;
        pRect(6, 2, 2, 2);
        pRect(7, 4, 2, 2);
        pRect(6, 5, 1, 1);
      } else if (wDef.iconKind === 'rune') {
        // Carved Glacial Runestone of Ymir
        ctx.fillStyle = '#334d66';
        pRect(4, 1, 6, 12);
        pRect(3, 3, 8, 9);
        pRect(2, 6, 10, 5);
        ctx.fillStyle = steel;
        pRect(4, 2, 6, 1);
        pRect(3, 3, 1, 8);
        // Glowing ice rune glyph carved inside
        ctx.fillStyle = accent;
        pRect(6, 3, 2, 8);
        pRect(4, 5, 2, 1);
        pRect(8, 5, 2, 1);
        pRect(5, 7, 4, 1);
        ctx.fillStyle = hi;
        pRect(6, 4, 1, 5);
      } else if (wDef.iconKind === 'horn') {
        // Curved Gjallarhorn ivory war-horn with gold bands
        ctx.fillStyle = '#f2e4c2';
        pRect(2, 9, 4, 3);
        pRect(5, 8, 4, 3);
        pRect(8, 5, 3, 4);
        pRect(9, 2, 4, 4);
        ctx.fillStyle = hi;
        pRect(3, 9, 3, 1);
        pRect(9, 2, 2, 2);
        // Gold mouthpiece & rings
        ctx.fillStyle = gold;
        pRect(1, 10, 2, 2);
        pRect(6, 8, 1, 3);
        pRect(9, 4, 3, 1);
        ctx.fillStyle = accent;
        pRect(12, 2, 1, 4);
      } else if (wDef.iconKind === 'scepter') {
        // Radiant Solar Scepter of Baldr
        ctx.fillStyle = gold;
        for (let step = 0; step < 8; step++) {
          pRect(1 + step, 12 - step, 2, 1);
        }
        // Sunburst crown at top-right
        ctx.fillStyle = accent;
        pRect(8, 2, 5, 5);
        pRect(10, 0, 1, 9);
        pRect(6, 4, 9, 1);
        ctx.fillStyle = hi;
        pRect(9, 3, 3, 3);
      } else {
        // Diagonal Nordic Sword (Surtr Flame Blade & default melee)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        for (let step = 0; step < 8; step++) {
          pRect(11 - step, 1 + step, 3, 2);
        }
        ctx.fillStyle = hi;
        pRect(11, 0, 3, 2);
        pRect(12, 2, 2, 1);
        for (let step = 0; step < 7; step++) {
          const px = 10 - step;
          const py = 1 + step;
          ctx.fillStyle = hi;
          pRect(px, py, 2, 1);
          ctx.fillStyle = step % 2 === 0 ? steel : accent;
          pRect(px + 1, py + 1, 2, 1);
        }
        ctx.fillStyle = gold;
        pRect(1, 7, 2, 2);
        pRect(3, 9, 2, 2);
        pRect(5, 11, 2, 2);
        ctx.fillStyle = goldHi;
        pRect(3, 9, 1, 1);
        ctx.fillStyle = woodDark;
        pRect(1, 11, 2, 2);
        ctx.fillStyle = goldHi;
        pRect(0, 12, 2, 2);
      }
      ctx.restore();

      if (!ready) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#edf5ff';
        ctx.font = 'bold 7.5px "Silkscreen", monospace';
        ctx.fillText(`${Math.ceil(cd)}s`, jx, jy + 3);
        ctx.textAlign = 'left';
      }
      ctx.restore();
    }

    // Floating Mount Buff Button ([Shift]) cleanly beside the Weapon Attack Button!
    // Each mount shows a representative 14x14 pixel-art icon for its unique buff (gallop, fire trail, flight, wolf bite, freeze, bear swipe, lightning).
    if (showActionButtons) {
      const mDef = MOUNT_DEFS[monarch.mount] ?? MOUNT_DEFS.starter;
      const isPortrait = isActionPortrait;
      const size = actionSize;
      const half = Math.floor(size / 2);
      const mx = mountBtnX;
      const my = actionBtnY;
      const mbx = mx - half;
      const mby = my - half;

      const isStarter = monarch.mount === 'starter';
      const mCd = monarch.mountPowerCooldown ?? 0;
      const mReady = isStarter
        ? !monarch.exhausted
        : mCd <= 0 && (monarch.mount !== 'wolf' || !monarch.exhausted) && (monarch.mount !== 'harpy' || monarch.flyTimer <= 0);

      // Generous thumb-friendly hit zone directly beside the weapon attack icon
      this.addHit('hud_mount_power', mbx - 5, mby - 5, size + 10, size + 10);

      ctx.save();

      // Subtle borderless translucent gray circular backdrop behind the mount buff button
      ctx.fillStyle = 'rgba(142, 148, 156, 0.26)';
      ctx.beginPath();
      ctx.arc(mx, my, actionBgR, 0, Math.PI * 2);
      ctx.fill();

      // Cooldown or stamina bar beneath the mount buff icon
      if (isStarter && (monarch.stamina < 0.98 || monarch.exhausted)) {
        const barW = Math.max(12, size - Math.round(12 * actionBtnScale));
        const barH = Math.max(2, Math.round(2.5 * actionBtnScale));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(Math.round(mx - barW / 2), mby + size - barH - 2, barW, barH);
        ctx.fillStyle = monarch.exhausted ? '#ff7b7b' : '#ffe58a';
        ctx.fillRect(Math.round(mx - barW / 2), mby + size - barH - 2, Math.round(barW * Math.max(0, Math.min(1, monarch.stamina))), barH);
      } else if (!isStarter && !mReady && mDef.powerCooldown > 0) {
        const progress = Math.max(0, Math.min(1, 1 - mCd / mDef.powerCooldown));
        const barW = Math.max(12, size - Math.round(12 * actionBtnScale));
        const barH = Math.max(2, Math.round(2.5 * actionBtnScale));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(Math.round(mx - barW / 2), mby + size - barH - 2, barW, barH);
        ctx.fillStyle = mDef.accentColor;
        ctx.fillRect(Math.round(mx - barW / 2), mby + size - barH - 2, Math.round(barW * progress), barH);
      }

      // Dynamic crisp 14x14 Pixel-Art Icon representing the equipped mount's buff
      const pxS = (isPortrait ? 1.8 : 1.5) * actionBtnScale;
      const iconSpan = Math.round(14 * pxS);
      const sx = Math.round(mx - iconSpan / 2);
      const sy = Math.round(my - iconSpan / 2);
      const mRect = (gx: number, gy: number, gw: number, gh: number) => {
        ctx.fillRect(
          Math.round(sx + gx * pxS),
          Math.round(sy + gy * pxS),
          Math.max(1, Math.round(gw * pxS)),
          Math.max(1, Math.round(gh * pxS))
        );
      };

      ctx.save();
      if (!mReady) ctx.globalAlpha = 0.3;

      if (monarch.mount === 'starter') {
        // Galloping Horseshoe + Speed Wind Lines (Correr / Galopar!)
        const activeGlow = monarch.sprinting;
        ctx.fillStyle = activeGlow ? '#fff6bd' : '#a8d8ff';
        // Crisp horizontal speed streaks on the left
        mRect(0, 3, 4, 1);
        mRect(1, 6, 3, 1);
        mRect(0, 9, 4, 1);
        // Sturdy iron/gold horseshoe silhouette on the right
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        mRect(6, 2, 7, 10);
        ctx.fillStyle = activeGlow ? '#ffe066' : '#d6c3a5';
        mRect(6, 2, 6, 2);
        mRect(5, 3, 2, 7);
        mRect(11, 3, 2, 7);
        mRect(6, 9, 2, 2);
        mRect(10, 9, 2, 2);
        ctx.fillStyle = activeGlow ? '#ffffff' : '#fff4dc';
        mRect(7, 2, 4, 1);
        mRect(5, 4, 1, 4);
        // Horseshoe nail dots
        ctx.fillStyle = '#473420';
        mRect(6, 5, 1, 1);
        mRect(11, 5, 1, 1);
        mRect(6, 8, 1, 1);
        mRect(11, 8, 1, 1);
      } else if (monarch.mount === 'fire_horse') {
        // Blazing Flame Trail (Deixar Rastro de Fogo!)
        ctx.fillStyle = '#c42b14';
        mRect(4, 11, 7, 2);
        mRect(2, 7, 10, 4);
        mRect(3, 4, 8, 4);
        mRect(6, 1, 3, 4);
        ctx.fillStyle = '#ff6b1f';
        mRect(3, 8, 8, 4);
        mRect(4, 5, 6, 4);
        mRect(6, 2, 2, 4);
        mRect(9, 4, 2, 3);
        ctx.fillStyle = '#ffc23d';
        mRect(5, 8, 4, 4);
        mRect(5, 6, 3, 3);
        ctx.fillStyle = '#fff8c4';
        mRect(6, 9, 2, 3);
        // Trailing flame sparks
        ctx.fillStyle = '#ff9d3b';
        mRect(0, 10, 2, 2);
        mRect(12, 6, 1, 1);
        mRect(2, 3, 1, 1);
      } else if (monarch.mount === 'harpy') {
        // Spread Feathered Wing (Voar!)
        ctx.fillStyle = '#6e439c';
        mRect(2, 9, 9, 3);
        mRect(1, 6, 11, 4);
        mRect(3, 3, 10, 4);
        mRect(7, 1, 6, 3);
        ctx.fillStyle = '#d4a6ff';
        mRect(2, 7, 8, 3);
        mRect(4, 4, 8, 3);
        mRect(8, 2, 5, 2);
        // Bright individual feather tips
        ctx.fillStyle = '#f8eeff';
        mRect(9, 1, 4, 1);
        mRect(11, 3, 2, 1);
        mRect(10, 6, 2, 1);
        mRect(8, 9, 2, 1);
        // Upward wind lift streaks underneath
        ctx.fillStyle = '#a8e6ff';
        mRect(3, 12, 2, 2);
        mRect(7, 12, 2, 2);
      } else if (monarch.mount === 'wolf') {
        // Snapping Wolf Fangs & Speed Dash (Correr e Morder!)
        ctx.fillStyle = '#53687d';
        mRect(2, 2, 10, 3);
        mRect(2, 10, 10, 3);
        ctx.fillStyle = '#98b4cc';
        mRect(3, 2, 8, 2);
        mRect(3, 11, 8, 2);
        // Crimson bite glow inside jaws
        ctx.fillStyle = '#c43146';
        mRect(3, 5, 8, 5);
        // Razor-sharp white upper & lower wolf fangs!
        ctx.fillStyle = '#ffffff';
        mRect(3, 4, 2, 4);
        mRect(9, 4, 2, 4);
        mRect(6, 4, 2, 2);
        mRect(4, 8, 2, 3);
        mRect(8, 8, 2, 3);
        // Fast slash wind lines behind jaws
        ctx.fillStyle = '#cbe6ff';
        mRect(0, 4, 2, 1);
        mRect(0, 9, 2, 1);
      } else if (monarch.mount === 'ice_horse') {
        // Glacial Frost Snowflake Crystal (Onda Congelante!)
        ctx.fillStyle = '#2da8e8';
        mRect(6, 1, 2, 12);
        mRect(1, 6, 12, 2);
        mRect(3, 3, 2, 2);
        mRect(9, 3, 2, 2);
        mRect(3, 9, 2, 2);
        mRect(9, 9, 2, 2);
        ctx.fillStyle = '#9cf6ff';
        mRect(6, 2, 2, 10);
        mRect(2, 6, 10, 2);
        mRect(4, 4, 6, 6);
        ctx.fillStyle = '#ffffff';
        mRect(6, 5, 2, 4);
        mRect(5, 6, 4, 2);
      } else if (monarch.mount === 'bear') {
        // Three-Claw Armored Bear Swipe (Patada + Rugido!)
        ctx.fillStyle = '#6b401b';
        mRect(1, 3, 3, 9);
        mRect(5, 2, 3, 10);
        mRect(9, 3, 3, 9);
        // Glowing golden-amber claw slashes
        ctx.fillStyle = '#e09a46';
        for (let step = 0; step < 8; step++) {
          mRect(1 + Math.floor(step * 0.4), 3 + step, 2, 1);
          mRect(5 + Math.floor(step * 0.4), 2 + step, 2, 1);
          mRect(9 + Math.floor(step * 0.4), 3 + step, 2, 1);
        }
        ctx.fillStyle = '#fff0b3';
        mRect(1, 3, 2, 2);
        mRect(5, 2, 2, 2);
        mRect(9, 3, 2, 2);
      } else {
        // Sleipnir: Crackling Golden Odin Lightning Bolt (Raios + Super Velocidade!)
        ctx.fillStyle = '#d98a16';
        mRect(7, 0, 5, 3);
        mRect(5, 3, 5, 3);
        mRect(3, 6, 8, 3);
        mRect(5, 9, 4, 3);
        mRect(4, 12, 3, 2);
        ctx.fillStyle = '#ffe566';
        mRect(7, 1, 4, 2);
        mRect(5, 3, 4, 3);
        mRect(4, 6, 6, 2);
        mRect(6, 8, 3, 3);
        mRect(4, 11, 3, 2);
        ctx.fillStyle = '#ffffff';
        mRect(7, 2, 2, 2);
        mRect(5, 6, 3, 1);
        ctx.fillStyle = '#7ee8ff';
        mRect(1, 4, 1, 2);
        mRect(12, 8, 1, 2);
      }
      ctx.restore();

      if (!isStarter && !mReady && mCd > 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#edf5ff';
        ctx.font = 'bold 7.5px "Silkscreen", monospace';
        ctx.fillText(`${Math.ceil(mCd)}s`, mx, my + 3);
        ctx.textAlign = 'left';
      }
      ctx.restore();
    }

    // Yellow Drop Coin Button (Square Screen): sits below Mount Buff & Weapon,
    // and activates ONLY when an in-game coin/diamond-receiving asset prompt is active!
    if (showActionButtons && isSquareHud) {
      const pr = w.activePrompt;
      const isCoinAssetActive = Boolean(
        pr && !pr.blockedReason && (pr.cost > 0 || pr.targetType === 'banker')
      );
      const isDiamondPay = pr?.currency === 'diamond';
      const canAffordOne = isDiamondPay ? monarch.diamonds > 0 : monarch.coins > 0;
      const btnR = coinBtnR;

      if (isCoinAssetActive) {
        this.addHit('hud_drop_coin', coinBtnX - coinBgR - 4, coinBtnY - coinBgR - 4, (coinBgR + 4) * 2, (coinBgR + 4) * 2);
      }

      ctx.save();

      // Subtle borderless translucent gray circular backdrop behind the drop coin button
      ctx.fillStyle = isCoinAssetActive ? 'rgba(142, 148, 156, 0.26)' : 'rgba(142, 148, 156, 0.15)';
      ctx.beginPath();
      ctx.arc(coinBtnX, coinBtnY, coinBgR, 0, Math.PI * 2);
      ctx.fill();

      if (!isCoinAssetActive) {
        ctx.globalAlpha = 0.2;
      } else if (!canAffordOne) {
        ctx.globalAlpha = 0.55;
      }

      // Soft pulsing radial aura when an asset is actively ready to receive coins!
      if (isCoinAssetActive && canAffordOne) {
        const pulse = 0.5 + 0.5 * Math.sin(w.elapsed * 6.5);
        const auraR = btnR + Math.round(6 * actionBtnScale);
        const aura = ctx.createRadialGradient(coinBtnX, coinBtnY, 2, coinBtnX, coinBtnY, auraR);
        aura.addColorStop(
          0,
          isDiamondPay
            ? `rgba(116, 232, 255, ${(0.38 + pulse * 0.2).toFixed(2)})`
            : `rgba(255, 224, 102, ${(0.42 + pulse * 0.22).toFixed(2)})`
        );
        aura.addColorStop(1, 'rgba(255, 224, 102, 0)');
        ctx.fillStyle = aura;
        ctx.fillRect(coinBtnX - auraR, coinBtnY - auraR, auraR * 2, auraR * 2);
      }

      // Crisp pixel-art Coin (or Diamond) + downward drop arrow scaled smoothly around center
      ctx.translate(coinBtnX, coinBtnY);
      ctx.scale(actionBtnScale, actionBtnScale);
      if (isDiamondPay) {
        ctx.fillStyle = '#0e364a';
        ctx.fillRect(-7, -7, 14, 10);
        ctx.fillStyle = '#5ee8ff';
        ctx.fillRect(-6, -6, 12, 6);
        ctx.fillRect(-4, -8, 8, 2);
        ctx.fillRect(-4, 0, 8, 2);
        ctx.fillRect(-2, 2, 4, 2);
        ctx.fillStyle = '#d9fcff';
        ctx.fillRect(-3, -5, 4, 3);
      } else {
        // Large crisp pixel Gold Coin
        ctx.fillStyle = '#5c3c08';
        ctx.fillRect(-6, -8, 12, 14);
        ctx.fillRect(-8, -6, 16, 10);
        ctx.fillStyle = '#e6ad2e';
        ctx.fillRect(-5, -7, 10, 12);
        ctx.fillRect(-7, -5, 14, 8);
        ctx.fillStyle = '#ffe570';
        ctx.fillRect(-4, -6, 8, 9);
        ctx.fillRect(-6, -4, 12, 6);
        // Inner stamped coin sheen
        ctx.fillStyle = '#fff9c4';
        ctx.fillRect(-3, -5, 3, 4);
        ctx.fillStyle = '#c48314';
        ctx.fillRect(0, -4, 2, 6);
      }

      // Crisp downward drop chevron right below the coin when active
      if (isCoinAssetActive) {
        const dropBob = Math.round(Math.sin(w.elapsed * 7) * 1.2);
        const ay = 8 + dropBob;
        ctx.fillStyle = '#1a1104';
        ctx.fillRect(-4, ay, 9, 2);
        ctx.fillRect(-2, ay + 2, 5, 2);
        ctx.fillRect(-1, ay + 4, 3, 1);
        ctx.fillStyle = isDiamondPay ? '#9cf6ff' : '#fff08a';
        ctx.fillRect(-3, ay, 7, 1);
        ctx.fillRect(-2, ay + 1, 5, 1);
        ctx.fillRect(-1, ay + 2, 3, 1);
        ctx.fillRect(0, ay + 3, 1, 1);
      }

      ctx.restore();
    }

    // Bottom-Left Blue Pixel Button to Summon / Recall the Guiding Spirit!
    // When passing near a component with a NEW unseen hint, the ghost button animates & grows slightly larger!
    const spiritBtnScale = actionBtnScale;
    let spiritClearLeft = 38;
    if (showActionButtons) {
      const sBtn = getSpiritButtonScreenPos(this.viewW, this.viewH);
      const isSpiritOut =
        Boolean(w.tutorial?.active && !w.tutorial.returningToButton) ||
        Boolean(w.spiritAdvisor && (w.spiritAdvisor.phase === 'active' || w.spiritAdvisor.phase === 'emerging'));
      const hasNewHint = !isSpiritOut && Boolean(w.spiritAdvisor?.nearbyNewHint);
      const pulse = 0.5 + 0.5 * Math.sin(w.elapsed * (hasNewHint ? 7.4 : 3.8));
      const scale = (hasNewHint ? 1.15 + pulse * 0.13 : 1.0) * spiritBtnScale;
      const bounceY = hasNewHint ? -Math.round(Math.abs(Math.sin(w.elapsed * 6.2)) * 2.5 * spiritBtnScale) : 0;

      const bw = Math.round(22 * scale);
      const bh = Math.round(22 * scale);
      const cxBtn = sBtn.x;
      const cyBtn = sBtn.y + bounceY;
      const bx = Math.round(cxBtn - bw / 2);
      const by = Math.round(cyBtn - bh / 2);
      spiritClearLeft = Math.max(38, bx + bw + 8);

      ctx.save();
      // Ethereal radial glow behind summon button (brighter gold-cyan callout when a new hint is ready!)
      const auraR = Math.round((hasNewHint ? 22 + Math.round(pulse * 4) : 17) * spiritBtnScale);
      const aura = ctx.createRadialGradient(cxBtn, cyBtn, 2, cxBtn, cyBtn, auraR);
      if (hasNewHint) {
        aura.addColorStop(0, `rgba(255, 229, 138, ${(0.52 + pulse * 0.25).toFixed(2)})`);
        aura.addColorStop(0.55, `rgba(92, 225, 230, ${(0.34 + pulse * 0.16).toFixed(2)})`);
        aura.addColorStop(1, 'rgba(20, 90, 160, 0)');
      } else {
        aura.addColorStop(0, isSpiritOut ? 'rgba(110, 238, 255, 0.55)' : `rgba(80, 210, 255, ${0.22 + pulse * 0.16})`);
        aura.addColorStop(1, 'rgba(20, 90, 160, 0)');
      }
      ctx.fillStyle = aura;
      ctx.fillRect(cxBtn - auraR, cyBtn - auraR, auraR * 2, auraR * 2);

      // Crisp pixel-art stone/rune frame
      ctx.fillStyle = hasNewHint ? '#103456' : isSpiritOut ? '#0d3154' : '#08203a';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = hasNewHint ? (pulse > 0.45 ? '#ffe58a' : '#8ef5ff') : isSpiritOut ? '#9ff6ff' : '#5ce1e6';
      ctx.lineWidth = hasNewHint ? 1.5 : 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = hasNewHint ? 'rgba(255, 229, 138, 0.32)' : 'rgba(130, 240, 255, 0.22)';
      ctx.fillRect(bx + 1, by + 1, bw - 2, 1);

      if (isSpiritOut) {
        // Open cyan portal vortex + tiny recall cross when Spirit is currently out advising
        const inset = Math.max(3, Math.round(4 * spiritBtnScale));
        ctx.fillStyle = 'rgba(110, 238, 255, 0.26)';
        ctx.fillRect(bx + inset, by + inset, bw - inset * 2, bh - inset * 2);
        ctx.fillStyle = '#c8fbff';
        ctx.font = `bold ${(9 * spiritBtnScale).toFixed(1)}px "Silkscreen", monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('✕', cxBtn, cyBtn + Math.round(3.5 * spiritBtnScale));
        ctx.textAlign = 'left';
      } else {
        // Cute glowing miniature pixel Spirit resting inside the blue button (excited & slightly larger on new hint!)
        const bob = hasNewHint ? Math.round(Math.sin(w.elapsed * 9) * 1.6) : Math.round(Math.sin(w.elapsed * 3.2));
        ctx.save();
        ctx.translate(cxBtn, cyBtn);
        ctx.scale(spiritBtnScale, spiritBtnScale);
        const gx = 0;
        const gy = 2 + bob;
        // Mini crown
        ctx.fillStyle = hasNewHint ? '#ffe58a' : '#a8f8ff';
        ctx.fillRect(gx - 3, gy - 8, 6, 1);
        ctx.fillRect(gx - 3, gy - 9, 1, 1);
        ctx.fillRect(gx, gy - 10, 1, 2);
        ctx.fillRect(gx + 2, gy - 9, 1, 1);
        // Mini head + eyes
        ctx.fillStyle = '#e4fdff';
        ctx.fillRect(gx - 3, gy - 7, 6, 4);
        ctx.fillStyle = '#08203a';
        ctx.fillRect(gx - 2, gy - 6, 1, 1);
        ctx.fillRect(gx + 1, gy - 6, 1, 1);
        // Mini spectral cloak & waving arms when asking to be clicked
        ctx.fillStyle = '#5ce1e6';
        ctx.fillRect(gx - 4, gy - 3, 8, 5);
        if (hasNewHint) {
          const waveUp = Math.sin(w.elapsed * 10) > 0 ? -1 : 0;
          ctx.fillStyle = '#a8f8ff';
          ctx.fillRect(gx - 6, gy - 3 + waveUp, 2, 2);
          ctx.fillRect(gx + 4, gy - 4 - waveUp, 2, 2);
        }
        ctx.fillStyle = '#8ef5ff';
        ctx.fillRect(gx - 3, gy + 2, 2, 2);
        ctx.fillRect(gx, gy + 2, 2, 3);
        ctx.fillRect(gx + 2, gy + 2, 2, 1);
        ctx.restore();

        // Golden '!' callout badge on top-right corner when a new component hint is available!
        if (hasNewHint) {
          const badgeX = bx + bw - 2;
          const badgeY = by - 2;
          ctx.fillStyle = '#241506';
          ctx.fillRect(badgeX - 4, badgeY - 4, 9, 9);
          ctx.fillStyle = '#ffe066';
          ctx.fillRect(badgeX - 3, badgeY - 3, 7, 7);
          ctx.fillStyle = '#241506';
          ctx.fillRect(badgeX, badgeY - 2, 1, 3);
          ctx.fillRect(badgeX, badgeY + 2, 1, 1);
        }
      }
      ctx.restore();

      this.addHit('spirit_summon', bx - 6, by - 6, bw + 12, bh + 12);
    }

    // Horizontal Minimap bar preserved along bottom of fjord water (clear of bottom-left spirit button)
    const mapMaxAvail = Math.max(64, this.viewW - spiritClearLeft * 2);
    const mapW = Math.min(160, Math.min(mapMaxAvail, Math.max(76, this.viewW - 76)));
    const mapX = Math.max(spiritClearLeft, Math.round((this.viewW - mapW) / 2));
    const mapY = this.viewH - 10;
    ctx.fillStyle = 'rgba(6, 12, 20, 0.62)';
    ctx.fillRect(mapX, mapY, mapW, 4);

    const mapWorldW = getWorldWidth(w);
    const toMapX = (wx: number) => mapX + Math.round((wx / mapWorldW) * mapW);
    for (const p of w.portals) {
      if (p.destroyed) continue;
      ctx.fillStyle = '#7cf7ff';
      ctx.fillRect(toMapX(p.x) - 1, mapY, 2, 4);
    }
    for (const wall of w.walls) {
      if (wall.level <= 0 && !wall.destroyed) continue;
      ctx.fillStyle = wall.destroyed ? '#ff646c' : '#c9935b';
      ctx.fillRect(toMapX(wall.x), mapY, 2, 4);
    }
    ctx.fillStyle = '#ff5e6c';
    for (const e of w.enemies) {
      ctx.fillRect(toMapX(e.x), mapY + 1, 1, 2);
    }
    ctx.fillStyle = w.crest.secondaryColor;
    ctx.fillRect(toMapX(w.hall.x) - 1, mapY - 1, 3, 5);
    for (const m of w.monarchs) {
      if (m === monarch) continue;
      ctx.fillStyle = '#7cf7ff';
      ctx.fillRect(toMapX(m.x) - 1, mapY - 1, 2, 5);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(toMapX(monarch.x) - 1, mapY - 1, 2, 6);
  }

  private drawHorizonAdjustOverlay(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const gy = this.groundScreenY;
    const pct = Math.round((gy / Math.max(1, this.viewH)) * 100);
    const isCustom = getCustomGroundRatio(this.viewW, this.viewH) !== null;
    const pulse = 0.5 + 0.5 * Math.sin(w.elapsed * 5.2);

    ctx.save();

    // Subtle soft glow band along the horizon line so it stands out on sky, snow, grass, or night water
    ctx.fillStyle = this.horizonDragging
      ? 'rgba(255, 118, 224, 0.28)'
      : `rgba(255, 118, 224, ${(0.14 + pulse * 0.08).toFixed(2)})`;
    ctx.fillRect(0, gy - 3, this.viewW, 7);

    // Crisp dark contrast backing + vivid pink/magenta horizontal guide line across full width
    ctx.fillStyle = 'rgba(12, 8, 22, 0.8)';
    ctx.fillRect(0, gy - 1, this.viewW, 3);
    ctx.fillStyle = this.horizonDragging ? '#fff0a8' : '#ff6be6';
    ctx.fillRect(0, gy, this.viewW, 1.5);

    // Subtle left/right vertical drag chevrons at screen margins
    const edgeChev = (ex: number) => {
      ctx.fillStyle = this.horizonDragging ? '#ffe58a' : '#ff9cf0';
      ctx.fillRect(ex - 2, gy - 7, 5, 1);
      ctx.fillRect(ex - 1, gy - 8, 3, 1);
      ctx.fillRect(ex, gy - 9, 1, 1);
      ctx.fillRect(ex - 2, gy + 7, 5, 1);
      ctx.fillRect(ex - 1, gy + 8, 3, 1);
      ctx.fillRect(ex, gy + 9, 1, 1);
    };
    edgeChev(12);
    edgeChev(this.viewW - 12);

    // Centered draggable pill handle directly on the horizon line
    const handleText = `▲  LINHA DO CHÃO · ${pct}%${isCustom ? '' : ' (AUTO)'}  ▼`;
    ctx.font = 'bold 6.5px "Silkscreen", monospace';
    const textW = Math.ceil(ctx.measureText(handleText).width);
    const pillW = Math.min(this.viewW - 28, textW + 18);
    const pillH = 18;
    const pillX = Math.round((this.viewW - pillW) / 2);
    const pillY = Math.round(gy - pillH / 2);

    ctx.fillStyle = this.horizonDragging ? 'rgba(42, 24, 52, 0.96)' : 'rgba(12, 18, 32, 0.92)';
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.strokeStyle = this.horizonDragging ? '#ffe58a' : '#ff6be6';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pillX + 0.5, pillY + 0.5, pillW - 1, pillH - 1);

    ctx.textAlign = 'center';
    ctx.fillStyle = this.horizonDragging ? '#fff3b8' : '#ffd6f8';
    ctx.fillText(handleText, Math.round(this.viewW / 2), pillY + 11.5, pillW - 8);

    // Compact action bar positioned cleanly away from the horizon line (top or bottom)
    const placeBarAtTop = gy > this.viewH * 0.48;
    const barW = Math.min(this.viewW - 24, 196);
    const barH = 38;
    const barX = Math.round((this.viewW - barW) / 2);
    const barY = placeBarAtTop ? 12 : Math.max(12, this.viewH - barH - 18);

    ctx.fillStyle = 'rgba(10, 17, 30, 0.92)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = '#efc462';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1);

    ctx.fillStyle = '#c8dff5';
    ctx.font = 'bold 5.6px "Silkscreen", monospace';
    ctx.fillText('ARRASTE A TELA PARA AJUSTAR A ALTURA', Math.round(this.viewW / 2), barY + 11, barW - 10);

    const innerGap = 6;
    const btnY = barY + 16;
    const btnH = 17;
    const resetW = Math.round((barW - 14 - innerGap) * 0.44);
    const doneW = barW - 14 - innerGap - resetW;
    const resetX = barX + 7;
    const doneX = resetX + resetW + innerGap;

    // Reset button
    ctx.fillStyle = '#16263d';
    ctx.fillRect(resetX, btnY, resetW, btnH);
    ctx.strokeStyle = '#6b89a8';
    ctx.lineWidth = 1;
    ctx.strokeRect(resetX + 0.5, btnY + 0.5, resetW - 1, btnH - 1);
    ctx.fillStyle = '#d8ecff';
    ctx.font = 'bold 6px "Silkscreen", monospace';
    ctx.fillText('↺ PADRÃO', Math.round(resetX + resetW / 2), btnY + 11, resetW - 6);
    this.addHit('horizon_reset', resetX - 2, btnY - 2, resetW + 4, btnH + 4);

    // Done button
    ctx.fillStyle = '#183d26';
    ctx.fillRect(doneX, btnY, doneW, btnH);
    ctx.strokeStyle = '#6fe87b';
    ctx.lineWidth = 1;
    ctx.strokeRect(doneX + 0.5, btnY + 0.5, doneW - 1, btnH - 1);
    ctx.fillStyle = '#b8ffbf';
    ctx.font = 'bold 6.2px "Silkscreen", monospace';
    ctx.fillText('✓ CONCLUIR', Math.round(doneX + doneW / 2), btnY + 11, doneW - 6);
    this.addHit('horizon_done', doneX - 2, btnY - 2, doneW + 4, btnH + 4);

    ctx.textAlign = 'left';
    ctx.restore();
  }

  /**
   * Floating Warehouse Builder Bar hovering cleanly above the Central Kingdom Hall:
   * Displays clickable resource icons (Wood, Stone, Iron, Bronze, Gold, etc. as unlocked)
   * to enter Builder Placement Mode and place warehouses inside the kingdom limits!
   */
  private drawHallWarehouseBar(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const kinds = getAvailableWarehouseKinds(w);
    if (kinds.length === 0) return;

    const hallSX = Math.round(w.hall.x - camX);
    if (hallSX < -100 || hallSX > this.viewW + 100) return;

    const isMobile =
      this.viewW < 420 ||
      (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    const lvl = w.hall.level;
    const hallVisualH = lvl <= 1 ? 36 : Math.min(82, 42 + (lvl - 2) * 5.5);
    const bob = Math.round(Math.sin(w.elapsed * 2.8) * 1.2);
    const btnSize = 16;
    const gap = 3;
    const padX = 5;
    const padY = 4;
    const labelH = 8;
    const pointerH = 4;
    const barW = padX * 2 + kinds.length * btnSize + Math.max(0, kinds.length - 1) * gap;
    const barH = btnSize + padY * 2;

    const rightRailW = this.getTopRightRailReserve();
    const rightRailBottom = this.getTopRightRailBottom();
    const minBarY = (w.kingdomClash?.active ? 32 : 24) + labelH;

    // Default resting height sits cleanly ABOVE both the Central Hall roof AND the Hall's coin placeholder!
    const hallCoinSafeTop = this.groundScreenY - (lvl === 0 ? 48 : 78);
    const hallRoofSafeTop = this.groundScreenY - hallVisualH - 12;
    const defaultBottomY = Math.min(hallRoofSafeTop, hallCoinSafeTop);
    const rawBarY = Math.round(defaultBottomY - barH - pointerH + bob);

    let barX = Math.max(6, Math.min(this.viewW - barW - 6, Math.round(hallSX - barW / 2)));
    let barY = Math.min(this.groundScreenY - barH - 22, rawBarY);

    // Dynamic anti-overlap rule: whenever ANY floating coin/banker/blocked prompt is active horizontally near
    // the Warehouse Bar, lift the Warehouse Bar strictly ABOVE the top of that prompt with crisp separation!
    const pb = this.lastPromptBounds;
    const horizPad = 6;
    const overlapsPromptX = (x: number): boolean =>
      pb !== null && x < pb.right + horizPad && x + barW > pb.left - horizPad;

    const clampBarX = (x: number, y: number): number => {
      const maxX = y - labelH < rightRailBottom ? Math.max(6, this.viewW - rightRailW - barW - 6) : Math.max(6, this.viewW - barW - 6);
      return Math.max(6, Math.min(maxX, x));
    };

    barX = clampBarX(barX, barY);

    if (pb && overlapsPromptX(barX)) {
      const promptGap = isMobile ? 12 : 9;
      const maxBarYAbovePrompt = Math.floor(pb.top - barH - pointerH - promptGap);
      barY = Math.min(barY, maxBarYAbovePrompt);
      barX = clampBarX(barX, barY);
    }

    // Clamp clear of top HUD bar; if an ultra-short viewport leaves zero vertical room above the prompt,
    // shift the Warehouse Bar cleanly to the left or right of the prompt so they STILL never overlap!
    let shiftedLaterally = false;
    if (barY < minBarY) {
      barY = minBarY;
      barX = clampBarX(barX, barY);
      if (pb && overlapsPromptX(barX) && barY + barH + pointerH + 4 > pb.top) {
        const maxX = barY - labelH < rightRailBottom ? Math.max(6, this.viewW - rightRailW - barW - 6) : Math.max(6, this.viewW - barW - 6);
        const rightCandidate = Math.ceil(pb.right + 8);
        const leftCandidate = Math.floor(pb.left - barW - 8);
        const rightFits = rightCandidate <= maxX;
        const leftFits = leftCandidate >= 6;
        if (rightFits && (!leftFits || maxX - rightCandidate >= leftCandidate - 6)) {
          barX = rightCandidate;
          shiftedLaterally = true;
        } else if (leftFits) {
          barX = leftCandidate;
          shiftedLaterally = true;
        }
      }
    }

    ctx.save();
    // Subtle dark Nordic bar with gold frame
    ctx.fillStyle = 'rgba(10, 17, 30, 0.84)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = 'rgba(239, 196, 98, 0.72)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1);

    // Tiny pointer triangle aiming toward the Central Kingdom Hall (omitted if shifted sideways on ultra-short screens)
    if (!shiftedLaterally) {
      const tipX = Math.max(barX + 6, Math.min(barX + barW - 6, hallSX));
      ctx.fillStyle = 'rgba(10, 17, 30, 0.88)';
      ctx.fillRect(tipX - 3, barY + barH, 6, 2);
      ctx.fillRect(tipX - 1, barY + barH + 2, 2, 2);
      ctx.fillStyle = 'rgba(239, 196, 98, 0.72)';
      ctx.fillRect(tipX - 1, barY + barH + 3, 2, 1);
    }

    // Tiny label above the pill
    ctx.font = 'bold 5px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.fillText('ARMAZÉNS', Math.round(barX + barW / 2), barY - 3, barW + 20);
    ctx.textAlign = 'left';

    const warehouses = w.warehouses ?? [];
    kinds.forEach((kind, idx) => {
      const bx = barX + padX + idx * (btnSize + gap);
      const by = barY + padY;
      const accent = getStorageResourceAccent(kind);
      const builtCount = warehouses.filter((wh) => wh.kind === kind).length;

      ctx.fillStyle = 'rgba(20, 32, 50, 0.92)';
      ctx.fillRect(bx, by, btnSize, btnSize);
      ctx.strokeStyle = accent.highlight;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, btnSize - 1, btnSize - 1);

      // Resource icon scaled cleanly inside the button
      ctx.save();
      ctx.translate(bx + 3, by + 4);
      ctx.scale(1.6, 1.6);
      this.drawMaterialIcon(ctx, kind, 0, 0);
      ctx.restore();

      // Tiny '+' badge at top-right corner indicating clickable builder action
      ctx.fillStyle = '#6fe87b';
      ctx.fillRect(bx + btnSize - 4, by + 2, 3, 1);
      ctx.fillRect(bx + btnSize - 3, by + 1, 1, 3);

      // Tiny built count indicator at bottom-right if >= 1
      if (builtCount > 0) {
        ctx.font = 'bold 5px "Silkscreen", monospace';
        ctx.fillStyle = '#fff3b8';
        ctx.fillText(`${builtCount}`, bx + btnSize - 5, by + btnSize - 1);
      }

      this.addHit(`hall_wh_${kind}`, bx - 2, by - 3, btnSize + 4, btnSize + 5);
    });

    ctx.restore();
  }

  /**
   * World-space Builder Mode visualization:
   * - Highlights every valid warehouse spot inside the Kingdom in vivid pulsing GREEN along the ground line!
   * - Marks kingdom wall boundaries cleanly and previews the warehouse blueprint at cursorX.
   */
  private drawWarehousePlacementWorld(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const wp = w.warehousePlacement;
    if (!wp?.active) return;

    const bounds = getKingdomWarehouseBounds(w);
    const intervals = getValidWarehouseIntervals(w);
    const pulse = 0.5 + 0.5 * Math.sin(w.elapsed * 5.6);

    ctx.save();

    // 1. Subtle red tint on ground OUTSIDE kingdom limits so boundaries are immediately legible
    const leftBoundSX = Math.round(bounds.left - camX);
    const rightBoundSX = Math.round(bounds.right - camX);
    ctx.fillStyle = 'rgba(235, 68, 86, 0.26)';
    if (leftBoundSX > 0) {
      ctx.fillRect(0, GROUND_Y - 2, Math.min(this.viewW, leftBoundSX), 6);
    }
    if (rightBoundSX < this.viewW) {
      const rx = Math.max(0, rightBoundSX);
      ctx.fillRect(rx, GROUND_Y - 2, this.viewW - rx, 6);
    }

    // 2. Vertical dashed kingdom limit markers at bounds.left & bounds.right
    for (const bx of [leftBoundSX, rightBoundSX]) {
      if (bx < -16 || bx > this.viewW + 16) continue;
      ctx.fillStyle = 'rgba(255, 224, 102, 0.65)';
      for (let y = GROUND_Y - 46; y < GROUND_Y + 4; y += 6) {
        ctx.fillRect(bx, y, 1, 3);
      }
      ctx.font = 'bold 5px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe58a';
      ctx.fillText('LIMITE', bx, GROUND_Y - 49);
      ctx.textAlign = 'left';
    }

    // 3. Vivid pulsing GREEN strips along the ground line for every valid warehouse zone inside the kingdom!
    for (const iv of intervals) {
      const x1 = Math.round(iv.startX - 12 - camX);
      const x2 = Math.round(iv.endX + 12 - camX);
      if (x2 < -10 || x1 > this.viewW + 10) continue;
      const sx = Math.max(-8, x1);
      const sw = Math.min(this.viewW + 8, x2) - sx;
      if (sw <= 0) continue;

      // Soft emerald halo just above the grass
      ctx.fillStyle = `rgba(56, 242, 126, ${(0.22 + pulse * 0.14).toFixed(2)})`;
      ctx.fillRect(sx, GROUND_Y - 6, sw, 10);

      // Crisp bright green horizon strip on the ground line itself
      ctx.fillStyle = `rgba(74, 255, 142, ${(0.76 + pulse * 0.2).toFixed(2)})`;
      ctx.fillRect(sx, GROUND_Y - 2, sw, 4);
      ctx.fillStyle = '#d8ffe6';
      ctx.fillRect(sx, GROUND_Y - 2, sw, 1);
    }

    // 4. Live Warehouse Blueprint Ghost preview at wp.cursorX
    const check = canPlaceWarehouseAt(w, wp.cursorX);
    const curSX = Math.round(wp.cursorX - camX);
    if (curSX >= -40 && curSX <= this.viewW + 40) {
      const bodyW = 24;
      const halfW = 12;
      const bodyH = 16;
      const topY = GROUND_Y - bodyH;
      const ok = check.ok;
      const accent = getStorageResourceAccent(wp.kind);

      // Ground footprint highlight
      ctx.fillStyle = ok ? 'rgba(56, 242, 126, 0.36)' : 'rgba(255, 78, 96, 0.38)';
      ctx.fillRect(curSX - halfW - 3, GROUND_Y - 3, bodyW + 6, 6);

      // Blueprint body + pitched roof
      ctx.fillStyle = ok ? 'rgba(42, 224, 118, 0.34)' : 'rgba(240, 68, 86, 0.34)';
      ctx.fillRect(curSX - halfW, topY, bodyW, bodyH);
      ctx.fillRect(curSX - halfW - 2, topY - 3, bodyW + 4, 4);
      ctx.fillRect(curSX - halfW + 2, topY - 6, bodyW - 4, 3);

      ctx.strokeStyle = ok ? '#7effb0' : '#ff7b88';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(curSX - halfW + 0.5, topY + 0.5, bodyW - 1, bodyH - 1);

      // Resource emblem on blueprint gable
      ctx.fillStyle = 'rgba(12, 20, 32, 0.9)';
      ctx.fillRect(curSX - 5, topY - 7, 10, 8);
      this.drawMaterialIcon(ctx, wp.kind, curSX - 3, topY - 6);

      // Animated pointer chevron above blueprint
      const bobY = Math.round(Math.sin(w.elapsed * 6.5) * 2);
      const ay = topY - 17 + bobY;
      ctx.fillStyle = ok ? '#7effb0' : '#ff7b88';
      ctx.fillRect(curSX - 4, ay, 9, 2);
      ctx.fillRect(curSX - 2, ay + 2, 5, 2);
      ctx.fillRect(curSX - 1, ay + 4, 3, 1);

      if (!ok) {
        ctx.font = 'bold 8px "Silkscreen", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd0d6';
        ctx.fillText('✕', curSX, topY + 11);
        ctx.textAlign = 'left';
      } else {
        // Clicking directly on the valid blueprint also confirms!
        this.addHit('builder_blueprint', curSX - halfW - 4, topY - 8 + this.worldOffsetY, bodyW + 8, bodyH + 14);
      }

      // Highlighted outline border using resource accent
      ctx.fillStyle = accent.highlight;
      ctx.fillRect(curSX - halfW, topY, bodyW, 1);
    }

    ctx.restore();
  }

  /**
   * Screen-space Builder Mode HUD:
   * - Top header bar with resource icon, Lv.1 cost, status & prominent red X exit button
   * - Left & Right accelerated island pan buttons (◀ ▶)
   * - Bottom Confirm (✓ CONSTRUIR) + Return to Kingdom (⌂ REINO) buttons
   * - Bottom-left clickable Blue Ghost Button + live step-by-step Ghost guidance bubble!
   */
  private drawWarehousePlacementHud(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const wp = w.warehousePlacement;
    if (!wp?.active) return;

    const label = getStorageResourceLabel(wp.kind);
    const accent = getStorageResourceAccent(wp.kind);
    const intervals = getValidWarehouseIntervals(w);
    const hasAnySpace = intervals.length > 0;
    const check = canPlaceWarehouseAt(w, wp.cursorX);
    const wCost = getWarehouseUpgradeResourceCost(wp.kind, 0);
    const btnScale = Math.max(0.8, Math.min(1.35, getButtonScale()));

    ctx.save();

    // 1. Top Builder Mode Banner + Red X Exit Button (clears top-right DOM Menu button at any button scale)
    const rightRailW = this.getTopRightRailReserve();
    const maxTopBarW = Math.max(128, this.viewW - rightRailW - 14);
    const barW = Math.min(maxTopBarW, 256);
    const barH = 38;
    const centeredBarX = Math.round((this.viewW - barW) / 2);
    const barX = Math.max(6, Math.min(this.viewW - rightRailW - barW - 6, centeredBarX));
    const barY = 8;

    ctx.fillStyle = 'rgba(10, 17, 30, 0.94)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeStyle = hasAnySpace ? '#efc462' : '#ff6b78';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1);

    // Resource icon on left of top bar
    ctx.save();
    ctx.translate(barX + 7, barY + 7);
    ctx.scale(1.6, 1.6);
    this.drawMaterialIcon(ctx, wp.kind, 0, 0);
    ctx.restore();

    // Title & cost summary
    const titleMaxW = barW - 44;
    ctx.fillStyle = accent.highlight;
    ctx.font = 'bold 6.5px "Silkscreen", monospace';
    ctx.fillText(`ARMAZÉM DE ${label.toUpperCase()}`, barX + 21, barY + 13, titleMaxW);

    const statusLine = !hasAnySpace
      ? 'SEM ESPAÇO! CORTE ÁRVORES OU EXPANDA AS MURALHAS'
      : check.ok
        ? `LOCAL VERDE VÁLIDO · NV.1: ${wCost.coins}🪙 ${wCost.wood}M ${wCost.stone}P${wCost.iron > 0 ? ` ${wCost.iron}F` : ''}`
        : check.reason === 'outside_kingdom'
          ? 'FORA DO REINO — ARRASTE ATÉ UMA FAIXA VERDE'
          : check.reason === 'tree' || check.reason === 'rock'
            ? 'BLOQUEADO POR ÁRVORE/PEDRA — ESCOLHA FAIXA VERDE'
            : 'OCUPADO — TOQUE EM UMA FAIXA VERDE NO SOLO';
    ctx.fillStyle = !hasAnySpace ? '#ff99a4' : check.ok ? '#8effb8' : '#ffd88a';
    ctx.font = 'bold 5.2px "Silkscreen", monospace';
    ctx.fillText(statusLine, barX + 7, barY + 29, barW - 32);

    // Prominent Red X Close button at top-right of bar
    const xSize = 18;
    const xBtnX = barX + barW - xSize - 5;
    const xBtnY = barY + 5;
    ctx.fillStyle = '#47151f';
    ctx.fillRect(xBtnX, xBtnY, xSize, xSize);
    ctx.strokeStyle = '#ff6b78';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(xBtnX + 0.5, xBtnY + 0.5, xSize - 1, xSize - 1);
    // Crisp geometric X
    ctx.strokeStyle = '#ffe5e8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(xBtnX + 4.5, xBtnY + 4.5);
    ctx.lineTo(xBtnX + xSize - 4.5, xBtnY + xSize - 4.5);
    ctx.moveTo(xBtnX + xSize - 4.5, xBtnY + 4.5);
    ctx.lineTo(xBtnX + 4.5, xBtnY + xSize - 4.5);
    ctx.stroke();
    this.addHit('builder_cancel', xBtnX - 4, xBtnY - 4, xSize + 8, xSize + 8);

    // 2. Left & Right Accelerated Island Pan Paddles (◀ / ▶)
    const padW = Math.round(24 * btnScale);
    const padH = Math.round(38 * btnScale);
    const padY = Math.max(barY + barH + 8, Math.round(this.groundScreenY - padH / 2 - 12));
    const drawPanPaddle = (id: string, px: number, dir: -1 | 1) => {
      ctx.fillStyle = 'rgba(10, 18, 32, 0.72)';
      ctx.fillRect(px, padY, padW, padH);
      ctx.strokeStyle = 'rgba(239, 196, 98, 0.72)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, padY + 0.5, padW - 1, padH - 1);
      ctx.fillStyle = '#ffe58a';
      ctx.font = `bold ${(11 * btnScale).toFixed(1)}px "Silkscreen", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(dir < 0 ? '◀' : '▶', Math.round(px + padW / 2), Math.round(padY + padH / 2 + 4 * btnScale));
      ctx.textAlign = 'left';
      this.addHit(id, px - 4, padY - 6, padW + 8, padH + 12);
    };
    drawPanPaddle('builder_pan_left', 6, -1);
    drawPanPaddle('builder_pan_right', this.viewW - padW - 6, 1);

    // Compute Bottom-Left Ghost button rect first so Bottom Action Bar NEVER overlaps it at any button scale!
    const sBtn = getSpiritButtonScreenPos(this.viewW, this.viewH);
    const pulse = 0.5 + 0.5 * Math.sin(w.elapsed * 5.2);
    const ghostOpen = Boolean(wp.spiritMessage);
    const bw = Math.round(22 * btnScale);
    const bh = Math.round(22 * btnScale);
    const bx = Math.round(sBtn.x - bw / 2);
    const by = Math.round(sBtn.y - bh / 2);
    const ghostClearLeft = bx + bw + 10;

    // 3. Bottom Action Bar: ✓ CONSTRUIR + ⌂ REINO (guaranteed clear of bottom-left Ghost button!)
    const actH = Math.round(22 * Math.min(1.25, btnScale));
    const actY = this.viewH - actH - 12;
    const actGap = 6;
    const availActW = Math.max(96, this.viewW - ghostClearLeft - 8);
    let confirmW = Math.min(116, Math.round(108 * Math.min(1.2, btnScale)));
    let homeW = Math.min(68, Math.round(62 * Math.min(1.2, btnScale)));
    if (confirmW + homeW + actGap > availActW) {
      const ratio = (availActW - actGap) / Math.max(1, confirmW + homeW);
      confirmW = Math.max(54, Math.floor(confirmW * ratio));
      homeW = Math.max(38, Math.floor(homeW * ratio));
    }
    const totalActW = confirmW + homeW + actGap;
    const startActX = Math.max(
      ghostClearLeft,
      Math.min(this.viewW - totalActW - 6, Math.round((this.viewW - totalActW) / 2))
    );

    // Confirm Build Button
    ctx.fillStyle = check.ok ? '#18452a' : 'rgba(26, 32, 42, 0.82)';
    ctx.fillRect(startActX, actY, confirmW, actH);
    ctx.strokeStyle = check.ok ? '#6fe87b' : '#536273';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(startActX + 0.5, actY + 0.5, confirmW - 1, actH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = check.ok ? '#c8ffd2' : '#7b8b9c';
    ctx.font = 'bold 6.2px "Silkscreen", monospace';
    ctx.fillText('✓ CONSTRUIR', Math.round(startActX + confirmW / 2), Math.round(actY + actH * 0.64), confirmW - 6);
    if (check.ok) {
      this.addHit('builder_confirm', startActX - 3, actY - 3, confirmW + 6, actH + 6);
    }

    // Center on Kingdom Button
    const homeX = startActX + confirmW + actGap;
    ctx.fillStyle = 'rgba(16, 28, 46, 0.9)';
    ctx.fillRect(homeX, actY, homeW, actH);
    ctx.strokeStyle = '#7ea6cc';
    ctx.lineWidth = 1;
    ctx.strokeRect(homeX + 0.5, actY + 0.5, homeW - 1, actH - 1);
    ctx.fillStyle = '#d8ecff';
    ctx.font = 'bold 6px "Silkscreen", monospace';
    ctx.fillText('⌂ REINO', Math.round(homeX + homeW / 2), Math.round(actY + actH * 0.64), homeW - 6);
    this.addHit('builder_center_kingdom', homeX - 3, actY - 3, homeW + 6, actH + 6);
    ctx.textAlign = 'left';

    // 4. Bottom-Left Clickable Blue Ghost Button (always active in Builder Mode for step-by-step guidance!)
    ctx.fillStyle = ghostOpen ? '#0d3154' : '#08203a';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = ghostOpen ? '#ffe58a' : pulse > 0.5 ? '#8ef5ff' : '#5ce1e6';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

    ctx.save();
    ctx.translate(sBtn.x, sBtn.y);
    ctx.scale(btnScale, btnScale);
    const bob = Math.round(Math.sin(w.elapsed * 4.5));
    ctx.fillStyle = '#a8f8ff';
    ctx.fillRect(-3, -6 + bob, 6, 1);
    ctx.fillStyle = '#e4fdff';
    ctx.fillRect(-3, -5 + bob, 6, 4);
    ctx.fillStyle = '#08203a';
    ctx.fillRect(-2, -4 + bob, 1, 1);
    ctx.fillRect(1, -4 + bob, 1, 1);
    ctx.fillStyle = '#5ce1e6';
    ctx.fillRect(-4, -1 + bob, 8, 5);
    ctx.restore();
    this.addHit('spirit_summon', bx - 6, by - 6, bw + 12, bh + 12);

    // 5. Step-by-step Ghost Speech Bubble when player clicks the Ghost in Builder Mode!
    if (wp.spiritMessage) {
      const msgW = Math.min(this.viewW - 24, 232);
      ctx.font = 'bold 5.8px "Silkscreen", monospace';
      const lines = this.wrapCanvasLines(ctx, wp.spiritMessage, msgW - 18, 5);
      const lineH = 9;
      const boxH = 14 + lines.length * lineH;
      const boxX = Math.max(8, Math.min(this.viewW - msgW - 8, bx));
      const boxY = Math.max(barY + barH + 6, by - boxH - 10);

      ctx.fillStyle = 'rgba(7, 22, 40, 0.95)';
      ctx.fillRect(boxX, boxY, msgW, boxH);
      ctx.strokeStyle = '#5ce1e6';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(boxX + 0.5, boxY + 0.5, msgW - 1, boxH - 1);

      ctx.fillStyle = '#8ef5ff';
      ctx.font = 'bold 5.5px "Silkscreen", monospace';
      ctx.fillText('ESPÍRITO GUIA · MODO CONSTRUTOR', boxX + 8, boxY + 9, msgW - 16);

      ctx.fillStyle = '#eaf7ff';
      ctx.font = 'bold 5.6px "Silkscreen", monospace';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, boxX + 8, boxY + 19 + idx * lineH, msgW - 16);
      });
    }

    ctx.restore();
  }

  private drawTutorialSpirit(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const tut = w.tutorial?.active ? w.tutorial : null;
    const adv = !tut && w.spiritAdvisor && w.spiritAdvisor.phase !== 'docked' ? w.spiritAdvisor : null;

    const spiritX = tut ? tut.spiritX : adv ? adv.spiritX : 0;
    const spiritY = tut ? tut.spiritY : adv ? adv.spiritY : 0;
    const spiritAlpha = tut ? tut.spiritAlpha : adv ? adv.spiritAlpha : 0;
    const spiritFacing: 1 | -1 = tut ? tut.spiritFacing : adv ? adv.spiritFacing : 1;
    const isMovingBetweenButton = Boolean(
      (tut && (tut.returningToButton || (tut.emergingProgress ?? 1) < 1)) ||
      (adv && (adv.phase === 'emerging' || adv.phase === 'returning'))
    );

    if ((!tut && !adv) || spiritAlpha <= 0.03) return;

    const sx = Math.round(spiritX - camX);
    const sy = Math.round(spiritY);
    if (sx < -40 || sx > this.viewW + 40) return;

    const f = spiritFacing;
    const wave = Math.round(Math.sin(w.elapsed * 5.2) * 1.5);
    const pulse = Math.round(Math.sin(w.elapsed * 6.5) * 2);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, spiritAlpha));

    // Ethereal cyan-blue radial spirit glow
    const halo = ctx.createRadialGradient(sx, sy - 6, 2, sx, sy - 6, 20);
    halo.addColorStop(0, 'rgba(110, 238, 255, 0.48)');
    halo.addColorStop(1, 'rgba(40, 140, 220, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - 20, sy - 26, 40, 40);

    // Flowing translucent spectral blue robe + wispy floating tail
    ctx.fillStyle = '#38a8d8';
    ctx.fillRect(sx - 4, sy - 11, 8, 12);
    ctx.fillStyle = '#6be8ff';
    ctx.fillRect(sx - 3, sy - 10, 6, 10);
    // Wispy bottom tail
    ctx.fillStyle = 'rgba(107, 232, 255, 0.72)';
    ctx.fillRect(sx - 3 + wave, sy + 1, 2, 4);
    ctx.fillRect(sx, sy + 1, 2, 6);
    ctx.fillRect(sx + 2 - wave, sy + 1, 2, 3);

    // Spectral head + glowing eyes + mini ethereal crown
    ctx.fillStyle = '#b8f8ff';
    ctx.fillRect(sx - 3, sy - 16, 6, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx + (f > 0 ? 1 : -2), sy - 14, 2, 1);
    // Floating spirit crown
    ctx.fillStyle = '#8ef5ff';
    ctx.fillRect(sx - 3, sy - 19, 6, 2);
    ctx.fillRect(sx - 3, sy - 21, 1, 2);
    ctx.fillRect(sx, sy - 22, 1, 3);
    ctx.fillRect(sx + 2, sy - 21, 1, 2);

    // Extended pointing arm + glowing index finger pointing where the horse must go!
    const armX = f > 0 ? sx + 4 : sx - 11;
    ctx.fillStyle = '#6be8ff';
    ctx.fillRect(armX, sy - 9, 7, 2);
    // Bright pointing fingertip
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(f > 0 ? sx + 11 : sx - 13, sy - 9, 3, 2);

    // Subtle animated spectral chevron ahead of fingertip when guiding player
    if (!isMovingBetweenButton) {
      const m = w.monarchs[0];
      const targetX = tut ? getTutorialTargetX(w) : (adv?.targetX ?? getCenterX(w));
      const farFromTarget = m ? Math.abs(targetX - m.x) >= 58 : true;
      if (farFromTarget || tut?.step === 'farewell') {
        ctx.fillStyle = '#d4fbff';
        ctx.font = 'bold 8px "Silkscreen", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(f > 0 ? '»' : '«', sx + f * (18 + pulse), sy - 6);
        ctx.textAlign = 'left';
      }
    }

    ctx.restore();
  }

  private drawTutorialDialogue(ctx: CanvasRenderingContext2D, w: WorldState, camX: number): void {
    const tut = w.tutorial?.active ? w.tutorial : null;
    const adv = !tut && w.spiritAdvisor && w.spiritAdvisor.phase === 'active' ? w.spiritAdvisor : null;
    const m = w.monarchs[0];
    if ((!tut && !adv) || !m) return;

    // Hide speech bubble while flying out of or back into the blue button
    if (tut && (tut.returningToButton || (tut.emergingProgress ?? 1) < 0.72)) return;

    let text = '';
    let showControls = false;
    let spiritX = 0;
    let spiritY = 0;
    let spiritAlpha = 1;
    let spiritFacing: 1 | -1 = 1;

    if (tut) {
      const targetX = getTutorialTargetX(w);
      const nearTarget = tut.step !== 'farewell' && Math.abs(targetX - m.x) < 58;
      if (tut.step === 'light_fire') text = nearTarget ? t('tut_fire_here') : t('tut_fire_go');
      else if (tut.step === 'recruit_wanderers') text = nearTarget ? t('tut_camp_here') : t('tut_camp_go');
      else if (tut.step === 'buy_hammer') text = nearTarget ? t('tut_hammer_here') : t('tut_hammer_go');
      else if (tut.step === 'build_right_wall') text = nearTarget ? t('tut_wall_r_here') : t('tut_wall_r_go');
      else if (tut.step === 'build_left_wall') text = nearTarget ? t('tut_wall_l_here') : t('tut_wall_l_go');
      else if (tut.step === 'buy_bow') text = nearTarget ? t('tut_bow_here') : t('tut_bow_go');
      else if (tut.step === 'order_villager') text = nearTarget ? t('tut_order_here') : t('tut_order_go');
      else text = t('tut_farewell');
      showControls = tut.step === 'light_fire' || tut.step === 'recruit_wanderers';
      spiritX = tut.spiritX;
      spiritY = tut.spiritY;
      spiritAlpha = tut.spiritAlpha;
      spiritFacing = tut.spiritFacing;
    } else if (adv) {
      text = adv.message;
      spiritX = adv.spiritX;
      spiritY = adv.spiritY;
      spiritAlpha = adv.spiritAlpha;
      spiritFacing = adv.spiritFacing;
    }

    if (!text) return;
    const controlsText = showControls ? t('tut_controls') : '';

    ctx.save();
    ctx.globalAlpha = Math.max(0.18, Math.min(1, spiritAlpha));

    const isNarrow = this.viewW < 420;
    const maxBubbleW = Math.min(232, this.viewW - 18);
    const padX = 7;
    const skipW = 32;
    const skipH = 12;
    const skipGap = 3;
    const maxTextW = Math.max(96, maxBubbleW - padX * 2);

    // Measure & wrap dialogue lines accurately using full bubble width (OK ✕ sits cleanly ABOVE the bubble!)
    ctx.font = 'bold 6.8px "Silkscreen", monospace';
    const words = text.split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const word of words) {
      const candidate = (cur + ' ' + word).trim();
      if (ctx.measureText(candidate).width > maxTextW && cur.length > 0) {
        lines.push(cur.trim());
        cur = word;
      } else {
        cur = candidate;
      }
    }
    if (cur) lines.push(cur);

    // Measure actual widest line to size the comic bubble cleanly
    let contentW = 0;
    lines.forEach((line) => {
      const lw = ctx.measureText(line).width;
      if (lw > contentW) contentW = lw;
    });
    if (controlsText) {
      ctx.font = '6px "Silkscreen", monospace';
      const cw = ctx.measureText(controlsText).width;
      if (cw > contentW) contentW = cw;
    }

    const bw = Math.round(Math.max(108, Math.min(maxBubbleW, contentW + padX * 2 + 4)));
    const lineStep = 9;
    const boxH = 10 + lines.length * lineStep + (showControls ? 9 : 1);
    const tailH = 7;

    // Anchor comic speech bubble right above the Spirit's head, leaving top room for the external OK ✕ button!
    const spiritScreenX = Math.round(spiritX - camX);
    const spiritHeadY = Math.round(spiritY + this.worldOffsetY - 23);
    const spiritOnScreen = spiritScreenX >= 6 && spiritScreenX <= this.viewW - 6;

    const topMinY =
      (isNarrow ? 38 : 22) + skipH + skipGap + (w.activeCommand !== 'none' || w.commandFeedback ? 14 : 0);
    // Slightly favor the side the spirit is facing, while keeping the bubble cleanly within screen bounds
    const desiredBx = Math.round(spiritScreenX - bw * 0.5 + spiritFacing * 10);
    const bx = Math.max(8, Math.min(this.viewW - bw - 8, desiredBx));
    const desiredBy = Math.round(spiritHeadY - tailH - boxH);
    const by = Math.max(topMinY, Math.min(this.viewH - boxH - tailH - 12, desiredBy));

    const bgFill = 'rgba(7, 16, 29, 0.90)';
    const borderStroke = 'rgba(110, 238, 255, 0.85)';

    // Comic-book bubble shape with crisp chamfered pixel corners + seamless speech tail pointing to Spirit's head
    const tailTipX = Math.max(bx + 6, Math.min(bx + bw - 6, spiritScreenX));
    const tailTipY = spiritOnScreen ? Math.min(spiritHeadY, by + boxH + tailH + 3) : by + boxH + tailH;
    const tailBaseCenter = Math.max(bx + 11, Math.min(bx + bw - 11, tailTipX));
    const tailLeftX = tailBaseCenter - 4;
    const tailRightX = tailBaseCenter + 4;
    const r = 2; // Crisp pixel corner chamfer

    ctx.beginPath();
    ctx.moveTo(bx + r, by + 0.5);
    ctx.lineTo(bx + bw - r, by + 0.5);
    ctx.lineTo(bx + bw - 0.5, by + r);
    ctx.lineTo(bx + bw - 0.5, by + boxH - r);
    ctx.lineTo(bx + bw - r, by + boxH - 0.5);
    if (spiritOnScreen) {
      ctx.lineTo(tailRightX, by + boxH - 0.5);
      ctx.lineTo(tailTipX, tailTipY);
      ctx.lineTo(tailLeftX, by + boxH - 0.5);
    }
    ctx.lineTo(bx + r, by + boxH - 0.5);
    ctx.lineTo(bx + 0.5, by + boxH - r);
    ctx.lineTo(bx + 0.5, by + r);
    ctx.closePath();

    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle inner pixel highlight along top edge for depth
    ctx.fillStyle = 'rgba(140, 244, 255, 0.14)';
    ctx.fillRect(bx + 2, by + 1, bw - 4, 1);

    // Dialogue text lines inside bubble
    ctx.textAlign = 'left';
    ctx.fillStyle = '#d8f9ff';
    ctx.font = 'bold 6.8px "Silkscreen", monospace';
    lines.forEach((line, idx) => {
      ctx.fillText(line, bx + padX, by + 10.5 + idx * lineStep, bw - padX * 2);
    });

    if (showControls) {
      ctx.fillStyle = '#8ec0d8';
      ctx.font = '6px "Silkscreen", monospace';
      ctx.fillText(controlsText, bx + padX, by + 10.5 + lines.length * lineStep + 0.5, bw - padX * 2);
    }

    // External Skip / Dismiss ("OK ✕") button cleanly ABOVE the top-right corner of the speech bubble!
    const skipX = bx + bw - skipW;
    const skipY = Math.max(4, by - skipH - skipGap);
    ctx.fillStyle = 'rgba(12, 24, 40, 0.94)';
    ctx.fillRect(skipX, skipY, skipW, skipH);
    ctx.strokeStyle = 'rgba(126, 245, 255, 0.78)';
    ctx.strokeRect(skipX + 0.5, skipY + 0.5, skipW - 1, skipH - 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#aef0ff';
    ctx.font = 'bold 6px "Silkscreen", monospace';
    ctx.fillText(tut ? t('tut_skip') : 'OK ✕', skipX + skipW / 2, skipY + 8.5, skipW - 4);
    this.addHit('tutorial_skip', skipX - 5, skipY - 5, skipW + 10, skipH + 9);

    ctx.restore();
    ctx.textAlign = 'left';
  }

  private drawBanner(ctx: CanvasRenderingContext2D, w: WorldState): void {
    const b = w.banner;
    if (!b) return;
    const fadeIn = Math.min(1, (b.maxTimer - b.timer) / 0.35);
    const fadeOut = Math.min(1, b.timer / 0.55);
    const alpha = Math.min(fadeIn, fadeOut);
    const isNarrow = this.viewW < 420;
    const baseY = isNarrow ? 44 : 28;
    const yOff = w.activeCommand !== 'none' || w.commandFeedback ? baseY + 18 : baseY;

    ctx.save();
    ctx.globalAlpha = alpha;
    const maxAllowedW = this.viewW - 14;
    ctx.font = 'bold 8px "Silkscreen", monospace';
    const titleW = ctx.measureText(b.title).width;
    ctx.font = isNarrow ? '6px "Silkscreen", monospace' : '6.5px "Silkscreen", monospace';
    const subLines = this.wrapCanvasLines(ctx, b.subtitle, maxAllowedW - 16, 2);
    const maxSubW = subLines.reduce((acc, ln) => Math.max(acc, ctx.measureText(ln).width), 0);
    const bw = Math.round(Math.min(maxAllowedW, Math.max(Math.min(240, maxAllowedW), Math.max(titleW, maxSubW) + 20)));
    const subStep = 8.5;
    const bh = Math.round(24 + Math.max(1, subLines.length) * subStep + 3);
    const bx = Math.round((this.viewW - bw) / 2);

    ctx.fillStyle = 'rgba(8, 14, 24, 0.86)';
    ctx.fillRect(bx, yOff, bw, bh);
    ctx.fillStyle = b.accent;
    ctx.fillRect(bx, yOff, bw, 1);
    ctx.fillRect(bx, yOff + bh - 1, bw, 1);

    ctx.textAlign = 'center';
    ctx.fillStyle = b.accent;
    ctx.font = 'bold 8px "Silkscreen", monospace';
    ctx.fillText(b.title, Math.round(this.viewW / 2), yOff + 13, bw - 12);

    ctx.fillStyle = '#e0ecf7';
    ctx.font = isNarrow ? '6px "Silkscreen", monospace' : '6.5px "Silkscreen", monospace';
    subLines.forEach((ln, idx) => {
      ctx.fillText(ln, Math.round(this.viewW / 2), yOff + 25 + idx * subStep, bw - 12);
    });
    ctx.restore();
    ctx.textAlign = 'left';
  }

  private drawPauseOverlay(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(6, 12, 22, 0.72)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    const cx = Math.round(this.viewW / 2);
    const cy = Math.round(this.viewH / 2);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f7d265';
    ctx.font = 'bold 16px "Silkscreen", monospace';
    ctx.fillText(t('paused'), cx, cy - 22, this.viewW - 18);
    ctx.fillStyle = '#d4e2ef';
    ctx.font = '8px "Silkscreen", monospace';
    ctx.fillText(t('paused_hint'), cx, cy - 4, this.viewW - 18);

    const bw = Math.min(168, this.viewW - 28);
    ctx.fillStyle = '#182436';
    ctx.fillRect(cx - bw / 2, cy + 12, bw, 22);
    ctx.strokeStyle = 'rgba(239, 196, 98, 0.6)';
    ctx.strokeRect(cx - bw / 2 + 0.5, cy + 12.5, bw - 1, 21);
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 8px "Silkscreen", monospace';
    ctx.fillText(t('back_main_menu'), cx, cy + 26, bw - 10);
    this.addHit('pause_menu', cx - bw / 2, cy + 12, bw, 22);
    ctx.textAlign = 'left';
  }

  private drawSummaryStatIcon(
    ctx: CanvasRenderingContext2D,
    kind: 'island' | 'coin' | 'diamond' | 'day' | 'draugr' | 'villager',
    x: number,
    y: number,
    w: WorldState
  ): void {
    if (kind === 'coin') {
      this.drawMinimalCoinIcon(ctx, x + 1, y + 1);
      return;
    }
    if (kind === 'diamond') {
      this.drawMinimalDiamondIcon(ctx, x + 1, y + 1);
      return;
    }
    if (kind === 'island') {
      // Mini fjord island with Nordic pine & water wave (matching World Map)
      ctx.fillStyle = '#3c8dc4';
      ctx.fillRect(x, y + 6, 9, 2);
      ctx.fillStyle = '#73b8e8';
      ctx.fillRect(x + 1, y + 6, 3, 1);
      ctx.fillStyle = '#5c4632';
      ctx.fillRect(x + 1, y + 4, 7, 2);
      ctx.fillStyle = '#5da85c';
      ctx.fillRect(x + 2, y + 3, 5, 2);
      ctx.fillStyle = '#2d6a42';
      ctx.fillRect(x + 4, y, 2, 3);
      ctx.fillRect(x + 3, y + 1, 4, 2);
      return;
    }
    if (kind === 'day') {
      // Golden Nordic sun matching celestial sky
      ctx.fillStyle = '#ff9b3d';
      ctx.fillRect(x + 2, y + 1, 5, 5);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(x + 3, y + 2, 3, 3);
      ctx.fillRect(x + 4, y, 1, 1);
      ctx.fillRect(x + 4, y + 6, 1, 1);
      ctx.fillRect(x + 1, y + 3, 1, 1);
      ctx.fillRect(x + 7, y + 3, 1, 1);
      return;
    }
    if (kind === 'draugr') {
      // Helheim Draugr skull/helm with glowing cyan eyes (matching drawSingleEnemy)
      ctx.fillStyle = '#1b2633';
      ctx.fillRect(x + 2, y + 1, 5, 6);
      ctx.fillStyle = '#7a8e9e';
      ctx.fillRect(x + 1, y, 1, 3);
      ctx.fillRect(x + 7, y, 1, 3);
      ctx.fillRect(x + 2, y + 1, 5, 1);
      ctx.fillStyle = '#6bf3ff';
      ctx.fillRect(x + 3, y + 3, 1, 1);
      ctx.fillRect(x + 5, y + 3, 1, 1);
      ctx.fillStyle = '#a8c2d4';
      ctx.fillRect(x + 3, y + 5, 3, 1);
      return;
    }
    // Villager subject icon (matching drawSingleVillager with clan tunic)
    ctx.fillStyle = '#e5be9e';
    ctx.fillRect(x + 3, y, 3, 3);
    ctx.fillStyle = w.crest.primaryColor;
    ctx.fillRect(x + 2, y + 3, 5, 4);
    ctx.fillStyle = w.crest.secondaryColor;
    ctx.fillRect(x + 2, y + 5, 5, 1);
    ctx.fillStyle = '#2d2522';
    ctx.fillRect(x + 2, y + 7, 2, 1);
    ctx.fillRect(x + 5, y + 7, 2, 1);
  }

  private drawPowerPixelIcon(
    ctx: CanvasRenderingContext2D,
    kind: 'thor' | 'freya' | 'odin' | 'loki' | 'mount' | 'buff_construction' | 'buff_forge',
    x: number,
    y: number,
    accent: string
  ): void {
    if (kind === 'buff_construction') {
      this.drawPixelIcon(ctx, 'hammer', x, y);
      return;
    }
    if (kind === 'buff_forge') {
      // Pixel forge anvil + ember spark
      ctx.fillStyle = '#7e8fa3';
      ctx.fillRect(x + 1, y + 3, 6, 2);
      ctx.fillRect(x + 2, y + 5, 4, 2);
      ctx.fillStyle = '#c8d6e5';
      ctx.fillRect(x + 1, y + 3, 6, 1);
      ctx.fillStyle = '#ff9b42';
      ctx.fillRect(x + 3, y + 1, 2, 2);
      return;
    }
    if (kind === 'thor') {
      // Mjolnir hammer + lightning glow
      ctx.fillStyle = '#9aaec2';
      ctx.fillRect(x + 1, y + 1, 6, 3);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(x + 2, y + 2, 4, 1);
      ctx.fillStyle = '#8a5a32';
      ctx.fillRect(x + 3, y + 4, 2, 4);
      ctx.fillStyle = '#7ef5ff';
      ctx.fillRect(x + 7, y, 1, 2);
      return;
    }
    if (kind === 'freya') {
      // Golden harvest / nature blossom
      ctx.fillStyle = '#6fd977';
      ctx.fillRect(x + 3, y + 3, 2, 5);
      ctx.fillRect(x + 1, y + 4, 2, 2);
      ctx.fillRect(x + 5, y + 4, 2, 2);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(x + 2, y + 1, 4, 2);
      ctx.fillRect(x + 3, y, 2, 1);
      return;
    }
    if (kind === 'odin') {
      // Odin rune eye / Allfather spear
      ctx.fillStyle = '#7ec8ff';
      ctx.fillRect(x + 1, y + 2, 6, 4);
      ctx.fillStyle = '#e8f7ff';
      ctx.fillRect(x + 2, y + 3, 4, 2);
      ctx.fillStyle = '#1d3557';
      ctx.fillRect(x + 3, y + 3, 2, 2);
      return;
    }
    if (kind === 'loki') {
      // Loki emerald/violet flame
      ctx.fillStyle = '#c06bff';
      ctx.fillRect(x + 2, y + 2, 4, 5);
      ctx.fillStyle = '#6fe87b';
      ctx.fillRect(x + 3, y + 1, 2, 5);
      ctx.fillStyle = '#fff3a6';
      ctx.fillRect(x + 3, y + 4, 2, 2);
      return;
    }
    // Special Mount silhouette in mount accent color
    ctx.fillStyle = accent;
    ctx.fillRect(x + 1, y + 3, 5, 4);
    ctx.fillRect(x + 4, y + 1, 3, 3);
    ctx.fillRect(x + 5, y, 1, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 5, y + 2, 1, 1);
  }

  private drawGameOverOverlay(ctx: CanvasRenderingContext2D, w: WorldState): void {
    ctx.fillStyle = 'rgba(10, 6, 14, 0.86)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const cx = Math.round(this.viewW / 2);
    const cy = Math.round(this.viewH / 2);
    const lang = getLanguage();

    // Fallen golden crown pixel emblem above title
    const topBaseY = Math.max(24, cy - 88);
    ctx.fillStyle = '#f7c948';
    ctx.fillRect(cx - 8, topBaseY - 12, 16, 4);
    ctx.fillRect(cx - 8, topBaseY - 17, 3, 5);
    ctx.fillRect(cx - 1, topBaseY - 19, 2, 7);
    ctx.fillRect(cx + 5, topBaseY - 17, 3, 5);
    ctx.fillStyle = '#ff6b78';
    ctx.fillRect(cx - 1, topBaseY - 11, 2, 2);

    // Pixel-art beveled title "A COROA CAIU"
    const titleY = topBaseY + 12;
    const titleMaxW = this.viewW - 18;
    ctx.textAlign = 'center';
    ctx.font = 'bold 20px "Silkscreen", monospace';
    ctx.fillStyle = '#290a12';
    ctx.fillText(t('crown_fell'), cx + 1.5, titleY + 2, titleMaxW);
    ctx.fillStyle = '#ff6b78';
    ctx.fillText(t('crown_fell'), cx, titleY, titleMaxW);

    ctx.fillStyle = '#d4dde8';
    ctx.font = '7.5px "Silkscreen", monospace';
    ctx.fillText(t('crown_fell_sub'), cx, titleY + 13, titleMaxW);

    // Compute comprehensive campaign stats
    const monarch = w.monarchs[0];
    const islandsConquered = Math.max(
      1,
      w.islands.filter((isl) => isl.visited || isl.colonized).length
    );
    const totalCoins =
      (monarch ? monarch.coins : w.resources.gold) +
      (w.banker.balance || 0) +
      (w.hall.storedTaxCoins || 0);
    const totalDiamonds = Math.max(monarch ? monarch.diamonds : 0, w.resources.diamonds || 0);
    const daysSurvived = Math.max(w.day, w.stats.daysSurvived);
    const draugrSlain = w.stats.draugrSlain;
    const subjectsRecruited = w.stats.villagersRecruited;

    // Collect activated powers (Gods, Special Mounts, Island Buffs)
    type PowerBadge = {
      iconKind: 'thor' | 'freya' | 'odin' | 'loki' | 'mount' | 'buff_construction' | 'buff_forge';
      label: string;
      accent: string;
    };
    const activatedPowers: PowerBadge[] = [];
    const seenGods = new Set<string>();
    for (const gId of w.unlockedGods) {
      if (seenGods.has(gId)) continue;
      seenGods.add(gId);
      const def = GOD_DEFS[gId];
      if (def) {
        activatedPowers.push({
          iconKind: gId,
          label: def.name,
          accent: def.color,
        });
      }
    }
    if (w.activeGod && !seenGods.has(w.activeGod)) {
      const def = GOD_DEFS[w.activeGod];
      if (def) {
        activatedPowers.push({
          iconKind: w.activeGod,
          label: def.name,
          accent: def.color,
        });
      }
    }
    for (const mId of w.unlockedMounts) {
      if (mId === 'starter') continue;
      const def = MOUNT_DEFS[mId];
      if (def) {
        activatedPowers.push({
          iconKind: 'mount',
          label: def.name[lang],
          accent: def.accentColor,
        });
      }
    }
    const hasConBuff =
      w.islandBuffs.some((b) => b.kind === 'construction' && b.active) ||
      w.islands.some((isl) => isl.constructionBuff);
    const hasForgeBuff =
      w.islandBuffs.some((b) => b.kind === 'forge' && b.active) ||
      w.islands.some((isl) => isl.forgeBuff);
    if (hasConBuff) {
      activatedPowers.push({
        iconKind: 'buff_construction',
        label: 'Construção',
        accent: '#7ce88c',
      });
    }
    if (hasForgeBuff) {
      activatedPowers.push({
        iconKind: 'buff_forge',
        label: 'Forja',
        accent: '#ff9b52',
      });
    }

    // Main pixel-bordered campaign summary panel
    const sw = Math.min(286, this.viewW - 18);
    const sh = activatedPowers.length > 4 ? 124 : 110;
    const cardX = Math.round(cx - sw / 2);
    const cardY = titleY + 21;

    ctx.fillStyle = 'rgba(8, 14, 24, 0.9)';
    ctx.fillRect(cardX, cardY, sw, sh);
    ctx.strokeStyle = 'rgba(255, 107, 120, 0.52)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cardX + 0.5, cardY + 0.5, sw - 1, sh - 1);

    // 2-column × 3-row Grid of 6 core campaign metrics with authentic in-game pixel icons
    const statRows: Array<{
      icon: 'island' | 'coin' | 'diamond' | 'day' | 'draugr' | 'villager';
      label: string;
      value: string;
      color: string;
    }> = [
      { icon: 'island', label: 'Ilhas', value: `${islandsConquered}/${ISLAND_DEFINITIONS.length}`, color: '#8fd8ff' },
      { icon: 'day', label: 'Dias', value: `${daysSurvived}`, color: '#f7d265' },
      { icon: 'coin', label: 'Moedas', value: `${totalCoins}`, color: '#ffe58a' },
      { icon: 'diamond', label: 'Diamantes', value: `${totalDiamonds}`, color: '#7ef5ff' },
      { icon: 'draugr', label: 'Draugrs', value: `${draugrSlain}`, color: '#a8e6ff' },
      { icon: 'villager', label: 'Súditos', value: `${subjectsRecruited}`, color: '#d4e8d4' },
    ];

    const colW = Math.floor((sw - 20) / 2);
    ctx.textAlign = 'left';
    for (let i = 0; i < statRows.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ix = cardX + 12 + col * colW;
      const iy = cardY + 10 + row * 17;
      const item = statRows[i];

      this.drawSummaryStatIcon(ctx, item.icon, ix, iy, w);

      const maxLabelW = Math.max(36, colW - 36);
      ctx.font = '7px "Silkscreen", monospace';
      ctx.fillStyle = '#aebfd1';
      ctx.fillText(`${item.label}:`, ix + 13, iy + 7, maxLabelW);

      const labelW = Math.min(maxLabelW + 3, ctx.measureText(`${item.label}: `).width);
      ctx.font = 'bold 7.5px "Silkscreen", monospace';
      ctx.fillStyle = item.color;
      ctx.fillText(item.value, ix + 13 + labelW, iy + 7, Math.max(20, colW - 16 - labelW));
    }

    // Divider before Activated Powers
    const divY = cardY + 63;
    ctx.fillStyle = 'rgba(239, 196, 98, 0.28)';
    ctx.fillRect(cardX + 10, divY, sw - 20, 1);

    ctx.textAlign = 'center';
    ctx.font = 'bold 6.5px "Silkscreen", monospace';
    ctx.fillStyle = '#efc462';
    ctx.fillText('PODERES ATIVADOS', cx, divY + 11, sw - 16);

    if (activatedPowers.length === 0) {
      ctx.font = '7px "Silkscreen", monospace';
      ctx.fillStyle = '#7e93a8';
      ctx.fillText('Nenhum poder ativado nesta saga', cx, divY + 25, sw - 16);
    } else {
      ctx.font = 'bold 6.5px "Silkscreen", monospace';
      const maxRowW = sw - 18;
      const rows: PowerBadge[][] = [[]];
      let curW = 0;
      for (const p of activatedPowers) {
        const chipW = Math.ceil(ctx.measureText(p.label).width) + 18;
        if (rows[rows.length - 1].length > 0 && curW + chipW > maxRowW && rows.length < 2) {
          rows.push([]);
          curW = 0;
        }
        rows[rows.length - 1].push(p);
        curW += chipW + 4;
      }

      ctx.textAlign = 'left';
      for (let r = 0; r < rows.length; r++) {
        const rowItems = rows[r];
        const rowWidths = rowItems.map((p) => Math.ceil(ctx.measureText(p.label).width) + 16);
        const totalRowW = rowWidths.reduce((acc, val) => acc + val, 0) + (rowItems.length - 1) * 5;
        let rx = Math.max(cardX + 8, Math.round(cx - totalRowW / 2));
        const ry = divY + 17 + r * 14;
        for (let j = 0; j < rowItems.length; j++) {
          const p = rowItems[j];
          this.drawPowerPixelIcon(ctx, p.iconKind, rx, ry, p.accent);
          ctx.fillStyle = p.accent;
          ctx.fillText(p.label, rx + 11, ry + 7, Math.max(20, cardX + sw - 8 - (rx + 11)));
          rx += rowWidths[j] + 5;
        }
      }
    }

    // Back to Main Menu button (100% pixel font)
    const bw = Math.min(196, this.viewW - 28);
    const btnY = Math.min(this.viewH - 30, cardY + sh + 10);
    ctx.fillStyle = '#2b2412';
    ctx.fillRect(cx - bw / 2, btnY, bw, 22);
    ctx.strokeStyle = '#efc462';
    ctx.strokeRect(cx - bw / 2 + 0.5, btnY + 0.5, bw - 1, 21);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe58a';
    ctx.font = 'bold 8px "Silkscreen", monospace';
    ctx.fillText(t('back_main_menu'), cx, btnY + 14, bw - 10);
    this.addHit('gameover_menu', cx - bw / 2, btnY, bw, 22);
    ctx.textAlign = 'left';
  }
}
