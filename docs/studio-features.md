# 墨板 InkStudio 互动课堂与工作室能力

在核心白板手写与音画同步引擎之上，InkStudio 围绕 **交互深度、多模态输入、教学法适配、复习导出与分享协作** 构建了完整的工作室能力体系。

---

## 能力总览

| 维度 | 核心功能 | 主要实现模块 |
| --- | --- | --- |
| **精准追问** | 红笔圈选白板任意区域追问 | `geometry.ts`、`Whiteboard.tsx`、`tutorAgent.ts` |
| **自然打断** | 语音实时打断提问与自动续讲 | `useVoiceInput.ts`、`LiveTutorStage.tsx` |
| **空间导航** | 多页板书自动分页 + 滚轮缩放平移 + 容器语义缩放下钻与面包屑 | `scheduler.ts`、`Whiteboard.tsx` |
| **代码活体解剖** | 隔离 Web Worker 执行 JS 算法代码并编译为确定性手绘板书 | `codeTrace/`、`codeTraceWorker.ts`、`CodeTraceModal.tsx` |
| **即时检验** | 动态随堂小测与错题定向反例重画 | `protocol.ts`、`LiveTutorStage.tsx`、`tutorAgent.ts` |
| **多模态输入** | 粘贴/拖拽截图看图解题、PDF / 代码 / Markdown 解析 | `fileExtractor.ts`、`tutorAgent.ts` |
| **教学风格** | 费曼通俗 / 推导提分 / 架构工程 / 双师辩论 4 套教学法切换 | `tutorAgent.ts`、`PenAndEraser.tsx`、`speech.ts` |
| **多音色配音** | 4 款中英文自然语音音色切换 | `ttsService.ts`、`LiveTutorStage.tsx` |
| **多格式导出** | 高清 PNG/SVG、Markdown 图文讲义、可打印 PDF、微课视频 | `exportBoard.ts`、`exportNotes.ts`、`recordLesson.ts` |
| **持久化与分享** | SQLite 本地课堂库、历史回放与 `?share=<id>` 只读分享 | `sessionStore.ts`、`App.tsx` |

---

## 核心功能说明

### 1. 红笔圈选追问（Circle-to-Ask）
- 用户在底部悬浮磁吸笔槽切换任意画笔，在白板上直接圈出不理解的公式、图形或文字。
- `geometry.ts` 实时计算手绘涂鸦包围盒并与当前 `onBoardOps` 做相交检测，命中的板书元素立即呈现脉冲高亮并显示已圈选数量。
- 发送追问时，系统将命中的元素 ID、内容与包围盒坐标作为 `CircleSelection` 注入 Prompt，AI 在原位置附近精准补充标注或局部擦改。

### 2. 语音实时打断提问
- `useVoiceInput.ts` 封装浏览器 Web Speech API，支持中文连续语音识别。
- 点击麦克风按钮即自动暂停当前讲解音频并中止未完成的流式生成，识别结束后一键带着当前板书状态发起追问。

### 3. 多页白板、画布缩放平移与容器语义下钻
- 当 AI 发出清屏指令（`erase all`）时，`splitStepsIntoPages` 自动切分出新的板书页面，支持通过底部页签自由回看前面任一页的完整板书与讲稿。
- 画布支持 `100% ~ 220%` 滚轮/按钮缩放与手掌工具拖拽平移，查看密集公式细节时互不干扰手绘批注。
- **语义缩放下钻（Semantic Zoom）**：当 `rect` / `ellipse` 容器绑定 `portalTargetPage` 与 `portalLabel` 时，画布右上角自动呈现松石青下钻角标；双击容器、点击角标或在放大超过阈值后继续滚轮缩放可平滑拉近聚焦并切入细节页（过渡期自动禁用手绘防误触），左上角面包屑支持一键回退全局视图。

