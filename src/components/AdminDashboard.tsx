import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Key,
  Loader2,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';

interface AdminDashboardProps {
  user: UserProfile | null;
}

interface AdminOverview {
  totals: {
    users: number;
    conversations: number;
    generatedImages: number;
    projects: number;
    apiActions: number;
    errors: number;
  };
  studioBreakdown: Array<{
    studio: string;
    total: number;
    avgLatencyMs: number;
  }>;
  recentErrors: Array<{
    id: number;
    studio: string;
    endpoint: string;
    statusCode: number;
    message: string;
    createdAt: string;
  }>;
  services: {
    geminiApiConfigured: boolean;
    cloudSqlConnected: boolean;
    firebaseAuthConfigured: boolean;
    githubTokenConfigured: boolean;
    stripeConfigured: boolean;
    paystackConfigured: boolean;
    smtpConfigured: boolean;
  };
}

export function AdminDashboard({ user }: AdminDashboardProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadAll();
    } else {
      setLoading(false);
    }
  }, [user?.id, user?.role]);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, us] = await Promise.all([
        apiJson<AdminOverview>('/api/admin/overview'),
        apiJson<{ users: UserProfile[] }>('/api/admin/users'),
      ]);
      setOverview(ov);
      setUsersList(us.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin metrics.');
    } finally {
      setLoading(false);
    }
  };

  const updateUser = async (
    id: number,
    patch: { role?: string; plan?: string; subscriptionStatus?: string }
  ) => {
    try {
      const res = await apiJson<{ user: UserProfile }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setUsersList((prev) => prev.map((u) => (u.id === id ? res.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'User update failed.');
    }
  };

  const issueResetCode = async (targetUser: UserProfile) => {
    try {
      const res = await apiJson<{ resetToken: string; expiresAt: string }>(
        `/api/admin/users/${targetUser.id}/reset-token`,
        { method: 'POST' }
      );
      setResetResult(
        `One-time reset token for ${targetUser.email}: ${res.resetToken} (expires ${new Date(
          res.expiresAt
        ).toLocaleTimeString()})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue reset token.');
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
        <Shield className="w-10 h-10 mx-auto text-slate-400" />
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Administrator Access Required
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Only platform administrators can inspect user records, service configuration, and error logs.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span>Loading Admin Console...</span>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            G-Creative AI Admin Console
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live PostgreSQL telemetry, service configuration status, user management, and error logs
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {resetResult && (
        <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs font-mono text-amber-800 dark:text-amber-300 break-all">
          {resetResult}
        </div>
      )}

      {/* Totals Grid */}
      {overview && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Users', val: overview.totals.users },
              { label: 'Conversations', val: overview.totals.conversations },
              { label: 'Generated Images', val: overview.totals.generatedImages },
              { label: 'Saved Projects', val: overview.totals.projects },
              { label: 'API Actions', val: overview.totals.apiActions },
              { label: 'Logged Errors', val: overview.totals.errors },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822]"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
                <div className="text-2xl font-bold font-display tabular-nums mt-1 text-slate-900 dark:text-white">
                  {kpi.val}
                </div>
              </div>
            ))}
          </div>

          {/* Service Status & Studio Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Activity className="w-4 h-4 text-amber-500" />
                <span>API & Infrastructure Status</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {[
                  { name: 'Gemini AI Server Key (GEMINI_API_KEY)', ok: overview.services.geminiApiConfigured },
                  { name: 'Cloud SQL PostgreSQL', ok: overview.services.cloudSqlConnected },
                  { name: 'Firebase Google Authentication', ok: overview.services.firebaseAuthConfigured },
                  { name: 'Server GitHub Token (GITHUB_TOKEN)', ok: overview.services.githubTokenConfigured },
                  { name: 'Stripe Secret (STRIPE_SECRET_KEY)', ok: overview.services.stripeConfigured },
                  { name: 'Paystack Secret (PAYSTACK_SECRET_KEY)', ok: overview.services.paystackConfigured },
                  { name: 'SMTP Reset Email (SMTP_HOST)', ok: overview.services.smtpConfigured },
                ].map((svc) => (
                  <div key={svc.name} className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-700 dark:text-slate-300">{svc.name}</span>
                    <span
                      className={`font-medium ${
                        svc.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {svc.ok ? 'Connected' : 'Not Configured'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-3">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Studio Usage Breakdown
              </div>
              {overview.studioBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No usage events recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 font-medium">Studio</th>
                        <th className="py-2 font-medium text-right">Requests</th>
                        <th className="py-2 font-medium text-right">Avg Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {overview.studioBreakdown.map((row) => (
                        <tr key={row.studio}>
                          <td className="py-2.5 font-medium capitalize text-slate-900 dark:text-white">
                            {row.studio}
                          </td>
                          <td className="py-2.5 text-right tabular-nums">{row.total}</td>
                          <td className="py-2.5 text-right tabular-nums">{row.avgLatencyMs} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* User Management */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Users className="w-4 h-4 text-amber-500" />
              <span>User Accounts & Subscription Controls</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 font-medium">User</th>
                    <th className="py-2 font-medium">Provider</th>
                    <th className="py-2 font-medium">Role</th>
                    <th className="py-2 font-medium">Plan</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5">
                        <div className="font-medium text-slate-900 dark:text-white">{u.displayName}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 capitalize">{u.authProvider}</td>
                      <td className="py-2.5">
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          onChange={(e) => void updateUser(u.id, { role: e.target.value })}
                          className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                        >
                          <option value="user">User</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-2.5">
                        <select
                          aria-label={`Plan for ${u.email}`}
                          value={u.plan}
                          onChange={(e) => void updateUser(u.id, { plan: e.target.value })}
                          className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                        >
                          <option value="free">Free</option>
                          <option value="premium">Premium</option>
                        </select>
                      </td>
                      <td className="py-2.5">
                        <select
                          aria-label={`Status for ${u.email}`}
                          value={u.subscriptionStatus}
                          onChange={(e) =>
                            void updateUser(u.id, { subscriptionStatus: e.target.value })
                          }
                          className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                        >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                        </select>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void issueResetCode(u)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Key className="w-3 h-3" />
                          <span>Reset Token</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Error Logs */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>Recent Error Logs</span>
            </div>
            {overview.recentErrors.length === 0 ? (
              <p className="text-xs text-slate-500">No errors logged.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {overview.recentErrors.map((errItem) => (
                  <div
                    key={errItem.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-mono">
                        {errItem.studio} · {errItem.endpoint} · HTTP {errItem.statusCode}
                      </span>
                      <span className="tabular-nums">
                        {new Date(errItem.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-red-600 dark:text-red-300">{errItem.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
