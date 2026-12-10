import { useEffect, useState, type FormEvent } from 'react';
import {
  Disc3,
  Download,
  Loader2,
  Music,
  Play,
  Save,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { AppLanguage, SavedProjectItem, UserProfile } from '../types.ts';

interface MusicStudioProps {
  user: UserProfile | null;
  language: AppLanguage;
  onRequireAuth: () => void;
  onQuotaUsed: () => void;
}

interface MusicComposition {
  title: string;
  style: string;
  tempoBpm: string;
  keySignature: string;
  lyrics: string;
  productionPrompt: string;
  chordProgression: Array<{
    section: string;
    chords: string;
    voicingNotes: string;
  }>;
  mixingMasteringGuide: Array<{
    stage: string;
    settings: string;
    guidance: string;
  }>;
}

export function MusicStudio({
  user,
  language,
  onRequireAuth,
  onQuotaUsed,
}: MusicStudioProps) {
  const [theme, setTheme] = useState('');
  const [style, setStyle] = useState('Hausa Gospel');
  const [songLanguage, setSongLanguage] = useState<'ha' | 'en' | 'bilingual'>('ha');
  const [tempo, setTempo] = useState('96 BPM');
  const [mood, setMood] = useState('Joyful praise & acoustic warmth');
  const [composition, setComposition] = useState<MusicComposition | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioModel, setAudioModel] = useState<'clip' | 'pro'>('clip');
  const [savedSongs, setSavedSongs] = useState<SavedProjectItem[]>([]);
  const [loadingCompose, setLoadingCompose] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setSavedSongs([]);
      return;
    }
    void loadSongs();
  }, [user?.id]);

  const loadSongs = async () => {
    try {
      const data = await apiJson<{ projects: SavedProjectItem[] }>('/api/projects?studioType=music');
      setSavedSongs(data.projects);
    } catch {
      // Handled gracefully
    }
  };

  const handleCompose = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setLoadingCompose(true);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await apiJson<{ composition: MusicComposition }>('/api/music/compose', {
        method: 'POST',
        body: JSON.stringify({
          theme,
          style,
          language: songLanguage,
          tempo,
          mood,
        }),
      });
      setComposition(data.composition);
      onQuotaUsed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Music composition failed.');
    } finally {
      setLoadingCompose(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    const promptToSend = composition?.productionPrompt || `${style} instrumental, ${tempo}, ${mood}. ${theme}`;
    if (!promptToSend.trim()) return;

    setLoadingAudio(true);
    setAudioError(null);
    try {
      const data = await apiJson<{ audioDataUrl: string; lyrics: string }>(
        '/api/music/generate-audio',
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: promptToSend,
            durationMode: audioModel,
          }),
        }
      );
      setAudioUrl(data.audioDataUrl);
      onQuotaUsed();
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Lyria audio generation failed.');
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleSaveSong = async () => {
    if (!user || !composition) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await apiJson<{ project: SavedProjectItem }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: composition.title,
          studioType: 'music',
          description: `${composition.style} · ${composition.tempoBpm}`,
          metadataJson: composition as unknown as Record<string, unknown>,
        }),
      });
      setSavedSongs((prev) => [res.project, ...prev]);
      setStatusMsg('Song blueprint saved to your library.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save song.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Controls */}
      <aside className="lg:col-span-4 space-y-5">
        <form
          onSubmit={handleCompose}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4"
        >
          <div className="flex items-center gap-3">
            <img
              src="/src/assets/images/music_studio_cover_1796927301313.jpg"
              alt="Music studio album aesthetic"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-xl object-cover"
            />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {language === 'ha' ? 'Gidan Waƙa na AI' : 'AI Music & Gospel Studio'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hausa Gospel · Afro · Makossa · Highlife · Lyria
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Genre / Style
              </label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="Hausa Gospel">Hausa Gospel</option>
                <option value="Afro Gospel">Afro Gospel</option>
                <option value="Makossa">Makossa</option>
                <option value="Highlife">Highlife</option>
                <option value="Contemporary Worship">Contemporary Worship</option>
                <option value="Afrobeats">Afrobeats</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Lyric Language
              </label>
              <select
                value={songLanguage}
                onChange={(e) => setSongLanguage(e.target.value as 'ha' | 'en' | 'bilingual')}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="ha">Hausa</option>
                <option value="bilingual">Hausa & English</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tempo
              </label>
              <input
                type="text"
                value={tempo}
                onChange={(e) => setTempo(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Mood
              </label>
              <input
                type="text"
                value={mood}
                onChange={(e) => setMood(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Song Theme / Message
            </label>
            <textarea
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              rows={4}
              required
              placeholder="Write a joyful Hausa gospel song of thanksgiving and grace with bright Highlife guitar voicings..."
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
            disabled={loadingCompose}
            className="w-full min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loadingCompose ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>Compose Lyrics, Chords & Mix Guide</span>
          </button>
        </form>

        {/* Saved Songs */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
            Saved Song Blueprints
          </h3>
          {savedSongs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No saved compositions yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {savedSongs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setComposition(item.metadataJson as unknown as MusicComposition)
                  }
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
                >
                  <div className="font-medium text-slate-900 dark:text-white truncate">
                    {item.name}
                  </div>
                  <div className="text-[11px] text-slate-500">{item.description}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Right Workspace */}
      <section className="lg:col-span-8 space-y-5">
        {/* Real Lyria Audio Generator */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Disc3 className="w-5 h-5 text-amber-500" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Lyria Audio Synthesis
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Streams real MP3 audio using Lyria 3 (requires billing-enabled GEMINI_API_KEY)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Lyria duration mode"
                value={audioModel}
                onChange={(e) => setAudioModel(e.target.value as 'clip' | 'pro')}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="clip">Lyria Clip (30s)</option>
                <option value="pro">Lyria Pro (Full)</option>
              </select>
              <button
                type="button"
                disabled={loadingAudio || (!composition && !theme.trim())}
                onClick={() => void handleGenerateAudio()}
                className="min-h-[38px] px-4 rounded-lg bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {loadingAudio ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Generate Audio</span>
              </button>
            </div>
          </div>

          {audioError && (
            <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              {audioError}
            </div>
          )}

          {audioUrl && (
            <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <audio controls src={audioUrl} className="flex-1 min-w-[220px]" />
              <a
                href={audioUrl}
                download={`${composition?.title || 'gcreative-track'}.mp3`}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Download MP3
              </a>
            </div>
          )}
        </div>

        {/* Composition Sheet */}
        {composition ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-bold font-display text-slate-900 dark:text-white">
                    {composition.title}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {composition.style} · {composition.tempoBpm} · Key: {composition.keySignature}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveSong()}
                  disabled={saving}
                  className="min-h-[38px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save Song</span>
                </button>
              </div>

              {statusMsg && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
                  {statusMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Lyrics
                  </h4>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-sm leading-relaxed whitespace-pre-wrap max-h-[380px] overflow-y-auto">
                    {composition.lyrics}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Chord Progressions & Theory
                    </h4>
                    <div className="space-y-2">
                      {composition.chordProgression.map((c, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs"
                        >
                          <div className="font-semibold text-amber-600 dark:text-amber-400">
                            {c.section} · <span className="font-mono">{c.chords}</span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-300 mt-1">
                            {c.voicingNotes}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Production & Instrumentation Prompt
                    </h4>
                    <p className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                      {composition.productionPrompt}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Sliders className="w-4 h-4 text-amber-500" />
                <span>Vocal Mixing & Mastering Chain</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {composition.mixingMasteringGuide.map((step, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-xs space-y-1.5"
                  >
                    <div className="font-semibold text-slate-900 dark:text-white">{step.stage}</div>
                    <div className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                      {step.settings}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      {step.guidance}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-10 text-center space-y-3 text-slate-500 dark:text-slate-400">
            <Music className="w-10 h-10 mx-auto opacity-40" />
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Compose full song blueprints in Hausa or English
            </div>
            <p className="text-xs max-w-md mx-auto">
              Generate structured lyrics, chord voicings, DAW production prompts, vocal mixing settings, and Lyria audio clips.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
