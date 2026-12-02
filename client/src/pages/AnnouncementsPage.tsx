import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import EventRepeatOutlinedIcon from "@mui/icons-material/EventRepeatOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import PushPinOutlinedIcon from "@mui/icons-material/PushPinOutlined";
import { useSearchParams } from "react-router-dom";
import BackToMosques from "../components/BackToMosques";
import AnnouncementEditor, { AnnouncementDraft, draftFrom, newDraft } from "../components/AnnouncementEditor";
import { api, Paged } from "../api/client";
import { Announcement, AnnouncementKind, daysText, formatDay, title } from "./announcementTypes";

type Mosque = { id: string; name: string };
type ClassAction =
  | { type: "days"; item: Announcement }
  | { type: "pause"; item: Announcement }
  | { type: "resume"; item: Announcement }
  | { type: "end"; item: Announcement };

function classState(item: Announcement): { label: string; color: "success" | "warning" | "default" | "error" } {
  if (item.status === "draft") return { label: "Draft (not visible in the app)", color: "default" };
  if (item.classStatus === "ended") return { label: "Course cancelled / finished", color: "error" };
  if (item.classStatus === "paused") {
    return { label: item.pausedUntil ? `On hold, back on ${formatDay(item.pausedUntil)}` : "On hold", color: "warning" };
  }
  return { label: "Running", color: "success" };
}

const shortDate = (value: string) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Mirrors the public feed rules: visibility window, else events hide once they're over. */
function visibilityText(item: Announcement) {
  const now = Date.now();
  const end = item.visibleUntil ?? (item.eventDate ? item.endDate ?? item.eventDate : undefined);
  const prefix = item.visibleFrom && new Date(item.visibleFrom).getTime() > now ? `From ${shortDate(item.visibleFrom)} ` : "";
  if (end && new Date(end).getTime() < now) return "Hidden (over)";
  if (end) return `${prefix}until ${shortDate(end)}`.trim().replace(/^until/, "Until");
  return prefix ? `${prefix}on` : "Until removed";
}

function TypeCard({ icon, title: heading, text, example, onClick }: { icon: ReactNode; title: string; text: string; example: string; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} sx={{ flex: 1, textAlign: "left", borderRadius: 2, border: 1, borderColor: "divider", p: 2.5, alignItems: "flex-start", "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" } }}>
      <Stack spacing={1}>
        <Box sx={{ color: "primary.main" }}>{icon}</Box>
        <Typography sx={{ fontWeight: 700 }}>{heading}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
        <Typography variant="caption" color="text.secondary">{example}</Typography>
      </Stack>
    </ButtonBase>
  );
}

