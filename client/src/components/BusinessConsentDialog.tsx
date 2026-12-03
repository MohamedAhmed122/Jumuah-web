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
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LinkIcon from "@mui/icons-material/Link";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import { api } from "../api/client";
import ConsentForm, { ConsentSignBody, ConsentText, guessLang } from "./ConsentForm";
import type { Business } from "./BusinessEditor";
import type { Lang } from "../pages/announcementTypes";

export type ConsentStatus = "pending" | "signed" | "withdrawn" | null;

type ConsentRecord = {
  id: string;
  status: "signed" | "withdrawn";
  method: "in_person" | "link";
  firstName: string;
  lastName: string;
  phone?: string;
  signature?: string;
  lang: Lang;
  version: string;
  textTitle: string;
  textParagraphs: string[];
  signedAt: string;
  withdrawnAt?: string;
};

type ConsentState = {
  status: ConsentStatus;
  record: ConsentRecord | null;
  openLink: { createdAt: string; expiresAt: string } | null;
  text: ConsentText;
};

const dateTime = (value: string) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

type Props = {
  business: Business | null;
  /** True right after the business was created: explains why it's hidden. */
  justCreated?: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
};

export default function BusinessConsentDialog({ business, justCreated, onClose, onChanged }: Props) {
  const [state, setState] = useState<ConsentState | null>(null);
  const [lang, setLang] = useState<Lang>("en");
  const [tab, setTab] = useState<"sign" | "link">("sign");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!business) return;
    setState(null);
    setTab("sign");
    setLink("");
    setError("");
    setLang(guessLang());
  }, [business?.id]);

  useEffect(() => {
    if (!business) return;
    void api.get<ConsentState>(`/api/admin/halal-places/${business.id}/consent`, { params: { lang } })
      .then(({ data }) => setState(data))
      .catch((requestError: any) => setError(requestError.response?.data?.message ?? "Consent could not be loaded."));
  }, [business?.id, lang, reload]);

  if (!business) return null;
  const item = business;
  const signed = state?.status === "signed" && state.record?.status === "signed";

  async function signHere(body: ConsentSignBody) {
    setError("");
    try {
      await api.post(`/api/admin/halal-places/${item.id}/consent/sign`, body);
      onChanged(`${body.firstName} ${body.lastName} signed. "${item.name}" is now shown in the app.`);
    } catch (requestError: any) {
      const data = requestError.response?.data;
      if (data?.code === "CONSENT_TEXT_CHANGED") setReload((value) => value + 1);
      const issue = data?.issues?.fieldErrors ? Object.values(data.issues.fieldErrors as Record<string, string[]>).flat()[0] : "";
      setError(issue || data?.message || "The consent could not be saved.");
    }
  }

  async function createLink() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<{ token: string; expiresAt: string }>(`/api/admin/halal-places/${item.id}/consent/link`);
      setLink(`${window.location.origin}/sign/${data.token}`);
      setState((current) => current && { ...current, openLink: { createdAt: new Date().toISOString(), expiresAt: data.expiresAt } });
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The link could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy didn't work here. Select the link and copy it by hand.");
    }
  }

  async function withdraw() {
    if (!confirm(`Withdraw the owner's consent? "${item.name}" will be hidden from the app until the owner signs again.`)) return;
    setBusy(true);
    try {
      await api.post(`/api/admin/halal-places/${item.id}/consent/withdraw`);
      onChanged(`Consent withdrawn. "${item.name}" is hidden from the app.`);
    } catch (requestError: any) {
      setError(requestError.response?.data?.message ?? "The consent could not be withdrawn.");
    } finally {
      setBusy(false);
    }
  }

  const whatsappText = `Assalamu alaikum! Please read and sign the consent to list "${item.name}" in the Muslim Community Lithuania app: ${link}`;

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth sx={{ "& .MuiDialog-paper": { m: { xs: 1, sm: 4 }, width: { xs: "calc(100% - 16px)", sm: "100%" } } }}>
      <DialogTitle sx={{ pr: 6 }}>
        Owner consent
        <Typography variant="body2" color="text.secondary">{item.name}</Typography>
        <IconButton onClick={onClose} aria-label="Close" sx={{ position: "absolute", right: 8, top: 8 }}><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {!state && !error && <Typography color="text.secondary">Loading…</Typography>}
        {error && !state && <Alert severity="error">{error}</Alert>}

        {state && signed && state.record && (
          <Stack spacing={2}>
            <Alert severity="success" icon={<CheckCircleIcon />}>
              Signed by <b>{state.record.firstName} {state.record.lastName}</b>{state.record.phone ? ` (${state.record.phone})` : ""} on {dateTime(state.record.signedAt)}
              {state.record.method === "link" ? " through a link." : " in person."} The business is shown in the app.
            </Alert>
            {state.record.signature && (
              <Paper variant="outlined" sx={{ p: 1.5, textAlign: "center" }}>
                <Box component="img" src={state.record.signature} alt="Signature" sx={{ maxWidth: "100%", maxHeight: 160 }} />
                <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>Signature</Typography>
              </Paper>
            )}
            <Paper variant="outlined" sx={{ p: 2, bgcolor: "grey.50" }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{state.record.textTitle}</Typography>
                <Chip size="small" label={`${state.record.lang.toUpperCase()} · v${state.record.version}`} />
              </Stack>
              <Stack component="ol" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
                {state.record.textParagraphs.map((paragraph, index) => (
                  <Typography component="li" key={index} variant="body2" color="text.secondary">{paragraph}</Typography>
                ))}
              </Stack>
            </Paper>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        )}

        {state && !signed && (
          <Stack spacing={2}>
            {justCreated && <Alert severity="info">The business is saved, but it stays hidden from the app until the owner signs this consent.</Alert>}
            {!justCreated && state.status === "pending" && <Alert severity="warning">Hidden from the app until the owner signs.</Alert>}
            {state.status === "withdrawn" && state.record?.withdrawnAt && (
              <Alert severity="warning">Consent was withdrawn on {dateTime(state.record.withdrawnAt)}. The business is hidden until the owner signs again.</Alert>
            )}
            {state.status === null && (
              <Alert severity="info">This business was added before consent was required, so it's already shown in the app. You can still ask the owner to sign.</Alert>
            )}
            <Tabs value={tab} onChange={(_event, value) => setTab(value)} variant="fullWidth">
              <Tab value="sign" label="Sign here" />
              <Tab value="link" label="Send a link" />
            </Tabs>

            {tab === "sign" && (
              <>
                <Typography variant="body2" color="text.secondary">Hand your phone or tablet to the owner. They read the text, write their name and sign.</Typography>
                <ConsentForm key={item.id} text={state.text} lang={lang} onLangChange={setLang} onSubmit={signHere} error={error} />
              </>
            )}

            {tab === "link" && (
              <Stack spacing={2}>
                <Typography variant="body2" color="text.secondary">
                  Send the owner a private link. They open it on their own phone, read the text and sign. The link works once and expires after 30 days.
                </Typography>
                {state.openLink && !link && (
                  <Alert severity="info">A link was created on {dateTime(state.openLink.createdAt)} and is waiting to be signed. Creating a new link cancels it.</Alert>
                )}
                {link ? (
                  <>
                    <TextField
                      value={link}
                      fullWidth
                      InputProps={{
                        readOnly: true,
                        endAdornment: (
                          <InputAdornment position="end">
                            <Button size="small" startIcon={copied ? <CheckCircleIcon /> : <ContentCopyIcon />} onClick={() => void copyLink()}>{copied ? "Copied" : "Copy"}</Button>
                          </InputAdornment>
                        )
                      }}
                      onFocus={(event) => event.target.select()}
                    />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                      <Button variant="contained" color="success" startIcon={<WhatsAppIcon />} href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`} target="_blank" rel="noopener">
                        Send by WhatsApp
                      </Button>
                      <Button variant="outlined" onClick={() => void createLink()} disabled={busy}>Make a new link</Button>
                    </Stack>
                    <Typography variant="caption" color="text.secondary">This link is shown only now. If you lose it, make a new one.</Typography>
                  </>
                ) : (
                  <Button variant="contained" startIcon={<LinkIcon />} onClick={() => void createLink()} disabled={busy} sx={{ alignSelf: "flex-start" }}>
                    {busy ? "Creating…" : "Create signing link"}
                  </Button>
                )}
                {error && <Alert severity="error">{error}</Alert>}
              </Stack>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        {signed && <Button color="error" onClick={() => void withdraw()} disabled={busy} sx={{ mr: "auto" }}>Withdraw consent</Button>}
        <Button onClick={onClose}>{signed ? "Close" : "Later"}</Button>
      </DialogActions>
    </Dialog>
  );
}
