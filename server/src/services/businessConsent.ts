import mongoose from "mongoose";
import { z } from "zod";
import { BusinessConsent, type BusinessConsentDocument } from "../models/BusinessConsent.js";
import { HalalPlace, type HalalPlaceDocument } from "../models/HalalPlace.js";
import { consentText, isSignatureDataUrl, type ConsentBusiness } from "../utils/consent.js";
import { HttpError } from "../utils/http.js";
import { langSchema } from "../utils/validation.js";

/** Body for signing, both in person (admin panel) and through a link (public page). */
export const consentSignSchema = z.object({
  firstName: z.string().trim().min(1, "Enter the first name").max(80),
  lastName: z.string().trim().min(1, "Enter the surname").max(80),
  /** Optional, e.g. +370 600 00000. */
  phone: z.string().trim().max(30).regex(/^\+?[\d\s()-]{6,}$/, "Enter a valid phone number, e.g. +370 600 00000").optional().or(z.literal("")),
  signature: z.string().refine(isSignatureDataUrl, "Please sign in the box"),
  lang: langSchema.default("en"),
  agree: z.literal(true, { errorMap: () => ({ message: "Tick the box to agree" }) }),
  /** The text the signer actually read; must still match the business at signing time. */
  shown: z.object({ version: z.string().max(40), paragraphs: z.array(z.string().max(2000)).max(20), agree: z.string().max(500) })
});

export function consentBusiness(place: Pick<HalalPlaceDocument, "name" | "address" | "city" | "discountPercent" | "promoCode">): ConsentBusiness {
  return {
    name: place.name,
    address: place.address || undefined,
    city: place.city || undefined,
    discountPercent: place.discountPercent || undefined,
    promoCode: place.promoCode || undefined
  };
}

type SignInput = {
  place: mongoose.Document & HalalPlaceDocument;
  body: z.infer<typeof consentSignSchema>;
  method: "in_person" | "link";
  /** The pending link being used; omitted when signing in person. */
  link?: mongoose.Document & BusinessConsentDocument;
  ip?: string;
  userAgent?: string;
  adminId?: string;
};

/** Records a signed consent and makes the business visible in the app. */
export async function signConsent({ place, body, method, link, ip, userAgent, adminId }: SignInput) {
  const business = consentBusiness(place);
  const text = consentText(business, body.lang);
  const same = body.shown.version === text.version && body.shown.agree === text.agree
    && body.shown.paragraphs.length === text.paragraphs.length && body.shown.paragraphs.every((paragraph, index) => paragraph === text.paragraphs[index]);
  if (!same) {
    throw new HttpError(409, "The business details changed while the text was open. Please read the updated text and sign again.", "CONSENT_TEXT_CHANGED");
  }
  const signed = {
    status: "signed" as const,
    method,
    firstName: body.firstName,
    lastName: body.lastName,
    phone: body.phone || undefined,
    signature: body.signature,
    lang: body.lang,
    version: text.version,
    textTitle: text.title,
    textParagraphs: [...text.paragraphs, text.agree],
    business,
    signedAt: new Date(),
    ip,
    userAgent: userAgent?.slice(0, 300)
  };
  let record;
  if (link) {
    // Claim the link atomically, so two submissions can't both sign it.
    record = await BusinessConsent.findOneAndUpdate(
      { _id: link._id, status: "pending" },
      { $set: signed, $unset: { tokenHash: 1, expiresAt: 1 } },
      { new: true }
    );
    if (!record) return null;
  } else {
    record = await BusinessConsent.create({ ...signed, businessId: place._id, createdBy: adminId });
  }
  // Any other open link for this business is no longer needed.
  await BusinessConsent.updateMany(
    { businessId: place._id, status: "pending", _id: { $ne: record._id } },
    { $set: { status: "cancelled" }, $unset: { tokenHash: 1, expiresAt: 1 } }
  );
  await HalalPlace.updateOne({ _id: place._id }, { $set: { consentStatus: "signed" } });
  return record;
}

/** Admin view of a consent record: never includes the token hash. */
export function consentRecordJson(record: mongoose.Document & BusinessConsentDocument, includeSignature: boolean) {
  const { _id, __v, tokenHash: _token, signature, ...rest } = record.toObject() as Record<string, unknown>;
  return { id: String(_id), ...rest, ...(includeSignature && signature ? { signature } : {}) };
}
