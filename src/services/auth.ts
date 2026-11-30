export type ShopkeeperUser = { role: 'shopkeeper'; id: string; ownerName: string; shopName: string; email: string; shopId: string };
export type CustomerUser = { role: 'customer'; id: string; name: string; phone: string };
export type AuthUser = ShopkeeperUser | CustomerUser;

const TOKEN_KEY = 'hisabflow_session_token_v2';
export const getAuthToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setAuthToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const clearAuthToken = () => localStorage.removeItem(TOKEN_KEY);
export const authHeaders = (): Record<string, string> => {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

async function authRequest<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
  return data as T;
}

export async function registerShopkeeper(input: { ownerName: string; shopName: string; email: string; password: string }) {
  const result = await authRequest<{ token: string; user: ShopkeeperUser }>('/api/auth/register-shopkeeper', input);
  setAuthToken(result.token); return result.user;
}
export async function loginShopkeeper(input: { email: string; password: string }) {
  const result = await authRequest<{ token: string; user: ShopkeeperUser }>('/api/auth/login-shopkeeper', input);
  setAuthToken(result.token); return result.user;
}
export async function registerCustomer(input: { name: string; phone: string; pin: string }) {
  const result = await authRequest<{ token: string; user: CustomerUser }>('/api/auth/register-customer', input);
  setAuthToken(result.token); return result.user;
}
export async function loginCustomer(input: { phone: string; pin: string }) {
  const result = await authRequest<{ token: string; user: CustomerUser }>('/api/auth/login-customer', input);
  setAuthToken(result.token); return result.user;
}
export async function getCurrentUser(): Promise<AuthUser | null> {
  if (!getAuthToken()) return null;
  try {
    const result = await authRequest<{ user: AuthUser }>('/api/auth/me', undefined, 'GET');
    return result.user;
  } catch {
    clearAuthToken(); return null;
  }
}
export async function logout() {
  try { await authRequest('/api/auth/logout', {}, 'POST'); } finally { clearAuthToken(); }
}
export async function fetchCustomerPortal() {
  return authRequest<{ customer: CustomerUser; shops: Array<{ shopId: string; shopName: string; customer: import('../types/hisab.ts').Customer; transactions: import('../types/hisab.ts').Transaction[] }> }>('/api/customer/portal', undefined, 'GET');
}
export async function removeCustomerShop(shopId: string) {
  return authRequest<{ ok: boolean }>(`/api/customer/shops/${encodeURIComponent(shopId)}`, undefined, 'DELETE');
}
