import { AnimatePresence, motion } from 'framer-motion';
import { Award, Brain, PenTool, Sparkles, Target, X } from 'lucide-react';

export function OnboardingTour({
  open,
  onClose,
  onOpenProfile,
  onTryDemo,
  onTryFeynman,
}: {
  open: boolean;
  onClose: () => void;
  onOpenProfile: () => void;
  onTryDemo: () => void;
  onTryFeynman: () => void;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.section
          className="onboarding-banner"
          aria-label="新手快速上手引导"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="onboarding-head">
            <div className="onboarding-title">
              <Sparkles size={15} />
              <strong>30 秒玩转墨板 InkStudio</strong>
              <span>不只是对话框，是一块会思考、会记住你的互动白板</span>
            </div>
            <button type="button" className="onboarding-close" onClick={onClose} aria-label="收起新手引导">
              <X size={15} />
            </button>
          </div>

          <div className="onboarding-steps">
            <div className="onboarding-step">
              <span className="onboarding-step-icon">
                <PenTool size={15} />
              </span>
              <div className="onboarding-step-text">
                <strong>1. 边画边讲 · 贴图也能问</strong>
                <p>输入任何难题，或直接 Ctrl+V 粘贴题图 / 拖入代码与 PDF，AI 实时手绘拆解。</p>
              </div>
            </div>

            <div className="onboarding-step">
              <span className="onboarding-step-icon">
                <Target size={15} />
              </span>
              <div className="onboarding-step-text">
                <strong>2. 拿笔圈画 · 哪不懂圈哪</strong>
                <p>点白板下方任意色笔直接圈出公式或图示，即可一键原地拉引线拆解。</p>
              </div>
            </div>

            <div className="onboarding-step">
              <span className="onboarding-step-icon">
                <Brain size={15} />
              </span>
              <div className="onboarding-step-text">
                <strong>3. 知识画像 · 越用越懂你</strong>
                <p>勾选你的背景与兴趣，AI 会拿你熟悉的事打比方；学完还能去费曼反转课堂拿认证！</p>
              </div>
            </div>
          </div>

          <div className="onboarding-actions">
            <button
              type="button"
              className="onboarding-btn is-primary"
              onClick={() => {
                onOpenProfile();
                onClose();
              }}
            >
              <Brain size={13} /> 先设置我的知识画像
            </button>
            <button
              type="button"
              className="onboarding-btn"
              onClick={() => {
                onTryDemo();
                onClose();
              }}
            >
              看一节多普勒互动示范课
            </button>
            <button
              type="button"
              className="onboarding-btn"
              onClick={() => {
                onTryFeynman();
                onClose();
              }}
            >
              <Award size={13} /> 体验费曼验收
            </button>
            <button type="button" className="onboarding-dismiss" onClick={onClose}>
              我已了解
            </button>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
