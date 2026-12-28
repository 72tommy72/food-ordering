// npm run dev: start the API and the web app together, one command, one Ctrl+C.
import { spawn } from 'node:child_process';
import { backend, frontend, startDatabase, log, PORTS } from './_shared.mjs';

startDatabase();

const children = [];
function start(name, cwd, args) {
    const child = spawn('npm', args, { cwd, shell: process.platform === 'win32', env: process.env });
    const prefix = name.padEnd(7);
    const pipe = (stream, out) => stream.on('data', (chunk) => {
        for (const line of chunk.toString().split(/\r?\n/)) {
            if (line.trim()) out.write(`${prefix} ${line}\n`);
        }
    });
    pipe(child.stdout, process.stdout);
    pipe(child.stderr, process.stderr);
    child.on('exit', (code) => { if (code !== 0) console.error(`${prefix} exited with ${code}`); });
    children.push(child);
    return child;
}

function stop() {
    for (const child of children) child.kill();
    process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

log(`API on http://localhost:${PORTS.api}, web on http://localhost:${PORTS.web}`);
start('api', backend, ['run', 'dev']);
start('web', frontend, ['run', 'dev']);
