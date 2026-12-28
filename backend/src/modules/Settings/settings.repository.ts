import { PlatformSettings } from "./settings.model";
import { SettingsRecord, UpdateSettingsInput } from "./settings.types";

const asRecord = (doc: unknown): SettingsRecord => doc as SettingsRecord;

/** Defaults written the first time the settings are read on a fresh database. */
const DEFAULTS = { key: "platform", currency: "EGP", isAcceptingOrders: true, timezone: "Africa/Cairo", commissionRate: 0.15 } as const;

export const settingsRepository = {
    /**
     * The one settings document, created with defaults on first read. An upsert
     * with `$setOnInsert`, so two first reads cannot create two documents (the
     * unique index on `key` refuses the second insert).
     */
    async get(): Promise<SettingsRecord> {
        const doc = await PlatformSettings.findOneAndUpdate(
            { key: "platform" },
            { $setOnInsert: DEFAULTS },
            { new: true, upsert: true }
        ).lean();
        return asRecord(doc);
    },

    async update(attributes: UpdateSettingsInput): Promise<SettingsRecord> {
        await this.get();
        const doc = await PlatformSettings.findOneAndUpdate(
            { key: "platform" },
            { $set: attributes },
            { new: true, runValidators: true }
        ).lean();
        return asRecord(doc);
    },
};
