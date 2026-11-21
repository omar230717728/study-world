
import { useEffect } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import { supabase } from "./lib/supabase";

import WelcomePage from "./pages/WelcomePage";
import CharacterPage from "./pages/CharacterPage";
import HomePage from "./pages/HomePage";
import StudyRoomPage from "./pages/StudyRoomPage";
import RoomsPage from "./pages/RoomsPage";
import StudySpacePage from "./pages/StudySpacePage";
import ProgressPage from "./pages/ProgressPage";
import SettingsPage from "./pages/SettingsPage";
import ProjectsPage from "./pages/ProjectsPage";
import MapPage from "./pages/MapPage";
import "./styles/contrast.css";

function Placeholder({ title }: { title: string }) {
  return (
    <main style={{ padding: 40, textAlign: "center" }}>
      <h1>{title}</h1>
      <p>Coming soon to Study World ✦</p>
    </main>
  );
}

function VisitTracker() {
  useEffect(() => {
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
    <BrowserRouter>
      <VisitTracker />
      <Routes>
        <Route path="/" element={<WelcomePage />} />

        <Route
          path="/login"
          element={<Placeholder title="Sign In" />}
        />

        <Route
          path="/signup"
          element={<Placeholder title="Create Account" />}
        />

        <Route
          path="/character"
          element={<CharacterPage />}
        />

        <Route
          path="/home"
          element={<HomePage />}
        />

        <Route
          path="/library"
          element={<StudyRoomPage />}
        />

        <Route path="/rooms" element={<RoomsPage />} />
        <Route path="/rooms/:spaceId" element={<StudySpacePage />} />
        <Route path="/progress" element={<ProgressPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<ProjectsPage />} />

        <Route
          path="/focus"
          element={<Placeholder title="Focus Session" />}
        />

        <Route
          path="/map"
          element={<MapPage />}
        />

        <Route
          path="/friends"
          element={<Placeholder title="Friends" />}
        />

        <Route
          path="/profile"
          element={<Placeholder title="My Profile" />}
        />

        <Route
          path="*"
          element={<Navigate to="/" replace />}
        />
      </Routes>
    </BrowserRouter>
  );
}
