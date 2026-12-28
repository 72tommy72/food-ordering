import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { listNotifications, markAllRead, markRead, registerDevice, removeDevice, unreadCount } from "./notification.controller";
import { deviceTokenSchema, listNotificationsSchema, notificationIdSchema, registerDeviceSchema } from "./notification.validation";

const router = Router();
router.use(isAuthentcated);

/** @route GET /notifications  @desc My feed, newest first  @access Any signed-in account */
router.get("/", isValid(listNotificationsSchema), listNotifications);

/** @route GET /notifications/unread-count  @desc The badge  @access Any signed-in account */
router.get("/unread-count", unreadCount);

/** @route POST /notifications/read-all  @access Any signed-in account */
router.post("/read-all", markAllRead);

/** @route PATCH /notifications/:id/read  @access Owner */
router.patch("/:id/read", isValid(notificationIdSchema), markRead);

/** @route POST /notifications/devices  @desc Receive push notifications on this phone or browser  @access Any signed-in account */
router.post("/devices", isValid(registerDeviceSchema), registerDevice);

/**
 * @route DELETE /notifications/devices  body { token }  @desc Stop pushes to this device (call before signing out)  @access Owner
 * The token travels in the body, not the path, so it never lands in access logs.
 */
router.delete("/devices", isValid(deviceTokenSchema), removeDevice);

export default router;
