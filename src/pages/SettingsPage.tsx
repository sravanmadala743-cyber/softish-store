import { useState, type KeyboardEvent } from "react";
import { ArrowRight, CheckCircle2, Eye, LayoutGrid, MoveDownRight, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useAuth } from "../state/authContext";
import { useStorePreferences } from "../state/storePreferencesContext";

type SettingsTab = "display" | "account";

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>("display");
  const { preferences, updatePreferences } = useStorePreferences();
  const { user } = useAuth();
  useDocumentTitle("Settings");

  function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextTab = tab === "display" ? "account" : "display";
    setTab(nextTab);
    document.getElementById(`settings-tab-${nextTab}`)?.focus();
  }

  return (
    <main className="settings-page page-frame">
      <header className="settings-heading">
        <div>
          <span className="eyebrow eyebrow--rule">Your Softish space</span>
          <h1>Settings</h1>
          <p>Small adjustments to make browsing feel comfortable. These preferences are saved on this device.</p>
        </div>
        <div className="settings-heading__detail" aria-hidden="true"><MoveDownRight size={19} /><span>STORE<br />PREFERENCES</span></div>
      </header>

      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        <button id="settings-tab-display" type="button" role="tab" tabIndex={tab === "display" ? 0 : -1} aria-selected={tab === "display"} aria-controls="settings-panel-display" onKeyDown={moveTab} onClick={() => setTab("display")}><Eye size={16} /> Display</button>
        <button id="settings-tab-account" type="button" role="tab" tabIndex={tab === "account" ? 0 : -1} aria-selected={tab === "account"} aria-controls="settings-panel-account" onKeyDown={moveTab} onClick={() => setTab("account")}><UserRound size={16} /> Account</button>
      </div>

      {tab === "display" ? (
        <section id="settings-panel-display" className="settings-panel" role="tabpanel" aria-labelledby="settings-tab-display" tabIndex={0}>
          <div className="settings-panel__heading"><span className="eyebrow">Display preferences</span><h2>A calmer way to browse.</h2><p>Choose how much movement and spacing you want while exploring the catalogue.</p></div>
          <div className="settings-preference-grid">
            <section className="settings-preference">
              <div className="settings-preference__icon"><MoveDownRight size={18} /></div>
              <div><h3>Motion</h3><p>Softish uses brief transitions to make navigation and controls easier to follow.</p></div>
              <div className="settings-choice-group" role="group" aria-label="Motion preference">
                <button type="button" aria-pressed={preferences.motion === "system"} onClick={() => updatePreferences({ motion: "system" })}>Use device setting</button>
                <button type="button" aria-pressed={preferences.motion === "reduced"} onClick={() => updatePreferences({ motion: "reduced" })}>Reduce motion</button>
              </div>
            </section>
            <section className="settings-preference">
              <div className="settings-preference__icon"><LayoutGrid size={18} /></div>
              <div><h3>Product spacing</h3><p>Compact spacing fits more catalogue items on screen at once.</p></div>
              <div className="settings-choice-group" role="group" aria-label="Product spacing">
                <button type="button" aria-pressed={preferences.density === "comfortable"} onClick={() => updatePreferences({ density: "comfortable" })}>Comfortable</button>
                <button type="button" aria-pressed={preferences.density === "compact"} onClick={() => updatePreferences({ density: "compact" })}>Compact</button>
              </div>
            </section>
          </div>
          <p className="settings-local-note"><CheckCircle2 size={15} /> Your choices apply immediately and stay in this browser. Your account, wishlist and publisher data are unchanged.</p>
        </section>
      ) : (
        <section id="settings-panel-account" className="settings-panel" role="tabpanel" aria-labelledby="settings-tab-account" tabIndex={0}>
          <div className="settings-panel__heading"><span className="eyebrow">Account and services</span><h2>Your Softish account.</h2><p>Manage your profile, products and purchases from the account workspace.</p></div>
          <section className="settings-account-card">
            <div className="settings-account-card__mark"><UserRound size={21} /></div>
            <div><span className="eyebrow">Signed in as</span><h3>{user?.email ?? "Softish member"}</h3><p>{user?.user_metadata.publisher_name ?? "Personal account"}</p></div>
            <span className={`verification-pill ${user?.email_confirmed_at ? "is-verified" : ""}`}>{user?.email_confirmed_at ? <><CheckCircle2 size={14} /> Verified</> : "Verification pending"}</span>
          </section>
          <div className="settings-link-list">
            <Link to="/account"><span><strong>Account details</strong><small>Profile information and sign-out.</small></span><ArrowRight size={17} /></Link>
            <Link to="/publisher"><span><strong>Publisher workspace</strong><small>Manage submissions and releases.</small></span><ArrowRight size={17} /></Link>
            <Link to="/purchases"><span><strong>Purchases</strong><small>Review your purchase records.</small></span><ArrowRight size={17} /></Link>
            <Link to="/privacy"><span><strong>Privacy information</strong><small>Read how Softish handles account data.</small></span><ArrowRight size={17} /></Link>
          </div>
        </section>
      )}
    </main>
  );
}
