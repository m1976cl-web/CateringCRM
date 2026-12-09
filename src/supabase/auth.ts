import { parseDemoLoginFlag } from "../../shared/demoLogin";
import {
  hashPassword,
  normalizeRecoveryCode,
  randomRecoveryCode,
} from "../../shared/password";
import type { AuthUser } from "../api";
import {
  fail,
  rpcJson,
  toPublicUser,
  type AuthRpcSession,
  type AuthRpcUser,
} from "./shared";

export const cloudAuth = {
  async updateUserRole(id: number, role: string) {
    const res = await rpcJson<{ user: AuthRpcUser }>("crm_auth_set_role", {
      p_user_id: id,
      p_role: role,
    });
    return toPublicUser(res.user);
  },

  async authStatus() {
    const status = await rpcJson<{
      configured: boolean;
      user: AuthRpcUser | null;
      hasRecovery: boolean;
      demoAvailable?: boolean;
    }>("crm_auth_status");
    return {
      configured: Boolean(status.configured),
      user: status.user ? toPublicUser(status.user) : null,
      hasRecovery: Boolean(status.hasRecovery),
      demoAvailable:
        status.demoAvailable !== false && parseDemoLoginFlag(import.meta.env.VITE_DEMO_LOGIN),
    };
  },

  async authSetup(body: { name: string; email: string; password: string }) {
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    if (!name) fail("El nombre es obligatorio");
    if (!email.includes("@")) fail("Indica un email válido");
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    const recoveryCode = randomRecoveryCode();
    const recovery = await hashPassword(normalizeRecoveryCode(recoveryCode));
    const res = await rpcJson<AuthRpcSession>("crm_auth_setup", {
      p_name: name,
      p_email: email,
      p_password_salt: hashed.salt,
      p_password_hash: hashed.hash,
      p_recovery_salt: recovery.salt,
      p_recovery_hash: recovery.hash,
    });
    return { user: toPublicUser(res.user), token: res.token, recoveryCode };
  },

  async authLogin(body: { email: string; password: string }) {
    const email = body.email.trim().toLowerCase();
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_login_salt", { p_email: email });
    const hashed = await hashPassword(body.password, salt);
    const res = await rpcJson<AuthRpcSession>("crm_auth_login", {
      p_email: email,
      p_password_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user), token: res.token };
  },

  async authDemoLogin() {
    if (!parseDemoLoginFlag(import.meta.env.VITE_DEMO_LOGIN)) {
      fail("El acceso de prueba está desactivado");
    }
    try {
      const res = await rpcJson<AuthRpcSession>("crm_auth_demo");
      return { user: toPublicUser(res.user), token: res.token };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (/crm_auth_demo|does not exist|PGRST202|schema cache/i.test(msg)) {
        fail("Falta aplicar supabase/migrations/007_demo_login.sql en el SQL Editor de Supabase.");
      }
      throw e;
    }
  },

  async authLogout() {
    await rpcJson<{ ok: boolean }>("crm_auth_logout");
    return { ok: true };
  },

  async authListUsers(): Promise<AuthUser[]> {
    const rows = await rpcJson<AuthRpcUser[]>("crm_auth_users");
    return (rows ?? []).map(toPublicUser);
  },

  async authAddUser(body: { name: string; email: string; password: string }) {
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    if (!name) fail("El nombre es obligatorio");
    if (!email.includes("@")) fail("Indica un email válido");
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    const res = await rpcJson<{ user: AuthRpcUser }>("crm_auth_add_user", {
      p_name: name,
      p_email: email,
      p_password_salt: hashed.salt,
      p_password_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user) };
  },

  async authChangePassword(body: { currentPassword: string; password: string }) {
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_password_salt");
    const current = await hashPassword(body.currentPassword, salt);
    const next = await hashPassword(body.password);
    const changed = await rpcJson<{ ok?: boolean; token: string }>("crm_auth_change_password", {
      p_current_hash: current.hash,
      p_new_salt: next.salt,
      p_new_hash: next.hash,
    });
    return { ok: true, token: changed.token };
  },

  async authDeleteUser(id: number) {
    await rpcJson<{ ok: boolean }>("crm_auth_delete_user", { p_user_id: id });
    return { ok: true };
  },

  async authResetUserPassword(body: { userId: number; password: string }) {
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    await rpcJson<{ ok: boolean }>("crm_auth_reset_password", {
      p_user_id: body.userId,
      p_new_salt: hashed.salt,
      p_new_hash: hashed.hash,
    });
    return { ok: true };
  },

  async authIssueRecoveryCode() {
    const recoveryCode = randomRecoveryCode();
    const hashed = await hashPassword(normalizeRecoveryCode(recoveryCode));
    await rpcJson<{ ok: boolean }>("crm_auth_set_recovery", {
      p_code_salt: hashed.salt,
      p_code_hash: hashed.hash,
    });
    return { recoveryCode };
  },

  async authRecover(body: { email: string; code: string; password: string }) {
    const email = body.email.trim().toLowerCase();
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_recovery_salt", { p_email: email });
    const codeHash = await hashPassword(normalizeRecoveryCode(body.code), salt);
    const hashed = await hashPassword(body.password);
    const res = await rpcJson<AuthRpcSession>("crm_auth_recover", {
      p_email: email,
      p_code_hash: codeHash.hash,
      p_new_salt: hashed.salt,
      p_new_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user), token: res.token };
  },
};
