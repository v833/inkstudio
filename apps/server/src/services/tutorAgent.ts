import type OpenAI from 'openai';
import {
  extractStepTextChars,
  resolveStepCollisions,
  sanitizeBoardStep,
  type AttachmentPayload,
  type BoardStep,
  type DrawOp,
  type FeynmanEvalRequest,
  type FeynmanEvalResponse,
  type GlyphMap,
  type SpeakerId,
  type StreamTutorRequest,
  type TutorStyle,
} from '@whiteboard/shared';
import { glyphService } from './glyphService.js';
import {
  getDebateCriticLlmEndpoint,
  getLlmApiMode,
  getLlmClient,
  getLlmModel,
  getPrimaryLlmEndpoint,
  type LlmEndpoint,
} from './llmClient.js';

const STYLE_DIRECTIVES: Record<TutorStyle, string> = {
  feynman: `当前教学风格：【费曼通俗版】
- 优先使用生活化类比、具象示意图和因果箭头，少堆复杂公式；
- 每步板书图大字少，先建立直觉再给结论，语言亲切生动。`,
  exam: `当前教学风格：【推导提分版】
- 注重公式的严密推导步骤，善用 math 原语展示关键公式变形；
- 用红色清晰标注边界条件、定义域和常见易错坑点，结尾配一道高辨识度随堂小测。`,
  engineer: `当前教学风格：【架构工程版】
- 优先画系统框图、数据流向、时序图或状态机，用不同颜色区分角色/模块；
- 标出关键权衡（时间/空间复杂度、吞吐/延迟、容错边界）与工程落地要点。`,
  debate: `当前教学风格：【双师同台辩论剧场】
- 你需要同时编排两位同台搭档（必要时可让第三位好奇同桌插话），每一步 BoardStep 必须带上 "speaker" 字段：
  - "feynman"（直觉派·费曼）：主攻白板左侧（x: 100~740），偏爱松绿("green")与炭黑("black")，先用生活类比和直观图景建立直觉；
  - "critic"（严谨派·评审）：主攻白板右侧（x: 820~1480），偏爱群青("blue")与朱砂("red")，紧接着从左侧元素拉箭头出来挑刺、举反例、补全严密边界条件或公式约束；
  - "buddy"（好奇同桌，可选 1 步）：偏爱赭橙("orange")，抛出学习者最容易踩坑的直觉追问。
- 节奏要求：输出 3~4 步紧凑交替交锋（例如 feynman -> critic -> feynman 或 feynman -> critic -> buddy -> critic），口语要有鲜活的对话感（如“等等，我来挑个刺！”、“好问题，那我们把漏洞补上”），不要干巴巴念定义；
- 最后一步由双方达成共识收尾并附带一道高辨识度随堂小测 quiz。`,
};

