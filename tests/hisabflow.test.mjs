import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectUtteranceLanguage, parseUtteranceLocally } from '../src/utils/localParser.ts';
import {
  processParsedUtterance,
  shouldAutomaticallyCommitDraft,
} from '../src/utils/assistantEngine.ts';
import { calculateSaleFigures, calculatePaymentCollectionFigures } from '../src/utils/calculations.ts';

const emptyStore = { shopName: 'Test Shop', shopType: 'Local', customers: [], products: [], transactions: [], expenses: [], processedKeys: [] };

test('new customer request extracts name and opening balance without treating it as a sale', () => {
  const parsed = parseUtteranceLocally('Create a new account called RenoKa and save ₹200 in her account', [], []);
  assert.equal(parsed.intent, 'create_customer');
  assert.equal(parsed.customerName, 'RenoKa');
  assert.equal(parsed.openingBalance, 200);
});

test('new customer voice flow asks for phone, confirms, and only then emits save action', () => {
  const request = 'Create a new account called RenoKa and save ₹200 in her account';
  const parsed = parseUtteranceLocally(request, [], []);
  const first = processParsedUtterance(parsed, request, emptyStore, null);
  assert.equal(first.draft.kind, 'customer');
  assert.equal(first.draft.stage, 'needs_phone_number');
  assert.match(first.replyText, /mobile number/i);
  assert.equal(first.action, undefined);

  const phoneParsed = parseUtteranceLocally('9876543210', [], [], first.draft);
  const second = processParsedUtterance(phoneParsed, '9876543210', emptyStore, first.draft);
  assert.equal(second.draft.stage, 'ready_to_confirm');
  assert.match(second.replyText, /RenoKa/);
  assert.match(second.replyText, /₹200/);
  assert.equal(second.draft.customerPhone, '9876543210');
  assert.equal(second.action, undefined);

  const confirmParsed = parseUtteranceLocally('Yes', [], [], second.draft);
  const third = processParsedUtterance(confirmParsed, 'Yes', emptyStore, second.draft);
  assert.equal(third.action.type, 'commit_draft');
  assert.equal(third.action.draft.kind, 'customer');
  assert.equal(third.action.draft.openingBalance, 200);
});

test('skipping phone still requires explicit confirmation', () => {
  const parsed = parseUtteranceLocally('Create an account for Pooja', [], []);
  const first = processParsedUtterance(parsed, 'Create an account for Pooja', emptyStore, null);
  const skip = parseUtteranceLocally('skip', [], [], first.draft);
  const second = processParsedUtterance(skip, 'skip', emptyStore, first.draft);
  assert.equal(second.draft.customerPhone, '');
  assert.equal(second.draft.stage, 'ready_to_confirm');
  const cancel = parseUtteranceLocally('cancel', [], [], second.draft);
  const cancelled = processParsedUtterance(cancel, 'cancel', emptyStore, second.draft);
  assert.equal(cancelled.action.type, 'cancel_draft');
});

test('ledger arithmetic stays deterministic', () => {
  const sale = calculateSaleFigures({ quantity: 3, unitPrice: 100, amountReceived: 200, previousBalance: 0 });
  assert.equal(sale.totalAmount, 300);
  assert.equal(sale.amountPaid, 200);
  assert.equal(sale.pendingAmount, 100);
  assert.equal(sale.newBalance, 100);
  const payment = calculatePaymentCollectionFigures({ amountReceived: 50, previousBalance: 100, paymentMode: 'cash' });
  assert.equal(payment.newBalance, 50);
});

test('conversation auto-save applies only to complete drafts after permission is enabled', () => {
  const readyDraft = { stage: 'ready_to_confirm' };
  const incompleteDraft = { stage: 'needs_phone_number' };
  assert.equal(shouldAutomaticallyCommitDraft(readyDraft, false), false);
  assert.equal(shouldAutomaticallyCommitDraft(readyDraft, true), true);
  assert.equal(shouldAutomaticallyCommitDraft(incompleteDraft, true), false);
  assert.equal(shouldAutomaticallyCommitDraft(null, true), false);
});

