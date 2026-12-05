import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import { supabase } from "./lib/supabase";
import { PreferencesProvider } from "./components/PreferencesProvider";
import { applyPreferencesToDocument } from "./lib/preferences";

function UnknownRoute() {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setTo(data.session ? "/home" : "/");
    });
  }, []);
  if (!to) return null;
  return <Navigate to={to} replace />;
}

import WelcomePage from "./pages/WelcomePage";
import LoginPage from "./pages/LoginPage";
import SignupPage from "./pages/SignupPage";
import AuthCallbackPage from "./pages/AuthCallbackPage";
import CharacterPage from "./pages/CharacterPage";
import HomePage from "./pages/HomePage";
import StudyRoomPage from "./pages/StudyRoomPage";
import RoomsPage from "./pages/RoomsPage";
import StudySpacePage from "./pages/StudySpacePage";
import ProgressPage from "./pages/ProgressPage";
import "./styles/preferences.css";
import SettingsPage from "./pages/SettingsPage";
import ProjectsPage from "./pages/ProjectsPage";
import MapPage from "./pages/MapPage";
import ChallengePage from "./pages/ChallengePage";
import "./styles/contrast.css";
import "./styles/responsive.css";

function VisitTracker() {
  useEffect(() => {
    applyPreferencesToDocument();
    let active = true;
    const recordedUsers = new Set<string>();
    const recordVisit = (userId: string) => {
      if (!active || recordedUsers.has(userId)) return;
      recordedUsers.add(userId);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      void supabase.rpc("record_student_visit", { p_timezone: timezone });
    };

    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) recordVisit(data.session.user.id);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) window.setTimeout(() => recordVisit(session.user.id), 0);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  return null;
}

export default function App() {
  return (
    <PreferencesProvider>
      <BrowserRouter>
        <VisitTracker />
        <Routes>
          <Route path="/" element={<WelcomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/character" element={<CharacterPage />} />
          <Route path="/home" element={<HomePage />} />
          <Route path="/library" element={<StudyRoomPage />} />
          <Route path="/rooms" element={<RoomsPage />} />
          <Route path="/rooms/:spaceId" element={<StudySpacePage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:projectId" element={<ProjectsPage />} />
          <Route path="/focus" element={<Navigate to="/library" replace />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/challenges" element={<ChallengePage />} />
          <Route path="/challenges/:challengeId" element={<ChallengePage />} />
          <Route path="/friends" element={<Navigate to="/home?panel=friends" replace />} />
          <Route path="/profile" element={<Navigate to="/character" replace />} />
          <Route path="*" element={<UnknownRoute />} />
        </Routes>
      </BrowserRouter>
    </PreferencesProvider>
  );
}
