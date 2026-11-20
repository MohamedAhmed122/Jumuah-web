import { Alert, Box, Button, FormControlLabel, Stack, Switch, TextField, Typography } from "@mui/material";
import { weekdayOptions, type Weekday } from "../pages/announcementTypes";

export type DayHours = { open: boolean; from: string; to: string };
export type WeekHours = Record<Weekday, DayHours>;
export type OpeningHours = Partial<Record<Weekday, { open: string; close: string }>>;

/** Editable state for the weekly hours grid. */
export type HoursState = { enabled: boolean; days: WeekHours; legacyHours: string };

export const emptyWeek = (): WeekHours =>
  Object.fromEntries(weekdayOptions.map((day) => [day.value, { open: day.value !== "sunday", from: "09:00", to: "18:00" }])) as WeekHours;

/** From stored data: per-day hours, or the old one-line "HH:mm-HH:mm" copied to every day. */
export function hoursStateFrom(openingHours?: OpeningHours, hours?: string, enabledByDefault = true): HoursState {
  const days = emptyWeek();
  const oneLine = !openingHours && hours && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(hours);
  if (openingHours) {
    for (const day of weekdayOptions) {
      const range = openingHours[day.value];
      days[day.value] = range ? { open: true, from: range.open, to: range.close } : { open: false, from: "09:00", to: "18:00" };
    }
  } else if (oneLine) {
    const [from, to] = hours.split("-");
    for (const day of weekdayOptions) days[day.value] = { open: true, from, to };
  }
  return {
    enabled: openingHours || oneLine ? true : hours ? false : enabledByDefault,
    days,
    legacyHours: openingHours ? "" : hours ?? ""
  };
}

/** Payload fields: `openingHours` (null = none) and the old free-text `hours` kept only when the grid is off. */
export function hoursPayload(state: HoursState) {
  return {
    openingHours: state.enabled
      ? Object.fromEntries(weekdayOptions.filter((day) => state.days[day.value].open).map((day) => [day.value, { open: state.days[day.value].from, close: state.days[day.value].to }]))
      : null,
    hours: state.enabled ? "" : state.legacyHours
  };
}

/** A validation message, or "". */
export function validateHours(state: HoursState) {
  if (!state.enabled) return "";
  const bad = weekdayOptions.find((day) => {
    const value = state.days[day.value];
    return value.open && (!value.from || !value.to || value.from === value.to);
  });
  return bad ? `Opening hours for ${bad.short}: set different opening and closing times.` : "";
}

type Props = {
  value: HoursState;
  onChange: (value: HoursState) => void;
  enabledLabel?: string;
  disabledLabel?: string;
};

/** Weekly opening hours: one range per day, a closed toggle, "next day" closing and copy-to-all. */
export default function OpeningHoursEditor({ value, onChange, enabledLabel = "Show opening hours in the app", disabledLabel = "No opening hours (e.g. by appointment)" }: Props) {
  const setDay = (day: Weekday, patch: Partial<DayHours>) => onChange({ ...value, days: { ...value.days, [day]: { ...value.days[day], ...patch } } });
  return (
    <>
      <FormControlLabel
        control={<Switch checked={value.enabled} onChange={(event) => onChange({ ...value, enabled: event.target.checked })} />}
        label={value.enabled ? enabledLabel : disabledLabel}
      />
      {!value.enabled && value.legacyHours && <Alert severity="info">Current hours text "{value.legacyHours}" is kept. Turn this on to replace it with a weekly schedule.</Alert>}
      {value.enabled && (
        <>
          {value.legacyHours && <Alert severity="info">Old hours "{value.legacyHours}" were copied to every day. Adjust the days below.</Alert>}
          <Stack spacing={1}>
            {weekdayOptions.map((day) => {
              const hours = value.days[day.value];
              return (
                <Stack key={day.value} direction="row" spacing={{ xs: 0.75, sm: 1.5 }} alignItems="center" sx={{ minHeight: 44, flexWrap: "wrap", rowGap: 0.5 }}>
                  <Typography sx={{ width: 36, fontWeight: 700 }}>{day.short}</Typography>
                  <Switch size="small" checked={hours.open} onChange={(event) => setDay(day.value, { open: event.target.checked })} inputProps={{ "aria-label": `${day.short} open` }} />
                  {hours.open ? (
                    <>
                      <TextField size="small" type="time" value={hours.from} onChange={(event) => setDay(day.value, { from: event.target.value })} inputProps={{ "aria-label": `${day.short} opens` }} sx={{ width: { xs: 108, sm: 130 } }} />
                      <Typography color="text.secondary">–</Typography>
                      <TextField size="small" type="time" value={hours.to} onChange={(event) => setDay(day.value, { to: event.target.value })} inputProps={{ "aria-label": `${day.short} closes` }} sx={{ width: { xs: 108, sm: 130 } }} />
                      {hours.to && hours.from && hours.to < hours.from && <Typography variant="caption" color="text.secondary">next day</Typography>}
                    </>
                  ) : (
                    <Typography color="text.secondary">Closed</Typography>
                  )}
                </Stack>
              );
            })}
          </Stack>
          <Box>
            <Button size="small" onClick={() => onChange({ ...value, days: Object.fromEntries(weekdayOptions.map((day) => [day.value, { ...value.days.monday }])) as WeekHours })}>
              Copy Monday to every day
            </Button>
          </Box>
        </>
      )}
    </>
  );
}
