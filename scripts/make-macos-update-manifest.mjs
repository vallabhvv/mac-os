#!/usr/bin/env node
/**
 * Generates a unified Tauri v2 updater manifest (`macos-update.json`)
 * containing both `darwin-aarch64` (Apple Silicon) and `darwin-x86_64` (Intel)
 * entries pointing to signed `.app.tar.gz` assets.
 */

import fs from 'fs';
import path from 'path';

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, '');
    const val = argv[i + 1];
    if (key && val !== undefined) out[key] = val;
  }
  return out;
}

const args = parseArgs(process.argv);
const version = args.version;
const baseUrl = (args['base-url'] || '').replace(/\/+$/, '');
const outPath = args.out || 'macos-update.json';
const notes = args.notes || 'Solapuri Streams macOS update.';

if (!version || !baseUrl) {
  console.error('Usage: make-macos-update-manifest.mjs --version <v> --base-url <url> [--arm64-tar <file>] [--arm64-sig <file>] [--x64-tar <file>] [--x64-sig <file>] [--out macos-update.json] [--notes "..."]');
  process.exit(1);
}

const platforms = {};

function addPlatform(targetKey, tarPath, sigPath) {
  if (!tarPath || !sigPath) return;
  if (!fs.existsSync(tarPath)) throw new Error(`Tarball not found: ${tarPath}`);
  if (!fs.existsSync(sigPath)) throw new Error(`Signature not found: ${sigPath}`);
  const signature = fs.readFileSync(sigPath, 'utf8').trim();
  const fileName = encodeURIComponent(path.basename(tarPath));
  platforms[targetKey] = {
    signature,
    url: `${baseUrl}/${fileName}`,
  };
}

addPlatform('darwin-aarch64', args['arm64-tar'], args['arm64-sig']);
addPlatform('darwin-x86_64', args['x64-tar'], args['x64-sig']);

if (Object.keys(platforms).length === 0) {
  throw new Error('At least one macOS platform (--arm64-tar/--arm64-sig or --x64-tar/--x64-sig) must be provided.');
}

const manifest = {
  version: version.replace(/^v/, ''),
  notes,
  pub_date: new Date().toISOString(),
  platforms,
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Wrote ${outPath} with platforms: ${Object.keys(platforms).join(', ')}`);
