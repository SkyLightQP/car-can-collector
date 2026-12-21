import { protectedProcedure, router } from '../trpc';
import {
  type UpdateVehicleSettingsInput,
  updateVehicleSettingsInputSchema,
  vehicleSettingsSchema,
  type VehicleSettingsView,
} from '../schemas/settings.schema';

export interface SettingsOperations {
  getVehicleSettings(): Promise<VehicleSettingsView>;
  updateVehicleSettings(input: UpdateVehicleSettingsInput): Promise<VehicleSettingsView>;
}

export function createSettingsRouter(operations: SettingsOperations) {
  return router({
    vehicle: router({
      get: protectedProcedure.output(vehicleSettingsSchema).query(() => operations.getVehicleSettings()),
      update: protectedProcedure
        .input(updateVehicleSettingsInputSchema)
        .output(vehicleSettingsSchema)
        .mutation(({ input }) => operations.updateVehicleSettings(input)),
    }),
  });
}
