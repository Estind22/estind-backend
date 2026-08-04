import { Transaction } from "../models/transaction.model.js";

export const createTransactionRecord = async ({
    razorpayPaymentId,
    customer,
    type,
    amount,
    referenceId,
    referenceModel,
    paymentStatus = "Paid"
}) => {
    try {
        if (!razorpayPaymentId) return null;
        
        // Ensure uniqueness by checking if a transaction with this payment ID already exists
        const exists = await Transaction.findOne({ razorpayPaymentId });
        if (exists) return exists;

        const rand = Math.floor(1000000 + Math.random() * 9000000);
        const transactionId = `TXN-${rand}`;

        return await Transaction.create({
            transactionId,
            razorpayPaymentId,
            customer,
            type,
            amount,
            referenceId,
            referenceModel,
            paymentStatus
        });
    } catch (error) {
        console.error("Failed to create transaction record:", error);
        return null;
    }
};
