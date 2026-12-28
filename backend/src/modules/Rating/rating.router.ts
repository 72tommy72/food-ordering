import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { list, submit } from "./rating.controller";
import { orderIdSchema, rateOrderSchema } from "./rating.validation";

const router = Router();
const parties = [isAuthentcated, isAuthorized("customer", "vendor", "driver", "admin")];

/** @route GET /rating/orders/:id  @desc The ratings of one order: your own, and the others' once you have written yours  @access Any side of the order */
router.get("/orders/:id", ...parties, isValid(orderIdSchema), list);

/** @route POST /rating/orders/:id  { restaurant?, driver?, customer?, comment? }  @desc Rate the other sides, once each  @access Any side of the order */
router.post("/orders/:id", ...parties, isValid(rateOrderSchema), submit);

export default router;
