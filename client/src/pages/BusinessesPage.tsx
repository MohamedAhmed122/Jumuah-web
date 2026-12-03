import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardActionArea,
  CardActions,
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
  Tab,
  Tabs,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CategoryOutlinedIcon from "@mui/icons-material/CategoryOutlined";
import LocalOfferOutlinedIcon from "@mui/icons-material/LocalOfferOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import ScheduleOutlinedIcon from "@mui/icons-material/ScheduleOutlined";
import { Link as RouterLink } from "react-router-dom";
import { api, Paged } from "../api/client";
import { useAuth } from "../auth";
import BusinessAppPreview from "../components/BusinessAppPreview";
import BusinessConsentDialog from "../components/BusinessConsentDialog";
import BusinessEditor, { Business, BusinessCategory, BusinessDraft, businessDraftFrom, newBusinessDraft } from "../components/BusinessEditor";
import { lithuanianCities } from "./resourceConfig";
import { weekdayOptions } from "./announcementTypes";

type Section = "food" | "other";
type Mosque = { id: string; name: string };

function whereText(item: Business) {
  if (item.locationType === "mobile") {
    if (item.serviceAllLithuania) return "Comes to you · all of Lithuania";
    return `Comes to you · ${(item.serviceCities ?? []).join(", ") || item.city}`;
  }
  return item.address ? `${item.city} · ${item.address.split(",").slice(0, 2).join(",")}` : item.city;
}

function hoursText(item: Business) {
  if (!item.openingHours) return item.hours || "";
  const open = weekdayOptions.filter((day) => item.openingHours?.[day.value]);
  if (!open.length) return "Closed";
  const closed = weekdayOptions.filter((day) => !item.openingHours?.[day.value]).map((day) => day.short);
  return `${item.hours ?? ""}${closed.length ? ` · closed ${closed.join(", ")}` : ""}`;
}

