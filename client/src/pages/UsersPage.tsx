import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel,
  FormGroup, FormHelperText, FormLabel, InputLabel, MenuItem, Paper, Select, Stack, Switch, Table, TableBody, TableCell,
  TableHead, TableRow, TextField, Typography
} from "@mui/material";
import { api, Paged } from "../api/client";
import { mosquePermissions, roleLabels, useAuth, type MosquePermission, type StaffRole } from "../auth";

type StaffUser = {
  id: string;
  email: string;
  role: StaffRole;
  mosqueId?: string;
  permissions: MosquePermission[];
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
};

type Draft = {
  id?: string;
  email: string;
  password: string;
  role: StaffRole;
  mosqueId: string;
  permissions: MosquePermission[];
  isActive: boolean;
};

type Mosque = { id: string; name: string };

const permissionLabels = new Map<string, string>(mosquePermissions.map((permission) => [permission.key, permission.label]));

export default function UsersPage() {
  const { user: me, isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<StaffUser[]>([]);
  const [total, setTotal] = useState(0);
  const [mosques, setMosques] = useState<Mosque[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [mosqueFilter, setMosqueFilter] = useState(searchParams.get("mosqueId") ?? "");
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const mosqueNames = useMemo(() => new Map(mosques.map((mosque) => [mosque.id, mosque.name])), [mosques]);
  const params = useMemo(
    () => ({ search, pageSize: 100, ...(roleFilter ? { role: roleFilter } : {}), ...(mosqueFilter ? { mosqueId: mosqueFilter } : {}) }),
    [search, roleFilter, mosqueFilter]
  );

  async function load() {
    const { data } = await api.get<Paged<StaffUser>>("/api/admin/users", { params });
    setRows(data.items);
    setTotal(data.total);
  }

  useEffect(() => {
    void load().catch((requestError: any) => setError(requestError.response?.data?.message ?? "Users could not be loaded."));
  }, [params]);

  useEffect(() => {
    if (!isAdmin) return;
    void api.get<Paged<Mosque>>("/api/admin/mosques", { params: { pageSize: 100 } }).then(({ data }) => setMosques(data.items));
  }, [isAdmin]);

  function openCreate() {
    setError("");
    setEditing({
      email: "",
      password: "",
      role: isAdmin ? (mosqueFilter ? "manager" : "admin") : "assistant",
      mosqueId: isAdmin ? mosqueFilter : me.mosqueId ?? "",
      permissions: [],
      isActive: true
    });
  }

  function openEdit(row: StaffUser) {
    setError("");
    setEditing({
      id: row.id,
      email: row.email,
      password: "",
      role: row.role,
      mosqueId: row.mosqueId ?? "",
      permissions: row.permissions ?? [],
      isActive: row.isActive
    });
  }

  function patch(values: Partial<Draft>) {
    setEditing((current) => (current ? { ...current, ...values } : current));
  }

  function togglePermission(permission: MosquePermission, checked: boolean) {
    if (!editing) return;
    patch({
      permissions: checked
        ? mosquePermissions.map((item) => item.key).filter((key) => key === permission || editing.permissions.includes(key))
        : editing.permissions.filter((key) => key !== permission)
    });
  }

  function validate(draft: Draft) {
    if (!draft.email.trim()) return "Email is required.";
    if (!draft.id && draft.password.length < 8) return "Password must be at least 8 characters.";
    if (draft.id && draft.password && draft.password.length < 8) return "Password must be at least 8 characters.";
    if (isAdmin && draft.role !== "admin" && !draft.mosqueId) return "Select the mosque for this account.";
    if (draft.role === "assistant" && draft.permissions.length === 0) return "Grant the assistant at least one feature.";
    return "";
  }

  async function save() {
    if (!editing) return;
    const validationError = validate(editing);
    if (validationError) return setError(validationError);
    setSaving(true);
    setError("");
    const payload = {
      email: editing.email.trim(),
      password: editing.password,
      isActive: editing.isActive,
      permissions: editing.role === "assistant" ? editing.permissions : [],
      ...(isAdmin ? { role: editing.role, mosqueId: editing.role === "admin" ? "" : editing.mosqueId } : {})
    };
    try {
      if (editing.id) await api.put(`/api/admin/users/${editing.id}`, payload);
      else await api.post("/api/admin/users", payload);
      setEditing(null);
      await load();
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(row: StaffUser) {
    if (!confirm(`Deactivate ${row.email}? They will no longer be able to sign in.`)) return;
    try {
      await api.delete(`/api/admin/users/${row.id}`);
      await load();
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "Deactivation failed");
    }
  }

  const title = isAdmin ? "Users" : "Assistants";

  return (
    <>
      <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" sx={{ fontSize: { xs: "2rem", sm: "2.125rem" } }}>{title}</Typography>
          <Typography color="text.secondary">
            {isAdmin
              ? `${total} accounts. Main admins manage everything; mosque managers and assistants only see their own mosque.`
              : `${total} assistants for ${me.mosqueName ?? "your mosque"}. Choose which features each assistant can manage.`}
          </Typography>
        </Box>
        <Button variant="contained" onClick={openCreate} sx={{ width: { xs: "100%", sm: "auto" }, flexShrink: 0 }}>
          {isAdmin ? "Create user" : "Create assistant"}
        </Button>
      </Stack>

      {error && !editing && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField label="Search email" value={search} onChange={(event) => setSearch(event.target.value)} size="small" fullWidth sx={{ maxWidth: { md: 360 } }} />
          {isAdmin && (
            <>
              <FormControl size="small" sx={{ width: { xs: "100%", md: 200 } }}>
                <InputLabel>Role</InputLabel>
                <Select label="Role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
                  <MenuItem value="">All</MenuItem>
                  {(Object.keys(roleLabels) as StaffRole[]).map((role) => <MenuItem key={role} value={role}>{roleLabels[role]}</MenuItem>)}
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ width: { xs: "100%", md: 240 } }}>
                <InputLabel>Mosque</InputLabel>
                <Select label="Mosque" value={mosqueFilter} onChange={(event) => setMosqueFilter(event.target.value)}>
                  <MenuItem value="">All</MenuItem>
                  {mosques.map((mosque) => <MenuItem key={mosque.id} value={mosque.id}>{mosque.name}</MenuItem>)}
                </Select>
              </FormControl>
            </>
          )}
        </Stack>
      </Paper>

      <Paper sx={{ overflowX: "auto", width: "100%" }}>
        <Table size="small" sx={{ minWidth: 760 }}>
          <TableHead>
            <TableRow>
              <TableCell>Email</TableCell>
              {isAdmin && <TableCell>Role</TableCell>}
              {isAdmin && <TableCell>Mosque</TableCell>}
              <TableCell>Feature access</TableCell>
              <TableCell>Active</TableCell>
              <TableCell>Last login</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.email}</TableCell>
                {isAdmin && <TableCell>{roleLabels[row.role] ?? row.role}</TableCell>}
                {isAdmin && <TableCell>{row.mosqueId ? mosqueNames.get(row.mosqueId) ?? row.mosqueId : "-"}</TableCell>}
                <TableCell>
                  {row.role === "assistant" ? (
                    <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap">
                      {row.permissions.length
                        ? row.permissions.map((permission) => <Chip key={permission} size="small" label={permissionLabels.get(permission) ?? permission} />)
                        : "None"}
                    </Stack>
                  ) : row.role === "manager" ? "All features for their mosque" : "Everything"}
                </TableCell>
                <TableCell>{row.isActive ? "Yes" : "No"}</TableCell>
                <TableCell>{row.lastLoginAt ? new Date(row.lastLoginAt).toLocaleString() : "-"}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  <Button size="small" onClick={() => openEdit(row)}>Edit</Button>
                  {row.isActive && <Button size="small" color="error" onClick={() => void deactivate(row)}>Deactivate</Button>}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={isAdmin ? 7 : 5} align="center" sx={{ py: 4, color: "text.secondary" }}>
                  {isAdmin ? "No users match these filters." : "No assistants yet. Create one and choose the features they can manage."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={Boolean(editing)} onClose={() => !saving && setEditing(null)} maxWidth="sm" fullWidth sx={{ "& .MuiDialog-paper": { m: { xs: 1, sm: 4 }, width: { xs: "calc(100% - 16px)", sm: "100%" } } }}>
        <DialogTitle>{editing?.id ? "Edit" : "Create"} {isAdmin ? "user" : "assistant"}</DialogTitle>
        <DialogContent>
          {editing && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              {error && <Alert severity="error">{error}</Alert>}
              <TextField label="Email" type="email" value={editing.email} onChange={(event) => patch({ email: event.target.value })} required />
              <TextField
                label="Password"
                type="password"
                value={editing.password}
                onChange={(event) => patch({ password: event.target.value })}
                required={!editing.id}
                helperText={editing.id ? "Leave blank to keep the current password." : "At least 8 characters."}
              />
              {isAdmin && (
                <FormControl required>
                  <InputLabel>Role</InputLabel>
                  <Select label="Role" value={editing.role} onChange={(event) => patch({ role: event.target.value as StaffRole })}>
                    {(Object.keys(roleLabels) as StaffRole[]).map((role) => <MenuItem key={role} value={role}>{roleLabels[role]}</MenuItem>)}
                  </Select>
                  <FormHelperText>
                    {editing.role === "admin" && "Full access to every mosque and all global settings."}
                    {editing.role === "manager" && "Manages everything for one mosque and can create assistants."}
                    {editing.role === "assistant" && "Manages only the checked features for one mosque."}
                  </FormHelperText>
                </FormControl>
              )}
              {isAdmin && editing.role !== "admin" && (
                <FormControl required>
                  <InputLabel>Mosque</InputLabel>
                  <Select label="Mosque" value={editing.mosqueId} onChange={(event) => patch({ mosqueId: event.target.value })}>
                    {mosques.map((mosque) => <MenuItem key={mosque.id} value={mosque.id}>{mosque.name}</MenuItem>)}
                  </Select>
                </FormControl>
              )}
              {editing.role === "assistant" && (
                <FormControl component="fieldset">
                  <Stack direction="row" alignItems="center" justifyContent="space-between">
                    <FormLabel component="legend">Features this assistant can manage</FormLabel>
                    <Button
                      size="small"
                      onClick={() => patch({
                        permissions: editing.permissions.length === mosquePermissions.length ? [] : mosquePermissions.map((item) => item.key)
                      })}
                    >
                      {editing.permissions.length === mosquePermissions.length ? "Clear all" : "Select all"}
                    </Button>
                  </Stack>
                  <FormHelperText sx={{ mx: 0, mb: 1 }}>Each checked feature allows viewing, creating, editing and deleting it.</FormHelperText>
                  <FormGroup sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                    {mosquePermissions.map((permission) => (
                      <FormControlLabel
                        key={permission.key}
                        label={permission.label}
                        control={
                          <Checkbox
                            checked={editing.permissions.includes(permission.key)}
                            onChange={(event) => togglePermission(permission.key, event.target.checked)}
                          />
                        }
                      />
                    ))}
                  </FormGroup>
                </FormControl>
              )}
              <FormControlLabel
                control={<Switch checked={editing.isActive} onChange={(event) => patch({ isActive: event.target.checked })} />}
                label="Active"
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="contained" disabled={saving} onClick={() => void save()}>{saving ? "Saving..." : "Save"}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
