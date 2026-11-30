<p align="center">
  <img src="./assets/banner.svg" alt="墨板 InkStudio — AI Interactive Handwriting Whiteboard" width="100%" />
</p>

<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-1f5e5b?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Node.js-22+_SQLite-34774a?style=flat-square&logo=node.js&logoColor=white" alt="Node 22" />
  <img src="https://img.shields.io/badge/Fastify-5-2a2724?style=flat-square&logo=fastify&logoColor=white" alt="Fastify 5" />
  <img src="https://img.shields.io/badge/License-MIT-bf4436?style=flat-square" alt="MIT License" />
</p>

> **Draw as you teach, interrupt anytime, and learn through what you already know.**
>
> **InkStudio (墨板)** is a full-stack AI interactive handwriting whiteboard workspace. Unlike chat-only tutors, InkStudio streams declarative `1600×900` SVG whiteboard instructions in real time — writing Chinese & Latin text stroke-by-stroke, sketching geometry and LaTeX formulas, synchronizing voice with millisecond word-level precision, and grounding analogies in your personal **Open Knowledge Format (OKF)** Markdown knowledge graph.

---

## Highlights

| Highlight | What Makes It Stand Out |
| --- | --- |
| **Stroke-by-Stroke Handwriting Engine** | Built-in **9,660 single-line vector glyphs** (MakeMeAHanzi Chinese strokes + Latin/digit centerlines) rendered with deterministic 4D natural hand jitter, Catmull-Rom Bézier smoothing, and a spring-tracked Architect Stylus & Walnut Eraser. |
| **PLL Word-Synced Voice & Captions** | Multi-clause merged Edge-TTS synthesis with millisecond word boundaries, disk caching, a `requestAnimationFrame` Phase-Locked Loop (PLL) audio-visual clock, and smoothly scrolling word-highlighted captions. |
| **2D Auto-Layout Collision Solver** | Server-side spatial solver (`layoutSolver.ts`) prevents overlapping LLM-generated text and formulas while preserving intentional labels inside containers. |
| **Explorable Interactive `plot` Widgets** | Beyond static animations — the AI can embed live draggable math/physics plots (`wave`, `parabola`, `compound`, `line`, `gaussian`) so learners manipulate parameters directly on the canvas. |
| **Circle-to-Ask & Voice Interrupt** | Pick up a marker from the magnetic ink dock, circle any formula or diagram on the board to highlight intersected elements, and interrupt via voice or text to ask targeted follow-ups right in place. |
| **OKF Personal Knowledge Graph + Obsidian Sync** | Transparent, editable Markdown + YAML Frontmatter knowledge graph (`index.md`, `profile.md`, `concepts/*.md`). Zero-extra-LLM-call 1-hop graph retrieval injects your mastered concepts for tailored side-by-side analogies, plus a **3-Minute Daily Micro-Review** and bidirectional local Obsidian folder sync. |
| **Feynman Reversal Classroom** | Flip the roles: draw on the whiteboard and explain a topic aloud while the AI acts as a curious student who inspects your sketch + transcript, challenges blind spots, and awards Mastery Certification (`≥ 80`). |
| **Creator Studio & One-Click Export** | Edit step titles & voice scripts inline, export high-res PNG/SVG, illustrated Markdown & printable PDF handouts, or record **audio + burned-in subtitle WebM** micro-lesson videos. Share any lesson via `?share=<id>`. |

---

## Three Learning Modes

1. **Live AI Whiteboard Tutor (`AI 课堂`)** — Streams SSE `board_step` instructions with 3 selectable teaching styles (**Feynman Intuitive / Rigorous Exam / System Architect**), 4 natural voices, multimodal screenshot & PDF/code uploads, multi-page pagination, zoom/pan (`100%–220%`), and dynamic in-lesson quizzes with targeted counter-example redraws.
2. **Feynman Reversal Classroom (`费曼验收`)** — Draw freely with a 5-ink studio sketchpad and narrate via microphone; the AI evaluates your multimodal explanation, asks incisive follow-up questions, and writes mastery badges back to your OKF graph.
3. **Interactive Demo Lesson (`互动示范课`)** — Built-in *"Why Does an Ambulance Siren Drop in Pitch?"* (Doppler Effect) 7-step interactive lesson with an A/B quiz branch and cosmic redshift finale — works immediately with zero API key.

---

## Architecture Overview

```text
inkstudio/
├── assets/                     # Brand Logo (logo.svg) & Hero Banner (banner.svg)
├── docs/                       # Detailed architecture & feature design docs
├── packages/shared/            # Shared TypeScript protocol, Zod validation & 2D collision solver
└── apps/
    ├── web/                    # React 19 + Vite + Framer Motion + Rough.js + KaTeX workspace
    └── server/                 # Node 22 (node:sqlite) + Fastify + Edge-TTS + OKF Graph + LLM Tutor
```

---

## Quick Start

### Prerequisites

- **Node.js `>= 22.0.0`** (uses built-in `node:sqlite`)
- **Yarn**

### Install & Run

```bash
# 1. Install dependencies (skip unnecessary third-party lifecycle hooks)
yarn install --ignore-scripts

# 2. (Optional) Rebuild the 9,500+ Hanzi stroke database
#    Note: apps/server/data/glyphs/hanzi.json is pre-bundled in this repository
yarn build:glyphs

# 3. Start both frontend & backend dev servers
yarn dev
```

Open in your browser:

- **Frontend Studio**: `http://localhost:5173`
- **Backend API**: `http://localhost:3001`

### Production Build

```bash
yarn build
```

---

## LLM Configuration (Optional)

Out of the box (without an API key), InkStudio ships with a **built-in streaming demo tutor** so you can immediately try the Doppler Effect interactive lesson, Pythagorean Theorem, TCP 3-Way Handshake, Circle-to-Ask, and OKF features.

To connect any OpenAI-compatible LLM, copy `apps/server/.env.example` to `apps/server/.env`:

```env
PORT=3001

# API mode: "chat" (/v1/chat/completions) or "responses" (/v1/responses)
LLM_API_MODE=chat
LLM_API_KEY=your_api_key_here
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=your_model_name

# Optional default Edge-TTS voices
TTS_DEFAULT_VOICE_ZH=zh-CN-XiaoxiaoNeural
TTS_DEFAULT_VOICE_EN=en-US-AriaNeural
```

---

## Documentation

All technical design documents live in [`docs/`](./docs/):

- [Core Engine & Protocol Architecture](./docs/architecture.md) — Monorepo layout, SVG `1600×900` protocol, stroke glyph engine, PLL audio sync & API spec
- [Interactive Studio Features](./docs/studio-features.md) — Circle-to-Ask, voice interrupt, multi-page & zoom, live quiz, multimodal PDF/image & sharing
- [OKF Personal Knowledge Graph](./docs/okf-knowledge-graph.md) — Markdown/YAML spec, zero-latency 1-hop retrieval, analogy feedback loop, micro-review & Obsidian sync
- [Advanced Capabilities & UX](./docs/advanced-capabilities.md) — 2D collision solver, interactive `plot` widgets, Feynman classroom, WebM recording & positive feedback FX

---

## License

Released under the [MIT License](./LICENSE).
