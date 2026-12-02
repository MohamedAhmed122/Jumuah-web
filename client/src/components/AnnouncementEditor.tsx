import { ChangeEvent, Dispatch, ReactNode, SetStateAction, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  ListItemText,
  MenuItem,
  Radio,
  RadioGroup,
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
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import TvOutlinedIcon from "@mui/icons-material/TvOutlined";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import { api, uploadImage } from "../api/client";
import { useAuth } from "../auth";
import PlaceAutocomplete, { PlaceOption } from "./PlaceAutocomplete";
import RichTextHtmlEditor from "./RichTextHtmlEditor";
import {
  Announcement,
  AnnouncementKind,
  dateOnly,
  formatDay,
  languages,
  Lang,
  LocalizedText,
  weekdayOptions,
  Weekday
} from "../pages/announcementTypes";

type Mosque = { id: string; name: string };
export type AnnouncementDraft = {
  id?: string;
  kind: AnnouncementKind;
  title: LocalizedText;
  descriptionHtml: LocalizedText;
  image: string;
  mosqueIds: string[];
  status: "draft" | "published";
  date?: string;
  locationType: "mosque" | "outside";
  locationMosqueId: string;
  outsideLocation: { address: string; lat?: number; lng?: number };
  isPinned: boolean;
  notify: boolean;
  pushSentAt?: string;
  remind: boolean;
  reminderTime: string;
  // Mosque TV and feed
  excerpt: LocalizedText;
  category: LocalizedText;
  detailTags: LocalizedText[];
  displayOrder: string;
  // One-time announcement
  eventDate: string;
  eventEnd: string;
  visibleFrom: string;
  visibleUntil: string;
  // Legacy expiry flags, passed through unchanged on edit.
  hideAfterEndDate: boolean;
  deleteAfterEndDate: boolean;
  // Weekly class
  days: Weekday[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
};

function localDateTime(value?: string | Date) {
  const date = value ? new Date(value) : new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function localizedText(value: Partial<LocalizedText> | string | undefined, fallback = ""): LocalizedText {
  if (typeof value === "string") return { en: value, ru: fallback, lt: fallback };
  return { en: value?.en ?? fallback, ru: value?.ru ?? fallback, lt: value?.lt ?? fallback };
}

function hasText(html: string) {
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
}

export function newDraft(kind: AnnouncementKind, mosqueId: string, eventDate = ""): AnnouncementDraft {
  return {
    kind,
    title: { en: "", ru: "", lt: "" },
    descriptionHtml: { en: "<p></p>", ru: "<p></p>", lt: "<p></p>" },
    image: "",
    mosqueIds: mosqueId ? [mosqueId] : [],
    status: "draft",
    locationType: "mosque",
    locationMosqueId: mosqueId,
    outsideLocation: { address: "" },
    isPinned: false,
    notify: true,
    // Classes remind on each class day by default; a one-time reminder is opt-in.
    remind: kind === "class",
    reminderTime: "08:00",
    excerpt: { en: "", ru: "", lt: "" },
    category: { en: "", ru: "", lt: "" },
    detailTags: [],
    displayOrder: "",
    eventDate,
    eventEnd: "",
    visibleFrom: "",
    visibleUntil: "",
    hideAfterEndDate: false,
    deleteAfterEndDate: false,
    days: [],
    startTime: "",
    endTime: "",
    startDate: dateOnly(new Date()),
    endDate: ""
  };
}

export function draftFrom(item: Announcement): AnnouncementDraft {
  const kind = item.kind ?? "general";
  return {
    id: item.id,
    kind,
    title: localizedText(item.title),
    descriptionHtml: localizedText(item.descriptionHtml, "<p></p>"),
    image: item.image,
    mosqueIds: item.mosqueIds,
    status: item.status,
    date: item.date,
    locationType: item.locationType,
    locationMosqueId: item.locationMosqueId ?? "",
    outsideLocation: item.outsideLocation ?? { address: "" },
    isPinned: item.isPinned,
    notify: item.sendPushOnPublish,
    pushSentAt: item.pushSentAt,
    remind: Boolean(item.reminderTime),
    reminderTime: item.reminderTime || "08:00",
    excerpt: localizedText(item.excerpt),
    category: localizedText(item.category),
    detailTags: (item.detailTags ?? []).map((tag) => localizedText(tag)),
    displayOrder: item.displayOrder == null ? "" : String(item.displayOrder),
    eventDate: item.eventDate ? localDateTime(item.eventDate) : "",
    eventEnd: item.endDate ? localDateTime(item.endDate) : "",
    visibleFrom: item.visibleFrom ? localDateTime(item.visibleFrom) : "",
    visibleUntil: item.visibleUntil ? localDateTime(item.visibleUntil) : "",
    hideAfterEndDate: item.hideAfterEndDate,
    deleteAfterEndDate: item.deleteAfterEndDate,
    days: item.classSchedule?.days ?? [],
    startTime: item.classSchedule?.startTime ?? "",
    endTime: item.classSchedule?.endTime ?? "",
    startDate: item.classSchedule?.startDate ?? dateOnly(new Date()),
    endDate: item.classSchedule?.endDate ?? ""
  };
}

function validate(draft: AnnouncementDraft) {
  if (!draft.mosqueIds.length) return "Choose which mosque's users should see this.";
  if (languages.some((language) => !draft.title[language.value].trim())) return "Write the title in English, Russian and Lithuanian.";
  if (languages.some((language) => !hasText(draft.descriptionHtml[language.value]) && !draft.excerpt[language.value].trim())) {
    return "Write the description (or the short summary) in English, Russian and Lithuanian.";
  }
  const excerptLangs = languages.filter((language) => draft.excerpt[language.value].trim());
  if (excerptLangs.some((language) => draft.excerpt[language.value].trim().length > 300)) return "The short summary can be at most 300 characters.";
  const categoryLangs = languages.filter((language) => draft.category[language.value].trim());
  if (categoryLangs.length && categoryLangs.length < 3) return "Write the TV category in all three languages, or leave it empty in all of them.";
  if (categoryLangs.some((language) => draft.category[language.value].trim().length > 24)) return "The TV category can be at most 24 characters.";
  const tags = draft.detailTags.filter((tag) => languages.some((language) => tag[language.value].trim()));
  if (tags.length > 4) return "Use at most 4 TV detail tags.";
  if (tags.some((tag) => languages.some((language) => !tag[language.value].trim()))) return "Write every TV detail tag in all three languages.";
  if (tags.some((tag) => languages.some((language) => tag[language.value].trim().length > 30))) return "Each TV detail tag can be at most 30 characters.";
  if (draft.displayOrder && !/^\d+$/.test(draft.displayOrder)) return "Display order must be a whole number (0, 1, 2…).";
  if (!draft.image) return "Add a picture.";
  if (draft.locationType === "mosque" && !draft.locationMosqueId) return "Choose the mosque where it takes place.";
  if (draft.locationType === "outside" && (!draft.outsideLocation.address || !Number.isFinite(draft.outsideLocation.lat))) {
    return "Pick the outside address from the suggestions.";
  }
  if (draft.kind === "class") {
    if (!draft.days.length) return "Choose the day(s) of the week the class happens.";
    if (!draft.startTime) return "Set the time the class starts.";
    if (draft.endTime && draft.endTime <= draft.startTime) return "The class must end after it starts.";
    if (!draft.startDate) return "Set the first day of the course.";
    if (draft.endDate && draft.endDate < draft.startDate) return "The last day must be after the first day.";
    if (draft.remind && draft.reminderTime >= draft.startTime) return "The reminder must go out before the class starts.";
    return "";
  }
  if (draft.eventEnd && !draft.eventDate) return "Set when it starts, or clear the end time.";
  if (draft.eventDate && draft.eventEnd && draft.eventEnd < draft.eventDate) return "It must end after it starts.";
  if (draft.visibleFrom && draft.visibleUntil && draft.visibleUntil <= draft.visibleFrom) return "\"Visible until\" must be after \"Visible from\".";
  return "";
}

function toPayload(draft: AnnouncementDraft, status: "draft" | "published") {
  const common = {
    kind: draft.kind,
    title: draft.title,
    descriptionHtml: draft.descriptionHtml,
    image: draft.image,
    mosqueIds: draft.mosqueIds,
    status,
    ...(draft.date ? { date: draft.date } : {}),
    locationType: draft.locationType,
    locationMosqueId: draft.locationType === "mosque" ? draft.locationMosqueId : "",
    outsideLocation: draft.locationType === "outside" ? draft.outsideLocation : null,
    isPinned: draft.isPinned,
    sendPushOnPublish: draft.notify,
    excerpt: draft.excerpt,
    category: draft.category,
    detailTags: draft.detailTags,
    displayOrder: draft.displayOrder,
    visibleFrom: draft.visibleFrom ? new Date(draft.visibleFrom).toISOString() : null,
    visibleUntil: draft.visibleUntil ? new Date(draft.visibleUntil).toISOString() : null
  };
  if (draft.kind === "class") {
    return {
      ...common,
      reminderTime: draft.remind ? draft.reminderTime : "",
      classSchedule: { days: draft.days, startTime: draft.startTime, endTime: draft.endTime, startDate: draft.startDate, endDate: draft.endDate }
    };
  }
  return {
    ...common,
    eventDate: draft.eventDate ? new Date(draft.eventDate).toISOString() : null,
    endDate: draft.eventEnd ? new Date(draft.eventEnd).toISOString() : null,
    hideAfterEndDate: draft.eventEnd ? draft.hideAfterEndDate : false,
    deleteAfterEndDate: draft.eventEnd ? draft.deleteAfterEndDate : false,
    reminderTime: draft.remind && draft.eventDate ? draft.reminderTime : ""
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
  draft: AnnouncementDraft | null;
  mosques: Mosque[];
  onChange: Dispatch<SetStateAction<AnnouncementDraft | null>>;
  onSaved: (message: string) => void;
};

export default function AnnouncementEditor({ draft, mosques, onChange, onSaved }: Props) {
  const { isAdmin } = useAuth();
  const [activeLang, setActiveLang] = useState<Lang>("en");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const mosqueNames = new Map(mosques.map((mosque) => [mosque.id, mosque.name]));

  // Always merge into the latest state: an upload finishing later must not undo other edits.
  function patch(value: Partial<AnnouncementDraft>) {
    onChange((latest) => latest ? { ...latest, ...value } : latest);
  }

  function close() {
    if (saving) return;
    setError("");
    setActiveLang("en");
    onChange(null);
  }

  async function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      patch({ image: await uploadImage(file) });
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The picture could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function save(status: "draft" | "published") {
    if (!draft) return;
    const validationError = validate(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = toPayload(draft, status);
      const { data } = draft.id
        ? await api.put<{ recipients?: number }>(`/api/admin/announcements/${draft.id}`, payload)
        : await api.post<{ recipients?: number }>("/api/admin/announcements", payload);
      const what = draft.kind === "class" ? "Class" : "Announcement";
      const pushed = data.recipients ? ` ${data.recipients} device(s) notified.` : "";
      const verb = status === "draft" ? "saved as a draft" : draft.status === "published" ? "updated" : "published";
      setActiveLang("en");
      onChange(null);
      onSaved(`${what} ${verb}.${pushed}`);
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "It could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!draft) return null;
  const isClass = draft.kind === "class";
  const published = draft.status === "published";
  const anyCategory = languages.some((language) => draft.category[language.value].trim());
  const languageDone = (lang: Lang) => Boolean(draft.title[lang].trim())
    && (hasText(draft.descriptionHtml[lang]) || Boolean(draft.excerpt[lang].trim()))
    && (!anyCategory || Boolean(draft.category[lang].trim()))
    && draft.detailTags.every((tag) => !languages.some((language) => tag[language.value].trim()) || Boolean(tag[lang].trim()));
  const patchTag = (index: number, value: string) => patch({
    detailTags: draft.detailTags.map((tag, tagIndex) => tagIndex === index ? { ...tag, [activeLang]: value } : tag)
  });
  let step = 0;

  return (
    <Dialog open onClose={close} maxWidth="md" fullWidth sx={{ "& .MuiDialog-paper": { m: { xs: 1, sm: 4 }, width: { xs: "calc(100% - 16px)", sm: "100%" } } }}>
      <DialogTitle>
        {draft.id ? "Edit" : "New"} {isClass ? "weekly class" : "announcement"}
        <Typography variant="body2" color="text.secondary">
          {isClass
            ? "Repeats every week. Users get a reminder on the morning of each class day."
            : "A one-time notice, e.g. news, a special Jummah, an Eid program or a fundraiser."}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3.5}>
          {error && <Alert severity="error">{error}</Alert>}

          <Section step={++step} title="What is it about?" hint="Fill in all three languages. A green tick shows a language is complete.">
            <Tabs value={activeLang} onChange={(_event, value: Lang) => setActiveLang(value)} variant="scrollable" scrollButtons="auto">
              {languages.map((language) => (
                <Tab
                  key={language.value}
                  value={language.value}
                  iconPosition="end"
                  icon={languageDone(language.value) ? <CheckCircleIcon color="success" fontSize="small" /> : <RadioButtonUncheckedIcon fontSize="small" />}
                  label={language.label}
                  sx={{ minHeight: 48 }}
                />
              ))}
            </Tabs>
            <TextField
              label={`Title (${activeLang.toUpperCase()})`}
              placeholder={isClass ? "e.g. Arabic for beginners" : "e.g. Jummah this Friday starts earlier"}
              value={draft.title[activeLang]}
              onChange={(event) => patch({ title: { ...draft.title, [activeLang]: event.target.value } })}
              required
            />
            <RichTextHtmlEditor
              label={`Description (${activeLang.toUpperCase()})`}
              value={draft.descriptionHtml[activeLang]}
              onChange={(descriptionHtml) => patch({ descriptionHtml: { ...draft.descriptionHtml, [activeLang]: descriptionHtml } })}
            />
            <TextField
              label={`Short summary (${activeLang.toUpperCase()}, optional)`}
              helperText={`${draft.excerpt[activeLang].length}/300 · Plain text for the mosque TV and the push notification. Without it, the description is used.`}
              value={draft.excerpt[activeLang]}
              onChange={(event) => patch({ excerpt: { ...draft.excerpt, [activeLang]: event.target.value.slice(0, 300) } })}
              multiline
              minRows={2}
            />
            <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1.5, p: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
                <TvOutlinedIcon fontSize="small" color="action" />
                <Typography variant="body2" sx={{ fontWeight: 700 }}>On the mosque TV (optional)</Typography>
              </Stack>
              <Stack spacing={1.5}>
                <TextField
                  size="small"
                  label={`Category (${activeLang.toUpperCase()})`}
                  placeholder="e.g. Education"
                  helperText={`${draft.category[activeLang].length}/24 · Shown as a label above the title. Empty = "Event" or "Announcement".`}
                  value={draft.category[activeLang]}
                  onChange={(event) => patch({ category: { ...draft.category, [activeLang]: event.target.value.slice(0, 24) } })}
                />
                {draft.detailTags.map((tag, index) => (
                  <Stack key={index} direction="row" spacing={1} alignItems="flex-start">
                    <TextField
                      size="small"
                      fullWidth
                      label={`Detail tag ${index + 1} (${activeLang.toUpperCase()})`}
                      placeholder={["e.g. Saturdays", "e.g. 11:00 – 13:00", "e.g. Classroom 2", "e.g. Ages 6–14"][index]}
                      helperText={`${tag[activeLang].length}/30`}
                      value={tag[activeLang]}
                      onChange={(event) => patchTag(index, event.target.value.slice(0, 30))}
                    />
                    <IconButton aria-label={`Remove detail tag ${index + 1}`} onClick={() => patch({ detailTags: draft.detailTags.filter((_tag, tagIndex) => tagIndex !== index) })}>
                      <DeleteOutlineOutlinedIcon />
                    </IconButton>
                  </Stack>
                ))}
                <Box>
                  <Button size="small" startIcon={<AddIcon />} disabled={draft.detailTags.length >= 4} onClick={() => patch({ detailTags: [...draft.detailTags, { en: "", ru: "", lt: "" }] })}>
                    Add detail tag
                  </Button>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Up to 4 short chips under the text, e.g. day, time, room. Without tags the TV shows the date, time and place.
                  </Typography>
                </Box>
              </Stack>
            </Box>
            <Stack direction="row" spacing={2} alignItems="center">
              {draft.image && <Avatar src={draft.image} variant="rounded" sx={{ width: 72, height: 72 }} />}
              <Button component="label" variant="outlined" disabled={uploading}>
                {uploading ? "Uploading…" : draft.image ? "Change picture" : "Add picture *"}
                <input hidden type="file" accept="image/*" onChange={(event) => void selectImage(event)} />
              </Button>
            </Stack>
          </Section>

          {isClass ? (
            <Section step={++step} title="When does the class happen?" hint="Pick every day it repeats.">
              <ToggleButtonGroup
                value={draft.days}
                onChange={(_event, days: Weekday[]) => patch({ days })}
                color="primary"
                sx={{ flexWrap: "wrap" }}
              >
                {weekdayOptions.map((day) => <ToggleButton key={day.value} value={day.value} sx={{ px: 2 }}>{day.short}</ToggleButton>)}
              </ToggleButtonGroup>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField type="time" label="Starts at" value={draft.startTime} onChange={(event) => patch({ startTime: event.target.value })} InputLabelProps={{ shrink: true }} required fullWidth />
                <TextField type="time" label="Ends at (optional)" value={draft.endTime} onChange={(event) => patch({ endTime: event.target.value })} InputLabelProps={{ shrink: true }} fullWidth />
              </Stack>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField type="date" label="First day" value={draft.startDate} onChange={(event) => patch({ startDate: event.target.value })} InputLabelProps={{ shrink: true }} required fullWidth />
                <TextField
                  type="date"
                  label="Last day (optional)"
                  helperText="Leave empty if the course runs until you cancel it."
                  value={draft.endDate}
                  onChange={(event) => patch({ endDate: event.target.value })}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                />
              </Stack>
            </Section>
          ) : (
            <Section step={++step} title="When is it? (optional)" hint="Leave empty for news that isn't tied to a date. Events disappear from the app and TV once they're over.">
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  type="datetime-local"
                  label="Starts"
                  value={draft.eventDate}
                  onChange={(event) => patch({ eventDate: event.target.value })}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                />
                <TextField
                  type="datetime-local"
                  label="Ends (optional)"
                  value={draft.eventEnd}
                  onChange={(event) => patch({ eventEnd: event.target.value })}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                />
              </Stack>
            </Section>
          )}

          <Section step={++step} title="Notifications" hint="Push notifications go to app users who follow the selected mosque(s).">
            {published && draft.pushSentAt ? (
              <Alert severity="info">Users were notified on {new Date(draft.pushSentAt).toLocaleString()}. Saving changes won't notify them again.</Alert>
            ) : (
              <FormControlLabel
                control={<Switch checked={draft.notify} onChange={(event) => patch({ notify: event.target.checked })} />}
                label="Notify users as soon as it's published"
              />
            )}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ xs: "flex-start", sm: "center" }}>
              <FormControlLabel
                disabled={!isClass && !draft.eventDate}
                control={<Switch checked={draft.remind && (isClass || Boolean(draft.eventDate))} onChange={(event) => patch({ remind: event.target.checked })} />}
                label={isClass ? "Remind users on the morning of each class day at" : draft.eventDate ? `Remind users on ${formatDay(draft.eventDate.slice(0, 10))} at` : "Remind users on the day (set a date first)"}
              />
              {draft.remind && (isClass || draft.eventDate) && (
                <TextField type="time" size="small" value={draft.reminderTime} onChange={(event) => patch({ reminderTime: event.target.value })} sx={{ width: 140 }} />
              )}
            </Stack>
          </Section>

          <Section step={++step} title="Where?">
            <RadioGroup row value={draft.locationType} onChange={(event) => patch({ locationType: event.target.value as AnnouncementDraft["locationType"] })}>
              <FormControlLabel value="mosque" control={<Radio />} label="At a mosque" />
              <FormControlLabel value="outside" control={<Radio />} label="Somewhere else" />
            </RadioGroup>
            {draft.locationType === "mosque" ? (
              <FormControl fullWidth>
                <InputLabel>Mosque</InputLabel>
                <Select label="Mosque" value={draft.locationMosqueId} onChange={(event) => patch({ locationMosqueId: event.target.value })}>
                  {mosques.map((mosque) => <MenuItem key={mosque.id} value={mosque.id}>{mosque.name}</MenuItem>)}
                </Select>
              </FormControl>
            ) : (
              <PlaceAutocomplete
                label="Address"
                value={draft.outsideLocation.address}
                required
                onAddressChange={(address) => patch({ outsideLocation: address === draft.outsideLocation.address ? draft.outsideLocation : { address } })}
                onPlaceSelect={(place: PlaceOption) => patch({ outsideLocation: { address: place.address, lat: place.lat, lng: place.lng } })}
              />
            )}
          </Section>

          {isAdmin && (
            <Section step={++step} title="Who should see it?" hint="App users who follow any of these mosques.">
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
                <FormControl fullWidth>
                  <InputLabel>Mosques</InputLabel>
                  <Select
                    multiple
                    label="Mosques"
                    value={draft.mosqueIds}
                    onChange={(event) => patch({ mosqueIds: typeof event.target.value === "string" ? event.target.value.split(",") : event.target.value })}
                    renderValue={(selected) => selected.length === mosques.length && mosques.length > 1 ? "All mosques" : selected.map((id) => mosqueNames.get(id) ?? id).join(", ")}
                  >
                    {mosques.map((mosque) => (
                      <MenuItem key={mosque.id} value={mosque.id}>
                        <Checkbox checked={draft.mosqueIds.includes(mosque.id)} />
                        <ListItemText primary={mosque.name} />
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <Button sx={{ whiteSpace: "nowrap" }} onClick={() => patch({ mosqueIds: mosques.map((mosque) => mosque.id) })}>All mosques</Button>
              </Stack>
            </Section>
          )}

          <Section step={++step} title="Showing it in the app and on the TV">
            {!isClass && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  type="datetime-local"
                  label="Visible from (optional)"
                  helperText="Empty = as soon as it's published"
                  value={draft.visibleFrom}
                  onChange={(event) => patch({ visibleFrom: event.target.value })}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                />
                <TextField
                  type="datetime-local"
                  label="Visible until (optional)"
                  helperText={draft.eventDate ? "Empty = until the event is over" : "Empty = until you remove it"}
                  value={draft.visibleUntil}
                  onChange={(event) => patch({ visibleUntil: event.target.value })}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                />
              </Stack>
            )}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
              <TextField
                type="number"
                label="Display order (optional)"
                helperText="Lower numbers show first. Empty = newest first."
                value={draft.displayOrder}
                onChange={(event) => patch({ displayOrder: event.target.value })}
                inputProps={{ min: 0, step: 1 }}
                sx={{ width: { xs: "100%", sm: 240 } }}
              />
              <FormControlLabel
                control={<Checkbox checked={draft.isPinned} onChange={(event) => patch({ isPinned: event.target.checked })} />}
                label="Pin it above everything else"
              />
            </Stack>
          </Section>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexDirection: { xs: "column-reverse", sm: "row" }, alignItems: { xs: "stretch", sm: "center" }, gap: 1, px: { xs: 2, sm: 3 }, py: 2 }}>
        <Button disabled={saving} onClick={close}>Cancel</Button>
        <Box sx={{ flex: 1, display: { xs: "none", sm: "block" } }} />
        {published ? (
          <>
            <Button disabled={saving || uploading} onClick={() => void save("draft")}>Unpublish</Button>
            <Button variant="contained" disabled={saving || uploading} onClick={() => void save("published")}>{saving ? "Saving…" : "Save changes"}</Button>
          </>
        ) : (
          <>
            <Button variant="outlined" disabled={saving || uploading} onClick={() => void save("draft")}>Save as draft</Button>
            <Button variant="contained" disabled={saving || uploading} onClick={() => void save("published")}>
              {saving ? "Publishing…" : draft.notify ? "Publish and notify" : "Publish"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
