import { Router, Request, Response } from "express";
import Joi from "joi";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid, validatedInput } from "../../middlewares/validation.middleware";
import { catchError } from "../../utils/catchError";
import { sendSuccess } from "../../common/http/api-response";
import { recordAudit } from "../Audit/audit.service";
import { actorOf } from "../../common/types/actor";
import { listJobs, runJobNow } from "./jobs.runner";
import { JOBS } from "./jobs";

const router = Router();
const admin = [isAuthentcated, isAuthorized("admin")];
const nameSchema = Joi.object({ name: Joi.string().valid(...JOBS.map((j) => j.name)).required() });

/** @route GET /jobs  @desc Every background job and how it last ran  @access Admin */
router.get(
    "/",
    ...admin,
    catchError(async (_req: Request, res: Response) => sendSuccess(res, 200, await listJobs()))
);

/** @route POST /jobs/:name/run  @desc Run a job now  @access Admin */
router.post(
    "/:name/run",
    ...admin,
    isValid(nameSchema),
    catchError(async (req: Request, res: Response) => {
        const { name } = validatedInput<{ name: string }>(req);
        const result = await runJobNow(name);
        await recordAudit(actorOf(req.user!), "job.run", "job", name);
        sendSuccess(res, 200, { message: "Job ran", ...result });
    })
);

export default router;
