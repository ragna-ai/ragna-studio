import { test as setup } from '@playwright/test';
import { resetDatabase } from './worker-accounts';

setup('reset the test database', () => {
  resetDatabase();
});
