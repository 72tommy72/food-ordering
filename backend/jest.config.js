/** @type {import('jest').Config} */
const common = {
    preset: "ts-jest",
    testEnvironment: "node",
    rootDir: ".",
    transform: {
        "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.test.json" }],
    },
    // Loaded before any test module, so config/env.ts sees a valid environment
    // the moment it is first imported.
    setupFiles: ["<rootDir>/tests/setup/env.ts"],
    clearMocks: true,
};

module.exports = {
    projects: [
        {
            ...common,
            displayName: "unit",
            testMatch: ["<rootDir>/tests/unit/**/*.test.ts"],
            setupFilesAfterEnv: ["<rootDir>/tests/setup/timeout.ts"],
        },
        {
            ...common,
            displayName: "integration",
            testMatch: ["<rootDir>/tests/integration/**/*.test.ts"],
            setupFilesAfterEnv: ["<rootDir>/tests/setup/timeout.ts", "<rootDir>/tests/setup/db.ts"],
            globalSetup: "<rootDir>/tests/setup/global-setup.ts",
            globalTeardown: "<rootDir>/tests/setup/global-teardown.ts",
        },
    ],
};
