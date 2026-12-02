import type { H3Event } from 'h3';
import { db } from './db';
import { eq } from 'drizzle-orm';
import { users } from './schema';
import { passwordHasher } from './password';
import { checkTotpCode } from './totp';
import { removeAvatarFile } from './avatar';

// Explicit column list so credential fields (password_hash, totp_secret) never leave the service
export const publicUserColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  createdAt: users.createdAt,
  totpEnabled: users.totpEnabled,
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function parseUserId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid user ID' });
  }
  return Number(raw);
}

// Locks all admin rows so concurrent demotions/deletions cannot both remove the last admin.
async function ensureAdminRemains(tx: Transaction, targetId: number) {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'admin'))
    .for('update');
  if (admins.some((admin) => admin.id === targetId) && admins.length <= 1) {
    throw createError({ statusCode: 409, statusMessage: 'Cannot remove the last administrator' });
  }
}

export async function getUserById(userId: number) {
  const [user = null] = await db
    .select(publicUserColumns)
    .from(users)
    .where(eq(users.id, userId));

  return user;
}

export async function deleteUserById(userId: number, actorId: number) {
  if (userId === actorId) {
    throw createError({ statusCode: 409, statusMessage: 'You cannot delete your own account' });
  }
  return db.transaction(async (tx) => {
    await ensureAdminRemains(tx, userId);
    const [deletedUser = null] = await tx
      .delete(users)
      .where(eq(users.id, userId))
      .returning(publicUserColumns);
    return deletedUser;
  });
}

// Self-service deletion. Confirms the password (and a TOTP code when 2FA is on). Accounts without a password
// cannot confirm, so they must set one first. The last administrator cannot delete their own account.
export async function deleteOwnAccount(event: H3Event, userId: number, password: unknown, totpCode: unknown) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' });
  }
  if (!user.passwordHash) {
    throw createError({ statusCode: 400, statusMessage: 'Set a password before deleting your account' });
  }
  if (typeof password !== 'string' || !password) {
    throw createError({ statusCode: 400, statusMessage: 'Password is required' });
  }
  if (!(await passwordHasher.verify(user.passwordHash, password))) {
    throw createError({ statusCode: 400, statusMessage: 'Password is incorrect' });
  }
  if (user.totpEnabled) {
    if (typeof totpCode !== 'string' || !totpCode || !user.totpSecret || !(await checkTotpCode(event, user.id, user.totpSecret, totpCode))) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid TOTP code' });
    }
  }

  const [deleted = null] = await db.transaction(async (tx) => {
    await ensureAdminRemains(tx, userId);
    return tx.delete(users).where(eq(users.id, userId)).returning({ avatarFile: users.avatarFile });
  });
  if (!deleted) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' });
  }
  // Rows referencing the user are removed by ON DELETE CASCADE; the avatar file lives on disk
  if (deleted.avatarFile) {
    await removeAvatarFile(deleted.avatarFile);
  }
}

export async function updateUserById(
  userId: number,
  actorId: number,
  data: { name?: string; email?: string | null; role?: 'user' | 'admin' },
) {
  if (userId === actorId && data.role !== undefined && data.role !== 'admin') {
    throw createError({ statusCode: 409, statusMessage: 'You cannot demote your own account' });
  }
  try {
    return await db.transaction(async (tx) => {
      if (data.role === 'user') {
        await ensureAdminRemains(tx, userId);
      }
      const [updatedUser = null] = await tx
        .update(users)
        .set(data)
        .where(eq(users.id, userId))
        .returning(publicUserColumns);
      return updatedUser;
    });
  } catch (err: any) {
    // Postgres unique_violation; drizzle wraps the driver error in `cause`
    const code = err.cause?.code ?? err.code;
    const constraint = err.cause?.constraint ?? err.constraint;
    if (code === '23505') {
      const message = String(constraint).startsWith('users_email') ? 'Email already taken' : 'Username already taken';
      throw createError({ statusCode: 409, statusMessage: message });
    }
    // check_violation: a password account cannot lose its email
    if (code === '23514') {
      throw createError({ statusCode: 400, statusMessage: 'An account with a password needs an email' });
    }
    throw err;
  }
}