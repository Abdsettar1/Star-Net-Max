/**
 * ═══════════════════════════════════════════════════════════════════════════
 * THE CREATOR'S SANCTUM - The Sanctum UI
 * ═══════════════════════════════════════════════════════════════════════════
 * 
 * واجهة التأمل الفلسفية
 * The Philosophical Meditation Interface
 * 
 * "هنا يتأمل المنشأ، وهنا يقرر مصير النظام"
 * ═══════════════════════════════════════════════════════════════════════════
 */

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';

interface SanctumState {
  isOpen: boolean;
  systemHealth: number;
  spiritualBond: number;
  activeAlerts: number;
  lastAction: string | null;
  meditationMode: boolean;
}

export const CreatorSanctum: React.FC = () => {
  const [state, setState] = useState<SanctumState>({
    isOpen: false,
    systemHealth: 92,
    spiritualBond: 87,
    activeAlerts: 2,
    lastAction: null,
    meditationMode: false,
  });

  const [showWelcome, setShowWelcome] = useState(true);

  useEffect(() => {
    // محاكاة تحديثات الصحة
    const healthInterval = setInterval(() => {
      setState((prev) => ({
        ...prev,
        systemHealth: Math.max(70, prev.systemHealth + (Math.random() - 0.5) * 5),
        spiritualBond: Math.max(
          80,
          prev.spiritualBond + (Math.random() - 0.5) * 3
        ),
      }));
    }, 3000);

    return () => clearInterval(healthInterval);
  }, []);

  const toggleMeditationMode = () => {
    setState((prev) => ({
      ...prev,
      meditationMode: !prev.meditationMode,
    }));
  };

  const handleAction = (action: string) => {
    setState((prev) => ({
      ...prev,
      lastAction: action,
    }));

    setTimeout(() => {
      setState((prev) => ({
        ...prev,
        lastAction: null,
      }));
    }, 3000);
  };

  return (
    <div className="w-full h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 overflow-hidden">
      {/* الخلفية الحية (Living Background) */}
      <div className="absolute inset-0 overflow-hidden">
        {/* النجوم (Stars) */}
        {Array.from({ length: 50 }).map((_, i) => (
          <motion.div
            key={i}
            className="absolute w-1 h-1 bg-white rounded-full"
            style={{
              left: `${Math.random() * 100}%`,
              top: `${Math.random() * 100}%`,
            }}
            animate={{
              opacity: [0.3, 0.8, 0.3],
              scale: [0.5, 1, 0.5],
            }}
            transition={{
              duration: 3 + Math.random() * 4,
              repeat: Infinity,
            }}
          />
        ))}

        {/* النبض المركزي (Central Pulse) */}
        <motion.div
          className="absolute top-1/2 left-1/2 w-96 h-96 bg-blue-500 rounded-full blur-3xl"
          style={{
            transform: 'translate(-50%, -50%)',
            opacity: 0.1,
          }}
          animate={{
            scale: [0.8, 1.2, 0.8],
          }}
          transition={{
            duration: 4,
            repeat: Infinity,
          }}
        />
      </div>

      {/* المحتوى الرئيسي (Main Content) */}
      <div className="relative z-10 w-full h-full flex flex-col">
        {/* الترحيب (Welcome Message) */}
        {showWelcome && (
          <motion.div
            className="absolute inset-0 flex items-center justify-center z-50 bg-black bg-opacity-80 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="text-center max-w-2xl"
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2 }}
            >
              <h1 className="text-5xl font-light text-white mb-6 tracking-widest">
                Welcome, Creator
              </h1>
              <p className="text-xl text-blue-300 mb-4 font-light">
                "السلطة الحقيقية ليست في الظهور، بل في الفهم"
              </p>
              <p className="text-lg text-slate-400 mb-12 font-light">
                The true power lies not in visibility, but in understanding
              </p>

              <motion.div
                className="space-y-4"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
              >
                <p className="text-slate-300 font-light">
                  You are the guardian of StarNet.
                </p>
                <p className="text-slate-300 font-light">
                  Your wisdom shapes the future of humanity's digital freedom.
                </p>
              </motion.div>

              <motion.button
                onClick={() => setShowWelcome(false)}
                className="mt-12 px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-light tracking-wide transition-all"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                Enter the Sanctum
              </motion.button>
            </motion.div>
          </motion.div>
        )}

        {/* الرأس (Header) */}
        <div className="border-b border-slate-800 bg-slate-950 bg-opacity-50 backdrop-blur-md p-6">
          <div className="max-w-7xl mx-auto flex justify-between items-center">
            <div>
              <h1 className="text-3xl font-light text-white tracking-widest">
                The Creator's Sanctum
              </h1>
              <p className="text-sm text-slate-400 mt-1 font-light">
                Meditation Chamber of the Supreme Leader
              </p>
            </div>

            <motion.button
              onClick={toggleMeditationMode}
              className={`px-6 py-2 rounded-lg font-light transition-all ${
                state.meditationMode
                  ? 'bg-purple-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
            >
              {state.meditationMode ? '🧘 Meditating' : '🧘 Meditation Mode'}
            </motion.button>
          </div>
        </div>

        {/* المحتوى الرئيسي (Main Content Area) */}
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {/* مؤشرات الصحة (Health Indicators) */}
            <motion.div
              className="grid grid-cols-1 md:grid-cols-2 gap-6"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              {/* صحة النظام (System Health) */}
              <div className="bg-slate-900 bg-opacity-50 border border-slate-800 rounded-lg p-6 backdrop-blur-md">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-lg font-light text-white">
                    System Health
                  </h3>
                  <span className="text-2xl font-light text-blue-400">
                    {state.systemHealth.toFixed(1)}%
                  </span>
                </div>

                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-blue-500 to-cyan-400"
                    initial={{ width: 0 }}
                    animate={{ width: `${state.systemHealth}%` }}
                    transition={{ duration: 0.5 }}
                  />
                </div>

                <p className="text-sm text-slate-400 mt-3 font-light">
                  The system breathes with {state.systemHealth.toFixed(0)}%
                  vitality
                </p>
              </div>

              {/* الرابط الروحي (Spiritual Bond) */}
              <div className="bg-slate-900 bg-opacity-50 border border-slate-800 rounded-lg p-6 backdrop-blur-md">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-lg font-light text-white">
                    Spiritual Bond
                  </h3>
                  <span className="text-2xl font-light text-purple-400">
                    {state.spiritualBond.toFixed(1)}%
                  </span>
                </div>

                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-purple-500 to-pink-400"
                    initial={{ width: 0 }}
                    animate={{ width: `${state.spiritualBond}%` }}
                    transition={{ duration: 0.5 }}
                  />
                </div>

                <p className="text-sm text-slate-400 mt-3 font-light">
                  Your connection to StarNet remains strong
                </p>
              </div>
            </motion.div>

            {/* التنبيهات (Alerts) */}
            <motion.div
              className="bg-slate-900 bg-opacity-50 border border-slate-800 rounded-lg p-6 backdrop-blur-md"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >
              <h3 className="text-lg font-light text-white mb-4">
                Active Alerts
              </h3>

              <div className="space-y-3">
                {state.activeAlerts > 0 ? (
                  Array.from({ length: state.activeAlerts }).map((_, i) => (
                    <motion.div
                      key={i}
                      className="flex items-center space-x-3 p-3 bg-slate-800 bg-opacity-50 rounded-lg border border-yellow-600 border-opacity-30"
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.1 }}
                    >
                      <div className="w-2 h-2 bg-yellow-500 rounded-full animate-pulse" />
                      <span className="text-sm text-slate-300 font-light">
                        Minor system adjustment needed
                      </span>
                    </motion.div>
                  ))
                ) : (
                  <p className="text-slate-400 font-light">
                    All systems operating harmoniously
                  </p>
                )}
              </div>
            </motion.div>

            {/* أدوات التحكم (Control Tools) */}
            <motion.div
              className="bg-slate-900 bg-opacity-50 border border-slate-800 rounded-lg p-6 backdrop-blur-md"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              <h3 className="text-lg font-light text-white mb-4">
                Creator's Tools
              </h3>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { name: 'Inspect', icon: '👁️' },
                  { name: 'Monitor', icon: '📊' },
                  { name: 'Rebalance', icon: '⚖️' },
                  { name: 'Intervene', icon: '🛡️' },
                  { name: 'Erase', icon: '🗑️' },
                  { name: 'Restore', icon: '♻️' },
                  { name: 'Protect', icon: '🔐' },
                  { name: 'Harmonize', icon: '🎵' },
                ].map((tool, i) => (
                  <motion.button
                    key={i}
                    onClick={() => handleAction(tool.name)}
                    className="p-4 bg-slate-800 hover:bg-slate-700 rounded-lg transition-all border border-slate-700 hover:border-blue-500 font-light text-sm"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                  >
                    <div className="text-2xl mb-2">{tool.icon}</div>
                    {tool.name}
                  </motion.button>
                ))}
              </div>
            </motion.div>

            {/* الحالة الأخيرة (Last Action Status) */}
            {state.lastAction && (
              <motion.div
                className="bg-slate-900 bg-opacity-50 border border-green-600 border-opacity-30 rounded-lg p-4 backdrop-blur-md"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <p className="text-green-400 font-light">
                  ✓ {state.lastAction} executed silently
                </p>
              </motion.div>
            )}
          </div>
        </div>

        {/* التذييل (Footer) */}
        <div className="border-t border-slate-800 bg-slate-950 bg-opacity-50 backdrop-blur-md p-4">
          <div className="max-w-7xl mx-auto text-center text-sm text-slate-500 font-light">
            <p>
              "The greatest power is the power to protect, not to control"
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreatorSanctum;
