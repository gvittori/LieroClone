/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import {
  AllKeybinds,
  CraterEvent,
  GameMode,
  LobbyRoomInfo,
  ServerToClientMessage,
  WeaponType,
  WormData,
  loadKeybinds,
  saveKeybinds
} from './types.ts';
import { GameScene, OnlineSessionConfig } from './game/GameScene.ts';
import {
  MultiplayerTransport,
  P2PRoomController,
  createWebSocketTransport
} from './game/P2PMultiplayer.ts';
import { MainMenu } from './components/MainMenu.tsx';
import { HUD } from './components/HUD.tsx';
import { GameOverModal } from './components/GameOverModal.tsx';
import { KeybindsModal } from './components/KeybindsModal.tsx';
import { LobbyTransportMode, OnlineLobbyModal } from './components/OnlineLobbyModal.tsx';
import { soundManager } from './audio.ts';

export default function App() {
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'gameover'>('menu');
  const [matchMode, setMatchMode] = useState<GameMode>('ai');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [keybinds, setKeybinds] = useState<AllKeybinds>(() => loadKeybinds());
  const [showKeybinds, setShowKeybinds] = useState<boolean>(false);

  const initialParams = new URLSearchParams(window.location.search);
  const peerParam = (initialParams.get('peer') || '').toUpperCase();
  const roomParam = (initialParams.get('room') || '').toUpperCase();
  const isGitHubPages = window.location.hostname.endsWith('github.io');

  const [showLobby, setShowLobby] = useState<boolean>(Boolean(peerParam || roomParam));
  const [initialRoomCode] = useState<string>(peerParam || roomParam);
  const [transportMode, setTransportMode] = useState<LobbyTransportMode>(
    peerParam || isGitHubPages ? 'p2p' : 'p2p'
  );
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [lobbyRooms, setLobbyRooms] = useState<LobbyRoomInfo[]>([]);
  const [joinedRoom, setJoinedRoom] = useState<{
    code: string;
    playerId: 0 | 1;
    roomName: string;
    playerCount: number;
  } | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [p2pBusy, setP2pBusy] = useState<boolean>(false);
  const [onlineSession, setOnlineSession] = useState<OnlineSessionConfig | null>(null);

  // Live game state synced from PixiJS ticker
  const [matchSeconds, setMatchSeconds] = useState<number>(0);
  const [worms, setWorms] = useState<WormData[]>([]);
  const [winnerId, setWinnerId] = useState<number | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const gameSceneRef = useRef<GameScene | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const p2pRef = useRef<P2PRoomController | null>(null);
  const activeTransportRef = useRef<MultiplayerTransport | null>(null);
  const joinedRoomRef = useRef(joinedRoom);
  joinedRoomRef.current = joinedRoom;

  // Connect WebSocket only when Dedicated Server tab is selected (or ?room= invite is opened)
  useEffect(() => {
    if ((!showLobby && matchMode !== 'online') || transportMode !== 'server') return;
    if (wsRef.current && wsRef.current.readyState <= WebSocket.OPEN) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl =
      (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL ||
      `${proto}//${window.location.host}/ws`;
    setWsStatus('connecting');
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsStatus('connected');
      setLobbyError(null);
      ws.send(JSON.stringify({ type: 'lobby:subscribe' }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as ServerToClientMessage;
        if (msg.type === 'lobby:list') {
          setLobbyRooms(msg.rooms);
        } else if (msg.type === 'room:joined') {
          setLobbyError(null);
          setJoinedRoom({
            code: msg.code,
            playerId: msg.playerId as 0 | 1,
            roomName: msg.roomName,
            playerCount: msg.playerCount
          });
        } else if (msg.type === 'room:error') {
          setLobbyError(msg.message);
        } else if (msg.type === 'room:players') {
          setJoinedRoom((prev) => (prev ? { ...prev, playerCount: msg.playerCount } : prev));
        } else if (msg.type === 'match:start') {
          const roomInfo = joinedRoomRef.current;
          const transport = createWebSocketTransport(ws);
          activeTransportRef.current = transport;
          const session: OnlineSessionConfig = {
            transport,
            playerId: roomInfo ? roomInfo.playerId : 0,
            seed: msg.seed,
            initialCraters: msg.craters as CraterEvent[],
            names: msg.names
          };
          setOnlineSession(session);
          setMatchMode('online');
          setMatchSeconds(0);
          setWinnerId(null);
          setShowLobby(false);
          setGameState('playing');
        } else if (msg.type === 'room:peer_left') {
          setLobbyError(msg.message);
          setGameState('menu');
          setShowLobby(true);
          setOnlineSession(null);
        }
      } catch {}
    };

    ws.onclose = () => {
      setWsStatus('disconnected');
      wsRef.current = null;
    };
  }, [showLobby, matchMode, transportMode]);

  const ensureP2PController = () => {
    if (p2pRef.current) {
      p2pRef.current.close();
    }
    const ctrl = new P2PRoomController();
    p2pRef.current = ctrl;

    ctrl.onMessage((msg) => {
      if (msg.type === 'room:joined') {
        setP2pBusy(false);
        setLobbyError(null);
        setJoinedRoom({
          code: msg.code,
          playerId: msg.playerId as 0 | 1,
          roomName: msg.roomName,
          playerCount: msg.playerCount
        });
      } else if (msg.type === 'room:error') {
        setP2pBusy(false);
        setLobbyError(msg.message);
      } else if (msg.type === 'match:start') {
        setP2pBusy(false);
        const roomInfo = joinedRoomRef.current;
        activeTransportRef.current = ctrl;
        const session: OnlineSessionConfig = {
          transport: ctrl,
          playerId: roomInfo ? roomInfo.playerId : 0,
          seed: msg.seed,
          initialCraters: msg.craters as CraterEvent[],
          names: msg.names
        };
        setOnlineSession(session);
        setMatchMode('online');
        setMatchSeconds(0);
        setWinnerId(null);
        setShowLobby(false);
        setGameState('playing');
      } else if (msg.type === 'room:peer_left') {
        setP2pBusy(false);
        setLobbyError(msg.message);
        setJoinedRoom(null);
        setOnlineSession(null);
        setGameState('menu');
        setShowLobby(true);
      }
    });

    return ctrl;
  };

  const handleStartGame = (mode: GameMode) => {
    setOnlineSession(null);
    setMatchMode(mode);
    setMatchSeconds(0);
    setWinnerId(null);
    setGameState('playing');
  };

  const handleToggleSound = () => {
    const next = soundManager.toggleSound();
    setSoundEnabled(next);
  };

  const handleUpdateKeybinds = (next: AllKeybinds) => {
    setKeybinds(next);
    saveKeybinds(next);
    if (gameSceneRef.current) {
      gameSceneRef.current.setKeybinds(next);
    }
  };

  const isInMatch = gameState === 'playing' || gameState === 'gameover';

  useEffect(() => {
    if (isInMatch && canvasRef.current) {
      if (gameSceneRef.current) {
        gameSceneRef.current.destroy();
      }

      gameSceneRef.current = new GameScene(
        canvasRef.current,
        matchMode,
        keybinds,
        (state) => {
          setMatchSeconds(state.matchSeconds);
          setWorms(state.worms);
          setWinnerId(state.winnerId);
          if (state.gameOver) {
            setGameState('gameover');
          }
        },
        matchMode === 'online' ? onlineSession || undefined : undefined
      );
    }

    return () => {
      if (gameSceneRef.current) {
        gameSceneRef.current.destroy();
        gameSceneRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInMatch, matchMode, onlineSession]);

  useEffect(() => {
    if (gameSceneRef.current) {
      gameSceneRef.current.setInputPaused(showKeybinds);
    }
  }, [showKeybinds]);

  const handleSelectWeapon = (playerIndex: number, weapon: WeaponType) => {
    if (gameSceneRef.current) {
      gameSceneRef.current.setWeapon(playerIndex, weapon);
    }
  };

  const handleRestart = () => {
    if (matchMode === 'online') {
      activeTransportRef.current?.send({ type: 'match:rematch' });
      return;
    }
    if (gameSceneRef.current && gameSceneRef.current.engine) {
      gameSceneRef.current.engine.restartMatch();
      setMatchSeconds(0);
      setWinnerId(null);
      setGameState('playing');
    }
  };

  const handleReturnToMenu = () => {
    if (matchMode === 'online') {
      if (transportMode === 'p2p') {
        p2pRef.current?.close();
        p2pRef.current = null;
      } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
      }
    }
    activeTransportRef.current = null;
    setJoinedRoom(null);
    setOnlineSession(null);
    setP2pBusy(false);
    setGameState('menu');
  };

  return (
    <div className="w-screen h-screen bg-gray-950 flex flex-col items-center justify-center select-none overflow-hidden relative font-sans p-3">
      {/* Main Menu Overlay */}
      {gameState === 'menu' && (
        <MainMenu
          onStartGame={handleStartGame}
          onOpenOnlineLobby={() => {
            setLobbyError(null);
            setShowLobby(true);
          }}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          keybinds={keybinds}
          onOpenKeybinds={() => setShowKeybinds(true)}
        />
      )}

      {/* PixiJS 640x360 Canvas Scaled Crisply to 16:9 */}
      <div className="relative w-full max-w-[1024px] aspect-video shadow-2xl rounded-2xl overflow-hidden border border-gray-800 bg-[#562304]">
        <div ref={canvasRef} className="w-full h-full flex items-center justify-center" />

        {/* In-Game HUD Overlay */}
        {gameState === 'playing' && (
          <HUD
            matchSeconds={matchSeconds}
            matchMode={matchMode}
            localPlayerId={onlineSession?.playerId ?? 0}
            roomCode={joinedRoom?.code}
            worms={worms}
            onSelectWeapon={handleSelectWeapon}
            onRestart={handleRestart}
            onMenu={handleReturnToMenu}
            onOpenKeybinds={() => setShowKeybinds(true)}
            soundEnabled={soundEnabled}
            onToggleSound={handleToggleSound}
          />
        )}
      </div>

      {/* Game Over / Victory Modal */}
      {gameState === 'gameover' && (
        <GameOverModal
          winnerId={winnerId}
          worms={worms}
          onRematch={handleRestart}
          onMenu={handleReturnToMenu}
        />
      )}

      {/* Online Multiplayer Lobby Modal (P2P WebRTC + Dedicated Server) */}
      {showLobby && (
        <OnlineLobbyModal
          transportMode={transportMode}
          onChangeTransportMode={(mode) => {
            setLobbyError(null);
            setTransportMode(mode);
          }}
          wsStatus={wsStatus}
          rooms={lobbyRooms}
          joinedRoom={joinedRoom}
          errorMsg={lobbyError}
          isBusy={p2pBusy}
          initialRoomCode={initialRoomCode}
          onCreateRoom={(playerName, roomName) => {
            setLobbyError(null);
            if (transportMode === 'p2p') {
              setP2pBusy(true);
              const ctrl = ensureP2PController();
              ctrl.host(playerName, roomName);
            } else {
              wsRef.current?.send(JSON.stringify({ type: 'room:create', playerName, roomName }));
            }
          }}
          onJoinRoom={(code, playerName) => {
            setLobbyError(null);
            if (transportMode === 'p2p') {
              setP2pBusy(true);
              const ctrl = ensureP2PController();
              ctrl.join(code, playerName);
            } else {
              wsRef.current?.send(JSON.stringify({ type: 'room:join', code, playerName }));
            }
          }}
          onLeaveRoom={() => {
            if (transportMode === 'p2p') {
              p2pRef.current?.close();
              p2pRef.current = null;
            } else {
              wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
            }
            setP2pBusy(false);
            setJoinedRoom(null);
          }}
          onRefreshRooms={() => {
            wsRef.current?.send(JSON.stringify({ type: 'lobby:subscribe' }));
          }}
          onClose={() => {
            if (joinedRoom || p2pBusy) {
              if (transportMode === 'p2p') {
                p2pRef.current?.close();
                p2pRef.current = null;
              } else {
                wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
              }
              setP2pBusy(false);
              setJoinedRoom(null);
            }
            setShowLobby(false);
          }}
        />
      )}

      {/* Keybinds Customization Modal */}
      {showKeybinds && (
        <KeybindsModal
          keybinds={keybinds}
          onUpdate={handleUpdateKeybinds}
          onClose={() => setShowKeybinds(false)}
        />
      )}
    </div>
  );
}
