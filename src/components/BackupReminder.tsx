import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { hasBackupData } from "../api";
import {
  BACKUP_DATA_SINCE_KEY,
  BACKUP_REMINDER_DISMISS_KEY,
  LAST_BACKUP_AT_KEY,
  backupReminderDue,
  dismissBackupReminder,
  noteBackupDataSeen,
} from "../backup";

export function BackupReminder() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const hasData = await hasBackupData();
        const nowIso = new Date().toISOString();
        noteBackupDataSeen(localStorage, nowIso, hasData);
        const show = backupReminderDue({
          now: Date.now(),
          lastBackupAt: localStorage.getItem(LAST_BACKUP_AT_KEY),
          dismissedAt: localStorage.getItem(BACKUP_REMINDER_DISMISS_KEY),
          dataSince: localStorage.getItem(BACKUP_DATA_SINCE_KEY),
          hasData,
        });
        if (!cancelled) setOpen(show);
      } catch {
        if (!cancelled) setOpen(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!open) return null;

  return (
    <div className="banner banner-warn" role="status">
      <p>
        Hace más de 7 días que no descargas un respaldo. Si borras el navegador o cambias de
        celular, estos datos pueden perderse.
      </p>
      <div className="banner-actions">
        <Link to="/ajustes" className="btn">
          Ir a Ajustes
        </Link>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            dismissBackupReminder(localStorage, new Date().toISOString());
            setOpen(false);
          }}
        >
          Ahora no
        </button>
      </div>
    </div>
  );
}
