import type { CharacterAppearance, CrestConfig, ShieldPattern, ShieldShape } from '../types';

export interface OutfitPreset {
  name: string;
  tunic: string;
  trim: string;
  skin: string;
  hasBeard: boolean;
  hasHood: boolean;
}

export interface HairPreset {
  name: string;
  color: string;
}

export interface HorsePreset {
  name: string;
  coat: string;
  mane: string;
  legs: string;
}

export interface CrownPreset {
  name: string;
  gold: string;
  shine: string;
}

export const OUTFIT_PRESETS: OutfitPreset[] = [
  { name: 'Jarl Clássico', tunic: '#2f3e4f', trim: '#8f6c42', skin: '#ebc4a2', hasBeard: true, hasHood: false },
  { name: 'Escudeira do Norte', tunic: '#3b4a42', trim: '#a6875b', skin: '#f0cbb0', hasBeard: false, hasHood: false },
  { name: 'Viajante Boreal', tunic: '#3d3545', trim: '#788594', skin: '#d4a17e', hasBeard: true, hasHood: true },
  { name: 'Guardião de Ferro', tunic: '#4a5562', trim: '#b3bec9', skin: '#b57c58', hasBeard: false, hasHood: false },
];

export const HAIR_PRESETS: HairPreset[] = [
  { name: 'Ruivo Nórdico', color: '#b5562b' },
  { name: 'Loiro Gelo', color: '#d9b968' },
  { name: 'Castanho Escuro', color: '#4a3020' },
  { name: 'Grisalho Antigo', color: '#b8c3cf' },
];

export const HORSE_PRESETS: HorsePreset[] = [
  { name: 'Alazão Comum', coat: '#8a5838', mane: '#4a2c1a', legs: '#5e3922' },
  { name: 'Cinza de Fiorde', coat: '#9ca8b5', mane: '#54606e', legs: '#6d7885' },
  { name: 'Pardo da Neve', coat: '#c4b196', mane: '#7d6a54', legs: '#8c7963' },
  { name: 'Corcel Sombrio', coat: '#3c404a', mane: '#1f2229', legs: '#272a33' },
];

export const CROWN_PRESETS: CrownPreset[] = [
  { name: 'Coroa Real', gold: '#f7c948', shine: '#fff3b0' },
  { name: 'Diadema de Bronze', gold: '#d98c45', shine: '#ffd199' },
  { name: 'Coroa de Prata', gold: '#c7d5e2', shine: '#ffffff' },
];

export const SHIELD_SHAPES: Array<{ id: ShieldShape; name: string }> = [
  { id: 'round', name: 'Circular Viking' },
  { id: 'kite', name: 'Escudo Gota' },
  { id: 'hex', name: 'Hexagonal Rúnico' },
  { id: 'heater', name: 'Escudo de Clã' },
];

export const SHIELD_PATTERNS: Array<{ id: ShieldPattern; name: string }> = [
  { id: 'valknut', name: 'Valknut' },
  { id: 'mjolnir', name: 'Mjölnir' },
  { id: 'axes', name: 'Machados' },
  { id: 'vegvisir', name: 'Vegvísir' },
  { id: 'raven', name: 'Corvo de Odin' },
  { id: 'cross', name: 'Cruz Nórdica' },
  { id: 'wolf', name: 'Lobo Fenrir' },
  { id: 'dragon', name: 'Dragão Fafnir' },
  { id: 'crown', name: 'Coroa Real' },
  { id: 'tree', name: 'Yggdrasil' },
  { id: 'lion', name: 'Leão Nórdico' },
  { id: 'stag', name: 'Cervo Real' },
];

export const CREST_BG_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Carmesim', hex: '#9e232e' },
  { name: 'Bordô Imperial', hex: '#631626' },
  { name: 'Azul Fiorde', hex: '#234c7d' },
  { name: 'Índigo Noturno', hex: '#1c2859' },
  { name: 'Petróleo Glacial', hex: '#18505e' },
  { name: 'Verde Pinho', hex: '#255c42' },
  { name: 'Esmeralda Profunda', hex: '#184730' },
  { name: 'Roxo Helheim', hex: '#542c6b' },
  { name: 'Ametista Real', hex: '#782b68' },
  { name: 'Ocre Real', hex: '#8f5f1e' },
  { name: 'Terracota', hex: '#943c20' },
  { name: 'Carvalho', hex: '#5c3824' },
  { name: 'Cinza Aço', hex: '#495868' },
  { name: 'Obsidiana', hex: '#171b24' },
];

