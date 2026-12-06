/**
 * Provider keys: where they are kept, and the one rule — they never leave
 * this machine except to the provider they belong to.
 *
 * Looked up in this order:
 *   1. the environment: ANTEVO_<ID>_KEY, then the provider's usual variable
 *      (FMP_API_KEY and the like), so CI and servers need no store at all;
 *   2. the OS keychain, through the tool the OS already ships: `security` on
 *      macOS, `secret-tool` (libsecret) on Linux;
 *   3. ~/.antevo/keys.json at 0600, where there is no keychain tool (Windows,
 *      a bare Linux). Said when used, never silently.
 *
 * No native module, for the same reason store.ts gives: `npx @antevo/cli` must
 * not become a compile step.
 *
 * On macOS, `security add-generic-password -w <key>` puts the key on the
 * command line of a process that lives for milliseconds; anything already
 * running as this user could read it in that window. That is the price of no
 * native module, and it is the same user who could read keys.json anyway.
 */
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_DIR } from '../config.js';

const SERVICE = 'antevo-cli';
export const KEYS_PATH = join(CONFIG_DIR, 'keys.json');

export type KeyWhere = 'env' | 'keychain' | 'file';

function run(cmd: string, args: string[], input?: string): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: 10_000 }, (err, stdout) => {
      resolve({ ok: !err, out: String(stdout ?? '').trim() });
    });
    if (input !== undefined) { child.stdin?.end(input); }
  });
}

export function envNames(id: string, usual?: string): string[] {
  return [`ANTEVO_${id.toUpperCase()}_KEY`, ...(usual ? [usual] : [])];
}

async function readFileKeys(): Promise<Record<string, string>> {
  try { return JSON.parse(await readFile(KEYS_PATH, 'utf8')); } catch { return {}; }
}

async function writeFileKeys(keys: Record<string, string>): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  await writeFile(KEYS_PATH, JSON.stringify(keys, null, 2), { mode: 0o600 });
  await chmod(KEYS_PATH, 0o600);
}

export async function getKey(id: string, usualEnv?: string, env = process.env): Promise<{ key: string; where: KeyWhere } | null> {
  for (const name of envNames(id, usualEnv)) {
    const v = env[name]?.trim();
    if (v) return { key: v, where: 'env' };
  }
  if (process.platform === 'darwin') {
    const r = await run('security', ['find-generic-password', '-s', SERVICE, '-a', id, '-w']);
    if (r.ok && r.out) return { key: r.out, where: 'keychain' };
  } else if (process.platform === 'linux') {
    const r = await run('secret-tool', ['lookup', 'service', SERVICE, 'provider', id]);
    if (r.ok && r.out) return { key: r.out, where: 'keychain' };
  }
  const k = (await readFileKeys())[id];
  return k ? { key: k, where: 'file' } : null;
}

export async function setKey(id: string, key: string): Promise<KeyWhere> {
  if (process.platform === 'darwin') {
    const r = await run('security', ['add-generic-password', '-U', '-s', SERVICE, '-a', id, '-l', `Antevo CLI: ${id}`, '-w', key]);
    if (r.ok) return 'keychain';
  } else if (process.platform === 'linux') {
    const r = await run('secret-tool', ['store', '--label', `Antevo CLI: ${id}`, 'service', SERVICE, 'provider', id], key);
    if (r.ok) return 'keychain';
  }
  const keys = await readFileKeys();
  keys[id] = key;
  await writeFileKeys(keys);
  return 'file';
}

export async function removeKey(id: string): Promise<void> {
  if (process.platform === 'darwin') {
    await run('security', ['delete-generic-password', '-s', SERVICE, '-a', id]);
  } else if (process.platform === 'linux') {
    await run('secret-tool', ['clear', 'service', SERVICE, 'provider', id]);
  }
  const keys = await readFileKeys();
  if (id in keys) { delete keys[id]; await writeFileKeys(keys); }
}

/** Replace the key wherever it appears in a message (an error that echoes the URL). */
export function redact(text: string, key?: string): string {
  return key ? text.split(key).join('••••') : text;
}
