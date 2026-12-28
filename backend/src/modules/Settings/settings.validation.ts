import Joi from "joi";
import { SUPPORTED_CURRENCIES } from "./settings.model";
import { ORDER_SMS_EVENTS, UpdateSettingsInput } from "./settings.types";

const money = () => Joi.number().min(0).max(100_000).precision(2);

export const updateSettingsSchema = Joi.object<UpdateSettingsInput>({
    currency: Joi.string().uppercase().valid(...SUPPORTED_CURRENCIES),
    isAcceptingOrders: Joi.boolean(),
    timezone: Joi.string().trim().max(64),
    commissionRate: Joi.number().min(0).max(0.5).precision(4),
    acceptanceTimeoutMinutes: Joi.number().integer().min(0).max(120),
    autoDispatch: Joi.boolean(),
    maxDeliveriesPerDriver: Joi.number().integer().min(1).max(5),
    dispatchRadiusKm: Joi.number().min(1).max(50),
    driverPayPerDelivery: money(),
    driverPayPerKm: money(),
    loyaltyEnabled: Joi.boolean(),
    loyaltyPointsPerUnit: Joi.number().min(0).max(10).precision(4),
    loyaltyPointValue: Joi.number().min(0).max(10).precision(4),
    loyaltyMinRedeem: Joi.number().integer().min(1).max(1_000_000),
    referralEnabled: Joi.boolean(),
    referrerReward: money(),
    refereeReward: money(),
    requireVerifiedPhoneForCash: Joi.boolean(),
    smsOrderEvents: Joi.array().items(Joi.string().valid(...ORDER_SMS_EVENTS)).unique().max(ORDER_SMS_EVENTS.length),
}).min(1);
