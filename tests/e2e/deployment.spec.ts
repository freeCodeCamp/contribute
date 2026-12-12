import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import cloudflareConfig from '../../cloudflare.config';

const packagedWorker = '.cloudflare/output/v1/workers/default';

test('the deployment package preserves the Worker settings', () => {
  const config: unknown = JSON.parse(
    readFileSync(join(packagedWorker, 'worker.config.json'), 'utf8')
  );
  expect(config).toEqual({
    ...cloudflareConfig.worker,
    env: { ASSETS: { type: 'assets' } }
  });
});

test('the deployment package keeps the Workers asset files', () => {
  for (const file of ['_headers', '_redirects', '404.html', 'index.html']) {
    expect(existsSync(join(packagedWorker, 'assets', file)), file).toBe(true);
  }
});
