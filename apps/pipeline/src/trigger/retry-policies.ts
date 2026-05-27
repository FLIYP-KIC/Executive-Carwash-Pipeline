export const standardRetry = {
  maxAttempts: 5,
  minTimeoutInMs: 2000,
  maxTimeoutInMs: 60000,
  factor: 2,
  randomize: true,
} as const;

export const slowRetry = {
  maxAttempts: 3,
  minTimeoutInMs: 30000,
  maxTimeoutInMs: 300000,
  factor: 3,
  randomize: true,
} as const;

export const heavyRetry = {
  maxAttempts: 2,
  minTimeoutInMs: 60000,
  maxTimeoutInMs: 300000,
  factor: 2,
  randomize: true,
} as const;
