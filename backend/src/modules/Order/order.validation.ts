import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { FULFILLMENTS, ORDER_STATUSES, PAYMENT_METHODS } from "./order.model";
import { CheckoutInput, ListManagedOrdersQuery, ListMyOrdersQuery, ORDER_SCOPES } from "./order.types";

const objectId = () => Joi.string().custom(isValidIdObject);
const phone = () =>
    Joi.string().trim().max(30).pattern(/^[+\d][\d\s()-]*$/).messages({ "string.pattern.base": "Phone may contain digits, spaces, (), - and a leading +" });
const paging = {
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
};

const inlineAddress = Joi.object({
    label: Joi.string().trim().max(40),
    line1: Joi.string().trim().min(3).max(200).required(),
    building: Joi.string().trim().max(40),
    floor: Joi.string().trim().max(20),
    apartment: Joi.string().trim().max(20),
    area: Joi.string().trim().max(80),
    city: Joi.string().trim().min(2).max(60).required(),
    zoneId: objectId(),
    phone: phone(),
    notes: Joi.string().trim().max(300),
    location: Joi.object({ lat: Joi.number().min(-90).max(90).required(), lng: Joi.number().min(-180).max(180).required() }),
}).or("zoneId", "location");

/**
 * A delivery takes exactly one of a saved address or a typed one; a pickup
 * takes neither, and no tip (there is no driver to give it to).
 */
export const checkoutSchema = Joi.object<CheckoutInput>({
    fulfillment: Joi.string().valid(...FULFILLMENTS).default("delivery"),
    addressId: objectId(),
    address: inlineAddress,
    paymentMethod: Joi.string().valid(...PAYMENT_METHODS).required(),
    phone: phone(),
    notes: Joi.string().trim().max(300).allow(""),
    /** Napkins and cutlery with the order (default yes). */
    cutlery: Joi.boolean(),
    tip: Joi.number().min(0).max(10_000).precision(2),
    scheduledFor: Joi.date().iso(),
    idempotencyKey: Joi.string().trim().min(8).max(100),
    useWallet: Joi.boolean().default(false),
    /** Card orders only: this much in cash at the hand-over, the rest by card. */
    cashAmount: Joi.number().positive().max(1_000_000).precision(2).when("paymentMethod", { is: "card", otherwise: Joi.forbidden() }),
}).custom((value: CheckoutInput, helpers) => {
    const hasAddress = value.addressId !== undefined || value.address !== undefined;
    if (value.fulfillment === "pickup") {
        if (hasAddress) return helpers.message({ custom: "A pickup order takes no address" });
        if (value.tip) return helpers.message({ custom: "A pickup order takes no tip" });
        return value;
    }
    if (value.addressId !== undefined && value.address !== undefined) return helpers.message({ custom: "Send addressId or address, not both" });
    if (!hasAddress) return helpers.message({ custom: "A delivery needs addressId or address" });
    return value;
});

export const orderIdSchema = Joi.object<{ id: string }>({ id: objectId().required() });

export const myOrdersSchema = Joi.object<ListMyOrdersQuery>({ ...paging, scope: Joi.string().valid(...ORDER_SCOPES) });

export const rateOrderSchema = Joi.object({
    id: objectId().required(),
    restaurant: Joi.number().integer().min(1).max(5).required(),
    driver: Joi.number().integer().min(1).max(5),
    comment: Joi.string().trim().max(500).allow(""),
});

export const declineSchema = Joi.object<{ id: string; reason?: string }>({
    id: objectId().required(),
    reason: Joi.string().trim().max(300),
});

export const reorderSchema = Joi.object<{ id: string; replaceCart: boolean }>({
    id: objectId().required(),
    replaceCart: Joi.boolean().default(false),
});

export const cancelOrderSchema = Joi.object<{ id: string; reason?: string }>({
    id: objectId().required(),
    reason: Joi.string().trim().max(300),
});

