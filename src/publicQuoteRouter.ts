export class ApiHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
  }
}

export type PublicQuoteMode = "supabase" | "netlify" | "static";

export async function routePublicQuote<T>(
  mode: PublicQuoteMode,
  handlers: {
    cloud: () => Promise<T>;
    remote: () => Promise<T>;
    local: () => T | Promise<T>;
  },
): Promise<T> {
  if (mode === "supabase") return handlers.cloud();
  if (mode === "static") return await handlers.local();
  try {
    return await handlers.remote();
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    return await handlers.local();
  }
}
