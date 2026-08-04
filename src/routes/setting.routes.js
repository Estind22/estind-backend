import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
    getSettingByKey,
    updateSetting
} from "../controllers/setting.controller.js";

const router = Router();

router.get("/:key", getSettingByKey);
router.post("/", authenticate, updateSetting);

export default router;
