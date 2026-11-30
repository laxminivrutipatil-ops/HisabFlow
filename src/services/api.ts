import {
  ConversationTurn,
  Customer,
  Expense,
  LangMode,
  ParsedUtterance,
  Product,
  SaleLineItem,
  StoreData,
  Transaction,
  TransactionDraft,
} from '../types/hisab.ts';
import { createInitialSeedData } from '../utils/calculations.ts';
import { parseUtteranceLocally } from '../utils/localParser.ts';
import { authHeaders, clearAuthToken, getAuthToken } from './auth.ts';

const localBackupKey = () => `hisabflow_store_backup_v2_${getAuthToken().slice(0, 16) || 'anonymous'}`;

export function saveLocalBackup(store: StoreData) {
  try {
    localStorage.setItem(localBackupKey(), JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalBackup(): StoreData {
  try {
    const raw = localStorage.getItem(localBackupKey());
    if (raw) {
      return JSON.parse(raw) as StoreData;
    }
  } catch {
    // Ignore parse errors
  }
  const seed = createInitialSeedData();
  saveLocalBackup(seed);
  return seed;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError';
}

function createCombinedSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
    didTimeout: () => timedOut,
  };
}

async function requestJson<T>(
  url: string,
  options?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const { timeoutMs = 45000, signal: externalSignal, ...fetchOptions } = options || {};
  const combined = createCombinedSignal(timeoutMs, externalSignal ?? undefined);

  try {
    const res = await fetch(url, {
      ...fetchOptions,
      headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(fetchOptions.headers || {}) },
      signal: combined.signal,
    });
    const data = await res.json();
    if (res.status === 401) clearAuthToken();
    if (!res.ok) {
      const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
        status?: number;
        payload?: unknown;
      };
      err.status = res.status;
      err.payload = data;
      throw err;
    }
    return data as T;
  } catch (err) {
    if (combined.didTimeout()) {
      throw new Error('Server request timed out.');
    }
    throw err;
  } finally {
    combined.cleanup();
  }
}

export async function fetchCapabilities(): Promise<{
  geminiConfigured: boolean;
  persistenceMode: string;
  supportedVoiceLanguages?: string[];
}> {
  try {
    return await requestJson('/api/capabilities', { timeoutMs: 8000 });
  } catch {
    return {
      geminiConfigured: false,
      persistenceMode: 'localStorage',
      supportedVoiceLanguages: ['kn-IN', 'mr-IN', 'en-IN'],
    };
  }
}

export async function fetchStore(): Promise<{ store: StoreData; backendAvailable: boolean }> {
  try {
    const store = await requestJson<StoreData>('/api/store', { timeoutMs: 10000 });
    saveLocalBackup(store);
    return { store, backendAvailable: true };
  } catch (err) {
    if ((err as { status?: number })?.status === 401) throw err;
    return { store: loadLocalBackup(), backendAvailable: false };
  }
}

export async function resetDemoStore(): Promise<StoreData> {
  const store = await requestJson<StoreData>('/api/reset-demo', { method: 'POST' });
  saveLocalBackup(store);
  return store;
}

export async function createCustomer(
  payload: {
    name: string;
    phone: string;
    notes?: string;
    balance?: number;
  },
  options?: { linkIfExists?: boolean }
): Promise<{ customer: Customer; store: StoreData; duplicate?: boolean }> {
  const res = await fetch('/api/customers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (res.status === 409 && options?.linkIfExists && data?.existingCustomer) {
    if (data.store) saveLocalBackup(data.store);
    return { customer: data.existingCustomer as Customer, store: data.store as StoreData, duplicate: true };
  }
  if (!res.ok) {
    throw new Error(data?.error || `Failed to create customer (${res.status})`);
  }
  saveLocalBackup(data.store);
  return { customer: data.customer as Customer, store: data.store as StoreData, duplicate: false };
}

