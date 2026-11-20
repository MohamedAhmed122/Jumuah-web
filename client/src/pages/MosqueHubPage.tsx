import { ReactNode, useCallback, useEffect, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CampaignOutlinedIcon from "@mui/icons-material/CampaignOutlined";
import EventAvailableOutlinedIcon from "@mui/icons-material/EventAvailableOutlined";
import MapOutlinedIcon from "@mui/icons-material/MapOutlined";
import MosqueOutlinedIcon from "@mui/icons-material/MosqueOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, Paged } from "../api/client";
import { mosquePermissions, roleLabels, useAuth, type MosquePermission, type StaffRole } from "../auth";
import MosqueProfileForm, { facilityOptions, khutbahLanguageOptions, type Mosque } from "../components/MosqueProfileForm";
import IqamaTimesPage from "./IqamaTimesPage";
import JummahTimesPage from "./JummahTimesPage";
import PrayerTimesPage from "./PrayerTimesPage";
import { checkIcon, type CheckItem } from "./MosquesPage";

type PrayerRow = { key: string; label: string; athan?: string; iqama?: string; iqamaNextDay?: boolean; iqamaRule?: string };
type Overview = {
  today: string;
  timezone: string;
  prayers: PrayerRow[];
  checklist: CheckItem[];
  team?: { managers: number; assistants: number };
  content: { announcements: number; upcomingEvents: number; notifications: number };
};
type TeamMember = { id: string; email: string; role: StaffRole; permissions: MosquePermission[]; isActive: boolean; lastLoginAt?: string };
type TabKey = "overview" | "profile" | "prayer" | "iqama" | "jummah" | "team";

/** Which checklist item is fixed in which tab. */
const fixTab: Record<string, TabKey> = { timetable: "prayer", today: "prayer", iqama: "iqama", jummah: "jummah", team: "team", photo: "profile" };

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function ShortcutCard({ icon, title, value, to }: { icon: ReactNode; title: string; value: string; to: string }) {
  return (
    <Paper component={RouterLink} to={to} variant="outlined" sx={{ p: 2, display: "flex", gap: 1.5, alignItems: "center", textDecoration: "none", color: "inherit", height: "100%", "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" } }}>
      <Avatar sx={{ bgcolor: "action.hover", color: "primary.main" }}>{icon}</Avatar>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{value}</Typography>
      </Box>
    </Paper>
  );
}

