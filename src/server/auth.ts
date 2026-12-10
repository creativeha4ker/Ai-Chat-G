import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, count, eq, gte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { errorLogs, usageRecords, userSettings, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

const INITIAL_ADMIN_EMAIL = 'geecreative246@gmail.com';
const SESSION_COOKIE_NAME = 'gc_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Ephemeral fallback signing key when SESSION_SECRET env var is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SESSION_SECRET;
}

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  authProvider: string;
  role: string;
  plan: string;
  subscriptionStatus: string;
  dailyQuotaOverride: number | null;
  createdAt: Date;
}

export interface AuthRequest extends Request {
  authUser?: DbUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function signSessionToken(userId: number, uid: string): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ userId, uid, exp })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string): { userId: number; uid: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      userId: number;
      uid: string;
      exp: number;
    };
    if (typeof parsed.userId !== 'number' || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: SESSION_TTL_SECONDS * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function parseCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const cookies = header.split(';');
  for (const cookie of cookies) {
    const idx = cookie.indexOf('=');
    if (idx === -1) continue;
    const key = cookie.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(cookie.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function ensureUserSettings(userId: number) {
  const existing = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  if (existing.length > 0) return existing[0];

  const inserted = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing({ target: userSettings.userId })
    .returning();

  if (inserted.length > 0) return inserted[0];
  const refetched = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return refetched[0];
}

export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string
): Promise<DbUser> {
  const cleanEmail = email.toLowerCase().trim();
  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  const isDesignatedAdmin = cleanEmail === INITIAL_ADMIN_EMAIL.toLowerCase();

  let row: typeof users.$inferSelect;
  if (existingByEmail.length > 0) {
    const current = existingByEmail[0];
    const [updated] = await db
      .update(users)
      .set({
        uid,
        displayName: displayName || current.displayName,
        avatarUrl: avatarUrl || current.avatarUrl,
        role: isDesignatedAdmin ? 'admin' : current.role,
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();
    row = updated;
  } else {
    const [{ total }] = await db.select({ total: count() }).from(users);
    const shouldBeAdmin = isDesignatedAdmin || total === 0;
    const [inserted] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: displayName || cleanEmail.split('@')[0] || 'Creator',
        avatarUrl: avatarUrl || null,
        authProvider: 'google',
        role: shouldBeAdmin ? 'admin' : 'user',
        plan: shouldBeAdmin ? 'premium' : 'free',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          displayName: displayName || cleanEmail.split('@')[0] || 'Creator',
          avatarUrl: avatarUrl || null,
          updatedAt: new Date(),
        },
      })
      .returning();
    row = inserted;
  }

  await ensureUserSettings(row.id);
  return toPublicUser(row);
}

export function toPublicUser(row: typeof users.$inferSelect): DbUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    authProvider: row.authProvider,
    role: row.role,
    plan: row.plan,
    subscriptionStatus: row.subscriptionStatus,
    dailyQuotaOverride: row.dailyQuotaOverride,
    createdAt: row.createdAt,
  };
}

export async function resolveAuthUser(req: Request): Promise<DbUser | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const email = decoded.email || `${decoded.uid}@firebase.local`;
        return await upsertFirebaseUser(
          decoded.uid,
          email,
          decoded.name || email.split('@')[0],
          decoded.picture
        );
      } catch {
        // Fallback check if bearer token is a server-signed session token
        const verified = verifySessionToken(token);
        if (verified) {
          const rows = await db
            .select()
            .from(users)
            .where(eq(users.id, verified.userId))
            .limit(1);
          if (rows.length > 0) {
            return toPublicUser(rows[0]);
          }
        }
      }
    }
  }

  const cookieToken = parseCookie(req, SESSION_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifySessionToken(cookieToken);
    if (verified) {
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.id, verified.userId))
        .limit(1);
      if (rows.length > 0) {
        return toPublicUser(rows[0]);
      }
    }
  }

  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    if (user.subscriptionStatus === 'suspended') {
      res.status(403).json({ error: 'Your account is currently suspended. Contact an administrator.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  await requireAuth(req, res, () => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
};

export function getDailyPlanLimit(user: DbUser): number {
  if (user.dailyQuotaOverride && user.dailyQuotaOverride > 0) {
    return user.dailyQuotaOverride;
  }
  return user.plan === 'premium' ? 500 : 40;
}

export async function checkAndConsumeQuota(user: DbUser): Promise<{ allowed: boolean; usedToday: number; limit: number }> {
  const limit = getDailyPlanLimit(user);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [{ used }] = await db
    .select({ used: count() })
    .from(usageRecords)
    .where(and(eq(usageRecords.userId, user.id), gte(usageRecords.createdAt, startOfDay)));

  return {
    allowed: used < limit,
    usedToday: used,
    limit,
  };
}

export async function recordUsage(params: {
  userId: number;
  studio: string;
  action: string;
  model: string;
  tokensOrUnits?: number;
  status?: 'success' | 'error';
  latencyMs?: number;
}): Promise<void> {
  try {
    await db.insert(usageRecords).values({
      userId: params.userId,
      studio: params.studio,
      action: params.action,
      model: params.model,
      tokensOrUnits: params.tokensOrUnits ?? 1,
      status: params.status ?? 'success',
      latencyMs: params.latencyMs ?? 0,
    });
  } catch (error) {
    console.error('Failed to record usage:', error);
  }
}

export async function recordErrorLog(params: {
  userId?: number;
  studio: string;
  endpoint: string;
  statusCode: number;
  message: string;
}): Promise<void> {
  try {
    await db.insert(errorLogs).values({
      userId: params.userId ?? null,
      studio: params.studio,
      endpoint: params.endpoint,
      statusCode: params.statusCode,
      message: params.message.slice(0, 2000),
    });
  } catch (error) {
    console.error('Failed to log error to DB:', error);
  }
}
