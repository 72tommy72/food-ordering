import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import {
    addProduct,
    deleteProduct,
    getAllProducts,
    getProduct,
    listManagedProducts,
    updateProduct,
} from "./product.controller";
import { isValid } from "../../middlewares/validation.middleware";
import {
    createProductSchema,
    listProductsSchema,
    manageProductsSchema,
    productIdSchema,
    updateProductSchema,
} from "./product.validation";
import { fileUpload } from "../../utils/multer";

const router = Router();
// Memory storage + a real mime filter + a size cap.
const upload = fileUpload({ filetype: "image" });
/** Administrators, and vendors for the branches they own (scoped in the service). */
const operators = [isAuthentcated, isAuthorized("admin", "vendor")];

/**
 * @route  GET /products
 * @desc   Paginated list. Query: page, limit, sort, category, available.
 * @access Public
 */
router.get("/", isValid(listProductsSchema), getAllProducts);

/**
 * @route  GET /products/manage
 * @desc   Every product in the caller's reach, listed or not. Query as GET /products.
 * @access Admin (all), Vendor (own branches)
 */
router.get("/manage", ...operators, isValid(manageProductsSchema), listManagedProducts);

/**
 * @route  GET /products/:id
 * @access Public
 */
router.get("/:id", isValid(productIdSchema), getProduct);

/**
 * @route  POST /products/addProduct
 * @access Admin, owning Vendor
 * @note   `upload` runs before `isValid` so multipart fields exist on req.body
 *         by the time the schema sees them.
 */
router.post(
    "/addProduct",
    ...operators,
    upload.single("productImage"),
    isValid(createProductSchema),
    addProduct
);

/**
 * @route  PATCH /products/:id
 * @access Admin, owning Vendor
 */
router.patch(
    "/:id",
    ...operators,
    upload.single("productImage"),
    isValid(updateProductSchema),
    updateProduct
);

/**
 * @route  DELETE /products/:id
 * @access Admin, owning Vendor
 */
router.delete("/:id", ...operators, isValid(productIdSchema), deleteProduct);

export default router;