test('voice sale handles open product names, pairs, unit prices, and khata remainder', () => {
  const customers = [{ id: 'renuka', name: 'Renuka', phone: '9876543210', balance: 0 }];
  const store = { ...emptyStore, customers };
  const text = 'Renuka brought 3 pairs of jeans worth ₹300 each. She paid ₹300, add the rest to her account';
  const parsed = parseUtteranceLocally(text, customers, []);

  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.customerName, 'Renuka');
  assert.equal(parsed.items[0].productName, 'Jeans');
  assert.equal(parsed.items[0].quantity, 3);
  assert.equal(parsed.items[0].unit, 'pair');
  assert.equal(parsed.items[0].unitPrice, 300);

  const step = processParsedUtterance(parsed, text, store, null);
  assert.equal(step.draft.totalAmount, 900);
  assert.equal(step.draft.amountPaid, 300);
  assert.equal(step.draft.creditAdded, 600);
  assert.match(step.replyText, /Total bill: ₹900/);
  assert.match(step.replyText, /Already paid: ₹300/);
  assert.match(step.replyText, /To add to khata: ₹600/);
  assert.equal(step.action, undefined);
});

test('new-customer sale asks for phone, calculates khata remainder, and waits for confirmation', () => {
  const text = 'Create one new account, name it as Sakshi. She has brought two pairs of clothes worth of five hundred rupees each. She has paid two hundred rupees. Remaining whatever amount is there, add it in her account.';
  const parsed = parseUtteranceLocally(text, [], []);
  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.customerName, 'Sakshi');
  assert.equal(parsed.createAccountRequested, true);
  assert.equal(parsed.items[0].productName, 'Clothes');
  assert.equal(parsed.items[0].quantity, 2);
  assert.equal(parsed.items[0].unitPrice, 500);
  assert.equal(parsed.amountPaid, 200);

  const first = processParsedUtterance(parsed, text, emptyStore, null);
  assert.equal(first.draft.kind, 'sale');
  assert.equal(first.draft.stage, 'needs_phone_number');
  assert.match(first.replyText, /mobile number/i);
  assert.equal(first.action, undefined);

  const invalidPhoneText = 'It is 1000 2669';
  const invalidPhoneParsed = parseUtteranceLocally(invalidPhoneText, [], [], first.draft);
  const invalidPhoneStep = processParsedUtterance(
    invalidPhoneParsed,
    invalidPhoneText,
    emptyStore,
    first.draft
  );
  assert.equal(invalidPhoneParsed.intent, 'unclear');
  assert.equal(invalidPhoneStep.draft.stage, 'needs_phone_number');
  assert.match(invalidPhoneStep.replyText, /valid 10-digit mobile number/i);
  assert.equal(invalidPhoneStep.action, undefined);

  const phoneParsed = parseUtteranceLocally('9876543210', [], [], first.draft);
  const second = processParsedUtterance(phoneParsed, '9876543210', emptyStore, first.draft);
  assert.equal(second.draft.stage, 'ready_to_confirm');
  assert.equal(second.draft.customerPhone, '9876543210');
  assert.equal(second.draft.totalAmount, 1000);
  assert.equal(second.draft.amountPaid, 200);
  assert.equal(second.draft.creditAdded, 800);
  assert.match(second.replyText, /Total bill: ₹1,000/);
  assert.match(second.replyText, /Already paid: ₹200/);
  assert.match(second.replyText, /To add to khata: ₹800/);
  assert.equal(second.action, undefined);

  const addRemainderText = 'Okay, add 800 rupees in her account.';
  const addRemainderParsed = parseUtteranceLocally(addRemainderText, [], [], second.draft);
  const addRemainderStep = processParsedUtterance(
    addRemainderParsed,
    addRemainderText,
    emptyStore,
    second.draft
  );
  assert.equal(addRemainderStep.draft.kind, 'sale');
  assert.equal(addRemainderStep.draft.customerName, 'Sakshi');
  assert.equal(addRemainderStep.draft.totalAmount, 1000);
  assert.equal(addRemainderStep.draft.creditAdded, 800);
  assert.equal(addRemainderStep.action, undefined);

  const confirmParsed = parseUtteranceLocally('confirm', [], [], addRemainderStep.draft);
  const confirmed = processParsedUtterance(
    confirmParsed,
    'confirm',
    emptyStore,
    addRemainderStep.draft
  );
  assert.equal(confirmed.action.type, 'commit_draft');
  assert.equal(confirmed.action.draft.kind, 'sale');
  assert.equal(confirmed.action.draft.customerPhone, '9876543210');
  assert.equal(confirmed.action.draft.creditAdded, 800);

  const cancelParsed = parseUtteranceLocally('cancel', [], [], addRemainderStep.draft);
  const cancelled = processParsedUtterance(
    cancelParsed,
    'cancel',
    emptyStore,
    addRemainderStep.draft
  );
  assert.equal(cancelled.action.type, 'cancel_draft');
  assert.equal(cancelled.draft, null);
});

