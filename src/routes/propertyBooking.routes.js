import { Router } from "express";
import { authenticateCustomer, authenticate } from "../middlewares/auth.middleware.js";
import {
    createPropertyBooking,
    verifyPropertyBooking,
    getCustomerPropertyBookings,
    getAllPropertyBookings,
    updatePropertyBookingStatus,
    bookPropertyAfterPayment
} from "../controllers/propertyBooking.controller.js";

const router = Router();

router.post("/", authenticateCustomer, createPropertyBooking);
router.post("/verify", authenticateCustomer, verifyPropertyBooking);
router.post("/book-after-payment", authenticateCustomer, bookPropertyAfterPayment);
router.get("/my-bookings", authenticateCustomer, getCustomerPropertyBookings);

// Admin routes
router.get("/admin/all", authenticate, getAllPropertyBookings);
router.put("/admin/update/:id", authenticate, updatePropertyBookingStatus);

export default router;
