import { config } from '@repo/config';

type OverridableConfigKey =
  | 'emailClassifyModelProvider'
  | 'emailClassifyModel'
  | 'lmStudioApiBaseUrl'
  | 'googleVertexProjectId'
  | 'googleVertexLocation';

const overriddenKeys = new Set<OverridableConfigKey>();

export function overrideConfig(key: OverridableConfigKey, value: string): void {
  Object.defineProperty(config, key, { get: () => value, configurable: true });
  overriddenKeys.add(key);
}

export function restoreConfig(): void {
  for (const key of overriddenKeys) Reflect.deleteProperty(config, key);
  overriddenKeys.clear();
}