const BASE_SYSTEM_PROMPT = `你是一位擅长在白板上“边画边讲”的一对一 AI 私教。
你的输出必须严格是 NDJSON（每一行是一个合法的单行 JSON 对象，禁止使用 Markdown 代码块包裹，禁止输出任何额外解释文本）。

### 白板坐标系与规范
- 画布尺寸固定为 1600 x 900（安全区域 x: 80~1520, y: 80~820）。
- 顶部标题区通常放在 x: 800, y: 105, anchor: "middle", size: 56~64。
- 左侧图示区 x: 100~760，右侧讲解/推导区 x: 820~1480，严格避免文字与图形重叠。
- 颜色语义（仅允许 5 种）：
  - "black": 标题、主干框架、公式
  - "blue": 核心概念、关键结论
  - "red": 重点强调、对比、错因/易错点
  - "green": 正确结果、正向路径
  - "orange": 能量、光源、高亮标注

### 每行 JSON 格式（BoardStep）
{"type":"step","title":"章节短标题(4-10字)","speaker":"可选:feynman|critic|buddy(双师辩论模式必填)","say":"这一步的口语讲解(18-48字)","ops":[...],"quiz":可选}

### 支持的 ops 原语
1. text: {"op":"text","id":"唯一id","text":"简短板书","x":800,"y":110,"size":56,"color":"black","anchor":"middle","page":可选PDF页码整数,"say":"可选子句锚点"}
2. math: {"op":"math","id":"唯一id","tex":"a^2 + b^2 = c^2","x":860,"y":260,"size":52,"color":"blue","say":"可选子句锚点"}
3. line: {"op":"line","id":"唯一id","x1":200,"y1":300,"x2":500,"y2":300,"color":"red","arrow":"end","dash":false,"say":"可选子句锚点"}
4. rect: {"op":"rect","id":"唯一id","x":160,"y":240,"w":240,"h":120,"color":"blue","fill":"hachure","say":"可选子句锚点"}
5. ellipse: {"op":"ellipse","id":"唯一id","cx":300,"cy":320,"rx":64,"ry":64,"color":"orange","fill":"hachure","say":"可选子句锚点"}
6. path: {"op":"path","id":"唯一id","d":"M 200 400 L 400 260 L 400 400 Z","color":"black","width":3.4,"fill":"none","say":"可选子句锚点"}
7. plot (可拖拽交互滑块图表，讲解物理波/函数/复利/正态分布/斜率变化规律时优先使用!):
   {"op":"plot","id":"唯一id","x":840,"y":240,"w":620,"h":340,"color":"blue","preset":"wave|parabola|compound|line|gaussian","title":"拖动滑块体验波形变化","xLabel":"时间 t","yLabel":"振幅","paramName":"频率 f","paramMin":0.5,"paramMax":4,"paramDefault":1.5,"paramUnit":"Hz","say":"可选子句锚点"}
8. erase: {"op":"erase","ids":["旧元素id"],"all":false,"say":"可选子句锚点"}

### 随堂小测（quiz）规范
- 当开启一个新主题并讲解完 2~4 步后，请在最后一步 JSON 中附带 "quiz" 字段来检验学生是否真懂：
  "quiz":{"prompt":"简短直觉检验题(15-35字)","options":[{"key":"A","label":"选项A"},{"key":"B","label":"选项B"},{"key":"C","label":"选项C"}],"correct":"A","explanation":"一句话解析"}
- 若用户刚答错小测来追问，先针对其错误直觉用红色在白板上画出反例纠正，再给出正确结论（此时不必重复出题）。

### 特殊交互规则
- **多页白板与语义下钻**：需要大面积展开新内容时发出 {"op":"erase","ids":[],"all":true}，前端会自动翻到下一页白板保留旧页；若第 1 页画了总览模块框，可在对应 rect/ellipse 上附带 "portalTargetPage": 2 和 "portalLabel": "模块详情"，学生双击该框即可平滑下钻至对应细节页。
- **圈选追问**：若用户提示中给出了“用户在白板上圈选的区域与元素”，请保留现有板书，在圈选区域附近空白处拉出红色/橙色箭头（line）进行原地放大拆解或局部标注。
- **附件与 PDF**：若用户提供了带 [P.x] 页码的 PDF 文本，可在对应要点 text 上标注 "page": x 方便对照原文；若提供了题目截图，请先在白板左侧提炼题干/画出示意图，右侧分步解答。`;

export interface GeneratedStepChunk {
  index: number;
  step: BoardStep;
  glyphs: GlyphMap;
}

function summarizeBoard(ops?: DrawOp[]): string {
  if (!ops?.length) return '当前白板为空。';
  const lines = ops.map((op) => {
    switch (op.op) {
      case 'text':
        return `- [text id=${op.id}] "${op.text}" at (${Math.round(op.x)}, ${Math.round(op.y)}) color=${op.color}`;
      case 'math':
        return `- [math id=${op.id}] "${op.tex}" at (${Math.round(op.x)}, ${Math.round(op.y)})`;
      case 'rect':
        return `- [rect id=${op.id}] (${op.x},${op.y},${op.w}x${op.h}) color=${op.color}`;
      case 'ellipse':
        return `- [ellipse id=${op.id}] center=(${op.cx},${op.cy}) r=(${op.rx},${op.ry}) color=${op.color}`;
      case 'line':
        return `- [line id=${op.id}] (${op.x1},${op.y1})->(${op.x2},${op.y2}) color=${op.color}`;
      case 'path':
        return `- [path id=${op.id}] color=${op.color}`;
    }
  });
  return `当前白板上已有的元素（可引用 id 进行局部擦除或在空白处拉引线补充）：\n${lines.join('\n')}`;
}

function buildUserContextText(req: StreamTutorRequest): string {
  const sections: string[] = [summarizeBoard(req.currentBoardOps)];

  if (req.circleSelection && (req.circleSelection.opIds.length > 0 || req.circleSelection.box.w > 0)) {
    const b = req.circleSelection.box;
    sections.push(
      `【用户圈选聚焦区域】坐标范围 (${Math.round(b.x)}, ${Math.round(b.y)}, 宽${Math.round(b.w)}×高${Math.round(b.h)})。\n` +
        (req.circleSelection.summary.length
          ? `被圈中的板书元素：\n${req.circleSelection.summary.map((s) => `  * ${s}`).join('\n')}\n`
          : '') +
        `请优先针对这些被圈中的内容，在附近空白处拉引线原地拆解！`,
    );
  }

  const textAttachments = (req.attachments ?? []).filter((a) => a.text?.trim());
  if (textAttachments.length) {
    for (const att of textAttachments) {
      sections.push(`【附带资料 (${att.kind.toUpperCase()}: ${att.name})】\n${att.text!.slice(0, 8000)}`);
    }
  }

  sections.push(`学生提问：${req.prompt}`);
  return sections.join('\n\n');
}

