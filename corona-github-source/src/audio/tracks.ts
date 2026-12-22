export type LeadInstrument =
  | 'lyre'
  | 'harp'
  | 'flute'
  | 'celesta'
  | 'lute'
  | 'tagelharpa'
  | 'horn_soft'
  | 'chip_lead'
  | 'chip_guitar'
  | 'chip_acoustic'
  | 'chip_strings';

export type PercHit =
  | 'kick'
  | 'rim'
  | 'shaker'
  | 'kick16'
  | 'snare16'
  | 'hihat16'
  | 'crash16'
  | 'tamb16';

export interface MusicTrack {
  id: string;
  number: number;
  title: string;
  mood: string;
  subtitle: string;
  accentColor: string;
  stepMs: number;
  leadVoice: LeadInstrument;
  harmonyVoice: LeadInstrument;
  filterDayHz: number;
  filterNightHz: number;
  leadGain: number;
  harmonyGain: number;
  droneGain: number;
  /** Enables crisp 16-bit SNES/Mega Drive chiptune routing & synthesis */
  is16Bit?: boolean;
  /** Note pool for daytime */
  scaleDay: number[];
  /** Slightly darker nocturnal variation */
  scaleNight: number[];
  /** Bass/drone root notes in Hz */
  bassPoolDay: number[];
  bassPoolNight: number[];
  /** Melody line (indexes into scaleDay/scaleNight, null = rest) */
  lead: (number | null)[];
  /** Optional per-step duration in steps for lead notes */
  leadDur?: (number | null)[];
  /** Counter-melody / riff / arpeggio accompaniment */
  harmony: (number | null)[];
  /** Optional per-step duration in steps for harmony notes */
  harmonyDur?: (number | null)[];
  /** Bass/drone progression (indexes into bassPool, null = hold/rest) */
  bass: (number | null)[];
  /** Optional per-step duration in steps for 16-bit bass notes */
  bassDur?: (number | null)[];
  /** Optional polyphonic chord / power-chord layer (arrays of scale indices) */
  chordLayer?: (number[] | null)[];
  /** Optional per-step duration in steps for chordLayer */
  chordDur?: (number | null)[];
  /** Optional voice for chordLayer */
  chordVoice?: LeadInstrument;
  /** Optional gain for chordLayer */
  chordGain?: number;
  /** Optional percussion layer (single hit or simultaneous hits) */
  perc?: (PercHit | PercHit[] | null)[];
}

/**
 * 10 original Nordic pixel-art compositions in the signature Corona — Sagas do Norte style.
 * Each track features a 32-step A/B phrase structure, modal Nordic scales, warm acoustic timbres,
 * and tailored day/night harmonic shading.
 */
