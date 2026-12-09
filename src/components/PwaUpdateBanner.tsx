import { useEffect, useState } from "react";
import { hasPendingPwaUpdate, onPwaUpdateAvailable } from "../pwaUpdate";

export function PwaUpdateBanner() {
  const [visible, setVisible] = useState(() => hasPendingPwaUpdate());

  useEffect(() => {
    return onPwaUpdateAvailable(() => setVisible(true));
  }, []);

  if (!visible) return null;

  return (
    <div className="banner banner-info pwa-update-banner" role="status">
      <span>Hay una nueva versión de CateringCRM disponible.</span>
      <button
        type="button"
        className="btn primary"
        onClick={() => window.location.reload()}
      >
        Actualizar ahora
      </button>
    </div>
  );
}
