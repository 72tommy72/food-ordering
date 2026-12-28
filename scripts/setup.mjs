// npm run setup: install both sides, create the .env files, start the database,
// build the API and load the demo data. Safe to run again.
import { backend, frontend, install, ensureEnv, startDatabase, log, run } from './_shared.mjs';

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
    console.error(`\n! Node 22 or newer is required, this is ${process.versions.node}`);
    process.exit(1);
}

install(backend);
install(frontend);
ensureEnv(backend);
ensureEnv(frontend);
startDatabase();

log('Building the API (the seed script runs against dist)');
run('npm', ['run', 'build'], backend);

log('Loading the demo data');
run('node', ['scripts/seed-demo.js'], backend, { NODE_ENV: 'development' });

log('Ready');
console.log(`
  API      http://localhost:3101
  Web      http://localhost:5201
  Database mongodb://localhost:27018/food-ordering

  Demo accounts, password Demo1234:
    admin@demo.test     vendor@demo.test
    driver@demo.test    customer@demo.test

  Next: npm run dev
`);
