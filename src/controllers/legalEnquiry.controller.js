import mongoose from "mongoose";
import { LegalEnquiry } from "../models/legalEnquiry.model.js";
import { Customer } from "../models/customer.model.js";
import { Setting } from "../models/setting.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";

const VALID_STATUSES = ["New", "In Progress", "Completed", "Cancelled"];

// @desc    Customer: Submit a new Legal Support Enquiry
// @route   POST /api/v1/legal-enquiries
// @access  Private (Customer Auth)
export const createLegalEnquiry = asyncHandler(async (req, res) => {
    const toggleSetting = await Setting.findOne({ key: "legal_support_enabled" });
    if (toggleSetting && toggleSetting.value === false) {
        throw new ApiError(403, "Legal support service is currently unavailable");
    }

    const { serviceTitle, serviceSlug, cityName, propertyAddress, notes } = req.body;

    if (!serviceTitle || !String(serviceTitle).trim()) {
        throw new ApiError(400, "Legal service selection is required");
    }

    const enquiry = await LegalEnquiry.create({
        customer: req.customer._id,
        serviceTitle: String(serviceTitle).trim(),
        serviceSlug: serviceSlug ? String(serviceSlug).trim() : "",
        cityName: cityName ? String(cityName).trim() : "",
        propertyAddress: propertyAddress ? String(propertyAddress).trim() : "",
        notes: notes ? String(notes).trim() : "",
    });

    await enquiry.populate([
        { path: "customer", select: "name phone email" },
    ]);

    return res.status(201).json(
        new ApiResponse(201, enquiry, "Legal support enquiry submitted successfully")
    );
});

// @desc    Customer: Get my legal support enquiries
// @route   GET /api/v1/legal-enquiries/my-enquiries
// @access  Private (Customer Auth)
export const getCustomerLegalEnquiries = asyncHandler(async (req, res) => {
    const enquiries = await LegalEnquiry.find({ customer: req.customer._id })
        .sort({ createdAt: -1 })
        .select("-adminNotes");

    return res.status(200).json(
        new ApiResponse(200, enquiries, "Legal enquiries fetched successfully")
    );
});

// @desc    Admin/Staff: Get all legal support enquiries with filters & stats
// @route   GET /api/v1/legal-enquiries
// @access  Private (Staff Auth)
export const getAllLegalEnquiries = asyncHandler(async (req, res) => {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.max(parseInt(req.query.limit, 10) || 10, 1);
    const skip = (page - 1) * limit;

    const { status, searchQuery } = req.query;
    const filter = {};

    if (status && VALID_STATUSES.includes(status)) {
        filter.status = status;
    }

    if (searchQuery && searchQuery.trim()) {
        const regex = new RegExp(searchQuery.trim(), "i");
        const matchedCustomers = await Customer.find({
            $or: [{ name: regex }, { phone: regex }, { email: regex }],
        }).select("_id");

        const customerIds = matchedCustomers.map((c) => c._id);

        filter.$or = [
            { serviceTitle: regex },
            { cityName: regex },
            { propertyAddress: regex },
            { notes: regex },
            { documentName: regex },
            ...(customerIds.length > 0 ? [{ customer: { $in: customerIds } }] : []),
        ];
    }

    const [totalCount, enquiries, statusStats] = await Promise.all([
        LegalEnquiry.countDocuments(filter),
        LegalEnquiry.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate([
                { path: "customer", select: "name phone email" },
                { path: "uploadedBy", select: "name email" },
            ]),
        LegalEnquiry.aggregate([
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
    ]);

    const stats = {
        total: 0,
        newCount: 0,
        inProgressCount: 0,
        completedCount: 0,
        cancelledCount: 0,
    };

    for (const item of statusStats) {
        stats.total += item.count;
        if (item._id === "New") stats.newCount = item.count;
        else if (item._id === "In Progress") stats.inProgressCount = item.count;
        else if (item._id === "Completed") stats.completedCount = item.count;
        else if (item._id === "Cancelled") stats.cancelledCount = item.count;
    }

    return res.status(200).json(
        new ApiResponse(
            200,
            {
                enquiries,
                totalCount,
                stats,
                pagination: {
                    page,
                    limit,
                    totalPages: Math.ceil(totalCount / limit),
                },
            },
            "Legal enquiries retrieved successfully"
        )
    );
});

// @desc    Admin/Staff: Update status, notes, or attach/remove Cloudflare R2 document
// @route   PATCH /api/v1/legal-enquiries/:id
// @access  Private (Staff Auth)
export const updateLegalEnquiry = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status, adminNotes, documentUrl, documentName } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid Legal Enquiry ID");
    }

    const enquiry = await LegalEnquiry.findById(id);
    if (!enquiry) {
        throw new ApiError(404, "Legal enquiry not found");
    }

    if (status !== undefined) {
        if (!VALID_STATUSES.includes(status)) {
            throw new ApiError(400, `Invalid status. Allowed: ${VALID_STATUSES.join(", ")}`);
        }
        enquiry.status = status;
    }

    if (adminNotes !== undefined) {
        enquiry.adminNotes = String(adminNotes).trim();
    }

    if (documentUrl !== undefined) {
        const cleanUrl = String(documentUrl || "").trim();
        if (cleanUrl) {
            enquiry.documentUrl = cleanUrl;
            enquiry.documentName = documentName
                ? String(documentName).trim()
                : enquiry.documentName || "Legal-Document.pdf";
            enquiry.uploadedBy = req.user?._id || null;
            enquiry.uploadedAt = new Date();
        } else {
            enquiry.documentUrl = "";
            enquiry.documentName = "";
            enquiry.uploadedBy = null;
            enquiry.uploadedAt = null;
        }
    } else if (documentName !== undefined && enquiry.documentUrl) {
        enquiry.documentName = String(documentName).trim();
    }

    await enquiry.save();

    await enquiry.populate([
        { path: "customer", select: "name phone email" },
        { path: "uploadedBy", select: "name email" },
    ]);

    return res.status(200).json(
        new ApiResponse(200, enquiry, "Legal enquiry updated successfully")
    );
});

// @desc    Admin/Staff: Delete a legal enquiry
// @route   DELETE /api/v1/legal-enquiries/:id
// @access  Private (Staff Auth)
export const deleteLegalEnquiry = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid Legal Enquiry ID");
    }

    const deleted = await LegalEnquiry.findByIdAndDelete(id);
    if (!deleted) {
        throw new ApiError(404, "Legal enquiry not found");
    }

    return res.status(200).json(
        new ApiResponse(200, deleted, "Legal enquiry deleted successfully")
    );
});
