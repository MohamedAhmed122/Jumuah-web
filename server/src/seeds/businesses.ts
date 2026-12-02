// Demo service categories (Others tab) and Muslim-owned demo businesses.
// Idempotent: categories are matched by English name, businesses by name, so it can be re-run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { connectDb } from "../config/db.js";
import { env } from "../config/env.js";
import { BusinessCategory } from "../models/BusinessCategory.js";
import { HalalPlace } from "../models/HalalPlace.js";
import { upgradeBusinessCategories } from "../services/businessMaintenance.js";
import { legacyHours, type OpeningHours } from "../utils/business.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const photoDir = path.join(projectRoot, "photo", "services");
const uploadDir = path.join(projectRoot, "server", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

function seedImage(filename: string) {
  const source = path.join(photoDir, filename);
  if (!fs.existsSync(source)) throw new Error(`Seed image not found: ${source}`);
  const targetName = `demo-service-${filename}`;
  fs.copyFileSync(source, path.join(uploadDir, targetName));
  return `${env.publicUrl.replace(/\/$/, "")}/uploads/${targetName}`;
}

const categorySeeds = [
  { en: "Mechanic", ru: "Автомеханик", lt: "Automechanikas" },
  { en: "Car wash", ru: "Автомойка", lt: "Automobilių plovykla" },
  { en: "Barber", ru: "Барбер", lt: "Barberis" },
  { en: "Beauty salon (sisters)", ru: "Салон красоты для сестёр", lt: "Grožio salonas moterims" },
  { en: "Tailor", ru: "Портной", lt: "Siuvėjas" },
  { en: "Accountant", ru: "Бухгалтер", lt: "Buhalteris" },
  { en: "Lawyer", ru: "Юрист", lt: "Teisininkas" },
  { en: "Real estate", ru: "Недвижимость", lt: "Nekilnojamasis turtas" },
  { en: "Translator", ru: "Переводчик", lt: "Vertėjas" },
  { en: "Tutor", ru: "Репетитор", lt: "Korepetitorius" },
  { en: "Quran teacher", ru: "Учитель Корана", lt: "Korano mokytojas" },
  { en: "Plumber", ru: "Сантехник", lt: "Santechnikas" },
  { en: "Electrician", ru: "Электрик", lt: "Elektrikas" },
  { en: "Construction & repair", ru: "Строительство и ремонт", lt: "Statyba ir remontas" },
  { en: "Cleaning", ru: "Клининг", lt: "Valymo paslaugos" },
  { en: "Moving & delivery", ru: "Переезды и доставка", lt: "Perkraustymas ir pristatymas" },
  { en: "IT & web design", ru: "IT и веб-дизайн", lt: "IT ir svetainių kūrimas" },
  { en: "Photographer", ru: "Фотограф", lt: "Fotografas" },
  { en: "Hajj & Umrah travel", ru: "Хадж и умра", lt: "Hadžo ir umros kelionės" },
  { en: "Doctor & clinic", ru: "Врач и клиника", lt: "Gydytojas ir klinika" }
];

const weekdays = (open: string, close: string, saturday?: [string, string]): OpeningHours => ({
  monday: { open, close },
  tuesday: { open, close },
  wednesday: { open, close },
  thursday: { open, close },
  friday: { open, close },
  ...(saturday ? { saturday: { open: saturday[0], close: saturday[1] } } : {})
});

type Seed = {
  name: string;
  categories: string[];
  image: string;
  city: string;
  shop?: { address: string; lat: number; lng: number };
  serviceCities?: string[];
  serviceAll?: boolean;
  hours?: OpeningHours;
  website?: string;
  instagram?: string;
  promo?: [string, number];
  text: { en: string; ru: string; lt: string };
};

const businessSeeds: Seed[] = [
  {
    name: "Demo • Ali's Auto Service", categories: ["Mechanic", "Car wash"], image: "auto-service.jpg", city: "Vilnius",
    shop: { address: "Demo address, Savanorių pr. 120, Vilnius", lat: 54.6736, lng: 25.2449 }, hours: weekdays("08:00", "18:00", ["09:00", "14:00"]),
    promo: ["UMMAH10", 10],
    text: {
      en: "Car repairs, diagnostics, tyre changes and hand car wash. Free check-up before long trips.",
      ru: "Ремонт и диагностика автомобилей, шиномонтаж и ручная мойка. Бесплатный осмотр перед дальней поездкой.",
      lt: "Automobilių remontas, diagnostika, padangų keitimas ir rankinis plovimas. Nemokama apžiūra prieš ilgą kelionę."
    }
  },
  {
    name: "Demo • Sunnah Barber", categories: ["Barber"], image: "barber.jpg", city: "Kaunas",
    shop: { address: "Demo address, Laisvės al. 60, Kaunas", lat: 54.8979, lng: 23.9136 }, hours: { ...weekdays("10:00", "20:00", ["10:00", "18:00"]), sunday: { open: "12:00", close: "16:00" } },
    instagram: "https://instagram.com/demo.sunnahbarber", promo: ["FRIDAY5", 5],
    text: {
      en: "Classic cuts, fades and beard trims in line with the Sunnah. Closed during Jummah on Fridays.",
      ru: "Классические стрижки, фейды и оформление бороды по Сунне. По пятницам закрыто во время Джумы.",
      lt: "Klasikiniai kirpimai ir barzdos tvarkymas pagal Suną. Penktadieniais per Džumą uždaryta."
    }
  },
  {
    name: "Demo • Noor Beauty (sisters only)", categories: ["Beauty salon (sisters)"], image: "beauty.jpg", city: "Vilnius",
    shop: { address: "Demo address, Žirmūnų g. 70, Vilnius", lat: 54.7055, lng: 25.3011 }, hours: weekdays("10:00", "19:00", ["10:00", "16:00"]),
    text: {
      en: "A private, women-only salon: hair, henna, skincare and bridal preparation. Female staff only.",
      ru: "Закрытый салон только для женщин: волосы, хна, уход за кожей и подготовка невест. Только женский персонал.",
      lt: "Uždaras salonas tik moterims: plaukai, chna, odos priežiūra ir nuotakų paruošimas. Dirba tik moterys."
    }
  },
  {
    name: "Demo • Hamza Tailoring", categories: ["Tailor"], image: "tailor.jpg", city: "Vilnius",
    shop: { address: "Demo address, Kalvarijų g. 30, Vilnius", lat: 54.6951, lng: 25.2810 }, hours: weekdays("10:00", "18:00"),
    text: {
      en: "Thobes, abayas and suits made to measure, plus alterations and repairs.",
      ru: "Пошив тобов, абай и костюмов на заказ, а также подгонка и ремонт одежды.",
      lt: "Tobų, abajų ir kostiumų siuvimas pagal užsakymą, drabužių taisymas ir pritaikymas."
    }
  },
  {
    name: "Demo • Amanah Accounting", categories: ["Accountant"], image: "accounting.jpg", city: "Vilnius", serviceAll: true,
    hours: weekdays("09:00", "17:00"), website: "https://example.com/amanah-accounting",
    text: {
      en: "Bookkeeping, tax returns and company registration for small businesses. Online across Lithuania.",
      ru: "Бухгалтерия, налоговые декларации и регистрация компаний для малого бизнеса. Онлайн по всей Литве.",
      lt: "Buhalterinė apskaita, mokesčių deklaracijos ir įmonių registravimas smulkiam verslui. Nuotoliu visoje Lietuvoje."
    }
  },
  {
    name: "Demo • Adl Legal Advice", categories: ["Lawyer", "Translator"], image: "legal.jpg", city: "Vilnius",
    shop: { address: "Demo address, Gedimino pr. 20, Vilnius", lat: 54.6878, lng: 25.2765 }, hours: weekdays("09:00", "18:00"),
    text: {
      en: "Immigration, residence permits, family and business law. Consultations in English, Arabic and Russian.",
      ru: "Иммиграция, вид на жительство, семейное и корпоративное право. Консультации на английском, арабском и русском.",
      lt: "Imigracija, leidimai gyventi, šeimos ir verslo teisė. Konsultacijos anglų, arabų ir rusų kalbomis."
    }
  },
  {
    name: "Demo • Baltic Halal Homes", categories: ["Real estate"], image: "real-estate.jpg", city: "Vilnius", serviceCities: ["Vilnius", "Kaunas", "Klaipėda"],
    hours: weekdays("09:00", "18:00", ["10:00", "14:00"]),
    text: {
      en: "Renting and buying homes, with help finding riba-free (interest-free) options.",
      ru: "Аренда и покупка жилья, помощь в поиске вариантов без рибы (без процентов).",
      lt: "Būsto nuoma ir pirkimas, pagalba ieškant variantų be ribos (be palūkanų)."
    }
  },
  {
    name: "Demo • Bridge Translations", categories: ["Translator"], image: "translation.jpg", city: "Kaunas", serviceAll: true,
    website: "https://example.com/bridge-translations",
    text: {
      en: "Certified translations between Arabic, Lithuanian, English, Russian and Turkish. Documents done online.",
      ru: "Заверенные переводы: арабский, литовский, английский, русский и турецкий. Документы онлайн.",
      lt: "Patvirtinti vertimai: arabų, lietuvių, anglų, rusų ir turkų kalbos. Dokumentai nuotoliu."
    }
  },
  {
    name: "Demo • Iqra Tutoring", categories: ["Tutor", "Quran teacher"], image: "tutoring.jpg", city: "Vilnius", serviceCities: ["Vilnius", "Kaunas"],
    hours: { ...weekdays("15:00", "20:00"), saturday: { open: "10:00", close: "16:00" }, sunday: { open: "10:00", close: "16:00" } },
    promo: ["FIRSTFREE", 100],
    text: {
      en: "Maths, Lithuanian and English lessons for school children, plus Quran reading and Tajweed. First lesson free.",
      ru: "Математика, литовский и английский для школьников, а также чтение Корана и таджвид. Первый урок бесплатно.",
      lt: "Matematikos, lietuvių ir anglų kalbų pamokos moksleiviams, Korano skaitymas ir tadžvidas. Pirmoji pamoka nemokama."
    }
  },
  {
    name: "Demo • Fix-It Yusuf", categories: ["Plumber", "Electrician", "Construction & repair"], image: "home-repair.jpg", city: "Vilnius", serviceCities: ["Vilnius", "Trakai"],
    hours: weekdays("08:00", "19:00", ["09:00", "15:00"]),
    text: {
      en: "Plumbing, electrical work and small renovations. Emergency call-outs in Vilnius.",
      ru: "Сантехника, электрика и небольшой ремонт. Срочные вызовы по Вильнюсу.",
      lt: "Santechnika, elektros darbai ir smulkus remontas. Skubūs iškvietimai Vilniuje."
    }
  },
  {
    name: "Demo • Taharah Cleaning", categories: ["Cleaning"], image: "cleaning.jpg", city: "Vilnius", serviceCities: ["Vilnius"],
    hours: weekdays("08:00", "18:00", ["09:00", "14:00"]), promo: ["CLEAN15", 15],
    text: {
      en: "Home, office and post-renovation cleaning with eco-friendly products. Mosque cleaning at a discount.",
      ru: "Уборка квартир, офисов и после ремонта экологичными средствами. Скидка на уборку мечетей.",
      lt: "Namų, biurų ir po remonto valymas ekologiškomis priemonėmis. Mečečių valymui taikoma nuolaida."
    }
  },
  {
    name: "Demo • Hijrah Movers", categories: ["Moving & delivery"], image: "moving.jpg", city: "Kaunas", serviceAll: true,
    hours: weekdays("08:00", "20:00", ["09:00", "17:00"]),
    text: {
      en: "House and office moves, furniture delivery and small loads anywhere in Lithuania.",
      ru: "Квартирные и офисные переезды, доставка мебели и небольших грузов по всей Литве.",
      lt: "Butų ir biurų perkraustymas, baldų ir nedidelių krovinių pristatymas visoje Lietuvoje."
    }
  },
  {
    name: "Demo • Ummah Digital", categories: ["IT & web design", "Photographer"], image: "it-web.jpg", city: "Vilnius", serviceAll: true,
    website: "https://example.com/ummah-digital", instagram: "https://instagram.com/demo.ummahdigital", hours: weekdays("09:00", "18:00"),
    text: {
      en: "Websites, online shops, social media and product photos for small businesses.",
      ru: "Сайты, интернет-магазины, соцсети и предметная съёмка для малого бизнеса.",
      lt: "Svetainės, el. parduotuvės, socialiniai tinklai ir produktų fotografija smulkiam verslui."
    }
  },
  {
    name: "Demo • Lens of Light Photography", categories: ["Photographer"], image: "photography.jpg", city: "Kaunas", serviceCities: ["Kaunas", "Vilnius"],
    instagram: "https://instagram.com/demo.lensoflight",
    text: {
      en: "Nikah and walima photography, family portraits and events. Female photographer available for sisters.",
      ru: "Фотосъёмка никяха и валимы, семейные портреты и мероприятия. Для сестёр есть фотограф-женщина.",
      lt: "Nikacho ir valimos fotografija, šeimos portretai ir renginiai. Seserims gali fotografuoti moteris."
    }
  },
  {
    name: "Demo • Labbaik Travel", categories: ["Hajj & Umrah travel"], image: "travel.jpg", city: "Vilnius",
    shop: { address: "Demo address, Vilniaus g. 15, Vilnius", lat: 54.6845, lng: 25.2810 }, hours: weekdays("10:00", "18:00", ["10:00", "14:00"]),
    website: "https://example.com/labbaik-travel",
    text: {
      en: "Umrah packages all year and Hajj registration help, with group departures from Vilnius.",
      ru: "Пакеты умры круглый год и помощь с регистрацией на хадж, групповые вылеты из Вильнюса.",
      lt: "Umros kelionės ištisus metus ir pagalba registruojantis į hadžą, grupiniai skrydžiai iš Vilniaus."
    }
  }
];

await connectDb();
await upgradeBusinessCategories();

const categoryIds = new Map<string, mongoose.Types.ObjectId>();
for (const [index, name] of categorySeeds.entries()) {
  const category = await BusinessCategory.findOneAndUpdate(
    { section: "other", "name.en": name.en },
    { $setOnInsert: { name, section: "other", sortOrder: index, isActive: true } },
    { upsert: true, new: true }
  );
  categoryIds.set(name.en, category._id);
}

for (const [index, seed] of businessSeeds.entries()) {
  const ids = seed.categories.map((name) => {
    const id = categoryIds.get(name);
    if (!id) throw new Error(`Unknown seed category: ${name}`);
    return id;
  });
  const phone = `+370 600 ${String(14000 + index).padStart(5, "0")}`;
  const set: Record<string, unknown> = {
    name: seed.name,
    categoryIds: ids,
    image: seedImage(seed.image),
    locationType: seed.shop ? "shop" : "mobile",
    phone,
    whatsapp: phone,
    descriptionHtml: { en: `<p>${seed.text.en}</p>`, ru: `<p>${seed.text.ru}</p>`, lt: `<p>${seed.text.lt}</p>` },
    country: "Lithuania",
    city: seed.city,
    isActive: true,
    sortOrder: 300 + index,
    ...(seed.shop ?? {}),
    ...(seed.serviceCities ? { serviceCities: seed.serviceCities } : {}),
    ...(seed.serviceAll ? { serviceAllLithuania: true } : {}),
    ...(seed.hours ? { openingHours: seed.hours, hours: legacyHours(seed.hours) } : {}),
    ...(seed.website ? { website: seed.website } : {}),
    ...(seed.instagram ? { instagram: seed.instagram } : {}),
    ...(seed.promo ? { promoCode: seed.promo[0], discountPercent: seed.promo[1] } : {})
  };
  await HalalPlace.updateOne({ name: seed.name }, { $set: set }, { upsert: true, runValidators: true });
}

console.log(`Business demo ready: ${categorySeeds.length} service categories, ${businessSeeds.length} businesses.`);
await mongoose.disconnect();
