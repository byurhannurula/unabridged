import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { config } from '../config.ts';
import { getMeta, setMeta } from '../db.ts';
import { mergeConfigs, parseSiteConfig, type SiteConfig } from './parse.ts';

export type ResolvedConfig = {
  config: SiteConfig;
  files: string[];
};

type Source = 'custom' | 'standard';

// Parsed configs are tiny, but there are ~2000 of them; cache on demand only.
const cache = new Map<string, SiteConfig>();

function dirFor(source: Source): string {
  return source === 'custom' ? config.customConfigDir : config.siteConfigDir;
}

function safeName(name: string): string {
  const base = path.basename(name);
  if (!/^[a-z0-9.\-_]+\.txt$/i.test(base)) throw new Error(`Invalid config file name: ${name}`);
  return base;
}

function load(source: Source, file: string): SiteConfig | null {
  const key = `${source}/${file}`;
  if (cache.has(key)) return cache.get(key)!;
  let parsed: SiteConfig;
  try {
    parsed = parseSiteConfig(fs.readFileSync(path.join(dirFor(source), file), 'utf8'));
  } catch {
    // Not cached: every new host has several missing candidates, and a failed read is cheap.
    return null;
  }
  cache.set(key, parsed);
  return parsed;
}

/** Candidate file names, most specific first: www.a.b.com -> a.b.com.txt, .b.com.txt, .com.txt */
export function candidateFiles(hostname: string): string[] {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  const files = [`${host}.txt`];
  const parts = host.split('.');
  for (let i = 1; i < parts.length; i++) files.push(`.${parts.slice(i).join('.')}.txt`);
  return files;
}

export function resolveConfig(url: string): ResolvedConfig | null {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return null;
  }
  let merged: SiteConfig | null = null;
  const files: string[] = [];
  for (const source of ['custom', 'standard'] as Source[]) {
    for (const file of candidateFiles(hostname)) {
      const found = load(source, file);
      if (found) {
        merged = merged ? mergeConfigs(merged, found) : found;
        files.push(`${source}/${file}`);
        break;
      }
    }
  }
  const global = load('custom', 'global.txt') ?? load('standard', 'global.txt');
  if (global) {
    merged = merged ? mergeConfigs(merged, global) : global;
  }
  return merged ? { config: merged, files } : null;
}

export function listConfigs(source: Source, query = ''): string[] {
  try {
    const q = query.toLowerCase();
    return fs
      .readdirSync(dirFor(source))
      .filter((f) => f.endsWith('.txt') && (!q || f.includes(q)))
      .toSorted();
  } catch {
    return [];
  }
}

export function readConfig(source: Source, name: string): string | null {
  try {
    return fs.readFileSync(path.join(dirFor(source), safeName(name)), 'utf8');
  } catch {
    return null;
  }
}

export function writeCustomConfig(name: string, body: string): void {
  const file = safeName(name);
  parseSiteConfig(body);
  fs.mkdirSync(config.customConfigDir, { recursive: true });
  fs.writeFileSync(path.join(config.customConfigDir, file), body);
  cache.delete(`custom/${file}`);
}

export function deleteCustomConfig(name: string): void {
  const file = safeName(name);
  fs.rmSync(path.join(config.customConfigDir, file), { force: true });
  cache.delete(`custom/${file}`);
}

/** Minimal ustar reader; the upstream tarball only holds regular files and directories. */
function* untar(buffer: Buffer): Generator<{ name: string; data: Buffer }> {
  let offset = 0;
  let longName: string | null = null;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start: number, length: number) =>
      header
        .subarray(start, start + length)
        .toString('utf8')
        .replace(/\0.*$/s, '');
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    const prefix = field(345, 155);
    let name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    const dataStart = offset + 512;
    const data = buffer.subarray(dataStart, dataStart + size);
    offset = dataStart + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = data.toString('utf8').replace(/\0.*$/s, '');
      continue;
    }
    if (type === '0' || type === '\0') yield { name, data };
  }
}

export type UpdateResult = { files: number; updatedAt: number };

let updating: Promise<UpdateResult> | null = null;

export function updateSiteConfigs(): Promise<UpdateResult> {
  updating ??= (async () => {
    try {
      const response = await fetch(config.siteConfigRepo, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`Rule download failed: HTTP ${response.status}`);
      const tar = gunzipSync(Buffer.from(await response.arrayBuffer()));
      const staging = `${config.siteConfigDir}.staging`;
      fs.rmSync(staging, { recursive: true, force: true });
      fs.mkdirSync(staging, { recursive: true });
      let files = 0;
      for (const entry of untar(tar)) {
        const base = path.basename(entry.name);
        // Only top-level rule files; skip README and nested folders.
        if (entry.name.split('/').length !== 2 || !base.endsWith('.txt')) continue;
        fs.writeFileSync(path.join(staging, base), entry.data);
        files++;
      }
      if (files < 100) throw new Error(`Rule download looks wrong: only ${files} files`);
      fs.rmSync(config.siteConfigDir, { recursive: true, force: true });
      fs.renameSync(staging, config.siteConfigDir);
      for (const key of cache.keys()) if (key.startsWith('standard/')) cache.delete(key);
      const updatedAt = Date.now();
      setMeta('siteconfig_updated_at', String(updatedAt));
      setMeta('siteconfig_files', String(files));
      setMeta('siteconfig_error', '');
      return { files, updatedAt };
    } catch (error) {
      setMeta('siteconfig_error', (error as Error).message);
      throw error;
    } finally {
      updating = null;
    }
  })();
  return updating;
}

export function siteConfigStatus() {
  return {
    files: Number(getMeta('siteconfig_files') ?? listConfigs('standard').length),
    customFiles: listConfigs('custom').length,
    updatedAt: Number(getMeta('siteconfig_updated_at') ?? 0) || null,
    error: getMeta('siteconfig_error') || null,
    updating: updating !== null,
  };
}
