import { z } from 'zod';
export declare const vehicleSettingsSchema: z.ZodObject<{
    model: z.ZodString;
    plateNumber: z.ZodString;
    recommendedTirePsi: z.ZodNumber;
}, z.core.$strip>;
export type VehicleSettingsView = z.infer<typeof vehicleSettingsSchema>;
export declare const updateVehicleSettingsInputSchema: z.ZodObject<{
    model: z.ZodString;
    plateNumber: z.ZodString;
    recommendedTirePsi: z.ZodNumber;
}, z.core.$strip>;
export type UpdateVehicleSettingsInput = z.infer<typeof updateVehicleSettingsInputSchema>;
