import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useMotionValue, useTransform, type MotionValue } from 'framer-motion';
import katex from 'katex';
import type { DrawOp, MathOp, PlotOp, PlotPreset, TextOp } from '@whiteboard/shared';
import { estimatePathLength, splitSubpaths } from '../engine/geometry';
import { layoutTextOp, type TextFallbackItem, type TextStrokeItem } from '../engine/glyphs';
import { compileShapeOp, INK_VAR, type RoughStroke } from '../engine/rough';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function useSubProgress(progress: MotionValue<number>, from: number, to: number): MotionValue<number> {
  return useTransform(progress, (p) => clamp01((p - from) / Math.max(1e-4, to - from)));
}

function ShapeStroke({
  stroke,
  color,
  progress,
  from,
  to,
  dash,
}: {
  stroke: RoughStroke;
  color: string;
  progress: MotionValue<number>;
  from: number;
  to: number;
  dash?: boolean;
}) {
  const local = useSubProgress(progress, from, to);
  const visible = useTransform(local, (v) => (v > 0 ? 1 : 0));
  const fillOpacity = useTransform(local, (v) => 0.16 * v);

  if (stroke.solid) {
    return <motion.path d={stroke.d} fill={color} stroke="none" style={{ fillOpacity }} />;
  }

  return (
    <motion.path
      d={stroke.d}
      fill="none"
      stroke={color}
      strokeWidth={stroke.width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeOpacity={stroke.fill ? 0.55 : 0.92}
      strokeDasharray={dash ? '14 12' : undefined}
      style={dash ? { opacity: visible } : { pathLength: local, opacity: visible }}
    />
  );
}

const ShapeItem = memo(function ShapeItem({
  op,
  progress,
}: {
  op: Exclude<DrawOp, TextOp | MathOp | PlotOp>;
  progress: MotionValue<number>;
}) {
  const isDashedLine = op.op === 'line' && Boolean(op.dash);

  const { outline, fills } = useMemo(() => {
    const all = compileShapeOp(op);
    const rawOutlines = all.filter((s) => !s.fill);
    const expanded = rawOutlines.flatMap((s, idx) =>
      isDashedLine && idx === 0 ? [s] : splitSubpaths(s.d).map((d) => ({ ...s, d })),
    );
    const lengths = expanded.map((s) => Math.max(6, estimatePathLength(s.d)));
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return {
      outline: expanded.map((stroke, idx) => {
        const from = acc;
        acc += lengths[idx] / total;
        return { stroke, from, to: acc };
      }),
      fills: all.filter((s) => s.fill),
    };
  }, [op, isDashedLine]);

  const outlineBudget = fills.length ? 0.6 : 1;
  const color = INK_VAR[op.color];

  return (
    <g>
      {outline.map((seg, idx) => (
        <ShapeStroke
          key={`o${idx}`}
          stroke={seg.stroke}
          color={color}
          progress={progress}
          dash={isDashedLine && idx === 0}
          from={seg.from * outlineBudget}
          to={seg.to * outlineBudget}
        />
      ))}
      {fills.map((stroke, idx) => (
        <ShapeStroke
          key={`f${idx}`}
          stroke={stroke}
          color={color}
          progress={progress}
          from={outlineBudget}
          to={1}
        />
      ))}
    </g>
  );
});

function LiveTextStroke({
  stroke,
  progress,
  color,
  width,
}: {
  stroke: TextStrokeItem;
  progress: MotionValue<number>;
  color: string;
  width: number;
}) {
  const local = useSubProgress(progress, stroke.from, stroke.to);
  const opacity = useTransform(local, (v) => (v > 0 ? 1 : 0));
  return (
    <motion.path
      d={stroke.d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ pathLength: local, opacity }}
    />
  );
}

function LiveFallbackGlyph({
  item,
  progress,
  color,
  size,
}: {
  item: TextFallbackItem;
  progress: MotionValue<number>;
  color: string;
  size: number;
}) {
  const opacity = useSubProgress(progress, item.from, item.to);
  return (
    <motion.text x={item.x} y={item.y} fontSize={size} fill={color} className="wb-hand" style={{ opacity }}>
      {item.ch}
    </motion.text>
  );
}

const PageTag = memo(function PageTag({
  page,
  x,
  y,
  size,
  progress,
}: {
  page: number;
  x: number;
  y: number;
  size: number;
  progress: MotionValue<number>;
}) {
  const h = Math.min(40, Math.max(30, 0.8 * size));
  const label = `P.${page}`;
  const w = 0.36 * h * label.length + 0.9 * h;
  const rx = x + 0.22 * size;
  const ry = y - 0.55 * size - h / 2 + 0.12 * size;
  const opacity = useTransform(progress, (v) => (v >= 0.98 ? 1 : 0));
  return (
    <motion.g className="wb-page-tag" style={{ opacity }} aria-label={label}>
      <rect x={rx} y={ry} width={w} height={h} rx={h / 2} className="wb-page-tag-bg" />
      <text x={rx + w / 2} y={ry + 0.68 * h} fontSize={0.54 * h} textAnchor="middle" className="wb-page-tag-text">
        {label}
      </text>
    </motion.g>
  );
});

