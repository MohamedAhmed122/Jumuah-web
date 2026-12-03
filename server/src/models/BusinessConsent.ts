import mongoose, { Schema } from "mongoose";

/**
 * An owner's consent for a business listing. One document per request: a signing link that
 * was replaced is "cancelled"; a signed one is kept (and marked withdrawn) as the record.
 * Never served publicly: the signature and the signer's name are only for the admin panel.
 */
export interface BusinessConsentDocument {
  businessId: mongoose.Types.ObjectId;
  status: "pending" | "signed" | "cancelled" | "withdrawn";
  method?: "in_person" | "link";
  /** sha256 of the signing link's token; removed once the link is used or replaced. */
  tokenHash?: string;
  expiresAt?: Date;
  firstName?: string;
  lastName?: string;
  /** Optional contact number the signer gave. */
  phone?: string;
  /** PNG data URL. Kept in the database, not in the public uploads folder. */
  signature?: string;
  lang?: "en" | "ru" | "lt";
  version?: string;
  /** The exact text the owner agreed to. */
  textTitle?: string;
  textParagraphs?: string[];
  /** Business details the consent covered, at the moment of signing. */
  business?: { name: string; address?: string; city?: string; discountPercent?: number; promoCode?: string };
  signedAt?: Date;
  ip?: string;
  userAgent?: string;
  createdBy?: mongoose.Types.ObjectId;
  withdrawnAt?: Date;
  withdrawnBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const businessConsentSchema = new Schema<BusinessConsentDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "HalalPlace", required: true, index: true },
    status: { type: String, enum: ["pending", "signed", "cancelled", "withdrawn"], required: true },
    method: { type: String, enum: ["in_person", "link"] },
    tokenHash: { type: String, index: { unique: true, sparse: true } },
    expiresAt: Date,
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    phone: { type: String, trim: true },
    signature: String,
    lang: { type: String, enum: ["en", "ru", "lt"] },
    version: String,
    textTitle: String,
    textParagraphs: { type: [String], default: undefined },
    business: {
      type: new Schema({ name: String, address: String, city: String, discountPercent: Number, promoCode: String }, { _id: false }),
      default: undefined
    },
    signedAt: Date,
    ip: String,
    userAgent: String,
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    withdrawnAt: Date,
    withdrawnBy: { type: Schema.Types.ObjectId, ref: "AdminUser" }
  },
  { timestamps: true }
);

export const BusinessConsent = mongoose.model<BusinessConsentDocument>("BusinessConsent", businessConsentSchema);
