import { sound } from './audio/sound';
import {
  CREST_BG_COLORS,
  CREST_FG_COLORS,
  CROWN_PRESETS,
  HAIR_PRESETS,
  HORSE_PRESETS,
  OUTFIT_PRESETS,
  SHIELD_PATTERNS,
  SHIELD_SHAPES,
  defaultAppearance,
  defaultCrest,
} from './customization/presets';
import { LANGUAGE_LABELS, cycleLanguage, getLanguage, t } from './i18n/translations';
import { PixelRenderer } from './render/renderer';
import { createWikiController } from './ui/wikiModal';
import {
  deleteCampaignSlot,
  exportAllSavesJson,
  findFirstEmptySlot,
  importAllSavesJson,
  loadCampaign,
  saveCampaign,
} from './storage/saveSystem';
import {
  canAutoGrantOnReturn,
  claimFeedbackReward,
  closeFeedbackPopup,
  deliverPendingFeedbackDiamonds,
  feedbackUi,
  isFeedbackAnswered,
  launchFeedbackForm,
  openFeedbackPopup,
  tickFeedbackTimer,
} from './storage/feedbackSystem';
import {
  authCloudState,
  enableLocalGuestFallback,
  fetchAllPlayersMetrics,
  flushCloudTelemetry,
  initGoogleAuthCloud,
  isPlayerAuthorizedToPlay,
  signInWithGoogleAccount,
  signOutGoogleAccount,
  subscribeAuthCloud,
  tickCloudTelemetry,
  type PlayerMetricRow,
} from './cloud/googleAuthCloud';
import {
  MAX_CLASH_PLAYERS,
  MAX_COOP_PLAYERS,
  MAX_CUSTOM_VOICE_CHANNELS,
  adminUnbanCommunityPlayer,
  arePlayersAllied,
  coopState,
  fetchCommunityBans,
  getMicInputVolume,
  getVoiceOutVolume,
  guestSyncCoopFrame,
  hostCloseCoopRoom,
  hostCreateVoiceChannel,
  hostDeleteVoiceChannel,
  hostKickCoopPlayer,
  hostOpenClashRoom,
  hostOpenCoopRoom,
  hostSyncCoopWorld,
  hostToggleVoiceChannelMember,
  isMicInputEnabled,
  isVoiceOutEnabled,
  joinCoopRoomAsGuest,
  leaveCoopAsGuest,
  reportAndBanCoopPlayer,
  resumeRemoteCoopAudio,
  seedClashGodAlliances,
  selectVoiceChannel,
  sendCoopChatMessage,
  setCoopChatOpen,
  setGuestForceExitHandler,
  setMicInputVolume,
  setVoiceOutVolume,
  subscribeCoop,
  toggleClashAllyInRoom,
  toggleCoopMicrophone,
  toggleMicInput,
  toggleVoiceOut,
  validateCoopJoinCode,
  type CommunityBanRecord,
  type CoopMember,
} from './cloud/coopSystem';
import {
  createValhallaLobbyWorld,
  launchClashFromValhalla,
} from './systems/kingdomClash';
import {
  callNextHordeWaveEarly,
  clickHordeCell,
  createHordeState,
  removeSelectedHordeUnit,
  selectHordeTool,
  stepHorde,
  upgradeSelectedHordeUnit,
} from './horde/hordeEngine';
import { hitTestHordeGridCell } from './horde/hordeRenderer';
import { HORDE_UNIT_ORDER, type HordeUnitType } from './horde/hordeTypes';
import {
  FRIENDS_PER_TIER,
  WHATSAPP_COMMUNITY_URL,
  buildInviteShareMessage,
  claimWhatsappCommunityReward,
  deliverPendingReferralDiamonds,
  getTierDiamondReward,
  getTotalEarnedReferralDiamonds,
  initPendingFriendCodeFromUrl,
  isWhatsappRewardClaimed,
  referralState,
  setPendingFriendCodeInput,
  subscribeReferrals,
  syncReferralProfileForUser,
} from './cloud/referralSystem';
import { type CommunityReportReason } from './config/reportForm';
import {
  canPlaceWarehouseAt,
  computeActivePrompt,
  confirmCharacterSelection,
  confirmCrestAndStartCampaign,
  dismissSpiritAdvisor,
  findNearestValidWarehouseX,
  getBuilderModeSpiritMessage,
  isIslandSelectableOnMap,
  issueUnitCommand,
  orderPortalAttack,
  orderSpecificVillager,
  placeWarehouseAt,
  prioritizeNearestTask,
  refreshRevealedIslands,
  sailToIsland,
  showBanner,
  stepWorld,
  summonOrDismissSpiritAdvisor,
  togglePriorityShop,
  togglePriorityTask,
  triggerCoinDrop,
  triggerElderPower,
  triggerMonarchWeapon,
  triggerMountPower,
  withdrawFromBanker,
} from './systems/simulation';
import {
  BUTTON_LEVEL_LABELS,
  getButtonScale,
  getButtonScaleLevel,
  getCustomGroundRatio,
  getGroundScreenY,
  getSeasonTransitionHudAlpha,
  getWorldWidth,
  MAX_BUTTON_LEVEL,
  MIN_BUTTON_LEVEL,
  setButtonScaleLevel,
  setCustomGroundRatio,
  type BuilderTaskKind,
  type CommandMode,
  type InputState,
  type StorageResourceKind,
  type ToolShopKind,
  type WorldState,
} from './types';
import { createInitialWorld, getSavedDifficulty, saveDayHalfMinutes, saveDifficulty } from './world/initWorld';
import { ISLAND_DEFINITIONS } from './world/islands';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Canvas 2D context unavailable');

const FONT_LEVEL_KEY = 'corona_font_level_v1';
const MIN_FONT_LEVEL = 1;
const MAX_FONT_LEVEL = 6;
const DEFAULT_FONT_LEVEL = 4;
// Level 2 = 1.00x (exact original size); Level 4 (Default) = 1.28x for crisp readability!
const CANVAS_FONT_SCALES = [0.88, 1.0, 1.14, 1.28, 1.42, 1.58] as const;
const UI_FONT_SCALES = [0.92, 1.0, 1.07, 1.14, 1.22, 1.3] as const;
const FONT_LEVEL_LABELS = ['Pequena', 'Original', 'Média', 'Padrão', 'Grande', 'Extra'] as const;

