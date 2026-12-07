import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BoardStep,
  MasteryLevel,
  OkfAnchorRef,
  OkfConcept,
  OkfProfile,
  OkfReviewItem,
} from '@whiteboard/shared';
import { getLlmApiMode, getLlmClient, getLlmModel } from './llmClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const OKF_DIR = path.resolve(__dirname, '../../data/okf');
const CONCEPTS_DIR = path.join(OKF_DIR, 'concepts');
const PROFILE_PATH = path.join(OKF_DIR, 'profile.md');
const INDEX_PATH = path.join(OKF_DIR, 'index.md');
const SYNC_CONFIG_PATH = path.join(OKF_DIR, 'sync.json');

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * Write via a temp file + rename so a crash mid-write can never leave a
 * half-written .md (rename is atomic on the same filesystem).
 */
function writeFileAtomic(filePath: string, content: string): void {
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function toSlug(input: string): string {
  const clean = input
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|()（）\[\]{}，。！？、；：,.!?;:'"`~@#$%^&*+=]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `concept-${Date.now().toString(36)}`;
}

function uniqueStrings(arr: string[]): string[] {
  return [...new Set(arr.map((s) => s.trim()).filter(Boolean))];
}

function scoreToMastery(score: number): MasteryLevel {
  if (score >= 0.8) return 'mastered';
  if (score >= 0.5) return 'familiar';
  if (score > 0.15) return 'learning';
  return 'unknown';
}

function masteryToDefaultScore(m: MasteryLevel): number {
  switch (m) {
    case 'mastered':
      return 0.9;
    case 'familiar':
      return 0.65;
    case 'learning':
      return 0.35;
    default:
      return 0.1;
  }
}

function daysSince(dateStr: string): number {
  const t = Date.parse(dateStr);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, (Date.now() - t) / 86_400_000);
}

