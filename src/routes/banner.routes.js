import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
    getBanners,
    createBanner,
    updateBanner,
    deleteBanner,
} from "../controllers/banner.controller.js";

const router = Router();

router.get("/", getBanners);
router.post("/", authenticate, createBanner);
router.put("/:id", authenticate, updateBanner);
router.delete("/:id", authenticate, deleteBanner);

export default router;
