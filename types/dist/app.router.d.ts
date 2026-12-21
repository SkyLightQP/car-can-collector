import { type ApiKeyOperations } from './routers/api-key.router';
import { type MaintenanceOperations } from './routers/maintenance.router';
import { type OAuthConnectionOperations } from './routers/oauth-connection.router';
import { type SettingsOperations } from './routers/settings.router';
import { type TripQueries } from './routers/trips.router';
import { type VehicleQueries } from './routers/vehicle.router';
export interface AppRouterDeps {
    vehicle: VehicleQueries;
    trips: TripQueries;
    maintenance: MaintenanceOperations;
    apiKeys: ApiKeyOperations;
    oauthConnections: OAuthConnectionOperations;
    settings: SettingsOperations;
}
export declare function createAppRouter(deps: AppRouterDeps): import("@trpc/server").TRPCBuiltRouter<{
    ctx: import("./trpc").Context;
    meta: object;
    errorShape: import("@trpc/server").TRPCDefaultErrorShape;
    transformer: false;
}, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
    vehicle: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
        meta: object;
        errorShape: import("@trpc/server").TRPCDefaultErrorShape;
        transformer: false;
    }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
        status: import("@trpc/server").TRPCQueryProcedure<{
            input: void;
            output: {
                measuredAt: string;
                engineOn: boolean;
                odometerKm: number;
                batteryVoltageV: number | null;
                tires: {
                    frontLeft: number | null;
                    frontRight: number | null;
                    rearLeft: number | null;
                    rearRight: number | null;
                };
                tpmsWarnLamp: boolean;
                tpmsStatus: string;
            } | null;
            meta: object;
        }>;
        batteryHistory: import("@trpc/server").TRPCQueryProcedure<{
            input: {
                days?: number | undefined;
            } | undefined;
            output: {
                date: string;
                voltageV: number | null;
            }[];
            meta: object;
        }>;
    }>>;
    trips: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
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
    maintenance: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
        meta: object;
        errorShape: import("@trpc/server").TRPCDefaultErrorShape;
        transformer: false;
    }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
        alerts: import("@trpc/server").TRPCQueryProcedure<{
            input: void;
            output: {
                currentOdometerKm: number | null;
                alerts: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid";
                    intervalKm: number;
                    warningKm: number;
                    lastRecord: {
                        id: string;
                        performedOn: string;
                        odometerKm: number;
                    } | null;
                    dueAtKm: number | null;
                    remainingKm: number | null;
                    status: "normal" | "warning" | "critical" | null;
                }[];
            };
            meta: object;
        }>;
        records: import("@trpc/server").TRPCBuiltRouter<{
            ctx: import("./trpc").Context;
            meta: object;
            errorShape: import("@trpc/server").TRPCDefaultErrorShape;
            transformer: false;
        }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
            list: import("@trpc/server").TRPCQueryProcedure<{
                input: void;
                output: {
                    id: string;
                    type: "engine_oil" | "brake_pad" | "brake_fluid" | "other";
                    item: string;
                    performedOn: string;
                    odometerKm: number;
                    costKrw: number;
                    note: string;
                }[];
                meta: object;
            }>;
            create: import("@trpc/server").TRPCMutationProcedure<{
                input: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid" | "other";
                    item: string;
                    performedOn: string;
                    odometerKm: number;
                    costKrw: number;
                    note?: string | undefined;
                };
                output: {
                    id: string;
                    type: "engine_oil" | "brake_pad" | "brake_fluid" | "other";
                    item: string;
                    performedOn: string;
                    odometerKm: number;
                    costKrw: number;
                    note: string;
                };
                meta: object;
            }>;
            update: import("@trpc/server").TRPCMutationProcedure<{
                input: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid" | "other";
                    item: string;
                    performedOn: string;
                    odometerKm: number;
                    costKrw: number;
                    id: string;
                    note?: string | undefined;
                };
                output: {
                    id: string;
                    type: "engine_oil" | "brake_pad" | "brake_fluid" | "other";
                    item: string;
                    performedOn: string;
                    odometerKm: number;
                    costKrw: number;
                    note: string;
                };
                meta: object;
            }>;
            delete: import("@trpc/server").TRPCMutationProcedure<{
                input: {
                    id: string;
                };
                output: {
                    id: string;
                };
                meta: object;
            }>;
        }>>;
        schedules: import("@trpc/server").TRPCBuiltRouter<{
            ctx: import("./trpc").Context;
            meta: object;
            errorShape: import("@trpc/server").TRPCDefaultErrorShape;
            transformer: false;
        }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
            list: import("@trpc/server").TRPCQueryProcedure<{
                input: void;
                output: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid";
                    intervalKm: number;
                    warningKm: number;
                    enabled: boolean;
                }[];
                meta: object;
            }>;
            update: import("@trpc/server").TRPCMutationProcedure<{
                input: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid";
                    intervalKm: number;
                    warningKm: number;
                    enabled: boolean;
                };
                output: {
                    type: "engine_oil" | "brake_pad" | "brake_fluid";
                    intervalKm: number;
                    warningKm: number;
                    enabled: boolean;
                };
                meta: object;
            }>;
        }>>;
    }>>;
    apiKeys: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
        meta: object;
        errorShape: import("@trpc/server").TRPCDefaultErrorShape;
        transformer: false;
    }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
        list: import("@trpc/server").TRPCQueryProcedure<{
            input: void;
            output: {
                id: string;
                name: string;
                prefix: string;
                createdAt: string;
            }[];
            meta: object;
        }>;
        create: import("@trpc/server").TRPCMutationProcedure<{
            input: {
                name: string;
            };
            output: {
                id: string;
                name: string;
                prefix: string;
                createdAt: string;
                key: string;
            };
            meta: object;
        }>;
        delete: import("@trpc/server").TRPCMutationProcedure<{
            input: {
                id: string;
            };
            output: {
                id: string;
            };
            meta: object;
        }>;
    }>>;
    oauthConnections: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
        meta: object;
        errorShape: import("@trpc/server").TRPCDefaultErrorShape;
        transformer: false;
    }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
        list: import("@trpc/server").TRPCQueryProcedure<{
            input: void;
            output: {
                id: string;
                clientId: string;
                clientName: string | null;
                scopes: string[];
                connectedAt: string;
                lastTokenIssuedAt: string | null;
            }[];
            meta: object;
        }>;
        revoke: import("@trpc/server").TRPCMutationProcedure<{
            input: {
                id: string;
            };
            output: {
                id: string;
            };
            meta: object;
        }>;
    }>>;
    settings: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("./trpc").Context;
        meta: object;
        errorShape: import("@trpc/server").TRPCDefaultErrorShape;
        transformer: false;
    }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
        vehicle: import("@trpc/server").TRPCBuiltRouter<{
            ctx: import("./trpc").Context;
            meta: object;
            errorShape: import("@trpc/server").TRPCDefaultErrorShape;
            transformer: false;
        }, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
            get: import("@trpc/server").TRPCQueryProcedure<{
                input: void;
                output: {
                    model: string;
                    plateNumber: string;
                    recommendedTirePsi: number;
                };
                meta: object;
            }>;
            update: import("@trpc/server").TRPCMutationProcedure<{
                input: {
                    model: string;
                    plateNumber: string;
                    recommendedTirePsi: number;
                };
                output: {
                    model: string;
                    plateNumber: string;
                    recommendedTirePsi: number;
                };
                meta: object;
            }>;
        }>>;
    }>>;
}>>;
export type AppRouter = ReturnType<typeof createAppRouter>;
