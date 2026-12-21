import type { SettingEntry } from '@app/domain/settings/vehicle-settings';
import type { SettingsRepository } from '@infrastructure/repository/settings.repository';
import { SettingsService } from './settings.service';

const SEEDED_ROWS: SettingEntry[] = [
  { key: 'vehicle.model', value: '' },
  { key: 'vehicle.plate_number', value: '' },
  { key: 'vehicle.recommended_tire_psi', value: '35' },
];

function setup(storedRows: SettingEntry[] = SEEDED_ROWS) {
  const table = new Map(storedRows.map(({ key, value }) => [key, value]));
  const repository = {
    findByKeys: jest.fn((keys: string[]) =>
      Promise.resolve([...table].filter(([key]) => keys.includes(key)).map(([key, value]) => ({ key, value })))
    ),
    upsertAll: jest.fn((entries: SettingEntry[]) => {
      entries.forEach(({ key, value }) => table.set(key, value));
      return Promise.resolve();
    }),
  };
  const service = new SettingsService(repository as unknown as SettingsRepository);
  return { service, repository, table };
}

describe('SettingsService', () => {
  it('시드 행만 있으면 빈 모델, 빈 번호판, 35 psi 를 돌려준다', async () => {
    const { service } = setup();
    await expect(service.getVehicleSettings()).resolves.toEqual({ model: '', plateNumber: '', recommendedTirePsi: 35 });
  });

  it('저장된 차량 설정을 화면용 값으로 돌려준다', async () => {
    const { service } = setup([
      { key: 'vehicle.model', value: '아반떼 N' },
      { key: 'vehicle.plate_number', value: '12가 3456' },
      { key: 'vehicle.recommended_tire_psi', value: '36' },
    ]);

    await expect(service.getVehicleSettings()).resolves.toEqual({
      model: '아반떼 N',
      plateNumber: '12가 3456',
      recommendedTirePsi: 36,
    });
  });

  it('저장하면 세 키를 한 번의 upsert 로 넘기고 저장한 값을 돌려준다', async () => {
    const { service, repository } = setup();
    const input = { model: '아반떼 N', plateNumber: '12가 3456', recommendedTirePsi: 32.5 };

    await expect(service.updateVehicleSettings(input)).resolves.toEqual(input);
    expect(repository.upsertAll).toHaveBeenCalledTimes(1);
    expect(repository.upsertAll).toHaveBeenCalledWith([
      { key: 'vehicle.model', value: '아반떼 N' },
      { key: 'vehicle.plate_number', value: '12가 3456' },
      { key: 'vehicle.recommended_tire_psi', value: '32.5' },
    ]);
  });

  it('저장한 뒤 조회하면 저장한 값이 나오고 다른 키는 그대로다', async () => {
    const { service, table } = setup([...SEEDED_ROWS, { key: 'dashboard.theme', value: 'dark' }]);
    const input = { model: '', plateNumber: '34나 5678', recommendedTirePsi: 33 };

    await service.updateVehicleSettings(input);

    await expect(service.getVehicleSettings()).resolves.toEqual(input);
    expect(table.get('dashboard.theme')).toBe('dark');
  });
});