function loadSavedFontLevel(): number {
  try {
    const raw = window.localStorage.getItem(FONT_LEVEL_KEY);
    if (raw) {
      const parsed = Math.round(Number(raw));
      if (Number.isFinite(parsed) && parsed >= MIN_FONT_LEVEL && parsed <= MAX_FONT_LEVEL) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return DEFAULT_FONT_LEVEL;
}

let fontLevel = loadSavedFontLevel();

function applyUiFontScale(): void {
  const uiScale = UI_FONT_SCALES[fontLevel - 1] ?? UI_FONT_SCALES[DEFAULT_FONT_LEVEL - 1];
  document.documentElement.style.setProperty('--ui-font-scale', uiScale.toFixed(2));
}
applyUiFontScale();

function getCanvasFontScale(): number {
  return CANVAS_FONT_SCALES[fontLevel - 1] ?? CANVAS_FONT_SCALES[DEFAULT_FONT_LEVEL - 1];
}

function setFontLevel(nextLevel: number): void {
  const clamped = Math.max(MIN_FONT_LEVEL, Math.min(MAX_FONT_LEVEL, Math.round(nextLevel)));
  if (clamped === fontLevel) return;
  fontLevel = clamped;
  try {
    window.localStorage.setItem(FONT_LEVEL_KEY, String(fontLevel));
  } catch {
    // Ignore storage write error
  }
  applyUiFontScale();
  sound.playCoinDrop();
  updateMenuUI();
}

function applyUiButtonScale(): void {
  document.documentElement.style.setProperty('--ui-btn-scale', getButtonScale().toFixed(2));
}
applyUiButtonScale();

function changeButtonSizeLevel(nextLevel: number): void {
  const prev = getButtonScaleLevel();
  const next = setButtonScaleLevel(nextLevel);
  if (next === prev) return;
  applyUiButtonScale();
  sound.playCoinDrop();
  updateMenuUI();
}

/**
 * Enhances every canvas text draw with crisp straight-edged pixel-art typography (`Silkscreen`) & 6-level Font Scale:
 * - Maps all canvas fonts to Google Fonts `Silkscreen` (straight pixel geometry, zero awkward curves, full PT/ES accents)
 * - Scales all text cleanly according to the 6-level Font Scale (Level 2 = original 1.00x, Level 4 default = 1.28x)
 * - Adds a crisp 1-logical-pixel dark drop shadow behind light text so labels pop over snow, torches, sky, and water
 */
function installCrispPixelText(targetCtx: CanvasRenderingContext2D): void {
  const upgradeFontString = (raw: string): string => {
    const scale = getCanvasFontScale();
    return raw.replace(
      /(bold\s+|normal\s+|\d{3}\s+)?(\d+(?:\.\d+)?)px(\s+.*)$/i,
      (_match, weight = '', sizeStr: string, familyRest: string) => {
        const size = parseFloat(sizeStr);
        // Preserve gentle minimum boost for microscopic <=6px labels at Level 2+,
        // dampen giant splash titles (>16px), and optically normalize Silkscreen's tall square x-height (0.86x).
        const effectiveScale = (size > 16 ? 1 + (scale - 1) * 0.45 : scale) * 0.86;
        let baseSize = size;
        if (size <= 5.6) baseSize = 6.2;
        else if (size <= 6.1) baseSize = 6.6;
        else if (size <= 6.6) baseSize = 7.0;
        const scaledSize = Math.max(5.5, Math.round(baseSize * effectiveScale * 2) / 2);
        // Silkscreen's 400 weight is already crisp and bold-proportioned at tiny logical sizes; reserve 700 bold for larger headings
        const cleanWeight = scaledSize < 8.5 ? '' : weight;
        const family = familyRest.includes('Silkscreen')
          ? familyRest
          : ' "Silkscreen", "Chakra Petch", ui-monospace, monospace';
        return `${cleanWeight}${scaledSize}px${family}`;
      }
    );
  };

  try {
    const desc = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
    if (desc?.get && desc?.set) {
      Object.defineProperty(targetCtx, 'font', {
        configurable: true,
        get() {
          return desc.get!.call(this);
        },
        set(val: string) {
          desc.set!.call(this, upgradeFontString(val));
        },
      });
    }
  } catch {
    // Fallback gracefully if environment restricts prototype descriptors
  }

  const rawFillText = targetCtx.fillText.bind(targetCtx);
  const isLightFill = (fill: string | CanvasGradient | CanvasPattern): boolean => {
    if (typeof fill !== 'string') return true;
    const s = fill.trim().toLowerCase();
    if (s.startsWith('#') && (s.length === 7 || s.length === 4)) {
      const hex = s.length === 4 ? `${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : s.slice(1);
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return 0.299 * r + 0.587 * g + 0.114 * b > 85;
    }
    const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (rgbMatch) {
      const r = Number(rgbMatch[1]);
      const g = Number(rgbMatch[2]);
      const b = Number(rgbMatch[3]);
      return 0.299 * r + 0.587 * g + 0.114 * b > 85;
    }
    return true;
  };

  targetCtx.fillText = (text: string, x: number, y: number, maxWidth?: number): void => {
    const rx = Math.round(x * 2) / 2;
    const ry = Math.round(y * 2) / 2;

    // Global safety guarantee: NO on-screen canvas text can ever overflow left/right screen edges
    let effMaxWidth = maxWidth;
    const canvasW = targetCtx.canvas?.width ?? 0;
    if (canvasW > 0) {
      const mat = targetCtx.getTransform();
      const scaleX = Math.abs(mat.a);
      if (scaleX > 0.01 && Math.abs(mat.b) < 0.001) {
        const marginPx = 4 * scaleX;
        const screenPx = mat.a * rx + mat.e;
        if (screenPx >= marginPx && screenPx <= canvasW - marginPx) {
          const align = targetCtx.textAlign;
          let availPx: number;
          if (align === 'center') {
            availPx = Math.min(screenPx - marginPx, canvasW - marginPx - screenPx) * 2;
          } else if (align === 'right' || align === 'end') {
            availPx = screenPx - marginPx;
          } else {
            availPx = canvasW - marginPx - screenPx;
          }
          const availLogical = Math.max(4, Math.floor(availPx / scaleX));
          effMaxWidth = effMaxWidth !== undefined ? Math.min(effMaxWidth, availLogical) : availLogical;
        }
      }
    }

    const prevFill = targetCtx.fillStyle;
    if (isLightFill(prevFill)) {
      targetCtx.fillStyle = 'rgba(2, 6, 14, 0.84)';
      if (effMaxWidth !== undefined) {
        rawFillText(text, rx + 0.5, ry + 0.75, effMaxWidth);
      } else {
        rawFillText(text, rx + 0.5, ry + 0.75);
      }
      targetCtx.fillStyle = prevFill;
    }
    if (effMaxWidth !== undefined) {
      rawFillText(text, rx, ry, effMaxWidth);
    } else {
      rawFillText(text, rx, ry);
    }
  };
}

installCrispPixelText(ctx);

// Top-right Menu DOM elements
const btnMenu = document.getElementById('btn-menu') as HTMLButtonElement | null;
const btnFullscreenQuick = document.getElementById('btn-fullscreen-quick') as HTMLButtonElement | null;
const menuPanel = document.getElementById('menu-panel') as HTMLDivElement | null;
const menuBackdrop = document.getElementById('menu-backdrop') as HTMLDivElement | null;
const menuTitle = document.getElementById('menu-title') as HTMLDivElement | null;
const btnResume = document.getElementById('menu-resume') as HTMLButtonElement | null;
const btnSave = document.getElementById('menu-save') as HTMLButtonElement | null;
const btnHome = document.getElementById('menu-home') as HTMLButtonElement | null;
const btnMap = document.getElementById('menu-map') as HTMLButtonElement | null;
const btnDayLen = document.getElementById('menu-daylen') as HTMLButtonElement | null;
const btnLang = document.getElementById('menu-lang') as HTMLButtonElement | null;
const btnMusic = document.getElementById('menu-music') as HTMLButtonElement | null;
const btnSfx = document.getElementById('menu-sfx') as HTMLButtonElement | null;
const btnMusicVolDown = document.getElementById('btn-music-vol-down') as HTMLButtonElement | null;
const btnMusicVolUp = document.getElementById('btn-music-vol-up') as HTMLButtonElement | null;
const musicVolBars = document.getElementById('music-vol-bars') as HTMLDivElement | null;
const valMusicVol = document.getElementById('val-music-vol');
const btnJukebox = document.getElementById('menu-jukebox') as HTMLButtonElement | null;
const lblJukebox = document.getElementById('lbl-jukebox');
const valJukebox = document.getElementById('val-jukebox');
const jukeboxModal = document.getElementById('jukebox-modal') as HTMLDivElement | null;
const btnJukeboxClose = document.getElementById('btn-jukebox-close') as HTMLButtonElement | null;
const jbNowBar = document.getElementById('jb-now-bar') as HTMLDivElement | null;
const jbEq = document.getElementById('jb-eq') as HTMLDivElement | null;
const jbNowStatus = document.getElementById('jb-now-status');
const jbNowTitle = document.getElementById('jb-now-title');
const btnJbShuffle = document.getElementById('btn-jb-shuffle') as HTMLButtonElement | null;
const jukeboxList = document.getElementById('jukebox-list') as HTMLDivElement | null;
const btnSfxVolDown = document.getElementById('btn-sfx-vol-down') as HTMLButtonElement | null;
const btnSfxVolUp = document.getElementById('btn-sfx-vol-up') as HTMLButtonElement | null;
const sfxVolBars = document.getElementById('sfx-vol-bars') as HTMLDivElement | null;
const valSfxVol = document.getElementById('val-sfx-vol');
const btnVoiceOut = document.getElementById('menu-voice-out') as HTMLButtonElement | null;
const btnVoiceOutDown = document.getElementById('btn-voice-out-down') as HTMLButtonElement | null;
const btnVoiceOutUp = document.getElementById('btn-voice-out-up') as HTMLButtonElement | null;
const voiceOutBars = document.getElementById('voice-out-bars') as HTMLDivElement | null;
const valVoiceOut = document.getElementById('val-voice-out');
const lblVoiceOut = document.getElementById('lbl-voice-out');
const btnMicVol = document.getElementById('menu-mic-vol') as HTMLButtonElement | null;
const btnMicVolDown = document.getElementById('btn-mic-vol-down') as HTMLButtonElement | null;
const btnMicVolUp = document.getElementById('btn-mic-vol-up') as HTMLButtonElement | null;
const micVolBars = document.getElementById('mic-vol-bars') as HTMLDivElement | null;
const valMicVol = document.getElementById('val-mic-vol');
const lblMicVol = document.getElementById('lbl-mic-vol');
const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement | null;
const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement | null;
const valZoom = document.getElementById('val-zoom');
const btnHorizonAdjust = document.getElementById('btn-horizon-adjust') as HTMLButtonElement | null;
const btnHorizonReset = document.getElementById('btn-horizon-reset') as HTMLButtonElement | null;
const badgeHorizon = document.getElementById('badge-horizon');
const btnSizeDown = document.getElementById('btn-size-down') as HTMLButtonElement | null;
const btnSizeUp = document.getElementById('btn-size-up') as HTMLButtonElement | null;
const btnSizeBars = document.getElementById('btn-size-bars') as HTMLDivElement | null;
const valBtnSize = document.getElementById('val-btn-size');
const badgeBtnSize = document.getElementById('badge-btn-size');
const btnFontDown = document.getElementById('btn-font-down') as HTMLButtonElement | null;
const btnFontUp = document.getElementById('btn-font-up') as HTMLButtonElement | null;
const fontSizeBars = document.getElementById('font-size-bars') as HTMLDivElement | null;
const valFontSize = document.getElementById('val-font-size');
const badgeFontSize = document.getElementById('badge-font-size');
const btnFullscreen = document.getElementById('menu-fullscreen') as HTMLButtonElement | null;
const btnAdmin = document.getElementById('menu-admin') as HTMLButtonElement | null;
const btnExport = document.getElementById('menu-export') as HTMLButtonElement | null;
const btnImport = document.getElementById('menu-import') as HTMLButtonElement | null;
const btnSignout = document.getElementById('menu-signout') as HTMLButtonElement | null;
const importFileInput = document.getElementById('import-file-input') as HTMLInputElement | null;
const focusInputOverlay = document.getElementById('focus-input-overlay') as HTMLDivElement | null;
const focusColorSwatch = document.getElementById('focus-color-swatch') as HTMLDivElement | null;
const focusTextInput = document.getElementById('focus-text-input') as HTMLInputElement | null;
const focusConfirmBtn = document.getElementById('focus-confirm-btn') as HTMLButtonElement | null;
const coopVoiceChannelsBox = document.getElementById('coop-voice-channels-box') as HTMLDivElement | null;
const clashDiplomacyBox = document.getElementById('clash-diplomacy-box') as HTMLDivElement | null;
const clashModeModal = document.getElementById('clash-mode-modal') as HTMLDivElement | null;
const clashModeStatus = document.getElementById('clash-mode-status') as HTMLDivElement | null;
const btnClashHost = document.getElementById('btn-clash-host') as HTMLButtonElement | null;
const btnClashJoin = document.getElementById('btn-clash-join') as HTMLButtonElement | null;
const btnClashCancel = document.getElementById('btn-clash-cancel') as HTMLButtonElement | null;
type FocusInputMode = 'name' | 'hex_bg' | 'hex_fg' | 'coop_code' | 'clash_code' | 'voice_channel_name' | null;
let focusInputMode: FocusInputMode = null;
type PendingOnlineFlow = 'none' | 'coop_guest' | 'clash_host' | 'clash_guest';
let pendingOnlineFlow: PendingOnlineFlow = 'none';
let clashModalOpen = false;

// WhatsApp Community (+3 Diamonds) + Invite Friends (+3/+5 Diamonds) + Co-op Menu DOM elements
function openWhatsappCommunity(): void {
  sound.unlock();
  const reward = claimWhatsappCommunityReward(world);
  if (reward.newlyClaimed) {
    sound.playBuildComplete();
    sound.playCoinPickup();
    if (reward.grantedNow) {
      saveCampaign(world);
      showBanner(world, t('wa_reward_title'), t('wa_reward_sub_now'), '#5ce1e6');
    } else {
      showBanner(world, t('wa_reward_title'), t('wa_reward_sub_queue'), '#5ce1e6');
    }
    updateMenuUI();
  } else {
    sound.playCoinPickup();
  }
  const opened = window.open(WHATSAPP_COMMUNITY_URL, '_blank', 'noopener,noreferrer');
  if (!opened) {
    window.location.href = WHATSAPP_COMMUNITY_URL;
  }
}
const loginReferralWrap = document.getElementById('login-referral-wrap') as HTMLDivElement | null;
const referralCodeInput = document.getElementById('referral-code-input') as HTMLInputElement | null;
const referralCodeHint = document.getElementById('referral-code-hint') as HTMLDivElement | null;

const btnWhatsapp = document.getElementById('menu-whatsapp') as HTMLButtonElement | null;
const lblWhatsapp = document.getElementById('lbl-whatsapp');
const valWhatsapp = document.getElementById('val-whatsapp');
const btnReferral = document.getElementById('menu-referral') as HTMLButtonElement | null;
const lblReferral = document.getElementById('lbl-referral');
const valReferral = document.getElementById('val-referral');

const referralModal = document.getElementById('referral-modal') as HTMLDivElement | null;
const btnRefClose = document.getElementById('btn-ref-close') as HTMLButtonElement | null;
const refMyCodeVal = document.getElementById('ref-my-code-val');
const btnRefCopyInvite = document.getElementById('btn-ref-copy-invite') as HTMLButtonElement | null;
const refCopyFeedback = document.getElementById('ref-copy-feedback');
const refTotalFriends = document.getElementById('ref-total-friends');
const refTotalDiamonds = document.getElementById('ref-total-diamonds');
const refTiersList = document.getElementById('ref-tiers-list') as HTMLDivElement | null;

const menuCoopSectionLbl = document.getElementById('menu-coop-section-lbl');
const btnCoopHostToggle = document.getElementById('menu-coop-host-toggle') as HTMLButtonElement | null;
const lblCoopHost = document.getElementById('lbl-coop-host');
const valCoopHost = document.getElementById('val-coop-host');
const btnCoopGuestLeave = document.getElementById('menu-coop-guest-leave') as HTMLButtonElement | null;
const coopMenuBox = document.getElementById('coop-menu-box') as HTMLDivElement | null;
const coopRoomCodeVal = document.getElementById('coop-room-code-val');
const btnCoopCopyCode = document.getElementById('btn-coop-copy-code') as HTMLButtonElement | null;
const coopMembersList = document.getElementById('coop-members-list') as HTMLDivElement | null;

const coopQuickRail = document.getElementById('coop-quick-rail') as HTMLDivElement | null;
const btnCoopChat = document.getElementById('btn-coop-chat') as HTMLButtonElement | null;
const btnCoopMic = document.getElementById('btn-coop-mic') as HTMLButtonElement | null;
const chatUnreadDot = document.getElementById('chat-unread-dot');
const coopChatPanel = document.getElementById('coop-chat-panel') as HTMLDivElement | null;
const coopChatTitle = document.getElementById('coop-chat-title');
const coopChatOpenRoom = document.getElementById('coop-chat-open-room') as HTMLButtonElement | null;
const coopChatClose = document.getElementById('coop-chat-close') as HTMLButtonElement | null;
const coopChatMessages = document.getElementById('coop-chat-messages') as HTMLDivElement | null;
const coopChatForm = document.getElementById('coop-chat-form') as HTMLFormElement | null;
const coopChatInput = document.getElementById('coop-chat-input') as HTMLInputElement | null;

const coopJoinModal = document.getElementById('coop-join-modal') as HTMLDivElement | null;
const coopJoinCodeInput = document.getElementById('coop-join-code-input') as HTMLInputElement | null;
const coopJoinStatus = document.getElementById('coop-join-status');
const btnCoopJoinCancel = document.getElementById('btn-coop-join-cancel') as HTMLButtonElement | null;
const btnCoopJoinGo = document.getElementById('btn-coop-join-go') as HTMLButtonElement | null;

const coopReportModal = document.getElementById('coop-report-modal') as HTMLDivElement | null;
const coopReportTargetInfo = document.getElementById('coop-report-target-info');
const coopReportReasons = document.getElementById('coop-report-reasons');
const coopReportDetails = document.getElementById('coop-report-details') as HTMLTextAreaElement | null;
const coopReportStatus = document.getElementById('coop-report-status');
const btnCoopReportCancel = document.getElementById('btn-coop-report-cancel') as HTMLButtonElement | null;
const btnCoopReportConfirm = document.getElementById('btn-coop-report-confirm') as HTMLButtonElement | null;

// Google First-Login Gate & User Badge DOM elements
const googleLoginGate = document.getElementById('google-login-gate') as HTMLDivElement | null;
const btnGoogleSignin = document.getElementById('btn-google-signin') as HTMLButtonElement | null;
const lblGoogleCta = document.getElementById('lbl-google-cta');
const googleGateSub = document.getElementById('google-gate-sub');
const googleGateStatus = document.getElementById('google-gate-status');
const btnGuestFallback = document.getElementById('btn-guest-fallback') as HTMLButtonElement | null;
const googleUserBadge = document.getElementById('google-user-badge') as HTMLDivElement | null;
const googleUserAvatar = document.getElementById('google-user-avatar') as HTMLImageElement | null;
const googleUserName = document.getElementById('google-user-name');
const googleUserSync = document.getElementById('google-user-sync');

// Admin Players & Moderation Dashboard DOM elements
const adminModal = document.getElementById('admin-modal') as HTMLDivElement | null;
const adminTabPlayers = document.getElementById('admin-tab-players') as HTMLButtonElement | null;
const adminTabBans = document.getElementById('admin-tab-bans') as HTMLButtonElement | null;
const adminRefresh = document.getElementById('admin-refresh') as HTMLButtonElement | null;
const adminClose = document.getElementById('admin-close') as HTMLButtonElement | null;
const adminKpis = document.getElementById('admin-kpis');
const adminTableWrap = document.getElementById('admin-table-wrap') as HTMLDivElement | null;
const adminTbody = document.getElementById('admin-tbody');
const adminBansWrap = document.getElementById('admin-bans-wrap') as HTMLDivElement | null;
const adminBansTbody = document.getElementById('admin-bans-tbody');

const lblResume = document.getElementById('lbl-resume');
const lblSave = document.getElementById('lbl-save');
const valSave = document.getElementById('val-save');
const lblHome = document.getElementById('lbl-home');
const lblMap = document.getElementById('lbl-map');
const valMap = document.getElementById('val-map');
const lblDayLen = document.getElementById('lbl-daylen');
const valDayLen = document.getElementById('val-daylen');
const lblLang = document.getElementById('lbl-lang');
const valLang = document.getElementById('val-lang');
const lblMusic = document.getElementById('lbl-music');
const lblSfx = document.getElementById('lbl-sfx');
const lblFullscreen = document.getElementById('lbl-fullscreen');
const valFullscreen = document.getElementById('val-fullscreen');
const lblAdmin = document.getElementById('lbl-admin');
const lblExport = document.getElementById('lbl-export');
const lblImport = document.getElementById('lbl-import');
const lblSignout = document.getElementById('lbl-signout');
const valSignout = document.getElementById('val-signout');
const lblEscHint = document.getElementById('lbl-esc-hint');

const renderer = new PixelRenderer();
let world: WorldState = createInitialWorld('login');
let menuOpen = false;
let adminOpen = false;
let adminActiveTab: 'players' | 'bans' = 'players';
let pausedByMenu = false;

// Co-op modal & join flow state
let joinModalOpen = false;
let pendingCoopJoinCode: string | null = null;
let reportModalOpen = false;
let reportTargetMember: CoopMember | null = null;
let selectedReportReason: CommunityReportReason = 'Assédio sexual';

// Smooth Camera Zoom In / Zoom Out (persisted in localStorage)
const ZOOM_KEY = 'corona_zoom_v1';
const ZOOM_STEPS = [0.75, 0.85, 1.0, 1.15, 1.3, 1.45];
let targetZoom = 1.0;
try {
  const savedZ = Number(window.localStorage.getItem(ZOOM_KEY) ?? '1');
  if (Number.isFinite(savedZ) && savedZ >= 0.7 && savedZ <= 1.5) {
    targetZoom = savedZ;
  }
} catch {
  // Ignore storage errors
}
let currentZoom = targetZoom;

function adjustCameraZoom(deltaStep: -1 | 1): void {
  let closestIdx = 0;
  let bestDiff = 99;
  ZOOM_STEPS.forEach((z, idx) => {
    const diff = Math.abs(z - targetZoom);
    if (diff < bestDiff) {
      bestDiff = diff;
      closestIdx = idx;
    }
  });
  const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, closestIdx + deltaStep));
  targetZoom = ZOOM_STEPS[nextIdx];
  try {
    window.localStorage.setItem(ZOOM_KEY, String(targetZoom));
  } catch {
    // Ignore
  }
  sound.playCoinDrop();
  updateMenuUI();
}

const input: InputState = {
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

let kbLeft = false;
let kbRight = false;
let kbShift = false;
let kbDrop = false;
let kbDropTargetKey: string | null = null;
let kbDoubleSprintDir: -1 | 0 | 1 = 0;
let lastKbTapDir: -1 | 0 | 1 = 0;
let lastKbTapTime = 0;

let activePointerId: number | null = null;
let ptrMoveSide: -1 | 0 | 1 = 0;
let ptrSprint = false;
let lastPtrTapSide: -1 | 0 | 1 = 0;
let lastPtrTapTime = 0;

// Hold-to-pay continuous coin/diamond dropping on ANY placeholder slot (and continuous banker withdraw!)
let coinHoldPointerId: number | null = null;
let coinHoldMode: 'none' | 'deposit' | 'withdraw' = 'none';
let coinHoldTargetKey: string | null = null;
let bankWithdrawHoldTimer = 0;

function getPromptHoldKey(p: WorldState['activePrompt']): string | null {
  if (!p) return null;
  if (p.targetType === 'banker') return 'banker';
  return `${p.targetType}:${p.targetId}:${p.label}`;
}

const DOUBLE_TAP_MS = 340;

/**
 * Dynamically matches the internal pixel-art buffer to 100% of the device's usable width & height
 * and smoothly applies user Zoom In / Zoom Out while keeping pixels crisp and square.
 */
function fitCanvas(): void {
  const rect = canvas.getBoundingClientRect();
  const vw = Math.max(160, Math.round(rect.width || window.innerWidth));
  const vh = Math.max(160, Math.round(rect.height || window.innerHeight));
  const aspect = vw / vh;
  const zoom = world.mode === 'playing' || world.mode === 'paused' ? currentZoom : 1.0;

  let logicalW: number;
  let logicalH: number;

  if (aspect >= 1.15) {
    // Landscape (laptop, desktop, ultrawide, phone landscape, tablet landscape)
    logicalH = Math.max(180, Math.min(390, Math.round(270 / zoom)));
    logicalW = Math.max(240, Math.min(920, Math.round(logicalH * aspect)));
  } else {
    // Portrait or square (phone portrait, narrow window)
    const baseW = Math.max(252, Math.min(340, Math.round(vw / Math.max(1.25, vw / 270))));
    const baseH = Math.max(270, Math.min(540, Math.round(baseW / Math.max(0.42, aspect))));
    logicalH = Math.max(190, Math.min(640, Math.round(baseH / zoom)));
    logicalW = Math.max(190, Math.round(logicalH * aspect));
  }

  const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
  const renderScale = Math.max(2, Math.min(4, Math.ceil((vw * dpr) / logicalW)));
  const bufW = logicalW * renderScale;
  const bufH = logicalH * renderScale;

  if (canvas.width !== bufW || canvas.height !== bufH) {
    canvas.width = bufW;
    canvas.height = bufH;
  }
  renderer.setViewport(logicalW, logicalH, renderScale);
  world.viewWidth = logicalW;
  world.viewHeight = logicalH;
}

function isFullscreenActive(): boolean {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

async function toggleFullscreen(): Promise<void> {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  const root = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };

  try {
    if (isFullscreenActive()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
    } else {
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
    }
  } catch {
    // Some embedded iframes or iOS Safari restrict fullscreen; ignore gracefully
  }
  updateMenuUI();
  setTimeout(fitCanvas, 60);
}

function formatPlayDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderAdminTable(rows: PlayerMetricRow[]): void {
  if (!adminKpis || !adminTbody) return;
  const totalPlayers = rows.length;
  const totalLogins = rows.reduce((acc, r) => acc + r.loginCount, 0);
  const totalSeconds = rows.reduce((acc, r) => acc + r.totalPlaySeconds, 0);
  const activeNow = rows.filter(
    (r) => r.status === 'playing' && Date.now() - r.lastActiveMs < 3 * 60 * 1000
  ).length;

  adminKpis.innerHTML = `
    <div class="admin-kpi"><div class="admin-kpi-val">${totalPlayers}</div><div class="admin-kpi-lbl">Jogadores Google</div></div>
    <div class="admin-kpi"><div class="admin-kpi-val">${activeNow}</div><div class="admin-kpi-lbl">Jogando Agora</div></div>
    <div class="admin-kpi"><div class="admin-kpi-val">${totalLogins}</div><div class="admin-kpi-lbl">Total de Acessos</div></div>
    <div class="admin-kpi"><div class="admin-kpi-val">${formatPlayDuration(totalSeconds)}</div><div class="admin-kpi-lbl">Horas Totais</div></div>
  `;

  if (rows.length === 0) {
    adminTbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#8aa4bc;">Nenhum jogador registrado ainda.</td></tr>';
    return;
  }

  adminTbody.innerHTML = rows
    .map((r) => {
      const isRecent = Date.now() - r.lastActiveMs < 3 * 60 * 1000;
      const effectiveStatus = isRecent ? r.status : 'offline';
      const statusLabel =
        effectiveStatus === 'playing'
          ? 'Jogando'
          : effectiveStatus === 'menu'
            ? 'Menu'
            : effectiveStatus === 'paused'
              ? 'Pausado'
              : 'Offline';
      const lastStr = r.lastActiveMs ? new Date(r.lastActiveMs).toLocaleString('pt-BR') : '—';
      return `
        <tr>
          <td>
            <div style="font-weight:700;color:#fff4d1;">${escapeHtml(r.displayName)}</div>
            <div style="font-size:10px;color:#8aa4bc;">${escapeHtml(r.email)}</div>
          </td>
          <td><span class="status-pill status-${effectiveStatus}">${statusLabel}</span></td>
          <td>${r.loginCount}x</td>
          <td>${formatPlayDuration(r.totalPlaySeconds)}</td>
          <td>Ilha ${r.currentIsland} · Dia ${r.currentDay} · Nv.${r.kingdomLevel}</td>
          <td>${r.savedCampaignsCount}/8 ${r.feedbackAnswered ? '· ★' : ''}</td>
          <td>${escapeHtml(lastStr)}</td>
        </tr>
      `;
    })
    .join('');
}

function renderAdminBansTable(bans: CommunityBanRecord[]): void {
  if (!adminBansTbody) return;
  if (bans.length === 0) {
    adminBansTbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:#8aa4bc;">Nenhuma denúncia registrada na comunidade.</td></tr>';
    return;
  }
  adminBansTbody.innerHTML = bans
    .map((b) => {
      const dateStr = b.createdAtMs ? new Date(b.createdAtMs).toLocaleString('pt-BR') : '—';
      const mailtoHref = `mailto:${encodeURIComponent(b.email)},${encodeURIComponent(b.reporterEmail)}?subject=${encodeURIComponent(`Corona Sagas — Análise de Denúncia (${b.reason})`)}`;
      return `
        <tr>
          <td>
            <div style="font-weight:700;color:#fff4d1;">${escapeHtml(b.displayName)}</div>
            <div style="font-size:10px;color:#ffadb6;">${escapeHtml(b.email)}</div>
          </td>
          <td>
            <div style="font-weight:700;color:#cfe7fc;">${escapeHtml(b.reporterName)}</div>
            <div style="font-size:10px;color:#8aa4bc;">${escapeHtml(b.reporterEmail)}</div>
          </td>
          <td style="white-space:normal;min-width:160px;">
            <div style="font-weight:700;color:#ffe58a;">${escapeHtml(b.reason)}</div>
            ${b.details ? `<div style="font-size:10px;color:#c2d7eb;">${escapeHtml(b.details)}</div>` : ''}
            <div style="font-size:9px;color:#7e98b2;">${escapeHtml(dateStr)} · Sala ${escapeHtml(b.roomCode)}</div>
          </td>
          <td>
            <span class="status-pill ${b.banned ? 'status-banned' : 'status-playing'}">
              ${b.banned ? 'BANIDO' : 'AUTORIZADO'}
            </span>
          </td>
          <td>
            <div style="display:flex;gap:5px;align-items:center;">
              <a href="${mailtoHref}" class="admin-btn" style="text-decoration:none;">✉ E-mail</a>
              ${
                b.banned
                  ? `<button type="button" class="admin-btn" data-unban-uid="${escapeHtml(b.uid)}" style="border-color:#6fe87b;background:#153826;color:#a8ffb2;">✓ Autorizar</button>`
                  : ''
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  adminBansTbody.querySelectorAll<HTMLButtonElement>('[data-unban-uid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.unbanUid;
      if (!uid) return;
      btn.disabled = true;
      btn.textContent = '...';
      const ok = await adminUnbanCommunityPlayer(uid);
      if (ok) {
        sound.playBuildComplete();
        await openAdminDashboard();
      } else {
        btn.disabled = false;
        btn.textContent = 'Erro';
      }
    });
  });
}

function setAdminTab(tab: 'players' | 'bans'): void {
  adminActiveTab = tab;
  adminTabPlayers?.classList.toggle('active-tab', tab === 'players');
  adminTabBans?.classList.toggle('active-tab', tab === 'bans');
  if (adminTableWrap) adminTableWrap.style.display = tab === 'players' ? 'block' : 'none';
  if (adminBansWrap) adminBansWrap.style.display = tab === 'bans' ? 'block' : 'none';
}

async function openAdminDashboard(): Promise<void> {
  if (!authCloudState.user?.isAdmin) return;
  setMenuOpen(false);
  adminOpen = true;
  adminModal?.classList.add('open');
  setAdminTab(adminActiveTab);
  if (adminTbody) {
    adminTbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#ffe58a;">Carregando jogadores...</td></tr>';
  }
  if (adminBansTbody) {
    adminBansTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#ffe58a;">Carregando denúncias...</td></tr>';
  }
  try {
    const [rows, bans] = await Promise.all([fetchAllPlayersMetrics(), fetchCommunityBans()]);
    renderAdminTable(rows);
    renderAdminBansTable(bans);
    const activeBans = bans.filter((b) => b.banned).length;
    if (adminTabBans) {
      adminTabBans.textContent = activeBans > 0 ? `Denúncias & Banidos (${activeBans})` : 'Denúncias & Banidos';
    }
  } catch {
    if (adminTbody) {
      adminTbody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;color:#ff9e9e;">Sem permissão no Firestore. Confira as regras de segurança para seu e-mail admin.</td></tr>';
    }
  }
}

function closeAdminDashboard(): void {
  adminOpen = false;
  adminModal?.classList.remove('open');
}

function renderPixelVolumeBars(
  container: HTMLDivElement | null,
  currentVol: number,
  enabled: boolean,
  onSelect: (level: number) => void
): void {
  if (!container) return;
  container.innerHTML = '';
  const effectiveVol = enabled ? currentVol : 0;

  const zeroBtn = document.createElement('button');
  zeroBtn.type = 'button';
  zeroBtn.className = `pixel-vol-pip zero-pip${effectiveVol === 0 ? ' active' : ''}`;
  zeroBtn.textContent = '0';
  zeroBtn.title = 'Volume 0';
  zeroBtn.addEventListener('click', () => onSelect(0));
  container.appendChild(zeroBtn);

  for (let i = 1; i <= 5; i++) {
    const pip = document.createElement('button');
    pip.type = 'button';
    pip.className = `pixel-vol-pip${i <= effectiveVol ? ' filled' : ''}`;
    pip.title = `Volume ${i}/5`;
    pip.addEventListener('click', () => onSelect(i));
    container.appendChild(pip);
  }
}

function renderFontSizeBars(
  container: HTMLDivElement | null,
  currentLevel: number,
  onSelect: (level: number) => void
): void {
  if (!container) return;
  container.innerHTML = '';
  for (let i = MIN_FONT_LEVEL; i <= MAX_FONT_LEVEL; i++) {
    const pip = document.createElement('button');
    pip.type = 'button';
    pip.className = `pixel-vol-pip${i <= currentLevel ? ' filled' : ''}`;
    pip.title = `Fonte Nível ${i}/${MAX_FONT_LEVEL} (${FONT_LEVEL_LABELS[i - 1]})`;
    pip.addEventListener('click', () => onSelect(i));
    container.appendChild(pip);
  }
}

function renderButtonSizeBars(
  container: HTMLDivElement | null,
  currentLevel: number,
  onSelect: (level: number) => void
): void {
  if (!container) return;
  container.innerHTML = '';
  for (let i = MIN_BUTTON_LEVEL; i <= MAX_BUTTON_LEVEL; i++) {
    const pip = document.createElement('button');
    pip.type = 'button';
    pip.className = `pixel-vol-pip${i <= currentLevel ? ' filled' : ''}`;
    pip.title = `Botões Nível ${i}/${MAX_BUTTON_LEVEL} (${BUTTON_LEVEL_LABELS[i - 1]})`;
    pip.addEventListener('click', () => onSelect(i));
    container.appendChild(pip);
  }
}

function openReportModal(member: CoopMember): void {
  reportTargetMember = member;
  selectedReportReason = 'Assédio sexual';
  reportModalOpen = true;
  if (coopReportTargetInfo) {
    coopReportTargetInfo.innerHTML = `
      <div><strong>Denunciado:</strong> ${escapeHtml(member.displayName)} (${escapeHtml(member.email)})</div>
      <div><strong>Denunciante:</strong> ${escapeHtml(authCloudState.user?.email ?? '')}</div>
    `;
  }
  if (coopReportDetails) coopReportDetails.value = '';
  if (coopReportStatus) coopReportStatus.textContent = '';
  coopReportReasons?.querySelectorAll<HTMLButtonElement>('.pixel-reason-btn').forEach((b) => {
    b.classList.toggle('selected', b.dataset.reason === selectedReportReason);
  });
  coopReportModal?.classList.add('open');
}

function closeReportModal(): void {
  reportModalOpen = false;
  reportTargetMember = null;
  coopReportModal?.classList.remove('open');
}

function isMobileOrTabletDevice(): boolean {
  return (
    (typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 960)) ||
    navigator.maxTouchPoints > 0
  );
}

function openJoinCoopModal(): void {
  if (!authCloudState.user) {
    sound.playHit();
    return;
  }
  if (isMobileOrTabletDevice()) {
    // On mobile/tablet, use the exact same top-pinned fullscreen-masked code placeholder!
    openFocusInput('coop_code');
    return;
  }
  joinModalOpen = true;
  if (coopJoinCodeInput) coopJoinCodeInput.value = '';
  if (coopJoinStatus) coopJoinStatus.textContent = '';
  coopJoinModal?.classList.add('open');
  setTimeout(() => coopJoinCodeInput?.focus(), 40);
}

function closeJoinCoopModal(): void {
  joinModalOpen = false;
  coopJoinModal?.classList.remove('open');
}

function openClashModeModal(): void {
  if (!authCloudState.user) {
    sound.playHit();
    return;
  }
  clashModalOpen = true;
  if (clashModeStatus) clashModeStatus.textContent = '';
  clashModeModal?.classList.add('open');
}

function closeClashModeModal(): void {
  clashModalOpen = false;
  clashModeModal?.classList.remove('open');
}

btnClashCancel?.addEventListener('click', () => {
  closeClashModeModal();
});

btnClashHost?.addEventListener('click', () => {
  closeClashModeModal();
  startClashCustomization('clash_host', null);
});

btnClashJoin?.addEventListener('click', () => {
  closeClashModeModal();
  openFocusInput('clash_code');
});

let referralModalOpen = false;

const PIXEL_DIAMOND_SVG = `
  <svg width="14" height="14" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="4" y="1" width="4" height="1" fill="#c7fbff"/>
    <rect x="2" y="2" width="8" height="2" fill="#5ce1e6"/>
    <rect x="1" y="4" width="10" height="2" fill="#32b8d4"/>
    <rect x="2" y="6" width="8" height="2" fill="#1d8eb0"/>
    <rect x="4" y="8" width="4" height="2" fill="#146c8c"/>
    <rect x="5" y="10" width="2" height="1" fill="#0d4e69"/>
    <rect x="4" y="2" width="2" height="2" fill="#ffffff"/>
  </svg>
`;

function renderReferralModal(): void {
  if (refMyCodeVal) {
    refMyCodeVal.textContent = referralState.inviteCode || '------';
  }
  const refs = referralState.referrals;
  if (refTotalFriends) {
    refTotalFriends.textContent = String(refs.length);
  }
  if (refTotalDiamonds) {
    refTotalDiamonds.textContent = `${getTotalEarnedReferralDiamonds()} 💎`;
  }
  if (!refTiersList) return;

  // Always show all completed 3-friend rows PLUS the current active row (with empty slots ready to fill!)
  const totalRows = Math.floor(refs.length / FRIENDS_PER_TIER) + 1;
  refTiersList.innerHTML = '';

  for (let rowIdx = 0; rowIdx < totalRows; rowIdx++) {
    const start = rowIdx * FRIENDS_PER_TIER;
    const rowFriends = refs.slice(start, start + FRIENDS_PER_TIER);
    const isCompleted = rowFriends.length >= FRIENDS_PER_TIER;
    const rewardAmount = getTierDiamondReward(rowIdx);

    const rowEl = document.createElement('div');
    rowEl.className = `ref-tier-row${isCompleted ? ' completed' : ''}`;

    const slotsGrid = document.createElement('div');
    slotsGrid.className = 'ref-slots-grid';

    for (let slotIdx = 0; slotIdx < FRIENDS_PER_TIER; slotIdx++) {
      const friend = rowFriends[slotIdx];
      const slotEl = document.createElement('div');
      slotEl.className = `ref-friend-slot ${friend ? 'filled' : 'empty'}`;

      if (friend) {
        if (friend.photoURL) {
          const img = document.createElement('img');
          img.className = 'ref-friend-avatar';
          img.referrerPolicy = 'no-referrer';
          img.alt = friend.displayName;
          img.src = friend.photoURL;
          img.onerror = () => {
            const fb = document.createElement('div');
            fb.className = 'ref-friend-fallback';
            fb.textContent = (friend.displayName || 'M').trim().charAt(0).toUpperCase() || 'M';
            img.replaceWith(fb);
          };
          slotEl.appendChild(img);
        } else {
          const fb = document.createElement('div');
          fb.className = 'ref-friend-fallback';
          fb.textContent = (friend.displayName || 'M').trim().charAt(0).toUpperCase() || 'M';
          slotEl.appendChild(fb);
        }
        const nameEl = document.createElement('div');
        nameEl.className = 'ref-friend-name';
        nameEl.title = friend.displayName;
        nameEl.textContent = friend.displayName;
        slotEl.appendChild(nameEl);
      } else {
        const plusEl = document.createElement('div');
        plusEl.className = 'ref-empty-plus';
        plusEl.textContent = '+';
        slotEl.appendChild(plusEl);
        const nameEl = document.createElement('div');
        nameEl.className = 'ref-friend-name';
        nameEl.textContent = 'Vazio';
        slotEl.appendChild(nameEl);
      }
      slotsGrid.appendChild(slotEl);
    }

    const rewardBox = document.createElement('div');
    rewardBox.className = 'ref-tier-reward';
    rewardBox.innerHTML = `
      <div class="ref-diamond-pill">${PIXEL_DIAMOND_SVG}<span>${rewardAmount}</span></div>
      <div class="ref-check-badge${isCompleted ? ' done' : ''}" title="${isCompleted ? 'Recompensa conquistada!' : 'Convide amigos para completar'}">${
        isCompleted ? '✓' : `${rowFriends.length}/${FRIENDS_PER_TIER}`
      }</div>
    `;

    rowEl.appendChild(slotsGrid);
    rowEl.appendChild(rewardBox);
    refTiersList.appendChild(rowEl);
  }
}

function updatePreLoginReferralUI(): void {
  const code = referralState.pendingFriendCode;
  if (referralCodeInput && document.activeElement !== referralCodeInput) {
    referralCodeInput.value = code;
  }
  loginReferralWrap?.classList.toggle('has-code', code.length >= 4);
  referralCodeHint?.classList.toggle('visible', code.length >= 4);
}

function openReferralModal(): void {
  sound.unlock();
  if (!authCloudState.user) {
    sound.playHit();
    return;
  }
  if (menuOpen) setMenuOpen(false);
  referralModalOpen = true;
  if (refCopyFeedback) refCopyFeedback.textContent = '';
  renderReferralModal();
  referralModal?.classList.add('open');
  sound.playCoinPickup();
}

function closeReferralModal(): void {
  referralModalOpen = false;
  referralModal?.classList.remove('open');
  sound.playCoinDrop();
}

let jukeboxModalOpen = false;
let pausedByJukebox = false;

function renderJukeboxModal(): void {
  const tracks = sound.getTracks();
  const selectedId = sound.getSelectedTrackId();
  const previewId = sound.getPreviewTrackId();
  const shuffleOn = sound.isShuffleEnabled();
  const musicOn = sound.isMusicEnabled() && sound.getMusicVolume() > 0;
  const activeTrack = sound.getActivePlayingTrack();
  const isPlayingNow = previewId !== null || musicOn;

  if (jbNowBar) {
    jbNowBar.classList.toggle('previewing', previewId !== null);
  }
  if (jbEq) {
    jbEq.classList.toggle('playing', isPlayingNow);
  }
  if (jbNowStatus) {
    if (previewId !== null) {
      jbNowStatus.textContent = 'PRÉVIA ATIVA — CLIQUE "ESCOLHER" PARA DEFINIR';
    } else if (!musicOn) {
      jbNowStatus.textContent = 'MÚSICA PAUSADA (OFF)';
    } else if (shuffleOn) {
      jbNowStatus.textContent = `MODO AUTO (ALTERNANDO AS ${tracks.length} MÚSICAS)`;
    } else {
      jbNowStatus.textContent = 'TOCANDO NO REINO';
    }
  }
  if (jbNowTitle) {
    const numStr = String(activeTrack.number).padStart(2, '0');
    jbNowTitle.textContent = `${numStr} · ${activeTrack.title}`;
  }
  if (btnJbShuffle) {
    btnJbShuffle.classList.toggle('on', shuffleOn);
    btnJbShuffle.textContent = shuffleOn ? '🔀 Auto: ON' : '🔀 Auto: OFF';
  }

  if (!jukeboxList) return;
  jukeboxList.innerHTML = '';

  for (const track of tracks) {
    const isPreview = previewId === track.id;
    const isSelected = !shuffleOn && selectedId === track.id;
    const isPlayingRow = isPreview || (previewId === null && musicOn && activeTrack.id === track.id);
    const numStr = String(track.number).padStart(2, '0');

    const row = document.createElement('div');
    row.className = `jb-track-row${isSelected ? ' selected' : ''}${isPreview ? ' previewing' : ''}${isPlayingRow ? ' is-playing' : ''}`;

    const disc = document.createElement('div');
    disc.className = 'jb-disc';
    const core = document.createElement('div');
    core.className = 'jb-disc-core';
    core.style.background = track.accentColor;
    core.textContent = numStr;
    disc.appendChild(core);
    row.appendChild(disc);

    const info = document.createElement('div');
    info.className = 'jb-track-info';
    const top = document.createElement('div');
    top.className = 'jb-track-top';
    const titleEl = document.createElement('span');
    titleEl.className = 'jb-track-title';
    titleEl.textContent = `${numStr} · ${track.title}`;
    const moodEl = document.createElement('span');
    moodEl.className = 'jb-track-mood';
    moodEl.style.borderColor = track.accentColor;
    moodEl.style.color = track.accentColor;
    moodEl.textContent = track.mood;
    top.appendChild(titleEl);
    top.appendChild(moodEl);

    const subEl = document.createElement('div');
    subEl.className = 'jb-track-sub';
    subEl.textContent = track.subtitle;

    info.appendChild(top);
    info.appendChild(subEl);
    row.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'jb-track-actions';

    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = `jb-btn${isPreview ? ' preview-on' : ''}`;
    previewBtn.textContent = isPreview ? '■ Parar' : '▶ Ouvir';
    previewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (sound.getPreviewTrackId() === track.id) {
        sound.stopPreview();
      } else {
        sound.startPreview(track.id);
      }
      renderJukeboxModal();
    });

    const chooseBtn = document.createElement('button');
    chooseBtn.type = 'button';
    chooseBtn.className = `jb-btn ${isSelected ? 'chosen' : 'choose'}`;
    chooseBtn.textContent = isSelected ? '✓ Ativa' : 'Escolher';
    chooseBtn.disabled = isSelected;
    chooseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.selectTrack(track.id);
      sound.playCoinPickup();
      updateMenuUI();
      renderJukeboxModal();
    });

    actions.appendChild(previewBtn);
    actions.appendChild(chooseBtn);
    row.appendChild(actions);
    jukeboxList.appendChild(row);
  }
}

