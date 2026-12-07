import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import { AnimatePresence, motion, type MotionValue } from 'framer-motion';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { BoardStep, DrawOp, InkColor, SpeakerId } from '@whiteboard/shared';
import { getOpBox } from '../engine/geometry';
import { INK_VAR } from '../engine/rough';
import { findEraseTimings, reduceBoardState, type ScheduledOp, type StepSchedule } from '../engine/scheduler';
import { BoardItem } from './BoardItem';
import { PenAndEraser, ThinkingIndicator } from './PenAndEraser';

export type BoardTexture = 'plain' | 'dots' | 'grid';
export type UserDrawTool = null | 'eraser' | InkColor;

export interface UserStroke {
  id: string;
  color: InkColor;
  pts: Array<[number, number]>;
}

interface RenderEntry {
  key: string;
  op: DrawOp;
  start?: number;
  duration?: number;
  erase?: { start: number; duration: number };
}

export interface WhiteboardHandle {
  getSvgElement: () => SVGSVGElement | null;
  resetViewport: () => void;
}

export interface WhiteboardProps {
  steps: BoardStep[];
  cursor: number;
  stepDone: boolean;
  clock: MotionValue<number>;
  schedule: StepSchedule | null;
  thinking?: boolean;
  pen?: boolean;
  texture?: BoardTexture;
  userTool?: UserDrawTool;
  userStrokes?: UserStroke[];
  highlightedOpIds?: string[];
  onUserStrokesChange?: (updater: (prev: UserStroke[]) => UserStroke[]) => void;
  children?: ReactNode;
}

