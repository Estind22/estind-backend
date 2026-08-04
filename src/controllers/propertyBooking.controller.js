import mongoose from "mongoose";
import { PropertyBooking } from "../models/propertyBooking.model.js";
import { Property } from "../models/property.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import Razorpay from "razorpay";
import { createTransactionRecord } from "../utils/transaction.utils.js";

let razorpayInstance;
const getRazorpayInstance = () => {
    if (!razorpayInstance) {
        if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
            throw new Error("Razorpay API keys are not configured in environment variables.");
        }
        razorpayInstance = new Razorpay({
            key_id: process.env.RAZORPAY_KEY_ID,
            key_secret: process.env.RAZORPAY_KEY_SECRET,
        });
    }
    return razorpayInstance;
};

const generateUniqueBookingId = async () => {
    let bookingId = "";
    let exists = true;
    while (exists) {
        const rand = Math.floor(1000000 + Math.random() * 9000000);
        bookingId = `EST-PROP-${rand}`;
        const match = await PropertyBooking.findOne({ bookingId });
        if (!match) exists = false;
    }
    return bookingId;
};

// @desc    Initiate a property pre-booking (creates pending booking & razorpay order)
// @route   POST /api/v1/orders/properties
// @access  Private (Customer)
const createPropertyBooking = asyncHandler(async (req, res) => {
    const { propertyId } = req.body;
    const customerId = req.customer._id;

    if (!propertyId) {
        throw new ApiError(400, "Property ID is required");
    }

    const property = await Property.findById(propertyId);
    if (!property || !property.active) {
        throw new ApiError(404, "Property listing not found or inactive.");
    }

    if (property.bookingStatus !== "Available") {
        throw new ApiError(400, `This property is already ${property.bookingStatus.toLowerCase()}`);
    }

    const amount = property.tokenAmount || 10000; // Fallback to 10,000 if tokenAmount is 0 or not configured

    const bookingId = await generateUniqueBookingId();

    // Create pending booking
    const booking = await PropertyBooking.create({
        bookingId,
        customer: customerId,
        property: propertyId,
        amount,
        paymentStatus: "Pending",
    });

    // Create Razorpay Order
    let razorpayOrder;
    try {
        const options = {
            amount: Math.round(amount * 100), // amount in paise
            currency: "INR",
            receipt: bookingId,
        };
        razorpayOrder = await getRazorpayInstance().orders.create(options);

        booking.paymentDetails = {
            razorpayOrderId: razorpayOrder.id,
        };
        await booking.save();
    } catch (error) {
        console.error("Razorpay order creation for property failed:", error);
        throw new ApiError(500, "Failed to initiate payment gateway order.");
    }

    return res.status(201).json(
        new ApiResponse(201, {
            booking,
            razorpayOrder: {
                id: razorpayOrder.id,
                amount: razorpayOrder.amount,
                currency: razorpayOrder.currency,
            }
        }, "Property pre-booking initiated successfully. Awaiting payment.")
    );
});

// @desc    Verify payment signature and reserve property
// @route   POST /api/v1/orders/properties/verify
// @access  Private (Customer)
const verifyPropertyBooking = asyncHandler(async (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !bookingId) {
        throw new ApiError(400, "Missing payment verification parameters.");
    }

    const booking = await PropertyBooking.findById(bookingId);
    if (!booking) {
        throw new ApiError(404, "Property booking record not found.");
    }

    // Verify signature
    const crypto = await import("crypto");
    const hmac = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET);
    hmac.update(`${razorpay_order_id}|${razorpay_payment_id}`);
    const generatedSignature = hmac.digest("hex");

    if (generatedSignature !== razorpay_signature) {
        booking.paymentStatus = "Failed";
        await booking.save();
        throw new ApiError(400, "Payment verification failed. Invalid signature.");
    }

    // Success: Update Booking
    booking.paymentStatus = "Paid";
    booking.paymentDetails = {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        razorpaySignature: razorpay_signature,
        paidAt: new Date(),
    };
    await booking.save();

    await createTransactionRecord({
        razorpayPaymentId: razorpay_payment_id,
        customer: booking.customer,
        type: "Property Booking",
        amount: booking.amount,
        referenceId: booking._id,
        referenceModel: "PropertyBooking",
        paymentStatus: "Paid"
    });

    // Success: Update Property Status to Reserved
    await Property.findByIdAndUpdate(booking.property, {
        bookingStatus: "Reserved"
    });

    await booking.populate([
        { path: "property", select: "title price images listingType slug" },
        { path: "customer", select: "name phone" }
    ]);

    return res.status(200).json(
        new ApiResponse(200, booking, "Payment verified successfully. Property has been reserved.")
    );
});

// @desc    Get customer's property bookings
// @route   GET /api/v1/orders/properties/my-bookings
// @access  Private (Customer)
const getCustomerPropertyBookings = asyncHandler(async (req, res) => {
    const bookings = await PropertyBooking.find({ customer: req.customer._id })
        .populate({
            path: "property",
            select: "title price images listingType slug tokenAmount"
        })
        .sort({ createdAt: -1 });

    return res.status(200).json(
        new ApiResponse(200, bookings, "Customer property bookings fetched successfully")
    );
});

