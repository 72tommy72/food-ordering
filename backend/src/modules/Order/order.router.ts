import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import {
    acceptDelivery,
    assignDriver,
    assignDrivers,
    removeDriver,
    setDriversRequired,
    cancelMyOrder,
    changeDriverStatus,
    changeManagedStatus,
    checkout,
    declineDelivery,
    editMyOrder,
    dispatchManaged,
    getDriverOrder,
    getManagedOrder,
    getMyOrder,
    listDriverOrders,
    listManagedOrders,
    listMyOrders,
    rateOrder,
    refundPartOfOrder,
    reorder,
    retryRefund,
    tipAfterDelivery,
    trackManagedOrder,
    trackMyOrder,
    unassignDriver,
} from "./order.controller";
import {
    assignDriverSchema,
    assignDriversSchema,
    driversRequiredSchema,
    removeDriverSchema,
    cancelOrderSchema,
    changeStatusSchema,
    checkoutSchema,
    declineSchema,
    editOrderSchema,
    driverStatusSchema,
    managedOrdersSchema,
    myOrdersSchema,
    orderIdSchema,
    partialRefundSchema,
    rateOrderSchema,
    reorderSchema,
    tipSchema,
} from "./order.validation";

const router = Router();
const customer = [isAuthentcated, isAuthorized("customer")];
const operators = [isAuthentcated, isAuthorized("admin", "vendor")];
const adminOnly = [isAuthentcated, isAuthorized("admin")];
const driver = [isAuthentcated, isAuthorized("driver")];

/*
 * POST /order/webhook is mounted in app.ts, ahead of the global rate limiter
 * and with its raw-body parser.
 */

/* ------------------------------------------------ operators (static paths first) */

/** @route GET /order/manage  @access Admin (all), Vendor (own branches) */
router.get("/manage", ...operators, isValid(managedOrdersSchema), listManagedOrders);
/** @route GET /order/manage/:id  @access Admin, owning Vendor */
router.get("/manage/:id", ...operators, isValid(orderIdSchema), getManagedOrder);

/** @route GET /order/manage/:id/tracking  @desc The map: branch, address, driver and position  @access Admin, Vendor (own) */
router.get("/manage/:id/tracking", ...operators, isValid(orderIdSchema), trackManagedOrder);
/** @route PATCH /order/manage/:id/status  @access Admin, owning Vendor */
router.patch("/manage/:id/status", ...operators, isValid(changeStatusSchema), changeManagedStatus);
/** @route PUT /order/manage/:id/driver  @desc Offer the delivery to one driver  @access Admin, owning Vendor */
router.put("/manage/:id/driver", ...operators, isValid(assignDriverSchema), assignDriver);
/** @route PUT /order/manage/:id/drivers  { driverIds, required }  @desc Offer it to several at once, and set how many it needs  @access Admin, owning Vendor */
router.put("/manage/:id/drivers", ...operators, isValid(assignDriversSchema), assignDrivers);
/** @route PATCH /order/manage/:id/drivers/required  { required }  @access Admin, owning Vendor */
router.patch("/manage/:id/drivers/required", ...operators, isValid(driversRequiredSchema), setDriversRequired);
/** @route DELETE /order/manage/:id/drivers/:driverId  @desc Take one driver off, leaving the rest  @access Admin, owning Vendor */
router.delete("/manage/:id/drivers/:driverId", ...operators, isValid(removeDriverSchema), removeDriver);
/** @route DELETE /order/manage/:id/driver  @access Admin, owning Vendor */
router.delete("/manage/:id/driver", ...operators, isValid(orderIdSchema), unassignDriver);

/** @route POST /order/manage/:id/dispatch  @desc Find the nearest free driver now  @access Admin, Vendor (own) */
router.post("/manage/:id/dispatch", ...operators, isValid(orderIdSchema), dispatchManaged);
/** @route POST /order/manage/:id/refund  @desc Retry a failed refund  @access Admin */
router.post("/manage/:id/refund", ...adminOnly, isValid(orderIdSchema), retryRefund);
/** @route POST /order/manage/:id/refunds  { amount, reason, chargeTo }  @desc Give part of a card payment back  @access Admin */
router.post("/manage/:id/refunds", ...adminOnly, isValid(partialRefundSchema), refundPartOfOrder);

/* ------------------------------------------------------------------ driver */

/** @route GET /order/driver?scope=active|past  @access Driver */
router.get("/driver", ...driver, isValid(myOrdersSchema), listDriverOrders);
/** @route GET /order/driver/:id  @access Driver (assigned) */
router.get("/driver/:id", ...driver, isValid(orderIdSchema), getDriverOrder);
/** @route PATCH /order/driver/:id/status  @desc Picked up / delivered  @access Driver (assigned) */
router.patch("/driver/:id/status", ...driver, isValid(driverStatusSchema), changeDriverStatus);

/** @route POST /order/driver/:id/accept  @desc Take the place you were offered  @access Driver (offered) */
router.post("/driver/:id/accept", ...driver, isValid(orderIdSchema), acceptDelivery);

/** @route POST /order/driver/:id/decline  @desc Turn down a delivery not yet picked up  @access Driver (assigned) */
router.post("/driver/:id/decline", ...driver, isValid(declineSchema), declineDelivery);

/* ---------------------------------------------------------------- customer */

/** @route POST /order/checkout  @desc Place the basket as an order (cash) or start card payment  @access Customer */
router.post("/checkout", ...customer, isValid(checkoutSchema), checkout);
/** @route GET /order?scope=active|past  @access Customer */
router.get("/", ...customer, isValid(myOrdersSchema), listMyOrders);
/** @route GET /order/:id  @access Customer (own) */
router.get("/:id", ...customer, isValid(orderIdSchema), getMyOrder);
/** @route PATCH /order/:id  @desc Change a pending order: lines, notes, phone, address  @access Customer (own, before the restaurant accepts) */
router.patch("/:id", ...customer, isValid(editOrderSchema), editMyOrder);

/** @route POST /order/:id/rating  @desc Rate the restaurant and the driver, once, after delivery  @access Customer (own) */
router.post("/:id/rating", ...customer, isValid(rateOrderSchema), rateOrder);

/** @route POST /order/:id/tip  { amount, paymentMethod: wallet|card }  @desc Tip after delivery, once  @access Customer (own) */
router.post("/:id/tip", ...customer, isValid(tipSchema), tipAfterDelivery);

/** @route POST /order/:id/reorder  @desc Put a past order back in the basket, as it can be ordered now  @access Customer (own) */
router.post("/:id/reorder", ...customer, isValid(reorderSchema), reorder);

/** @route GET /order/:id/tracking  @desc The map; the driver's position once on the way  @access Customer (own) */
router.get("/:id/tracking", ...customer, isValid(orderIdSchema), trackMyOrder);
/** @route POST /order/:id/cancel  @access Customer (own, before the restaurant accepts) */
router.post("/:id/cancel", ...customer, isValid(cancelOrderSchema), cancelMyOrder);

export default router;
