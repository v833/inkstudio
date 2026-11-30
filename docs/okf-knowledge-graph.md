# 墨板 InkStudio · OKF 个人知识图谱与类比教学引擎

## 1. 设计目标

基于 **Open Knowledge Format (OKF)** 规范（纯文本 Markdown + YAML Frontmatter + 显式相对路径图谱链接 + `index.md` 导航索引），为「墨板 InkStudio」构建**透明、可编辑、零黑盒、兼容 Obsidian** 的学习者知识画像系统，实现**「用你已经掌握的知识，类比画懂新知识」**的个性化 AI 教学闭环。

---

## 2. OKF 文件目录规范 (`apps/server/data/okf/`)

```text
apps/server/data/okf/
├── index.md              # 自动生成的 OKF 导航索引（相对链接 + 掌握度 + 领域 + 易错摘要）
├── profile.md            # 学习者背景画像（专业背景、生活兴趣类比池、偏好与避雷风格）
├── sync.json             # 本地 Obsidian 目录双向同步配置（可选）
└── concepts/
    └── <concept-id>.md   # 单知识点卡片（YAML Frontmatter + 学习现状与笔记正文）
```

### 概念卡片 Frontmatter 协议

```yaml
---
type: concept
id: hash-table
title: 哈希表
domain: [计算机, 数据结构]
mastery: mastered            # unknown | learning | familiar | mastered
mastery_score: 0.92          # 0.0 ~ 1.0，结合时间做轻量记忆衰减
last_reviewed: 2026-11-30
analogies_that_worked:
  - 带编号的储物柜
avoid_analogies: []
misconceptions: []
related:
  - ./cache-penetration.md
source_sessions:
  - sess_xxx
---
```

---

## 3. 核心数据闭环

1. **冷启动破冰**：侧栏「知识画像」提供 30 秒勾选专业背景与生活兴趣（直接写入 `profile.md`），并支持批量拖入/选择本地 `.md` / Obsidian 笔记自动生成初始 `concepts/*.md`。
2. **零延迟内存图谱检索（0 额外 LLM 调用）**：后端启动时将全部 OKF Frontmatter 加载到内存（查询 `< 1ms`）；提问时本地完成关键词/领域匹配 + 沿 `related` 做 1-hop 邻接扩展，结合时间衰减筛选 Top 3 `mastered / familiar` 知识锚点与相关 `misconceptions`（控制在 ~400 Token 内）直接注入白板 Prompt。
3. **防强行类比 & 左右对比板书**：System Prompt 明确约束仅在存在真实结构同构时类比旧知识，在白板左侧简画旧概念、右侧拉箭头对比新概念；对较久未复习的概念先做 1 句话快速唤醒。
4. **显式可视化 + 正负反馈闭环**：SSE 流开始即推送 `event: okf_context`，白板上方展示「已结合你的已知知识：XXX」，提供「秒懂 / 换个比喻」一键反馈，自动沉淀至 `analogies_that_worked` / `avoid_analogies`；随堂小测答对提升掌握度、答错自动记录 `misconceptions`；费曼反转课堂高分验收自动授予黄金掌握认证（`mastery_score = 0.98`）。
5. **遗忘曲线微复习 & Obsidian 本地双向同步**：
   - 综合距上次复习天数、掌握度分值与未攻克易错点计算紧迫度，在面板顶部提供「今日 3 分钟微复习」一键开课入口；
   - 支持配置本地 Obsidian Vault 子目录路径，一键将 `index.md`、`profile.md`、`concepts/*.md` 与本地目录双向增量同步。

---

## 4. 接口契约

| 接口 | 方法 | 作用 |
| --- | --- | --- |
| `/api/okf` | `GET` | 获取 `profile`、`concepts` 列表与 `index.md` 全文 |
| `/api/okf/profile` | `PUT` | 更新学习者背景、兴趣类比池与学习偏好 |
| `/api/okf/concepts/:id` | `PUT` / `DELETE` | 手动修改概念掌握度/正文/原始 Markdown 或删除节点 |
| `/api/okf/quiz-feedback` | `POST` | 随堂小测作答结果自动更新掌握度与易错点 |
| `/api/okf/analogy-feedback` | `POST` | 「秒懂 / 换个比喻」反馈回写有效/避雷类比 |
| `/api/okf/import` | `POST` | 批量导入 `.md` / Obsidian 笔记为初始 OKF 节点 |
| `/api/okf/export` | `GET` | 导出完整 OKF 目录文件包（`index.md` + `profile.md` + `concepts/*.md`） |
| `/api/okf/review-due` | `GET` | 基于遗忘曲线返回今日最需复习的知识点队列 |
| `/api/okf/sync-config` | `GET` / `PUT` | 读取或配置本地 Obsidian 双向同步目录 |
| `/api/okf/sync-now` | `POST` | 立即执行本地目录双向同步并刷新内存图谱 |
| `/api/whiteboard/stream` | `POST` (SSE) | 首帧推送 `event: okf_context` 命中锚点；流结束后自动沉淀概念卡 |