export const CREST_FG_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Ouro', hex: '#efc462' },
  { name: 'Ouro Pálido', hex: '#ffe89c' },
  { name: 'Cobre Rúnico', hex: '#e0894a' },
  { name: 'Âmbar Fogo', hex: '#ff9638' },
  { name: 'Carmesim Vivo', hex: '#ef4c5b' },
  { name: 'Coral Real', hex: '#ff7b78' },
  { name: 'Rosa Dourado', hex: '#f2a2c4' },
  { name: 'Violeta Rúnico', hex: '#b680ff' },
  { name: 'Ciano Rúnico', hex: '#64e8ff' },
  { name: 'Gelo Celeste', hex: '#8ec5ff' },
  { name: 'Aurora', hex: '#5be0a8' },
  { name: 'Lima Nórdica', hex: '#a6eb60' },
  { name: 'Prata', hex: '#dce7f2' },
  { name: 'Branco Neve', hex: '#ffffff' },
];

// High-definition 15x15 pixel-art heraldic emblem bitmaps:
// '#' = emblem secondaryColor, '*' = bright specular highlight, 's' = carved dark detail, '.' = transparent
const PIXEL_EMBLEM_GRIDS: Record<ShieldPattern, string[]> = {
  valknut: [
    '.......*.......',
    '......*#*......',
    '.....*#.#*.....',
    '....*#...#*....',
    '...*#..*..#*...',
    '..*#..*#*..#*..',
    '.*#..*#.#*..#*.',
    '*###*#...#*###*',
    '...*#.#.#.#*...',
    '..*#..###..#*..',
    '.*#..*#.#*..#*.',
    '*#####*.*#####*',
    '..s.........s..',
    '...............',
    '...............',
  ],
  mjolnir: [
    '.....*****.....',
    '......*#*......',
    '......###......',
    '......###......',
    '......###......',
    '......#s#......',
    '..***********..',
    '.*###########*.',
    '.*####*#*####*.',
    '.*###*###*###*.',
    '..*###*#*###*..',
    '...*#######*...',
    '....*#####*....',
    '.....*****.....',
    '...............',
  ],
  axes: [
    '.***.......***.',
    '*###*.....*###*',
    '*####*...*####*',
    '*###s#*.*#s###*',
    '.*##.*#*#*.##*.',
    '..*...*#*...*..',
    '.....*###*.....',
    '......*#*......',
    '.....*###*.....',
    '....*#...#*....',
    '...*#.....#*...',
    '..*#.......#*..',
    '.*#.........#*.',
    '.*...........*.',
    '...............',
  ],
  vegvisir: [
    '.....*****.....',
    '.......*.......',
    '..*...###...*..',
    '.*#*..#s#..*#*.',
    '..*#*.*#*.*#*..',
    '*...*#####*...*',
    '#*...*###*...*#',
    '###*#*#s#*#*###',
    '#*...*###*...*#',
    '*...*#####*...*',
    '..*#*.*#*.*#*..',
    '.*#*..#s#..*#*.',
    '..*...###...*..',
    '.......*.......',
    '.....*****.....',
  ],
  raven: [
    '......***......',
    '.....*##**.....',
    '......###*.....',
    '.***..###..***.',
    '*###**###**###*',
    '*#############*',
    '.*####*#*####*.',
    '..*###***###*..',
    '...*##*#*##*...',
    '.....*###*.....',
    '.....*###*.....',
    '....*#####*....',
    '...*##*#*##*...',
    '....*.....*....',
    '...............',
  ],
  cross: [
    '......***......',
    '.....*###*.....',
    '.....*###*.....',
    '.....*###*.....',
    '..****###****..',
    '.*####*#*####*.',
    '.*###*###*###*.',
    '.*####*#*####*.',
    '..****###****..',
    '.....*###*.....',
    '.....*###*.....',
    '.....*###*.....',
    '.....*###*.....',
    '......***......',
    '...............',
  ],
  wolf: [
    '..*.........*..',
    '.*#*.......*#*.',
    '.*##*.....*##*.',
    '.*###*****###*.',
    '..*#########*..',
    '..*##s###s##*..',
    '..*###***###*..',
    '...*#######*...',
    '...*##*#*##*...',
    '....*#####*....',
    '....*##s##*....',
    '.....*###*.....',
    '......*#*......',
    '.......*.......',
    '...............',
  ],
  dragon: [
    '....******.....',
    '..**######**...',
    '.*###*..*###*..',
    '*##*......*##*.',
    '*#*...***..*#*s',
    '*#*..*###*.....',
    '.*#*.*#s##*....',
    '..*##*..*##*...',
    '...*##*..*##*..',
    '....*##*..*##*.',
    '..*..*##*.*##*.',
    '.*#*..*#####*..',
    '..*##**####*...',
    '....*******....',
    '...............',
  ],
  crown: [
    '.......*.......',
    '..*...*#*...*..',
    '.*#*..*#*..*#*.',
    '.*#*.*###*.*#*.',
    '.*##*#####*##*.',
    '.*###########*.',
    '.*##*##*##*##*.',
    '.*###########*.',
    '..*#########*..',
    '..*##s###s##*..',
    '..*#########*..',
    '..***********..',
    '...............',
    '...............',
    '...............',
  ],
  tree: [
    '....*******....',
    '..**#######**..',
    '.*###*###*###*.',
    '*###*#####*###*',
    '*####*###*####*',
    '.*###*###*###*.',
    '..**##*#*##**..',
    '.....*###*.....',
    '......###......',
    '......#s#......',
    '.....*###*.....',
    '...**##*##**...',
    '..*#*.*#*.*#*..',
    '.*.....*.....*.',
    '...............',
  ],
  lion: [
    '...*..***..*...',
    '.*##**###**##*.',
    '*#############*',
    '.*##*#####*##*.',
    '*###*s###s*###*',
    '.*###########*.',
    '*###*##*##*###*',
    '.*###*###*###*.',
    '..*###*s*###*..',
    '...*#######*...',
    '....*#####*....',
    '.....*###*.....',
    '......***......',
    '...............',
    '...............',
  ],
  stag: [
    '*.*.........*.*',
    '.*.*.......*.*.',
    '..*.*.....*.*..',
    '...**.....**...',
    '....*.....*....',
    '....*#####*....',
    '...*#######*...',
    '...*#s###s#*...',
    '....*#####*....',
    '....*##*##*....',
    '.....*###*.....',
    '.....*#s#*.....',
    '......*#*......',
    '.......*.......',
    '...............',
  ],
};

