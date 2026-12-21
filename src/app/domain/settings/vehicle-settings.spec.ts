import { VEHICLE_SETTING_KEYS, VehicleSettings } from './vehicle-settings';

function readSettings(settings: VehicleSettings) {
  return {
    model: settings.model,
    plateNumber: settings.plateNumber,
    recommendedTirePsi: settings.recommendedTirePsi,
  };
}

describe('VEHICLE_SETTING_KEYS', () => {
  it('차량 설정이 저장되는 네임스페이스 키 세 개다', () => {
    expect(VEHICLE_SETTING_KEYS).toEqual(['vehicle.model', 'vehicle.plate_number', 'vehicle.recommended_tire_psi']);
  });
});

describe('VehicleSettings.fromEntries', () => {
  it('저장된 값이 없으면 모델과 번호판은 빈 문자열, 권장 공기압은 35 psi 다', () => {
    expect(readSettings(VehicleSettings.fromEntries([]))).toEqual({
      model: '',
      plateNumber: '',
      recommendedTirePsi: 35,
    });
  });

  it('저장된 키 값을 각 필드로 읽고 다른 키는 무시한다', () => {
    const settings = VehicleSettings.fromEntries([
      { key: 'vehicle.model', value: '아반떼 N' },
      { key: 'vehicle.plate_number', value: '12가 3456' },
      { key: 'vehicle.recommended_tire_psi', value: '36.5' },
      { key: 'dashboard.theme', value: 'dark' },
    ]);

    expect(readSettings(settings)).toEqual({ model: '아반떼 N', plateNumber: '12가 3456', recommendedTirePsi: 36.5 });
  });

  it('일부 키만 저장돼 있으면 없는 키만 기본값으로 채운다', () => {
    const settings = VehicleSettings.fromEntries([{ key: 'vehicle.plate_number', value: '12가 3456' }]);
    expect(readSettings(settings)).toEqual({ model: '', plateNumber: '12가 3456', recommendedTirePsi: 35 });
  });

  it('빈 문자열로 저장된 모델과 번호판은 빈 문자열 그대로 읽는다', () => {
    const settings = VehicleSettings.fromEntries([
      { key: 'vehicle.model', value: '' },
      { key: 'vehicle.plate_number', value: '' },
    ]);

    expect(settings.model).toBe('');
    expect(settings.plateNumber).toBe('');
  });

  it.each(['', 'abc', '0', '-3', 'Infinity'])('권장 공기압이 "%s" 로 저장돼 있으면 35 psi 로 읽는다', (storedPsi) => {
    const settings = VehicleSettings.fromEntries([{ key: 'vehicle.recommended_tire_psi', value: storedPsi }]);
    expect(settings.recommendedTirePsi).toBe(35);
  });
});

describe('VehicleSettings.toEntries', () => {
  it('각 필드를 네임스페이스 키와 문자열 값으로 내보낸다', () => {
    const settings = VehicleSettings.from({ model: '아반떼 N', plateNumber: '12가 3456', recommendedTirePsi: 32.5 });

    expect(settings.toEntries()).toEqual([
      { key: 'vehicle.model', value: '아반떼 N' },
      { key: 'vehicle.plate_number', value: '12가 3456' },
      { key: 'vehicle.recommended_tire_psi', value: '32.5' },
    ]);
  });

  it('내보낸 값을 다시 읽으면 같은 설정이 된다', () => {
    const settings = VehicleSettings.from({ model: '', plateNumber: '34나 5678', recommendedTirePsi: 33 });
    expect(readSettings(VehicleSettings.fromEntries(settings.toEntries()))).toEqual(readSettings(settings));
  });
});
