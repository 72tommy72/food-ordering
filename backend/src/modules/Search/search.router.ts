import { Router } from "express";
import { isValid } from "../../middlewares/validation.middleware";
import { searchAll, searchProducts, searchRestaurants, suggest } from "./search.controller";
import { searchAllSchema, searchProductsSchema, searchRestaurantsSchema, suggestSchema } from "./search.validation";

const router = Router();

/** @route GET /search?q=  @desc A few restaurants and dishes, and the cuisines named  @access Public */
router.get("/", isValid(searchAllSchema), searchAll);

/** @route GET /search/restaurants?q=&page&limit  @access Public */
router.get("/restaurants", isValid(searchRestaurantsSchema), searchRestaurants);

/** @route GET /search/products?q=&branchId&page&limit  @access Public */
router.get("/products", isValid(searchProductsSchema), searchProducts);

/** @route GET /search/suggest?q=  @desc Type-ahead  @access Public */
router.get("/suggest", isValid(suggestSchema), suggest);

export default router;
