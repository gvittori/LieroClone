import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { CollisionTerrain } from './src/game/CollisionTerrain.ts';
import { GameEngine } from './src/game/GameEngine.ts';
import type {
  CraterEvent,
  LobbyRoomInfo,
  PlayerInput,
  ServerToClientMessage,
  SoundEvent
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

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

interface RoomPlayer {
  ws: WebSocket;
  id: 0 | 1;
  name: string;
  input: PlayerInput;
}

interface GameRoom {
  code: string;
  name: string;
  hostName: string;
  players: [RoomPlayer | null, RoomPlayer | null];
  status: 'waiting' | 'playing';
  terrain: CollisionTerrain;
  engine: GameEngine | null;
  allCraters: CraterEvent[];
  pendingCraters: CraterEvent[];
  pendingSounds: SoundEvent[];
  pendingParticles: Array<{ x: number; y: number; color: number; count: number }>;
  intervalId: ReturnType<typeof setInterval> | null;
  tickBroadcastCounter: number;
}

const rooms = new Map<string, GameRoom>();
const lobbySubscribers = new Set<WebSocket>();
const socketRoomMap = new Map<WebSocket, { code: string; playerId: 0 | 1 }>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function sendMsg(ws: WebSocket | null | undefined, msg: ServerToClientMessage) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function getLobbyList(): LobbyRoomInfo[] {
  const list: LobbyRoomInfo[] = [];
  for (const room of rooms.values()) {
    const count = (room.players[0] ? 1 : 0) + (room.players[1] ? 1 : 0);
    if (count === 0) continue;
    list.push({
      code: room.code,
      name: room.name,
      hostName: room.hostName,
      playerCount: count,
      maxPlayers: 2,
      status: room.status
    });
  }
  return list;
}

function broadcastLobby() {
  const list = getLobbyList();
  for (const ws of lobbySubscribers) {
    if (ws.readyState === WebSocket.OPEN) {
      sendMsg(ws, { type: 'lobby:list', rooms: list });
    } else {
      lobbySubscribers.delete(ws);
    }
  }
}

function startRoomMatch(room: GameRoom) {
  if (room.intervalId) {
    clearInterval(room.intervalId);
    room.intervalId = null;
  }

  const seed = Math.floor(Math.random() * 0x7fffffff);
  room.terrain = new CollisionTerrain(seed);
  room.allCraters = [];
  room.pendingCraters = [];
  room.pendingSounds = [];
  room.pendingParticles = [];
  room.status = 'playing';
  room.tickBroadcastCounter = 0;

  const p0Name = room.players[0]?.name || 'Worm 1';
  const p1Name = room.players[1]?.name || 'Worm 2';

  room.engine = new GameEngine(
    room.terrain,
    'online',
    {
      onSound: (ev) => {
        room.pendingSounds.push(ev);
      },
      onCrater: (crater) => {
        room.allCraters.push(crater);
        room.pendingCraters.push(crater);
      },
      onParticleBurst: (x, y, color, count) => {
        room.pendingParticles.push({ x, y, color, count });
      }
    },
    [p0Name, p1Name]
  );

  for (const p of room.players) {
    if (p) {
      sendMsg(p.ws, {
        type: 'match:start',
        seed,
        craters: [],
        names: [p0Name, p1Name]
      });
    }
  }

  broadcastLobby();

  // Authoritative 60Hz simulation loop
  room.intervalId = setInterval(() => {
    if (!room.engine) return;

    const p0 = room.players[0];
    const p1 = room.players[1];
    if (!p0 || !p1) return;

    room.engine.fixedStep([p0.input, p1.input]);

    // Clear one-shot triggers after consumption
    p0.input.jump = false;
    p0.input.ropeToggle = false;
    p0.input.switchWeapon = null;
    p0.input.cycleWeapon = false;

    p1.input.jump = false;
    p1.input.ropeToggle = false;
    p1.input.switchWeapon = null;
    p1.input.cycleWeapon = false;

    room.tickBroadcastCounter++;

    // Broadcast state every 2 ticks (30Hz) or immediately if crater/sound/gameOver happened
    const hasImmediateEvents =
      room.pendingCraters.length > 0 ||
      room.pendingSounds.length > 0 ||
      room.engine.gameOver;

    if (hasImmediateEvents || room.tickBroadcastCounter % 2 === 0) {
      const stateMsg: ServerToClientMessage = {
        type: 'match:state',
        matchTicks: room.engine.matchTicks,
        worms: room.engine.worms,
        projectiles: room.engine.projectiles,
        gameOver: room.engine.gameOver,
        winnerId: room.engine.winnerId,
        craters: room.pendingCraters.splice(0),
        sounds: room.pendingSounds.splice(0),
        particles: room.pendingParticles.splice(0)
      };

      sendMsg(p0.ws, stateMsg);
      sendMsg(p1.ws, stateMsg);
    }
  }, 1000 / 60);
}

function leaveCurrentRoom(ws: WebSocket) {
  const info = socketRoomMap.get(ws);
  if (!info) return;
  socketRoomMap.delete(ws);

  const room = rooms.get(info.code);
  if (!room) return;

  room.players[info.playerId] = null;

  if (room.intervalId) {
    clearInterval(room.intervalId);
    room.intervalId = null;
  }
  room.status = 'waiting';

  const other = room.players[info.playerId === 0 ? 1 : 0];
  if (other) {
    sendMsg(other.ws, {
      type: 'room:peer_left',
      message: 'The other player disconnected.'
    });
    // Promote remaining player to slot 0 if needed
    if (other.id === 1) {
      room.players[0] = other;
      room.players[1] = null;
      other.id = 0;
      room.hostName = other.name;
      socketRoomMap.set(other.ws, { code: room.code, playerId: 0 });
      sendMsg(other.ws, {
        type: 'room:joined',
        code: room.code,
        playerId: 0,
        roomName: room.name,
        hostName: room.hostName,
        playerCount: 1
      });
    }
  } else {
    rooms.delete(room.code);
  }

  broadcastLobby();
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getLobbyList() });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    lobbySubscribers.add(ws);
    sendMsg(ws, { type: 'lobby:list', rooms: getLobbyList() });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'lobby:subscribe') {
          lobbySubscribers.add(ws);
          sendMsg(ws, { type: 'lobby:list', rooms: getLobbyList() });
          return;
        }

        if (msg.type === 'room:create') {
          leaveCurrentRoom(ws);
          const code = generateRoomCode();
          const hostName = String(msg.playerName || 'Player 1').trim().slice(0, 18) || 'Player 1';
          const roomName =
            String(msg.roomName || `${hostName}'s Arena`).trim().slice(0, 28) || `${hostName}'s Arena`;

          const room: GameRoom = {
            code,
            name: roomName,
            hostName,
            players: [
              { ws, id: 0, name: hostName, input: createEmptyInput() },
              null
            ],
            status: 'waiting',
            terrain: new CollisionTerrain(),
            engine: null,
            allCraters: [],
            pendingCraters: [],
            pendingSounds: [],
            pendingParticles: [],
            intervalId: null,
            tickBroadcastCounter: 0
          };
          rooms.set(code, room);
          socketRoomMap.set(ws, { code, playerId: 0 });

          sendMsg(ws, {
            type: 'room:joined',
            code,
            playerId: 0,
            roomName: room.name,
            hostName: room.hostName,
            playerCount: 1
          });
          broadcastLobby();
          return;
        }

        if (msg.type === 'room:join') {
          leaveCurrentRoom(ws);
          const code = String(msg.code || '').trim().toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            sendMsg(ws, { type: 'room:error', message: `Room "${code}" not found.` });
            return;
          }
          if (room.players[0] && room.players[1]) {
            sendMsg(ws, { type: 'room:error', message: `Room "${code}" is already full.` });
            return;
          }

          const slot: 0 | 1 = room.players[0] ? 1 : 0;
          const playerName = String(msg.playerName || `Player ${slot + 1}`).trim().slice(0, 18) || `Player ${slot + 1}`;

          room.players[slot] = { ws, id: slot, name: playerName, input: createEmptyInput() };
          socketRoomMap.set(ws, { code, playerId: slot });

          sendMsg(ws, {
            type: 'room:joined',
            code,
            playerId: slot,
            roomName: room.name,
            hostName: room.hostName,
            playerCount: 2
          });

          if (room.players[0] && room.players[1]) {
            sendMsg(room.players[0].ws, {
              type: 'room:players',
              playerCount: 2,
              names: [room.players[0].name, room.players[1].name]
            });
            startRoomMatch(room);
          }
          return;
        }

        if (msg.type === 'room:leave') {
          leaveCurrentRoom(ws);
          return;
        }

        if (msg.type === 'match:rematch') {
          const info = socketRoomMap.get(ws);
          if (!info) return;
          const room = rooms.get(info.code);
          if (room && room.players[0] && room.players[1]) {
            startRoomMatch(room);
          }
          return;
        }

        if (msg.type === 'match:input') {
          const info = socketRoomMap.get(ws);
          if (!info) return;
          const room = rooms.get(info.code);
          const player = room?.players[info.playerId];
          if (!player || !msg.input) return;

          const incoming = msg.input as Partial<PlayerInput>;
          player.input.left = Boolean(incoming.left);
          player.input.right = Boolean(incoming.right);
          player.input.up = Boolean(incoming.up);
          player.input.down = Boolean(incoming.down);
          player.input.fire = Boolean(incoming.fire);
          player.input.dig = Boolean(incoming.dig);
          // Preserve one-shot triggers if already set before next tick
          if (incoming.jump) player.input.jump = true;
          if (incoming.ropeToggle) player.input.ropeToggle = true;
          if (incoming.cycleWeapon) player.input.cycleWeapon = true;
          if (incoming.switchWeapon) player.input.switchWeapon = incoming.switchWeapon;
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      lobbySubscribers.delete(ws);
      leaveCurrentRoom(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Liero Arena X server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
