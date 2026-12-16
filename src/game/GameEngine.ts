import type {
  CraterEvent,
  GameMode,
  Particle,
  PlayerInput,
  Projectile,
  SoundEvent,
  WeaponType,
  WormData
} from '../types.ts';
import { WEAPONS } from '../types.ts';
import { MAP_WIDTH, MAP_HEIGHT, SPAWN_P1, SPAWN_P2 } from './CollisionTerrain.ts';

export const MAX_PARTICLES = 3000;
const WEAPON_ORDER: WeaponType[] = ['bazooka', 'shotgun', 'chaingun', 'grenade', 'rope'];

// Close-range engagement threshold matching ~1 human split-screen viewport (319x360)
const AI_ENGAGE_RANGE = 280;

export interface TerrainAdapter {
  carveCrater(cx: number, cy: number, radius: number): boolean;
  getPixel(x: number, y: number): number;
  generateMap?(seed?: number): void;
  updateTexture?(full?: boolean): void;
}

export interface EngineCallbacks {
  onSound?: (ev: SoundEvent) => void;
  onCrater?: (crater: CraterEvent) => void;
  onParticleBurst?: (x: number, y: number, color: number, count: number) => void;
}

export class GameEngine {
  public terrain: TerrainAdapter;
  public worms: WormData[] = [];
  public projectiles: Projectile[] = [];
  public particles: Particle[] = [];
  public matchTicks: number = 0;
  public gameOver: boolean = false;
  public winnerId: number | null = null;
  public matchMode: GameMode;

  private callbacks: EngineCallbacks;
  private nextProjectileId: number = 1;
  private particleCursor: number = 0;
  private accumulator: number = 0;
  private stepInterval: number = 1000 / 60;
  private scores: [number, number] = [0, 0];
  private customNames: [string, string] | null = null;

  constructor(
    terrain: TerrainAdapter,
    matchMode: GameMode = 'ai',
    callbacks: EngineCallbacks = {},
    names?: [string, string]
  ) {
    this.terrain = terrain;
    this.matchMode = matchMode;
    this.callbacks = callbacks;
    if (names) this.customNames = names;
    this.initParticlePool();
    this.initWorms();
  }

  private emitSound(ev: SoundEvent) {
    if (this.callbacks.onSound) {
      this.callbacks.onSound(ev);
    }
  }

  private carve(cx: number, cy: number, radius: number): boolean {
    const modified = this.terrain.carveCrater(cx, cy, radius);
    if (modified && this.callbacks.onCrater) {
      this.callbacks.onCrater({ cx, cy, radius });
    }
    return modified;
  }