const TextItem = memo(function TextItem({
  op,
  progress,
  live,
}: {
  op: TextOp;
  progress: MotionValue<number>;
  live: boolean;
}) {
  const layout = useMemo(() => layoutTextOp(op), [op]);
  const color = INK_VAR[op.color];
  const full = useMotionValue(1);
  const tag = op.page ? (
    <PageTag page={op.page} x={layout.box.x + layout.box.w} y={op.y} size={op.size} progress={live ? progress : full} />
  ) : null;

  if (!live) {
    return (
      <g>
        {layout.strokes.length > 0 && (
          <path
            d={layout.strokes.map((s) => s.d).join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={layout.lineWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {layout.fallbacks.map((fb, idx) => (
          <text key={idx} x={fb.x} y={fb.y} fontSize={op.size} fill={color} className="wb-hand">
            {fb.ch}
          </text>
        ))}
        {tag}
      </g>
    );
  }

  return (
    <g>
      {layout.strokes.map((stroke, idx) => (
        <LiveTextStroke key={idx} stroke={stroke} progress={progress} color={color} width={layout.lineWidth} />
      ))}
      {layout.fallbacks.map((fb, idx) => (
        <LiveFallbackGlyph key={`f${idx}`} item={fb} progress={progress} color={color} size={op.size} />
      ))}
      {tag}
    </g>
  );
});

const MathItem = memo(function MathItem({
  op,
  progress,
}: {
  op: MathOp;
  progress: MotionValue<number>;
}) {
  const clipId = useId().replace(/:/g, '');
  const html = useMemo(() => katex.renderToString(op.tex, { throwOnError: false, displayMode: false }), [op.tex]);
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(op.tex.length * op.size * 0.45);
  const height = 2.4 * op.size;

  useLayoutEffect(() => {
    if (spanRef.current?.offsetWidth) {
      setMeasuredWidth(spanRef.current.offsetWidth);
    }
  }, [html]);

  const clipWidth = useTransform(progress, (p) => (measuredWidth + 24) * p);

  return (
    <g>
      <clipPath id={clipId}>
        <motion.rect x={op.x - 12} y={op.y - 12} height={height + 24} style={{ width: clipWidth }} />
      </clipPath>
      <foreignObject x={op.x} y={op.y} width={Math.max(10, 1600 - op.x)} height={height} clipPath={`url(#${clipId})`}>
        <span
          ref={spanRef}
          className="wb-math"
          style={{ fontSize: 0.8 * op.size, color: INK_VAR[op.color] }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </foreignObject>
    </g>
  );
});

function samplePresetCurve(
  preset: PlotPreset,
  param: number,
  left: number,
  top: number,
  width: number,
  height: number,
): string {
  const N = 80;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N; // 0..1
    let ny = 0.5; // normalized 0 (bottom) .. 1 (top)
    switch (preset) {
      case 'wave':
        ny = 0.5 + 0.36 * Math.sin(u * Math.PI * 2 * Math.max(0.2, param));
        break;
      case 'parabola': {
        const x = (u - 0.5) * 2; // -1..1
        ny = 0.14 + Math.min(0.84, Math.max(0, 0.38 * Math.abs(param) * x * x));
        if (param < 0) ny = 1 - ny;
        break;
      }
      case 'compound': {
        const r = Math.max(0.01, param) / 10;
        const val = Math.pow(1 + r, u * 10);
        const maxVal = Math.pow(1 + 0.3, 10);
        ny = 0.1 + Math.min(0.85, ((val - 1) / Math.max(1, maxVal - 1)) * 2.4);
        break;
      }
      case 'line': {
        const x = u - 0.5;
        ny = 0.5 + Math.max(-0.44, Math.min(0.44, param * x * 0.45));
        break;
      }
      case 'gaussian': {
        const sigma = Math.max(0.08, param * 0.14);
        const dx = u - 0.5;
        const peak = Math.exp(-(dx * dx) / (2 * sigma * sigma));
        ny = 0.1 + 0.8 * peak;
        break;
      }
    }
    const px = left + u * width;
    const py = top + (1 - Math.min(0.96, Math.max(0.04, ny))) * height;
    pts.push([px, py]);
  }
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
    .join(' ');
}

const PlotItem = memo(function PlotItem({
  op,
  progress,
}: {
  op: PlotOp;
  progress: MotionValue<number>;
}) {
  const [param, setParam] = useState(op.paramDefault);
  const color = INK_VAR[op.color];

  const padL = 44;
  const padR = 24;
  const padT = op.title ? 46 : 24;
  const padB = 64;
  const plotW = Math.max(120, op.w - padL - padR);
  const plotH = Math.max(90, op.h - padT - padB);
  const left = op.x + padL;
  const top = op.y + padT;
  const bottom = top + plotH;
  const right = left + plotW;

  const curveD = useMemo(
    () => samplePresetCurve(op.preset, param, left, top, plotW, plotH),
    [op.preset, param, left, top, plotW, plotH],
  );

  const axisProgress = useSubProgress(progress, 0, 0.45);
  const curveProgress = useSubProgress(progress, 0.35, 1);
  const visible = useTransform(progress, (v) => (v > 0.02 ? 1 : 0));
  const sliderOpacity = useTransform(progress, (v) => (v > 0.75 ? 1 : 0));

  const stepVal = op.paramStep ?? (op.paramMax - op.paramMin) / 40;

  return (
    <motion.g style={{ opacity: visible }}>
      {/* Soft notebook plot frame */}
      <rect
        x={op.x}
        y={op.y}
        width={op.w}
        height={op.h}
        rx={14}
        fill="rgba(255, 255, 255, 0.76)"
        stroke="rgba(31, 29, 26, 0.14)"
        strokeWidth={1.6}
      />

      {op.title && (
        <text x={op.x + 18} y={op.y + 30} fontSize={21} fontWeight={600} fill="var(--wb-ink-black)">
          {op.title}
        </text>
      )}

      {/* Subtle guide lines */}
      <line x1={left} y1={top + plotH * 0.5} x2={right} y2={top + plotH * 0.5} stroke="rgba(31,29,26,0.09)" strokeDasharray="5 5" />
      <line x1={left + plotW * 0.5} y1={top} x2={left + plotW * 0.5} y2={bottom} stroke="rgba(31,29,26,0.09)" strokeDasharray="5 5" />

      {/* X & Y axes */}
      <motion.path
        d={`M ${left} ${bottom} L ${left} ${top - 6} M ${left - 6} ${top + 4} L ${left} ${top - 6} L ${left + 6} ${top + 4} M ${left} ${bottom} L ${right + 6} ${bottom} M ${right - 4} ${bottom - 6} L ${right + 6} ${bottom} L ${right - 4} ${bottom + 6}`}
        fill="none"
        stroke="var(--wb-ink-black)"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pathLength: axisProgress }}
      />

      {op.xLabel && (
        <text x={right} y={bottom - 8} textAnchor="end" fontSize={15} fill="rgba(31,29,26,0.58)">
          {op.xLabel}
        </text>
      )}
      {op.yLabel && (
        <text x={left + 10} y={top + 12} fontSize={15} fill="rgba(31,29,26,0.58)">
          {op.yLabel}
        </text>
      )}

      {/* Live interactive curve */}
      <motion.path
        d={curveD}
        fill="none"
        stroke={color}
        strokeWidth={3.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pathLength: curveProgress }}
      />

      {/* Interactive parameter slider */}
      <motion.g style={{ opacity: sliderOpacity }}>
        <foreignObject x={op.x + 14} y={op.y + op.h - 48} width={op.w - 28} height={40}>
          <div
            className="wb-plot-slider"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            <span className="wb-plot-param">{op.paramName}</span>
            <input
              type="range"
              min={op.paramMin}
              max={op.paramMax}
              step={stepVal}
              value={param}
              onChange={(e) => setParam(Number(e.target.value))}
            />
            <span className="wb-plot-val">
              {Number(param.toFixed(2))}
              {op.paramUnit || ''}
            </span>
          </div>
        </foreignObject>
      </motion.g>
    </motion.g>
  );
});

export interface BoardItemProps {
  op: DrawOp;
  clock?: MotionValue<number>;
  start?: number;
  duration?: number;
  erase?: { start: number; duration: number };
}

export const BoardItem = memo(function BoardItem({ op, clock, start, duration = 1, erase }: BoardItemProps) {
  const zeroClock = useMotionValue(0);
  const activeClock = clock ?? zeroClock;

  const progress = useTransform(activeClock, (t) => (start === undefined ? 1 : clamp01((t - start) / Math.max(1, duration))));
  const opacity = useTransform(activeClock, (t) => (erase ? 1 - clamp01((t - erase.start) / Math.max(1, erase.duration)) : 1));

  return (
    <motion.g style={{ opacity }}>
      {op.op === 'text' && <TextItem op={op} progress={progress} live={start !== undefined} />}
      {op.op === 'math' && <MathItem op={op} progress={progress} />}
      {op.op === 'plot' && <PlotItem op={op} progress={progress} />}
      {op.op !== 'text' && op.op !== 'math' && op.op !== 'plot' && <ShapeItem op={op} progress={progress} />}
    </motion.g>
  );
});
