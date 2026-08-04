import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { getAllTransactions } from "../controllers/transaction.controller.js";

const router = Router();

// Admin only route
router.get("/", authenticate, getAllTransactions);

export default router;