function openJukeboxModal(): void {
  sound.unlock();
  const wasPaused = pausedByMenu || world.mode === 'paused';
  if (menuOpen) setMenuOpen(false);
  if ((wasPaused || world.mode === 'playing') && !coopState.active) {
    world.mode = 'paused';
    pausedByJukebox = true;
  }
  jukeboxModalOpen = true;
  renderJukeboxModal();
  jukeboxModal?.classList.add('open');
  sound.playCoinPickup();
}

function closeJukeboxModal(): void {
  sound.stopPreview();
  jukeboxModalOpen = false;
  jukeboxModal?.classList.remove('open');
  if (pausedByJukebox && world.mode === 'paused') {
    world.mode = 'playing';
  }
  pausedByJukebox = false;
  sound.playCoinDrop();
  updateMenuUI();
  canvas.focus();
}

const btnWiki = document.getElementById('menu-wiki') as HTMLButtonElement | null;
let pausedByWiki = false;
const wikiController = createWikiController((open) => {
  if (!open) {
    if (pausedByWiki && world.mode === 'paused') {
      world.mode = 'playing';
    }
    pausedByWiki = false;
    sound.playCoinDrop();
    updateMenuUI();
    canvas.focus();
  }
});

function openWikiModal(): void {
  sound.unlock();
  const wasPaused = pausedByMenu || world.mode === 'paused';
  if (menuOpen) setMenuOpen(false);
  if ((wasPaused || world.mode === 'playing') && !coopState.active) {
    world.mode = 'paused';
    pausedByWiki = true;
  }
  wikiController.open();
  sound.playCoinPickup();
}

btnWiki?.addEventListener('click', () => {
  openWikiModal();
});

sound.setOnMusicStateChange(() => {
  updateMenuUI();
  if (jukeboxModalOpen) renderJukeboxModal();
});

