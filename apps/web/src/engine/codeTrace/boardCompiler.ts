/**
 * Deterministic state-diff compiler: TraceFrame[] -> BoardStep[].
 *
 * No LLM involved. Every op is derived from captured runtime state so the board
 * can never disagree with what the program actually did.
 *
 * Page 1 is a Semantic Zoom overview card (double-click container to drill into page 2).
 * Page 2+ replays each frame as an incremental diff: call stack push/pop, array cell
 * erase/redraw, pointer arrows and scalar updates.
 */

import type { BoardOp, BoardStep, InkColor } from '@whiteboard/shared';
import type { CodeTraceResult, TraceFrame, TraceValue } from './types';

/** Layout of the generated board. All coordinates are in the 1600x900 board space. */
const LAYOUT = {
  boardWidth: 1600,
  boardHeight: 900,
  titleY: 102,
  // Page 1 overview
  overviewTop: 185,
  overviewHeight: 560,
  codeBox: { x: 90, w: 690 },
  statBox: { x: 840, w: 670 },
  // Page 2+ detail
  detailTitleY: 86,
  stackPanel: { x: 64, y: 136, w: 460, h: 690 },
  stackFrameBaseY: 720,
  stackFrameStep: 84,
  stackFrameH: 66,
  arrayRegion: { left: 590, width: 900, maxCellW: 104, cellH: 88, y: 295 },
  scalarStartY: 615,
  doneBox: { x: 590, y: 745, w: 920, h: 78 },
} as const;

const MAX_ARRAY_CELLS = 10;
const MAX_STACK_FRAMES = 6;
const MAX_SCALARS = 6;

const POINTER_NAME_RE = /^(l|r|i|j|k|p|q|left|right|low|high|mid|slow|fast|start|end|head|tail|idx|index|minIdx|maxIdx|pivot|cur|pos)$/i;
const POINTER_COLORS: InkColor[] = ['red', 'blue', 'green', 'orange'];

function findPrimaryArrayKey(frames: TraceFrame[]): string | null {
  for (const f of frames) {
    for (const [k, v] of Object.entries(f.vars)) {
      if (Array.isArray(v) && v.length > 0) return k;
    }
  }
  return null;
}

function valueStr(v: TraceValue): string {
  if (Array.isArray(v)) return `[${v.slice(0, 8).join(', ')}${v.length > 8 ? ', …' : ''}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v).slice(0, 3).map(([k, val]) => `${k}:${val}`).join(', ')}}`;
  }
  return String(v);
}

/** Keeps the first and final frames so the story always has a beginning and an end. */
function downsampleFrames(frames: TraceFrame[], maxFrames: number): TraceFrame[] {
  if (frames.length <= maxFrames) return frames;
  const stride = (frames.length - 1) / (maxFrames - 1);
  const picked: TraceFrame[] = [];
  for (let i = 0; i < maxFrames; i++) {
    picked.push(frames[Math.round(i * stride)]);
  }
  return picked;
}

