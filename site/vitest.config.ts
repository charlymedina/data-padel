import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Génère la base de test (noms 100 % inventés) avant les tests.
    globalSetup: ['tests/setup-fixture.ts'],
  },
});
