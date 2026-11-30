import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  ExternalLink,
  FolderSync,
  FolderUp,
  Flame,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MasteryLevel, OkfConcept, OkfProfile, OkfReviewItem } from '@whiteboard/shared';

const BG_PRESETS = ['软件工程', '前端开发', '后端架构', '产品设计', '物理/理工', '金融经济', '在校学生'];
const INTEREST_PRESETS = ['电子游戏', '烹饪做菜', '音乐乐理', '球类运动', '电影叙事', '摄影光影', '桌游策略'];

const MASTERY_CYCLE: MasteryLevel[] = ['learning', 'familiar', 'mastered'];
const MASTERY_LABEL: Record<MasteryLevel, string> = {
  unknown: '未接触',
  learning: '学习中',
  familiar: '较熟悉',
  mastered: '已掌握',
};

export function KnowledgeProfilePanel({
  refreshSignal,
  onJumpToSession,
  onStartReview,
  onNotify,
}: {
  refreshSignal: number;
  onJumpToSession: (sessionId: string) => void;
  onStartReview: (items: OkfReviewItem[]) => void;
  onNotify: (msg: string) => void;
}) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [profile, setProfile] = useState<OkfProfile>({
    background: [],
    interests: [],
    preferredAnalogies: [],
    avoidAnalogies: [],
    notes: '',
    updatedAt: '',
  });
  const [concepts, setConcepts] = useState<OkfConcept[]>([]);
  const [reviewDue, setReviewDue] = useState<OkfReviewItem[]>([]);
  const [indexMd, setIndexMd] = useState('');
  const [showIndex, setShowIndex] = useState(false);

  // Obsidian / Local folder bidirectional sync
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncDir, setSyncDir] = useState('');
  const [syncing, setSyncing] = useState(false);

  // Add new concept manually
  const [newTitle, setNewTitle] = useState('');
  const [addingOpen, setAddingOpen] = useState(false);

  // Raw Markdown editor for a single concept
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRaw, setEditingRaw] = useState('');

  const fetchOkf = useCallback(async () => {
    try {
      const [res, revRes, syncRes] = await Promise.all([
        fetch('/api/okf'),
        fetch('/api/okf/review-due'),
        fetch('/api/okf/sync-config'),
      ]);
      if (res.ok) {
        const data = (await res.json()) as {
          profile: OkfProfile;
          concepts: OkfConcept[];
          indexMarkdown: string;
        };
        setProfile(data.profile);
        setConcepts(data.concepts);
        setIndexMd(data.indexMarkdown);
      }
      if (revRes.ok) {
        const rData = (await revRes.json()) as { items: OkfReviewItem[] };
        setReviewDue(rData.items ?? []);
      }
      if (syncRes.ok) {
        const sData = (await syncRes.json()) as { localDir: string };
        setSyncDir((prev) => prev || sData.localDir || '');
      }
    } catch {
      // ignore
    }
  }, []);

  const handleBidirectionalSync = async () => {
    if (!syncDir.trim()) {
      onNotify('请先输入本机 Obsidian / OKF 文件夹绝对路径');
      return;
    }
    setSyncing(true);
    try {
      const res = await fetch('/api/okf/sync-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ localDir: syncDir.trim() }),
      });
      const data = (await res.json()) as { pulled?: number; pushed?: number; error?: string };
      if (!res.ok) throw new Error(data.error || '同步失败');
      onNotify(`双向同步完成：拉取 ${data.pulled ?? 0} 篇笔记，写出 ${data.pushed ?? 0} 份 OKF 文件`);
      fetchOkf();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    fetchOkf();
  }, [fetchOkf, refreshSignal]);

  const toggleProfileTag = async (field: 'background' | 'interests', tag: string) => {
    const cur = profile[field];
    const next = cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag];
    const updated = { ...profile, [field]: next };
    setProfile(updated);
    await fetch('/api/okf/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: next }),
    });
    fetchOkf();
  };

  const cycleMastery = async (c: OkfConcept) => {
    const idx = MASTERY_CYCLE.indexOf(c.mastery);
    const next = MASTERY_CYCLE[(idx + 1) % MASTERY_CYCLE.length];
    await fetch(`/api/okf/concepts/${encodeURIComponent(c.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: c.title, mastery: next }),
    });
    fetchOkf();
  };

  const handleAddConcept = async () => {
    const title = newTitle.trim();
    if (!title) return;
    await fetch(`/api/okf/concepts/${encodeURIComponent(title)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        mastery: 'mastered',
        domain: ['手动锚点'],
        body: `## ${title}\n- 用户主动标记为已熟练掌握，优先作为跨学科类比锚点。`,
      }),
    });
    setNewTitle('');
    setAddingOpen(false);
    onNotify(`已添加已知锚点「${title}」到 OKF 图谱`);
    fetchOkf();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/okf/concepts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (editingId === id) setEditingId(null);
    fetchOkf();
  };

  const openRawEditor = async (id: string) => {
    if (editingId === id) {
      setEditingId(null);
      return;
    }
    const res = await fetch(`/api/okf/concepts/${encodeURIComponent(id)}/raw`);
    if (!res.ok) return;
    const data = (await res.json()) as { raw: string };
    setEditingId(id);
    setEditingRaw(data.raw);
  };

  const saveRawEditor = async () => {
    if (!editingId) return;
    await fetch(`/api/okf/concepts/${encodeURIComponent(editingId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawMarkdown: editingRaw }),
    });
    setEditingId(null);
    onNotify('已保存 OKF Markdown 节点');
    fetchOkf();
  };

  const handleImportMd = async (files: FileList | null) => {
    if (!files?.length) return;
    const payload: Array<{ name: string; content: string }> = [];
    for (const f of Array.from(files).slice(0, 20)) {
      const content = await f.text();
      payload.push({ name: f.name, content });
    }
    const res = await fetch('/api/okf/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload }),
    });
    if (res.ok) {
      const data = (await res.json()) as { count: number };
      onNotify(`已从 Markdown / Obsidian 导入 ${data.count} 个知识节点`);
      fetchOkf();
    }
  };

  const handleExportOkf = async () => {
    const res = await fetch('/api/okf/export');
    if (!res.ok) return;
    const data = (await res.json()) as { files: Array<{ path: string; content: string }> };
    // Export as portable combined OKF markdown bundle with clear file markers (zero zip dep)
    const combined = data.files
      .map((f) => `<!-- ===== OKF FILE: ${f.path} ===== -->\n${f.content.trim()}`)
      .join('\n\n---\n\n');
    const blob = new Blob([combined], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inkstudio-okf-profile-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify(`已导出完整 OKF 知识包（含 ${data.files.length} 个 Markdown 文件）`);
  };

  return (
    <div className="okf-pane">
      <input
        ref={importInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.txt"
        hidden
        onChange={(e) => {
          handleImportMd(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Daily 3-Minute Forgetting-Curve Micro-Review Card */}
      {reviewDue.length > 0 && (
        <div className="okf-review-card">
          <div className="okf-review-head">
            <span>
              <Flame size={13} /> 今日 3 分钟白板微复习
            </span>
            <button type="button" className="okf-review-go" onClick={() => onStartReview(reviewDue)}>
              开始唤醒课
            </button>
          </div>
          <ul className="okf-review-list">
            {reviewDue.map((item) => (
              <li key={item.id}>
                <strong>{item.title}</strong>
                <span>{item.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Quick Background & Interests Cold-start Card */}
      <div className="okf-section">
        <div className="okf-section-head">
          <span>
            <Sparkles size={13} /> 认识我（类比素材池）
          </span>
        </div>
        <p className="okf-hint">点选你的背景与兴趣，AI 会优先用你熟悉的领域打比方。</p>

        <div className="okf-tag-group-label">专业背景</div>
        <div className="okf-tags">
          {BG_PRESETS.map((tag) => {
            const on = profile.background.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className={`okf-tag${on ? ' is-on' : ''}`}
                onClick={() => toggleProfileTag('background', tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>

        <div className="okf-tag-group-label">熟悉的生活领域</div>
        <div className="okf-tags">
          {INTEREST_PRESETS.map((tag) => {
            const on = profile.interests.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className={`okf-tag${on ? ' is-on' : ''}`}
                onClick={() => toggleProfileTag('interests', tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      {/* OKF Graph Actions */}
      <div className="okf-actions-bar">
        <button type="button" className="okf-mini-btn" onClick={() => setAddingOpen((v) => !v)}>
          <Plus size={12} /> 已知锚点
        </button>
        <button type="button" className="okf-mini-btn" onClick={() => importInputRef.current?.click()} title="导入本地 .md 或 Obsidian 笔记">
          <FolderUp size={12} /> 导入笔记
        </button>
        <button
          type="button"
          className={`okf-mini-btn${syncOpen ? ' is-active' : ''}`}
          onClick={() => setSyncOpen((v) => !v)}
          title="与本机 Obsidian Vault 文件夹双向同步"
        >
          <FolderSync size={12} /> Obsidian同步
        </button>
        <button type="button" className="okf-mini-btn" onClick={handleExportOkf} title="导出完整 OKF 知识图谱">
          <Download size={12} /> 导出
        </button>
        <button
          type="button"
          className={`okf-mini-btn${showIndex ? ' is-active' : ''}`}
          onClick={() => setShowIndex((v) => !v)}
          title="查看 OKF index.md 原文"
        >
          <Code2 size={12} /> index
        </button>
      </div>

      {syncOpen && (
        <div className="okf-sync-box">
          <div className="okf-tag-group-label">本地 Obsidian / OKF 同步文件夹路径</div>
          <div className="okf-add-form">
            <input
              type="text"
              placeholder="如：C:\Users\...\Obsidian\InkStudio"
              value={syncDir}
              onChange={(e) => setSyncDir(e.target.value)}
            />
            <button type="button" disabled={syncing || !syncDir.trim()} onClick={handleBidirectionalSync}>
              {syncing ? '同步中' : '同步'}
            </button>
          </div>
        </div>
      )}

      {addingOpen && (
        <form
          className="okf-add-form"
          onSubmit={(e) => {
            e.preventDefault();
            handleAddConcept();
          }}
        >
          <input
            type="text"
            placeholder="输入你已熟练掌握的概念，如：哈希表、微积分…"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <button type="submit" disabled={!newTitle.trim()}>
            添加
          </button>
        </form>
      )}

      {showIndex && (
        <pre className="okf-index-preview">{indexMd || '暂无 index.md'}</pre>
      )}

      {/* Concepts Knowledge Graph Cards */}
      <div className="okf-section">
        <div className="okf-section-head">
          <span>我的知识图谱 ({concepts.length})</span>
        </div>

        {concepts.length === 0 ? (
          <p className="library-empty">
            每学完一堂白板课、答对随堂小测或导入 Obsidian 笔记，系统都会自动沉淀标准 OKF 知识卡片。
          </p>
        ) : (
          <div className="okf-concept-list">
            {concepts.map((c) => (
              <div key={c.id} className="okf-card">
                <div className="okf-card-top">
                  <strong className="okf-card-title">{c.title}</strong>
                  <button
                    type="button"
                    className={`okf-mastery-pill is-${c.mastery}`}
                    onClick={() => cycleMastery(c)}
                    title="点击切换掌握程度"
                  >
                    {MASTERY_LABEL[c.mastery]}
                    {c.rusty ? ' · 需唤醒' : ''}
                  </button>
                </div>

                {c.analogiesWorked.length > 0 && (
                  <div className="okf-card-meta">奏效类比：{c.analogiesWorked.slice(0, 2).join('、')}</div>
                )}
                {c.misconceptions.length > 0 && (
                  <div className="okf-card-meta is-warn">易错点：{c.misconceptions[0]}</div>
                )}

                <div className="okf-card-foot">
                  <span className="okf-card-date">{c.lastReviewed}</span>
                  <div className="okf-card-btns">
                    {c.sourceSessions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onJumpToSession(c.sourceSessions[c.sourceSessions.length - 1])}
                        title="回看学习该概念的原白板课"
                      >
                        <ExternalLink size={12} /> 原课
                      </button>
                    )}
                    <button type="button" onClick={() => openRawEditor(c.id)} title="查看或编辑 OKF Markdown 原文">
                      <Code2 size={12} /> MD
                    </button>
                    <button type="button" onClick={() => handleDelete(c.id)} title="删除节点">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {editingId === c.id && (
                  <div className="okf-raw-editor">
                    <textarea value={editingRaw} onChange={(e) => setEditingRaw(e.target.value)} rows={8} />
                    <div className="okf-raw-actions">
                      <button type="button" className="okf-raw-save" onClick={saveRawEditor}>
                        <Check size={12} /> 保存 .md
                      </button>
                      <button type="button" onClick={() => setEditingId(null)}>
                        <X size={12} /> 取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
