import { Property } from "../models/property.model.js";
import { Project } from "../models/project.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { Setting } from "../models/setting.model.js";
import Razorpay from "razorpay";
import { createTransactionRecord } from "../utils/transaction.utils.js";

let razorpayInstance = null;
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


// @desc    Create a new Property
// @route   POST /api/v1/properties
// @access  Private (Admin)
const createProperty = asyncHandler(async (req, res) => {
    const {
        title, slug, city, locality, project, keyman, listingType, sectorType, propertyType,
        price, tokenAmount, deposit, bhk, bathrooms, balconies, floor, furnishingStatus,
        areaValue, areaUnit, facing, parking, bookingStatus, active, description,
        amenities, images
    } = req.body;

    if (!title || !slug || !city || !locality || !listingType || !sectorType || !propertyType || !price || !areaValue) {
        throw new ApiError(400, "All primary details (title, slug, city, locality, listingType, sectorType, propertyType, price, and area dimensions) are required");
    }

    const property = await Property.create({
        title,
        slug: slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
        city,
        locality,
        project: project ? project : null,
        keyman: keyman ? keyman : null,
        listingType,
        sectorType,
        propertyType,
        price,
        tokenAmount: tokenAmount || 0,
        deposit: deposit || "",
        bhk: bhk || null,
        bathrooms: bathrooms ?? null,
        balconies: balconies ?? null,
        floor: floor ?? null,
        furnishingStatus: furnishingStatus || "",
        areaValue,
        areaUnit,
        facing: facing || "",
        parking: parking || 0,
        bookingStatus: bookingStatus || "Available",
        active: active !== undefined ? active : true,
        description: description || "",
        amenities: amenities || [],
        images: images || []
    });

    await property.populate([
        { path: "city", select: "name slug" },
        { path: "locality", select: "name slug" },
        { path: "project", select: "name developer" },
        { path: "keyman", select: "name uniqueId phoneNo email" }
    ]);

    return res.status(201).json(
        new ApiResponse(201, property, "Property registered successfully")
    );
});

