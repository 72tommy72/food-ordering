import { Request, Response } from "express";
import * as searchService from "./search.service";
import { catchError } from "../../utils/catchError";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { SearchPageQuery, SearchProductsQuery, SearchQuery, SearchRestaurantsQuery } from "./search.types";

export const searchAll = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await searchService.searchPage(validatedInput<SearchPageQuery>(req)));
});

export const searchRestaurants = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await searchService.searchRestaurants(validatedInput<SearchRestaurantsQuery>(req)));
});

export const searchProducts = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await searchService.searchProducts(validatedInput<SearchProductsQuery>(req)));
});

export const suggest = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await searchService.suggest(validatedInput<SearchQuery>(req).q));
});
