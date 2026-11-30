# 墨板 InkStudio 互动课堂与工作室能力

在核心白板手写与音画同步引擎之上，InkStudio 围绕 **交互深度、多模态输入、教学法适配、复习导出与分享协作** 构建了完整的工作室能力体系。

---

## 能力总览

| 维度 | 核心功能 | 主要实现模块 |
| --- | --- | --- |
| **精准追问** | 红笔圈选白板任意区域追问 | `geometry.ts`、`Whiteboard.tsx`、`tutorAgent.ts` |
| **自然打断** | 语音实时打断提问与自动续讲 | `useVoiceInput.ts`、`LiveTutorStage.tsx` |
| **空间导航** | 多页板书自动分页 + 滚轮缩放与拖拽平移 | `scheduler.ts`、`Whiteboard.tsx` |
| **即时检验** | 动态随堂小测与错题定向反例重画 | `protocol.ts`、`LiveTutorStage.tsx`、`tutorAgent.ts` |
| **多模态输入** | 粘贴/拖拽截图看图解题、PDF / 代码 / Markdown 解析 | `fileExtractor.ts`、`tutorAgent.ts` |
| **教学风格** | 费曼通俗 / 考研严谨 / 系统架构 3 套教学法切换 | `tutorAgent.ts`、`LiveTutorStage.tsx` |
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

### 3. 多页白板与画布缩放平移
- 当 AI 发出清屏指令（`erase all`）时，`splitStepsIntoPages` 自动切分出新的板书页面，支持通过底部页签自由回看前面任一页的完整板书与讲稿。
- 画布支持 `100% ~ 220%` 滚轮/按钮缩放与手掌工具拖拽平移，查看密集公式细节时互不干扰手绘批注。

### 4. 动态随堂小测（Live Quiz）
- AI 可在关键知识点收尾步骤附带结构化 `quiz`（题干、选项、正确答案与解析）。
- 学生作答正确触发正向反馈动效并提升 OKF 掌握度；答错时自动记录易错点，并支持一键触发「画反例重讲」，由 AI 针对薄弱点重新推演。

### 5. 多模态看图解题与文档解析
- 支持直接 `Ctrl+V` 粘贴截图或拖拽上传图片、PDF、Markdown 及源代码文件。
- 后端 `fileExtractor.ts` 提取文档文本并保留 `[P.x]` 页码标注，AI 在白板上引用原文结论时可自动附带页码角标；图片附件同时兼容 OpenAI Responses API 与 Chat Completions 多模态视觉输入。

### 6. 三套教学风格与 4 款音色
- **教学风格**：
  - `feynman`（费曼通俗）：生活化类比、少术语、直觉优先；
  - `exam`（考研/竞赛严谨）：定义定理严密、推导步骤完整、标注易错坑；
  - `architect`（工程师/架构视角）：模块框图、数据流向、边界条件与权衡对比。
- **配音音色**：支持晓晓（知性女声）、云希（沉稳男声）、晓伊（活泼女声）及 Aria（英语女声），切换后自动走对应缓存键合成。

### 7. 图文讲义导出与 SQLite 分享回放
- **Markdown / PDF 讲义**：`exportNotes.ts` 离屏逐页渲染 SVG 板书截图，与对应讲稿、公式汇总排版生成可下载的 `.md` 文件或一键打印友好的 PDF 讲义。
- **持久化与分享**：后端使用 Node 22 原生 `node:sqlite` 将课堂元数据、完整 `steps`、讲稿与字形缓存持久化在 `apps/server/data/inkstudio.db`；通过 `?share=<sessionId>` 可直接打开只读回放页，访客也可一键复制到自己的工作台继续追问。