// @desc    Get all properties (paginated with complex filters)
// @route   GET /api/v1/properties
// @access  Public
const getAllProperties = asyncHandler(async (req, res) => {
    const {
        city, locality, project, listingType, sectorType, propertyType,
        minPrice, maxPrice, bhk, furnishingStatus, search, bookingStatus,
        page = 1, limit = 10, active, status, sort
    } = req.query;

    const filter = {};
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 10;
    const skipNum = (pageNum - 1) * limitNum;

    // Sorting options (default: latest updated at top)
    let sortObj = { updatedAt: -1 };
    if (sort) {
        if (sort === "updatedAt_asc") sortObj = { updatedAt: 1 };
        else if (sort === "updatedAt_desc") sortObj = { updatedAt: -1 };
        else if (sort === "createdAt_asc") sortObj = { createdAt: 1 };
        else if (sort === "createdAt_desc") sortObj = { createdAt: -1 };
    }

    // String matches
    if (listingType) filter.listingType = listingType;
    if (sectorType) filter.sectorType = sectorType;
    if (bookingStatus) filter.bookingStatus = bookingStatus;
    
    if (propertyType) {
        if (typeof propertyType === "string" && propertyType.includes(",")) {
            filter.propertyType = { $in: propertyType.split(",").map(s => s.trim()) };
        } else {
            filter.propertyType = propertyType;
        }
    }
    
    if (furnishingStatus) filter.furnishingStatus = furnishingStatus;
    
    if (active !== undefined) {
        filter.active = active === "true";
    }

    // Check if request is authenticated as an admin/user (not customer)
    let isAdmin = false;
    try {
        const authHeader = req.headers.authorization || req.headers.Authorization;
        let token = null;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            token = authHeader.split(' ')[1];
        }
        if (!token && req.cookies) {
            token = req.cookies.accessToken;
        }
        if (token) {
            const payload = jwt.verify(token, process.env.JWT_SECRET || "YourSecretKey");
            if (payload && payload.id) {
                isAdmin = true;
            }
        }
    } catch (e) {
        // Not a valid admin token
    }

    if (status) {
        if (status !== "All") {
            if (status === "Approved") {
                filter.status = { $in: ["Approved", null] };
            } else {
                filter.status = status;
            }
        }
    } else {
        if (!isAdmin) {
            filter.status = { $in: ["Approved", null] };
        }
    }

    // References
    if (city && mongoose.Types.ObjectId.isValid(city)) {
        filter.city = city;
    }
    if (locality) {
        if (typeof locality === "string" && locality.includes(",")) {
            filter.locality = { $in: locality.split(",").filter(id => mongoose.Types.ObjectId.isValid(id.trim())).map(id => id.trim()) };
        } else if (mongoose.Types.ObjectId.isValid(locality)) {
            filter.locality = locality;
        }
    }
    if (project && mongoose.Types.ObjectId.isValid(project)) {
        filter.project = project;
    }

    // Number parameters
    if (bhk) {
        if (typeof bhk === "string" && bhk.includes(",")) {
            filter.bhk = { $in: bhk.split(",").map(v => parseInt(v.trim(), 10)) };
        } else {
            filter.bhk = parseInt(bhk, 10);
        }
    }

    // Budget Price boundaries
    if (minPrice || maxPrice) {
        filter.price = {};
        if (minPrice) filter.price.$gte = parseFloat(minPrice);
        if (maxPrice) filter.price.$lte = parseFloat(maxPrice);
    }

    // Search query titles
    if (search) {
        filter.$or = [
            { title: { $regex: search, $options: "i" } },
            { description: { $regex: search, $options: "i" } }
        ];
    }

    const totalCount = await Property.countDocuments(filter);
    const totalPages = Math.ceil(totalCount / limitNum);

    const properties = await Property.find(filter)
        .populate([
            { path: "city", select: "name slug" },
            { path: "locality", select: "name slug" },
            { path: "project", select: "name developer" },
            { path: "keyman", select: "name uniqueId phoneNo email" }
        ])
        .sort(sortObj)
        .skip(skipNum)
        .limit(limitNum);

    return res.status(200).json(
        new ApiResponse(200, {
            properties,
            totalCount,
            totalPages,
            currentPage: pageNum,
            limit: limitNum
        }, "Properties fetched successfully")
    );
});

const PROPERTY_DETAIL_POPULATE = [
    { path: "city", select: "name slug" },
    { path: "locality", select: "name slug" },
    { path: "project", select: "name slug developer constructionStatus description amenities" },
    { path: "keyman", select: "name uniqueId phoneNo email" }
];

function sanitizePropertyBaseSlug(title = "") {
    let cleaned = String(title || "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");

    // Strip redundant trailing "-for-sale..." / "-for-rent..." suffix if admin/user typed it in title
    const strippedFor = cleaned.replace(/-for-(?:sale|rent)(?:-in-.*)?$/, "");
    if (strippedFor.length >= 4) {
        cleaned = strippedFor;
    }

    return cleaned.replace(/-+/g, "-").replace(/^-|-$/g, "") || "property";
}

// @desc    Get Property details by ID or Slug
// @route   GET /api/v1/properties/:key
// @access  Public
const getPropertyDetails = asyncHandler(async (req, res) => {
    const { key } = req.params;

    if (mongoose.Types.ObjectId.isValid(key)) {
        const property = await Property.findById(key).populate(PROPERTY_DETAIL_POPULATE);

        if (!property) {
            throw new ApiError(404, "Property details not found");
        }

        return res.status(200).json(
            new ApiResponse(200, property, "Property details fetched successfully")
        );
    }

    // Try exact slug match first
    let querySlug = key;
    let property = await Property.findOne({ slug: querySlug }).populate(PROPERTY_DETAIL_POPULATE);

    // If exact match fails, trim appended SEO patterns (-for-{type}-in-{locality}-in-{city}) from the end
    if (!property && key.includes("-for-")) {
        const lastForIndex = key.lastIndexOf("-for-");
        querySlug = key.substring(0, lastForIndex);

        property = await Property.findOne({ slug: querySlug }).populate(PROPERTY_DETAIL_POPULATE);
    }

    if (!property) {
        throw new ApiError(404, "Property details not found");
    }

    return res.status(200).json(
        new ApiResponse(200, property, "Property details fetched successfully")
    );
});

