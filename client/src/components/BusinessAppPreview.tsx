import { useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, IconButton, Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import FacebookIcon from "@mui/icons-material/Facebook";
import InstagramIcon from "@mui/icons-material/Instagram";
import LanguageIcon from "@mui/icons-material/Language";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import LocationCityOutlinedIcon from "@mui/icons-material/LocationCityOutlined";
import NavigationIcon from "@mui/icons-material/Navigation";
import PaymentsOutlinedIcon from "@mui/icons-material/PaymentsOutlined";
import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import SellIcon from "@mui/icons-material/Sell";
import ShareIcon from "@mui/icons-material/Share";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import type { Business, BusinessCategory } from "./BusinessEditor";
import { languages, Lang, weekdayOptions, Weekday } from "../pages/announcementTypes";

// Mirrors the mobile app's business detail screen (Jumuah-app: src/screens/ItemDetailScreen),
// including its theme colors (constants/Colors.ts) and labels (src/i18n/locales).

type Theme = "light" | "dark";

const palettes = {
  light: {
    accent: "#1C7A4A", accentSoft: "#145C37", background: "#EEF6F0", border: "#D6E7DC", error: "#B3392A",
    onAccent: "#FFFFFF", selectedFill: "#D5EEDD", surface: "#FFFFFF", surfaceElevated: "#E4F4EA",
    textMuted: "rgba(16,36,26,0.5)", textPrimary: "#10241A", textSecondary: "#4A6656"
  },
  dark: {
    accent: "#3DD68C", accentSoft: "#A8F0C6", background: "#0A1A0F", border: "#2D4F38", error: "#F87171",
    onAccent: "#0A1A0F", selectedFill: "#1E3B27", surface: "#162A1C", surfaceElevated: "#1E3B27",
    textMuted: "rgba(240,255,244,0.5)", textPrimary: "#F0FFF4", textSecondary: "#86EFAC"
  }
} as const;

const labels = {
  en: {
    details: "Details", noDetails: "No additional details available.", discount: "{n}% off", average: "about €{n} per person",
    openNow: "Open Now", closed: "Closed", directions: "Directions", promoCode: "Promo code", copy: "Copy", copied: "Copied",
    openingHours: "Opening hours", contact: "Contact", call: "Call", website: "Website", allLithuania: "all of Lithuania",
    comesToYou: "Comes to you · {n}", comesToYouShort: "Comes to you"
  },
  ru: {
    details: "Подробности", noDetails: "Дополнительные сведения отсутствуют.", discount: "Скидка {n}%", average: "около €{n} на человека",
    openNow: "Открыто", closed: "Закрыто", directions: "Маршрут", promoCode: "Промокод", copy: "Копировать", copied: "Скопировано",
    openingHours: "Часы работы", contact: "Контакты", call: "Позвонить", website: "Сайт", allLithuania: "вся Литва",
    comesToYou: "Выезд к вам · {n}", comesToYouShort: "Выезд к вам"
  },
  lt: {
    details: "Informacija", noDetails: "Papildomos informacijos nėra.", discount: "{n}% nuolaida", average: "apie {n} € žmogui",
    openNow: "Atidaryta", closed: "Uždaryta", directions: "Maršrutas", promoCode: "Nuolaidos kodas", copy: "Kopijuoti", copied: "Nukopijuota",
    openingHours: "Darbo laikas", contact: "Kontaktai", call: "Skambinti", website: "Svetainė", allLithuania: "visa Lietuva",
    comesToYou: "Atvyksta pas jus · {n}", comesToYouShort: "Atvyksta pas jus"
  }
} as const;

const dateLocales: Record<Lang, string> = { en: "en-GB", ru: "ru-RU", lt: "lt-LT" };

function fill(text: string, value: string | number) {
  return text.replace("{n}", String(value));
}

function localized(value: Record<string, string> | string | undefined, lang: Lang) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value[lang] || value.en || "";
}

