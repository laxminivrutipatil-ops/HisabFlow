import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import {
  calculateMultiItemSaleFigures,
  calculatePaymentCollectionFigures,
  calculateSaleFigures,
  createInitialSeedData,
  resolveLineItemTotal,
  roundCurrency,
} from './src/utils/calculations.ts';
import { parseUtteranceLocally } from './src/utils/localParser.ts';
import { normalizeForNameComparison } from './src/utils/kannada.ts';
import type {
  AssistantIntentType, ConversationTurn, Customer, Expense, ExpenseCategory, LangMode,
  ParsedLineItem, ParsedUtterance, Product, SaleLineItem, StoreData, Transaction, TransactionDraft,
} from './src/types/hisab.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(process.env.HISABFLOW_DATA_DIR || path.join(__dirname, 'data'));
const SHOPS_DIR = path.resolve(DATA_DIR, 'shops');
const AUTH_FILE = path.resolve(DATA_DIR, 'hisabflow-auth.json');
type AuthSession = { token: string; role: 'shopkeeper' | 'customer'; accountId: string; shopId?: string; createdAt: string };
type ShopkeeperAccount = { id: string; shopId: string; ownerName: string; shopName: string; email: string; passwordHash: string; createdAt: string };
type CustomerAccount = { id: string; name: string; phone: string; pinHash: string; hiddenShopIds: string[]; createdAt: string };
type AuthDatabase = { shopkeepers: ShopkeeperAccount[]; customers: CustomerAccount[]; sessions: AuthSession[] };

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SHOPS_DIR)) fs.mkdirSync(SHOPS_DIR, { recursive: true });
}

