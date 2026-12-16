import React from 'react';
import { AllKeybinds, GameMode, formatKeyCode } from '../types.ts';
import { Swords, Bot, Users, Target, Globe, Volume2, VolumeX, Shield, Keyboard } from 'lucide-react';

interface MainMenuProps {
  onStartGame: (mode: GameMode) => void;
  onOpenOnlineLobby: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  keybinds: AllKeybinds;
  onOpenKeybinds: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  onStartGame,
  onOpenOnlineLobby,
  soundEnabled,
  onToggleSound,
  keybinds,
  onOpenKeybinds
}) => {
  const p1 = keybinds.p1;
  const p2 = keybinds.p2;

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-gray-950/90 backdrop-blur-md p-6">
      <div className="max-w-xl w-full bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl p-7 text-center text-white">
        <div className="flex justify-center mb-3">
          <div className="p-3.5 bg-emerald-600/20 border border-emerald-500/30 rounded-2xl text-emerald-400">
            <Swords size={40} />
          </div>
        </div>

        <h1 className="text-4xl font-extrabold tracking-tight mb-6 bg-gradient-to-r from-emerald-400 via-amber-300 to-sky-400 bg-clip-text text-transparent">
          Liero Clone
        </h1>

        <div className="grid grid-cols-1 gap-2.5 mb-5">
          <button
            onClick={() => onStartGame('ai')}
            className="flex items-center justify-between p-3.5 bg-emerald-600 hover:bg-emerald-500 transition rounded-xl font-bold shadow-lg shadow-emerald-600/25 group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Bot size={22} className="text-emerald-100 group-hover:scale-110 transition" />
              <div className="text-left">Real-Time Duel vs AI Bot</div>
            </div>
            <span className="text-xs uppercase bg-emerald-700 px-3 py-1 rounded-lg">Play</span>
          </button>

          <button
            onClick={onOpenOnlineLobby}
            className="flex items-center justify-between p-3.5 bg-sky-600 hover:bg-sky-500 transition rounded-xl font-bold shadow-lg shadow-sky-600/20 group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Globe size={22} className="text-sky-100 group-hover:scale-110 transition" />
              <div className="text-left">Online Multiplayer (Lobby & Room Codes)</div>
            </div>
            <span className="text-xs uppercase bg-sky-700 px-3 py-1 rounded-lg">Lobby</span>
          </button>

          <button
            onClick={() => onStartGame('hotseat')}
            className="flex items-center justify-between p-3.5 bg-gray-800 hover:bg-gray-700 transition rounded-xl font-bold border border-gray-700 group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Users size={22} className="text-amber-400 group-hover:scale-110 transition" />
              <div className="text-left">2-Player Split-Screen (Local)</div>
            </div>
            <span className="text-xs uppercase bg-gray-700 px-3 py-1 rounded-lg">Play</span>
          </button>

          <button
            onClick={() => onStartGame('practice')}
            className="flex items-center justify-between p-3.5 bg-gray-800 hover:bg-gray-700 transition rounded-xl font-bold border border-gray-700 group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Target size={22} className="text-emerald-400 group-hover:scale-110 transition" />
              <div className="text-left">Target Practice & Sandbox</div>
            </div>
            <span className="text-xs uppercase bg-gray-700 px-3 py-1 rounded-lg">Play</span>
          </button>
        </div>

        <div className="bg-gray-950/70 rounded-xl p-3.5 text-left text-xs text-gray-400 mb-4 border border-gray-800/80">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-gray-200 flex items-center gap-1.5">
              <Shield size={14} className="text-emerald-400" /> Controls:
            </span>
            <button
              onClick={onOpenKeybinds}
              className="flex items-center gap-1 px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-sky-300 rounded-lg text-[11px] font-semibold transition cursor-pointer"
            >
              <Keyboard size={13} /> Change Keybinds
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <div>
              <strong className="text-emerald-300">P1 Move/Aim:</strong> {formatKeyCode(p1.left)}/{formatKeyCode(p1.right)} & {formatKeyCode(p1.up)}/{formatKeyCode(p1.down)}
            </div>
            <div>
              <strong className="text-sky-300">P2 Move/Aim:</strong> {formatKeyCode(p2.left)}/{formatKeyCode(p2.right)} & {formatKeyCode(p2.up)}/{formatKeyCode(p2.down)}
            </div>
            <div>
              <strong className="text-emerald-300">P1 Weapon / Jump / Fire:</strong> {formatKeyCode(p1.changeWeapon)} / {formatKeyCode(p1.jump)} / {formatKeyCode(p1.fire)}
            </div>
            <div>
              <strong className="text-sky-300">P2 Weapon / Jump / Fire:</strong> {formatKeyCode(p2.changeWeapon)} / {formatKeyCode(p2.jump)} / {formatKeyCode(p2.fire)}
            </div>
            <div>
              <strong className="text-emerald-300">P1 Dig / Rope:</strong> {formatKeyCode(p1.dig)} / {formatKeyCode(p1.rope)}
            </div>
            <div>
              <strong className="text-sky-300">P2 Dig / Rope:</strong> {formatKeyCode(p2.dig)} / {formatKeyCode(p2.rope)}
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center text-xs text-gray-500">
          <span>PixiJS v8 • 640×360 Pixel Art • 60Hz Authoritative</span>
          <button
            onClick={onToggleSound}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg transition cursor-pointer"
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {soundEnabled ? 'Sound ON' : 'Sound OFF'}
          </button>
        </div>
      </div>
    </div>
  );
};
