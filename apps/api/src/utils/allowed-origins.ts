import { config } from '@repo/config';

/** Used by CORS and the WS origin check. Always includes the web app origin. */
export const allowedOrigins = [config.appUrl, ...config.trustedOrigins];
