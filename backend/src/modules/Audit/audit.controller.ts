import { Request, Response } from "express";
import * as auditService from "./audit.service";
import { catchError } from "../../utils/catchError";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { ListAuditQuery } from "./audit.types";

export const getAuditEvents = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await auditService.listAuditEvents(validatedInput<ListAuditQuery>(req)));
});
