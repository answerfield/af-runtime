// A real IQB Testcenter with the items in aufgaben/ (npm run testcenter, test:testcenter, testcenter:down).
//   up    fresh start: workspace to .data/ws_1 (its coding file to .coding/, outside the Testcenter), initialize the
//         backend, start everything; prints the address
//   test  up, then the end-to-end test (testcenter.intern.test.ts, internal: it uses the CLI from af-cli), then down (with --keep: stays running)
//   down  stop and remove containers and data
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWorkspace } from './workspace.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const port = process.env.AF_TESTCENTER_PORT ?? '8180';
const [command = 'up', ...flags] = process.argv.slice(2);

function run(cmd, args, { quiet = false } = {}) {
    const r = spawnSync(cmd, args, { cwd: here, stdio: quiet ? 'ignore' : 'inherit', env: { ...process.env, AF_TESTCENTER_PORT: port } });
    if (r.status !== 0 && !quiet) throw new Error(`${cmd} ${args.join(' ')} ist fehlgeschlagen (${r.status}).`);
    return r.status;
}
const compose = (...args) => run('docker', ['compose', ...args]);

function down() {
    run('docker', ['compose', 'down', '--volumes', '--remove-orphans'], { quiet: true });
    rmSync(join(here, '.data'), { recursive: true, force: true });
    rmSync(join(here, '.coding'), { recursive: true, force: true });
}

async function up() {
    down();
    await writeWorkspace(join(here, 'aufgaben'), 'heft.af', join(here, '.data/ws_1'), { sorted: true, coding: join(here, '.coding/heft.coding.json') });
    compose('up', '--detach', '--wait', '--quiet-pull', 'db', 'cache-server');
    compose('run', '--rm', '--quiet-pull', '--entrypoint', '/initialize_only.sh', 'backend');
    compose('up', '--detach', '--wait', '--quiet-pull');
    console.log(`\nTestcenter: http://localhost:${port}  (Logins af-demo, af-test, af-review; Passwort wie der Name; Admin super / user123)`);
}

try {
    if (command === 'down') down();
    else if (command === 'up') await up();
    else if (command === 'test') {
        await up();
        try {
            run('npx', ['vitest', 'run', '--root', here, '--config', join(here, 'vitest.config.ts')]);
        } finally {
            if (!flags.includes('--keep')) down();
        }
    } else throw new Error(`Unbekannter Befehl ${command} (up, test, down).`);
} catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
}
