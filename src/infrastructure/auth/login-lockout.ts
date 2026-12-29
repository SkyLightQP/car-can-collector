import { Logger } from '@nestjs/common';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { z } from 'zod';
import type { LoginLockoutPolicy } from '@app/domain/auth/login-lockout-policy';

const EMAIL_SIGN_IN_PATH = '/sign-in/email';
const MAX_EMAIL_LENGTH = 254;

const signInBodySchema = z.object({ email: z.email().max(MAX_EMAIL_LENGTH).toLowerCase() });

const loginLockoutLogger = new Logger('LoginLockout');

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
            if (!isAllowed) {
              throw new APIError('TOO_MANY_REQUESTS', {
                code: 'LOGIN_LOCKED',
                message: 'Unable to sign in right now. Try again later.',
              });
            }

            await attempts.deleteExpired().catch((error: unknown) => {
              loginLockoutLogger.error('만료된 로그인 시도 기록 정리 실패', error);
            });
          }),
        },
      ],
      after: [
        {
          matcher: isEmailSignIn,
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.context.newSession) return;

            const signInBody = signInBodySchema.safeParse(ctx.body);
            if (!signInBody.success) return;

            await attempts.clear(signInBody.data.email);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
