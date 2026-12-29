import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpiresAtIndexToLoginAttempt1798588800000 implements MigrationInterface {
  name = 'AddExpiresAtIndexToLoginAttempt1798588800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_auth_login_attempt_expires_at" ON "auth_login_attempt" ("expires_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_auth_login_attempt_expires_at"`);
  }
}
