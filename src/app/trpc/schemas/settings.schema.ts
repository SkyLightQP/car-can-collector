import { z } from 'zod';

export const vehicleSettingsSchema = z.object({
  model: z.string(),
  plateNumber: z.string(),
  recommendedTirePsi: z.number(),
});
export type VehicleSettingsView = z.infer<typeof vehicleSettingsSchema>;

export const updateVehicleSettingsInputSchema = z.object({
  model: z.string().trim().max(30),
  plateNumber: z.string().trim().max(30),
  recommendedTirePsi: z.number().positive().max(100),
});
export type UpdateVehicleSettingsInput = z.infer<typeof updateVehicleSettingsInputSchema>;
