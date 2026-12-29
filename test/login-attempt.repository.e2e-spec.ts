import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import envDataSource from '@infrastructure/database/data-source';
import { CreateLoginAttemptTable1798502400000 } from '@infrastructure/database/migrations/1798502400000-CreateLoginAttemptTable';
import { AddExpiresAtIndexToLoginAttempt1798588800000 } from '@infrastructure/database/migrations/1798588800000-AddExpiresAtIndexToLoginAttempt';
import { LoginAttemptRepository } from '@infrastructure/repository/login-attempt.repository';

const EMAIL = 'driver@example.com';
const POLICY = { maxFailedAttempts: 3, lockMinutes: 10 };
const TEST_SCHEMA = `login_attempt_test_${randomUUID().replaceAll('-', '')}`;

const connectionOptions = envDataSource.options as PostgresConnectionOptions;

describe('LoginAttemptRepository', () => {
  const adminDataSource = new DataSource({ ...connectionOptions, migrations: [] });
  const dataSource = new DataSource({
    ...connectionOptions,
    schema: TEST_SCHEMA,
    extra: { options: `-c search_path=${TEST_SCHEMA}` },
    migrations: [CreateLoginAttemptTable1798502400000, AddExpiresAtIndexToLoginAttempt1798588800000],
  });
  const repository = new LoginAttemptRepository(dataSource);

  async function startAttempts(count: number, email = EMAIL): Promise<boolean[]> {
    const results: boolean[] = [];
    for (let attempt = 0; attempt < count; attempt += 1) {
      results.push(await repository.startAttempt(email, POLICY));
    }
    return results;
  }

  async function expire(email: string): Promise<void> {
    await dataSource.query(
      `UPDATE "auth_login_attempt" SET "expires_at" = now() - INTERVAL '1 second' WHERE "email" = $1`,
      [email]
    );
  }

  async function countAttemptRows(): Promise<number> {
    const [{ count }] = await dataSource.query<[{ count: number }]>(
      `SELECT count(*)::int AS count FROM "auth_login_attempt"`
    );
    return count;
  }

  beforeAll(async () => {
    await adminDataSource.initialize();
    await adminDataSource.query(`CREATE SCHEMA "${TEST_SCHEMA}"`);
    await dataSource.initialize();
    await dataSource.runMigrations();
  });

  afterAll(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
    if (!adminDataSource.isInitialized) return;
    await adminDataSource.query(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    await adminDataSource.destroy();
  });

  beforeEach(async () => {
    await dataSource.query(`TRUNCATE "${TEST_SCHEMA}"."auth_login_attempt"`);
  });

  it('한도까지 허용하고 그다음부터 거부한다', async () => {
    expect(await startAttempts(5)).toEqual([true, true, true, false, false]);
  });

  it('동시에 요청해도 한도만큼만 허용한다', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => repository.startAttempt(EMAIL, POLICY)));

    expect(results.filter(Boolean)).toHaveLength(POLICY.maxFailedAttempts);
  });

  it('차단 중에 다시 시도해도 만료 시각을 늦추지 않는다', async () => {
    const readExpiresAt = () => dataSource.query(`SELECT "expires_at" FROM "auth_login_attempt"`);
    await startAttempts(3);
    const lockedUntil: unknown = await readExpiresAt();

    expect(await startAttempts(1)).toEqual([false]);

    expect(await readExpiresAt()).toEqual(lockedUntil);
  });

  it('만료되면 횟수를 처음부터 다시 센다', async () => {
    await startAttempts(3);
    await expire(EMAIL);

    expect(await startAttempts(4)).toEqual([true, true, true, false]);
  });

  it('기록을 지우면 그 이메일만 다시 허용한다', async () => {
    await startAttempts(3);
    await startAttempts(3, 'other@example.com');

    await repository.clear(EMAIL);

    expect(await startAttempts(1)).toEqual([true]);
    expect(await startAttempts(1, 'other@example.com')).toEqual([false]);
  });

  it('만료된 기록만 한 번에 100건까지 정리한다', async () => {
    await startAttempts(1);
    await dataSource.query(`
      INSERT INTO "auth_login_attempt" ("email", "failed_count", "expires_at")
      SELECT 'expired-' || n || '@example.com', 1, now() - INTERVAL '1 minute' FROM generate_series(1, 150) AS n
    `);

    await repository.deleteExpired();
    expect(await countAttemptRows()).toBe(51);

    await repository.deleteExpired();
    expect(await countAttemptRows()).toBe(1);
    expect(await startAttempts(3)).toEqual([true, true, false]);
  });
});