export default function MosqueHubPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAdmin, can, user } = useAuth();
  const [mosque, setMosque] = useState<Mosque | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [busy, setBusy] = useState(false);

  const canManageTeam = isAdmin || user.role === "manager";
  const tabs: Array<{ key: TabKey; label: string; show: boolean }> = [
    { key: "overview", label: "Overview", show: true },
    { key: "profile", label: "Profile", show: can("mosque-profile") },
    { key: "prayer", label: "Prayer times", show: can("prayer-times") },
    { key: "iqama", label: "IQama", show: can("iqama-times") },
    { key: "jummah", label: "Jummah", show: can("jummah-times") },
    { key: "team", label: isAdmin ? "Team" : "Assistants", show: canManageTeam }
  ];
  const visibleTabs = tabs.filter((tab) => tab.show);
  const requested = searchParams.get("tab") as TabKey | null;
  const tab: TabKey = visibleTabs.some((item) => item.key === requested) ? requested! : "overview";
  const setTab = (next: TabKey) => setSearchParams(next === "overview" ? {} : { tab: next }, { replace: true });

  const loadOverview = useCallback(() => {
    void api.get<Overview>(`/api/admin/mosques/${id}/overview`).then(({ data }) => setOverview(data)).catch(() => undefined);
  }, [id]);

  useEffect(() => {
    setMosque(null);
    setOverview(null);
    setTeam(null);
    void api.get<Mosque>(`/api/admin/mosques/${id}`)
      .then(({ data }) => setMosque(data))
      .catch((requestError: any) => setError(requestError.response?.data?.message ?? "The mosque could not be loaded."));
    loadOverview();
  }, [id, loadOverview]);

  useEffect(() => {
    if (tab !== "team" || team) return;
    void api.get<Paged<TeamMember>>("/api/admin/users", { params: { mosqueId: id, pageSize: 100 } }).then(({ data }) => setTeam(data.items));
  }, [tab, team, id]);

  async function setActive(active: boolean) {
    if (!mosque) return;
    setBusy(true);
    try {
      const { data } = active
        ? await api.post<Mosque>(`/api/admin/mosques/${mosque.id}/reactivate`)
        : await api.delete<Mosque>(`/api/admin/mosques/${mosque.id}`);
      setMosque(data);
      setConfirmDeactivate(false);
      loadOverview();
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "That didn't work, please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !mosque) return <Alert severity="error">{error}</Alert>;
  if (!mosque) return <Stack alignItems="center" sx={{ py: 8 }}><CircularProgress /></Stack>;

  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${mosque.lat},${mosque.lng}`;
  const problems = overview?.checklist.filter((item) => item.level !== "ok") ?? [];

  return (
    <>
      {isAdmin && <Button component={RouterLink} to="/mosques" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>All mosques</Button>}

      <Paper sx={{ overflow: "hidden", mb: 2 }}>
        <Stack direction={{ xs: "column", sm: "row" }}>
          <Box sx={{ width: { xs: "100%", sm: 220 }, height: { xs: 110, sm: "auto" }, minHeight: { sm: 140 }, bgcolor: "action.hover", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            {mosque.image
              ? <Box component="img" src={mosque.image} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : <MosqueOutlinedIcon sx={{ fontSize: 56, color: "text.disabled" }} />}
          </Box>
          <Box sx={{ p: { xs: 2, sm: 2.5 }, flex: 1, minWidth: 0 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="h5" sx={{ fontWeight: 700, wordBreak: "break-word" }}>{mosque.name}</Typography>
              <Chip size="small" label={mosque.isActive ? "Live in the app" : "Deactivated"} color={mosque.isActive ? "success" : "default"} />
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="flex-start" sx={{ mt: 0.75 }}>
              <PlaceOutlinedIcon fontSize="small" color="action" sx={{ mt: 0.25 }} />
              <Typography variant="body2" color="text.secondary" title={mosque.address}>
                {mosque.city} · {mosque.address.split(",").slice(0, 2).join(",").trim()}
              </Typography>
            </Stack>
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.5 }}>
              <Button size="small" variant="outlined" startIcon={<MapOutlinedIcon />} href={mapUrl} target="_blank" rel="noreferrer">Map</Button>
              {isAdmin && (mosque.isActive
                ? <Button size="small" color="error" onClick={() => setConfirmDeactivate(true)}>Deactivate</Button>
                : <Button size="small" variant="contained" color="success" disabled={busy} onClick={() => void setActive(true)}>Reactivate</Button>)}
            </Stack>
          </Box>
        </Stack>
        <Tabs value={tab} onChange={(_event, value: TabKey) => setTab(value)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile sx={{ borderTop: 1, borderColor: "divider", px: { sm: 1 } }}>
          {visibleTabs.map((item) => (
            <Tab key={item.key} value={item.key} label={item.key === "overview" && problems.length ? `Overview (${problems.length})` : item.label} />
          ))}
        </Tabs>
      </Paper>

      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      {tab === "overview" && (
        <Grid container spacing={2}>
          <Grid item xs={12} md={6}>
            <Paper sx={{ p: { xs: 2, sm: 2.5 }, height: "100%" }}>
              <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "1.05rem" }}>Today</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {overview ? `${formatDate(overview.today)} · as shown in the app and on the TV` : "Loading…"}
              </Typography>
              {overview && (
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ pl: 0 }}>Prayer</TableCell>
                      <TableCell>Athan</TableCell>
                      <TableCell>IQama</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {overview.prayers.map((prayer) => (
                      <TableRow key={prayer.key}>
                        <TableCell sx={{ pl: 0, fontWeight: 700 }}>{prayer.label}</TableCell>
                        <TableCell>{prayer.athan ?? "—"}</TableCell>
                        <TableCell>
                          {prayer.iqama ? `${prayer.iqama}${prayer.iqamaNextDay ? " (next day)" : ""}` : "—"}
                          {prayer.iqamaRule && <Typography variant="caption" color="text.secondary" display="block">{prayer.iqamaRule}</Typography>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Paper>
          </Grid>
          <Grid item xs={12} md={6}>
            <Paper sx={{ p: { xs: 2, sm: 2.5 }, height: "100%" }}>
              <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "1.05rem" }}>Setup checklist</Typography>
              <Typography variant="body2" color="text.secondary">{problems.length ? `${problems.length} thing${problems.length === 1 ? "" : "s"} to look at` : "Everything is set up."}</Typography>
              <List dense disablePadding sx={{ mt: 1 }}>
                {overview?.checklist.map((item) => {
                  const target = fixTab[item.key];
                  const canFix = item.level !== "ok" && target && visibleTabs.some((visible) => visible.key === target);
                  return (
                    <ListItem key={item.key} disableGutters secondaryAction={canFix ? <Button size="small" onClick={() => setTab(target)}>Fix</Button> : undefined} sx={{ pr: canFix ? 7 : 0 }}>
                      <ListItemIcon sx={{ minWidth: 32 }}>{checkIcon(item.level)}</ListItemIcon>
                      <ListItemText primary={item.message} primaryTypographyProps={{ variant: "body2" }} />
                    </ListItem>
                  );
                })}
              </List>
            </Paper>
          </Grid>
          <Grid item xs={12}>
            <Grid container spacing={2}>
              {can("announcements") && (
                <Grid item xs={12} sm={6} lg={3}>
                  <ShortcutCard icon={<CampaignOutlinedIcon />} title="Announcements" value={`${overview?.content.announcements ?? "…"} published`} to={`/announcements?mosqueId=${mosque.id}`} />
                </Grid>
              )}
              {can("events") && (
                <Grid item xs={12} sm={6} lg={3}>
                  <ShortcutCard icon={<EventAvailableOutlinedIcon />} title="Events" value={`${overview?.content.upcomingEvents ?? "…"} upcoming`} to={`/events?mosqueId=${mosque.id}`} />
                </Grid>
              )}
              {can("notifications") && (
                <Grid item xs={12} sm={6} lg={3}>
                  <ShortcutCard icon={<NotificationsActiveOutlinedIcon />} title="Notifications" value={`${overview?.content.notifications ?? "…"} active`} to={`/notifications?mosqueId=${mosque.id}`} />
                </Grid>
              )}
              {can("announcements", "events") && (
                <Grid item xs={12} sm={6} lg={3}>
                  <ShortcutCard icon={<CalendarMonthOutlinedIcon />} title="Calendar" value="Week view" to={`/calendar?mosqueId=${mosque.id}`} />
                </Grid>
              )}
            </Grid>
          </Grid>
          {(mosque.facilities?.length || mosque.khutbahLanguages?.length) ? (
            <Grid item xs={12}>
              <Paper sx={{ p: { xs: 2, sm: 2.5 } }}>
                <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "1.05rem", mb: 1 }}>Facilities</Typography>
                <Stack direction="row" gap={1} flexWrap="wrap">
                  {(mosque.facilities ?? []).map((value) => <Chip key={value} label={facilityOptions.find((option) => option.value === value)?.label ?? value} />)}
                  {Boolean(mosque.khutbahLanguages?.length) && (
                    <Chip variant="outlined" label={`Khutbah: ${(mosque.khutbahLanguages ?? []).map((value) => khutbahLanguageOptions.find((option) => option.value === value)?.label ?? value).join(", ")}`} />
                  )}
                </Stack>
              </Paper>
            </Grid>
          ) : null}
        </Grid>
      )}

      {tab === "profile" && (
        <MosqueProfileForm
          key={mosque.id}
          mosque={mosque}
          onSaved={(saved) => { setMosque(saved); loadOverview(); }}
        />
      )}
      {tab === "prayer" && <PrayerTimesPage key={mosque.id} mosqueId={mosque.id} embedded onSaved={loadOverview} />}
      {tab === "iqama" && <IqamaTimesPage key={mosque.id} mosqueId={mosque.id} embedded onSaved={loadOverview} />}
      {tab === "jummah" && <JummahTimesPage key={mosque.id} mosqueId={mosque.id} embedded onSaved={loadOverview} />}

      {tab === "team" && (
        <Paper sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1.5} sx={{ mb: 2 }}>
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "1.05rem" }}>{isAdmin ? "Managers and assistants" : "Assistants"}</Typography>
              <Typography variant="body2" color="text.secondary">People who can manage this mosque in the admin panel.</Typography>
            </Box>
            <Button variant="contained" onClick={() => navigate(`/users?mosqueId=${mosque.id}`)}>{isAdmin ? "Add or edit people" : "Add or edit assistants"}</Button>
          </Stack>
          {!team ? <CircularProgress size={24} /> : (
            <Stack spacing={1}>
              {team.map((member) => (
                <Paper key={member.id} variant="outlined" sx={{ p: 1.5, opacity: member.isActive ? 1 : 0.6 }}>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1} justifyContent="space-between" alignItems={{ sm: "center" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 700, wordBreak: "break-all" }}>{member.email}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {roleLabels[member.role]}{member.isActive ? "" : " · deactivated"}{member.lastLoginAt ? ` · last sign-in ${new Date(member.lastLoginAt).toLocaleDateString()}` : " · never signed in"}
                      </Typography>
                    </Box>
                    {member.role === "assistant" && (
                      <Stack direction="row" gap={0.5} flexWrap="wrap">
                        {member.permissions.map((permission) => <Chip key={permission} size="small" label={mosquePermissions.find((item) => item.key === permission)?.label ?? permission} />)}
                      </Stack>
                    )}
                  </Stack>
                </Paper>
              ))}
              {!team.length && <Typography color="text.secondary">Nobody yet.</Typography>}
            </Stack>
          )}
        </Paper>
      )}

      <Dialog open={confirmDeactivate} onClose={() => !busy && setConfirmDeactivate(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Deactivate {mosque.name}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>The mosque disappears from the app, and its managers and assistants can no longer sign in to the admin panel.</Typography>
          <Typography variant="body2" color="text.secondary">Nothing is deleted. You can reactivate it any time.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDeactivate(false)} disabled={busy}>Keep it live</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => void setActive(false)}>Deactivate</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
