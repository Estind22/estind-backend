// src/services/otp.service.js
import crypto from "crypto";
import axios from "axios";
import { ApiError } from "../utils/ApiError.js";

const DEFAULT_TEMPLATE =
  "Dear User, your OTP to login on Estind is {#var#}. It is valid for {#mins#} minutes. Please do not share it with anyone.";

/**
 * Generate a cryptographically random 6-digit numeric OTP.
 */
export const generateOtpCode = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

/**
 * Send an OTP SMS via MySMSMantra (api.mylogin.co.in).
 * Falls back to console logging when OTP_MOCK_MODE=true.
 */
export const sendSmsMantraOtp = async ({ phone, otp, expiryMinutes = 5 }) => {
  if (process.env.OTP_MOCK_MODE === "true") {
    console.log(`[OTP_MOCK_MODE] OTP for ${phone}: ${otp}`);
    return { mocked: true };
  }

  const apiKey = process.env.MY_SMSMANTRA_API_KEY;
  const clientId = process.env.MY_SMSMANTRA_CLIENT_ID;
  const senderId = process.env.MY_SMSMANTRA_SENDER_ID;

  if (!apiKey || !clientId || !senderId) {
    throw new ApiError(
      500,
      "SMS provider credentials are not configured on the server"
    );
  }

  const template = process.env.MY_SMSMANTRA_OTP_TEMPLATE || DEFAULT_TEMPLATE;
  const message = template
    .replace(/\\n/g, "\n")
    .replace("{#var#}", otp)
    .replace("{#mins#}", String(expiryMinutes));

  let response;
  try {
    response = await axios.get("https://api.mylogin.co.in/api/v2/SendSMS", {
      params: {
        ApiKey: apiKey,
        ClientId: clientId,
        SenderId: senderId,
        Message: message,
        MobileNumbers: phone,
      },
      timeout: 10000,
    });
  } catch (err) {
    console.error("MySMSMantra request failed:", err?.response?.data || err.message);
    throw new ApiError(502, "Failed to send OTP via SMS provider");
  }

  const firstResult = response?.data?.Data?.[0];
  if (!firstResult) {
    console.error("MySMSMantra unexpected response:", response?.data);
    throw new ApiError(502, "Could not send OTP. Please try again.");
  }

  return firstResult;
};
