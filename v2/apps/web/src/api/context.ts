import { createContext, use } from 'react';
import type { ApiClient } from './client.ts';

export const ApiContext = createContext<ApiClient | null>(null);

/** The client every page asks the panel with. */
export function useApi(): ApiClient {
  const api = use(ApiContext);
  if (!api) throw new Error('the app has no API client');
  return api;
}
