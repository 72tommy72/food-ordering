import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { fileUpload } from "../../utils/multer";
import { createBanner, deleteBanner, listBanners, liveBanners, updateBanner } from "./banner.controller";
import { bannerIdSchema, createBannerSchema, manageBannersSchema, publicBannersSchema, updateBannerSchema } from "./banner.validation";

const router = Router();
const admin = [isAuthentcated, isAuthorized("admin")];
const upload = fileUpload({ filetype: "image" });

/** @route GET /banners?zoneId  @desc The home screen's live banners  @access Public */
router.get("/", isValid(publicBannersSchema), liveBanners);

/** @route GET /banners/manage?status&page&limit  @access Admin */
router.get("/manage", ...admin, isValid(manageBannersSchema), listBanners);

/** @route POST /banners  @desc Multipart with `bannerImage`  @access Admin */
router.post("/", ...admin, upload.single("bannerImage"), isValid(createBannerSchema), createBanner);

/** @route PATCH /banners/:id  @desc Multipart; any field and/or a new `bannerImage`  @access Admin */
router.patch("/:id", ...admin, upload.single("bannerImage"), isValid(updateBannerSchema), updateBanner);

/** @route DELETE /banners/:id  @access Admin */
router.delete("/:id", ...admin, isValid(bannerIdSchema), deleteBanner);

export default router;
