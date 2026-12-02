import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import { useAuth } from "../auth";

/** Back to the mosque's own page (from ?mosqueId), or to the mosque list for main admins. */
export default function BackToMosques() {
  const { isAdmin, user } = useAuth();
  const [searchParams] = useSearchParams();
  const mosqueId = searchParams.get("mosqueId") ?? (isAdmin ? null : user.mosqueId);
  if (!mosqueId && !isAdmin) return null;
  return (
    <Button component={Link} to={mosqueId ? `/mosques/${mosqueId}` : "/mosques"} startIcon={<ArrowBackOutlinedIcon />} sx={{ mb: 1 }}>
      {mosqueId ? "Back to mosque" : "Back to mosques"}
    </Button>
  );
}