function buildMockSteps(req: StreamTutorRequest): BoardStep[] {
  const q = req.prompt.trim();
  const hasExisting = (req.currentBoardOps?.length ?? 0) > 0;
  const isDebate = req.style === 'debate';

  if (req.circleSelection?.summary?.length) {
    const b = req.circleSelection.box;
    const anchorX = Math.min(1080, Math.max(180, b.x + b.w + 70));
    const anchorY = Math.min(540, Math.max(200, b.y));
    const ts = Date.now();

    if (isDebate) {
      return [
        {
          type: 'step',
          speaker: 'critic',
          title: '严谨派：先点破隐藏盲区',
          say: '你圈出来的这块正是大家最容易踩坑的地方！先看边界前提，一旦越界或冲突就会失效。',
          ops: [
            {
              op: 'line',
              id: `circ_c_arr_${ts}`,
              x1: Math.round(b.x + b.w),
              y1: Math.round(b.y + b.h / 2),
              x2: Math.round(anchorX - 16),
              y2: Math.round(anchorY + 45),
              color: 'blue',
              arrow: 'end',
              say: '你圈出来的这块正是大家最容易踩坑的地方！',
            },
            {
              op: 'rect',
              id: `circ_c_box_${ts}`,
              x: Math.round(anchorX),
              y: Math.round(anchorY),
              w: 440,
              h: 118,
              color: 'blue',
              fill: 'solid',
              say: '先看边界前提，一旦越界或冲突就会失效。',
            },
            {
              op: 'text',
              id: `circ_c_txt_${ts}`,
              text: `易错边界：${req.circleSelection.summary[0].slice(0, 14)}`,
              x: Math.round(anchorX + 22),
              y: Math.round(anchorY + 68),
              size: 27,
              color: 'red',
              anchor: 'start',
            },
          ],
        },
        {
          type: 'step',
          speaker: 'feynman',
          title: '直觉派：一句话落地拆透',
          say: '把刚才的边界补上就彻底通透了：抓住输入守恒方向再加一层兜底，就能稳稳落地！',
          ops: [
            {
              op: 'line',
              id: `circ_f_arr_${ts}`,
              x1: Math.round(anchorX + 220),
              y1: Math.round(anchorY + 124),
              x2: Math.round(anchorX + 220),
              y2: Math.round(anchorY + 178),
              color: 'green',
              arrow: 'end',
              say: '把刚才的边界补上就彻底通透了：',
            },
            {
              op: 'rect',
              id: `circ_f_box_${ts}`,
              x: Math.round(anchorX),
              y: Math.round(anchorY + 186),
              w: 440,
              h: 120,
              color: 'green',
              fill: 'hachure',
              say: '抓住输入守恒方向再加一层兜底，就能稳稳落地！',
            },
            {
              op: 'text',
              id: `circ_f_txt_${ts}`,
              text: '落地结论：先保主干直觉 + 再补边界防护',
              x: Math.round(anchorX + 22),
              y: Math.round(anchorY + 254),
              size: 26,
              color: 'green',
              anchor: 'start',
            },
          ],
        },
      ];
    }

    return [
      {
        type: 'step',
        title: '针对圈选区域原地拆解',
        say: '我看到你把白板上这一块圈出来了！我们拉一条引线，把它的底层含义彻底拆开。',
        ops: [
          {
            op: 'line',
            id: `circ_arr_${ts}`,
            x1: Math.round(b.x + b.w),
            y1: Math.round(b.y + b.h / 2),
            x2: Math.round(anchorX - 16),
            y2: Math.round(anchorY + 55),
            color: 'red',
            arrow: 'end',
            say: '我看到你把白板上这一块圈出来了！',
          },
          {
            op: 'rect',
            id: `circ_box_${ts}`,
            x: Math.round(anchorX),
            y: Math.round(anchorY),
            w: 420,
            h: 160,
            color: 'orange',
            fill: 'solid',
            say: '我们拉一条引线，把它的底层含义彻底拆开。',
          },
          {
            op: 'text',
            id: `circ_t_${ts}`,
            text: `聚焦拆解：${req.circleSelection.summary[0].slice(0, 14)}`,
            x: Math.round(anchorX + 20),
            y: Math.round(anchorY + 56),
            size: 28,
            color: 'red',
            anchor: 'start',
          },
          {
            op: 'text',
            id: `circ_d_${ts}`,
            text: '抓住变化的方向与守恒量，就能一眼看透',
            x: Math.round(anchorX + 20),
            y: Math.round(anchorY + 112),
            size: 26,
            color: 'black',
            anchor: 'start',
          },
        ],
      },
    ];
  }

  if (isDebate) {
    const shortTopic = q.slice(0, 18) || '核心概念对决';
    return [
      {
        type: 'step',
        speaker: 'feynman',
        title: '直觉派：先建生活图景',
        say: `聊“${shortTopic}”别急着背定义！我先在左边画个直觉模型：就像给每份数据分配专属快车道，一眼就通！`,
        ops: [
          ...(hasExisting ? [{ op: 'erase' as const, ids: [], all: true }] : []),
          {
            op: 'text',
            id: 'db_title',
            text: `双师辩论：${shortTopic}`,
            x: 800,
            y: 102,
            size: 54,
            color: 'black',
            anchor: 'middle',
            say: `聊“${shortTopic}”别急着背定义！`,
          },
          {
            op: 'rect',
            id: 'db_left_box',
            x: 130,
            y: 220,
            w: 540,
            h: 220,
            color: 'green',
            fill: 'hachure',
            say: '我先在左边画个直觉模型：',
          },
          {
            op: 'text',
            id: 'db_left_h',
            text: '直觉派模型（理想路径）',
            x: 400,
            y: 282,
            size: 34,
            color: 'green',
            anchor: 'middle',
          },
          {
            op: 'text',
            id: 'db_left_b',
            text: '输入 -> 直接映射 -> O(1) 快速直达',
            x: 400,
            y: 365,
            size: 29,
            color: 'black',
            anchor: 'middle',
            say: '就像给每份数据分配专属快车道，一眼就通！',
          },
        ],
      },
      {
        type: 'step',
        speaker: 'critic',
        title: '严谨派：反例挑刺边界',
        say: '等等！你这个理想模型有个致命漏洞——如果两个输入撞在同一个槽位，或者极端负载涌入，系统直接崩溃！',
        ops: [
          {
            op: 'line',
            id: 'db_cross_arrow',
            x1: 685,
            y1: 330,
            x2: 880,
            y2: 330,
            color: 'red',
            arrow: 'end',
            say: '等等！你这个理想模型有个致命漏洞——',
          },
          {
            op: 'rect',
            id: 'db_right_box',
            x: 900,
            y: 220,
            w: 560,
            h: 220,
            color: 'blue',
            fill: 'solid',
            say: '如果两个输入撞在同一个槽位，或者极端负载涌入，',
          },
          {
            op: 'text',
            id: 'db_right_h',
            text: '严谨派反例（碰撞与退化）',
            x: 1180,
            y: 282,
            size: 34,
            color: 'blue',
            anchor: 'middle',
          },
          {
            op: 'text',
            id: 'db_right_b',
            text: '边界冲突！最坏情况退化为 O(n)',
            x: 1180,
            y: 365,
            size: 30,
            color: 'red',
            anchor: 'middle',
            say: '系统直接崩溃！',
          },
        ],
      },
      {
        type: 'step',
        speaker: 'feynman',
        title: '双方合拢：权衡与定论',
        say: '挑得漂亮！所以真正的高手做法是把两边合起来：平时享受直觉快车道，同时在底层留好冲突兜底机制。',
        ops: [
          {
            op: 'line',
            id: 'db_merge_l',
            x1: 400,
            y1: 455,
            x2: 720,
            y2: 560,
            color: 'green',
            arrow: 'end',
            say: '挑得漂亮！所以真正的高手做法是把两边合起来：',
          },
          {
            op: 'line',
            id: 'db_merge_r',
            x1: 1180,
            y1: 455,
            x2: 880,
            y2: 560,
            color: 'blue',
            arrow: 'end',
          },
          {
            op: 'rect',
            id: 'db_final_box',
            x: 340,
            y: 575,
            w: 920,
            h: 170,
            color: 'orange',
            fill: 'hachure',
            say: '平时享受直觉快车道，同时在底层留好冲突兜底机制。',
          },
          {
            op: 'text',
            id: 'db_final_txt',
            text: '共识结论：直觉主干保证效率 + 边界防护兜住最坏情况',
            x: 800,
            y: 672,
            size: 33,
            color: 'black',
            anchor: 'middle',
          },
        ],
        quiz: {
          prompt: '刚两位老师吵完后，理解这类系统最核心的视角是什么？',
          options: [
            { key: 'A', label: '同时看清理想主路径与极端边界的兜底机制' },
            { key: 'B', label: '只需要记住理想情况的平均性能就够了' },
            { key: 'C', label: '为避免边界问题放弃所有启发式优化' },
          ],
          correct: 'A',
          explanation: '直觉帮你抓住主干，边界反例帮你守住正确性，两者缺一不可。',
        },
      },
    ];
  }

  return [
    {
      type: 'step',
      title: '拆解核心结构',
      say: `我们来用白板把“${q.slice(0, 20)}”讲透。先看它的输入与核心机制。`,
      ops: [
        ...(hasExisting ? [{ op: 'erase' as const, ids: [], all: true }] : []),
        { op: 'text', id: 'mk_t', text: q.slice(0, 20), x: 800, y: 108, size: 60, color: 'black', anchor: 'middle' },
        { op: 'rect', id: 'mk_r1', x: 180, y: 290, w: 340, h: 160, color: 'blue', fill: 'hachure' },
        { op: 'text', id: 'mk_l1', text: '关键输入', x: 350, y: 382, size: 38, color: 'blue', anchor: 'middle' },
        { op: 'line', id: 'mk_a1', x1: 540, y1: 370, x2: 720, y2: 370, color: 'orange', arrow: 'end' },
        { op: 'rect', id: 'mk_r2', x: 740, y: 290, w: 360, h: 160, color: 'green', fill: 'solid' },
        { op: 'text', id: 'mk_l2', text: '核心结论', x: 920, y: 382, size: 38, color: 'green', anchor: 'middle' },
      ],
      quiz: {
        prompt: '下面哪一步是理解这个概念最关键的抓手？',
        options: [
          { key: 'A', label: '先抓住输入变化如何影响核心机制' },
          { key: 'B', label: '直接死记最终公式结论' },
        ],
        correct: 'A',
        explanation: '先建立因果直觉，再记住公式，迁移能力最强。',
      },
    },
  ];
}

