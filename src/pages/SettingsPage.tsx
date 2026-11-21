import { useNavigate } from "react-router-dom";
import {
  Accessibility, ArrowLeft, Bell, BookOpen, Eye, LockKeyhole,
  Palette, Timer, UserRound, Volume2,
} from "lucide-react";
import "../styles/settings.css";

const settingGroups = [
  {
    title: "Profile & Account",
    icon: UserRound,
    options: [
      { title: "Display name and character", detail: "Choose how you appear around Study World", icon: UserRound },
      { title: "Account details", detail: "Manage your sign-in and account information", icon: LockKeyhole },
    ],
  },
  {
    title: "Study Preferences",
    icon: BookOpen,
    options: [
      { title: "Default study timer", detail: "Choose how long a study session starts for", icon: Timer },
      { title: "Study reminders", detail: "Choose if and when Study World reminds you", icon: Bell },
      { title: "Study sounds", detail: "Control timer and reward sounds", icon: Volume2 },
    ],
  },
  {
    title: "Appearance & Accessibility",
    icon: Accessibility,
    options: [
      { title: "Text size", detail: "Make labels and reading text easier to see", icon: Accessibility },
      { title: "Motion and effects", detail: "Reduce animation across the app", icon: Palette },
      { title: "Color contrast", detail: "Adjust colors for clearer visibility", icon: Eye },
    ],
  },
  {
    title: "Privacy",
    icon: Eye,
    options: [
      { title: "Progress visibility", detail: "Choose what accepted friends can see", icon: Eye },
      { title: "Online status", detail: "Choose whether friends can see when you are in a room", icon: LockKeyhole },
    ],
  },
];

export default function SettingsPage() {
  const navigate = useNavigate();

  return (
    <main className="sw-settings-screen">
      <section className="sw-settings-frame" aria-label="Study World settings">
        <header className="sw-settings-header">
          <button type="button" className="sw-settings-back" onClick={() => navigate("/home")}>
            <ArrowLeft size={19} /> Home
          </button>
          <div className="sw-settings-title">
            <span>✦ MAKE IT YOURS ✦</span>
            <h1>Settings</h1>
            <p>Shape your Study World experience.</p>
          </div>
          <span className="sw-settings-gear" aria-hidden="true">⚙</span>
        </header>

        <p className="sw-settings-note" role="note">
          <span>✦</span> These settings are being prepared. Their controls will be available in a later update.
        </p>

        <div className="sw-settings-groups">
          {settingGroups.map(group => {
            const GroupIcon = group.icon;
            return (
              <section className="sw-settings-group" key={group.title} aria-labelledby={`settings-${group.title}`}>
                <h2 id={`settings-${group.title}`}><GroupIcon size={19} /> {group.title}</h2>
                <div className="sw-settings-options">
                  {group.options.map(option => {
                    const OptionIcon = option.icon;
                    return (
                      <div className="sw-settings-option" key={option.title}>
                        <span className="sw-settings-option-icon"><OptionIcon size={18} /></span>
                        <span className="sw-settings-option-copy"><strong>{option.title}</strong><small>{option.detail}</small></span>
                        <span className="sw-settings-coming">Coming soon</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </section>
    </main>
  );
}