test('sale clarification with leading “Okay” keeps the customer and per-pair price', () => {
  const text = 'Okay, she has brought two pairs of clothes, each worth five hundred rupees, and paid two hundred rupees.';
  const parsed = parseUtteranceLocally(text, [], [], null, 'en', [], 'Sakshi');
  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.customerName, 'Sakshi');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].productName, 'Clothes');
  assert.equal(parsed.items[0].quantity, 2);
  assert.equal(parsed.items[0].unitPrice, 500);
  assert.equal(parsed.amountPaid, 200);

  const step = processParsedUtterance(parsed, text, emptyStore, null);
  assert.equal(step.draft.totalAmount, 1000);
  assert.equal(step.draft.amountPaid, 200);
  assert.equal(step.draft.creditAdded, 800);
});

test('new-account sale treats “given” as payment and preserves each-unit arithmetic', () => {
  const phrase = 'Create one new account, name it as Sakshi. She has taken cloth, two pairs of cloth, each worth five hundred rupees and given only two hundred rupees. Whatever is remaining, add it in her account.';
  const parsed = parseUtteranceLocally(phrase, [], []);
  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.customerName, 'Sakshi');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].productName, 'Cloth');
  assert.equal(parsed.items[0].quantity, 2);
  assert.equal(parsed.items[0].unit, 'pair');
  assert.equal(parsed.items[0].unitPrice, 500);
  assert.equal(parsed.amountPaid, 200);

  const first = processParsedUtterance(parsed, phrase, emptyStore, null);
  const phoneParsed = parseUtteranceLocally('9876543210', [], [], first.draft);
  const confirmedValues = processParsedUtterance(
    phoneParsed,
    '9876543210',
    emptyStore,
    first.draft
  );
  assert.equal(confirmedValues.draft.stage, 'ready_to_confirm');
  assert.equal(confirmedValues.draft.totalAmount, 1000);
  assert.equal(confirmedValues.draft.amountPaid, 200);
  assert.equal(confirmedValues.draft.creditAdded, 800);

  const screenTranscript = 'Create one new account, name it as Sakshi. She has brought two pairs of cloth, each worth thousand rupees and given only five hundred rupees. Whatever remaining is there, add it in her khata.';
  const screenParsed = parseUtteranceLocally(screenTranscript, [], []);
  assert.equal(screenParsed.items.length, 1);
  assert.equal(screenParsed.items[0].unitPrice, 1000);
  assert.equal(screenParsed.amountPaid, 500);
  const screenFirst = processParsedUtterance(screenParsed, screenTranscript, emptyStore, null);
  const screenPhone = parseUtteranceLocally('9876543210', [], [], screenFirst.draft);
  const screenSummary = processParsedUtterance(
    screenPhone,
    '9876543210',
    emptyStore,
    screenFirst.draft
  );
  assert.equal(screenSummary.draft.totalAmount, 2000);
  assert.equal(screenSummary.draft.amountPaid, 500);
  assert.equal(screenSummary.draft.creditAdded, 1500);
});

test('mixed Kannada-English account sale keeps two set prices and payment through phone collection', () => {
  const text = 'ಒಂದು ಹೊಸ account open ಮಾಡು. ಹೆಸರು ಪೂಜಾ. ಅಕ್ಕಿ ಇಲ್ಕರ 2 set dress ತಗೊಂಡಾಳ. ಒಂದು set ₹1000, ಇನ್ನೊಂದು set ₹1000. So ಅಕ್ಕಿ ₹500 pay ಮಾಡ್ಯಾಳ. So ಉಳ್ಕಿದ್ದೇನ ಎಷ್ಟು pay ಮಾಡ್ಬೇಕು ಅನ್ನೋದು ಖಾತೆಗೆ ಹಾಕು.';
  const parsed = parseUtteranceLocally(text, [], []);
  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.language, 'kanglish');
  assert.equal(parsed.customerName, 'Pooja');
  assert.equal(parsed.createAccountRequested, true);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].productName, 'Dress');
  assert.equal(parsed.items[0].quantity, 2);
  assert.equal(parsed.items[0].unitPrice, 1000);
  assert.equal(parsed.amountPaid, 500);

  const first = processParsedUtterance(parsed, text, emptyStore, null);
  assert.equal(first.draft.kind, 'sale');
  assert.equal(first.draft.stage, 'needs_phone_number');
  assert.match(first.replyText, /mobile number/i);
  assert.equal(first.action, undefined);

  const phoneParsed = parseUtteranceLocally('8971938851', [], [], first.draft);
  const second = processParsedUtterance(phoneParsed, '8971938851', emptyStore, first.draft);
  assert.equal(second.draft.stage, 'ready_to_confirm');
  assert.equal(second.draft.customerPhone, '8971938851');
  assert.equal(second.draft.totalAmount, 2000);
  assert.equal(second.draft.amountPaid, 500);
  assert.equal(second.draft.creditAdded, 1500);
  assert.match(second.replyText, /Total bill: ₹2,000/);
  assert.match(second.replyText, /Already paid: ₹500/);
  assert.match(second.replyText, /₹1,500/);
  assert.match(second.replyText, /khata/i);
  assert.equal(second.action, undefined);

  const confirmation = parseUtteranceLocally('confirm', [], [], second.draft);
  const committed = processParsedUtterance(confirmation, 'confirm', emptyStore, second.draft);
  assert.equal(committed.action.type, 'commit_draft');
  assert.equal(committed.action.draft.totalAmount, 2000);
  assert.equal(committed.action.draft.creditAdded, 1500);
});

