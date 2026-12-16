import React from 'react';
import { Trophy, RotateCcw } from 'lucide-react';

interface GameOverModalProps {
  winnerId: number | null;
  worms: any[];
  onRematch: () => void;
  onMenu: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({ winnerId, worms, onRematch, onMenu }) => {
  const winner = worms[winnerId || 0];

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-gray-950/85 backdrop-blur-md p-6 animate-fade-in">
      <div className="max-w-md w-full bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl p-8 text-center text-white">
        <div className="flex justify-center mb-4">
          <div className="p-4 bg-amber-500/20 border border-amber-500/30 rounded-2xl text-amber-400">
            <Trophy size={48} className="animate-bounce" />
          </div>
        </div>

        <h2 className="text-3xl font-extrabold tracking-tight mb-2 bg-gradient-to-r from-amber-400 to-orange-400 bg-clip-text text-transparent">
          VICTORY!
        </h2>
        <p className="text-gray-300 mb-6 text-base font-semibold">
          {winner ? `${winner.name} wins the battle!` : 'Match Ended in Draw'}
        </p>

        <div className="space-y-3 mb-8">
          {worms.map((w) => (
            <div key={w.id} className="flex justify-between items-center bg-gray-800/80 px-4 py-3 rounded-xl border border-gray-700">
              <span className="font-medium text-sm">{w.name}</span>
              <span className="text-xs font-mono bg-gray-900 px-3 py-1 rounded-lg text-gray-300">
                Score: {w.score} | Health: {Math.max(0, w.health)}
              </span>
            </div>
          ))}
        </div>

        <div className="flex gap-4">
          <button
            onClick={onRematch}
            className="flex-1 flex items-center justify-center gap-2 py-3 bg-blue-600 hover:bg-blue-500 transition rounded-xl font-bold shadow-lg shadow-blue-600/30 cursor-pointer"
          >
            <RotateCcw size={18} /> Rematch
          </button>
          <button
            onClick={onMenu}
            className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 transition rounded-xl font-bold border border-gray-700 cursor-pointer"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
};
