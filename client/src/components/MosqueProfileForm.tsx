import { ChangeEvent, ReactNode, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Avatar,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Switch,
  FormControlLabel,
  Tab,
  Tabs,
  TextField,
  Typography
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import { api, uploadImage } from "../api/client";
import { useAuth } from "../auth";
import PlaceAutocomplete, { type PlaceOption } from "./PlaceAutocomplete";
import RichTextHtmlEditor from "./RichTextHtmlEditor";
import OpeningHoursEditor, { hoursPayload, hoursStateFrom, validateHours, type HoursState, type OpeningHours } from "./OpeningHoursEditor";
import { lithuanianCities } from "../pages/resourceConfig";
import { languages, type Lang, type LocalizedText } from "../pages/announcementTypes";

export type Mosque = {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  image?: string;
  descriptionHtml?: string | LocalizedText;
  phone?: string;
  email?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  hours?: string;
  openingHours?: OpeningHours;
  facilities?: string[];
  khutbahLanguages?: string[];
  donation?: { iban?: string; recipient?: string; paymentUrl?: string; note?: Partial<LocalizedText> };
  timezone?: string;
  isActive: boolean;
  sortOrder?: number;
};

export const facilityOptions = [
  { value: "parking", label: "Parking" },
  { value: "sisters-area", label: "Sisters' prayer area" },
  { value: "wudu", label: "Wudu area" },
  { value: "wheelchair", label: "Wheelchair access" },
  { value: "library", label: "Library" },
  { value: "kids-area", label: "Kids' area" },
  { value: "classes", label: "Classes" },
  { value: "funeral-services", label: "Funeral services" }
];

export const khutbahLanguageOptions = [
  { value: "ar", label: "Arabic" },
  { value: "lt", label: "Lithuanian" },
  { value: "en", label: "English" },
  { value: "ru", label: "Russian" },
  { value: "tr", label: "Turkish" }
];

type Draft = {
  name: string;
  image: string;
  city: string;
  address: string;
  lat?: number;
  lng?: number;
  timezone: string;
  phone: string;
  email: string;
  website: string;
  instagram: string;
  facebook: string;
  description: LocalizedText;
  descriptionWasSingle: boolean;
  /** The old one-language description, sent back unchanged unless the admin edits it. */
  originalSingle?: string;
  hours: HoursState;
  facilities: string[];
  khutbahLanguages: string[];
  iban: string;
  recipient: string;
  paymentUrl: string;
  note: LocalizedText;
  isActive: boolean;
  sortOrder: string;
};

const emptyText = (): LocalizedText => ({ en: "", ru: "", lt: "" });

function draftFrom(mosque?: Mosque): Draft {
  const description = mosque?.descriptionHtml;
  const single = typeof description === "string";
  return {
    name: mosque?.name ?? "",
    image: mosque?.image ?? "",
    city: mosque?.city ?? "Vilnius",
    address: mosque?.address ?? "",
    lat: mosque?.lat,
    lng: mosque?.lng,
    timezone: mosque?.timezone ?? "Europe/Vilnius",
    phone: mosque?.phone ?? "",
    email: mosque?.email ?? "",
    website: mosque?.website ?? "",
    instagram: mosque?.instagram ?? "",
    facebook: mosque?.facebook ?? "",
    // An old single-language description is copied into all three languages to start from.
    description: single
      ? { en: description, ru: description, lt: description }
      : { en: description?.en ?? "<p></p>", ru: description?.ru ?? "<p></p>", lt: description?.lt ?? "<p></p>" },
    descriptionWasSingle: single && Boolean(description),
    originalSingle: single ? description : undefined,
    hours: hoursStateFrom(mosque?.openingHours, mosque?.hours, false),
    facilities: mosque?.facilities ?? [],
    khutbahLanguages: mosque?.khutbahLanguages ?? [],
    iban: mosque?.donation?.iban ?? "",
    recipient: mosque?.donation?.recipient ?? "",
    paymentUrl: mosque?.donation?.paymentUrl ?? "",
    note: { ...emptyText(), ...mosque?.donation?.note },
    isActive: mosque?.isActive ?? true,
    sortOrder: mosque?.sortOrder == null ? "" : String(mosque.sortOrder)
  };
}

const hasText = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
const isLink = (value: string) => !value || /^https?:\/\/\S+\.\S+/i.test(value.trim());

function validate(draft: Draft) {
  if (!draft.name.trim()) return "Write the mosque name.";
  if (!draft.city.trim()) return "Choose the city.";
  if (!draft.address || !Number.isFinite(draft.lat)) return "Pick the address from the suggestions so the mosque appears on the map.";
  const described = languages.filter((language) => hasText(draft.description[language.value]));
  if (draft.originalSingle !== undefined && languages.every((language) => draft.description[language.value] === draft.originalSingle)) return validateRest(draft);
  if (described.length && described.length < 3) return "Write the description in English, Russian and Lithuanian, or leave all three empty.";
  return validateRest(draft);
}

function validateRest(draft: Draft) {
  if (draft.email && !/^\S+@\S+\.\S+$/.test(draft.email.trim())) return "Use a valid email address.";
  for (const [label, value] of [["Website", draft.website], ["Instagram", draft.instagram], ["Facebook", draft.facebook], ["Donation link", draft.paymentUrl]] as const) {
    if (!isLink(value)) return `${label}: paste the full link, starting with https://`;
  }
  if (draft.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(draft.iban.replace(/\s+/g, "").toUpperCase())) return "The IBAN doesn't look right, e.g. LT12 1000 0111 0100 1000.";
  if (draft.iban && !draft.recipient.trim()) return "Add the account holder for the IBAN.";
  const noted = languages.filter((language) => draft.note[language.value].trim());
  if (noted.length && noted.length < 3) return "Write the donation note in all three languages, or leave it empty.";
  return validateHours(draft.hours);
}

function toPayload(draft: Draft) {
  const describedAll = languages.every((language) => hasText(draft.description[language.value]));
  const untouchedSingle = draft.originalSingle !== undefined && languages.every((language) => draft.description[language.value] === draft.originalSingle);
  return {
    name: draft.name.trim(),
    image: draft.image,
    city: draft.city.trim(),
    address: draft.address,
    lat: draft.lat,
    lng: draft.lng,
    timezone: draft.timezone,
    phone: draft.phone,
    email: draft.email.trim(),
    website: draft.website.trim(),
    instagram: draft.instagram.trim(),
    facebook: draft.facebook.trim(),
    descriptionHtml: untouchedSingle ? draft.originalSingle : describedAll ? draft.description : { en: "", ru: "", lt: "" },
    ...hoursPayload(draft.hours),
    facilities: draft.facilities,
    khutbahLanguages: draft.khutbahLanguages,
    donation: { iban: draft.iban, recipient: draft.recipient, paymentUrl: draft.paymentUrl.trim(), note: draft.note },
    isActive: draft.isActive,
    sortOrder: draft.sortOrder
  };
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Paper sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "1.05rem" }}>{title}</Typography>
      {hint && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{hint}</Typography>}
      <Stack spacing={2} sx={{ mt: hint ? 0 : 2 }}>{children}</Stack>
    </Paper>
  );
}

