import React, { useEffect, useState } from 'react';
import { AllKeybinds, DEFAULT_KEYBINDS, KeyAction, formatKeyCode } from '../types';
import { Keyboard, RotateCcw, X } from 'lucide-react';

interface KeybindsModalProps {
  keybinds: AllKeybinds;
  onUpdate: (next: AllKeybinds) => void;
  onClose: () => void;
}

const ACTION_LABELS: { action: KeyAction; label: string }[] = [
  { action: 'left', label: 'Move Left' },
  { action: 'right', label: 'Move Right' },
  { action: 'up', label: 'Aim Up / Reel In' },
  { action: 'down', label: 'Aim Down / Reel Out' },
  { action: 'changeWeapon', label: 'Change Weapon' },
  { action: 'jump', label: 'Jump' },
  { action: 'fire', label: 'Fire Weapon' },
  { action: 'dig', label: 'Dig Forward' },
  { action: 'rope', label: 'Ninja Rope' }
];

export const KeybindsModal: React.FC<KeybindsModalProps> = ({ keybinds, onUpdate, onClose }) => {
  const [listening, setListening] = useState<{ player: 'p1' | 'p2'; action: KeyAction } | null>(null);

  useEffect(() => {
    if (!listening) return;

    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === 'Escape') {
        setListening(null);
        return;
      }

      const next: AllKeybinds = {
        p1: { ...keybinds.p1 },
        p2: { ...keybinds.p2 }
      };
      next[listening.player][listening.action] = e.code;
      onUpdate(next);
      setListening(null);
    };

    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [listening, keybinds, onUpdate]);

  const handleReset = () => {
    setListening(null);
    onUpdate(structuredClone(DEFAULT_KEYBINDS));
  };

  const renderColumn = (player: 'p1' | 'p2', title: string, accent: string) => (
    <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4">
      <h3 className={`font-bold text-sm mb-3 ${accent}`}>{title}</h3>
      <div className="space-y-2">
        {ACTION_LABELS.map(({ action, label }) => {
          const isWaiting = listening?.player === player && listening?.action === action;
          const code = keybinds[player][action];
          return (
            <div key={action} className="flex items-center justify-between text-xs">
              <span className="text-gray-300">{label}</span>
              <button
                onClick={() => setListening({ player, action })}
                className={`min-w-[84px] px-2.5 py-1.5 rounded-lg font-mono font-bold transition cursor-pointer ${
                  isWaiting
                    ? 'bg-amber-500 text-gray-950 animate-pulse'
                    : 'bg-gray-800 hover:bg-gray-700 text-white border border-gray-700'
                }`}
              >
                {isWaiting ? 'Press Key...' : formatKeyCode(code)}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="absolute inset-0 z-[60] flex items-center justify-center bg-gray-950/90 backdrop-blur-md p-4">
      <div className="max-w-2xl w-full bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl p-6 text-white">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="text-sky-400" size={22} />
            <h2 className="text-xl font-extrabold">Customize Keybinds</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-gray-300 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-xs text-gray-400 mb-4">
          Click any key button and press a new key to rebind (press Esc to cancel). Changes are saved automatically.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
          {renderColumn('p1', 'Player 1 (Worm 1)', 'text-sky-400')}
          {renderColumn('p2', 'Player 2 (2P Split-Screen)', 'text-rose-400')}
        </div>

        <div className="flex items-center justify-between">
          <button
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            <RotateCcw size={14} /> Reset Defaults
          </button>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
