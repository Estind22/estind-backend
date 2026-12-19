import { Banner } from "../models/banner.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import mongoose from "mongoose";

// @desc    Get banners (public: supports ?city=<cityId>&active=true)
// @route   GET /api/v1/banners
export const getBanners = asyncHandler(async (req, res) => {
    const { city, active, searchQuery } = req.query;
    const filter = {};

    if (active === "true") filter.active = true;
    else if (active === "false") filter.active = false;

    if (city && mongoose.Types.ObjectId.isValid(city)) {
        // Show banners targeted to this city OR banners with empty cities array (all cities)
        filter.$or = [
            { cities: city },
            { cities: { $size: 0 } },
            { cities: { $exists: false } },
        ];
    }

    if (searchQuery && searchQuery.trim()) {
        filter.title = { $regex: searchQuery.trim(), $options: "i" };
    }

    const banners = await Banner.find(filter)
        .populate("cities", "name slug")
        .sort({ order: 1, createdAt: -1 });

    return res.status(200).json(
        new ApiResponse(200, banners, "Banners fetched successfully")
    );
});

// @desc    Create a banner
// @route   POST /api/v1/banners
export const createBanner = asyncHandler(async (req, res) => {
    const { title, image, link, cities, order, active } = req.body;

    if (!image || !String(image).trim()) {
        throw new ApiError(400, "Banner image is required");
    }

    const banner = await Banner.create({
        title: title?.trim() || "",
        image: String(image).trim(),
        link: link?.trim() || "",
        cities: Array.isArray(cities) ? cities.filter((id) => mongoose.Types.ObjectId.isValid(id)) : [],
        order: Number(order) || 0,
        active: active !== undefined ? Boolean(active) : true,
    });

    await banner.populate("cities", "name slug");

    return res.status(201).json(
        new ApiResponse(201, banner, "Banner created successfully")
    );
});

// @desc    Update a banner
// @route   PUT /api/v1/banners/:id
export const updateBanner = asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid banner ID");
    }

    const { title, image, link, cities, order, active } = req.body;
    const updates = {};
    if (title !== undefined) updates.title = String(title).trim();
    if (image !== undefined) updates.image = String(image).trim();
    if (link !== undefined) updates.link = String(link).trim();
    if (Array.isArray(cities)) {
        updates.cities = cities.filter((cid) => mongoose.Types.ObjectId.isValid(cid));
    }
    if (order !== undefined) updates.order = Number(order) || 0;
    if (active !== undefined) updates.active = Boolean(active);

    const banner = await Banner.findByIdAndUpdate(id, updates, { new: true })
        .populate("cities", "name slug");

    if (!banner) {
        throw new ApiError(404, "Banner not found");
    }

    return res.status(200).json(
        new ApiResponse(200, banner, "Banner updated successfully")
    );
});

// @desc    Delete a banner
// @route   DELETE /api/v1/banners/:id
export const deleteBanner = asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ApiError(400, "Invalid banner ID");
    }

    const banner = await Banner.findByIdAndDelete(id);
    if (!banner) {
        throw new ApiError(404, "Banner not found");
    }

    return res.status(200).json(
        new ApiResponse(200, null, "Banner deleted successfully")
    );
});
