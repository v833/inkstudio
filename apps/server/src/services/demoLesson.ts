import { extractStepTextChars, type BoardStep, type GlyphMap, type LessonPayload } from '@whiteboard/shared';
import { glyphService } from './glyphService.js';

/**
 * Built-in interactive demo lesson for InkStudio:
 * "为什么救护车开过时声音会变低？" (Doppler Effect)
 * 7 intro steps + A/B interactive quiz branch + 1 summary outro step.
 */
function buildDopplerLesson(): LessonPayload {
  const intro: BoardStep[] = [
    {
      type: 'step',
      title: '静止时的声波',
      say: '救护车呼啸而过时，警笛声为什么会突然从尖变沉？我们先看静止的声源。',
      ops: [
        {
          op: 'text',
          id: 'title',
          text: '为什么救护车开过时声音会变低？',
          x: 800,
          y: 108,
          size: 62,
          color: 'black',
          anchor: 'middle',
          say: '救护车呼啸而过时，警笛声为什么会突然从尖变沉？',
        },
        // Stationary ambulance body + red cross
        { op: 'rect', id: 'amb_body', x: 720, y: 405, w: 160, h: 90, color: 'black', fill: 'solid', say: '我们先看静止的声源。' },
        { op: 'ellipse', id: 'amb_w1', cx: 758, cy: 505, rx: 18, ry: 18, color: 'black', fill: 'hachure' },
        { op: 'ellipse', id: 'amb_w2', cx: 842, cy: 505, rx: 18, ry: 18, color: 'black', fill: 'hachure' },
        { op: 'line', id: 'amb_cx1', x1: 782, y1: 450, x2: 818, y2: 450, color: 'red', arrow: 'none', dash: false },
        { op: 'line', id: 'amb_cx2', x1: 800, y1: 432, x2: 800, y2: 468, color: 'red', arrow: 'none', dash: false },
        { op: 'ellipse', id: 'amb_siren', cx: 800, cy: 394, rx: 14, ry: 10, color: 'red', fill: 'solid' },
      ],
    },
    {
      type: 'step',
      say: '车停着不动时，声波像水波一样向四周均匀散开，前后每一圈的间距完全一样。',
      ops: [
        { op: 'ellipse', id: 'w1', cx: 800, cy: 450, rx: 135, ry: 115, color: 'blue', fill: 'none', say: '车停着不动时，声波像水波一样向四周均匀散开，' },
        { op: 'ellipse', id: 'w2', cx: 800, cy: 450, rx: 225, ry: 185, color: 'blue', fill: 'none', say: '前后每一圈的间距完全一样。' },
        { op: 'ellipse', id: 'w3', cx: 800, cy: 450, rx: 315, ry: 255, color: 'blue', fill: 'none' },
        { op: 'text', id: 'still_lbl', text: '静止声源：前后波长 λ 处处相等', x: 800, y: 775, size: 36, color: 'blue', anchor: 'middle' },
      ],
    },
    {
      type: 'step',
      title: '车子动起来了',
      say: '现在救护车向右飞驰！每吐出一圈新声波，车子自己也跟着往前跑了一大截。',
      ops: [
        { op: 'erase', ids: ['w1', 'w2', 'w3', 'still_lbl', 'amb_body', 'amb_w1', 'amb_w2', 'amb_cx1', 'amb_cx2', 'amb_siren'], all: false },
        // Road line
        { op: 'line', id: 'road', x1: 120, y1: 605, x2: 1480, y2: 605, color: 'black', arrow: 'none', dash: true, say: '现在救护车向右飞驰！' },
        // Moving ambulance shifted right
        { op: 'rect', id: 'm_body', x: 850, y: 495, w: 150, h: 86, color: 'black', fill: 'solid' },
        { op: 'ellipse', id: 'm_w1', cx: 886, cy: 590, rx: 17, ry: 17, color: 'black', fill: 'hachure' },
        { op: 'ellipse', id: 'm_w2', cx: 964, cy: 590, rx: 17, ry: 17, color: 'black', fill: 'hachure' },
        { op: 'line', id: 'm_cx1', x1: 908, y1: 538, x2: 942, y2: 538, color: 'red', arrow: 'none', dash: false },
        { op: 'line', id: 'm_cx2', x1: 925, y1: 521, x2: 925, y2: 555, color: 'red', arrow: 'none', dash: false },
        // Velocity arrow
        { op: 'line', id: 'vel_arr', x1: 1020, y1: 538, x2: 1175, y2: 538, color: 'orange', arrow: 'end', dash: false, say: '每吐出一圈新声波，车子自己也跟着往前跑了一大截。' },
        { op: 'text', id: 'vel_lbl', text: '车速 v_s →', x: 1098, y: 515, size: 32, color: 'orange', anchor: 'middle' },
      ],
    },
    {
      type: 'step',
      title: '前挤密、后拉稀',
      say: '结果前面先发出的波被车子追着挤扁了，波长变短；而车尾留下的波被越拉越稀，波长变长！',
      ops: [
        // Asymmetric shifted wave circles (compressed on right, stretched on left)
        { op: 'ellipse', id: 'mw1', cx: 885, cy: 530, rx: 135, ry: 105, color: 'blue', fill: 'none', say: '结果前面先发出的波被车子追着挤扁了，波长变短；' },
        { op: 'ellipse', id: 'mw2', cx: 815, cy: 530, rx: 245, ry: 185, color: 'blue', fill: 'none' },
        { op: 'ellipse', id: 'mw3', cx: 740, cy: 530, rx: 360, ry: 265, color: 'blue', fill: 'none', say: '而车尾留下的波被越拉越稀，波长变长！' },
        // Listeners on right & left
        { op: 'ellipse', id: 'p_r_head', cx: 1320, cy: 515, rx: 20, ry: 20, color: 'blue', fill: 'hachure' },
        { op: 'line', id: 'p_r_body', x1: 1320, y1: 536, x2: 1320, y2: 598, color: 'blue', arrow: 'none', dash: false },
        { op: 'text', id: 'lbl_front', text: '前方：波挤密 → 音调变高！', x: 1295, y: 270, size: 34, color: 'blue', anchor: 'middle' },
        { op: 'line', id: 'arr_front', x1: 1230, y1: 295, x2: 1075, y2: 430, color: 'blue', arrow: 'end', dash: false },
        { op: 'ellipse', id: 'p_l_head', cx: 240, cy: 515, rx: 20, ry: 20, color: 'red', fill: 'hachure' },
        { op: 'line', id: 'p_l_body', x1: 240, y1: 536, x2: 240, y2: 598, color: 'red', arrow: 'none', dash: false },
        { op: 'text', id: 'lbl_back', text: '后方：波拉稀 → 音调变低！', x: 290, y: 270, size: 34, color: 'red', anchor: 'middle' },
        { op: 'line', id: 'arr_back', x1: 350, y1: 295, x2: 470, y2: 425, color: 'red', arrow: 'end', dash: false },
      ],
    },
    {
      type: 'step',
      title: '多普勒频移公式',
      say: '耳朵每秒撞上的波峰数就是音调高低。你也可以亲自拖动右下角的频率滑块，直接感受波形变密和拉稀！',
      ops: [
        { op: 'rect', id: 'eq_box', x: 110, y: 650, w: 540, h: 175, color: 'green', fill: 'solid', say: '耳朵每秒撞上的波峰数就是音调高低。' },
        { op: 'math', id: 'doppler_eq', tex: "f' = f \\cdot \\frac{v}{v \\mp v_s}", x: 175, y: 685, size: 54, color: 'black' },
        { op: 'text', id: 'eq_note', text: '靠近取减号(高频) · 远离取加号(低频)', x: 380, y: 806, size: 28, color: 'green', anchor: 'middle' },
        {
          op: 'plot',
          id: 'doppler_wave_plot',
          x: 720,
          y: 625,
          w: 760,
          h: 240,
          color: 'blue',
          preset: 'wave',
          title: '互动实验：拖动滑块改变听到的声波频率',
          xLabel: '时间 t',
          yLabel: '声压',
          paramName: '接收频率 f′',
          paramMin: 0.8,
          paramMax: 5.0,
          paramDefault: 2.2,
          paramStep: 0.1,
          paramUnit: '×',
          say: '你也可以亲自拖动右下角的频率滑块，直接感受波形变密和拉稀！',
        },
      ],
    },
    {
      type: 'step',
      title: '考考你',
      say: '现在反过来想：如果救护车停在原地拉警报，换成你骑车迎面冲向它，你听到的警笛声会怎样？',
      ops: [
        { op: 'erase', ids: ['eq_box', 'doppler_eq', 'eq_note', 'doppler_wave_plot'], all: false },
        { op: 'rect', id: 'q_box', x: 350, y: 650, w: 900, h: 195, color: 'orange', fill: 'solid', say: '现在反过来想：如果救护车停在原地拉警报，' },
        { op: 'text', id: 'q_a', text: 'A 同样会变高，因为你主动撞上了更多波峰', x: 390, y: 725, size: 32, color: 'blue', anchor: 'start', say: '换成你骑车迎面冲向它，' },
        { op: 'text', id: 'q_b', text: 'B 完全不变，因为声波本身没有被压缩', x: 390, y: 800, size: 32, color: 'red', anchor: 'start', say: '你听到的警笛声会怎样？' },
      ],
    },
  ];

  const replies = {
    right: {
      type: 'step' as const,
      title: '直觉满分！',
      say: '答对了！只要你和声源在相互靠近，单位时间撞进耳朵的波峰就会变多，音调照样变高！',
      ops: [
        { op: 'erase' as const, ids: ['q_box', 'q_a', 'q_b'], all: false },
        { op: 'text' as const, id: 'ans_ok', text: '✓ 完全正确！相对靠近 → 每秒遇见的波峰变多 → 音调升高', x: 800, y: 755, size: 38, color: 'green' as const, anchor: 'middle' as const },
      ],
    },
    wrong: {
      type: 'step' as const,
      title: '再转个弯想想',
      say: '其实也会变高哦！虽然声波间距没变，但你迎面冲过去，每秒撞上的波峰变多了，听起来照样更尖锐。',
      ops: [
        { op: 'erase' as const, ids: ['q_box', 'q_a', 'q_b'], all: false },
        { op: 'text' as const, id: 'ans_no', text: '关键在相对运动：你迎面奔跑 → 每秒撞见更多波峰 → 音调变高', x: 800, y: 755, size: 36, color: 'red' as const, anchor: 'middle' as const },
      ],
    },
  };

  const outro: BoardStep[] = [
    {
      type: 'step',
      title: '从警笛到宇宙膨胀',
      say: '多普勒效应不只适用于声音，也适用于光！遥远星系发出的光被拉长变红，人类正是靠它发现了宇宙正在膨胀。',
      ops: [
        { op: 'erase', ids: [], all: true },
        { op: 'text', id: 'sum_t', text: '多普勒效应：听见速度，看见宇宙', x: 800, y: 125, size: 60, color: 'black', anchor: 'middle', say: '多普勒效应不只适用于声音，也适用于光！' },
        { op: 'rect', id: 'sum_c1', x: 150, y: 240, w: 580, h: 250, color: 'blue', fill: 'hachure', say: '遥远星系发出的光被拉长变红，' },
        { op: 'text', id: 'sum_t1', text: '相互靠近', x: 440, y: 330, size: 42, color: 'blue', anchor: 'middle' },
        { op: 'text', id: 'sum_d1', text: '波被挤密 · 声音变尖 / 星光蓝移', x: 440, y: 415, size: 30, color: 'black', anchor: 'middle' },
        { op: 'rect', id: 'sum_c2', x: 870, y: 240, w: 580, h: 250, color: 'red', fill: 'hachure', say: '人类正是靠它发现了宇宙正在膨胀。' },
        { op: 'text', id: 'sum_t2', text: '相互远离', x: 1160, y: 330, size: 42, color: 'red', anchor: 'middle' },
        { op: 'text', id: 'sum_d2', text: '波被拉稀 · 声音变沉 / 宇宙红移', x: 1160, y: 415, size: 30, color: 'black', anchor: 'middle' },
        { op: 'math', id: 'sum_eq', tex: "f' = f \\cdot \\frac{v \\pm v_o}{v \\mp v_s}", x: 600, y: 585, size: 58, color: 'black' },
      ],
    },
  ];

  const allSteps = [...intro, replies.right, replies.wrong, ...outro];
  let allChars = '';
  for (const s of allSteps) allChars += extractStepTextChars(s);
  const glyphs: GlyphMap = glyphService.getGlyphsForText(allChars);

  return {
    intro,
    replies,
    outro,
    correct: 'A',
    glyphs,
    voices: {},
  };
}

export function getDemoLesson(_lang: string): LessonPayload {
  return buildDopplerLesson();
}
