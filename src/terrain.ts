import * as PIXI from 'pixi.js';
import {
  CollisionTerrain,
  MAP_WIDTH,
  MAP_HEIGHT,
  SPAWN_P1,
  SPAWN_P2,
  createSeededRng
} from './game/CollisionTerrain.ts';
import type { CraterEvent } from './types.ts';

export { MAP_WIDTH, MAP_HEIGHT, SPAWN_P1, SPAWN_P2 };

function packRGBA(r: number, g: number, b: number, a: number = 255): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

// 13x12 pixel-art fossil skull embedded in Liero dirt
const SKULL_SPRITE = [
  '....XXXXX....',
  '...XXXXXXX...',
  '..XXXXXXXXX..',
  '..XX..X..XX..',
  '.XXX..X..XXX.',
  '.XXXXXXXXXXX.',
  '..XXXX.XXXX..',
  '...XXXXXXX...',
  '...X.X.X.X...',
  '....XXXXX....',
  '.............',
  '.............'
];

// 11x5 pixel-art bone
const BONE_SPRITE = [
  '.X.......X.',
  'XXXXXXXXXXX',
  '.X.......X.',
  '...........'
];

export class TerrainEngine {
  public core: CollisionTerrain;
  public collisionGrid: Uint8Array;
  public colorBuffer: Uint32Array;
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  public texture!: PIXI.Texture;
  public backgroundTexture!: PIXI.Texture;
  public sprite!: PIXI.Sprite;
  private imageData: ImageData;

  constructor(seed?: number) {
    this.core = new CollisionTerrain(seed);
    this.collisionGrid = this.core.collisionGrid;
    this.colorBuffer = new Uint32Array(MAP_WIDTH * MAP_HEIGHT);

    this.canvas = document.createElement('canvas');
    this.canvas.width = MAP_WIDTH;
    this.canvas.height = MAP_HEIGHT;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.imageData = this.ctx.createImageData(MAP_WIDTH, MAP_HEIGHT);

    this.backgroundTexture = this.createBackgroundTexture();

    this.colorizeMap();
    this.updateTexture(true);

    this.texture = PIXI.Texture.from(this.canvas);
    this.texture.source.scaleMode = 'nearest';
    this.sprite = new PIXI.Sprite(this.texture);
  }

