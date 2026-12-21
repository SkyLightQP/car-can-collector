import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { SettingEntry } from '@app/domain/settings/vehicle-settings';

@Entity('settings')
export class SettingEntity {
  @PrimaryColumn({ type: 'text', name: 'key' })
  key: string;

  @Column({ type: 'text', name: 'value' })
  value: string;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  toDomain(): SettingEntry {
    return { key: this.key, value: this.value };
  }
}
