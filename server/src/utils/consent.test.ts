import assert from "node:assert/strict";
import test from "node:test";
import { consentText, consentVisibleCondition, hashConsentToken, isConsentVisible, isSignatureDataUrl, MAX_SIGNATURE_LENGTH, newConsentToken } from "./consent.js";

test("only pending and withdrawn businesses are hidden; older ones without a status stay visible", () => {
  assert.equal(isConsentVisible(undefined), true);
  assert.equal(isConsentVisible(null), true);
  assert.equal(isConsentVisible("signed"), true);
  assert.equal(isConsentVisible("pending"), false);
  assert.equal(isConsentVisible("withdrawn"), false);
  assert.deepEqual(consentVisibleCondition(), { consentStatus: { $nin: ["pending", "withdrawn"] } });
});

test("signing links are random and stored only as a hash", () => {
  const token = newConsentToken();
  assert.notEqual(token, newConsentToken());
  assert.ok(token.length >= 40);
  assert.equal(hashConsentToken(token), hashConsentToken(token));
  assert.notEqual(hashConsentToken(token), token);
});

test("accepts only reasonably sized PNG signatures", () => {
  assert.equal(isSignatureDataUrl("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isSignatureDataUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSignatureDataUrl("https://example.com/sign.png"), false);
  assert.equal(isSignatureDataUrl(`data:image/png;base64,${"A".repeat(MAX_SIGNATURE_LENGTH)}`), false);
});

test("the consent text names the business and states its offer only when there is one", () => {
  const plain = consentText({ name: "Kebab House", address: "Gedimino pr. 1, Vilnius" }, "en");
  assert.match(plain.paragraphs[0], /"Kebab House" \(Gedimino pr\. 1, Vilnius\)/);
  assert.equal(plain.paragraphs.some((paragraph) => /offer/.test(paragraph)), false);

  const withOffer = consentText({ name: "Kebab House", city: "Kaunas", discountPercent: 10, promoCode: "SALAM" }, "en");
  assert.match(withOffer.paragraphs[0], /\(Kaunas\)/);
  assert.ok(withOffer.paragraphs.some((paragraph) => paragraph.includes("10% off, promo code SALAM")));

  for (const lang of ["ru", "lt"] as const) {
    const text = consentText({ name: "Kebab House", discountPercent: 5 }, lang);
    assert.equal(text.paragraphs.length, withOffer.paragraphs.length, `${lang} has the same sections`);
    assert.ok(text.paragraphs[0].includes("Kebab House"));
  }
});

test("the phone number is optional, and checked only when given", async () => {
  const { consentSignSchema } = await import("../services/businessConsent.js");
  const base = { firstName: "Ali", lastName: "Hassan", signature: "data:image/png;base64,iVBORw0KGgo=", lang: "en", agree: true, shown: { version: "v", paragraphs: [], agree: "a" } };
  assert.equal(consentSignSchema.safeParse(base).success, true, "no phone");
  assert.equal(consentSignSchema.safeParse({ ...base, phone: "" }).success, true, "empty phone");
  assert.equal(consentSignSchema.parse({ ...base, phone: " +370 600 12345 " }).phone, "+370 600 12345");
  assert.equal(consentSignSchema.safeParse({ ...base, phone: "(8-5) 212 3456" }).success, true);
  assert.equal(consentSignSchema.safeParse({ ...base, phone: "call me" }).success, false);
  assert.equal(consentSignSchema.safeParse({ ...base, phone: "12" }).success, false);
});
