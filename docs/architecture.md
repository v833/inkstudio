# 墨板 InkStudio 核心引擎与协议架构

## 1. 系统定位与核心能力

**墨板 InkStudio** 是一个面向深度学习与知识可视化创作的全栈 AI 互动白板工作台，由四大底层引擎驱动：

1. **声明式 SVG (`1600×900`) 手绘渲染引擎**：支持 `text`、`math`、`line`、`rect`、`ellipse`、`path`、`plot`、`erase` 8 类原语，结合 Rough.js 确定性手绘、KaTeX 公式渐进揭示、逐笔手写字形与动态建筑细尖笔 / 胡桃木板擦追踪。
2. **音画精准同步引擎**：基于毫秒级词时间戳（word-level timestamps）的时间轴排程、多子句合并 TTS 预取、锁相环（PLL）音画同步，以及词级高亮自动滚屏字幕。
3. **三模式教学与验收闭环**：
   - **AI 实时白板私教**：SSE 流式推送 `board_step`，实现“边思考、边画、边讲”，支持随时语音/文字打断、红笔圈选追问与上下文局部擦改。
   - **费曼反转课堂**：学生亲手在白板画图并口述讲解，AI 扮演好奇学生进行多模态点评与追问验收。
   - **内置互动示范课**：「为什么救护车开过时声音会变低？」（多普勒效应 7 步导入 + 二选一互动测验分支 + 宇宙红移收尾总结）。
4. **开放式个人知识图谱（OKF）**：以纯文本 Markdown + YAML Frontmatter 沉淀学习者掌握度、易错点与有效类比，兼容 Obsidian 双向同步。

---

## 2. 技术选型与项目结构

前后端统一采用 TypeScript Monorepo：

- **前端 (`apps/web`)**：React 19 + TypeScript + Vite + `framer-motion` + `roughjs` + `katex` + `lucide-react`
- **后端 (`apps/server`)**：Node.js 22（原生 `node:sqlite`）+ TypeScript + Fastify + `zod` + OpenAI SDK（兼容 Responses / Chat 双协议）+ Edge-TTS 适配层 + 离线单线字形库

