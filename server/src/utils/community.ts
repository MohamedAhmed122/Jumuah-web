import { z } from "zod";
import { langSchema, objectIdSchema } from "./validation.js";

export const MAX_COMMUNITY_MOSQUE_IDS = 20;

export function exactCaseInsensitiveRegex(value: string) {
  return new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}

export function communityMosqueFilter(mosqueIds: string[]) {
  return { $in: mosqueIds };
}

const mosqueIdsSchema = z.string().transform((value, context) => {
  const values = value.split(",").map((id) => id.trim());
  if (values.length === 0 || values.some((id) => id.length === 0)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "mosqueIds must be a non-empty comma-separated list" });
    return z.NEVER;
  }
  if (values.length > MAX_COMMUNITY_MOSQUE_IDS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: `mosqueIds cannot contain more than ${MAX_COMMUNITY_MOSQUE_IDS} IDs`
    });
    return z.NEVER;
  }
  for (const id of values) {
    if (!objectIdSchema.safeParse(id).success) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid mosque id: ${id}` });
      return z.NEVER;
    }
  }
  return [...new Set(values)];
});

export const communityFeedQuerySchema = z.object({
  mosqueId: objectIdSchema.optional(),
  mosqueIds: mosqueIdsSchema.optional(),
  lang: langSchema.optional(),
  deviceId: z.string().trim().min(1).optional()
}).superRefine((query, context) => {
  if (query.mosqueId && query.mosqueIds) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Provide either mosqueId or mosqueIds, not both" });
  }
  if (!query.mosqueId && !query.mosqueIds) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "mosqueId or mosqueIds is required" });
  }
}).transform((query) => ({
  mosqueIds: query.mosqueIds ?? [query.mosqueId as string],
  lang: query.lang,
  deviceId: query.deviceId
}));
