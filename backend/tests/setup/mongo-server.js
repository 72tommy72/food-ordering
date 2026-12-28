/**
 * Standalone launcher for the test database server.
 *
 * It runs in its own Node process on purpose: the fallback server is an ESM-only
 * package, and Jest's CommonJS sandbox cannot load ESM without
 * --experimental-vm-modules. Plain Node can, so the server lives out here and the
 * test process simply connects to it over TCP - exactly as it would to any real
 * MongoDB.
 *
 * Prints `READY <uri>` on stdout once it is accepting connections.
 */
const PORT = Number(process.argv[2] || 27117);

(async () => {
    const { SmartdbServer } = require("@push.rocks/smartdb");
    const server = new SmartdbServer({ host: "127.0.0.1", port: PORT });
    await server.start();
    const uri = await server.getConnectionUri();

    process.stdout.write(`READY ${uri}/food-ordering-test\n`);

    const stop = async () => {
        try {
            await server.stop();
        } finally {
            process.exit(0);
        }
    };
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
    process.on("message", (m) => {
        if (m === "shutdown") void stop();
    });
})().catch((err) => {
    process.stderr.write(`FAILED ${err.message}\n`);
    process.exit(1);
});