function readAuth(): AuthDatabase {
  ensureDataDir();
  try {
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as AuthDatabase;
    return { shopkeepers: parsed.shopkeepers || [], customers: parsed.customers || [], sessions: parsed.sessions || [] };
  } catch {
    return { shopkeepers: [], customers: [], sessions: [] };
  }
}
function writeAuth(db: AuthDatabase) {
  ensureDataDir();
  const tmp = `${AUTH_FILE}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, AUTH_FILE);
}
function passwordHash(value: string, salt = crypto.randomBytes(16).toString('hex')): string {
  return `${salt}:${crypto.scryptSync(value, salt, 64).toString('hex')}`;
}
function passwordMatches(value: string, saved: string): boolean {
  try {
    const [salt, hash] = saved.split(':');
    const actual = crypto.scryptSync(value, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function makeToken() { return crypto.randomBytes(32).toString('hex'); }
function makeEmptyStore(shopName: string): StoreData {
  return { shopName, shopType: 'Local Business', customers: [], products: [], transactions: [], expenses: [], processedKeys: [] };
}
function storePath(shopId: string) { return path.join(SHOPS_DIR, `${shopId}.json`); }
function readStore(shopId: string): StoreData {
  ensureDataDir();
  const file = storePath(shopId);
  if (!fs.existsSync(file)) {
    const owner = readAuth().shopkeepers.find((a) => a.shopId === shopId);
    const empty = makeEmptyStore(owner?.shopName || 'My Shop');
    writeStore(empty, shopId);
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as StoreData;
    if (!Array.isArray(parsed.customers) || !Array.isArray(parsed.products)) throw new Error('Invalid shop ledger');
    return { shopName: parsed.shopName || 'My Shop', shopType: parsed.shopType || 'Local Business', customers: parsed.customers || [], products: parsed.products || [], transactions: parsed.transactions || [], expenses: parsed.expenses || [], processedKeys: parsed.processedKeys || [] };
  } catch (error) {
    console.error(`Could not read shop ledger ${shopId}:`, error);
    throw new Error('Shop ledger could not be read. The original file has been preserved.');
  }
}
function writeStore(data: StoreData, shopId: string) {
  ensureDataDir();
  const file = storePath(shopId);
  const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function sessionForRequest(req: any): AuthSession | null {
  return req.authSession || null;
}
function readRequestStore(req: any): StoreData {
  const session = sessionForRequest(req);
  if (!session?.shopId) throw new Error('Shopkeeper login required.');
  return readStore(session.shopId);
}
function writeRequestStore(req: any, data: StoreData) {
  const session = sessionForRequest(req);
  if (!session?.shopId) throw new Error('Shopkeeper login required.');
  writeStore(data, session.shopId);
}
function cleanPhone(value: unknown): string { return String(value || '').replace(/\D/g, '').slice(-10); }
function issueSession(db: AuthDatabase, session: Omit<AuthSession, 'token' | 'createdAt'>) {
  const token = makeToken();
  db.sessions = db.sessions.filter((s) => s.accountId !== session.accountId || s.role !== session.role);
  db.sessions.push({ ...session, token, createdAt: new Date().toISOString() });
  writeAuth(db);
  return token;
}

// Serializes all store read-modify-write cycles so concurrent transactions never clobber balances.
let storeLockChain: Promise<unknown> = Promise.resolve();
function withStoreLock<T>(task: () => Promise<T> | T): Promise<T> {
  const next = storeLockChain.then(() => task());
  storeLockChain = next.catch(() => {});
  return next;
}

function hasConfiguredGeminiKey(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(
    key &&
      key !== 'MY_GEMINI_API_KEY' &&
      !key.startsWith('YOUR_') &&
      key.length > 10
  );
}

function getGeminiClient(apiVersion?: string): GoogleGenAI | null {
  if (!hasConfiguredGeminiKey()) return null;
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function hasConfiguredSarvamKey(): boolean {
  const key = process.env.SARVAM_API_KEY?.trim();
  return Boolean(key && key.length > 10 && !key.includes('YOUR_'));
}

function hasConfiguredAIProvider(): boolean {
  return hasConfiguredSarvamKey() || hasConfiguredGeminiKey();
}

function normalizeSarvamSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeSarvamSchema);
  if (!value || typeof value !== 'object') return value;
  const normalized: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    normalized[key] = key === 'type' && typeof child === 'string'
      ? child.toLowerCase()
      : normalizeSarvamSchema(child);
  }
  return normalized;
}

/**
 * Structured multilingual NLU. Sarvam is preferred for Indian-language and
 * code-mixed utterances; Gemini remains a provider fallback. All money math
 * and ledger writes stay in deterministic application code.
 */
async function generateStructuredContent(
  prompt: string,
  responseSchema: Record<string, unknown>,
  thinkingLevel: ThinkingLevel = ThinkingLevel.LOW
): Promise<{ text: string; provider: 'sarvam-105b-conversations' | 'gemini-4-hydrogen' }> {
  let sarvamError: unknown = null;
  if (hasConfiguredSarvamKey()) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      try {
        const response = await fetch('https://api.sarvam.ai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': process.env.SARVAM_API_KEY as string,
          },
          body: JSON.stringify({
            model: 'sarvam-105b-conversations',
            messages: [
              {
                role: 'system',
                content: `You are a precise Indian-language shop accounting assistant. Understand Kannada, Marathi, English, romanized Kannada/Marathi, and code-mixed speech. Return ONLY one valid JSON object matching this schema: ${JSON.stringify(normalizeSarvamSchema(responseSchema))}. Do not invent missing amounts, quantities, customer names, or products. Use null or omit unavailable values.`,
              },
              { role: 'user', content: prompt },
            ],
            temperature: 0.1,
            max_tokens: 1800,
            response_format: { type: 'json_object' },
          }),
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = payload?.error?.message || payload?.message || `Sarvam request failed (${response.status})`;
          throw new Error(String(message));
        }
        const content = payload?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new Error('Sarvam returned an empty structured response.');
        }
        return { text: content.trim(), provider: 'sarvam-105b-conversations' };
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      sarvamError = error;
      console.error('Sarvam NLU error; trying Gemini fallback:', error);
    }
  }

  const gemini = getGeminiClient();
  if (gemini) {
    const response = await gemini.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel },
        responseMimeType: 'application/json',
        responseSchema: responseSchema as never,
      },
    });
    return { text: (response.text ?? '').trim(), provider: 'gemini-4-hydrogen' };
  }

  if (sarvamError instanceof Error) throw sarvamError;
  throw new Error('No AI provider is configured. Add SARVAM_API_KEY or GEMINI_API_KEY.');
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/capabilities', (_req, res) => {
    res.json({
      geminiConfigured: hasConfiguredAIProvider(),
      aiProviderConfigured: hasConfiguredAIProvider(),
      speechProvider: hasConfiguredSarvamKey() ? 'sarvam-saaras-v4' : hasConfiguredGeminiKey() ? 'gemini-audio' : 'not-configured',
      nluProvider: hasConfiguredSarvamKey() ? 'sarvam-105b-with-gemini-fallback' : hasConfiguredGeminiKey() ? 'gemini' : 'local-fallback',
      persistenceMode: 'server-json',
      supportedVoiceLanguages: ['kn-IN', 'mr-IN', 'en-IN'],
    });
  });

  // Authentication endpoints are intentionally available before the protected API middleware.
  app.post('/api/auth/register-shopkeeper', (req, res) => {
    const ownerName = String(req.body?.ownerName || '').trim();
    const shopName = String(req.body?.shopName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!ownerName || !shopName || !/^\S+@\S+\.\S+$/.test(email) || password.length < 4) {
      res.status(400).json({ error: 'Enter your name, shop name, valid email and a PIN/password of at least 4 characters.' }); return;
    }
    const db = readAuth();
    if (db.shopkeepers.some((a) => a.email === email)) { res.status(409).json({ error: 'A shopkeeper account already uses this email. Please log in.' }); return; }
    const id = makeId('owner'); const shopId = makeId('shop');
    const account: ShopkeeperAccount = { id, shopId, ownerName, shopName, email, passwordHash: passwordHash(password), createdAt: new Date().toISOString() };
    db.shopkeepers.push(account);
    writeAuth(db);
    writeStore(makeEmptyStore(shopName), shopId);
    const token = issueSession(db, { role: 'shopkeeper', accountId: id, shopId });
    res.status(201).json({ token, user: { role: 'shopkeeper', id, ownerName, shopName, email, shopId } });
  });

  app.post('/api/auth/login-shopkeeper', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const db = readAuth();
    const account = db.shopkeepers.find((a) => a.email === email);
    if (!account || !passwordMatches(password, account.passwordHash)) { res.status(401).json({ error: 'Incorrect email or PIN/password.' }); return; }
    const token = issueSession(db, { role: 'shopkeeper', accountId: account.id, shopId: account.shopId });
    res.json({ token, user: { role: 'shopkeeper', id: account.id, ownerName: account.ownerName, shopName: account.shopName, email: account.email, shopId: account.shopId } });
  });

  app.post('/api/auth/register-customer', (req, res) => {
    const name = String(req.body?.name || '').trim(); const phone = cleanPhone(req.body?.phone); const pin = String(req.body?.pin || '');
    if (!name || phone.length !== 10 || pin.length < 4) { res.status(400).json({ error: 'Enter your name, 10-digit mobile number and a PIN of at least 4 digits.' }); return; }
    const db = readAuth();
    if (db.customers.some((c) => c.phone === phone)) { res.status(409).json({ error: 'An account already exists for this mobile number. Please log in.' }); return; }
    const account: CustomerAccount = { id: makeId('customer-login'), name, phone, pinHash: passwordHash(pin), hiddenShopIds: [], createdAt: new Date().toISOString() };
    db.customers.push(account);
    const token = issueSession(db, { role: 'customer', accountId: account.id });
    res.status(201).json({ token, user: { role: 'customer', id: account.id, name, phone } });
  });

  app.post('/api/auth/login-customer', (req, res) => {
    const phone = cleanPhone(req.body?.phone); const pin = String(req.body?.pin || ''); const db = readAuth();
    const account = db.customers.find((c) => c.phone === phone);
    if (!account || !passwordMatches(pin, account.pinHash)) { res.status(401).json({ error: 'Incorrect mobile number or PIN. Register first if you are a new customer.' }); return; }
    const token = issueSession(db, { role: 'customer', accountId: account.id });
    res.json({ token, user: { role: 'customer', id: account.id, name: account.name, phone: account.phone } });
  });

  app.get('/api/auth/me', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const db = readAuth(); const session = db.sessions.find((s) => s.token === token);
    if (!session) { res.status(401).json({ error: 'Not logged in.' }); return; }
    if (session.role === 'shopkeeper') {
      const a = db.shopkeepers.find((x) => x.id === session.accountId);
      if (!a) { res.status(401).json({ error: 'Account not found.' }); return; }
      res.json({ user: { role: 'shopkeeper', id: a.id, ownerName: a.ownerName, shopName: a.shopName, email: a.email, shopId: a.shopId } });
    } else {
      const c = db.customers.find((x) => x.id === session.accountId);
      if (!c) { res.status(401).json({ error: 'Account not found.' }); return; }
      res.json({ user: { role: 'customer', id: c.id, name: c.name, phone: c.phone } });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const db = readAuth(); db.sessions = db.sessions.filter((s) => s.token !== token); writeAuth(db); res.json({ ok: true });
  });

  app.use('/api', (req: any, res, next) => {
    if (req.path.startsWith('/auth/') || req.path === '/capabilities') return next();
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const session = readAuth().sessions.find((s) => s.token === token);
    if (!session) { res.status(401).json({ error: 'Please log in to continue.' }); return; }
    req.authSession = session;
    const customerRoute = req.path.startsWith('/customer/');
    if (customerRoute && session.role !== 'customer') { res.status(403).json({ error: 'Customer login required.' }); return; }
    if (!customerRoute && session.role !== 'shopkeeper') { res.status(403).json({ error: 'Shopkeeper login required.' }); return; }
    next();
  });

  app.get('/api/customer/portal', (req: any, res) => {
    const db = readAuth(); const identity = db.customers.find((c) => c.id === sessionForRequest(req)?.accountId);
    if (!identity) { res.status(404).json({ error: 'Customer account not found.' }); return; }
    const shops = readAuth().shopkeepers.map((owner) => {
      if (identity.hiddenShopIds.includes(owner.shopId)) return null;
      const store = readStore(owner.shopId);
      const customer = store.customers.find((c) => cleanPhone(c.phone) === identity.phone);
      if (!customer) return null;
      return { shopId: owner.shopId, shopName: store.shopName, customer, transactions: store.transactions.filter((t) => t.customerId === customer.id || (!t.customerId && t.customerName.toLowerCase() === customer.name.toLowerCase())) };
    }).filter(Boolean);
    res.json({ customer: { id: identity.id, name: identity.name, phone: identity.phone }, shops });
  });

  app.delete('/api/customer/shops/:shopId', (req: any, res) => {
    const db = readAuth(); const identity = db.customers.find((c) => c.id === sessionForRequest(req)?.accountId);
    if (!identity) { res.status(404).json({ error: 'Customer account not found.' }); return; }
    if (!identity.hiddenShopIds.includes(req.params.shopId)) identity.hiddenShopIds.push(req.params.shopId);
    writeAuth(db); res.json({ ok: true });
  });

  app.get('/api/store', (req, res) => { res.json(readRequestStore(req)); });

  app.post('/api/reset-demo', async (req, res) => {
    const seed = await withStoreLock(() => {
      const next = createInitialSeedData();
      const session = sessionForRequest(req);
      const owner = readAuth().shopkeepers.find((a) => a.shopId === session?.shopId);
      if (owner) next.shopName = owner.shopName;
      writeRequestStore(req, next);
      return next;
    });
    res.json(seed);
  });

  // Customers CRUD
  app.post('/api/customers', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const openingBalance = Number(req.body?.balance ?? 0);

    if (!name) {
      res.status(400).json({ error: 'Customer name is required.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const nameLower = name.toLowerCase();
      const nameNorm = normalizeForNameComparison(name);
      const existingCustomer = store.customers.find((c) => {
        const cLower = c.name.trim().toLowerCase();
        if (cLower === nameLower) return true;
        if (nameNorm.length >= 2) {
          return normalizeForNameComparison(c.name) === nameNorm;
        }
        return false;
      });
      const cleanRequestedPhone = cleanPhone(phone);
      const existingByPhone = cleanRequestedPhone.length === 10
        ? store.customers.find((c) => cleanPhone(c.phone) === cleanRequestedPhone)
        : undefined;
      if (existingCustomer || existingByPhone) {
        const duplicateCustomer = existingCustomer || existingByPhone!;
        return {
          status: 409 as const,
          payload: {
            error: `Customer "${duplicateCustomer.name}" already exists or this mobile number is already linked.`,
            duplicate: true,
            existingCustomer: duplicateCustomer,
            store,
          },
        };
      }

      const now = new Date().toISOString();
      const customer: Customer = {
        id: makeId('cust'),
        name,
        phone,
        notes,
        balance: Number.isFinite(openingBalance) ? roundCurrency(openingBalance) : 0,
        createdAt: now,
        updatedAt: now,
      };
      store.customers.unshift(customer);
      writeRequestStore(req, store);
      return { status: 201 as const, payload: { customer, store } };
    });
    res.status(result.status).json(result.payload);
  });

  app.delete('/api/customers/:id', async (req, res) => {
    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const idx = store.customers.findIndex((c) => c.id === req.params.id);
      if (idx === -1) return { status: 404 as const, payload: { error: 'Customer not found.' } };
      const [removed] = store.customers.splice(idx, 1);
      // Preserve historical ledger entries, but detach them from the deleted active account.
      store.transactions = store.transactions.map((txn) =>
        txn.customerId === removed.id ? { ...txn, customerId: undefined } : txn
      );
      writeRequestStore(req, store);
      return { status: 200 as const, payload: { store, deletedCustomerId: removed.id } };
    });
    res.status(result.status).json(result.payload);
  });

  app.patch('/api/customers/:id', async (req, res) => {
    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const idx = store.customers.findIndex((c) => c.id === req.params.id);
      if (idx === -1) {
        return { status: 404 as const, payload: { error: 'Customer not found.' } };
      }
      const existing = store.customers[idx];
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
      if (!name) {
        return { status: 400 as const, payload: { error: 'Customer name cannot be empty.' } };
      }
      store.customers[idx] = {
        ...existing,
        name,
        phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : existing.phone,
        notes: typeof req.body?.notes === 'string' ? req.body.notes.trim() : existing.notes,
        updatedAt: new Date().toISOString(),
      };
      writeRequestStore(req, store);
      return { status: 200 as const, payload: { customer: store.customers[idx], store } };
    });
    res.status(result.status).json(result.payload);
  });

  // Products CRUD
  app.post('/api/products', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const sellingPrice = Number(req.body?.sellingPrice);
    const stock = Number(req.body?.stock ?? 0);
    const costPriceRaw = req.body?.costPrice;
    const costPrice =
      costPriceRaw !== undefined && costPriceRaw !== null && costPriceRaw !== ''
        ? Number(costPriceRaw)
        : undefined;

    if (!name || !Number.isFinite(sellingPrice) || sellingPrice < 0) {
      res.status(400).json({ error: 'Valid product name and selling price are required.' });
      return;
    }

    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const product: Product = {
        id: makeId('prod'),
        name,
        kannadaName: typeof req.body?.kannadaName === 'string' ? req.body.kannadaName.trim() : undefined,
        marathiName: typeof req.body?.marathiName === 'string' ? req.body.marathiName.trim() : undefined,
        category: typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : 'General',
        unit: typeof req.body?.unit === 'string' && req.body.unit.trim() ? req.body.unit.trim() : 'pcs',
        sellingPrice: roundCurrency(sellingPrice),
        costPrice: typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0 ? roundCurrency(costPrice) : undefined,
        stock: Number.isFinite(stock) && stock >= 0 ? roundCurrency(stock) : 0,
        lowStockThreshold: Number.isFinite(Number(req.body?.lowStockThreshold)) ? Number(req.body.lowStockThreshold) : 5,
        updatedAt: new Date().toISOString(),
      };
      store.products.unshift(product);
      writeRequestStore(req, store);
      return { product, store };
    });
    res.status(201).json(result);
  });

  app.patch('/api/products/:id', async (req, res) => {
    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const idx = store.products.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        return { status: 404 as const, payload: { error: 'Product not found.' } };
      }
      const existing = store.products[idx];
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
      const sellingPrice =
        req.body?.sellingPrice !== undefined ? Number(req.body.sellingPrice) : existing.sellingPrice;
      const stock = req.body?.stock !== undefined ? Number(req.body.stock) : existing.stock;

      if (!name || !Number.isFinite(sellingPrice) || sellingPrice < 0) {
        return { status: 400 as const, payload: { error: 'Valid product name and selling price are required.' } };
      }

      let costPrice = existing.costPrice;
      if (req.body?.costPrice !== undefined) {
        costPrice =
          req.body.costPrice === '' || req.body.costPrice === null
            ? undefined
            : roundCurrency(Number(req.body.costPrice));
      }

      store.products[idx] = {
        ...existing,
        name,
        kannadaName:
          req.body?.kannadaName !== undefined ? String(req.body.kannadaName).trim() : existing.kannadaName,
        marathiName:
          req.body?.marathiName !== undefined ? String(req.body.marathiName).trim() : existing.marathiName,
        category: typeof req.body?.category === 'string' ? req.body.category.trim() : existing.category,
        unit: typeof req.body?.unit === 'string' ? req.body.unit.trim() : existing.unit,
        sellingPrice: roundCurrency(sellingPrice),
        costPrice,
        stock: Number.isFinite(stock) && stock >= 0 ? roundCurrency(stock) : existing.stock,
        lowStockThreshold:
          req.body?.lowStockThreshold !== undefined
            ? Number(req.body.lowStockThreshold)
            : existing.lowStockThreshold,
        updatedAt: new Date().toISOString(),
      };
      writeRequestStore(req, store);
      return { status: 200 as const, payload: { product: store.products[idx], store } };
    });
    res.status(result.status).json(result.payload);
  });

  app.delete('/api/products/:id', async (req, res) => {
    const result = await withStoreLock(() => {
      const store = readRequestStore(req);
      const before = store.products.length;
      store.products = store.products.filter((p) => p.id !== req.params.id);
      if (store.products.length === before) {
        return { status: 404 as const, payload: { error: 'Product not found.' } };
      }
      writeRequestStore(req, store);
      return { status: 200 as const, payload: { store } };
    });
    res.status(result.status).json(result.payload);
  });

  // Confirmed Transaction (Sale or Khata Payment) — Idempotent & Mutex-Locked
  app.post('/api/transactions', async (req, res) => {
    const body = req.body || {};
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : makeId('txn-key');

    const outcome = await withStoreLock(() => {
      const store = readRequestStore(req);

      // Prevent duplicate save if confirmed twice
      if (store.processedKeys.includes(idempotencyKey)) {
        const existingTxn = store.transactions.find((t) => t.idempotencyKey === idempotencyKey);
        return { status: 200 as const, payload: { duplicate: true, transaction: existingTxn, store } };
      }

      const type: 'sale' | 'payment' = body.type === 'payment' ? 'payment' : 'sale';
      const isWalkIn = Boolean(body.isWalkIn);
      const now = new Date().toISOString();

      let customer: Customer | undefined;
      if (typeof body.customerId === 'string' && body.customerId) {
        customer = store.customers.find((c) => c.id === body.customerId);
      }
      if (!customer && !isWalkIn && typeof body.customerName === 'string' && body.customerName.trim()) {
        const nameClean = body.customerName.trim();
        const matches = store.customers.filter(
          (c) => c.name.trim().toLowerCase() === nameClean.toLowerCase()
        );
        if (matches.length === 1) {
          customer = matches[0];
        } else if (matches.length === 0) {
          const normClean = normalizeForNameComparison(nameClean);
          const phoneticMatches =
            normClean.length >= 2
              ? store.customers.filter((c) => normalizeForNameComparison(c.name) === normClean)
              : [];
          if (phoneticMatches.length === 1) {
            customer = phoneticMatches[0];
          } else if (nameClean.toLowerCase() !== 'walk-in customer') {
            customer = {
              id: makeId('cust'),
              name: nameClean,
              phone: typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '',
              notes: 'Created from confirmed transaction',
              balance: 0,
              createdAt: now,
              updatedAt: now,
            };
            store.customers.unshift(customer);
          }
        }
      }

      const previousBalance = customer ? customer.balance : 0;

      if (type === 'payment') {
        if (!customer) {
          return { status: 400 as const, payload: { error: 'Customer is required for a khata payment.' } };
        }
        const amountReceived = Number(body.amountPaid);
        if (!Number.isFinite(amountReceived) || amountReceived <= 0) {
          return { status: 400 as const, payload: { error: 'Payment amount must be greater than zero.' } };
        }

        const calc = calculatePaymentCollectionFigures({
          amountReceived,
          previousBalance,
          paymentMode: body.paymentMode === 'upi' ? 'upi' : 'cash',
        });

        customer.balance = calc.newBalance;
        customer.updatedAt = now;

        const txn: Transaction = {
          id: makeId('txn'),
          idempotencyKey,
          type: 'payment',
          customerId: customer.id,
          customerName: customer.name,
          totalAmount: 0,
          amountPaid: calc.amountPaid,
          creditAdded: calc.creditDelta,
          previousBalance,
          newBalance: calc.newBalance,
          paymentMode: calc.paymentMode,
          notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
          source: body.source === 'voice' ? 'voice' : 'manual',
          rawInput: typeof body.rawInput === 'string' ? body.rawInput : undefined,
          createdAt: now,
        };

        store.transactions.unshift(txn);
        store.processedKeys.push(idempotencyKey);
        writeRequestStore(req, store);
        return { status: 201 as const, payload: { duplicate: false, transaction: txn, store } };
      }

      // Sale transaction (multi-item or single-item)
      const rawItems = Array.isArray(body.items) ? (body.items as Partial<SaleLineItem>[]) : [];
      const amountReceivedRaw = Number(body.amountPaid ?? 0);
      const amountReceived = Number.isFinite(amountReceivedRaw) ? amountReceivedRaw : 0;

      if (rawItems.length > 0) {
        const normalizedLineItems: SaleLineItem[] = rawItems
          .filter((it) => it && typeof it.productName === 'string' && it.productName.trim().length > 0)
          .map((it) => {
            const matchedProd =
              typeof it.productId === 'string' && it.productId
                ? store.products.find((p) => p.id === it.productId)
                : undefined;
            const qty = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : undefined;
            const uPrice =
              typeof it.unitPrice === 'number' && it.unitPrice > 0
                ? it.unitPrice
                : matchedProd?.sellingPrice;
            const explicitItemTotal =
              typeof it.totalPrice === 'number' && it.totalPrice > 0 ? it.totalPrice : undefined;
            const itemTotal = resolveLineItemTotal({
              quantity: qty,
              unitPrice: uPrice,
              explicitTotal: explicitItemTotal,
            });
            return {
              productId: matchedProd?.id,
              productName: matchedProd?.name || String(it.productName).trim(),
              quantity: qty,
              unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : matchedProd?.unit,
              unitPrice: uPrice,
              totalPrice: itemTotal,
            };
          });

        const calc = calculateMultiItemSaleFigures({
          items: normalizedLineItems,
          amountReceived,
          previousBalance,
        });

        if (calc.totalAmount <= 0) {
          return { status: 400 as const, payload: { error: 'Sale total amount must be greater than zero.' } };
        }

        if (calc.pendingAmount > 0 && !customer) {
          return { status: 400 as const, payload: { error: 'Customer is required when adding pending amount to khata.' } };
        }

        if (customer) {
          customer.balance = calc.newBalance;
          customer.updatedAt = now;
        }

        for (const item of calc.items) {
          if (item.productId && item.quantity && item.quantity > 0) {
            const prod = store.products.find((p) => p.id === item.productId);
            if (prod) {
              prod.stock = Math.max(0, roundCurrency(prod.stock - item.quantity));
              prod.updatedAt = now;
            }
          }
        }

        const firstItem = calc.items[0];
        const summaryName =
          calc.items.length === 1
            ? firstItem.productName
            : calc.items.map((i) => i.productName).join(', ');

        const txn: Transaction = {
          id: makeId('txn'),
          idempotencyKey,
          type: 'sale',
          customerId: customer?.id,
          customerName: customer ? customer.name : body.customerName || 'Walk-in Customer',
          productId: calc.items.length === 1 ? firstItem.productId : undefined,
          productName: summaryName,
          quantity: calc.items.length === 1 ? firstItem.quantity : undefined,
          unit: calc.items.length === 1 ? firstItem.unit : undefined,
          unitPrice: calc.items.length === 1 ? firstItem.unitPrice : undefined,
          items: calc.items,
          totalAmount: calc.totalAmount,
          amountPaid: calc.amountPaid,
          creditAdded: calc.pendingAmount,
          previousBalance,
          newBalance: calc.newBalance,
          paymentMode:
            body.paymentMode === 'upi' && calc.pendingAmount === 0 ? 'upi' : calc.paymentMode,
          notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
          source: body.source === 'voice' ? 'voice' : 'manual',
          rawInput: typeof body.rawInput === 'string' ? body.rawInput : undefined,
          createdAt: now,
        };

        store.transactions.unshift(txn);
        store.processedKeys.push(idempotencyKey);
        writeRequestStore(req, store);
        return { status: 201 as const, payload: { duplicate: false, transaction: txn, store } };
      }

      // Legacy single-item sale path
      let product: Product | undefined;
      if (typeof body.productId === 'string' && body.productId) {
        product = store.products.find((p) => p.id === body.productId);
      }

      const quantity = typeof body.quantity === 'number' && body.quantity > 0 ? body.quantity : undefined;
      const explicitTotal =
        typeof body.explicitTotal === 'number' && body.explicitTotal > 0
          ? body.explicitTotal
          : typeof body.totalAmount === 'number' && body.totalAmount > 0
          ? body.totalAmount
          : undefined;
      const unitPrice =
        typeof body.unitPrice === 'number' && body.unitPrice > 0
          ? body.unitPrice
          : explicitTotal
          ? undefined
          : product?.sellingPrice;

      const calc = calculateSaleFigures({
        quantity: explicitTotal && !unitPrice ? undefined : quantity,
        unitPrice: explicitTotal && !unitPrice ? undefined : unitPrice,
        explicitTotal,
        amountReceived,
        previousBalance,
      });

      if (calc.totalAmount <= 0) {
        return { status: 400 as const, payload: { error: 'Sale total amount must be greater than zero.' } };
      }

      if (calc.pendingAmount > 0 && !customer) {
        return { status: 400 as const, payload: { error: 'Customer is required when adding pending amount to khata.' } };
      }

      if (customer) {
        customer.balance = calc.newBalance;
        customer.updatedAt = now;
      }

      if (product && quantity && quantity > 0) {
        product.stock = Math.max(0, roundCurrency(product.stock - quantity));
        product.updatedAt = now;
      }

      const txn: Transaction = {
        id: makeId('txn'),
        idempotencyKey,
        type: 'sale',
        customerId: customer?.id,
        customerName: customer ? customer.name : body.customerName || 'Walk-in Customer',
        productId: product?.id,
        productName: product?.name || (typeof body.productName === 'string' ? body.productName : undefined),
        quantity,
        unit: body.unit || product?.unit,
        unitPrice,
        totalAmount: calc.totalAmount,
        amountPaid: calc.amountPaid,
        creditAdded: calc.pendingAmount,
        previousBalance,
        newBalance: calc.newBalance,
        paymentMode:
          body.paymentMode === 'upi' && calc.pendingAmount === 0 ? 'upi' : calc.paymentMode,
        notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
        source: body.source === 'voice' ? 'voice' : 'manual',
        rawInput: typeof body.rawInput === 'string' ? body.rawInput : undefined,
        createdAt: now,
      };

      store.transactions.unshift(txn);
      store.processedKeys.push(idempotencyKey);
      writeRequestStore(req, store);
      return { status: 201 as const, payload: { duplicate: false, transaction: txn, store } };
    });

    res.status(outcome.status).json(outcome.payload);
  });

  // Expenses CRUD (Idempotent on POST & Mutex-Locked)
  app.post('/api/expenses', async (req, res) => {
    const body = req.body || {};
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : makeId('exp-key');

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const amount = Number(body.amount);
    const validCategories: ExpenseCategory[] = [
      'Rent',
      'Electricity',
      'Transport',
      'Staff',
      'Supplies',
      'Other',
    ];
    const category: ExpenseCategory = validCategories.includes(body.category) ? body.category : 'Other';

    if (!title || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid expense description and amount are required.' });
      return;
    }

    const outcome = await withStoreLock(() => {
      const store = readRequestStore(req);

      if (store.processedKeys.includes(idempotencyKey)) {
        const existing = store.expenses.find((e) => e.idempotencyKey === idempotencyKey);
        return { status: 200 as const, payload: { duplicate: true, expense: existing, store } };
      }

      const expense: Expense = {
        id: makeId('exp'),
        idempotencyKey,
        title,
        category,
        amount: roundCurrency(amount),
        paymentMode: body.paymentMode === 'upi' ? 'upi' : body.paymentMode === 'bank' ? 'bank' : 'cash',
        notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
        source: body.source === 'voice' ? 'voice' : 'manual',
        createdAt: new Date().toISOString(),
      };

      store.expenses.unshift(expense);
      store.processedKeys.push(idempotencyKey);
      writeRequestStore(req, store);
      return { status: 201 as const, payload: { duplicate: false, expense, store } };
    });
    res.status(outcome.status).json(outcome.payload);
  });

  app.delete('/api/expenses/:id', async (req, res) => {
    const outcome = await withStoreLock(() => {
      const store = readRequestStore(req);
      const before = store.expenses.length;
      store.expenses = store.expenses.filter((e) => e.id !== req.params.id);
      if (store.expenses.length === before) {
        return { status: 404 as const, payload: { error: 'Expense not found.' } };
      }
      writeRequestStore(req, store);
      return { status: 200 as const, payload: { store } };
    });
    res.status(outcome.status).json(outcome.payload);
  });

  // Two-Stage Server-Side NLU Interpretation:
  // Stage 1: Conversational understanding & intent routing (separates chat from accounting)
  // Stage 2: Structured accounting extraction (runs ONLY for business/ledger operations)
  app.post('/api/assistant/interpret', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const pendingDraft = (req.body?.pendingDraft || null) as TransactionDraft | null;
    const rawPrefLang = req.body?.preferredLang;
    const preferredLang: LangMode | undefined =
      rawPrefLang === 'kn' ||
      rawPrefLang === 'mr' ||
      rawPrefLang === 'en' ||
      rawPrefLang === 'kanglish' ||
      rawPrefLang === 'minglish'
        ? rawPrefLang
        : undefined;
    const conversationHistory: ConversationTurn[] = Array.isArray(req.body?.conversationHistory)
      ? req.body.conversationHistory
          .filter(
            (t: unknown): t is ConversationTurn =>
              Boolean(
                t &&
                  typeof t === 'object' &&
                  ((t as ConversationTurn).role === 'shopkeeper' ||
                    (t as ConversationTurn).role === 'assistant') &&
                  typeof (t as ConversationTurn).text === 'string'
              )
          )
          .slice(-10)
      : [];
    const activeCustomerName =
      typeof req.body?.activeCustomerName === 'string' && req.body.activeCustomerName.trim()
        ? req.body.activeCustomerName.trim()
        : null;

    if (!text) {
      res.status(400).json({ error: 'Utterance text is required.' });
      return;
    }

    const store = readRequestStore(req);
    const localPreCheck = parseUtteranceLocally(
      text,
      store.customers,
      store.products,
      pendingDraft,
      preferredLang,
      conversationHistory,
      activeCustomerName
    );
    if (
      localPreCheck.intent === 'create_customer' ||
      (localPreCheck.intent === 'sale' && localPreCheck.createAccountRequested) ||
      (pendingDraft?.createAccountRequested && pendingDraft.stage === 'needs_phone_number') ||
      (pendingDraft && localPreCheck.intent === 'provide_followup') ||
      (pendingDraft?.kind === 'customer' && localPreCheck.intent === 'provide_followup') ||
      (pendingDraft && (localPreCheck.intent === 'confirm_pending' || localPreCheck.intent === 'cancel_pending'))
    ) {
      res.json({
        parsed: localPreCheck,
        parserMode: 'rule-based',
        geminiConfigured: hasConfiguredAIProvider(),
      });
      return;
    }

    if (!hasConfiguredAIProvider()) {
      res.json({ parsed: localPreCheck, parserMode: 'rule-based', geminiConfigured: false });
      return;
    }

    const validLangs: LangMode[] = ['kn', 'mr', 'en', 'kanglish', 'minglish'];
    const resolveLanguageSafely = (aiLang?: string): LangMode => {
      if (localPreCheck.language === 'kn') return 'kn';
      if (localPreCheck.language === 'mr') return 'mr';
      if (localPreCheck.language === 'kanglish' && aiLang !== 'kn') return 'kanglish';
      if (localPreCheck.language === 'minglish' && aiLang !== 'mr') return 'minglish';
      if (aiLang && validLangs.includes(aiLang as LangMode)) return aiLang as LangMode;
      return localPreCheck.language;
    };

    const validIntents: AssistantIntentType[] = [
      'general_chat',
      'sale',
      'payment',
      'create_customer',
      'query_customer_balance',
      'query_customer_khata',
      'expense',
      'query_today_sales',
      'query_total_credit',
      'query_product_stock',
      'confirm_pending',
      'cancel_pending',
      'provide_followup',
      'unclear',
    ];

    try {
      const customerNames = store.customers.map((c) => c.name);
      const historyText =
        conversationHistory.length > 0
          ? conversationHistory
              .slice(-6)
              .map((h) => `${h.role === 'shopkeeper' ? 'Shopkeeper' : 'Assistant'}: ${h.text}`)
              .join('\n')
          : 'None';

      const stage1Prompt = `You are Stage 1 (Conversational Understanding & Intent Router) for HisabFlow, a warm, human-like Indian shopkeeper business assistant. The shopkeeper NEVER follows a fixed command format. Understand natural, incomplete, colloquial, grammatically imperfect speech, synonyms, regional words, pronunciation variations, transliteration, and any reasonable wording for the same intent. Never require exact keywords. The system supports FIVE languages:
- "kn" (Kannada script)
- "mr" (Marathi Devanagari script)
- "en" (English)
- "kanglish" (Mixed Kannada-English)
- "minglish" (Mixed Marathi-English)

Recent Conversation History:
${historyText}

Active Customer In Context: ${pendingDraft?.customerName || pendingDraft?.customerQuery || activeCustomerName || 'None'}
Known Customers: ${customerNames.join(', ') || 'None'}
Pending Draft: ${
        pendingDraft
          ? JSON.stringify({
              kind: pendingDraft.kind,
              stage: pendingDraft.stage,
              customerName: pendingDraft.customerName || pendingDraft.customerQuery,
              itemsCount: pendingDraft.items?.length ?? 0,
              totalAmount: pendingDraft.totalAmount,
            })
          : 'None'
      }
Preferred/Previous Language (keep only for short neutral replies like "Yes", "500"): ${
        preferredLang || pendingDraft?.language || 'auto'
      }

User Message: "${text}"

Your job in Stage 1:
1. Understand the user's FULL message semantically and conversationally before thinking about accounting slots.
2. Choose ONE intent:
   - "general_chat": Greetings ("Hi", "Namaskar", "नमस्कार", "ನಮಸ್ಕಾರ"), casual chat, how-are-you, thanks, general questions ("What is khata?", "खाते म्हणजे काय?"), off-topic/random non-business sentences ("When Process Swapped Out Its PCB Stored Cache"). NEVER treat general chat as a product purchase!
   - "create_customer": Shopkeeper ONLY asks to create/open a customer account with NO purchase items yet (e.g., "Create an account for Pooja", "पूजासाठी नवीन अकाउंट उघड").
   - "sale": Shopkeeper records goods bought/sold (even if ALSO asking to open an account and record payment in the same sentence, e.g., "एक नवीन अकाउंट ओपन कर आणि त्याचं नाव ठेव पूजा. त्याने 1500 चं सामान घेतलंय..."). If pendingDraft is a customer account just created waiting for items ("She purchased goods worth ₹1,500"), use "provide_followup".
   - "payment": Customer paid money toward existing khata.
   - "expense": Shop expense (rent, electricity, transport, staff, supplies).
   - "query_customer_balance" / "query_customer_khata" / "query_today_sales" / "query_total_credit" / "query_product_stock": Asking shop figures/balances/stock. Use "query_today_sales" for ANY daily, weekly ("this week's sales and profit"), or monthly sales/profit summary question, setting reportPeriod ("daily" | "weekly" | "monthly") and includeProfit (true if asking about profit/margin/nafa).
   - "confirm_pending" / "cancel_pending" / "provide_followup": Answering or modifying an active Pending Draft.
   - "unclear": Truly unintelligible/fragmented noise with no clear meaning.
3. Resolve pronouns ("he", "she", "his", "her", "तिने", "त्याने", "ती", "ಅವನು", "ಅವಳು") using Pending Draft or Active Customer In Context into "resolvedCustomerName".
4. If intent is "general_chat", write a helpful, natural, concise "chatReply" in the user's SAME language ("kn" -> Kannada script, "mr" -> Marathi Devanagari, "en" -> English, etc.). Do NOT ask for product quantity or price during general_chat!`;

      const stage1TimeoutMs = 18000;
      const stage1Resp = await Promise.race([
        generateStructuredContent(stage1Prompt, {
          type: Type.OBJECT,
          properties: {
            intent: { type: Type.STRING },
            language: { type: Type.STRING },
            resolvedCustomerName: { type: Type.STRING },
            chatReply: { type: Type.STRING },
            reportPeriod: { type: Type.STRING },
            includeProfit: { type: Type.BOOLEAN },
          },
          required: ['intent', 'language'],
        }, ThinkingLevel.LOW),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Stage 1 NLU timed out')), stage1TimeoutMs)
        ),
      ]);

      const stage1Json = JSON.parse((stage1Resp.text ?? '{}').trim()) as {
        intent?: string;
        language?: string;
        resolvedCustomerName?: string;
        chatReply?: string;
        reportPeriod?: string;
        includeProfit?: boolean;
      };

      const detectedLang = resolveLanguageSafely(stage1Json.language);
      let routedIntent: AssistantIntentType = validIntents.includes(
        stage1Json.intent as AssistantIntentType
      )
        ? (stage1Json.intent as AssistantIntentType)
        : localPreCheck.intent;

      // Guard against Stage 1 misclassifying explicit business commands as general_chat/unclear
      if (
        (routedIntent === 'unclear' || routedIntent === 'general_chat') &&
        localPreCheck.intent !== 'general_chat' &&
        localPreCheck.intent !== 'unclear'
      ) {
        if (routedIntent === 'unclear' || localPreCheck.intent === 'provide_followup') {
          routedIntent = localPreCheck.intent;
        }
      }

      // Short-circuit conversational / confirmation / store-wide summary intents immediately (NO accounting extraction)
      if (
        routedIntent === 'general_chat' ||
        routedIntent === 'unclear' ||
        routedIntent === 'confirm_pending' ||
        routedIntent === 'cancel_pending' ||
        routedIntent === 'query_today_sales' ||
        routedIntent === 'query_total_credit'
      ) {
        const periodCandidate = stage1Json.reportPeriod;
        const resolvedPeriod: 'daily' | 'weekly' | 'monthly' | undefined =
          periodCandidate === 'weekly' || periodCandidate === 'monthly' || periodCandidate === 'daily'
            ? periodCandidate
            : localPreCheck.reportPeriod;
        const stage1Parsed: ParsedUtterance = {
          intent: routedIntent,
          language: detectedLang,
          customerName: stage1Json.resolvedCustomerName || localPreCheck.customerName || null,
          reportPeriod: routedIntent === 'query_today_sales' ? resolvedPeriod : undefined,
          includeProfit:
            routedIntent === 'query_today_sales'
              ? Boolean(stage1Json.includeProfit ?? localPreCheck.includeProfit)
              : undefined,
          chatReply:
            routedIntent === 'general_chat'
              ? stage1Json.chatReply?.trim() || localPreCheck.chatReply || null
              : null,
        };
        res.json({
          parsed: stage1Parsed,
          parserMode: stage1Resp.provider,
          geminiConfigured: true,
        });
        return;
      }

      // Stage 2: Extract structured accounting & entity slots ONLY for business operations
      const productList = store.products.map(
        (p) =>
          `${p.name}${p.kannadaName ? ` / ${p.kannadaName}` : ''}${
            p.marathiName ? ` / ${p.marathiName}` : ''
          } - ₹${p.sellingPrice}/${p.unit}`
      );

      const stage2Prompt = `You are Stage 2 (Accounting & Entity Extractor) for HisabFlow. The shopkeeper can phrase requests in any natural way; do not require a fixed vocabulary or sentence template. Understand synonyms, regional expressions, colloquial grammar, Kannada/Marathi romanization, and code-mixing. Extract only what is actually stated; ask for missing or ambiguous facts later rather than guessing.
Stage 1 Intent: "${routedIntent}"
Detected Language: "${detectedLang}"
Resolved Customer From Context: "${stage1Json.resolvedCustomerName || pendingDraft?.customerName || activeCustomerName || ''}"

Known Customers: ${customerNames.join(', ') || 'None'}
Known Products: ${productList.join('; ') || 'None'}
Current Pending Draft Context: ${
        pendingDraft
          ? JSON.stringify({
              kind: pendingDraft.kind,
              stage: pendingDraft.stage,
              customerName: pendingDraft.customerName || pendingDraft.customerQuery,
              items: pendingDraft.items,
              activeItemIndex: pendingDraft.activeItemIndex,
              totalAmount: pendingDraft.totalAmount,
            })
          : 'None'
      }

Shopkeeper utterance: "${text}"

Strict Extraction Rules:
1. CUSTOMER & ACCOUNT CREATION:
   - Map Kannada/Marathi/Kanglish/Minglish names to Known Customers if matching ("ರಾಹುಲ್" / "राहुलने" -> "Rahul").
   - If the user asks to open/create an account (e.g., "Create an account for Pooja", "एक नवीन अकाउंट ओपन कर आणि त्याचं नाव ठेव पूजा"), set createAccountRequested: true and extract customerName cleanly (Latin form like "Pooja" if appropriate or cleaned Devanagari/Kannada name).
   - If customer is a pronoun ("she", "he", "तिने", "त्याने", "ती", "ಅವಳು"), use Resolved Customer From Context ("${stage1Json.resolvedCustomerName || pendingDraft?.customerName || activeCustomerName || ''}").
2. MULTIPLE ITEMS IN ONE SENTENCE:
   - Extract EVERY purchased product separately into "items". Never drop an item or invent a product!
   - Use "General Items" when shopkeeper says generic सामान/समान/साहित्य/किराणा/ಸಾಮಾನು/goods/items/groceries (e.g., "1500 चं सामान घेतलंय" / "purchased goods worth ₹1,500" -> { productName: "General Items", totalPrice: 1500, priceType: "total" }).
   - Normalize Known Products ("rice/akki/ಅಕ್ಕಿ/तांदूळ/tandul" -> "Sona Masoori Rice"; "sugar/sakkare/ಸಕ್ಕರೆ/साखर" -> "Sugar"; "oil/enne/ಎಣ್ಣೆ/तेल/tel" -> "Sunflower Oil"; "milk/haalu/ಹಾಲು/दूध" -> "Nandini Milk"; "bread/ಬ್ರೆಡ್/पाव" -> "Milk Bread"; "cardamom/yelakki/ಏಲಕ್ಕಿ/वेलची" -> "Cardamom").
3. TOTAL ITEM PRICE vs PER-UNIT PRICE vs AMBIGUOUS PRICE:
   - TOTAL ITEM PRICE ("worth", "in total", "total bill", "ರೂಪಾಯಿಯ", "रुपयांचे", "रुपयांचा", "1500 चं सामान"): set totalPrice and priceType: "total".
   - PER-UNIT PRICE ("each", "per", "per pack", "@", "ತಲಾ", "ಒಂದಕ್ಕೆ", "ಪ್ರತಿ", "प्रत्येकी", "प्रति", "एका पॅकेटची"): set unitPrice and priceType: "per_unit" (leave totalPrice/ambiguousPrice null).
   - AMBIGUOUS MULTI-UNIT PRICE (qty > 1 and price stated WITHOUT per-unit or total markers): set ambiguousPrice and priceType: "ambiguous".
   - Keep full integer rupee values ("₹3,000" -> 3000). Never divide by 1000.
4. SEPARATE COMMANDS & QUESTIONS FROM ITEMS:
   - NEVER put commands/clauses like "अकाउंट ओपन कर", "नाव ठेव", "अकाउंटमध्ये सेव्ह कर", "500 रुपये पे केलेत", "1000 रुपये उरलेत", "Add whatever is left to khata", "how much he owes" into "items"!
   - If the utterance mentions an expected future payment date/promise (e.g., "जे ती उद्या देणार आहे", "will pay the rest tomorrow", "ನಾಳೆ ಕೊಡ್ತಾರೆ"), put a clean note in expectedPaymentNote (e.g., "उद्या (Tomorrow)" or "Tomorrow") and NEVER treat that clause as a product.
   - If user says what customer paid ("paid ₹500", "500 रुपये पे केलेत", "त्याने ५०० रुपये दिले"), set amountPaid: 500 and paymentStatus: "partial" (or "credit" if explicitly remaining/unpaid with amountPaid: 0).
   - If user asks for remaining balance in the same sentence, set includeBalanceSummary: true.`;

      const stage2TimeoutMs = 22000;
      const response = await Promise.race([
        generateStructuredContent(stage2Prompt, {
          type: Type.OBJECT,
          properties: {
            intent: { type: Type.STRING },
            language: { type: Type.STRING },
            customerName: { type: Type.STRING },
            createAccountRequested: { type: Type.BOOLEAN },
            expectedPaymentNote: { type: Type.STRING },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  productName: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  unit: { type: Type.STRING },
                  unitPrice: { type: Type.NUMBER },
                  totalPrice: { type: Type.NUMBER },
                  ambiguousPrice: { type: Type.NUMBER },
                  priceType: { type: Type.STRING },
                },
                required: ['productName'],
              },
            },
            productName: { type: Type.STRING },
            quantity: { type: Type.NUMBER },
            unit: { type: Type.STRING },
            unitPrice: { type: Type.NUMBER },
            explicitTotal: { type: Type.NUMBER },
            amountPaid: { type: Type.NUMBER },
            paymentStatus: { type: Type.STRING },
            paymentMode: { type: Type.STRING },
            includeBalanceSummary: { type: Type.BOOLEAN },
            expenseTitle: { type: Type.STRING },
            expenseCategory: { type: Type.STRING },
            expenseAmount: { type: Type.NUMBER },
            numericValue: { type: Type.NUMBER },
          },
          required: ['intent', 'language'],
        }, ThinkingLevel.MEDIUM),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Stage 2 NLU timed out')), stage2TimeoutMs)
        ),
      ]);

      const parsedJson = JSON.parse((response.text ?? '{}').trim()) as ParsedUtterance;
      const localFallback = localPreCheck;

      parsedJson.language = resolveLanguageSafely(parsedJson.language || detectedLang);
      if (!validIntents.includes(parsedJson.intent)) {
        parsedJson.intent = routedIntent;
      }
      if (routedIntent === 'create_customer' && (!parsedJson.items || parsedJson.items.length === 0)) {
        parsedJson.intent = 'create_customer';
      }

      if (localFallback.includeBalanceSummary) {
        parsedJson.includeBalanceSummary = true;
      }
      if (localFallback.createAccountRequested) {
        parsedJson.createAccountRequested = true;
      }
      if (!parsedJson.expectedPaymentNote && localFallback.expectedPaymentNote) {
        parsedJson.expectedPaymentNote = localFallback.expectedPaymentNote;
      }
      if (!parsedJson.customerName && stage1Json.resolvedCustomerName) {
        parsedJson.customerName = stage1Json.resolvedCustomerName;
      }

      if (
        (parsedJson.intent === 'unclear' || parsedJson.intent === 'general_chat' || !parsedJson.intent) &&
        localFallback.intent !== 'unclear' &&
        localFallback.intent !== 'general_chat'
      ) {
        res.json({ parsed: localFallback, parserMode: response.provider, geminiConfigured: true });
        return;
      }
      if (
        parsedJson.intent === 'query_customer_balance' &&
        localFallback.intent === 'sale'
      ) {
        res.json({ parsed: localFallback, parserMode: response.provider, geminiConfigured: true });
        return;
      }
      if (
        (parsedJson.intent === 'cancel_pending' || parsedJson.intent === 'provide_followup') &&
        (localFallback.intent === 'sale' ||
          localFallback.intent === 'payment' ||
          localFallback.intent === 'expense')
      ) {
        res.json({ parsed: localFallback, parserMode: response.provider, geminiConfigured: true });
        return;
      }
      if (
        parsedJson.intent === 'cancel_pending' &&
        localFallback.intent === 'provide_followup'
      ) {
        res.json({ parsed: localFallback, parserMode: response.provider, geminiConfigured: true });
        return;
      }

      const sanitizeUnit = (u?: string | null): string | null => {
        if (typeof u !== 'string') return null;
        const trimmed = u.trim();
        if (
          !trimmed ||
          trimmed.length > 12 ||
          /\b(null|string|stated|example|e\.g\.)\b/i.test(trimmed)
        ) {
          return null;
        }
        return trimmed;
      };

      if (parsedJson.quantity === 0) parsedJson.quantity = null;
      if (parsedJson.unitPrice === 0) parsedJson.unitPrice = null;
      if (parsedJson.explicitTotal === 0) parsedJson.explicitTotal = null;
      parsedJson.unit = sanitizeUnit(parsedJson.unit);

      // Filter out non-product question/khata/account/number/background-chatter hallucinations across Kannada, Marathi, and English
      const nonProductNoiseRe =
        /\b(balance|outstanding|remaining|khata|credit|udhari|tell me|eshtu|helu|haki|kiti|sanga|khatyat|baki|whatever|still owes?|already paid|hundred|thousand|lakh|crore|when|while|because|process|swapped|stored|cache|pcb|open\s+account|new\s+account|create\s+account|save)\b|ಬಾಕಿ|ಖಾತೆ|ಹೇಳು|ಹಾಕಿ|ಅಕೌಂಟ್|ಓಪನ್|ಸೇವ್|बाकी|खाते|सांगा|टाका|लिहा|अकाउंट|ओपन|सेव्ह|उरलेत|राहिलेत|पे\s*केलेत|नाव\s*ठेव|नवीन|देणार/i;
      const knownProductNames = new Set(store.products.map((p) => p.name.toLowerCase()));
      if (Array.isArray(parsedJson.items)) {
        parsedJson.items = parsedJson.items
          .filter((it): it is ParsedLineItem => {
            if (!it || typeof it.productName !== 'string') return false;
            const pname = it.productName.trim();
            if (!pname || nonProductNoiseRe.test(pname)) return false;
            if (!knownProductNames.has(pname.toLowerCase()) && pname.split(/\s+/).length > 4) {
              return false;
            }
            return true;
          })
          .map((it) => {
            const cleanItem: ParsedLineItem = {
              productName: it.productName.trim(),
              quantity: typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : null,
              unit: sanitizeUnit(it.unit),
              unitPrice: typeof it.unitPrice === 'number' && it.unitPrice > 0 ? it.unitPrice : null,
              totalPrice: typeof it.totalPrice === 'number' && it.totalPrice > 0 ? it.totalPrice : null,
              ambiguousPrice:
                typeof it.ambiguousPrice === 'number' && it.ambiguousPrice > 0
                  ? it.ambiguousPrice
                  : null,
              priceType: it.priceType,
            };
            if (cleanItem.priceType === 'per_unit' && cleanItem.unitPrice) {
              cleanItem.totalPrice = null;
              cleanItem.ambiguousPrice = null;
            } else if (cleanItem.priceType === 'total' && cleanItem.totalPrice) {
              cleanItem.unitPrice = null;
              cleanItem.ambiguousPrice = null;
            } else if (cleanItem.priceType === 'ambiguous') {
              cleanItem.ambiguousPrice =
                cleanItem.ambiguousPrice ?? cleanItem.unitPrice ?? cleanItem.totalPrice ?? null;
              cleanItem.unitPrice = null;
              cleanItem.totalPrice = null;
            }
            return cleanItem;
          });
      }

      if (parsedJson.intent === 'sale' || parsedJson.intent === 'provide_followup') {
        if (!parsedJson.customerName && localFallback.customerName) {
          parsedJson.customerName = localFallback.customerName;
        }
        const geminiItemsCount = parsedJson.items?.length ?? 0;
        const localItemsCount = localFallback.items?.length ?? 0;
        if (geminiItemsCount === 0 && localItemsCount > 0) {
          parsedJson.items = localFallback.items;
        } else if (localItemsCount > geminiItemsCount && localItemsCount >= 2) {
          parsedJson.items = localFallback.items;
        } else if (parsedJson.items && localFallback.items) {
          parsedJson.items = parsedJson.items.map((it, idx) => {
            const loc = localFallback.items?.[idx];
            if (loc && loc.priceType === 'per_unit' && loc.unitPrice) {
              return {
                ...it,
                unitPrice: it.unitPrice ?? loc.unitPrice,
                totalPrice: null,
                ambiguousPrice: null,
                priceType: 'per_unit',
              };
            }
            if (loc && loc.priceType === 'ambiguous' && loc.ambiguousPrice) {
              return {
                ...it,
                unitPrice: null,
                totalPrice: null,
                ambiguousPrice: it.ambiguousPrice ?? loc.ambiguousPrice,
                priceType: 'ambiguous',
              };
            }
            return it;
          });
        }

        if (
          parsedJson.explicitTotal == null &&
          localFallback.explicitTotal != null &&
          parsedJson.quantity === localFallback.explicitTotal &&
          localFallback.quantity == null
        ) {
          parsedJson.quantity = null;
          parsedJson.unit = null;
        }

        if (!parsedJson.productName && localFallback.productName) {
          parsedJson.productName = localFallback.productName;
        }
        if (parsedJson.explicitTotal == null && localFallback.explicitTotal != null) {
          parsedJson.explicitTotal = localFallback.explicitTotal;
        }
        if (parsedJson.amountPaid == null && localFallback.amountPaid != null) {
          parsedJson.amountPaid = localFallback.amountPaid;
        }
        if (
          (!parsedJson.paymentStatus || parsedJson.paymentStatus === 'unspecified') &&
          localFallback.paymentStatus &&
          localFallback.paymentStatus !== 'unspecified'
        ) {
          parsedJson.paymentStatus = localFallback.paymentStatus;
        }
      } else if (
        parsedJson.intent === 'payment' ||
        parsedJson.intent === 'create_customer' ||
        parsedJson.intent === 'query_customer_balance' ||
        parsedJson.intent === 'query_customer_khata'
      ) {
        if (!parsedJson.customerName && localFallback.customerName) {
          parsedJson.customerName = localFallback.customerName;
        }
        if (
          parsedJson.intent === 'payment' &&
          parsedJson.amountPaid == null &&
          localFallback.amountPaid != null
        ) {
          parsedJson.amountPaid = localFallback.amountPaid;
        }
      }

      res.json({ parsed: parsedJson, parserMode: response.provider, geminiConfigured: true });
    } catch (error) {
      console.error('Gemini interpret error:', error);
      const rawMessage = error instanceof Error ? error.message : 'Gemini interpretation failed.';
      const cleanMessage =
        /429|RESOURCE_EXHAUSTED|quota/i.test(rawMessage)
          ? 'Gemini API daily quota reached; using built-in multilingual parser.'
          : /timed out/i.test(rawMessage)
          ? 'AI took too long to respond; used built-in multilingual parser.'
          : `AI provider error: ${rawMessage.slice(0, 140)}`;
      // Invalid/missing AI credentials must not block core bookkeeping.
      // Return the built-in parser result instead of surfacing a raw provider error.
      res.json({
        parsed: localPreCheck,
        parserMode: 'rule-based',
        geminiConfigured: false,
        notice: /API_KEY_INVALID|API key not valid|invalid api key/i.test(rawMessage)
          ? 'AI key is invalid. HisabFlow is continuing with its built-in parser.'
          : cleanMessage,
      });
    }
  });

  // Server-side transcription. Saaras v4 auto-detects the language per recording;
  // Gemini audio transcription is retained as a fallback.
  app.post('/api/voice/transcribe', async (req, res) => {
    const base64Audio = typeof req.body?.data === 'string' ? req.body.data : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const mimeType = rawMime.split(';')[0].trim() || 'audio/webm';

    if (!base64Audio) {
      res.status(400).json({ error: 'Audio data is required.' });
      return;
    }

    if (hasConfiguredSarvamKey()) {
      try {
        const audioBuffer = Buffer.from(base64Audio, 'base64');
        const form = new FormData();
        form.append('file', new Blob([Uint8Array.from(audioBuffer)], { type: mimeType }), `hisabflow-audio.${mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm'}`);
        form.append('model', 'saaras:v4');
        form.append('language_code', 'unknown');
        form.append('mode', 'codemix');
        const store = readRequestStore(req);
        const keyterms = [
          ...store.customers.map((customer) => customer.name),
          ...store.products.flatMap((product) => [product.name, product.kannadaName || '', product.marathiName || '']),
          'khata', 'akki', 'yelakki', 'sakkare', 'tandul', 'udhari', 'rupayi', 'rupees',
        ].filter((term) => Boolean(term) && term.length <= 64).slice(0, 50);
        if (keyterms.length) form.append('keyterms', JSON.stringify(keyterms));

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 22000);
        try {
          const response = await fetch('https://api.sarvam.ai/speech-to-text', {
            method: 'POST',
            headers: { 'api-subscription-key': process.env.SARVAM_API_KEY as string },
            body: form,
            signal: controller.signal,
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(payload?.error?.message || payload?.detail || `Sarvam speech recognition failed (${response.status})`);
          }
          const transcript = typeof payload.transcript === 'string' ? payload.transcript.trim() : '';
          if (!transcript) {
            throw new Error('Sarvam returned an empty transcript.');
          }
          res.json({
            transcript,
            languageCode: payload.language_code || null,
            languageProbability: payload.language_probability ?? null,
            speechProvider: 'sarvam-saaras-v4',
          });
          return;
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        console.error('Sarvam transcription failed; checking Gemini fallback:', error);
        if (!hasConfiguredGeminiKey()) {
          const message = error instanceof Error ? error.message : 'Sarvam speech recognition failed.';
          res.status(502).json({ error: `Sarvam speech recognition failed: ${message}` });
          return;
        }
      }
    }

    const aiBeta = getGeminiClient('v1beta');
    const aiDefault = getGeminiClient();
    if (!aiBeta || !aiDefault) {
      res.status(400).json({ error: 'No speech AI key is configured. Add SARVAM_API_KEY or GEMINI_API_KEY. Text input remains available.' });
      return;
    }

    const instructionText = 'Transcribe this Indian shopkeeper audio accurately. Automatically detect the language for THIS recording. The speaker may use Kannada, Marathi, English, romanized Kannada, romanized Marathi, or code-mixed speech, and may switch languages between recordings. Preserve all spoken words, names, product names, quantities and rupee amounts. Do not translate, summarize, correct, or guess. If no intelligible speech is present, output an empty string. Output ONLY the transcript.';
    const audioPart = { inlineData: { mimeType, data: base64Audio } };

    try {
      let response;
      try {
        response = await aiBeta.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: { parts: [audioPart, { text: instructionText }] },
        });
      } catch {
        response = await aiDefault.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts: [audioPart, { text: instructionText }] },
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        });
      }
      res.json({ transcript: (response.text ?? '').trim(), languageCode: null, speechProvider: 'gemini-audio-auto' });
    } catch (error) {
      console.error('Gemini transcribe error:', error);
      const rawMessage = error instanceof Error ? error.message : 'Audio transcription failed.';
      const message = /API_KEY_INVALID|API key not valid|invalid api key/i.test(rawMessage)
        ? 'Gemini API key is invalid. Add a valid key or use the text input; voice transcription needs a working Sarvam or Gemini key.'
        : /429|RESOURCE_EXHAUSTED|quota/i.test(rawMessage)
        ? 'Gemini voice quota is unavailable. Use text input or configure Sarvam speech recognition.'
        : 'Voice transcription is temporarily unavailable. Please type your instruction or try again.';
      res.status(502).json({ error: message });
    }
  });

  // Server-Side TTS (Gemini 3.8 Flash Lite TTS on v1beta)
  app.post('/api/voice/tts', async (req, res) => {
    const aiBeta = getGeminiClient('v1beta');
    if (!aiBeta) {
      res.status(400).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for TTS.' });
      return;
    }

    try {
      let response;
      try {
        response = await aiBeta.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [{ role: 'user', parts: [{ text }] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });
      } catch {
        response = await aiBeta.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [{ role: 'user', parts: [{ text }] }],
          config: {
            responseModalities: ['AUDIO'],
          },
        });
      }

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'No audio returned from Gemini TTS.' });
        return;
      }
      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (error) {
      console.error('Gemini TTS error:', error);
      const message = error instanceof Error ? error.message : 'TTS generation failed.';
      res.status(502).json({ error: message });
    }
  });

  // Vite dev middleware or production static
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HisabFlow server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
