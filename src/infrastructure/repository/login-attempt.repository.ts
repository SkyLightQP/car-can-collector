import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { LoginLockoutPolicy } from '@app/domain/auth/login-lockout-policy';

const EXPIRED_DELETE_LIMIT = 100;

@Injectable()
export class LoginAttemptRepository {
  constructor(private readonly dataSource: DataSource) {}

  async startAttempt(email: string, { maxFailedAttempts, lockMinutes }: LoginLockoutPolicy): Promise<boolean> {
    const startedAttempts = await this.dataSource.query<{ email: string }[]>(
      `
        INSERT INTO "auth_login_attempt" AS attempt ("email", "failed_count", "expires_at")
        VALUES ($1, 1, now() + $3::float8 * INTERVAL '1 minute')
        ON CONFLICT ("email") DO UPDATE
        SET "failed_count" = CASE WHEN attempt."expires_at" <= now() THEN 1 ELSE attempt."failed_count" + 1 END,
            "expires_at"   = EXCLUDED."expires_at"
        WHERE attempt."expires_at" <= now() OR attempt."failed_count" < $2::int
        RETURNING "email"
      `,
      [email, maxFailedAttempts, lockMinutes]
    );
    return startedAttempts.length > 0;
  }

  async clear(email: string): Promise<void> {
    await this.dataSource.query(`DELETE FROM "auth_login_attempt" WHERE "email" = $1`, [email]);
  }

  async deleteExpired(): Promise<void> {
    await this.dataSource.query(
      `
        DELETE FROM "auth_login_attempt"
        WHERE "email" = ANY (ARRAY(
          SELECT "email" FROM "auth_login_attempt"
          WHERE "expires_at" <= now()
          ORDER BY "expires_at"
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        ))
      `,
      [EXPIRED_DELETE_LIMIT]
    );
  }
}
