import { useEffect, useMemo, useState, type FormEvent } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode,
  FolderOpen,
  GitBranch,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { AppLanguage, ProjectFileItem, SavedProjectItem, UserProfile } from '../types.ts';

interface CodingStudioProps {
  user: UserProfile | null;
  language: AppLanguage;
  onRequireAuth: () => void;
  onQuotaUsed: () => void;
}

const STARTER_FILES: ProjectFileItem[] = [
  {
    path: 'index.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>G-Creative Sandbox</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <p class="kicker">G-Creative AI Coding Studio</p>
    <h1>Live Sandbox Preview</h1>
    <p>Edit HTML, CSS, or JavaScript on the left or ask AI to generate a full multi-file web app.</p>
    <button id="demoBtn">Test Interaction</button>
    <p id="status"></p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    language: 'css',
    content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #0f172a;
  color: #f8fafc;
  font-family: system-ui, -apple-system, sans-serif;
}
.card {
  max-width: 460px;
  padding: 2rem;
  border-radius: 16px;
  background: #1e293b;
  border: 1px solid #334155;
}
.kicker {
  font-size: 12px;
  color: #fbbf24;
  margin: 0 0 8px;
}
button {
  margin-top: 12px;
  padding: 10px 18px;
  border: 0;
  border-radius: 10px;
  background: #d97706;
  color: #fff;
  font-weight: 600;
  cursor: pointer;
}`,
  },
  {
    path: 'app.js',
    language: 'javascript',
    content: `document.getElementById('demoBtn')?.addEventListener('click', () => {
  const el = document.getElementById('status');
  if (el) el.textContent = 'Interactive sandbox verified at ' + new Date().toLocaleTimeString();
});`,
  },
];

export function CodingStudio({
  user,
  language,
  onRequireAuth,
  onQuotaUsed,
}: CodingStudioProps) {
  const [projectName, setProjectName] = useState('Starter Web App');
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectItem[]>([]);
  const [files, setFiles] = useState<ProjectFileItem[]>(STARTER_FILES);
  const [activePath, setActivePath] = useState('index.html');
  const [task, setTask] = useState<'generate' | 'website' | 'debug' | 'explain'>('website');
  const [stack, setStack] = useState<'html' | 'css' | 'javascript' | 'python' | 'php' | 'react'>('html');
  const [model, setModel] = useState<'gemini-4-hydrogen' | 'gemini-4-neon'>('gemini-4-hydrogen');
  const [prompt, setPrompt] = useState('');
  const [explanation, setExplanation] = useState('');
  const [viewMode, setViewMode] = useState<'editor' | 'preview'>('editor');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // GitHub integration state
  const [ghOpen, setGhOpen] = useState(false);
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghToken, setGhToken] = useState('');
  const [ghServerTokenReady, setGhServerTokenReady] = useState(false);
  const [pushingGh, setPushingGh] = useState(false);

  useEffect(() => {
    if (!user) {
      setSavedProjects([]);
      return;
    }
    void loadProjects();
    void checkGithubStatus();
  }, [user?.id]);

  const loadProjects = async () => {
    try {
      const data = await apiJson<{ projects: SavedProjectItem[] }>('/api/projects?studioType=code');
      setSavedProjects(data.projects);
    } catch {
      // Handled gracefully
    }
  };

  const checkGithubStatus = async () => {
    try {
      const data = await apiJson<{ serverTokenConfigured: boolean }>('/api/github/status');
      setGhServerTokenReady(data.serverTokenConfigured);
    } catch {
      setGhServerTokenReady(false);
    }
  };

  const activeFile = useMemo(
    () => files.find((f) => f.path === activePath) || files[0],
    [files, activePath]
  );

  const previewHtml = useMemo(() => {
    const htmlFile = files.find((f) => f.path.endsWith('.html'));
    const cssFiles = files.filter((f) => f.path.endsWith('.css')).map((f) => f.content).join('\n');
    const jsFiles = files.filter((f) => f.path.endsWith('.js')).map((f) => f.content).join('\n');

    if (!htmlFile) {
      return `<html><body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#e2e8f0"><h3>No index.html in project</h3><p>Add or generate an HTML file to preview it here.</p></body></html>`;
    }

    let doc = htmlFile.content;
    if (cssFiles) {
      doc = doc.replace('</head>', `<style>${cssFiles}</style></head>`);
    }
    if (jsFiles) {
      doc = doc.replace('</body>', `<script>${jsFiles}</script></body>`);
    }
    return doc;
  }, [files]);

  const handleAssist = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!prompt.trim()) return;

    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await apiJson<{
        summary: string;
        explanation: string;
        files: ProjectFileItem[];
      }>('/api/code/assist', {
        method: 'POST',
        body: JSON.stringify({
          prompt,
          task,
          stack,
          model,
          currentFiles: files,
          language,
        }),
      });

      if (data.files && data.files.length > 0 && task !== 'explain') {
        setFiles(data.files);
        setActivePath(data.files[0].path);
      }
      setExplanation(data.explanation || data.summary);
      setStatusMsg(data.summary);
      onQuotaUsed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Coding request failed.');
    } finally {
      setLoading(false);
    }
  };

  const updateActiveContent = (content: string) => {
    if (!activeFile) return;
    setFiles((prev) =>
      prev.map((f) => (f.path === activeFile.path ? { ...f, content } : f))
    );
  };

  const handleAddFile = () => {
    const newPath = `file-${files.length + 1}.js`;
    setFiles((prev) => [...prev, { path: newPath, language: 'javascript', content: '// New file\n' }]);
    setActivePath(newPath);
  };

  const handleRemoveFile = (pathToRemove: string) => {
    if (files.length <= 1) return;
    const next = files.filter((f) => f.path !== pathToRemove);
    setFiles(next);
    if (activePath === pathToRemove) {
      setActivePath(next[0].path);
    }
  };

  const handleSaveProject = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      if (activeProjectId) {
        const res = await apiJson<{ project: SavedProjectItem }>(`/api/projects/${activeProjectId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: projectName,
            filesJson: files,
            githubRepo: ghRepo || undefined,
          }),
        });
        setSavedProjects((prev) => prev.map((p) => (p.id === res.project.id ? res.project : p)));
      } else {
        const res = await apiJson<{ project: SavedProjectItem }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: projectName,
            studioType: 'code',
            description: `${stack.toUpperCase()} project`,
            filesJson: files,
            githubRepo: ghRepo || undefined,
          }),
        });
        setActiveProjectId(res.project.id);
        setSavedProjects((prev) => [res.project, ...prev]);
      }
      setStatusMsg('Project saved to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const f of files) {
      zip.file(f.path, f.content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'gcreative-project'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePushGithub = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setPushingGh(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiJson<{ repoUrl: string; pushedFiles: string[] }>('/api/github/push', {
        method: 'POST',
        body: JSON.stringify({
          repo: ghRepo,
          branch: ghBranch,
          files,
          token: ghToken || undefined,
        }),
      });
      setStatusMsg(`Pushed ${res.pushedFiles.length} file(s) to ${res.repoUrl}`);
      setGhOpen(false);
      setGhToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub push failed.');
    } finally {
      setPushingGh(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const lineCount = activeFile ? activeFile.content.split('\n').length : 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Top Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Code2 className="w-5 h-5 text-amber-500" />
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            aria-label="Project Name"
            className="text-sm font-semibold bg-transparent border-b border-transparent focus:border-amber-500 focus:outline-none text-slate-900 dark:text-white px-1 py-0.5"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSaveProject()}
            disabled={saving}
            className="min-h-[38px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Project</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportZip()}
            className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => setGhOpen(!ghOpen)}
            className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>GitHub Push</span>
          </button>
        </div>
      </div>

      {ghOpen && (
        <form
          onSubmit={handlePushGithub}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Repository (owner/repo)
            </label>
            <input
              type="text"
              required
              value={ghRepo}
              onChange={(e) => setGhRepo(e.target.value)}
              placeholder="gcreative/my-app"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Branch
            </label>
            <input
              type="text"
              value={ghBranch}
              onChange={(e) => setGhBranch(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {ghServerTokenReady
                ? 'PAT (optional, server token active)'
                : 'GitHub PAT (required)'}
            </label>
            <input
              type="password"
              required={!ghServerTokenReady}
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              placeholder="ghp_..."
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={pushingGh}
            className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-amber-600 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
          >
            {pushingGh && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Push Files</span>
          </button>
        </form>
      )}

      {error && (
        <div className="p-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: AI Prompt + File Manager + Saved Projects */}
        <aside className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleAssist}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-3"
          >
            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Coding task"
                value={task}
                onChange={(e) => setTask(e.target.value as typeof task)}
                className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="website">Build Web App</option>
                <option value="generate">Generate Code</option>
                <option value="debug">Debug & Fix</option>
                <option value="explain">Explain Code</option>
              </select>
              <select
                aria-label="Language or framework"
                value={stack}
                onChange={(e) => setStack(e.target.value as typeof stack)}
                className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="html">HTML / Web</option>
                <option value="css">CSS</option>
                <option value="javascript">JavaScript</option>
                <option value="react">React</option>
                <option value="python">Python</option>
                <option value="php">PHP</option>
              </select>
              <select
                aria-label="Coding model"
                value={model}
                onChange={(e) => setModel(e.target.value as typeof model)}
                className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="gemini-4-hydrogen">Hydrogen</option>
                <option value="gemini-4-neon">Neon (Paid)</option>
              </select>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              required
              placeholder="Build a responsive fintech landing page, or paste an error trace to debug..."
              className="w-full rounded-xl p-3 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[42px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{loading ? 'Generating Code...' : 'Run Coding Assistant'}</span>
            </button>
          </form>

          {/* File Manager */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Project Files
              </span>
              <button
                type="button"
                onClick={handleAddFile}
                className="text-xs text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add File
              </button>
            </div>
            <div className="space-y-1">
              {files.map((f) => (
                <div
                  key={f.path}
                  onClick={() => setActivePath(f.path)}
                  className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                    activePath === f.path
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate font-mono">
                    <FileCode className="w-3.5 h-3.5 shrink-0" />
                    {f.path}
                  </span>
                  {files.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${f.path}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveFile(f.path);
                      }}
                      className="text-slate-400 hover:text-red-500 p-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Saved Cloud Projects */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
              <span>Saved Projects</span>
            </div>
            {savedProjects.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No saved coding projects yet.
              </p>
            ) : (
              <div className="space-y-1 max-h-44 overflow-y-auto">
                {savedProjects.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      setActiveProjectId(proj.id);
                      setProjectName(proj.name);
                      setFiles(proj.filesJson.length ? proj.filesJson : STARTER_FILES);
                      setActivePath(proj.filesJson[0]?.path || 'index.html');
                      setGhRepo(proj.githubRepo || '');
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors ${
                      activeProjectId === proj.id
                        ? 'bg-slate-900 text-white dark:bg-slate-800'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-medium truncate">{proj.name}</div>
                    <div className="text-[11px] opacity-70">{proj.filesJson.length} files</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right: Code Editor + Live Sandbox Preview */}
        <section className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setViewMode('editor')}
                  className={`px-3 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 ${
                    viewMode === 'editor'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Code Editor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`px-3 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 ${
                    viewMode === 'preview'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Live HTML Sandbox</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy File'}</span>
              </button>
            </div>

            {viewMode === 'editor' ? (
              <div className="flex bg-[#0B0E14] text-slate-100 font-mono text-xs min-h-[460px] max-h-[560px] overflow-auto">
                <div className="py-4 px-3 text-right select-none text-slate-600 border-r border-slate-800/80 tabular-nums">
                  {Array.from({ length: lineCount }, (_, i) => (
                    <div key={i} className="leading-6">
                      {i + 1}
                    </div>
                  ))}
                </div>
                <textarea
                  value={activeFile?.content || ''}
                  onChange={(e) => updateActiveContent(e.target.value)}
                  spellCheck={false}
                  className="flex-1 p-4 bg-transparent text-amber-100/95 leading-6 resize-none focus:outline-none min-h-[460px]"
                />
              </div>
            ) : (
              <div className="bg-white min-h-[460px]">
                <iframe
                  title="G-Creative Live HTML Sandbox"
                  sandbox="allow-scripts"
                  srcDoc={previewHtml}
                  className="w-full h-[500px] border-0"
                />
              </div>
            )}
          </div>

          {explanation && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Engineering Explanation & Notes
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {explanation}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
