import { ChangeEvent, useMemo, useState } from "react";
import {
  Alert, Box, Button, FormControl, InputLabel, MenuItem, Paper, Select, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography
} from "@mui/material";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import { api } from "../api/client";

type IndividualImportType = "mosques" | "prayer-times" | "iqama-times" | "jummah-times" | "announcements" | "events" | "notifications" | "halal-places" | "quiz-questions";
type ImportType = "all" | IndividualImportType;
type CsvRow = Record<string, string>;
type ImportResult = { created: number; updated: number; unchanged: number; total: number };

type ImportTemplate = { label: string; headers: string[]; example: string[]; examples?: string[][] };

const individualTemplates: Record<IndividualImportType, ImportTemplate> = {
  mosques: {
    label: "Mosques",
    headers: ["name", "city", "address", "phone", "hours", "image", "descriptionHtml", "lat", "lng", "sortOrder", "isActive"],
    example: ["Example Mosque", "Vilnius", "Example street 1, Vilnius", "+37060000000", "09:00-21:00", "https://example.com/mosque.jpg", "<p>Description</p>", "54.6872", "25.2797", "0", "true"]
  },
  "prayer-times": {
    label: "Prayer times",
    headers: ["mosqueName", "date", "fajr", "dhuhr", "asr", "maghrib", "isha"],
    example: ["Example Mosque", "2026-08-16", "04:30", "13:20", "17:15", "20:45", "22:30"]
  },
  "iqama-times": {
    label: "IQama times",
    headers: ["mosqueName", "fajrOffset", "fajrTime", "dhuhrOffset", "dhuhrTime", "asrOffset", "asrTime", "maghribOffset", "maghribTime", "ishaOffset", "ishaTime"],
    example: ["Example Mosque", "20", "", "15", "", "15", "", "", "20:10", "15", ""]
  },
  "jummah-times": {
    label: "Jumu’ah times",
    headers: ["mosqueName", "allFridays", "startDate", "endDate", "times"],
    example: ["Example Mosque", "true", "", "", "13:30|14:30"]
  },
  announcements: {
    label: "Announcements",
    headers: ["title_en", "title_ru", "title_lt", "image", "descriptionHtml_en", "descriptionHtml_ru", "descriptionHtml_lt", "mosqueNames", "date", "eventDate", "endDate", "locationType", "locationMosqueName", "outsideAddress", "outsideLat", "outsideLng", "status", "sendPushOnPublish", "hideAfterEndDate", "deleteAfterEndDate", "isPinned"],
    example: ["Community update", "Новости общины", "Bendruomenės naujienos", "https://example.com/announcement.jpg", "<p>English</p>", "<p>Русский</p>", "<p>Lietuvių</p>", "Example Mosque", "2026-08-16T10:00:00Z", "", "", "mosque", "Example Mosque", "", "", "", "draft", "false", "false", "false", "false"]
  },
  events: {
    label: "Events",
    headers: ["title_en", "title_ru", "title_lt", "image", "descriptionHtml_en", "descriptionHtml_ru", "descriptionHtml_lt", "mosqueNames", "eventDate", "endDate", "locationType", "locationMosqueName", "outsideAddress", "outsideLat", "outsideLng", "status", "registrationEnabled", "capacity", "isPinned"],
    example: ["Community dinner", "Общий ужин", "Bendruomenės vakarienė", "https://example.com/event.jpg", "<p>English</p>", "<p>Русский</p>", "<p>Lietuvių</p>", "Example Mosque", "2026-09-01T17:00:00Z", "2026-09-01T20:00:00Z", "mosque", "Example Mosque", "", "", "", "draft", "true", "100", "false"]
  },
  notifications: {
    label: "Notifications",
    headers: ["title_en", "title_ru", "title_lt", "description_en", "description_ru", "description_lt", "mosqueNames", "screen", "startsAt", "endsAt", "isDismissLocked", "repeatEnabled", "repeatDays", "repeatTime", "isActive"],
    example: ["Friday reminder", "Напоминание о пятнице", "Penktadienio priminimas", "Jumu’ah begins soon", "Джума скоро начнётся", "Penktadienio malda netrukus prasidės", "Example Mosque", "main", "2026-08-01T00:00:00Z", "2026-12-31T23:59:59Z", "false", "true", "friday", "12:00", "true"]
  },
  "halal-places": {
    label: "Businesses (halal places & services)",
    headers: ["name", "categories", "category", "foodCategories", "averageMealCost", "promoCode", "discountPercent", "locationType", "address", "lat", "lng", "serviceCities", "serviceAllLithuania", "phone", "website", "instagram", "facebook", "whatsapp", "hours", "image", "gallery", "descriptionHtml_en", "descriptionHtml_ru", "descriptionHtml_lt", "country", "city", "ownerMosqueName", "sortOrder", "isActive"],
    example: ["Example Restaurant", "Restaurant", "", "Burger|Grill", "15", "WELCOME", "10", "shop", "Example street 2, Vilnius", "54.6872", "25.2797", "", "false", "+37060000000", "https://example.com", "https://instagram.com/example", "", "+37060000000", "10:00-22:00", "https://example.com/place.jpg", "", "<p>English</p>", "<p>Русский</p>", "<p>Lietuvių</p>", "Lithuania", "Vilnius", "", "0", "true"]
  },

  "quiz-questions": {
    label: "Quiz questions",
    headers: ["question_en", "question_ru", "option1_en", "option2_en", "option3_en", "option4_en", "option1_ru", "option2_ru", "option3_ru", "option4_ru", "correctIndex", "explanation_en", "explanation_ru", "category", "isActive"],
    example: ["How many daily prayers are obligatory?", "Сколько обязательных молитв в день?", "3", "4", "5", "6", "3", "4", "5", "6", "2", "Five daily prayers are obligatory.", "Обязательны пять ежедневных молитв.", "fiqh", "true"]
  }
};

