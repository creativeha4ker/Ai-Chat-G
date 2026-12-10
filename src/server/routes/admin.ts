import crypto from 'node:crypto';
import { Router } from 'express';
import { count, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  conversations,
  errorLogs,
  generatedImages,
  passwordResetTokens,
  projects,
  usageRecords,
  users,
} from '../../db/schema.ts';
import {
  getDailyPlanLimit,
  requireAdmin,
  requireAuth,
  toPublicUser,
  type AuthRequest,
} from '../auth.ts';
import { isGeminiConfigured } from '../gemini.ts';

const router = Router();

// Billing & subscription status (honest readiness checks)
router.get('/billing/status', requireAuth, (req: AuthRequest, res) => {
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const paystackConfigured = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());

  res.json({
    currentPlan: req.authUser!.plan,
    subscriptionStatus: req.authUser!.subscriptionStatus,
    dailyLimit: getDailyPlanLimit(req.authUser!),
    providers: {
      stripe: stripeConfigured,
      paystack: paystackConfigured,
    },
    paymentsActive: stripeConfigured || paystackConfigured,
    plans: [
      {
        id: 'free',
        name: 'Starter Free',
        priceDisplay: '$0 / month',
        dailyRequests: 40,
        features: [
          'Bilingual AI Chat (English & Hausa)',
          'Voice transcription & speech synthesis',
          'Coding Studio & live HTML sandbox',
          'Music lyrics, chords & video scripts',
        ],
      },
      {
        id: 'premium',
        name: 'Creator Pro',
        priceDisplay: '$19 / month',
        dailyRequests: 500,
        features: [
          '500 daily AI studio actions',
          'Priority HD Photo Studio & 4K upscaling',
          'Full-length Lyria audio & Omni video workflows',
          'Multi-file GitHub push & cloud archive',
        ],
      },
    ],
  });
});

router.post('/billing/checkout', requireAuth, (req: AuthRequest, res) => {
  const { provider, targetPlan } = req.body as {
    provider?: 'stripe' | 'paystack';
    targetPlan?: 'premium';
  };

  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const paystackConfigured = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());

  if (provider === 'stripe' && !stripeConfigured) {
    res.status(503).json({
      error:
        'Stripe payments are not activated yet. Add STRIPE_SECRET_KEY and complete merchant approval before enabling live billing.',
    });
    return;
  }

  if (provider === 'paystack' && !paystackConfigured) {
    res.status(503).json({
      error:
        'Paystack payments are not activated yet. Add PAYSTACK_SECRET_KEY and complete merchant approval before enabling live billing.',
    });
    return;
  }

  if (!stripeConfigured && !paystackConfigured) {
    res.status(503).json({
      error:
        `Payment gateway is awaiting merchant credentials (STRIPE_SECRET_KEY or PAYSTACK_SECRET_KEY) for ${targetPlan || 'premium'} upgrade. Real billing will not be simulated.`,
    });
    return;
  }

  res.status(501).json({
    error: 'Checkout session requires webhook verification endpoint configuration.',
  });
});

// ========================
// ADMIN DASHBOARD ROUTES
// ========================
router.get('/admin/overview', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const [[userCount], [convCount], [imageCount], [projectCount], [usageCount], [errorCount]] =
      await Promise.all([
        db.select({ count: count() }).from(users),
        db.select({ count: count() }).from(conversations),
        db.select({ count: count() }).from(generatedImages),
        db.select({ count: count() }).from(projects),
        db.select({ count: count() }).from(usageRecords),
        db.select({ count: count() }).from(errorLogs),
      ]);

    const studioBreakdown = await db
      .select({
        studio: usageRecords.studio,
        total: count(),
        avgLatencyMs: sql<number>`coalesce(round(avg(${usageRecords.latencyMs})), 0)::int`,
      })
      .from(usageRecords)
      .groupBy(usageRecords.studio);

    const recentErrors = await db
      .select()
      .from(errorLogs)
      .orderBy(desc(errorLogs.createdAt))
      .limit(25);

    const recentUsage = await db
      .select()
      .from(usageRecords)
      .orderBy(desc(usageRecords.createdAt))
      .limit(25);

    res.json({
      totals: {
        users: userCount.count,
        conversations: convCount.count,
        generatedImages: imageCount.count,
        projects: projectCount.count,
        apiActions: usageCount.count,
        errors: errorCount.count,
      },
      studioBreakdown,
      recentErrors,
      recentUsage,
      services: {
        geminiApiConfigured: isGeminiConfigured(),
        cloudSqlConnected: true,
        firebaseAuthConfigured: true,
        githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
        paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
        smtpConfigured: Boolean(process.env.SMTP_HOST?.trim()),
      },
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

router.get('/admin/users', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);
    res.json({ users: rows.map(toPublicUser) });
  } catch (error) {
    console.error('Admin list users error:', error);
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

router.patch('/admin/users/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const { role, plan, subscriptionStatus, dailyQuotaOverride } = req.body as {
      role?: 'user' | 'admin';
      plan?: 'free' | 'premium';
      subscriptionStatus?: 'active' | 'suspended' | 'pending_payment';
      dailyQuotaOverride?: number | null;
    };

    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (role === 'user' || role === 'admin') updates.role = role;
    if (plan === 'free' || plan === 'premium') updates.plan = plan;
    if (
      subscriptionStatus === 'active' ||
      subscriptionStatus === 'suspended' ||
      subscriptionStatus === 'pending_payment'
    ) {
      updates.subscriptionStatus = subscriptionStatus;
    }
    if (dailyQuotaOverride === null) {
      updates.dailyQuotaOverride = null;
    } else if (typeof dailyQuotaOverride === 'number' && dailyQuotaOverride > 0) {
      updates.dailyQuotaOverride = Math.min(10000, Math.floor(dailyQuotaOverride));
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: toPublicUser(updated) });
  } catch (error) {
    console.error('Admin update user error:', error);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

router.post('/admin/users/:id/reset-token', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await db.insert(passwordResetTokens).values({
      userId: id,
      tokenHash,
      expiresAt,
    });

    res.json({
      resetToken: rawToken,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('Admin generate reset token error:', error);
    res.status(500).json({ error: 'Failed to generate password reset token.' });
  }
});

export default router;