test('mixed Indic and English speech is classified as Kannada-English or Marathi-English', () => {
  assert.equal(
    detectUtteranceLanguage('ಒಂದು ಹೊಸ account open ಮಾಡು. 2 set dress ತಗೊಂಡಾಳ. ₹500 pay'),
    'kanglish'
  );
  assert.equal(
    detectUtteranceLanguage('एक नवीन account open करा. 2 set dress घेतले, ₹500 paid'),
    'minglish'
  );
});

test('mixed Marathi-English sale calculates per-set price and khata remainder', () => {
  const text = 'Create a new account for Pooja. 2 sets of dress घेतले, each set ₹1000. ₹500 paid. Remaining खात्यात टाका.';
  const parsed = parseUtteranceLocally(text, [], []);
  assert.equal(parsed.intent, 'sale');
  assert.equal(parsed.language, 'minglish');
  assert.equal(parsed.customerName, 'Pooja');
  assert.equal(parsed.items[0].unitPrice, 1000);
  assert.equal(parsed.amountPaid, 500);

  const first = processParsedUtterance(parsed, text, emptyStore, null);
  assert.equal(first.draft.stage, 'needs_phone_number');
  const phone = parseUtteranceLocally('9876543210', [], [], first.draft);
  const summary = processParsedUtterance(phone, '9876543210', emptyStore, first.draft);
  assert.equal(summary.draft.totalAmount, 2000);
  assert.equal(summary.draft.amountPaid, 500);
  assert.equal(summary.draft.creditAdded, 1500);
  assert.equal(summary.action, undefined);
});

