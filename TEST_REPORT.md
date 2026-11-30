# HisabFlow verification report

Verification performed on the updated source:

- `npm run lint` — PASS (TypeScript checks for the React app and server).
- `npm test` — PASS (13/13 tests).
- `npm run build` — PASS on Windows. Vite reports existing configuration and bundle-size warnings.
- HTTP integration test — PASS: two shopkeeper registrations created different shop IDs and separate ledgers; one shop's customer was not visible in the other shop; customer registration/login found matching khata entries across shops; customer shop removal hid only that shop; role-protected endpoints rejected the wrong role; login validation worked.
- Voice account-flow tests — PASS: `Create a new account called RenoKa and save ₹200 in her account` was parsed as customer-account creation with ₹200 opening balance; the assistant asked for a mobile number, showed a confirmation summary, and emitted a save action only after confirmation. Skipping the phone still required confirmation; cancellation did not emit a save action.
- Voice sale test — PASS: an unknown product phrase (`3 pairs of jeans worth ₹300 each`) calculated ₹900 total, applied ₹300 paid, showed ₹600 due to khata, and waited for confirmation.
- New-customer sale regression — PASS: the exact Sakshi utterance, including “worth of five hundred rupees each” and “whatever amount is there,” prompted for a mobile number and calculated ₹1,000 total, ₹200 paid, and ₹800 to add to khata after a valid phone entry. An incomplete phone response kept the pending draft and requested a valid 10-digit number; no transaction action was emitted before confirmation. Confirmation produced a sale commit draft carrying the phone number, while cancellation produced no commit action.
- Sale clarification — PASS: a follow-up beginning “Okay, she has brought two pairs of clothes, each worth five hundred rupees” resolves the active customer and does not create an “Okay” product.
- Spoken payment and repeated-product regression — PASS: “taken cloth, two pairs of cloth ... given only two hundred” creates one two-pair line, records ₹200 paid, and calculates ₹1,000 total / ₹800 due. The browser transcript’s “each worth thousand ... given only five hundred” is interpreted literally as ₹2,000 total / ₹1,500 due.
- Mixed Kannada-English transcript — PASS: the reported Pooja request (“2 set dress ... one set ₹1000, another set ₹1000 ... ₹500 pay”) is classified as Kanglish, retains the new-account request and customer name, and produces ₹2,000 total / ₹500 paid / ₹1,500 due after phone collection. The `/api/assistant/interpret` route also returns the correctly parsed sale through its rule-based path. No sale is committed before explicit confirmation; confirmation emits the sale commit draft.
- Mixed Marathi-English sale — PASS: a new Pooja account with two dress sets at ₹1,000 each and ₹500 paid is classified as Minglish, prompts for the phone number, and computes ₹1,500 due without committing the sale.
- Conversation auto-save policy — PASS: automatic commits are disabled until permission is enabled and are limited to complete drafts; incomplete entries still wait for required details.
- Provider configuration test — PASS: example `YOUR_...` API-key placeholders are treated as unconfigured, so they do not enable AI recording with an invalid key.
- Ledger arithmetic tests — PASS: sample sale and payment balances matched expected values.

The Sarvam and Gemini APIs were not called during verification. Actual transcription quality still needs to be checked with valid provider credentials and representative Kannada, Marathi, English, and mixed-language recordings.

This remains a hackathon prototype. Customer PINs are not verified by SMS OTP, and the JSON-file authentication/data layer is not a production-grade multi-tenant security system.