  private createBackgroundTexture(): PIXI.Texture {
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = MAP_WIDTH;
    bgCanvas.height = MAP_HEIGHT;
    const bgCtx = bgCanvas.getContext('2d')!;
    const bgImg = bgCtx.createImageData(MAP_WIDTH, MAP_HEIGHT);
    const buf = new Uint32Array(bgImg.data.buffer);

    // Classic Liero dug-out dark chocolate-brown earth background
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const idx = y * MAP_WIDTH + x;
        const hash = (((x * 374761393 + y * 668265263) ^ (x * y)) >>> 24) & 0x0f;
        const grain = hash - 7;
        const r = Math.max(48, Math.min(115, 86 + grain));
        const g = Math.max(18, Math.min(60, 35 + Math.floor(grain * 0.55)));
        const b = Math.max(2, Math.min(18, 5 + Math.floor(grain * 0.25)));
        buf[idx] = packRGBA(r, g, b, 255);
      }
    }

    bgCtx.putImageData(bgImg, 0, 0);
    const tex = PIXI.Texture.from(bgCanvas);
    tex.source.scaleMode = 'nearest';
    return tex;
  }

  public generateMap(seed?: number) {
    this.core.generate(seed);
    this.collisionGrid = this.core.collisionGrid;
    this.colorizeMap();
  }

  private colorizeMap() {
    this.colorBuffer.fill(0);
    const rng = createSeededRng(this.core.seed ^ 0x517cc1b7);

    // Pass 1: Colorize solid dirt (1) and granite rocks (2)
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const idx = y * MAP_WIDTH + x;
        const cell = this.collisionGrid[idx];

        if (cell === 0) continue;

        if (cell === 2) {
          // Smooth shaded cool-grey Liero boulder
          const upLeftSolid =
            y > 2 && x > 2 &&
            this.collisionGrid[(y - 2) * MAP_WIDTH + (x - 2)] === 2 &&
            this.collisionGrid[(y - 4 >= 0 ? y - 4 : 0) * MAP_WIDTH + x] === 2;
          const downRightEdge =
            (y < MAP_HEIGHT - 2 && this.collisionGrid[(y + 2) * MAP_WIDTH + x] !== 2) ||
            (x < MAP_WIDTH - 2 && this.collisionGrid[y * MAP_WIDTH + (x + 2)] !== 2);
          const upLeftEdge =
            (y > 2 && this.collisionGrid[(y - 2) * MAP_WIDTH + x] !== 2) ||
            (x > 2 && this.collisionGrid[y * MAP_WIDTH + (x - 2)] !== 2);

          const grain = ((((x * 19349663) ^ (y * 83492791)) >>> 0) % 16) - 8;
          let shade = 128 + grain;
          if (upLeftEdge) shade = 166 + grain * 0.5;
          else if (downRightEdge) shade = 84 + grain * 0.5;
          else if (!upLeftSolid) shade = 148 + grain * 0.6;

          const v = Math.max(58, Math.min(196, Math.round(shade)));
          this.colorBuffer[idx] = packRGBA(v - 3, v, v + 5, 255);
          continue;
        }

        // Warm russet/amber Liero dirt texture
        const hash = (((x * 73856093) ^ (y * 19349663)) >>> 0) % 100;
        const clumping = Math.sin(x * 0.14 + y * 0.08) * Math.cos(y * 0.17 - x * 0.06);

        let r = 146;
        let g = 72;
        let b = 12;

        if (clumping > 0.35) {
          r += 14;
          g += 9;
          b += 3;
        } else if (clumping < -0.35) {
          r -= 14;
          g -= 8;
          b -= 3;
        }

        if (hash < 18) {
          // Fine lighter grit speck
          r += 22;
          g += 15;
          b += 7;
        } else if (hash > 84) {
          // Fine dark soil speck
          r -= 20;
          g -= 11;
          b -= 4;
        }

        // Subtle dark rim on exposed bottom/right edge of dirt
        const airRight = x < MAP_WIDTH - 1 && this.collisionGrid[y * MAP_WIDTH + x + 1] === 0;
        const airBelow = y < MAP_HEIGHT - 1 && this.collisionGrid[(y + 1) * MAP_WIDTH + x] === 0;
        if (airRight || airBelow) {
          r -= 28;
          g -= 16;
          b -= 4;
        }

        this.colorBuffer[idx] = packRGBA(
          Math.max(20, Math.min(255, r)),
          Math.max(10, Math.min(255, g)),
          Math.max(2, Math.min(255, b)),
          255
        );
      }
    }

    // Pass 2: Embed buried fossil skulls, bones, and small pebbles into solid dirt
    this.stampFossils(rng);

    // Pass 3: Compute soft drop shadows cast by terrain & rocks onto adjacent air
    this.recomputeShadows(0, 0, MAP_WIDTH - 1, MAP_HEIGHT - 1);
  }

  private stampFossils(rng: () => number) {
    // Stamp ~10 buried fossil skulls
    for (let s = 0; s < 10; s++) {
      const sx = Math.floor(32 + rng() * (MAP_WIDTH - 64));
      const sy = Math.floor(32 + rng() * (MAP_HEIGHT - 64));
      const flip = rng() < 0.5;
      this.stampSprite(SKULL_SPRITE, sx, sy, flip, packRGBA(202, 194, 134, 255), packRGBA(122, 86, 36, 255));
    }

    // Stamp ~16 buried bones
    for (let b = 0; b < 16; b++) {
      const bx = Math.floor(30 + rng() * (MAP_WIDTH - 60));
      const by = Math.floor(30 + rng() * (MAP_HEIGHT - 60));
      this.stampSprite(BONE_SPRITE, bx, by, false, packRGBA(196, 186, 132, 255), packRGBA(116, 74, 24, 255));
    }

    // Stamp ~45 tiny buried pebbles / fossils
    for (let p = 0; p < 45; p++) {
      const px = Math.floor(24 + rng() * (MAP_WIDTH - 48));
      const py = Math.floor(24 + rng() * (MAP_HEIGHT - 48));
      const rad = 1 + Math.floor(rng() * 2);
      const isWarmStone = rng() < 0.5;
      const col = isWarmStone ? packRGBA(116, 98, 82, 255) : packRGBA(174, 146, 102, 255);
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dy * dy <= rad * rad) {
            const tx = px + dx;
            const ty = py + dy;
            if (tx >= 14 && tx < MAP_WIDTH - 14 && ty >= 14 && ty < MAP_HEIGHT - 14) {
              const idx = ty * MAP_WIDTH + tx;
              if (this.collisionGrid[idx] === 1) {
                this.colorBuffer[idx] = col;
              }
            }
          }
        }
      }
    }
  }

  private stampSprite(
    sprite: string[],
    x0: number,
    y0: number,
    flipX: boolean,
    fgColor: number,
    shadowColor: number
  ) {
    const h = sprite.length;
    const w = sprite[0].length;
    for (let sy = 0; sy < h; sy++) {
      for (let sx = 0; sx < w; sx++) {
        const ch = sprite[sy][flipX ? w - 1 - sx : sx];
        if (ch !== 'X') continue;
        const tx = x0 + sx;
        const ty = y0 + sy;
        if (tx < 16 || tx >= MAP_WIDTH - 16 || ty < 16 || ty >= MAP_HEIGHT - 16) continue;
        const idx = ty * MAP_WIDTH + tx;
        if (this.collisionGrid[idx] === 1) {
          this.colorBuffer[idx] = fgColor;
          // Slight 1px dark rim under bone pixel
          if (ty + 1 < MAP_HEIGHT - 16 && this.collisionGrid[(ty + 1) * MAP_WIDTH + tx] === 1) {
            const belowChar = sy + 1 < h ? sprite[sy + 1][flipX ? w - 1 - sx : sx] : '.';
            if (belowChar !== 'X') {
              this.colorBuffer[(ty + 1) * MAP_WIDTH + tx] = shadowColor;
            }
          }
        }
      }
    }
  }

  private recomputeShadows(minX: number, minY: number, maxX: number, maxY: number) {
    const xStart = Math.max(0, minX);
    const yStart = Math.max(0, minY);
    const xEnd = Math.min(MAP_WIDTH - 1, maxX);
    const yEnd = Math.min(MAP_HEIGHT - 1, maxY);

    for (let y = yStart; y <= yEnd; y++) {
      for (let x = xStart; x <= xEnd; x++) {
        const idx = y * MAP_WIDTH + x;
        if (this.collisionGrid[idx] !== 0) continue;

        // Cast shadow from solid terrain/rocks up-left onto air (1..6px offset)
        let shadowAlpha = 0;
        for (let d = 1; d <= 5; d++) {
          const sx = x - d;
          const sy = y - d;
          if (sx >= 0 && sy >= 0 && this.collisionGrid[sy * MAP_WIDTH + sx] > 0) {
            shadowAlpha = Math.max(shadowAlpha, Math.round(165 - d * 28));
            break;
          }
          // Slightly wider vertical overhang shadow
          if (sy >= 0 && this.collisionGrid[sy * MAP_WIDTH + x] > 0) {
            shadowAlpha = Math.max(shadowAlpha, Math.round(125 - d * 22));
            break;
          }
        }

        this.colorBuffer[idx] = shadowAlpha > 0 ? packRGBA(20, 8, 0, shadowAlpha) : 0x00000000;
      }
    }
  }

  public updateTexture(full: boolean = false) {
    if (full) {
      const data32 = new Uint32Array(this.imageData.data.buffer);
      data32.set(this.colorBuffer);
    }
    this.ctx.putImageData(this.imageData, 0, 0);
    if (this.texture && this.texture.source) {
      this.texture.source.update();
    }
  }

  public carveCrater(cx: number, cy: number, radius: number): boolean {
    const modified = this.core.carveCrater(cx, cy, radius);
    if (!modified) return false;

    const minX = Math.max(0, Math.floor(cx - radius - 2));
    const maxX = Math.min(MAP_WIDTH - 1, Math.ceil(cx + radius + 7));
    const minY = Math.max(0, Math.floor(cy - radius - 2));
    const maxY = Math.min(MAP_HEIGHT - 1, Math.ceil(cy + radius + 7));

    // Recompute shadows over carved zone + 6px shadow apron
    this.recomputeShadows(minX, minY, maxX, maxY);

    // Sync local region to imageData
    const data32 = new Uint32Array(this.imageData.data.buffer);
    for (let y = minY; y <= maxY; y++) {
      const rowOffset = y * MAP_WIDTH;
      for (let x = minX; x <= maxX; x++) {
        const idx = rowOffset + x;
        data32[idx] = this.colorBuffer[idx];
      }
    }

    this.updateTexture(false);
    return true;
  }

  public applyCraters(craters: CraterEvent[]) {
    let any = false;
    for (const c of craters) {
      if (this.core.carveCrater(c.cx, c.cy, c.radius)) {
        const minX = Math.max(0, Math.floor(c.cx - c.radius - 2));
        const maxX = Math.min(MAP_WIDTH - 1, Math.ceil(c.cx + c.radius + 7));
        const minY = Math.max(0, Math.floor(c.cy - c.radius - 2));
        const maxY = Math.min(MAP_HEIGHT - 1, Math.ceil(c.cy + c.radius + 7));
        this.recomputeShadows(minX, minY, maxX, maxY);
        any = true;
      }
    }
    if (any) {
      this.updateTexture(true);
    }
  }

  public getPixel(x: number, y: number): number {
    return this.core.getPixel(x, y);
  }
}