function buildOverviewStep(
  trace: CodeTraceResult,
  frames: TraceFrame[],
  title: string,
  primaryArrKey: string | null,
  maxStackDepth: number,
  trackedNames: string[],
): BoardStep {
  const previewLines = trace.source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'))
    .slice(0, 6);
  const lastFrame = frames[frames.length - 1];

  const overviewOps: BoardOp[] = [
    { op: 'erase', ids: [], all: true },
    {
      op: 'text',
      id: 'ct_ov_title',
      text: title,
      x: LAYOUT.boardWidth / 2,
      y: LAYOUT.titleY,
      size: 54,
      color: 'black',
      anchor: 'middle',
      say: `沙盒已确定性捕获 ${frames.length} 帧真实执行态。`,
    },
    {
      op: 'rect',
      id: 'ct_ov_code_box',
      x: LAYOUT.codeBox.x,
      y: LAYOUT.overviewTop,
      w: LAYOUT.codeBox.w,
      h: LAYOUT.overviewHeight,
      color: 'blue',
      fill: 'none',
      portalTargetPage: 2,
      portalLabel: '单步执行细节',
      say: '左侧是待解剖的代码片段，双击此框可直接语义下钻到逐帧执行画布。',
    },
    {
      op: 'text',
      id: 'ct_ov_code_h',
      text: '源码结构（双击下钻单步执行）',
      x: 120,
      y: 238,
      size: 30,
      color: 'blue',
      anchor: 'start',
    },
    ...previewLines.map((ln, idx): BoardOp => ({
      op: 'text',
      id: `ct_ov_ln_${idx}`,
      text: `${idx + 1}. ${ln.slice(0, 34)}`,
      x: 120,
      y: 305 + idx * 66,
      size: 25,
      color: 'black',
      anchor: 'start',
    })),
    {
      op: 'rect',
      id: 'ct_ov_stat_box',
      x: LAYOUT.statBox.x,
      y: LAYOUT.overviewTop,
      w: LAYOUT.statBox.w,
      h: LAYOUT.overviewHeight,
      color: 'green',
      fill: 'hachure',
      portalTargetPage: 2,
      portalLabel: '内存与指针演化',
      say: `共追踪 ${trackedNames.length || 1} 个核心变量，最大调用栈深度 ${maxStackDepth} 层，接下来进入零幻觉逐笔推演。`,
    },
    {
      op: 'text',
      id: 'ct_ov_stat_h',
      text: '运行时全景摘要',
      x: 874,
      y: 238,
      size: 32,
      color: 'green',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_1',
      text: `关键状态帧：${frames.length} 帧（总步数 ${trace.totalTicks}）`,
      x: 874,
      y: 320,
      size: 28,
      color: 'black',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_2',
      text: `追踪变量：${trackedNames.join(' / ') || '无'}`,
      x: 874,
      y: 392,
      size: 27,
      color: 'blue',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_3',
      text: `调用栈峰值：${maxStackDepth} 层`,
      x: 874,
      y: 464,
      size: 27,
      color: 'orange',
      anchor: 'start',
    },
    {
      op: 'text',
      id: 'ct_ov_stat_4',
      text: trace.logs.length
        ? `最终输出：${trace.logs[trace.logs.length - 1].slice(0, 26)}`
        : primaryArrKey && Array.isArray(lastFrame.vars[primaryArrKey])
          ? `终态 ${primaryArrKey}：${valueStr(lastFrame.vars[primaryArrKey]).slice(0, 26)}`
          : '状态已完整捕获',
      x: 874,
      y: 545,
      size: 27,
      color: 'green',
      anchor: 'start',
    },
  ];

  return {
    type: 'step',
    title: '全景总览（可下钻）',
    say: `沙盒已确定性捕获 ${frames.length} 帧真实执行态。左侧是源码结构，双击框图可下钻；下面我们开始逐笔还原内存与指针变化。`,
    ops: overviewOps,
  };
}

