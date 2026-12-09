import { LOG_REDACT } from '@erxes/plugin-sdk/logger';
import { pino, type LoggerOptions } from 'pino';
import { config, PLUGIN } from '#/config.ts';

/**
 * Credentials and secret fields never reach a line: the list core's logger redacts, the portal
 * token, and request addresses and queries, where a caller may have put a key.
 */
export const loggerOptions: LoggerOptions = {
  name: PLUGIN,
  level: config.logLevel,
  redact: [
    ...LOG_REDACT,
    'req.url',
    'req.query',
    'req.headers["x-portal-token"]',
    'req.headers["x-booking-key"]',
  ],
};

/** JSON logs on stdout. With OpenTelemetry on, each line carries its trace id. */
export const logger = pino(loggerOptions);
