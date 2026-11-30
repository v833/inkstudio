# 墨板 InkStudio 进阶能力与交互体验设计

本文档记录 InkStudio 在 **排版可靠性、可探索交互、主动输出验收、创作者微课生产与情绪正反馈体验** 五个方向的核心能力实现。

---

## 1. 2D 几何自动避碰排版引擎 (`layoutSolver.ts`)

- **目标**：消除大模型生成白板坐标时偶发的文字压字、公式互相遮挡问题，保障每帧板书稳定清爽。
- **实现机制**：
  - 在 `packages/shared/src/layoutSolver.ts` 中维护画布当前存活元素的包围盒集合。
  - 智能区分“有意放置在 `rect` / `ellipse` 内部的容器标题”与“意外重叠的外部文字/公式”。
  - 对产生碰撞的新 `text` / `math` 元素，在 `1600×900` 安全区内按螺旋步进搜索最近无碰撞空位并平滑微调坐标。
  - 接入 `apps/server/src/services/tutorAgent.ts`，每步 `board_step` 在通过 SSE 下发前自动完成避碰修正。

---

## 2. 可拖拽交互微件原语 (`PlotOp`)

- **目标**：从“静态手绘动画”升级为 **Explorable Explanations（可探索式教学）**，让学生动手调参直观感受数理规律。
- **实现机制**：
  - 在 `packages/shared/src/protocol.ts` 与 `validation.ts` 中定义 `PlotOp` 原语，内置 5 种高频数理函数预设：
    - `wave`（正弦波频率/振幅）
    - `parabola`（二次函数开口系数）
    - `compound`（复利指数增长曲线）
    - `line`（一次函数斜率变化）
    - `gaussian`（正态分布标准差展宽）
  - `apps/web/src/components/BoardItem.tsx` 在 SVG 内手绘坐标系与平滑曲线，底部嵌入参数滑块与实时读数，拖拽滑块即刻驱动曲线动态形变。

---

## 3. 费曼反转课堂 (`FeynmanStage.tsx`)

- **目标**：打通学习金字塔顶端的“以教促学”闭环，并与 OKF 黄金掌握认证联动。
- **实现机制**：
  - 顶栏提供独立 **「费曼验收」** 入口，内置 5 色手绘草图板、橡皮擦、撤销/清屏与语音实时转写讲稿能力。
  - 学生输入主题，边在白板上画图边口述讲解，点击「提交给 AI 学生验收」后将板书截图与讲稿发送至 `POST /api/whiteboard/feynman-eval`。
  - AI 扮演好奇且较真的学生进行多模态审阅，返回结构化 `{ score, passed, praise, challengeQuestion, missingPoints }`，支持针对追问多轮补充答辩。
  - 得分 `≥ 80` 时自动在 OKF 中将该概念升级为 `mastered`（`mastery_score = 0.98`）并触发朱砂掌握印章与彩屑动效。

---

## 4. 音画 + 字幕合流微课录制与步骤微调台

- **音画字幕合流录制 (`speech.ts` + `recordLesson.ts`)**：
  - 通过共享 `AudioContext` 与 `MediaStreamAudioDestinationNode` 捕获 TTS 实时音轨，同时将 SVG 白板帧与底部当前字幕渲染到离屏 Canvas，合成带配音与字幕的高清 `.webm` 教学短视频。
- **创作者步骤微调台 (`LiveTutorStage.tsx`)**：
  - 右侧「脉络」面板每一步支持行内编辑**步骤标题**与**配音台词 (`say`)**，保存后自动同步 SQLite 数据库并按新台词即时重新配音播放与录制。

---

## 5. 新手引导与正反馈交互动效系统

- **交互式聚光灯引导 (`OnboardingTour.tsx`)**：
  - 首次进入工作台自动启动 5 步聚光灯引导（提问区、教学风格、磁吸画笔与圈选追问、OKF 知识画像、费曼反转课堂），支持键盘左右切换、`ESC` 退出与随时从顶栏「？」按钮重温。
- **画布提示气泡与首屏推荐**：
  - 首次切换画笔时弹出非侵入式提示气泡，引导体验「圈住任意内容直接追问」；空画布提供多学科灵感卡片与微动效反馈。
- **矿物质墨点粒子特效与温润音效 (`CelebrationLayer.tsx` + `feedbackFx.ts`)**：
  - 使用原生 Canvas 粒子与 Web Audio 合成极轻柔五声音阶/铃音，在随堂小测答对、类比「秒懂」、费曼高分验收与整课学完等高光时刻触发矿物质彩屑、朱砂掌握印章与课程完成操作栏（导出讲义 / 发起费曼验收 / 分享课堂）。
