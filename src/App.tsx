import { useCallback, useEffect, useState } from 'react';
import {
  Code2,
  CreditCard,
  Film,
  Home,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Moon,
  Music,
  Shield,
  Sun,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { AccountAndPlans } from './components/AccountAndPlans.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthGateModal } from './components/AuthGateModal.tsx';
import { ChatStudio } from './components/ChatStudio.tsx';
import { CodingStudio } from './components/CodingStudio.tsx';
import { MusicStudio } from './components/MusicStudio.tsx';
import { OverviewHub } from './components/OverviewHub.tsx';
import { PhotoStudio } from './components/PhotoStudio.tsx';
import { VideoStudio } from './components/VideoStudio.tsx';
import { apiJson } from './lib/api.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import { getStrings } from './lib/i18n.ts';
import type {
  AppLanguage,
  QuotaInfo,
  StudioId,
  UserProfile,
  UserSettings,
} from './types.ts';

export default function App() {
  const [activeStudio, setActiveStudio] = useState<StudioId>('home');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [language, setLanguage] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem('gc_lang');
    return saved === 'ha' ? 'ha' : 'en';
  });
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('gc_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const s = getStrings(language);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('gc_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('gc_lang', language);
  }, [language]);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiJson<{
        authenticated: boolean;
        user: UserProfile | null;
        settings: UserSettings | null;
        quota: QuotaInfo | null;
      }>('/api/auth/session');

      if (data.authenticated && data.user) {
        setUser(data.user);
        setSettings(data.settings);
        setQuota(data.quota);
        if (data.settings?.language === 'en' || data.settings?.language === 'ha') {
          setLanguage(data.settings.language);
        }
        if (data.settings?.theme === 'dark' || data.settings?.theme === 'light') {
          setTheme(data.settings.theme);
        }
      } else {
        setUser(null);
        setSettings(null);
        setQuota(null);
      }
    } catch {
      // Remain unauthenticated if session check fails
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, () => {
      void refreshSession();
    });
    return () => unsub();
  }, [refreshSession]);

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      await apiJson('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  };

  const handleToggleLanguage = async (nextLang: AppLanguage) => {
    setLanguage(nextLang);
    if (user) {
      await apiJson('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({ language: nextLang }),
      }).catch(() => {});
    }
  };

  const handleSignOut = async () => {
    await signOutFirebase().catch(() => {});
    await apiJson('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setSettings(null);
    setQuota(null);
    setActiveStudio('home');
  };

  const navItems: Array<{ id: StudioId; label: string; icon: typeof Home; adminOnly?: boolean }> = [
    { id: 'home', label: s.navHome, icon: Home },
    { id: 'chat', label: s.navChat, icon: MessageSquare },
    { id: 'photo', label: s.navPhoto, icon: ImageIcon },
    { id: 'code', label: s.navCode, icon: Code2 },
    { id: 'music', label: s.navMusic, icon: Music },
    { id: 'video', label: s.navVideo, icon: Film },
    { id: 'account', label: s.navAccount, icon: CreditCard },
    ...(user?.role === 'admin'
      ? [{ id: 'admin' as StudioId, label: s.navAdmin, icon: Shield, adminOnly: true }]
      : []),
  ];

  const mobileBottomItems = navItems.slice(0, 5);

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10141D] z-30">
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800/90 flex items-center gap-3">
          <img
            src="/src/assets/images/gcreative_brand_emblem_1796927301266.jpg"
            alt="G-Creative AI logo"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover bg-slate-900 shrink-0"
          />
          <span className="font-display font-bold text-base tracking-tight whitespace-nowrap">
            G-Creative AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeStudio === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveStudio(item.id)}
                className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center gap-3 text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-amber-600/12 text-amber-700 dark:text-amber-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Controls */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => void handleToggleLanguage('en')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                  language === 'en'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => void handleToggleLanguage('ha')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                  language === 'ha'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                HA
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              aria-label="Toggle color theme"
              className="min-w-[36px] min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          {user ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveStudio('account')}
                className="text-left min-w-0 flex-1"
              >
                <div className="text-xs font-semibold truncate text-slate-900 dark:text-white">
                  {user.displayName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {user.plan} · {quota ? `${quota.usedToday}/${quota.limit}` : '0/40'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={s.signOut}
                aria-label={s.signOut}
                className="min-w-[36px] min-h-[36px] rounded-lg text-slate-500 hover:text-red-500 flex items-center justify-center"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full min-h-[40px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
            >
              {s.signIn}
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-0">
        {/* Top Bar (Compact 3-zone header) */}
        <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-[#0B0E14]/90 backdrop-blur-md flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 lg:hidden shrink-0">
            <img
              src="/src/assets/images/gcreative_brand_emblem_1796927301266.jpg"
              alt="G-Creative AI"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-md object-cover"
            />
            <span className="font-display font-bold text-sm whitespace-nowrap">
              G-Creative AI
            </span>
          </div>

          <div className="hidden lg:block text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {navItems.find((n) => n.id === activeStudio)?.label}
          </div>

          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleLanguage(language === 'en' ? 'ha' : 'en')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              {language.toUpperCase()}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleTheme()}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setActiveStudio('account')}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium whitespace-nowrap hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {user.displayName}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium whitespace-nowrap"
              >
                {s.signIn}
              </button>
            )}
          </div>
        </header>

        {/* Active Studio Content */}
        <main className="flex-1">
          {activeStudio === 'home' && (
            <OverviewHub
              language={language}
              user={user}
              quota={quota}
              onSelectStudio={setActiveStudio}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeStudio === 'chat' && (
            <ChatStudio
              user={user}
              language={language}
              preferredVoice={settings?.preferredVoice || 'Kore'}
              onRequireAuth={() => setAuthModalOpen(true)}
              onQuotaUsed={() => void refreshSession()}
            />
          )}

          {activeStudio === 'photo' && (
            <PhotoStudio
              user={user}
              language={language}
              onRequireAuth={() => setAuthModalOpen(true)}
              onQuotaUsed={() => void refreshSession()}
            />
          )}

          {activeStudio === 'code' && (
            <CodingStudio
              user={user}
              language={language}
              onRequireAuth={() => setAuthModalOpen(true)}
              onQuotaUsed={() => void refreshSession()}
            />
          )}

          {activeStudio === 'music' && (
            <MusicStudio
              user={user}
              language={language}
              onRequireAuth={() => setAuthModalOpen(true)}
              onQuotaUsed={() => void refreshSession()}
            />
          )}

          {activeStudio === 'video' && (
            <VideoStudio
              user={user}
              language={language}
              onRequireAuth={() => setAuthModalOpen(true)}
              onQuotaUsed={() => void refreshSession()}
            />
          )}

          {activeStudio === 'account' && (
            <AccountAndPlans
              user={user}
              settings={settings}
              quota={quota}
              language={language}
              onRequireAuth={() => setAuthModalOpen(true)}
              onProfileUpdated={setUser}
              onSettingsUpdated={setSettings}
            />
          )}

          {activeStudio === 'admin' && <AdminDashboard user={user} />}
        </main>
      </div>

      {/* Mobile & Android Bottom Navigation */}
      <nav
        aria-label="Mobile studio navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-[#10141D]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = activeStudio === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveStudio(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                active
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <AuthGateModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        language={language}
        onAuthenticated={(payload) => {
          setUser(payload.user);
          setSettings(payload.settings);
          setQuota(payload.quota);
          setAuthModalOpen(false);
        }}
      />
    </div>
  );
}