export const MUSIC_TRACKS: MusicTrack[] = [
  {
    id: 'aurora_dorian',
    number: 1,
    title: 'Alvorada do Fiorde',
    mood: 'Clássica',
    subtitle: 'Tema original expandido: lira dourada e quintas nórdicas em Ré Dórico',
    accentColor: '#efc462',
    stepMs: 680,
    leadVoice: 'lyre',
    harmonyVoice: 'harp',
    filterDayHz: 940,
    filterNightHz: 560,
    leadGain: 0.044,
    harmonyGain: 0.022,
    droneGain: 0.032,
    // D3 E3 F3 G3 A3 B3 C4 D4 E4 F4 G4 A4 (D Dorian)
    scaleDay: [146.83, 164.81, 174.61, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0],
    // D3 E3 F3 G3 A3 Bb3 C4 D4 E4 F4 G4 A4 (D Aeolian)
    scaleNight: [146.83, 164.81, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0],
    bassPoolDay: [73.42, 87.31, 98.0, 110.0, 65.41], // D2, F2, G2, A2, C2
    bassPoolNight: [73.42, 87.31, 98.0, 110.0, 58.27], // D2, F2, G2, A2, Bb1
    lead: [
      // Phrase A (signature motif)
      0, 4, 7, 4, 6, 8, 7, 2,
      4, null, 7, 9, 8, 7, 4, null,
      // Phrase B (soaring answer)
      7, 9, 11, 9, 8, 7, 6, 4,
      5, 7, 8, 6, 4, 2, 0, null,
    ],
    harmony: [
      null, null, 4, null, null, 4, null, null,
      2, null, 4, null, 6, null, 2, 4,
      null, 4, 7, null, 4, null, 2, null,
      3, null, 4, null, 2, null, 4, null,
    ],
    bass: [
      0, null, null, null, 4, null, null, null,
      1, null, null, null, 3, null, null, null,
      2, null, null, null, 0, null, null, null,
      4, null, null, null, 0, null, null, null,
    ],
  },
  {
    id: 'fjord_mist',
    number: 2,
    title: 'Névoa de Álfheim',
    mood: 'Mística',
    subtitle: 'Flauta de madeira nórdica e sinos de névoa sobre o fiorde ao amanhecer',
    accentColor: '#7cf7ff',
    stepMs: 740,
    leadVoice: 'flute',
    harmonyVoice: 'celesta',
    filterDayHz: 1120,
    filterNightHz: 720,
    leadGain: 0.036,
    harmonyGain: 0.022,
    droneGain: 0.028,
    // E3 F#3 G3 A3 B3 C4 D4 E4 F#4 G4 A4 B4 (E Aeolian)
    scaleDay: [164.81, 185.0, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 369.99, 392.0, 440.0, 493.88],
    scaleNight: [164.81, 174.61, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88],
    bassPoolDay: [82.41, 98.0, 110.0, 123.47, 73.42], // E2, G2, A2, B2, D2
    bassPoolNight: [82.41, 98.0, 110.0, 123.47, 65.41],
    lead: [
      7, null, 8, 9, null, 7, 4, null,
      6, 7, 9, 11, null, 9, 8, null,
      7, null, 9, 10, 11, null, 9, 7,
      6, 4, 2, null, 4, null, 7, null,
    ],
    harmony: [
      null, 4, null, null, 7, null, null, 4,
      null, 2, null, 6, null, null, 4, null,
      null, 4, null, 7, null, 9, null, 4,
      null, 2, null, 4, null, 7, null, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      4, null, null, null, 2, null, null, null,
      0, null, null, null, 3, null, null, null,
      4, null, null, null, 0, null, null, null,
    ],
  },
  {
    id: 'hearth_and_mead',
    number: 3,
    title: 'Brinde na Cervejaria',
    mood: 'Taverna',
    subtitle: 'Alaúde saltitante em compasso 6/8 e tambor leve ao calor da fogueira',
    accentColor: '#f5a647',
    stepMs: 360,
    leadVoice: 'lute',
    harmonyVoice: 'lyre',
    filterDayHz: 1240,
    filterNightHz: 860,
    leadGain: 0.044,
    harmonyGain: 0.022,
    droneGain: 0.026,
    // G3 A3 B3 C4 D4 E4 F4 G4 A4 B4 C5 D5 (G Mixolydian)
    scaleDay: [196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33],
    scaleNight: [196.0, 220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 466.16, 523.25, 587.33],
    bassPoolDay: [98.0, 87.31, 130.81, 146.83], // G2, F2, C3, D3
    bassPoolNight: [98.0, 87.31, 130.81, 146.83],
    lead: [
      // Lively 6/8 folk dance in 32 steps
      7, 4, 7, 8, 7, 6, 4, null,
      6, 4, 2, 4, 6, 7, 4, null,
      7, 8, 9, 11, 9, 8, 7, 6,
      8, 7, 6, 4, 2, 4, 7, null,
    ],
    harmony: [
      4, null, 2, null, 4, null, 0, null,
      2, null, 0, null, 2, null, 4, null,
      4, null, 6, null, 4, null, 2, null,
      3, null, 2, null, 0, null, 4, null,
    ],
    bass: [
      0, null, null, 3, null, null, 0, null,
      1, null, null, 2, null, null, 3, null,
      0, null, null, 2, null, null, 0, null,
      1, null, null, 3, null, null, 0, null,
    ],
    perc: [
      'kick', null, 'shaker', 'rim', null, 'shaker', 'kick', null,
      'kick', null, 'shaker', 'rim', null, 'shaker', 'rim', null,
      'kick', null, 'shaker', 'rim', null, 'shaker', 'kick', 'rim',
      'kick', null, 'shaker', 'rim', null, 'shaker', 'kick', null,
    ],
  },
  {
    id: 'drakkar_winds',
    number: 4,
    title: 'Ventos do Drakkar',
    mood: 'Aventura',
    subtitle: 'Tagelharpa vibrante e cadência de remos cortando os mares do norte',
    accentColor: '#5ce1e6',
    stepMs: 440,
    leadVoice: 'tagelharpa',
    harmonyVoice: 'harp',
    filterDayHz: 1080,
    filterNightHz: 700,
    leadGain: 0.036,
    harmonyGain: 0.025,
    droneGain: 0.03,
    // A3 B3 C4 D4 E4 F#4 G4 A4 B4 C5 D5 E5 (A Dorian)
    scaleDay: [220.0, 246.94, 261.63, 293.66, 329.63, 369.99, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25],
    scaleNight: [220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25],
    bassPoolDay: [110.0, 98.0, 146.83, 130.81, 82.41], // A2, G2, D3, C3, E2
    bassPoolNight: [110.0, 98.0, 146.83, 130.81, 82.41],
    lead: [
      0, null, 4, null, 6, 7, 6, 4,
      2, 4, 6, null, 4, null, null, null,
      7, null, 9, 10, 9, 7, 6, 4,
      5, 7, 6, 4, 2, 0, null, null,
    ],
    harmony: [
      0, 4, 7, 4, 0, 4, 7, 4,
      2, 6, 9, 6, 4, 7, 11, 7,
      0, 4, 7, 4, 2, 6, 9, 6,
      3, 7, 10, 7, 4, 2, 0, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      3, null, null, null, 4, null, null, null,
      0, null, null, null, 2, null, null, null,
      1, null, null, null, 0, null, null, null,
    ],
    perc: [
      'kick', null, null, 'rim', 'kick', null, 'shaker', null,
      'kick', null, null, 'rim', 'kick', null, 'rim', null,
      'kick', null, 'shaker', 'rim', 'kick', null, 'shaker', null,
      'kick', null, 'rim', null, 'kick', null, null, null,
    ],
  },
  {
    id: 'runes_of_ice',
    number: 5,
    title: 'Runas de Gelo',
    mood: 'Inverno',
    subtitle: 'Sinos cristalinos de celesta e harpa gelada sob a aurora boreal',
    accentColor: '#a8e8ff',
    stepMs: 780,
    leadVoice: 'celesta',
    harmonyVoice: 'harp',
    filterDayHz: 1450,
    filterNightHz: 1050,
    leadGain: 0.036,
    harmonyGain: 0.022,
    droneGain: 0.026,
    // F#3 A3 B3 C#4 E4 F#4 G#4 A4 B4 C#5 E5 F#5 (F# Minor / Pentatonic color)
    scaleDay: [185.0, 220.0, 246.94, 277.18, 329.63, 369.99, 415.3, 440.0, 493.88, 554.37, 659.25, 739.99],
    scaleNight: [185.0, 220.0, 246.94, 277.18, 329.63, 369.99, 415.3, 440.0, 493.88, 554.37, 659.25, 739.99],
    bassPoolDay: [92.5, 110.0, 123.47, 82.41], // F#2, A2, B2, E2
    bassPoolNight: [92.5, 110.0, 123.47, 82.41],
    lead: [
      5, null, 7, null, 9, null, 8, 7,
      5, null, 3, null, 4, null, null, null,
      9, null, 10, 11, null, 9, 8, 7,
      5, 4, 3, null, 5, null, null, null,
    ],
    harmony: [
      null, 3, null, 5, null, 7, null, null,
      null, 1, null, 3, null, 5, null, 3,
      null, 5, null, 7, null, 5, null, 3,
      null, 1, null, 4, null, 3, null, null,
    ],
    bass: [
      0, null, null, null, null, null, null, null,
      1, null, null, null, 3, null, null, null,
      2, null, null, null, 0, null, null, null,
      3, null, null, null, 0, null, null, null,
    ],
  },
  {
    id: 'valkyrie_vigil',
    number: 6,
    title: 'Vigília das Valquírias',
    mood: 'Heroica',
    subtitle: 'Trompas nórdicas nobres e marcha firme para defender as muralhas',
    accentColor: '#ff7d7d',
    stepMs: 490,
    leadVoice: 'horn_soft',
    harmonyVoice: 'lyre',
    filterDayHz: 960,
    filterNightHz: 680,
    leadGain: 0.038,
    harmonyGain: 0.025,
    droneGain: 0.034,
    // D3 E3 F3 G3 A3 Bb3 C4 D4 E4 F4 G4 A4 (D Minor)
    scaleDay: [146.83, 164.81, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0],
    scaleNight: [146.83, 164.81, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0],
    bassPoolDay: [73.42, 58.27, 65.41, 87.31, 110.0], // D2, Bb1, C2, F2, A2
    bassPoolNight: [73.42, 58.27, 65.41, 87.31, 110.0],
    lead: [
      0, null, 4, null, 5, 4, 2, null,
      4, null, 6, 7, 6, null, 4, null,
      7, null, 9, null, 11, 9, 7, 6,
      5, 4, 6, 4, 2, 0, null, null,
    ],
    harmony: [
      0, 4, 7, 4, 5, 2, 4, 2,
      2, 6, 9, 6, 4, 7, 4, 2,
      0, 4, 7, 9, 4, 7, 6, 4,
      5, 2, 6, 4, 0, 4, 7, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      2, null, null, null, 4, null, null, null,
      0, null, null, null, 3, null, null, null,
      1, null, 2, null, 0, null, null, null,
    ],
    perc: [
      'kick', null, 'rim', null, 'kick', null, 'kick', 'rim',
      'kick', null, 'rim', null, 'kick', 'shaker', 'rim', null,
      'kick', null, 'rim', null, 'kick', null, 'kick', 'rim',
      'kick', 'rim', 'kick', null, 'kick', null, null, null,
    ],
  },
  {
    id: 'skald_ballad',
    number: 7,
    title: 'Balada do Escaldo',
    mood: 'Serena',
    subtitle: 'Dueto poético de harpa e alaúde contando sagas antigas sob as estrelas',
    accentColor: '#c39bff',
    stepMs: 640,
    leadVoice: 'harp',
    harmonyVoice: 'lute',
    filterDayHz: 1020,
    filterNightHz: 680,
    leadGain: 0.044,
    harmonyGain: 0.024,
    droneGain: 0.028,
    // C3 D3 E3 F#3 G3 A3 B3 C4 D4 E4 G4 A4 (C Lydian / Am lyrical)
    scaleDay: [130.81, 146.83, 164.81, 185.0, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 392.0, 440.0],
    scaleNight: [130.81, 146.83, 164.81, 174.61, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 392.0, 440.0],
    bassPoolDay: [110.0, 65.41, 98.0, 73.42, 82.41], // A2, C2, G2, D2, E2
    bassPoolNight: [110.0, 65.41, 98.0, 73.42, 82.41],
    lead: [
      5, 7, 9, null, 10, 9, 8, 7,
      5, null, 4, 5, 7, null, null, null,
      9, 10, 11, null, 10, 9, 7, 5,
      6, 7, 8, 6, 5, null, null, null,
    ],
    harmony: [
      2, null, 5, null, 4, null, 2, null,
      0, null, 2, null, 4, 2, 0, null,
      4, null, 7, null, 5, null, 4, null,
      2, null, 4, null, 2, 5, null, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      2, null, null, null, 3, null, null, null,
      0, null, null, null, 4, null, null, null,
      3, null, 2, null, 0, null, null, null,
    ],
  },
  {
    id: 'amber_harvest',
    number: 8,
    title: 'Colheita de Âmbar',
    mood: 'Outono',
    subtitle: 'Flauta acolhedora e arpejos quentes de outono nas fazendas do vale',
    accentColor: '#e89d54',
    stepMs: 560,
    leadVoice: 'flute',
    harmonyVoice: 'lute',
    filterDayHz: 980,
    filterNightHz: 650,
    leadGain: 0.036,
    harmonyGain: 0.025,
    droneGain: 0.028,
    // F3 G3 Ab3 Bb3 C4 D4 Eb4 F4 G4 Ab4 Bb4 C5 (F Dorian)
    scaleDay: [174.61, 196.0, 207.65, 233.08, 261.63, 293.66, 311.13, 349.23, 392.0, 415.3, 466.16, 523.25],
    scaleNight: [174.61, 196.0, 207.65, 233.08, 261.63, 277.18, 311.13, 349.23, 392.0, 415.3, 466.16, 523.25],
    bassPoolDay: [87.31, 77.78, 116.54, 130.81], // F2, Eb2, Bb2, C3
    bassPoolNight: [87.31, 77.78, 116.54, 130.81],
    lead: [
      4, 6, 7, null, 8, 7, 6, 4,
      5, 7, 6, 4, 2, null, null, null,
      7, 8, 10, 11, 10, 8, 7, 6,
      4, 5, 7, 6, 4, null, null, null,
    ],
    harmony: [
      0, 4, 2, 4, 6, 4, 2, 4,
      3, 5, 7, 5, 2, 4, 0, null,
      0, 4, 7, 4, 3, 6, 8, 6,
      2, 4, 6, 4, 0, 4, 7, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      2, null, null, null, 3, null, null, null,
      0, null, null, null, 2, null, null, null,
      1, null, null, null, 0, null, null, null,
    ],
    perc: [
      'kick', null, null, 'shaker', null, null, 'rim', null,
      'kick', null, null, 'shaker', null, null, 'shaker', null,
      'kick', null, null, 'shaker', null, null, 'rim', null,
      'kick', null, 'shaker', null, 'rim', null, null, null,
    ],
  },
  {
    id: 'blood_moon_omen',
    number: 9,
    title: 'Presságio da Lua de Sangue',
    mood: 'Sombria',
    subtitle: 'Escala frígia misteriosa, arco tenso e pulsação grave antes da invasão',
    accentColor: '#e05a6d',
    stepMs: 520,
    leadVoice: 'tagelharpa',
    harmonyVoice: 'celesta',
    filterDayHz: 760,
    filterNightHz: 520,
    leadGain: 0.036,
    harmonyGain: 0.02,
    droneGain: 0.036,
    // D3 Eb3 F3 G3 A3 Bb3 C4 D4 Eb4 F4 G4 A4 (D Phrygian)
    scaleDay: [146.83, 155.56, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66, 311.13, 349.23, 392.0, 440.0],
    scaleNight: [146.83, 155.56, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66, 311.13, 349.23, 392.0, 440.0],
    bassPoolDay: [73.42, 77.78, 65.41, 58.27], // D2, Eb2, C2, Bb1
    bassPoolNight: [73.42, 77.78, 65.41, 58.27],
    lead: [
      0, null, 1, null, 0, null, 4, 5,
      4, null, 2, 1, 0, null, null, null,
      7, null, 8, 7, 5, 4, 5, 4,
      2, 1, 0, null, 1, 0, null, null,
    ],
    harmony: [
      null, null, 7, null, null, 8, null, null,
      null, 7, null, null, null, 4, null, null,
      null, 11, null, 8, null, 7, null, null,
      null, 8, null, 7, null, null, 4, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      2, null, null, null, 0, null, null, null,
      3, null, null, null, 1, null, null, null,
      2, null, 1, null, 0, null, null, null,
    ],
    perc: [
      'kick', null, null, null, 'kick', null, 'rim', null,
      'kick', null, null, 'shaker', 'kick', null, null, null,
      'kick', null, 'rim', null, 'kick', null, 'kick', null,
      'kick', null, 'rim', null, 'kick', null, null, null,
    ],
  },
  {
    id: 'hall_of_kings',
    number: 10,
    title: 'Salão dos Reis',
    mood: 'Majestosa',
    subtitle: 'Coroação real em Ré Maior: harpa dourada, trompas e glória do Norte',
    accentColor: '#ffe58a',
    stepMs: 540,
    leadVoice: 'horn_soft',
    harmonyVoice: 'harp',
    filterDayHz: 1180,
    filterNightHz: 820,
    leadGain: 0.038,
    harmonyGain: 0.026,
    droneGain: 0.032,
    // D3 E3 F#3 G3 A3 B3 C#4 D4 E4 F#4 G4 A4 (D Major)
    scaleDay: [146.83, 164.81, 185.0, 196.0, 220.0, 246.94, 277.18, 293.66, 329.63, 369.99, 392.0, 440.0],
    // D Mixolydian subtle royal evening warmth
    scaleNight: [146.83, 164.81, 185.0, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 369.99, 392.0, 440.0],
    bassPoolDay: [73.42, 98.0, 110.0, 123.47, 82.41], // D2, G2, A2, B2, E2
    bassPoolNight: [73.42, 98.0, 110.0, 123.47, 82.41],
    lead: [
      0, null, 2, 4, 7, null, 9, 8,
      7, null, 4, 5, 4, null, null, null,
      7, 8, 9, 11, null, 9, 8, 7,
      5, 7, 8, 6, 7, null, null, null,
    ],
    harmony: [
      0, 4, 7, 4, 2, 4, 7, 9,
      3, 5, 7, 5, 4, 6, 8, 4,
      0, 4, 7, 9, 3, 5, 8, 7,
      4, 6, 8, 6, 0, 4, 7, null,
    ],
    bass: [
      0, null, null, null, 1, null, null, null,
      3, null, null, null, 2, null, null, null,
      0, null, null, null, 1, null, null, null,
      4, null, 2, null, 0, null, null, null,
    ],
    perc: [
      'kick', null, null, null, 'rim', null, null, null,
      'kick', null, 'shaker', null, 'rim', null, null, null,
      'kick', null, null, 'rim', 'kick', null, 'shaker', null,
      'kick', null, 'rim', null, 'kick', null, null, null,
    ],
  },
  buildImmigrantSong16Bit(),
  buildBardsSong16Bit(),
];

