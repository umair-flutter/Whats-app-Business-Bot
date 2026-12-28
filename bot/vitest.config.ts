import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: 'postgres://test:test@localhost:5432/test',
      JWT_SECRET: 'test-secret-test-secret',
      LOG_PRETTY: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});
