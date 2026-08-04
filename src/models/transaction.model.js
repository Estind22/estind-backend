import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
    {
        transactionId: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        razorpayPaymentId: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        customer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Customer",
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: ["Service Booking", "Property Booking", "Property Posting Fee"],
            required: true,
            index: true,
        },
        amount: {
            type: Number,
            required: true,
        },
        referenceId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            index: true,
        },
        referenceModel: {
            type: String,
            enum: ["ServiceOrder", "PropertyBooking", "Property"],
            required: true,
        },
        paymentStatus: {
            type: String,
            enum: ["Paid", "Failed", "Pending"],
            default: "Paid",
        },
    },
    { timestamps: true }
);

export const Transaction = mongoose.model("Transaction", transactionSchema);
