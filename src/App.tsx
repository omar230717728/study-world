
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";

import WelcomePage from "./pages/WelcomePage";
import CharacterPage from "./pages/CharacterPage";
import HomePage from "./pages/HomePage";
import StudyRoomPage from "./pages/StudyRoomPage";

function Placeholder({ title }: { title: string }) {
  return (
    <main style={{ padding: 40, textAlign: "center" }}>
      <h1>{title}</h1>
      <p>Coming soon to Study World ✦</p>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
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

        <Route
          path="/focus"
          element={<Placeholder title="Focus Session" />}
        />

        <Route
          path="/map"
          element={<Placeholder title="World Map" />}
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
