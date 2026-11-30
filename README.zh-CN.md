<p align="center">
  <img src="./assets/banner.svg" alt="墨板 InkStudio — AI 互动手写白板教学工作台" width="100%" />
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-1f5e5b?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Node.js-22+_SQLite-34774a?style=flat-square&logo=node.js&logoColor=white" alt="Node 22" />
  <img src="https://img.shields.io/badge/Fastify-5-2a2724?style=flat-square&logo=fastify&logoColor=white" alt="Fastify 5" />
  <img src="https://img.shields.io/badge/License-MIT-bf4436?style=flat-square" alt="MIT License" />
</p>

> **边画边讲、随时打断，用你已经掌握的知识画懂新概念。**
>
> **墨板 InkStudio** 是一款全栈 AI 互动手写白板教学工作台。不同于传统纯文字问答，InkStudio 通过流式声明式 `1600×900` SVG 指令，在暖宣纸白板上逐笔手写中英文板书、手绘几何与 KaTeX 公式、配合毫秒级词时间戳实现严丝合缝的音画同步，并结合基于 **Open Knowledge Format (OKF)** 的个人知识图谱，实现真正个性化、可交互、可沉淀的深度学习体验。

---

## 项目亮点

| 核心亮点 | 技术与体验特色 |
| --- | --- |
| **9,660 矢量笔画逐笔手写引擎** | 内置 MakeMeAHanzi 常用简繁汉字笔顺中轴线与拉丁单线字形库，结合确定性四维自然手写抖动、Catmull-Rom 贝塞尔曲线平滑，实时驱动建筑细尖笔、胡桃木板擦与悬浮磁吸笔槽联动。 |
| **锁相环（PLL）词级音画同步** | 后端多子句合并 Edge-TTS 合成与磁盘缓存，输出毫秒级词时间戳；前端以 `requestAnimationFrame` 锁相环动态收敛音画偏移，配合逐字高亮自动滚屏字幕。 |
| **2D 几何自动避碰排版求解器** | 服务端 `layoutSolver.ts` 实时维护画布包围盒，自动识别容器内标题并螺旋搜索最近无碰撞空位，彻底消除大模型板书压字与公式遮挡。 |
| **可拖拽探索式 `plot` 交互微件** | 从“静态动画”升级为 **Explorable Explanations**，支持正弦波、抛物线、复利曲线、线性斜率与正态分布等实时参数滑块，让学生亲手调参感受数理规律。 |
| **红笔圈选追问 + 语音随时打断** | 从悬浮笔槽拾取画笔，直接圈住白板上看不懂的公式或图形即可高亮相交元素，配合语音或文字随时打断，AI 在原位置附近精准补注或局部擦改。 |
| **OKF 个人知识图谱 & Obsidian 双向同步** | 纯文本 Markdown + YAML Frontmatter 开放规范（`index.md`、`profile.md`、`concepts/*.md`）；零额外 LLM 调用的 1-hop 内存检索自动注入已知锚点做左右对比类比教学，支持 **每日 3 分钟遗忘曲线微复习** 与本地 Obsidian 目录双向同步。 |
| **费曼反转课堂（以教促学验收）** | 角色反转：学生亲手在白板画图并口述讲解，AI 扮演好奇且较真的学生进行多模态点评、挑刺追问并打分，得分 `≥ 80` 自动授予 OKF 黄金掌握认证与朱砂印章。 |
| **创作者微调台 & 一键多格式导出** | 支持行内微调每步标题与配音台词，一键导出高清 PNG/SVG、图文并茂的 Markdown / 可打印 PDF 讲义，以及 **带配音与烧录字幕的 WebM 微课视频**；基于 Node 22 原生 SQLite 支持 `?share=<id>` 只读分享。 |

---

## 三大核心模式

1. **AI 实时白板私教（`AI 课堂`）**：SSE 流式边画边讲，支持 **费曼通俗 / 考研严谨 / 系统架构** 三套教学风格与 4 款自然语音音色、截图与 PDF/代码多模态解题、多页自动分页与 `100%~220%` 缩放平移、动态随堂小测及错题反例重画。
2. **费曼反转课堂（`费曼验收`）**：内置 5 色手绘草图板与麦克风实时转写，提交板书截图与口述讲稿即可获得多轮 AI 学生追问验收。
3. **内置互动示范课（`互动示范课`）**：无需配置 API Key 即可体验「为什么救护车开过时声音会变低？」多普勒效应 7 步互动示范课（含二选一测验分支与宇宙红移收尾总结）。

---

## 项目结构

```text
inkstudio/
├── assets/                     # 品牌 Logo (logo.svg) 与仓库横幅 (banner.svg)
├── docs/                       # 完整架构与功能设计文档
├── packages/shared/            # 前后端共享协议、Zod 校验与 2D 自动避碰求解器
└── apps/
    ├── web/                    # React 19 + Vite + Framer Motion + Rough.js + KaTeX 工作台
    └── server/                 # Node 22 (node:sqlite) + Fastify + Edge-TTS + OKF 图谱 + AI 私教
```

---

## 快速开始

### 环境要求

- **Node.js `>= 22.0.0`**（使用内置 `node:sqlite`）
- **Yarn**

### 安装与运行

```bash
# 1. 安装依赖（跳过第三方包多余生命周期钩子）
yarn install --ignore-scripts

# 2. （可选）重新构建 9,500+ 汉字单线笔画库（仓库已预置 apps/server/data/glyphs/hanzi.json）
yarn build:glyphs

# 3. 同时启动前后端开发服务
yarn dev
```

启动后在浏览器访问：

- **前端工作台**：`http://localhost:5173`
- **后端 API 服务**：`http://localhost:3001`

### 生产构建

```bash
yarn build
```

---

## 配置大模型（可选）

未配置 API Key 时，后端内置**流式本地演示私教**，可直接体验多普勒效应互动课、勾股定理、TCP 三次握手、圈选追问与 OKF 知识图谱等完整流程。

如需接入任意 OpenAI 兼容大模型，复制 `apps/server/.env.example` 为 `apps/server/.env` 并填写：

```env
PORT=3001

# 接口模式："chat" (/v1/chat/completions) 或 "responses" (/v1/responses)
LLM_API_MODE=chat
LLM_API_KEY=你的APIKey
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=你的模型名称

# 默认语音音色（可选）
TTS_DEFAULT_VOICE_ZH=zh-CN-XiaoxiaoNeural
TTS_DEFAULT_VOICE_EN=en-US-AriaNeural
```

---

## 文档导航

所有架构与功能设计文档统一归档在 [`docs/`](./docs/) 目录下：

- [核心引擎与数据协议架构](./docs/architecture.md) — Monorepo 结构、SVG `1600×900` 指令协议、逐笔字形引擎、PLL 音画同步与 API 清单
- [互动课堂与工作室能力](./docs/studio-features.md) — 圈选追问、语音打断、多页缩放、随堂小测、多模态文档解析与导出分享
- [OKF 个人知识图谱与类比教学](./docs/okf-knowledge-graph.md) — Markdown/YAML 协议、零延迟 1-hop 检索、类比反馈闭环、微复习与 Obsidian 同步
- [进阶能力与交互体验设计](./docs/advanced-capabilities.md) — 2D 自动避碰排版、交互 `plot` 微件、费曼反转课堂、微课录制与正反馈动效

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
