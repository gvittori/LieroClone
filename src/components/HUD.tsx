import React from 'react';
import { GameMode, WeaponType, WEAPONS, WormData } from '../types.ts';
import { Clock, Volume2, VolumeX, RotateCcw, Home, Keyboard } from 'lucide-react';

interface HUDProps {
  matchSeconds: number;
  matchMode: GameMode;
  localPlayerId?: 0 | 1;
  roomCode?: string;
  worms: WormData[];
  onSelectWeapon: (playerIndex: number, weapon: WeaponType) => void;
  onRestart: () => void;
  onMenu: () => void;
  onOpenKeybinds: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

function formatTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const HUD: React.FC<HUDProps> = ({
  matchSeconds,
  matchMode,
  localPlayerId = 0,
  roomCode,
  worms,
  onSelectWeapon,
  onRestart,
  onMenu,
  onOpenKeybinds,
  soundEnabled,
  onToggleSound
}) => {
  const weaponsList: WeaponType[] = ['bazooka', 'shotgun', 'chaingun', 'grenade', 'rope'];
  const w1 = worms[0];
  const w2 = worms[1];

  const renderWormStatus = (worm: WormData | undefined, align: 'left' | 'right') => {
    if (!worm) return null;
    const isGreen = worm.id === 0;
    const activeWep = WEAPONS[worm.currentWeapon];
    const ammo = worm.weapons[worm.currentWeapon];
    const reload = worm.reloadTimers[worm.currentWeapon];

    return (
      <div
        className={`bg-gray-950/85 border ${
          isGreen ? 'border-emerald-500/40' : 'border-sky-500/40'
        } rounded-xl px-3 py-2 shadow-lg backdrop-blur-sm flex items-center gap-3 text-white ${
          align === 'right' ? 'flex-row-reverse text-right' : ''
        }`}
      >
        <div className={`w-2 h-9 rounded-full ${isGreen ? 'bg-emerald-400' : 'bg-sky-400'}`} />
        <div>
          <div className={`font-bold text-xs flex items-center gap-2 ${align === 'right' ? 'justify-end' : ''}`}>
            <span>{worm.name}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-800 text-gray-300">
              {worm.score} KO
            </span>
          </div>
          <div className="w-32 bg-gray-800 h-2 rounded-full mt-1 overflow-hidden">
            <div
              className={`${isGreen ? 'bg-emerald-400' : 'bg-sky-400'} h-full transition-all duration-150`}
              style={{ width: `${Math.max(0, (worm.health / worm.maxHealth) * 100)}%` }}
            />
          </div>
          <div className="text-[10px] text-gray-300 font-mono mt-1">
            {activeWep.icon} {activeWep.name} •{' '}
            {reload > 0 ? (
              <span className="text-amber-400">RELOADING...</span>
            ) : ammo === -1 ? (
              '∞'
            ) : (
              `${ammo}/${activeWep.maxAmmo}`
            )}
          </div>
        </div>
      </div>
    );
  };

  const primaryWorm = matchMode === 'online' ? worms[localPlayerId] : w1;
  const primaryIdx = matchMode === 'online' ? localPlayerId : 0;

  return (
    <div className="absolute inset-0 z-40 pointer-events-none p-3 flex flex-col justify-between">
      {/* Top Bar */}
      <div className="flex justify-between items-start pointer-events-auto gap-2">
        {renderWormStatus(w1, 'left')}

        {/* Live Match Clock & Utility Controls */}
        <div className="bg-gray-950/85 border border-gray-800 rounded-xl px-3 py-1.5 shadow-lg backdrop-blur-sm flex items-center gap-2 text-white">
          <div className="flex items-center gap-1.5 text-emerald-400 font-mono text-sm font-bold pr-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <Clock size={14} />
            <span>{formatTime(matchSeconds)}</span>
          </div>

          {matchMode === 'online' && roomCode && (
            <span className="text-[10px] font-mono bg-sky-950 text-sky-300 border border-sky-700/50 px-2 py-0.5 rounded">
              ROOM {roomCode}
            </span>
          )}

          <button
            onClick={onOpenKeybinds}
            className="p-1.5 bg-gray-800 hover:bg-gray-700 text-sky-300 rounded-lg transition cursor-pointer"
            title="Change Keybinds"
          >
            <Keyboard size={14} />
          </button>

          {matchMode !== 'online' && (
            <button
              onClick={onRestart}
              className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg transition cursor-pointer"
              title="Restart Match"
            >
              <RotateCcw size={14} />
            </button>
          )}

          <button
            onClick={onToggleSound}
            className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg transition cursor-pointer"
            title="Toggle Sound"
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          <button
            onClick={onMenu}
            className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg transition cursor-pointer"
            title="Main Menu"
          >
            <Home size={14} />
          </button>
        </div>

        {renderWormStatus(w2, 'right')}
      </div>

      {/* Bottom Weapon Toolbars */}
      <div className={`flex ${matchMode === 'hotseat' ? 'justify-between' : 'justify-center'} items-end pointer-events-auto gap-2`}>
        <div className="bg-gray-950/90 border border-gray-800 rounded-xl p-1.5 shadow-xl backdrop-blur-sm flex items-center gap-1">
          {weaponsList.map((wId, idx) => {
            const wInfo = WEAPONS[wId];
            const isSelected = primaryWorm?.currentWeapon === wId;
            const ammoCount = primaryWorm?.weapons[wId];
            const reloading = (primaryWorm?.reloadTimers[wId] ?? 0) > 0;

            return (
              <button
                key={wId}
                onClick={() => onSelectWeapon(primaryIdx, wId)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold text-[11px] transition cursor-pointer ${
                  isSelected
                    ? primaryIdx === 0
                      ? 'bg-emerald-600 text-white ring-1 ring-emerald-300'
                      : 'bg-sky-600 text-white ring-1 ring-sky-300'
                    : 'bg-gray-800/80 hover:bg-gray-700 text-gray-300'
                }`}
              >
                <span>{wInfo.icon}</span>
                <div className="text-left leading-tight">
                  <div>
                    <span className="text-[9px] opacity-65 mr-1">{idx + 1}</span>
                    {wInfo.name}
                  </div>
                  <div className="text-[9px] text-gray-300 font-mono">
                    {reloading ? 'RELOAD' : ammoCount === -1 ? '∞' : ammoCount}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {matchMode === 'hotseat' && w2 && (
          <div className="bg-gray-950/90 border border-gray-800 rounded-xl p-1.5 shadow-xl backdrop-blur-sm flex items-center gap-1">
            {weaponsList.map((wId, idx) => {
              const wInfo = WEAPONS[wId];
              const isSelected = w2.currentWeapon === wId;
              const ammoCount = w2.weapons[wId];
              const reloading = (w2.reloadTimers[wId] ?? 0) > 0;
              const keyLabel = idx === 4 ? '0' : String(idx + 6);

              return (
                <button
                  key={wId}
                  onClick={() => onSelectWeapon(1, wId)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold text-[11px] transition cursor-pointer ${
                    isSelected
                      ? 'bg-sky-600 text-white ring-1 ring-sky-300'
                      : 'bg-gray-800/80 hover:bg-gray-700 text-gray-300'
                  }`}
                >
                  <span>{wInfo.icon}</span>
                  <div className="text-left leading-tight">
                    <div>
                      <span className="text-[9px] opacity-65 mr-1">{keyLabel}</span>
                      {wInfo.name}
                    </div>
                    <div className="text-[9px] text-gray-300 font-mono">
                      {reloading ? 'RELOAD' : ammoCount === -1 ? '∞' : ammoCount}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
