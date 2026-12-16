import type { CraterEvent } from '../types.ts';

export const MAP_WIDTH = 800;
export const MAP_HEIGHT = 600;

export const SPAWN_P1 = { x: 150, y: 260 };
export const SPAWN_P2 = { x: MAP_WIDTH - 150, y: 260 };

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CollisionTerrain {
  public collisionGrid: Uint8Array;
  public seed: number;

  constructor(seed?: number) {
    this.collisionGrid = new Uint8Array(MAP_WIDTH * MAP_HEIGHT);
    this.seed = seed ?? Math.floor(Math.random() * 0x7fffffff);
    this.generate(this.seed);
  }

  public generate(seed?: number) {
    this.seed = seed ?? Math.floor(Math.random() * 0x7fffffff);
    const rng = createSeededRng(this.seed);
    this.collisionGrid.fill(0);

    const phaseX = rng() * 100;
    const phaseY = rng() * 100;

    // Pass 1: Mostly covered subterranean dirt arena with small scattered air pockets
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const idx = y * MAP_WIDTH + x;

        if (x < 14 || x >= MAP_WIDTH - 14 || y < 14 || y >= MAP_HEIGHT - 14) {
          this.collisionGrid[idx] = 2; // Border bedrock
          continue;
        }

        const pocketA =
          Math.sin((x + phaseX) * 0.024) * Math.cos((y + phaseY) * 0.03) +
          Math.sin((x - y + phaseX) * 0.015) * 0.32;
        const isSmallAirPocket = pocketA > 0.86;

        this.collisionGrid[idx] = isSmallAirPocket ? 0 : 1;
      }
    }

    // Pass 2: Randomly place organic rounded indestructible boulders (type 2)
    const rockCount = 16;
    for (let r = 0; r < rockCount; r++) {
      const rx = 55 + rng() * (MAP_WIDTH - 110);
      const ry = 55 + rng() * (MAP_HEIGHT - 110);
      const radiusX = 14 + rng() * 14;
      const radiusY = 11 + rng() * 10;

      // Keep clear of spawn holes
      const d1 = Math.hypot(rx - SPAWN_P1.x, ry - SPAWN_P1.y);
      const d2 = Math.hypot(rx - SPAWN_P2.x, ry - SPAWN_P2.y);
      if (d1 < Math.max(radiusX, radiusY) + 46 || d2 < Math.max(radiusX, radiusY) + 46) {
        continue;
      }

      const seedAngle = rng() * Math.PI * 2;
      const minX = Math.max(14, Math.floor(rx - radiusX - 6));
      const maxX = Math.min(MAP_WIDTH - 15, Math.ceil(rx + radiusX + 6));
      const minY = Math.max(14, Math.floor(ry - radiusY - 6));
      const maxY = Math.min(MAP_HEIGHT - 15, Math.ceil(ry + radiusY + 6));

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const nx = (x - rx) / radiusX;
          const ny = (y - ry) / radiusY;
          const ang = Math.atan2(ny, nx);
          const wobble =
            1 +
            Math.sin(ang * 3 + seedAngle) * 0.12 +
            Math.cos(ang * 4 - seedAngle) * 0.07;
          if (nx * nx + ny * ny <= wobble * wobble) {
            this.collisionGrid[y * MAP_WIDTH + x] = 2;
          }
        }
      }
    }

    // Pass 3: Carve small starting holes for both players
    this.clearSpawnHole(SPAWN_P1.x, SPAWN_P1.y, 24);
    this.clearSpawnHole(SPAWN_P2.x, SPAWN_P2.y, 24);
  }

  private clearSpawnHole(cx: number, cy: number, radius: number) {
    const minX = Math.max(15, Math.floor(cx - radius));
    const maxX = Math.min(MAP_WIDTH - 16, Math.ceil(cx + radius));
    const minY = Math.max(15, Math.floor(cy - radius));
    const maxY = Math.min(MAP_HEIGHT - 16, Math.ceil(cy + radius));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= radius * radius && y <= cy + 12) {
          const idx = y * MAP_WIDTH + x;
          if (this.collisionGrid[idx] === 1) {
            this.collisionGrid[idx] = 0;
          }
        }
      }
    }
  }

  public carveCrater(cx: number, cy: number, radius: number): boolean {
    let modified = false;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(MAP_WIDTH - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(MAP_HEIGHT - 1, Math.ceil(cy + radius));
    const rSq = radius * radius;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= rSq) {
          const idx = y * MAP_WIDTH + x;
          if (this.collisionGrid[idx] === 1) {
            this.collisionGrid[idx] = 0;
            modified = true;
          }
        }
      }
    }
    return modified;
  }

  public applyCraters(craters: CraterEvent[]) {
    for (const c of craters) {
      this.carveCrater(c.cx, c.cy, c.radius);
    }
  }

  public getPixel(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= MAP_WIDTH || iy < 0 || iy >= MAP_HEIGHT) return 2;
    return this.collisionGrid[iy * MAP_WIDTH + ix];
  }
}
