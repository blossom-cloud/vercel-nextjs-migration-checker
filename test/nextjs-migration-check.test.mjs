import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../nextjs-migration-check.mjs', import.meta.url));
const run = (path) => execFileSync(process.execPath, [cli, path], { encoding: 'utf8' });

test('reports the Next.js runtime, Vercel Cron, and database references', async () => {
  const app = await mkdtemp(join(tmpdir(), 'nextjs-migration-check-'));
  try {
    await writeFile(join(app, 'package.json'), JSON.stringify({ dependencies: { next: '16.0.0' } }));
    await writeFile(join(app, 'vercel.json'), JSON.stringify({ crons: [{ path: '/api/cron', schedule: '0 0 * * *' }] }));
    await writeFile(join(app, 'cron.mjs'), 'const token = process.env.CRON_SECRET;\nconst db = process.env.DATABASE_URL;');

    const report = run(app);
    assert.match(report, /KEEP  Next\.js runtime\n  package\.json/);
    assert.match(report, /REPLACE  Vercel Cron\n  vercel\.json/);
    assert.match(report, /VERIFY  HTTP cron authentication\n  cron\.mjs:1/);
    assert.match(report, /VERIFY  Database or Redis configuration\n  cron\.mjs:2/);
    assert.doesNotMatch(report, /Vercel Blob/);
  } finally {
    await rm(app, { recursive: true, force: true });
  }
});

test('scans source and package manifests while skipping secret files and symlinks', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'nextjs-migration-check-'));
  try {
    const app = join(fixture, 'apps', 'web');
    await mkdir(join(app, 'app'), { recursive: true });
    await mkdir(join(app, 'node_modules'));
    await writeFile(join(app, 'package.json'), JSON.stringify({ dependencies: { next: '16.0.0' } }));
    await writeFile(join(app, 'app', 'upload.ts'), [
      "import {",
      "  put,",
      "} from '@vercel/blob/client';",
      "const { NEXT_PUBLIC_API_ORIGIN: apiOrigin } = process.env;",
      "const deployment = process.env['VERCEL_URL'];",
      "const literal = 'TEST_SENTINEL_DO_NOT_PRINT';",
    ].join('\n'));
    await writeFile(join(app, 'next.config.mjs'), "export default { output: 'export' };");
    await writeFile(join(app, '.env.local'), "import '@vercel/analytics';\nSECRET=TEST_SENTINEL_DO_NOT_PRINT\n");
    await writeFile(join(app, 'node_modules', 'index.js'), "import '@vercel/speed-insights';");
    await writeFile(join(fixture, 'outside.js'), "import '@vercel/functions';");
    await symlink(join(fixture, 'outside.js'), join(app, 'linked.js'));

    const report = run(app);
    assert.match(report, /Vercel Blob\n  app\/upload\.ts:3/);
    assert.match(report, /Public build variables\n  app\/upload\.ts:4/);
    assert.match(report, /Vercel-specific configuration\n  app\/upload\.ts:5/);
    assert.match(report, /Static export\n  next\.config\.mjs:1/);
    assert.doesNotMatch(report, /TEST_SENTINEL|Vercel telemetry|Vercel runtime APIs|\.env\.local|linked\.js/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
