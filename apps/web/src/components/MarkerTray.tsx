import { memo, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { Eraser, Sparkles, Trash2 } from 'lucide-react';
import { INK_COLORS, type InkColor } from '@whiteboard/shared';
import { playTapFeedback } from '../engine/feedbackFx';
import { INK_VAR } from '../engine/rough';
import type { ScheduledOp } from '../engine/scheduler';
import type { UserDrawTool } from './Whiteboard';

const COLOR_META: Record<InkColor, { name: string; hint: string }> = {
  black: { name: '松烟黑', hint: '主干笔记' },
  blue: { name: '松烟青', hint: '核心概念' },
  red: { name: '朱砂红', hint: '重点圈画' },
  green: { name: '竹叶绿', hint: '结论标注' },
  orange: { name: '琥珀橙', hint: '补充高亮' },
};

function findActiveColor(ops: ScheduledOp[] | null, t: number): InkColor | null {
  if (!ops) return null;
  let latest: ScheduledOp | null = null;
  for (const item of ops) {
    if (item.start <= t && item.op.op !== 'erase' && (!latest || item.start >= latest.start)) {
      latest = item;
    }
  }
  return latest && latest.op.op !== 'erase' ? latest.op.color : null;
}

/**
 * InkStudio Floating Magnetic Ink Dock:
 * Sculpted studio dock housing upright fountain-nib swatches,
 * magnetic eraser pill, and live AI ink status.
 */
export const MarkerTray = memo(function MarkerTray({
  clock,
  ops,
  userTool = null,
  userStrokeCount = 0,
  showDrawTip = false,
  onDismissDrawTip,
  onSelectTool,
  onClearAnnotations,
}: {
  clock: MotionValue<number>;
  ops: ScheduledOp[] | null;
  userTool?: UserDrawTool;
  userStrokeCount?: number;
  showDrawTip?: boolean;
  onDismissDrawTip?: () => void;
  onSelectTool?: (tool: UserDrawTool) => void;
  onClearAnnotations?: () => void;
}) {
  const [aiColor, setAiColor] = useState<InkColor | null>(() => findActiveColor(ops, clock.get()));
  const [prevOps, setPrevOps] = useState(ops);

  if (prevOps !== ops) {
    setPrevOps(ops);
    setAiColor(findActiveColor(ops, clock.get()));
  }

  useMotionValueEvent(clock, 'change', (t) => {
    const next = findActiveColor(ops, t);
    if (next !== aiColor) setAiColor(next);
  });

  const interactive = Boolean(onSelectTool);

  const pickTool = (next: UserDrawTool) => {
    playTapFeedback();
    onDismissDrawTip?.();
    onSelectTool?.(next);
  };

  return (
    <div className="ink-tool-dock-wrap">
      <AnimatePresence>
        {showDrawTip && interactive && !userTool && (
          <motion.div
            className="ink-coach-bubble"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.25 }}
          >
            <Sparkles size={12} />
            <span>试试点任意色笔，直接圈出白板上不懂的地方追问！</span>
            <button type="button" onClick={onDismissDrawTip} aria-label="关闭提示">
              知道了
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="ink-tool-dock" role="toolbar" aria-label="墨板画笔与板擦工具坞">
        {/* 5 Ink Stylus Nib Buttons */}
        <div className="ink-nib-group">
          {INK_COLORS.map((color) => {
            const userPicked = userTool === color;
            const aiActive = !userTool && aiColor === color;
            return (
              <motion.button
                key={color}
                type="button"
                className={`ink-nib-btn${userPicked ? ' is-selected' : ''}${aiActive ? ' is-ai-active' : ''}`}
                disabled={!interactive}
                onClick={() => pickTool(userPicked ? null : color)}
                whileHover={interactive ? { y: -2 } : undefined}
                whileTap={interactive ? { scale: 0.94 } : undefined}
                title={userPicked ? `放下${COLOR_META[color].name} (Esc)` : `拿起${COLOR_META[color].name} · ${COLOR_META[color].hint}`}
                aria-label={COLOR_META[color].name}
                aria-pressed={userPicked}
              >
                <span className="ink-nib-tip" style={{ background: INK_VAR[color] }} />
                {aiActive && <span className="ink-nib-pulse" style={{ borderColor: INK_VAR[color] }} />}
              </motion.button>
            );
          })}
        </div>

        <span className="ink-dock-divider" aria-hidden="true" />

        {/* Magnetic Eraser Button */}
        <motion.button
          type="button"
          className={`ink-eraser-pill${userTool === 'eraser' ? ' is-selected' : ''}`}
          disabled={!interactive}
          onClick={() => pickTool(userTool === 'eraser' ? null : 'eraser')}
          whileTap={interactive ? { scale: 0.95 } : undefined}
          title={userTool === 'eraser' ? '放下板擦 (Esc)' : '擦除你的自由批注'}
          aria-pressed={userTool === 'eraser'}
        >
          <Eraser size={14} strokeWidth={1.9} />
          <span>橡皮擦</span>
        </motion.button>

        {/* Clear user annotations pill */}
        {userStrokeCount > 0 && onClearAnnotations && (
          <button
            type="button"
            className="ink-clear-pill"
            onClick={onClearAnnotations}
            title="一键清空全部个人批注"
          >
            <Trash2 size={13} strokeWidth={1.9} />
            <span>清空批注 ({userStrokeCount})</span>
          </button>
        )}

        {/* Contextual mode hint */}
        <span className="ink-dock-status">
          {userTool === 'eraser'
            ? '擦除模式 · 划过批注即可擦除'
            : userTool
              ? `批注中 (${COLOR_META[userTool].name}) · Esc 退出`
              : aiColor
                ? `AI 正在使用 ${COLOR_META[aiColor].name} 板书`
                : '点击任意色笔可在白板自由圈画'}
        </span>
      </div>
    </div>
  );
});