const allHeaders = [
  "dataType",
  ...Array.from(new Set(Object.values(individualTemplates).flatMap((template) => template.headers)))
];
const allExamples = Object.entries(individualTemplates).map(([dataType, template]) =>
  allHeaders.map((header) => {
    if (header === "dataType") return dataType;
    const index = template.headers.indexOf(header);
    return index < 0 ? "" : template.example[index];
  })
);
const templates: Record<ImportType, ImportTemplate> = {
  all: {
    label: "All data (one CSV)",
    headers: allHeaders,
    example: allExamples[0],
    examples: allExamples
  },
  ...individualTemplates
};

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { value += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(value); value = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(value); if (row.some((cell) => cell.trim())) rows.push(row); row = []; value = "";
    } else value += char;
  }
  row.push(value); if (row.some((cell) => cell.trim())) rows.push(row);
  if (rows.length < 2) throw new Error("CSV must contain a header and at least one data row.");
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  if (new Set(headers).size !== headers.length || headers.some((header) => !header)) throw new Error("CSV headers must be unique and non-empty.");
  return rows.slice(1).map((values) => Object.fromEntries(headers.map((header, index) => [header, (values[index] ?? "").trim()])));
}

function csvCell(value: string) { return `"${value.replace(/"/g, '""')}"`; }

export default function ImportPage() {
  const [type, setType] = useState<ImportType>("mosques");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const previewHeaders = useMemo(() => rows.length ? Object.keys(rows[0]) : [], [rows]);

  function reset(nextType?: ImportType) { if (nextType) setType(nextType); setRows([]); setFileName(""); setError(""); setResult(null); }
  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    setError(""); setResult(null);
    if (!file.name.toLowerCase().endsWith(".csv")) return setError("Choose a .csv file.");
    try {
      const parsedRows = parseCsv(await file.text());
      setRows(parsedRows);
      if (parsedRows.some((row) => row.dataType)) setType("all");
      setFileName(file.name);
    }
    catch (reason) { setRows([]); setError(reason instanceof Error ? reason.message : "CSV could not be read."); }
  }
  function downloadTemplate() {
    const template = templates[type];
    const content = [template.headers, ...(template.examples ?? [template.example])].map((line) => line.map(csvCell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `${type}-import-template.csv`; link.click(); URL.revokeObjectURL(url);
  }
  async function runImport() {
    setLoading(true); setError(""); setResult(null);
    try { const response = await api.post<ImportResult>("/api/admin/import", { type, rows }); setResult(response.data); }
    catch (reason: any) {
      const details = reason.response?.data?.errors?.slice(0, 8).map((item: { row: number; message: string }) => `Row ${item.row}: ${item.message}`).join("\n");
      setError(details || reason.response?.data?.message || "Import failed.");
    } finally { setLoading(false); }
  }

  return <Stack spacing={3}>
    <Box><Typography variant="h4">Import</Typography><Typography color="text.secondary">Seed or update database records from a CSV file. Existing records are matched without deleting other data. Use exact mosque names in reference columns and separate multiple values with |.</Typography></Box>
    <Paper sx={{ p: { xs: 2, sm: 3 } }}><Stack spacing={2}>
      <FormControl fullWidth><InputLabel>Data type</InputLabel><Select value={type} label="Data type" onChange={(event) => reset(event.target.value as ImportType)}>{Object.entries(templates).map(([key, template]) => <MenuItem key={key} value={key}>{template.label}</MenuItem>)}</Select></FormControl>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <Button variant="outlined" startIcon={<DownloadOutlinedIcon />} onClick={downloadTemplate}>Download CSV template</Button>
        <Button component="label" variant="contained" startIcon={<CloudUploadOutlinedIcon />}>Choose CSV<input hidden type="file" accept=".csv,text/csv" onChange={selectFile} /></Button>
      </Stack>
      {fileName && <Typography variant="body2">{fileName} — {rows.length} row{rows.length === 1 ? "" : "s"}</Typography>}
      {error && <Alert severity="error" sx={{ whiteSpace: "pre-line" }}>{error}</Alert>}
      {result && <Alert severity="success">Import complete: {result.created} created, {result.updated} updated, {result.unchanged} unchanged.</Alert>}
    </Stack></Paper>
    {rows.length > 0 && <Paper sx={{ p: { xs: 2, sm: 3 } }}><Stack spacing={2}>
      <Typography variant="h6">Preview (first 10 rows)</Typography>
      <TableContainer sx={{ maxHeight: 440 }}><Table size="small" stickyHeader><TableHead><TableRow><TableCell>#</TableCell>{previewHeaders.map((header) => <TableCell key={header}>{header}</TableCell>)}</TableRow></TableHead><TableBody>{rows.slice(0, 10).map((row, index) => <TableRow key={index}><TableCell>{index + 2}</TableCell>{previewHeaders.map((header) => <TableCell key={header} sx={{ minWidth: 120, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row[header]}</TableCell>)}</TableRow>)}</TableBody></Table></TableContainer>
      <Button variant="contained" disabled={loading} onClick={runImport}>{loading ? "Importing…" : `Import ${rows.length} rows`}</Button>
    </Stack></Paper>}
  </Stack>;
}
