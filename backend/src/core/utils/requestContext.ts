import { AsyncLocalStorage } from "node:async_hooks";

export interface IRequestLogContext {
  requestId: string;
  method?: string;
  path?: string;
}

const requestContextStorage = new AsyncLocalStorage<IRequestLogContext>();

/**
 * Runs an async callback inside a request-scoped correlation context.
 */
export function runWithRequestContext<T>(context: IRequestLogContext, fn: () => T): T {
  return requestContextStorage.run(context, fn);
}

/**
 * Returns the active request correlation context, or undefined outside HTTP requests.
 */
export function getRequestContext(): IRequestLogContext | undefined {
  return requestContextStorage.getStore();
}
