import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, KeyRound, Loader2, Save, ShieldAlert, User } from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { AppLanguage, QuotaInfo, UserProfile, UserSettings } from '../types.ts';

interface AccountAndPlansProps {
  user: UserProfile | null;
  settings: UserSettings | null;
  quota: QuotaInfo | null;
  language: AppLanguage;
  onRequireAuth: () => void;
  onProfileUpdated: (user: UserProfile) => void;
  onSettingsUpdated: (settings: UserSettings) => void;
}

interface BillingStatus {
  currentPlan: string;
  subscriptionStatus: string;
  dailyLimit: number;
  providers: { stripe: boolean; paystack: boolean };
  paymentsActive: boolean;
  plans: Array<{
    id: string;
    name: string;
    priceDisplay: string;
    dailyRequests: number;
    features: string[];
  }>;
}

export function AccountAndPlans({
  user,
  settings,
  quota,
  language,
  onRequireAuth,
  onProfileUpdated,
  onSettingsUpdated,
}: AccountAndPlansProps) {
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [preferredVoice, setPreferredVoice] = useState(settings?.preferredVoice || 'Kore');
  const [githubUsername, setGithubUsername] = useState(settings?.githubUsername || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(user?.displayName || '');
    setPreferredVoice(settings?.preferredVoice || 'Kore');
    setGithubUsername(settings?.githubUsername || '');
    if (user) {
      void apiJson<BillingStatus>('/api/billing/status')
        .then(setBilling)
        .catch(() => {});
    }
  }, [user, settings]);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <User className="w-10 h-10 mx-auto text-amber-500" />
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Sign in to manage your account & plans
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure your profile, bilingual defaults, voice preferences, and subscription tier.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setMessage(null);
    try {
      const pRes = await apiJson<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName }),
      });
      const sRes = await apiJson<{ settings: UserSettings }>('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({ preferredVoice, githubUsername }),
      });
      onProfileUpdated(pRes.user);
      onSettingsUpdated(sRes.settings);
      setMessage('Profile and preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    setError(null);
    setMessage(null);
    try {
      await apiJson('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleUpgrade = async (provider: 'stripe' | 'paystack') => {
    setCheckoutError(null);
    try {
      await apiJson('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ provider, targetPlan: 'premium' }),
      });
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : 'Payment provider is not configured.'
      );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {message && (
        <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile & Preferences */}
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <User className="w-5 h-5 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {language === 'ha' ? 'Bayanin Asusu' : 'Profile & Studio Preferences'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {user.email} · Role: {user.role} · Provider: {user.authProvider}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Display Name
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Speech Output Voice
              </label>
              <select
                value={preferredVoice}
                onChange={(e) => setPreferredVoice(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
              >
                <option value="Kore">Kore (Warm Studio)</option>
                <option value="Puck">Puck (Bright)</option>
                <option value="Charon">Charon (Deep)</option>
                <option value="Fenrir">Fenrir (Crisp)</option>
                <option value="Zephyr">Zephyr (Calm)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                GitHub Handle
              </label>
              <input
                type="text"
                value={githubUsername}
                onChange={(e) => setGithubUsername(e.target.value)}
                placeholder="username"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[42px] px-5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-2"
          >
            {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save Profile</span>
          </button>
        </form>

        {/* Security / Password */}
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Account Security
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily usage today: {quota ? `${quota.usedToday} / ${quota.limit}` : '0 / 40'} actions
              </p>
            </div>
          </div>

          {user.authProvider === 'password' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {user.authProvider === 'password'
                ? 'New Password (8+ characters)'
                : 'Set Optional Email Password (8+ characters)'}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            className="min-h-[42px] px-5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-medium inline-flex items-center gap-2"
          >
            {savingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Update Password</span>
          </button>
        </form>
      </div>

      {/* Plans & Billing Readiness */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Subscription Plans & Billing Integration
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Current plan: {user.plan.toUpperCase()} · Status: {user.subscriptionStatus}
              </p>
            </div>
          </div>
          {billing && !billing.paymentsActive && (
            <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
              <ShieldAlert className="w-4 h-4" />
              <span>Awaiting merchant credentials (STRIPE_SECRET_KEY / PAYSTACK_SECRET_KEY)</span>
            </div>
          )}
        </div>

        {checkoutError && (
          <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
            {checkoutError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {(billing?.plans || []).map((plan) => {
            const isCurrent = user.plan === plan.id;
            return (
              <div
                key={plan.id}
                className={`p-5 rounded-2xl border space-y-4 ${
                  isCurrent
                    ? 'border-amber-500/70 bg-amber-500/5'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {plan.name}
                    </h3>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Up to {plan.dailyRequests} daily actions
                    </div>
                  </div>
                  <div className="text-lg font-bold font-display tabular-nums text-slate-900 dark:text-white">
                    {plan.priceDisplay}
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {plan.features.map((feat) => (
                    <li key={feat}>· {feat}</li>
                  ))}
                </ul>

                {plan.id === 'premium' && !isCurrent && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleUpgrade('stripe')}
                      className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
                    >
                      Upgrade via Stripe
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpgrade('paystack')}
                      className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium"
                    >
                      Upgrade via Paystack
                    </button>
                  </div>
                )}

                {isCurrent && (
                  <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Active on your account
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
