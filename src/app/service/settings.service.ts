import { Injectable } from '@nestjs/common';
import { VEHICLE_SETTING_KEYS, VehicleSettings } from '@app/domain/settings/vehicle-settings';
import type { SettingsOperations } from '@app/trpc/routers/settings.router';
import type { UpdateVehicleSettingsInput, VehicleSettingsView } from '@app/trpc/schemas/settings.schema';
import { SettingsRepository } from '@infrastructure/repository/settings.repository';

@Injectable()
export class SettingsService implements SettingsOperations {
  constructor(private readonly settingsRepository: SettingsRepository) {}

  async getVehicleSettings(): Promise<VehicleSettingsView> {
    const entries = await this.settingsRepository.findByKeys(VEHICLE_SETTING_KEYS);
    return toView(VehicleSettings.fromEntries(entries));
  }

  async updateVehicleSettings(input: UpdateVehicleSettingsInput): Promise<VehicleSettingsView> {
    const settings = VehicleSettings.from(input);
    await this.settingsRepository.upsertAll(settings.toEntries());
    return toView(settings);
  }
}

function toView(settings: VehicleSettings): VehicleSettingsView {
  return {
    model: settings.model,
    plateNumber: settings.plateNumber,
    recommendedTirePsi: settings.recommendedTirePsi,
  };
}