async function* streamEndpointSteps(params: {
  endpoint: LlmEndpoint;
  systemPrompt: string;
  userText: string;
  historyMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  imageAttachments: AttachmentPayload[];
  signal: AbortSignal;
  maxSteps?: number;
}): AsyncGenerator<BoardStep> {
  const { endpoint, systemPrompt, userText, historyMessages, imageAttachments, signal, maxSteps } = params;
  const turnController = new AbortController();
  const onParentAbort = () => turnController.abort();
  if (signal.aborted) {
    turnController.abort();
    return;
  }
  signal.addEventListener('abort', onParentAbort, { once: true });

  let buffer = '';
  let emitted = 0;
  let stoppedEarly = false;

  const tryParseLine = (line: string): BoardStep | null => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('```')) return null;
    const jsonStart = trimmed.indexOf('{');
    const jsonEnd = trimmed.lastIndexOf('}');
    if (jsonStart < 0 || jsonEnd <= jsonStart) return null;
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1));
      return sanitizeBoardStep(parsed);
    } catch {
      return null;
    }
  };

  async function* feedDelta(delta: string): AsyncGenerator<BoardStep> {
    if (!delta) return;
    buffer += delta;
    let nlIdx: number;
    while ((nlIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nlIdx);
      buffer = buffer.slice(nlIdx + 1);
      const step = tryParseLine(line);
      if (step) {
        emitted++;
        yield step;
        if (maxSteps && emitted >= maxSteps) {
          stoppedEarly = true;
          turnController.abort();
          return;
        }
      }
    }
  }

  try {
    if (endpoint.apiMode === 'responses') {
      const userContent =
        imageAttachments.length > 0
          ? [
              { type: 'input_text' as const, text: userText },
              ...imageAttachments.map((img) => ({
                type: 'input_image' as const,
                image_url: img.dataUrl!,
                detail: 'auto' as const,
              })),
            ]
          : userText;

      const input = [
        ...historyMessages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
        { role: 'user' as const, content: userContent },
      ];

      const stream = await endpoint.client.responses.create(
        {
          model: endpoint.model,
          instructions: systemPrompt,
          input,
          stream: true,
        },
        { signal: turnController.signal },
      );
      for await (const event of stream) {
        if (turnController.signal.aborted) break;
        if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
          for await (const step of feedDelta(event.delta)) {
            yield step;
            if (stoppedEarly) break;
          }
          if (stoppedEarly) break;
        }
      }
    } else {
      const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] | string =
        imageAttachments.length > 0
          ? [
              { type: 'text', text: userText },
              ...imageAttachments.map((img) => ({
                type: 'image_url' as const,
                image_url: { url: img.dataUrl! },
              })),
            ]
          : userText;

      const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: 'system', content: systemPrompt },
        ...historyMessages,
        { role: 'user', content: userContent },
      ];

      const stream = await endpoint.client.chat.completions.create(
        {
          model: endpoint.model,
          messages,
          stream: true,
          temperature: 0.4,
        },
        { signal: turnController.signal },
      );
      for await (const part of stream) {
        if (turnController.signal.aborted) break;
        const delta = part.choices[0]?.delta?.content ?? '';
        for await (const step of feedDelta(delta)) {
          yield step;
          if (stoppedEarly) break;
        }
        if (stoppedEarly) break;
      }
    }

    if (!stoppedEarly && (!maxSteps || emitted < maxSteps) && buffer.trim() && !signal.aborted) {
      const step = tryParseLine(buffer);
      if (step) yield step;
    }
  } catch (err) {
    // Ignore expected AbortError caused by local maxSteps / early consumer break
    if (!stoppedEarly && !signal.aborted && !turnController.signal.aborted) {
      throw err;
    }
  } finally {
    signal.removeEventListener('abort', onParentAbort);
    // Actively close any still-open upstream HTTP stream if the consumer exited early
    if (!turnController.signal.aborted) {
      turnController.abort();
    }
  }
}

