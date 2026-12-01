import { Router } from "express";
import { authenticate, authenticateCustomer } from "../middlewares/auth.middleware.js";
import {
    createLegalEnquiry,
    getCustomerLegalEnquiries,
    getAllLegalEnquiries,
    updateLegalEnquiry,
    deleteLegalEnquiry,
} from "../controllers/legalEnquiry.controller.js";

const router = Router();

// Customer endpoints
router.post("/", authenticateCustomer, createLegalEnquiry);
router.get("/my-enquiries", authenticateCustomer, getCustomerLegalEnquiries);

// Staff/Admin management endpoints
router.get("/", authenticate, getAllLegalEnquiries);
router.patch("/:id", authenticate, updateLegalEnquiry);
router.delete("/:id", authenticate, deleteLegalEnquiry);

export default router;
