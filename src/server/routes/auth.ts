import crypto from 'node:crypto';
import { Router } from 'express';
import { and, count, eq, gte, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { passwordResetTokens, usageRecords, userSettings, users } from '../../db/schema.ts';
import {
  clearSessionCookie,
  ensureUserSettings,
  getDailyPlanLimit,
  hashPassword,
  requireAuth,
  resolveAuthUser,
  setSessionCookie,
  signSessionToken,
  toPublicUser,
  verifyPassword,
  type AuthRequest,
} from '../auth.ts';

const router = Router();
const INITIAL_ADMIN_EMAIL = (process.env.INITIAL_ADMIN_EMAIL || 'geecreative246@gmail.com').trim().toLowerCase();

router.get('/session', async (req, res) => {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.json({ authenticated: false, user: null, settings: null, quota: null });
      return;
    }

    const settings = await ensureUserSettings(user.id);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [{ used }] = await db
      .select({ used: count() })
      .from(usageRecords)
      .where(and(eq(usageRecords.userId, user.id), gte(usageRecords.createdAt, startOfDay)));

    res.json({
      authenticated: true,
      user,
      settings,
      quota: {
        usedToday: used,
        limit: getDailyPlanLimit(user),
      },
    });
  } catch (error) {
    console.error('Session check failed:', error);
    res.status(500).json({ error: 'Unable to load session.' });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { email, password, displayName } = req.body as {
      email?: string;
      password?: string;
      displayName?: string;
    };

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanName = typeof displayName === 'string' ? displayName.trim() : '';

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Never grant admin access merely because this is the first registered account.
    const isAdmin = cleanEmail === INITIAL_ADMIN_EMAIL;
    const uid = `local:${crypto.randomUUID()}`;
    const passwordHash = hashPassword(password);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanName,
        passwordHash,
        authProvider: 'password',
        role: isAdmin ? 'admin' : 'user',
        plan: isAdmin ? 'premium' : 'free',
      })
      .returning();

    const settings = await ensureUserSettings(created.id);
    const token = signSessionToken(created.id, created.uid);
    setSessionCookie(res, token);

    const publicUser = toPublicUser(created);
    res.status(201).json({
      user: publicUser,
      settings,
      quota: { usedToday: 0, limit: getDailyPlanLimit(publicUser) },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Account registration failed.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (rows.length === 0) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const row = rows[0];
    if (!row.passwordHash) {
      res.status(400).json({
        error: 'This account uses Google Sign-In. Please sign in with Google.',
      });
      return;
    }

    if (!verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (row.subscriptionStatus === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }

    const settings = await ensureUserSettings(row.id);
    const token = signSessionToken(row.id, row.uid);
    setSessionCookie(res, token);

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [{ used }] = await db
      .select({ used: count() })
      .from(usageRecords)
      .where(and(eq(usageRecords.userId, row.id), gte(usageRecords.createdAt, startOfDay)));

    const publicUser = toPublicUser(row);
    res.json({
      user: publicUser,
      settings,
      quota: { usedToday: used, limit: getDailyPlanLimit(publicUser) },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Sign-in failed.' });
  }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post('/reset-request', async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }

    if (!process.env.SMTP_HOST) {
      res.status(503).json({
        error:
          'Automated reset email delivery is not connected yet (SMTP_HOST is not configured in server secrets). Use Google Sign-In or ask an administrator in the Admin Dashboard to generate a reset code.',
      });
      return;
    }

    // Standard generic response when SMTP is configured
    res.json({
      message: 'If an account matches this email, password reset instructions have been queued.',
    });
  } catch (error) {
    console.error('Password reset request error:', error);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

router.post('/reset-confirm', async (req, res) => {
  try {
    const { token, newPassword } = req.body as { token?: string; newPassword?: string };
    if (!token || !newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset token and a new password (8+ characters) are required.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const now = new Date();
    const rows = await db
      .select()
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          gte(passwordResetTokens.expiresAt, now),
          isNull(passwordResetTokens.usedAt)
        )
      )
      .limit(1);

    if (rows.length === 0) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    const resetRow = rows[0];
    const newHash = hashPassword(newPassword);

    await db
      .update(users)
      .set({ passwordHash: newHash, authProvider: 'password', updatedAt: new Date() })
      .where(eq(users.id, resetRow.userId));

    await db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, resetRow.id));

    res.json({ ok: true, message: 'Password updated. You may now sign in with your new password.' });
  } catch (error) {
    console.error('Password reset confirm error:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (!newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.id, req.authUser!.id))
      .limit(1);
    const userRow = rows[0];

    if (userRow.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, userRow.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, userRow.id));

    res.json({ ok: true });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

router.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { displayName, avatarUrl } = req.body as {
      displayName?: string;
      avatarUrl?: string | null;
    };

    const cleanName = typeof displayName === 'string' ? displayName.trim() : '';
    if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
      return;
    }

    const safeAvatar =
      typeof avatarUrl === 'string' && avatarUrl.startsWith('https://')
        ? avatarUrl.slice(0, 500)
        : undefined;

    const [updated] = await db
      .update(users)
      .set({
        displayName: cleanName,
        ...(safeAvatar !== undefined ? { avatarUrl: safeAvatar } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.authUser!.id))
      .returning();

    res.json({ user: toPublicUser(updated) });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

router.patch('/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = req.body as {
      language?: string;
      theme?: string;
      voiceOutputEnabled?: boolean;
      preferredVoice?: string;
      defaultChatModel?: string;
      githubUsername?: string;
    };

    const updates: Partial<typeof userSettings.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body.language === 'en' || body.language === 'ha') updates.language = body.language;
    if (body.theme === 'dark' || body.theme === 'light') updates.theme = body.theme;
    if (typeof body.voiceOutputEnabled === 'boolean') {
      updates.voiceOutputEnabled = body.voiceOutputEnabled;
    }
    if (
      body.preferredVoice &&
      ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(body.preferredVoice)
    ) {
      updates.preferredVoice = body.preferredVoice;
    }
    if (
      body.defaultChatModel &&
      ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-4-neon'].includes(
        body.defaultChatModel
      )
    ) {
      updates.defaultChatModel = body.defaultChatModel;
    }
    if (typeof body.githubUsername === 'string') {
      updates.githubUsername = body.githubUsername.trim().slice(0, 100) || null;
    }

    await ensureUserSettings(req.authUser!.id);
    const [updated] = await db
      .update(userSettings)
      .set(updates)
      .where(eq(userSettings.userId, req.authUser!.id))
      .returning();

    res.json({ settings: updated });
  } catch (error) {
    console.error('Settings update error:', error);
    res.status(500).json({ error: 'Failed to save preferences.' });
  }
});

export default router;
