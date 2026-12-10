import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Download,
  Film,
  Loader2,
  Save,
  Sparkles,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { AppLanguage, SavedProjectItem, UserProfile } from '../types.ts';

interface VideoStudioProps {
  user: UserProfile | null;
  language: AppLanguage;
  onRequireAuth: () => void;
  onQuotaUsed: () => void;
}

interface VideoBlueprint {
  title: string;
  hook: string;
  characterBible: string;
  fullScript: string;
  youtubeTikTokMetadata: string;
  scenes: Array<{
    sceneNumber: number;
    durationSec: number;
    visualPrompt: string;
    cameraMovement: string;
    dialogueOrVoiceover: string;
  }>;
}

export function VideoStudio({
  user,
  language,
  onRequireAuth,
  onQuotaUsed,
}: VideoStudioProps) {
  const [concept, setConcept] = useState('');
  const [platform, setPlatform] = useState<'YouTube' | 'TikTok' | 'Cinema' | 'Gospel Short'>('YouTube');
  const [scriptLang, setScriptLang] = useState<'en' | 'ha'>(language);
  const [characterNotes, setCharacterNotes] = useState('');
  const [blueprint, setBlueprint] = useState<VideoBlueprint | null>(null);
  const [savedVideos, setSavedVideos] = useState<SavedProjectItem[]>([]);

  // Video render state
  const [renderPrompt, setRenderPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [duration, setDuration] = useState('6s');
  const [resolution, setResolution] = useState<'360p' | '720p' | '1080p'>('720p');
  const [refImage, setRefImage] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl: string;
  } | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loadingBlueprint, setLoadingBlueprint] = useState(false);
  const [loadingRender, setLoadingRender] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setScriptLang(language);
  }, [language]);

  useEffect(() => {
    if (!user) {
      setSavedVideos([]);
      return;
    }
    void loadVideos();
  }, [user?.id]);

  const loadVideos = async () => {
    try {
      const data = await apiJson<{ projects: SavedProjectItem[] }>('/api/projects?studioType=video');
      setSavedVideos(data.projects);
    } catch {
      // Handled gracefully
    }
  };

  const handleUploadFrame = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setRenderError('Reference frame must be under 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setRefImage({
        name: file.name,
        mimeType: file.type || 'image/png',
        base64,
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCreateBlueprint = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setLoadingBlueprint(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await apiJson<{ blueprint: VideoBlueprint }>('/api/video/blueprint', {
        method: 'POST',
        body: JSON.stringify({
          concept,
          platform,
          language: scriptLang,
          characterNotes,
          sceneCount: 4,
        }),
      });
      setBlueprint(data.blueprint);
      if (data.blueprint.scenes?.[0]?.visualPrompt) {
        setRenderPrompt(data.blueprint.scenes[0].visualPrompt);
      }
      onQuotaUsed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storyboard creation failed.');
    } finally {
      setLoadingBlueprint(false);
    }
  };

  const handleRenderVideo = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!renderPrompt.trim()) return;

    setLoadingRender(true);
    setRenderError(null);
    try {
      const data = await apiJson<{ videoUrl: string }>('/api/video/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: renderPrompt,
          aspectRatio,
          duration,
          resolution,
          characterBible: blueprint?.characterBible || characterNotes,
          referenceImageBase64: refImage?.base64,
          referenceImageMime: refImage?.mimeType,
        }),
      });
      setVideoUrl(data.videoUrl);
      onQuotaUsed();
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Video rendering failed.');
    } finally {
      setLoadingRender(false);
    }
  };

  const handleSaveProject = async () => {
    if (!user || !blueprint) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await apiJson<{ project: SavedProjectItem }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: blueprint.title,
          studioType: 'video',
          description: `${platform} · ${blueprint.scenes.length} scenes`,
          metadataJson: blueprint as unknown as Record<string, unknown>,
        }),
      });
      setSavedVideos((prev) => [res.project, ...prev]);
      setStatusMsg('Video storyboard saved to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save video storyboard.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Script & Storyboard Builder */}
      <aside className="lg:col-span-4 space-y-5">
        <form
          onSubmit={handleCreateBlueprint}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {language === 'ha' ? 'Gidan Bidiyo na AI' : 'AI Video & Storyboard Studio'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Scripts, character consistency, YouTube/TikTok hooks & Omni Flash video
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as typeof platform)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="YouTube">YouTube</option>
                <option value="TikTok">TikTok / Reels</option>
                <option value="Cinema">Short Film</option>
                <option value="Gospel Short">Gospel Short</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Script Language
              </label>
              <select
                value={scriptLang}
                onChange={(e) => setScriptLang(e.target.value as 'en' | 'ha')}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="en">English</option>
                <option value="ha">Hausa</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Character Consistency Notes
            </label>
            <input
              type="text"
              value={characterNotes}
              onChange={(e) => setCharacterNotes(e.target.value)}
              placeholder="Musa, 28, navy kaftan, warm sunlit Kaduna street..."
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Video Story / Concept
            </label>
            <textarea
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              rows={4}
              required
              placeholder="A 60-second inspiring story about a young designer launching a digital studio in Kano..."
              className="w-full rounded-xl p-3 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loadingBlueprint}
            className="w-full min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loadingBlueprint ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>Write Script & Scene Storyboard</span>
          </button>
        </form>

        {/* Saved Video Storyboards */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
            Saved Video Projects
          </h3>
          {savedVideos.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No saved storyboards yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {savedVideos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setBlueprint(v.metadataJson as unknown as VideoBlueprint)}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
                >
                  <div className="font-medium text-slate-900 dark:text-white truncate">{v.name}</div>
                  <div className="text-[11px] text-slate-500">{v.description}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Right: Video Renderer + Scene Breakdown */}
      <section className="lg:col-span-8 space-y-5">
        {/* Real Omni Flash Video Rendering */}
        <form
          onSubmit={handleRenderVideo}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Video className="w-5 h-5 text-amber-500" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Text-to-Video & Image-to-Video (Omni Flash)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real MP4 generation via gemini-omni-1.2-flash (requires billing-enabled GEMINI_API_KEY)
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-8 space-y-2">
              <textarea
                value={renderPrompt}
                onChange={(e) => setRenderPrompt(e.target.value)}
                rows={3}
                required
                placeholder="Cinematic tracking shot across a modern studio desk at golden hour, warm tungsten rim light..."
                className="w-full rounded-xl p-3 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Video aspect ratio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                >
                  <option value="16:9">16:9 YouTube</option>
                  <option value="9:16">9:16 TikTok</option>
                </select>
                <select
                  aria-label="Video duration"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                >
                  <option value="5s">5 seconds</option>
                  <option value="6s">6 seconds</option>
                  <option value="10s">10 seconds</option>
                </select>
                <select
                  aria-label="Video resolution"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as '360p' | '720p' | '1080p')}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                >
                  <option value="360p">360p Fast</option>
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              </div>
            </div>

            <div className="md:col-span-4 space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadFrame}
                className="hidden"
              />
              {refImage ? (
                <div className="relative h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black">
                  <img
                    src={refImage.previewUrl}
                    alt="Starting frame"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setRefImage(null)}
                    aria-label="Clear reference frame"
                    className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full h-24 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center gap-1 text-xs text-slate-500 hover:border-amber-500 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Optional Start Frame</span>
                </button>
              )}

              <button
                type="submit"
                disabled={loadingRender}
                className="w-full h-10 rounded-xl bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {loadingRender ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Film className="w-3.5 h-3.5" />
                )}
                <span>{loadingRender ? 'Rendering Video...' : 'Render Video'}</span>
              </button>
            </div>
          </div>

          {renderError && (
            <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              {renderError}
            </div>
          )}

          {videoUrl && (
            <div className="space-y-2 pt-2">
              <video controls src={videoUrl} className="w-full rounded-xl bg-black max-h-[380px]" />
              <a
                href={videoUrl}
                download="gcreative-video.mp4"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" /> Download MP4
              </a>
            </div>
          )}
        </form>

        {/* Storyboard & Script Display */}
        {blueprint && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold font-display text-slate-900 dark:text-white">
                  {blueprint.title}
                </h3>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                  Hook: {blueprint.hook}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveProject()}
                disabled={saving}
                className="min-h-[38px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save Storyboard</span>
              </button>
            </div>

            {statusMsg && (
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
                {statusMsg}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <div className="font-semibold text-slate-900 dark:text-white">
                Character Consistency Bible
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {blueprint.characterBible}
              </p>
            </div>

            <div className="space-y-2.5">
              {blueprint.scenes.map((scene) => (
                <div
                  key={scene.sceneNumber}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      Scene {scene.sceneNumber} · {scene.durationSec}s · {scene.cameraMovement}
                    </div>
                    <button
                      type="button"
                      onClick={() => setRenderPrompt(scene.visualPrompt)}
                      className="text-xs text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      Use in Video Renderer
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{scene.visualPrompt}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                    Voiceover / Dialogue: {scene.dialogueOrVoiceover}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Script
                </h4>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap max-h-52 overflow-y-auto">
                  {blueprint.fullScript}
                </div>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  YouTube / TikTok Publishing Metadata
                </h4>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap max-h-52 overflow-y-auto">
                  {blueprint.youtubeTikTokMetadata}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
