import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, HelpCircle, Keyboard, PenTool, PlayCircle, Sparkles, X } from 'lucide-react';
import { CelebrationLayer } from './components/CelebrationLayer';
import { DemoPlayer } from './components/DemoPlayer';
import { FeynmanStage } from './components/FeynmanStage';
import { LiveTutorStage } from './components/LiveTutorStage';
import { OnboardingTour } from './components/OnboardingTour';
import { playTapFeedback } from './engine/feedbackFx';

const SHORTCUTS = [
  { key: 'Space', desc: '播放 / 暂停当前步骤' },
  { key: '← / →', desc: '切换到上一步 / 下一步板书' },
  { key: 'Ctrl + 滚轮', desc: '缩放白板画布（放大后可拖拽平移）' },
  { key: 'Ctrl + V', desc: '直接粘贴题目或资料截图到白板' },
  { key: 'M', desc: '快速开启或关闭讲解语音' },
  { key: 'F', desc: '进入 / 退出沉浸专注模式' },
  { key: 'Esc', desc: '放下批注画笔，或立即打断 AI 讲解' },
];

const TOUR_SEEN_KEY = 'inkstudio_tour_seen_v1';

function getInitialShareId(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('share');
}

export function App() {
  const [sharedSessionId, setSharedSessionId] = useState<string | null>(() => getInitialShareId());
  const [mode, setMode] = useState<'live' | 'feynman' | 'demo'>('live');
  const [feynmanTopic, setFeynmanTopic] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [openProfileSignal, setOpenProfileSignal] = useState(0);
  const [showTour, setShowTour] = useState(() => {
    if (getInitialShareId()) return false;
    try {
      return localStorage.getItem(TOUR_SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const dismissTour = () => {
    setShowTour(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const switchMode = (next: 'live' | 'feynman' | 'demo') => {
    if (next !== mode) playTapFeedback();
    setMode(next);
  };

  const handleExitShare = () => {
    setSharedSessionId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.toString());
  };

  const handleGoFeynman = (topic: string) => {
    playTapFeedback();
    setFeynmanTopic(topic);
    setMode('feynman');
  };

  return (
    <div className="app-shell">
      <div className="paper-grain" aria-hidden="true" />
      <CelebrationLayer />

      {/* Top Studio Navigation Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark" aria-label="墨板 InkStudio">
            <span className="brand-seal">
              <PenTool size={15} strokeWidth={2.1} />
            </span>
            <span className="brand-wordmark">
              <strong>墨板</strong>
              <span>InkStudio</span>
            </span>
          </div>

          {!sharedSessionId && (
            <nav className="mode-seg" role="tablist" aria-label="工作台模式">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'live'}
                className={`mode-seg-btn${mode === 'live' ? ' is-active' : ''}`}
                onClick={() => switchMode('live')}
              >
                {mode === 'live' && (
                  <motion.span
                    layoutId="mode-pill"
                    className="mode-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <Sparkles size={14} strokeWidth={1.9} />
                <span>AI 实时课堂</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'feynman'}
                className={`mode-seg-btn${mode === 'feynman' ? ' is-active' : ''}`}
                onClick={() => switchMode('feynman')}
              >
                {mode === 'feynman' && (
                  <motion.span
                    layoutId="mode-pill"
                    className="mode-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <Award size={14} strokeWidth={1.9} />
                <span>费曼验收</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'demo'}
                className={`mode-seg-btn${mode === 'demo' ? ' is-active' : ''}`}
                onClick={() => switchMode('demo')}
              >
                {mode === 'demo' && (
                  <motion.span
                    layoutId="mode-pill"
                    className="mode-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <PlayCircle size={14} strokeWidth={1.9} />
                <span>互动示范课</span>
              </button>
            </nav>
          )}
        </div>

        <div className="topbar-center">
          {(mode === 'live' || sharedSessionId) && activeTitle && <span className="topbar-crumb">{activeTitle}</span>}
          {!sharedSessionId && mode === 'feynman' && (
            <span className="topbar-crumb">费曼反转课堂 · 你来画图当老师，AI 学生负责考倒你</span>
          )}
          {!sharedSessionId && mode === 'demo' && (
            <span className="topbar-crumb">为什么救护车开过时声音会变低？· 多普勒效应互动课</span>
          )}
        </div>

        <div className="topbar-right">
          {!sharedSessionId && (
            <button
              type="button"
              className={`topbar-icon-btn${showTour ? ' is-active' : ''}`}
              onClick={() => setShowTour((v) => !v)}
              title="新手引导"
              aria-label="新手引导"
            >
              <HelpCircle size={16} strokeWidth={1.8} />
            </button>
          )}

          <div className="shortcut-wrap">
            <button
              type="button"
              className={`topbar-icon-btn${showShortcuts ? ' is-active' : ''}`}
              onClick={() => setShowShortcuts((v) => !v)}
              title="键盘快捷键"
              aria-label="键盘快捷键"
            >
              <Keyboard size={16} strokeWidth={1.8} />
            </button>
            <AnimatePresence>
              {showShortcuts && (
                <motion.div
                  className="shortcut-popover"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.18 }}
                >
                  <div className="shortcut-popover-head">
                    <span>快捷键指南</span>
                    <button type="button" onClick={() => setShowShortcuts(false)} aria-label="关闭">
                      <X size={14} />
                    </button>
                  </div>
                  <ul>
                    {SHORTCUTS.map((item) => (
                      <li key={item.key}>
                        <kbd>{item.key}</kbd>
                        <span>{item.desc}</span>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="studio-main">
        {!sharedSessionId && (
          <OnboardingTour
            open={showTour}
            onClose={dismissTour}
            onOpenProfile={() => {
              setMode('live');
              setOpenProfileSignal((n) => n + 1);
            }}
            onTryDemo={() => switchMode('demo')}
            onTryFeynman={() => switchMode('feynman')}
          />
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={sharedSessionId ? `share-${sharedSessionId}` : mode}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {sharedSessionId || mode === 'live' ? (
              <LiveTutorStage
                sharedSessionId={sharedSessionId}
                openProfileSignal={openProfileSignal}
                onExitShare={handleExitShare}
                onGoFeynman={handleGoFeynman}
                onRegisterTitle={setActiveTitle}
              />
            ) : mode === 'feynman' ? (
              <FeynmanStage initialTopic={feynmanTopic} />
            ) : (
              <DemoPlayer onSwitchLive={() => switchMode('live')} />
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
