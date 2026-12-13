import { type DailyTrips, type DailyTripsInput, type DriveReplay, type DriveReplayInput, type FuelEconomyInput, type FuelEconomySummary, type LastTrip, type WeeklyTrips, type WeeklyTripsInput } from '../schemas/trips.schema';
export interface TripQueries {
    getDaily(input: DailyTripsInput): Promise<DailyTrips>;
    getLast(): Promise<LastTrip | null>;
    getWeekly(input: WeeklyTripsInput): Promise<WeeklyTrips>;
    getReplay(input: DriveReplayInput): Promise<DriveReplay>;
    getFuelEconomy(input: FuelEconomyInput): Promise<FuelEconomySummary>;
}
export declare function createTripsRouter(queries: TripQueries): import("@trpc/server").TRPCBuiltRouter<{
    ctx: import("../trpc").Context;
    meta: object;
    errorShape: import("@trpc/server").TRPCDefaultErrorShape;
    transformer: false;
}, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
    daily: import("@trpc/server").TRPCQueryProcedure<{
        input: {
            from: string;
            to: string;
        };
        output: {
            date: string;
            distanceKm: number;
            avgSpeedKph: number;
            maxSpeedKph: number;
            drivingMinutes: number;
            fuelEconomyKmPerL?: number | undefined;
            fuelUsedL?: number | undefined;
        }[];
        meta: object;
    }>;
    last: import("@trpc/server").TRPCQueryProcedure<{
        input: void;
        output: {
            startedAt: string;
            endedAt: string;
            distanceKm: number;
            maxSpeedKph: number;
            avgSpeedKph: number;
            durationMinutes: number;
        } | null;
        meta: object;
    }>;
    weekly: import("@trpc/server").TRPCQueryProcedure<{
        input: {
            weeks?: number | undefined;
        } | undefined;
        output: {
            weekStart: string;
            distanceKm: number;
            avgSpeedKph: number;
            drivingMinutes: number;
        }[];
        meta: object;
    }>;
    replay: import("@trpc/server").TRPCQueryProcedure<{
        input: {
            date?: string | undefined;
        } | undefined;
        output: {
            startedAt: string;
            endedAt: string;
            points: {
                t: number;
                speedKph: number;
                accelPct: number;
                brakeBar: number;
                steeringDeg: number;
            }[];
        }[];
        meta: object;
    }>;
    fuelEconomy: import("@trpc/server").TRPCQueryProcedure<{
        input: {
            from: string;
            to: string;
        };
        output: {
            from: string;
            to: string;
            distanceKm: number;
            fuelUsedL?: number | undefined;
            fuelEconomyKmPerL?: number | undefined;
        };
        meta: object;
    }>;
}>>;
