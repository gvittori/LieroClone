import React, { useEffect, useState } from 'react';
import type { LobbyRoomInfo } from '../types.ts';
import { Globe, Plus, Copy, Check, ArrowRight, RefreshCw, X, Users, Wifi } from 'lucide-react';

export type LobbyTransportMode = 'p2p' | 'server';

interface OnlineLobbyModalProps {
  transportMode: LobbyTransportMode;
  onChangeTransportMode: (mode: LobbyTransportMode) => void;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  rooms: LobbyRoomInfo[];
  joinedRoom: { code: string; playerId: 0 | 1; roomName: string; playerCount: number } | null;
  errorMsg: string | null;
  isBusy: boolean;
  initialRoomCode?: string;
  onCreateRoom: (playerName: string, roomName: string) => void;
  onJoinRoom: (code: string, playerName: string) => void;
  onLeaveRoom: () => void;
  onRefreshRooms: () => void;
  onClose: () => void;
}

export const OnlineLobbyModal: React.FC<OnlineLobbyModalProps> = ({
  transportMode,
  onChangeTransportMode,
  wsStatus,
  rooms,
  joinedRoom,
  errorMsg,
  isBusy,
  initialRoomCode = '',
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onRefreshRooms,
  onClose
}) => {
  const [playerName, setPlayerName] = useState<string>('WormPlayer');
  const [roomName, setRoomName] = useState<string>('Dirt Cavern Duel');
  const [joinCode, setJoinCode] = useState<string>(initialRoomCode);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  const handleCopyInvite = () => {
    if (!joinedRoom) return;
    const param = transportMode === 'p2p' ? 'peer' : 'room';
    const url = `${window.location.origin}${window.location.pathname}?${param}=${joinedRoom.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const canAct = transportMode === 'p2p' ? !isBusy : wsStatus === 'connected';

  return (
    <div className="absolute inset-0 z-[60] flex items-center justify-center bg-gray-950/90 backdrop-blur-md p-4">
      <div className="max-w-2xl w-full bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl p-6 text-white">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <Globe className="text-emerald-400" size={22} />
            <div>
              <h2 className="text-xl font-extrabold leading-tight">Online Multiplayer</h2>
              <div className="text-[11px] text-gray-400">
                {transportMode === 'p2p' ? (
                  <span className="text-emerald-400 font-semibold">
                    Peer-to-Peer WebRTC (Works on GitHub Pages)
                  </span>
                ) : (
                  <>
                    Server Status:{' '}
                    <span
                      className={
                        wsStatus === 'connected'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-amber-400 font-semibold'
                      }
                    >
                      {wsStatus === 'connected'
                        ? 'Connected'
                        : wsStatus === 'connecting'
                          ? 'Connecting...'
                          : 'Unavailable on Static Host'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-gray-300 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Transport Mode Switcher */}
        {!joinedRoom && (
          <div className="flex gap-2 mb-4 bg-gray-950/80 p-1 rounded-xl border border-gray-800">
            <button
              onClick={() => onChangeTransportMode('p2p')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                transportMode === 'p2p'
                  ? 'bg-emerald-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Wifi size={14} /> Peer-to-Peer (GitHub Pages)
            </button>
            <button
              onClick={() => onChangeTransportMode('server')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                transportMode === 'server'
                  ? 'bg-sky-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Users size={14} /> Dedicated Server Lobby
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 px-3.5 py-2.5 bg-rose-950/70 border border-rose-500/40 rounded-xl text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {joinedRoom ? (
          <div className="bg-gray-950/80 border border-gray-800 rounded-2xl p-6 text-center">
            <div className="text-xs uppercase tracking-wider text-emerald-400 font-bold mb-1">
              Waiting for Opponent
            </div>
            <h3 className="text-2xl font-extrabold mb-3">{joinedRoom.roomName}</h3>

            <div className="inline-flex items-center gap-3 bg-gray-900 border border-gray-700 rounded-xl px-5 py-3 mb-4">
              <span className="text-xs text-gray-400">Room Code:</span>
              <span className="text-2xl font-mono font-extrabold tracking-widest text-amber-300">
                {joinedRoom.code}
              </span>
              <button
                onClick={handleCopyInvite}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-xs font-semibold text-sky-300 transition cursor-pointer"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied Link!' : 'Copy Invite Link'}
              </button>
            </div>

            <p className="text-xs text-gray-400 mb-6">
              Share the code or invite link with a friend. The match starts automatically as soon as they join!
            </p>

            <button
              onClick={onLeaveRoom}
              className="px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-xl text-xs font-bold text-gray-300 transition cursor-pointer"
            >
              Cancel / Leave Room
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-emerald-400 uppercase tracking-wide">
                  Host a Match
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Your Name</label>
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    maxLength={18}
                    className="w-full px-3 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Room Name</label>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    maxLength={28}
                    className="w-full px-3 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  onClick={() => onCreateRoom(playerName, roomName)}
                  disabled={!canAct}
                  className="w-full flex items-center justify-center gap-1.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 rounded-lg text-xs font-bold transition cursor-pointer"
                >
                  <Plus size={15} /> {isBusy ? 'Connecting...' : 'Create Room & Get Code'}
                </button>
              </div>

              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="text-xs font-bold text-sky-400 uppercase tracking-wide">
                    Join with Room Code
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">4-Letter Room Code</label>
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="e.g. K7P2"
                      maxLength={6}
                      className="w-full px-3 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-sm font-mono uppercase tracking-widest text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>
                <button
                  onClick={() => onJoinRoom(joinCode, playerName)}
                  disabled={!canAct || joinCode.trim().length < 3}
                  className="w-full flex items-center justify-center gap-1.5 py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-lg text-xs font-bold transition cursor-pointer mt-3"
                >
                  {isBusy ? 'Connecting...' : 'Join Room'} <ArrowRight size={15} />
                </button>
              </div>
            </div>

            {transportMode === 'server' && (
              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-200 uppercase tracking-wide">
                    <Users size={14} className="text-amber-400" /> Live Open Games ({rooms.length})
                  </div>
                  <button
                    onClick={onRefreshRooms}
                    className="flex items-center gap-1 px-2.5 py-1 bg-gray-800 hover:bg-gray-700 rounded-lg text-[11px] text-gray-300 transition cursor-pointer"
                  >
                    <RefreshCw size={12} /> Refresh
                  </button>
                </div>

                {wsStatus !== 'connected' ? (
                  <div className="text-center py-4 text-xs text-amber-300">
                    No WebSocket server detected on this host. Switch to <strong>Peer-to-Peer (GitHub Pages)</strong> above to play directly via Room Code!
                  </div>
                ) : rooms.length === 0 ? (
                  <div className="text-center py-5 text-xs text-gray-500">
                    No open games right now — create a room above!
                  </div>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {rooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between bg-gray-900 border border-gray-800 px-3.5 py-2.5 rounded-lg"
                      >
                        <div>
                          <div className="text-xs font-bold text-white flex items-center gap-2">
                            <span>{r.name}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-amber-300">
                              {r.code}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-400">
                            Host: {r.hostName} • Players: {r.playerCount}/{r.maxPlayers}
                          </div>
                        </div>
                        <button
                          onClick={() => onJoinRoom(r.code, playerName)}
                          disabled={r.playerCount >= r.maxPlayers || r.status === 'playing'}
                          className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:bg-gray-800 disabled:text-gray-500 rounded-lg text-xs font-bold transition cursor-pointer"
                        >
                          {r.status === 'playing' ? 'In Match' : r.playerCount >= r.maxPlayers ? 'Full' : 'Join'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