function updateCoopUI(): void {
  const inCampaign =
    world.mode === 'playing' ||
    world.mode === 'paused' ||
    world.mode === 'world_map' ||
    world.mode === 'valhalla_lobby';
  const isPlayingOrLobby = world.mode === 'playing' || world.mode === 'valhalla_lobby';
  const isHost = coopState.active && coopState.role === 'host';
  const isGuest = coopState.active && coopState.role === 'guest';
  const isClash = coopState.roomType === 'clash' || Boolean(world.kingdomClash?.active);
  const maxP = coopState.maxPlayers || (isClash ? MAX_CLASH_PLAYERS : MAX_COOP_PLAYERS);
  const myUid = authCloudState.user?.uid ?? '';

  // Gameplay & Valhalla Quick Rail (Chat bubble + Microphone — visible while online room is active)
  coopQuickRail?.classList.toggle('visible', isPlayingOrLobby && coopState.active);
  if (btnCoopChat) {
    btnCoopChat.classList.toggle('active', coopState.chatOpen);
  }
  if (chatUnreadDot) {
    chatUnreadDot.textContent = String(Math.min(99, coopState.unreadMessages));
    chatUnreadDot.classList.toggle('visible', coopState.active && coopState.unreadMessages > 0 && !coopState.chatOpen);
  }
  if (btnCoopMic) {
    btnCoopMic.classList.toggle('active', coopState.micOn);
    btnCoopMic.classList.toggle('speaking', coopState.micOn && coopState.speaking);
    btnCoopMic.classList.toggle('muted', !coopState.micOn);
    btnCoopMic.title = coopState.micOn
      ? 'Microfone Ligado (clique para mutar)'
      : 'Abrir Microfone';
  }

  // In-Game & Valhalla Text Chat + Voice Channels Drawer
  coopChatPanel?.classList.toggle('open', isPlayingOrLobby && coopState.active && coopState.chatOpen);
  if (coopChatOpenRoom) {
    coopChatOpenRoom.style.display = 'none';
  }
  if (coopChatTitle) {
    const modeLabel = isClash ? 'DISPUTA' : 'CO-OP';
    coopChatTitle.textContent = coopState.roomCode
      ? `${modeLabel} · ${coopState.roomCode} (${coopState.members.length}/${maxP})`
      : 'CHAT DA CAMPANHA';
  }

  // 1. Voice Channels Section (1 Fixed General + up to 4 Host-Authorized Custom Channels)
  if (coopVoiceChannelsBox) {
    const showVc = isPlayingOrLobby && coopState.active;
    coopVoiceChannelsBox.classList.toggle('visible', showVc);
    if (showVc) {
      coopVoiceChannelsBox.innerHTML = '';
      const customChannels = coopState.voiceChannels.filter((c) => !c.isGeneral);
      const hdr = document.createElement('div');
      hdr.className = 'vc-header-row';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = `🎤 CANAIS DE VOZ (${customChannels.length}/${MAX_CUSTOM_VOICE_CHANNELS} + GERAL)`;
      hdr.appendChild(titleSpan);
      if (isHost && customChannels.length < MAX_CUSTOM_VOICE_CHANNELS) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'vc-add-btn';
        addBtn.textContent = '+ CANAL';
        addBtn.addEventListener('click', () => {
          openFocusInput('voice_channel_name');
        });
        hdr.appendChild(addBtn);
      }
      coopVoiceChannelsBox.appendChild(hdr);

      for (const ch of coopState.voiceChannels) {
        const isCurrent = coopState.myVoiceChannelId === ch.id;
        const canEnter = ch.isGeneral || isHost || ch.allowedUids[myUid] === true;
        const inChannelCount = coopState.members.filter((m) => (m.voiceChannelId || 'general') === ch.id).length;

        const row = document.createElement('div');
        row.className = `vc-row${isCurrent ? ' active' : ''}`;

        const top = document.createElement('div');
        top.className = 'vc-row-top';

        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = `vc-join-btn${canEnter ? '' : ' locked'}`;
        const icon = ch.isGeneral ? '🌐' : canEnter ? '🔊' : '🔒';
        joinBtn.textContent = `${icon} ${ch.name} (${inChannelCount})${isCurrent ? ' · ATIVO' : ''}`;
        joinBtn.addEventListener('click', async () => {
          const res = await selectVoiceChannel(ch.id);
          if (!res.ok) {
            sound.playHit();
            showBanner(world, 'CANAL RESTRITO', res.error ?? 'Apenas autorizados pelo Host.', '#ff6b78');
          } else {
            sound.playCoinDrop();
          }
        });
        top.appendChild(joinBtn);

        if (isHost && !ch.isGeneral) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'vc-del-btn';
          delBtn.textContent = '✕';
          delBtn.title = 'Excluir canal';
          delBtn.addEventListener('click', () => {
            void hostDeleteVoiceChannel(ch.id);
          });
          top.appendChild(delBtn);
        }
        row.appendChild(top);

        // Host authorization pills for custom channels (strictly controls who may enter!)
        if (isHost && !ch.isGeneral) {
          const otherMembers = coopState.members.filter((m) => m.uid !== myUid);
          if (otherMembers.length > 0) {
            const authWrap = document.createElement('div');
            authWrap.className = 'vc-auth-wrap';
            for (const mem of otherMembers) {
              const allowed = ch.allowedUids[mem.uid] === true;
              const pill = document.createElement('button');
              pill.type = 'button';
              pill.className = `vc-auth-pill${allowed ? ' allowed' : ''}`;
              const shortName = (mem.appearance?.name?.trim() || mem.displayName).slice(0, 10);
              pill.textContent = allowed ? `✓ ${shortName}` : `+ ${shortName}`;
              pill.title = allowed ? 'Remover autorização' : 'Autorizar jogador neste canal';
              pill.addEventListener('click', () => {
                void hostToggleVoiceChannelMember(ch.id, mem.uid);
              });
              authWrap.appendChild(pill);
            }
            row.appendChild(authWrap);
          }
        }
        coopVoiceChannelsBox.appendChild(row);
      }
    }
  }

  // 2. Clash Faction Diplomacy (Alliances vs Mata-Mata)
  if (clashDiplomacyBox) {
    const others = coopState.members.filter((m) => m.uid !== myUid);
    const showDip = isPlayingOrLobby && coopState.active && isClash && others.length > 0;
    clashDiplomacyBox.classList.toggle('visible', showDip);
    if (showDip) {
      clashDiplomacyBox.innerHTML = '';
      const hdr = document.createElement('div');
      hdr.className = 'vc-header-row';
      hdr.textContent = '⚔ DIPLOMACIA (FACÇÃO OU MATA-MATA)';
      clashDiplomacyBox.appendChild(hdr);

      const wrap = document.createElement('div');
      wrap.className = 'vc-auth-wrap';
      for (const mem of others) {
        const allied = arePlayersAllied(coopState.allies, myUid, mem.uid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vc-auth-pill ${allied ? 'ally' : 'war'}`;
        const shortName = (mem.appearance?.name?.trim() || mem.displayName).slice(0, 10);
        btn.textContent = allied ? `🤝 ${shortName}` : `⚔ ${shortName}`;
        btn.title = allied ? 'Aliado (não atacam) — clique para declarar guerra' : 'Inimigo (Mata-Mata) — clique para aliar';
        btn.addEventListener('click', () => {
          void toggleClashAllyInRoom(mem.uid);
          sound.playCoinDrop();
        });
        wrap.appendChild(btn);
      }
      clashDiplomacyBox.appendChild(wrap);
    }
  }

  if (coopChatMessages) {
    const atBottom =
      coopChatMessages.scrollHeight - coopChatMessages.scrollTop - coopChatMessages.clientHeight < 28;
    if (coopState.messages.length === 0) {
      coopChatMessages.innerHTML = coopState.active
        ? '<div class="chat-msg-sys">Sala conectada! Use o chat ou os canais de voz acima para formar facções ou combinar batalhas.</div>'
        : '<div class="chat-msg-sys">Chat pronto!</div>';
    } else {
      coopChatMessages.innerHTML = coopState.messages
        .map(
          (m) =>
            `<div class="chat-msg-line"><span class="chat-msg-author">${escapeHtml(m.displayName)}:</span>${escapeHtml(m.text)}</div>`
        )
        .join('');
    }
    if (atBottom) coopChatMessages.scrollTop = coopChatMessages.scrollHeight;
  }

  // Co-op Section inside Top-Right Menu
  if (menuCoopSectionLbl) {
    menuCoopSectionLbl.style.display = inCampaign ? 'block' : 'none';
    menuCoopSectionLbl.textContent = coopState.active
      ? `${isClash ? 'DISPUTA DE REINOS' : 'CO-OP ONLINE'} (${coopState.members.length}/${maxP})`
      : `CO-OP ONLINE (MÁX ${MAX_COOP_PLAYERS})`;
  }
  if (btnCoopHostToggle) {
    btnCoopHostToggle.style.display = inCampaign && !isGuest ? 'flex' : 'none';
    btnCoopHostToggle.classList.toggle('danger', isHost);
    btnCoopHostToggle.classList.toggle('coop-open', !isHost);
    if (lblCoopHost) lblCoopHost.textContent = isHost ? 'Encerrar Sala Online' : 'Abrir Co-op (Gerar Código)';
    if (valCoopHost) valCoopHost.textContent = isHost ? 'FECHAR' : 'HOST';
  }
  if (btnCoopGuestLeave) {
    btnCoopGuestLeave.style.display = inCampaign && isGuest ? 'flex' : 'none';
  }
  coopMenuBox?.classList.toggle('visible', inCampaign && coopState.active);
  if (coopRoomCodeVal) {
    coopRoomCodeVal.textContent = coopState.roomCode ?? '------';
  }
  if (coopMembersList && coopState.active) {
    coopMembersList.innerHTML = '';
    for (const member of coopState.members) {
      const row = document.createElement('div');
      row.className = 'coop-member-row';

      const img = document.createElement('img');
      img.className = 'coop-member-avatar';
      img.referrerPolicy = 'no-referrer';
      img.alt = member.displayName;
      if (member.photoURL) {
        img.src = member.photoURL;
      } else {
        img.style.display = 'none';
      }
      row.appendChild(img);

      const info = document.createElement('div');
      info.className = 'coop-member-info';
      const nameEl = document.createElement('span');
      nameEl.className = 'coop-member-name';
      nameEl.textContent = member.appearance?.name?.trim() || member.displayName;
      const roleEl = document.createElement('span');
      roleEl.className = 'coop-member-role';
      roleEl.textContent = `${member.role === 'host' ? 'HOST' : 'CO-OP'}${member.micOn ? ' · 🎙 ON' : ''}`;
      info.appendChild(nameEl);
      info.appendChild(roleEl);
      row.appendChild(info);

      const acts = document.createElement('div');
      acts.className = 'coop-member-actions';

      // Report button for any other player in the room
      if (member.uid !== myUid) {
        const repBtn = document.createElement('button');
        repBtn.type = 'button';
        repBtn.className = 'coop-icon-act report';
        repBtn.textContent = '⚠';
        repBtn.title = `Denunciar ${member.displayName}`;
        repBtn.addEventListener('click', () => {
          openReportModal(member);
        });
        acts.appendChild(repBtn);
      }

      // Host-only X kick button next to guest photo & name
      if (isHost && member.uid !== myUid && member.role !== 'host') {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'coop-icon-act kick';
        kickBtn.textContent = '✕';
        kickBtn.title = `Eliminar ${member.displayName} da campanha`;
        kickBtn.addEventListener('click', async () => {
          const kicked = await hostKickCoopPlayer(member.uid, world);
          if (kicked) {
            sound.playHit();
            showBanner(world, 'JOGADOR REMOVIDO', `${member.displayName} foi removido da campanha.`, '#ff8a65');
          }
        });
        acts.appendChild(kickBtn);
      }

      row.appendChild(acts);
      coopMembersList.appendChild(row);
    }
  }
}

function updateGoogleAuthUI(): void {
  const onLogin = world.mode === 'login';
  const authorized = isPlayerAuthorizedToPlay();
  const showGate = onLogin && !authorized && !feedbackUi.open;

  googleLoginGate?.classList.toggle('visible', showGate);
  if (lblGoogleCta) lblGoogleCta.textContent = t('google_cta');
  if (googleGateSub) googleGateSub.textContent = t('google_gate_sub');
  if (btnGoogleSignin) {
    btnGoogleSignin.disabled = authCloudState.loading || authCloudState.syncing;
  }

  const statusMsg = authCloudState.syncing
    ? t('google_syncing')
    : authCloudState.errorMessage;
  if (googleGateStatus) {
    googleGateStatus.textContent = statusMsg ?? '';
    googleGateStatus.classList.toggle('visible', Boolean(statusMsg));
  }

  if (btnGuestFallback) {
    btnGuestFallback.textContent = t('google_offline_fallback');
    btnGuestFallback.classList.toggle('visible', !authCloudState.configured && showGate);
  }

  const user = authCloudState.user;
  const showBadge = onLogin && user !== null;
  googleUserBadge?.classList.toggle('visible', showBadge);
  if (user) {
    if (googleUserName) googleUserName.textContent = user.displayName;
    if (googleUserSync) {
      googleUserSync.textContent = authCloudState.syncing
        ? t('google_syncing')
        : `☁ ${t('google_cloud_synced')}`;
    }
    if (googleUserAvatar) {
      if (user.photoURL) {
        googleUserAvatar.src = user.photoURL;
        googleUserAvatar.style.display = 'block';
      } else {
        googleUserAvatar.style.display = 'none';
      }
    }
  }

  if (lblAdmin) lblAdmin.textContent = t('google_admin_panel');
  if (btnAdmin) btnAdmin.style.display = user?.isAdmin ? 'flex' : 'none';
  if (lblSignout) lblSignout.textContent = t('google_signout');
  if (valSignout) valSignout.textContent = user ? user.email.split('@')[0] : 'Local';
  if (btnSignout) btnSignout.style.display = user || authCloudState.guestBypass ? 'flex' : 'none';
}

function updateMenuUI(): void {
  const fs = isFullscreenActive();
  const musicOn = sound.isMusicEnabled();
  const sfxOn = sound.isSfxEnabled();
  const musicVol = sound.getMusicVolume();
  const sfxVol = sound.getSfxVolume();
  const isGuest = coopState.active && coopState.role === 'guest';

  if (menuTitle) menuTitle.textContent = t('menu_title');
  if (lblResume) lblResume.textContent = t('menu_resume');
  if (lblSave) lblSave.textContent = t('menu_save');
  if (valSave) valSave.textContent = `Slot ${(world.saveSlot ?? 0) + 1}`;
  if (lblHome) lblHome.textContent = t('menu_main');
  if (lblMap) lblMap.textContent = t('menu_map');
  if (valMap) {
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
    valMap.textContent = `${romans[(world.currentIsland - 1) % 9] ?? 'I'}/IX`;
  }
  if (lblDayLen) lblDayLen.textContent = t('menu_daylen');
  if (valDayLen) valDayLen.textContent = `${world.dayHalfMinutes} min`;
  if (lblLang) lblLang.textContent = t('menu_language');
  if (valLang) valLang.textContent = LANGUAGE_LABELS[getLanguage()];

  // Separate Music Toggle + 0..5 Pixel Volume Bars
  if (lblMusic) lblMusic.textContent = t('menu_music');
  if (btnMusic) {
    btnMusic.textContent = musicOn ? t('menu_on') : t('menu_off');
    btnMusic.classList.toggle('on', musicOn);
  }
  if (valMusicVol) valMusicVol.textContent = `${musicOn ? musicVol : 0}/5`;
  renderPixelVolumeBars(musicVolBars, musicVol, musicOn, (lvl) => {
    sound.setMusicVolume(lvl);
    updateMenuUI();
  });

  if (lblJukebox) lblJukebox.textContent = t('menu_jukebox');
  if (valJukebox) {
    const activeTr = sound.getActivePlayingTrack();
    const numStr = String(activeTr.number).padStart(2, '0');
    valJukebox.textContent = sound.isShuffleEnabled() ? `🔀 #${numStr}` : `♫ #${numStr}`;
    valJukebox.classList.toggle('on', musicOn);
  }

  // Separate SFX Toggle + 0..5 Pixel Volume Bars
  if (lblSfx) lblSfx.textContent = t('menu_sfx');
  if (btnSfx) {
    btnSfx.textContent = sfxOn ? t('menu_on') : t('menu_off');
    btnSfx.classList.toggle('on', sfxOn);
  }
  if (valSfxVol) valSfxVol.textContent = `${sfxOn ? sfxVol : 0}/5`;
  renderPixelVolumeBars(sfxVolBars, sfxVol, sfxOn, (lvl) => {
    sound.setSfxVolume(lvl);
    updateMenuUI();
  });

  // Players Voice Output Toggle + 0..5 Pixel Volume Bars
  const voiceOutOn = isVoiceOutEnabled();
  const voiceOutVol = getVoiceOutVolume();
  if (lblVoiceOut) lblVoiceOut.textContent = t('menu_voice_out');
  if (btnVoiceOut) {
    btnVoiceOut.textContent = voiceOutOn ? t('menu_on') : t('menu_off');
    btnVoiceOut.classList.toggle('on', voiceOutOn);
  }
  if (valVoiceOut) valVoiceOut.textContent = `${voiceOutOn ? voiceOutVol : 0}/5`;
  renderPixelVolumeBars(voiceOutBars, voiceOutVol, voiceOutOn, (lvl) => {
    setVoiceOutVolume(lvl);
    sound.playCoinDrop();
    updateMenuUI();
  });

  // Local Microphone Input Toggle + 0..5 Pixel Volume Bars
  const micInOn = isMicInputEnabled();
  const micInVol = getMicInputVolume();
  if (lblMicVol) lblMicVol.textContent = t('menu_mic_vol');
  if (btnMicVol) {
    btnMicVol.textContent = micInOn ? t('menu_on') : t('menu_off');
    btnMicVol.classList.toggle('on', micInOn);
  }
  if (valMicVol) valMicVol.textContent = `${micInOn ? micInVol : 0}/5`;
  renderPixelVolumeBars(micVolBars, micInVol, micInOn, (lvl) => {
    setMicInputVolume(lvl);
    sound.playCoinDrop();
    updateMenuUI();
  });

  // Zoom, Horizon Line, Button Size & Font Size indicators
  if (valZoom) valZoom.textContent = `${Math.round(targetZoom * 100)}%`;

  const customRatio = getCustomGroundRatio(world.viewWidth, world.viewHeight);
  if (badgeHorizon) {
    badgeHorizon.textContent = customRatio !== null ? `${Math.round(customRatio * 100)}%` : 'Auto';
    badgeHorizon.classList.toggle('on', customRatio !== null);
  }

  const btnLevel = getButtonScaleLevel();
  if (valBtnSize) valBtnSize.textContent = `${btnLevel}/${MAX_BUTTON_LEVEL}`;
  if (badgeBtnSize) {
    badgeBtnSize.textContent = BUTTON_LEVEL_LABELS[btnLevel - 1] ?? 'Padrão';
  }
  renderButtonSizeBars(btnSizeBars, btnLevel, (lvl) => {
    changeButtonSizeLevel(lvl);
  });

  if (valFontSize) valFontSize.textContent = `${fontLevel}/${MAX_FONT_LEVEL}`;
  if (badgeFontSize) {
    badgeFontSize.textContent = FONT_LEVEL_LABELS[fontLevel - 1] ?? 'Padrão';
  }
  renderFontSizeBars(fontSizeBars, fontLevel, (lvl) => {
    setFontLevel(lvl);
  });

  if (lblFullscreen) lblFullscreen.textContent = fs ? t('menu_exit_fullscreen') : t('menu_fullscreen');
  if (valFullscreen) {
    valFullscreen.textContent = fs ? t('menu_on') : t('menu_off');
    valFullscreen.classList.toggle('on', fs);
  }
  if (btnFullscreenQuick) {
    const fsLabel = fs ? t('menu_exit_fullscreen') : t('menu_fullscreen');
    btnFullscreenQuick.classList.toggle('active', fs);
    btnFullscreenQuick.title = fsLabel;
    btnFullscreenQuick.setAttribute('aria-label', fsLabel);
  }
  if (lblExport) lblExport.textContent = t('menu_export');
  if (lblImport) lblImport.textContent = t('menu_import');
  if (lblWhatsapp) lblWhatsapp.textContent = t('menu_whatsapp');
  if (valWhatsapp) {
    valWhatsapp.textContent = isWhatsappRewardClaimed() ? '✓ GRUPO' : '+3 💎';
  }
  if (btnReferral) {
    btnReferral.style.display = authCloudState.user ? 'flex' : 'none';
  }
  if (lblReferral) lblReferral.textContent = t('menu_invite');
  if (valReferral) {
    const inCurRow = referralState.referrals.length % FRIENDS_PER_TIER;
    const nextReward = getTierDiamondReward(Math.floor(referralState.referrals.length / FRIENDS_PER_TIER));
    valReferral.textContent = `${inCurRow}/${FRIENDS_PER_TIER} · +${nextReward}💎`;
  }
  if (lblEscHint) lblEscHint.textContent = t('menu_esc_hint');

  const inCampaign = world.mode === 'playing' || world.mode === 'paused' || world.mode === 'world_map';
  if (btnResume) btnResume.style.display = inCampaign ? 'flex' : 'none';
  if (btnSave) btnSave.style.display = inCampaign && !isGuest ? 'flex' : 'none';
  if (btnMap) btnMap.style.display = inCampaign && !isGuest ? 'flex' : 'none';
  if (btnDayLen) btnDayLen.style.display = isGuest ? 'none' : 'flex';
  updateCoopUI();
  updateGoogleAuthUI();
}

let horizonDragPointerId: number | null = null;
let horizonDragOffsetY = 0;

function startHorizonAdjust(): void {
  clearMovementInputs();
  // Close menu drawer visually while keeping pausedByMenu intact so enemies don't attack while dragging!
  menuOpen = false;
  menuPanel?.classList.remove('open');
  menuBackdrop?.classList.remove('open');
  btnMenu?.classList.remove('open');
  renderer.horizonAdjustActive = true;
  renderer.horizonDragging = false;
  horizonDragPointerId = null;
  horizonDragOffsetY = 0;
  sound.playCoinDrop();
  canvas.focus();
  updateMenuUI();
}

function finishHorizonAdjust(): void {
  if (!renderer.horizonAdjustActive) return;
  renderer.horizonAdjustActive = false;
  renderer.horizonDragging = false;
  horizonDragPointerId = null;
  horizonDragOffsetY = 0;
  if (pausedByMenu && world.mode === 'paused') {
    world.mode = 'playing';
    void flushCloudTelemetry(world, 'playing');
  }
  pausedByMenu = false;
  sound.playBuildComplete();
  updateMenuUI();
  canvas.focus();
}

let builderPanDir: -1 | 0 | 1 = 0;
let builderPanPointerId: number | null = null;
let builderDragPointerId: number | null = null;
let builderDragStartLx = 0;
let builderDragStartCamX = 0;
let builderDragMoved = false;

function clampBuilderCameraX(camX: number): number {
  const maxCam = Math.max(0, getWorldWidth(world) - Math.max(200, world.viewWidth));
  return Math.max(0, Math.min(maxCam, camX));
}

function enterWarehousePlacement(kind: StorageResourceKind): void {
  if (world.mode !== 'playing') return;
  clearMovementInputs();
  builderPanDir = 0;
  builderPanPointerId = null;
  builderDragPointerId = null;
  builderDragMoved = false;

  const vw = Math.max(200, world.viewWidth || 480);
  const nearestValid = findNearestValidWarehouseX(world, world.hall.x);
  const initialCursorX = nearestValid ?? world.hall.x;
  const initialCamX = clampBuilderCameraX(initialCursorX - vw / 2);

  world.warehousePlacement = {
    active: true,
    kind,
    cameraX: initialCamX,
    cursorX: initialCursorX,
    spiritMessage: null,
  };
  sound.playCoinDrop();
  canvas.focus();
}

function exitWarehousePlacement(playCancelSound = true): void {
  if (!world.warehousePlacement?.active) return;
  world.warehousePlacement = null;
  builderPanDir = 0;
  builderPanPointerId = null;
  builderDragPointerId = null;
  builderDragMoved = false;
  clearMovementInputs();
  if (playCancelSound) sound.playCoinDrop();
  canvas.focus();
}

function confirmWarehousePlacement(): void {
  const wp = world.warehousePlacement;
  if (!wp?.active) return;
  const res = placeWarehouseAt(world, wp.kind, wp.cursorX);
  if (res.ok) {
    exitWarehousePlacement(false);
  } else if (wp.spiritMessage) {
    wp.spiritMessage = getBuilderModeSpiritMessage(world);
  }
}

function centerBuilderCameraOnKingdom(): void {
  const wp = world.warehousePlacement;
  if (!wp?.active) return;
  const vw = Math.max(200, world.viewWidth || 480);
  const nearest = findNearestValidWarehouseX(world, world.hall.x);
  wp.cursorX = nearest ?? world.hall.x;
  wp.cameraX = clampBuilderCameraX(wp.cursorX - vw / 2);
  if (wp.spiritMessage) {
    wp.spiritMessage = getBuilderModeSpiritMessage(world);
  }
  sound.playCoinDrop();
}

function setMenuOpen(open: boolean): void {
  if (open && world.warehousePlacement?.active) {
    exitWarehousePlacement(false);
  }
  if (open && renderer.horizonAdjustActive) {
    renderer.horizonAdjustActive = false;
    renderer.horizonDragging = false;
    horizonDragPointerId = null;
  }
  menuOpen = open;
  menuPanel?.classList.toggle('open', open);
  menuBackdrop?.classList.toggle('open', open);
  btnMenu?.classList.toggle('open', open);

  if (open) {
    clearMovementInputs();
    // Do NOT pause live world when Co-op is active so teammates keep playing smoothly!
    if (world.mode === 'playing' && !coopState.active) {
      saveCampaign(world);
      world.mode = 'paused';
      pausedByMenu = true;
      void flushCloudTelemetry(world, 'paused');
    } else if (world.mode === 'horde_playing' && world.horde && !world.horde.paused) {
      world.horde.paused = true;
      pausedByMenu = true;
    }
  } else {
    if (pausedByMenu && world.mode === 'paused') {
      world.mode = 'playing';
      void flushCloudTelemetry(world, 'playing');
    } else if (pausedByMenu && world.mode === 'horde_playing' && world.horde) {
      world.horde.paused = false;
    }
    pausedByMenu = false;
    canvas.focus();
  }
  updateMenuUI();
}

function clearMovementInputs(): void {
  kbLeft = false;
  kbRight = false;
  kbShift = false;
  kbDrop = false;
  kbDropTargetKey = null;
  kbDoubleSprintDir = 0;
  activePointerId = null;
  ptrMoveSide = 0;
  ptrSprint = false;
  coinHoldPointerId = null;
  coinHoldMode = 'none';
  coinHoldTargetKey = null;
  bankWithdrawHoldTimer = 0;
  input.left = false;
  input.right = false;
  input.sprint = false;
  input.drop = false;
  input.cmdZ = false;
  input.cmdX = false;
  input.cmdC = false;
  input.cmdV = false;
}

function openSlotManager(): void {
  sound.unlock();
  clearMovementInputs();
  pendingCoopJoinCode = null;
  renderer.pendingDeleteSlot = null;
  world.mode = 'slot_select';
  sound.playCoinDrop();
  updateMenuUI();
}

function startNewCampaignFlow(targetSlot?: number): void {
  sound.unlock();
  clearMovementInputs();
  pendingCoopJoinCode = null;
  pendingOnlineFlow = 'none';
  const slot = typeof targetSlot === 'number' ? targetSlot : findFirstEmptySlot();
  if (slot < 0) {
    // All 8 slots are occupied — let the player pick or delete one in the 8-slot manager!
    openSlotManager();
    return;
  }
  renderer.charSelectFocusRow = 0;
  renderer.crestSelectFocusRow = 0;
  renderer.pendingDeleteSlot = null;
  world = createInitialWorld('char_select', defaultAppearance(), defaultCrest(), slot, getSavedDifficulty());
  world.selectTimer = 20;
  fitCanvas();
  sound.playCoinPickup();
  updateMenuUI();
  canvas.focus();
}

function startCoopCharCustomization(code: string): void {
  sound.unlock();
  clearMovementInputs();
  pendingCoopJoinCode = code;
  pendingOnlineFlow = 'coop_guest';
  renderer.charSelectFocusRow = 0;
  renderer.pendingDeleteSlot = null;
  const app = defaultAppearance();
  app.name = (authCloudState.user?.displayName ?? '').split(' ')[0].slice(0, 16);
  world = createInitialWorld('char_select', app, defaultCrest(), 0);
  world.selectTimer = 90;
  fitCanvas();
  sound.playCoinPickup();
  updateMenuUI();
  canvas.focus();
}

function startClashCustomization(flow: 'clash_host' | 'clash_guest', code: string | null): void {
  sound.unlock();
  clearMovementInputs();
  pendingOnlineFlow = flow;
  pendingCoopJoinCode = code;
  renderer.charSelectFocusRow = 0;
  renderer.crestSelectFocusRow = 0;
  renderer.pendingDeleteSlot = null;
  const app = defaultAppearance();
  app.name = (authCloudState.user?.displayName ?? '').split(' ')[0].slice(0, 16);
  world = createInitialWorld('char_select', app, defaultCrest(), 0);
  world.selectTimer = 90;
  fitCanvas();
  sound.playCoinPickup();
  updateMenuUI();
  canvas.focus();
}

async function finishCoopJoinFromCharSelect(): Promise<void> {
  // In Disputa de Reinos (both Host and Guest), EVERY player customizes Character AND Crest before entering Valhalla!
  if (pendingOnlineFlow === 'clash_host' || pendingOnlineFlow === 'clash_guest') {
    confirmCharacterSelection(world);
    return;
  }
  const code = pendingCoopJoinCode;
  if (!code) {
    confirmCharacterSelection(world);
    return;
  }
  closeFocusInput(false);
  const customAppearance = { ...world.appearance };
  pendingCoopJoinCode = null;
  pendingOnlineFlow = 'none';
  const res = await joinCoopRoomAsGuest(code, customAppearance);
  if (!res.ok) {
    sound.playHit();
    goToLogin();
    openJoinCoopModal();
    if (coopJoinStatus) coopJoinStatus.textContent = res.error ?? 'Não foi possível entrar na sala.';
    return;
  }
  if (res.initialWorld) {
    world = res.initialWorld;
  } else {
    world.mode = 'playing';
  }
  world.localPlayerUid = authCloudState.user?.uid;
  fitCanvas();
  sound.playHorn(false);
  showBanner(
    world,
    `CO-OP CONECTADO · ${code}`,
    `Você entrou na campanha de ${coopState.hostName}!`,
    '#6fe87b'
  );
  updateMenuUI();
  canvas.focus();
}

async function finishCrestSelection(): Promise<void> {
  closeFocusInput(false);
  const app = { ...world.appearance };
  const crest = { ...world.crest, locked: true };

  if (pendingOnlineFlow === 'clash_host') {
    pendingOnlineFlow = 'none';
    pendingCoopJoinCode = null;
    const hostUid = authCloudState.user?.uid ?? 'local_host';
    const hostName = app.name.trim() || authCloudState.user?.displayName || 'Monarca';
    world = createValhallaLobbyWorld(app, crest, hostUid, hostName);
    fitCanvas();
    const res = await hostOpenClashRoom(world);
    if (!res.ok) {
      sound.playHit();
      showBanner(world, 'VALHALLA LOCAL', res.error ?? 'Sala offline (conecte o Firebase para multiplayer).', '#ff9b70');
    } else {
      sound.playHorn(false);
      showBanner(world, `⚡ VALHALLA · ${res.code}`, 'Compartilhe o código (até 10 jogadores) e toque em Odin para iniciar!', '#ffe58a');
    }
    updateMenuUI();
    updateCoopUI();
    canvas.focus();
    return;
  }

  if (pendingOnlineFlow === 'clash_guest' && pendingCoopJoinCode) {
    const code = pendingCoopJoinCode;
    pendingOnlineFlow = 'none';
    pendingCoopJoinCode = null;
    const res = await joinCoopRoomAsGuest(code, app, crest);
    if (!res.ok) {
      sound.playHit();
      goToLogin();
      openClashModeModal();
      if (clashModeStatus) clashModeStatus.textContent = res.error ?? 'Não foi possível entrar na sala.';
      return;
    }
    if (res.initialWorld) {
      world = res.initialWorld;
    } else {
      world = createValhallaLobbyWorld(app, crest, authCloudState.user?.uid ?? 'guest', app.name || 'Monarca');
    }
    world.localPlayerUid = authCloudState.user?.uid;
    fitCanvas();
    sound.playHorn(false);
    showBanner(world, `⚡ SALÃO DE VALHALLA · ${code}`, 'Posicione-se junto a Thor, Freya ou Loki!', '#ffe58a');
    updateMenuUI();
    updateCoopUI();
    canvas.focus();
    return;
  }

  confirmCrestAndStartCampaign(world);
}

function loadSavedCampaignFlow(slotIndex?: number): void {
  sound.unlock();
  clearMovementInputs();
  pendingCoopJoinCode = null;
  const loaded = loadCampaign(slotIndex);
  if (!loaded) return;
  renderer.pendingDeleteSlot = null;
  world = loaded;
  world.localPlayerUid = authCloudState.user?.uid;
  fitCanvas();
  sound.playHorn(false);
  showBanner(
    world,
    `SLOT ${world.saveSlot + 1} — ${t('day_short')} ${world.day}`,
    t('subtitle'),
    world.crest.secondaryColor
  );
  updateMenuUI();
  void flushCloudTelemetry(world, 'playing');
  canvas.focus();
}

function goToLogin(noticeBanner?: string): void {
  if (coopState.active) {
    if (coopState.role === 'host') {
      void hostCloseCoopRoom(world);
    } else if (coopState.role === 'guest') {
      void leaveCoopAsGuest();
    }
  }
  pendingCoopJoinCode = null;
  closeJoinCoopModal();
  closeReportModal();
  setCoopChatOpen(false);
  if (
    coopState.role !== 'guest' &&
    world.crest.locked &&
    (world.mode === 'playing' || world.mode === 'paused' || world.mode === 'world_map')
  ) {
    saveCampaign(world);
    void flushCloudTelemetry(world, 'menu');
  }
  if (feedbackUi.open) {
    feedbackUi.open = false;
    feedbackUi.awaitingConfirm = false;
    feedbackUi.formOpenedAt = null;
    feedbackUi.noUrlNotice = false;
    feedbackUi.loginGrantedNotice = false;
  }
  pausedByMenu = false;
  setMenuOpen(false);
  clearMovementInputs();
  renderer.pendingDeleteSlot = null;
  world = createInitialWorld('login');
  if (noticeBanner) {
    showBanner(world, 'CO-OP ENCERRADO', noticeBanner, '#ff8a65');
  }
  fitCanvas();
  updateMenuUI();
}

function togglePause(): void {
  if (world.mode === 'playing') {
    saveCampaign(world);
    world.mode = 'paused';
    clearMovementInputs();
    void flushCloudTelemetry(world, 'paused');
  } else if (world.mode === 'paused') {
    world.mode = 'playing';
    void flushCloudTelemetry(world, 'playing');
  }
  updateMenuUI();
}

function cycle(val: number, len: number, delta: number): number {
  return (val + delta + len) % len;
}

function adjustCharOption(row: number, delta: number): void {
  if (row === 0) {
    world.appearance.gender = world.appearance.gender === 'king' ? 'queen' : 'king';
  } else if (row === 1) {
    world.appearance.outfitIndex = cycle(world.appearance.outfitIndex, OUTFIT_PRESETS.length, delta);
  } else if (row === 2) {
    world.appearance.hairIndex = cycle(world.appearance.hairIndex, HAIR_PRESETS.length, delta);
  } else if (row === 3) {
    world.appearance.horseIndex = cycle(world.appearance.horseIndex, HORSE_PRESETS.length, delta);
  } else if (row === 4) {
    world.appearance.crownIndex = cycle(world.appearance.crownIndex, CROWN_PRESETS.length, delta);
  }
  sound.playCoinDrop();
}

function adjustCrestOption(row: number, delta: number): void {
  if (row === 0) {
    const idx = SHIELD_SHAPES.findIndex((s) => s.id === world.crest.shape);
    world.crest.shape = SHIELD_SHAPES[cycle(idx, SHIELD_SHAPES.length, delta)].id;
  } else if (row === 1) {
    const idx = SHIELD_PATTERNS.findIndex((p) => p.id === world.crest.pattern);
    world.crest.pattern = SHIELD_PATTERNS[cycle(idx, SHIELD_PATTERNS.length, delta)].id;
  } else if (row === 2) {
    const idx = CREST_BG_COLORS.findIndex((c) => c.hex === world.crest.primaryColor);
    world.crest.primaryColor = CREST_BG_COLORS[cycle(Math.max(0, idx), CREST_BG_COLORS.length, delta)].hex;
  } else if (row === 3) {
    const idx = CREST_FG_COLORS.findIndex((c) => c.hex === world.crest.secondaryColor);
    world.crest.secondaryColor = CREST_FG_COLORS[cycle(Math.max(0, idx), CREST_FG_COLORS.length, delta)].hex;
  }
  sound.playCoinDrop();
}

function toggleTouchCommand(mode: Exclude<CommandMode, 'none'>): void {
  const next: CommandMode = world.touchCommandMode === mode ? 'none' : mode;
  world.touchCommandMode = next;
  world.activeCommand = next;
  world.selectedVillagerId = null;
  ptrMoveSide = 0;
  ptrSprint = false;
  sound.playCoinDrop();
}

function completeFeedbackClaim(): void {
  const result = claimFeedbackReward(world);
  if (result === 'granted_now') {
    sound.playBuildComplete();
    sound.playCoinPickup();
    showBanner(world, t('fb_reward_banner_title'), t('fb_reward_banner_sub'), '#5ce1e6');
    saveCampaign(world);
  } else if (result === 'queued_for_campaign') {
    sound.playBuildComplete();
    sound.playCoinPickup();
  }
}

function deliverPendingFeedbackIfPlaying(): void {
  const granted = deliverPendingFeedbackDiamonds(world);
  if (granted > 0) {
    sound.playBuildComplete();
    sound.playCoinPickup();
    showBanner(world, t('fb_reward_banner_title'), t('fb_reward_banner_sub'), '#5ce1e6');
    saveCampaign(world);
  }
  const refGranted = deliverPendingReferralDiamonds(world);
  if (refGranted > 0) {
    sound.playBuildComplete();
    sound.playCoinPickup();
    showBanner(world, `${t('ref_reward_title')} +${refGranted} 💎`, t('ref_reward_sub'), '#5ce1e6');
    saveCampaign(world);
  }
}

function handleCanvasHit(hitId: string): boolean {
  // Feedback modal always has top priority when open
  if (hitId === 'feedback_close') {
    closeFeedbackPopup();
    sound.playCoinDrop();
    return true;
  }
  if (hitId === 'feedback_open') {
    sound.playCoinPickup();
    launchFeedbackForm();
    return true;
  }
  if (hitId === 'feedback_claim') {
    completeFeedbackClaim();
    return true;
  }
  if (hitId === 'feedback_backdrop') {
    return true;
  }

  if (hitId === 'login_whatsapp') {
    openWhatsappCommunity();
    return true;
  }

  if (hitId === 'login_invite') {
    openReferralModal();
    return true;
  }

  if (hitId === 'login_wiki') {
    openWikiModal();
    return true;
  }

  if (hitId === 'login_feedback') {
    sound.playCoinPickup();
    if (isFeedbackAnswered()) {
      if (!launchFeedbackForm()) {
        openFeedbackPopup('login');
        launchFeedbackForm();
      }
    } else {
      openFeedbackPopup('login');
    }
    return true;
  }
  if (hitId === 'login_diff_easy' || hitId === 'login_diff_normal' || hitId === 'login_diff_hard') {
    const nextDiff = hitId.replace('login_diff_', '') as 'easy' | 'normal' | 'hard';
    saveDifficulty(nextDiff);
    world.difficulty = nextDiff;
    sound.playCoinDrop();
    return true;
  }
  if (hitId === 'login_new') {
    startNewCampaignFlow();
    return true;
  }
  if (hitId === 'login_coop') {
    sound.playCoinPickup();
    openJoinCoopModal();
    return true;
  }
  if (hitId === 'login_clash') {
    sound.playCoinPickup();
    openClashModeModal();
    return true;
  }
  if (hitId === 'login_horde') {
    sound.playCoinPickup();
    world.mode = 'horde_select';
    world.horde = null;
    updateMenuUI();
    return true;
  }
  if (world.mode === 'horde_select') {
    if (hitId === 'horde_select_back') {
      world.mode = 'login';
      sound.playCoinDrop();
      updateMenuUI();
      return true;
    }
    if (hitId.startsWith('horde_island_')) {
      const islId = Number(hitId.replace('horde_island_', ''));
      if (Number.isFinite(islId) && islId >= 1 && islId <= 9) {
        world.horde = createHordeState(islId, world.difficulty ?? 'normal');
        world.mode = 'horde_playing';
        sound.playHorn(false);
        updateMenuUI();
        return true;
      }
    }
  }
  if (world.mode === 'horde_playing' && world.horde) {
    const h = world.horde;
    if (hitId === 'horde_call_early') {
      callNextHordeWaveEarly(h);
      return true;
    }
    if (hitId === 'horde_speed') {
      h.speedMult = h.speedMult === 1 ? 2 : 1;
      sound.playCoinSlot();
      return true;
    }
    if (hitId === 'horde_open_select') {
      world.mode = 'horde_select';
      world.horde = null;
      sound.playCoinDrop();
      updateMenuUI();
      return true;
    }
    if (hitId === 'horde_resume') {
      h.paused = false;
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'horde_retry') {
      world.horde = createHordeState(h.islandId, world.difficulty ?? 'normal');
      sound.playHorn(false);
      return true;
    }
    if (hitId === 'horde_next_island') {
      const nextIsl = Math.min(9, h.islandId + 1);
      world.horde = createHordeState(nextIsl, world.difficulty ?? 'normal');
      sound.playHorn(false);
      return true;
    }
    if (hitId === 'horde_unit_upgrade') {
      upgradeSelectedHordeUnit(h);
      return true;
    }
    if (hitId === 'horde_unit_remove') {
      removeSelectedHordeUnit(h);
      return true;
    }
    if (hitId === 'horde_card_remove') {
      selectHordeTool(h, 'remove');
      return true;
    }
    if (hitId.startsWith('horde_card_')) {
      const uType = hitId.replace('horde_card_', '') as HordeUnitType;
      if (HORDE_UNIT_ORDER.includes(uType)) {
        selectHordeTool(h, uType);
        return true;
      }
    }
  }
  if (hitId === 'login_slots') {
    openSlotManager();
    return true;
  }
  if (hitId === 'login_load') {
    loadSavedCampaignFlow();
    return true;
  }
  if (hitId === 'pause_menu' || hitId === 'gameover_menu') {
    goToLogin();
    return true;
  }

  if (world.mode === 'slot_select') {
    if (hitId === 'slot_back') {
      renderer.pendingDeleteSlot = null;
      world.mode = 'login';
      sound.playCoinDrop();
      updateMenuUI();
      return true;
    }
    if (hitId.startsWith('slot_del_')) {
      const idx = Number(hitId.replace('slot_del_', ''));
      if (renderer.pendingDeleteSlot === idx) {
        deleteCampaignSlot(idx);
        renderer.pendingDeleteSlot = null;
        sound.playHit();
      } else {
        renderer.pendingDeleteSlot = idx;
        sound.playCoinDrop();
      }
      return true;
    }
    if (hitId.startsWith('slot_load_')) {
      const idx = Number(hitId.replace('slot_load_', ''));
      loadSavedCampaignFlow(idx);
      return true;
    }
    if (hitId.startsWith('slot_new_')) {
      const idx = Number(hitId.replace('slot_new_', ''));
      startNewCampaignFlow(idx);
      return true;
    }
  }

  if (world.mode === 'playing') {
    if (hitId === 'hud_cmd_build') {
      toggleTouchCommand('build');
      return true;
    }
    if (hitId === 'hud_cmd_attack') {
      toggleTouchCommand('attack');
      return true;
    }
    if (hitId === 'hud_cmd_spear') {
      toggleTouchCommand('spear');
      return true;
    }
    if (hitId === 'hud_cmd_archer') {
      toggleTouchCommand('archer');
      return true;
    }
    if (hitId === 'hud_cmd_produce') {
      toggleTouchCommand('produce');
      return true;
    }
    if (hitId === 'hud_cmd_close') {
      world.touchCommandMode = 'none';
      world.activeCommand = 'none';
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'prompt_coin_slot') {
      if (coopState.active && coopState.role === 'guest') {
        input.dropJustPressed = true;
      } else {
        triggerCoinDrop(world);
      }
      return true;
    }
    if (hitId === 'prompt_bank_withdraw') {
      withdrawFromBanker(world);
      return true;
    }
    if (hitId === 'hud_toggle_resources') {
      renderer.squareHudDrawer = renderer.squareHudDrawer === 'resources' ? 'none' : 'resources';
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'hud_toggle_citizens') {
      renderer.squareHudDrawer = renderer.squareHudDrawer === 'citizens' ? 'none' : 'citizens';
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'hud_drop_coin') {
      if (coopState.active && coopState.role === 'guest') {
        input.dropJustPressed = true;
      } else {
        triggerCoinDrop(world);
      }
      return true;
    }
    if (hitId === 'hud_mount_power') {
      if (coopState.active && coopState.role === 'guest') {
        input.powerJustPressed = true;
      } else {
        triggerMountPower(world);
      }
      return true;
    }
    if (hitId === 'hud_weapon_power') {
      if (coopState.active && coopState.role === 'guest') {
        input.weaponJustPressed = true;
      } else {
        triggerMonarchWeapon(world, 0);
      }
      return true;
    }
    if (hitId === 'hud_elder_power') {
      if (coopState.active && coopState.role === 'guest') {
        input.elderJustPressed = true;
      } else {
        triggerElderPower(world, 0);
      }
      return true;
    }
    if (hitId === 'villager_dir_left' && world.selectedVillagerId) {
      orderSpecificVillager(world, world.selectedVillagerId, -1);
      return true;
    }
    if (hitId === 'villager_dir_right' && world.selectedVillagerId) {
      orderSpecificVillager(world, world.selectedVillagerId, 1);
      return true;
    }
    if (hitId === 'villager_dir_close') {
      world.selectedVillagerId = null;
      sound.playCoinDrop();
      return true;
    }
    if (hitId.startsWith('villager_pick_')) {
      const vid = Number(hitId.replace('villager_pick_', ''));
      if (Number.isFinite(vid)) {
        world.selectedVillagerId = world.selectedVillagerId === vid ? null : vid;
        ptrMoveSide = 0;
        ptrSprint = false;
        sound.playCoinDrop();
      }
      return true;
    }
    if (hitId.startsWith('shop_prio_')) {
      const kind = hitId.slice('shop_prio_'.length) as ToolShopKind;
      if (togglePriorityShop(world, kind)) {
        ptrMoveSide = 0;
        ptrSprint = false;
        return true;
      }
    }
    if (hitId.startsWith('task_prio_')) {
      const rest = hitId.slice('task_prio_'.length);
      const sep = rest.lastIndexOf('_');
      if (sep > 0) {
        const kind = rest.slice(0, sep) as BuilderTaskKind;
        const id = Number(rest.slice(sep + 1));
        if (Number.isFinite(id) && togglePriorityTask(world, kind, id)) {
          ptrMoveSide = 0;
          ptrSprint = false;
          return true;
        }
      }
    }
    if (hitId.startsWith('portal_attack_')) {
      const pid = Number(hitId.slice('portal_attack_'.length));
      if (Number.isFinite(pid)) {
        orderPortalAttack(world, pid);
        ptrMoveSide = 0;
        ptrSprint = false;
      }
      return true;
    }
    if (hitId.startsWith('hall_wh_')) {
      const kind = hitId.slice('hall_wh_'.length) as StorageResourceKind;
      enterWarehousePlacement(kind);
      return true;
    }
    if (hitId === 'spirit_summon') {
      ptrMoveSide = 0;
      ptrSprint = false;
      summonOrDismissSpiritAdvisor(world);
      return true;
    }
    if (hitId === 'tutorial_skip') {
      ptrMoveSide = 0;
      ptrSprint = false;
      dismissSpiritAdvisor(world);
      return true;
    }
  }

  if (world.mode === 'char_select') {
    if (hitId === 'char_back') {
      closeFocusInput(false);
      pendingCoopJoinCode = null;
      goToLogin();
      return true;
    }
    if (hitId === 'char_gender_king') {
      world.appearance.gender = 'king';
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'char_gender_queen') {
      world.appearance.gender = 'queen';
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'char_open_name_input') {
      openFocusInput('name');
      return true;
    }
    const keyToRow: Record<string, number> = { gender: 0, outfit: 1, hair: 2, horse: 3, crown: 4 };
    if (hitId.startsWith('char_prev_')) {
      const r = keyToRow[hitId.replace('char_prev_', '')];
      renderer.charSelectFocusRow = r;
      adjustCharOption(r, -1);
      return true;
    }
    if (hitId.startsWith('char_next_')) {
      const r = keyToRow[hitId.replace('char_next_', '')];
      renderer.charSelectFocusRow = r;
      adjustCharOption(r, 1);
      return true;
    }
    if (hitId === 'char_random') {
      world.appearance.gender = Math.random() < 0.5 ? 'king' : 'queen';
      world.appearance.outfitIndex = Math.floor(Math.random() * OUTFIT_PRESETS.length);
      world.appearance.hairIndex = Math.floor(Math.random() * HAIR_PRESETS.length);
      world.appearance.horseIndex = Math.floor(Math.random() * HORSE_PRESETS.length);
      world.appearance.crownIndex = Math.floor(Math.random() * CROWN_PRESETS.length);
      sound.playCoinDrop();
      return true;
    }
    if (hitId === 'char_confirm') {
      closeFocusInput(false);
      void finishCoopJoinFromCharSelect();
      return true;
    }
  }

  if (world.mode === 'crest_select') {
    if (hitId === 'crest_back') {
      closeFocusInput(false);
      world.mode = 'char_select';
      sound.playCoinDrop();
      updateMenuUI();
      return true;
    }
    if (hitId === 'crest_hex_bg') {
      renderer.crestSelectFocusRow = 2;
      openFocusInput('hex_bg');
      return true;
    }
    if (hitId === 'crest_hex_fg') {
      renderer.crestSelectFocusRow = 3;
      openFocusInput('hex_fg');
      return true;
    }
    if (hitId === 'crest_prev_shape') {
      renderer.crestSelectFocusRow = 0;
      adjustCrestOption(0, -1);
      return true;
    }
    if (hitId === 'crest_next_shape') {
      renderer.crestSelectFocusRow = 0;
      adjustCrestOption(0, 1);
      return true;
    }
    if (hitId === 'crest_prev_pattern') {
      renderer.crestSelectFocusRow = 1;
      adjustCrestOption(1, -1);
      return true;
    }
    if (hitId === 'crest_next_pattern') {
      renderer.crestSelectFocusRow = 1;
      adjustCrestOption(1, 1);
      return true;
    }
    if (hitId.startsWith('crest_bg_')) {
      const idx = Number(hitId.replace('crest_bg_', ''));
      if (CREST_BG_COLORS[idx]) {
        renderer.crestSelectFocusRow = 2;
        world.crest.primaryColor = CREST_BG_COLORS[idx].hex;
        sound.playCoinDrop();
      }
      return true;
    }
    if (hitId.startsWith('crest_fg_')) {
      const idx = Number(hitId.replace('crest_fg_', ''));
      if (CREST_FG_COLORS[idx]) {
        renderer.crestSelectFocusRow = 3;
        world.crest.secondaryColor = CREST_FG_COLORS[idx].hex;
        sound.playCoinDrop();
      }
      return true;
    }
    if (hitId === 'crest_confirm') {
      void finishCrestSelection();
      return true;
    }
  }

  if (world.mode === 'valhalla_lobby') {
    if (hitId === 'valhalla_start_odin') {
      if (!coopState.active || coopState.role === 'host') {
        clearMovementInputs();
        const godMap = world.monarchs
          .filter((mon) => Boolean(mon.playerUid))
          .map((mon) => ({ uid: mon.playerUid!, godId: mon.clashGod ?? 'freya' }));
        void seedClashGodAlliances(godMap);
        launchClashFromValhalla(world);
        fitCanvas();
        updateMenuUI();
        updateCoopUI();
      }
      return true;
    }
    if (hitId === 'valhalla_copy_code') {
      const code = coopState.roomCode || world.kingdomClash?.roomCode || '';
      if (code && navigator.clipboard) {
        void navigator.clipboard.writeText(code).catch(() => {});
      }
      sound.playCoinPickup();
      showBanner(world, `CÓDIGO COPIADO: ${code || 'LOCAL'}`, 'Envie aos amigos (até 10 jogadores)!', '#ffe58a');
      return true;
    }
    if (hitId === 'valhalla_open_comms') {
      sound.playCoinDrop();
      setCoopChatOpen(!coopState.chatOpen);
      return true;
    }
    if (hitId === 'valhalla_leave') {
      if (coopState.active && coopState.role === 'host') {
        void hostCloseCoopRoom(world);
      } else if (coopState.active && coopState.role === 'guest') {
        void leaveCoopAsGuest();
      }
      goToLogin();
      return true;
    }
  }

  if (world.mode === 'world_map') {
    if (hitId.startsWith('map_island_')) {
      const id = Number(hitId.replace('map_island_', ''));
      if (id >= 1 && id <= ISLAND_DEFINITIONS.length && isIslandSelectableOnMap(world, id)) {
        renderer.selectedMapIsland = id;
        sound.playCoinDrop();
      }
      return true;
    }
    if (hitId === 'map_sail_confirm') {
      if (sailToIsland(world, renderer.selectedMapIsland)) {
        updateMenuUI();
      }
      return true;
    }
    if (hitId === 'map_close') {
      world.mode = 'playing';
      world.worldMapContext = 'inspect';
      sound.playCoinDrop();
      updateMenuUI();
      return true;
    }
  }

  return false;
}

function getLogicalCoords(e: PointerEvent): { lx: number; ly: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    lx: ((e.clientX - rect.left) / rect.width) * world.viewWidth,
    ly: ((e.clientY - rect.top) / rect.height) * world.viewHeight,
  };
}

// =========================================================================
// UNIFIED TOUCHSCREEN & PC MOUSE CONTROLS ON CANVAS
// =========================================================================
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();

  if (menuOpen) {
    e.preventDefault();
    canvas.focus();
    setMenuOpen(false);
    return;
  }

  const { lx, ly } = getLogicalCoords(e);
  const hitId = renderer.hitTest(lx, ly);

  // Trigger mobile/tablet keyboard cleanly WITHOUT calling e.preventDefault() or canvas.focus()!
  if (
    (world.mode === 'char_select' && hitId === 'char_open_name_input') ||
    (world.mode === 'crest_select' && (hitId === 'crest_hex_bg' || hitId === 'crest_hex_fg')) ||
    (world.mode === 'login' && hitId === 'login_coop' && isMobileOrTabletDevice())
  ) {
    handleCanvasHit(hitId);
    return;
  }

  e.preventDefault();
  canvas.focus();

  if (renderer.horizonAdjustActive) {
    if (hitId === 'horizon_done') {
      finishHorizonAdjust();
      return;
    }
    if (hitId === 'horizon_reset') {
      setCustomGroundRatio(world.viewWidth, world.viewHeight, null);
      sound.playCoinDrop();
      updateMenuUI();
      return;
    }
    const curGroundY = getGroundScreenY(world.viewWidth, world.viewHeight);
    horizonDragPointerId = e.pointerId;
    horizonDragOffsetY = Math.abs(ly - curGroundY) <= 28 ? curGroundY - ly : 0;
    renderer.horizonDragging = true;
    const nextRatio = (ly + horizonDragOffsetY) / Math.max(1, world.viewHeight);
    setCustomGroundRatio(world.viewWidth, world.viewHeight, nextRatio);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    return;
  }

  if (world.warehousePlacement?.active) {
    const wp = world.warehousePlacement;
    if (hitId === 'builder_cancel') {
      exitWarehousePlacement(true);
      return;
    }
    if (hitId === 'builder_confirm' || hitId === 'builder_blueprint') {
      confirmWarehousePlacement();
      return;
    }
    if (hitId === 'builder_center_kingdom') {
      centerBuilderCameraOnKingdom();
      return;
    }
    if (hitId === 'spirit_summon') {
      summonOrDismissSpiritAdvisor(world);
      return;
    }
    if (hitId === 'builder_pan_left' || hitId === 'builder_pan_right') {
      builderPanDir = hitId === 'builder_pan_left' ? -1 : 1;
      builderPanPointerId = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }
    // Start horizontal drag-to-pan or tap-to-pick world X
    builderDragPointerId = e.pointerId;
    builderDragStartLx = lx;
    builderDragStartCamX = wp.cameraX;
    builderDragMoved = false;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    return;
  }

  const promptKeyBeforeHit =
    hitId === 'prompt_coin_slot' || hitId === 'prompt_bank_withdraw'
      ? getPromptHoldKey(world.activePrompt)
      : null;
  if (hitId && handleCanvasHit(hitId)) {
    // Enable continuous hold-to-pay on ANY coin placeholder slot (and hold-to-withdraw at Banker)!
    if (world.mode === 'playing' && (hitId === 'prompt_coin_slot' || hitId === 'prompt_bank_withdraw')) {
      coinHoldPointerId = e.pointerId;
      coinHoldMode = hitId === 'prompt_coin_slot' ? 'deposit' : 'withdraw';
      coinHoldTargetKey = promptKeyBeforeHit ?? getPromptHoldKey(world.activePrompt);
      bankWithdrawHoldTimer = 0.2;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    return;
  }

  if (world.mode === 'horde_playing' && world.horde) {
    const cell = hitTestHordeGridCell(
      lx,
      ly,
      world.viewWidth,
      world.viewHeight,
      renderer.getTopRightRailReserve()
    );
    if (cell) {
      clickHordeCell(world.horde, cell.row, cell.col);
    } else {
      world.horde.selectedUnitId = null;
    }
    return;
  }

  if (world.mode !== 'playing' && world.mode !== 'valhalla_lobby') return;

  if (world.selectedVillagerId) {
    world.selectedVillagerId = null;
  }

  const side: -1 | 1 = lx < world.viewWidth / 2 ? -1 : 1;

  if (world.activeCommand !== 'none') {
    issueUnitCommand(world, world.activeCommand, side);
    world.touchIndicator = { x: lx, y: ly, side, sprinting: false, timer: 0.35 };
    return;
  }

  const now = performance.now();
  const isDoubleTap = now - lastPtrTapTime <= DOUBLE_TAP_MS && lastPtrTapSide === side;
  lastPtrTapTime = now;
  lastPtrTapSide = side;

  activePointerId = e.pointerId;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Ignore
  }
  ptrMoveSide = side;
  ptrSprint = isDoubleTap;
  world.touchIndicator = { x: lx, y: ly, side, sprinting: isDoubleTap, timer: 0.35 };
});