function buildImmigrantSong16Bit(): MusicTrack {
  // Key: F# minor (112 BPM -> 134 ms per 16th note, 16 steps = 1 bar of 4/4)
  // Scale indices:
  //  0:E3    1:F#3   2:G#3   3:A3    4:B3    5:C4    6:C#4   7:D4    8:E4    9:F#4
  // 10:G4   11:G#4  12:A4   13:B4   14:C5   15:C#5  16:D5   17:E5   18:F#5
  const scale = [
    164.81, 185.0, 207.65, 220.0, 246.94, 261.63, 277.18, 293.66, 329.63, 369.99,
    392.0, 415.3, 440.0, 493.88, 523.25, 554.37, 587.33, 659.25, 739.99,
  ];
  // Bass indices:
  // 0:E2(82.41) 1:F#2(92.50) 2:G#2(103.83) 3:A2(110.00) 4:B2(123.47) 5:C3(130.81) 9:F#3(185.00)
  const bassPool = [82.41, 92.5, 103.83, 110.0, 123.47, 130.81, 138.59, 146.83, 164.81, 185.0];

  const lead: (number | null)[] = [];
  const leadDur: (number | null)[] = [];
  const harmony: (number | null)[] = [];
  const harmonyDur: (number | null)[] = [];
  const bass: (number | null)[] = [];
  const bassDur: (number | null)[] = [];
  const chordLayer: (number[] | null)[] = [];
  const chordDur: (number | null)[] = [];
  const perc: (PercHit | PercHit[] | null)[] = [];

  type BarInput = {
    lead?: (number | null)[];
    leadDur?: (number | null)[];
    harmony: (number | null)[];
    harmonyDur: (number | null)[];
    bass: (number | null)[];
    bassDur: (number | null)[];
    chords?: (number[] | null)[];
    chordDur?: (number | null)[];
    perc: (PercHit | PercHit[] | null)[];
  };

  const empty16 = (): null[] => Array(16).fill(null);

  const pushBar = (b: BarInput): void => {
    const l = b.lead ?? empty16();
    const ld = b.leadDur ?? empty16();
    const c = b.chords ?? empty16();
    const cd = b.chordDur ?? empty16();
    for (let i = 0; i < 16; i++) {
      lead.push(l[i] ?? null);
      leadDur.push(ld[i] ?? null);
      harmony.push(b.harmony[i] ?? null);
      harmonyDur.push(b.harmonyDur[i] ?? null);
      bass.push(b.bass[i] ?? null);
      bassDur.push(b.bassDur[i] ?? null);
      chordLayer.push(c[i] ?? null);
      chordDur.push(cd[i] ?? null);
      perc.push(b.perc[i] ?? null);
    }
  };

  // Exact Jimmy Page / John Paul Jones F#m octave gallop (2 beats = 8 steps, x2 per bar):
  // Rhythm: E S S | S E S -> F#2(2), F#2(1), F#2(1), F#3(1 on Beat 2!), F#2(2), E2(1)
  const riffGtr: (number | null)[] = [
    1, null, 1, 1, 9, 1, null, 0,
    1, null, 1, 1, 9, 1, null, 0,
  ];
  const riffBass: (number | null)[] = [
    1, null, 1, 1, 9, 1, null, 0,
    1, null, 1, 1, 9, 1, null, 0,
  ];
  const riffDur: (number | null)[] = [
    2, null, 1, 1, 1, 2, null, 1,
    2, null, 1, 1, 1, 2, null, 1,
  ];

  // Authentic John Bonham 16-bit rock drum groove locking onto the 16th-note gallop
  const drumMain = (crashStart = false, fillEnd = false): (PercHit | PercHit[] | null)[] => [
    crashStart ? ['kick16', 'crash16'] : ['kick16', 'hihat16'],
    null,
    ['kick16', 'hihat16'],
    'kick16',
    ['snare16', 'hihat16'],
    null,
    'hihat16',
    'kick16',
    ['kick16', 'hihat16'],
    null,
    ['kick16', 'hihat16'],
    'kick16',
    ['snare16', 'hihat16'],
    fillEnd ? 'kick16' : null,
    fillEnd ? 'snare16' : 'hihat16',
    fillEnd ? 'snare16' : 'kick16',
  ];

  const A5 = [3, 8, 12]; // A3, E4, A4
  const E5 = [0, 4, 8];  // E3, B3, E4
  const B5 = [4, 9, 13]; // B3, F#4, B4
  const C5 = [5, 10, 14]; // C4, G4, C5

  // BAR 1: Pure iconic F#m octave riff intro
  pushBar({
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(true, false),
  });

  // BAR 2: Pure iconic F#m octave riff intro + snare pickup into vocal wail
  pushBar({
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(false, true),
  });

  // BARS 3-4: Iconic Viking War Cry #1 (EXACT 2-bar album pacing: "Ah — ah — AAAAAAAAAAH! — Ah!")
  // Beat 1: F#4(3) -> Beat 2: F#4(3) + C#5 scoop(1) -> Beat 3..next Beat 1: piercing F#5(12 w/ vibrato!) -> E5(4) -> C#5(4)
  pushBar({
    lead: [
      9, null, null, null, 9, null, null, 15,
      18, null, null, null, null, null, null, null,
    ],
    leadDur: [
      3, null, null, null, 3, null, null, 1,
      12, null, null, null, null, null, null, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(true, false),
  });
  pushBar({
    lead: [
      null, null, null, null, 17, null, null, null,
      15, null, null, null, 12, null, null, null,
    ],
    leadDur: [
      null, null, null, null, 4, null, null, null,
      4, null, null, null, 3, null, null, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(false, false),
  });

  // BARS 5-6: Iconic Viking War Cry #2 (EXACT 2-bar album pacing!)
  pushBar({
    lead: [
      9, null, null, null, 9, null, null, 15,
      18, null, null, null, null, null, null, null,
    ],
    leadDur: [
      3, null, null, null, 3, null, null, 1,
      12, null, null, null, null, null, null, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(true, false),
  });
  pushBar({
    lead: [
      null, null, null, null, 17, null, null, null,
      15, null, null, null, 9, null, null, null,
    ],
    leadDur: [
      null, null, null, null, 4, null, null, null,
      4, null, null, null, 3, null, null, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(false, true),
  });

  // BAR 7: Verse 1 ("We come from the land of the ice and snow") — A5 -> E5 power chords
  pushBar({
    lead: [
      12, 12, 12, null, 12, 12, 11, null,
      8, null, 11, null, 12, null, null, null,
    ],
    leadDur: [
      1, 1, 2, null, 1, 1, 2, null,
      2, null, 2, null, 4, null, null, null,
    ],
    harmony: [
      3, null, 3, null, 3, null, 3, null,
      0, null, 0, null, 0, null, 0, null,
    ],
    harmonyDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    bass: [
      3, null, 3, null, 3, null, 3, null,
      0, null, 0, null, 0, null, 0, null,
    ],
    bassDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    chords: [
      A5, null, null, null, A5, null, null, null,
      E5, null, null, null, E5, null, null, null,
    ],
    chordDur: [
      4, null, null, null, 4, null, null, null,
      4, null, null, null, 4, null, null, null,
    ],
    perc: drumMain(true, false),
  });

  // BAR 8: Verse 2 ("From the midnight sun where the hot springs flow") — E5 -> A5
  pushBar({
    lead: [
      8, 8, 11, null, 11, null, 8, null,
      12, null, 12, null, 9, null, null, null,
    ],
    leadDur: [
      1, 1, 2, null, 2, null, 2, null,
      2, null, 2, null, 4, null, null, null,
    ],
    harmony: [
      0, null, 0, null, 0, null, 0, null,
      3, null, 3, null, 3, null, 3, null,
    ],
    harmonyDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    bass: [
      0, null, 0, null, 0, null, 0, null,
      3, null, 3, null, 3, null, 3, null,
    ],
    bassDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    chords: [
      E5, null, null, null, E5, null, null, null,
      A5, null, null, null, A5, null, null, null,
    ],
    chordDur: [
      4, null, null, null, 4, null, null, null,
      4, null, null, null, 4, null, null, null,
    ],
    perc: drumMain(false, true),
  });

  // BAR 9: ("The hammer of the gods / Will drive our ships to new lands") — slams back into F#m Riff!
  pushBar({
    lead: [
      9, null, 9, null, 9, null, 12, null,
      9, null, 9, null, 8, null, 9, null,
    ],
    leadDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(true, false),
  });

  // BAR 10: ("To fight the horde, sing and cry") — F#m Riff climbing high
  pushBar({
    lead: [
      9, null, 12, null, 13, null, 12, null,
      15, null, 13, null, 12, null, null, null,
    ],
    leadDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 4, null, null, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(false, false),
  });

  // BAR 11: ("Valhalla, I am coming!") — A5 -> E5 -> E5 -> A5 punchy stabs
  pushBar({
    lead: [
      12, null, 13, null, 11, null, 8, null,
      11, null, 12, null, 12, null, null, null,
    ],
    leadDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 4, null, null, null,
    ],
    harmony: [
      3, null, 3, null, 0, null, 0, null,
      0, null, 0, null, 3, null, 3, null,
    ],
    harmonyDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    bass: [
      3, null, 3, null, 0, null, 0, null,
      0, null, 0, null, 3, null, 3, null,
    ],
    bassDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    chords: [
      A5, null, null, null, E5, null, null, null,
      E5, null, null, null, A5, null, null, null,
    ],
    chordDur: [
      4, null, null, null, 4, null, null, null,
      4, null, null, null, 4, null, null, null,
    ],
    perc: drumMain(true, false),
  });

  // BAR 12: Explosive F#m Riff punch-back before the Bridge Climb
  pushBar({
    lead: [
      null, null, null, null, null, null, null, null,
      18, null, null, null, 17, null, 15, null,
    ],
    leadDur: [
      null, null, null, null, null, null, null, null,
      4, null, null, null, 2, null, 2, null,
    ],
    harmony: riffGtr,
    harmonyDur: riffDur,
    bass: riffBass,
    bassDur: riffDur,
    perc: drumMain(true, true),
  });

  // BAR 13: Iconic Bridge Climb ("On we sweep with, with threshing oar") — A5 -> B5
  pushBar({
    lead: [
      12, null, 12, null, 12, null, 13, null,
      13, null, 13, null, 13, null, 15, null,
    ],
    leadDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    harmony: [
      3, null, 3, null, 3, null, 3, null,
      4, null, 4, null, 4, null, 4, null,
    ],
    harmonyDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    bass: [
      3, null, 3, null, 3, null, 3, null,
      4, null, 4, null, 4, null, 4, null,
    ],
    bassDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    chords: [
      A5, null, A5, null, A5, null, A5, null,
      B5, null, B5, null, B5, null, B5, null,
    ],
    chordDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    perc: drumMain(true, false),
  });

  // BAR 14: Climax ("Our only goal will be the western shore!") — C5 + ferocious snare roll into Bar 1
  pushBar({
    lead: [
      14, null, 14, null, 14, null, 16, null,
      17, null, 16, null, 14, null, 17, null,
    ],
    leadDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    harmony: [
      5, null, 5, null, 5, null, 5, null,
      5, null, 5, null, 5, null, 5, null,
    ],
    harmonyDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    bass: [
      5, null, 5, null, 5, null, 5, null,
      5, null, 5, null, 5, null, 5, null,
    ],
    bassDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    chords: [
      C5, null, C5, null, C5, null, C5, null,
      C5, null, C5, null, C5, null, C5, null,
    ],
    chordDur: [
      2, null, 2, null, 2, null, 2, null,
      2, null, 2, null, 2, null, 2, null,
    ],
    perc: [
      ['kick16', 'crash16'], null, ['kick16', 'hihat16'], 'kick16',
      ['snare16', 'hihat16'], null, 'hihat16', 'kick16',
      ['kick16', 'crash16'], null, 'snare16', 'kick16',
      'snare16', 'snare16', ['snare16', 'kick16'], 'snare16',
    ],
  });

  return {
    id: 'immigrant_song_nordic',
    number: 11,
    title: 'Immigrant Song — 16-Bit (Led Zeppelin)',
    mood: '16-Bit Rock',
    subtitle: 'Versão 16-bits fiel do clássico do Led Zeppelin: riff de oitavas F#m, grito viking F#5 em 2 compassos, power chords e bateria rock',
    accentColor: '#ff9642',
    is16Bit: true,
    stepMs: 134,
    leadVoice: 'chip_lead',
    harmonyVoice: 'chip_guitar',
    chordVoice: 'chip_guitar',
    filterDayHz: 4200,
    filterNightHz: 3500,
    leadGain: 0.088,
    harmonyGain: 0.086,
    droneGain: 0.095,
    chordGain: 0.036,
    scaleDay: scale,
    scaleNight: scale,
    bassPoolDay: bassPool,
    bassPoolNight: bassPool,
    lead,
    leadDur,
    harmony,
    harmonyDur,
    bass,
    bassDur,
    chordLayer,
    chordDur,
    perc,
  };
}

function buildBardsSong16Bit(): MusicTrack {
  // Key: A minor, 3/4 waltz (6 eighth-note steps per bar, 196 ms/step ~= 153 BPM quarter note)
  // Scale indices (A minor diatonic E3..E5):
  //  0:E3    1:F3    2:G3    3:A3    4:B3    5:C4    6:D4    7:E4
  //  8:F4    9:G4   10:A4   11:B4   12:C5   13:D5   14:E5
  const scale = [
    164.81, 174.61, 196.0, 220.0, 246.94, 261.63, 293.66, 329.63,
    349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25,
  ];
  // Bass indices:
  // 0:A2(110.00) 1:G2(98.00) 2:E2(82.41) 3:F2(87.31) 4:C3(130.81) 5:B2(123.47) 6:D3(146.83)
  const bassPool = [110.0, 98.0, 82.41, 87.31, 130.81, 123.47, 146.83];

  const lead: (number | null)[] = [];
  const leadDur: (number | null)[] = [];
  const harmony: (number | null)[] = [];
  const harmonyDur: (number | null)[] = [];
  const bass: (number | null)[] = [];
  const bassDur: (number | null)[] = [];
  const chordLayer: (number[] | null)[] = [];
  const chordDur: (number | null)[] = [];
  const perc: (PercHit | PercHit[] | null)[] = [];

  type Bar6 = {
    lead?: (number | null)[];
    leadDur?: (number | null)[];
    arp: (number | null)[];
    arpDur?: (number | null)[];
    bass: (number | null)[];
    bassDur: (number | null)[];
    chords?: (number[] | null)[];
    chordDur?: (number | null)[];
    perc?: (PercHit | PercHit[] | null)[];
  };

  const empty6 = (): null[] => [null, null, null, null, null, null];
  const fullArpDur: number[] = [2, 2, 2, 2, 2, 2];

  const pushBar6 = (b: Bar6): void => {
    const l = b.lead ?? empty6();
    const ld = b.leadDur ?? empty6();
    const ad = b.arpDur ?? fullArpDur;
    const c = b.chords ?? empty6();
    const cd = b.chordDur ?? empty6();
    const p = b.perc ?? empty6();
    for (let i = 0; i < 6; i++) {
      lead.push(l[i] ?? null);
      leadDur.push(ld[i] ?? null);
      harmony.push(b.arp[i] ?? null);
      harmonyDur.push(ad[i] ?? null);
      bass.push(b.bass[i] ?? null);
      bassDur.push(b.bassDur[i] ?? null);
      chordLayer.push(c[i] ?? null);
      chordDur.push(cd[i] ?? null);
      perc.push(p[i] ?? null);
    }
  };

  // Exact acoustic chord voicings for 16-bit SNES RPG strum layer
  const Am = [3, 5, 7]; // A3, C4, E4
  const Gc = [2, 4, 6]; // G3, B3, D4
  const Em = [0, 2, 4]; // E3, G3, B3
  const Fc = [1, 3, 5]; // F3, A3, C4
  const Cc = [5, 7, 9]; // C4, E4, G4
  const GB = [4, 6, 9]; // B3, D4, G4

  // Exact verified Blind Guardian acoustic fingerpicking motif (Am | G | Em | Am) with natural ringing holds:
  // Tab: E-0(hold) B-3-1-0(hold) | B-0-1-0 G-0(hold) | B-0(hold) G-2-0(hold) | B-1-3-1-0-1 G-2
  const arpIntroAm: (number | null)[] = [7, null, 6, 5, 4, null];      // E4(2), D4(1), C4(1), B3(2)
  const arpIntroAmDur: (number | null)[] = [2, null, 1, 1, 2, null];
  const arpIntroG: (number | null)[]  = [4, 5, 4, 2, null, null];     // B3(1), C4(1), B3(1), G3(3)
  const arpIntroGDur: (number | null)[] = [1, 1, 1, 3, null, null];
  const arpIntroEm: (number | null)[] = [4, null, 3, 2, null, null];  // B3(2), A3(1), G3(3)
  const arpIntroEmDur: (number | null)[] = [2, null, 1, 3, null, null];
  const arpIntroAmEnd: (number | null)[] = [5, 6, 5, 4, 5, 3];        // C4, D4, C4, B3, C4, A3
  const arpIntroAmEndDur: (number | null)[] = [1, 1, 1, 1, 1, 2];

  // =========================================================================
  // SECTION A — INTRO 1 (Bars 1..4): Solo 16-Bit Acoustic Guitar (exact tab!)
  // =========================================================================
  pushBar6({
    arp: arpIntroAm,
    arpDur: arpIntroAmDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    arp: arpIntroG,
    arpDur: arpIntroGDur,
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Gc, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    arp: arpIntroEm,
    arpDur: arpIntroEmDur,
    bass: [2, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Em, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    arp: arpIntroAmEnd,
    arpDur: arpIntroAmEndDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });

  // =========================================================================
  // SECTION B — INTRO 2 (Bars 5..12): Iconic Twin Lead Guitar Harmony!
  // Tab: E 8-10-8-7 | 7 B 10-8-8-10 | E 7-8-7-8-10 | ... -> E 7-8-7-12 (E5!)
  // =========================================================================
  pushBar6({
    lead: [12, 13, 12, 11, null, null],
    leadDur: [1, 1, 1, 3, null, null],
    arp: arpIntroAm,
    arpDur: arpIntroAmDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [11, 10, 9, null, 9, 10],
    leadDur: [1, 1, 2, null, 1, 1],
    arp: arpIntroG,
    arpDur: arpIntroGDur,
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Gc, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [11, 12, 11, 12, 13, null],
    leadDur: [1, 1, 1, 1, 2, null],
    arp: arpIntroEm,
    arpDur: arpIntroEmDur,
    bass: [2, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Em, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [12, null, null, 11, 10, null],
    leadDur: [3, null, null, 1, 2, null],
    arp: arpIntroAmEnd,
    arpDur: arpIntroAmEndDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [12, 13, 12, 11, null, null],
    leadDur: [1, 1, 1, 3, null, null],
    arp: arpIntroAm,
    arpDur: arpIntroAmDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [11, 10, 9, null, 9, 10],
    leadDur: [1, 1, 2, null, 1, 1],
    arp: arpIntroG,
    arpDur: arpIntroGDur,
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Gc, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [11, 12, 11, 14, null, null],
    leadDur: [1, 1, 1, 4, null, null],
    arp: arpIntroEm,
    arpDur: arpIntroEmDur,
    bass: [2, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Em, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });
  pushBar6({
    lead: [null, 13, null, 12, null, null],
    leadDur: [null, 2, null, 3, null, null],
    arp: arpIntroAmEnd,
    arpDur: arpIntroAmEndDur,
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, null, null, null],
    chordDur: [4, null, null, null, null, null],
  });

  // =========================================================================
  // SECTION C — VERSE (Bars 13..20): "Now you all know, the bards and their songs..."
  // =========================================================================
  pushBar6({
    lead: [7, null, 6, 5, 4, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [3, 5, 7, 6, 5, 4],
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [4, 4, 5, 4, 2, null],
    leadDur: [1, 1, 1, 1, 2, null],
    arp: [2, 4, 6, 5, 4, 2],
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [4, null, 3, 2, 3, 4],
    leadDur: [2, null, 1, 1, 1, 1],
    arp: [0, 2, 4, 7, 4, 2],
    bass: [2, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [5, null, 4, null, 3, null],
    leadDur: [2, null, 2, null, 2, null],
    arp: [3, 5, 7, 5, 4, 3],
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [7, null, 7, 6, 5, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [3, 5, 7, 6, 5, 4],
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [6, null, 5, 4, 2, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [2, 4, 6, 5, 4, 2],
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [4, null, 5, 4, 3, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [0, 2, 4, 6, 4, 2],
    bass: [2, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
  });
  pushBar6({
    lead: [5, null, 6, null, 7, null],
    leadDur: [2, null, 2, null, 2, null],
    arp: [5, 7, 4, 6, 3, 7],
    bass: [4, null, 5, null, 0, null],
    bassDur: [2, null, 2, null, 2, null],
    chords: [Cc, null, GB, null, Am, null],
    chordDur: [2, null, 2, null, 2, null],
    perc: [null, null, null, null, 'tamb16', null],
  });

  // =========================================================================
  // SECTION D — CHORUS (Bars 21..28):
  // "Tomorrow will take us away, far from home /
  //  No one will ever know our names, but the bards' songs will remain!"
  // =========================================================================
  const chorusPerc: (PercHit | null)[] = ['kick16', null, null, 'tamb16', null, null];

  pushBar6({
    lead: [10, null, 10, 9, 10, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [3, 5, 7, 10, 7, 5],
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, Am, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [9, null, 9, 7, 6, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [2, 4, 6, 9, 6, 4],
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Gc, null, null, Gc, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [7, null, null, 6, 5, null],
    leadDur: [3, null, null, 1, 2, null],
    arp: [3, 5, 7, 10, 7, 5],
    bass: [0, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Am, null, null, Am, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [6, null, null, null, 5, 6],
    leadDur: [4, null, null, null, 1, 1],
    arp: [2, 4, 6, 9, 6, 4],
    bass: [1, null, null, null, null, null],
    bassDur: [6, null, null, null, null, null],
    chords: [Gc, null, null, Gc, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [7, null, 7, 8, 7, 5],
    leadDur: [2, null, 1, 1, 1, 1],
    arp: [3, 5, 7, 1, 3, 5],
    bass: [0, null, null, 3, null, null],
    bassDur: [3, null, null, 3, null, null],
    chords: [Am, null, null, Fc, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [6, null, 5, 4, 3, null],
    leadDur: [2, null, 1, 1, 2, null],
    arp: [2, 4, 6, 3, 5, 7],
    bass: [1, null, null, 0, null, null],
    bassDur: [3, null, null, 3, null, null],
    chords: [Gc, null, null, Am, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [10, null, 10, 9, 9, 10],
    leadDur: [2, null, 1, 1, 1, 1],
    arp: [1, 3, 5, 2, 4, 6],
    bass: [3, null, null, 1, null, null],
    bassDur: [3, null, null, 3, null, null],
    chords: [Fc, null, null, Gc, null, null],
    chordDur: [3, null, null, 3, null, null],
    perc: chorusPerc,
  });
  pushBar6({
    lead: [12, null, 11, null, 10, null],
    leadDur: [2, null, 2, null, 4, null],
    arp: [5, 7, 4, 6, 3, 7],
    bass: [4, null, 5, null, 0, null],
    bassDur: [2, null, 2, null, 4, null],
    chords: [Cc, null, GB, null, Am, null],
    chordDur: [2, null, 2, null, 4, null],
    perc: ['kick16', null, 'tamb16', null, 'kick16', null],
  });

  return {
    id: 'bards_song_nordic',
    number: 12,
    title: "The Bard's Song — 16-Bit (Blind Guardian)",
    mood: '16-Bit Folk',
    subtitle: 'Versão 16-bits fiel de The Bard\'s Song (In the Forest): violão dedilhado em Lá Menor 3/4, guitarras gêmeas da intro e refrão',
    accentColor: '#7be39b',
    is16Bit: true,
    stepMs: 196,
    leadVoice: 'chip_lead',
    harmonyVoice: 'chip_acoustic',
    chordVoice: 'chip_acoustic',
    filterDayHz: 3800,
    filterNightHz: 3200,
    leadGain: 0.072,
    harmonyGain: 0.088,
    droneGain: 0.078,
    chordGain: 0.032,
    scaleDay: scale,
    scaleNight: scale,
    bassPoolDay: bassPool,
    bassPoolNight: bassPool,
    lead,
    leadDur,
    harmony,
    harmonyDur,
    bass,
    bassDur,
    chordLayer,
    chordDur,
    perc,
  };
}

export const DEFAULT_TRACK_ID = 'immigrant_song_nordic';

export function getMusicTrackById(id: string | null | undefined): MusicTrack {
  return (
    MUSIC_TRACKS.find((tr) => tr.id === id) ??
    MUSIC_TRACKS.find((tr) => tr.id === DEFAULT_TRACK_ID) ??
    MUSIC_TRACKS[0]
  );
}