function htmlToPlainText(html: string) {
  return html
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function toMinutes(time?: string) {
  const match = time?.match(/^(\d{1,2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function vilniusNow() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Vilnius", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { weekday: value("weekday").toLowerCase() as Weekday, minutes: Number(value("hour")) * 60 + Number(value("minute")) };
}

function openStatus(item: Business, now: { weekday: Weekday; minutes: number }): boolean | null {
  const hours = item.openingHours;
  if (hours && Object.keys(hours).length > 0) {
    const days = weekdayOptions.map((day) => day.value);
    const index = days.indexOf(now.weekday);
    const yesterday = hours[days[(index + 6) % 7]];
    const yOpen = toMinutes(yesterday?.open);
    const yClose = toMinutes(yesterday?.close);
    if (yOpen !== null && yClose !== null && yClose < yOpen && now.minutes < yClose) return true;
    const today = hours[now.weekday];
    if (!today) return false;
    const open = toMinutes(today.open);
    const close = toMinutes(today.close);
    if (open === null || close === null) return null;
    if (close < open) return now.minutes >= open;
    return now.minutes >= open && now.minutes < close;
  }
  const match = item.hours?.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const [, oh, om, ch, cm] = match.map(Number);
  return now.minutes >= oh * 60 + om && now.minutes < ch * 60 + cm;
}

function weekdayName(index: number, lang: Lang) {
  const label = new Date(2024, 0, 1 + index, 12).toLocaleDateString(dateLocales[lang], { weekday: "long" });
  return label.charAt(0).toLocaleUpperCase() + label.slice(1);
}

function hasCoordinates(item: Business): item is Business & { lat: number; lng: number } {
  return typeof item.lat === "number" && typeof item.lng === "number" && Number.isFinite(item.lat) && Number.isFinite(item.lng);
}

type Props = {
  business: Business | null;
  categories: BusinessCategory[];
  onClose: () => void;
  onEdit: (business: Business) => void;
};

export default function BusinessAppPreview({ business, categories, onClose, onEdit }: Props) {
  const [theme, setTheme] = useState<Theme>("light");
  const [lang, setLang] = useState<Lang>("en");
  const [copied, setCopied] = useState(false);

  useEffect(() => setCopied(false), [business]);

  if (!business) return <Dialog open={false} />;
  const item = business;
  const c = palettes[theme];
  const t = labels[lang];
  const now = vilniusNow();
  const status = openStatus(item, now);

  const serviceArea = item.locationType === "mobile"
    ? (() => {
      const area = item.serviceAllLithuania ? t.allLithuania : ((item.serviceCities?.length ? item.serviceCities : [item.city]).filter(Boolean).join(", "));
      return area ? fill(t.comesToYou, area) : t.comesToYouShort;
    })()
    : null;
  const subtitle = item.address || serviceArea || item.city;
  const gallery = [item.image, ...(item.gallery ?? [])].filter(Boolean);
  const description = htmlToPlainText(localized(item.descriptionHtml, lang));
  const categoryNames = categories.filter((category) => item.categoryIds.includes(category.id) && category.isActive).map((category) => localized(category.name, lang));
  const infoRows = [
    ...(serviceArea ? [{ key: "service", icon: <LocalShippingOutlinedIcon />, label: serviceArea }] : []),
    ...(hasCoordinates(item) ? [{ key: "coords", icon: <PlaceOutlinedIcon />, label: `${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}` }] : []),
    ...(item.city ? [{ key: "city", icon: <LocationCityOutlinedIcon />, label: `${item.city}, ${item.country || "Lithuania"}` }] : [])
  ];
  const hasWeekly = item.openingHours && Object.keys(item.openingHours).length > 0;
  const legacyHours = item.hours?.trim();
  const contacts = [
    item.phone?.trim() && { key: "phone", icon: <PhoneOutlinedIcon />, label: t.call },
    item.whatsapp?.replace(/\D/g, "") && { key: "whatsapp", icon: <WhatsAppIcon />, label: "WhatsApp" },
    /^https?:\/\//i.test(item.website?.trim() ?? "") && { key: "website", icon: <LanguageIcon />, label: t.website },
    /^https?:\/\//i.test(item.instagram?.trim() ?? "") && { key: "instagram", icon: <InstagramIcon />, label: "Instagram" },
    /^https?:\/\//i.test(item.facebook?.trim() ?? "") && { key: "facebook", icon: <FacebookIcon />, label: "Facebook" }
  ].filter(Boolean) as Array<{ key: string; icon: JSX.Element; label: string }>;

  const sectionTitle = { color: c.textPrimary, fontSize: 16, fontWeight: 700 };
  const box = { border: `1px solid ${c.border}`, bgcolor: c.surface, borderRadius: "12px" };
  const iconSx = { fontSize: 18, color: c.accent };

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.promoCode ?? "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be unavailable outside secure contexts; the preview still works.
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth={false} PaperProps={{ sx: { width: { xs: "100%", sm: "auto" }, m: { xs: 1, sm: 4 } } }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2, pt: 1.5 }}>
        <Typography sx={{ fontWeight: 700 }}>App preview</Typography>
        <IconButton onClick={onClose} aria-label="Close"><CloseIcon /></IconButton>
      </Stack>
      <DialogContent sx={{ pt: 1 }}>
        <Stack direction="row" gap={1} flexWrap="wrap" justifyContent="center" sx={{ mb: 1.5 }}>
          <ToggleButtonGroup size="small" exclusive value={lang} onChange={(_e, value: Lang | null) => value && setLang(value)}>
            {languages.map((language) => <ToggleButton key={language.value} value={language.value}>{language.value.toUpperCase()}</ToggleButton>)}
          </ToggleButtonGroup>
          <ToggleButtonGroup size="small" exclusive value={theme} onChange={(_e, value: Theme | null) => value && setTheme(value)}>
            <ToggleButton value="light">Light</ToggleButton>
            <ToggleButton value="dark">Dark</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
        {!item.isActive && <Alert severity="warning" sx={{ mb: 1.5, maxWidth: 390, mx: "auto" }}>This business is hidden, so it is not shown in the app right now.</Alert>}
        {item.isActive && (item.consentStatus === "pending" || item.consentStatus === "withdrawn") && (
          <Alert severity="warning" sx={{ mb: 1.5, maxWidth: 390, mx: "auto" }}>
            Not shown in the app yet: the owner {item.consentStatus === "withdrawn" ? "withdrew consent" : "hasn't signed consent"}.
          </Alert>
        )}

        {/* Phone frame */}
        <Box sx={{ width: { xs: "100%", sm: 390 }, mx: "auto", borderRadius: { xs: "24px", sm: "44px" }, border: "10px solid #111", bgcolor: "#111", boxShadow: 6, overflow: "hidden" }}>
          <Box sx={{ height: { xs: "70vh", sm: 760 }, maxHeight: "calc(100vh - 220px)", minHeight: 480, display: "flex", flexDirection: "column", bgcolor: c.background, borderRadius: { xs: "14px", sm: "34px" }, overflow: "hidden", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" }}>
            <Stack direction="row" justifyContent="space-between" sx={{ px: 3, pt: 1.25, pb: 0.5, bgcolor: c.surface, color: c.textPrimary, fontSize: 13, fontWeight: 600 }}>
              <span>{`${String(Math.floor(now.minutes / 60)).padStart(2, "0")}:${String(now.minutes % 60).padStart(2, "0")}`}</span>
              <span>●●● ▮</span>
            </Stack>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 1, py: 0.75, bgcolor: c.surface, borderBottom: `1px solid ${c.border}` }}>
              <Box sx={{ p: 1, display: "flex" }}><ArrowBackIcon sx={{ fontSize: 22, color: c.textPrimary }} /></Box>
              <Box sx={{ p: 1, display: "flex" }}><ShareIcon sx={{ fontSize: 20, color: c.textPrimary }} /></Box>
            </Stack>

            <Box sx={{ flex: 1, overflowY: "auto", pb: 3.5, scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
              {gallery.length > 0 ? (
                <Box sx={{ display: "flex", overflowX: "auto", scrollSnapType: "x mandatory", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
                  {gallery.map((uri, index) => (
                    <Box key={`${index}:${uri}`} component="img" src={uri} alt="" sx={{ flex: "0 0 100%", width: "100%", height: 220, objectFit: "cover", scrollSnapAlign: "start", bgcolor: c.surfaceElevated }} />
                  ))}
                </Box>
              ) : (
                <Box sx={{ height: 220, bgcolor: c.surfaceElevated, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <StorefrontOutlinedIcon sx={{ fontSize: 56, color: c.border }} />
                </Box>
              )}
              {gallery.length > 1 && <Typography sx={{ textAlign: "center", fontSize: 11, color: c.textMuted, mt: 0.5 }}>Swipe for {gallery.length} photos</Typography>}

              <Stack sx={{ p: 2.5, gap: "18px" }}>
                <Stack direction="row" alignItems="flex-start" justifyContent="space-between" gap={1.5}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ color: c.textPrimary, fontSize: 24, fontWeight: 700, lineHeight: 1.25, wordBreak: "break-word" }}>{item.name}</Typography>
                    {subtitle && <Typography sx={{ mt: 0.75, color: c.textSecondary, fontSize: 14, lineHeight: "20px" }}>{subtitle}</Typography>}
                  </Box>
                  {status !== null && (
                    <Box sx={{ px: 1.5, py: 1, borderRadius: 999, bgcolor: (status ? c.accent : c.error) + "22", color: status ? c.accent : c.error, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {status ? t.openNow : t.closed}
                    </Box>
                  )}
                </Stack>

                {infoRows.length > 0 && (
                  <Stack gap={1.25}>
                    {infoRows.map((row) => (
                      <Stack key={row.key} direction="row" alignItems="center" gap={1.25} sx={{ ...box, py: 1.5, px: 1.75, "& svg": iconSx }}>
                        {row.icon}
                        <Typography sx={{ flex: 1, color: c.textPrimary, fontSize: 14 }}>{row.label}</Typography>
                      </Stack>
                    ))}
                  </Stack>
                )}

                <Stack gap={1.5}>
                  <Typography sx={sectionTitle}>{t.details}</Typography>
                  {Boolean(item.discountPercent) && (
                    <Stack direction="row" alignItems="center" gap={1.5} sx={{ p: 1.75, borderRadius: "14px", bgcolor: c.accent }}>
                      <SellIcon sx={{ fontSize: 24, color: c.onAccent }} />
                      <Typography sx={{ color: c.onAccent, fontSize: 16, fontWeight: 800 }}>{fill(t.discount, item.discountPercent!)}</Typography>
                    </Stack>
                  )}
                  <Typography sx={{ color: c.textSecondary, fontSize: 14, lineHeight: "21px", whiteSpace: "pre-line" }}>{description || t.noDetails}</Typography>
                  {(categoryNames.length > 0 || Boolean(item.foodCategories?.length)) && (
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {[...categoryNames, ...(item.foodCategories ?? [])].map((name, index) => (
                        <Box key={`${index}:${name}`} sx={{ px: 1.5, py: 1, borderRadius: 999, bgcolor: c.accent + "22", color: c.accent, fontSize: 12, fontWeight: 700 }}>{name}</Box>
                      ))}
                    </Stack>
                  )}
                  {item.promoCode && (
                    <Stack direction="row" alignItems="center" gap={1.5} sx={{ ...box, p: 1.5 }}>
                      <Box sx={{ flex: 1 }}>
                        <Typography sx={{ color: c.textSecondary, fontSize: 12 }}>{t.promoCode}</Typography>
                        <Typography sx={{ color: c.textPrimary, fontSize: 15, fontWeight: 700 }}>{item.promoCode}</Typography>
                      </Box>
                      <Box component="button" type="button" onClick={() => void copy()} sx={{ display: "flex", alignItems: "center", gap: 0.625, minHeight: 36, px: 1.5, border: 0, borderRadius: 999, bgcolor: c.accent, color: c.onAccent, fontSize: 12, fontWeight: 800, cursor: "pointer" }}>
                        {copied ? <CheckIcon sx={{ fontSize: 15 }} /> : <ContentCopyIcon sx={{ fontSize: 15 }} />}
                        {copied ? t.copied : t.copy}
                      </Box>
                    </Stack>
                  )}
                  {item.averageMealCost != null && (
                    <Stack direction="row" alignItems="center" gap={1.125} sx={{ ...box, p: 1.5 }}>
                      <PaymentsOutlinedIcon sx={{ fontSize: 21, color: c.accent }} />
                      <Typography sx={{ color: c.accentSoft, fontSize: 13, fontWeight: 700 }}>{fill(t.average, item.averageMealCost.toFixed(0))}</Typography>
                    </Stack>
                  )}
                </Stack>

                {(hasWeekly || legacyHours) && (
                  <Stack gap={1.5}>
                    <Typography sx={sectionTitle}>{t.openingHours}</Typography>
                    {hasWeekly ? (
                      <Box sx={{ ...box, borderRadius: "14px", py: 0.5, overflow: "hidden" }}>
                        {weekdayOptions.map((day, index) => {
                          const range = item.openingHours?.[day.value];
                          const closed = !range?.open || !range?.close;
                          const isToday = day.value === now.weekday;
                          return (
                            <Stack key={day.value} direction="row" justifyContent="space-between" sx={{ px: 1.75, py: 1.125, bgcolor: isToday ? c.selectedFill : "transparent" }}>
                              <Typography sx={{ fontSize: 14, color: isToday ? c.accent : c.textSecondary, fontWeight: isToday ? 700 : 400 }}>{weekdayName(index, lang)}</Typography>
                              <Typography sx={{ fontSize: 14, fontVariantNumeric: "tabular-nums", color: isToday ? c.accent : closed ? c.textMuted : c.textPrimary, fontWeight: isToday ? 700 : 400 }}>
                                {closed ? t.closed : `${range!.open} – ${range!.close}`}
                              </Typography>
                            </Stack>
                          );
                        })}
                      </Box>
                    ) : (
                      <Typography sx={{ color: c.textPrimary, fontSize: 14 }}>{legacyHours!.replace("-", " – ")}</Typography>
                    )}
                  </Stack>
                )}

                {contacts.length > 0 && (
                  <Stack gap={1.5}>
                    <Typography sx={sectionTitle}>{t.contact}</Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1.25}>
                      {contacts.map((contact) => (
                        <Stack key={contact.key} direction="row" alignItems="center" gap={0.875} sx={{ minHeight: 44, px: 1.75, borderRadius: 999, border: `1px solid ${c.border}`, bgcolor: c.surface, "& svg": iconSx }}>
                          {contact.icon}
                          <Typography sx={{ color: c.textPrimary, fontSize: 13, fontWeight: 600 }}>{contact.label}</Typography>
                        </Stack>
                      ))}
                    </Stack>
                  </Stack>
                )}

                {hasCoordinates(item) && (
                  <Stack direction="row" alignItems="center" justifyContent="center" gap={1.25} sx={{ mt: 0.5, py: 1.75, borderRadius: "14px", bgcolor: c.accent }}>
                    <NavigationIcon sx={{ fontSize: 18, color: c.onAccent }} />
                    <Typography sx={{ color: c.onAccent, fontSize: 15, fontWeight: 700 }}>{t.directions}</Typography>
                  </Stack>
                )}
              </Stack>
            </Box>
          </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" onClick={() => onEdit(item)}>Edit business</Button>
      </DialogActions>
    </Dialog>
  );
}