/** Lightweight zero-dependency YAML frontmatter parser */
function parseFrontmatter(raw: string): { meta: Record<string, string | string[]>; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized.trim() };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx < 0) {
    return { meta: {}, body: normalized.trim() };
  }
  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).trim();
  const meta: Record<string, string | string[]> = {};

  let currentArrayKey: string | null = null;
  for (const rawLine of yamlBlock.split('\n')) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;

    if (currentArrayKey && /^\s+-\s+/.test(line)) {
      const val = line.replace(/^\s+-\s+/, '').trim().replace(/^["']|["']$/g, '');
      const list = meta[currentArrayKey];
      if (Array.isArray(list)) list.push(val);
      continue;
    }

    currentArrayKey = null;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();

    if (!rest) {
      meta[key] = [];
      currentArrayKey = key;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1).trim();
      meta[key] = inner
        ? inner
            .split(',')
            .map((v) => v.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean)
        : [];
    } else {
      meta[key] = rest.replace(/^["']|["']$/g, '');
    }
  }

  return { meta, body };
}

function asString(v: string | string[] | undefined, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.join(', ');
  return fallback;
}

function asList(v: string | string[] | undefined): string[] {
  if (Array.isArray(v)) return uniqueStrings(v);
  if (typeof v === 'string' && v.trim()) return uniqueStrings(v.split(/[,，]/));
  return [];
}

function yamlStr(val: string): string {
  if (!val) return '""';
  if (/[:#\[\]{}&*!|>'"%@`,]/.test(val) || val.includes('\n')) {
    return JSON.stringify(val);
  }
  return val;
}

function yamlArrayBlock(key: string, items: string[]): string {
  if (!items.length) return `${key}: []`;
  return `${key}:\n${items.map((i) => `  - ${yamlStr(i)}`).join('\n')}`;
}

export function serializeProfileMd(profile: OkfProfile): string {
  return [
    '---',
    'type: learner-profile',
    `updated_at: ${profile.updatedAt || todayStr()}`,
    yamlArrayBlock('background', profile.background),
    yamlArrayBlock('interests', profile.interests),
    yamlArrayBlock('preferred_analogies', profile.preferredAnalogies),
    yamlArrayBlock('avoid_analogies', profile.avoidAnalogies),
    '---',
    '',
    profile.notes?.trim() || '## 学习者画像说明\n记录你的专业背景、熟悉的生活领域与偏好的类比方式，AI 白板私教将据此以旧带新、因材施教。',
    '',
  ].join('\n');
}

export function serializeConceptMd(c: OkfConcept): string {
  const relatedLinks = uniqueStrings(c.related).map((r) => (r.endsWith('.md') ? r : `./${r}.md`));
  return [
    '---',
    'type: concept',
    `id: ${yamlStr(c.id)}`,
    `title: ${yamlStr(c.title)}`,
    yamlArrayBlock('domain', uniqueStrings(c.domain)),
    `mastery: ${c.mastery}`,
    `mastery_score: ${Math.round(c.masteryScore * 100) / 100}`,
    `last_reviewed: ${c.lastReviewed || todayStr()}`,
    yamlArrayBlock('analogies_that_worked', uniqueStrings(c.analogiesWorked)),
    yamlArrayBlock('avoid_analogies', uniqueStrings(c.avoidAnalogies)),
    yamlArrayBlock('misconceptions', uniqueStrings(c.misconceptions)),
    yamlArrayBlock('related', relatedLinks),
    yamlArrayBlock('source_sessions', uniqueStrings(c.sourceSessions)),
    '---',
    '',
    c.body.trim() || `## ${c.title}\n- 已通过白板互动课学习该概念。`,
    '',
  ].join('\n');
}

function tokenizeForMatch(text: string): string[] {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/[a-z0-9_+#-]{2,}/g)) {
    tokens.add(m[0]);
  }
  const cjkRuns = lower.match(/[\u3400-\u9fff]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    tokens.add(run);
    for (let i = 0; i <= run.length - 2; i++) {
      tokens.add(run.slice(i, i + 2));
      if (i <= run.length - 3) tokens.add(run.slice(i, i + 3));
    }
  }
  return [...tokens];
}

export interface OkfRetrievalResult {
  profile: OkfProfile;
  anchors: OkfAnchorRef[];
  misconceptions: Array<{ conceptId: string; title: string; items: string[] }>;
  promptBlock: string;
}

class OkfService {
  private loaded = false;
  private profile: OkfProfile = {
    background: [],
    interests: [],
    preferredAnalogies: [],
    avoidAnalogies: [],
    notes: '',
    updatedAt: todayStr(),
  };
  private concepts = new Map<string, OkfConcept>();

  init(): void {
    if (this.loaded) return;
    this.loaded = true;
    fs.mkdirSync(CONCEPTS_DIR, { recursive: true });

    // Load or initialize profile.md
    if (fs.existsSync(PROFILE_PATH)) {
      const raw = fs.readFileSync(PROFILE_PATH, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      this.profile = {
        background: asList(meta.background),
        interests: asList(meta.interests),
        preferredAnalogies: asList(meta.preferred_analogies),
        avoidAnalogies: asList(meta.avoid_analogies),
        notes: body,
        updatedAt: asString(meta.updated_at, todayStr()),
      };
    } else {
      writeFileAtomic(PROFILE_PATH, serializeProfileMd(this.profile));
    }

    // Load all concepts/*.md into in-memory graph index
    for (const fn of fs.readdirSync(CONCEPTS_DIR)) {
      if (!fn.endsWith('.md')) continue;
      const fp = path.join(CONCEPTS_DIR, fn);
      const raw = fs.readFileSync(fp, 'utf8');
      const concept = this.parseConceptFile(fn.replace(/\.md$/, ''), raw);
      this.concepts.set(concept.id, concept);
    }

    this.rebuildIndex();
    console.log(`[okfService] Loaded OKF graph: ${this.concepts.size} concepts`);
  }

  private parseConceptFile(fallbackId: string, raw: string): OkfConcept {
    const { meta, body } = parseFrontmatter(raw);
    const id = asString(meta.id, fallbackId) || fallbackId;
    const masteryRaw = asString(meta.mastery, 'learning') as MasteryLevel;
    const mastery: MasteryLevel = ['unknown', 'learning', 'familiar', 'mastered'].includes(masteryRaw)
      ? masteryRaw
      : 'learning';
    const parsedScore = Number(asString(meta.mastery_score, ''));
    const masteryScore = Number.isFinite(parsedScore) ? Math.min(1, Math.max(0, parsedScore)) : masteryToDefaultScore(mastery);
    const lastReviewed = asString(meta.last_reviewed, todayStr());
    const related = asList(meta.related).map((r) => r.replace(/^\.\//, '').replace(/\.md$/, ''));

    return {
      id,
      title: asString(meta.title, id),
      domain: asList(meta.domain),
      mastery,
      masteryScore,
      lastReviewed,
      analogiesWorked: asList(meta.analogies_that_worked),
      avoidAnalogies: asList(meta.avoid_analogies),
      misconceptions: asList(meta.misconceptions),
      related,
      sourceSessions: asList(meta.source_sessions),
      body,
      rusty: mastery === 'mastered' && daysSince(lastReviewed) > 14,
    };
  }

  private rebuildIndex(): void {
    const list = this.listConcepts();
    const mastered = list.filter((c) => c.mastery === 'mastered');
    const familiar = list.filter((c) => c.mastery === 'familiar');
    const learning = list.filter((c) => c.mastery === 'learning' || c.mastery === 'unknown');

    const formatRow = (c: OkfConcept) => {
      const dom = c.domain.length ? ` [${c.domain.join(', ')}]` : '';
      const ana = c.analogiesWorked.length ? ` · 奏效类比: ${c.analogiesWorked.slice(0, 2).join(' / ')}` : '';
      const mis = c.misconceptions.length ? ` · 易错: ${c.misconceptions[0]}` : '';
      return `- [${c.title}](./concepts/${c.id}.md)${dom} (掌握度 ${Math.round(c.masteryScore * 100)}%, 最近复习 ${c.lastReviewed})${ana}${mis}`;
    };

    const lines = [
      '---',
      'type: okf-index',
      'spec: open-knowledge-format/1.0',
      `updated_at: ${todayStr()}`,
      `concept_count: ${list.length}`,
      '---',
      '',
      '# 墨板 InkStudio · 个人知识图谱索引 (OKF)',
      '',
      `- 学习者画像：[profile.md](./profile.md)`,
      `- 专业背景：${this.profile.background.join('、') || '暂未设置'}`,
      `- 熟悉兴趣：${this.profile.interests.join('、') || '暂未设置'}`,
      '',
      '## 已熟练掌握（优先用作类比锚点）',
      ...(mastered.length ? mastered.map(formatRow) : ['- 暂无']),
      '',
      '## 较为熟悉（可作为辅助桥梁）',
      ...(familiar.length ? familiar.map(formatRow) : ['- 暂无']),
      '',
      '## 学习中 / 易混淆关注点',
      ...(learning.length ? learning.map(formatRow) : ['- 暂无']),
      '',
    ];

    writeFileAtomic(INDEX_PATH, lines.join('\n'));
  }

  getSnapshot(): { profile: OkfProfile; concepts: OkfConcept[]; indexMarkdown: string } {
    this.init();
    const indexMarkdown = fs.existsSync(INDEX_PATH) ? fs.readFileSync(INDEX_PATH, 'utf8') : '';
    return {
      profile: this.profile,
      concepts: this.listConcepts(),
      indexMarkdown,
    };
  }

  listConcepts(): OkfConcept[] {
    this.init();
    return [...this.concepts.values()]
      .map((c) => ({
        ...c,
        rusty: c.mastery === 'mastered' && daysSince(c.lastReviewed) > 14,
      }))
      .sort((a, b) => b.masteryScore - a.masteryScore || b.lastReviewed.localeCompare(a.lastReviewed));
  }

  getConceptRaw(id: string): string | null {
    this.init();
    const fp = path.join(CONCEPTS_DIR, `${id}.md`);
    return fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : null;
  }

  updateProfile(patch: Partial<OkfProfile>): OkfProfile {
    this.init();
    this.profile = {
      background: patch.background !== undefined ? uniqueStrings(patch.background) : this.profile.background,
      interests: patch.interests !== undefined ? uniqueStrings(patch.interests) : this.profile.interests,
      preferredAnalogies:
        patch.preferredAnalogies !== undefined
          ? uniqueStrings(patch.preferredAnalogies)
          : this.profile.preferredAnalogies,
      avoidAnalogies:
        patch.avoidAnalogies !== undefined ? uniqueStrings(patch.avoidAnalogies) : this.profile.avoidAnalogies,
      notes: patch.notes !== undefined ? patch.notes : this.profile.notes,
      updatedAt: todayStr(),
    };
    writeFileAtomic(PROFILE_PATH, serializeProfileMd(this.profile));
    this.rebuildIndex();
    return this.profile;
  }

  upsertConcept(input: Partial<OkfConcept> & { title: string }): OkfConcept {
    this.init();
    const id = input.id ? toSlug(input.id) : toSlug(input.title);
    const existing = this.concepts.get(id);
    const mastery: MasteryLevel = input.mastery ?? existing?.mastery ?? 'learning';
    const masteryScore =
      input.masteryScore !== undefined
        ? Math.min(1, Math.max(0, input.masteryScore))
        : input.mastery && input.mastery !== existing?.mastery
          ? masteryToDefaultScore(input.mastery)
          : existing?.masteryScore ?? masteryToDefaultScore(mastery);

    const merged: OkfConcept = {
      id,
      title: input.title.trim() || existing?.title || id,
      domain: uniqueStrings([...(existing?.domain ?? []), ...(input.domain ?? [])]),
      mastery: input.mastery ?? scoreToMastery(masteryScore),
      masteryScore,
      lastReviewed: input.lastReviewed || todayStr(),
      analogiesWorked: uniqueStrings([...(existing?.analogiesWorked ?? []), ...(input.analogiesWorked ?? [])]),
      avoidAnalogies: uniqueStrings([...(existing?.avoidAnalogies ?? []), ...(input.avoidAnalogies ?? [])]),
      misconceptions: uniqueStrings([...(existing?.misconceptions ?? []), ...(input.misconceptions ?? [])]).slice(-6),
      related: uniqueStrings([...(existing?.related ?? []), ...(input.related ?? [])]).filter((r) => r !== id),
      sourceSessions: uniqueStrings([...(existing?.sourceSessions ?? []), ...(input.sourceSessions ?? [])]).slice(-8),
      body: input.body?.trim() || existing?.body || `## ${input.title}\n- 已记录到个人知识图谱。`,
    };

    this.concepts.set(id, merged);
    writeFileAtomic(path.join(CONCEPTS_DIR, `${id}.md`), serializeConceptMd(merged));
    this.rebuildIndex();
    return merged;
  }

  saveConceptRawMarkdown(id: string, rawMarkdown: string): OkfConcept {
    this.init();
    const safeId = toSlug(id);
    const concept = this.parseConceptFile(safeId, rawMarkdown);
    concept.id = safeId;
    this.concepts.set(safeId, concept);
    writeFileAtomic(path.join(CONCEPTS_DIR, `${safeId}.md`), serializeConceptMd(concept));
    this.rebuildIndex();
    return concept;
  }

  deleteConcept(id: string): boolean {
    this.init();
    const existed = this.concepts.delete(id);
    const fp = path.join(CONCEPTS_DIR, `${id}.md`);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    this.rebuildIndex();
    return existed;
  }

  /**
   * Zero-latency (<1ms) in-memory OKF graph retrieval with 1-hop related expansion
   * and lightweight time-decay weighting.
   */
  retrieveForPrompt(prompt: string): OkfRetrievalResult {
    this.init();
    const queryTokens = tokenizeForMatch(prompt);
    const all = this.listConcepts();

    const scored = new Map<string, number>();
    for (const c of all) {
      const haystack = `${c.title} ${c.domain.join(' ')} ${c.analogiesWorked.join(' ')} ${c.body}`.toLowerCase();
      let hits = 0;
      for (const tok of queryTokens) {
        if (haystack.includes(tok)) {
          hits += c.title.toLowerCase().includes(tok) ? 3.5 : 1.2;
        }
      }
      // Time-decay adjusted mastery boost (prefer mastered/familiar concepts as analogy anchors)
      const decay = Math.exp(-daysSince(c.lastReviewed) / 45);
      const effectiveMastery = c.masteryScore * (0.65 + 0.35 * decay);
      const baseScore = hits * (0.7 + effectiveMastery) + (c.mastery === 'mastered' ? 0.45 : c.mastery === 'familiar' ? 0.2 : 0);
      scored.set(c.id, baseScore);
    }

    // 1-hop graph traversal boost along explicit `related` edges
    for (const c of all) {
      const s = scored.get(c.id) ?? 0;
      if (s < 1.5) continue;
      for (const relId of c.related) {
        if (this.concepts.has(relId)) {
          scored.set(relId, (scored.get(relId) ?? 0) + s * 0.45);
        }
      }
    }

    const ranked = all
      .map((c) => ({ c, score: scored.get(c.id) ?? 0 }))
      .sort((a, b) => b.score - a.score);

    // Pick top 3 high-mastery concepts as analogy anchors
    const anchorCandidates = ranked
      .filter((r) => r.c.mastery === 'mastered' || r.c.mastery === 'familiar')
      .slice(0, 3)
      .map((r) => r.c);

    const anchors: OkfAnchorRef[] = anchorCandidates.map((c) => ({
      id: c.id,
      title: c.title,
      mastery: c.mastery,
      rusty: c.rusty,
      analogiesWorked: c.analogiesWorked,
      sourceSessionId: c.sourceSessions[c.sourceSessions.length - 1],
    }));

    // Collect relevant misconceptions (matched concepts with recorded misconceptions)
    const misconceptions = ranked
      .filter((r) => r.score >= 1.2 && r.c.misconceptions.length > 0)
      .slice(0, 2)
      .map((r) => ({
        conceptId: r.c.id,
        title: r.c.title,
        items: r.c.misconceptions,
      }));

    // Build compact (~300-400 token) prompt injection block
    const lines: string[] = [];
    if (this.profile.background.length || this.profile.interests.length) {
      lines.push(
        `- 学习者背景：${this.profile.background.join('、') || '通用'}；熟悉的生活/兴趣领域：${this.profile.interests.join('、') || '日常直觉'}`,
      );
    }
    if (this.profile.preferredAnalogies.length) {
      lines.push(`- 历史奏效的类比风格：${this.profile.preferredAnalogies.join('、')}`);
    }
    if (this.profile.avoidAnalogies.length) {
      lines.push(`- 请避免使用的类比（用户曾反馈没 get 到）：${this.profile.avoidAnalogies.join('、')}`);
    }
    if (anchorCandidates.length) {
      lines.push('- 该用户已经掌握/熟悉的旧概念（OKF 知识图谱锚点）：');
      for (const a of anchorCandidates) {
        const ana = a.analogiesWorked.length ? `（曾用「${a.analogiesWorked[0]}」秒懂）` : '';
        const rustyNote = a.rusty ? ' [距离上次复习较久，引用时先用一句话轻唤醒]' : '';
        lines.push(`  * 【${a.title}】(${a.mastery === 'mastered' ? '已熟练掌握' : '较为熟悉'})${ana}${rustyNote}`);
      }
    }
    if (misconceptions.length) {
      lines.push('- 该用户历史易错误区（讲解时请提前避坑或针对澄清）：');
      for (const m of misconceptions) {
        lines.push(`  * 【${m.title}】：${m.items.join('；')}`);
      }
    }

    const promptBlock = lines.length
      ? `### 个性化学习者知识画像（来自 Open Knowledge Format）\n${lines.join('\n')}\n【类比原则】仅当新知识与上述用户已知概念或兴趣存在真实结构同构时，在白板左侧简画旧概念、右侧拉箭头类比新概念并标明异同；切勿生硬强行类比！`
      : '';

    return {
      profile: this.profile,
      anchors,
      misconceptions,
      promptBlock,
    };
  }

  /** Record quiz outcome into OKF concept card (mastery boost or misconception log) */
  recordQuizResult(input: {
    sessionId?: string;
    topic: string;
    quizPrompt: string;
    chosenLabel: string;
    isCorrect: boolean;
    explanation?: string;
  }): OkfConcept {
    this.init();
    const id = toSlug(input.topic);
    const existing = this.concepts.get(id);
    const curScore = existing?.masteryScore ?? 0.45;
    const nextScore = input.isCorrect ? Math.min(1, curScore + 0.22) : Math.max(0.2, curScore - 0.12);
    const misconception = !input.isCorrect
      ? `在「${input.quizPrompt.slice(0, 26)}」中误选了「${input.chosenLabel.slice(0, 24)}」`
      : undefined;

    const noteLine = input.isCorrect
      ? `- [${todayStr()}] 随堂小测一次答对：${input.quizPrompt}`
      : `- [${todayStr()}] 随堂小测易错记录：误选「${input.chosenLabel}」${input.explanation ? `（正解：${input.explanation}）` : ''}`;

    return this.upsertConcept({
      id,
      title: existing?.title || input.topic,
      masteryScore: nextScore,
      mastery: scoreToMastery(nextScore),
      lastReviewed: todayStr(),
      misconceptions: misconception ? [misconception] : [],
      sourceSessions: input.sessionId ? [input.sessionId] : [],
      body: existing?.body ? `${existing.body}\n${noteLine}` : `## ${input.topic}\n${noteLine}`,
    });
  }

  /** Record explicit positive/negative analogy feedback ("秒懂" / "换个比喻") */
  recordAnalogyFeedback(input: {
    conceptIds: string[];
    worked: boolean;
    analogyText: string;
  }): void {
    this.init();
    const label = input.analogyText.trim();
    if (!label) return;

    if (input.worked) {
      this.updateProfile({
        preferredAnalogies: [...this.profile.preferredAnalogies, label].slice(-10),
      });
    } else {
      this.updateProfile({
        avoidAnalogies: [...this.profile.avoidAnalogies, label].slice(-10),
      });
    }

    for (const cid of input.conceptIds) {
      const c = this.concepts.get(cid);
      if (!c) continue;
      this.upsertConcept({
        id: cid,
        title: c.title,
        analogiesWorked: input.worked ? [label] : [],
        avoidAnalogies: !input.worked ? [label] : [],
      });
    }
  }

  /** Batch import user's existing Markdown / Obsidian notes into OKF concepts */
  importMarkdownNotes(files: Array<{ name: string; content: string }>): OkfConcept[] {
    this.init();
    const imported: OkfConcept[] = [];
    for (const f of files) {
      const { meta, body } = parseFrontmatter(f.content);
      const h1 = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
      const baseName = f.name.replace(/\.md$/i, '').trim();
      const title = asString(meta.title, h1 || baseName);
      if (!title) continue;
      const tags = uniqueStrings([...asList(meta.tags), ...asList(meta.domain)]);
      // Detect Obsidian [[wikilinks]] as explicit related edges
      const wikiLinks = [...body.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]+)?\]\]/g)].map((m) => toSlug(m[1]));
      const snippet = body
        .replace(/^#.*$/gm, '')
        .trim()
        .slice(0, 600);

      const saved = this.upsertConcept({
        id: toSlug(title),
        title,
        domain: tags.length ? tags : ['导入笔记'],
        mastery: 'familiar',
        masteryScore: 0.72,
        related: wikiLinks,
        body: snippet || `## ${title}\n- 从本地 Markdown / Obsidian 笔记导入。`,
      });
      imported.push(saved);
    }
    return imported;
  }

  /** Export complete OKF directory bundle (index.md + profile.md + concepts/*.md) */
  exportBundle(): Array<{ path: string; content: string }> {
    this.init();
    this.rebuildIndex();
    const files: Array<{ path: string; content: string }> = [
      { path: 'index.md', content: fs.readFileSync(INDEX_PATH, 'utf8') },
      { path: 'profile.md', content: fs.readFileSync(PROFILE_PATH, 'utf8') },
    ];
    for (const c of this.listConcepts()) {
      files.push({
        path: `concepts/${c.id}.md`,
        content: serializeConceptMd(c),
      });
    }
    return files;
  }

  /** Record Feynman Reversal Classroom mastery certification */
  recordFeynmanPass(topic: string, score: number, spokenSummary: string): OkfConcept {
    this.init();
    const id = toSlug(topic);
    const existing = this.concepts.get(id);
    const noteLine = `- [${todayStr()}] 通过「费曼反转课堂」验收（${score} 分）：${spokenSummary.slice(0, 80)}`;
    return this.upsertConcept({
      id,
      title: existing?.title || topic,
      mastery: 'mastered',
      masteryScore: Math.max(0.95, score / 100),
      lastReviewed: todayStr(),
      domain: existing?.domain?.length ? existing.domain : ['费曼认证'],
      body: existing?.body ? `${existing.body}\n${noteLine}` : `## ${topic}\n${noteLine}`,
    });
  }

  /**
   * Forgetting-curve review queue for "Daily 3-Minute Whiteboard Micro-Review":
   * prioritizes concepts with unresolved misconceptions, low mastery, or overdue review days.
   */
  getReviewDue(limit = 3): OkfReviewItem[] {
    this.init();
    const all = this.listConcepts();
    const ranked = all
      .map((c) => {
        const days = Math.floor(daysSince(c.lastReviewed));
        const hasMis = c.misconceptions.length > 0;
        const urgency =
          (hasMis ? 40 : 0) +
          (1 - c.masteryScore) * 30 +
          days * (c.mastery === 'mastered' ? 1.5 : 3.5);
        const reason = hasMis
          ? `存在 ${c.misconceptions.length} 条历史易错点`
          : days >= 7
            ? `已 ${days} 天未复习，建议唤醒记忆`
            : c.mastery === 'learning'
              ? '尚在学习巩固阶段'
              : '定期强化迁移';
        return {
          urgency,
          item: {
            id: c.id,
            title: c.title,
            mastery: c.mastery,
            daysSinceReview: days,
            reason,
            misconceptions: c.misconceptions,
            sourceSessionId: c.sourceSessions[c.sourceSessions.length - 1],
          } satisfies OkfReviewItem,
        };
      })
      .sort((a, b) => b.urgency - a.urgency);

    return ranked.slice(0, limit).map((r) => r.item);
  }

  getSyncConfig(): { localDir: string; lastSyncedAt: string | null } {
    this.init();
    if (!fs.existsSync(SYNC_CONFIG_PATH)) return { localDir: '', lastSyncedAt: null };
    try {
      return JSON.parse(fs.readFileSync(SYNC_CONFIG_PATH, 'utf8'));
    } catch {
      return { localDir: '', lastSyncedAt: null };
    }
  }

  setSyncConfig(localDir: string): { localDir: string; lastSyncedAt: string | null } {
    this.init();
    const cur = this.getSyncConfig();
    const next = { localDir: localDir.trim(), lastSyncedAt: cur.lastSyncedAt };
    writeFileAtomic(SYNC_CONFIG_PATH, JSON.stringify(next, null, 2));
    return next;
  }

  /**
   * Bidirectional sync with a local Obsidian Vault / OKF folder:
   * 1) Pulls new or externally edited .md notes from the folder into OKF graph
   * 2) Pushes updated index.md, profile.md, and concepts/*.md back to the folder
   */
  syncWithLocalDir(targetDir?: string): { dir: string; pulled: number; pushed: number; syncedAt: string } {
    this.init();
    const cfg = this.getSyncConfig();
    const dir = (targetDir ?? cfg.localDir).trim();
    if (!dir) throw new Error('请先填写本机 Obsidian / OKF 同步文件夹路径');

    const resolvedDir = path.resolve(dir);
    const extConceptsDir = path.join(resolvedDir, 'concepts');
    fs.mkdirSync(extConceptsDir, { recursive: true });

    // 1. Pull external markdown files (root + concepts/) that are new or newer on disk
    let pulled = 0;
    const scanDirs = [resolvedDir, extConceptsDir];
    for (const scan of scanDirs) {
      if (!fs.existsSync(scan)) continue;
      for (const fn of fs.readdirSync(scan)) {
        if (!fn.endsWith('.md')) continue;
        const lower = fn.toLowerCase();
        if (lower === 'index.md' || lower === 'profile.md') continue;
        const extPath = path.join(scan, fn);
        if (!fs.statSync(extPath).isFile()) continue;

        const id = toSlug(fn.replace(/\.md$/i, ''));
        const internalPath = path.join(CONCEPTS_DIR, `${id}.md`);
        const extMtime = fs.statSync(extPath).mtimeMs;
        const intMtime = fs.existsSync(internalPath) ? fs.statSync(internalPath).mtimeMs : 0;

        if (!this.concepts.has(id) || extMtime > intMtime + 1500) {
          const content = fs.readFileSync(extPath, 'utf8');
          if (content.startsWith('---\n') && content.includes('type: concept')) {
            this.saveConceptRawMarkdown(id, content);
          } else {
            this.importMarkdownNotes([{ name: fn, content }]);
          }
          pulled++;
        }
      }
    }

    // 2. Push full canonical OKF bundle back to the synced folder
    const bundle = this.exportBundle();
    let pushed = 0;
    for (const file of bundle) {
      const dest = path.join(resolvedDir, file.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      writeFileAtomic(dest, file.content);
      pushed++;
    }

    const syncedAt = new Date().toISOString();
    writeFileAtomic(SYNC_CONFIG_PATH, JSON.stringify({ localDir: resolvedDir, lastSyncedAt: syncedAt }, null, 2));
    return { dir: resolvedDir, pulled, pushed, syncedAt };
  }

  /**
   * Background async write-back after a whiteboard lesson completes:
   * distills the core concept, domain, analogies, and graph edges into concepts/<id>.md.
   */
  async recordLessonOutcome(input: {
    sessionId?: string;
    prompt: string;
    steps: BoardStep[];
    usedAnchorIds: string[];
  }): Promise<void> {
    this.init();
    if (!input.steps.length) return;

    const lessonSummary = input.steps
      .map((s, i) => `${i + 1}. ${s.title || ''}: ${s.say}`)
      .join('\n')
      .slice(0, 1200);

    const client = getLlmClient();
    if (client) {
      try {
        const model = getLlmModel();
        const apiMode = getLlmApiMode();
        const existingTitles = this.listConcepts()
          .slice(0, 20)
          .map((c) => `${c.id}:${c.title}`)
          .join(', ');

        const extractPrompt = `请从以下刚刚结束的白板课中提炼 1 个核心知识点卡片，严格只输出单行 JSON（无 markdown）：
{"title":"核心概念名(2-10字)","domain":["所属学科1","细分领域2"],"analogy":"本课用到的最直观比喻(无则留空)","summary":"1-2句掌握要点","relatedIds":["从已有节点中挑出相关的id"]}
已有节点：[${existingTitles || '无'}]
用户提问：${input.prompt}
课堂讲稿：
${lessonSummary}`;

        let rawOut = '';
        if (apiMode === 'responses') {
          const resp = await client.responses.create({
            model,
            input: extractPrompt,
          });
          rawOut = resp.output_text || '';
        } else {
          const resp = await client.chat.completions.create({
            model,
            messages: [{ role: 'user', content: extractPrompt }],
            temperature: 0.2,
          });
          rawOut = resp.choices[0]?.message?.content || '';
        }

        const start = rawOut.indexOf('{');
        const end = rawOut.lastIndexOf('}');
        if (start >= 0 && end > start) {
          const parsed = JSON.parse(rawOut.slice(start, end + 1)) as {
            title?: string;
            domain?: string[];
            analogy?: string;
            summary?: string;
            relatedIds?: string[];
          };
          if (parsed.title?.trim()) {
            const validRelated = uniqueStrings([
              ...(parsed.relatedIds ?? []).filter((rid) => this.concepts.has(rid)),
              ...input.usedAnchorIds,
            ]);
            const existing = this.concepts.get(toSlug(parsed.title));
            const nextScore = Math.min(0.85, (existing?.masteryScore ?? 0.35) + 0.18);
            this.upsertConcept({
              title: parsed.title.trim(),
              domain: parsed.domain ?? [],
              masteryScore: nextScore,
              mastery: scoreToMastery(nextScore),
              analogiesWorked: parsed.analogy?.trim() ? [parsed.analogy.trim()] : [],
              related: validRelated,
              sourceSessions: input.sessionId ? [input.sessionId] : [],
              body: `## ${parsed.title.trim()}\n- ${parsed.summary?.trim() || input.steps[0].say}`,
            });
            return;
          }
        }
      } catch {
        // Fall through to deterministic extraction
      }
    }

    // Deterministic fallback when offline or LLM extraction skipped
    const fallbackTitle = (input.steps[0].title || input.prompt).replace(/[？?！!。，,]/g, '').trim().slice(0, 14);
    if (!fallbackTitle) return;
    const existing = this.concepts.get(toSlug(fallbackTitle));
    const nextScore = Math.min(0.8, (existing?.masteryScore ?? 0.35) + 0.15);
    this.upsertConcept({
      title: fallbackTitle,
      masteryScore: nextScore,
      mastery: scoreToMastery(nextScore),
      related: input.usedAnchorIds,
      sourceSessions: input.sessionId ? [input.sessionId] : [],
      body: `## ${fallbackTitle}\n- ${input.steps[0].say}`,
    });
  }
}

export const okfService = new OkfService();
