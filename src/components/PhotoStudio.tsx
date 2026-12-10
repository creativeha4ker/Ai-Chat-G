import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Download,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { AppLanguage, GeneratedImageItem, UserProfile } from '../types.ts';

interface PhotoStudioProps {
  user: UserProfile | null;
  language: AppLanguage;
  onRequireAuth: () => void;
  onQuotaUsed: () => void;
}

type PhotoMode =
  | 'generate'
  | 'edit'
  | 'remove_bg'
  | 'upscale'
  | 'portrait'
  | 'poster'
  | 'logo';

export function PhotoStudio({
  user,
  language,
  onRequireAuth,
  onQuotaUsed,
}: PhotoStudioProps) {
  const [mode, setMode] = useState<PhotoMode>('generate');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [resolution, setResolution] = useState<'1K' | '2K' | '4K'>('1K');
  const [model, setModel] = useState<'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3'>(
    'gemini-3.1-flash-lite-image'
  );
  const [sourceImage, setSourceImage] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl: string;
  } | null>(null);
  const [gallery, setGallery] = useState<GeneratedImageItem[]>([]);
  const [activeImage, setActiveImage] = useState<GeneratedImageItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!user) {
      setGallery([]);
      setActiveImage(null);
      return;
    }
    void loadGallery();
  }, [user?.id]);

  const loadGallery = async () => {
    setLoadingGallery(true);
    try {
      const data = await apiJson<{ images: GeneratedImageItem[] }>('/api/photo/history');
      setGallery(data.images);
      if (data.images.length > 0 && !activeImage) {
        setActiveImage(data.images[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load generated images.');
    } finally {
      setLoadingGallery(false);
    }
  };

  const handleUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Uploaded image must be smaller than 10 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setSourceImage({
        name: file.name,
        mimeType: file.type || 'image/png',
        base64,
        previewUrl: dataUrl,
      });
      setError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiJson<{ image: GeneratedImageItem }>('/api/photo/process', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          prompt,
          aspectRatio,
          resolution,
          model,
          sourceImageBase64: sourceImage?.base64,
          sourceImageMime: sourceImage?.mimeType,
        }),
      });
      setActiveImage(data.image);
      setGallery((prev) => [data.image, ...prev]);
      onQuotaUsed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiJson(`/api/photo/${id}`, { method: 'DELETE' });
      const next = gallery.filter((img) => img.id !== id);
      setGallery(next);
      if (activeImage?.id === id) {
        setActiveImage(next[0] ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete image.');
    }
  };

  const handleDownload = (img: GeneratedImageItem) => {
    const link = document.createElement('a');
    link.href = img.imageDataUrl;
    link.download = `gcreative-${img.mode}-${img.id}.png`;
    link.click();
  };

  const modes: Array<{ id: PhotoMode; label: string; labelHa: string }> = [
    { id: 'generate', label: 'Text to Image', labelHa: 'Rubutu zuwa Hoto' },
    { id: 'edit', label: 'Photo Edit', labelHa: 'Gyaran Hoto' },
    { id: 'portrait', label: 'Portrait Identity', labelHa: 'Gyaran Fuska' },
    { id: 'remove_bg', label: 'Remove Background', labelHa: 'Cire Bango' },
    { id: 'upscale', label: 'HD Upscale', labelHa: 'Ƙara Inganci' },
    { id: 'poster', label: 'Poster & Album', labelHa: 'Fosta da Murfi' },
    { id: 'logo', label: 'Logo & Brand', labelHa: 'Tambari' },
  ];

  const needsSource = ['edit', 'remove_bg', 'upscale', 'portrait'].includes(mode);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Controls Column */}
      <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            {language === 'ha' ? 'Gidan Hoto na AI' : 'AI Photo & Graphic Studio'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Powered by Gemini Image models · Identity-preserving portraits, transparent cutouts & 4K upscaling
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                mode === m.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {language === 'ha' ? m.labelHa : m.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSource && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>
                  {mode === 'portrait'
                    ? 'Reference Portrait (facial identity strictly preserved)'
                    : 'Reference Photo'}
                </span>
                {sourceImage && (
                  <button
                    type="button"
                    onClick={() => setSourceImage(null)}
                    className="text-red-500 hover:underline inline-flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> Clear
                  </button>
                )}
              </div>

              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUpload}
                className="hidden"
              />

              {sourceImage ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 h-40 bg-slate-950">
                  <img
                    src={sourceImage.previewUrl}
                    alt="Uploaded reference"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full h-28 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-500 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 transition-colors"
                >
                  <Upload className="w-5 h-5" />
                  <span>Upload JPG, PNG, or WebP photo (max 10 MB)</span>
                </button>
              )}
            </div>
          )}

          {mode !== 'upscale' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {mode === 'remove_bg'
                  ? 'Optional background replacement or cutout instructions'
                  : 'Prompt'}
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                required={mode !== 'remove_bg'}
                placeholder={
                  mode === 'portrait'
                    ? 'Place subject in a warm editorial studio with tailored charcoal suit and soft rim lighting...'
                    : mode === 'poster'
                      ? 'Gospel Worship Night concert flyer in Abuja, bold serif title, deep midnight and brushed gold...'
                      : 'Describe scene, subject, lighting, composition, and style...'
                }
                className="w-full rounded-xl p-3 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Aspect
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
                disabled={mode === 'upscale'}
                className="w-full h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="1:1">1:1 Square</option>
                <option value="4:3">4:3 Standard</option>
                <option value="3:4">3:4 Poster</option>
                <option value="16:9">16:9 Wide</option>
                <option value="9:16">9:16 Story</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quality
              </label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as '1K' | '2K' | '4K')}
                className="w-full h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="1K">1K</option>
                <option value="2K">2K HD</option>
                <option value="4K">4K Ultra</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Model
              </label>
              <select
                value={model}
                onChange={(e) =>
                  setModel(
                    e.target.value as 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3'
                  )
                }
                className="w-full h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="gemini-3.1-flash-lite-image">Flash Image</option>
                <option value="gemini-nano-banana-3">Nano Banana 3</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Processing with Gemini Image...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{mode === 'upscale' ? 'Upscale Image' : 'Generate Image'}</span>
              </>
            )}
          </button>
        </form>
      </section>

      {/* Output & Saved Gallery */}
      <section className="lg:col-span-7 space-y-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5">
          {activeImage ? (
            <div className="space-y-4">
              <div className="rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center min-h-[320px] max-h-[520px]">
                <img
                  src={activeImage.imageDataUrl}
                  alt={activeImage.prompt}
                  className="max-h-[500px] w-auto object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <span>{activeImage.mode}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activeImage.aspectRatio}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activeImage.resolution}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activeImage.modelUsed}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownload(activeImage)}
                    className="min-h-[38px] px-4 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PNG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(activeImage.id)}
                    aria-label="Delete generated image"
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-500 text-xs inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{activeImage.prompt}</p>
            </div>
          ) : (
            <div className="min-h-[340px] flex flex-col items-center justify-center text-center space-y-3 text-slate-500 dark:text-slate-400">
              <ImageIcon className="w-10 h-10 opacity-40" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No image generated yet
              </div>
              <p className="text-xs max-w-sm">
                Select a mode, enter a prompt or upload a reference photo, and generate real studio outputs saved to your account.
              </p>
            </div>
          )}
        </div>

        {/* History Strip */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Studio History
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">{gallery.length} assets</span>
          </div>
          {loadingGallery ? (
            <div className="py-6 flex items-center justify-center text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading images...</span>
            </div>
          ) : gallery.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Your generated and edited photos will appear here.
            </p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {gallery.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveImage(item)}
                  className={`aspect-square rounded-xl overflow-hidden border transition-colors ${
                    activeImage?.id === item.id
                      ? 'border-amber-500 ring-2 ring-amber-500/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <img
                    src={item.imageDataUrl}
                    alt={item.prompt}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
