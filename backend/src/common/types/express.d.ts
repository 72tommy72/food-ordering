import type { IUser } from "../../modules/Auth/auth.model";

declare global {
    namespace Express {
        interface Request {
            /** Set by the authentication middleware. Present on every protected route. */
            user?: IUser;
            /** Raw JWT the request authenticated with - needed by logout. */
            authToken?: string;
            /**
             * Body + params + query after Joi validation: coerced and with unknown
             * keys stripped. Set by `isValid`; read through `validatedInput<T>()`.
             */
            validated?: Record<string, unknown>;
        }
    }
}

export {};