// @desc    Update a Property
// @route   PUT /api/v1/properties/:id
// @access  Private (Admin)
const updateProperty = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const updateData = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid Property ID");
    }

    const property = await Property.findById(id);
    if (!property) {
        throw new ApiError(404, "Property details not found");
    }

    // Set parameters
    Object.keys(updateData).forEach((key) => {
        if (updateData[key] !== undefined) {
            if (key === "slug") {
                property.slug = updateData[key].toLowerCase().replace(/[^a-z0-9-]+/g, "-");
            } else if (key === "project") {
                property.project = updateData[key] ? updateData[key] : null;
            } else if (key === "keyman") {
                property.keyman = updateData[key] ? updateData[key] : null;
            } else {
                property[key] = updateData[key];
            }
        }
    });

    // Auto-create requested Project when Admin approves a user-submitted property that has requestedProject details
    if (
        property.status === "Approved" &&
        !property.project &&
        property.requestedProject?.name &&
        property.requestedProject.name.trim()
    ) {
        const reqProj = property.requestedProject;
        const projBaseSlug =
            reqProj.name
                .toLowerCase()
                .trim()
                .replace(/[^a-z0-9\s-]/g, "")
                .replace(/\s+/g, "-")
                .replace(/-+/g, "-")
                .replace(/^-|-$/g, "") || "project";

        const initialConfigs =
            property.bhk && property.areaValue
                ? [
                      {
                          bhk: Number(property.bhk),
                          sizes: [
                              {
                                  areaValue: Number(property.areaValue),
                                  areaUnit: property.areaUnit || "Sq-Ft",
                                  price: Number(property.price) || 0,
                                  tokenAmount: Number(property.tokenAmount) || 0,
                                  bathrooms: property.bathrooms ?? null,
                                  balconies: property.balconies ?? null,
                                  floor: property.floor ?? null,
                                  furnishingStatus: property.furnishingStatus || "",
                                  facing: property.facing || "",
                                  parking: Number(property.parking) || 0,
                              },
                          ],
                      },
                  ]
                : [];

        const createdProject = await Project.create({
            name: reqProj.name.trim(),
            slug: projBaseSlug,
            developer: (reqProj.developer || "").trim(),
            city: property.city,
            locality: property.locality,
            constructionStatus: reqProj.constructionStatus || "Ready to Move",
            description: (reqProj.description || "").trim(),
            configurations: initialConfigs,
            active: true,
        });

        property.project = createdProject._id;
        property.requestedProject = {
            name: "",
            developer: "",
            constructionStatus: "",
            description: "",
        };
    }

    await property.save();

    await property.populate([
        { path: "city", select: "name slug" },
        { path: "locality", select: "name slug" },
        { path: "project", select: "name slug developer" },
        { path: "keyman", select: "name uniqueId phoneNo email" }
    ]);

    return res.status(200).json(
        new ApiResponse(200, property, "Property details updated successfully")
    );
});

// @desc    Delete a Property
// @route   DELETE /api/v1/properties/:id
// @access  Private (Admin)
const deleteProperty = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid Property ID");
    }

    const deleted = await Property.findByIdAndDelete(id);
    if (!deleted) {
        throw new ApiError(404, "Property not found");
    }

    return res.status(200).json(
        new ApiResponse(200, null, "Property deleted successfully")
    );
});