function ptsToSmoothPath(pts: Array<[number, number]>): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} l 0.1 0.1`;
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

function strokeNearPoint(stroke: UserStroke, px: number, py: number, radius = 28): boolean {
  for (const [x, y] of stroke.pts) {
    if (Math.hypot(x - px, y - py) <= radius) return true;
  }
  return false;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.2;

const WhiteboardInner = forwardRef<WhiteboardHandle, WhiteboardProps>(function Whiteboard(
  {
    steps,
    cursor,
    stepDone,
    clock,
    schedule,
    thinking = false,
    pen = true,
    texture = 'plain',
    userTool = null,
    userStrokes = [],
    highlightedOpIds = [],
    onUserStrokesChange,
    children,
  },
  ref,
) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const drawingIdRef = useRef<string | null>(null);
  const panStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const [erasingActive, setErasingActive] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);

  const resetViewport = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useImperativeHandle(ref, () => ({
    getSvgElement: () => svgRef.current,
    resetViewport,
  }));

  const onBoardBefore = useMemo(() => reduceBoardState(steps.slice(0, cursor)), [steps, cursor]);

  const { items, animating } = useMemo((): { items: RenderEntry[]; animating: boolean } => {
    const current = steps[cursor];
    if (!current || stepDone || !schedule) {
      const count = current && stepDone ? cursor + 1 : Math.min(cursor, steps.length);
      return {
        items: reduceBoardState(steps.slice(0, count)).map((op) => ({ key: op.id, op })),
        animating: false,
      };
    }

    const eraseMap = findEraseTimings(schedule.ops, onBoardBefore);
    const replacedMap = new Map<string, ScheduledOp>();
    for (const item of schedule.ops) {
      if (item.op.op !== 'erase' && !replacedMap.has(item.op.id)) {
        replacedMap.set(item.op.id, item);
      }
    }

    const list: RenderEntry[] = [];
    for (const op of onBoardBefore) {
      const eraseHit = eraseMap.get(op.id);
      const replaceHit = replacedMap.get(op.id);
      const erase = eraseHit
        ? { start: eraseHit.start, duration: eraseHit.duration }
        : replaceHit
          ? { start: replaceHit.start, duration: 120 }
          : undefined;
      list.push(erase ? { key: `${op.id}~${cursor}`, op, erase } : { key: op.id, op });
    }

    schedule.ops.forEach((item, idx) => {
      if (item.op.op !== 'erase') {
        list.push({
          key: `${cursor}:${idx}:${item.op.id}`,
          op: item.op,
          start: item.start,
          duration: item.duration,
        });
      }
    });

    return { items: list, animating: true };
  }, [steps, cursor, stepDone, schedule, onBoardBefore]);

  const debateSpeakers = useMemo(() => {
    const found = new Set<SpeakerId>();
    for (const st of steps) {
      if (st.speaker) found.add(st.speaker);
      for (const op of st.ops) {
        if (op.speaker) found.add(op.speaker);
      }
    }
    return [...found];
  }, [steps]);

  const highlightedBoxes = useMemo(() => {
    if (!highlightedOpIds.length) return [];
    const set = new Set(highlightedOpIds);
    return items
      .filter((it) => set.has(it.op.id))
      .map((it) => ({ id: it.op.id, box: getOpBox(it.op) }));
  }, [highlightedOpIds, items]);

  /** Map pointer client coordinates accurately to 1600x900 SVG coordinates regardless of zoom/pan */
  const toSvgCoords = useCallback((e: PointerEvent<SVGSVGElement>): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((e.clientX - rect.left) / rect.width) * 1600;
    const y = ((e.clientY - rect.top) / rect.height) * 900;
    return [x, y];
  }, []);

  const clampPan = useCallback((nx: number, ny: number, z: number) => {
    const surface = surfaceRef.current;
    if (!surface || z <= 1) return { x: 0, y: 0 };
    const maxX = ((z - 1) * surface.clientWidth) / 2;
    const maxY = ((z - 1) * surface.clientHeight) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, nx)),
      y: Math.min(maxY, Math.max(-maxY, ny)),
    };
  }, []);

  const adjustZoom = useCallback(
    (delta: number) => {
      setZoom((prev) => {
        const next = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev + delta)) * 100) / 100;
        setPan((p) => clampPan(p.x, p.y, next));
        return next;
      });
    },
    [clampPan],
  );

  const handleWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      adjustZoom(e.deltaY < 0 ? 0.15 : -0.15);
    },
    [adjustZoom],
  );

  const handlePointerDown = useCallback(
    (e: PointerEvent<SVGSVGElement>) => {
      // Pan mode when zoomed in and not using a drawing tool
      if (!userTool && zoom > 1) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setPanning(true);
        panStartRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
        return;
      }

      if (!userTool || !onUserStrokesChange) return;
      const pt = toSvgCoords(e);
      if (!pt) return;
      e.currentTarget.setPointerCapture(e.pointerId);

      if (userTool === 'eraser') {
        setErasingActive(true);
        onUserStrokesChange((prev) => prev.filter((s) => !strokeNearPoint(s, pt[0], pt[1])));
        return;
      }

      const id = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      drawingIdRef.current = id;
      onUserStrokesChange((prev) => [...prev, { id, color: userTool, pts: [pt] }]);
    },
    [userTool, zoom, pan, onUserStrokesChange, toSvgCoords],
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<SVGSVGElement>) => {
      if (panning && panStartRef.current) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        setPan(clampPan(panStartRef.current.px + dx, panStartRef.current.py + dy, zoom));
        return;
      }

      if (!userTool || !onUserStrokesChange) return;
      if (userTool === 'eraser') {
        if (!erasingActive) return;
        const pt = toSvgCoords(e);
        if (!pt) return;
        onUserStrokesChange((prev) => prev.filter((s) => !strokeNearPoint(s, pt[0], pt[1])));
        return;
      }

      const activeId = drawingIdRef.current;
      if (!activeId) return;
      const pt = toSvgCoords(e);
      if (!pt) return;

      onUserStrokesChange((prev) =>
        prev.map((s) => {
          if (s.id !== activeId) return s;
          const last = s.pts[s.pts.length - 1];
          if (last && Math.hypot(last[0] - pt[0], last[1] - pt[1]) < 3) return s;
          return { ...s, pts: [...s.pts, pt] };
        }),
      );
    },
    [panning, zoom, clampPan, userTool, erasingActive, onUserStrokesChange, toSvgCoords],
  );

  const handlePointerUp = useCallback(() => {
    drawingIdRef.current = null;
    panStartRef.current = null;
    setErasingActive(false);
    setPanning(false);
  }, []);

  const cursorClass =
    userTool === 'eraser'
      ? ' is-erasing'
      : userTool
        ? ' is-drawing'
        : zoom > 1
          ? panning
            ? ' is-panning'
            : ' is-pannable'
          : '';

  return (
    <div className="wb-frame">
      <div
        ref={surfaceRef}
        className={`wb-surface wb-texture-${texture}${cursorClass}`}
        onWheel={handleWheel}
      >
        <div
          className="wb-viewport"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          <svg
            ref={svgRef}
            className="wb-svg"
            viewBox="0 0 1600 900"
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {/* AI Whiteboard items */}
            {items.map((item) => (
              <BoardItem
                key={item.key}
                op={item.op}
                clock={animating ? clock : undefined}
                start={item.start}
                duration={item.duration}
                erase={item.erase}
              />
            ))}

            {/* Highlight rings around Circle-to-Ask matched elements */}
            {highlightedBoxes.length > 0 && (
              <g pointerEvents="none" data-capture-skip="">
                {highlightedBoxes.map(({ id, box }) => (
                  <rect
                    key={`hl_${id}`}
                    x={box.x - 10}
                    y={box.y - 10}
                    width={Math.max(24, box.w + 20)}
                    height={Math.max(24, box.h + 20)}
                    rx={10}
                    fill="rgba(31, 94, 91, 0.06)"
                    stroke="#1f5e5b"
                    strokeWidth={2}
                    strokeDasharray="7 5"
                  />
                ))}
              </g>
            )}

            {/* User freehand annotation strokes */}
            {userStrokes.length > 0 && (
              <g className="wb-user-layer">
                {userStrokes.map((s) => (
                  <path
                    key={s.id}
                    d={ptsToSmoothPath(s.pts)}
                    fill="none"
                    stroke={INK_VAR[s.color]}
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity={0.85}
                  />
                ))}
              </g>
            )}

            {/* AI Stylus & Eraser */}
            {animating && schedule && (
              <motion.g
                initial={false}
                animate={{ opacity: pen ? 1 : 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              >
                <PenAndEraser
                  clock={clock}
                  ops={schedule.ops}
                  onBoard={onBoardBefore}
                  stepSpeaker={steps[cursor]?.speaker}
                  debateSpeakers={debateSpeakers}
                />
              </motion.g>
            )}

            {/* Thinking indicator */}
            <AnimatePresence>
              {thinking && (
                <ThinkingIndicator
                  key="thinking"
                  {...(onBoardBefore.length <= 1 ? { x: 104, y: 205 } : { x: 1420, y: 840 })}
                />
              )}
            </AnimatePresence>
          </svg>
        </div>

        {/* Zoom Controls Pill (bottom-right) */}
        {steps.length > 0 && (
          <div className="wb-zoom-pill" data-capture-skip="">
            <button type="button" onClick={() => adjustZoom(-0.2)} disabled={zoom <= MIN_ZOOM} title="缩小画布">
              <ZoomOut size={13} />
            </button>
            <button type="button" className="wb-zoom-val" onClick={resetViewport} title="点击重置缩放与位置">
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" onClick={() => adjustZoom(0.2)} disabled={zoom >= MAX_ZOOM} title="放大画布 (Ctrl+滚轮)">
              <ZoomIn size={13} />
            </button>
          </div>
        )}

        {children}
      </div>
    </div>
  );
});

export const Whiteboard = memo(WhiteboardInner);
