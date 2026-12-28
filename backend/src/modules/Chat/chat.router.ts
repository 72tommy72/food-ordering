import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { getChat, sendMessage, unreadCount } from "./chat.controller";
import { chatMessageSchema, chatOrderSchema } from "./chat.validation";

const router = Router();
const talkers = [isAuthentcated, isAuthorized("customer", "driver")];

/** @route GET /chat/orders/:orderId  @desc The customer-driver conversation on an order  @access Customer, Driver (assigned), Vendor (the restaurant), Admin */
router.get("/orders/:orderId", isAuthentcated, isAuthorized("customer", "driver", "vendor", "admin"), isValid(chatOrderSchema), getChat);

/** @route GET /chat/orders/:orderId/unread  @access Customer, Driver (assigned) */
router.get("/orders/:orderId/unread", ...talkers, isValid(chatOrderSchema), unreadCount);

/** @route POST /chat/orders/:orderId/messages  { body }  @access Customer, Driver (assigned) */
router.post("/orders/:orderId/messages", ...talkers, isValid(chatMessageSchema), sendMessage);

export default router;
