import { Router } from "express";
import { getSitemapData } from "../controllers/sitemap.controller.js";

const router = Router();

router.get("/", getSitemapData);

export default router;
