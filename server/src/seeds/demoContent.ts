import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { connectDb } from "../config/db.js";
import { env } from "../config/env.js";
import { Announcement } from "../models/Announcement.js";
import { Event } from "../models/Event.js";
import { EventAttendance } from "../models/EventAttendance.js";
import { HalalPlace } from "../models/HalalPlace.js";
import { BusinessCategory } from "../models/BusinessCategory.js";
import { upgradeBusinessCategories } from "../services/businessMaintenance.js";
import { Mosque } from "../models/Mosque.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const photoDir = path.join(projectRoot, "photo");
const uploadDir = path.join(projectRoot, "server", "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

function seedImage(filename: string) {
  const source = path.join(photoDir, filename);
  if (!fs.existsSync(source)) throw new Error(`Seed image not found: ${source}`);
  const targetName = `demo-${filename}`;
  fs.copyFileSync(source, path.join(uploadDir, targetName));
  return `${env.publicUrl.replace(/\/$/, "")}/uploads/${targetName}`;
}

const demoCalendarStart = new Date();
demoCalendarStart.setDate(demoCalendarStart.getDate() + 1);
demoCalendarStart.setHours(0, 0, 0, 0);

function futureDate(days: number, hour = 18) {
  const date = new Date(demoCalendarStart);
  const offset = ((Math.trunc(days) - 1) % 7 + 7) % 7;
  const wholeHour = Math.floor(hour);
  const minutes = Math.round((hour - wholeHour) * 60);
  date.setDate(demoCalendarStart.getDate() + offset);
  date.setHours(wholeHour, minutes, 0, 0);
  return date;
}

await connectDb();

const mosqueSeeds = [
  {
    name: "Demo • Vilnius Islamic Centre",
    city: "Vilnius",
    address: "Konstitucijos pr. 00, Vilnius",
    phone: "+370 600 11001",
    hours: "08:00-22:00",
    image: seedImage("mosque3.jpg"),
    descriptionHtml: "<p>A welcoming demo community centre offering daily prayers, Quran learning, family programmes and youth activities in Vilnius.</p>",
    lat: 54.6948,
    lng: 25.2768,
    iqamaOffsets: { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15 },
    jummahSchedule: { allFridays: true, times: ["13:15", "14:15", "15:00"] },
    isActive: true,
    sortOrder: 10
  },
  {
    name: "Demo • Kaunas Muslim Community Centre",
    city: "Kaunas",
    address: "Laisvės al. 00, Kaunas",
    phone: "+370 600 11002",
    hours: "08:30-21:30",
    image: seedImage("mosque4.jpg"),
    descriptionHtml: "<p>A family-focused demo mosque in Kaunas with prayer facilities, weekend classes and regular community gatherings.</p>",
    lat: 54.8985,
    lng: 23.9036,
    iqamaOffsets: { fajr: 20, dhuhr: 15, asr: 15, maghrib: 8, isha: 15 },
    jummahSchedule: { allFridays: true, times: ["13:30", "14:30"] },
    isActive: true,
    sortOrder: 20
  },
  {
    name: "Demo • Klaipėda Prayer House",
    city: "Klaipėda",
    address: "Taikos pr. 00, Klaipėda",
    phone: "+370 600 11003",
    hours: "09:00-21:00",
    image: seedImage("mosque2.jpg"),
    descriptionHtml: "<p>A peaceful demo prayer space serving Muslims in Klaipėda with daily salah, Friday prayer and newcomer support.</p>",
    lat: 55.7033,
    lng: 21.1443,
    iqamaOffsets: { fajr: 15, dhuhr: 15, asr: 15, maghrib: 10, isha: 15 },
    jummahSchedule: { allFridays: true, times: ["13:30", "14:30"] },
    isActive: true,
    sortOrder: 30
  },
  {
    name: "Demo • Šiauliai Islamic Community Hall",
    city: "Šiauliai",
    address: "Vilniaus g. 00, Šiauliai",
    phone: "+370 600 11004",
    hours: "09:00-21:00",
    image: seedImage("mosque5.jpg"),
    descriptionHtml: "<p>A friendly demo community hall providing congregational prayer, Islamic education and shared meals in Šiauliai.</p>",
    lat: 55.9349,
    lng: 23.3137,
    iqamaOffsets: { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15 },
    jummahSchedule: { allFridays: true, times: ["13:30"] },
    isActive: true,
    sortOrder: 40
  },
  {
    name: "Demo • Panevėžys Muslim Centre",
    city: "Panevėžys",
    address: "Respublikos g. 00, Panevėžys",
    phone: "+370 600 11005",
    hours: "09:00-21:30",
    image: seedImage("mosque12.jpg"),
    descriptionHtml: "<p>A warm demo centre for worship, study circles and community support in Panevėžys.</p>",
    lat: 55.7348,
    lng: 24.3575,
    iqamaOffsets: { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15 },
    jummahSchedule: { allFridays: true, times: ["13:45", "14:45"] },
    isActive: true,
    sortOrder: 50
  }
] as const;

for (const mosque of mosqueSeeds) {
  await Mosque.updateOne({ name: mosque.name }, { $set: mosque }, { upsert: true });
}

const mosques = await Mosque.find({ name: { $in: mosqueSeeds.map((mosque) => mosque.name) } });
const mosqueByName = new Map(mosques.map((mosque) => [mosque.name, mosque]));
const mosqueId = (name: string) => {
  const mosque = mosqueByName.get(name);
  if (!mosque) throw new Error(`Seed mosque was not created: ${name}`);
  return mosque._id;
};

const islamoCentras = await Mosque.findOne({ name: /^islamo centras$/i })
  ?? mosqueByName.get(mosqueSeeds[0].name);
if (!islamoCentras) throw new Error("Islamo centras or the demo Vilnius Islamic Centre was not found");

const vilnius = mosqueSeeds[0].name;
const kaunas = mosqueSeeds[1].name;
const klaipeda = mosqueSeeds[2].name;
const siauliai = mosqueSeeds[3].name;
const panevezys = mosqueSeeds[4].name;

const announcementSeeds = [
  {
    title: { en: "Friday family gathering", ru: "Пятничная семейная встреча", lt: "Penktadienio šeimų susitikimas" },
    image: seedImage("Mosque20.jpg"),
    descriptionHtml: {
      en: "<p>Join our community after the second Jummah prayer for a shared meal, a short reminder and activities for children. Families and newcomers are warmly welcome.</p>",
      ru: "<p>Присоединяйтесь к общине после второго пятничного намаза: общий обед, короткое напоминание и занятия для детей. Семьи и новые участники всегда желанны.</p>",
      lt: "<p>Prisijunkite prie bendruomenės po antros džumos maldos bendriems pietums, trumpam priminimui ir vaikų veikloms.</p>"
    },
    mosqueIds: [mosqueId(kaunas)],
    date: new Date(), eventDate: futureDate(5, 15), endDate: futureDate(5, 18),
    locationType: "mosque", locationMosqueId: mosqueId(kaunas), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: true
  },
  {
    title: { en: "Quran circle for beginners", ru: "Кружок Корана для начинающих", lt: "Korano ratas pradedantiesiems" },
    image: seedImage("Quran1.jpg"),
    descriptionHtml: {
      en: "<p>A gentle weekly circle for adults beginning their Quran journey. We will practise Arabic letters, pronunciation and short surahs in a supportive group.</p>",
      ru: "<p>Еженедельный кружок для взрослых, начинающих изучать Коран. Будем практиковать арабские буквы, произношение и короткие суры в дружеской атмосфере.</p>",
      lt: "<p>Švelnus savaitinis ratas suaugusiesiems, pradedantiems Korano mokymosi kelią.</p>"
    },
    mosqueIds: [mosqueId(kaunas)],
    date: new Date(), eventDate: futureDate(9, 18), endDate: futureDate(9, 20),
    locationType: "mosque", locationMosqueId: mosqueId(kaunas), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: true
  },
  {
    title: { en: "Youth Quran recitation evening", ru: "Вечер чтения Корана для молодёжи", lt: "Jaunimo Korano skaitymo vakaras" },
    image: seedImage("Quran10.jpg"),
    descriptionHtml: {
      en: "<p>An evening for young Muslims to recite together, improve confidence and meet other students. Tea and light refreshments will be provided.</p>",
      ru: "<p>Вечер для мусульманской молодёжи: совместное чтение, развитие уверенности и знакомство с другими учащимися. Будут чай и лёгкие угощения.</p>",
      lt: "<p>Vakaras jauniesiems musulmonams kartu skaityti, stiprinti pasitikėjimą ir susipažinti su kitais mokiniais.</p>"
    },
    mosqueIds: [mosqueId(kaunas), mosqueId(klaipeda)],
    date: new Date(), eventDate: futureDate(12, 18), endDate: futureDate(12, 20),
    locationType: "mosque", locationMosqueId: mosqueId(kaunas), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: false
  },
  {
    title: { en: "Practical Tajwid workshop", ru: "Практический семинар по таджвиду", lt: "Praktinės tadžvydo dirbtuvės" },
    image: seedImage("Quran13.jpg"),
    descriptionHtml: {
      en: "<p>A practical workshop covering the most common Tajwid rules with guided exercises and individual feedback. Please bring a Quran and notebook.</p>",
      ru: "<p>Практический семинар по основным правилам таджвида с упражнениями и индивидуальной обратной связью. Возьмите с собой Коран и тетрадь.</p>",
      lt: "<p>Praktinės dirbtuvės apie dažniausias tadžvydo taisykles su pratimais ir individualiu grįžtamuoju ryšiu.</p>"
    },
    mosqueIds: [mosqueId(klaipeda)],
    date: new Date(), eventDate: futureDate(16, 11), endDate: futureDate(16, 14),
    locationType: "mosque", locationMosqueId: mosqueId(klaipeda), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: false
  },
  {
    title: { en: "Community open day", ru: "День открытых дверей общины", lt: "Bendruomenės atvirų durų diena" },
    image: seedImage("mosque1.jpg"),
    descriptionHtml: {
      en: "<p>Invite friends and neighbours to visit the centre, learn about Muslim life in Lithuania and enjoy a guided tour with refreshments.</p>",
      ru: "<p>Пригласите друзей и соседей посетить центр, узнать о жизни мусульман в Литве и принять участие в экскурсии с угощением.</p>",
      lt: "<p>Pakvieskite draugus ir kaimynus apsilankyti centre, sužinoti apie musulmonų gyvenimą Lietuvoje ir dalyvauti ekskursijoje.</p>"
    },
    mosqueIds: [mosqueId(kaunas), mosqueId(klaipeda), mosqueId(siauliai), mosqueId(panevezys)],
    date: new Date(), eventDate: futureDate(20, 12), endDate: futureDate(20, 17),
    locationType: "outside",
    outsideLocation: { address: "Demo Community Square, Vilnius", lat: 54.6872, lng: 25.2797 },
    status: "published", sendPushOnPublish: false, hideAfterEndDate: true,
    deleteAfterEndDate: false, isPinned: false
  },
  {
    title: { en: "Sisters Quran reflection circle", ru: "Женский кружок размышления над Кораном", lt: "Seserų Korano apmąstymų ratas" },
    image: seedImage("Quran2.jpg"),
    descriptionHtml: {
      en: "<p>A monthly sisters-only gathering to read selected verses, reflect together and strengthen community bonds in a private and welcoming space.</p>",
      ru: "<p>Ежемесячная женская встреча для чтения избранных аятов, совместных размышлений и укрепления связей в уютной обстановке.</p>",
      lt: "<p>Mėnesinis tik seserims skirtas susitikimas skaityti pasirinktas ajas, apmąstyti ir stiprinti bendruomenės ryšius.</p>"
    },
    mosqueIds: [mosqueId(siauliai), mosqueId(panevezys)],
    date: new Date(), eventDate: futureDate(24, 17), endDate: futureDate(24, 19),
    locationType: "mosque", locationMosqueId: mosqueId(siauliai), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: false
  },
  {
    title: { en: "Children's Quran morning", ru: "Детское утро Корана", lt: "Vaikų Korano rytas" },
    image: seedImage("Quran3.jpg"),
    descriptionHtml: {
      en: "<p>A cheerful Saturday programme with short-surah practice, Islamic stories, creative activities and a light lunch for children aged 6 to 12.</p>",
      ru: "<p>Субботняя программа для детей 6–12 лет: короткие суры, исламские истории, творческие занятия и лёгкий обед.</p>",
      lt: "<p>Linksma šeštadienio programa 6-12 metų vaikams: trumpos suros, islamo istorijos, kūrybinės veiklos ir lengvi pietūs.</p>"
    },
    mosqueIds: [mosqueId(panevezys)],
    date: new Date(), eventDate: futureDate(28, 10), endDate: futureDate(28, 13),
    locationType: "mosque", locationMosqueId: mosqueId(panevezys), status: "published",
    sendPushOnPublish: false, hideAfterEndDate: true, deleteAfterEndDate: false, isPinned: false
  }
] as const;

for (const announcement of announcementSeeds) {
  await Announcement.updateOne({ "title.en": announcement.title.en }, { $set: announcement }, { upsert: true });
}

const vilniusAnnouncementSeeds = [
  {
    title: { en: "Ramadan volunteer briefing", ru: "Встреча волонтёров Рамадана", lt: "Ramadano savanorių susitikimas" },
    image: seedImage("muslims1.jpg"),
    descriptionHtml: {
      en: "<p>Short briefing for volunteers helping with iftar setup, guest welcome and evening cleanup.</p>",
      ru: "<p>Короткая встреча волонтёров, которые помогают с ифтаром, встречей гостей и уборкой.</p>",
      lt: "<p>Trumpas susitikimas savanoriams, padedantiems su iftaro paruošimu, svečių priėmimu ir tvarkymu.</p>"
    },
    days: 1, hour: 9, duration: 1, pinned: true
  },
  {
    title: { en: "Food parcel packing notice", ru: "Упаковка продуктовых наборов", lt: "Maisto paketų ruošimo pranešimas" },
    image: seedImage("market1.jpg"),
    descriptionHtml: {
      en: "<p>Community members are invited to help prepare food parcels for families before the weekend.</p>",
      ru: "<p>Приглашаем участников общины помочь подготовить продуктовые наборы для семей перед выходными.</p>",
      lt: "<p>Kviečiame bendruomenės narius padėti paruošti maisto paketus šeimoms prieš savaitgalį.</p>"
    },
    days: 1, hour: 14, duration: 1.5, pinned: false
  },
  {
    title: { en: "Jummah parking reminder", ru: "Напоминание о парковке на джума", lt: "Priminimas apie parkavimą per džumą" },
    image: seedImage("mosque3.jpg"),
    descriptionHtml: {
      en: "<p>Please use nearby public parking spaces and keep building entrances clear during Friday prayer.</p>",
      ru: "<p>Пожалуйста, пользуйтесь ближайшими общественными парковками и не блокируйте входы во время пятничной молитвы.</p>",
      lt: "<p>Prašome naudotis netoliese esančiomis viešomis parkavimo vietomis ir neužstatyti įėjimų per penktadienio maldą.</p>"
    },
    days: 2, hour: 11, duration: 1, pinned: true
  },
  {
    title: { en: "New Lithuanian class group", ru: "Новая группа литовского языка", lt: "Nauja lietuvių kalbos grupė" },
    image: seedImage("muslims2.jpg"),
    descriptionHtml: {
      en: "<p>A new beginner Lithuanian group is opening for community members. Registration will be announced after Maghrib.</p>",
      ru: "<p>Открывается новая группа литовского языка для начинающих. Регистрация будет объявлена после магриба.</p>",
      lt: "<p>Bendruomenės nariams atidaroma nauja pradedančiųjų lietuvių kalbos grupė. Registracija bus paskelbta po maghribo.</p>"
    },
    days: 2, hour: 17, duration: 1, pinned: false
  },
  {
    title: { en: "Sisters room maintenance", ru: "Обслуживание женской комнаты", lt: "Moterų kambario priežiūra" },
    image: seedImage("mosque1.jpg"),
    descriptionHtml: {
      en: "<p>The sisters room will be refreshed after Asr. Please collect personal items before the maintenance window.</p>",
      ru: "<p>Женская комната будет обновляться после асра. Пожалуйста, заберите личные вещи заранее.</p>",
      lt: "<p>Moterų kambarys bus tvarkomas po asro. Prašome iš anksto pasiimti asmeninius daiktus.</p>"
    },
    days: 3, hour: 10, duration: 1.5, pinned: false
  },
  {
    title: { en: "Children's library update", ru: "Обновление детской библиотеки", lt: "Vaikų bibliotekos atnaujinimas" },
    image: seedImage("Quran3.jpg"),
    descriptionHtml: {
      en: "<p>New children's books and Quran learning materials are now available in the community library.</p>",
      ru: "<p>В библиотеке общины появились новые детские книги и материалы для изучения Корана.</p>",
      lt: "<p>Bendruomenės bibliotekoje jau yra naujų vaikų knygų ir Korano mokymosi priemonių.</p>"
    },
    days: 3, hour: 15, duration: 1, pinned: false
  },
  {
    title: { en: "Guest speaker after Isha", ru: "Гость после иша", lt: "Svečias po išos" },
    image: seedImage("Mosque20.jpg"),
    descriptionHtml: {
      en: "<p>A visiting speaker will share a short reminder after Isha prayer. Everyone is welcome.</p>",
      ru: "<p>Приглашённый спикер проведёт короткое напоминание после молитвы иша. Приглашаются все.</p>",
      lt: "<p>Svečias po išos maldos pasidalins trumpu priminimu. Laukiami visi.</p>"
    },
    days: 4, hour: 12, duration: 1.5, pinned: true
  },
  {
    title: { en: "Community cleaning morning", ru: "Утро уборки общины", lt: "Bendruomenės tvarkymosi rytas" },
    image: seedImage("mosque5.jpg"),
    descriptionHtml: {
      en: "<p>Join the morning cleaning team to prepare the centre for the coming week.</p>",
      ru: "<p>Присоединяйтесь к утренней команде уборки, чтобы подготовить центр к новой неделе.</p>",
      lt: "<p>Prisijunkite prie rytinės tvarkymo komandos ir paruoškime centrą ateinančiai savaitei.</p>"
    },
    days: 5, hour: 10, duration: 2, pinned: false
  },
  {
    title: { en: "Youth study corner notice", ru: "Уголок для занятий молодёжи", lt: "Jaunimo mokymosi kampelio pranešimas" },
    image: seedImage("Quran10.jpg"),
    descriptionHtml: {
      en: "<p>The youth study corner will be open on weekday evenings for homework and quiet reading.</p>",
      ru: "<p>Учебный уголок для молодёжи будет открыт по вечерам в будние дни для домашних заданий и чтения.</p>",
      lt: "<p>Jaunimo mokymosi kampelis darbo dienų vakarais bus atviras namų darbams ir ramiam skaitymui.</p>"
    },
    days: 6, hour: 12, duration: 2, pinned: false
  },
  {
    title: { en: "Eid planning committee", ru: "Комитет подготовки к Иду", lt: "Eido planavimo komitetas" },
    image: seedImage("muslims1.jpg"),
    descriptionHtml: {
      en: "<p>The Eid planning committee will meet to review venue, volunteer and family activity plans.</p>",
      ru: "<p>Комитет подготовки к Иду обсудит площадку, волонтёров и семейную программу.</p>",
      lt: "<p>Eido planavimo komitetas aptars vietą, savanorius ir šeimų veiklas.</p>"
    },
    days: 7, hour: 16, duration: 1.5, pinned: false
  }
] as const;

for (const announcement of vilniusAnnouncementSeeds) {
  await Announcement.updateOne(
    { "title.en": announcement.title.en },
    {
      $set: {
        title: announcement.title,
        image: announcement.image,
        descriptionHtml: announcement.descriptionHtml,
        mosqueIds: [mosqueId(vilnius)],
        date: new Date(),
        eventDate: futureDate(announcement.days, announcement.hour),
        endDate: futureDate(announcement.days, announcement.hour + announcement.duration),
        locationType: "mosque",
        locationMosqueId: mosqueId(vilnius),
        status: "published",
        sendPushOnPublish: false,
        hideAfterEndDate: true,
        deleteAfterEndDate: false,
        isPinned: announcement.pinned
      }
    },
    { upsert: true }
  );
}

const vilniusEventSeeds = [
  ["Community iftar evening", "Общинный ифтар", "Bendruomenės iftaras", "A warm evening meal for families, students and newcomers.", "Тёплый вечерний ифтар для семей, студентов и новых участников.", "Šiltas vakarinis iftaras šeimoms, studentams ir naujiems nariams.", "muslims2.jpg", 2, 19, 2, 120, true],
  ["Weekend Quran for children", "Коран для детей по выходным", "Savaitgalio Koranas vaikams", "A friendly class with short surahs, stories and creative activities.", "Дружеское занятие с короткими сурами, историями и творческими заданиями.", "Draugiška pamoka su trumpomis suromis, istorijomis ir kūrybinėmis veiklomis.", "Quran2.jpg", 3, 10, 2, 40, true],
  ["New Muslim welcome circle", "Встреча для новых мусульман", "Naujų musulmonų pažintinis ratas", "A gentle introduction circle with space for questions and community support.", "Спокойная вводная встреча с вопросами и поддержкой общины.", "Ramus pažintinis susitikimas su klausimais ir bendruomenės palaikymu.", "mosque1.jpg", 4, 18, 1.5, 35, true],
  ["Sisters tea and reflection", "Чай и размышления для сестёр", "Seserų arbata ir apmąstymai", "A private sisters gathering with tea, reflection and mutual support.", "Закрытая встреча сестёр с чаем, размышлениями и поддержкой.", "Privatus seserų susitikimas su arbata, apmąstymais ir palaikymu.", "Quran1.jpg", 5, 17, 2, 45, true],
  ["Youth football meetup", "Футбольная встреча молодёжи", "Jaunimo futbolo susitikimas", "Outdoor youth football followed by a short reminder and snacks.", "Футбол для молодёжи на улице, затем короткое напоминание и закуски.", "Jaunimo futbolas lauke, po jo trumpas priminimas ir užkandžiai.", "muslims1.jpg", 6, 14, 2, 30, true],
  ["Family halaqa night", "Семейная халяка", "Šeimos halakos vakaras", "A family-friendly study circle with parallel activities for children.", "Семейный кружок знаний с отдельными занятиями для детей.", "Šeimai tinkamas mokymosi ratas su atskiromis veiklomis vaikams.", "Mosque20.jpg", 7, 18, 2, 80, true],
  ["Arabic letters intensive", "Интенсив по арабским буквам", "Arabų raidžių intensyvas", "A focused beginner session for adults learning Arabic letters.", "Интенсивное занятие для взрослых, изучающих арабские буквы.", "Koncentruota pradedančiųjų pamoka suaugusiesiems, mokantis arabų raidžių.", "Quran13.jpg", 8, 12, 3, 25, true],
  ["Community picnic planning", "Планирование общинного пикника", "Bendruomenės pikniko planavimas", "Planning meeting for summer picnic volunteers and activity leads.", "Встреча по планированию летнего пикника, волонтёров и активностей.", "Vasaros pikniko savanorių ir veiklų planavimo susitikimas.", "mosque3.jpg", 9, 16, 1.5, 20, true],
  ["Charity collection day", "День благотворительного сбора", "Labdaros rinkimo diena", "Bring gently used clothes and household items for local families.", "Приносите аккуратно использованную одежду и вещи для местных семей.", "Atneškite tvarkingų drabužių ir buities daiktų vietos šeimoms.", "market2.jpg", 10, 11, 4, 150, true],
  ["Tajwid practice evening", "Вечер практики таджвида", "Tadžvydo praktikos vakaras", "Guided recitation practice with small-group feedback.", "Практика чтения с наставником и обратной связью в малых группах.", "Vadovaujama recitavimo praktika su grįžtamuoju ryšiu mažose grupėse.", "Quran10.jpg", 11, 19, 1.5, 35, true]
] as const;

for (const [titleEn, titleRu, titleLt, descEn, descRu, descLt, imageFile, days, hour, duration, capacity, registrationEnabled] of vilniusEventSeeds) {
  const event = await Event.findOneAndUpdate(
    { "title.en": titleEn },
    {
      $set: {
        title: { en: titleEn, ru: titleRu, lt: titleLt },
        image: seedImage(imageFile),
        descriptionHtml: {
          en: `<p>${descEn}</p>`,
          ru: `<p>${descRu}</p>`,
          lt: `<p>${descLt}</p>`
        },
        mosqueIds: [mosqueId(vilnius)],
        eventDate: futureDate(days, hour),
        endDate: futureDate(days, hour + duration),
        locationType: "mosque",
        locationMosqueId: mosqueId(vilnius),
        status: "published",
        registrationEnabled,
        capacity,
        isPinned: days <= 4
      }
    },
    { upsert: true, new: true }
  );

  const attendeeTarget = Math.min(Number(capacity), 8 + Number(days));
  for (let index = 1; index <= attendeeTarget; index += 1) {
    await EventAttendance.updateOne(
      { eventId: event._id, deviceId: `demo-vilnius-${String(days).padStart(2, "0")}-${String(index).padStart(2, "0")}` },
      {
        $set: {
          lang: index % 3 === 0 ? "lt" : index % 2 === 0 ? "ru" : "en",
          isActive: true,
          joinedAt: futureDate(days - 1, 12)
        },
        $unset: { cancelledAt: "" }
      },
      { upsert: true }
    );
  }
}

const sharedCommunityEventSeeds = [
  ["Shared community breakfast", "Общий завтрак общины", "Bendri bendruomenės pusryčiai", "Families from both communities are invited for breakfast and introductions.", "Семьи из обеих общин приглашаются на завтрак и знакомство.", "Abiejų bendruomenių šeimos kviečiamos pusryčių ir susipažinti.", "muslims2.jpg", 12, 10, 2, 80],
  ["Quran recitation exchange", "Встреча по чтению Корана", "Korano skaitymo mainai", "Reciters and learners from both cities will practise together in welcoming groups.", "Чтецы и ученики из обоих городов будут практиковаться вместе.", "Abiejų miestų skaitovai ir mokiniai praktikuosis draugiškose grupėse.", "Quran2.jpg", 13, 17, 2, 50],
  ["Youth leadership workshop", "Семинар по лидерству для молодёжи", "Jaunimo lyderystės dirbtuvės", "A practical workshop on service, teamwork and planning community projects.", "Практический семинар о служении, командной работе и проектах общины.", "Praktinės dirbtuvės apie tarnystę, komandinį darbą ir bendruomenės projektus.", "muslims1.jpg", 14, 15, 3, 40],
  ["Sisters wellbeing afternoon", "Встреча сестёр о благополучии", "Seserų gerovės popietė", "A private afternoon for reflection, conversation and mutual support.", "Закрытая встреча сестёр для размышлений, общения и поддержки.", "Privati popietė seserims, skirta apmąstymams, pokalbiams ir palaikymui.", "Quran1.jpg", 15, 16, 2, 45],
  ["Family Islamic knowledge quiz", "Семейная исламская викторина", "Šeimų islamo žinių viktorina", "Friendly teams will enjoy an evening of questions, learning and prizes.", "Дружеские команды проведут вечер с вопросами, знаниями и призами.", "Draugiškos komandos praleis vakarą su klausimais, žiniomis ir prizais.", "Mosque20.jpg", 16, 18, 2, 100],
  ["Newcomer support meetup", "Встреча поддержки новых участников", "Naujokų palaikymo susitikimas", "Meet community volunteers and learn about prayer, classes and local support.", "Познакомьтесь с волонтёрами и узнайте о молитвах, занятиях и поддержке.", "Susipažinkite su savanoriais ir sužinokite apie maldas, pamokas bei pagalbą.", "mosque1.jpg", 17, 18, 1.5, 35],
  ["Joint charity packing day", "Совместный день упаковки помощи", "Bendra labdaros pakavimo diena", "Volunteers will prepare food and household packages for families in need.", "Волонтёры подготовят продуктовые и бытовые наборы нуждающимся семьям.", "Savanoriai ruoš maisto ir buities paketus stokojančioms šeimoms.", "market2.jpg", 18, 11, 4, 120],
  ["Imam questions evening", "Вечер вопросов имаму", "Klausimų imamui vakaras", "An open moderated session for practical faith and community questions.", "Открытая встреча с вопросами о вере и жизни общины.", "Atvira moderuojama diskusija praktiniais tikėjimo ir bendruomenės klausimais.", "mosque3.jpg", 19, 19, 1.5, 90],
  ["Children's stories and crafts", "Истории и творчество для детей", "Vaikų istorijos ir kūryba", "Children will hear inspiring stories and enjoy supervised creative activities.", "Дети услышат вдохновляющие истории и займутся творчеством.", "Vaikai klausysis įkvepiančių istorijų ir dalyvaus kūrybinėse veiklose.", "Quran10.jpg", 20, 11, 2, 35],
  ["Community sports and picnic", "Спорт и пикник общины", "Bendruomenės sportas ir piknikas", "A relaxed outdoor day with team games, food and activities for all ages.", "День на природе с командными играми, едой и занятиями для всех возрастов.", "Rami diena lauke su komandiniais žaidimais, maistu ir veiklomis visoms amžiaus grupėms.", "muslims1.jpg", 21, 13, 4, 150]
] as const;

for (const [titleEn, titleRu, titleLt, descEn, descRu, descLt, imageFile, days, hour, duration, capacity] of sharedCommunityEventSeeds) {
  const event = await Event.findOneAndUpdate(
    { "title.en": titleEn },
    {
      $set: {
        title: { en: titleEn, ru: titleRu, lt: titleLt },
        image: seedImage(imageFile),
        descriptionHtml: { en: `<p>${descEn}</p>`, ru: `<p>${descRu}</p>`, lt: `<p>${descLt}</p>` },
        mosqueIds: [islamoCentras._id, mosqueId(siauliai)],
        eventDate: futureDate(days, hour),
        endDate: futureDate(days, hour + duration),
        locationType: "mosque",
        locationMosqueId: islamoCentras._id,
        status: "published",
        registrationEnabled: true,
        capacity,
        isPinned: days <= 13
      }
    },
    { upsert: true, new: true }
  );

  for (let index = 1; index <= 10; index += 1) {
    await EventAttendance.updateOne(
      { eventId: event._id, deviceId: `demo-shared-${String(days).padStart(2, "0")}-${String(index).padStart(2, "0")}` },
      { $set: { lang: index % 3 === 0 ? "lt" : index % 2 === 0 ? "ru" : "en", isActive: true, joinedAt: futureDate(days - 1, 12) }, $unset: { cancelledAt: "" } },
      { upsert: true }
    );
  }
}

const halalSeeds = [
  ["Demo • Amber Grill", "restaurant", "rest1.jpg", "Vilnius", 54.6872, 25.2797, ["Grill", "Kebab", "Middle Eastern"], 18, "AMBER10", 10],
  ["Demo • Bosphorus Table", "restaurant", "rest2.jpg", "Kaunas", 54.8985, 23.9036, ["Turkish", "Shawarma", "Grill"], 16, "TABLE15", 15],
  ["Demo • Silk Road Plov", "restaurant", "rest3.jpg", "Klaipėda", 55.7033, 21.1443, ["Plov", "Uzbek", "Central Asian"], 15, "PLOV10", 10],
  ["Demo • Cairo Kitchen", "restaurant", "rest4.jpg", "Šiauliai", 55.9349, 23.3137, ["Egyptian food", "Grill"], 17, "", 0],
  ["Demo • Lahore Biryani", "restaurant", "rest5.jpg", "Panevėžys", 55.7348, 24.3575, ["Biryani", "Pakistani", "Indian"], 14, "BIRYANI12", 12],
  ["Demo • Cedar House", "restaurant", "rest6.jpg", "Alytus", 54.3964, 24.0414, ["Lebanese", "Shawarma", "Middle Eastern"], 16, "CEDAR10", 10],
  ["Demo • Caspian Shashlik", "restaurant", "rest7.jpg", "Marijampolė", 54.5599, 23.3541, ["Shashlik", "Central Asian", "Grill"], 19, "", 0],
  ["Demo • Medina Family Restaurant", "restaurant", "rest8.jpg", "Utena", 55.4976, 25.5992, ["Middle Eastern", "Burger"], 15, "FAMILY10", 10],
  ["Demo • Anatolia Breakfast", "restaurant", "rest1.jpg", "Jonava", 55.0727, 24.2798, ["Breakfast", "Turkish"], 13, "MORNING10", 10],
  ["Demo • Damascus Garden", "restaurant", "rest2.jpg", "Kėdainiai", 55.2879, 23.9728, ["Syrian", "Grill", "Shawarma"], 17, "GARDEN15", 15],
  ["Demo • Crescent Pizza", "restaurant", "rest3.jpg", "Tauragė", 55.2522, 22.2897, ["Pizza", "Pasta"], 14, "PIZZA10", 10],
  ["Demo • Noor Steakhouse", "restaurant", "rest4.jpg", "Telšiai", 55.9863, 22.2507, ["Steakhouse", "Grill"], 24, "NOOR10", 10],
  ["Demo • Quick Halal Burger", "fast_food", "fast2.jpg", "Vilnius", 54.6972, 25.2697, [], null, "QUICK10", 10],
  ["Demo • Shawarma Stop", "fast_food", "fast1.jpg", "Kaunas", 54.9085, 23.9136, [], null, "WRAP15", 15],
  ["Demo • Halal Bites", "fast_food", "fast2.jpg", "Klaipėda", 55.7133, 21.1543, [], null, "BITES10", 10],
  ["Demo • Green Crescent Market", "grocery", "market1.jpg", "Vilnius", 54.6772, 25.2897, [], null, "MARKET5", 5],
  ["Demo • Baltic Halal Grocery", "grocery", "market2.jpg", "Kaunas", 54.8885, 23.8936, [], null, "BALTIC10", 10],
  ["Demo • Ummah Food Market", "grocery", "market3.jpg", "Šiauliai", 55.9249, 23.3037, [], null, "", 0],
  ["Demo • Family Halal Pantry", "grocery", "market4.jpg", "Panevėžys", 55.7248, 24.3475, [], null, "PANTRY5", 5],
  ["Demo • Noor Halal Supermarket", "supermarket_halal", "market5.jpg", "Alytus", 54.4064, 24.0514, [], null, "NOOR8", 8]
] as const;

for (const [name, category, imageFile, city, lat, lng, foodCategories, averageMealCost, promoCode, discountPercent] of halalSeeds) {
  await HalalPlace.updateOne(
    { name },
    {
      $set: {
        name,
        category,
        image: seedImage(imageFile),
        address: `Demo address, ${city}`,
        phone: `+370 600 ${String(12000 + halalSeeds.findIndex((item) => item[0] === name)).padStart(5, "0")}`,
        hours: category === "fast_food" ? "11:00-23:00" : "09:00-21:00",
        descriptionHtml: `<p>A welcoming demo ${category.replaceAll("_", " ")} in ${city} offering halal products and friendly service.</p>`,
        lat,
        lng,
        country: "Lithuania",
        city,
        foodCategories,
        averageMealCost: averageMealCost ?? undefined,
        promoCode: promoCode || undefined,
        discountPercent: discountPercent || undefined,
        isActive: true,
        sortOrder: 100 + halalSeeds.findIndex((item) => item[0] === name)
      }
    },
    { upsert: true }
  );
}

// Food categories for the halal places above, then a few demo services for the "Others" tab.
await upgradeBusinessCategories();
const serviceCategorySeeds = [
  { en: "Mechanic", ru: "Автомеханик", lt: "Automechanikas" },
  { en: "Barber", ru: "Барбер", lt: "Kirpėjas" },
  { en: "Accountant", ru: "Бухгалтер", lt: "Buhalteris" }
];
const serviceCategoryIds = new Map<string, unknown>();
for (const [index, name] of serviceCategorySeeds.entries()) {
  const category = await BusinessCategory.findOneAndUpdate(
    { section: "other", "name.en": name.en },
    { $setOnInsert: { name, section: "other", sortOrder: index, isActive: true } },
    { upsert: true, new: true }
  );
  serviceCategoryIds.set(name.en, category._id);
}
const serviceSeeds = [
  { name: "Demo • Ali's Mobile Mechanic", category: "Mechanic", city: "Vilnius", serviceCities: ["Vilnius", "Trakai"], image: "fast1.jpg", hours: { open: "08:00", close: "18:00" } },
  { name: "Demo • Sunnah Barber", category: "Barber", city: "Kaunas", address: "Demo address, Kaunas", lat: 54.8985, lng: 23.9036, image: "rest1.jpg", hours: { open: "10:00", close: "20:00" } },
  { name: "Demo • Halal Finance Accounting", category: "Accountant", city: "Vilnius", serviceAll: true, image: "market1.jpg", hours: { open: "09:00", close: "17:00" } }
];
for (const [index, service] of serviceSeeds.entries()) {
  const weekdays = { monday: service.hours, tuesday: service.hours, wednesday: service.hours, thursday: service.hours, friday: service.hours };
  await HalalPlace.updateOne(
    { name: service.name },
    {
      $set: {
        name: service.name,
        categoryIds: [serviceCategoryIds.get(service.category)],
        image: seedImage(service.image),
        locationType: service.address ? "shop" : "mobile",
        ...(service.address ? { address: service.address, lat: service.lat, lng: service.lng } : {}),
        ...(service.serviceCities ? { serviceCities: service.serviceCities } : {}),
        ...(service.serviceAll ? { serviceAllLithuania: true } : {}),
        phone: `+370 600 ${String(13000 + index).padStart(5, "0")}`,
        whatsapp: `+370 600 ${String(13000 + index).padStart(5, "0")}`,
        openingHours: weekdays,
        hours: `${service.hours.open}-${service.hours.close}`,
        descriptionHtml: {
          en: `<p>A demo Muslim-owned ${service.category.toLowerCase()} service in ${service.city}.</p>`,
          ru: `<p>Демо-услуга (${service.category}) от мусульманского предпринимателя в городе ${service.city}.</p>`,
          lt: `<p>Demonstracinė musulmonų verslo paslauga (${service.category}) mieste ${service.city}.</p>`
        },
        country: "Lithuania",
        city: service.city,
        isActive: true,
        sortOrder: 200 + index
      }
    },
    { upsert: true }
  );
}

console.log(`Demo content ready: ${mosqueSeeds.length} mosques, ${announcementSeeds.length + vilniusAnnouncementSeeds.length} announcements, ${vilniusEventSeeds.length + sharedCommunityEventSeeds.length} events, ${halalSeeds.length} halal places, ${serviceSeeds.length} services.`);
await mongoose.disconnect();
