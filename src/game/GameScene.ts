import * as PIXI from 'pixi.js';
import { TerrainEngine, MAP_WIDTH, MAP_HEIGHT } from '../terrain.ts';
import { GameEngine, MAX_PARTICLES } from './GameEngine.ts';
import { soundManager } from '../audio.ts';
import type {
  AllKeybinds,
  GameHUDState,
  GameMode,
  Particle,
  PlayerInput,
  Projectile,
  ServerToClientMessage,
  WeaponType,
  WormData
} from '../types.ts';
import { WEAPONS } from '../types.ts';

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 360;
const DIVIDER_WIDTH = 2;
const SPLIT_WIDTH = (VIEW_WIDTH - DIVIDER_WIDTH) / 2; // 319

function createEmptyInput(): PlayerInput {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    fire: false,
    dig: false,
    ropeToggle: false,
    switchWeapon: null,
    cycleWeapon: false
  };
}

export interface OnlineSessionConfig {
  ws: WebSocket;
  playerId: 0 | 1;
  seed: number;
  initialCraters: Array<{ cx: number; cy: number; radius: number }>;
  names: [string, string];
}

export class GameScene {
  public app!: PIXI.Application;
  public terrain!: TerrainEngine;
  public engine!: GameEngine;

  private containerElement: HTMLElement;
  private matchMode: GameMode;
  private keybinds: AllKeybinds;
  private onlineConfig?: OnlineSessionConfig;
  private inputPaused: boolean = false;
  private destroyed: boolean = false;

  private isSplitScreen: boolean;
  private viewportLeft!: PIXI.Container;
  private viewportRight?: PIXI.Container;
  private worldLeft!: PIXI.Container;
  private worldRight?: PIXI.Container;
  private graphicsLeft!: PIXI.Graphics;
  private graphicsRight?: PIXI.Graphics;
  private tooltipsLeft: PIXI.Text[] = [];
  private tooltipsRight: PIXI.Text[] = [];

  private cam1 = { x: 150, y: 260 };
  private cam2 = { x: MAP_WIDTH - 150, y: 260 };

  private keysDown = new Set<string>();
  private input1: PlayerInput = createEmptyInput();
  private input2: PlayerInput = createEmptyInput();

  // Online mode mirrored state
  private onlineWorms: WormData[] = [];
  private onlineProjectiles: Projectile[] = [];
  private onlineParticles: Particle[] = [];
  private onlineParticleCursor: number = 0;
  private onlineMatchTicks: number = 0;
  private onlineGameOver: boolean = false;
  private onlineWinnerId: number | null = null;
  private lastOnlineInputSig: string = '';

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onWsMessageBound?: (ev: MessageEvent) => void;
  private onStateUpdate?: (state: GameHUDState) => void;
  private hudSyncCounter: number = 0;

  constructor(
    containerElement: HTMLElement,
    matchMode: GameMode,
    keybinds: AllKeybinds,
    onStateUpdate?: (state: GameHUDState) => void,
    onlineConfig?: OnlineSessionConfig
  ) {
    this.containerElement = containerElement;
    this.matchMode = matchMode;
    this.keybinds = keybinds;
    this.onStateUpdate = onStateUpdate;
    this.onlineConfig = onlineConfig;
    this.isSplitScreen = matchMode !== 'online';

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);

    if (this.matchMode === 'online') {
      this.initOnlineParticles();
    }

