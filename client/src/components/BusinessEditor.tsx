import { ChangeEvent, Dispatch, ReactNode, SetStateAction, useState } from "react";
import {
  Alert,
  Autocomplete,
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloseIcon from "@mui/icons-material/Close";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import DirectionsCarOutlinedIcon from "@mui/icons-material/DirectionsCarOutlined";
import LocalOfferOutlinedIcon from "@mui/icons-material/LocalOfferOutlined";
import { api, uploadImage } from "../api/client";
import { useAuth } from "../auth";
import PlaceAutocomplete, { PlaceOption } from "./PlaceAutocomplete";
import RichTextHtmlEditor from "./RichTextHtmlEditor";
import OpeningHoursEditor, { hoursPayload, hoursStateFrom, validateHours, type HoursState } from "./OpeningHoursEditor";
import { lithuanianCities, restaurantFoodCategories } from "../pages/resourceConfig";
import { languages, Lang, LocalizedText, weekdayOptions, Weekday } from "../pages/announcementTypes";

export type BusinessCategory = {
  id: string;
  name: LocalizedText;
  section: "food" | "other";
  legacyKey?: string;
  sortOrder?: number;
  isActive: boolean;
  businessCount?: number;
};

type DayRange = { open: string; close: string };

export type Business = {
  id: string;
  name: string;
  categoryIds: string[];
  category?: string;
  foodCategories?: string[];
  averageMealCost?: number;
  promoCode?: string;
  discountPercent?: number;
  locationType?: "shop" | "mobile";
  address?: string;
  lat?: number;
  lng?: number;
  serviceCities?: string[];
  serviceAllLithuania?: boolean;
  phone?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  whatsapp?: string;
  hours?: string;
  openingHours?: Partial<Record<Weekday, DayRange>>;
  image: string;
  gallery?: string[];
  descriptionHtml: LocalizedText | string;
  country: string;
  city: string;
  ownerMosqueId?: string;
  /** Missing on businesses added before consent was required (they are shown in the app). */
  consentStatus?: "pending" | "signed" | "withdrawn";
  isActive: boolean;
  sortOrder?: number;
};

type Draft = {
  id?: string;
  name: string;
  categoryIds: string[];
  foodCategories: string[];
  averageMealCost: string;
  promoCode: string;
  discountPercent: string;
  locationType: "shop" | "mobile";
  address: string;
  lat?: number;
  lng?: number;
  city: string;
  country: string;
  serviceCities: string[];
  serviceAllLithuania: boolean;
  phone: string;
  whatsapp: string;
  website: string;
  instagram: string;
  facebook: string;
  hoursState: HoursState;
  image: string;
  gallery: string[];
  descriptionHtml: LocalizedText;
  ownerMosqueId: string;
  isActive: boolean;
  sortOrder: string;
};


export function newBusinessDraft(categoryIds: string[] = []): Draft {
  return {
    name: "",
    categoryIds,
    foodCategories: [],
    averageMealCost: "",
    promoCode: "",
    discountPercent: "",
    locationType: "shop",
    address: "",
    city: "Vilnius",
    country: "Lithuania",
    serviceCities: [],
    serviceAllLithuania: false,
    phone: "",
    whatsapp: "",
    website: "",
    instagram: "",
    facebook: "",
    hoursState: hoursStateFrom(),
    image: "",
    gallery: [],
    descriptionHtml: { en: "<p></p>", ru: "<p></p>", lt: "<p></p>" },
    ownerMosqueId: "",
    isActive: true,
    sortOrder: ""
  };
}

export function businessDraftFrom(item: Business): Draft {
  const description = typeof item.descriptionHtml === "string"
    ? { en: item.descriptionHtml, ru: item.descriptionHtml, lt: item.descriptionHtml }
    : { en: item.descriptionHtml?.en ?? "<p></p>", ru: item.descriptionHtml?.ru ?? "<p></p>", lt: item.descriptionHtml?.lt ?? "<p></p>" };
  return {
    id: item.id,
    name: item.name,
    categoryIds: item.categoryIds ?? [],
    foodCategories: item.foodCategories ?? [],
    averageMealCost: item.averageMealCost == null ? "" : String(item.averageMealCost),
    promoCode: item.promoCode ?? "",
    discountPercent: item.discountPercent == null ? "" : String(item.discountPercent),
    locationType: item.locationType ?? "shop",
    address: item.address ?? "",
    lat: item.lat,
    lng: item.lng,
    city: item.city,
    country: item.country ?? "Lithuania",
    serviceCities: item.serviceCities ?? [],
    serviceAllLithuania: Boolean(item.serviceAllLithuania),
    phone: item.phone ?? "",
    whatsapp: item.whatsapp ?? "",
    website: item.website ?? "",
    instagram: item.instagram ?? "",
    facebook: item.facebook ?? "",
    hoursState: hoursStateFrom(item.openingHours, item.hours),
    image: item.image,
    gallery: item.gallery ?? [],
    descriptionHtml: description,
    ownerMosqueId: item.ownerMosqueId ?? "",
    isActive: item.isActive,
    sortOrder: item.sortOrder == null ? "" : String(item.sortOrder)
  };
}

function hasText(html: string) {
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
}

const isLink = (value: string) => !value || /^https?:\/\/\S+\.\S+/i.test(value.trim());

function validate(draft: Draft, categories: BusinessCategory[]) {
  if (!draft.name.trim()) return "Write the business name.";
  if (!draft.categoryIds.length) return "Choose at least one category.";
  if (!draft.image) return "Add a cover photo.";
  if (languages.some((language) => !hasText(draft.descriptionHtml[language.value]))) return "Write the description in English, Russian and Lithuanian.";
  if (draft.locationType === "shop" && (!draft.address || !Number.isFinite(draft.lat))) return "Pick the address from the suggestions.";
  if (draft.locationType === "mobile" && !draft.serviceAllLithuania && !draft.serviceCities.length) return "Choose the cities the business serves.";
  if (!draft.city) return "Choose the main city.";
  for (const [label, value] of [["Website", draft.website], ["Instagram", draft.instagram], ["Facebook", draft.facebook]] as const) {
    if (!isLink(value)) return `${label}: paste the full link, starting with https://`;
  }
  if (draft.whatsapp && !/^\+?[0-9][0-9 ()-]{5,19}$/.test(draft.whatsapp.trim())) return "WhatsApp: use a phone number, e.g. +370 600 00000.";
  const hoursError = validateHours(draft.hoursState);
  if (hoursError) return hoursError;
  if (draft.discountPercent && (Number(draft.discountPercent) < 0 || Number(draft.discountPercent) > 100)) return "Discount must be between 0 and 100%.";
  if (!categories.length) return "Categories are still loading.";
  return "";
}

function toPayload(draft: Draft) {
  return {
    name: draft.name.trim(),
    categoryIds: draft.categoryIds,
    foodCategories: draft.foodCategories,
    averageMealCost: draft.averageMealCost,
    promoCode: draft.promoCode,
    discountPercent: draft.discountPercent,
    locationType: draft.locationType,
    address: draft.address,
    lat: draft.address ? draft.lat : "",
    lng: draft.address ? draft.lng : "",
    city: draft.city,
    country: draft.country || "Lithuania",
    serviceCities: draft.serviceAllLithuania ? [] : draft.serviceCities,
    serviceAllLithuania: draft.serviceAllLithuania,
    phone: draft.phone,
    whatsapp: draft.whatsapp,
    website: draft.website.trim(),
    instagram: draft.instagram.trim(),
    facebook: draft.facebook.trim(),
    ...hoursPayload(draft.hoursState),
    image: draft.image,
    gallery: draft.gallery,
    descriptionHtml: draft.descriptionHtml,
    ownerMosqueId: draft.ownerMosqueId,
    isActive: draft.isActive,
    sortOrder: draft.sortOrder
  };
}

function Section({ step, title, hint, children }: { step: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <Box>
      <Stack direction="row" spacing={1.25} alignItems="baseline" sx={{ mb: 1.5 }}>
        <Avatar sx={{ width: 24, height: 24, fontSize: 13, bgcolor: "primary.main" }}>{step}</Avatar>
        <Box>
          <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
          {hint && <Typography variant="body2" color="text.secondary">{hint}</Typography>}
        </Box>
      </Stack>
      <Stack spacing={2} sx={{ pl: { xs: 0, sm: 4.5 } }}>{children}</Stack>
    </Box>
  );
}

type Props = {
  draft: Draft | null;
  categories: BusinessCategory[];
  mosques: Array<{ id: string; name: string }>;
  onChange: Dispatch<SetStateAction<Draft | null>>;
  /** `created` is the new business when one was just added. */
  onSaved: (message: string, created?: Business) => void;
  /** Called after an admin creates a category from inside the editor. */
  onCategoryCreated?: (category: BusinessCategory) => void;
};

export type BusinessDraft = Draft;

export default function BusinessEditor({ draft, categories, mosques, onChange, onSaved, onCategoryCreated }: Props) {
  const { isAdmin } = useAuth();
  const [activeLang, setActiveLang] = useState<Lang>("en");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [newCategory, setNewCategory] = useState<LocalizedText | null>(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");

  async function createCategory() {
    if (!newCategory) return;
    if (languages.some((language) => !newCategory[language.value].trim())) {
      setCategoryError("Write the name in English, Russian and Lithuanian.");
      return;
    }
    setCreatingCategory(true);
    setCategoryError("");
    try {
      const { data } = await api.post<BusinessCategory>("/api/admin/business-categories", { name: newCategory });
      onCategoryCreated?.({ ...data, businessCount: 0 });
      // Select the new category straight away.
      onChange((latest) => latest ? { ...latest, categoryIds: [...latest.categoryIds, data.id] } : latest);
      setNewCategory(null);
    } catch (requestError: any) {
      setCategoryError(requestError.response?.data?.message ?? "The category could not be created.");
    } finally {
      setCreatingCategory(false);
    }
  }

  if (!draft) return null;
  const current = draft;
  // Always merge into the latest state: uploads finish later and must not undo other edits.
  const patch = (value: Partial<Draft>) => onChange((latest) => latest ? { ...latest, ...value } : latest);
  const food = categories.filter((category) => category.section === "food");
  const other = categories.filter((category) => category.section === "other");
  const isRestaurant = categories.some((category) => category.legacyKey === "restaurant" && current.categoryIds.includes(category.id));
  const hasFoodTags = categories.some((category) => (category.legacyKey === "restaurant" || category.legacyKey === "fast_food") && current.categoryIds.includes(category.id));
  // Tags are case-insensitively unique, like the server stores them.
  const setTags = (values: string[]) => patch({
    foodCategories: values.map((item) => item.trim()).filter((item, index, list) => item && list.findIndex((other) => other.toLocaleLowerCase() === item.toLocaleLowerCase()) === index)
  });
  const tagSuggestions = restaurantFoodCategories
    .filter((tag) => !current.foodCategories.some((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase()))
    .slice(0, 10);
  const toggleCategory = (id: string) => patch({
    categoryIds: current.categoryIds.includes(id) ? current.categoryIds.filter((value) => value !== id) : [...current.categoryIds, id]
  });
  let step = 0;

  function close() {
    if (saving) return;
    setError("");
    setNewCategory(null);
    setCategoryError("");
    setActiveLang("en");
    onChange(null);
  }

  async function upload(event: ChangeEvent<HTMLInputElement>, target: "cover" | "gallery") {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      if (target === "cover") {
        patch({ image: await uploadImage(files[0]) });
      } else {
        const room = 6 - current.gallery.length;
        const urls: string[] = [];
        for (const file of files.slice(0, room)) urls.push(await uploadImage(file));
        onChange((latest) => latest ? { ...latest, gallery: [...latest.gallery, ...urls].slice(0, 6) } : latest);
        if (files.length > room) setError("A business can have at most 6 extra photos.");
      }
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The photo could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    const validationError = validate(current, categories);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = toPayload(current);
      let created: Business | undefined;
      if (current.id) await api.put(`/api/admin/halal-places/${current.id}`, payload);
      else created = (await api.post<Business>("/api/admin/halal-places", payload)).data;
      setActiveLang("en");
      onChange(null);
      onSaved(current.id ? `"${current.name}" updated.` : `"${current.name}" added.`, created);
    } catch (requestError: any) {
      const data = requestError.response?.data;
      const issue = data?.issues?.fieldErrors ? Object.values(data.issues.fieldErrors as Record<string, string[]>).flat()[0] : "";
      setError(issue || data?.message || "The business could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const categoryChips = (list: BusinessCategory[]) => (
    <Stack direction="row" gap={1} flexWrap="wrap">
      {list.map((category) => {
        const selected = current.categoryIds.includes(category.id);
        return (
          <Chip
            key={category.id}
            label={category.name.en}
            color={selected ? "primary" : "default"}
            variant={selected ? "filled" : "outlined"}
            icon={selected ? <CheckCircleIcon /> : undefined}
            onClick={() => toggleCategory(category.id)}
          />
        );
      })}
      {!list.length && <Typography variant="body2" color="text.secondary">No categories yet.</Typography>}
    </Stack>
  );

  return (
    <Dialog open onClose={close} maxWidth="md" fullWidth sx={{ "& .MuiDialog-paper": { m: { xs: 1, sm: 4 }, width: { xs: "calc(100% - 16px)", sm: "100%" } } }}>
      <DialogTitle>
        {current.id ? "Edit business" : "New business"}
        <Typography variant="body2" color="text.secondary">Halal food places appear in the app's Food tab; every other service appears under Others.</Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3.5}>
          {error && <Alert severity="error">{error}</Alert>}

          <Section step={++step} title="What business is it?" hint="Pick every category that fits. A business can be in both tabs.">
            <TextField label="Business name" value={current.name} onChange={(event) => patch({ name: event.target.value })} required placeholder="e.g. Ali's Garage" />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>Food tab</Typography>
              {categoryChips(food)}
              {hasFoodTags && (
                <Box sx={{ mt: 2, p: { xs: 1.5, sm: 2 }, borderRadius: 2, bgcolor: "action.hover", border: 1, borderColor: "divider" }}>
                  <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                    <LocalOfferOutlinedIcon fontSize="small" color="primary" />
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>Tags</Typography>
                    {current.foodCategories.length > 0 && <Chip size="small" label={current.foodCategories.length} />}
                  </Stack>
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
                    What people can find here, like Pizza or Kebab. Add as many as you like.
                  </Typography>
                  <Autocomplete
                    multiple
                    freeSolo
                    fullWidth
                    size="small"
                    options={restaurantFoodCategories}
                    filterSelectedOptions
                    value={current.foodCategories}
                    onChange={(_event, value) => setTags(value)}
                    renderTags={(value, getTagProps) => value.map((option, index) => (
                      <Chip {...getTagProps({ index })} key={option} size="small" color="primary" label={option} />
                    ))}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        placeholder={current.foodCategories.length ? "Add another tag…" : "Type a tag and press Enter"}
                        sx={{ bgcolor: "background.paper", borderRadius: 1 }}
                      />
                    )}
                  />
                  {tagSuggestions.length > 0 && (
                    <Stack direction="row" gap={0.75} flexWrap="wrap" alignItems="center" sx={{ mt: 1.5 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ mr: 0.5 }}>Quick add:</Typography>
                      {tagSuggestions.map((tag) => (
                        <Chip key={tag} size="small" variant="outlined" icon={<AddIcon />} label={tag} onClick={() => setTags([...current.foodCategories, tag])} sx={{ bgcolor: "background.paper" }} />
                      ))}
                    </Stack>
                  )}
                  {isRestaurant && (
                    <TextField
                      size="small"
                      label="Average meal (one person)"
                      type="number"
                      value={current.averageMealCost}
                      onChange={(event) => patch({ averageMealCost: event.target.value })}
                      InputProps={{ endAdornment: <InputAdornment position="end">€</InputAdornment> }}
                      inputProps={{ min: 0, step: 0.5 }}
                      sx={{ mt: 2, width: { xs: "100%", sm: 300 }, bgcolor: "background.paper", borderRadius: 1 }}
                    />
                  )}
                </Box>
              )}
            </Box>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>Others tab (services)</Typography>
              {categoryChips(other)}
              {isAdmin && !newCategory && (
                <Chip
                  icon={<AddIcon />}
                  label="New category"
                  variant="outlined"
                  color="primary"
                  onClick={() => { setCategoryError(""); setNewCategory({ en: "", ru: "", lt: "" }); }}
                  sx={{ mt: 1, borderStyle: "dashed" }}
                />
              )}
              {isAdmin && newCategory && (
                <Box sx={{ mt: 1.5, p: 2, border: 1, borderColor: "primary.main", borderRadius: 1.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.5 }}>New category in the Others tab</Typography>
                  {categoryError && <Alert severity="error" sx={{ mb: 1.5 }}>{categoryError}</Alert>}
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                    {languages.map((language) => (
                      <TextField
                        key={language.value}
                        size="small"
                        fullWidth
                        autoFocus={language.value === "en"}
                        label={`Name (${language.label})`}
                        placeholder={language.value === "en" ? "e.g. Mechanic" : undefined}
                        value={newCategory[language.value]}
                        onChange={(event) => { setCategoryError(""); setNewCategory({ ...newCategory, [language.value]: event.target.value }); }}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void createCategory(); } }}
                      />
                    ))}
                  </Stack>
                  <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 1.5 }}>
                    <Button size="small" disabled={creatingCategory} onClick={() => { setNewCategory(null); setCategoryError(""); }}>Cancel</Button>
                    <Button size="small" variant="contained" disabled={creatingCategory} onClick={() => void createCategory()}>
                      {creatingCategory ? "Adding…" : "Add and select"}
                    </Button>
                  </Stack>
                </Box>
              )}
            </Box>
          </Section>

          <Section step={++step} title="Photos" hint="A cover photo is required. Add up to 6 more for the gallery.">
            <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
              {current.image ? (
                <Box sx={{ position: "relative" }}>
                  <Avatar src={current.image} variant="rounded" sx={{ width: 96, height: 96 }} />
                  <Chip size="small" label="Cover" color="primary" sx={{ position: "absolute", left: 4, bottom: 4, height: 20 }} />
                </Box>
              ) : null}
              <Button component="label" variant="outlined" disabled={uploading}>
                {uploading ? "Uploading…" : current.image ? "Change cover" : "Add cover photo *"}
                <input hidden type="file" accept="image/*" onChange={(event) => void upload(event, "cover")} />
              </Button>
            </Stack>
            <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
              {current.gallery.map((url, index) => (
                <Box key={url + index} sx={{ position: "relative" }}>
                  <Avatar src={url} variant="rounded" sx={{ width: 72, height: 72 }} />
                  <IconButton
                    size="small"
                    aria-label={`Remove photo ${index + 1}`}
                    onClick={() => patch({ gallery: current.gallery.filter((_url, photoIndex) => photoIndex !== index) })}
                    sx={{ position: "absolute", top: -8, right: -8, bgcolor: "background.paper", boxShadow: 1, "&:hover": { bgcolor: "background.paper" } }}
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>
              ))}
              <Button component="label" size="small" disabled={uploading || current.gallery.length >= 6}>
                {current.gallery.length >= 6 ? "Gallery full (6)" : `Add gallery photos (${current.gallery.length}/6)`}
                <input hidden type="file" accept="image/*" multiple onChange={(event) => void upload(event, "gallery")} />
              </Button>
            </Stack>
          </Section>

          <Section step={++step} title="Description" hint="Fill in all three languages. A green tick shows a language is complete.">
            <Tabs value={activeLang} onChange={(_event, value: Lang) => setActiveLang(value)} variant="scrollable" scrollButtons="auto">
              {languages.map((language) => (
                <Tab
                  key={language.value}
                  value={language.value}
                  iconPosition="end"
                  icon={hasText(current.descriptionHtml[language.value]) ? <CheckCircleIcon color="success" fontSize="small" /> : <RadioButtonUncheckedIcon fontSize="small" />}
                  label={language.label}
                  sx={{ minHeight: 48 }}
                />
              ))}
            </Tabs>
            <RichTextHtmlEditor
              key={activeLang}
              label={`Description (${activeLang.toUpperCase()})`}
              value={current.descriptionHtml[activeLang]}
              onChange={(html) => patch({ descriptionHtml: { ...current.descriptionHtml, [activeLang]: html } })}
            />
          </Section>

          <Section step={++step} title="Where?">
            <ToggleButtonGroup exclusive color="primary" value={current.locationType} onChange={(_event, value) => value && patch({ locationType: value })} sx={{ flexWrap: "wrap" }}>
              <ToggleButton value="shop" sx={{ gap: 1, textTransform: "none" }}><StorefrontOutlinedIcon fontSize="small" /> Customers come to a shop / office</ToggleButton>
              <ToggleButton value="mobile" sx={{ gap: 1, textTransform: "none" }}><DirectionsCarOutlinedIcon fontSize="small" /> Comes to the customer</ToggleButton>
            </ToggleButtonGroup>
            <Autocomplete
              freeSolo
              options={lithuanianCities}
              value={current.city}
              onInputChange={(_event, value) => patch({ city: value })}
              renderInput={(params) => <TextField {...params} label="Main city" required sx={{ maxWidth: { sm: 320 } }} />}
            />
            {current.locationType === "shop" ? (
              <PlaceAutocomplete
                label="Address"
                value={current.address}
                city={current.city}
                required
                onAddressChange={(address) => patch(address === current.address ? {} : { address, lat: undefined, lng: undefined })}
                onPlaceSelect={(place: PlaceOption) => patch({ address: place.address, lat: place.lat, lng: place.lng, city: place.city || current.city })}
              />
            ) : (
              <>
                <FormControlLabel
                  control={<Switch checked={current.serviceAllLithuania} onChange={(event) => patch({ serviceAllLithuania: event.target.checked })} />}
                  label="Serves all of Lithuania"
                />
                {!current.serviceAllLithuania && (
                  <Autocomplete
                    multiple
                    freeSolo
                    options={lithuanianCities}
                    value={current.serviceCities}
                    onChange={(_event, value) => patch({ serviceCities: value.map((item) => item.trim()).filter(Boolean) })}
                    renderInput={(params) => <TextField {...params} label="Cities it serves" placeholder="e.g. Vilnius" required />}
                  />
                )}
                <Typography variant="caption" color="text.secondary">No address needed. App users in these cities will find the business.</Typography>
              </>
            )}
          </Section>

          <Section step={++step} title="Contact" hint="All optional. Links must be full addresses starting with https://">
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField fullWidth label="Phone" value={current.phone} onChange={(event) => patch({ phone: event.target.value })} placeholder="+370 600 00000" />
              <TextField fullWidth label="WhatsApp number" value={current.whatsapp} onChange={(event) => patch({ whatsapp: event.target.value })} placeholder="+370 600 00000" />
            </Stack>
            <TextField label="Website" value={current.website} onChange={(event) => patch({ website: event.target.value })} placeholder="https://example.lt" error={!isLink(current.website)} />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField fullWidth label="Instagram" value={current.instagram} onChange={(event) => patch({ instagram: event.target.value })} placeholder="https://instagram.com/…" error={!isLink(current.instagram)} />
              <TextField fullWidth label="Facebook" value={current.facebook} onChange={(event) => patch({ facebook: event.target.value })} placeholder="https://facebook.com/…" error={!isLink(current.facebook)} />
            </Stack>
          </Section>

          <Section step={++step} title="Opening hours">
            <OpeningHoursEditor value={current.hoursState} onChange={(hoursState) => patch({ hoursState })} />
          </Section>

          <Section step={++step} title="Offer for app users (optional)" hint="Shown in the app, e.g. a discount for community members.">
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField fullWidth label="Promo code" value={current.promoCode} onChange={(event) => patch({ promoCode: event.target.value })} placeholder="e.g. UMMAH10" />
              <TextField
                fullWidth
                label="Discount"
                type="number"
                value={current.discountPercent}
                onChange={(event) => patch({ discountPercent: event.target.value })}
                InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }}
                inputProps={{ min: 0, max: 100, step: 1 }}
              />
            </Stack>
          </Section>

          <Section step={++step} title="Visibility">
            <FormControlLabel
              control={<Switch checked={current.isActive} onChange={(event) => patch({ isActive: event.target.checked })} />}
              label={current.isActive ? "Visible in the app" : "Hidden from the app"}
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                label="Sort order (optional)"
                type="number"
                helperText="Lower numbers show first"
                value={current.sortOrder}
                onChange={(event) => patch({ sortOrder: event.target.value })}
                sx={{ width: { sm: 220 } }}
              />
              {isAdmin && (
                <FormControl fullWidth>
                  <InputLabel shrink>Managed by</InputLabel>
                  <Select label="Managed by" notched displayEmpty value={current.ownerMosqueId} onChange={(event) => patch({ ownerMosqueId: event.target.value })}>
                    <MenuItem value="">Main admins only</MenuItem>
                    {mosques.map((mosque) => <MenuItem key={mosque.id} value={mosque.id}>{mosque.name} (its manager can edit)</MenuItem>)}
                  </Select>
                </FormControl>
              )}
            </Stack>
          </Section>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Button disabled={saving} onClick={close}>Cancel</Button>
        <Button variant="contained" disabled={saving || uploading} onClick={() => void save()}>{saving ? "Saving…" : current.id ? "Save changes" : "Add business"}</Button>
      </DialogActions>
    </Dialog>
  );
}