// @desc    Get all property bookings (Admin)
// @route   GET /api/v1/orders/properties/admin/all
// @access  Private (Admin)
const getAllPropertyBookings = asyncHandler(async (req, res) => {
    const { page = 1, limit = 10, search = "", paymentStatus = "" } = req.query;

    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 10;
    const skipNum = (pageNum - 1) * limitNum;

    const filter = {};
    if (paymentStatus) {
        filter.paymentStatus = paymentStatus;
    }

    if (search) {
        // Find matching customers first to filter by name/phone
        const Customer = mongoose.model("Customer");
        const customers = await Customer.find({
            $or: [
                { name: { $regex: search, $options: "i" } },
                { phone: { $regex: search, $options: "i" } }
            ]
        }).select("_id");
        const customerIds = customers.map(c => c._id);

        filter.$or = [
            { bookingId: { $regex: search, $options: "i" } },
            { customer: { $in: customerIds } }
        ];
    }

    const totalCount = await PropertyBooking.countDocuments(filter);
    const totalPages = Math.ceil(totalCount / limitNum);

    const bookings = await PropertyBooking.find(filter)
        .populate([
            { path: "property", select: "title price images listingType slug tokenAmount bookingStatus" },
            { path: "customer", select: "name phone" }
        ])
        .sort({ createdAt: -1 })
        .skip(skipNum)
        .limit(limitNum);

    return res.status(200).json(
        new ApiResponse(200, {
            bookings,
            totalCount,
            totalPages,
            currentPage: pageNum,
            limit: limitNum
        }, "Property bookings fetched successfully")
    );
});

// @desc    Update property booking details & bookingStatus (Admin)
// @route   PUT /api/v1/orders/properties/admin/update/:id
// @access  Private (Admin)
const updatePropertyBookingStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { paymentStatus, bookingStatus } = req.body;

    const booking = await PropertyBooking.findById(id);
    if (!booking) {
        throw new ApiError(404, "Property booking record not found.");
    }

    if (paymentStatus) {
        booking.paymentStatus = paymentStatus;
    }
    await booking.save();

    if (bookingStatus) {
        await Property.findByIdAndUpdate(booking.property, {
            bookingStatus
        });
    }

    const updatedBooking = await PropertyBooking.findById(id).populate([
        { path: "property", select: "title price images listingType slug tokenAmount bookingStatus" },
        { path: "customer", select: "name phone" }
    ]);

    return res.status(200).json(
        new ApiResponse(200, updatedBooking, "Property booking updated successfully.")
    );
});

// @desc    Create a booking and verify payment AFTER successful Razorpay transaction
// @route   POST /api/v1/orders/properties/book-after-payment
// @access  Private (Customer)
const bookPropertyAfterPayment = asyncHandler(async (req, res) => {
    const { propertyId, razorpay_payment_id } = req.body;
    const customerId = req.customer._id;

    if (!propertyId || !razorpay_payment_id) {
        throw new ApiError(400, "Property ID and Razorpay Payment ID are required");
    }

    const property = await Property.findById(propertyId);
    if (!property || !property.active) {
        throw new ApiError(404, "Property listing not found or inactive.");
    }

    if (property.bookingStatus !== "Available") {
        throw new ApiError(400, `This property is already ${property.bookingStatus.toLowerCase()}`);
    }

    const amount = property.tokenAmount || 10000;

    // Verify payment status with Razorpay
    let payment;
    try {
        payment = await getRazorpayInstance().payments.fetch(razorpay_payment_id);
    } catch (error) {
        console.error("Failed to fetch Razorpay payment:", error);
        throw new ApiError(400, "Invalid Razorpay Payment ID or transaction verification failed.");
    }

    if (!payment || (payment.status !== "captured" && payment.status !== "authorized")) {
        throw new ApiError(400, `Payment verification failed. Status is ${payment ? payment.status : "unknown"}`);
    }

    // Double check the payment amount matches (amount returned by Razorpay is in paise)
    const expectedPaise = Math.round(amount * 100);
    if (Math.abs(payment.amount - expectedPaise) > 100) { // allow 1 rupee discrepancy if rounding issues
        throw new ApiError(400, `Payment amount mismatch. Expected: ₹${amount}`);
    }

    const bookingId = await generateUniqueBookingId();

    // Create completed booking record
    const booking = await PropertyBooking.create({
        bookingId,
        customer: customerId,
        property: propertyId,
        amount,
        paymentStatus: "Paid",
        paymentDetails: {
            razorpayPaymentId: razorpay_payment_id,
            paidAt: new Date(),
        }
    });

    await createTransactionRecord({
        razorpayPaymentId: razorpay_payment_id,
        customer: customerId,
        type: "Property Booking",
        amount,
        referenceId: booking._id,
        referenceModel: "PropertyBooking",
        paymentStatus: "Paid"
    });

    // Success: Update Property Status to Reserved
    await Property.findByIdAndUpdate(propertyId, {
        bookingStatus: "Reserved"
    });

    return res.status(201).json(
        new ApiResponse(201, booking, "Property pre-booking completed and payment verified successfully.")
    );
});

export {
    createPropertyBooking,
    verifyPropertyBooking,
    getCustomerPropertyBookings,
    getAllPropertyBookings,
    updatePropertyBookingStatus,
    bookPropertyAfterPayment
};
