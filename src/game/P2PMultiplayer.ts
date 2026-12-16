import Peer, { DataConnection } from 'peerjs';
import { CollisionTerrain } from './CollisionTerrain.ts';
import { GameEngine } from './GameEngine.ts';
import type {
  CraterEvent,
  PlayerInput,
  ServerToClientMessage,
  SoundEvent
} from '../types.ts';

export interface MultiplayerTransport {
  send(payload: Record<string, unknown>): void;
  onMessage(handler: (msg: ServerToClientMessage) => void): () => void;
  close(): void;
}

export function createWebSocketTransport(ws: WebSocket): MultiplayerTransport {
  return {
    send(payload) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    },
    onMessage(handler) {
      const listener = (ev: MessageEvent) => {
        try {
          handler(JSON.parse(ev.data) as ServerToClientMessage);
        } catch {}
      };
      ws.addEventListener('message', listener);
      return () => ws.removeEventListener('message', listener);
    },
    close() {
      // Socket lifecycle managed by App
    }
  };
}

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

function generateShortCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const PEER_PREFIX = 'lieroclone-';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

export class P2PRoomController implements MultiplayerTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private listeners = new Set<(msg: ServerToClientMessage) => void>();

  private isHost: boolean = false;
  private hostName: string = 'Player 1';
  private guestName: string = 'Player 2';
  private roomName: string = 'P2P Match';
  private code: string = '';

  private hostInput: PlayerInput = createEmptyInput();
  private guestInput: PlayerInput = createEmptyInput();
  private terrain: CollisionTerrain | null = null;
  private engine: GameEngine | null = null;
  private pendingCraters: CraterEvent[] = [];
  private pendingSounds: SoundEvent[] = [];
  private pendingParticles: Array<{ x: number; y: number; color: number; count: number }> = [];
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private tickCounter: number = 0;
  private closed: boolean = false;

  private emitLocal(msg: ServerToClientMessage) {
    for (const fn of this.listeners) {
      fn(msg);
    }
  }

  public onMessage(handler: (msg: ServerToClientMessage) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  public host(playerName: string, roomName: string) {
    this.close();
    this.closed = false;
    this.isHost = true;
    this.hostName = playerName.trim().slice(0, 18) || 'Player 1';
    this.roomName = roomName.trim().slice(0, 28) || `${this.hostName}'s Arena`;
    this.code = generateShortCode();

    const peer = new Peer(`${PEER_PREFIX}${this.code}`, {
      config: { iceServers: ICE_SERVERS }
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.closed) return;
      this.emitLocal({
        type: 'room:joined',
        code: this.code,
        playerId: 0,
        roomName: this.roomName,
        hostName: this.hostName,
        playerCount: 1
      });
    });

    peer.on('connection', (conn) => {
      if (this.closed) {
        conn.close();
        return;
      }
      if (this.conn && this.conn.open) {
        conn.on('open', () => {
          conn.send({ type: 'room:error', message: 'Room is already full.' });
          setTimeout(() => conn.close(), 200);
        });
        return;
      }

      this.conn = conn;
      conn.on('open', () => {
        if (this.closed) return;
        conn.send({
          type: 'room:joined',
          code: this.code,
          playerId: 1,
          roomName: this.roomName,
          hostName: this.hostName,
          playerCount: 2
        });
      });

      conn.on('data', (raw: unknown) => {
        this.handleHostReceiveData(raw);
      });

      conn.on('close', () => {
        if (this.closed) return;
        this.stopMatchLoop();
        this.conn = null;
        this.emitLocal({
          type: 'room:peer_left',
          message: 'Opponent disconnected from the P2P match.'
        });
      });
    });

    peer.on('error', (err) => {
      if (this.closed) return;
      if (err.type === 'unavailable-id') {
        // Collision on random 4-char code; retry automatically
        this.host(this.hostName, this.roomName);
        return;
      }
      this.emitLocal({
        type: 'room:error',
        message: `P2P connection error: ${err.message || err.type}`
      });
    });
  }

  public join(code: string, playerName: string) {
    this.close();
    this.closed = false;
    this.isHost = false;
    const cleanCode = code.trim().toUpperCase();
    const guestName = playerName.trim().slice(0, 18) || 'Player 2';
    this.code = cleanCode;

    const peer = new Peer({
      config: { iceServers: ICE_SERVERS }
    });
    this.peer = peer;

    let handshakeDone = false;
    const timeoutId = setTimeout(() => {
      if (!handshakeDone && !this.closed) {
        this.emitLocal({
          type: 'room:error',
          message: `Could not reach P2P room "${cleanCode}". Verify the code and that the host still has the lobby open.`
        });
        this.close();
      }
    }, 10000);

    peer.on('open', () => {
      if (this.closed) return;
      const conn = peer.connect(`${PEER_PREFIX}${cleanCode}`, { reliable: true });
      this.conn = conn;

      conn.on('open', () => {
        if (this.closed) return;
        conn.send({ type: 'p2p:hello', playerName: guestName });
      });

      conn.on('data', (raw: unknown) => {
        try {
          const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as ServerToClientMessage;
          if (msg.type === 'room:joined' || msg.type === 'match:start') {
            handshakeDone = true;
            clearTimeout(timeoutId);
          }
          if (msg.type === 'room:error') {
            handshakeDone = true;
            clearTimeout(timeoutId);
          }
          this.emitLocal(msg);
        } catch {}
      });

      conn.on('close', () => {
        clearTimeout(timeoutId);
        if (this.closed) return;
        this.emitLocal({
          type: 'room:peer_left',
          message: 'Host closed the P2P room.'
        });
      });

      conn.on('error', () => {
        clearTimeout(timeoutId);
        if (!this.closed) {
          this.emitLocal({
            type: 'room:error',
            message: `Failed to connect to room "${cleanCode}".`
          });
        }
      });
    });

    peer.on('error', (err) => {
      clearTimeout(timeoutId);
      if (this.closed) return;
      this.emitLocal({
        type: 'room:error',
        message:
          err.type === 'peer-unavailable'
            ? `Room "${cleanCode}" not found or host is offline.`
            : `P2P connection error: ${err.message || err.type}`
      });
    });
  }

  private handleHostReceiveData(raw: unknown) {
    try {
      const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
        type: string;
        playerName?: string;
        input?: Partial<PlayerInput>;
      };

      if (msg.type === 'p2p:hello') {
        this.guestName = String(msg.playerName || 'Player 2').trim().slice(0, 18) || 'Player 2';
        this.startHostMatch();
      } else if (msg.type === 'match:input' && msg.input) {
        this.applyIncomingInput(this.guestInput, msg.input);
      } else if (msg.type === 'match:rematch') {
        this.startHostMatch();
      }
    } catch {}
  }

  private applyIncomingInput(target: PlayerInput, incoming: Partial<PlayerInput>) {
    target.left = Boolean(incoming.left);
    target.right = Boolean(incoming.right);
    target.up = Boolean(incoming.up);
    target.down = Boolean(incoming.down);
    target.fire = Boolean(incoming.fire);
    target.dig = Boolean(incoming.dig);
    if (incoming.jump) target.jump = true;
    if (incoming.ropeToggle) target.ropeToggle = true;
    if (incoming.cycleWeapon) target.cycleWeapon = true;
    if (incoming.switchWeapon) target.switchWeapon = incoming.switchWeapon;
  }

  private startHostMatch() {
    this.stopMatchLoop();

    const seed = Math.floor(Math.random() * 0x7fffffff);
    this.terrain = new CollisionTerrain(seed);
    this.pendingCraters = [];
    this.pendingSounds = [];
    this.pendingParticles = [];
    this.tickCounter = 0;
    this.hostInput = createEmptyInput();
    this.guestInput = createEmptyInput();

    this.engine = new GameEngine(
      this.terrain,
      'online',
      {
        onSound: (ev) => this.pendingSounds.push(ev),
        onCrater: (c) => this.pendingCraters.push(c),
        onParticleBurst: (x, y, color, count) =>
          this.pendingParticles.push({ x, y, color, count })
      },
      [this.hostName, this.guestName]
    );

    const startMsg: ServerToClientMessage = {
      type: 'match:start',
      seed,
      craters: [],
      names: [this.hostName, this.guestName]
    };
    this.emitLocal(startMsg);
    if (this.conn?.open) {
      this.conn.send(startMsg);
    }

    this.intervalId = setInterval(() => {
      if (!this.engine || this.closed) return;

      this.engine.fixedStep([this.hostInput, this.guestInput]);

      this.hostInput.jump = false;
      this.hostInput.ropeToggle = false;
      this.hostInput.switchWeapon = null;
      this.hostInput.cycleWeapon = false;

      this.guestInput.jump = false;
      this.guestInput.ropeToggle = false;
      this.guestInput.switchWeapon = null;
      this.guestInput.cycleWeapon = false;

      this.tickCounter++;

      const hasImmediate =
        this.pendingCraters.length > 0 ||
        this.pendingSounds.length > 0 ||
        this.engine.gameOver;

      if (hasImmediate || this.tickCounter % 2 === 0) {
        const stateMsg: ServerToClientMessage = {
          type: 'match:state',
          matchTicks: this.engine.matchTicks,
          worms: this.engine.worms,
          projectiles: this.engine.projectiles,
          gameOver: this.engine.gameOver,
          winnerId: this.engine.winnerId,
          craters: this.pendingCraters.splice(0),
          sounds: this.pendingSounds.splice(0),
          particles: this.pendingParticles.splice(0)
        };

        this.emitLocal(stateMsg);
        if (this.conn?.open) {
          this.conn.send(stateMsg);
        }
      }
    }, 1000 / 60);
  }

  public send(payload: Record<string, unknown>) {
    if (this.isHost) {
      if (payload.type === 'match:input' && payload.input) {
        this.applyIncomingInput(this.hostInput, payload.input as Partial<PlayerInput>);
      } else if (payload.type === 'match:rematch') {
        this.startHostMatch();
      }
    } else if (this.conn?.open) {
      this.conn.send(payload);
    }
  }

  private stopMatchLoop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public close() {
    this.closed = true;
    this.stopMatchLoop();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {}
      this.peer = null;
    }
  }
}
