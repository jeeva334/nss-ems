import { z } from "zod";

const MOBILE = /^[6-9][0-9]{9}$/;
const AADHAAR = /^[2-9][0-9]{11}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^[0-9]{6,18}$/;
const STATUTORY = /^[A-Z0-9/-]{4,30}$/;
const localToday = () => {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
};

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function normalizeAadhaar(value = "") {
  return value.replace(/[\s-]/g, "");
}

export function isValidAadhaar(value = "") {
  const normalized = normalizeAadhaar(value);
  if (!AADHAAR.test(normalized)) return false;
  let check = 0;
  [...normalized].reverse().forEach((digit, index) => {
    check = D[check][P[index % 8][Number(digit)]];
  });
  return check === 0;
}

const blankToNull = (value) => value == null || (typeof value === "string" && !value.trim()) ? null : value;
const optionalText = (max) => z.preprocess(blankToNull, z.string().trim().max(max).nullable());
const requiredName = (label) => z.string({ required_error: `Enter a ${label}.`, invalid_type_error: `Enter a ${label}.` })
  .trim().min(1, `Enter a ${label}.`).max(80, "Name must be 80 characters or fewer.");
const optionalAge = z.preprocess((value) => {
  const normalized = blankToNull(value);
  return normalized == null ? null : Number(normalized);
}, z.number().int().min(18, "Age must be at least 18.").max(100, "Enter a realistic age.").nullable());
const optionalDate = z.preprocess(blankToNull, z.string()
  .refine((value) => value <= localToday(), "Date of joining cannot be in the future.")
  .nullable());
const optionalId = z.preprocess(blankToNull, z.union([z.string(), z.number()]).nullable());
const optionalCategory = z.preprocess(blankToNull, z.enum(["Skilled", "Semi-Skilled", "Unskilled"]).nullable());
const optionalMobile = z.preprocess(blankToNull, z.string().nullable())
  .refine((value) => value == null || MOBILE.test(value.replace(/[\s()-]/g, "")), "Enter a valid 10-digit Indian mobile number.")
  .transform((value) => value == null ? null : value.replace(/[\s()-]/g, ""));
const optionalAadhaar = z.preprocess(blankToNull, z.string().nullable())
  .refine((value) => value == null || isValidAadhaar(value), "Enter 12 digits with a valid Aadhaar checksum.")
  .transform((value) => value == null ? null : normalizeAadhaar(value));
const optionalStatutory = (label) => z.preprocess(blankToNull, z.string().trim().max(30).nullable())
  .refine((value) => value == null || STATUTORY.test(value.toUpperCase()), `Enter a valid ${label} identifier.`)
  .transform((value) => value == null ? null : value.toUpperCase());
const optionalBankAccount = z.preprocess(blankToNull, z.string().trim().max(18).nullable())
  .refine((value) => value == null || ACCOUNT.test(value), "Enter 6 to 18 digits.");
const optionalIfsc = z.preprocess(blankToNull, z.string().trim().max(11).nullable())
  .refine((value) => value == null || IFSC.test(value.toUpperCase()), "Enter a valid IFSC code.")
  .transform((value) => value == null ? null : value.toUpperCase());
const baseFields = {
  first_name: optionalText(80),
  last_name: optionalText(80),
  age: optionalAge,
  designation: optionalText(150).refine((value) => value == null || value.length >= 2, "Enter at least 2 characters."),
  date_of_joining: optionalDate,
  client_id: optionalId,
  location: optionalText(150),
  worker_category: optionalCategory,
  supervisor_id: optionalId,
  mobile_number: optionalMobile,
  epfo_number: optionalStatutory("EPFO"),
  esic_number: optionalStatutory("ESIC"),
  bank_account_number: optionalBankAccount,
  ifsc_code: optionalIfsc,
  is_active: z.boolean().optional(),
};

function assignmentRules(value, context) {
  if (!value.client_id && value.location) {
    context.addIssue({ code: "custom", path: ["location"], message: "Select a client before assigning a location." });
  }
  if (!value.client_id && value.supervisor_id) {
    context.addIssue({ code: "custom", path: ["supervisor_id"], message: "Select a client before assigning a supervisor." });
  }
}

export const employeeCreateSchema = z.object({
  ...baseFields,
  first_name: requiredName("first name"),
  last_name: requiredName("last name"),
  aadhaar_number: optionalAadhaar,
}).superRefine(assignmentRules);

export const employeeUpdateSchema = z.object({
  ...baseFields,
  aadhaar_number: optionalAadhaar,
}).superRefine(assignmentRules);