canvas.addEventListener('pointermove', (e) => {
  if (world.mode === 'horde_playing' && world.horde) {
    const { lx, ly } = getLogicalCoords(e);
    world.horde.hoverCell = hitTestHordeGridCell(
      lx,
      ly,
      world.viewWidth,
      world.viewHeight,
      renderer.getTopRightRailReserve()
    );
    return;
  }
  if (renderer.horizonAdjustActive && horizonDragPointerId === e.pointerId) {
    const { ly } = getLogicalCoords(e);
    const nextRatio = (ly + horizonDragOffsetY) / Math.max(1, world.viewHeight);
    setCustomGroundRatio(world.viewWidth, world.viewHeight, nextRatio);
    return;
  }
  if (world.warehousePlacement?.active && builderDragPointerId === e.pointerId) {
    const wp = world.warehousePlacement;
    const { lx } = getLogicalCoords(e);
    const dx = lx - builderDragStartLx;
    if (Math.abs(dx) > 5) {
      builderDragMoved = true;
    }
    if (builderDragMoved) {
      wp.cameraX = clampBuilderCameraX(builderDragStartCamX - dx * 1.65);
      const centerWorldX = wp.cameraX + Math.max(200, world.viewWidth) / 2;
      wp.cursorX = Math.round(centerWorldX);
      if (wp.spiritMessage) {
        wp.spiritMessage = getBuilderModeSpiritMessage(world);
      }
    }
    return;
  }
  if (activePointerId !== e.pointerId || world.mode !== 'playing' || ptrMoveSide === 0) return;
  const { lx } = getLogicalCoords(e);
  const side: -1 | 1 = lx < world.viewWidth / 2 ? -1 : 1;
  if (side !== ptrMoveSide) {
    ptrMoveSide = side;
    ptrSprint = false;
  }
});

