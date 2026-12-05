import { config } from '@repo/config';

// The AI SDK reads this JS global, not the env, so the config flag is bridged here before any call.
if (!config.aiSdkLogWarnings) {
  globalThis.AI_SDK_LOG_WARNINGS = false;
}

export * from './providers';
export * from './usage';
export * from './vendors';
