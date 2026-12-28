/**
 * Runs before any module is imported, so src/config/env.ts validates against a
 * complete, obviously-fake environment. No real credential is ever needed - or
 * accepted - by the test suite.
 */
process.env.NODE_ENV = "test";
process.env.PORT = "3000";
process.env.MONGO_URI = process.env.MONGO_TEST_URI ?? "mongodb://127.0.0.1:27017/food-ordering-test";
process.env.JWT_SECRET = "test-only-secret-value-that-is-long-enough-32";
process.env.JWT_EXPIRES_IN = "1d";
process.env.BEARER_TOKEN = "Bearer ";
process.env.SALT_ROUNDS = "4"; // keep bcrypt cheap in tests
process.env.APP_URL = "http://localhost:3000";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.ALLOWED_ORIGINS = "";
process.env.EMAIL = "tests@example.com";
process.env.PASS = "test-password";
process.env.CLOUD_NAME = "test-cloud";
process.env.API_KEY = "test-key";
process.env.API_SECRET = "test-secret";
process.env.FOLDER_CLOUD_NAME = "test-folder";
process.env.STRIPE_SECRET_KEY = "sk_test_00000000000000000000000000";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_testsecret";
process.env.SMS_PROVIDER = "log";
process.env.GOOGLE_CLIENT_IDS = "test-google-web,test-google-android";
process.env.APPLE_CLIENT_IDS = "com.example.food";

export {};
