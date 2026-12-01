import { Setting } from "../models/setting.model.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// @desc    Get setting by key
// @route   GET /api/v1/settings/:key
// @access  Public
const getSettingByKey = asyncHandler(async (req, res) => {
    const { key } = req.params;
    let setting = await Setting.findOne({ key });
    
    // If setting doesn't exist, we can return a default or create it
    if (!setting) {
        if (key === "property_posting_charge") {
            setting = await Setting.create({ key, value: 0 });
        } else if (key === "legal_support_enabled") {
            setting = await Setting.create({ key, value: true });
        } else {
            throw new ApiError(404, "Setting not found");
        }
    }

    return res.status(200).json(
        new ApiResponse(200, setting, "Setting fetched successfully")
    );
});

// @desc    Create or Update setting by key
// @route   POST /api/v1/settings
// @access  Private (Admin)
const updateSetting = asyncHandler(async (req, res) => {
    const { key, value } = req.body;

    if (!key) {
        throw new ApiError(400, "Setting key is required");
    }

    if (value === undefined) {
        throw new ApiError(400, "Setting value is required");
    }

    let setting = await Setting.findOne({ key });
    if (setting) {
        setting.value = value;
        await setting.save();
    } else {
        setting = await Setting.create({ key, value });
    }

    return res.status(200).json(
        new ApiResponse(200, setting, "Setting updated successfully")
    );
});

export {
    getSettingByKey,
    updateSetting
};
