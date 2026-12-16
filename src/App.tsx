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
import { MainMenu } from './components/MainMenu.tsx';
import { HUD } from './components/HUD.tsx';
import { GameOverModal } from './components/GameOverModal.tsx';
import { KeybindsModal } from './components/KeybindsModal.tsx';
import { OnlineLobbyModal } from './components/OnlineLobbyModal.tsx';
import { soundManager } from './audio.ts';

export default function App() {
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'gameover'>('menu');
  const [matchMode, setMatchMode] = useState<GameMode>('ai');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [keybinds, setKeybinds] = useState<AllKeybinds>(() => loadKeybinds());
  const [showKeybinds, setShowKeybinds] = useState<boolean>(false);

  // Online Lobby & WebSocket state
  const [showLobby, setShowLobby] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('room'));
  });
  const [initialRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  });
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [lobbyRooms, setLobbyRooms] = useState<LobbyRoomInfo[]>([]);
  const [joinedRoom, setJoinedRoom] = useState<{
    code: string;
    playerId: 0 | 1;
    roomName: string;
    playerCount: number;
  } | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [onlineSession, setOnlineSession] = useState<OnlineSessionConfig | null>(null);

  // Live game state synced from PixiJS ticker
  const [matchSeconds, setMatchSeconds] = useState<number>(0);
  const [worms, setWorms] = useState<WormData[]>([]);
  const [winnerId, setWinnerId] = useState<number | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const gameSceneRef = useRef<GameScene | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const joinedRoomRef = useRef(joinedRoom);
  joinedRoomRef.current = joinedRoom;

  // Connect WebSocket when lobby or online match is active
  useEffect(() => {
    if (!showLobby && matchMode !== 'online') return;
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
          const session: OnlineSessionConfig = {
            ws,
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

    return () => {
      // Keep socket alive while transitioning from lobby into online match
    };
  }, [showLobby, matchMode]);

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
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'match:rematch' }));
      }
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
    if (matchMode === 'online' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
    }
    setJoinedRoom(null);
    setOnlineSession(null);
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

      {/* Online Multiplayer Lobby Modal */}
      {showLobby && (
        <OnlineLobbyModal
          ws={wsRef.current}
          connectionStatus={wsStatus}
          rooms={lobbyRooms}
          joinedRoom={joinedRoom}
          errorMsg={lobbyError}
          initialRoomCode={initialRoomCode}
          onCreateRoom={(playerName, roomName) => {
            setLobbyError(null);
            wsRef.current?.send(JSON.stringify({ type: 'room:create', playerName, roomName }));
          }}
          onJoinRoom={(code, playerName) => {
            setLobbyError(null);
            wsRef.current?.send(JSON.stringify({ type: 'room:join', code, playerName }));
          }}
          onLeaveRoom={() => {
            wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
            setJoinedRoom(null);
          }}
          onRefreshRooms={() => {
            wsRef.current?.send(JSON.stringify({ type: 'lobby:subscribe' }));
          }}
          onClose={() => {
            if (joinedRoom) {
              wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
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
