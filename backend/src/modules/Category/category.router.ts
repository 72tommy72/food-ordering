import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import {
    addCategory,
    deleteCategory,
    getAllCategories,
    getCategory,
    updateCategory,
} from "./category.controller";
import {
    addCategorySchema,
    categoryIdSchema,
    listCategoriesSchema,
    updateCategorySchema,
} from "./category.validation";
import { fileUpload } from "../../utils/multer";

const router = Router();
const upload = fileUpload({ filetype: "image" });

/**
 * @route  GET /categoryies
 * @desc   Full lookup list by default. Optional query: page, limit, sort.
 * @access Public
 */
router.get("/", isValid(listCategoriesSchema), getAllCategories);

/**
 * @route  GET /categoryies/:id
 * @access Public
 */
router.get("/:id", isValid(categoryIdSchema), getCategory);

/**
 * @route  POST /categoryies
 * @access Private/Admin
 * @note   `upload` runs before `isValid` so the multipart fields exist on
 *         req.body by the time the schema sees them.
 */
router.post(
    "/",
    isAuthentcated,
    isAuthorized("admin"),
    upload.single("categoryImage"),
    isValid(addCategorySchema),
    addCategory
);

/**
 * @route  PATCH /categoryies/:id
 * @access Private/Admin
 */
router.patch(
    "/:id",
    isAuthentcated,
    isAuthorized("admin"),
    upload.single("categoryImage"),
    isValid(updateCategorySchema),
    updateCategory
);

/**
 * @route  DELETE /categoryies/:id
 * @access Private/Admin
 */
router.delete("/:id", isAuthentcated, isAuthorized("admin"), isValid(categoryIdSchema), deleteCategory);

export default router;
