import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLoginAttemptTable1798502400000 implements MigrationInterface {
  name = 'CreateLoginAttemptTable1798502400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "auth_login_attempt" (
        "email"        TEXT        NOT NULL,
        "failed_count" INTEGER     NOT NULL,
        "expires_at"   TIMESTAMPTZ NOT NULL,
        CONSTRAINT "PK_auth_login_attempt" PRIMARY KEY ("email")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_login_attempt"`);
  }
}
