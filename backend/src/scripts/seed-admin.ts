/**
 * Creates (or promotes) the platform's first administrator.
 *
 *   ADMIN_EMAIL=ops@example.com ADMIN_PASSWORD='Str0ngPassw0rd' npm run seed:admin
 *
 * No HTTP route can create an administrator - `GRANTABLE_ROLES` excludes it on
 * purpose - so this script is the only door, and it is opened by whoever holds
 * the server's environment. It is idempotent: an existing account with that
 * email is confirmed and made admin; its password is only replaced when
 * ADMIN_RESET_PASSWORD=true.
 *
 * The password must satisfy the same policy as registration. Nothing secret is
 * printed.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { env } from "../config/env";
import { User } from "../modules/Auth/auth.model";

const POLICY = [/[a-z]/, /[A-Z]/, /[0-9]/];

async function main(): Promise<void> {
    const email = String(process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
    const password = String(process.env.ADMIN_PASSWORD ?? "");
    const userName = String(process.env.ADMIN_USERNAME ?? "admin").trim();
    const resetPassword = process.env.ADMIN_RESET_PASSWORD === "true";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("ADMIN_EMAIL must be a valid email address");
    if (!/^[a-zA-Z0-9]{3,20}$/.test(userName)) throw new Error("ADMIN_USERNAME must be 3-20 letters or digits");
    if (password.length < 8 || password.length > 64 || !POLICY.every((rule) => rule.test(password))) {
        throw new Error("ADMIN_PASSWORD must be 8-64 characters with a lower case letter, an upper case letter and a digit");
    }

    await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
    try {
        const existing = await User.findOne({ email });
        if (!existing) {
            await User.create({
                userName,
                email,
                password: await bcrypt.hash(password, env.SALT_ROUNDS),
                role: "admin",
                isConfirmed: true,
            });
            console.log(`Created administrator ${email}`);
            return;
        }

        const set: Record<string, unknown> = { role: "admin", isConfirmed: true };
        if (resetPassword) set.password = await bcrypt.hash(password, env.SALT_ROUNDS);
        await User.updateOne({ _id: existing._id }, { $set: set, $unset: { activationCode: 1 } });
        console.log(`Promoted existing account ${email} to administrator${resetPassword ? " (password replaced)" : ""}`);
    } finally {
        await mongoose.disconnect();
    }
}

main().catch((error: Error) => {
    console.error(`seed:admin failed: ${error.message}`);
    process.exit(1);
});
