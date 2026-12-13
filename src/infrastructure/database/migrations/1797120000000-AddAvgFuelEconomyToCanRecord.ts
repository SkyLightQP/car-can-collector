import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAvgFuelEconomyToCanRecord1797120000000 implements MigrationInterface {
  name = 'AddAvgFuelEconomyToCanRecord1797120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "can_record"
        ADD COLUMN IF NOT EXISTS "avg_fuel_economy_kmpl" REAL NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "can_record"
        DROP COLUMN IF EXISTS "avg_fuel_economy_kmpl"
    `);
  }
}
