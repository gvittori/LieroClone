export type GameMode = 'ai' | 'hotseat' | 'practice' | 'online';

export type WeaponType = 'bazooka' | 'shotgun' | 'chaingun' | 'grenade' | 'rope';

export type SoundEvent =
  | 'explosion'
  | 'shotgun'
  | 'chaingun'
  | 'bazooka'
  | 'rope'
  | 'jump'
  | 'dig';

export interface CraterEvent {
  cx: number;
  cy: number;
  radius: number;
}

export interface WeaponInfo {
  id: WeaponType;
  name: string;
  ammo: number; // -1 for infinite
  maxAmmo: number;
  damage: number;
  cooldown: number; // frames at 60Hz
  reloadFrames: number;
  icon: string;
}

export const WEAPONS: Record<WeaponType, WeaponInfo> = {
  bazooka: { id: 'bazooka', name: 'Bazooka', ammo: 8, maxAmmo: 8, damage: 38, cooldown: 42, reloadFrames: 120, icon: '🚀' },
  shotgun: { id: 'shotgun', name: 'Shotgun', ammo: 12, maxAmmo: 12, damage: 11, cooldown: 24, reloadFrames: 95, icon: '💥' },
  chaingun: { id: 'chaingun', name: 'Chaingun', ammo: 60, maxAmmo: 60, damage: 7, cooldown: 5, reloadFrames: 110, icon: '🔥' },
  grenade: { id: 'grenade', name: 'Grenade', ammo: 6, maxAmmo: 6, damage: 42, cooldown: 45, reloadFrames: 120, icon: '💣' },
  rope: { id: 'rope', name: 'Ninja Rope', ammo: -1, maxAmmo: -1, damage: 0, cooldown: 10, reloadFrames: 0, icon: '🧵' }
};

export type KeyAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'changeWeapon'
  | 'jump'
  | 'fire'
  | 'dig'
  | 'rope';

export type PlayerKeybinds = Record<KeyAction, string>;

export interface AllKeybinds {
  p1: PlayerKeybinds;
  p2: PlayerKeybinds;
}

export const DEFAULT_KEYBINDS: AllKeybinds = {
  p1: {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    up: 'ArrowUp',
    down: 'ArrowDown',
    changeWeapon: 'KeyA',
    jump: 'KeyS',
    fire: 'KeyD',
    dig: 'KeyW',
    rope: 'KeyE'
  },
  p2: {
    left: 'KeyJ',
    right: 'KeyL',
    up: 'KeyI',
    down: 'KeyK',
    changeWeapon: 'KeyU',
    jump: 'KeyO',
    fire: 'KeyP',
    dig: 'KeyH',
    rope: 'KeyY'
  }
};

const KEYBINDS_STORAGE_KEY = 'liero_arena_keybinds_v1';

export function loadKeybinds(): AllKeybinds {
  try {
    const raw = localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_KEYBINDS);
    const parsed = JSON.parse(raw);
    return {
      p1: { ...DEFAULT_KEYBINDS.p1, ...(parsed?.p1 || {}) },
      p2: { ...DEFAULT_KEYBINDS.p2, ...(parsed?.p2 || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_KEYBINDS);
  }
}

export function saveKeybinds(binds: AllKeybinds): void {
  try {
    localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(binds));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  const map: Record<string, string> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: 'Space',
    ShiftLeft: 'LShift',
    ShiftRight: 'RShift',
    ControlLeft: 'LCtrl',
    ControlRight: 'RCtrl',
    AltLeft: 'LAlt',
    AltRight: 'RAlt',
    Enter: 'Enter',
    Slash: '/',
    Period: '.',
    Comma: ',',
    Semicolon: ';',
    Quote: "'"
  };
  return map[code] || code;
}

export interface PlayerInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  fire: boolean;
  dig: boolean;
  ropeToggle: boolean;
  switchWeapon: WeaponType | null;
  cycleWeapon: boolean;
}

export interface WormData {
  id: number;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimPitch: number;
  angle: number;
  health: number;
  maxHealth: number;
  facing: number;
  walkPhase: number;
  currentWeapon: WeaponType;
  weapons: Record<WeaponType, number>;
  reloadTimers: Record<WeaponType, number>;
  fireCooldown: number;
  digCooldown: number;
  muzzleFlashTimer: number;
  weaponTooltipTimer: number;
  rope: {
    active: boolean;
    x: number;
    y: number;
    length: number;
  };
  isJumping: boolean;
  score: number;
  color: number;
  isAI?: boolean;
  aiState?: {
    moveDir: number;
    decisionTimer: number;
    jumpTimer: number;
    ropeTimer: number;
    firePauseTimer: number;
    desiredWeapon: WeaponType;
  };
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  alpha: number;
  life: number;
  maxLife: number;
  size: number;
}

export interface Projectile {
  id: number;
  type: WeaponType;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  ownerId: number;
  radius: number;
  damage: number;
  gravity: number;
  fuse?: number;
  life?: number;
  bounces?: number;
}

export interface GameHUDState {
  matchSeconds: number;
  worms: WormData[];
  gameOver: boolean;
  winnerId: number | null;
  matchMode: GameMode;
}

export interface LobbyRoomInfo {
  code: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  status: 'waiting' | 'playing';
}

export type ServerToClientMessage =
  | { type: 'lobby:list'; rooms: LobbyRoomInfo[] }
  | { type: 'room:joined'; code: string; playerId: number; roomName: string; hostName: string; playerCount: number }
  | { type: 'room:error'; message: string }
  | { type: 'room:players'; playerCount: number; names: [string, string] }
  | { type: 'match:start'; seed: number; craters: CraterEvent[]; names: [string, string] }
  | {
      type: 'match:state';
      matchTicks: number;
      worms: WormData[];
      projectiles: Projectile[];
      gameOver: boolean;
      winnerId: number | null;
      craters: CraterEvent[];
      sounds: SoundEvent[];
      particles: Array<{ x: number; y: number; color: number; count: number }>;
    }
  | { type: 'room:peer_left'; message: string };
