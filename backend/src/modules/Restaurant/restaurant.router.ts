import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { fileUpload } from "../../utils/multer";
import { getBranchMenu } from "../Product/product.controller";
import { branchMenuSchema } from "../Product/product.validation";
import { createSection, deleteSection, managedSections, publicSections, reorderSections, updateSection } from "../MenuSection/section.controller";
import { createSectionSchema, reorderSectionsSchema, restaurantSectionsSchema, sectionIdSchema, updateSectionSchema } from "../MenuSection/section.validation";
import {
    createBranch,
    createRestaurant,
    deleteBranch,
    deleteRestaurant,
    getBranch,
    getManagedRestaurant,
    getRestaurant,
    restaurantReviews,
    listCuisines,
    listManagedRestaurants,
    listRestaurants,
    setBranchHours,
    updateBranch,
    updateRestaurant,
} from "./restaurant.controller";
import {
    branchHoursSchema,
    branchIdSchema,
    createBranchSchema,
    createRestaurantSchema,
    listRestaurantsSchema,
    manageRestaurantsSchema,
    restaurantIdSchema,
    updateBranchSchema,
    updateRestaurantSchema,
} from "./restaurant.validation";

const router = Router();

/** Logo and cover, one of each, images only. */
const images = fileUpload({ filetype: "image", maxFiles: 2 }).fields([
    { name: "logo", maxCount: 1 },
    { name: "cover", maxCount: 1 },
]);

const adminOnly = [isAuthentcated, isAuthorized("admin")];
/** Administrators, and vendors for the restaurants they own (scoped in the service). */
const operators = [isAuthentcated, isAuthorized("admin", "vendor")];

/* ------------------------------------------------ Public (static paths first) */

/** @route GET /restaurants/cuisines  @access Public */
router.get("/cuisines", listCuisines);

/** @route GET /restaurants/branches/:branchId  @access Public */
router.get("/branches/:branchId", isValid(branchIdSchema), getBranch);

/** @route GET /restaurants/branches/:branchId/menu  @desc The menu, by category  @access Public */
router.get("/branches/:branchId/menu", isValid(branchMenuSchema), getBranchMenu);

/* ---------------------------------------------------------------- Management */

/** @route PATCH /restaurants/sections/:sectionId  @desc Rename, move, hide a menu section  @access Admin, owning Vendor */
router.patch("/sections/:sectionId", ...operators, isValid(updateSectionSchema), updateSection);

/** @route DELETE /restaurants/sections/:sectionId  @desc Its products stay, in no section  @access Admin, owning Vendor */
router.delete("/sections/:sectionId", ...operators, isValid(sectionIdSchema), deleteSection);

/** @route GET /restaurants/manage/:id/sections  @desc Every section, hidden ones too  @access Admin, owning Vendor */
router.get("/manage/:id/sections", ...operators, isValid(restaurantSectionsSchema), managedSections);

/** @route GET /restaurants/manage  @access Admin (all), Vendor (own) */
router.get("/manage", ...operators, isValid(manageRestaurantsSchema), listManagedRestaurants);

/** @route GET /restaurants/manage/:id  @access Admin, owning Vendor */
router.get("/manage/:id", ...operators, isValid(restaurantIdSchema), getManagedRestaurant);

/** @route PATCH /restaurants/branches/:branchId  @access Admin, owning Vendor */
router.patch("/branches/:branchId", ...operators, isValid(updateBranchSchema), updateBranch);

/** @route PUT /restaurants/branches/:branchId/hours  @access Admin, owning Vendor */
router.put("/branches/:branchId/hours", ...operators, isValid(branchHoursSchema), setBranchHours);

/** @route DELETE /restaurants/branches/:branchId  @access Admin, owning Vendor */
router.delete("/branches/:branchId", ...operators, isValid(branchIdSchema), deleteBranch);

/** @route GET /restaurants  @access Public — listed restaurants only */
router.get("/", isValid(listRestaurantsSchema), listRestaurants);

/** @route POST /restaurants  @access Admin — multipart: logo, cover */
router.post("/", ...adminOnly, images, isValid(createRestaurantSchema), createRestaurant);

/** @route GET /restaurants/:id  @access Public — a listed restaurant and its branches */
router.get("/:id", isValid(restaurantIdSchema), getRestaurant);

/** @route PATCH /restaurants/:id  @access Admin, owning Vendor — multipart: logo, cover */
router.patch("/:id", ...operators, images, isValid(updateRestaurantSchema), updateRestaurant);

/** @route DELETE /restaurants/:id  @access Admin */
router.delete("/:id", ...adminOnly, isValid(restaurantIdSchema), deleteRestaurant);

/** @route GET /restaurants/:id/sections  @desc The menu's sections, in order  @access Public - listed restaurants */
router.get("/:id/sections", isValid(restaurantSectionsSchema), publicSections);

/** @route GET /restaurants/:id/reviews?limit=  @desc Guest reviews: the comments left with order ratings  @access Public */
router.get("/:id/reviews", isValid(restaurantIdSchema), restaurantReviews);

/** @route POST /restaurants/:id/sections  @access Admin, owning Vendor */
router.post("/:id/sections", ...operators, isValid(createSectionSchema), createSection);

/** @route PUT /restaurants/:id/sections/order  { sectionIds }  @desc Every section, in the new order  @access Admin, owning Vendor */
router.put("/:id/sections/order", ...operators, isValid(reorderSectionsSchema), reorderSections);

/** @route POST /restaurants/:id/branches  @access Admin, owning Vendor */
router.post("/:id/branches", ...operators, isValid(createBranchSchema), createBranch);

export default router;
