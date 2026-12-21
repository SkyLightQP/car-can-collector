import type { SettingEntry } from '@app/domain/settings/setting-entry';

export interface VehicleSettingsInput {
  model: string;
  plateNumber: string;
  recommendedTirePsi: number;
}

export const VEHICLE_SETTING_FIELDS = {
  model: { key: 'vehicle.model', defaultValue: '' },
  plateNumber: { key: 'vehicle.plate_number', defaultValue: '' },
  recommendedTirePsi: { key: 'vehicle.recommended_tire_psi', defaultValue: 35 },
} as const satisfies { [F in keyof VehicleSettingsInput]: { key: string; defaultValue: VehicleSettingsInput[F] } };

export const VEHICLE_SETTING_KEYS: string[] = Object.values(VEHICLE_SETTING_FIELDS).map(({ key }) => key);

export class VehicleSettings {
  readonly #model: string;
  readonly #plateNumber: string;
  readonly #recommendedTirePsi: number;

  private constructor(input: VehicleSettingsInput) {
    this.#model = input.model;
    this.#plateNumber = input.plateNumber;
    this.#recommendedTirePsi = input.recommendedTirePsi;
  }

  get model(): string {
    return this.#model;
  }

  get plateNumber(): string {
    return this.#plateNumber;
  }

  get recommendedTirePsi(): number {
    return this.#recommendedTirePsi;
  }

  toEntries(): SettingEntry[] {
    const { model, plateNumber, recommendedTirePsi } = VEHICLE_SETTING_FIELDS;
    return [
      { key: model.key, value: this.#model },
      { key: plateNumber.key, value: this.#plateNumber },
      { key: recommendedTirePsi.key, value: String(this.#recommendedTirePsi) },
    ];
  }

  static from(input: VehicleSettingsInput): VehicleSettings {
    return new VehicleSettings(input);
  }

  static fromEntries(entries: SettingEntry[]): VehicleSettings {
    const storedValues = new Map(entries.map(({ key, value }) => [key, value]));
    const { model, plateNumber, recommendedTirePsi } = VEHICLE_SETTING_FIELDS;
    return new VehicleSettings({
      model: storedValues.get(model.key) ?? model.defaultValue,
      plateNumber: storedValues.get(plateNumber.key) ?? plateNumber.defaultValue,
      recommendedTirePsi: parseTirePsi(storedValues.get(recommendedTirePsi.key)),
    });
  }
}

function parseTirePsi(storedValue: string | undefined): number {
  const psi = Number(storedValue);
  return Number.isFinite(psi) && psi > 0 ? psi : VEHICLE_SETTING_FIELDS.recommendedTirePsi.defaultValue;
}
