import { useRef, useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import DrawOutlinedIcon from "@mui/icons-material/DrawOutlined";
import SignaturePad, { SignaturePadHandle } from "./SignaturePad";
import type { Lang } from "../pages/announcementTypes";

export type ConsentText = { version: string; title: string; paragraphs: string[]; agree: string };
export type ConsentSignBody = { firstName: string; lastName: string; phone?: string; signature: string; lang: Lang; agree: true; shown: ConsentText };

// Shown to business owners, so in all three languages.
export const consentLabels = {
  en: { firstName: "First name", lastName: "Surname", phone: "Phone number (optional)", signHere: "Sign here with your finger or mouse", clear: "Clear", submit: "Sign and agree", signing: "Signing…", missing: "Fill in your name and surname, tick the box and sign to continue." },
  ru: { firstName: "Имя", lastName: "Фамилия", phone: "Номер телефона (необязательно)", signHere: "Распишитесь здесь пальцем или мышью", clear: "Очистить", submit: "Подписать и согласиться", signing: "Подписываем…", missing: "Укажите имя и фамилию, отметьте согласие и распишитесь." },
  lt: { firstName: "Vardas", lastName: "Pavardė", phone: "Telefono numeris (neprivaloma)", signHere: "Pasirašykite čia pirštu arba pele", clear: "Išvalyti", submit: "Pasirašyti ir sutikti", signing: "Pasirašoma…", missing: "Įrašykite vardą ir pavardę, pažymėkite sutikimą ir pasirašykite." }
} as const;

export function guessLang(): Lang {
  const language = navigator.language.slice(0, 2).toLowerCase();
  return language === "ru" || language === "lt" ? language : "en";
}

type Props = {
  text: ConsentText | null;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  onSubmit: (body: ConsentSignBody) => Promise<void>;
  error?: string;
};

/** The consent text, name fields, agreement box and signature pad. Used in person and on the public signing page. */
export default function ConsentForm({ text, lang, onLangChange, onSubmit, error }: Props) {
  const labels = consentLabels[lang];
  const pad = useRef<SignaturePadHandle>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [agree, setAgree] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const ready = Boolean(text && firstName.trim() && lastName.trim() && agree && hasInk);

  async function submit() {
    const signature = pad.current?.toDataUrl();
    if (!ready || !signature) return;
    setSubmitting(true);
    try {
      await onSubmit({ firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() || undefined, signature, lang, agree: true, shown: text! });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" justifyContent="flex-end">
        <ToggleButtonGroup size="small" exclusive value={lang} onChange={(_event, value: Lang | null) => value && onLangChange(value)}>
          <ToggleButton value="en">English</ToggleButton>
          <ToggleButton value="ru">Русский</ToggleButton>
          <ToggleButton value="lt">Lietuvių</ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, bgcolor: "grey.50" }}>
        {text ? (
          <>
            <Typography sx={{ fontWeight: 700, mb: 1.5 }}>{text.title}</Typography>
            <Stack component="ol" spacing={1.25} sx={{ m: 0, pl: 2.5 }}>
              {text.paragraphs.map((paragraph, index) => (
                <Typography component="li" key={index} variant="body2" sx={{ lineHeight: 1.6 }}>{paragraph}</Typography>
              ))}
            </Stack>
          </>
        ) : (
          <Typography variant="body2" color="text.secondary">…</Typography>
        )}
      </Paper>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField label={labels.firstName} value={firstName} onChange={(event) => setFirstName(event.target.value)} fullWidth required autoComplete="given-name" />
        <TextField label={labels.lastName} value={lastName} onChange={(event) => setLastName(event.target.value)} fullWidth required autoComplete="family-name" />
      </Stack>
      <TextField
        label={labels.phone}
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        fullWidth
        type="tel"
        autoComplete="tel"
        inputProps={{ inputMode: "tel", maxLength: 30 }}
        placeholder="+370 600 00000"
      />

      <FormControlLabel
        control={<Checkbox checked={agree} onChange={(event) => setAgree(event.target.checked)} />}
        label={<Typography variant="body2" sx={{ fontWeight: 600 }}>{text?.agree ?? ""}</Typography>}
        sx={{ alignItems: "flex-start", "& .MuiCheckbox-root": { pt: 0.25 } }}
      />

      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Stack direction="row" spacing={0.75} alignItems="center">
            <DrawOutlinedIcon fontSize="small" color="action" />
            <Typography variant="body2" color="text.secondary">{labels.signHere}</Typography>
          </Stack>
          <Button size="small" onClick={() => pad.current?.clear()}>{labels.clear}</Button>
        </Stack>
        <SignaturePad ref={pad} onChange={setHasInk} />
      </Box>

      {error && <Alert severity="error">{error}</Alert>}
      {/* Always takes space, so showing it never shifts the layout (which would clear the signature). */}
      <Typography variant="caption" color="text.secondary" sx={{ visibility: ready ? "hidden" : "visible" }}>{labels.missing}</Typography>
      <Button variant="contained" size="large" disabled={!ready || submitting} onClick={() => void submit()}>
        {submitting ? labels.signing : labels.submit}
      </Button>
    </Stack>
  );
}
