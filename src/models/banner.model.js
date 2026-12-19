import mongoose from "mongoose";

const bannerSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            trim: true,
            default: "",
        },
        image: {
            type: String,
            required: [true, "Banner image is required"],
            trim: true,
        },
        link: {
            type: String,
            trim: true,
            default: "",
        },
        cities: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "City",
            },
        ],
        order: {
            type: Number,
            default: 0,
        },
        active: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

export const Banner = mongoose.model("Banner", bannerSchema);
