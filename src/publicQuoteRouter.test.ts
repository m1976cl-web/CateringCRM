import { describe, expect, it, vi } from "vitest";
import { ApiHttpError, routePublicQuote } from "./publicQuoteRouter";

describe("routePublicQuote", () => {
  it("en modo supabase consulta la nube directamente sin leer localStorage", async () => {
    const cloud = vi.fn(async () => "cloud-ok");
    const remote = vi.fn(async () => "remote-ok");
    const local = vi.fn(() => "local-stale");

    const res = await routePublicQuote("supabase", { cloud, remote, local });

    expect(res).toBe("cloud-ok");
    expect(cloud).toHaveBeenCalledTimes(1);
    expect(local).not.toHaveBeenCalled();
    expect(remote).not.toHaveBeenCalled();
  });

  it("en modo static usa local sin llamar remoto ni nube", async () => {
    const cloud = vi.fn(async () => "cloud");
    const remote = vi.fn(async () => "remote");
    const local = vi.fn(() => "local-ok");

    const res = await routePublicQuote("static", { cloud, remote, local });

    expect(res).toBe("local-ok");
    expect(local).toHaveBeenCalledTimes(1);
    expect(cloud).not.toHaveBeenCalled();
    expect(remote).not.toHaveBeenCalled();
  });

  it("en modo netlify consulta el servidor primero y propaga errores HTTP del servidor", async () => {
    const cloud = vi.fn(async () => "cloud");
    const remote = vi.fn(async () => {
      throw new ApiHttpError("Esta cotización ya no está vigente", 410);
    });
    const local = vi.fn(() => "local-stale");

    await expect(routePublicQuote("netlify", { cloud, remote, local })).rejects.toThrow(
      "Esta cotización ya no está vigente",
    );
    expect(local).not.toHaveBeenCalled();
  });

  it("en modo netlify cae a local solo ante fallo de red", async () => {
    const cloud = vi.fn(async () => "cloud");
    const remote = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const local = vi.fn(() => "local-fallback");

    const res = await routePublicQuote("netlify", { cloud, remote, local });

    expect(res).toBe("local-fallback");
    expect(remote).toHaveBeenCalledTimes(1);
    expect(local).toHaveBeenCalledTimes(1);
  });
});
