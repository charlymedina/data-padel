import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export const FIXTURE = resolve(import.meta.dirname, 'fixtures/padel-test.sqlite');

export default function setup(): void {
  execFileSync(process.execPath, ['scripts/make-fixture.mjs', '--synthetique', '--out', FIXTURE], { stdio: 'ignore' });
}
