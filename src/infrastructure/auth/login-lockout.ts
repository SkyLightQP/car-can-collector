import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { z } from 'zod';

const EMAIL_SIGN_IN_PATH = '/sign-in/email';

const signInBodySchema = z.object({ email: z.email().toLowerCase() });

export interface LoginLockoutPolicy {
  maxFailedAttempts: number;
  lockMinutes: number;
}

export interface LoginAttemptStore {
  startAttempt(email: string, policy: LoginLockoutPolicy): Promise<boolean>;
  clear(email: string): Promise<void>;
  deleteExpired(): Promise<void>;
}

function isEmailSignIn({ path }: { path?: string }): boolean {
  return path === EMAIL_SIGN_IN_PATH;
}

export function loginLockout(attempts: LoginAttemptStore, policy: LoginLockoutPolicy) {
  return {
    id: 'login-lockout',
    hooks: {
      before: [
        {
          matcher: isEmailSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            const signInBody = signInBodySchema.safeParse(ctx.body);
            if (!signInBody.success) return;

            const isAllowed = await attempts.startAttempt(signInBody.data.email, policy);
            if (isAllowed) return;

            throw new APIError('TOO_MANY_REQUESTS', {
              code: 'LOGIN_LOCKED',
              message: 'Unable to sign in right now. Try again later.',
            });
          }),
        },
      ],
      after: [
        {
          matcher: isEmailSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.context.newSession) return;

            const { email } = signInBodySchema.parse(ctx.body);
            await attempts.clear(email);
            await attempts.deleteExpired();
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
