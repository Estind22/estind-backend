import { Router } from "express";
import { authenticate, authenticateCustomer } from "../middlewares/auth.middleware.js";
import {
    createProperty,
    getAllProperties,
    getPropertyDetails,
    getRelatedProperties,
    updateProperty,
    deleteProperty,
    createPublicProperty,
    getCustomerProperties
} from "../controllers/property.controller.js";

const router = Router();

// Public routes
router.get("/", getAllProperties);
router.get("/my-properties", authenticateCustomer, getCustomerProperties);
router.get("/related/:id", getRelatedProperties);
router.get("/:key", getPropertyDetails);

// Customer protected routes
router.post("/public-register", authenticateCustomer, createPublicProperty);

// Admin protected routes
router.post("/", authenticate, createProperty);
router.put("/:id", authenticate, updateProperty);
router.delete("/:id", authenticate, deleteProperty);

export default router;
