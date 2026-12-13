import { createCallerFactory } from '../trpc';
import type { FuelEconomySummary, LastTrip } from '@app/trpc';
import { createTripsRouter, type TripQueries } from './trips.router';

const user = { id: 'user-1', email: 'me@example.com', name: '나' };

const lastTrip: LastTrip = {
  startedAt: '2026-09-24T09:24:00.000Z',
  endedAt: '2026-09-24T10:24:00.000Z',
  distanceKm: 35.7,
  maxSpeedKph: 89,
  avgSpeedKph: 36,
  durationMinutes: 60,
};

const fuelEconomy: FuelEconomySummary = {
  from: '2026-12-01',
  to: '2026-12-03',
  distanceKm: 100,
  fuelUsedL: 6.06,
  fuelEconomyKmPerL: 16.5,
};

function setup() {
  const getDaily = jest.fn().mockResolvedValue([]);
  const getLast = jest.fn().mockResolvedValue(lastTrip);
  const getWeekly = jest.fn().mockResolvedValue([]);
  const getReplay = jest.fn().mockResolvedValue([]);
  const getFuelEconomy = jest.fn().mockResolvedValue(fuelEconomy);
  const queries: TripQueries = { getDaily, getLast, getWeekly, getReplay, getFuelEconomy };
  const caller = createCallerFactory(createTripsRouter(queries))({ user });
  return { caller, getDaily, getLast, getWeekly, getReplay, getFuelEconomy };
}

describe('trips router', () => {
  describe('daily', () => {
    it('기간을 그대로 전달한다', async () => {
      const { caller, getDaily } = setup();
      await caller.daily({ from: '2026-09-01', to: '2026-09-07' });
      expect(getDaily).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-07' });
    });

    it('하루짜리 기간(from = to)을 허용한다', async () => {
      const { caller } = setup();
      await expect(caller.daily({ from: '2026-09-01', to: '2026-09-01' })).resolves.toEqual([]);
    });

    it('92일(양 끝 포함)까지 허용한다', async () => {
      const { caller } = setup();
      await expect(caller.daily({ from: '2026-01-01', to: '2026-04-02' })).resolves.toEqual([]);
    });

    it('93일은 BAD_REQUEST 로 거절한다', async () => {
      const { caller, getDaily } = setup();
      await expect(caller.daily({ from: '2026-01-01', to: '2026-04-03' })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      expect(getDaily).not.toHaveBeenCalled();
    });

    it('from 이 to 보다 늦으면 BAD_REQUEST 로 거절한다', async () => {
      const { caller } = setup();
      await expect(caller.daily({ from: '2026-09-07', to: '2026-09-01' })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    });

    it.each([
      ['9999-12-31', '9999-12-31'],
      ['0000-01-01', '0000-01-01'],
      ['1999-12-31', '1999-12-31'],
      ['2100-01-01', '2100-01-01'],
    ])('지원 범위 밖 연도 %s ~ %s 는 BAD_REQUEST 로 거절한다', async (from, to) => {
      const { caller, getDaily } = setup();
      await expect(caller.daily({ from, to })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      expect(getDaily).not.toHaveBeenCalled();
    });

    it('지원 범위 경계(2000-01-01, 2099-12-31)는 허용한다', async () => {
      const { caller } = setup();
      await expect(caller.daily({ from: '2000-01-01', to: '2000-01-01' })).resolves.toEqual([]);
      await expect(caller.daily({ from: '2099-12-31', to: '2099-12-31' })).resolves.toEqual([]);
    });

    it.each(['2026-9-1', '2026-02-30', '2026-13-01', '2026-09-01T00:00:00Z'])(
      '잘못된 날짜 %p 는 BAD_REQUEST 로 거절한다',
      async (from) => {
        const { caller, getDaily } = setup();
        await expect(caller.daily({ from, to: '2026-09-07' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(getDaily).not.toHaveBeenCalled();
      }
    );
  });

  describe('fuelEconomy', () => {
    it('기간을 그대로 전달하고 기간 연비를 반환한다', async () => {
      const { caller, getFuelEconomy } = setup();
      await expect(caller.fuelEconomy({ from: '2026-12-01', to: '2026-12-03' })).resolves.toEqual(fuelEconomy);
      expect(getFuelEconomy).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-03' });
    });

    it('93일은 BAD_REQUEST 로 거절한다', async () => {
      const { caller, getFuelEconomy } = setup();
      await expect(caller.fuelEconomy({ from: '2026-01-01', to: '2026-04-03' })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      expect(getFuelEconomy).not.toHaveBeenCalled();
    });
  });

  describe('last', () => {
    it('최근 주행을 반환한다', async () => {
      const { caller } = setup();
      await expect(caller.last()).resolves.toEqual(lastTrip);
    });

    it('주행이 없으면 null 을 반환한다', async () => {
      const { caller, getLast } = setup();
      getLast.mockResolvedValue(null);
      await expect(caller.last()).resolves.toBeNull();
    });
  });

  describe('weekly', () => {
    it('입력 없이 호출하면 weeks=6 으로 조회한다', async () => {
      const { caller, getWeekly } = setup();
      await caller.weekly();
      expect(getWeekly).toHaveBeenCalledWith({ weeks: 6 });
    });

    it('weeks 를 넘기면 그대로 전달한다', async () => {
      const { caller, getWeekly } = setup();
      await caller.weekly({ weeks: 12 });
      expect(getWeekly).toHaveBeenCalledWith({ weeks: 12 });
    });

    it.each([0, 27])('weeks=%p 는 BAD_REQUEST 로 거절한다', async (weeks) => {
      const { caller } = setup();
      await expect(caller.weekly({ weeks })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('출력의 drivingMinutes 가 정수가 아니면 INTERNAL_SERVER_ERROR 로 실패한다', async () => {
      const { caller, getWeekly } = setup();
      getWeekly.mockResolvedValue([{ weekStart: '2026-09-21', distanceKm: 1, avgSpeedKph: 1, drivingMinutes: 1.5 }]);
      await expect(caller.weekly()).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    });
  });

  describe('replay', () => {
    it('입력 없이 호출하면 빈 입력으로 전달한다', async () => {
      const { caller, getReplay } = setup();
      await caller.replay();
      expect(getReplay).toHaveBeenCalledWith({});
    });

    it('없어진 range 는 버리고 빈 입력으로 전달한다', async () => {
      const { caller, getReplay } = setup();
      await caller.replay({ range: 'last' } as never);
      expect(getReplay).toHaveBeenCalledWith({});
    });

    it('날짜를 그대로 전달한다', async () => {
      const { caller, getReplay } = setup();
      await caller.replay({ date: '2026-10-20' });
      expect(getReplay).toHaveBeenCalledWith({ date: '2026-10-20' });
    });

    it.each(['2026-10-2', '2026-02-30', '1999-12-31', '2026-10-20T00:00:00Z'])(
      '잘못된 날짜 %p 는 BAD_REQUEST 로 거절한다',
      async (date) => {
        const { caller, getReplay } = setup();
        await expect(caller.replay({ date })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(getReplay).not.toHaveBeenCalled();
      }
    );

    it('출력의 t 가 정수가 아니면 INTERNAL_SERVER_ERROR 로 실패한다', async () => {
      const { caller, getReplay } = setup();
      getReplay.mockResolvedValue([
        {
          startedAt: '2026-10-25T00:00:00.000Z',
          endedAt: '2026-10-25T00:00:00.000Z',
          points: [{ t: 1.5, speedKph: 0, accelPct: 0, brakeBar: 0, steeringDeg: 0 }],
        },
      ]);
      await expect(caller.replay({})).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    });
  });
});
