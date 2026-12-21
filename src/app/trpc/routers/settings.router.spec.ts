import { createCallerFactory } from '../trpc';
import type { VehicleSettingsView } from '@app/trpc';
import { createSettingsRouter, type SettingsOperations } from './settings.router';

const user = { id: 'user-1', email: 'me@example.com', name: '나' };

const vehicleSettings: VehicleSettingsView = { model: '아반떼 N', plateNumber: '12가 3456', recommendedTirePsi: 36 };

function setup(currentUser: typeof user | null = user) {
  const operations = {
    getVehicleSettings: jest.fn().mockResolvedValue(vehicleSettings),
    updateVehicleSettings: jest.fn((input: VehicleSettingsView) => Promise.resolve(input)),
  } satisfies SettingsOperations;
  const caller = createCallerFactory(createSettingsRouter(operations))({ user: currentUser });
  return { caller, ...operations };
}

describe('settings router', () => {
  it('vehicle.get 은 차량 설정을 반환한다', async () => {
    const { caller } = setup();
    await expect(caller.vehicle.get()).resolves.toEqual(vehicleSettings);
  });

  it('vehicle.update 는 모델과 번호판을 trim 해서 넘기고 저장된 설정을 반환한다', async () => {
    const { caller, updateVehicleSettings } = setup();
    const saved = { model: '아반떼 N', plateNumber: '12가 3456', recommendedTirePsi: 32.5 };

    await expect(
      caller.vehicle.update({ model: '  아반떼 N ', plateNumber: ' 12가 3456  ', recommendedTirePsi: 32.5 })
    ).resolves.toEqual(saved);
    expect(updateVehicleSettings).toHaveBeenCalledWith(saved);
  });

  it('vehicle.update 는 빈 모델과 번호판을 미설정으로 받아들인다', async () => {
    const { caller, updateVehicleSettings } = setup();
    await expect(caller.vehicle.update({ model: '   ', plateNumber: '', recommendedTirePsi: 35 })).resolves.toEqual({
      model: '',
      plateNumber: '',
      recommendedTirePsi: 35,
    });
    expect(updateVehicleSettings).toHaveBeenCalledWith({ model: '', plateNumber: '', recommendedTirePsi: 35 });
  });

  it('vehicle.update 는 30자 초과 모델이나 번호판을 BAD_REQUEST 로 거절한다', async () => {
    const { caller, updateVehicleSettings } = setup();
    const tooLong = 'a'.repeat(31);

    await expect(
      caller.vehicle.update({ model: tooLong, plateNumber: '', recommendedTirePsi: 35 })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.vehicle.update({ model: '', plateNumber: tooLong, recommendedTirePsi: 35 })
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(updateVehicleSettings).not.toHaveBeenCalled();
  });

  it.each([0, -1, 100.5])('vehicle.update 는 권장 공기압 %s 를 BAD_REQUEST 로 거절한다', async (recommendedTirePsi) => {
    const { caller, updateVehicleSettings } = setup();
    await expect(caller.vehicle.update({ model: '', plateNumber: '', recommendedTirePsi })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(updateVehicleSettings).not.toHaveBeenCalled();
  });

  it('로그인하지 않으면 UNAUTHORIZED 이고 기능을 호출하지 않는다', async () => {
    const { caller, getVehicleSettings, updateVehicleSettings } = setup(null);
    await expect(caller.vehicle.get()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(caller.vehicle.update({ model: '', plateNumber: '', recommendedTirePsi: 35 })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(getVehicleSettings).not.toHaveBeenCalled();
    expect(updateVehicleSettings).not.toHaveBeenCalled();
  });
});
