const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

let updateNotified = false;
const listeners = new Set<() => void>();

export type ActiveElementLike = {
  tagName?: string;
  isContentEditable?: boolean;
} | null | undefined;

export function isEditingElement(active: ActiveElementLike): boolean {
  if (!active) return false;
  if (active.isContentEditable) return true;
  const tag = (active.tagName ?? "").toUpperCase();
  return EDITABLE_TAGS.has(tag);
}

/** Recarga automáticamente salvo si el usuario está escribiendo en un campo de formulario. */
export function shouldAutoReloadForUpdate(active: ActiveElementLike): boolean {
  return !isEditingElement(active);
}

export function notifyPwaUpdateAvailable(): void {
  if (updateNotified) return;
  updateNotified = true;
  for (const listener of listeners) {
    listener();
  }
}

export function hasPendingPwaUpdate(): boolean {
  return updateNotified;
}

export function resetPwaUpdateFlag(): void {
  updateNotified = false;
  listeners.clear();
}

export function onPwaUpdateAvailable(handler: () => void): () => void {
  listeners.add(handler);
  return () => {
    listeners.delete(handler);
  };
}

export type UpdateCheckRegistration = {
  update: () => Promise<unknown>;
};

export function createUpdateChecker(
  registration: UpdateCheckRegistration | undefined,
  options?: { minIntervalMs?: number; now?: () => number; isOnline?: () => boolean },
): () => void {
  const minIntervalMs = options?.minIntervalMs ?? 60_000;
  const now = options?.now ?? (() => Date.now());
  const isOnline =
    options?.isOnline ?? (() => (typeof navigator === "undefined" ? true : navigator.onLine));
  let lastCheckAt = -Infinity;

  return () => {
    if (!registration || !isOnline()) return;
    const current = now();
    if (current - lastCheckAt < minIntervalMs) return;
    lastCheckAt = current;
    void registration.update().catch(() => {});
  };
}
