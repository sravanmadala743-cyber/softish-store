import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./storefront.css";
import "./softy-ads.css";

// GitHub Pages serves its 404.html for deep links. Restore the original route
// before React Router starts; Cloudflare Pages serves index.html directly.
const params = new URLSearchParams(window.location.search);
const legacyRoute = params.get("__softish_route");
if (legacyRoute?.startsWith("/") && !legacyRoute.startsWith("//") && !legacyRoute.includes("\\")) {
  try {
    const destination = new URL(legacyRoute, window.location.origin);
    if (destination.origin === window.location.origin) {
      window.history.replaceState(null, "", `${destination.pathname}${destination.search}${destination.hash}`);
    }
  } catch {
    // Ignore malformed legacy fallback URLs and let the app open at the root.
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
