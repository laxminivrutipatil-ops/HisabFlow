# HisabFlow voice test checklist

Configure `SARVAM_API_KEY` in your private `.env`, restart the app, and choose **AI Auto-Detect Audio**. Speak naturally; do not choose a language to constrain AI transcription. The language buttons are only a fallback preference.

For every test, check four things separately: (1) transcript shown/understood, (2) intent and customer name, (3) amounts and arithmetic, (4) confirmation draft. Do not confirm a wrong draft.

## Customer creation and opening balance

- `प्रिया नावाचा एक नवीन अकाउंट ओपन कर आणि त्याने आता 5000 चे सामान घेतले आहे ते ॲड कर.`
- `Create a khata for Priya. She took goods worth five thousand; add it as credit.`
- `Pooja ge hosa khata madi, 1500 rupayi saman bared bidi.`
- `पूजाच्या नावाने खाते उघड आणि दीड हजारची उधारी लिही.`

Expected: identify customer and total amount. If mobile number is required for new account creation, ask for it. Do not ask quantity/unit price when only a total amount was given. Show a confirmation draft before saving.

## Sales and payments

- `Rahul bought three oil packets, each one thousand rupees, and paid five hundred.`
- `ರಾಹುಲ್ ಮೂರು ಎಣ್ಣೆ ಪ್ಯಾಕೆಟ್ ತಗೊಂಡ, ಒಂದಕ್ಕೆ 100 ರೂಪಾಯಿ, 50 ಕೊಟ್ಟ.`
- `राहुलने दोन किलो साखर घेतली, एक किलो 60 रुपये, 50 रुपये दिले.`
- `Rahul paid another 500 towards his khata.`

Expected: keep each item separate, distinguish per-unit price from total price, calculate totals in code, and ask for clarification if any important detail is ambiguous.

## Natural follow-ups

- `No, make that 600.`
- `Add another one.`
- `He paid the rest now.`
- `Show me how much Priya still owes.`

Expected: use conversation context, ask which item/customer if context is not clear, and never invent details.

## Important limits

Saaras v4 REST transcription accepts clips up to 30 seconds; HisabFlow automatically stops AI voice recordings at 26 seconds. Clear speech and a quiet environment improve recognition.