let serverProcess;
let dataDir;
let baseUrl;

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'hisabflow-test-'));
  const port = 43000 + (process.pid % 10000);
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ['--experimental-strip-types', 'server.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), HISABFLOW_DATA_DIR: dataDir, GEMINI_API_KEY: 'YOUR_GEMINI_API_KEY_HERE', SARVAM_API_KEY: 'YOUR_SARVAM_API_KEY_HERE' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  serverProcess.stdout.on('data', (chunk) => { output += chunk.toString(); });
  serverProcess.stderr.on('data', (chunk) => { output += chunk.toString(); });
  const started = Date.now();
  while (Date.now() - started < 15000) {
    if (serverProcess.exitCode !== null) throw new Error(`Test server exited early: ${output}`);
    try { const response = await fetch(`${baseUrl}/api/capabilities`); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Test server did not start: ${output}`);
});

after(async () => {
  if (serverProcess && serverProcess.exitCode === null) serverProcess.kill();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

async function api(pathname, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

test('shopkeeper accounts have isolated ledgers and customer portal links are per customer', async () => {
  const capabilities = await api('/api/capabilities');
  assert.equal(capabilities.body.geminiConfigured, false);
  assert.equal(capabilities.body.speechProvider, 'not-configured');

  const first = await api('/api/auth/register-shopkeeper', { method: 'POST', body: { ownerName: 'Owner One', shopName: 'Shop One', email: 'one@example.test', password: '1111' } });
  const second = await api('/api/auth/register-shopkeeper', { method: 'POST', body: { ownerName: 'Owner Two', shopName: 'Shop Two', email: 'two@example.test', password: '2222' } });
  assert.equal(first.status, 201); assert.equal(second.status, 201);
  const tokenOne = first.body.token; const tokenTwo = second.body.token;
  assert.notEqual(first.body.user.shopId, second.body.user.shopId);

  const interpretation = await api('/api/assistant/interpret', { method: 'POST', token: tokenOne, body: { text: 'Create a new account called RenoKa and save ₹200 in her account' } });
  assert.equal(interpretation.status, 200);
  assert.equal(interpretation.body.parsed.intent, 'create_customer');
  assert.equal(interpretation.body.parsed.customerName, 'RenoKa');
  assert.equal(interpretation.body.parsed.openingBalance, 200);

  const mixedSaleText = 'ಒಂದು ಹೊಸ account open ಮಾಡು. ಹೆಸರು ಪೂಜಾ. ಅಕ್ಕಿ ಇಲ್ಕರ 2 set dress ತಗೊಂಡಾಳ. ಒಂದು set ₹1000, ಇನ್ನೊಂದು set ₹1000. So ಅಕ್ಕಿ ₹500 pay ಮಾಡ್ಯಾಳ. So ಉಳ್ಕಿದ್ದೇನ ಎಷ್ಟು pay ಮಾಡ್ಬೇಕು ಅನ್ನೋದು ಖಾತೆಗೆ ಹಾಕು.';
  const mixedSale = await api('/api/assistant/interpret', {
    method: 'POST',
    token: tokenOne,
    body: { text: mixedSaleText },
  });
  assert.equal(mixedSale.status, 200);
  assert.equal(mixedSale.body.parsed.intent, 'sale');
  assert.equal(mixedSale.body.parsed.customerName, 'Pooja');
  assert.equal(mixedSale.body.parsed.items[0].unitPrice, 1000);
  assert.equal(mixedSale.body.parsed.amountPaid, 500);
  assert.equal(mixedSale.body.parserMode, 'rule-based');

  const created = await api('/api/customers', { method: 'POST', token: tokenOne, body: { name: 'RenoKa', phone: '9876543210', balance: 200 } });
  assert.equal(created.status, 201);
  const oneStore = await api('/api/store', { token: tokenOne });
  const twoStore = await api('/api/store', { token: tokenTwo });
  assert.deepEqual(oneStore.body.customers.map((c) => c.name), ['RenoKa']);
  assert.deepEqual(twoStore.body.customers, []);
  const secondShopCustomer = await api('/api/customers', { method: 'POST', token: tokenTwo, body: { name: 'RenoKa', phone: '9876543210', balance: 75 } });
  assert.equal(secondShopCustomer.status, 201);

  const customer = await api('/api/auth/register-customer', { method: 'POST', body: { name: 'RenoKa', phone: '9876543210', pin: '3333' } });
  assert.equal(customer.status, 201);
  const portal = await api('/api/customer/portal', { token: customer.body.token });
  assert.equal(portal.status, 200);
  assert.equal(portal.body.shops.length, 2);
  assert.deepEqual(portal.body.shops.map((shop) => shop.shopName).sort(), ['Shop One', 'Shop Two']);
  assert.equal(portal.body.shops.find((shop) => shop.shopName === 'Shop One').customer.balance, 200);
  assert.equal(portal.body.shops.find((shop) => shop.shopName === 'Shop Two').customer.balance, 75);

  const forbidden = await api('/api/store', { token: customer.body.token });
  assert.equal(forbidden.status, 403);
  const removed = await api(`/api/customer/shops/${first.body.user.shopId}`, { method: 'DELETE', token: customer.body.token });
  assert.equal(removed.status, 200);
  const portalAfterRemove = await api('/api/customer/portal', { token: customer.body.token });
  assert.equal(portalAfterRemove.body.shops.length, 1);
  assert.equal(portalAfterRemove.body.shops[0].shopName, 'Shop Two');
  const deleted = await api(`/api/customers/${created.body.customer.id}`, { method: 'DELETE', token: tokenOne });
  assert.equal(deleted.status, 200);
  assert.equal((await api('/api/store', { token: tokenOne })).body.customers.length, 0);
  assert.equal((await api('/api/store', { token: tokenTwo })).body.customers.length, 1);

  const loginOne = await api('/api/auth/login-shopkeeper', { method: 'POST', body: { email: 'one@example.test', password: '1111' } });
  const loginCustomer = await api('/api/auth/login-customer', { method: 'POST', body: { phone: '9876543210', pin: '3333' } });
  assert.equal(loginOne.status, 200); assert.equal(loginCustomer.status, 200);
  const wrongPassword = await api('/api/auth/login-shopkeeper', { method: 'POST', body: { email: 'one@example.test', password: '9999' } });
  assert.equal(wrongPassword.status, 401);
});
