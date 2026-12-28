// npm run reset: drop the database and rebuild it from scratch (schema + demo data).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { backend, startDatabase, log, run } from './_shared.mjs';

startDatabase();

const require = createRequire(join(backend, 'package.json'));
const mongoose = require('mongoose');
require('dotenv').config({ path: join(backend, '.env') });

const uri = process.env.MONGO_URI || process.env.DATABASE_URL;
if (!uri) {
    console.error('\n! DATABASE_URL is missing from backend/.env');
    process.exit(1);
}

log('Dropping the database');
await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
await mongoose.connection.dropDatabase();
await mongoose.disconnect();

log('Rebuilding the API');
run('npm', ['run', 'build'], backend);

log('Loading the demo data again');
run('node', ['scripts/seed-demo.js'], backend, { NODE_ENV: 'development' });

log('Database reset. npm run dev when you are ready.');