export default function AnnouncementsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mosques, setMosques] = useState<Mosque[]>([]);
  const [mosqueId, setMosqueId] = useState(searchParams.get("mosqueId") ?? "");
  const [rows, setRows] = useState<Announcement[]>([]);
  const requestedTab = searchParams.get("tab");
  const [tab, setTab] = useState<AnnouncementKind>(requestedTab === "class" ? "class" : "general");
  const [search, setSearch] = useState("");
  const [choosingType, setChoosingType] = useState(false);
  const [draft, setDraft] = useState<AnnouncementDraft | null>(null);
  // The last action stays set while its dialog animates closed, so the dialog text doesn't go blank.
  const [action, setActionState] = useState<ClassAction | null>(null);
  const [actionOpen, setActionOpen] = useState(false);
  const [pauseUntil, setPauseUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const createHandled = useRef(false);
  const tabChosen = useRef(false);

  const mosqueNames = useMemo(() => new Map(mosques.map((mosque) => [mosque.id, mosque.name])), [mosques]);
  const classes = rows.filter((item) => item.kind === "class");
  const general = rows.filter((item) => item.kind !== "class");

  useEffect(() => {
    void api.get<Paged<Mosque>>("/api/admin/mosques", { params: { pageSize: 100 } })
      .then(({ data }) => {
        setMosques(data.items);
        if (!mosqueId && data.items[0]) {
          setMosqueId(data.items[0].id);
          setSearchParams((current) => {
            const next = new URLSearchParams(current);
            next.set("mosqueId", data.items[0].id);
            return next;
          }, { replace: true });
        }
      })
      .catch((requestError: any) => setError(requestError.response?.data?.message ?? "Mosques could not be loaded."));
  }, []);

  async function load() {
    if (!mosqueId) return;
    const { data } = await api.get<Paged<Announcement>>("/api/admin/announcements", { params: { mosqueId, search, pageSize: 100 } });
    setRows(data.items);
    // Open on the classes tab when the mosque has classes, unless a tab was asked for.
    if (!requestedTab && !tabChosen.current) {
      tabChosen.current = true;
      setTab(data.items.some((item) => item.kind === "class") ? "class" : "general");
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((requestError: any) => setError(requestError.response?.data?.message ?? "Announcements could not be loaded."));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [mosqueId, search]);

  // Opened from the Calendar with ?create=1&eventDate=...
  useEffect(() => {
    if (createHandled.current || searchParams.get("create") !== "1" || !mosqueId) return;
    createHandled.current = true;
    tabChosen.current = true;
    setTab("general");
    setDraft(newDraft("general", mosqueId, searchParams.get("eventDate") ?? ""));
  }, [mosqueId, searchParams]);

  function startNew(kind: AnnouncementKind) {
    setChoosingType(false);
    tabChosen.current = true;
    setTab(kind);
    setDraft(newDraft(kind, mosqueId));
  }

  function changeMosque(nextMosqueId: string) {
    setMosqueId(nextMosqueId);
    setSearchParams({ mosqueId: nextMosqueId }, { replace: true });
  }

  async function remove(item: Announcement) {
    const what = item.kind === "class" ? "class" : "announcement";
    if (!confirm(`Delete this ${what} permanently? Users will NOT be notified. To tell users the course is cancelled, use "Cancel course" instead.`)) return;
    await api.delete(`/api/admin/announcements/${item.id}`);
    setMessage(`${what === "class" ? "Class" : "Announcement"} deleted.`);
    await load();
  }

  function setAction(next: ClassAction | null) {
    if (next) setActionState(next);
    setActionOpen(Boolean(next));
  }

  async function runAction(path: string, body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<{ announcement: Announcement; recipients: number }>(path, body);
      setRows((current) => current.map((row) => row.id === data.announcement.id ? data.announcement : row));
      const notified = data.announcement.status === "published" ? ` ${data.recipients} device(s) notified.` : " (Draft, so nobody was notified.)";
      setMessage(`${done}${notified}`);
      return data.announcement;
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "That didn't work, please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function toggleDay(item: Announcement, date: string, cancelled: boolean) {
    const updated = await runAction(
      `/api/admin/announcements/${item.id}/${cancelled ? "restore-date" : "cancel-date"}`,
      { date },
      cancelled ? `The class on ${formatDay(date)} is back on.` : `The class on ${formatDay(date)} is cancelled.`
    );
    if (updated) setAction({ type: "days", item: updated });
  }

  return (
    <>
      <BackToMosques />
      <Stack direction={{ xs: "column", md: "row" }} alignItems={{ xs: "stretch", md: "flex-end" }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" sx={{ fontWeight: 700, fontSize: { xs: "2rem", sm: "2.125rem" } }}>Announcements</Typography>
          <Typography color="text.secondary">Weekly classes and one-time notices for app users</Typography>
        </Box>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          {mosques.length > 1 && (
            <FormControl size="small" sx={{ width: { xs: "100%", sm: 260 } }}>
              <InputLabel>Mosque</InputLabel>
              <Select label="Mosque" value={mosqueId} onChange={(event) => changeMosque(event.target.value)}>
                {mosques.map((mosque) => <MenuItem key={mosque.id} value={mosque.id}>{mosque.name}</MenuItem>)}
              </Select>
            </FormControl>
          )}
          <Button variant="contained" startIcon={<AddIcon />} disabled={!mosqueId} onClick={() => setChoosingType(true)}>New</Button>
        </Stack>
      </Stack>

      {message && <Alert severity="success" onClose={() => setMessage("")} sx={{ mb: 2 }}>{message}</Alert>}
      {error && !draft && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      <Paper sx={{ mb: 2 }}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} sx={{ px: 2 }}>
          <Tabs value={tab} onChange={(_event, value: AnnouncementKind) => { tabChosen.current = true; setTab(value); }}>
            <Tab value="class" label={`Weekly classes (${classes.length})`} />
            <Tab value="general" label={`One-time (${general.length})`} />
          </Tabs>
          <TextField size="small" placeholder="Search by title" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ my: 1, width: { xs: "100%", sm: 260 } }} />
        </Stack>
      </Paper>

      {tab === "class" ? (
        <Stack spacing={1.5}>
          {classes.map((item) => {
            const state = classState(item);
            const schedule = item.classSchedule;
            const cancelledSoon = (item.upcomingDays ?? []).filter((day) => day.cancelled);
            const ended = item.classStatus === "ended";
            return (
              <Paper key={item.id} sx={{ p: 2 }}>
                <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between">
                  <Stack direction="row" spacing={2} sx={{ minWidth: 0 }}>
                    <Avatar src={item.image} variant="rounded" sx={{ width: 56, height: 56 }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        {item.isPinned && <PushPinOutlinedIcon color="secondary" fontSize="small" />}
                        <Typography sx={{ fontWeight: 700 }}>{title(item)}</Typography>
                        <Chip size="small" label={state.label} color={state.color} />
                      </Stack>
                      {schedule && (
                        <Typography variant="body2">
                          Every {daysText(schedule.days)} · {schedule.startTime}{schedule.endTime ? `–${schedule.endTime}` : ""}
                          <Typography component="span" variant="body2" color="text.secondary">
                            {" "}· from {formatDay(schedule.startDate)}{schedule.endDate ? ` to ${formatDay(schedule.endDate)}` : ""}
                          </Typography>
                        </Typography>
                      )}
                      {!ended && (
                        <Typography variant="body2" color="text.secondary">
                          {item.nextSession ? `Next class: ${formatDay(item.nextSession.date)} at ${item.nextSession.startTime}` : "No upcoming class"}
                          {" · "}
                          {item.reminderTime ? `Reminder at ${item.reminderTime} on class days` : "No morning reminder"}
                        </Typography>
                      )}
                      {cancelledSoon.length > 0 && (
                        <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                          <Typography variant="caption" color="text.secondary">Cancelled:</Typography>
                          {cancelledSoon.map((day) => <Chip key={day.date} size="small" variant="outlined" color="error" label={formatDay(day.date)} />)}
                        </Stack>
                      )}
                    </Box>
                  </Stack>
                  <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap alignItems="flex-start" justifyContent={{ md: "flex-end" }} sx={{ flexShrink: 0, maxWidth: { md: 380 } }}>
                    {!ended && <Button size="small" variant="outlined" onClick={() => setAction({ type: "days", item })}>Cancel a day</Button>}
                    {item.classStatus === "active" && <Button size="small" variant="outlined" color="warning" onClick={() => { setPauseUntil(""); setAction({ type: "pause", item }); }}>Put on hold</Button>}
                    {item.classStatus === "paused" && <Button size="small" variant="outlined" color="success" onClick={() => setAction({ type: "resume", item })}>Resume</Button>}
                    {!ended && <Button size="small" variant="outlined" color="error" onClick={() => setAction({ type: "end", item })}>Cancel course</Button>}
                    <Button size="small" onClick={() => setDraft(draftFrom(item))}>Edit</Button>
                    <Button size="small" color="error" onClick={() => void remove(item)}>Delete</Button>
                  </Stack>
                </Stack>
              </Paper>
            );
          })}
          {!classes.length && (
            <Paper sx={{ p: 5, textAlign: "center" }}>
              <Typography color="text.secondary" sx={{ mb: 2 }}>No weekly classes yet, e.g. Arabic every Monday and Tuesday at 17:30.</Typography>
              <Button variant="outlined" startIcon={<AddIcon />} disabled={!mosqueId} onClick={() => startNew("class")}>New weekly class</Button>
            </Paper>
          )}
        </Stack>
      ) : (
        <Paper sx={{ overflowX: "auto", width: "100%" }}>
          <Table size="small" sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell>Announcement</TableCell>
                <TableCell>When</TableCell>
                <TableCell>Visible in the app</TableCell>
                <TableCell>Status</TableCell>
                {mosques.length > 1 && <TableCell>Audience</TableCell>}
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {general.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <Avatar src={item.image} variant="rounded" />
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        {item.isPinned && <PushPinOutlinedIcon color="secondary" fontSize="small" />}
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>{title(item)}</Typography>
                      </Stack>
                    </Stack>
                  </TableCell>
                  <TableCell>
                    {item.eventDate ? new Date(item.eventDate).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "-"}
                    {item.endDate && item.eventDate && ` – ${new Date(item.endDate).toLocaleTimeString([], { timeStyle: "short" })}`}
                    {item.reminderTime && item.eventDate && <Typography variant="caption" display="block" color="text.secondary">Reminder at {item.reminderTime}</Typography>}
                  </TableCell>
                  <TableCell>{visibilityText(item)}</TableCell>
                  <TableCell>
                    <Chip size="small" label={item.status === "published" ? "Published" : "Draft"} color={item.status === "published" ? "success" : "default"} />
                    {item.pushSentAt && <Typography variant="caption" display="block" color="text.secondary">Notified {new Date(item.pushSentAt).toLocaleDateString()}</Typography>}
                  </TableCell>
                  {mosques.length > 1 && (
                    <TableCell>
                      <Stack direction="row" gap={0.5} flexWrap="wrap">
                        {item.mosqueIds.length === mosques.length ? <Chip size="small" label="All mosques" /> : item.mosqueIds.map((id) => <Chip key={id} label={mosqueNames.get(id) ?? id} size="small" />)}
                      </Stack>
                    </TableCell>
                  )}
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Button size="small" onClick={() => setDraft(draftFrom(item))}>Edit</Button>
                    <Button size="small" color="error" onClick={() => void remove(item)}>Delete</Button>
                  </TableCell>
                </TableRow>
              ))}
              {!general.length && (
                <TableRow><TableCell colSpan={6} align="center" sx={{ py: 6, color: "text.secondary" }}>No one-time announcements yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </Paper>
      )}

      <Dialog open={choosingType} onClose={() => setChoosingType(false)} maxWidth="sm" fullWidth>
        <DialogTitle>What do you want to post?</DialogTitle>
        <DialogContent>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ pt: 1 }}>
            <TypeCard
              icon={<EventRepeatOutlinedIcon fontSize="large" />}
              title="Weekly class"
              text="Repeats on the same day(s) and time every week. Users get a reminder on the morning of each class day."
              example="e.g. Arabic every Mon & Tue at 17:30, Quran on Saturdays"
              onClick={() => startNew("class")}
            />
            <TypeCard
              icon={<CampaignOutlinedIcon fontSize="large" />}
              title="One-time announcement"
              text="Something everyone should know about, sent as a push notification when you publish it."
              example="e.g. Special Jummah this Friday, Eid program, fundraiser"
              onClick={() => startNew("general")}
            />
          </Stack>
        </DialogContent>
      </Dialog>

      <AnnouncementEditor
        draft={draft}
        mosques={mosques}
        onChange={setDraft}
        onSaved={(text) => { setMessage(text); void load(); }}
      />

      <Dialog open={actionOpen && action?.type === "days"} onClose={() => !busy && setAction(null)} maxWidth="xs" fullWidth>
        <DialogTitle>
          Cancel a day
          <Typography variant="body2" color="text.secondary">Only that day is cancelled; the course continues. Users get a push notification straight away.</Typography>
        </DialogTitle>
        <DialogContent dividers>
          {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
          <Stack spacing={1}>
            {(action?.item.upcomingDays ?? []).map((day) => (
              <Stack key={day.date} direction="row" alignItems="center" justifyContent="space-between">
                <Typography sx={{ textDecoration: day.cancelled ? "line-through" : "none", color: day.cancelled || day.paused ? "text.secondary" : "text.primary" }}>
                  {formatDay(day.date)} · {action?.item.classSchedule?.startTime}
                </Typography>
                {day.paused ? (
                  <Chip size="small" label="On hold" />
                ) : day.cancelled ? (
                  <Button size="small" color="success" disabled={busy} onClick={() => action && void toggleDay(action.item, day.date, true)}>Undo, class is on</Button>
                ) : (
                  <Button size="small" color="error" variant="outlined" disabled={busy} onClick={() => action && void toggleDay(action.item, day.date, false)}>Cancel this day</Button>
                )}
              </Stack>
            ))}
            {!action?.item.upcomingDays?.length && <Typography color="text.secondary">No upcoming class days.</Typography>}
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setAction(null)} disabled={busy}>Done</Button></DialogActions>
      </Dialog>

      <Dialog open={actionOpen && action?.type === "pause"} onClose={() => !busy && setAction(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Put "{action ? title(action.item) : ""}" on hold</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2">No classes and no reminders while it's on hold, e.g. during the instructor's vacation. Users get a push notification now.</Typography>
            <TextField
              type="date"
              label="Back on (optional)"
              helperText="The class restarts automatically on this day. Leave empty to resume it yourself later."
              value={pauseUntil}
              onChange={(event) => setPauseUntil(event.target.value)}
              InputLabelProps={{ shrink: true }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAction(null)} disabled={busy}>Back</Button>
          <Button variant="contained" color="warning" startIcon={<NotificationsActiveOutlinedIcon />} disabled={busy} onClick={() => {
            if (!action) return;
            void runAction(`/api/admin/announcements/${action.item.id}/pause`, { until: pauseUntil }, "The class is on hold.").then((ok) => ok && setAction(null));
          }}>Put on hold and notify</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={actionOpen && action?.type === "resume"} onClose={() => !busy && setAction(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Resume "{action ? title(action.item) : ""}"?</DialogTitle>
        <DialogContent><Typography variant="body2">Classes and morning reminders start again on the usual schedule. Users get a push notification now.</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setAction(null)} disabled={busy}>Back</Button>
          <Button variant="contained" color="success" startIcon={<NotificationsActiveOutlinedIcon />} disabled={busy} onClick={() => {
            if (!action) return;
            void runAction(`/api/admin/announcements/${action.item.id}/resume`, {}, "The class is running again.").then((ok) => ok && setAction(null));
          }}>Resume and notify</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={actionOpen && action?.type === "end"} onClose={() => !busy && setAction(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Cancel the whole course?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            "{action ? title(action.item) : ""}" stops for good: no more reminders, and it disappears from the app. Users get one last push notification saying the course is cancelled.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Just a break? Use "Put on hold" instead.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAction(null)} disabled={busy}>Keep the course</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => {
            if (!action) return;
            void runAction(`/api/admin/announcements/${action.item.id}/end`, {}, "The course is cancelled.").then((ok) => ok && setAction(null));
          }}>Cancel course and notify</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
