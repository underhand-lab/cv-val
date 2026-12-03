export function errorMessage(error: unknown, operation = 'Operation failed'): string {
    if (error instanceof Error) return error.message;
    if (!(error instanceof Event)) return String(error);

    const event = error as Event & { message?: string };
    const target = event.target as (EventTarget & { src?: string; responseURL?: string; status?: number }) | null;
    const url = target?.src || target?.responseURL;
    const resource = url ? ` · ${url}` : '';
    const status = target?.status ? ` · HTTP ${target.status}` : '';
    const detail = event.message ? ` · ${event.message}` : '';
    return `${operation} (${event.type}${status}${resource}${detail})`;
}
