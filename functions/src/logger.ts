import * as logger from "firebase-functions/logger";

export function createLogger(component: string) {
  return {
    debug: (msg: string, data?: Record<string, unknown>) =>
      logger.debug(`[${component}] ${msg}`, data ?? {}),
    info: (msg: string, data?: Record<string, unknown>) =>
      logger.info(`[${component}] ${msg}`, data ?? {}),
    warn: (msg: string, data?: Record<string, unknown>) =>
      logger.warn(`[${component}] ${msg}`, data ?? {}),
    error: (msg: string, data?: Record<string, unknown>) =>
      logger.error(`[${component}] ${msg}`, data ?? {}),
  };
}

export type Logger = ReturnType<typeof createLogger>;
