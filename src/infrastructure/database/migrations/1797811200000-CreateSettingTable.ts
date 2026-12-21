import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSettingTable1797811200000 implements MigrationInterface {
  name = 'CreateSettingTable1797811200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "setting" (
        "key"        TEXT        NOT NULL,
        "value"      TEXT        NOT NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_setting" PRIMARY KEY ("key")
      )
    `);
    await queryRunner.query(`
      INSERT INTO "setting" ("key", "value")
      VALUES ('vehicle.model', ''), ('vehicle.plate_number', ''), ('vehicle.recommended_tire_psi', '35')
      ON CONFLICT ("key") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "setting"`);
  }
}