### 3.5 代码执行态活体解剖（Live Runtime Ink）
- 顶栏提供 **「代码步进」** 入口（`CodeTraceModal.tsx`），内置双指针反转数组、二分查找、递归调用栈 3 个算法样本并支持自由编辑纯 JS 代码。
- `codeTrace/` 流水线（`instrumenter` → `sandbox` → `boardCompiler`，由 `runner` 调度到 `codeTraceWorker.ts`）在隔离 Web Worker 中遮蔽 DOM/网络全局对象并注入循环步数守卫（默认 `maxSteps = 200`、主线程硬超时 `1500ms` 强杀死循环），采集真实变量、数组、指针下标与调用栈帧，确定性编译为「第 1 页可下钻全景总览 + 第 2 页起逐帧差分手绘板书」，完整复用进度条回放、倍速、圈选追问与多格式讲义导出。

### 4. 动态随堂小测（Live Quiz）
- AI 可在关键知识点收尾步骤附带结构化 `quiz`（题干、选项、正确答案与解析）。
- 学生作答正确触发正向反馈动效并提升 OKF 掌握度；答错时自动记录易错点，并支持一键触发「画反例重讲」，由 AI 针对薄弱点重新推演。

### 5. 多模态看图解题与文档解析
- 支持直接 `Ctrl+V` 粘贴截图或拖拽上传图片、PDF、Markdown 及源代码文件。
- 后端 `fileExtractor.ts` 提取文档文本并保留 `[P.x]` 页码标注，AI 在白板上引用原文结论时可自动附带页码角标；图片附件同时兼容 OpenAI Responses API 与 Chat Completions 多模态视觉输入。

### 6. 四套教学风格、双师辩论剧场与空间声场
- **教学风格**：
  - `feynman`（费曼通俗）：生活化类比、少术语、直觉优先；
  - `exam`（推导提分）：定义定理严密、推导步骤完整、标注易错坑；
  - `engineer`（架构工程）：模块框图、数据流向、边界条件与权衡对比；
  - `debate`（双师辩论）：多角色双笔同台交替板书互怼，未发言角色的细尖笔停靠画布侧边待命，字幕条与笔尖实时显示角色名牌与声道标识。
- **辩论角色与跨模型接力约定**（`SPEAKER_PROFILES` + `llmClient.ts`）：
  - `feynman`（直觉派 · 松绿笔）：由主讲端点 `LLM_*`（`LLM_MODEL` / `LLM_BASE_URL` / `LLM_API_MODE`）驱动，主攻左侧直觉建图与最终共识收官，默认使用 `zh-CN-XiaoxiaoNeural`，声道偏移 `pan = -0.58`（左声道 `L`）；
  - `critic`（严谨派 · 群青笔）：配置独立评审端点 `DEBATE_CRITIC_*`（`DEBATE_CRITIC_MODEL` / `DEBATE_CRITIC_BASE_URL` / `DEBATE_CRITIC_API_KEY` / `DEBATE_CRITIC_API_MODE`）时由独立模型实时接力上台，读取主讲刚画完的白板状态并从右侧拉引线挑刺与补全反例；未配置或上游异常时自动降级由主讲模型补完并在步骤与字幕标注 `degraded`（降级），默认使用 `zh-CN-YunxiNeural`，声道偏移 `pan = +0.58`（右声道 `R`）；
  - `buddy`（好奇同桌 · 赭橙笔，可选）：抛出学习者常见直觉误区，默认使用 `zh-CN-XiaoyiNeural`，居中声道 `C`。
- **单师配音音色**：单师模式下支持晓晓（温润女声）、云希（沉稳男声）、晓伊（轻快女声）及 Aria（英语女声），切换后自动走对应缓存键合成；空间声场通过 `SpeechPool` 共享 `AudioContext` 与 `StereoPannerNode` 同时支持扬声器播放与 WebM 视频合流录制。

### 7. 图文讲义导出与 SQLite 分享回放
- **Markdown / PDF 讲义**：`exportNotes.ts` 离屏逐页渲染 SVG 板书截图，与对应讲稿、公式汇总排版生成可下载的 `.md` 文件或一键打印友好的 PDF 讲义。
- **持久化与分享**：后端使用 Node 22 原生 `node:sqlite` 将课堂元数据、完整 `steps`、讲稿与字形缓存持久化在 `apps/server/data/inkstudio.db`；通过 `?share=<sessionId>` 可直接打开只读回放页，访客也可一键复制到自己的工作台继续追问。