  private initParticlePool() {
    this.particles = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        color: 0xffffff,
        alpha: 1,
        life: 0,
        maxLife: 1,
        size: 2
      };
    }
    this.particleCursor = 0;
  }

  public initWorms() {
    const p1Name = this.customNames?.[0] || 'Worm 1';
    const p2Name =
      this.customNames?.[1] ||
      (this.matchMode === 'ai'
        ? 'Worm 2 (AI)'
        : this.matchMode === 'practice'
          ? 'Target Dummy'
          : 'Worm 2');

    this.worms = [
      {
        id: 0,
        name: p1Name,
        x: SPAWN_P1.x,
        y: SPAWN_P1.y,
        vx: 0,
        vy: 0,
        aimPitch: -0.1,
        angle: -0.1,
        health: 100,
        maxHealth: 100,
        facing: 1,
        walkPhase: 0,
        currentWeapon: 'bazooka',
        weapons: { bazooka: 8, shotgun: 12, chaingun: 60, grenade: 6, rope: -1 },
        reloadTimers: { bazooka: 0, shotgun: 0, chaingun: 0, grenade: 0, rope: 0 },
        fireCooldown: 0,
        digCooldown: 0,
        muzzleFlashTimer: 0,
        weaponTooltipTimer: 0,
        rope: { active: false, x: 0, y: 0, length: 0 },
        isJumping: false,
        score: this.scores[0],
        color: 0x2ecc71 // Classic Liero Green
      },
      {
        id: 1,
        name: p2Name,
        x: SPAWN_P2.x,
        y: SPAWN_P2.y,
        vx: 0,
        vy: 0,
        aimPitch: -0.1,
        angle: Math.PI + 0.1,
        health: 100,
        maxHealth: 100,
        facing: -1,
        walkPhase: 0,
        currentWeapon: 'bazooka',
        weapons: { bazooka: 8, shotgun: 12, chaingun: 60, grenade: 6, rope: -1 },
        reloadTimers: { bazooka: 0, shotgun: 0, chaingun: 0, grenade: 0, rope: 0 },
        fireCooldown: 0,
        digCooldown: 0,
        muzzleFlashTimer: 0,
        weaponTooltipTimer: 0,
        rope: { active: false, x: 0, y: 0, length: 0 },
        isJumping: false,
        score: this.scores[1],
        color: 0x38bdf8, // Bright Sky-Cyan
        isAI: this.matchMode === 'ai',
        aiState: {
          moveDir: -1,
          decisionTimer: 0,
          jumpTimer: 0,
          ropeTimer: 0,
          firePauseTimer: 30,
          desiredWeapon: 'bazooka'
        }
      }
    ];
    this.matchTicks = 0;
  }

  public update(deltaMs: number, inputs: [PlayerInput, PlayerInput]) {
    if (this.gameOver) return;

    const clampedDelta = Math.min(deltaMs, 100);
    this.accumulator += clampedDelta;

    while (this.accumulator >= this.stepInterval) {
      this.fixedStep(inputs);
      this.accumulator -= this.stepInterval;
    }
  }

  public fixedStep(inputs: [PlayerInput, PlayerInput]) {
    if (this.gameOver) return;
    this.matchTicks++;

    for (let i = 0; i < this.worms.length; i++) {
      const worm = this.worms[i];

      if (worm.fireCooldown > 0) worm.fireCooldown--;
      if (worm.digCooldown > 0) worm.digCooldown--;
      if (worm.muzzleFlashTimer > 0) worm.muzzleFlashTimer--;
      if (worm.weaponTooltipTimer > 0) worm.weaponTooltipTimer--;

      for (const wType of WEAPON_ORDER) {
        if (worm.reloadTimers[wType] > 0) {
          worm.reloadTimers[wType]--;
          if (worm.reloadTimers[wType] === 0) {
            worm.weapons[wType] = WEAPONS[wType].maxAmmo;
          }
        }
      }

      if (this.matchMode === 'practice' && worm.id === 1) {
        if (worm.health <= 0) {
          worm.health = worm.maxHealth;
          this.spawnParticles(worm.x, worm.y, 0x34d399, 24);
        }
      } else if (worm.isAI) {
        this.runAI(worm);
      } else if (this.matchMode === 'hotseat' || this.matchMode === 'online' || worm.id === 0) {
        this.handlePlayerInput(worm, inputs[i]);
      }

      this.updateWormPhysics(worm);

      if (worm.rope.active) {
        this.updateRopePhysics(worm, worm.isAI ? null : inputs[i]);
      }
    }

    this.updateProjectiles();
    this.updateParticles();
  }

  private handlePlayerInput(worm: WormData, input: PlayerInput) {
    if (input.switchWeapon && input.switchWeapon !== worm.currentWeapon) {
      worm.currentWeapon = input.switchWeapon;
      worm.weaponTooltipTimer = 120;
    } else if (input.cycleWeapon) {
      const idx = WEAPON_ORDER.indexOf(worm.currentWeapon);
      worm.currentWeapon = WEAPON_ORDER[(idx + 1) % WEAPON_ORDER.length];
      worm.weaponTooltipTimer = 120;
    }

    if (!worm.rope.active) {
      if (input.up) worm.aimPitch -= 0.055;
      if (input.down) worm.aimPitch += 0.055;
      worm.aimPitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, worm.aimPitch));
    }

    let moveDir = 0;
    if (input.left) {
      moveDir -= 1;
      worm.facing = -1;
    }
    if (input.right) {
      moveDir += 1;
      worm.facing = 1;
    }

    worm.angle = worm.facing === 1 ? worm.aimPitch : Math.PI - worm.aimPitch;

    if (moveDir !== 0 && !worm.rope.active) {
      const walkSpeed = input.dig ? 1.15 : 1.75;
      this.moveWormWithSlope(worm, moveDir * walkSpeed);
      worm.walkPhase += 0.35;
    } else if (moveDir !== 0 && worm.rope.active) {
      worm.vx += moveDir * 0.22;
    } else if (!worm.rope.active) {
      worm.vx *= 0.82;
    }

    if (input.dig && !worm.rope.active) {
      this.digForward(worm);
    }

    if (input.jump && !worm.rope.active) {
      if (this.isGrounded(worm.x, worm.y)) {
        worm.vy = -5.8;
        worm.isJumping = true;
        this.emitSound('jump');
      }
    } else if (input.jump && worm.rope.active) {
      worm.rope.active = false;
      worm.vy = Math.min(worm.vy, -3.5);
    }

    if (input.ropeToggle) {
      if (!worm.rope.active) {
        this.fireRope(worm);
      } else {
        worm.rope.active = false;
      }
    }

    if (input.fire) {
      if (worm.currentWeapon === 'rope') {
        if (worm.fireCooldown <= 0) {
          if (!worm.rope.active) {
            this.fireRope(worm);
          } else {
            worm.rope.active = false;
          }
          worm.fireCooldown = WEAPONS.rope.cooldown;
        }
      } else {
        this.fireWeapon(worm);
      }
    }
  }

  private digForward(worm: WormData) {
    if (worm.digCooldown > 0) return;
    worm.digCooldown = 7;

    const digDist = 9;
    const cx = worm.x + Math.cos(worm.angle) * digDist;
    const cy = worm.y + Math.sin(worm.angle) * digDist;

    const carved = this.carve(cx, cy, 10.5);
    if (carved) {
      this.emitSound('dig');
      this.spawnParticles(cx, cy, 0xa85512, 6);

      const stepX = worm.x + Math.cos(worm.angle) * 1.4;
      const stepY = worm.y + Math.sin(worm.angle) * 1.0;
      if (!this.hasBodyCollision(stepX, stepY)) {
        worm.x = stepX;
        worm.y = stepY;
      }
    }
  }

  private runAI(worm: WormData) {
    const target = this.worms[0];
    const ai = worm.aiState!;
    ai.decisionTimer--;
    if (ai.jumpTimer > 0) ai.jumpTimer--;
    if (ai.ropeTimer > 0) ai.ropeTimer--;
    if (ai.firePauseTimer > 0) ai.firePauseTimer--;

    const dx = target.x - worm.x;
    const dy = target.y - worm.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    worm.facing = dx >= 0 ? 1 : -1;

    const hasLOS = this.hasLineOfSight(worm.x, worm.y - 4, target.x, target.y - 4);
    let nextWeapon: WeaponType = 'bazooka';
    if (dist < 130 && hasLOS) {
      nextWeapon = 'shotgun';
    } else if (dist < 220 && hasLOS) {
      nextWeapon = 'chaingun';
    } else if (dy > 20 && dist < 210 && hasLOS) {
      nextWeapon = 'grenade';
    } else {
      nextWeapon = 'bazooka';
    }

    if (nextWeapon !== worm.currentWeapon) {
      worm.currentWeapon = nextWeapon;
      worm.weaponTooltipTimer = 90;
    }

    let targetAngle = Math.atan2(dy, dx);
    if (worm.currentWeapon === 'bazooka' || worm.currentWeapon === 'grenade') {
      const arcLead = Math.min(0.45, dist / 520);
      targetAngle = Math.atan2(dy - dist * arcLead * 0.4, dx);
    }
    const desiredPitch = worm.facing === 1 ? targetAngle : Math.PI - targetAngle;
    const clampedPitch = Math.max(-Math.PI / 2 + 0.08, Math.min(Math.PI / 2 - 0.08, desiredPitch));
    worm.aimPitch += (clampedPitch - worm.aimPitch) * 0.14;
    worm.angle = worm.facing === 1 ? worm.aimPitch : Math.PI - worm.aimPitch;

    if (ai.decisionTimer <= 0) {
      ai.decisionTimer = 25 + Math.floor(Math.random() * 35);
      if (dist > 150) {
        ai.moveDir = dx > 0 ? 1 : -1;
      } else if (dist < 70) {
        ai.moveDir = dx > 0 ? -1 : 1;
      } else {
        ai.moveDir = Math.random() < 0.3 ? 0 : Math.random() < 0.5 ? 1 : -1;
      }
    }

    if (ai.moveDir !== 0 && !worm.rope.active) {
      const prevX = worm.x;
      this.moveWormWithSlope(worm, ai.moveDir * 1.4);
      worm.walkPhase += 0.3;

      if (Math.abs(worm.x - prevX) < 0.25) {
        const aheadX = worm.x + Math.cos(worm.angle) * 10;
        const aheadY = worm.y + Math.sin(worm.angle) * 10;
        const aheadCell = this.terrain.getPixel(aheadX, aheadY);

        if (aheadCell === 1) {
          this.digForward(worm);
        } else if (ai.jumpTimer <= 0 && this.isGrounded(worm.x, worm.y)) {
          worm.vy = -5.6;
          ai.jumpTimer = 45;
          worm.aimPitch = dy < 0 ? -0.75 : 0.45;
        }
      }
    }

    if (worm.rope.active && ai.ropeTimer < 105) {
      worm.rope.active = false;
    }

    if (dist <= AI_ENGAGE_RANGE && worm.fireCooldown <= 0 && ai.firePauseTimer <= 0) {
      if (hasLOS || dist < 140) {
        this.fireWeapon(worm);
        ai.firePauseTimer =
          worm.currentWeapon === 'chaingun'
            ? 8 + Math.floor(Math.random() * 8)
            : 35 + Math.floor(Math.random() * 35);
      }
    }
  }

  private hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.min(90, Math.floor(dist / 6));
    if (steps <= 1) return true;
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 2; i < steps; i++) {
      if (this.terrain.getPixel(x1 + sx * i, y1 + sy * i) > 0) {
        return false;
      }
    }
    return true;
  }

  private isGrounded(x: number, y: number): boolean {
    return (
      this.terrain.getPixel(x, y + 7) > 0 ||
      this.terrain.getPixel(x - 3, y + 7) > 0 ||
      this.terrain.getPixel(x + 3, y + 7) > 0
    );
  }

  private hasBodyCollision(x: number, y: number): boolean {
    return (
      this.terrain.getPixel(x - 4, y - 5) > 0 ||
      this.terrain.getPixel(x + 4, y - 5) > 0 ||
      this.terrain.getPixel(x - 4, y + 5) > 0 ||
      this.terrain.getPixel(x + 4, y + 5) > 0 ||
      this.terrain.getPixel(x, y) > 0
    );
  }

  private moveWormWithSlope(worm: WormData, speed: number) {
    const targetX = worm.x + speed;
    const targetY = worm.y;

    for (let step = 0; step <= 3; step++) {
      if (!this.hasBodyCollision(targetX, targetY - step)) {
        worm.x = targetX;
        worm.y = targetY - step;
        return;
      }
    }
  }

  private updateWormPhysics(worm: WormData) {
    if (!worm.rope.active) {
      worm.vy += 0.32;
      if (worm.vy > 9) worm.vy = 9;
      worm.vx *= 0.9;

      const nextX = worm.x + worm.vx;
      if (!this.hasBodyCollision(nextX, worm.y)) {
        worm.x = nextX;
      } else {
        let stepped = false;
        for (let step = 1; step <= 3; step++) {
          if (!this.hasBodyCollision(nextX, worm.y - step)) {
            worm.x = nextX;
            worm.y -= step;
            stepped = true;
            break;
          }
        }
        if (!stepped) {
          worm.vx = 0;
        }
      }

      const steps = Math.max(1, Math.ceil(Math.abs(worm.vy)));
      const stepY = worm.vy / steps;
      for (let s = 0; s < steps; s++) {
        if (!this.hasBodyCollision(worm.x, worm.y + stepY)) {
          worm.y += stepY;
        } else {
          if (worm.vy > 0) {
            worm.isJumping = false;
          }
          worm.vy = 0;
          break;
        }
      }
    }

    worm.x = Math.max(20, Math.min(MAP_WIDTH - 20, worm.x));
    worm.y = Math.max(20, Math.min(MAP_HEIGHT - 20, worm.y));
  }

  private fireRope(worm: WormData) {
    let rx = worm.x;
    let ry = worm.y;
    const aimAngle = worm.angle;
    const maxDist = 280;
    let hit = false;

    for (let d = 6; d < maxDist; d += 3) {
      rx = worm.x + Math.cos(aimAngle) * d;
      ry = worm.y + Math.sin(aimAngle) * d;
      if (this.terrain.getPixel(rx, ry) > 0) {
        hit = true;
        break;
      }
    }

    if (hit) {
      worm.rope.active = true;
      worm.rope.x = rx;
      worm.rope.y = ry;
      const dx = worm.x - rx;
      const dy = worm.y - ry;
      worm.rope.length = Math.max(24, Math.sqrt(dx * dx + dy * dy));
      this.emitSound('rope');
    }
  }

  private updateRopePhysics(worm: WormData, input: PlayerInput | null) {
    if (this.terrain.getPixel(worm.rope.x, worm.rope.y) === 0) {
      worm.rope.active = false;
      return;
    }

    if (input) {
      if (input.up) {
        worm.rope.length = Math.max(20, worm.rope.length - 2.6);
      }
      if (input.down) {
        worm.rope.length = Math.min(280, worm.rope.length + 2.6);
      }
    }

    const rx = worm.rope.x;
    const ry = worm.rope.y;

    worm.vy += 0.28;
    worm.vx *= 0.992;
    worm.vy *= 0.992;

    const nextX = worm.x + worm.vx;
    const nextY = worm.y + worm.vy;

    if (!this.hasBodyCollision(nextX, nextY)) {
      worm.x = nextX;
      worm.y = nextY;
    } else {
      worm.vx *= -0.3;
      worm.vy *= -0.3;
    }

    const dx = worm.x - rx;
    const dy = worm.y - ry;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > worm.rope.length && dist > 0.001) {
      const nx = dx / dist;
      const ny = dy / dist;
      const clampedX = rx + nx * worm.rope.length;
      const clampedY = ry + ny * worm.rope.length;

      if (!this.hasBodyCollision(clampedX, clampedY)) {
        worm.x = clampedX;
        worm.y = clampedY;
      }

      const radialVel = worm.vx * nx + worm.vy * ny;
      if (radialVel > 0) {
        worm.vx -= radialVel * nx;
        worm.vy -= radialVel * ny;
      }
    }
  }

  private fireWeapon(worm: WormData) {
    const weapon = WEAPONS[worm.currentWeapon];
    if (worm.fireCooldown > 0) return;

    if (weapon.ammo !== -1 && worm.weapons[worm.currentWeapon] <= 0) {
      if (worm.reloadTimers[worm.currentWeapon] === 0) {
        worm.reloadTimers[worm.currentWeapon] = weapon.reloadFrames;
      }
      return;
    }

    worm.fireCooldown = weapon.cooldown;
    worm.muzzleFlashTimer = 4;

    if (weapon.ammo !== -1) {
      worm.weapons[worm.currentWeapon]--;
      if (worm.weapons[worm.currentWeapon] === 0) {
        worm.reloadTimers[worm.currentWeapon] = weapon.reloadFrames;
      }
    }

    const muzzleX = worm.x + Math.cos(worm.angle) * 11;
    const muzzleY = worm.y + Math.sin(worm.angle) * 11;

    if (worm.currentWeapon === 'bazooka') {
      const speed = 8.8;
      this.projectiles.push({
        id: this.nextProjectileId++,
        type: 'bazooka',
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: Math.cos(worm.angle) * speed + worm.vx * 0.25,
        vy: Math.sin(worm.angle) * speed + worm.vy * 0.25,
        ownerId: worm.id,
        radius: 26,
        damage: weapon.damage,
        gravity: 0.22
      });
      this.spawnParticles(muzzleX, muzzleY, 0xfbbf24, 6);
      this.emitSound('bazooka');
    } else if (worm.currentWeapon === 'shotgun') {
      this.emitSound('shotgun');
      worm.vx -= Math.cos(worm.angle) * 1.4;
      worm.vy -= Math.sin(worm.angle) * 1.0;
      const pelletSpeed = 11.5;
      for (let i = 0; i < 6; i++) {
        const spreadAngle = worm.angle + (i - 2.5) * 0.055 + (Math.random() - 0.5) * 0.03;
        const speed = pelletSpeed + (Math.random() - 0.5) * 1.6;
        this.projectiles.push({
          id: this.nextProjectileId++,
          type: 'shotgun',
          x: muzzleX,
          y: muzzleY,
          prevX: muzzleX,
          prevY: muzzleY,
          vx: Math.cos(spreadAngle) * speed + worm.vx * 0.2,
          vy: Math.sin(spreadAngle) * speed + worm.vy * 0.2,
          ownerId: worm.id,
          radius: 4.5,
          damage: weapon.damage,
          gravity: 0.05,
          life: 28
        });
      }
      this.spawnParticles(muzzleX, muzzleY, 0xfef08a, 6);
    } else if (worm.currentWeapon === 'chaingun') {
      this.emitSound('chaingun');
      const spread = (Math.random() - 0.5) * 0.09;
      const bulletAngle = worm.angle + spread;
      const bulletSpeed = 13.0;
      this.projectiles.push({
        id: this.nextProjectileId++,
        type: 'chaingun',
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: Math.cos(bulletAngle) * bulletSpeed + worm.vx * 0.2,
        vy: Math.sin(bulletAngle) * bulletSpeed + worm.vy * 0.2,
        ownerId: worm.id,
        radius: 3.5,
        damage: weapon.damage,
        gravity: 0.03,
        life: 32
      });
      this.spawnParticles(worm.x, worm.y - 3, 0xfacc15, 2);
    } else if (worm.currentWeapon === 'grenade') {
      const speed = 7.2;
      this.projectiles.push({
        id: this.nextProjectileId++,
        type: 'grenade',
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: Math.cos(worm.angle) * speed + worm.vx * 0.35,
        vy: Math.sin(worm.angle) * speed + worm.vy * 0.35 - 1.0,
        ownerId: worm.id,
        radius: 30,
        damage: weapon.damage,
        gravity: 0.22,
        fuse: 120,
        bounces: 0
      });
      this.emitSound('bazooka');
    }
  }

  private updateProjectiles() {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.prevX = proj.x;
      proj.prevY = proj.y;

      proj.vy += proj.gravity;

      if (proj.type === 'bazooka') {
        this.spawnParticles(proj.x, proj.y, 0x94a3b8, 1);
      } else if (proj.type === 'shotgun' || proj.type === 'chaingun') {
        // Glowing trail sparks behind bullet/pellet just like Liero!
        if (Math.random() < 0.7) {
          this.spawnParticles(proj.x, proj.y, 0xfacc15, 1);
        }
      }

      if (proj.fuse !== undefined) {
        proj.fuse--;
        if (proj.fuse <= 0) {
          this.explode(proj.x, proj.y, proj.radius, proj.damage);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      if (proj.life !== undefined) {
        proj.life--;
        if (proj.life <= 0) {
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // Sub-step fast bullets & pellets so they never tunnel through worms or thin dirt
      const subSteps = proj.type === 'shotgun' || proj.type === 'chaingun' ? 4 : 1;
      const sx = proj.vx / subSteps;
      const sy = proj.vy / subSteps;
      let removed = false;

      for (let s = 0; s < subSteps; s++) {
        const nextX = proj.x + sx;
        const nextY = proj.y + sy;

        // Check worm collision
        let hitWorm = false;
        for (const w of this.worms) {
          if (w.id === proj.ownerId && (proj.fuse === undefined || proj.fuse > 105)) continue;
          const dwx = w.x - nextX;
          const dwy = w.y - nextY;
          if (dwx * dwx + dwy * dwy < 100) {
            if (proj.type === 'shotgun' || proj.type === 'chaingun') {
              w.health = Math.max(0, w.health - proj.damage);
              const mag = Math.hypot(proj.vx, proj.vy) || 1;
              w.vx += (proj.vx / mag) * 1.4;
              w.vy += (proj.vy / mag) * 1.0 - 0.6;
              this.spawnBlood(nextX, nextY, 9);
              this.checkGameOver();
            } else {
              this.explode(nextX, nextY, proj.radius, proj.damage);
            }
            this.projectiles.splice(i, 1);
            hitWorm = true;
            removed = true;
            break;
          }
        }
        if (hitWorm) break;

        // Check terrain collision
        if (this.terrain.getPixel(nextX, nextY) > 0) {
          if (proj.type === 'grenade') {
            const hitX = this.terrain.getPixel(nextX, proj.y) > 0;
            const hitY = this.terrain.getPixel(proj.x, nextY) > 0;
            if (hitX) proj.vx *= -0.58;
            if (hitY) proj.vy *= -0.58;
            if (!hitX && !hitY) {
              proj.vx *= -0.55;
              proj.vy *= -0.55;
            }
            proj.vx *= 0.85;
            break;
          } else if (proj.type === 'shotgun' || proj.type === 'chaingun') {
            this.carve(nextX, nextY, proj.radius);
            this.spawnParticles(nextX, nextY, 0xf59e0b, 4);
            this.spawnParticles(nextX, nextY, 0x92400e, 4);
            this.projectiles.splice(i, 1);
            removed = true;
            break;
          } else {
            this.explode(nextX, nextY, proj.radius, proj.damage);
            this.projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }

        proj.x = nextX;
        proj.y = nextY;
      }

      if (removed) continue;
    }
  }

  private explode(x: number, y: number, radius: number, damage: number) {
    this.emitSound('explosion');
    this.carve(x, y, radius);
    this.spawnParticles(x, y, 0xf97316, 32);
    this.spawnParticles(x, y, 0xfacc15, 22);
    this.spawnParticles(x, y, 0x9a3412, 24);
    this.spawnParticles(x, y, 0x475569, 14);

    const blastRange = radius + 18;
    for (const w of this.worms) {
      const dx = w.x - x;
      const dy = w.y - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < blastRange) {
        const factor = 1 - dist / blastRange;
        const dmg = Math.round(damage * Math.max(0.25, factor));
        w.health = Math.max(0, w.health - dmg);
        const nx = dx / (dist || 1);
        const ny = dy / (dist || 1);
        w.vx += nx * factor * 7.5;
        w.vy += ny * factor * 7.5 - 3.2;
        this.spawnBlood(w.x, w.y, 16);
      }
    }

    this.checkGameOver();
  }

  public spawnParticles(x: number, y: number, color: number, count: number) {
    if (this.callbacks.onParticleBurst) {
      this.callbacks.onParticleBurst(x, y, color, count);
    }
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 4.2 + 0.7;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 0.5;
      p.color = color;
      p.alpha = 1.0;
      p.life = 0;
      p.maxLife = Math.random() * 24 + 14;
      p.size = Math.random() > 0.65 ? 2 : 1.5;
    }
  }

  private spawnBlood(x: number, y: number, count: number) {
    this.spawnParticles(x, y, 0xdc2626, count);
  }

  private updateParticles() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.life++;
      p.alpha = Math.max(0, 1 - p.life / p.maxLife);

      if (p.life >= p.maxLife || this.terrain.getPixel(p.x, p.y) > 0) {
        p.active = false;
      }
    }
  }

  private checkGameOver() {
    if (this.matchMode === 'practice') return;

    for (const w of this.worms) {
      if (w.health <= 0 && !this.gameOver) {
        this.gameOver = true;
        const winner = this.worms.find((worm) => worm.id !== w.id);
        if (winner) {
          this.winnerId = winner.id;
          this.scores[winner.id]++;
          winner.score = this.scores[winner.id];
        }
      }
    }
  }

  public restartMatch(seed?: number) {
    if (this.terrain.generateMap) {
      this.terrain.generateMap(seed);
    }
    if (this.terrain.updateTexture) {
      this.terrain.updateTexture(true);
    }
    this.initWorms();
    this.projectiles = [];
    this.initParticlePool();
    this.gameOver = false;
    this.winnerId = null;
  }
}