function releasePointer(e: PointerEvent): void {
  if (builderPanPointerId === e.pointerId) {
    builderPanPointerId = null;
    builderPanDir = 0;
  }
  if (builderDragPointerId === e.pointerId) {
    const wasTap = !builderDragMoved;
    builderDragPointerId = null;
    builderDragMoved = false;
    if (wasTap && world.warehousePlacement?.active) {
      const wp = world.warehousePlacement;
      const { lx } = getLogicalCoords(e);
      const tappedWorldX = Math.max(20, Math.min(getWorldWidth(world) - 20, Math.round(wp.cameraX + lx)));
      wp.cursorX = tappedWorldX;
      if (canPlaceWarehouseAt(world, tappedWorldX).ok) {
        sound.playCoinDrop();
      } else {
        sound.playHit();
      }
      if (wp.spiritMessage) {
        wp.spiritMessage = getBuilderModeSpiritMessage(world);
      }
    }
  }
  if (horizonDragPointerId === e.pointerId) {
    horizonDragPointerId = null;
    renderer.horizonDragging = false;
    updateMenuUI();
  }
  if (coinHoldPointerId === e.pointerId) {
    coinHoldPointerId = null;
    coinHoldMode = 'none';
    coinHoldTargetKey = null;
    bankWithdrawHoldTimer = 0;
  }
  if (activePointerId !== e.pointerId) return;
  activePointerId = null;
  ptrMoveSide = 0;
  ptrSprint = false;
}

canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// =========================================================================
// TOP-RIGHT MENU EVENTS
// =========================================================================
btnMenu?.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.unlock();
  setMenuOpen(!menuOpen);
});

menuBackdrop?.addEventListener('click', () => {
  setMenuOpen(false);
});

btnResume?.addEventListener('click', () => {
  setMenuOpen(false);
  if (world.mode === 'paused') world.mode = 'playing';
  updateMenuUI();
});

btnSave?.addEventListener('click', () => {
  saveCampaign(world);
  sound.playBuildComplete();
  setMenuOpen(false);
  showBanner(world, `CAMPANHA SALVA (SLOT ${world.saveSlot + 1})`, 'Progresso salvo no navegador!', '#82e08a');
  updateMenuUI();
});

btnHome?.addEventListener('click', () => {
  goToLogin();
});

btnMap?.addEventListener('click', () => {
  pausedByMenu = false;
  setMenuOpen(false);
  refreshRevealedIslands(world);
  renderer.selectedMapIsland = world.currentIsland;
  world.worldMapContext = 'inspect';
  world.mode = 'world_map';
  sound.playCoinDrop();
  updateMenuUI();
});

btnDayLen?.addEventListener('click', () => {
  world.dayHalfMinutes = (world.dayHalfMinutes % 6) + 1; // 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 1 min
  saveDayHalfMinutes(world.dayHalfMinutes);
  sound.playCoinDrop();
  updateMenuUI();
});

btnLang?.addEventListener('click', () => {
  cycleLanguage();
  sound.playCoinDrop();
  updateMenuUI();
});

btnMusic?.addEventListener('click', () => {
  sound.toggleMusic();
  updateMenuUI();
});

btnMusicVolDown?.addEventListener('click', () => {
  sound.setMusicVolume(sound.getMusicVolume() - 1);
  updateMenuUI();
});

btnMusicVolUp?.addEventListener('click', () => {
  sound.setMusicVolume(sound.getMusicVolume() + 1);
  updateMenuUI();
});

btnJukebox?.addEventListener('click', () => {
  openJukeboxModal();
});

btnJukeboxClose?.addEventListener('click', () => {
  closeJukeboxModal();
});

jukeboxModal?.addEventListener('click', (e) => {
  if (e.target === jukeboxModal) closeJukeboxModal();
});

btnJbShuffle?.addEventListener('click', () => {
  sound.unlock();
  sound.toggleShuffle();
  sound.playCoinDrop();
  updateMenuUI();
  renderJukeboxModal();
});

btnSfx?.addEventListener('click', () => {
  sound.toggleSfx();
  updateMenuUI();
});

btnSfxVolDown?.addEventListener('click', () => {
  sound.setSfxVolume(sound.getSfxVolume() - 1);
  updateMenuUI();
});

btnSfxVolUp?.addEventListener('click', () => {
  sound.setSfxVolume(sound.getSfxVolume() + 1);
  updateMenuUI();
});

btnVoiceOut?.addEventListener('click', () => {
  toggleVoiceOut();
  sound.playCoinDrop();
  updateMenuUI();
});

btnVoiceOutDown?.addEventListener('click', () => {
  setVoiceOutVolume(getVoiceOutVolume() - 1);
  sound.playCoinDrop();
  updateMenuUI();
});

btnVoiceOutUp?.addEventListener('click', () => {
  setVoiceOutVolume(getVoiceOutVolume() + 1);
  sound.playCoinDrop();
  updateMenuUI();
});

btnMicVol?.addEventListener('click', () => {
  toggleMicInput();
  sound.playCoinDrop();
  updateMenuUI();
});

btnMicVolDown?.addEventListener('click', () => {
  setMicInputVolume(getMicInputVolume() - 1);
  sound.playCoinDrop();
  updateMenuUI();
});

btnMicVolUp?.addEventListener('click', () => {
  setMicInputVolume(getMicInputVolume() + 1);
  sound.playCoinDrop();
  updateMenuUI();
});

