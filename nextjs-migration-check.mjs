#!/usr/bin/env node
/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 BoltOps, LLC
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { constants } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';

const excludedDirectories = new Set(['node_modules', 'out', 'dist', 'build', 'coverage', 'vendor']);
const sourceFile = /\.[cm]?[jt]sx?$/i;
const maxFileSize = 1024 * 1024;
const evidenceLimit = 6;
const checks = {
  next: ['KEEP', 'Next.js runtime', 'Run your production build on Node.js. Check your Node version and package build and start scripts.'],
  cron: ['REPLACE', 'Vercel Cron', 'Schedule the same work on the new host. Verify its timezone and keep only one scheduler active at cutover.'],
  cronAuth: ['VERIFY', 'HTTP cron authentication', 'If the new scheduler calls your existing cron route, send the expected bearer token. A scheduled command can call the job directly.'],
  blob: ['VERIFY', 'Vercel Blob', 'Test access from the new runtime or copy your objects and update the code and stored references that use them.'],
  data: ['VERIFY', 'Database or Redis configuration', 'Keep the existing service if the new host can reach it. If you move the data, verify the import and update the connection.'],
  functions: ['VERIFY', 'Vercel runtime APIs', 'Check the Platform APIs you use. Replace any Vercel-specific request context or background work with an equivalent on the new host.'],
  telemetry: ['VERIFY', 'Vercel telemetry', 'Check whether analytics or performance events arrive from your new deployment. Remove or replace the integration if needed.'],
  vercel: ['VERIFY', 'Vercel-specific configuration', 'Recreate any required Vercel environment setting on the new host, or configure the feature in Next.js or your reverse proxy.'],
  publicEnv: ['VERIFY', 'Public build variables', 'Set NEXT_PUBLIC_ variables before the production build. Rebuild when their values change.'],
  export: ['VERIFY', 'Static export', 'Serve the out directory for a static export. If the app needs a server runtime, change the output configuration and run the Node.js build.'],
  incomplete: ['VERIFY', 'Files skipped', 'Review these files with the migration guide. The checker did not inspect their contents completely.'],
};
const packages = new Map([
  ['next', 'next'],
  ['@vercel/blob', 'blob'],
  ['@vercel/kv', 'data'],
  ['@vercel/postgres', 'data'],
  ['@vercel/functions', 'functions'],
  ['@vercel/edge', 'functions'],
  ['@vercel/analytics', 'telemetry'],
  ['@vercel/speed-insights', 'telemetry'],
]);

function checkForVariable(name) {
  if (name === 'CRON_SECRET') return 'cronAuth';
  if (/^BLOB_(?:READ_WRITE_TOKEN|STORE_ID)$/.test(name)) return 'blob';
  if (/^(?:DATABASE_URL$|POSTGRES_|KV_(?:URL$|REST_API_)|REDIS_URL$)/.test(name)) return 'data';
  if (/^VERCEL(?:_|$)/.test(name)) return 'vercel';
  if (name.startsWith('NEXT_PUBLIC_')) return 'publicEnv';
}

async function* projectFiles(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      yield { path: root, unreadable: true };
      return;
    }
    throw error;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory() && !excludedDirectories.has(entry.name)) {
      yield* projectFiles(path);
    } else if (entry.isFile() && (/^(package|vercel)\.json$/.test(entry.name) || sourceFile.test(entry.name))) {
      yield { path };
    }
  }
}

async function readSource(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxFileSize) return;
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length);
      if (!bytesRead) return buffer.toString('utf8', 0, length);
      length += bytesRead;
    }
  } finally {
    await file.close();
  }
}

function inspectManifest(name, text, note) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    note('incomplete');
    return;
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    note('incomplete');
    return;
  }
  if (name === 'vercel.json') {
    if (manifest.crons?.length) note('cron');
    if (Object.keys(manifest).some(key => key !== 'crons' && key !== '$schema')) note('vercel');
    return;
  }

  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const dependency of Object.keys(manifest[field] ?? {})) {
      const check = packages.get(dependency);
      if (check) note(check);
    }
  }
}