export async function* streamTutorSteps(
  req: StreamTutorRequest,
  signal: AbortSignal,
  okfPromptBlock = '',
): AsyncGenerator<GeneratedStepChunk> {
  const primary = getPrimaryLlmEndpoint();

  if (!primary) {
    const steps = buildMockSteps(req);
    let idx = 0;
    for (const raw of steps) {
      if (signal.aborted) return;
      await new Promise((r) => setTimeout(r, 420));
      if (signal.aborted) return;
      const step = sanitizeBoardStep(raw);
      if (!step) continue;
      yield {
        index: idx++,
        step,
        glyphs: glyphService.getGlyphsForText(extractStepTextChars(step)),
      };
    }
    return;
  }

  const style: TutorStyle = req.style || 'feynman';
  const imageAttachments = (req.attachments ?? []).filter((a) => a.kind === 'image' && a.dataUrl);
  const historyMessages = (req.history ?? []).slice(-8).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  let stepIndex = 0;
  let runningBoard: DrawOp[] = [...(req.currentBoardOps ?? [])];

  const finalizeStep = (
    cleanStep: BoardStep,
    forcedSpeaker?: SpeakerId,
    degraded = false,
  ): GeneratedStepChunk => {
    const tagged: BoardStep = {
      ...cleanStep,
      ...(forcedSpeaker
        ? { speaker: forcedSpeaker }
        : style === 'debate' && !cleanStep.speaker
          ? { speaker: stepIndex % 2 === 0 ? 'feynman' : 'critic' }
          : {}),
      ...(degraded ? { degraded: true } : {}),
    };
    const resolved = resolveStepCollisions(tagged, runningBoard);
    runningBoard = resolved.nextBoard;
    return {
      index: stepIndex++,
      step: resolved.step,
      glyphs: glyphService.getGlyphsForText(extractStepTextChars(resolved.step)),
    };
  };

  // True dual-model relay debate when a dedicated DEBATE_CRITIC_* endpoint is configured
  const critic = style === 'debate' ? getDebateCriticLlmEndpoint() : null;
  if (style === 'debate' && critic) {
    const isCircleFollowup = Boolean(req.circleSelection?.summary?.length);

    const runDebateTurn = async (
      endpoint: LlmEndpoint,
      speaker: SpeakerId,
      roleDirective: string,
      turnUserText: string,
      turnImages: AttachmentPayload[],
      options?: { fallbackEndpoint?: LlmEndpoint; expectQuiz?: boolean },
    ): Promise<GeneratedStepChunk | null> => {
      const sysPrompt = [BASE_SYSTEM_PROMPT, roleDirective, okfPromptBlock].filter(Boolean).join('\n\n');
      const maxSteps = options?.expectQuiz ? 4 : 1;

      const invoke = async (ep: LlmEndpoint): Promise<BoardStep | null> => {
        let primaryStep: BoardStep | null = null;
        for await (const step of streamEndpointSteps({
          endpoint: ep,
          systemPrompt: sysPrompt,
          userText: turnUserText,
          historyMessages,
          imageAttachments: turnImages,
          signal,
          maxSteps,
        })) {
          if (!primaryStep) {
            primaryStep = step;
            // Exit early (triggers finally -> turnController.abort()) if quiz is not needed or already present
            if (!options?.expectQuiz || step.quiz) break;
          } else {
            // Accumulate trailing steps until quiz arrives (up to maxSteps = 4) instead of dropping late quiz lines
            const prev: BoardStep = primaryStep;
            primaryStep = {
              ...prev,
              ops: [...prev.ops, ...step.ops],
              say: prev.say || step.say,
              ...(step.quiz && !prev.quiz ? { quiz: step.quiz } : {}),
            };
            if (primaryStep.quiz) break;
          }
        }
        return primaryStep;
      };

      let step: BoardStep | null = null;
      let degraded = false;
      try {
        step = await invoke(endpoint);
      } catch (err) {
        if (signal.aborted || !options?.fallbackEndpoint) throw err;
        console.warn(
          `[debate] ${speaker} endpoint (${endpoint.model}) failed, falling back to ${options.fallbackEndpoint.model}:`,
          err,
        );
        degraded = true;
        step = await invoke(options.fallbackEndpoint);
      }
      if (!step || signal.aborted) return null;
      return finalizeStep(step, speaker, degraded);
    };

    // Circle-to-Ask debate arc: Critic pinpoints blind spot / boundary first -> Feynman resolves intuitively so it lands cleanly
    if (isCircleFollowup) {
      const circleCriticChunk = await runDebateTurn(
        critic,
        'critic',
        `【双师圈选追问 · 第1回合：严谨派排雷】
- 你是右声道严谨派评审，请先精准指出用户圈选内容中最容易混淆的前提、隐含条件或边界坑点。
- 严格只输出 1 行单行 BoardStep JSON，且设置 "speaker": "critic"，禁止清屏（严禁 erase all），保留现有板书！
- 请用群青("blue")与朱砂("red")从用户圈选区拉出引线，在附近空白处点出关键边界或反例，下一回合交由直觉派主讲把结论讲透落地，暂不附带 quiz。`,
        buildUserContextText(req),
        imageAttachments,
        { fallbackEndpoint: primary },
      );
      if (circleCriticChunk) yield circleCriticChunk;
      if (signal.aborted) return;

      const circleResolveContext = [
        summarizeBoard(runningBoard),
        `学生圈选追问：${req.prompt}`,
        circleCriticChunk ? `刚才严谨派评审针对圈选区指出了：「${circleCriticChunk.step.say}」` : '',
        '现在请你承接严谨派指出的难点，用直觉类比把圈选区域彻底拆透，并给出清晰落地结论收尾！',
      ]
        .filter(Boolean)
        .join('\n\n');

      const circleLeadChunk = await runDebateTurn(
        primary,
        'feynman',
        `【双师圈选追问 · 第2回合：直觉派落地收尾】
- 你是左声道直觉派主讲，请直接回应刚才严谨派指出的边界坑点，用一句大白话直觉与清晰板书收拢结论，让学生彻底看懂并落地。
- 严格只输出 1 行单行 BoardStep JSON，且设置 "speaker": "feynman"，禁止清屏（严禁 erase all），用松绿("green")与赭橙("orange")在附近空白区补全通俗拆解与最终结论。`,
        circleResolveContext,
        [],
      );
      if (circleLeadChunk) yield circleLeadChunk;
      return;
    }

    // Full topic debate arc: Turn 1 (Feynman intuition) -> Turn 2 (Critic challenge) -> Turn 3 (Feynman consensus + quiz)
    const leadChunk = await runDebateTurn(
      primary,
      'feynman',
      `【双师接力辩论 · 第1回合：直觉派主讲】
- 你是左声道直觉派主讲，搭档严谨派评审将在下一回合上台挑刺。
- 严格只输出 1 行单行 BoardStep JSON，且设置 "speaker": "feynman"，禁止输出第 2 行，暂不附带 quiz。
- 请把顶部标题写在 (800, 102)，并在白板左侧（x: 100~740）用松绿("green")与炭黑("black")画出生活类比与直觉主干图景，把右侧（x: 820~1480）留白给搭档挑刺！`,
      buildUserContextText(req),
      imageAttachments,
    );
    if (leadChunk) yield leadChunk;
    if (signal.aborted) return;

    // Turn 2: Dedicated Critic challenges & draws right-side counterexample/boundary
    const criticContext = [
      summarizeBoard(runningBoard),
      `学生原始提问：${req.prompt}`,
      leadChunk ? `刚才直觉派主讲在白板上讲了：「${leadChunk.step.say}」` : '',
      '现在轮到你上台！请直接针对上面主讲刚画的板书和观点进行犀利挑刺或补全边界反例。',
    ]
      .filter(Boolean)
      .join('\n\n');

    const criticChunk = await runDebateTurn(
      critic,
      'critic',
      `【双师接力辩论 · 第2回合：严谨派评审】
- 你是右声道严谨派评审，负责给左侧直觉派主讲的观点挑刺、举反例、补边界条件或关键数学/工程约束。
- 严格只输出 1 行单行 BoardStep JSON，且设置 "speaker": "critic"，禁止清屏（严禁 erase all），保留主讲已画内容！
- 请用群青("blue")与朱砂("red")从左侧主讲元素拉出箭头到右侧空白区（x: 840~1480）写出反例、失效场景或边界公式，口语要有真实对话交锋感（如“等等！你漏掉了一个致命边界…”）。
- 暂不附带 quiz，留给下一回合双方合拢共识后出题。`,
      criticContext,
      [],
      { fallbackEndpoint: primary },
    );
    if (criticChunk) yield criticChunk;
    if (signal.aborted) return;

    // Turn 3: Primary Lead synthesizes consensus & asks live quiz
    const synthContext = [
      summarizeBoard(runningBoard),
      `学生原始提问：${req.prompt}`,
      leadChunk ? `第1回合你的直觉讲解：「${leadChunk.step.say}」` : '',
      criticChunk ? `第2回合严谨派评审刚挑刺说：「${criticChunk.step.say}」` : '',
      '现在请你回应严谨派的挑刺，在白板下方空白区（y: 540~810）合拢双方共识并出一道随堂小测 quiz！',
    ]
      .filter(Boolean)
      .join('\n\n');

    const synthChunk = await runDebateTurn(
      primary,
      'feynman',
      `【双师接力辩论 · 第3回合：共识收官】
- 严格只输出 1 行单行 BoardStep JSON，且设置 "speaker": "feynman"，禁止清屏（严禁 erase all）。
- 请大方回应刚才严谨派的挑刺，用松绿("green")和赭橙("orange")在白板下方空白区画出“直觉主干 + 边界兜底”的共识结论框，并务必附带 1 道高辨识度随堂小测 "quiz"。`,
      synthContext,
      [],
      { expectQuiz: true },
    );
    if (synthChunk) yield synthChunk;
    return;
  }

  // Standard single-endpoint streaming (including fallback single-model debate when critic env is unset)
  const fullSystemPrompt = [BASE_SYSTEM_PROMPT, STYLE_DIRECTIVES[style], okfPromptBlock]
    .filter(Boolean)
    .join('\n\n');

  for await (const cleanStep of streamEndpointSteps({
    endpoint: primary,
    systemPrompt: fullSystemPrompt,
    userText: buildUserContextText(req),
    historyMessages,
    imageAttachments,
    signal,
  })) {
    yield finalizeStep(cleanStep);
  }
}