btnZoomOut?.addEventListener('click', () => {
  adjustCameraZoom(-1);
});

btnZoomIn?.addEventListener('click', () => {
  adjustCameraZoom(1);
});

btnHorizonAdjust?.addEventListener('click', () => {
  startHorizonAdjust();
});

btnHorizonReset?.addEventListener('click', () => {
  setCustomGroundRatio(world.viewWidth, world.viewHeight, null);
  sound.playCoinDrop();
  updateMenuUI();
});

btnSizeDown?.addEventListener('click', () => {
  changeButtonSizeLevel(getButtonScaleLevel() - 1);
});

btnSizeUp?.addEventListener('click', () => {
  changeButtonSizeLevel(getButtonScaleLevel() + 1);
});

btnFontDown?.addEventListener('click', () => {
  setFontLevel(fontLevel - 1);
});

btnFontUp?.addEventListener('click', () => {
  setFontLevel(fontLevel + 1);
});

// Co-op Online Menu Controls (Host open/close, Guest leave, Copy Code)
const coopMenuStatus = document.getElementById('coop-menu-status') as HTMLDivElement | null;
function setCoopMenuStatus(msg: string | null, isError = true): void {
  if (!coopMenuStatus) return;
  if (!msg) {
    coopMenuStatus.style.display = 'none';
    coopMenuStatus.textContent = '';
  } else {
    coopMenuStatus.style.display = 'block';
    coopMenuStatus.textContent = msg;
    coopMenuStatus.style.borderColor = isError ? '#e06774' : '#efc462';
    coopMenuStatus.style.background = isError ? '#36131b' : '#26200c';
    coopMenuStatus.style.color = isError ? '#ffd5da' : '#ffe58a';
    coopMenuStatus.scrollIntoView({ block: 'nearest' });
  }
}

btnWhatsapp?.addEventListener('click', () => {
  openWhatsappCommunity();
});

btnReferral?.addEventListener('click', () => {
  openReferralModal();
});

btnRefClose?.addEventListener('click', () => {
  closeReferralModal();
});

referralModal?.addEventListener('click', (e) => {
  if (e.target === referralModal) closeReferralModal();
});

referralCodeInput?.addEventListener('input', () => {
  const clean = setPendingFriendCodeInput(referralCodeInput.value);
  if (referralCodeInput.value !== clean) {
    referralCodeInput.value = clean;
  }
  updatePreLoginReferralUI();
});

btnRefCopyInvite?.addEventListener('click', async () => {
  const code = referralState.inviteCode;
  if (!code) return;
  const fullMsg = buildInviteShareMessage(code);
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fullMsg);
      copied = true;
    }
  } catch {
    // Fallback below
  }
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = fullMsg;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      ta.remove();
    } catch {
      copied = false;
    }
  }
  if (copied) {
    sound.playCoinPickup();
    if (btnRefCopyInvite) {
      btnRefCopyInvite.textContent = 'COPIADO!';
      setTimeout(() => {
        if (btnRefCopyInvite) btnRefCopyInvite.textContent = 'COPIAR';
      }, 1800);
    }
    if (refCopyFeedback) {
      refCopyFeedback.textContent = '✓ Mensagem completa + link com código copiados! Cole no WhatsApp, Discord, SMS ou onde quiser.';
    }
  } else {
    sound.playHit();
    if (refCopyFeedback) {
      refCopyFeedback.textContent = `Copie manualmente seu código: ${code}`;
    }
  }
});

btnCoopHostToggle?.addEventListener('click', async () => {
  sound.unlock();
  resumeRemoteCoopAudio();
  setCoopMenuStatus(null);
  if (coopState.active && coopState.role === 'host') {
    if (btnCoopHostToggle) btnCoopHostToggle.disabled = true;
    try {
      await hostCloseCoopRoom(world);
      sound.playCoinDrop();
      saveCampaign(world);
      showBanner(world, 'CO-OP ENCERRADO', 'Sua campanha voltou ao modo solo. Todo o progresso foi mantido!', '#ffe58a');
      updateMenuUI();
    } finally {
      if (btnCoopHostToggle) btnCoopHostToggle.disabled = false;
    }
    return;
  }
  if (btnCoopHostToggle) btnCoopHostToggle.disabled = true;
  setCoopMenuStatus('Gerando código Co-op...', false);
  try {
    const res = await hostOpenCoopRoom(world, (stepMsg) => setCoopMenuStatus(stepMsg, false));
    if (!res.ok || !res.code) {
      sound.playHit();
      const errMsg = res.error ?? 'Conecte sua conta Google para abrir o Co-op.';
      setCoopMenuStatus(errMsg, true);
      showBanner(world, 'CO-OP INDISPONÍVEL', errMsg, '#ff8a65');
      updateMenuUI();
      return;
    }
    setCoopMenuStatus(null);
    // Immediately resume live world so Host broadcasts live state to guests while viewing the code!
    if (world.mode === 'paused' && pausedByMenu) {
      world.mode = 'playing';
      pausedByMenu = false;
    }
    sound.playHorn(false);
    showBanner(world, `CO-OP ABERTO · CÓDIGO ${res.code}`, 'Compartilhe o código (máx 4 jogadores)!', '#6fe87b');
    updateMenuUI();
    coopMenuBox?.scrollIntoView({ block: 'nearest' });
  } catch (err) {
    sound.playHit();
    const msg = `Erro inesperado ao abrir Co-op: ${err instanceof Error ? err.message : String(err)}`;
    setCoopMenuStatus(msg, true);
    showBanner(world, 'CO-OP INDISPONÍVEL', msg, '#ff8a65');
    updateMenuUI();
  } finally {
    if (btnCoopHostToggle) btnCoopHostToggle.disabled = false;
  }
});

btnCoopGuestLeave?.addEventListener('click', () => {
  sound.playCoinDrop();
  goToLogin('Você saiu da campanha Co-op.');
});

btnCoopCopyCode?.addEventListener('click', async () => {
  if (!coopState.roomCode) return;
  try {
    await navigator.clipboard?.writeText(coopState.roomCode);
    if (btnCoopCopyCode) {
      btnCoopCopyCode.textContent = 'COPIADO!';
      setTimeout(() => {
        if (btnCoopCopyCode) btnCoopCopyCode.textContent = 'COPIAR';
      }, 1500);
    }
    sound.playCoinPickup();
  } catch {
    sound.playCoinDrop();
  }
});

// Prevent clicks/taps on the Chat/Mic rail and Chat panel from moving the Monarch on the canvas
coopQuickRail?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  resumeRemoteCoopAudio();
});
coopChatPanel?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  resumeRemoteCoopAudio();
});

// Gameplay Co-op Quick Rail (Chat Bubble + Microphone directly below Menu button)
btnCoopChat?.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.unlock();
  resumeRemoteCoopAudio();
  setCoopChatOpen(!coopState.chatOpen);
  if (coopState.chatOpen) {
    sound.playCoinDrop();
    setTimeout(() => coopChatInput?.focus(), 40);
  } else {
    canvas.focus();
  }
});

coopChatOpenRoom?.addEventListener('click', async (e) => {
  e.stopPropagation();
  sound.unlock();
  resumeRemoteCoopAudio();
  if (coopState.active) return;
  if (coopChatOpenRoom) {
    coopChatOpenRoom.disabled = true;
    coopChatOpenRoom.textContent = '...';
  }
  const showChatSysMsg = (text: string, isErr = false) => {
    if (!coopChatMessages) return;
    coopChatMessages.innerHTML = `<div class="chat-msg-sys" style="color:${isErr ? '#ff9ea8' : '#ffe58a'};">${escapeHtml(text)}</div>`;
  };
  showChatSysMsg('Gerando código Co-op...');
  try {
    const res = await hostOpenCoopRoom(world, (step) => showChatSysMsg(step));
    if (res.ok && res.code) {
      sound.playHorn(false);
      showBanner(
        world,
        `CO-OP ABERTO · CÓDIGO ${res.code}`,
        'Compartilhe este código para até 4 jogadores conversarem e jogarem juntos!',
        '#6fe87b'
      );
      updateCoopUI();
    } else {
      sound.playHit();
      const errMsg = res.error ?? 'Conecte sua conta Google para abrir Co-op.';
      showChatSysMsg(`Erro: ${errMsg}`, true);
      showBanner(world, 'CO-OP ONLINE', errMsg, '#ff8a65');
    }
  } catch (err) {
    sound.playHit();
    const msg = err instanceof Error ? err.message : String(err);
    showChatSysMsg(`Erro: ${msg}`, true);
    showBanner(world, 'CO-OP ONLINE', msg, '#ff8a65');
  } finally {
    if (coopChatOpenRoom) {
      coopChatOpenRoom.disabled = false;
      coopChatOpenRoom.textContent = '+ CO-OP';
    }
  }
});

coopChatClose?.addEventListener('click', (e) => {
  e.stopPropagation();
  setCoopChatOpen(false);
  canvas.focus();
});

coopChatForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!coopChatInput) return;
  const txt = coopChatInput.value.trim();
  if (!txt) return;
  coopChatInput.value = '';
  const res = await sendCoopChatMessage(txt);
  if (res.ok) {
    sound.playCoinDrop();
    if (coopChatMessages) coopChatMessages.scrollTop = coopChatMessages.scrollHeight;
  } else if (res.error) {
    sound.playHit();
    showBanner(world, 'CHAT CO-OP', res.error, '#ff8a65');
  }
  coopChatInput.focus();
});

btnCoopMic?.addEventListener('click', async (e) => {
  e.stopPropagation();
  sound.unlock();
  resumeRemoteCoopAudio();
  const res = await toggleCoopMicrophone();
  if (res.ok) {
    sound.playCoinPickup();
    showBanner(
      world,
      res.micOn ? 'MICROFONE LIGADO' : 'MICROFONE MUTADO',
      res.micOn
        ? res.inRoom
          ? 'Sua voz está sendo transmitida em tempo real para a sala Co-op!'
          : 'Microfone aberto! Abra o Co-op (+ CO-OP ou Menu ☰) para conversar com até 4 jogadores.'
        : 'Microfone desligado.',
      res.micOn ? '#6fe87b' : '#9bb7d0'
    );
  } else {
    sound.playHit();
    showBanner(world, 'MICROFONE', res.error ?? 'Não foi possível abrir o microfone.', '#ff8a65');
  }
});

// Co-op Join by Code Modal listeners
btnCoopJoinCancel?.addEventListener('click', () => {
  closeJoinCoopModal();
  canvas.focus();
});

coopJoinModal?.addEventListener('click', (e) => {
  if (e.target === coopJoinModal) closeJoinCoopModal();
});

async function submitCoopJoinCode(): Promise<void> {
  if (!coopJoinCodeInput || !btnCoopJoinGo) return;
  const raw = coopJoinCodeInput.value.trim();
  btnCoopJoinGo.disabled = true;
  if (coopJoinStatus) coopJoinStatus.textContent = 'Verificando sala...';
  const res = await validateCoopJoinCode(raw);
  btnCoopJoinGo.disabled = false;
  if (!res.ok || !res.code) {
    sound.playHit();
    if (coopJoinStatus) coopJoinStatus.textContent = res.error ?? 'Código inválido.';
    return;
  }
  closeJoinCoopModal();
  if (res.roomType === 'clash') {
    startClashCustomization('clash_guest', res.code);
  } else {
    startCoopCharCustomization(res.code);
  }
}

btnCoopJoinGo?.addEventListener('click', () => {
  void submitCoopJoinCode();
});

coopJoinCodeInput?.addEventListener('keydown', (e) => {
  if (e.code === 'Enter') {
    e.preventDefault();
    void submitCoopJoinCode();
  } else if (e.code === 'Escape') {
    e.preventDefault();
    closeJoinCoopModal();
  }
});

// Community Report & Ban Modal listeners
coopReportReasons?.querySelectorAll<HTMLButtonElement>('.pixel-reason-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const r = btn.dataset.reason as CommunityReportReason | undefined;
    if (!r) return;
    selectedReportReason = r;
    coopReportReasons.querySelectorAll<HTMLButtonElement>('.pixel-reason-btn').forEach((other) => {
      other.classList.toggle('selected', other === btn);
    });
    sound.playCoinDrop();
  });
});

btnCoopReportCancel?.addEventListener('click', () => {
  closeReportModal();
});

coopReportModal?.addEventListener('click', (e) => {
  if (e.target === coopReportModal) closeReportModal();
});

btnCoopReportConfirm?.addEventListener('click', async () => {
  if (!reportTargetMember || !btnCoopReportConfirm) return;
  btnCoopReportConfirm.disabled = true;
  if (coopReportStatus) coopReportStatus.textContent = 'Registrando denúncia e banindo jogador...';
  const res = await reportAndBanCoopPlayer(
    reportTargetMember,
    selectedReportReason,
    coopReportDetails?.value ?? '',
    world
  );
  btnCoopReportConfirm.disabled = false;
  if (!res.ok) {
    sound.playHit();
    if (coopReportStatus) coopReportStatus.textContent = res.error ?? 'Falha ao enviar denúncia.';
    return;
  }
  const reportedName = reportTargetMember.displayName;
  closeReportModal();
  sound.playHit();
  showBanner(
    world,
    'DENÚNCIA REGISTRADA & BAN APLICADO',
    `${reportedName} foi banido da comunidade até análise de guillermes.mozzer@gmail.com.`,
    '#ff8a65'
  );
  updateMenuUI();
});

// Admin Dashboard Tab Switchers
adminTabPlayers?.addEventListener('click', () => {
  setAdminTab('players');
  sound.playCoinDrop();
});
adminTabBans?.addEventListener('click', () => {
  setAdminTab('bans');
  sound.playCoinDrop();
});

btnFullscreen?.addEventListener('click', () => {
  void toggleFullscreen();
});
btnFullscreenQuick?.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.unlock();
  sound.playCoinDrop();
  void toggleFullscreen();
});

btnExport?.addEventListener('click', () => {
  if (world.mode === 'playing' || world.mode === 'paused' || world.mode === 'world_map') {
    saveCampaign(world);
  }
  const json = exportAllSavesJson();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'corona-saves-backup.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  sound.playBuildComplete();
  setMenuOpen(false);
  if (world.mode === 'playing') {
    showBanner(world, 'BACKUP EXPORTADO!', 'Arquivo corona-saves-backup.json salvo!', '#7ef5ff');
  }
});

btnImport?.addEventListener('click', () => {
  importFileInput?.click();
});

importFileInput?.addEventListener('change', () => {
  const file = importFileInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const imported = importAllSavesJson(String(reader.result ?? ''));
    importFileInput.value = '';
    setMenuOpen(false);
    if (imported > 0) {
      sound.playHorn(false);
      openSlotManager();
    } else {
      sound.playHit();
    }
  };
  reader.readAsText(file);
});

// Google First-Login Gate, Sign-out, and Admin Dashboard handlers
btnGoogleSignin?.addEventListener('click', () => {
  sound.unlock();
  sound.playCoinPickup();
  if (referralCodeInput) {
    setPendingFriendCodeInput(referralCodeInput.value);
  }
  void signInWithGoogleAccount();
});

btnGuestFallback?.addEventListener('click', () => {
  sound.unlock();
  sound.playCoinPickup();
  enableLocalGuestFallback();
});

btnAdmin?.addEventListener('click', () => {
  void openAdminDashboard();
});

adminRefresh?.addEventListener('click', () => {
  void openAdminDashboard();
});

adminClose?.addEventListener('click', () => {
  closeAdminDashboard();
});

adminModal?.addEventListener('click', (e) => {
  if (e.target === adminModal) closeAdminDashboard();
});

btnSignout?.addEventListener('click', () => {
  setMenuOpen(false);
  const prevWorld = world;
  goToLogin();
  void signOutGoogleAccount(prevWorld);
});

// Auto-save whenever the user closes the tab, refreshes, or minimizes on mobile!
function autoSaveActiveCampaign(): void {
  if (
    coopState.role !== 'guest' &&
    world.crest.locked &&
    (world.mode === 'playing' || world.mode === 'paused' || world.mode === 'world_map')
  ) {
    saveCampaign(world);
  }
  void flushCloudTelemetry(world, 'offline');
}
window.addEventListener('pagehide', autoSaveActiveCampaign);
window.addEventListener('beforeunload', autoSaveActiveCampaign);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    autoSaveActiveCampaign();
  } else if (document.visibilityState === 'visible') {
    if (canAutoGrantOnReturn()) {
      completeFeedbackClaim();
    }
    if (world.mode === 'playing') {
      void flushCloudTelemetry(world, 'playing');
    }
  }
});
window.addEventListener('focus', () => {
  if (canAutoGrantOnReturn()) {
    completeFeedbackClaim();
  }
});

document.addEventListener('fullscreenchange', () => {
  updateMenuUI();
  setTimeout(fitCanvas, 50);
});
document.addEventListener('webkitfullscreenchange', () => {
  updateMenuUI();
  setTimeout(fitCanvas, 50);
});

// Fullscreen-masked Top Focus Input Bar (Monarch Name & Crest Hexadecimal Colors)
function parseHexColor(raw: string): string | null {
  const clean = raw.trim().replace(/^#+/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return `#${clean}`;
  if (/^[0-9A-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  return null;
}

function openFocusInput(mode: Exclude<FocusInputMode, null>): void {
  if (!focusInputOverlay || !focusTextInput) return;
  focusInputMode = mode;
  const isHex = mode === 'hex_bg' || mode === 'hex_fg';
  const isCode = mode === 'coop_code' || mode === 'clash_code';
  const isEn = getLanguage() === 'en';

  if (focusColorSwatch) {
    focusColorSwatch.classList.toggle('visible', isHex);
  }
  if (isHex) {
    const curHex = (mode === 'hex_bg' ? world.crest.primaryColor : world.crest.secondaryColor).toUpperCase();
    focusTextInput.maxLength = 7;
    focusTextInput.placeholder = '#9E232E';
    focusTextInput.value = curHex;
    if (focusColorSwatch) focusColorSwatch.style.background = curHex;
  } else if (isCode) {
    focusTextInput.maxLength = 6;
    focusTextInput.placeholder = mode === 'clash_code' ? 'CÓDIGO VALHALLA (6 LETRAS)...' : 'CÓDIGO CO-OP (6 LETRAS)...';
    focusTextInput.value = '';
  } else if (mode === 'voice_channel_name') {
    focusTextInput.maxLength = 20;
    focusTextInput.placeholder = 'Nome do canal (ex: Facção Thor)...';
    focusTextInput.value = '';
  } else {
    focusTextInput.maxLength = 16;
    focusTextInput.placeholder = isEn ? 'Enter your name...' : 'Digite seu nome...';
    focusTextInput.value = world.appearance.name;
  }

  focusInputOverlay.classList.add('open');
  sound.playCoinDrop();
  focusTextInput.focus();
  try {
    const len = focusTextInput.value.length;
    focusTextInput.setSelectionRange(len, len);
  } catch {
    // Ignore selection errors on mobile browsers
  }
}

async function submitFocusCodeOrChannel(mode: Exclude<FocusInputMode, null>, rawVal: string): Promise<void> {
  if (mode === 'voice_channel_name') {
    const res = await hostCreateVoiceChannel(rawVal);
    if (!res.ok) {
      sound.playHit();
      showBanner(world, 'CANAL DE VOZ', res.error ?? 'Não foi possível criar o canal.', '#ff6b78');
    } else {
      sound.playCoinPickup();
    }
    return;
  }

  if (mode === 'coop_code' || mode === 'clash_code') {
    const code = rawVal.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length < 4) {
      sound.playHit();
      showBanner(world, 'CÓDIGO INVÁLIDO', 'Digite o código de 6 letras fornecido pelo Host.', '#ff6b78');
      return;
    }
    const res = await validateCoopJoinCode(code);
    if (!res.ok || !res.code) {
      sound.playHit();
      showBanner(world, 'SALA NÃO ENCONTRADA', res.error ?? 'Verifique o código e tente novamente.', '#ff6b78');
      return;
    }
    if (res.roomType === 'clash' || mode === 'clash_code') {
      startClashCustomization('clash_guest', res.code);
    } else {
      startCoopCharCustomization(res.code);
    }
  }
}

function closeFocusInput(confirmSubmit = true): void {
  if (!focusInputOverlay) return;
  const prevMode = focusInputMode;
  const currentValue = focusTextInput?.value ?? '';
  const wasOpen = prevMode !== null || focusInputOverlay.classList.contains('open');
  focusInputMode = null;
  focusInputOverlay.classList.remove('open');
  focusTextInput?.blur();
  if (wasOpen && confirmSubmit) {
    sound.playCoinPickup();
    if (prevMode === 'coop_code' || prevMode === 'clash_code' || prevMode === 'voice_channel_name') {
      void submitFocusCodeOrChannel(prevMode, currentValue);
    }
  }
  if (wasOpen) {
    canvas.focus();
  }
}

focusTextInput?.addEventListener('input', () => {
  if (focusInputMode === 'name') {
    world.appearance.name = focusTextInput.value.slice(0, 16);
  } else if (focusInputMode === 'coop_code' || focusInputMode === 'clash_code') {
    focusTextInput.value = focusTextInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  } else if (focusInputMode === 'hex_bg' || focusInputMode === 'hex_fg') {
    const parsed = parseHexColor(focusTextInput.value);
    if (parsed) {
      if (focusColorSwatch) focusColorSwatch.style.background = parsed;
      if (focusInputMode === 'hex_bg') {
        world.crest.primaryColor = parsed;
      } else {
        world.crest.secondaryColor = parsed;
      }
    }
  }
});

focusTextInput?.addEventListener('keydown', (e) => {
  if (e.code === 'Enter') {
    e.preventDefault();
    closeFocusInput(true);
  } else if (e.code === 'Escape') {
    e.preventDefault();
    closeFocusInput(false);
  }
});

focusConfirmBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  closeFocusInput(true);
});