    this.initPixi();
  }

  private initOnlineParticles() {
    this.onlineParticles = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.onlineParticles[i] = {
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
  }

  private spawnOnlineParticles(x: number, y: number, color: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.onlineParticles[this.onlineParticleCursor];
      this.onlineParticleCursor = (this.onlineParticleCursor + 1) % MAX_PARTICLES;
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 4.2 + 0.7;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 0.5;
      p.color = color;
      p.alpha = 1;
      p.life = 0;
      p.maxLife = Math.random() * 24 + 14;
      p.size = Math.random() > 0.65 ? 2 : 1.5;
    }
  }

  private updateOnlineParticles() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.onlineParticles[i];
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

  public setKeybinds(binds: AllKeybinds) {
    this.keybinds = binds;
    this.keysDown.clear();
  }

  public setInputPaused(paused: boolean) {
    this.inputPaused = paused;
    if (paused) {
      this.keysDown.clear();
    }
  }

  private async initPixi() {
    PIXI.TextureStyle.defaultOptions.scaleMode = 'nearest';

    const app = new PIXI.Application();
    await app.init({
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      antialias: false,
      roundPixels: true,
      background: '#562304'
    });

    if (this.destroyed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    const canvas = this.app.canvas;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.imageRendering = 'pixelated';
    canvas.style.display = 'block';

    this.containerElement.innerHTML = '';
    this.containerElement.appendChild(canvas);

    this.terrain = new TerrainEngine(this.onlineConfig?.seed);
    if (this.onlineConfig?.initialCraters?.length) {
      this.terrain.applyCraters(this.onlineConfig.initialCraters);
    }

    this.engine = new GameEngine(
      this.terrain,
      this.matchMode,
      {
        onSound: (ev) => soundManager.playEvent(ev)
      },
      this.onlineConfig?.names
    );

    if (this.matchMode === 'online') {
      this.onlineWorms = this.engine.worms;
      this.attachOnlineSocket();
    }

    const focusIdx = this.onlineConfig ? this.onlineConfig.playerId : 0;
    this.cam1.x = this.engine.worms[focusIdx].x;
    this.cam1.y = this.engine.worms[focusIdx].y;
    this.cam2.x = this.engine.worms[1].x;
    this.cam2.y = this.engine.worms[1].y;

    this.setupViewports();
    this.setupInputListeners();

    this.app.ticker.add((ticker) => {
      if (this.destroyed) return;

      this.syncHeldKeysToInputs();

      if (this.matchMode === 'online') {
        this.sendOnlineInputIfNeeded();
        this.updateOnlineParticles();
        this.renderOnlineGame();
      } else {
        this.engine.update(ticker.deltaMS, [this.input1, this.input2]);
        this.clearOneShotInputs();
        this.renderLocalGame();
      }

      this.hudSyncCounter++;
      if (this.onStateUpdate && (this.hudSyncCounter % 4 === 0 || this.isMatchOver())) {
        const worms = this.matchMode === 'online' ? this.onlineWorms : this.engine.worms;
        this.onStateUpdate({
          matchSeconds: Math.floor(
            (this.matchMode === 'online' ? this.onlineMatchTicks : this.engine.matchTicks) / 60
          ),
          worms: worms.map((w) => ({
            ...w,
            weapons: { ...w.weapons },
            reloadTimers: { ...w.reloadTimers },
            rope: { ...w.rope }
          })),
          gameOver: this.isMatchOver(),
          winnerId: this.matchMode === 'online' ? this.onlineWinnerId : this.engine.winnerId,
          matchMode: this.matchMode
        });
      }
    });
  }

  private isMatchOver(): boolean {
    return this.matchMode === 'online' ? this.onlineGameOver : this.engine.gameOver;
  }

  private clearOneShotInputs() {
    this.input1.jump = false;
    this.input1.ropeToggle = false;
    this.input1.switchWeapon = null;
    this.input1.cycleWeapon = false;

    this.input2.jump = false;
    this.input2.ropeToggle = false;
    this.input2.switchWeapon = null;
    this.input2.cycleWeapon = false;
  }

  private attachOnlineSocket() {
    if (!this.onlineConfig) return;
    const { ws } = this.onlineConfig;

    this.onWsMessageBound = (ev: MessageEvent) => {
      if (this.destroyed) return;
      try {
        const msg = JSON.parse(ev.data) as ServerToClientMessage;
        if (msg.type === 'match:start') {
          this.terrain.generateMap(msg.seed);
          if (msg.craters.length > 0) {
            this.terrain.applyCraters(msg.craters);
          } else {
            this.terrain.updateTexture(true);
          }
          this.initOnlineParticles();
          this.onlineProjectiles = [];
          this.onlineGameOver = false;
          this.onlineWinnerId = null;
          this.onlineMatchTicks = 0;
        } else if (msg.type === 'match:state') {
          this.onlineMatchTicks = msg.matchTicks;
          this.onlineWorms = msg.worms;
          this.onlineProjectiles = msg.projectiles;
          this.onlineGameOver = msg.gameOver;
          this.onlineWinnerId = msg.winnerId;

          if (msg.craters.length > 0) {
            this.terrain.applyCraters(msg.craters);
          }
          for (const s of msg.sounds) {
            soundManager.playEvent(s);
          }
          for (const pb of msg.particles) {
            this.spawnOnlineParticles(pb.x, pb.y, pb.color, pb.count);
          }
        }
      } catch {}
    };

    ws.addEventListener('message', this.onWsMessageBound);
  }

  private sendOnlineInputIfNeeded() {
    if (!this.onlineConfig) return;
    const { ws } = this.onlineConfig;
    if (ws.readyState !== WebSocket.OPEN) return;

    const sig = JSON.stringify(this.input1);
    const hasOneShot =
      this.input1.jump ||
      this.input1.ropeToggle ||
      this.input1.cycleWeapon ||
      this.input1.switchWeapon !== null;

    if (sig !== this.lastOnlineInputSig || hasOneShot) {
      this.lastOnlineInputSig = sig;
      ws.send(JSON.stringify({ type: 'match:input', input: this.input1 }));
    }
    this.clearOneShotInputs();
  }

  private createTooltipLabel(): PIXI.Text {
    const label = new PIXI.Text({
      text: '',
      style: {
        fontFamily: 'monospace',
        fontSize: 9,
        fontWeight: 'bold',
        fill: 0xfef08a,
        stroke: { color: 0x1a0b02, width: 3 }
      }
    });
    label.anchor.set(0.5, 1);
    label.visible = false;
    return label;
  }

  private setupViewports() {
    if (this.isSplitScreen) {
      // Left viewport (Worm 1)
      this.viewportLeft = new PIXI.Container();
      const maskLeft = new PIXI.Graphics().rect(0, 0, SPLIT_WIDTH, VIEW_HEIGHT).fill(0xffffff);
      this.viewportLeft.mask = maskLeft;
      this.viewportLeft.addChild(maskLeft);

      this.worldLeft = new PIXI.Container();
      this.worldLeft.addChild(new PIXI.Sprite(this.terrain.backgroundTexture));
      this.worldLeft.addChild(new PIXI.Sprite(this.terrain.texture));
      this.graphicsLeft = new PIXI.Graphics();
      this.worldLeft.addChild(this.graphicsLeft);
      this.tooltipsLeft = [this.createTooltipLabel(), this.createTooltipLabel()];
      this.tooltipsLeft.forEach((t) => this.worldLeft.addChild(t));
      this.viewportLeft.addChild(this.worldLeft);

      // Right viewport (Worm 2)
      this.viewportRight = new PIXI.Container();
      this.viewportRight.x = SPLIT_WIDTH + DIVIDER_WIDTH;
      const maskRight = new PIXI.Graphics().rect(0, 0, SPLIT_WIDTH, VIEW_HEIGHT).fill(0xffffff);
      this.viewportRight.mask = maskRight;
      this.viewportRight.addChild(maskRight);

      this.worldRight = new PIXI.Container();
      this.worldRight.addChild(new PIXI.Sprite(this.terrain.backgroundTexture));
      this.worldRight.addChild(new PIXI.Sprite(this.terrain.texture));
      this.graphicsRight = new PIXI.Graphics();
      this.worldRight.addChild(this.graphicsRight);
      this.tooltipsRight = [this.createTooltipLabel(), this.createTooltipLabel()];
      this.tooltipsRight.forEach((t) => this.worldRight!.addChild(t));
      this.viewportRight.addChild(this.worldRight);

      const divider = new PIXI.Graphics()
        .rect(SPLIT_WIDTH, 0, DIVIDER_WIDTH, VIEW_HEIGHT)
        .fill(0x281204);

      this.app.stage.addChild(this.viewportLeft);
      this.app.stage.addChild(this.viewportRight);
      this.app.stage.addChild(divider);
    } else {
      // Full-screen single-player viewport for Online Multiplayer
      this.viewportLeft = new PIXI.Container();
      this.worldLeft = new PIXI.Container();
      this.worldLeft.addChild(new PIXI.Sprite(this.terrain.backgroundTexture));
      this.worldLeft.addChild(new PIXI.Sprite(this.terrain.texture));
      this.graphicsLeft = new PIXI.Graphics();
      this.worldLeft.addChild(this.graphicsLeft);
      this.tooltipsLeft = [this.createTooltipLabel(), this.createTooltipLabel()];
      this.tooltipsLeft.forEach((t) => this.worldLeft.addChild(t));
      this.viewportLeft.addChild(this.worldLeft);
      this.app.stage.addChild(this.viewportLeft);
    }
  }

  private setupInputListeners() {
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (this.inputPaused) return;

    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    const isRepeat = e.repeat;
    this.keysDown.add(e.code);

    const p1 = this.keybinds.p1;
    const p2 = this.keybinds.p2;

    if (!isRepeat) {
      if (e.code === p1.jump) this.input1.jump = true;
      if (e.code === p1.rope) this.input1.ropeToggle = true;
      if (e.code === p1.changeWeapon) this.input1.cycleWeapon = true;
      if (e.code === 'Digit1') this.input1.switchWeapon = 'bazooka';
      if (e.code === 'Digit2') this.input1.switchWeapon = 'shotgun';
      if (e.code === 'Digit3') this.input1.switchWeapon = 'chaingun';
      if (e.code === 'Digit4') this.input1.switchWeapon = 'grenade';
      if (e.code === 'Digit5') this.input1.switchWeapon = 'rope';

      if (this.matchMode === 'hotseat') {
        if (e.code === p2.jump) this.input2.jump = true;
        if (e.code === p2.rope) this.input2.ropeToggle = true;
        if (e.code === p2.changeWeapon) this.input2.cycleWeapon = true;
        if (e.code === 'Digit6') this.input2.switchWeapon = 'bazooka';
        if (e.code === 'Digit7') this.input2.switchWeapon = 'shotgun';
        if (e.code === 'Digit8') this.input2.switchWeapon = 'chaingun';
        if (e.code === 'Digit9') this.input2.switchWeapon = 'grenade';
        if (e.code === 'Digit0') this.input2.switchWeapon = 'rope';
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keysDown.delete(e.code);
  }

  private syncHeldKeysToInputs() {
    if (this.inputPaused) {
      this.input1.left = this.input1.right = this.input1.up = this.input1.down = this.input1.fire = this.input1.dig = false;
      this.input2.left = this.input2.right = this.input2.up = this.input2.down = this.input2.fire = this.input2.dig = false;
      return;
    }

    const p1 = this.keybinds.p1;
    this.input1.left = this.keysDown.has(p1.left);
    this.input1.right = this.keysDown.has(p1.right);
    this.input1.up = this.keysDown.has(p1.up);
    this.input1.down = this.keysDown.has(p1.down);
    this.input1.fire = this.keysDown.has(p1.fire);
    this.input1.dig = this.keysDown.has(p1.dig);

    if (this.matchMode === 'hotseat') {
      const p2 = this.keybinds.p2;
      this.input2.left = this.keysDown.has(p2.left);
      this.input2.right = this.keysDown.has(p2.right);
      this.input2.up = this.keysDown.has(p2.up);
      this.input2.down = this.keysDown.has(p2.down);
      this.input2.fire = this.keysDown.has(p2.fire);
      this.input2.dig = this.keysDown.has(p2.dig);
    }
  }

  private renderLocalGame() {
    const worm1 = this.engine.worms[0];
    const worm2 = this.engine.worms[1];

    const minCamX = SPLIT_WIDTH / 2;
    const maxCamX = MAP_WIDTH - SPLIT_WIDTH / 2;
    const minCamY = VIEW_HEIGHT / 2;
    const maxCamY = MAP_HEIGHT - VIEW_HEIGHT / 2;

    const target1X = Math.max(minCamX, Math.min(maxCamX, worm1.x));
    const target1Y = Math.max(minCamY, Math.min(maxCamY, worm1.y));
    this.cam1.x += (target1X - this.cam1.x) * 0.16;
    this.cam1.y += (target1Y - this.cam1.y) * 0.16;

    const target2X = Math.max(minCamX, Math.min(maxCamX, worm2.x));
    const target2Y = Math.max(minCamY, Math.min(maxCamY, worm2.y));
    this.cam2.x += (target2X - this.cam2.x) * 0.16;
    this.cam2.y += (target2Y - this.cam2.y) * 0.16;

    this.worldLeft.x = Math.round(SPLIT_WIDTH / 2 - this.cam1.x);
    this.worldLeft.y = Math.round(VIEW_HEIGHT / 2 - this.cam1.y);

    if (this.worldRight) {
      this.worldRight.x = Math.round(SPLIT_WIDTH / 2 - this.cam2.x);
      this.worldRight.y = Math.round(VIEW_HEIGHT / 2 - this.cam2.y);
    }

    this.drawWorldGraphics(
      this.graphicsLeft,
      this.tooltipsLeft,
      this.engine.worms,
      this.engine.projectiles,
      this.engine.particles
    );
    if (this.graphicsRight) {
      this.drawWorldGraphics(
        this.graphicsRight,
        this.tooltipsRight,
        this.engine.worms,
        this.engine.projectiles,
        this.engine.particles
      );
    }
  }

  private renderOnlineGame() {
    const localIdx = this.onlineConfig?.playerId ?? 0;
    const targetWorm = this.onlineWorms[localIdx] || this.onlineWorms[0];
    if (!targetWorm) return;

    const minCamX = VIEW_WIDTH / 2;
    const maxCamX = MAP_WIDTH - VIEW_WIDTH / 2;
    const minCamY = VIEW_HEIGHT / 2;
    const maxCamY = MAP_HEIGHT - VIEW_HEIGHT / 2;

    const targetX = Math.max(minCamX, Math.min(maxCamX, targetWorm.x));
    const targetY = Math.max(minCamY, Math.min(maxCamY, targetWorm.y));
    this.cam1.x += (targetX - this.cam1.x) * 0.18;
    this.cam1.y += (targetY - this.cam1.y) * 0.18;

    this.worldLeft.x = Math.round(VIEW_WIDTH / 2 - this.cam1.x);
    this.worldLeft.y = Math.round(VIEW_HEIGHT / 2 - this.cam1.y);

    this.drawWorldGraphics(
      this.graphicsLeft,
      this.tooltipsLeft,
      this.onlineWorms,
      this.onlineProjectiles,
      this.onlineParticles
    );
  }

  private drawWormPixelSprite(g: PIXI.Graphics, w: WormData) {
    const wx = Math.round(w.x);
    const wy = Math.round(w.y);
    const f = w.facing;
    const walkStep = Math.round(Math.sin(w.walkPhase));

    // 1. Cast drop shadow on background/dirt (+2px, +2px) matching classic Liero
    g.rect(wx - 4 + 2, wy - 4 + 2, 8, 9).fill({ color: 0x160800, alpha: 0.48 });
    g.rect(wx - 5 * f + 2, wy + 2 + 2, 4, 3).fill({ color: 0x160800, alpha: 0.48 });

    // 2. Ninja Rope (orange-tan line + crisp pixel 'X' grapple hook)
    if (w.rope.active) {
      const rx = Math.round(w.rope.x);
      const ry = Math.round(w.rope.y);
      g.moveTo(wx, wy - 2).lineTo(rx, ry).stroke({ width: 1.5, color: 0xd97706 });
      // White-grey pixel grapple X
      g.rect(rx - 2, ry - 2, 2, 2).fill(0xe2e8f0);
      g.rect(rx + 1, ry - 2, 2, 2).fill(0xe2e8f0);
      g.rect(rx, ry, 1, 1).fill(0x94a3b8);
      g.rect(rx - 2, ry + 1, 2, 2).fill(0xe2e8f0);
      g.rect(rx + 1, ry + 1, 2, 2).fill(0xe2e8f0);
    }

    // Derive highlight & dark shade from worm's main color
    const r = (w.color >> 16) & 0xff;
    const gr = (w.color >> 8) & 0xff;
    const b = w.color & 0xff;
    const lightCol =
      (Math.min(255, r + 55) << 16) | (Math.min(255, gr + 55) << 8) | Math.min(255, b + 55);
    const darkCol =
      (Math.max(0, r - 55) << 16) | (Math.max(0, gr - 55) << 8) | Math.max(0, b - 55);

    // 3. Pixel-art Liero Worm Silhouette (tail + torso + rounded head + animated feet)
    // Tail curve behind worm
    g.rect(wx - f * 5, wy + 1, 3, 4).fill(darkCol);
    g.rect(wx - f * 4, wy + 1, 2, 3).fill(w.color);

    // Lower torso & feet
    g.rect(wx - 3, wy, 6, 5).fill(w.color);
    g.rect(wx - 2, wy + 4, 2, 2 + (walkStep > 0 ? 1 : 0)).fill(darkCol);
    g.rect(wx + 1, wy + 4, 2, 2 + (walkStep < 0 ? 1 : 0)).fill(darkCol);

    // Rounded head
    g.rect(wx - 3, wy - 6, 6, 7).fill(w.color);
    g.rect(wx - 4, wy - 5, 8, 5).fill(w.color);
    // Top-left pixel highlight on head
    g.rect(wx - 2, wy - 6, 3, 2).fill(lightCol);

    // Helmet / visor band & eye
    g.rect(wx + f * 1, wy - 4, 3, 2).fill(0xe2e8f0);
    g.rect(wx + f * 2, wy - 4, 1, 2).fill(0x0f172a);

    // 4. Metallic Pixel Gun + Muzzle Flash
    const cos = Math.cos(w.angle);
    const sin = Math.sin(w.angle);
    const gx0 = wx + Math.round(cos * 2);
    const gy0 = wy - 1 + Math.round(sin * 2);
    const gx1 = wx + Math.round(cos * 9);
    const gy1 = wy - 1 + Math.round(sin * 9);

    // Gun shadow
    g.moveTo(gx0 + 1, gy0 + 2).lineTo(gx1 + 1, gy1 + 2).stroke({ width: 2, color: 0x140700, alpha: 0.5 });
    // Gun barrel
    g.moveTo(gx0, gy0).lineTo(gx1, gy1).stroke({ width: 2, color: 0xcbd5e1 });

    // Bright yellow muzzle flash when firing!
    if (w.muzzleFlashTimer > 0) {
      const fx = wx + Math.round(cos * 11);
      const fy = wy - 1 + Math.round(sin * 11);
      g.rect(fx - 2, fy - 2, 4, 4).fill(0xfef08a);
      g.rect(fx - 1, fy - 1, 2, 2).fill(0xffffff);
    }

    // 5. Crosshair reticle (crisp Liero pixel '+' reticle)
    const cx = wx + Math.round(cos * 26);
    const cy = wy - 1 + Math.round(sin * 26);
    g.rect(cx - 3, cy, 2, 1).fill(0xf87171);
    g.rect(cx + 2, cy, 2, 1).fill(0xf87171);
    g.rect(cx, cy - 3, 1, 2).fill(0xf87171);
    g.rect(cx, cy + 2, 1, 2).fill(0xf87171);

    // 6. Compact overhead health bar
    const barW = 20;
    const barX = wx - 10;
    const barY = wy - 13;
    g.rect(barX - 1, barY - 1, barW + 2, 4).fill(0x160800);
    const healthPct = Math.max(0, w.health / w.maxHealth);
    g.rect(barX, barY, Math.round(barW * healthPct), 2).fill(w.color);
  }

  private drawProjectileWithShadow(g: PIXI.Graphics, proj: Projectile) {
    const px = Math.round(proj.x);
    const py = Math.round(proj.y);

    if (proj.type === 'shotgun' || proj.type === 'chaingun') {
      // Glowing visible bullet/pellet streak + cast drop shadow just like Liero screenshot
      const mag = Math.hypot(proj.vx, proj.vy) || 1;
      const tailLen = proj.type === 'chaingun' ? 8 : 6;
      const tx = Math.round(px - (proj.vx / mag) * tailLen);
      const ty = Math.round(py - (proj.vy / mag) * tailLen);

      // Drop shadow offset (+2, +3)
      g.moveTo(tx + 2, ty + 3).lineTo(px + 2, py + 3).stroke({
        width: 2,
        color: 0x140700,
        alpha: 0.55
      });

      // Outer golden-amber streak
      g.moveTo(tx, ty).lineTo(px, py).stroke({
        width: 2,
        color: 0xfbbf24
      });

      // Bright cream-white bullet core tip
      g.rect(px - 1, py - 1, 3, 3).fill(0xfef9c3);
      g.rect(px, py, 2, 2).fill(0xffffff);
    } else if (proj.type === 'bazooka') {
      // Drop shadow
      g.rect(px - 2 + 2, py - 2 + 3, 6, 6).fill({ color: 0x140700, alpha: 0.5 });
      // Rocket body + flame tip
      g.rect(px - 3, py - 3, 6, 6).fill(0x94a3b8);
      g.rect(px - 2, py - 2, 4, 4).fill(0xf97316);
      g.rect(px - 1, py - 1, 2, 2).fill(0xfef08a);
    } else {
      // Grenade with drop shadow and blinking fuse
      const blink = proj.fuse !== undefined && proj.fuse % 12 < 6;
      g.rect(px - 2 + 2, py - 2 + 3, 5, 5).fill({ color: 0x140700, alpha: 0.5 });
      g.rect(px - 3, py - 3, 6, 6).fill(0x14532d);
      g.rect(px - 2, py - 2, 4, 4).fill(blink ? 0xef4444 : 0x22c55e);
    }
  }

  private drawWorldGraphics(
    g: PIXI.Graphics,
    tooltips: PIXI.Text[],
    worms: WormData[],
    projectiles: Projectile[],
    particles: Particle[]
  ) {
    g.clear();

    for (let i = 0; i < worms.length; i++) {
      const w = worms[i];
      this.drawWormPixelSprite(g, w);

      const label = tooltips[i];
      if (label) {
        if (w.weaponTooltipTimer > 0) {
          const weaponName = WEAPONS[w.currentWeapon].name.toUpperCase();
          if (label.text !== weaponName) {
            label.text = weaponName;
          }
          label.x = Math.round(w.x);
          label.y = Math.round(w.y) - 16;
          label.alpha = Math.min(1, w.weaponTooltipTimer / 20);
          label.visible = true;
        } else {
          label.visible = false;
        }
      }
    }

    for (const proj of projectiles) {
      this.drawProjectileWithShadow(g, proj);
    }

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.active) continue;
      // Subtle particle drop shadow for dirt/blood chunks
      g.rect(Math.round(p.x) + 1, Math.round(p.y) + 2, p.size, p.size).fill({
        color: 0x140700,
        alpha: p.alpha * 0.35
      });
      g.rect(Math.round(p.x), Math.round(p.y), p.size, p.size).fill({
        color: p.color,
        alpha: p.alpha
      });
    }
  }

  public setWeapon(playerIndex: number, weapon: WeaponType) {
    if (this.matchMode === 'online' || playerIndex === 0) {
      this.input1.switchWeapon = weapon;
    } else if (this.matchMode === 'hotseat') {
      this.input2.switchWeapon = weapon;
    }
  }

  public destroy() {
    this.destroyed = true;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    if (this.onlineConfig && this.onWsMessageBound) {
      this.onlineConfig.ws.removeEventListener('message', this.onWsMessageBound);
    }
    if (this.app) {
      this.app.destroy(true, { children: true });
    }
  }
}