```text
inkstudio/
├── package.json                        # Workspaces 根配置
├── README.md                           # 项目总览与快速启动
├── docs/                               # 架构与功能设计文档
│   ├── architecture.md                 # 核心白板引擎与数据协议（本文档）
│   ├── studio-features.md              # 互动课堂与工作室能力
│   ├── okf-knowledge-graph.md          # OKF 个人知识图谱与类比教学
│   └── advanced-capabilities.md        # 自动避碰、交互微件、费曼课堂与交互动效
├── packages/
│   └── shared/                         # 前后端共享类型、校验与排版算法
│       └── src/
│           ├── protocol.ts             # BoardOp / BoardStep / PlotOp / OKF / SSE 事件定义
│           ├── validation.ts           # LLM 输出 ops 的坐标边界与字段 Zod 校验
│           └── layoutSolver.ts         # 2D 几何自动避碰排版求解器
└── apps/
    ├── web/                            # 前端工作台 (Vite + React)
    │   └── src/
    │       ├── engine/
    │       │   ├── rough.ts            # Rough.js 确定性手绘 + 过头闭合椭圆算法
    │       │   ├── glyphs.ts           # 全局字形缓存 + 四维拟真抖动排版 + Catmull-Rom 曲线
    │       │   ├── geometry.ts         # 包围盒计算 + 圈选相交检测 + 笔尖位置插值
    │       │   ├── scheduler.ts        # 子句分组、时长弹性缩放、多页切分与画布状态折叠
    │       │   ├── speech.ts           # 多子句合并预取(<=280字)、词级切分与共享 AudioContext 路由
    │       │   ├── caption.ts          # 词级时间戳对齐与无时间戳降级算法
    │       │   ├── usePlayback.ts      # Framer Motion 主时钟 + rAF 锁相环(PLL)同步 Hook
    │       │   ├── useVoiceInput.ts    # Web Speech API 实时语音输入与打断 Hook
    │       │   ├── exportBoard.ts      # SVG -> 高清 PNG / SVG 导出
    │       │   ├── exportNotes.ts      # 逐页渲染板书导出 Markdown 与可打印 PDF 讲义
    │       │   ├── recordLesson.ts     # Canvas + 音轨 + 烧录字幕合流 WebM 微课录制
    │       │   ├── codeTrace/          # 代码执行态活体解剖流水线（按职责分层）
    │       │   │   ├── index.ts        # 公共入口，统一导出类型与四个阶段
    │       │   │   ├── types.ts        # TraceFrame / CodeTraceResult 等契约
    │       │   │   ├── presets.ts      # 内置算法示例代码
    │       │   │   ├── instrumenter.ts # 轻量 JS 词法分析与 __tick/__enter/__snap 插桩
    │       │   │   ├── sandbox.ts      # 受限作用域执行、步数与调用栈守卫
    │       │   │   ├── serialize.ts    # 运行时值 -> 有界 JSON 快照
    │       │   │   ├── boardCompiler.ts# 确定性状态差分 -> BoardStep[]
    │       │   │   └── runner.ts       # Web Worker 调度与超时强杀
    │       │   ├── codeTraceWorker.ts  # 隔离 Web Worker 执行入口
    │       │   ├── codeTraceCompiler.ts# 兼容转发入口（re-export codeTrace/）
    │       │   └── feedbackFx.ts       # Web Audio 轻量正向反馈音效引擎
    │       ├── components/
    │       │   ├── Whiteboard.tsx          # 松石青与暖宣纸质感白板容器、缩放平移与手绘圈选层
    │       │   ├── BoardItem.tsx           # text / math / 几何图形 / 交互 plot 微件渲染组件
    │       │   ├── PenAndEraser.tsx        # 建筑细尖笔、胡桃木磁吸板擦与思考态水波纹
    │       │   ├── MarkerTray.tsx          # 悬浮磁吸笔槽（5 色墨水 + 板擦 + 工具联动）
    │       │   ├── CaptionBar.tsx          # 词级高亮字幕条与溢出平滑滚屏
    │       │   ├── LiveTutorStage.tsx      # 实时 AI 课堂工作台（SSE、脉络编辑、测验与导出）
    │       │   ├── FeynmanStage.tsx        # 费曼反转课堂（草图板、语音边画边讲、多模态验收）
    │       │   ├── DemoPlayer.tsx          # 内置多普勒效应互动示范课播放器
    │       │   ├── KnowledgeProfilePanel.tsx # OKF 知识画像、微复习与 Obsidian 同步面板
    │       │   ├── OnboardingTour.tsx      # 首次进入聚光灯交互式引导
    │       │   └── CelebrationLayer.tsx    # 矿物质墨点粒子特效与朱砂掌握印章
    │       └── styles/
    │           └── whiteboard.css          # InkStudio 暖宣纸与松石青视觉系统样式
    └── server/                         # 后端服务 (Node 22 + Fastify)
        ├── data/
        │   └── glyphs/hanzi.json       # 预处理 9,574 汉字单线笔画库
        ├── scripts/
        │   └── build-glyph-db.ts       # MakeMeAHanzi 离线构建脚本
        └── src/
            ├── index.ts                # Fastify 入口、静态资源与服务初始化
            ├── services/
            │   ├── glyphService.ts     # 9,660 中英文矢量笔画内存索引服务
            │   ├── ttsService.ts       # Edge-TTS 语音合成 + 词级时间戳 + 磁盘缓存
            │   ├── tutorAgent.ts       # AI 私教编排、多模态解题、费曼验收与流式校验
            │   ├── demoLesson.ts       # 内置多普勒效应互动示范课编排
            │   ├── sessionStore.ts     # Node 22 原生 SQLite 课堂持久化与分享存储
            │   ├── okfService.ts       # OKF 知识图谱读写、1-hop 检索、遗忘曲线与本地同步
            │   └── fileExtractor.ts    # PDF / Markdown / 代码文档文本提取器
            └── routes/
                └── whiteboard.ts       # /api/whiteboard/*、/api/sessions/*、/api/okf/* 路由
```

---

## 3. 前后端数据协议与 API 契约

### 3.1 绘图指令集 (`BoardOp`)

画布逻辑坐标系固定为 `1600 × 900`，支持 5 种矿物质感墨水色：`"black" | "blue" | "red" | "green" | "orange"`。

