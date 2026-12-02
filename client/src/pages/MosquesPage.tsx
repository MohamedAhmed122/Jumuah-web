import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import MosqueOutlinedIcon from "@mui/icons-material/MosqueOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import WarningAmberOutlinedIcon from "@mui/icons-material/WarningAmberOutlined";
import { Navigate, useNavigate } from "react-router-dom";
import { api, Paged } from "../api/client";
import { useAuth } from "../auth";
import MosqueProfileForm, { type Mosque } from "../components/MosqueProfileForm";
import { lithuanianCities } from "./resourceConfig";

export type CheckItem = { key: string; level: "ok" | "warning" | "error"; message: string };
type MosqueRow = Mosque & { health?: { lastTimetableDate: string | null; managerCount: number; checklist: CheckItem[] } };

export function checkIcon(level: CheckItem["level"]) {
  if (level === "error") return <ErrorOutlineIcon color="error" fontSize="small" />;
  if (level === "warning") return <WarningAmberOutlinedIcon color="warning" fontSize="small" />;
  return <CheckCircleOutlineIcon color="success" fontSize="small" />;
}

function HealthLine({ checklist }: { checklist: CheckItem[] }) {
  const problems = checklist.filter((item) => item.level !== "ok" && item.key !== "inactive");
  if (!problems.length) {
    return (
      <Stack direction="row" spacing={0.75} alignItems="center">
        {checkIcon("ok")}
        <Typography variant="body2" color="success.main">All set up</Typography>
      </Stack>
    );
  }
  const worst = problems.find((item) => item.level === "error") ?? problems[0];
  return (
    <Stack direction="row" spacing={0.75} alignItems="flex-start">
      <Box sx={{ pt: 0.25 }}>{checkIcon(worst.level)}</Box>
      <Typography variant="body2" color="text.secondary">
        {worst.message}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ""}
      </Typography>
    </Stack>
  );
}

export default function MosquesPage() {
  const { isAdmin, user } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<MosqueRow[]>([]);
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api.get<Paged<MosqueRow>>("/api/admin/mosques", {
        params: { search: search || undefined, city: city || undefined, active: showInactive ? undefined : "true", health: "true", pageSize: 100 }
      })
        .then(({ data }) => setRows(data.items))
        .catch((requestError: any) => setError(requestError.response?.data?.message ?? "Mosques could not be loaded."))
        .finally(() => setLoading(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [isAdmin, search, city, showInactive]);

  // Mosque staff have exactly one mosque: go straight to it.
  if (!isAdmin) return user.mosqueId ? <Navigate to={`/mosques/${user.mosqueId}`} replace /> : <Alert severity="warning">Your account isn't linked to a mosque.</Alert>;

  return (
    <>
      <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "flex-end" }} justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 700, fontSize: { xs: "1.75rem", sm: "2.125rem" } }}>Mosques</Typography>
          <Typography color="text.secondary">Open a mosque to manage its profile, prayer times, IQama, Jummah and team.</Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate("/mosques/new")}>New mosque</Button>
      </Stack>

      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
          <TextField size="small" placeholder="Search by name, city or address" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ width: { xs: "100%", sm: 300 } }} />
          <FormControl size="small" sx={{ width: { xs: "100%", sm: 200 } }}>
            <InputLabel>City</InputLabel>
            <Select label="City" value={city} onChange={(event) => setCity(event.target.value)}>
              <MenuItem value="">All cities</MenuItem>
              {lithuanianCities.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControlLabel control={<Switch checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />} label="Show deactivated" />
        </Stack>
      </Paper>

      <Grid container spacing={2}>
        {rows.map((mosque) => (
          <Grid item xs={12} sm={6} lg={4} key={mosque.id}>
            <Card sx={{ height: "100%", opacity: mosque.isActive ? 1 : 0.65 }}>
              <CardActionArea onClick={() => navigate(`/mosques/${mosque.id}`)} sx={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "stretch" }}>
                <Box sx={{ position: "relative", height: 140, bgcolor: "action.hover", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {mosque.image
                    ? <Box component="img" src={mosque.image} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : <MosqueOutlinedIcon sx={{ fontSize: 56, color: "text.disabled" }} />}
                  <Chip
                    size="small"
                    label={mosque.isActive ? "Live" : "Deactivated"}
                    color={mosque.isActive ? "success" : "default"}
                    sx={{ position: "absolute", top: 8, left: 8, bgcolor: mosque.isActive ? undefined : "background.paper" }}
                  />
                </Box>
                <CardContent sx={{ flex: 1, width: "100%" }}>
                  <Typography sx={{ fontWeight: 700 }}>{mosque.name}</Typography>
                  <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 1.25 }}>
                    <PlaceOutlinedIcon fontSize="small" color="action" />
                    <Typography variant="body2" color="text.secondary" noWrap>{mosque.city} · {mosque.address.split(",").slice(0, 2).join(",")}</Typography>
                  </Stack>
                  {mosque.health && <HealthLine checklist={mosque.health.checklist} />}
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        ))}
      </Grid>
      {!loading && !rows.length && (
        <Paper sx={{ p: 5, textAlign: "center" }}>
          <Typography color="text.secondary">No mosques match these filters.</Typography>
        </Paper>
      )}
    </>
  );
}

/** New mosque: the same profile form, then straight to the new mosque's page. */
export function MosqueCreatePage() {
  const navigate = useNavigate();
  return (
    <>
      <Box sx={{ mb: 2 }}>
        <Typography variant="h4" sx={{ fontWeight: 700, fontSize: { xs: "1.75rem", sm: "2.125rem" } }}>New mosque</Typography>
        <Typography color="text.secondary">After saving, set its prayer times, IQama, Jummah and manager from the mosque's page.</Typography>
      </Box>
      <MosqueProfileForm onSaved={(mosque) => navigate(`/mosques/${mosque.id}`, { replace: true })} onCancel={() => navigate("/mosques")} />
    </>
  );
}
