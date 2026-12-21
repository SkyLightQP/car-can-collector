import { type UpdateVehicleSettingsInput, type VehicleSettingsView } from '../schemas/settings.schema';
export interface SettingsOperations {
    getVehicleSettings(): Promise<VehicleSettingsView>;
    updateVehicleSettings(input: UpdateVehicleSettingsInput): Promise<VehicleSettingsView>;
}
export declare function createSettingsRouter(operations: SettingsOperations): import("@trpc/server").TRPCBuiltRouter<{
    ctx: import("../trpc").Context;
    meta: object;
    errorShape: import("@trpc/server").TRPCDefaultErrorShape;
    transformer: false;
}, import("@trpc/server").TRPCDecorateCreateRouterOptions<{
    vehicle: import("@trpc/server").TRPCBuiltRouter<{
        ctx: import("../trpc").Context;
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
