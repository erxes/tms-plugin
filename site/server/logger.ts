import pino from 'pino';
import { logLevel } from './config.ts';

/**
 * The site's structured log. Headers that carry tokens or keys are redacted, should a request
 * or an error ever be logged whole.
 */
export const logger = pino({
  name: 'tms-site',
  level: logLevel(),
  redact: {
    paths: [
      '*.headers.authorization',
      '*.headers["x-portal-token"]',
      '*.headers.cookie',
      '*.headers["x-booking-key"]',
      '*.headers["set-cookie"]',
      'headers.authorization',
      'headers["x-portal-token"]',
      'headers.cookie',
      'headers["x-booking-key"]',
      'headers["set-cookie"]',
    ],
    censor: '[redacted]',
  },
});