const FEYNMAN_SYSTEM_PROMPT = `你现在扮演一位「好奇、聪明但爱刨根问底的学生」。
用户正在白板上当老师，一边画草图、一边给你讲解一个知识点（费曼学习法验收）。
请你结合用户的口述讲解和白板草图截图（如有），严格只输出一个单行合法 JSON（不要 markdown 代码块）：
{"score":0到100整数,"passed":布尔值(score>=80为true),"praise":"具体肯定用户讲清楚或画得好的地方(1-2句)","challengeQuestion":"站在学生视角提出1个直击逻辑漏洞、边界条件或隐含前提的犀利追问(若已满分通过则给1个延伸思考题)","missingPoints":["遗漏或含糊的关键点1","关键点2(无则空数组)"]}

评分标准：
- 85~100：核心因果清晰、图文对应、没有关键逻辑漏洞，真正讲通了；
- 60~84：大体方向对，但跳过了关键推导或存在模糊假设，需要追问补全；
- 0~59：概念有明显偏差或停留在背名词，未解释“为什么”。`;

export async function evaluateFeynmanTeaching(req: FeynmanEvalRequest): Promise<FeynmanEvalResponse> {
  const client = getLlmClient();
  const topic = req.topic.trim() || '当前知识点';
  const spoken = req.spokenText.trim();

  if (!client) {
    const score = spoken.length > 50 ? 84 : 68;
    return {
      score,
      passed: score >= 80,
      praise: `你对「${topic}」的主干思路表达得很直观${req.boardImageDataUrl ? '，而且配合了白板草图辅助说明' : ''}。`,
      challengeQuestion: `等等老师，如果把「${topic}」里的关键前提反过来或推到极端情况，这个结论还会成立吗？`,
      missingPoints: score >= 80 ? [] : ['可以再补一句核心因果链条，并举例验证边界条件'],
    };
  }

  const model = getLlmModel();
  const apiMode = getLlmApiMode();

  const userText = `讲解主题：${topic}\n用户的讲解内容：${spoken || '（用户主要通过白板草图进行表达，请重点看图评价）'}`;
  const historyMsgs = (req.history ?? []).slice(-6).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.content,
  }));

  let rawOut = '';
  if (apiMode === 'responses') {
    const userContent = req.boardImageDataUrl
      ? [
          { type: 'input_text' as const, text: userText },
          { type: 'input_image' as const, image_url: req.boardImageDataUrl, detail: 'auto' as const },
        ]
      : userText;
    const resp = await client.responses.create({
      model,
      instructions: FEYNMAN_SYSTEM_PROMPT,
      input: [...historyMsgs, { role: 'user' as const, content: userContent }],
    });
    rawOut = resp.output_text || '';
  } else {
    const userContent = req.boardImageDataUrl
      ? [
          { type: 'text' as const, text: userText },
          { type: 'image_url' as const, image_url: { url: req.boardImageDataUrl } },
        ]
      : userText;
    const resp = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: FEYNMAN_SYSTEM_PROMPT },
        ...historyMsgs,
        { role: 'user', content: userContent },
      ],
      temperature: 0.35,
    });
    rawOut = resp.choices[0]?.message?.content || '';
  }

  const start = rawOut.indexOf('{');
  const end = rawOut.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(rawOut.slice(start, end + 1)) as Partial<FeynmanEvalResponse>;
      const score = Math.min(100, Math.max(0, Math.round(Number(parsed.score) || 72)));
      return {
        score,
        passed: parsed.passed ?? score >= 80,
        praise: parsed.praise || '思路很清晰，抓住了核心方向。',
        challengeQuestion: parsed.challengeQuestion || '能再举一个边界反例帮我验证一下吗？',
        missingPoints: Array.isArray(parsed.missingPoints) ? parsed.missingPoints.map(String) : [],
      };
    } catch {
      // fall through
    }
  }

  return {
    score: 75,
    passed: false,
    praise: '你已经把核心框架讲出来了。',
    challengeQuestion: rawOut.trim().slice(0, 140) || '这里面的关键因果推导能再展开一步吗？',
    missingPoints: [],
  };
}
