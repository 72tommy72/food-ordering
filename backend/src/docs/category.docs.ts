/**
 * Rewritten against the routes as they are actually mounted.
 *
 * The previous document was wrong before this migration as well as after it: it
 * described the path as `/api/categories` (the router is mounted at
 * `/categoryies`), showed the list under a `data` key (it has always been
 * `categoryies`), and typed `image` as a string (it is `{ url, id }`).
 */
const categoryExample = {
    _id: '665f1b2c9a3e4d0012ab34cd',
    name: 'Pizzas',
    nameAr: 'بيتزا',
    image: { url: 'https://res.cloudinary.com/demo/image/upload/v1/pizzas.png', id: 'food-app/categories/images/abc' },
    createdBy: '665f1a119a3e4d0012ab3400',
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
};

export const categoryDocs = {
    '/categoryies': {
        get: {
            tags: ['Category'],
            summary: 'List categories',
            description:
                'Returns the complete category set by default, because the list is lookup data ' +
                'consumed whole (it drives the product category filter). Supply `page` and/or ' +
                '`limit` to page through it instead. `pagination` is always present and describes ' +
                'whatever was returned.',
            security: [],
            parameters: [
                {
                    name: 'page',
                    in: 'query',
                    required: false,
                    schema: { type: 'integer', minimum: 1 },
                    description: 'Omit to receive every category.',
                },
                {
                    name: 'limit',
                    in: 'query',
                    required: false,
                    schema: { type: 'integer', minimum: 1, maximum: 100 },
                    description: 'Omit to receive every category. Capped at 100 when supplied.',
                },
                {
                    name: 'sort',
                    in: 'query',
                    required: false,
                    schema: { type: 'string', enum: ['createdAt', '-createdAt', 'name', '-name'] },
                    description: 'Prefix with "-" for descending. Defaults to createdAt ascending.',
                },
            ],
            responses: {
                200: {
                    description: 'Categories retrieved successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                categoryies: [categoryExample],
                                pagination: {
                                    page: 1,
                                    limit: 1,
                                    total: 1,
                                    totalPages: 1,
                                    hasNextPage: false,
                                    hasPrevPage: false,
                                },
                            },
                        },
                    },
                },
                422: { description: 'Invalid query parameter' },
            },
        },

        post: {
            tags: ['Category'],
            summary: 'Create a category',
            security: [{ bearerAuth: [] }],
            requestBody: {
                required: true,
                content: {
                    'multipart/form-data': {
                        schema: {
                            type: 'object',
                            required: ['name', 'categoryImage'],
                            properties: {
                                name: { type: 'string', minLength: 2, maxLength: 60 },
                                nameAr: { type: 'string', maxLength: 60, description: 'Arabic name; an empty string clears it (update)' },
                                categoryImage: { type: 'string', format: 'binary' },
                            },
                        },
                    },
                },
            },
            responses: {
                201: {
                    description: 'Category created successfully',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Category created successfully',
                                category: categoryExample,
                            },
                        },
                    },
                },
                400: { description: 'Category image is required' },
                401: { description: 'Unauthenticated' },
                403: { description: 'Admin only' },
                409: { description: 'A category with that name already exists' },
                415: { description: 'Unsupported file type' },
                422: { description: 'Validation error' },
            },
        },
    },

    '/categoryies/{id}': {
        get: {
            tags: ['Category'],
            summary: 'Get one category',
            security: [],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: {
                200: {
                    description: 'Category found',
                    content: { 'application/json': { example: { success: true, category: categoryExample } } },
                },
                404: { description: 'Category not found' },
                422: { description: 'Invalid id' },
            },
        },

        patch: {
            tags: ['Category'],
            summary: 'Update a category',
            description: 'Send a new name, a new image, or both. Sending neither is accepted and changes nothing.',
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
                required: false,
                content: {
                    'multipart/form-data': {
                        schema: {
                            type: 'object',
                            properties: {
                                name: { type: 'string', minLength: 2, maxLength: 60 },
                                nameAr: { type: 'string', maxLength: 60, description: 'Arabic name; an empty string clears it (update)' },
                                categoryImage: { type: 'string', format: 'binary' },
                            },
                        },
                    },
                    'application/json': {
                        schema: { type: 'object', properties: { name: { type: 'string' }, nameAr: { type: 'string' } } },
                        example: { name: 'Updated Category Name' },
                    },
                },
            },
            responses: {
                200: {
                    description: 'Category updated',
                    content: {
                        'application/json': {
                            example: {
                                success: true,
                                message: 'Category updated successfully',
                                category: categoryExample,
                            },
                        },
                    },
                },
                401: { description: 'Unauthenticated' },
                403: { description: 'Admin only' },
                404: { description: 'Category not found' },
                409: { description: 'A category with that name already exists' },
                415: { description: 'Unsupported file type' },
                422: { description: 'Validation error' },
            },
        },

        delete: {
            tags: ['Category'],
            summary: 'Delete a category',
            description:
                'Refused with 409 `CATEGORY_IN_USE` while any product still points at this ' +
                'category, and the message says how many do. Nothing is cascaded and no product ' +
                'is edited: deleting a category must not destroy catalogue the caller did not ' +
                'name, and must not silently rewrite products to have no category. Move or ' +
                'remove those products first, then delete.\n\n' +
                'The rule has a second half on the Product side: `POST /products` and ' +
                '`PATCH /products/{id}` reject a `category` that does not exist with 404 ' +
                '`CATEGORY_NOT_FOUND`, so a product cannot come to reference a category that ' +
                'is not there.\n\n' +
                'The category image is removed after the row, best-effort - a stale asset ' +
                'cannot fail a delete that already succeeded.',
            security: [{ bearerAuth: [] }],
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: {
                200: {
                    description: 'Category deleted successfully',
                    content: {
                        'application/json': {
                            example: { success: true, message: 'Category deleted successfully' },
                        },
                    },
                },
                401: { description: 'Unauthenticated' },
                403: { description: 'Admin only' },
                404: { description: 'Category not found' },
                409: {
                    description: 'CATEGORY_IN_USE - products still reference this category',
                    content: {
                        'application/json': {
                            example: {
                                success: false,
                                error: { message: 'Category is used by 3 products', code: 'CATEGORY_IN_USE' },
                            },
                        },
                    },
                },
            },
        },
    },
};
