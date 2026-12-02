import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { Link as RouterLink } from "react-router-dom";
import { api } from "../api/client";
import type { BusinessCategory } from "../components/BusinessEditor";
import { languages, LocalizedText } from "./announcementTypes";

type Editing = { id?: string; section: "food" | "other"; name: LocalizedText; sortOrder: string };

export default function BusinessCategoriesPage() {
  const [items, setItems] = useState<BusinessCategory[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");

  async function load() {
    const { data } = await api.get<{ items: BusinessCategory[] }>("/api/admin/business-categories");
    setItems(data.items);
  }

  useEffect(() => {
    void load().catch((requestError: any) => setError(requestError.response?.data?.message ?? "Categories could not be loaded."));
  }, []);

  async function save() {
    if (!editing) return;
    if (languages.some((language) => !editing.name[language.value].trim())) {
      setDialogError("Write the name in English, Russian and Lithuanian.");
      return;
    }
    setSaving(true);
    setDialogError("");
    try {
      const body = { name: editing.name, sortOrder: editing.sortOrder };
      if (editing.id) await api.put(`/api/admin/business-categories/${editing.id}`, body);
      else await api.post("/api/admin/business-categories", body);
      setMessage(editing.id ? `"${editing.name.en}" updated.` : `"${editing.name.en}" added to the Others tab.`);
      setEditing(null);
      await load();
    } catch (requestError: any) {
      setDialogError(requestError.response?.data?.message ?? "The category could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: BusinessCategory) {
    if (!confirm(`Delete the category "${item.name.en}"?`)) return;
    try {
      await api.delete(`/api/admin/business-categories/${item.id}`);
      setMessage(`"${item.name.en}" deleted.`);
      await load();
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The category could not be deleted.");
    }
  }

  const table = (section: "food" | "other") => {
    const rows = items.filter((item) => item.section === section);
    return (
      <Paper sx={{ overflowX: "auto", mb: 3 }}>
        <Table size="small" sx={{ minWidth: 640 }}>
          <TableHead>
            <TableRow>
              <TableCell>English</TableCell>
              <TableCell>Russian</TableCell>
              <TableCell>Lithuanian</TableCell>
              <TableCell align="right">Businesses</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((item) => (
              <TableRow key={item.id}>
                <TableCell sx={{ fontWeight: 700 }}>{item.name.en}</TableCell>
                <TableCell>{item.name.ru}</TableCell>
                <TableCell>{item.name.lt}</TableCell>
                <TableCell align="right">{item.businessCount ?? 0}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  <Button size="small" onClick={() => { setDialogError(""); setEditing({ id: item.id, section, name: { ...item.name }, sortOrder: item.sortOrder == null ? "" : String(item.sortOrder) }); }}>
                    {section === "food" ? "Rename" : "Edit"}
                  </Button>
                  {section === "other" && <Button size="small" color="error" onClick={() => void remove(item)}>Delete</Button>}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow><TableCell colSpan={5} align="center" sx={{ py: 4, color: "text.secondary" }}>No categories yet. Add one, e.g. Mechanic, Barber or Accountant.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Paper>
    );
  };

  return (
    <>
      <Button component={RouterLink} to="/halal-places" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>Businesses</Button>
      <Stack direction={{ xs: "column", md: "row" }} alignItems={{ xs: "stretch", md: "flex-end" }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4" sx={{ fontWeight: 700, fontSize: { xs: "2rem", sm: "2.125rem" } }}>Business Categories</Typography>
          <Typography color="text.secondary">Categories app users filter by. New categories go to the Others tab.</Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setDialogError(""); setEditing({ section: "other", name: { en: "", ru: "", lt: "" }, sortOrder: "" }); }}>
          New category
        </Button>
      </Stack>

      {message && <Alert severity="success" onClose={() => setMessage("")} sx={{ mb: 2 }}>{message}</Alert>}
      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>Others tab</Typography>
        <Chip size="small" label="Services" />
      </Stack>
      {table("other")}

      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>Food tab</Typography>
        <Chip size="small" label="Fixed: rename only" />
      </Stack>
      {table("food")}

      <Dialog open={Boolean(editing)} onClose={() => !saving && setEditing(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{editing?.id ? (editing.section === "food" ? "Rename food category" : "Edit category") : "New category"}</DialogTitle>
        <DialogContent>
          {editing && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              {dialogError && <Alert severity="error">{dialogError}</Alert>}
              {languages.map((language) => (
                <TextField
                  key={language.value}
                  label={`Name (${language.label})`}
                  value={editing.name[language.value]}
                  onChange={(event) => setEditing({ ...editing, name: { ...editing.name, [language.value]: event.target.value } })}
                  placeholder={language.value === "en" ? "e.g. Mechanic" : undefined}
                  required
                />
              ))}
              <TextField
                label="Sort order (optional)"
                type="number"
                helperText="Lower numbers show first in the app's filter"
                value={editing.sortOrder}
                onChange={(event) => setEditing({ ...editing, sortOrder: event.target.value })}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
