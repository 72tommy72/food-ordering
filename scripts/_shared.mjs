// Shared helpers for setup / dev / reset. No dependencies: plain Node.
import { spawnSync } from 'node:child_process';
import { existsSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const backend = join(root, 'backend');
export const frontend = join(root, 'frontend');

export const PORTS = { web: 5201, api: 3101, db: 27018 };
export const DEMO = { email: 'customer@demo.test', password: 'Demo1234' };

export const log = (text) => console.log(`\n> ${text}`);
export const die = (text) => { console.error(`\n! ${text}`); process.exit(1); };

/** Runs a command in a directory, inheriting stdio. Throws on failure. */
export function run(command, args, cwd, extraEnv = {}) {
    const result = spawnSync(command, args, {
        cwd,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: { ...process.env, ...extraEnv },
    });
    if (result.status !== 0) die(`${command} ${args.join(' ')} failed in ${cwd}`);
}

/** Installs a package folder, preferring the lockfile when there is one. */
export function install(folder) {
    const hasLock = existsSync(join(folder, 'package-lock.json'));
    log(`Installing ${folder === backend ? 'backend' : 'frontend'} (${hasLock ? 'npm ci' : 'npm install'})`);
    run('npm', hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'], folder);
}

/** Copies .env.example to .env once; never overwrites an existing .env. */
export function ensureEnv(folder) {
    const example = join(folder, '.env.example');
    const target = join(folder, '.env');
    if (existsSync(target)) {
        log(`Keeping existing ${folder === backend ? 'backend' : 'frontend'}/.env`);
        return;
    }
    if (!existsSync(example)) die(`Missing ${example}`);
    copyFileSync(example, target);
    log(`Created ${folder === backend ? 'backend' : 'frontend'}/.env from .env.example`);
}

export function hasDocker() {
    const result = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' });
    return result.status === 0;
}

/** Starts the local database container and waits for its healthcheck. */
export function startDatabase() {
    if (!hasDocker()) {
        log('Docker not found: skipping the database container, using DATABASE_URL from backend/.env');
        return false;
    }
    log(`Starting database (docker compose up -d --wait db), port ${PORTS.db}`);
    run('docker', ['compose', 'up', '-d', '--wait', 'db'], root);
    return true;
}
