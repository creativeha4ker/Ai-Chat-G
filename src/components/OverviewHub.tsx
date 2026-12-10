import { useState } from 'react';
import {
  ArrowRight,
  Code2,
  Film,
  Image as ImageIcon,
  MessageSquare,
  Music,
  ShieldCheck,
} from 'lucide-react';
import { getStrings } from '../lib/i18n.ts';
import type { AppLanguage, QuotaInfo, StudioId, UserProfile } from '../types.ts';

interface OverviewHubProps {
  language: AppLanguage;
  user: UserProfile | null;
  quota: QuotaInfo | null;
  onSelectStudio: (studio: StudioId) => void;
  onOpenAuth: () => void;
}

export function OverviewHub({
  language,
  user,
  quota,
  onSelectStudio,
  onOpenAuth,
}: OverviewHubProps) {
  const s = getStrings(language);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [portraitImgFailed, setPortraitImgFailed] = useState(false);
  const [musicImgFailed, setMusicImgFailed] = useState(false);

  const studios: Array<{
    id: StudioId;
    title: string;
    titleHa: string;
    meta: string;
    description: string;
    descriptionHa: string;
    icon: typeof MessageSquare;
  }> = [
    {
      id: 'chat',
      title: '01. Bilingual AI Chat',
      titleHa: '01. Tattaunawar AI (Hausa / Turanci)',
      meta: 'Streaming SSE · Voice & Documents',
      description:
        'Real-time Gemini conversations in Hausa and English with audio transcription, speech synthesis, image/document analysis, and saved history.',
      descriptionHa:
        'Tattaunawa kai tsaye da harshen Hausa ko Turanci tare da fassarar murya, karatu, binciken hotuna da takardu, da adana tarihi.',
      icon: MessageSquare,
    },
    {
      id: 'photo',
      title: '02. AI Photo Studio',
      titleHa: '02. Gidan Hoto na AI',
      meta: 'Generation · Portrait Identity · 4K Upscale',
      description:
        'Text-to-image, photo editing, transparent background removal, HD upscaling, flyers, logos, and identity-preserving portrait enhancement.',
      descriptionHa:
        'Ƙirƙirar hotuna, gyaran fuska ba tare da sauya kamanni ba, cire bango, haɓaka inganci zuwa 4K, da zane-zanen tambari.',
      icon: ImageIcon,
    },
    {
      id: 'code',
      title: '03. AI Coding Studio',
      titleHa: '03. Gidan Rubuta Lamba',
      meta: 'Multi-File Editor · Live Sandbox · ZIP & GitHub',
      description:
        'Build HTML, CSS, JavaScript, Python, PHP, and React projects with live preview, debugging, ZIP export, and GitHub repository pushes.',
      descriptionHa:
        'Gina shafukan yanar gizo da manhajoji cikin HTML, CSS, JavaScript, Python, PHP, da React tare da gwaji kai tsaye da tura wa GitHub.',
      icon: Code2,
    },
    {
      id: 'music',
      title: '04. AI Music Studio',
      titleHa: '04. Gidan Waƙa na AI',
      meta: 'Hausa Gospel · Afro & Highlife · Lyria Audio',
      description:
        'Compose Hausa gospel and English lyrics, chord progressions, DAW production prompts, vocal mixing guides, and Lyria audio tracks.',
      descriptionHa:
        'Rubuta waƙoƙin Hausa gospel da na zamani, sautin kida, shawarar gyaran murya, da haɗa sautin waƙa da Lyria.',
      icon: Music,
    },
    {
      id: 'video',
      title: '05. AI Video Studio',
      titleHa: '05. Gidan Bidiyo na AI',
      meta: 'Scripts · Storyboards · Omni Flash Video',
      description:
        'Scene-by-scene scripts, character consistency bibles, YouTube and TikTok hooks, plus text-to-video and image-to-video rendering.',
      descriptionHa:
        'Shirya rubutun bidiyo, zayyana fage-fage, kiyaye kamannin taurari, da fitar da bidiyo don YouTube da TikTok.',
      icon: Film,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-10">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between gap-6 py-2">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>G-Creative AI</span>
              <span aria-hidden="true">·</span>
              <span>{s.developerTag}</span>
              <span aria-hidden="true">·</span>
              <span>com.gcreative.ai</span>
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.15] text-balance">
              {s.heroHeadline}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {s.heroSubhead}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => (user ? onSelectStudio('chat') : onOpenAuth())}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <span>{user ? s.startChat : s.signIn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectStudio('code')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {s.exploreStudios}
            </button>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="h-full min-h-[240px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 relative">
            {!heroImgFailed ? (
              <img
                src="/src/assets/images/studio_hero_backdrop_1796927300994.jpg"
                alt="G-Creative AI multimedia production workspace"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-slate-900 to-slate-800 text-slate-300">
                <Film className="w-8 h-8 mb-2 text-amber-500" />
                <span className="text-sm font-medium">G-Creative AI Production Suite</span>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white">
              <div className="text-xs text-slate-300">
                Cloud SQL PostgreSQL · Bilingual EN/HA
              </div>
              <div className="text-sm font-semibold mt-0.5">
                {user
                  ? `${user.displayName} · ${user.plan.toUpperCase()} Plan`
                  : 'Sign in to sync projects and history'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Compact Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Studios</div>
          <div className="text-2xl font-bold font-display tabular-nums mt-1 text-slate-900 dark:text-white">
            5
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Chat · Photo · Code · Music · Video
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822]">
          <div className="text-xs text-slate-500 dark:text-slate-400">{s.dailyQuota}</div>
          <div className="text-2xl font-bold font-display tabular-nums mt-1 text-slate-900 dark:text-white">
            {quota ? `${quota.usedToday} / ${quota.limit}` : '— / 40'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {user ? `${user.plan} tier` : 'Sign in to track usage'}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Languages</div>
          <div className="text-2xl font-bold font-display mt-1 text-slate-900 dark:text-white">
            EN / HA
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            English & Hausa voice + text
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Database & Auth</div>
          <div className="text-2xl font-bold font-display mt-1 text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
            <ShieldCheck className="w-5 h-5" />
            <span>Active</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            PostgreSQL · Per-user isolation
          </div>
        </div>
      </section>

      {/* Studio Directory */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            {language === 'ha' ? 'Dakunan Aikin AI' : 'Creative & Developer Studios'}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ha' ? 'Zaɓi ɗakin aiki' : 'Select any studio to launch'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {studios.map((studio) => {
            const Icon = studio.icon;
            return (
              <button
                key={studio.id}
                type="button"
                onClick={() => onSelectStudio(studio.id)}
                className="text-left p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] hover:border-amber-500/60 dark:hover:border-amber-500/50 transition-colors flex flex-col justify-between gap-4 group"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center text-amber-600 dark:text-amber-400">
                      <Icon className="w-5 h-5" />
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-500 transition-colors" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {language === 'ha' ? studio.titleHa : studio.title}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {studio.meta}
                    </div>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {language === 'ha' ? studio.descriptionHa : studio.description}
                  </p>
                </div>
              </button>
            );
          })}

          {/* Editorial Media Reference Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] overflow-hidden grid grid-cols-2">
            <button
              type="button"
              onClick={() => onSelectStudio('photo')}
              className="relative min-h-[180px] group overflow-hidden text-left"
            >
              {!portraitImgFailed ? (
                <img
                  src="/src/assets/images/photo_studio_sample_1796927300200.jpg"
                  alt="Editorial studio portrait example"
                  referrerPolicy="no-referrer"
                  onError={() => setPortraitImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-slate-400">
                  <ImageIcon className="w-6 h-6" />
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent text-white">
                <div className="text-xs font-medium">Photo Studio</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onSelectStudio('music')}
              className="relative min-h-[180px] group overflow-hidden text-left border-l border-slate-200 dark:border-slate-800"
            >
              {!musicImgFailed ? (
                <img
                  src="/src/assets/images/music_studio_cover_1796927301313.jpg"
                  alt="Minimalist album cover design"
                  referrerPolicy="no-referrer"
                  onError={() => setMusicImgFailed(true)}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-slate-400">
                  <Music className="w-6 h-6" />
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent text-white">
                <div className="text-xs font-medium">Music Studio</div>
              </div>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