export default function BusinessesPage() {
  const { isAdmin } = useAuth();
  const [section, setSection] = useState<Section>("food");
  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [mosques, setMosques] = useState<Mosque[]>([]);
  const [rows, setRows] = useState<Business[]>([]);
  const [totals, setTotals] = useState<Record<Section, number>>({ food: 0, other: 0 });
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [city, setCity] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [draft, setDraft] = useState<BusinessDraft | null>(null);
  const [preview, setPreview] = useState<Business | null>(null);
  const [consentFor, setConsentFor] = useState<{ business: Business; justCreated: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name.en])), [categories]);
  const sectionCategories = categories.filter((category) => category.section === section);
  const mosqueNames = useMemo(() => new Map(mosques.map((mosque) => [mosque.id, mosque.name])), [mosques]);

  useEffect(() => {
    void api.get<{ items: BusinessCategory[] }>("/api/admin/business-categories")
      .then(({ data }) => setCategories(data.items))
      .catch((requestError: any) => setError(requestError.response?.data?.message ?? "Categories could not be loaded."));
    if (isAdmin) void api.get<Paged<Mosque>>("/api/admin/mosques", { params: { pageSize: 100 } }).then(({ data }) => setMosques(data.items));
  }, [isAdmin]);

  async function load() {
    const params = { search: search || undefined, city: city || undefined, active: showHidden ? undefined : "true", pageSize: 100 };
    const [list, food, other] = await Promise.all([
      api.get<Paged<Business>>("/api/admin/halal-places", { params: { ...params, section, categoryId: categoryId || undefined } }),
      api.get<Paged<Business>>("/api/admin/halal-places", { params: { ...params, section: "food", pageSize: 1 } }),
      api.get<Paged<Business>>("/api/admin/halal-places", { params: { ...params, section: "other", pageSize: 1 } })
    ]);
    setRows(list.data.items);
    setTotals({ food: food.data.total, other: other.data.total });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((requestError: any) => setError(requestError.response?.data?.message ?? "Businesses could not be loaded."));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [section, search, categoryId, city, showHidden]);

  async function hide(item: Business) {
    if (!confirm(`Hide "${item.name}" from the app? You can show it again later by editing it.`)) return;
    try {
      await api.delete(`/api/admin/halal-places/${item.id}`);
      setMessage(`"${item.name}" is hidden from the app.`);
      await load();
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The business could not be hidden.");
    }
  }

  return (
    <>
      <Stack direction={{ xs: "column", md: "row" }} alignItems={{ xs: "stretch", md: "flex-end" }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" sx={{ fontWeight: 700, fontSize: { xs: "2rem", sm: "2.125rem" } }}>Businesses</Typography>
          <Typography color="text.secondary">Halal food places and Muslim-owned services shown in the app</Typography>
        </Box>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          {isAdmin && <Button component={RouterLink} to="/business-categories" variant="outlined" startIcon={<CategoryOutlinedIcon />}>Categories</Button>}
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDraft(newBusinessDraft(categoryId ? [categoryId] : []))}>New business</Button>
        </Stack>
      </Stack>

      {message && <Alert severity="success" onClose={() => setMessage("")} sx={{ mb: 2 }}>{message}</Alert>}
      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      <Paper sx={{ mb: 2 }}>
        <Tabs value={section} onChange={(_event, value: Section) => { setSection(value); setCategoryId(""); }} sx={{ px: 2 }}>
          <Tab value="food" label={`Food (${totals.food})`} />
          <Tab value="other" label={`Others (${totals.other})`} />
        </Tabs>
        <Stack spacing={1.5} sx={{ p: 2, pt: 1 }}>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Chip label="All categories" color={categoryId ? "default" : "primary"} variant={categoryId ? "outlined" : "filled"} onClick={() => setCategoryId("")} />
            {sectionCategories.map((category) => (
              <Chip
                key={category.id}
                label={category.name.en}
                color={categoryId === category.id ? "primary" : "default"}
                variant={categoryId === category.id ? "filled" : "outlined"}
                onClick={() => setCategoryId(category.id)}
              />
            ))}
          </Stack>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
            <TextField size="small" placeholder="Search by name, address or description" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ width: { xs: "100%", sm: 320 } }} />
            <FormControl size="small" sx={{ width: { xs: "100%", sm: 200 } }}>
              <InputLabel>City</InputLabel>
              <Select label="City" value={city} onChange={(event) => setCity(event.target.value)}>
                <MenuItem value="">All cities</MenuItem>
                {lithuanianCities.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControlLabel control={<Switch checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} />} label="Show hidden" />
          </Stack>
        </Stack>
      </Paper>

      <Grid container spacing={2}>
        {rows.map((item) => {
          const hours = hoursText(item);
          return (
            <Grid item xs={12} sm={6} lg={4} key={item.id}>
              <Card sx={{ height: "100%", display: "flex", flexDirection: "column", opacity: item.isActive ? 1 : 0.6 }}>
                <CardActionArea onClick={() => setPreview(item)} sx={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "stretch", justifyContent: "flex-start" }}>
                <Box sx={{ position: "relative", height: 140, bgcolor: "action.hover" }}>
                  {item.image && <Box component="img" src={item.image} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                  <Stack direction="row" spacing={0.5} sx={{ position: "absolute", top: 8, left: 8 }}>
                    {!item.isActive && <Chip size="small" label="Hidden" sx={{ bgcolor: "background.paper" }} />}
                    {item.isActive && item.consentStatus === "pending" && <Chip size="small" color="warning" label="Awaiting consent" />}
                    {item.isActive && item.consentStatus === "withdrawn" && <Chip size="small" color="error" label="Consent withdrawn" />}
                    {item.consentStatus === "signed" && <Chip size="small" color="success" label="Consent signed" />}
                    {Boolean(item.gallery?.length) && <Chip size="small" label={`+${item.gallery!.length} photos`} sx={{ bgcolor: "background.paper" }} />}
                  </Stack>
                </Box>
                <CardContent sx={{ flex: 1 }}>
                  <Typography sx={{ fontWeight: 700 }}>{item.name}</Typography>
                  <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ my: 1 }}>
                    {item.categoryIds.map((id) => <Chip key={id} size="small" label={categoryNames.get(id) ?? "Removed category"} />)}
                    {!item.categoryIds.length && <Chip size="small" color="warning" label="No category" />}
                  </Stack>
                  <Stack spacing={0.5}>
                    <Stack direction="row" spacing={0.75} alignItems="center">
                      <PlaceOutlinedIcon fontSize="small" color="action" />
                      <Typography variant="body2" color="text.secondary" noWrap>{whereText(item)}</Typography>
                    </Stack>
                    {hours && (
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        <ScheduleOutlinedIcon fontSize="small" color="action" />
                        <Typography variant="body2" color="text.secondary" noWrap>{hours}</Typography>
                      </Stack>
                    )}
                    {(item.promoCode || item.discountPercent) && (
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        <LocalOfferOutlinedIcon fontSize="small" color="action" />
                        <Typography variant="body2" color="text.secondary">
                          {[item.discountPercent ? `${item.discountPercent}% off` : "", item.promoCode ? `code ${item.promoCode}` : ""].filter(Boolean).join(" · ")}
                        </Typography>
                      </Stack>
                    )}
                    {isAdmin && item.ownerMosqueId && (
                      <Typography variant="caption" color="text.secondary">Managed by {mosqueNames.get(item.ownerMosqueId) ?? "a mosque"}</Typography>
                    )}
                  </Stack>
                </CardContent>
                </CardActionArea>
                <CardActions sx={{ flexWrap: "wrap", gap: 0.5, "& > :not(style) ~ :not(style)": { ml: 0 }, "& .MuiButton-root": { whiteSpace: "nowrap" } }}>
                  <Button size="small" onClick={() => setPreview(item)}>View in app</Button>
                  <Button size="small" onClick={() => setDraft(businessDraftFrom(item))}>Edit</Button>
                  <Button size="small" color={item.consentStatus === "signed" ? "inherit" : "warning"} onClick={() => setConsentFor({ business: item, justCreated: false })}>
                    {item.consentStatus === "signed" ? "Consent" : "Get consent"}
                  </Button>
                  {item.isActive && <Button size="small" color="error" onClick={() => void hide(item)}>Hide</Button>}
                </CardActions>
              </Card>
            </Grid>
          );
        })}
      </Grid>
      {!rows.length && (
        <Paper sx={{ p: 5, textAlign: "center" }}>
          <Avatar sx={{ mx: "auto", mb: 1, bgcolor: "action.hover", color: "text.secondary" }}><CategoryOutlinedIcon /></Avatar>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {section === "other" ? "No services yet, e.g. a mechanic, barber or accountant." : "No food places match these filters."}
          </Typography>
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDraft(newBusinessDraft(categoryId ? [categoryId] : []))}>New business</Button>
        </Paper>
      )}

      <BusinessAppPreview
        business={preview}
        categories={categories}
        onClose={() => setPreview(null)}
        onEdit={(item) => { setPreview(null); setDraft(businessDraftFrom(item)); }}
      />

      <BusinessConsentDialog
        business={consentFor?.business ?? null}
        justCreated={consentFor?.justCreated}
        onClose={() => setConsentFor(null)}
        onChanged={(text) => { setConsentFor(null); setMessage(text); void load(); }}
      />

      <BusinessEditor
        draft={draft}
        categories={categories}
        mosques={mosques}
        onChange={setDraft}
        onSaved={(text, created) => {
          setMessage(created ? `${text} It stays hidden from the app until the owner signs consent.` : text);
          if (created) setConsentFor({ business: created, justCreated: true });
          void load();
        }}
        onCategoryCreated={(category) => setCategories((current) => [...current, category])}
      />
    </>
  );
}
