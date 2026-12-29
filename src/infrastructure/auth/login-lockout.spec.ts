import { Logger } from '@nestjs/common';
import { type LoginAttemptStore, loginLockout } from './login-lockout';

jest.mock('better-auth/api', () => ({
  createAuthMiddleware: (handler: unknown) => handler,
  APIError: class extends Error {
    constructor(
      readonly status: string,
      readonly body: { code: string; message: string }
    ) {
      super(body.message);
    }
  },
}));

const POLICY = { maxFailedAttempts: 5, lockMinutes: 10 };

interface HookContext {
  path: string;
  body?: { email?: unknown };
  context?: { newSession: object | null };
}

interface Hook {
  matcher: (context: HookContext) => boolean;
  handler: (context: HookContext) => Promise<void>;
}

function createLockout(isAttemptAllowed = true) {
  const attempts = {
    startAttempt: jest.fn().mockResolvedValue(isAttemptAllowed),
    clear: jest.fn().mockResolvedValue(undefined),
    deleteExpired: jest.fn().mockResolvedValue(undefined),
  } satisfies LoginAttemptStore;
  const { hooks } = loginLockout(attempts, POLICY) as unknown as { hooks: { before: [Hook]; after: [Hook] } };
  return { attempts, before: hooks.before[0], after: hooks.after[0] };
}

function signInWith(email: unknown, newSession: object | null = null): HookContext {
  return { path: '/sign-in/email', body: { email }, context: { newSession } };
}

describe('loginLockout', () => {
  it('이메일 로그인 경로에만 적용한다', () => {
    const { before, after } = createLockout();

    expect(before.matcher(signInWith('driver@example.com'))).toBe(true);
    expect(after.matcher(signInWith('driver@example.com'))).toBe(true);
    expect(before.matcher({ path: '/get-session' })).toBe(false);
    expect(after.matcher({ path: '/oauth2/authorize' })).toBe(false);
  });

  it('비밀번호를 확인하기 전에 소문자로 바꾼 이메일로 시도를 센다', async () => {
    const { attempts, before } = createLockout();

    await before.handler(signInWith('Driver@Example.com'));

    expect(attempts.startAttempt).toHaveBeenCalledWith('driver@example.com', POLICY);
  });

  it('차단된 이메일이면 429 로 거부한다', async () => {
    const { before } = createLockout(false);

    await expect(before.handler(signInWith('driver@example.com'))).rejects.toMatchObject({
      status: 'TOO_MANY_REQUESTS',
      body: { code: 'LOGIN_LOCKED' },
    });
  });

  it.each([undefined, 123, 'not-an-email', `${'a'.repeat(243)}@example.com`])(
    '이메일로 쓸 수 없는 %s 는 세지 않는다',
    async (email) => {
      const { attempts, before } = createLockout();

      await before.handler(signInWith(email));

      expect(attempts.startAttempt).not.toHaveBeenCalled();
    }
  );

  it('시도를 셀 때마다 만료된 기록을 정리한다', async () => {
    const { attempts, before } = createLockout();

    await before.handler(signInWith('driver@example.com'));

    expect(attempts.deleteExpired).toHaveBeenCalledTimes(1);
  });

  it('만료된 기록을 정리하지 못해도 로그인은 계속 진행하고 오류를 남긴다', async () => {
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { attempts, before } = createLockout();
    attempts.deleteExpired.mockRejectedValue(new Error('정리 실패'));

    await expect(before.handler(signInWith('driver@example.com'))).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledTimes(1);
    logError.mockRestore();
  });

  it('로그인에 성공하면 그 이메일의 기록을 지운다', async () => {
    const { attempts, after } = createLockout();

    await after.handler(signInWith('Driver@Example.com', { session: {} }));

    expect(attempts.clear).toHaveBeenCalledWith('driver@example.com');
  });

  it('로그인에 실패하면 기록을 남겨 둔다', async () => {
    const { attempts, after } = createLockout();

    await after.handler(signInWith('driver@example.com'));

    expect(attempts.clear).not.toHaveBeenCalled();
  });
});
