import { z } from "zod";
import { INDIAN_STATES_UTS } from "../constants/clientOptions.js";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PINCODE = /^[0-9]{6}$/;
const PHONE = /^[6-9][0-9]{9}$/;
const phoneDigits = (value) => value.replace(/[\s\-()]/g, "");
const optionalText = (limit) => z.string().trim().max(limit, `Use ${limit} characters or fewer.`).or(z.literal(""));
const referenceNo = optionalText(30).refine((value) => !value || /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(value), "Use 2-30 letters, digits, hyphens or underscores.");
const gstin = z.string().trim().transform((value) => value.toUpperCase())
  .refine((value) => value === "" || GSTIN.test(value), "Enter a valid 15-character GSTIN.");
const optionalEmail = z.string().trim().transform((value) => value.toLowerCase())
  .refine((value) => value === "" || z.string().email().safeParse(value).success, "Enter a valid email address.");
const optionalPhone = z.string().trim().refine((value) => !value || PHONE.test(phoneDigits(value)), "Enter a valid 10-digit Indian mobile number.")
  .transform((value) => value ? phoneDigits(value) : "");

export const createClientSchema = z.object({
  client_name: z.string().trim().min(2, "Enter the client name.").max(200),
  gstin,
  legal_name: z.string().trim().min(2, "Enter the registered legal name.").max(200),
  reference_no: referenceNo,
  address_line1: optionalText(500),
  address_line2: optionalText(500),
  location: optionalText(150),
  zone: z.string().trim().min(1, "Select a zone."),
  state: z.enum(INDIAN_STATES_UTS).or(z.literal("")),
  pincode: z.string().trim().refine((value) => value === "" || PINCODE.test(value), "Enter a 6-digit pincode."),
  email: optionalEmail,
  phone: z.string().trim().refine((value) => PHONE.test(phoneDigits(value)), "Enter a valid 10-digit Indian mobile number.")
    .transform(phoneDigits),
  is_active: z.boolean(),
  services: optionalText(2000),
});

export const editClientSchema = z.object({
  client_name: z.string().trim().min(2, "Enter the client name.").max(200),
  legal_name: optionalText(200),
  gstin,
  address_line1: optionalText(500),
  address_line2: optionalText(500),
  location: optionalText(150),
  zone: z.string().trim(),
  state: z.enum(INDIAN_STATES_UTS).or(z.literal("")),
  pincode: z.string().trim().refine((value) => value === "" || PINCODE.test(value), "Enter a 6-digit pincode."),
  email: optionalEmail,
  phone: optionalPhone,
  services: optionalText(2000),
  contact_name: optionalText(150),
});
