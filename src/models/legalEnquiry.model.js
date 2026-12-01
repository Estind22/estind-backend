import mongoose from "mongoose";

const { Schema } = mongoose;

const legalEnquirySchema = new Schema(
    {
        customer: {
            type: Schema.Types.ObjectId,
            ref: "Customer",
            required: [true, "Customer reference is required"],
            index: true,
        },
        serviceTitle: {
            type: String,
            required: [true, "Legal service title is required"],
            trim: true,
        },
        serviceSlug: {
            type: String,
            default: "",
            trim: true,
            index: true,
        },
        cityName: {
            type: String,
            default: "",
            trim: true,
        },
        propertyAddress: {
            type: String,
            default: "",
            trim: true,
        },
        notes: {
            type: String,
            default: "",
            trim: true,
        },
        status: {
            type: String,
            enum: ["New", "In Progress", "Completed", "Cancelled"],
            default: "New",
            index: true,
        },
        adminNotes: {
            type: String,
            default: "",
            trim: true,
        },
        documentUrl: {
            type: String,
            default: "",
            trim: true,
        },
        documentName: {
            type: String,
            default: "",
            trim: true,
        },
        uploadedBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        uploadedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

export const LegalEnquiry = mongoose.model("LegalEnquiry", legalEnquirySchema);