function inspectCode(name, source, note) {
  const at = (offset) => 1 + (source.slice(0, offset).match(/\n/g)?.length ?? 0);
  const imports = /\b(?:from\s+|import\s*(?:\(\s*)?|require\s*\(\s*)['"](@vercel\/[\w-]+)(?:\/[^'"]*)?['"]/g;
  for (const match of source.matchAll(imports)) {
    const check = packages.get(match[1]);
    if (check) note(check, () => at(match.index));
  }
  const variables = /\bprocess\s*\.\s*env\s*(?:\.\s*([A-Z][A-Z0-9_]*)\b|\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\])/g;
  for (const match of source.matchAll(variables)) {
    const check = checkForVariable(match[1] ?? match[2]);
    if (check) note(check, () => at(match.index));
  }
  const destructuring = /\b(?:const|let|var)\s*\{([^{}]+)\}\s*=\s*process\s*\.\s*env\b/g;
  for (const match of source.matchAll(destructuring)) {
    for (const item of match[1].split(',')) {
      const variable = item.trim().match(/^([A-Z][A-Z0-9_]*)(?:\s*[:=]|$)/)?.[1];
      if (!variable) continue;
      const check = checkForVariable(variable);
      if (check) note(check, () => at(match.index));
    }
  }
  const blobUrl = /https?:\/\/[\w.-]+\.blob\.vercel-storage\.com\b/.exec(source);
  if (blobUrl) note('blob', () => at(blobUrl.index));
  if (/^next\.config\./.test(name)) {
    const match = /\boutput\s*:\s*['"]export['"]/.exec(source);
    if (match) note('export', () => at(match.index));
  }
}

async function scanProject(root) {
  const results = new Map();
  for await (const { path, unreadable } of projectFiles(root)) {
    const name = basename(path);
    const seen = new Set();
    function note(check, getLine) {
      if (seen.has(check)) return;
      seen.add(check);
      const result = results.get(check) ?? { evidence: [], count: 0 };
      result.count += 1;
      if (result.evidence.length < evidenceLimit) {
        const label = (relative(root, path) || '.').replace(/[\x00-\x1f\x7f]/g, '?');
        result.evidence.push(getLine ? label + ':' + getLine() : label);
      }
      results.set(check, result);
    }
    let source;
    if (!unreadable) {
      try {
        source = await readSource(path);
      } catch (error) {
        if (!['EACCES', 'EPERM', 'ENOENT', 'ELOOP'].includes(error.code)) throw error;
      }
    }
    if (source === undefined) note('incomplete');
    else if (name.endsWith('.json')) inspectManifest(name, source, note);
    else inspectCode(name, source, note);
  }
  return results;
}

const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log('Usage: node nextjs-migration-check.mjs [project-directory]');
  console.log('Prints a local migration checklist with source locations. No network or file writes.');
} else if (args.length > 1 || args[0]?.startsWith('-')) {
  console.error('Usage: node nextjs-migration-check.mjs [project-directory]');
  process.exitCode = 2;
} else {
  try {
    const root = resolve(args[0] ?? '.');
    if (!(await stat(root)).isDirectory()) throw new Error();
    const results = await scanProject(root);
    console.log('Next.js migration check');
    if (!results.has('next')) console.log('No Next.js dependency found. Check that you selected your app or workspace directory.');
    for (const [check, [action, title, advice]] of Object.entries(checks)) {
      const result = results.get(check);
      if (!result) continue;
      const remaining = result.count - result.evidence.length;
      console.log('\n' + action + '  ' + title);
      console.log('  ' + result.evidence.join(', ') + (remaining ? ' (+' + remaining + ' more)' : ''));
      console.log('  ' + advice);
    }
    console.log('\nAlso check dashboard settings and integrations, then test a production build on the destination.');
  } catch {
    console.error('Could not inspect the project directory. Check the path and read permissions.');
    process.exitCode = 1;
  }
}
