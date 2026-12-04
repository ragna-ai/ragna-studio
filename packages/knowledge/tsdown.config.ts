import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'engine/ragna/index': 'src/engine/ragna/index.ts',
    'testing/index': 'src/testing/index.ts',
  },
});
