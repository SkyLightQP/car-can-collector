export type { AppRouter } from './app.router';
export type { BatteryHistory, BatteryHistoryInput, VehicleStatus } from './schemas/vehicle.schema';
export type {
  DailyTrip,
  DailyTrips,
  DailyTripsInput,
  DriveReplay,
  DriveReplayInput,
  DriveReplayPoint,
  DriveReplaySession,
  FuelEconomyInput,
  FuelEconomySummary,
  LastTrip,
  WeeklyTrip,
  WeeklyTrips,
  WeeklyTripsInput,
} from './schemas/trips.schema';
export type {
  CreateMaintenanceRecordInput,
  DeleteMaintenanceRecordInput,
  MaintenanceAlert,
  MaintenanceAlerts,
  MaintenanceRecordView,
  MaintenanceScheduleView,
  MaintenanceStatus,
  MaintenanceType,
  ScheduledMaintenanceType,
  UpdateMaintenanceRecordInput,
  UpdateMaintenanceScheduleInput,
} from './schemas/maintenance.schema';
export type { ApiKeyView, CreateApiKeyInput, CreatedApiKey, DeleteApiKeyInput } from './schemas/api-key.schema';
export type { OAuthConnectionView, RevokeOAuthConnectionInput } from './schemas/oauth-connection.schema';
export type { UpdateVehicleSettingsInput, VehicleSettingsView } from './schemas/settings.schema';
