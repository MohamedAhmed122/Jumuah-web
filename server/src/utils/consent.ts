import crypto from "node:crypto";
type Lang = "en" | "ru" | "lt";

/**
 * Owner consent for business listings.
 *
 * A business created in the admin panel starts with `consentStatus: "pending"` and stays out
 * of the app until its owner signs. Businesses that existed before consent was introduced
 * (and CSV imports and seeds) have no status and stay visible; that is deliberate.
 */
export type ConsentStatus = "pending" | "signed" | "withdrawn";

/** Bump when the consent wording changes; each signed record keeps the version it was shown. */
export const CONSENT_VERSION = "2026-12-03b";

/** Days a signing link stays valid. */
export const CONSENT_LINK_DAYS = 30;

/** Largest signature image accepted, as a base64 PNG data URL. */
export const MAX_SIGNATURE_LENGTH = 500_000;

/** MongoDB condition for businesses the app may show: a missing status (older businesses) counts as visible. */
export function consentVisibleCondition() {
  return { consentStatus: { $nin: ["pending", "withdrawn"] } };
}

/** Same rule as `consentVisibleCondition`, for one business. */
export function isConsentVisible(status: ConsentStatus | null | undefined) {
  return status !== "pending" && status !== "withdrawn";
}

export function newConsentToken() {
  return crypto.randomBytes(32).toString("base64url");
}

/** Links are stored only as a hash, so a database copy can't be used to sign. */
export function hashConsentToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function isSignatureDataUrl(value: string) {
  return /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value) && value.length <= MAX_SIGNATURE_LENGTH;
}

/** What the owner agrees to be shown; snapshotted into the signed record. */
export type ConsentBusiness = {
  name: string;
  address?: string;
  city?: string;
  discountPercent?: number;
  promoCode?: string;
};

const appName = "Muslim Community Lithuania";

const wording: Record<Lang, {
  title: string;
  owner: (business: string) => string;
  listing: string;
  offer: (offer: string) => string;
  discount: (percent: number) => string;
  promo: (code: string) => string;
  accurate: string;
  withdraw: string;
  data: string;
  agree: string;
}> = {
  en: {
    title: `Consent to be listed in the ${appName} app`,
    owner: (business) => `I confirm that I own ${business}, or that I am authorised to act for it.`,
    listing: `I agree that this business is listed free of charge in the ${appName} mobile app, and that the app may show its name, category, address and location on a map, opening hours, contact details, description and the photos I have provided or approved.`,
    offer: (offer) => `I agree to give app users this offer: ${offer}. I will tell the app team before I change or stop it.`,
    discount: (percent) => `${percent}% off`,
    promo: (code) => `promo code ${code}`,
    accurate: "I confirm that the information I have provided is accurate, and that I have the right to share the photos I have provided.",
    withdraw: "I can withdraw this consent at any time by contacting the app team. The business will then be removed from the app.",
    data: "My name, surname, signature and phone number (if I give one) are kept only as a record of this consent.",
    agree: "I have read and agree to the above."
  },
  ru: {
    title: `Согласие на размещение в приложении ${appName}`,
    owner: (business) => `Я подтверждаю, что являюсь владельцем ${business} или имею право действовать от его имени.`,
    listing: `Я согласен(-на), что этот бизнес бесплатно размещается в мобильном приложении ${appName}, и приложение может показывать его название, категорию, адрес и место на карте, часы работы, контакты, описание и фотографии, которые я предоставил(-а) или одобрил(-а).`,
    offer: (offer) => `Я согласен(-на) предоставлять пользователям приложения это предложение: ${offer}. Я сообщу команде приложения, прежде чем изменить или прекратить его.`,
    discount: (percent) => `скидка ${percent}%`,
    promo: (code) => `промокод ${code}`,
    accurate: "Я подтверждаю, что предоставленная мной информация верна и что у меня есть право передавать предоставленные фотографии.",
    withdraw: "Я могу в любое время отозвать это согласие, связавшись с командой приложения. После этого бизнес будет удалён из приложения.",
    data: "Мои имя, фамилия, подпись и номер телефона (если я его указал(-а)) хранятся только как подтверждение этого согласия.",
    agree: "Я прочитал(-а) и согласен(-на) с вышеизложенным."
  },
  lt: {
    title: `Sutikimas būti įtrauktam į programėlę „${appName}“`,
    owner: (business) => `Patvirtinu, kad esu ${business} savininkas (-ė) arba turiu teisę veikti jo vardu.`,
    listing: `Sutinku, kad šis verslas būtų nemokamai įtrauktas į mobiliąją programėlę „${appName}“ ir kad programėlėje būtų rodomas jo pavadinimas, kategorija, adresas ir vieta žemėlapyje, darbo laikas, kontaktai, aprašymas ir mano pateiktos ar patvirtintos nuotraukos.`,
    offer: (offer) => `Sutinku programėlės naudotojams taikyti šį pasiūlymą: ${offer}. Prieš jį keisdamas (-a) ar nutraukdamas (-a), informuosiu programėlės komandą.`,
    discount: (percent) => `${percent}% nuolaida`,
    promo: (code) => `nuolaidos kodas ${code}`,
    accurate: "Patvirtinu, kad mano pateikta informacija yra teisinga ir kad turiu teisę dalintis pateiktomis nuotraukomis.",
    withdraw: "Šį sutikimą galiu bet kada atšaukti susisiekęs (-usi) su programėlės komanda. Tada verslas bus pašalintas iš programėlės.",
    data: "Mano vardas, pavardė, parašas ir telefono numeris (jei jį nurodau) saugomi tik kaip šio sutikimo įrodymas.",
    agree: "Perskaičiau ir sutinku su tuo, kas išdėstyta aukščiau."
  }
};

/** The exact consent text, built from the business at the time it is shown. */
export function consentText(business: ConsentBusiness, lang: Lang) {
  const words = wording[lang];
  const where = business.address || business.city;
  const label = where ? `"${business.name}" (${where})` : `"${business.name}"`;
  const offers = [
    business.discountPercent ? words.discount(business.discountPercent) : "",
    business.promoCode ? words.promo(business.promoCode) : ""
  ].filter(Boolean);
  return {
    version: CONSENT_VERSION,
    title: words.title,
    paragraphs: [
      words.owner(label),
      words.listing,
      ...(offers.length ? [words.offer(offers.join(", "))] : []),
      words.accurate,
      words.withdraw,
      words.data
    ],
    agree: words.agree
  };
}
