import { useState } from 'react';
import { AlertTriangle, FileCode, Play, Sparkles, X } from 'lucide-react';
import type { BoardStep } from '@whiteboard/shared';
import {
  CODE_TRACE_PRESETS,
  compileTraceToBoardSteps,
  runCodeTraceInWorker,
  type CodeTraceResult,
} from '../engine/codeTraceCompiler';

export interface CodeTraceModalProps {
  open: boolean;
  onClose: () => void;
  onCompiled: (payload: { title: string; steps: BoardStep[]; trace: CodeTraceResult }) => void;
}

export function CodeTraceModal({ open, onClose, onCompiled }: CodeTraceModalProps) {
  const [selectedPreset, setSelectedPreset] = useState(CODE_TRACE_PRESETS[0].id);
  const [title, setTitle] = useState(CODE_TRACE_PRESETS[0].title);
  const [code, setCode] = useState(CODE_TRACE_PRESETS[0].code);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleSelectPreset = (presetId: string) => {
    const preset = CODE_TRACE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPreset(preset.id);
    setTitle(preset.title);
    setCode(preset.code);
    setErrorMsg(null);
  };

  const handleRun = async () => {
    setRunning(true);
    setErrorMsg(null);
    try {
      const trace = await runCodeTraceInWorker(code, { timeoutMs: 1500, maxSteps: 200 });
      const steps = compileTraceToBoardSteps(trace, title.trim() || '代码执行态解剖');
      onCompiled({ title: title.trim() || '代码执行态解剖', steps, trace });
      onClose();
    } catch (err) {
      setErrorMsg((err as Error).message || '沙盒编译失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="code-modal-backdrop" role="dialog" aria-modal="true" aria-label="代码执行态活体解剖台">
      <div className="code-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="code-modal-head">
          <div className="code-modal-title-wrap">
            <FileCode size={17} />
            <div>
              <h3>代码执行态活体解剖（零幻觉沙盒）</h3>
              <p>隔离 Web Worker 单步执行纯 JS（1500ms / 200 步硬保护），确定性编译为可下钻手绘板书</p>
            </div>
          </div>
          <button type="button" className="code-modal-close" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="code-preset-strip">
          {CODE_TRACE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`code-preset-btn${selectedPreset === p.id ? ' is-active' : ''}`}
              onClick={() => handleSelectPreset(p.id)}
              title={p.desc}
            >
              <Sparkles size={12} />
              <span>{p.title}</span>
            </button>
          ))}
        </div>

        <label className="code-title-field">
          <span>板书标题</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：双指针反转数组"
          />
        </label>

        <textarea
          className="code-editor-area"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setSelectedPreset('custom');
          }}
          spellCheck={false}
          rows={13}
          placeholder="贴入任意纯 JavaScript 算法片段（数组、双指针、递归函数等）..."
        />

        {errorMsg && (
          <div className="code-error-box" role="alert">
            <AlertTriangle size={15} />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="code-modal-foot">
          <span className="code-safe-hint">沙盒隔离：禁止访问 DOM / 网络，死循环超过 1500ms 自动强杀</span>
          <div className="code-modal-actions">
            <button type="button" className="ribbon-btn" onClick={onClose} disabled={running}>
              取消
            </button>
            <button type="button" className="code-run-btn" onClick={handleRun} disabled={running || !code.trim()}>
              <Play size={14} fill="currentColor" />
              <span>{running ? '沙盒追踪编译中…' : '运行并生成手绘板书'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