// @desc    Register a new Property by normal user (customer)
// @route   POST /api/v1/properties/public-register
// @access  Private (Customer)
const createPublicProperty = asyncHandler(async (req, res) => {
    const {
        title, city, locality, project, requestedProject, listingType, sectorType, propertyType,
        price, tokenAmount, deposit, bhk, bathrooms, balconies, floor, furnishingStatus,
        areaValue, areaUnit, facing, parking, description, amenities, images,
        razorpay_payment_id
    } = req.body;

    if (!title || !city || !locality || !listingType || !sectorType || !propertyType || !price || !areaValue) {
        throw new ApiError(400, "All primary details (title, city, locality, listingType, sectorType, propertyType, price, and area dimensions) are required");
    }

    if (!req.customer) {
        throw new ApiError(401, "Customer authentication required");
    }

    // Check if there is an active listing charge
    const chargeSetting = await Setting.findOne({ key: "property_posting_charge" });
    const chargeAmount = chargeSetting ? Number(chargeSetting.value) : 0;

    if (chargeAmount > 0) {
        if (!razorpay_payment_id) {
            throw new ApiError(400, `Payment of ₹${chargeAmount} is required to register a property.`);
        }

        // Verify transaction directly with Razorpay
        let payment;
        try {
            payment = await getRazorpayInstance().payments.fetch(razorpay_payment_id);
        } catch (error) {
            console.error("Failed to fetch Razorpay payment:", error);
            throw new ApiError(400, "Invalid Razorpay Payment ID or transaction verification failed.");
        }

        if (!payment || (payment.status !== "captured" && payment.status !== "authorized")) {
            throw new ApiError(400, "Payment verification failed. Please complete the transaction.");
        }

        // Double check payment amount
        const expectedPaise = Math.round(chargeAmount * 100);
        if (Math.abs(payment.amount - expectedPaise) > 100) {
            throw new ApiError(400, `Payment amount mismatch. Expected: ₹${chargeAmount}`);
        }
    }

    // Auto-generate clean base slug from title
    const baseSlug = sanitizePropertyBaseSlug(title);

    const normalizedRequestedProject =
        !project && requestedProject?.name && String(requestedProject.name).trim()
            ? {
                  name: String(requestedProject.name).trim(),
                  developer: String(requestedProject.developer || "").trim(),
                  constructionStatus:
                      requestedProject.constructionStatus === "Under Construction"
                          ? "Under Construction"
                          : "Ready to Move",
                  description: String(requestedProject.description || "").trim(),
              }
            : { name: "", developer: "", constructionStatus: "", description: "" };

    const property = await Property.create({
        title,
        slug: baseSlug,
        city,
        locality,
        project: project ? project : null,
        requestedProject: normalizedRequestedProject,
        keyman: null,
        listingType,
        sectorType,
        propertyType,
        price,
        tokenAmount: tokenAmount || 0,
        deposit: deposit || "",
        bhk: bhk || null,
        bathrooms: bathrooms ?? null,
        balconies: balconies ?? null,
        floor: floor ?? null,
        furnishingStatus: furnishingStatus || "",
        areaValue,
        areaUnit,
        facing: facing || "",
        parking: parking || 0,
        bookingStatus: "Available",
        active: false, // Inactive until approved
        status: "Pending", // Needs admin approval
        postedBy: "User",
        ownerDetails: {
            name: req.customer.name,
            phone: req.customer.phone
        },
        description: description || "",
        amenities: amenities || [],
        images: images || [],
        razorpayPaymentId: razorpay_payment_id || ""
    });

    if (chargeAmount > 0 && razorpay_payment_id) {
        await createTransactionRecord({
            razorpayPaymentId: razorpay_payment_id,
            customer: req.customer._id,
            type: "Property Posting Fee",
            amount: chargeAmount,
            referenceId: property._id,
            referenceModel: "Property",
            paymentStatus: "Paid"
        });
    }

    await property.populate([
        { path: "city", select: "name slug" },
        { path: "locality", select: "name slug" },
        { path: "project", select: "name developer" }
    ]);

    return res.status(201).json(
        new ApiResponse(201, property, "Property registered and submitted for approval successfully")
    );
});