export function defaultAppearance(): CharacterAppearance {
  return { gender: 'king', name: '', outfitIndex: 0, hairIndex: 0, horseIndex: 0, crownIndex: 0 };
}

export function defaultCrest(): CrestConfig {
  return {
    shape: 'round',
    pattern: 'valknut',
    primaryColor: CREST_BG_COLORS[0].hex,
    secondaryColor: CREST_FG_COLORS[0].hex,
    locked: false,
  };
}

/**
 * Draws the player's customized Nordic shield emblem in high-definition pixel-art style at (cx, cy) with half-size `r`.
 */
export function drawShieldEmblem(
  ctx: CanvasRenderingContext2D,
  crest: CrestConfig,
  cx: number,
  cy: number,
  r: number
): void {
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));

  const traceShape = (radius: number) => {
    ctx.beginPath();
    if (crest.shape === 'round') {
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
    } else if (crest.shape === 'kite') {
      ctx.moveTo(-radius * 0.78, -radius * 0.68);
      ctx.quadraticCurveTo(0, -radius * 1.05, radius * 0.78, -radius * 0.68);
      ctx.lineTo(radius * 0.65, radius * 0.15);
      ctx.lineTo(0, radius * 1.12);
      ctx.lineTo(-radius * 0.65, radius * 0.15);
      ctx.closePath();
    } else if (crest.shape === 'hex') {
      const w = radius * 0.85;
      const h = radius;
      ctx.moveTo(0, -h);
      ctx.lineTo(w, -h * 0.5);
      ctx.lineTo(w, h * 0.45);
      ctx.lineTo(0, h);
      ctx.lineTo(-w, h * 0.45);
      ctx.lineTo(-w, -h * 0.5);
      ctx.closePath();
    } else {
      // heater / clan shield
      const w = radius * 0.86;
      ctx.moveTo(-w, -radius * 0.85);
      ctx.lineTo(w, -radius * 0.85);
      ctx.lineTo(w, radius * 0.05);
      ctx.quadraticCurveTo(w * 0.82, radius * 0.72, 0, radius * 1.02);
      ctx.quadraticCurveTo(-w * 0.82, radius * 0.72, -w, radius * 0.05);
      ctx.closePath();
    }
  };

  // Metallic Nordic iron rim with top bevel
  traceShape(r + Math.max(1.5, r * 0.1));
  ctx.fillStyle = '#9aa8b8';
  ctx.fill();

  // Inner dark shadow edge
  traceShape(r + Math.max(0.5, r * 0.03));
  ctx.fillStyle = '#1b222c';
  ctx.fill();

  // Shield primary background fill
  traceShape(r);
  ctx.fillStyle = crest.primaryColor;
  ctx.fill();

  // Clip interior for wood/steel shading + crisp 15x15 pixel-art emblem
  ctx.save();
  traceShape(r * 0.94);
  ctx.clip();

  // Subtle heraldic vertical shading
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(-r, -r, r * 0.48, r * 2.2);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(r * 0.34, -r, r * 0.24, r * 2.2);

  // Draw crisp 15x15 pixel-art emblem sprite centered cleanly inside the shield
  const grid = PIXEL_EMBLEM_GRIDS[crest.pattern] ?? PIXEL_EMBLEM_GRIDS.valknut;
  const gridN = grid.length;
  const span = r * 1.38;
  const cell = span / gridN;
  const startX = -span / 2;
  const startY = -span / 2 + (crest.shape === 'kite' ? r * 0.04 : 0);

  // Pass 1: crisp dark engraved drop-shadow underneath emblem for high definition
  ctx.fillStyle = 'rgba(6, 10, 16, 0.42)';
  for (let gy = 0; gy < gridN; gy++) {
    const row = grid[gy];
    for (let gx = 0; gx < gridN; gx++) {
      const ch = row[gx];
      if (ch === '#' || ch === '*') {
        ctx.fillRect(
          Math.floor(startX + gx * cell + Math.max(0.6, cell * 0.32)),
          Math.floor(startY + gy * cell + Math.max(0.6, cell * 0.38)),
          Math.ceil(cell),
          Math.ceil(cell)
        );
      }
    }
  }

  // Pass 2: main emblem color + bright specular highlights + carved details
  for (let gy = 0; gy < gridN; gy++) {
    const row = grid[gy];
    for (let gx = 0; gx < gridN; gx++) {
      const ch = row[gx];
      if (ch === '.') continue;
      const px = Math.floor(startX + gx * cell);
      const py = Math.floor(startY + gy * cell);
      const pw = Math.ceil(cell);
      const ph = Math.ceil(cell);
      if (ch === '#') {
        ctx.fillStyle = crest.secondaryColor;
        ctx.fillRect(px, py, pw, ph);
      } else if (ch === '*') {
        ctx.fillStyle = crest.secondaryColor;
        ctx.fillRect(px, py, pw, ph);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
        ctx.fillRect(px, py, pw, ph);
      } else if (ch === 's') {
        ctx.fillStyle = 'rgba(10, 14, 22, 0.55)';
        ctx.fillRect(px, py, pw, ph);
      }
    }
  }

  ctx.restore();

  // Subtle rim rivets on large shields (r >= 18) for extra Nordic craftsmanship
  if (r >= 18) {
    ctx.fillStyle = '#dde7f2';
    const rivets =
      crest.shape === 'round'
        ? [
            [0, -r * 1.03],
            [r * 1.03, 0],
            [0, r * 1.03],
            [-r * 1.03, 0],
          ]
        : [
            [-r * 0.72, -r * 0.74],
            [r * 0.72, -r * 0.74],
            [0, r * 0.96],
          ];
    for (const [rx, ry] of rivets) {
      ctx.fillRect(Math.round(rx) - 1, Math.round(ry) - 1, 2, 2);
    }
  }

  ctx.restore();
}
