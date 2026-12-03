import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Alert, Avatar, Box, Container, Paper, Stack, Typography } from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import { publicApi } from "../api/client";
import ConsentForm, { ConsentSignBody, ConsentText, guessLang } from "../components/ConsentForm";
import type { Lang } from "./announcementTypes";

type LinkData = {
  business: { name: string; address?: string; city?: string; image?: string };
  text: ConsentText;
  expiresAt: string;
};

const pageText = {
  en: { heading: "Listing consent", done: "Thank you! Your consent is signed.", doneHint: "Your business will now be shown in the app. You can close this page.", invalid: "This link can't be used." },
  ru: { heading: "Согласие на размещение", done: "Спасибо! Ваше согласие подписано.", doneHint: "Теперь ваш бизнес будет показан в приложении. Эту страницу можно закрыть.", invalid: "Эту ссылку нельзя использовать." },
  lt: { heading: "Sutikimas dėl įtraukimo", done: "Ačiū! Jūsų sutikimas pasirašytas.", doneHint: "Jūsų verslas dabar bus rodomas programėlėje. Šį puslapį galite uždaryti.", invalid: "Šios nuorodos naudoti negalima." }
} as const;

/** Public page (no login) where a business owner signs the listing consent from a private link. */
export default function ConsentSignPage() {
  const { token = "" } = useParams();
  const [lang, setLang] = useState<Lang>(guessLang);
  const [data, setData] = useState<LinkData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [done, setDone] = useState(false);
  const [reload, setReload] = useState(0);
  const words = pageText[lang];

  useEffect(() => {
    void publicApi.get<LinkData>(`/api/consent/${encodeURIComponent(token)}`, { params: { lang } })
      .then(({ data: result }) => setData(result))
      .catch((requestError: any) => setLoadError(requestError.response?.data?.message ?? "This link could not be opened."));
  }, [token, lang, reload]);

  async function submit(body: ConsentSignBody) {
    setSubmitError("");
    try {
      await publicApi.post(`/api/consent/${encodeURIComponent(token)}`, body);
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (requestError: any) {
      const result = requestError.response?.data;
      if (result?.code === "CONSENT_TEXT_CHANGED") setReload((value) => value + 1);
      const issue = result?.issues?.fieldErrors ? Object.values(result.issues.fieldErrors as Record<string, string[]>).flat()[0] : "";
      setSubmitError(issue || result?.message || "Something went wrong. Please try again.");
    }
  }

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", py: { xs: 2, sm: 5 } }}>
      <Container maxWidth="sm" sx={{ px: { xs: 1.5, sm: 3 } }}>
        <Typography variant="overline" color="primary" sx={{ fontWeight: 700, display: "block", textAlign: "center", mb: 1 }}>
          Muslim Community Lithuania
        </Typography>
        <Paper sx={{ p: { xs: 2, sm: 3.5 }, borderRadius: 3 }}>
          {loadError && !data && (
            <Stack spacing={1.5} alignItems="center" sx={{ py: 4, textAlign: "center" }}>
              <Typography variant="h6">{words.invalid}</Typography>
              <Typography color="text.secondary">{loadError}</Typography>
            </Stack>
          )}
          {!data && !loadError && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>…</Typography>}

          {data && done && (
            <Stack spacing={2} alignItems="center" sx={{ py: 5, textAlign: "center" }}>
              <CheckCircleIcon color="success" sx={{ fontSize: 64 }} />
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{words.done}</Typography>
              <Typography color="text.secondary">{words.doneHint}</Typography>
            </Stack>
          )}

          {data && !done && (
            <Stack spacing={2.5}>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{words.heading}</Typography>
              <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 1.5, borderRadius: 2, bgcolor: "action.hover" }}>
                <Avatar variant="rounded" src={data.business.image} sx={{ width: 56, height: 56, bgcolor: "background.paper", color: "text.secondary" }}>
                  <StorefrontOutlinedIcon />
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 700 }} noWrap>{data.business.name}</Typography>
                  <Typography variant="body2" color="text.secondary" noWrap>{data.business.address || data.business.city}</Typography>
                </Box>
              </Stack>
              <ConsentForm text={data.text} lang={lang} onLangChange={setLang} onSubmit={submit} error={submitError} />
            </Stack>
          )}
          {data && !done && loadError && <Alert severity="error" sx={{ mt: 2 }}>{loadError}</Alert>}
        </Paper>
      </Container>
    </Box>
  );
}
