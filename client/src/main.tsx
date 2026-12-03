import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import AppLayout from "./components/AppLayout";
import { AuthProvider, hasAccess, useAuth } from "./auth";
import { pageAccess } from "./navigation";
import CalendarPage from "./pages/CalendarPage";
import ConsentSignPage from "./pages/ConsentSignPage";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import ResourcePage from "./pages/ResourcePage";
import PrayerTimesPage from "./pages/PrayerTimesPage";
import IqamaTimesPage from "./pages/IqamaTimesPage";
import JummahTimesPage from "./pages/JummahTimesPage";
import AnnouncementsPage from "./pages/AnnouncementsPage";
import EventsPage from "./pages/EventsPage";
import NotificationsPage from "./pages/NotificationsPage";
import PushRegistrationsPage from "./pages/PushRegistrationsPage";
import ImportPage from "./pages/ImportPage";
import UsersPage from "./pages/UsersPage";
import MosquesPage, { MosqueCreatePage } from "./pages/MosquesPage";
import MosqueHubPage from "./pages/MosqueHubPage";
import BusinessesPage from "./pages/BusinessesPage";
import BusinessCategoriesPage from "./pages/BusinessCategoriesPage";

const theme = createTheme({
  palette: {
    primary: { main: "#136f63" },
    secondary: { main: "#c08a2c" },
    background: { default: "#f7f8f5" }
  },
  shape: { borderRadius: 8 }
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  return localStorage.getItem("adminToken") ? <AuthProvider>{children}</AuthProvider> : <Navigate to="/login" replace />;
}

/** Redirects to the dashboard when the signed-in role or permissions do not allow this page. */
function Guarded({ path, children }: { path: string; children: React.ReactNode }) {
  const auth = useAuth();
  return hasAccess(auth, pageAccess(path)) ? <>{children}</> : <Navigate to="/" replace />;
}

const guarded = (path: string, element: React.ReactNode) => <Guarded path={path}>{element}</Guarded>;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          {/* Public: business owners sign listing consent from a private link, without logging in. */}
          <Route path="/sign/:token" element={<ConsentSignPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="calendar" element={guarded("/calendar", <CalendarPage />)} />
            <Route path="users" element={guarded("/users", <UsersPage />)} />
            <Route path="mosques" element={guarded("/mosques", <MosquesPage />)} />
            <Route path="mosques/new" element={guarded("/mosques/new", <MosqueCreatePage />)} />
            <Route path="mosques/:id" element={guarded("/mosques", <MosqueHubPage />)} />
            <Route path="prayer-times" element={guarded("/prayer-times", <PrayerTimesPage />)} />
            <Route path="iqama-times" element={guarded("/iqama-times", <IqamaTimesPage />)} />
            <Route path="jummah-times" element={guarded("/jummah-times", <JummahTimesPage />)} />
            <Route path="halal-places" element={guarded("/halal-places", <BusinessesPage />)} />
            <Route path="business-categories" element={guarded("/business-categories", <BusinessCategoriesPage />)} />
            <Route path="announcements" element={guarded("/announcements", <AnnouncementsPage />)} />
            <Route path="events" element={guarded("/events", <EventsPage />)} />
            <Route path="notifications" element={guarded("/notifications", <NotificationsPage />)} />
            <Route path="quiz-questions" element={guarded("/quiz-questions", <ResourcePage resource="quiz-questions" />)} />
            <Route path="push-registrations" element={guarded("/push-registrations", <PushRegistrationsPage />)} />
            <Route path="import" element={guarded("/import", <ImportPage />)} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>
);