focusInputOverlay?.addEventListener('pointerdown', (e) => {
  if (e.target === focusInputOverlay) {
    e.preventDefault();
    const isPromptAction =
      focusInputMode === 'coop_code' ||
      focusInputMode === 'clash_code' ||
      focusInputMode === 'voice_channel_name';
    closeFocusInput(!isPromptAction);
  }
});

canvas.addEventListener('click', () => {
  if (focusInputMode !== null && focusTextInput && document.activeElement !== focusTextInput) {
    focusTextInput.focus();
  }
});

function syncFocusInputOverlay(): void {
  if (focusInputMode === null) return;
  const validMode =
    (focusInputMode === 'name' && world.mode === 'char_select') ||
    ((focusInputMode === 'hex_bg' || focusInputMode === 'hex_fg') && world.mode === 'crest_select') ||
    ((focusInputMode === 'coop_code' || focusInputMode === 'clash_code') && world.mode === 'login') ||
    (focusInputMode === 'voice_channel_name' && (world.mode === 'playing' || world.mode === 'valhalla_lobby'));
  if (!validMode || menuOpen || adminOpen) {
    closeFocusInput(false);
  }
}

// Unlock remote teammate voice playback automatically on any tap/click/key press
window.addEventListener('pointerdown', () => resumeRemoteCoopAudio(), { passive: true });
window.addEventListener('touchstart', () => resumeRemoteCoopAudio(), { passive: true });

// =========================================================================
// KEYBOARD CONTROLS (with Double-Tap Arrow/A/D Sprint & ESC handling)
// =========================================================================
window.addEventListener('keydown', (e) => {
  resumeRemoteCoopAudio();
  const activeTag = (document.activeElement?.tagName ?? '').toUpperCase();
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
    return;
  }
  const code = e.code;
  if (
    code === 'ArrowLeft' ||
    code === 'ArrowRight' ||
    code === 'ArrowDown' ||
    code === 'ArrowUp' ||
    code === 'Space'
  ) {
    e.preventDefault();
  }

  sound.unlock();

  if (world.warehousePlacement?.active) {
    if (code === 'Escape') {
      exitWarehousePlacement(true);
      return;
    }
    if (code === 'Enter' || code === 'Space') {
      confirmWarehousePlacement();
      return;
    }
    if (code === 'KeyA' || code === 'ArrowLeft') {
      kbLeft = true;
      return;
    }
    if (code === 'KeyD' || code === 'ArrowRight') {
      kbRight = true;
      return;
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      kbShift = true;
      return;
    }
    if (code === 'KeyH') {
      summonOrDismissSpiritAdvisor(world);
      return;
    }
    return;
  }

  if (renderer.horizonAdjustActive) {
    if (code === 'Escape' || code === 'Enter') {
      finishHorizonAdjust();
      return;
    }
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      const curRatio = getGroundScreenY(world.viewWidth, world.viewHeight) / Math.max(1, world.viewHeight);
      setCustomGroundRatio(world.viewWidth, world.viewHeight, curRatio + (code === 'ArrowUp' ? -0.02 : 0.02));
      updateMenuUI();
      return;
    }
    return;
  }

  if (code === 'Escape') {
    if (isFullscreenActive()) {
      return;
    }
    if (reportModalOpen) {
      closeReportModal();
      return;
    }
    if (clashModalOpen) {
      closeClashModeModal();
      return;
    }
    if (joinModalOpen) {
      closeJoinCoopModal();
      return;
    }
    if (adminOpen) {
      closeAdminDashboard();
      return;
    }
    if (referralModalOpen) {
      closeReferralModal();
      return;
    }
    if (jukeboxModalOpen) {
      closeJukeboxModal();
      return;
    }
    if (wikiController.isOpen()) {
      wikiController.close();
      return;
    }
    if (coopState.chatOpen) {
      setCoopChatOpen(false);
      return;
    }
    if (feedbackUi.open) {
      closeFeedbackPopup();
      sound.playCoinDrop();
      return;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (world.selectedVillagerId) {
      world.selectedVillagerId = null;
      return;
    }
    if (world.mode === 'slot_select') {
      renderer.pendingDeleteSlot = null;
      world.mode = 'login';
      updateMenuUI();
      return;
    }
    if (world.mode === 'horde_select') {
      world.mode = 'login';
      updateMenuUI();
      return;
    }
    if (world.mode === 'horde_playing' && world.horde) {
      if (world.horde.selectedTool || world.horde.selectedUnitId) {
        world.horde.selectedTool = null;
        world.horde.selectedUnitId = null;
      } else {
        setMenuOpen(true);
      }
      return;
    }
    if (world.mode === 'world_map') {
      world.mode = 'playing';
      world.worldMapContext = 'inspect';
      updateMenuUI();
      return;
    }
    if (world.touchCommandMode !== 'none') {
      world.touchCommandMode = 'none';
      return;
    }
    if (world.mode === 'playing' || world.mode === 'paused') {
      setMenuOpen(true);
    }
    return;
  }

  if (menuOpen || feedbackUi.open || adminOpen || joinModalOpen || clashModalOpen || reportModalOpen || referralModalOpen || jukeboxModalOpen || wikiController.isOpen()) return;

  if (world.mode === 'horde_playing' && world.horde) {
    const h = world.horde;
    if (code === 'Digit1') selectHordeTool(h, 'farmer');
    else if (code === 'Digit2') selectHordeTool(h, 'builder');
    else if (code === 'Digit3') selectHordeTool(h, 'archer');
    else if (code === 'Digit4') selectHordeTool(h, 'spearman');
    else if (code === 'Digit5') selectHordeTool(h, 'swordsman');
    else if (code === 'Digit6') selectHordeTool(h, 'wall');
    else if (code === 'KeyX') selectHordeTool(h, 'remove');
    else if (code === 'KeyU') upgradeSelectedHordeUnit(h);
    else if (code === 'KeyP') h.paused = !h.paused;
    else if (code === 'Space') {
      e.preventDefault();
      if (h.phase === 'prep' && !h.paused) callNextHordeWaveEarly(h);
    }
    return;
  }
  if (world.mode === 'horde_select') return;

  if (world.mode === 'login') {
    if (!isPlayerAuthorizedToPlay()) return;
    if (code === 'Space' || code === 'Enter') startNewCampaignFlow();
    return;
  }

  if (world.mode === 'char_select') {
    if (code === 'ArrowUp' || code === 'KeyW') renderer.charSelectFocusRow = cycle(renderer.charSelectFocusRow, 5, -1);
    else if (code === 'ArrowDown' || code === 'KeyS') renderer.charSelectFocusRow = cycle(renderer.charSelectFocusRow, 5, 1);
    else if (code === 'ArrowLeft' || code === 'KeyA') adjustCharOption(renderer.charSelectFocusRow, -1);
    else if (code === 'ArrowRight' || code === 'KeyD') adjustCharOption(renderer.charSelectFocusRow, 1);
    else if (code === 'Space' || code === 'Enter') void finishCoopJoinFromCharSelect();
    return;
  }

  if (world.mode === 'crest_select') {
    if (code === 'ArrowUp' || code === 'KeyW') renderer.crestSelectFocusRow = cycle(renderer.crestSelectFocusRow, 4, -1);
    else if (code === 'ArrowDown' || code === 'KeyS') renderer.crestSelectFocusRow = cycle(renderer.crestSelectFocusRow, 4, 1);
    else if (code === 'ArrowLeft' || code === 'KeyA') adjustCrestOption(renderer.crestSelectFocusRow, -1);
    else if (code === 'ArrowRight' || code === 'KeyD') adjustCrestOption(renderer.crestSelectFocusRow, 1);
    else if (code === 'Space' || code === 'Enter') void finishCrestSelection();
    return;
  }

  if (world.mode === 'gameover') {
    if (code === 'Space' || code === 'Enter') goToLogin();
    return;
  }

  if (code === 'KeyP') {
    togglePause();
    return;
  }

  const now = performance.now();
  if (code === 'KeyA' || code === 'ArrowLeft') {
    if (!e.repeat && !kbLeft) {
      input.leftJustPressed = true;
      if (world.activeCommand === 'none') {
        if (now - lastKbTapTime <= DOUBLE_TAP_MS && lastKbTapDir === -1) {
          kbDoubleSprintDir = -1;
        } else {
          kbDoubleSprintDir = 0;
        }
        lastKbTapTime = now;
        lastKbTapDir = -1;
      }
    }
    kbLeft = true;
  }
  if (code === 'KeyD' || code === 'ArrowRight') {
    if (!e.repeat && !kbRight) {
      input.rightJustPressed = true;
      if (world.activeCommand === 'none') {
        if (now - lastKbTapTime <= DOUBLE_TAP_MS && lastKbTapDir === 1) {
          kbDoubleSprintDir = 1;
        } else {
          kbDoubleSprintDir = 0;
        }
        lastKbTapTime = now;
        lastKbTapDir = 1;
      }
    }
    kbRight = true;
  }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    if (!e.repeat) input.powerJustPressed = true;
    kbShift = true;
  }
  if ((code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyF' || code === 'KeyQ') && !e.repeat) {
    input.weaponJustPressed = true;
  }
  if (code === 'KeyG' && !e.repeat) {
    input.elderJustPressed = true;
  }
  if (code === 'KeyS' || code === 'ArrowDown' || code === 'Space') {
    if (!kbDrop) {
      input.dropJustPressed = true;
      kbDropTargetKey = getPromptHoldKey(world.activePrompt);
    }
    kbDrop = true;
  }
  if ((code === 'ArrowUp' || code === 'KeyW') && !e.repeat) {
    if (!prioritizeNearestTask(world)) {
      withdrawFromBanker(world);
    }
  }
  if (code === 'KeyE' && !e.repeat) {
    withdrawFromBanker(world);
  }

  if (code === 'KeyZ') input.cmdZ = true;
  if (code === 'KeyX') input.cmdX = true;
  if (code === 'KeyC') input.cmdC = true;
  if (code === 'KeyV') input.cmdV = true;
  if (code === 'KeyB') input.cmdB = true;
});

window.addEventListener('keyup', (e) => {
  const code = e.code;
  if (code === 'KeyA' || code === 'ArrowLeft') {
    kbLeft = false;
    if (kbDoubleSprintDir === -1) kbDoubleSprintDir = 0;
  }
  if (code === 'KeyD' || code === 'ArrowRight') {
    kbRight = false;
    if (kbDoubleSprintDir === 1) kbDoubleSprintDir = 0;
  }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    kbShift = false;
    const m0 = world.monarchs[0];
    if (m0 && m0.mount === 'starter') m0.sprintBurstTimer = 0;
  }
  if (code === 'KeyS' || code === 'ArrowDown' || code === 'Space') {
    kbDrop = false;
    kbDropTargetKey = null;
  }
  if (code === 'KeyZ') input.cmdZ = false;
  if (code === 'KeyX') input.cmdX = false;
  if (code === 'KeyC') input.cmdC = false;
  if (code === 'KeyV') input.cmdV = false;
  if (code === 'KeyB') input.cmdB = false;
});

window.addEventListener('blur', clearMovementInputs);
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 120));

initPendingFriendCodeFromUrl();
updatePreLoginReferralUI();

let lastShownRedeemNotice: string | null = null;
subscribeReferrals(() => {
  updatePreLoginReferralUI();
  if (referralModalOpen) renderReferralModal();
  if (referralState.redeemNotice && referralState.redeemNotice !== lastShownRedeemNotice) {
    lastShownRedeemNotice = referralState.redeemNotice;
    showBanner(world, 'CÓDIGO DE AMIGO', referralState.redeemNotice, '#6fe87b');
  }
  updateMenuUI();
});

subscribeAuthCloud((state) => {
  void syncReferralProfileForUser(state.user);
  updateMenuUI();
});
subscribeCoop(() => {
  updateMenuUI();
});
setGuestForceExitHandler((reason) => {
  sound.playHit();
  goToLogin(reason);
});
initGoogleAuthCloud();

fitCanvas();
updateMenuUI();

const FIXED_DT = 1 / 60;
let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const delta = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  accumulator += delta;

  // Smooth animated Camera Zoom In / Zoom Out
  if (Math.abs(currentZoom - targetZoom) > 0.002) {
    currentZoom += (targetZoom - currentZoom) * Math.min(1, delta * 9.5);
    if (Math.abs(currentZoom - targetZoom) <= 0.002) currentZoom = targetZoom;
    fitCanvas();
  }

  input.left = kbLeft || ptrMoveSide === -1;
  input.right = kbRight || ptrMoveSide === 1;
  input.sprint =
    kbShift ||
    (kbDoubleSprintDir === -1 && kbLeft) ||
    (kbDoubleSprintDir === 1 && kbRight) ||
    (ptrSprint && ptrMoveSide !== 0);

  const typingFocusInput = focusInputMode !== null;

  while (accumulator >= FIXED_DT) {
    // Evaluate continuous hold-to-pay (touch/mouse hold on coin placeholder OR keyboard hold)
    let holdDropActive = false;
    if (world.mode === 'playing') {
      const curPrompt = world.activePrompt;
      const curKey = getPromptHoldKey(curPrompt);

      if (coinHoldMode === 'deposit') {
        const promptDone =
          !curPrompt ||
          (coinHoldTargetKey !== null && curKey !== coinHoldTargetKey) ||
          Boolean(curPrompt.blockedReason) ||
          (curPrompt.targetType !== 'banker' && curPrompt.paid + curPrompt.pending >= curPrompt.cost);
        if (promptDone) {
          coinHoldMode = 'none';
          coinHoldTargetKey = null;
        } else {
          holdDropActive = true;
        }
      } else if (coinHoldMode === 'withdraw') {
        if (!curPrompt || curPrompt.targetType !== 'banker') {
          coinHoldMode = 'none';
          coinHoldTargetKey = null;
        } else {
          bankWithdrawHoldTimer -= FIXED_DT;
          if (bankWithdrawHoldTimer <= 0) {
            bankWithdrawHoldTimer = 0.105;
            withdrawFromBanker(world);
          }
        }
      }

      if (kbDrop) {
        if (kbDropTargetKey !== null) {
          const kbPromptDone =
            !curPrompt ||
            curKey !== kbDropTargetKey ||
            Boolean(curPrompt.blockedReason) ||
            (curPrompt.targetType !== 'banker' && curPrompt.paid + curPrompt.pending >= curPrompt.cost);
          if (!kbPromptDone) {
            holdDropActive = true;
          }
        } else {
          holdDropActive = true;
        }
      }
    }
    input.drop = holdDropActive;
    if (world.warehousePlacement?.active) {
      // Builder Mode: game stays PAUSED & Monarch stays paralyzed at the central kingdom
      // while the player pans freely and rapidly across the entire island!
      world.elapsed += FIXED_DT;
      const wp = world.warehousePlacement;
      const dir = builderPanDir !== 0 ? builderPanDir : kbRight && !kbLeft ? 1 : kbLeft && !kbRight ? -1 : 0;
      if (dir !== 0) {
        const panSpeed = kbShift ? 740 : 460;
        wp.cameraX = clampBuilderCameraX(wp.cameraX + dir * panSpeed * FIXED_DT);
        const vw = Math.max(200, world.viewWidth || 480);
        wp.cursorX = Math.max(20, Math.min(getWorldWidth(world) - 20, Math.round(wp.cameraX + vw / 2)));
        if (wp.spiritMessage) {
          wp.spiritMessage = getBuilderModeSpiritMessage(world);
        }
      }
    } else if ((feedbackUi.open || adminOpen) && world.mode === 'playing' && !coopState.active) {
      world.elapsed += FIXED_DT;
    } else if ((typingFocusInput || pendingCoopJoinCode) && (world.mode === 'char_select' || world.mode === 'crest_select')) {
      // Keep character/crest preview smoothly animated while customizing
      world.elapsed += FIXED_DT;
      if (world.monarchs[0]) world.monarchs[0].animTime += FIXED_DT * 8;
    } else if (
      coopState.active &&
      coopState.role === 'guest' &&
      (world.mode === 'playing' || world.mode === 'valhalla_lobby')
    ) {
      // Guest client: sync authoritative Host world & send local inputs (both Valhalla Hall & Playing!)
      const wasNight = world.isNight;
      const prevMode = world.mode;
      world = guestSyncCoopFrame(world, input);
      if (world.mode !== prevMode) {
        fitCanvas();
        updateMenuUI();
        updateCoopUI();
      }
      if (world.mode === 'playing') {
        sound.setNightMood(world.isNight);
        if (!wasNight && world.isNight) {
          sound.advanceToNextTrack();
        }
        const localM = world.monarchs.find((m) => m.playerUid === authCloudState.user?.uid);
        if (localM) {
          world.activePrompt = computeActivePrompt(world, localM);
        }
        tickCloudTelemetry(FIXED_DT, world);
      }
    } else if (world.mode === 'horde_playing' && world.horde) {
      world.elapsed += FIXED_DT;
      if (!menuOpen && !jukeboxModalOpen && !wikiController.isOpen()) {
        stepHorde(world.horde, FIXED_DT);
      }
    } else if (world.mode === 'horde_select') {
      world.elapsed += FIXED_DT;
    } else {
      const remoteInputs =
        coopState.active &&
        coopState.role === 'host' &&
        (world.mode === 'playing' || world.mode === 'valhalla_lobby')
          ? hostSyncCoopWorld(world)
          : undefined;
      stepWorld(world, input, FIXED_DT, remoteInputs);
      if (world.mode === 'playing') {
        deliverPendingFeedbackIfPlaying();
        tickCloudTelemetry(FIXED_DT, world);
        if (tickFeedbackTimer(FIXED_DT, !menuOpen && !world.tutorial?.active)) {
          clearMovementInputs();
          sound.playCoinPickup();
        }
      }
    }
    input.dropJustPressed = false;
    input.leftJustPressed = false;
    input.rightJustPressed = false;
    input.powerJustPressed = false;
    input.weaponJustPressed = false;
    input.elderJustPressed = false;
    accumulator -= FIXED_DT;
  }

  renderer.render(ctx!, world);
  syncFocusInputOverlay();
  if (btnMenu) {
    const hudAlpha = world.mode === 'playing' ? getSeasonTransitionHudAlpha(world.seasonTransition) : 1;
    btnMenu.style.opacity = hudAlpha < 0.995 ? hudAlpha.toFixed(2) : '';
    btnMenu.style.pointerEvents = hudAlpha < 0.15 ? 'none' : '';
    if (btnFullscreenQuick) {
      btnFullscreenQuick.style.opacity = hudAlpha < 0.995 ? hudAlpha.toFixed(2) : '';
      btnFullscreenQuick.style.pointerEvents = hudAlpha < 0.15 ? 'none' : '';
    }
    if (coopQuickRail) {
      coopQuickRail.style.opacity = hudAlpha < 0.995 ? hudAlpha.toFixed(2) : '';
      coopQuickRail.style.pointerEvents = hudAlpha < 0.15 ? 'none' : '';
    }
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
