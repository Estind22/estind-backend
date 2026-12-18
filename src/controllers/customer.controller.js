// src/controllers/customer.controller.js
import { Customer } from "../models/customer.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { to10Digit } from "../utils/normalizePhone.js";
import { generateOtpCode, sendSmsMantraOtp } from "../services/otp.service.js";

const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const MAX_OTP_ATTEMPTS = 5;

const isTestPhoneMatch = (normalizedPhone) => {
    const testPhone = to10Digit(process.env.TEST_OTP_PHONE);
    return Boolean(testPhone && normalizedPhone && normalizedPhone === testPhone);
};

// Cookie options for reliable customer sessions
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax"
};

// @desc    Request OTP / Register new user if not exists
// @route   POST /api/v1/customers/otp/request
// @access  Public
const requestOtp = asyncHandler(async (req, res) => {
    const { phone, name } = req.body;

    if (!phone) {
        throw new ApiError(400, "Phone number is required");
    }

    const normalizedPhone = to10Digit(phone);
    if (!normalizedPhone || normalizedPhone.length !== 10) {
        throw new ApiError(400, "Please enter a valid 10-digit phone number");
    }

    let customer = await Customer.findOne({ phone: normalizedPhone });

    if (!customer) {
        // If not found, a name is required to complete automatic registration
        if (!name || !name.trim()) {
            throw new ApiError(400, "New customer name is required for registration");
        }
        customer = await Customer.create({
            name: name.trim(),
            phone: normalizedPhone,
        });
    }

    if (!customer.active) {
        throw new ApiError(403, "This customer account is deactivated");
    }

    const expiryMinutes = Number(process.env.OTP_EXPIRY_MINUTES) || 5;
    const isTestAccount = isTestPhoneMatch(normalizedPhone);

    // Enforce resend cooldown for real numbers
    if (!isTestAccount && customer.otpLastSentAt) {
        const elapsedMs = Date.now() - new Date(customer.otpLastSentAt).getTime();
        if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
            const waitSecs = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
            throw new ApiError(429, `Please wait ${waitSecs}s before requesting a new OTP`);
        }
    }

    // Use static test OTP for Play Store / App Store review number; otherwise generate random 6-digit OTP
    const otp = isTestAccount
        ? (process.env.TEST_OTP_CODE || "950268")
        : generateOtpCode();

    customer.otp = otp;
    customer.otpExpiry = new Date(Date.now() + expiryMinutes * 60 * 1000);
    customer.otpLastSentAt = new Date();
    customer.otpAttempts = 0;
    await customer.save();

    // Skip external SMS dispatch for the Play Store / App Store test phone number
    if (!isTestAccount) {
        try {
            await sendSmsMantraOtp({
                phone: normalizedPhone,
                otp,
                expiryMinutes,
            });
        } catch (err) {
            customer.otp = null;
            customer.otpExpiry = null;
            customer.otpLastSentAt = null;
            await customer.save();
            throw err;
        }
    }

    return res.status(200).json(
        new ApiResponse(200, { phone: customer.phone }, "OTP sent successfully")
    );
});

// @desc    Verify OTP and log in / generate JWT Session token
// @route   POST /api/v1/customers/otp/verify
// @access  Public
const verifyOtp = asyncHandler(async (req, res) => {
    const { phone, otp } = req.body;

    if (!phone || !otp) {
        throw new ApiError(400, "Phone number and OTP code are required");
    }

    const normalizedPhone = to10Digit(phone);
    if (!normalizedPhone || normalizedPhone.length !== 10) {
        throw new ApiError(400, "Please enter a valid 10-digit phone number");
    }

    const customer = await Customer.findOne({ phone: normalizedPhone });
    if (!customer) {
        throw new ApiError(404, "Customer not found with this phone number");
    }

    if (!customer.active) {
        throw new ApiError(403, "This customer account is deactivated");
    }

    const trimmedOtp = String(otp).trim();
    const isTestAccount =
        isTestPhoneMatch(normalizedPhone) &&
        trimmedOtp === (process.env.TEST_OTP_CODE || "950268");

    if (!isTestAccount) {
        if (!customer.otp || !customer.otpExpiry) {
            throw new ApiError(400, "No active OTP found. Please request a new OTP.");
        }

        if (customer.otpAttempts >= MAX_OTP_ATTEMPTS) {
            throw new ApiError(429, "Too many invalid attempts. Please request a new OTP.");
        }

        if (new Date() > customer.otpExpiry) {
            customer.otp = null;
            customer.otpExpiry = null;
            await customer.save();
            throw new ApiError(400, "OTP code has expired. Please request a new one.");
        }

        if (customer.otp !== trimmedOtp) {
            customer.otpAttempts = (customer.otpAttempts || 0) + 1;
            await customer.save();
            throw new ApiError(400, "Invalid OTP code");
        }
    }

    // Clear OTP details upon verification
    customer.otp = null;
    customer.otpExpiry = null;
    customer.otpLastSentAt = null;
    customer.otpAttempts = 0;
    await customer.save();

    // Generate JWT customer token
    const token = customer.generateAccessToken();

    // Set cookie and send response (works for both Web cookie and App json parse)
    res.cookie("customerToken", token, cookieOptions);

    return res.status(200).json(
        new ApiResponse(200, { customer, token }, "Logged in successfully")
    );
});

