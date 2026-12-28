/**
 * Pagination primitives shared by any list endpoint.
 *
 * Deliberately tiny: a params shape, a meta shape, and the arithmetic that turns
 * one into the other. Nothing here knows about Mongoose, Express or Product -
 * the repository decides how to apply `skip`/`limit`, the controller decides how
 * to serialise `PaginationMeta`.
 */

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export interface PaginationParams {
    page: number;
    limit: number;
}

export interface PaginationMeta {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
}

export const skipFor = ({ page, limit }: PaginationParams): number => (page - 1) * limit;

export const buildPaginationMeta = (params: PaginationParams, total: number): PaginationMeta => {
    const { page, limit } = params;
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    return {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1 && total > 0,
    };
};

/** A page of results plus the meta describing where it sits. */
export interface Page<T> {
    items: T[];
    meta: PaginationMeta;
}
