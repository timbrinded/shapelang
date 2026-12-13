export type Handler = (params: Record<string, string>) => unknown;

const routes = new Map<string, Handler>();

export function registerRoute(path: string, handler: Handler): void {
  routes.set(path, handler);
}
