import { Transaction } from "../models/transaction.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import mongoose from "mongoose";

// @desc    Get all transactions (Admin only)
// @route   GET /api/v1/transactions
// @access  Private (Admin)
const getAllTransactions = asyncHandler(async (req, res) => {
    const { page = 1, limit = 50, search = "", type = "" } = req.query;

    const query = {};

    if (type) {
        query.type = type;
    }

    if (search) {
        query.$or = [
            { transactionId: { $regex: search, $options: "i" } },
            { razorpayPaymentId: { $regex: search, $options: "i" } }
        ];
    }

    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skipNum = (pageNum - 1) * limitNum;

    const totalTransactions = await Transaction.countDocuments(query);
    const transactions = await Transaction.find(query)
        .populate([
            { path: "customer", select: "name phone email" }
        ])
        .sort({ createdAt: -1 })
        .skip(skipNum)
        .limit(limitNum);

    const populatedTransactions = [];
    for (const txn of transactions) {
        const txnObj = txn.toObject();
        try {
            if (txn.referenceId && txn.referenceModel) {
                const model = mongoose.model(txn.referenceModel);
                let refData = null;
                if (txn.referenceModel === "Property") {
                    refData = await model.findById(txn.referenceId).populate([
                        { path: "city", select: "name" },
                        { path: "locality", select: "name" }
                    ]);
                } else if (txn.referenceModel === "PropertyBooking") {
                    refData = await model.findById(txn.referenceId).populate([
                        { path: "property", select: "title price slug images" }
                    ]);
                } else if (txn.referenceModel === "ServiceOrder") {
                    refData = await model.findById(txn.referenceId).populate([
                        { path: "items.service", select: "name" }
                    ]);
                } else {
                    refData = await model.findById(txn.referenceId);
                }
                txnObj.referenceData = refData ? refData.toObject() : null;
            }
        } catch (err) {
            console.error("Error populating dynamic reference for transaction:", err);
        }
        populatedTransactions.push(txnObj);
    }

    return res.status(200).json(
        new ApiResponse(200, {
            transactions: populatedTransactions,
            pagination: {
                total: totalTransactions,
                page: pageNum,
                limit: limitNum,
                pages: Math.ceil(totalTransactions / limitNum)
            }
        }, "Transactions fetched successfully")
    );
});

export {
    getAllTransactions
};
