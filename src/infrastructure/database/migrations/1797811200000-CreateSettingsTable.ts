import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSettingsTable1797811200000 implements MigrationInterface {
  name = 'CreateSettingsTable1797811200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "settings" (
        "key"        TEXT        NOT NULL,
        "value"      TEXT        NOT NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_settings" PRIMARY KEY ("key")
      )
    `);
    await queryRunner.query(`
      INSERT INTO "settings" ("key", "value")
      VALUES ('vehicle.model', ''), ('vehicle.plate_number', ''), ('vehicle.recommended_tire_psi', '35')
      ON CONFLICT ("key") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "settings"`);
  }
}