// @desc    Get customer's registered properties
// @route   GET /api/v1/properties/my-properties
// @access  Private (Customer)
const getCustomerProperties = asyncHandler(async (req, res) => {
    if (!req.customer) {
        throw new ApiError(401, "Customer authentication required");
    }

    const properties = await Property.find({
        "ownerDetails.phone": req.customer.phone,
        postedBy: "User"
    }).populate([
        { path: "city", select: "name slug" },
        { path: "locality", select: "name slug" }
    ]).sort({ createdAt: -1 });

    return res.status(200).json(
        new ApiResponse(200, properties, "Customer properties fetched successfully")
    );
});

// @desc    Get related properties (with city & global fallbacks to always return up to limit)
// @route   GET /api/v1/properties/related/:id
// @access  Public
const getRelatedProperties = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const limitNum = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), 12);

    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid Property ID");
    }

    const target = await Property.findById(id).select("city locality listingType propertyType bhk").lean();
    if (!target) {
        throw new ApiError(404, "Property not found");
    }

    const populateFields = [
        { path: "city", select: "name slug" },
        { path: "locality", select: "name slug" },
        { path: "project", select: "name developer" }
    ];

    const collected = [];
    const excludedIds = [new mongoose.Types.ObjectId(id)];

    const appendUnique = (docs) => {
        for (const doc of docs) {
            if (collected.length >= limitNum) break;
            collected.push(doc);
            excludedIds.push(doc._id);
        }
    };

    // Tier 1: Same city + listingType + matching locality / propertyType / bhk
    const orConditions = [];
    if (target.locality) orConditions.push({ locality: target.locality });
    if (target.propertyType) orConditions.push({ propertyType: target.propertyType });
    if (target.bhk) orConditions.push({ bhk: target.bhk });

    if (target.city && orConditions.length > 0) {
        const tier1 = await Property.find({
            _id: { $nin: excludedIds },
            active: true,
            city: target.city,
            listingType: target.listingType,
            $or: orConditions
        })
            .populate(populateFields)
            .sort({ updatedAt: -1 })
            .limit(limitNum);
        appendUnique(tier1);
    }

    // Tier 2: Same city + same listingType
    if (collected.length < limitNum && target.city) {
        const tier2 = await Property.find({
            _id: { $nin: excludedIds },
            active: true,
            city: target.city,
            listingType: target.listingType
        })
            .populate(populateFields)
            .sort({ updatedAt: -1 })
            .limit(limitNum - collected.length);
        appendUnique(tier2);
    }

    // Tier 3: Same city (any listingType)
    if (collected.length < limitNum && target.city) {
        const tier3 = await Property.find({
            _id: { $nin: excludedIds },
            active: true,
            city: target.city
        })
            .populate(populateFields)
            .sort({ updatedAt: -1 })
            .limit(limitNum - collected.length);
        appendUnique(tier3);
    }

    // Tier 4: Global active properties fallback so data is always returned when available
    if (collected.length < limitNum) {
        const tier4 = await Property.find({
            _id: { $nin: excludedIds },
            active: true
        })
            .populate(populateFields)
            .sort({ updatedAt: -1 })
            .limit(limitNum - collected.length);
        appendUnique(tier4);
    }

    return res.status(200).json(
        new ApiResponse(200, collected, "Related properties fetched successfully")
    );
});

export {
    createProperty,
    getAllProperties,
    getPropertyDetails,
    getRelatedProperties,
    updateProperty,
    deleteProperty,
    createPublicProperty,
    getCustomerProperties
};
