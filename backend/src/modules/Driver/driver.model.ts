import { Document, Model, Schema, Types, model } from "mongoose";

export const VEHICLES = ["bicycle", "motorcycle", "car", "on_foot"] as const;
export type Vehicle = (typeof VEHICLES)[number];

/**
 * A driver's working state - one per driver account, keyed by the USER id.
 *
 * Two switches, owned by two different people, and both must be on for the
 * driver to be handed an order:
 *
 *  - `isActive` is the administrator's: a deactivated driver is off the rota
 *    whatever they do;
 *  - `onShift` is the driver's own: going off shift is how a driver says "not
 *    now" without asking anybody.
 *
 * The profile is created the first time the driver opens their app (or an
 * administrator acts on them), never for an account without the driver role.
 */
/** Where a driver's phone last said they were. Kept only while they are on shift. */
export interface DriverLocation {
    lat: number;
    lng: number;
    /** Degrees clockwise from north. */
    heading?: number;
    /** Metres per second. */
    speed?: number;
    /** Metres. */
    accuracy?: number;
    at: Date;
}

export interface IDriverProfile extends Document {
    userId: Types.ObjectId;
    isActive: boolean;
    onShift: boolean;
    vehicle?: Vehicle;
    shiftChangedAt?: Date;
    location?: DriverLocation;
    /** Folded from customers' ratings of the deliveries this driver carried. */
    ratingAverage?: number;
    ratingCount?: number;
    ratingStars?: number[];
    createdAt: Date;
    updatedAt: Date;
}

const driverProfileSchema = new Schema<IDriverProfile>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
        isActive: { type: Boolean, default: true },
        onShift: { type: Boolean, default: false },
        vehicle: { type: String, enum: VEHICLES },
        shiftChangedAt: { type: Date },
        ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
        ratingCount: { type: Number, min: 0, default: 0 },
        ratingStars: { type: [Number], default: undefined },
        location: {
            type: new Schema<DriverLocation>(
                {
                    lat: { type: Number, required: true, min: -90, max: 90 },
                    lng: { type: Number, required: true, min: -180, max: 180 },
                    heading: { type: Number, min: 0, max: 360 },
                    speed: { type: Number, min: 0 },
                    accuracy: { type: Number, min: 0 },
                    at: { type: Date, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
    },
    { timestamps: true }
);

// The rota's two filters, together.
driverProfileSchema.index({ isActive: 1, onShift: 1 });

export const DriverProfile: Model<IDriverProfile> = model<IDriverProfile>("DriverProfile", driverProfileSchema);