export async function updateCustomer(
  id: string,
  payload: { name: string; phone: string; notes?: string }
): Promise<{ customer: Customer; store: StoreData }> {
  const data = await requestJson<{ customer: Customer; store: StoreData }>(`/api/customers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  saveLocalBackup(data.store);
  return data;
}

export async function deleteCustomer(id: string): Promise<{ store: StoreData }> {
  const data = await requestJson<{ store: StoreData }>(`/api/customers/${id}`, { method: 'DELETE' });
  saveLocalBackup(data.store);
  return data;
}

export async function createProduct(payload: {
  name: string;
  kannadaName?: string;
  marathiName?: string;
  category: string;
  unit: string;
  sellingPrice: number;
  costPrice?: number;
  stock: number;
  lowStockThreshold: number;
}): Promise<{ product: Product; store: StoreData }> {
  const data = await requestJson<{ product: Product; store: StoreData }>('/api/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  saveLocalBackup(data.store);
  return data;
}

export async function updateProduct(
  id: string,
  payload: Partial<{
    name: string;
    kannadaName: string;
    marathiName: string;
    category: string;
    unit: string;
    sellingPrice: number;
    costPrice: number | '';
    stock: number;
    lowStockThreshold: number;
  }>
): Promise<{ product: Product; store: StoreData }> {
  const data = await requestJson<{ product: Product; store: StoreData }>(`/api/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  saveLocalBackup(data.store);
  return data;
}

export async function deleteProduct(id: string): Promise<{ store: StoreData }> {
  const data = await requestJson<{ store: StoreData }>(`/api/products/${id}`, {
    method: 'DELETE',
  });
  saveLocalBackup(data.store);
  return data;
}

export async function saveTransaction(payload: {
  idempotencyKey: string;
  type: 'sale' | 'payment';
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  isWalkIn?: boolean;
  productId?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  explicitTotal?: number;
  totalAmount?: number;
  items?: SaleLineItem[];
  amountPaid: number;
  paymentMode: string;
  notes?: string;
  source: 'voice' | 'manual';
  rawInput?: string;
}): Promise<{ duplicate: boolean; transaction: Transaction; store: StoreData }> {
  const data = await requestJson<{ duplicate: boolean; transaction: Transaction; store: StoreData }>(
    '/api/transactions',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  saveLocalBackup(data.store);
  return data;
}

export async function saveExpense(payload: {
  idempotencyKey: string;
  title: string;
  category: Expense['category'];
  amount: number;
  paymentMode: 'cash' | 'upi' | 'bank';
  notes?: string;
  source: 'voice' | 'manual';
}): Promise<{ duplicate: boolean; expense: Expense; store: StoreData }> {
  const data = await requestJson<{ duplicate: boolean; expense: Expense; store: StoreData }>(
    '/api/expenses',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  saveLocalBackup(data.store);
  return data;
}

export async function deleteExpense(id: string): Promise<{ store: StoreData }> {
  const data = await requestJson<{ store: StoreData }>(`/api/expenses/${id}`, {
    method: 'DELETE',
  });
  saveLocalBackup(data.store);
  return data;
}

export async function interpretUtterance(
  text: string,
  store: StoreData,
  pendingDraft: TransactionDraft | null,
  options?: {
    preferredLang?: LangMode;
    signal?: AbortSignal;
    conversationHistory?: ConversationTurn[];
    activeCustomerName?: string | null;
  }
): Promise<{
  parsed: ParsedUtterance;
  parserMode: 'gemini-4-hydrogen' | 'sarvam-105b-conversations' | 'rule-based';
  notice?: string;
}> {
  const combined = createCombinedSignal(45000, options?.signal);

  try {
    const res = await fetch('/api/assistant/interpret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        text,
        pendingDraft,
        preferredLang: options?.preferredLang,
        conversationHistory: options?.conversationHistory,
        activeCustomerName: options?.activeCustomerName,
      }),
      signal: combined.signal,
    });
    const data = await res.json();
    if (res.status === 401) clearAuthToken();
    if (!res.ok) {
      if (data?.fallbackParsed) {
        return {
          parsed: data.fallbackParsed as ParsedUtterance,
          parserMode: 'rule-based',
          notice: data.error || 'AI provider unavailable; used built-in multilingual parser.',
        };
      }
      throw new Error(data?.error || 'Failed to interpret instruction.');
    }
    return {
      parsed: data.parsed as ParsedUtterance,
      parserMode: data.parserMode === 'gemini-4-hydrogen' || data.parserMode === 'sarvam-105b-conversations' ? data.parserMode : 'rule-based',
      notice: typeof data.notice === 'string' ? data.notice : undefined,
    };
  } catch (err) {
    // If aborted explicitly by caller (superseded request), propagate AbortError cleanly
    if (options?.signal?.aborted) {
      throw err;
    }
    const fallback = parseUtteranceLocally(
      text,
      store.customers,
      store.products,
      pendingDraft,
      options?.preferredLang,
      options?.conversationHistory,
      options?.activeCustomerName
    );
    return {
      parsed: fallback,
      parserMode: 'rule-based',
      notice: combined.didTimeout()
        ? 'Server NLU timed out; used instant built-in multilingual parser.'
        : err instanceof Error
        ? err.message
        : 'Using built-in multilingual parser.',
    };
  } finally {
    combined.cleanup();
  }
}

export async function transcribeAudioWithServer(
  base64Data: string,
  mimeType: string,
  languageHint: string,
  signal?: AbortSignal
): Promise<{ transcript: string; languageCode?: string | null; languageProbability?: number | null; speechProvider?: string }> {
  const data = await requestJson<{ transcript: string; languageCode?: string | null; languageProbability?: number | null; speechProvider?: string }>('/api/voice/transcribe', {
    method: 'POST',
    body: JSON.stringify({ data: base64Data, mimeType, languageHint: 'unknown - auto-detect every utterance' }),
    timeoutMs: 30000,
    signal,
  });
  return data;
}

export async function synthesizeSpeechWithServer(
  text: string,
  signal?: AbortSignal
): Promise<string> {
  const data = await requestJson<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
    method: 'POST',
    body: JSON.stringify({ text }),
    timeoutMs: 12000,
    signal,
  });
  return `data:${data.mimeType};base64,${data.audioBase64}`;
}
