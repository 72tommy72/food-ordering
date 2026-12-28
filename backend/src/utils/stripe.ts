import Stripe from "stripe";
import { env } from "../config/env";

/**
 * Single Stripe client for the whole process. It reads the validated config, so
 * it can no longer be constructed with an undefined key (the module used to be
 * evaluated before dotenv had run - BUG-14).
 */
export const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
    apiVersion: "2025-05-28.basil",
    // Bounded, so a slow Stripe cannot outlive a checkout's basket lock (90 s).
    timeout: 20_000,
    maxNetworkRetries: 1,
});

export default stripe;
