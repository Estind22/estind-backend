import mongoose from "mongoose";

const propertyBookingSchema = new mongoose.Schema(
    {
        bookingId: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        customer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Customer",
            required: [true, "Customer reference is required"],
            index: true,
        },
        property: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Property",
            required: [true, "Property reference is required"],
            index: true,
        },
        amount: {
            type: Number,
            required: true,
        },
        paymentStatus: {
            type: String,
            enum: ["Pending", "Paid", "Failed"],
            default: "Pending",
        },
        paymentDetails: {
            type: Object,
            default: {},
        },
    },
    { timestamps: true }
);

export const PropertyBooking = mongoose.model("PropertyBooking", propertyBookingSchema);
