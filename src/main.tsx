import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import {
  createUpdateChecker,
  notifyPwaUpdateAvailable,
  shouldAutoReloadForUpdate,
} from "./pwaUpdate";
import "./index.css";

registerSW({
  immediate: true,
  onNeedReload() {
    if (shouldAutoReloadForUpdate(document.activeElement as HTMLElement | null)) {
      window.location.reload();
      return;
    }
    notifyPwaUpdateAvailable();
  },
  onRegisteredSW(_swScriptUrl, registration) {
    if (!registration) return;
    const checkForUpdate = createUpdateChecker(registration, { minIntervalMs: 60_000 });
    window.addEventListener("online", checkForUpdate);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    });
    window.setInterval(checkForUpdate, 5 * 60_000);
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
