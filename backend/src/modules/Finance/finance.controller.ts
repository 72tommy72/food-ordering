import { Request, Response } from "express";
import * as financeService from "./finance.service";
import { BalancesQuery, DateRange, MovementInput, MovementKind, StatementQuery } from "./finance.types";
import { LedgerParty } from "./finance.split";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const summary = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await financeService.summary(validatedInput<DateRange>(req)));
});

export const reconcile = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await financeService.reconcile(actor(req)));
});

export const restaurantBalances = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await financeService.restaurantBalances(actor(req), validatedInput<BalancesQuery>(req)));
});

export const restaurantStatement = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<StatementQuery & { id: string }>(req);
    sendSuccess(res, 200, await financeService.restaurantStatement(actor(req), input.id, input));
});

export const driverBalances = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await financeService.driverBalances(validatedInput<BalancesQuery>(req)));
});

export const myDriverStatement = catchError(async (req: Request, res: Response) => {
    const me = actor(req);
    sendSuccess(res, 200, await financeService.driverStatement(me, me.id, validatedInput<StatementQuery>(req)));
});

export const driverStatement = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<StatementQuery & { id: string }>(req);
    sendSuccess(res, 200, await financeService.driverStatement(actor(req), input.id, input));
});

const movement = (party: LedgerParty, kind: MovementKind) =>
    catchError(async (req: Request, res: Response) => {
        const input = validatedInput<MovementInput & { id: string }>(req);
        sendSuccess(res, 201, await financeService.recordMovement(actor(req), party, input.id, kind, input));
    });

export const restaurantPayout = movement("restaurant", "payout");
export const restaurantCollection = movement("restaurant", "collection");
export const driverPayout = movement("driver", "payout");
export const driverCollection = movement("driver", "collection");