```ts
export type InkColor = 'black' | 'blue' | 'red' | 'green' | 'orange';
export type FillStyle = 'none' | 'hachure' | 'solid';

export interface BaseOp {
  id: string;
  say?: string; // 子句级同步锚点：绑定该元素到讲稿中的特定一句
}

export type BoardOp =
  | (BaseOp & {
      op: 'text';
      text: string;
      x: number;
      y: number;
      size: number;
      color: InkColor;
      anchor?: 'start' | 'middle' | 'end';
      page?: number; // 可选引用页码角标 P.x
    })
  | (BaseOp & {
      op: 'math';
      tex: string;
      x: number;
      y: number;
      size: number;
      color: InkColor;
    })
  | (BaseOp & {
      op: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: InkColor;
      arrow?: 'none' | 'end' | 'both';
      dash?: boolean;
    })
  | (BaseOp & {
      op: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      color: InkColor;
      fill?: FillStyle;
      portalTargetPage?: number; // 可选语义缩放下钻目标页码
      portalLabel?: string;      // 下钻角标与面包屑标签
    })
  | (BaseOp & {
      op: 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      color: InkColor;
      fill?: FillStyle;
      portalTargetPage?: number;
      portalLabel?: string;
    })
  | (BaseOp & {
      op: 'path';
      d: string;
      color: InkColor;
      width?: number;
      fill?: FillStyle;
    })
  | (BaseOp & {
      op: 'plot';
      kind: 'wave' | 'parabola' | 'compound' | 'line' | 'gaussian';
      x: number;
      y: number;
      w: number;
      h: number;
      title?: string;
      paramLabel?: string;
      paramMin: number;
      paramMax: number;
      paramStep?: number;
      paramValue: number;
      color: InkColor;
    })
  | {
      op: 'erase';
      ids: string[];
      all?: boolean;
      say?: string;
    };

export interface BoardStep {
  type: 'step';
  title?: string;
  say: string;
  ops: BoardOp[];
  quiz?: BoardQuiz;
}
```

### 3.2 手写字形格式 (`GlyphMap`)

所有单线笔画归一化到 `1em` 空间，`x ∈ [0, w]`，`y ∈ [-0.85, +0.1]`（基线为 `0`，向上为负，与 SVG 文本基线一致）：

```ts
export interface GlyphData {
  w: number;       // 字符步进宽度（中文一般为 1，英文/数字按比例 0.45~0.75）
  s: number[][];   // 笔画列表，每条笔画为扁平坐标数组 [x0, y0, x1, y1, ...]
}
export type GlyphMap = Record<string, GlyphData>;
```

### 3.3 语音与词级时间戳格式

```ts
export interface WordTiming {
  word: string;
  start: number; // 毫秒
  end: number;   // 毫秒
}

export interface SpeechResponse {
  url?: string;
  audio?: string;
  mime?: string;
  words: WordTiming[];
}
```

