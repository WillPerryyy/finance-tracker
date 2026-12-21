// Always relative: the desktop app serves this page from the backend itself, and in development
// Vite proxies /api. The backend refuses requests from any other origin.
const BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status}: ${text}`);
  }
  return res.json();
}

// Accounts (high-level account tracking)
export const getAccounts = () => request<any[]>('/accounts');
export const createAccount = (data: any) =>
  request<any>('/accounts', { method: 'POST', body: JSON.stringify(data) });
export const updateAccount = (id: string, data: any) =>
  request<any>(`/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteAccount = (id: string) =>
  request<any>(`/accounts/${id}`, { method: 'DELETE' });
export const getAccountTypes = () => request<Record<string, string>>('/accounts/types');

// Projections
export const getProjections = () => request<any>('/projections');
export const updateProjections = (data: any) =>
  request<any>('/projections', { method: 'PUT', body: JSON.stringify(data) });
export const updateProjectionSettings = (data: any) =>
  request<any>('/projections/settings', { method: 'PUT', body: JSON.stringify(data) });
export const updateProjectionCategory = (catId: string, data: any) =>
  request<any>(`/projections/categories/${catId}`, { method: 'PUT', body: JSON.stringify(data) });
export const getProjectionSummary = () => request<any>('/projections/summary');
export const getForecast = () => request<any>('/projections/forecast');

/** Changes to try without saving them. An empty or null field means "use the current setting". */
export interface Overrides {
  retirement_age?: number | null;
  contribution_growth_pct?: number | null;
  extra_monthly?: number | null;
  exclude_events?: string[];
  typical_growth?: boolean;
}
export interface ForecastBody { extra_data_dirs?: string[]; profile_labels?: string[]; overrides?: Overrides }

export const getCombinedForecast = (body: ForecastBody) =>
  request<any>('/projections/combined-forecast', { method: 'POST', body: JSON.stringify(body) });
export const getForecastRange = (body: ForecastBody) =>
  request<any>('/projections/range', { method: 'POST', body: JSON.stringify(body) });
export const getProgress = (baseline?: string) =>
  request<any>(`/projections/progress${baseline ? `?baseline=${encodeURIComponent(baseline)}` : ''}`);

// Alternatives
export const getAlternatives = () => request<any[]>('/alternatives');
export const createAlternative = (data: any) =>
  request<any>('/alternatives', { method: 'POST', body: JSON.stringify(data) });
export const updateAlternative = (id: string, data: any) =>
  request<any>(`/alternatives/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteAlternative = (id: string) =>
  request<any>(`/alternatives/${id}`, { method: 'DELETE' });

// Travel
export const getTravel = () => request<any[]>('/travel');
export const createTravel = (data: any) =>
  request<any>('/travel', { method: 'POST', body: JSON.stringify(data) });
export const updateTravel = (id: string, data: any) =>
  request<any>(`/travel/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteTravel = (id: string) =>
  request<any>(`/travel/${id}`, { method: 'DELETE' });
export const getResidencySummary = (year?: number) =>
  request<any[]>(`/travel/residency-summary${year ? `?year=${year}` : ''}`);
export const getKnownLocations = () => request<any>('/travel/locations');

// Exchange rates
export const getExchangeRates = () => request<any>('/exchange-rates');
export const refreshExchangeRates = () => request<any>('/exchange-rates/refresh', { method: 'POST' });

// Dashboard
export const getNetWorth = () => request<any>('/dashboard/net-worth');
export const getAllocation = () => request<any>('/dashboard/allocation');

// Life Events
export const getLifeEvents = () => request<any[]>('/life-events');
export const getLifeEventMeta = () => request<any>('/life-events/meta');
export const createLifeEvent = (data: any) =>
  request<any>('/life-events', { method: 'POST', body: JSON.stringify(data) });
export const updateLifeEvent = (id: string, data: any) =>
  request<any>(`/life-events/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteLifeEvent = (id: string) =>
  request<any>(`/life-events/${id}`, { method: 'DELETE' });

// Settings
export const getSettings = () => request<any>('/settings');
export const updateSettings = (data: any) =>
  request<any>('/settings', { method: 'PUT', body: JSON.stringify(data) });

// Profiles
export const profilesApi = {
  list:     ()                   => request<any>('/profiles'),
  create:   (name: string)       => request<any>('/profiles', { method: 'POST', body: JSON.stringify({ name }) }),
  rename:   (id: string, name: string) => request<any>(`/profiles/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  activate: (id: string)         => request<any>(`/profiles/${id}/activate`, { method: 'POST' }),
  remove:   (id: string)         => request<any>(`/profiles/${id}`, { method: 'DELETE' }),
};

// Debts
export const getDebts = () => request<any[]>('/debts');
export const createDebt = (data: any) =>
  request<any>('/debts', { method: 'POST', body: JSON.stringify(data) });
export const updateDebt = (id: string, data: any) =>
  request<any>(`/debts/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteDebt = (id: string) =>
  request<any>(`/debts/${id}`, { method: 'DELETE' });

// Backup
export const exportBackup = () => request<any>('/backup');
export const restoreBackup = (data: any) =>
  request<any>('/backup/restore', { method: 'POST', body: JSON.stringify(data) });
export const getAutomaticBackups = () => request<any>('/backup/automatic');
export const restoreAutomaticBackup = (id: string) =>
  request<any>(`/backup/automatic/${id}/restore`, { method: 'POST' });

// App updates
export const getUpdates = (force = false) => request<any>(`/updates${force ? '?force=true' : ''}`);