// @desc    Get current customer profile
// @route   GET /api/v1/customers/profile
// @access  Private (Customer)
const getCustomerProfile = asyncHandler(async (req, res) => {
    return res.status(200).json(
        new ApiResponse(200, req.customer, "Profile fetched successfully")
    );
});

// @desc    Update current customer details
// @route   PUT /api/v1/customers/profile
// @access  Private (Customer)
const updateCustomerProfile = asyncHandler(async (req, res) => {
    const { name, dob } = req.body;
    const customer = req.customer;

    if (name !== undefined) customer.name = name.trim();
    if (dob !== undefined) customer.dob = dob;

    await customer.save();

    return res.status(200).json(
        new ApiResponse(200, customer, "Profile updated successfully")
    );
});

// @desc    Delete current customer profile
// @route   DELETE /api/v1/customers/profile
// @access  Private (Customer)
const deleteCustomerProfile = asyncHandler(async (req, res) => {
    const customer = req.customer;

    await Customer.findByIdAndDelete(customer._id);

    // Clear session cookies
    res.clearCookie("customerToken");

    return res.status(200).json(
        new ApiResponse(200, null, "Customer account deleted successfully")
    );
});

// @desc    Admin: Get all customers list (paginated, searchable)
// @route   GET /api/v1/customers
// @access  Private (Admin)
const getAllCustomers = asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const skip = (page - 1) * limit;

    const { search, active } = req.query;
    const query = {};

    if (search) {
        query.$or = [
            { name: { $regex: search, $options: "i" } },
            { phone: { $regex: search, $options: "i" } }
        ];
    }

    if (active !== undefined && active !== "") {
        query.active = active === "true";
    }

    const totalCount = await Customer.countDocuments(query);
    const customers = await Customer.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

    return res.status(200).json(
        new ApiResponse(200, {
            customers,
            totalCount,
            pagination: {
                page,
                limit,
                totalPages: Math.ceil(totalCount / limit)
            }
        }, "Customers fetched successfully")
    );
});

// @desc    Admin: Update a specific customer details
// @route   PUT /api/v1/customers/:id
// @access  Private (Admin)
const adminUpdateCustomer = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, phone, dob, active } = req.body;

    const customer = await Customer.findById(id);
    if (!customer) {
        throw new ApiError(404, "Customer not found");
    }

    if (name !== undefined) customer.name = name.trim();
    if (phone !== undefined) {
        const trimmedPhone = phone.trim();
        // Check uniqueness if phone changes
        if (trimmedPhone !== customer.phone) {
            const exists = await Customer.findOne({ phone: trimmedPhone });
            if (exists) {
                throw new ApiError(400, "A customer with this phone number already exists");
            }
            customer.phone = trimmedPhone;
        }
    }
    if (dob !== undefined) customer.dob = dob;
    if (active !== undefined) customer.active = active;

    await customer.save();

    return res.status(200).json(
        new ApiResponse(200, customer, "Customer profile updated successfully")
    );
});

// @desc    Admin: Delete a specific customer by ID
// @route   DELETE /api/v1/customers/:id
// @access  Private (Admin)
const adminDeleteCustomer = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const deleted = await Customer.findByIdAndDelete(id);
    if (!deleted) {
        throw new ApiError(404, "Customer not found");
    }
    return res.status(200).json(
        new ApiResponse(200, null, "Customer profile deleted by admin successfully")
    );
});

export {
    requestOtp,
    verifyOtp,
    getCustomerProfile,
    updateCustomerProfile,
    deleteCustomerProfile,
    getAllCustomers,
    adminDeleteCustomer,
    adminUpdateCustomer
};