### 3.4 核心 HTTP / SSE 接口清单

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/health` | `GET` | 服务状态检查与字形库数量 |
| `/api/whiteboard/glyphs?text=...` | `GET` | 去重查询并返回对应字符的矢量笔画数据 |
| `/api/whiteboard/speech` | `POST` | Edge-TTS 合成语音并返回静态 URL 与毫秒级 `words` 数组（按 `sha256` 磁盘缓存） |
| `/api/whiteboard/stream` | `POST` (SSE) | 流式推送 `okf_context`、`board_step`（附带 `glyphs` 并经自动避碰修正）、`done`、`error` |
| `/api/whiteboard/extract-file` | `POST` | 解析上传的 PDF / Markdown / 代码文件并保留页码标记 |
| `/api/whiteboard/feynman-eval` | `POST` | 费曼反转课堂多模态（板书截图 + 口述讲稿）验收评分 |
| `/api/demo/lesson/:lang` | `GET` | 返回内置多普勒效应互动示范课数据包 |
| `/api/sessions` / `/api/sessions/:id` | `GET/POST/PUT/DELETE` | SQLite 课堂持久化与 `?share=<id>` 只读分享接口 |
| `/api/okf/*` | `GET/PUT/POST/DELETE` | OKF 知识画像管理、反馈回写、导入导出、遗忘曲线微复习与本地目录同步 |

---

## 4. 核心引擎实现要点

### 4.1 视觉质感与配色体系 (`whiteboard.css`)

InkStudio 采用温润书房纸面与松石青主色调设计：

- **背景与纸面**：暖象牙纸底 `#faf8f3` 叠加微弱纸纹点阵，深胡桃木/松石青工具栏点缀（`--ink-teal: #1f5e5b`）。
- **5 色矿物质墨水**：炭黑 `#2a2724`、群青 `#2c5a9a`、朱砂 `#bf4436`、松绿 `#34774a`、赭橙 `#d27a26`。
- **交互道具**：建筑细尖钢笔（`StudioStylus`）、胡桃木磁吸板擦（`StudioEraser`）与悬浮磁吸笔槽（`MarkerTray`）。

### 4.2 手绘几何渲染 (`engine/rough.ts`)

1. **确定性随机种子**：对 `op.id` 做哈希生成正整数 `seed`，确保多次重渲染线条稳定不跳动。
2. **自定义手绘椭圆 (`handEllipse`)**：36 等分采样，总弧度 `2π + 0.16` 模拟真实手画微过头交叠，经 Catmull-Rom 转三次贝塞尔曲线平滑闭合；填充层由 Rough.js 单独生成排线（`hachure`）或实心层。
3. **轮廓与填充进度切分**：有填充时外轮廓占 `0 ~ 0.6`，填充排线占 `0.6 ~ 1.0`；虚线直线采用 `strokeDasharray: "14 12"`。

### 4.3 拟真逐笔手写引擎 (`engine/glyphs.ts` + `glyphService.ts`)

1. **9,660 矢量笔画库**：后端融合开源 MakeMeAHanzi（9,574 常用简繁汉字官方笔顺中轴线）与内置拉丁字母/数字/标点单线字形，启动即常驻内存，查询延迟 `< 2ms`。
2. **四维自然手写扰动**：基于 `${op.text}|${op.x}|${op.y}` 的 FNV-1a + Mulberry32 确定性随机流，叠加行基线微倾、单字微旋（`±0.03 rad`）、微缩放（`±4%`）、字距微抖及笔画双频手抖，再以 Catmull-Rom 曲线平滑输出。
3. **按墨水量分配时间**：按笔画长度加权映射 `[0, 1]` 到各笔画 `[from, to]`，驱动 `<motion.path style={{ pathLength, opacity }} />`；生僻字或符号自动降级为手写体 `<motion.text>` 渐显。

### 4.4 时间轴排程与锁相环同步 (`scheduler.ts` / `speech.ts` / `usePlayback.ts`)

1. **子句分组与弹性缩放**：根据每条 `op.say` 切分子句段，对比语音真实时长将绘图速度弹性缩放到 `[0.3, 2.2]` 倍，保证“说到哪、画到哪”。
2. **多子句合并预取**：同一步骤内 ≤ 280 字的子句合并为整句合成 TTS，避免断句腔调生硬，再按词级时间戳精确切回子句片段，并预加载后续 3 步音频。
3. **锁相环（PLL）同步**：`requestAnimationFrame` 每帧推进主时钟 `clock`，实时比对 `audio.currentTime` 与预期进度；偏差 `> 350ms` 立即拉齐，`<= 350ms` 以 `0.06` 增益柔和收敛。
4. **词级高亮字幕**：实时定位当前已读词索引并动态平滑平移字幕轨道，始终保持当前读词在视野内。

---

## 5. 容错与兜底机制

1. **浏览器自动播放限制**：捕获 `NotAllowedError` 自动显示声音解锁胶囊按钮，并在用户首次点击/按键后自动恢复播放。
2. **TTS 缺失时间戳或超时**：语音预加载内置超时保护，缺失 `words` 时自动按中英文字符权重比例切分，确保板书动画永不阻塞。
3. **流式中断安全**：后端监听 `reply.raw.on('close')`，前端主动打断提问或切换课堂时立即 `abort()` 上游 LLM 请求释放资源。
4. **坐标校验与避碰**：所有 LLM 输出均经 Zod 边界裁剪与 `layoutSolver` 自动避碰求解后再下发，保障画面整洁可读。
