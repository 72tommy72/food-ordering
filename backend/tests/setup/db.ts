import mongoose from "mongoose";

/**
 * Connects each integration test file to the database started by
 * tests/setup/global-setup.ts, and wipes documents between tests.
 */
beforeAll(async () => {
    const uri = process.env.TEST_DB_URI;
    if (!uri) throw new Error("TEST_DB_URI is not set - global setup did not run");

    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000 });

    // Make sure unique indexes exist before any test relies on them.
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
});

afterEach(async () => {
    // Documents only: indexes are kept, several tests depend on them.
    const collections = Object.values(mongoose.connection.collections);
    await Promise.all(collections.map((c) => c.deleteMany({})));
});

afterAll(async () => {
    await mongoose.connection.close();
});
