/**
 * Rewritten against the routes and schemas as they actually are.
 *
 * The previous document could not be followed: it showed the request body as
 * `{ code, discount, expireDate }`, and every one of those last two fields is
 * invented — the schema wants `discountType`, `discountValue` and `expiresAt`.
 * Posting the documented example answers 422 with three "is required" errors.
 * It also put the list under a `data` key with a `message` (the endpoint returns
 * `coupons` and no message), described validation failures as 400 (they are 422),
 * and mentioned none of the usage-limit fields that make coupons safe.
 *
 * Paths and methods were already correct; a test now keeps them that way.
 */
const couponExample = {
    _id: '665f3d4e9a3e4d0012ab78ab',
    code: 'SAVE20',
    discountType: 'percentage',
    discountValue: 20,
    minAmount: 50,
    expiresAt: '2026-12-31T00:00:00.000Z',
    isActive: true,
    maxUses: 100,
    usedCount: 7,
    maxUsesPerUser: 1,
    usage: { '665f1a119a3e4d0012ab3400': 1 },
    restaurantId: null,
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-04T09:12:00.000Z',
};

const couponFields = {
    code: { type: 'string', minLength: 3, maxLength: 32, description: 'Stored and matched uppercase.' },
    discountType: { type: 'string', enum: ['fixed', 'percentage'] },
    discountValue: {
        type: 'number',
        exclusiveMinimum: 0,
        description: 'For a percentage discount this may not exceed 100.',
    },
    minAmount: {
        type: 'number',
        minimum: 0,
        default: 0,
        description:
            'Order subtotal required to use the coupon. Checked when the coupon is attached to ' +
            'a cart AND again against the basket being ordered, so emptying the cart below it ' +
            'after attaching the coupon no longer gets the discount - the order is refused.',
    },
    expiresAt: { type: 'string', format: 'date-time' },
    maxUses: {
        type: 'integer',
        minimum: 1,
        nullable: true,
        default: null,
        description: 'Total redemptions allowed across all users. null = unlimited.',
    },
    maxUsesPerUser: { type: 'integer', minimum: 1, default: 1, description: 'Redemptions allowed per account.' },
    restaurantId: {
        type: 'string',
        nullable: true,
        description:
            "Limit the coupon to one restaurant's orders (COUPON_NOT_APPLICABLE elsewhere). Omit or null for a platform-wide coupon. " +
            'The discount applies to the items, never to the delivery fee.',
    },
};

const adminOnly = {
    401: { description: 'Unauthenticated' },
    403: { description: 'Administrators and vendors only (FORBIDDEN)' },
};

const whoManages =
    '**Access:** admin (every coupon), vendor (a restaurant OWNER: coupons limited to the restaurants they own - the ' +
    'restaurant funds the discount; a restaurant\'s staff manage none). A vendor\'s coupon must name one of their ' +
    'restaurants in `restaurantId` and can never be made platform-wide; another restaurant\'s coupon is 404 for them, ' +
    'and vendors do not see `usage` (who redeemed it).';
const { usage: _usage, ...vendorCouponExample } = couponExample;

export const couponDocs = {
    '/coupon': {
        get: {
            tags: ['Coupon'],
            summary: 'List coupons',
            description:
                'Every coupon (administrators) or the coupons of the restaurants you own (vendors, newest first). ' +
                'Not paginated - this is lookup data. `restaurantId` narrows it to one restaurant.\n\n' + whoManages,
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'restaurantId', in: 'query', required: false, schema: { type: 'string' }, description: 'Only this restaurant\'s coupons' }],
            responses: {
                200: {
                    description: 'All coupons retrieved successfully',
                    content: {
                        'application/json': {
                            example: { success: true, coupons: [couponExample] },
                        },
                    },
                },
                ...adminOnly,
                422: { description: 'Malformed restaurantId' },
            },
        },

        post: {
            tags: ['Coupon'],
            summary: 'Create a coupon',
            description:
                '`usedCount` and `usage` cannot be set here — they are written only by redemption, ' +
                'and any attempt to supply them is stripped. Codes are unique across the platform.\n\n' + whoManages,
            security: [{ bearerAuth: [] }],
            requestBody: {
                required: true,
                content: {
                    'application/json': {
                        schema: {
                            type: 'object',
                            required: ['code', 'discountType', 'discountValue', 'expiresAt'],
                            properties: couponFields,
                        },
                        example: {
                            code: 'SAVE20',
                            discountType: 'percentage',
                            discountValue: 20,
                            minAmount: 50,
                            expiresAt: '2026-12-31T00:00:00.000Z',
                            maxUses: 100,
                            maxUsesPerUser: 1,
                        },
                    },
                },
            },
            responses: {
                201: {
                    description: 'Coupon created successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Coupon created successfully',
                                coupon: couponExample,
                            },
                        },
                    },
                },
                ...adminOnly,
                409: { description: 'A coupon with that code already exists (DUPLICATE_KEY)' },
                422: { description: 'Validation error — including an expiry that is not in the future, or (vendors) a `restaurantId` that is not one of yours' },
            },
        },
    },

    '/coupon/{id}': {
        get: {
            tags: ['Coupon'],
            summary: 'Get one coupon',
            description: whoManages,
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: {
                200: {
                    description: 'Coupon fetched successfully',
                    content: { 'application/json': { examples: { admin: { value: { success: true, coupon: couponExample } }, vendor: { value: { success: true, coupon: vendorCouponExample } } } } },
                },
                ...adminOnly,
                404: { description: 'Coupon not found (COUPON_NOT_FOUND)' },
                422: { description: 'Malformed id' },
            },
        },

        patch: {
            tags: ['Coupon'],
            summary: 'Update a coupon',
            description:
                'Send any subset of the fields; sending none is rejected 422. `isActive` may be set ' +
                'here to retire a coupon, and unlike creation `expiresAt` may be moved into the past ' +
                'to end one. Usage counters remain unwritable.\n\n' + whoManages,
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
                required: true,
                content: {
                    'application/json': {
                        schema: {
                            type: 'object',
                            minProperties: 1,
                            properties: { ...couponFields, isActive: { type: 'boolean' } },
                        },
                        example: { discountValue: 25, isActive: false },
                    },
                },
            },
            responses: {
                200: {
                    description: 'Coupon updated successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Coupon updated successfully',
                                coupon: couponExample,
                            },
                        },
                    },
                },
                ...adminOnly,
                404: { description: 'Coupon not found (COUPON_NOT_FOUND) - or, for a vendor, not one of theirs' },
                409: { description: 'Another coupon already uses that code' },
                422: { description: 'Validation error, nothing to change, or (vendors) `restaurantId` null or not one of yours' },
            },
        },

        delete: {
            tags: ['Coupon'],
            summary: 'Delete a coupon',
            description: whoManages,
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: {
                200: {
                    description: 'Coupon deleted successfully. The deleted coupon is not returned.',
                    content: {
                        'application/json': {
                            example: { success: true, message: 'Coupon deleted successfully' },
                        },
                    },
                },
                ...adminOnly,
                404: { description: 'Coupon not found - or, for a vendor, not one of theirs' },
            },
        },
    },
};
