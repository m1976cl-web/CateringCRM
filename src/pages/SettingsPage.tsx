import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  canClearAllData,
  canMigrateToCloud,
  canRestoreBackup,
  formatDate,
  getDataMode,
  getDataModeLabel,
  type AuthUser,
} from "../api";
import {
  collectionsHaveBusinessData,
  describeRestore,
  readBackupCollections,
  readStoredCompanySettings,
  recordBackupDownloaded,
  validateBackup,
  type BackupCollections,
} from "../backup";
import { buildCloudMigrationPlan } from "../../shared/cloudMigration";
import { setSessionToken } from "../session";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useAuth } from "../components/AuthGate";
import { PageHeader } from "../components/EmptyState";
import { FormField } from "../components/FormField";
import { loadCompanySettings, type CompanySettings } from "../settings";
import { isDemoUserEmail } from "../../shared/demoLogin";
import { canManageUsers, TEAM_ROLE_LABELS, TEAM_ROLES, type TeamRole } from "../../shared/roles";
import {
  getEnvCloudConfig,
  getRuntimeCloudConfig,
  saveRuntimeCloudConfig,
} from "../supabase";

export function SettingsPage() {
  const mode = getDataMode();
  const { user } = useAuth();
  const [settings, setSettings] = useState<CompanySettings>(() => loadCompanySettings());
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const cloudFileRef = useRef<HTMLInputElement>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [removeUser, setRemoveUser] = useState<AuthUser | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [hasRecovery, setHasRecovery] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ raw: string; message: string } | null>(null);
  const [pendingCloudUpload, setPendingCloudUpload] = useState<{
    collections: BackupCollections;
    message: string;
  } | null>(null);
  const [migratingCloud, setMigratingCloud] = useState(false);
  const [cloudUrl, setCloudUrl] = useState(
    () => getRuntimeCloudConfig()?.url || getEnvCloudConfig().url,
  );
  const [cloudKey, setCloudKey] = useState(() => getRuntimeCloudConfig()?.anonKey ?? "");
  const [newRole, setNewRole] = useState<TeamRole>("ventas");
  const canUsers = canManageUsers(user.role);
  const hasLocalDeviceData = (() => {
    try {
      return collectionsHaveBusinessData(readBackupCollections(localStorage));
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    void (async () => {
      try {
        const [list, status, company] = await Promise.all([
          api.authListUsers(),
          api.authStatus(),
          api.getCompanySettings(),
        ]);
        setUsers(list);
        setHasRecovery(status.hasRecovery);
        setSettings(company);
      } catch {
        setUsers([user]);
      }
    })();
  }, [user]);

  async function saveCompany(e: React.FormEvent) {
    e.preventDefault();
    try {
      const saved = await api.saveCompanySettings(settings);
      setSettings(saved);
      setMsg("Datos de empresa guardados.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar los datos de empresa");
      setMsg("");
    }
  }

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.authAddUser({ name: newName, email: newEmail, password: newPassword });
      const list = await api.authListUsers();
      const created = list.find((u) => u.email === newEmail.trim().toLowerCase());
      if (created && created.role !== newRole) {
        await api.authUpdateRole(created.id, newRole);
      }
      setUsers(await api.authListUsers());
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      setMsg("Persona agregada al equipo.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo agregar");
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.authChangePassword({ currentPassword, password: nextPassword });
      if (res.token) setSessionToken(res.token);
      setCurrentPassword("");
      setNextPassword("");
      setMsg("Contraseña actualizada. Los otros dispositivos de esta cuenta quedaron cerrados.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar la contraseña");
    }
  }

  async function removeTeammate() {
    if (!removeUser) return;
    try {
      await api.authDeleteUser(removeUser.id);
      setUsers(await api.authListUsers());
      setRemoveUser(null);
      setMsg("Persona quitada del equipo.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo quitar");
    }
  }

  async function resetTeammate(e: React.FormEvent) {
    e.preventDefault();
    if (resetUserId == null) return;
    try {
      await api.authResetUserPassword({ userId: resetUserId, password: resetPassword });
      setResetUserId(null);
      setResetPassword("");
      setMsg("Contraseña restablecida. Esa persona debe entrar de nuevo.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo restablecer");
    }
  }

  async function issueRecovery() {
    try {
      const res = await api.authIssueRecoveryCode();
      setRecoveryCode(res.recoveryCode);
      setHasRecovery(true);
      setMsg("Código nuevo generado. El anterior deja de servir.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar el código");
    }
  }

  function backupAllowed(): boolean {
    if (!canUsers) {
      setError("Solo administración puede descargar o restaurar el respaldo.");
      setMsg("");
      return false;
    }
    return true;
  }

  function saveBackupFile(json: string, safety: boolean) {
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = safety
      ? `cateringcrm-respaldo-seguridad-${day}.json`
      : `cateringcrm-respaldo-${day}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    recordBackupDownloaded(localStorage, new Date().toISOString());
  }

  async function downloadBackup() {
    if (!backupAllowed()) return;
    try {
      saveBackupFile(await api.exportBackup(), false);
      setMsg("Respaldo descargado. Guárdalo en un lugar seguro.");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo descargar el respaldo");
      setMsg("");
    }
  }

  async function onRestoreFile(file: File) {
    if (!canRestoreBackup(mode)) {
      setError("Restaurar solo está disponible cuando los datos están en este dispositivo.");
      setMsg("");
      return;
    }
    if (!backupAllowed()) return;
    try {
      const text = await file.text();
      const result = validateBackup(text);
      if (!result.ok) {
        setPendingRestore(null);
        setError(result.error);
        setMsg("");
        return;
      }
      let current: BackupCollections | null = null;
      try {
        current = readBackupCollections(localStorage);
      } catch {
        current = null;
      }
      setError("");
      setMsg("");
      setPendingRestore({
        raw: text,
        message: describeRestore(
          current,
          result.backup.collections,
          formatDate(result.backup.exportedAt),
        ),
      });
    } catch (e) {
      setPendingRestore(null);
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo");
      setMsg("");
    }
  }

  async function confirmRestore() {
    const pending = pendingRestore;
    if (!pending || !canRestoreBackup(mode) || !backupAllowed()) return;
    setPendingRestore(null);
    try {
      const safety = await api.exportBackup();
      saveBackupFile(safety, true);
      api.importLocalBackup(pending.raw);
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo restaurar");
      setMsg("");
    }
  }

  async function prepareCloudMigration(collections: BackupCollections, sourceLabel: string) {
    if (!canMigrateToCloud(mode) || !backupAllowed()) return;
    try {
      const planned = buildCloudMigrationPlan(collections);
      if (!planned.ok) {
        setError(planned.error);
        setMsg("");
        return;
      }
      const cloudEmpty = await api.isEmpty();
      if (!cloudEmpty) {
        setError(
          "La nube ya tiene datos. Para evitar duplicados, solo se puede migrar cuando la nube está vacía.",
        );
        setMsg("");
        return;
      }
      setError("");
      setMsg("");
      setPendingCloudUpload({
        collections,
        message: describeRestore(null, collections, sourceLabel),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo preparar la migración a la nube.");
      setMsg("");
    }
  }

  async function onMigrateDeviceToCloud() {
    try {
      const localData = readBackupCollections(localStorage);
      localData.companySettings = readStoredCompanySettings(localStorage);
      await prepareCloudMigration(localData, "este dispositivo");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron leer los datos de este dispositivo.");
    }
  }

  async function onMigrateFileToCloud(file: File) {
    try {
      const text = await file.text();
      const result = validateBackup(text);
      if (!result.ok) {
        setError(result.error);
        setMsg("");
        return;
      }
      await prepareCloudMigration(result.backup.collections, formatDate(result.backup.exportedAt));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo");
      setMsg("");
    }
  }

  async function confirmCloudMigration() {
    const pending = pendingCloudUpload;
    if (!pending || !canMigrateToCloud(mode) || !backupAllowed()) return;
    setPendingCloudUpload(null);
    setMigratingCloud(true);
    try {
      const summary = await api.importCloudBackup(pending.collections);
      setSettings(await api.getCompanySettings());
      setMsg(
        `Migración completada: ${summary.clients} cliente(s), ${summary.recipes} receta(s), ${summary.events} evento(s) y ${summary.quotes} cotización(es) subidos a la nube.`,
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el respaldo a la nube.");
      setMsg("");
    } finally {
      setMigratingCloud(false);
    }
  }

  async function onClearAll() {
    if (!canClearAllData()) return;
    if (!window.confirm("¿Borrar todos los datos? Esta acción no se puede deshacer.")) return;
    try {
      await api.clearAll();
      setMsg("Todos los datos fueron borrados.");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron borrar los datos");
    }
  }

  function saveCloud(e: React.FormEvent) {
    e.preventDefault();
    const url = cloudUrl.trim();
    const anonKey = cloudKey.trim();
    if (!url || !anonKey) {
      setError("Indica la URL y la clave anónima de Supabase.");
      return;
    }
    saveRuntimeCloudConfig({ url, anonKey });
    window.location.reload();
  }

  function disconnectCloud() {
    saveRuntimeCloudConfig(null);
    window.location.reload();
  }

  async function changeRole(id: number, role: TeamRole) {
    try {
      await api.authUpdateRole(id, role);
      setUsers(await api.authListUsers());
      setMsg("Rol actualizado.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar el rol");
    }
  }

  return (
    <div>
      <PageHeader
        title="Ajustes"
        subtitle="Empresa, acceso del equipo, nube y respaldos."
        actions={
          <Link to="/manual" className="btn">
            Manual de uso
          </Link>
        }
      />
      {error ? <div className="error-box">{error}</div> : null}
      {msg ? <p className="meta">{msg}</p> : null}

      <div className="stack">
        <section className="panel">
          <h2>Almacenamiento</h2>
          <p>
            Modo actual: <strong>{getDataModeLabel(mode)}</strong>
          </p>
          {mode === "static" ? (
            <div className="banner banner-warn" style={{ marginTop: 12 }}>
              <p style={{ margin: "0 0 8px" }}>
                En GitHub Pages sin nube, cada celular guarda sus propios datos. Pega aquí la URL y
                la clave anónima de Supabase (no hace falta secretos de GitHub).
              </p>
            </div>
          ) : mode === "supabase" ? (
            <p className="meta">Los datos se sincronizan en la nube entre dispositivos.</p>
          ) : (
            <p className="meta">Usando el servidor Netlify / base Postgres.</p>
          )}
        </section>

        <form className="panel form-grid" onSubmit={saveCloud}>
          <h2>Conectar nube (Supabase)</h2>
          <p className="meta">
            En Project Settings → API copia Project URL y la clave <code>anon public</code>. Hay que
            ejecutar el SQL de <code>supabase/migrations/</code> (<code>001</code> a <code>013</code>)
            en el editor. La clave queda en este navegador.
          </p>
          <FormField label="Project URL">
            <input
              value={cloudUrl}
              onChange={(e) => setCloudUrl(e.target.value)}
              placeholder="https://xxxx.supabase.co"
              autoComplete="off"
            />
          </FormField>
          <FormField label="Anon key">
            <input
              value={cloudKey}
              onChange={(e) => setCloudKey(e.target.value)}
              placeholder="eyJ..."
              autoComplete="off"
            />
          </FormField>
          <div className="form-actions">
            <button type="submit" className="btn primary">
              Guardar y recargar
            </button>
            {getRuntimeCloudConfig() ? (
              <button type="button" className="btn ghost" onClick={disconnectCloud}>
                Quitar conexión de este dispositivo
              </button>
            ) : null}
          </div>
        </form>

        <form className="panel form-grid" onSubmit={(e) => void saveCompany(e)}>
          <h2>Datos para cotizaciones</h2>
          <p className="meta">
            Se comparten en todo el equipo y en el enlace público que abre el cliente.
          </p>
          <fieldset disabled={!canUsers} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 14 }}>
          <FormField label="Nombre de la empresa">
            <input
              value={settings.companyName}
              onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
            />
          </FormField>
          <div className="grid-2">
            <FormField label="Teléfono">
              <input
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
              />
            </FormField>
            <FormField label="Email">
              <input
                type="email"
                value={settings.email}
                onChange={(e) => setSettings({ ...settings, email: e.target.value })}
              />
            </FormField>
          </div>
          <FormField label="Dirección">
            <input
              value={settings.address}
              onChange={(e) => setSettings({ ...settings, address: e.target.value })}
            />
          </FormField>
          <FormField label="Validez de cotización (días)">
            <input
              type="number"
              min={1}
              value={settings.quoteValidityDays}
              onChange={(e) =>
                setSettings({ ...settings, quoteValidityDays: Number(e.target.value) || 15 })
              }
            />
          </FormField>
          <FormField
            label="IVA en cotizaciones"
            hint="En Chile el IVA general es 19%. Se suma al neto al imprimir y compartir."
          >
            <span className="inline-row" style={{ alignItems: "center" }}>
              <input
                type="checkbox"
                checked={settings.addIva}
                onChange={(e) => setSettings({ ...settings, addIva: e.target.checked })}
              />
              Agregar IVA al total
            </span>
          </FormField>
          {settings.addIva ? (
            <FormField label="Tasa IVA (%)">
              <input
                type="number"
                min={0}
                max={100}
                value={settings.ivaRate}
                onChange={(e) =>
                  setSettings({ ...settings, ivaRate: Number(e.target.value) || 19 })
                }
              />
            </FormField>
          ) : null}
          <FormField label="Texto fijo / condiciones">
            <textarea
              value={settings.quoteNotes}
              onChange={(e) => setSettings({ ...settings, quoteNotes: e.target.value })}
            />
          </FormField>
          </fieldset>
          {canUsers ? (
            <button type="submit" className="btn primary">
              Guardar empresa
            </button>
          ) : (
            <p className="meta">Solo administración puede editar los datos de la empresa.</p>
          )}
        </form>

        <section className="panel form-grid">
          <h2>Equipo</h2>
          <p className="meta">
            Sesión de {user.name} ({user.email}). En modo servidor, las APIs rechazan peticiones sin
            login. En Supabase, las tablas del CRM y el acceso del equipo exigen esa sesión (RLS);
            la clave anónima ya no alcanza para leer datos. En modo local el login solo cierra la
            app de este dispositivo. El acceso de prueba (“Probar sin contraseña”, usuario{" "}
            <code>demo@cateringcrm.app</code>) está desactivado por defecto; se activa con{" "}
            <code>DEMO_LOGIN=true</code> en Netlify o <code>VITE_DEMO_LOGIN=true</code> en Pages.
            En Supabase hay que ejecutar también <code>007_demo_login.sql</code> y{" "}
            <code>014_audit_rls_grants_demo_login.sql</code>.
          </p>
          {users.length ? (
            <ul className="checklist">
              {users.map((u) => (
                <li key={u.id} className="inline-row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span>
                    {u.name} · {u.email}
                    {u.id === user.id ? " (tú)" : ""}
                    {isDemoUserEmail(u.email) ? " · acceso de prueba" : ""}
                    {canUsers && u.id !== user.id ? (
                      <select
                        value={u.role}
                        style={{ marginLeft: 8 }}
                        onChange={(e) => void changeRole(u.id, e.target.value as TeamRole)}
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {TEAM_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="meta"> · {TEAM_ROLE_LABELS[u.role ?? "admin"]}</span>
                    )}
                  </span>
                  {canUsers && u.id !== user.id ? (
                    <span className="page-actions">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setResetUserId(u.id);
                          setResetPassword("");
                        }}
                      >
                        Contraseña
                      </button>
                      <button type="button" className="btn danger" onClick={() => setRemoveUser(u)}>
                        Quitar
                      </button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {resetUserId != null ? (
            <form className="form-grid" onSubmit={(e) => void resetTeammate(e)}>
              <FormField
                label={`Nueva contraseña para ${users.find((u) => u.id === resetUserId)?.name ?? "la persona"}`}
              >
                <input
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  minLength={8}
                  required
                  autoComplete="new-password"
                />
              </FormField>
              <div className="form-actions">
                <button type="submit" className="btn primary">
                  Restablecer
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setResetUserId(null);
                    setResetPassword("");
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : null}
          {canUsers ? (
          <form className="form-grid" onSubmit={(e) => void addUser(e)}>
            <FormField label="Nombre">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} required />
            </FormField>
            <FormField label="Email">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Contraseña (mín. 8)">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
                autoComplete="new-password"
              />
            </FormField>
            <FormField label="Rol">
              <select value={newRole} onChange={(e) => setNewRole(e.target.value as TeamRole)}>
                {TEAM_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {TEAM_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </FormField>
            <button type="submit" className="btn primary">
              Agregar persona
            </button>
          </form>
          ) : (
            <p className="meta">Solo administración puede agregar o quitar personas.</p>
          )}
        </section>

        <section className="panel">
          <h2>Código de recuperación</h2>
          <p className="meta">
            {hasRecovery
              ? "Ya tienes un código personal. Si lo perdiste, genera otro: el anterior deja de servir solo para tu cuenta."
              : "Genera tu código y guárdalo. Sirve para restablecer tu contraseña con tu email, no la de otra persona."}
          </p>
          {recoveryCode ? <p className="recovery-code">{recoveryCode}</p> : null}
          <div className="form-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn primary" onClick={() => void issueRecovery()}>
              {hasRecovery ? "Generar código nuevo" : "Generar código"}
            </button>
          </div>
        </section>

        <form className="panel form-grid" onSubmit={(e) => void changePassword(e)}>
          <h2>Cambiar mi contraseña</h2>
          <FormField label="Contraseña actual">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </FormField>
          <FormField label="Nueva contraseña">
            <input
              type="password"
              value={nextPassword}
              onChange={(e) => setNextPassword(e.target.value)}
              minLength={8}
              required
              autoComplete="new-password"
            />
          </FormField>
          <button type="submit" className="btn primary">
            Guardar contraseña
          </button>
        </form>

        <section className="panel">
          <h2>Respaldo</h2>
          {canUsers ? (
            <>
              <p className="meta">
                Descarga un archivo con clientes, eventos, recetas, ingredientes, proveedores,
                cotizaciones, abonos, stock y compras. No incluye contraseñas ni claves de la nube.
              </p>
              <div className="form-actions">
                <button type="button" className="btn" onClick={() => void downloadBackup()}>
                  Descargar respaldo
                </button>
                {canRestoreBackup(mode) ? (
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                    Restaurar respaldo
                  </button>
                ) : null}
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onRestoreFile(f);
                    e.target.value = "";
                  }}
                />
              </div>
              {canRestoreBackup(mode) ? (
                <p className="meta" style={{ marginTop: 12 }}>
                  Al restaurar te mostramos cuántos registros trae el archivo y pedimos confirmación.
                  Antes se descarga una copia de lo que hay ahora, porque el archivo reemplaza los
                  datos de este dispositivo. Las contraseñas no cambian.
                </p>
              ) : (
                <p className="meta" style={{ marginTop: 12 }}>
                  Restaurar reemplazando todo solo aplica en modo local. En modo nube puedes subir
                  datos cuando la base esté vacía.
                </p>
              )}
              {canMigrateToCloud(mode) ? (
                <div style={{ marginTop: 16 }}>
                  <h3>Migrar datos a la nube (base vacía)</h3>
                  <p className="meta">
                    Sube los datos que probaste en este dispositivo o un archivo <code>.json</code>{" "}
                    de respaldo. Solo se ejecuta si la nube aún no tiene clientes, eventos ni
                    recetas, para no duplicar registros.
                  </p>
                  <div className="form-actions">
                    {hasLocalDeviceData ? (
                      <button
                        type="button"
                        className="btn primary"
                        disabled={migratingCloud}
                        onClick={() => void onMigrateDeviceToCloud()}
                      >
                        {migratingCloud ? "Subiendo…" : "Subir datos de este dispositivo"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn"
                      disabled={migratingCloud}
                      onClick={() => cloudFileRef.current?.click()}
                    >
                      {migratingCloud ? "Subiendo…" : "Subir respaldo (.json) a la nube"}
                    </button>
                    <input
                      ref={cloudFileRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void onMigrateFileToCloud(f);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <p className="meta">Solo administración puede descargar o restaurar el respaldo.</p>
          )}
          {!canClearAllData() ? (
            <p className="meta" style={{ marginTop: 12 }}>
              En modo servidor, el borrado masivo no está disponible desde la app.
            </p>
          ) : (
            <div className="form-actions" style={{ marginTop: 12 }}>
              <button type="button" className="btn danger" onClick={() => void onClearAll()}>
                Borrar todos los datos
              </button>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title="Restaurar respaldo"
        message={pendingRestore?.message ?? ""}
        confirmLabel="Restaurar"
        onCancel={() => setPendingRestore(null)}
        onConfirm={confirmRestore}
      />
      <ConfirmDialog
        open={Boolean(pendingCloudUpload)}
        title="Subir datos a la nube"
        message={pendingCloudUpload?.message ?? ""}
        confirmLabel="Subir a la nube"
        danger={false}
        onCancel={() => setPendingCloudUpload(null)}
        onConfirm={() => void confirmCloudMigration()}
      />
      <ConfirmDialog
        open={Boolean(removeUser)}
        title="Quitar del equipo"
        message={
          removeUser
            ? `¿Quitar a ${removeUser.name} (${removeUser.email})? Ya no podrá entrar.`
            : ""
        }
        confirmLabel="Quitar"
        onCancel={() => setRemoveUser(null)}
        onConfirm={() => void removeTeammate()}
      />
    </div>
  );
}