export const managedOrdersSchema = Joi.object<ListManagedOrdersQuery>({
    ...paging,
    status: Joi.string().valid(...ORDER_STATUSES),
    branchId: objectId(),
    paymentMethod: Joi.string().valid(...PAYMENT_METHODS),
    fulfillment: Joi.string().valid(...FULFILLMENTS),
    scheduled: Joi.boolean(),
    rated: Joi.boolean(),
    from: Joi.date().iso(),
    to: Joi.date().iso().when("from", { is: Joi.exist(), then: Joi.date().min(Joi.ref("from")) }),
    number: Joi.string().trim().hex().min(4).max(24),
    restaurantId: objectId(),
    customerId: objectId(),
    refundStatus: Joi.string().valid("pending", "succeeded", "failed"),
    scheduledFrom: Joi.date().iso(),
    scheduledTo: Joi.date().iso().when("scheduledFrom", { is: Joi.exist(), then: Joi.date().min(Joi.ref("scheduledFrom")) }),
});

export const changeStatusSchema = Joi.object<{ id: string; status: string; reason?: string }>({
    id: objectId().required(),
    status: Joi.string().valid(...ORDER_STATUSES).required(),
    reason: Joi.string().trim().max(300).when("status", { is: "cancelled", then: Joi.required() }),
});

export const driverStatusSchema = Joi.object<{ id: string; status: string }>({
    id: objectId().required(),
    status: Joi.string().valid("out_for_delivery", "delivered").required(),
});

export const assignDriverSchema = Joi.object<{ id: string; driverId: string }>({
    id: objectId().required(),
    driverId: objectId().required(),
});

/** Several drivers at once, and how many the delivery needs (default: unchanged). */
export const assignDriversSchema = Joi.object<{ id: string; driverIds: string[]; required?: number }>({
    id: objectId().required(),
    driverIds: Joi.array().items(objectId().required()).min(1).max(10).unique().required(),
    required: Joi.number().integer().min(1).max(10),
});

export const driversRequiredSchema = Joi.object<{ id: string; required: number }>({
    id: objectId().required(),
    required: Joi.number().integer().min(1).max(10).required(),
});

export const removeDriverSchema = Joi.object<{ id: string; driverId: string }>({
    id: objectId().required(),
    driverId: objectId().required(),
});

export const partialRefundSchema = Joi.object<{ id: string; amount: number; reason: string; chargeTo: "restaurant" | "platform" }>({
    id: objectId().required(),
    amount: Joi.number().positive().max(1_000_000).precision(2).required(),
    reason: Joi.string().trim().min(3).max(300).required(),
    chargeTo: Joi.string().valid("restaurant", "platform").default("platform"),
});

export const tipSchema = Joi.object<{ id: string; amount: number; paymentMethod: "wallet" | "card" }>({
    id: objectId().required(),
    amount: Joi.number().min(1).max(10_000).precision(2).required(),
    paymentMethod: Joi.string().valid("wallet", "card").required(),
});

/** A pending order's change: any of the lines (the whole new list), notes, phone, address; how a card order pays more. */
export const editOrderSchema = Joi.object({
    id: objectId().required(),
    items: Joi.array()
        .items(
            Joi.object({
                productId: objectId().required(),
                quantity: Joi.number().integer().min(1).max(99).required(),
                selections: Joi.array()
                    .items(Joi.object({ groupId: objectId().required(), optionIds: Joi.array().items(objectId()).max(30).default([]) }))
                    .max(10)
                    .default([]),
                note: Joi.string().trim().max(200).allow(""),
            })
        )
        .min(1)
        .max(50),
    notes: Joi.string().trim().max(300).allow(""),
    phone: phone(),
    addressId: objectId(),
    address: inlineAddress,
    payDifferenceWith: Joi.string().valid("wallet", "cash"),
})
    .oxor("addressId", "address")
    .or("items", "notes", "phone", "addressId", "address");