function ToggleChips({ options, value, onChange }: { options: Array<{ value: string; label: string }>; value: string[]; onChange: (value: string[]) => void }) {
  return (
    <Stack direction="row" gap={1} flexWrap="wrap">
      {options.map((option) => {
        const selected = value.includes(option.value);
        return (
          <Chip
            key={option.value}
            label={option.label}
            icon={selected ? <CheckCircleIcon /> : undefined}
            color={selected ? "primary" : "default"}
            variant={selected ? "filled" : "outlined"}
            onClick={() => onChange(selected ? value.filter((item) => item !== option.value) : [...value, option.value])}
          />
        );
      })}
    </Stack>
  );
}

type Props = {
  mosque?: Mosque;
  onSaved: (mosque: Mosque) => void;
  onCancel?: () => void;
};

/** Create or edit a mosque profile on the page (not in a dialog), with a sticky save bar for phones. */
export default function MosqueProfileForm({ mosque, onSaved, onCancel }: Props) {
  const { isAdmin } = useAuth();
  const initial = useMemo(() => draftFrom(mosque), [mosque]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [activeLang, setActiveLang] = useState<Lang>("en");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const patch = (value: Partial<Draft>) => {
    setSaved("");
    setDraft((latest) => ({ ...latest, ...value }));
  };

  async function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const image = await uploadImage(file);
      patch({ image });
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The photo could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    const message = validate(draft);
    if (message) {
      setError(message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = toPayload(draft);
      const { data } = mosque
        ? await api.put<Mosque>(`/api/admin/mosques/${mosque.id}`, payload)
        : await api.post<Mosque>("/api/admin/mosques", payload);
      setDraft(draftFrom(data));
      setSaved(mosque ? "Profile saved." : "Mosque created.");
      onSaved(data);
    } catch (requestError: any) {
      const body = requestError.response?.data;
      const issue = body?.issues?.fieldErrors ? Object.values(body.issues.fieldErrors as Record<string, string[]>).flat()[0] : "";
      setError(issue || body?.message || "The mosque could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box sx={{ pb: 10 }}>
      <Stack spacing={2}>
        <Section title="Name and photo">
          <TextField label="Mosque name" value={draft.name} onChange={(event) => patch({ name: event.target.value })} required />
          <Stack direction="row" spacing={2} alignItems="center">
            {draft.image ? <Avatar src={draft.image} variant="rounded" sx={{ width: 96, height: 72 }} /> : null}
            <Button component="label" variant="outlined" disabled={uploading}>
              {uploading ? "Uploading…" : draft.image ? "Change photo" : "Add photo"}
              <input hidden type="file" accept="image/*" onChange={(event) => void selectImage(event)} />
            </Button>
            {draft.image && <Button color="error" onClick={() => patch({ image: "" })}>Remove</Button>}
          </Stack>
        </Section>

        <Section title="Location" hint="Pick the address from the suggestions so the mosque shows correctly on the map.">
          <Autocomplete
            freeSolo
            options={lithuanianCities}
            value={draft.city}
            onInputChange={(_event, city) => patch({ city })}
            renderInput={(params) => <TextField {...params} label="City" required />}
          />
          <PlaceAutocomplete
            label="Address"
            value={draft.address}
            city={draft.city}
            required
            onAddressChange={(address) => patch(address === draft.address ? {} : { address, lat: undefined, lng: undefined })}
            onPlaceSelect={(place: PlaceOption) => patch({ address: place.address, lat: place.lat, lng: place.lng, city: place.city || draft.city })}
          />
          {Number.isFinite(draft.lat) && (
            <Button
              size="small"
              href={`https://www.google.com/maps/search/?api=1&query=${draft.lat},${draft.lng}`}
              target="_blank"
              rel="noreferrer"
              sx={{ alignSelf: "flex-start" }}
            >
              Check on the map
            </Button>
          )}
        </Section>

        <Section title="Contact" hint="All optional. Links must be full addresses starting with https://">
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField fullWidth label="Phone" value={draft.phone} onChange={(event) => patch({ phone: event.target.value })} placeholder="+370 600 00000" />
            <TextField fullWidth label="Email" type="email" value={draft.email} onChange={(event) => patch({ email: event.target.value })} />
          </Stack>
          <TextField label="Website" value={draft.website} onChange={(event) => patch({ website: event.target.value })} placeholder="https://" error={!isLink(draft.website)} />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField fullWidth label="Instagram" value={draft.instagram} onChange={(event) => patch({ instagram: event.target.value })} placeholder="https://instagram.com/…" error={!isLink(draft.instagram)} />
            <TextField fullWidth label="Facebook" value={draft.facebook} onChange={(event) => patch({ facebook: event.target.value })} placeholder="https://facebook.com/…" error={!isLink(draft.facebook)} />
          </Stack>
        </Section>

        <Section title="About the mosque" hint="Optional. If you write it, write it in all three languages.">
          {draft.descriptionWasSingle && <Alert severity="info">The current description has one language only. It was copied to all three tabs, so translate the Russian and Lithuanian versions.</Alert>}
          <Tabs value={activeLang} onChange={(_event, value: Lang) => setActiveLang(value)} variant="scrollable" allowScrollButtonsMobile>
            {languages.map((language) => (
              <Tab
                key={language.value}
                value={language.value}
                iconPosition="end"
                icon={hasText(draft.description[language.value]) ? <CheckCircleIcon color="success" fontSize="small" /> : <RadioButtonUncheckedIcon fontSize="small" />}
                label={language.label}
                sx={{ minHeight: 48 }}
              />
            ))}
          </Tabs>
          <RichTextHtmlEditor
            key={activeLang}
            label={`Description (${activeLang.toUpperCase()})`}
            value={draft.description[activeLang]}
            onChange={(html) => patch({ description: { ...draft.description, [activeLang]: html } })}
          />
        </Section>

        <Section title="Facilities and Jummah khutbah" hint="Shown in the app so people know what to expect.">
          <ToggleChips options={facilityOptions} value={draft.facilities} onChange={(facilities) => patch({ facilities })} />
          <Typography variant="body2" sx={{ fontWeight: 700, pt: 1 }}>Khutbah languages</Typography>
          <ToggleChips options={khutbahLanguageOptions} value={draft.khutbahLanguages} onChange={(khutbahLanguages) => patch({ khutbahLanguages })} />
        </Section>

        <Section title="Opening hours" hint="When the building is open, not the prayer times.">
          <OpeningHoursEditor
            value={draft.hours}
            onChange={(hours) => patch({ hours })}
            enabledLabel="Show opening hours in the app"
            disabledLabel="No opening hours (open for prayers only)"
          />
        </Section>

        <Section title="Donations (optional)" hint="Lets the app show a 'Support this mosque' section.">
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField fullWidth label="IBAN" value={draft.iban} onChange={(event) => patch({ iban: event.target.value })} placeholder="LT12 1000 0111 0100 1000" />
            <TextField fullWidth label="Account holder" value={draft.recipient} onChange={(event) => patch({ recipient: event.target.value })} placeholder="e.g. Vilnius Muslim Community" />
          </Stack>
          <TextField label="Online donation link" value={draft.paymentUrl} onChange={(event) => patch({ paymentUrl: event.target.value })} placeholder="https://" error={!isLink(draft.paymentUrl)} />
          <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
            {languages.map((language) => (
              <TextField
                key={language.value}
                fullWidth
                label={`Note (${language.label})`}
                placeholder={language.value === "en" ? "e.g. For the new roof" : undefined}
                value={draft.note[language.value]}
                onChange={(event) => patch({ note: { ...draft.note, [language.value]: event.target.value.slice(0, 200) } })}
              />
            ))}
          </Stack>
        </Section>

        {isAdmin && (
          <Section title="Settings (main admins)">
            <Autocomplete
              options={(Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["Europe/Vilnius"]}
              value={draft.timezone}
              onChange={(_event, timezone) => patch({ timezone: timezone ?? "Europe/Vilnius" })}
              renderInput={(params) => <TextField {...params} label="Timezone" helperText="Used for prayer times on the TV and in the app" />}
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
              <TextField label="Sort order (optional)" type="number" value={draft.sortOrder} onChange={(event) => patch({ sortOrder: event.target.value })} helperText="Lower numbers show first in the app" sx={{ width: { sm: 240 } }} />
              {!mosque && <FormControlLabel control={<Switch checked={draft.isActive} onChange={(event) => patch({ isActive: event.target.checked })} />} label="Visible in the app" />}
            </Stack>
          </Section>
        )}
      </Stack>

      <Paper
        elevation={8}
        sx={{
          position: "fixed",
          bottom: 0,
          left: { xs: 0, sm: 248 },
          right: 0,
          zIndex: 1200,
          px: { xs: 2, sm: 3 },
          py: 1.5,
          borderRadius: 0,
          display: "flex",
          alignItems: "center",
          gap: 1.5,
          flexWrap: "wrap"
        }}
      >
        <Typography variant="body2" color={error ? "error" : saved ? "success.main" : "text.secondary"} sx={{ flex: 1, minWidth: 160 }}>
          {error || saved || (dirty ? "You have unsaved changes." : "No changes.")}
        </Typography>
        {onCancel && <Button disabled={saving} onClick={onCancel}>Cancel</Button>}
        {dirty && mosque && <Button disabled={saving} onClick={() => { setDraft(initial); setError(""); }}>Undo changes</Button>}
        <Button variant="contained" disabled={saving || uploading || (!dirty && Boolean(mosque))} onClick={() => void save()}>
          {saving ? "Saving…" : mosque ? "Save changes" : "Create mosque"}
        </Button>
      </Paper>
    </Box>
  );
}