export function compileTraceToBoardSteps(
  trace: CodeTraceResult,
  title = '代码执行态活体解剖',
  options?: { maxVisualFrames?: number },
): BoardStep[] {
  const maxFrames = options?.maxVisualFrames ?? 22;
  const rawFrames = trace.frames;
  if (!rawFrames.length) {
    return [
      {
        type: 'step',
        title,
        say: '代码已执行完毕，但没有检测到可追踪的变量变化。你可以声明 let 变量或调用 trace() 来观察状态。',
        ops: [
          { op: 'erase', ids: [], all: true },
          { op: 'text', id: 'ct_empty_t', text: title, x: LAYOUT.boardWidth / 2, y: 120, size: 54, color: 'black', anchor: 'middle' },
          {
            op: 'text',
            id: 'ct_empty_m',
            text: trace.logs.length ? `输出：${trace.logs.join(' | ')}` : '未捕获到中间变量快照',
            x: LAYOUT.boardWidth / 2,
            y: 420,
            size: 36,
            color: 'blue',
            anchor: 'middle',
          },
        ],
      },
    ];
  }

  const frames = downsampleFrames(rawFrames, maxFrames);
  const primaryArrKey = findPrimaryArrayKey(frames);
  const maxStackDepth = Math.max(0, ...frames.map((f) => f.stack.length));
  const trackedNames = [...new Set(frames.flatMap((f) => Object.keys(f.vars)))].slice(0, MAX_SCALARS);

  const steps: BoardStep[] = [
    buildOverviewStep(trace, frames, title, primaryArrKey, maxStackDepth, trackedNames),
  ];

  // Diff state carried across frames
  let prevArrVals: string[] = [];
  let prevPointers = new Map<string, number>();
  let prevScalars = new Map<string, string>();
  let prevStackLen = 0;
  let prevStackLabels: string[] = [];
  let hadHeader = false;

  frames.forEach((frame, fIdx) => {
    const isFirst = fIdx === 0;
    const isLast = fIdx === frames.length - 1;
    const ops: BoardOp[] = [];
    const changes: string[] = [];

    if (isFirst) {
      ops.push({ op: 'erase', ids: [], all: true });
      ops.push({
        op: 'text',
        id: 'ct_run_title',
        text: `${title} · 实时执行态`,
        x: LAYOUT.boardWidth / 2,
        y: LAYOUT.detailTitleY,
        size: 46,
        color: 'black',
        anchor: 'middle',
      });
      ops.push({
        op: 'rect',
        id: 'ct_stack_panel',
        x: LAYOUT.stackPanel.x,
        y: LAYOUT.stackPanel.y,
        w: LAYOUT.stackPanel.w,
        h: LAYOUT.stackPanel.h,
        color: 'black',
        fill: 'none',
      });
      ops.push({
        op: 'text',
        id: 'ct_stack_hdr',
        text: '调用栈 & 当前行',
        x: LAYOUT.stackPanel.x + LAYOUT.stackPanel.w / 2,
        y: 184,
        size: 28,
        color: 'blue',
        anchor: 'middle',
      });
      hadHeader = true;
    }

    // 1. Active line indicator
    if (!isFirst && hadHeader) {
      ops.push({ op: 'erase', ids: ['ct_line_txt'] });
    }
    ops.push({
      op: 'text',
      id: 'ct_line_txt',
      text: `L${frame.line}: ${frame.code.slice(0, 22)}`,
      x: 90,
      y: 236,
      size: 23,
      color: 'orange',
      anchor: 'start',
    });

    // 2. Call stack diff (push new frames, erase popped frames)
    const curStackLabels = frame.stack
      .slice(0, MAX_STACK_FRAMES)
      .map((s) => `${s.fn}(${s.args.slice(0, 14)})`);
    const stackEraseIds: string[] = [];
    for (let i = curStackLabels.length; i < prevStackLen; i++) {
      stackEraseIds.push(`ct_sf_box_${i}`, `ct_sf_txt_${i}`);
    }
    for (let i = 0; i < curStackLabels.length; i++) {
      if (i < prevStackLen && prevStackLabels[i] !== curStackLabels[i]) {
        stackEraseIds.push(`ct_sf_txt_${i}`);
      }
    }
    if (stackEraseIds.length) {
      ops.push({ op: 'erase', ids: stackEraseIds });
    }
    if (curStackLabels.length > prevStackLen) {
      changes.push(`入栈 ${curStackLabels[curStackLabels.length - 1]}`);
    } else if (curStackLabels.length < prevStackLen) {
      changes.push(`出栈返回`);
    }
    curStackLabels.forEach((lbl, idx) => {
      const boxY = LAYOUT.stackFrameBaseY - idx * LAYOUT.stackFrameStep;
      const isTop = idx === curStackLabels.length - 1;
      if (idx >= prevStackLen) {
        ops.push({
          op: 'rect',
          id: `ct_sf_box_${idx}`,
          x: 94,
          y: boxY,
          w: 400,
          h: LAYOUT.stackFrameH,
          color: isTop ? 'blue' : 'black',
          fill: isTop ? 'hachure' : 'none',
        });
      }
      if (idx >= prevStackLen || prevStackLabels[idx] !== lbl) {
        ops.push({
          op: 'text',
          id: `ct_sf_txt_${idx}`,
          text: `#${idx + 1} ${lbl}`,
          x: 294,
          y: boxY + 44,
          size: 24,
          color: isTop ? 'blue' : 'black',
          anchor: 'middle',
        });
      }
    });
    prevStackLen = curStackLabels.length;
    prevStackLabels = curStackLabels;

    // 3. Primary array grid + index pointer arrows
    const arrVal = primaryArrKey ? frame.vars[primaryArrKey] : undefined;
    const arr = Array.isArray(arrVal) ? arrVal.slice(0, MAX_ARRAY_CELLS) : null;
    const curPointerKeys = new Set<string>();

    if (arr && arr.length > 0) {
      const { left, width, maxCellW, cellH, y: cellY } = LAYOUT.arrayRegion;
      const cellW = Math.min(maxCellW, Math.floor(880 / arr.length));
      const startX = left + Math.round((width - cellW * arr.length) / 2);

      if (isFirst) {
        ops.push({
          op: 'text',
          id: 'ct_arr_hdr',
          text: `数组 ${primaryArrKey} (len=${arr.length})`,
          x: left,
          y: 190,
          size: 28,
          color: 'black',
          anchor: 'start',
        });
      }

      const nextArrVals = arr.map((v) => String(v));
      const changedIndices: number[] = [];
      for (let i = 0; i < nextArrVals.length; i++) {
        if (i >= prevArrVals.length || prevArrVals[i] !== nextArrVals[i]) {
          changedIndices.push(i);
        }
      }

      // Erase only changed cell value texts
      if (!isFirst && changedIndices.length) {
        ops.push({
          op: 'erase',
          ids: changedIndices.filter((i) => i < prevArrVals.length).map((i) => `ct_arr_v_${i}`),
        });
      }

      for (let i = 0; i < nextArrVals.length; i++) {
        const cx = startX + i * cellW;
        if (isFirst || i >= prevArrVals.length) {
          ops.push({
            op: 'rect',
            id: `ct_arr_c_${i}`,
            x: cx,
            y: cellY,
            w: cellW - 8,
            h: cellH,
            color: 'black',
            fill: 'none',
          });
          ops.push({
            op: 'text',
            id: `ct_arr_idx_${i}`,
            text: String(i),
            x: cx + (cellW - 8) / 2,
            y: cellY - 14,
            size: 20,
            color: 'blue',
            anchor: 'middle',
          });
        }
        if (changedIndices.includes(i)) {
          ops.push({
            op: 'text',
            id: `ct_arr_v_${i}`,
            text: nextArrVals[i].slice(0, 6),
            x: cx + (cellW - 8) / 2,
            y: cellY + 56,
            size: 30,
            color: isFirst ? 'black' : 'red',
            anchor: 'middle',
          });
        }
      }

      if (!isFirst && changedIndices.length) {
        changes.push(
          `${primaryArrKey}[${changedIndices.join(',')}] 更新为 ${changedIndices.map((i) => nextArrVals[i]).join(',')}`,
        );
      }
      prevArrVals = nextArrVals;

      // Detect active numeric pointer variables pointing into the array
      const nextPointers = new Map<string, number>();
      for (const [k, v] of Object.entries(frame.vars)) {
        if (k === primaryArrKey) continue;
        if (typeof v === 'number' && Number.isInteger(v) && POINTER_NAME_RE.test(k) && v >= 0 && v < arr.length) {
          nextPointers.set(k, v);
          curPointerKeys.add(k);
        }
      }

      const pointerEraseIds: string[] = [];
      for (const [k, oldIdx] of prevPointers.entries()) {
        if (!nextPointers.has(k) || nextPointers.get(k) !== oldIdx) {
          pointerEraseIds.push(`ct_ptr_l_${k}`, `ct_ptr_t_${k}`);
        }
      }
      if (pointerEraseIds.length) {
        ops.push({ op: 'erase', ids: pointerEraseIds });
      }

      // Group pointers landing on the same index so labels stack cleanly without overlap
      const slotUsage = new Map<number, number>();
      let colorIdx = 0;
      for (const [k, idx] of nextPointers.entries()) {
        const col = POINTER_COLORS[colorIdx++ % POINTER_COLORS.length];
        const stackOffset = slotUsage.get(idx) ?? 0;
        slotUsage.set(idx, stackOffset + 1);
        if (prevPointers.get(k) !== idx) {
          const px = startX + idx * cellW + (cellW - 8) / 2;
          const baseY = cellY + cellH + 14 + stackOffset * 58;
          ops.push({
            op: 'line',
            id: `ct_ptr_l_${k}`,
            x1: px,
            y1: baseY + 34,
            x2: px,
            y2: cellY + cellH + 6,
            color: col,
            arrow: 'end',
          });
          ops.push({
            op: 'text',
            id: `ct_ptr_t_${k}`,
            text: `${k}=${idx}`,
            x: px,
            y: baseY + 58,
            size: 22,
            color: col,
            anchor: 'middle',
          });
          if (!isFirst) changes.push(`${k} -> ${idx}`);
        }
      }
      prevPointers = nextPointers;
    }

    // 4. Scalar variables strip
    const nextScalars = new Map<string, string>();
    for (const [k, v] of Object.entries(frame.vars)) {
      if (k === primaryArrKey || curPointerKeys.has(k)) continue;
      nextScalars.set(k, valueStr(v));
    }

    const scalarEntries = [...nextScalars.entries()].slice(0, MAX_SCALARS);
    const scalarEraseIds: string[] = [];
    for (const [k, oldVal] of prevScalars.entries()) {
      if (!nextScalars.has(k) || nextScalars.get(k) !== oldVal) {
        scalarEraseIds.push(`ct_sc_t_${k}`);
      }
    }
    if (scalarEraseIds.length) {
      ops.push({ op: 'erase', ids: scalarEraseIds });
    }

    scalarEntries.forEach(([k, val], idx) => {
      if (prevScalars.get(k) !== val) {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const sx = LAYOUT.arrayRegion.left + col * 310;
        const sy = (arr ? LAYOUT.scalarStartY : 270) + row * 70;
        ops.push({
          op: 'text',
          id: `ct_sc_t_${k}`,
          text: `${k} = ${val.slice(0, 14)}`,
          x: sx,
          y: sy,
          size: 26,
          color: isFirst ? 'black' : 'red',
          anchor: 'start',
        });
        if (!isFirst) changes.push(`${k} 变为 ${val.slice(0, 12)}`);
      }
    });
    prevScalars = nextScalars;

    // 5. Final completion banner
    if (isLast) {
      const doneText = trace.logs.length
        ? `执行完成 · 输出：${trace.logs[trace.logs.length - 1].slice(0, 32)}`
        : '执行完成 · 所有状态帧均与运行时一致';
      ops.push({
        op: 'rect',
        id: 'ct_done_box',
        x: LAYOUT.doneBox.x,
        y: LAYOUT.doneBox.y,
        w: LAYOUT.doneBox.w,
        h: LAYOUT.doneBox.h,
        color: 'green',
        fill: 'solid',
      });
      ops.push({
        op: 'text',
        id: 'ct_done_txt',
        text: doneText,
        x: LAYOUT.doneBox.x + LAYOUT.doneBox.w / 2,
        y: 796,
        size: 27,
        color: 'green',
        anchor: 'middle',
      });
    }

    const sayText = isFirst
      ? `第 1 帧开始执行：${frame.label || frame.code}，先在画布上摆好初始状态。`
      : isLast
        ? `执行到达终态！${changes.length ? changes.slice(0, 2).join('，') + '，' : ''}${trace.logs.length ? '最终输出 ' + trace.logs[trace.logs.length - 1] : '全部状态已收敛完成'}。`
        : changes.length
          ? `第 ${fIdx + 1} 帧（第 ${frame.line} 行）：${changes.slice(0, 3).join('；')}。`
          : `第 ${fIdx + 1} 帧推进到第 ${frame.line} 行：${frame.label || frame.code}。`;

    steps.push({
      type: 'step',
      title: isLast ? `完成 · 第 ${fIdx + 1} 帧` : `第 ${fIdx + 1} 帧 · L${frame.line}`,
      say: sayText,
      ops,
    });
  });

  return steps;
}
