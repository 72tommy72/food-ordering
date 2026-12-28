import { Request, Response } from "express";
import * as orderService from "./order.service";
import { tipAfterDelivery as tipAfterDeliveryService } from "./order.tips";
import { editOrder, EditOrderInput } from "./order.edit";
import { checkout as runCheckout } from "./order.checkout";
import { handleStripeWebhook } from "./order.settlement";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { CheckoutInput, ListManagedOrdersQuery, ListMyOrdersQuery, OrderStatus } from "./order.types";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

/* ------------------------------------------------------------- customer */

export const checkout = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CheckoutInput>(req);
    const header = req.get("Idempotency-Key")?.trim();
    const { status, body } = await runCheckout(actor(req).id, { ...input, ...(header && !input.idempotencyKey ? { idempotencyKey: header } : {}) });
    sendSuccess(res, status, body);
});

export const listMyOrders = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.listMyOrders(actor(req).id, validatedInput<ListMyOrdersQuery>(req)));
});

export const getMyOrder = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.getMyOrder(actor(req).id, validatedInput<{ id: string }>(req).id));
});

export const dispatchManaged = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.dispatchManaged(actor(req), validatedInput<{ id: string }>(req).id));
});

export const acceptDelivery = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.acceptDelivery(actor(req), validatedInput<{ id: string }>(req).id));
});

export const declineDelivery = catchError(async (req: Request, res: Response) => {
    const { id, reason } = validatedInput<{ id: string; reason?: string }>(req);
    sendSuccess(res, 200, await orderService.declineDelivery(actor(req), id, reason));
});

export const rateOrder = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string; restaurant: number; driver?: number; comment?: string }>(req);
    sendSuccess(res, 200, await orderService.rateOrder(actor(req).id, id, input));
});

export const reorder = catchError(async (req: Request, res: Response) => {
    const { id, replaceCart } = validatedInput<{ id: string; replaceCart: boolean }>(req);
    sendSuccess(res, 200, await orderService.reorder(actor(req).id, id, replaceCart));
});

export const trackMyOrder = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.trackMyOrder(actor(req).id, validatedInput<{ id: string }>(req).id));
});

export const trackManagedOrder = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.trackManagedOrder(actor(req), validatedInput<{ id: string }>(req).id));
});

export const cancelMyOrder = catchError(async (req: Request, res: Response) => {
    const { id, reason } = validatedInput<{ id: string; reason?: string }>(req);
    sendSuccess(res, 200, await orderService.cancelMyOrder(actor(req), id, reason));
});

/* ------------------------------------------------------------ operators */

export const listManagedOrders = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.listManagedOrders(actor(req), validatedInput<ListManagedOrdersQuery>(req)));
});

export const getManagedOrder = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.getManagedOrder(actor(req), validatedInput<{ id: string }>(req).id));
});

export const changeManagedStatus = catchError(async (req: Request, res: Response) => {
    const { id, status, reason } = validatedInput<{ id: string; status: OrderStatus; reason?: string }>(req);
    sendSuccess(res, 200, await orderService.changeManagedStatus(actor(req), id, status, reason));
});

export const assignDriver = catchError(async (req: Request, res: Response) => {
    const { id, driverId } = validatedInput<{ id: string; driverId: string }>(req);
    sendSuccess(res, 200, await orderService.assignDriver(actor(req), id, driverId));
});

/** One or more drivers, offered the delivery at once, and how many it needs. */
export const assignDrivers = catchError(async (req: Request, res: Response) => {
    const { id, driverIds, required } = validatedInput<{ id: string; driverIds: string[]; required?: number }>(req);
    sendSuccess(res, 200, await orderService.assignDrivers(actor(req), id, driverIds, required));
});

export const setDriversRequired = catchError(async (req: Request, res: Response) => {
    const { id, required } = validatedInput<{ id: string; required: number }>(req);
    sendSuccess(res, 200, await orderService.setDriversRequired(actor(req), id, required));
});

export const removeDriver = catchError(async (req: Request, res: Response) => {
    const { id, driverId } = validatedInput<{ id: string; driverId: string }>(req);
    sendSuccess(res, 200, await orderService.removeDriver(actor(req), id, driverId));
});

export const unassignDriver = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.unassignDriver(actor(req), validatedInput<{ id: string }>(req).id));
});

export const editMyOrder = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string } & EditOrderInput>(req);
    sendSuccess(res, 200, await editOrder(actor(req).id, id, input));
});

export const refundPartOfOrder = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string; amount: number; reason: string; chargeTo: "restaurant" | "platform" }>(req);
    sendSuccess(res, 200, await orderService.refundPartOfOrder(actor(req), id, input));
});

export const tipAfterDelivery = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string; amount: number; paymentMethod: "wallet" | "card" }>(req);
    const result = await tipAfterDeliveryService(actor(req).id, id, input);
    sendSuccess(res, result.paymentMethod === "wallet" ? 201 : 200, result);
});

export const retryRefund = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.retryRefund(actor(req), validatedInput<{ id: string }>(req).id));
});

/* --------------------------------------------------------------- driver */

export const listDriverOrders = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.listDriverOrders(actor(req), validatedInput<ListMyOrdersQuery>(req)));
});

export const getDriverOrder = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await orderService.getDriverOrder(actor(req), validatedInput<{ id: string }>(req).id));
});

export const changeDriverStatus = catchError(async (req: Request, res: Response) => {
    const { id, status } = validatedInput<{ id: string; status: OrderStatus }>(req);
    sendSuccess(res, 200, await orderService.changeDriverStatus(actor(req), id, status));
});

/* -------------------------------------------------------------- webhook */

/**
 * Stripe is the caller: no token, authenticated by its signature over the raw
 * body this route is mounted to receive (see app.ts).
 */
export const stripeWebhook = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await handleStripeWebhook(req.body, req.headers["stripe-signature"] as string | undefined));
});
