export interface LoginLockoutPolicy {
  maxFailedAttempts: number;
  lockMinutes: number;
}
