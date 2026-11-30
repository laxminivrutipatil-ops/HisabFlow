# HisabFlow

**Every Word Counts. Every Word Recorded.**

HisabFlow is a voice-first khata and shop accounting prototype for local Indian shops. It supports customer accounts, sales, payments, expenses, transaction history and profit summaries.

## Requirements

- Node.js 22 or later
- npm
- Optional: Sarvam API key for automatic Indian-language speech recognition and Sarvam 105B understanding
- Optional: Gemini API key as an AI fallback

## Run locally

1. Extract the ZIP and open the project folder in VS Code.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Add `SARVAM_API_KEY` (recommended) and/or `GEMINI_API_KEY`. Never share `.env`.
5. Run `npm run dev`.
6. Open http://localhost:3000.
7. On the first screen, select **Shopkeeper → Create an account** and register with your own email and PIN/password. There is no shared default shopkeeper account.

The main application starts without API keys. Without keys, text input and the built-in parser remain available; automatic AI speech recognition and AI NLU are not available. Browser speech recognition may be offered by supported browsers but requires the language selection to be set manually.

## Voice AI providers

- **Sarvam Saaras v4** is preferred for audio transcription. It uses `language_code=unknown` so each recording is language-detected automatically. It supports Kannada, Marathi, English and other Indian languages, with a REST clip limit of 30 seconds. HisabFlow stops AI recordings at 26 seconds.
- **Sarvam 105B Conversations** is preferred for Indian-language intent understanding and structured extraction.
- **Gemini** remains a fallback for NLU and audio transcription when configured.
- If both providers are unavailable, the app falls back to its built-in multilingual parser.
- Ledger calculations and writes remain deterministic; a draft must be confirmed before saving.

Create a Sarvam API key from the Sarvam dashboard and put it in `.env` as `SARVAM_API_KEY`. API usage may incur charges after any promotional credits.

## Docker

The app runs on port 3000 and does not require an API key to show its main screen.

```bash
docker compose up --build
```

Optional API keys can be provided as environment variables or in a local `.env` file. The `data/` directory is mounted so ledger data persists across container restarts.

## Important security notes

- Never commit `.env` or real API keys.
- `.env.example` contains placeholders only.
- This is a hackathon prototype, not a production-secured multi-tenant accounting service.
- Test all transactions and backups before using with real customer financial records.


## Accounts and data separation

- The first screen lets a shopkeeper create an account using owner name, shop name, email and a PIN/password. Each shopkeeper receives a separate JSON ledger under `data/shops/`.
- Existing shopkeepers log in with their own email and PIN/password. There is no automatic shared demo login and no prefilled credentials.
- Customers can create a portal account using their name, mobile number and a PIN. This prototype does not send SMS OTPs. Use the same mobile number the shopkeeper records in the customer's khata.
- A customer sees only shop khata records whose registered mobile number matches the customer's portal mobile number. The customer can remove a shop from their own portal without deleting that shop's records.
- Shopkeepers can create and delete customer khata records. Deleting a customer detaches the active account but preserves historical transaction records.
- Each shop's data is stored separately in `data/shops/<shopId>.json`; login sessions and customer portal links are stored in `data/hisabflow-auth.json`.
- Shopkeeper and customer sessions are server-issued bearer tokens. This is suitable for a hackathon demonstration, not a production identity/security system.

## Voice account creation

For a new account, the assistant follows this sequence: customer name → mobile number (or explicit skip) → opening balance summary → explicit confirmation → save. For example, `Create a new account called RenoKa and save ₹200 in her account` should ask for a mobile number, then show the name, phone and ₹200 opening balance for confirmation. It must not ask what was purchased unless a sale was also described.

If the configured Gemini API key is invalid or unavailable, assistant interpretation falls back to the built-in rule-based parser. Reliable automatic multilingual audio transcription still requires a valid Sarvam or Gemini speech key; text entry remains available without one.

## Automated checks

Run these after installing dependencies:

```bash
npm run lint
npm test
```

The test suite checks the new-customer voice flow (including phone collection and confirmation), opening-balance extraction, ledger arithmetic, shopkeeper ledger isolation, customer multi-shop visibility/removal, role access restrictions and login validation.
