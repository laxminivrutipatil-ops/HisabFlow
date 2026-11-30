import type {
  Customer, DraftLineItem, ExpenseCategory, LangMode, ParsedLineItem, ParsedUtterance, Product, SaleLineItem, StoreData, TransactionDraft,
} from '../types/hisab.ts';
import {
  calculateMultiItemSaleFigures,
  calculatePaymentCollectionFigures,
  computeReportsSummary,
  formatINR,
  resolveLineItemTotal,
  roundCurrency,
} from './calculations.ts';
import { normalizeForNameComparison, stripKannadaNameSuffixes } from './kannada.ts';

export interface EngineStepResult {
  replyText: string;
  kannadaReplyText?: string;
  draft: TransactionDraft | null;
  action?:
    | { type: 'commit_draft'; draft: TransactionDraft }
    | { type: 'cancel_draft' }
    | { type: 'open_customer_khata'; customerId: string }
    | { type: 'create_customer'; customerName: string; language: LangMode };
  disambiguationOptions?: Customer[];
  quickReplies?: { label: string; value: string }[];
  relatedCustomerId?: string;
  status: 'info' | 'pending' | 'saved' | 'cancelled' | 'error';
}

function pickLang(
  lang: LangMode,
  copy: { kn: string; mr: string; en: string; kanglish: string; minglish: string }
): string {
  if (lang === 'kn') return copy.kn;
  if (lang === 'mr') return copy.mr;
  if (lang === 'kanglish') return copy.kanglish;
  if (lang === 'minglish') return copy.minglish;
  return copy.en;
}

const KNOWN_KANNADA_NAMES: Record<string, string> = {
  rahul: 'ರಾಹುಲ್',
  priya: 'ಪ್ರಿಯಾ',
  'suresh gowda': 'ಸುರೇಶ್ ಗೌಡ',
  'suresh nair': 'ಸುರೇಶ್ ನಾಯರ್',
  'lakshmi devi': 'ಲಕ್ಷ್ಮಿ ದೇವಿ',
  ramesh: 'ರಮೇಶ್',
  kiran: 'ಕಿರಣ್',
};

const KNOWN_MARATHI_NAMES: Record<string, string> = {
  rahul: 'राहुल',
  priya: 'प्रिया',
  'suresh gowda': 'सुरेश गौडा',
  'suresh nair': 'सुरेश नायर',
  'lakshmi devi': 'लक्ष्मी देवी',
  ramesh: 'रमेश',
  kiran: 'किरण',
};

function toKannadaDisplayName(name: string): string {
  const key = name.trim().toLowerCase();
  return KNOWN_KANNADA_NAMES[key] || name;
}

function toMarathiDisplayName(name: string): string {
  const key = name.trim().toLowerCase();
  return KNOWN_MARATHI_NAMES[key] || name;
}

function makeDraftId(): string {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function findMatchingCustomers(query: string, customers: Customer[]): Customer[] {
  const qRaw = stripKannadaNameSuffixes(query.trim());
  const q = qRaw.toLowerCase();
  if (!q) return [];

  // 1. Direct Latin exact match
  const exact = customers.filter((c) => c.name.toLowerCase() === q);
  if (exact.length > 0) return exact;

  // 2. Direct Latin partial/first-name match
  const latinMatches = customers.filter((c) => {
    const lower = c.name.toLowerCase();
    const parts = lower.split(/\s+/);
    return lower.includes(q) || parts.some((part) => part === q || part.startsWith(q));
  });
  if (latinMatches.length > 0) return latinMatches;

  // 3. Phonetic Kannada-to-Latin match (e.g. "ರಾಹುಲ್" -> "Rahul")
  const qNorm = normalizeForNameComparison(qRaw);
  if (!qNorm || qNorm.length < 2) return [];

  return customers.filter((c) => {
    const cNorm = normalizeForNameComparison(c.name);
    const cFirst = normalizeForNameComparison(c.name.split(/\s+/)[0]);
    if (cNorm === qNorm || cFirst === qNorm) return true;
    if (cFirst.length >= 3 && qNorm.length >= 3) {
      return (
        cNorm.includes(qNorm) ||
        qNorm.startsWith(cFirst.slice(0, 4)) ||
        cFirst.startsWith(qNorm.slice(0, 4))
      );
    }
    return false;
  });
}

export function findMatchingProduct(
  query: string | null | undefined,
  products: Product[]
): Product | undefined {
  if (!query) return undefined;
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const exact = products.find((p) => p.name.toLowerCase() === q);
  if (exact) return exact;

  const synonyms: Record<string, string> = {
    rice: 'Sona Masoori Rice',
    akki: 'Sona Masoori Rice',
    ಅಕ್ಕಿ: 'Sona Masoori Rice',
    तांदूळ: 'Sona Masoori Rice',
    तांदुळ: 'Sona Masoori Rice',
    tandul: 'Sona Masoori Rice',
    sugar: 'Sugar',
    sakkare: 'Sugar',
    ಸಕ್ಕರೆ: 'Sugar',
    साखर: 'Sugar',
    sakhar: 'Sugar',
    dal: 'Toor Dal',
    bele: 'Toor Dal',
    ಬೇಳೆ: 'Toor Dal',
    डाळ: 'Toor Dal',
    'तूर डाळ': 'Toor Dal',
    oil: 'Sunflower Oil',
    enne: 'Sunflower Oil',
    ಎಣ್ಣೆ: 'Sunflower Oil',
    तेल: 'Sunflower Oil',
    tel: 'Sunflower Oil',
    milk: 'Nandini Milk',
    haalu: 'Nandini Milk',
    ಹಾಲು: 'Nandini Milk',
    दूध: 'Nandini Milk',
    dudh: 'Nandini Milk',
    bread: 'Milk Bread',
    ಬ್ರೆಡ್: 'Milk Bread',
    पाव: 'Milk Bread',
    ब्रेड: 'Milk Bread',
    cardamom: 'Cardamom',
    yelakki: 'Cardamom',
    ಏಲಕ್ಕಿ: 'Cardamom',
    वेलची: 'Cardamom',
    velchi: 'Cardamom',
  };
  if (synonyms[q]) {
    const mapped = products.find((p) => p.name.toLowerCase() === synonyms[q].toLowerCase());
    if (mapped) return mapped;
  }

  return products.find((p) => {
    const inName = p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase());
    const knTokens = p.kannadaName
      ? p.kannadaName
          .toLowerCase()
          .replace(/[()]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2)
      : [];
    const mrTokens = p.marathiName
      ? p.marathiName
          .toLowerCase()
          .replace(/[()]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2)
      : [];
    return inName || knTokens.includes(q) || mrTokens.includes(q);
  });
}

function buildInitialDraftItems(parsed: ParsedUtterance): DraftLineItem[] {
  if (parsed.items && parsed.items.length > 0) {
    return parsed.items
      .filter((it) => it && it.productName && it.productName.trim().length > 0)
      .map((it: ParsedLineItem) => ({
        productQuery: it.productName.trim(),
        productName: it.productName.trim(),
        quantity: typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : undefined,
        unit: it.unit || undefined,
        unitPrice: typeof it.unitPrice === 'number' && it.unitPrice > 0 ? it.unitPrice : undefined,
        explicitTotal:
          typeof it.totalPrice === 'number' && it.totalPrice > 0 ? it.totalPrice : undefined,
        ambiguousPrice:
          typeof it.ambiguousPrice === 'number' && it.ambiguousPrice > 0
            ? it.ambiguousPrice
            : undefined,
      }));
  }

  if (parsed.productName || parsed.explicitTotal || parsed.quantity) {
    return [
      {
        productQuery: parsed.productName || 'Purchase',
        productName: parsed.productName || 'Purchase',
        quantity: typeof parsed.quantity === 'number' && parsed.quantity > 0 ? parsed.quantity : undefined,
        unit: parsed.unit || undefined,
        unitPrice:
          typeof parsed.unitPrice === 'number' && parsed.unitPrice > 0 ? parsed.unitPrice : undefined,
        explicitTotal:
          typeof parsed.explicitTotal === 'number' && parsed.explicitTotal > 0
            ? parsed.explicitTotal
            : undefined,
      },
    ];
  }

  return [];
}

function resolveLineItemsAgainstProducts(items: DraftLineItem[], products: Product[]): DraftLineItem[] {
  return items.map((item) => {
    const next: DraftLineItem = { ...item };
    if (!next.productId && next.productQuery) {
      const prod = findMatchingProduct(next.productQuery, products);
      if (prod) {
        next.productId = prod.id;
        next.productName = prod.name;
        next.unit = next.unit || prod.unit;
        next.hasSavedPrice = prod.sellingPrice > 0;
        if (!next.unitPrice && !next.explicitTotal && !next.ambiguousPrice && prod.sellingPrice > 0) {
          next.unitPrice = prod.sellingPrice;
        }
      }
    }

    if (next.ambiguousPrice && next.ambiguousPrice > 0 && !next.unitPrice && !next.explicitTotal) {
      next.totalPrice = undefined;
      return next;
    }

    const total = resolveLineItemTotal({
      quantity: next.quantity,
      unitPrice: next.unitPrice,
      explicitTotal: next.explicitTotal,
    });
    next.totalPrice = total > 0 ? total : undefined;
    return next;
  });
}

function formatUnitDisplay(unit?: string, quantity?: number): string {
  if (!unit) return '';
  if (unit === 'pkt') return quantity === 1 ? 'packet' : 'packets';
  if (unit === 'pair') return quantity === 1 ? 'pair' : 'pairs';
  return unit;
}

function formatLineItemRow(item: DraftLineItem): string {
  const unitDisplay = formatUnitDisplay(item.unit, item.quantity);
  const qtyLabel = item.quantity
    ? `${item.quantity}${unitDisplay ? ` ${unitDisplay}` : ''}`
    : '';
  if (qtyLabel && item.unitPrice && !item.explicitTotal) {
    return `${qtyLabel} ${item.productName} × ${formatINR(item.unitPrice)} = ${formatINR(
      item.totalPrice || 0
    )}`;
  }
  if (qtyLabel) {
    return `${qtyLabel} ${item.productName} = ${formatINR(item.totalPrice || 0)}`;
  }
  return `${item.productName}: ${formatINR(item.totalPrice || 0)}`;
}

function resolveDraftStageAndReply(
  draft: TransactionDraft,
  customers: Customer[],
  products: Product[]
): EngineStepResult {
  const lang: LangMode = draft.language || 'en';

  // Dedicated customer-account flow: collect phone, then explicitly confirm before creating.
  if (draft.kind === 'customer') {
    if (!draft.customerName) {
      draft.stage = 'needs_customer_name';
      return { replyText: pickLang(lang, { kn: 'ಹೊಸ ಖಾತೆಗೆ ಗ್ರಾಹಕರ ಹೆಸರನ್ನು ಹೇಳಿ.', mr: 'नवीन खात्यासाठी ग्राहकाचे नाव सांगा.', en: 'What is the customer name for the new account?', kanglish: 'Hosa account-ge customer hesaru heli.', minglish: 'Navin account-sathi customer-che nav sanga.' }), draft, status: 'pending' };
    }
    if (draft.customerPhone === undefined) {
      draft.stage = 'needs_phone_number';
      return {
        replyText: pickLang(lang, {
          kn: `${draft.customerName} ಅವರ ಮೊಬೈಲ್ ನಂಬರ್ ಏನು? ಇಲ್ಲದಿದ್ದರೆ "skip" ಎಂದು ಹೇಳಿ.`,
          mr: `${draft.customerName} यांचा मोबाईल नंबर काय? नसेल तर "skip" म्हणा.`,
          en: `What is ${draft.customerName}'s 10-digit mobile number? Say "skip" if you don't have it.`,
          kanglish: `${draft.customerName} avara 10-digit mobile number heli. Illa andre "skip" heli.`,
          minglish: `${draft.customerName}-cha 10-digit mobile number sanga. Nasel tar "skip" mhana.`,
        }),
        draft,
        quickReplies: [{ label: 'Skip phone number', value: 'skip' }],
        status: 'pending',
      };
    }
    draft.stage = 'ready_to_confirm';
    const phoneLabel = draft.customerPhone ? draft.customerPhone : 'Not provided';
    return {
      replyText: pickLang(lang, {
        kn: `ಹೊಸ ಗ್ರಾಹಕ ಖಾತೆ ಪರಿಶೀಲಿಸಿ:
ಹೆಸರು: ${draft.customerName}
ಮೊಬೈಲ್: ${phoneLabel}
ಆರಂಭಿಕ ಬಾಕಿ: ${formatINR(draft.openingBalance || 0)}

ಈ ಖಾತೆಯನ್ನು ಈಗ ಸೃಷ್ಟಿಸಿ ಉಳಿಸಬೇಕೇ?`,
        mr: `नवीन ग्राहक खाते तपासा:
नाव: ${draft.customerName}
मोबाईल: ${phoneLabel}
सुरुवातीची बाकी: ${formatINR(draft.openingBalance || 0)}

हे खाते तयार करून सेव्ह करू का?`,
        en: `Please confirm the new customer account:
Name: ${draft.customerName}
Mobile: ${phoneLabel}
Opening khata balance: ${formatINR(draft.openingBalance || 0)}

Should I create and save this account now?`,
        kanglish: `New customer account confirm madi:
Name: ${draft.customerName}
Mobile: ${phoneLabel}
Opening khata: ${formatINR(draft.openingBalance || 0)}

Iga account create madi save madbeka?`,
        minglish: `Navin customer account confirm kara:
Name: ${draft.customerName}
Mobile: ${phoneLabel}
Opening baki: ${formatINR(draft.openingBalance || 0)}

Ata account create karun save karu ka?`,
      }),
      draft,
      quickReplies: [{ label: 'Yes, create account', value: 'Yes' }, { label: 'Cancel', value: 'Cancel' }],
      status: 'pending',
    };
  }

  // 1. Expense flow
  if (draft.kind === 'expense') {
    if (!draft.expenseAmount || draft.expenseAmount <= 0) {
      draft.stage = 'needs_amount_or_quantity';
      return {
        replyText: pickLang(lang, {
          kn: `${draft.expenseTitle || 'ಈ ಖರ್ಚಿಗೆ'} ಎಷ್ಟು ರೂಪಾಯಿ ಖರ್ಚಾಗಿದೆ?`,
          mr: `${draft.expenseTitle || 'या खर्चासाठी'} किती रुपये खर्च झाले?`,
          en: `What amount did you spend for ${draft.expenseTitle || draft.expenseCategory || 'this expense'}?`,
          kanglish: `${draft.expenseTitle || 'Ee kharchu-ge'} eshtu rupayi aagide?`,
          minglish: `${draft.expenseTitle || 'Ya kharchasathi'} kiti rupaye kharch zale?`,
        }),
        draft,
        status: 'pending',
      };
    }
    draft.stage = 'ready_to_confirm';
    const modeLabel = draft.paymentMode === 'upi' ? 'UPI' : 'Cash';
    return {
      replyText: pickLang(lang, {
        kn: `ಖರ್ಚಿನ ವಿವರ: ${draft.expenseTitle} (${formatINR(draft.expenseAmount)}). ಇದನ್ನು ಸೇವ್ ಮಾಡಬೇಕೇ?`,
        mr: `खर्चाचा तपशील: ${draft.expenseTitle} (${formatINR(draft.expenseAmount)}, ${modeLabel}). हा खर्च सेव्ह करू का?`,
        en: `Expense summary: ${draft.expenseTitle} (${draft.expenseCategory}) for ${formatINR(
          draft.expenseAmount
        )} via ${modeLabel}. Should I save this expense?`,
        kanglish: `Kharchu summary: ${draft.expenseTitle} (${draft.expenseCategory}) ${formatINR(
          draft.expenseAmount
        )} (${modeLabel}). Idanna save madbeka?`,
        minglish: `Kharch summary: ${draft.expenseTitle} (${draft.expenseCategory}) ${formatINR(
          draft.expenseAmount
        )} (${modeLabel}). Ha kharch save karu ka?`,
      }),
      draft,
      quickReplies:
        lang === 'kn'
          ? [
              { label: 'ಹೌದು, ಸೇವ್ ಮಾಡಿ', value: 'Yes' },
              { label: 'ಬೇಡ', value: 'No' },
            ]
          : lang === 'mr'
          ? [
              { label: 'हो, सेव्ह करा', value: 'Yes' },
              { label: 'नको', value: 'No' },
            ]
          : lang === 'kanglish'
          ? [
              { label: 'Houdu, Save Madi', value: 'Yes' },
              { label: 'Beda', value: 'No' },
            ]
          : lang === 'minglish'
          ? [
              { label: 'Ho, Save Kara', value: 'Yes' },
              { label: 'Nako', value: 'No' },
            ]
          : [
              { label: 'Yes, Save Expense', value: 'Yes' },
              { label: 'Cancel', value: 'No' },
            ],
      status: 'pending',
    };
  }

  // 1b. Phone number collection for new customer account creation
  // If the user asked to create a new account AND we haven't collected a phone yet,
  // pause and ask for it before proceeding to items/payment.
  const accountCustomerName = draft.customerName || draft.customerQuery;
  const existingAccountMatches = accountCustomerName
    ? findMatchingCustomers(accountCustomerName, customers)
    : [];
  if (
    draft.createAccountRequested &&
    !draft.customerId &&
    accountCustomerName &&
    existingAccountMatches.length === 0 &&
    draft.customerPhone === undefined &&
    draft.stage !== 'needs_phone_number'
  ) {
    draft.stage = 'needs_phone_number';
    const name = accountCustomerName;
    draft.customerName = name;
    const knName = toKannadaDisplayName(name);
    const mrName = toMarathiDisplayName(name);
    return {
      replyText: pickLang(lang, {
        kn: `ಸರಿ, ${knName} ಅವರ ಹೊಸ ಖಾತೆ ತೆರೆಯುತ್ತಿದ್ದೇವೆ. ${knName} ಅವರ ಮೊಬೈಲ್ ನಂಬರ್ ಏನು? (ಇಲ್ಲದಿದ್ದರೆ "ಬೇಡ" ಎಂದು ಹೇಳಿ)`,
        mr: `ठीक आहे, ${mrName} यांचं नवीन खाते उघडतो. ${mrName} यांचा मोबाईल नंबर काय आहे? (नसेल तर "नको" म्हणा)`,
        en: `Got it! Creating a new account for ${name}. What is ${name}'s mobile number? (Say "skip" if you don't have it)`,
        kanglish: `Sari, ${name} avara hosa account create madtidini. ${name} avara mobile number enu? ("Skip" antha heli if illada)`,
        minglish: `Thik ahe, ${name}-che navin account kadhto. ${name}-cha mobile number kaya ahe? (Nasla tar "skip" mhana)`,
      }),
      draft,
      quickReplies:
        lang === 'kn'
          ? [{ label: 'ನಂಬರ್ ಇಲ್ಲ, ಮುಂದುವರಿಸಿ', value: 'skip' }]
          : lang === 'mr'
          ? [{ label: 'नंबर नाही, पुढे जा', value: 'skip' }]
          : lang === 'kanglish'
          ? [{ label: 'Skip', value: 'skip' }]
          : lang === 'minglish'
          ? [{ label: 'Skip', value: 'skip' }]
          : [{ label: 'Skip (no number)', value: 'skip' }],
      status: 'pending',
    };
  }

  // 2. Customer resolution (for sale or payment)
  if (!draft.customerId && draft.customerQuery) {
    const matches = findMatchingCustomers(draft.customerQuery, customers);
    if (matches.length > 1) {
      draft.stage = 'needs_customer_disambiguation';
      draft.matchingCustomers = matches;
      return {
        replyText: pickLang(lang, {
          kn: `"${draft.customerQuery}" ಹೆಸರಿನ ${matches.length} ಗ್ರಾಹಕರು ಇದ್ದಾರೆ. ದಯವಿಟ್ಟು ಸರಿಯಾದವರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ:`,
          mr: `"${draft.customerQuery}" या नावाचे ${matches.length} ग्राहक आहेत. कृपया योग्य ग्राहक निवडा:`,
          en: `Multiple customers match "${draft.customerQuery}". Please select which customer you mean:`,
          kanglish: `"${draft.customerQuery}" hesarina ${matches.length} customers iddare. Dayavittu sariyadavara select madi:`,
          minglish: `"${draft.customerQuery}" navache ${matches.length} customers ahet. Please yogya customer nivada:`,
        }),
        draft,
        disambiguationOptions: matches,
        status: 'pending',
      };
    }
    if (matches.length === 1) {
      draft.customerId = matches[0].id;
      draft.customerName = matches[0].name;
      draft.previousBalance = matches[0].balance;
      draft.matchingCustomers = undefined;
    } else {
      draft.customerName = draft.customerQuery;
      draft.previousBalance = 0;
    }
  }

  // Payment collection flow
  if (draft.kind === 'payment') {
    if (!draft.customerName) {
      draft.stage = 'needs_customer_name';
      return {
        replyText: pickLang(lang, {
          kn: 'ಯಾವ ಗ್ರಾಹಕರು ಹಣ ಕೊಟ್ಟಿದ್ದಾರೆ?',
          mr: 'कोणत्या ग्राहकाने पैसे दिले आहेत?',
          en: 'Which customer made this payment?',
          kanglish: 'Yaava customer hana kottidare?',
          minglish: 'Konya customer-ne paise dile ahet?',
        }),
        draft,
        status: 'pending',
      };
    }
    const knName = toKannadaDisplayName(draft.customerName);
    const mrName = toMarathiDisplayName(draft.customerName);
    if (!draft.amountPaid || draft.amountPaid <= 0) {
      draft.stage = 'needs_amount_or_quantity';
      return {
        replyText: pickLang(lang, {
          kn: `${knName} ಎಷ್ಟು ಹಣ ಕೊಟ್ಟಿದ್ದಾರೆ? (ಪ್ರಸ್ತುತ ಬಾಕಿ: ${formatINR(draft.previousBalance)})`,
          mr: `${mrName} यांनी किती रुपये दिले आहेत? (सध्याची बाकी: ${formatINR(draft.previousBalance)})`,
          en: `How much did ${draft.customerName} pay? (Current balance: ${formatINR(draft.previousBalance)})`,
          kanglish: `${draft.customerName} eshtu pay madidare? (Current balance: ${formatINR(
            draft.previousBalance
          )})`,
          minglish: `${draft.customerName}-ne kiti rupaye dile? (Current baki: ${formatINR(
            draft.previousBalance
          )})`,
        }),
        draft,
        status: 'pending',
      };
    }

    const calc = calculatePaymentCollectionFigures({
      amountReceived: draft.amountPaid,
      previousBalance: draft.previousBalance,
      paymentMode: draft.paymentMode === 'upi' ? 'upi' : 'cash',
    });
    draft.amountPaid = calc.amountPaid;
    draft.creditAdded = calc.creditDelta;
    draft.newBalance = calc.newBalance;
    draft.totalAmount = 0;
    draft.stage = 'ready_to_confirm';

    return {
      replyText: pickLang(lang, {
        kn: `${knName} ${formatINR(calc.amountPaid)} ಪಾವತಿ ಮಾಡಿದ್ದಾರೆ. ಹಿಂದಿನ ಬಾಕಿ ${formatINR(
          draft.previousBalance
        )}, ಹೊಸ ಬಾಕಿ ${formatINR(calc.newBalance)}. ಇದನ್ನು ಸೇವ್ ಮಾಡಬೇಕೇ?`,
        mr: `${mrName} यांनी ${formatINR(calc.amountPaid)} जमा केले आहेत. मागील बाकी ${formatINR(
          draft.previousBalance
        )}, नवीन बाकी ${formatINR(calc.newBalance)}. हे पेमेंट सेव्ह करू का?`,
        en: `${draft.customerName} paid ${formatINR(calc.amountPaid)} towards khata. Previous balance: ${formatINR(
          draft.previousBalance
        )}. Updated balance: ${formatINR(calc.newBalance)}. Should I save this payment?`,
        kanglish: `${draft.customerName} ${formatINR(calc.amountPaid)} pay madidare. Hinde balance ${formatINR(
          draft.previousBalance
        )}, hosa balance ${formatINR(calc.newBalance)} aagutte. Idanna save madbeka?`,
        minglish: `${draft.customerName}-ne ${formatINR(calc.amountPaid)} pay kele ahet. Adhichi baki ${formatINR(
          draft.previousBalance
        )}, navin baki ${formatINR(calc.newBalance)}. He payment save karu ka?`,
      }),
      draft,
      quickReplies:
        lang === 'kn'
          ? [
              { label: 'ಹೌದು, ಸೇವ್ ಮಾಡಿ', value: 'Yes' },
              { label: 'ಬೇಡ', value: 'No' },
            ]
          : lang === 'mr'
          ? [
              { label: 'हो, सेव्ह करा', value: 'Yes' },
              { label: 'नको', value: 'No' },
            ]
          : lang === 'kanglish'
          ? [
              { label: 'Houdu, Save Madi', value: 'Yes' },
              { label: 'Beda', value: 'No' },
            ]
          : lang === 'minglish'
          ? [
              { label: 'Ho, Save Kara', value: 'Yes' },
              { label: 'Nako', value: 'No' },
            ]
          : [
              { label: 'Yes, Save Payment', value: 'Yes' },
              { label: 'Cancel', value: 'No' },
            ],
      status: 'pending',
    };
  }

  // 3. Multi-item Sale Resolution
  const rawItems: DraftLineItem[] =
    draft.items && draft.items.length > 0
      ? draft.items
      : draft.productQuery || draft.productName || draft.explicitTotal || draft.quantity
      ? [
          {
            productQuery: draft.productQuery || draft.productName || 'Purchase',
            productId: draft.productId,
            productName: draft.productName || draft.productQuery || 'Purchase',
            quantity: draft.quantity,
            unit: draft.unit,
            unitPrice: draft.unitPrice,
            explicitTotal: draft.explicitTotal,
          },
        ]
      : [];

  draft.items = resolveLineItemsAgainstProducts(rawItems, products);

  if (draft.items.length === 0) {
    draft.stage = 'needs_amount_or_quantity';
    draft.activeItemIndex = 0;
    const knName = draft.customerName ? toKannadaDisplayName(draft.customerName) : '';
    const mrName = draft.customerName ? toMarathiDisplayName(draft.customerName) : '';
    if (draft.createAccountRequested && draft.customerName) {
      return {
        replyText: pickLang(lang, {
          kn: `ಸರಿ. ${knName} ಅವರ ಹೊಸ ಖಾತೆಯನ್ನು ರಚಿಸಲಾಗಿದೆ. ಅವರು ಏನು ಖರೀದಿಸಿದ್ದಾರೆ?`,
          mr: `ठीक आहे. मी ${mrName} यांचं नवीन अकाउंट तयार करत आहे. त्यांनी काय सामान घेतलं आहे?`,
          en: `Sure. I'll create ${draft.customerName}'s account. What did they purchase?`,
          kanglish: `Sari. ${draft.customerName} avara hosa account create madtini. Avaru enu purchase madidare?`,
          minglish: `Thik ahe. Mi ${draft.customerName}-che navin account create karat ahe. Tyanni kay kharedi kele?`,
        }),
        draft,
        relatedCustomerId: draft.customerId,
        status: 'pending',
      };
    }
    return {
      replyText: pickLang(lang, {
        kn: `${knName ? `${knName} ತೆಗೆದುಕೊಂಡ ` : ''}ವಸ್ತು ಮತ್ತು ಮೊತ್ತವನ್ನು ಹೇಳಿ.`,
        mr: `${mrName ? `${mrName} यांनी घेतलेल्या ` : ''}वस्तू आणि रक्कम सांगा.`,
        en: 'What items and amount should I record for this sale?',
        kanglish: `${draft.customerName ? `${draft.customerName} togonda ` : ''}items mattu amount heli.`,
        minglish: `${draft.customerName ? `${draft.customerName}-ne ghetlelya ` : ''}items ani amount sanga.`,
      }),
      draft,
      relatedCustomerId: draft.customerId,
      status: 'pending',
    };
  }

  // Ask ONLY for the first item that is genuinely missing price or quantity/total or has ambiguous per-unit vs total pricing
  const missingIdx = draft.items.findIndex((it) => !it.totalPrice || it.totalPrice <= 0);
  if (missingIdx !== -1) {
    draft.activeItemIndex = missingIdx;
    draft.stage = 'needs_amount_or_quantity';
    const item = draft.items[missingIdx];
    const knName = draft.customerName ? toKannadaDisplayName(draft.customerName) : '';
    const mrName = draft.customerName ? toMarathiDisplayName(draft.customerName) : '';

    if (
      item.ambiguousPrice &&
      item.ambiguousPrice > 0 &&
      typeof item.quantity === 'number' &&
      item.quantity > 1 &&
      !item.unitPrice &&
      !item.explicitTotal
    ) {
      const uSing = item.unit === 'pkt' ? 'pack' : item.unit || 'unit';
      const uPlur = item.unit === 'pkt' ? 'packs' : item.unit || 'units';
      const perUnitTotal = roundCurrency(item.quantity * item.ambiguousPrice);
      const priceLabel = formatINR(item.ambiguousPrice);
      const perUnitTotalLabel = formatINR(perUnitTotal);
      const knUnit = item.unit === 'pkt' ? 'ಪ್ಯಾಕೆಟ್' : item.unit || 'ಯೂನಿಟ್';
      const mrUnit = item.unit === 'pkt' ? 'पॅकेट' : item.unit || 'नग';

      return {
        replyText: pickLang(lang, {
          kn: `${item.quantity} ${knUnit} ${item.productName} ಗೆ ಹೇಳಿದ ${priceLabel} ಒಂದಕ್ಕೆ ಬೆಲೆಯೇ (ಒಟ್ಟು ${perUnitTotalLabel}), ಅಥವಾ ಎಲ್ಲಾ ${item.quantity} ${knUnit}‌ಗಳಿಗೆ ಒಟ್ಟು ಮೊತ್ತವೇ (${priceLabel})?`,
          mr: `${item.quantity} ${mrUnit} ${item.productName} साठी सांगितलेली ${priceLabel} किंमत एका पॅकेटची आहे का (एकूण ${perUnitTotalLabel}), की सर्व ${item.quantity} ${mrUnit} ची मिळून एकूण रक्कम (${priceLabel}) आहे?`,
          en: `Is ${priceLabel} the price per ${uSing} for ${item.productName} (total ${perUnitTotalLabel}), or the total bill for all ${item.quantity} ${uPlur} (${priceLabel})?`,
          kanglish: `${item.quantity} ${uPlur} ${item.productName}-ge helida ${priceLabel} per ${uSing} rate-aa (total ${perUnitTotalLabel}), athava ella ${item.quantity} ${uPlur}-gu serisi total ${priceLabel}-aa?`,
          minglish: `${item.quantity} ${uPlur} ${item.productName}-sathi sangitleli ${priceLabel} kimmat per ${uSing} ahe ka (ekun ${perUnitTotalLabel}), ki sarva ${item.quantity} ${uPlur}-chi total ${priceLabel} ahe?`,
        }),
        draft,
        quickReplies: [
          {
            label: `${priceLabel} per ${uSing} (Total ${perUnitTotalLabel})`,
            value: `${item.ambiguousPrice} per ${uSing}`,
          },
          {
            label: `${priceLabel} total (for ${item.quantity} ${uPlur})`,
            value: `${item.ambiguousPrice} total`,
          },
        ],
        status: 'pending',
      };
    }

    if (typeof item.quantity === 'number' && item.quantity > 0 && !item.unitPrice) {
      const qtyUnitStr = `${item.quantity} ${item.unit || ''}`.trim();
      return {
        replyText: pickLang(lang, {
          kn: `${qtyUnitStr} ${item.productName} ಬೆಲೆ (ಒಂದಕ್ಕೆ ಅಥವಾ ಒಟ್ಟು ಮೊತ್ತ) ಎಷ್ಟು?`,
          mr: `${qtyUnitStr} ${item.productName} ची किंमत (एकाची किंवा एकूण रक्कम) किती आहे?`,
          en: `What is the price (per ${item.unit || 'unit'} or total) for ${qtyUnitStr} ${item.productName}?`,
          kanglish: `${qtyUnitStr} ${item.productName} rate eshtu (ondakke athava total)?`,
          minglish: `${qtyUnitStr} ${item.productName}-cha rate kiti (ekacha ki total)?`,
        }),
        draft,
        status: 'pending',
      };
    }

    if (item.unitPrice && item.unitPrice > 0) {
      const itemLabel = `${item.productName} (${formatINR(item.unitPrice)}/${item.unit || 'unit'})`;
      return {
        replyText: pickLang(lang, {
          kn: `${knName ? `${knName} ತೆಗೆದುಕೊಂಡ ` : ''}${itemLabel} ಪ್ರಮಾಣ (ಕೆಜಿ/ಪ್ಯಾಕೆಟ್) ಅಥವಾ ಒಟ್ಟು ಮೊತ್ತ ಎಷ್ಟು?`,
          mr: `${mrName ? `${mrName} यांनी घेतलेल्या ` : ''}${itemLabel} चे प्रमाण (किलो/पॅकेट) किंवा एकूण रक्कम किती आहे?`,
          en: `What quantity or total amount should I record for ${itemLabel}${
            draft.customerName ? ` for ${draft.customerName}` : ''
          }?`,
          kanglish: `${itemLabel} eshtu quantity athava total amount beku${
            draft.customerName ? ` (${draft.customerName})` : ''
          }?`,
          minglish: `${itemLabel} kiti quantity kinva total amount lihayche${
            draft.customerName ? ` (${draft.customerName})` : ''
          }?`,
        }),
        draft,
        status: 'pending',
      };
    }

    return {
      replyText: pickLang(lang, {
        kn: `${item.productName} ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆ, ಅಥವಾ ಒಟ್ಟು ಮೊತ್ತ ಎಷ್ಟು?`,
        mr: `${item.productName} चे प्रमाण आणि किंमत, किंवा एकूण रक्कम किती आहे?`,
        en: `What quantity and price, or total amount, should I record for ${item.productName}?`,
        kanglish: `${item.productName} quantity mattu rate, athava total amount eshtu?`,
        minglish: `${item.productName} quantity ani rate, kinva total amount kiti ahe?`,
      }),
      draft,
      status: 'pending',
    };
  }

  // All items have deterministic totals! Sync single-item aliases cleanly.
  draft.activeItemIndex = undefined;
  const computedGrandTotal = roundCurrency(
    draft.items.reduce((sum, it) => sum + (it.totalPrice || 0), 0)
  );
  draft.totalAmount = computedGrandTotal;

  if (draft.items.length === 1) {
    const only = draft.items[0];
    draft.productId = only.productId;
    draft.productName = only.productName;
    draft.quantity = only.quantity;
    draft.unit = only.unit;
    draft.unitPrice = only.unitPrice;
    draft.explicitTotal = only.explicitTotal;
  } else {
    draft.productId = undefined;
    draft.productName = draft.items.map((it) => it.productName).join(', ');
    draft.quantity = undefined;
    draft.unit = undefined;
    draft.unitPrice = undefined;
    draft.explicitTotal = computedGrandTotal;
  }

  const hasExplicitPaidAmount = typeof draft.amountPaid === 'number' && draft.amountPaid >= 0;
  const isMultiItem = draft.items.length > 1;
  const itemizedLines = draft.items.map(formatLineItemRow).join('\n');

  if (draft.paymentStatus === 'unspecified' && !hasExplicitPaidAmount) {
    draft.stage = 'needs_payment_info';
    const whoEn = draft.customerName || 'the customer';
    const whoKn = draft.customerName ? toKannadaDisplayName(draft.customerName) : 'ಗ್ರಾಹಕರು';
    const whoMr = draft.customerName ? toMarathiDisplayName(draft.customerName) : 'ग्राहक';

    const quickReplies =
      lang === 'kn'
        ? [
            { label: `ಪೂರ್ತಿ ${formatINR(computedGrandTotal)} ಕ್ಯಾಶ್`, value: 'Paid full cash' },
            { label: `ಪೂರ್ತಿ ${formatINR(computedGrandTotal)} UPI`, value: 'Paid full UPI' },
            { label: 'ಖಾತೆಗೆ ಸೇರಿಸಿ', value: 'Add to khata' },
          ]
        : lang === 'mr'
        ? [
            { label: `पूर्ण ${formatINR(computedGrandTotal)} रोख`, value: 'Paid full cash' },
            { label: `पूर्ण ${formatINR(computedGrandTotal)} UPI`, value: 'Paid full UPI' },
            { label: 'खात्यावर लिहा', value: 'Add to khata' },
          ]
        : lang === 'kanglish'
        ? [
            { label: `Full ${formatINR(computedGrandTotal)} Cash`, value: 'Paid full cash' },
            { label: `Full ${formatINR(computedGrandTotal)} UPI`, value: 'Paid full UPI' },
            { label: 'Khatige Haki', value: 'Add to khata' },
          ]
        : lang === 'minglish'
        ? [
            { label: `Full ${formatINR(computedGrandTotal)} Cash`, value: 'Paid full cash' },
            { label: `Full ${formatINR(computedGrandTotal)} UPI`, value: 'Paid full UPI' },
            { label: 'Khatyat Taka', value: 'Add to khata' },
          ]
        : [
            { label: `Paid ${formatINR(computedGrandTotal)} Cash`, value: 'Paid full cash' },
            { label: `Paid ${formatINR(computedGrandTotal)} UPI`, value: 'Paid full UPI' },
            { label: 'Add to Khata', value: 'Add to khata' },
          ];

    if (isMultiItem) {
      const custLineKn = draft.customerName ? `ಗ್ರಾಹಕರು: ${whoKn}\n` : '';
      const custLineMr = draft.customerName ? `ग्राहक: ${whoMr}\n` : '';
      const custLineEn = draft.customerName ? `Customer: ${draft.customerName}\n` : '';
      return {
        replyText: pickLang(lang, {
          kn: `${custLineKn}${itemizedLines}\nಒಟ್ಟು ಬಿಲ್: ${formatINR(
            computedGrandTotal
          )}\n\n${whoKn} ಪೂರ್ತಿ ಹಣ ಕೊಟ್ಟಿದ್ದಾರಾ, ಸ್ವಲ್ಪ ಕೊಟ್ಟಿದ್ದಾರಾ, ಅಥವಾ ${formatINR(
            computedGrandTotal
          )} ಅನ್ನು ಖಾತೆಗೆ ಸೇರಿಸಬೇಕೇ?`,
          mr: `${custLineMr}${itemizedLines}\nएकूण बिल: ${formatINR(
            computedGrandTotal
          )}\n\n${whoMr} यांनी पूर्ण पैसे दिले आहेत का, काही रक्कम दिली आहे, की ${formatINR(
            computedGrandTotal
          )} खात्यावर लिहायचे?`,
          en: `${custLineEn}${itemizedLines}\nTotal bill: ${formatINR(
            computedGrandTotal
          )}\n\nDid ${whoEn} pay ${formatINR(
            computedGrandTotal
          )}, pay partially, or should I add it to ${whoEn}'s khata?`,
          kanglish: `${custLineEn}${itemizedLines}\nTotal bill: ${formatINR(
            computedGrandTotal
          )}\n\n${whoEn} full ${formatINR(
            computedGrandTotal
          )} pay madidara, partial kottidara, athava khata-ge add madbeka?`,
          minglish: `${custLineEn}${itemizedLines}\nTotal bill: ${formatINR(
            computedGrandTotal
          )}\n\n${whoEn}-ne full ${formatINR(
            computedGrandTotal
          )} pay kele ka, thode dile ahet, ki khatyat taku?`,
        }),
        draft,
        quickReplies,
        status: 'pending',
      };
    }

    const single = draft.items[0];
    const breakdown =
      single.quantity && single.unitPrice && !single.explicitTotal
        ? ` (${single.quantity} ${single.unit || ''} × ${formatINR(single.unitPrice)})`
        : '';
    return {
      replyText: pickLang(lang, {
        kn: `ಒಟ್ಟು ${formatINR(computedGrandTotal)}${breakdown}. ${whoKn} ಪೂರ್ತಿ ಹಣ ಕೊಟ್ಟಿದ್ದಾರಾ, ಸ್ವಲ್ಪ ಕೊಟ್ಟಿದ್ದಾರಾ, ಅಥವಾ ${formatINR(
          computedGrandTotal
        )} ಅನ್ನು ಖಾತೆಗೆ ಸೇರಿಸಬೇಕೇ?`,
        mr: `एकूण बिल ${formatINR(computedGrandTotal)}${breakdown}. ${whoMr} यांनी पूर्ण पैसे दिले का, काही पैसे दिले, की ${formatINR(
          computedGrandTotal
        )} खात्यावर लिहायचे?`,
        en: `The total is ${formatINR(computedGrandTotal)}${breakdown}. Did ${whoEn} pay ${formatINR(
          computedGrandTotal
        )}, pay partially, or should I add it to ${whoEn}'s khata?`,
        kanglish: `Total ${formatINR(computedGrandTotal)}${breakdown} aagide. ${whoEn} full pay madidara, partial kottidara, athava ${formatINR(
          computedGrandTotal
        )} khata-ge add madbeka?`,
        minglish: `Total ${formatINR(computedGrandTotal)}${breakdown} zale ahe. ${whoEn}-ne full pay kele ka, partial dile, ki ${formatINR(
          computedGrandTotal
        )} khatyat takayche?`,
      }),
      draft,
      quickReplies,
      status: 'pending',
    };
  }

  const proposedPaid =
    draft.paymentStatus === 'paid'
      ? computedGrandTotal
      : draft.paymentStatus === 'credit'
      ? 0
      : Math.max(0, draft.amountPaid ?? 0);

  const isCreditInvolved = proposedPaid < computedGrandTotal;

  if (isCreditInvolved && !draft.customerName) {
    draft.stage = 'needs_customer_name';
    const pendingPreview = roundCurrency(computedGrandTotal - proposedPaid);
    return {
      replyText: pickLang(lang, {
        kn: `${isMultiItem ? `${itemizedLines}\nಒಟ್ಟು ಬಿಲ್: ${formatINR(computedGrandTotal)}\n` : ''}ಬಾಕಿ ${formatINR(
          pendingPreview
        )} ಅನ್ನು ಯಾವ ಗ್ರಾಹಕರ ಖಾತೆಗೆ ಸೇರಿಸಬೇಕು?`,
        mr: `${isMultiItem ? `${itemizedLines}\nएकूण बिल: ${formatINR(computedGrandTotal)}\n` : ''}राहिलेली बाकी ${formatINR(
          pendingPreview
        )} कोणत्या ग्राहकाच्या खात्यावर लिहायची?`,
        en: `${
          isMultiItem ? `${itemizedLines}\nTotal bill: ${formatINR(computedGrandTotal)}\n` : ''
        }There is a pending credit of ${formatINR(
          pendingPreview
        )}. Which customer's khata should I add this to?`,
        kanglish: `${
          isMultiItem ? `${itemizedLines}\nTotal bill: ${formatINR(computedGrandTotal)}\n` : ''
        }Pending ${formatINR(pendingPreview)} yaava customer khata-ge add madbeku?`,
        minglish: `${
          isMultiItem ? `${itemizedLines}\nTotal bill: ${formatINR(computedGrandTotal)}\n` : ''
        }Baki ${formatINR(pendingPreview)} konya customer-chya khatyat takaychi?`,
      }),
      draft,
      status: 'pending',
    };
  }

  if (!draft.customerName) {
    draft.customerName = 'Walk-in Customer';
    draft.isWalkIn = true;
    draft.previousBalance = 0;
  }

  const saleLineItems: SaleLineItem[] = draft.items.map((it) => ({
    productId: it.productId,
    productName: it.productName,
    quantity: it.quantity,
    unit: it.unit,
    unitPrice: it.unitPrice,
    totalPrice: it.totalPrice || 0,
  }));

  const calc = calculateMultiItemSaleFigures({
    items: saleLineItems,
    amountReceived: proposedPaid,
    previousBalance: draft.previousBalance,
  });

  draft.totalAmount = calc.totalAmount;
  draft.amountPaid = calc.amountPaid;
  draft.creditAdded = calc.pendingAmount;
  draft.newBalance = calc.newBalance;
  draft.paymentMode =
    draft.paymentMode === 'upi' && calc.pendingAmount === 0 ? 'upi' : calc.paymentMode;
  draft.stage = 'ready_to_confirm';

  const knCustomer = toKannadaDisplayName(draft.customerName);
  const mrCustomer = toMarathiDisplayName(draft.customerName);
  const showBalDetail = Boolean(draft.includeBalanceSummary || draft.previousBalance > 0);

  const confirmQuickReplies = (isKhata: boolean) =>
    lang === 'kn'
      ? [
          { label: isKhata ? 'ಹೌದು, ಖಾತೆಗೆ ಸೇರಿಸಿ' : 'ಹೌದು, ಸೇವ್ ಮಾಡಿ', value: 'Yes' },
          { label: 'ಬೇಡ', value: 'No' },
        ]
      : lang === 'mr'
      ? [
          { label: isKhata ? 'हो, खात्यावर लिहा' : 'हो, सेव्ह करा', value: 'Yes' },
          { label: 'नको', value: 'No' },
        ]
      : lang === 'kanglish'
      ? [
          { label: isKhata ? 'Houdu, Khatige Haki' : 'Houdu, Save Madi', value: 'Yes' },
          { label: 'Beda', value: 'No' },
        ]
      : lang === 'minglish'
      ? [
          { label: isKhata ? 'Ho, Khatyat Taka' : 'Ho, Save Kara', value: 'Yes' },
          { label: 'Nako', value: 'No' },
        ]
      : [
          { label: isKhata ? 'Yes, Save to Khata' : 'Yes, Save Sale', value: 'Yes' },
          { label: 'Cancel', value: 'No' },
        ];

  const headerKn = `ಗ್ರಾಹಕರು: ${knCustomer}${
    !draft.customerId && !draft.isWalkIn ? ' (ಹೊಸ ಖಾತೆ)' : ''
  }\nವಸ್ತುಗಳು:\n${itemizedLines}\nಒಟ್ಟು ಬಿಲ್: ${formatINR(calc.totalAmount)}`;
  const headerMr = `ग्राहक: ${mrCustomer}${
    !draft.customerId && !draft.isWalkIn ? ' (नवीन खाते)' : ''
  }\nवस्तू:\n${itemizedLines}\nएकूण बिल: ${formatINR(calc.totalAmount)}`;
  const headerEn = `Customer: ${draft.customerName}${
    !draft.customerId && !draft.isWalkIn ? ' (New Account)' : ''
  }\nItems: ${itemizedLines}\nTotal bill: ${formatINR(calc.totalAmount)}`;

  const noteKn = draft.expectedPaymentNote ? `\nಬಾಕಿ ಪಾವತಿ ಭರವಸೆ: ${draft.expectedPaymentNote}` : '';
  const noteMr = draft.expectedPaymentNote ? `\nअपेक्षित पेमेंट: ${draft.expectedPaymentNote}` : '';
  const noteEn = draft.expectedPaymentNote ? `\nExpected payment: ${draft.expectedPaymentNote}` : '';

  if (calc.pendingAmount > 0) {
    const balKn = showBalDetail
      ? `\nಹಿಂದಿನ ಬಾಕಿ: ${formatINR(draft.previousBalance)} → ಹೊಸ ಒಟ್ಟು ಬಾಕಿ: ${formatINR(
          calc.newBalance
        )}`
      : '';
    const balMr = showBalDetail
      ? `\nमागील बाकी: ${formatINR(draft.previousBalance)} → नवीन एकूण बाकी: ${formatINR(
          calc.newBalance
        )}`
      : '';
    const balEn = showBalDetail
      ? `\nOutstanding balance after saving: ${formatINR(calc.newBalance)} (previous ${formatINR(
          draft.previousBalance
        )} + ${formatINR(calc.pendingAmount)})`
      : '';
    const balKanglish = showBalDetail
      ? `\nHosa total outstanding balance: ${formatINR(calc.newBalance)} (hinde ${formatINR(
          draft.previousBalance
        )} + ${formatINR(calc.pendingAmount)})`
      : '';
    const balMinglish = showBalDetail
      ? `\nNavin ekun baki: ${formatINR(calc.newBalance)} (adhichi ${formatINR(
          draft.previousBalance
        )} + ${formatINR(calc.pendingAmount)})`
      : '';

    return {
      replyText: pickLang(lang, {
        kn: `${headerKn}\nಈಗ ಪಾವತಿ: ${formatINR(calc.amountPaid)}\nಖಾತೆಗೆ ಸೇರಿಸಬೇಕಾದ ಬಾಕಿ: ${formatINR(
          calc.pendingAmount
        )}${noteKn}${balKn}\n\nಈ ${formatINR(calc.pendingAmount)} ಅನ್ನು ${knCustomer} ಅವರ ಖಾತೆಗೆ ಸೇರಿಸಿ ಸೇವ್ ಮಾಡಬೇಕೇ?`,
        mr: `${headerMr}\nआता दिलेली रक्कम: ${formatINR(calc.amountPaid)}\nखात्यावर टाकायची बाकी: ${formatINR(
          calc.pendingAmount
        )}${noteMr}${balMr}\n\nही ${formatINR(calc.pendingAmount)} रक्कम ${mrCustomer} यांच्या खात्यावर टाकून सेव्ह करू का?`,
        en: `${headerEn}\nAlready paid: ${formatINR(
          calc.amountPaid
        )}\nTo add to khata: ${formatINR(calc.pendingAmount)}${noteEn}${balEn}\n\nShould I save this transaction and add ${formatINR(
          calc.pendingAmount
        )} to ${draft.customerName}'s khata?`,
        kanglish: `${headerEn}\nAlready paid: ${formatINR(
          calc.amountPaid
        )}\nKhata-ge add madbekada balance: ${formatINR(calc.pendingAmount)}${noteEn}${balKanglish}\n\nEe ${formatINR(
          calc.pendingAmount
        )} annu ${draft.customerName} khata-ge add madi save madbeka?`,
        minglish: `${headerEn}\nAlready paid: ${formatINR(
          calc.amountPaid
        )}\nKhatyat takaychi baki: ${formatINR(calc.pendingAmount)}${noteEn}${balMinglish}\n\nHi ${formatINR(
          calc.pendingAmount
        )} rakkam ${draft.customerName}-chya khatyat takun save karu ka?`,
      }),
      draft,
      relatedCustomerId: draft.customerId,
      quickReplies: confirmQuickReplies(true),
      status: 'pending',
    };
  }

  const balNoteKn = showBalDetail
    ? `\nಪ್ರಸ್ತುತ ಒಟ್ಟು ಬಾಕಿ: ${formatINR(calc.newBalance)}`
    : '';
  const balNoteMr = showBalDetail
    ? `\nसध्याची एकूण बाकी: ${formatINR(calc.newBalance)}`
    : '';
  const balNoteEn = showBalDetail
    ? `\nOutstanding balance: ${formatINR(calc.newBalance)}`
    : '';
  const balNoteKanglish = showBalDetail
    ? `\nCurrent outstanding balance: ${formatINR(calc.newBalance)}`
    : '';
  const balNoteMinglish = showBalDetail
    ? `\nCurrent baki balance: ${formatINR(calc.newBalance)}`
    : '';

  return {
    replyText: pickLang(lang, {
      kn: `${headerKn}\nಪಾವತಿ: ಪೂರ್ತಿ ${formatINR(
        calc.amountPaid
      )} (${draft.paymentMode.toUpperCase()})${balNoteKn}\n\nಇದನ್ನು ಸೇವ್ ಮಾಡಬೇಕೇ?`,
      mr: `${headerMr}\nपेमेंट: पूर्ण ${formatINR(
        calc.amountPaid
      )} (${draft.paymentMode.toUpperCase()})${balNoteMr}\n\nही विक्री सेव्ह करू का?`,
      en: `${headerEn}\nPaid in full: ${formatINR(
        calc.amountPaid
      )} (${draft.paymentMode.toUpperCase()})${balNoteEn}\n\nShould I save this transaction?`,
      kanglish: `${headerEn}\nFull paid: ${formatINR(
        calc.amountPaid
      )} (${draft.paymentMode.toUpperCase()})${balNoteKanglish}\n\nIdanna save madbeka?`,
      minglish: `${headerEn}\nFull paid: ${formatINR(
        calc.amountPaid
      )} (${draft.paymentMode.toUpperCase()})${balNoteMinglish}\n\nHi vikri save karu ka?`,
    }),
    draft,
    relatedCustomerId: draft.customerId,
    quickReplies: confirmQuickReplies(false),
    status: 'pending',
  };
}

export function shouldAutomaticallyCommitDraft(
  draft: TransactionDraft | null | undefined,
  autoSaveEnabled: boolean
): boolean {
  return autoSaveEnabled && draft?.stage === 'ready_to_confirm';
}

export function processParsedUtterance(
  parsed: ParsedUtterance,
  rawText: string,
  store: StoreData,
  pendingDraft: TransactionDraft | null
): EngineStepResult {
  const lang: LangMode = parsed.language || 'en';

  if (parsed.intent === 'general_chat') {
    const fallbackChatReply = pickLang(lang, {
      kn: 'ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ HisabFlow ಅಂಗಡಿ ಸಹಾಯಕ. ಮಾರಾಟ, ಗ್ರಾಹಕರ ಖಾತಾ, ಪಾವತಿ, ಅಥವಾ ಬಾಕಿ ವಿವರಗಳನ್ನು ಕೇಳಲು ನನ್ನೊಂದಿಗೆ ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಮಾತನಾಡಿ.',
      mr: 'नमस्कार! मी तुमचा HisabFlow दुकान सहाय्यक आहे. विक्री, नवीन खाते, पेमेंट किंवा बाकी तपासण्यासाठी तुम्ही माझ्याशी मराठी किंवा इंग्रजीत बोलू शकता.',
      en: "Hello! I'm your HisabFlow shop assistant. You can ask me about khata, today's sales, customer balances, or tell me whenever you'd like to record a sale, payment, or new account.",
      kanglish:
        'Namaskara! Naanu nimma HisabFlow shop assistant. Sale, khata, payment, athava balance bagge nanage heli.',
      minglish:
        'Namaskar! Mi tumcha HisabFlow shop assistant ahe. Sale, navin account, payment kinva baki vishayi mala sanga.',
    });
    return {
      replyText: parsed.chatReply?.trim() || fallbackChatReply,
      draft: pendingDraft,
      status: 'info',
    };
  }

  if (parsed.intent === 'unclear') {
    return {
      replyText: parsed.chatReply?.trim() || pickLang(lang, {
        kn: 'ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಗ್ರಾಹಕರ ಹೆಸರು, ವಸ್ತು ಮತ್ತು ಮೊತ್ತವನ್ನು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ.',
        mr: 'माफ करा, मला स्पष्ट ऐकू आले नाही. कृपया तुम्ही पुन्हा एकदा सांगू शकाल का?',
        en: "I didn't catch that clearly. Could you please rephrase or share what you'd like to do?",
        kanglish: 'Sorry, sarig kelislilla. Daya maadi mattomme heli.',
        minglish: 'Sorry, nit aikayla ale nahi. Krupaya punha sanga.',
      }),
      draft: pendingDraft,
      status: 'error',
    };
  }

  // New customer account creation never writes immediately. It always asks for a phone and confirmation.
  if (parsed.intent === 'create_customer') {
    const requestedName = parsed.customerName?.trim();
    if (!requestedName) {
      return {
        replyText: pickLang(lang, {
          kn: 'ಯಾವ ಗ್ರಾಹಕರ ಹೆಸರಿನಲ್ಲಿ ಹೊಸ ಖಾತೆ ತೆರೆಯಬೇಕು?',
          mr: 'कोणत्या ग्राहकाच्या नावाने नवीन खाते उघडायचे?',
          en: 'What is the customer name for the new account?',
          kanglish: 'Yaava customer hesarinalli hosa account open madbeku?',
          minglish: 'Konya customer-chya navane navin account open karayche?',
        }),
        draft: { draftId: makeDraftId(), kind: 'customer', stage: 'needs_customer_name', language: lang, rawInput: rawText, createAccountRequested: true, previousBalance: 0, paymentStatus: 'unspecified', paymentMode: 'cash', openingBalance: parsed.openingBalance || 0 },
        status: 'pending',
      };
    }
    const matches = findMatchingCustomers(requestedName, store.customers);
    if (matches.length > 0) {
      const existing = matches[0];
      return {
        replyText: pickLang(lang, {
          kn: `${existing.name} ಅವರ ಖಾತೆ ಈಗಾಗಲೇ ಇದೆ. ಪ್ರಸ್ತುತ ಬಾಕಿ ${formatINR(existing.balance)}. ಹೊಸ ಖಾತೆ ಸೃಷ್ಟಿಸಿಲ್ಲ.`,
          mr: `${existing.name} यांचे खाते आधीपासून आहे. सध्याची बाकी ${formatINR(existing.balance)}. नवीन खाते तयार केलेले नाही.`,
          en: `${existing.name}'s account already exists with a balance of ${formatINR(existing.balance)}. I have not created a duplicate.`,
          kanglish: `${existing.name} account aagle ide. Balance ${formatINR(existing.balance)}. Duplicate create madilla.`,
          minglish: `${existing.name}-che account adhich ahe. Baki ${formatINR(existing.balance)}. Duplicate kele nahi.`,
        }),
        draft: null,
        relatedCustomerId: existing.id,
        status: 'info',
      };
    }
    const draft: TransactionDraft = {
      draftId: makeDraftId(), kind: 'customer', stage: 'needs_phone_number', language: lang,
      rawInput: rawText, customerName: requestedName, customerQuery: requestedName,
      createAccountRequested: true, previousBalance: 0, openingBalance: Math.max(0, Number(parsed.openingBalance || 0)),
      customerPhone: undefined, paymentStatus: 'unspecified', paymentMode: 'cash',
    };
    return resolveDraftStageAndReply(draft, store.customers, store.products);
  }

  if (parsed.intent === 'confirm_pending' && pendingDraft) {
    if (pendingDraft.stage !== 'ready_to_confirm') {
      return resolveDraftStageAndReply(
        { ...pendingDraft, language: lang },
        store.customers,
        store.products
      );
    }
    return {
      replyText: pickLang(lang, {
        kn: 'ವಹಿವಾಟನ್ನು ಸೇವ್ ಮಾಡಲಾಗುತ್ತಿದೆ...',
        mr: 'व्यवहार सेव्ह करत आहे...',
        en: 'Saving transaction...',
        kanglish: 'Transaction save madtidini...',
        minglish: 'Transaction save karat ahe...',
      }),
      draft: { ...pendingDraft, language: lang },
      action: { type: 'commit_draft', draft: { ...pendingDraft, language: lang } },
      status: 'saved',
    };
  }

  if (parsed.intent === 'cancel_pending' && pendingDraft) {
    return {
      replyText: pickLang(lang, {
        kn: 'ರದ್ದು ಮಾಡಲಾಗಿದೆ. ಯಾವುದೇ ವಹಿವಾಟು ಸೇವ್ ಆಗಿಲ್ಲ.',
        mr: 'रद्द केले आहे. कोणताही व्यवहार सेव्ह झालेला नाही.',
        en: 'Cancelled. The pending entry was not saved.',
        kanglish: 'Cancel madidini. Yaavude entry save aagilla.',
        minglish: 'Cancel kele ahe. Kontihi entry save zali nahi.',
      }),
      draft: null,
      action: { type: 'cancel_draft' },
      status: 'cancelled',
    };
  }

  // Queries against saved store data (NEVER invent numbers or fabricate missing cost prices)
  if (parsed.intent === 'query_today_sales') {
    const period = parsed.reportPeriod || 'daily';
    const summary = computeReportsSummary(
      store.transactions,
      store.customers,
      store.expenses,
      store.products,
      period
    );
    const periodLabel =
      period === 'weekly'
        ? {
            kn: 'ಈ ವಾರದ (ಕಳೆದ 7 ದಿನ)',
            mr: 'या आठवड्याची (मागील ७ दिवस)',
            en: "This week's (last 7 days)",
            kanglish: 'Ee varada (last 7 days)',
            minglish: 'Ya aathavdyachi (last 7 days)',
          }
        : period === 'monthly'
        ? {
            kn: 'ಈ ತಿಂಗಳ',
            mr: 'या महिन्याची',
            en: "This month's",
            kanglish: 'Ee tingala',
            minglish: 'Ya mahinyachi',
          }
        : {
            kn: 'ಇವತ್ತಿನ',
            mr: 'आजची',
            en: "Today's",
            kanglish: 'Ivattina',
            minglish: 'Aajchi',
          };

    const showProfit = Boolean(parsed.includeProfit);
    const profitClause = showProfit
      ? summary.canComputeExactGrossProfit && summary.estimatedGrossProfit !== null
        ? {
            kn: `\nಒಟ್ಟು ಲಾಭ (Gross Profit): ${formatINR(summary.estimatedGrossProfit)} | ಖರ್ಚು: ${formatINR(
              summary.totalExpenses
            )} | ನಿವ್ವಳ ಲಾಭ (ಖರ್ಚು ಕಳೆದ ನಂತರ): ${formatINR(
              summary.netProfitAfterExpenses ?? summary.estimatedGrossProfit - summary.totalExpenses
            )}`,
            mr: `\nएकूण नफा (Gross Profit): ${formatINR(summary.estimatedGrossProfit)} | खर्च: ${formatINR(
              summary.totalExpenses
            )} | निव्वळ नफा (खर्च वजा करून): ${formatINR(
              summary.netProfitAfterExpenses ?? summary.estimatedGrossProfit - summary.totalExpenses
            )}`,
            en: `\nGross Profit (across costed items): ${formatINR(
              summary.estimatedGrossProfit
            )} | Expenses: ${formatINR(summary.totalExpenses)} | Net Profit after expenses: ${formatINR(
              summary.netProfitAfterExpenses ?? summary.estimatedGrossProfit - summary.totalExpenses
            )}.`,
            kanglish: `\nGross Profit: ${formatINR(summary.estimatedGrossProfit)} | Expenses: ${formatINR(
              summary.totalExpenses
            )} | Net Profit: ${formatINR(
              summary.netProfitAfterExpenses ?? summary.estimatedGrossProfit - summary.totalExpenses
            )}.`,
            minglish: `\nGross Profit: ${formatINR(summary.estimatedGrossProfit)} | Kharch: ${formatINR(
              summary.totalExpenses
            )} | Net Profit (kharch vaja): ${formatINR(
              summary.netProfitAfterExpenses ?? summary.estimatedGrossProfit - summary.totalExpenses
            )}.`,
          }
        : summary.salesCount === 0
        ? {
            kn: `\nಈ ಅವಧಿಯಲ್ಲಿ ಯಾವುದೇ ಮಾರಾಟ ದಾಖಲಾಗಿಲ್ಲ (ಖರ್ಚು: ${formatINR(summary.totalExpenses)}).`,
            mr: `\nया कालावधीत कोणतीही विक्री नोंदलेली नाही (खर्च: ${formatINR(summary.totalExpenses)}).`,
            en: `\nNo sales recorded in this period yet (Expenses: ${formatINR(summary.totalExpenses)}).`,
            kanglish: `\nEe period-alli yaavude sales record aagilla (Expenses: ${formatINR(
              summary.totalExpenses
            )}).`,
            minglish: `\nYa period madhe ajun sales record nahi (Kharch: ${formatINR(
              summary.totalExpenses
            )}).`,
          }
        : {
            kn: `\nಖರ್ಚು: ${formatINR(
              summary.totalExpenses
            )}. ಕೆಲವು ವಸ್ತುಗಳಿಗೆ ಖರೀದಿ ಬೆಲೆ (Cost Price) ಅಥವಾ ಪ್ರಮಾಣ ಇಲ್ಲದಿರುವುದರಿಂದ ನಿಖರ ಲಾಭವನ್ನು ಲೆಕ್ಕಹಾಕಲು ಸಾಧ್ಯವಿಲ್ಲ.`,
            mr: `\nखर्च: ${formatINR(
              summary.totalExpenses
            )}. या कालावधीतील काही वस्तूंची खरेदी किंमत (Cost Price) किंवा प्रमाण नोंदवलेले नसल्याने अचूक नफा सांगता येत नाही.`,
            en: `\nExpenses: ${formatINR(
              summary.totalExpenses
            )}. Exact gross profit cannot be calculated because some sales in this period do not have a recorded product cost price and quantity.`,
            kanglish: `\nExpenses: ${formatINR(
              summary.totalExpenses
            )}. Kelavu items-ge cost price athava quantity illade irodarinda exact profit calculate madoke aagalla.`,
            minglish: `\nKharch: ${formatINR(
              summary.totalExpenses
            )}. Kahi items-chi cost price kinva quantity record naslyamule exact profit sangta yet nahi.`,
          }
      : { kn: '', mr: '', en: '', kanglish: '', minglish: '' };

    return {
      replyText: pickLang(lang, {
        kn: `${periodLabel.kn} ಒಟ್ಟು ಸೇಲ್ಸ್ ${formatINR(summary.totalSales)} (${
          summary.salesCount
        } ಬಿಲ್). ಮಾರಾಟದ ಸಮಯದಲ್ಲಿ ಬಂದ ಹಣ ${formatINR(
          summary.paymentsAtSale
        )}, ಖಾತೆಗೆ ಸೇರಿದ್ದು ${formatINR(summary.creditGiven)}. ಹಳೆಯ ಖಾತಾ ವಸೂಲಿ ${formatINR(
          summary.khataCollections
        )}.${profitClause.kn}`,
        mr: `${periodLabel.mr} एकूण विक्री ${formatINR(summary.totalSales)} आहे (${
          summary.salesCount
        } बिल). विक्रीवेळी मिळालेली रक्कम ${formatINR(
          summary.paymentsAtSale
        )}, खात्यावर गेलेली रक्कम ${formatINR(summary.creditGiven)}. जुनी खाते वसुली ${formatINR(
          summary.khataCollections
        )}.${profitClause.mr}`,
        en: `${periodLabel.en} sales total ${formatINR(summary.totalSales)} across ${
          summary.salesCount
        } sale${summary.salesCount === 1 ? '' : 's'} (${formatINR(
          summary.paymentsAtSale
        )} received at sale, ${formatINR(summary.creditGiven)} added to khata). Old khata collections: ${formatINR(
          summary.khataCollections
        )}.${profitClause.en}`,
        kanglish: `${periodLabel.kanglish} total sales ${formatINR(summary.totalSales)} (${
          summary.salesCount
        } bills). Sale time-alli ${formatINR(
          summary.paymentsAtSale
        )} bandide, khata-ge ${formatINR(summary.creditGiven)} add aagide. Hinde khata collection: ${formatINR(
          summary.khataCollections
        )}.${profitClause.kanglish}`,
        minglish: `${periodLabel.minglish} total vikri ${formatINR(summary.totalSales)} ahe (${
          summary.salesCount
        } bills). Sale veli ${formatINR(
          summary.paymentsAtSale
        )} milale, khatyat ${formatINR(summary.creditGiven)} add zale. Juni baki vasuli: ${formatINR(
          summary.khataCollections
        )}.${profitClause.minglish}`,
      }),
      draft: pendingDraft,
      status: 'info',
    };
  }

  if (parsed.intent === 'query_total_credit') {
    const activeDebtors = store.customers.filter((c) => c.balance > 0);
    const totalPending = roundCurrency(activeDebtors.reduce((sum, c) => sum + c.balance, 0));
    return {
      replyText: pickLang(lang, {
        kn: `ಎಲ್ಲಾ ಗ್ರಾಹಕರಿಂದ ಒಟ್ಟು ಬಾಕಿ ಇರುವ ಖಾತಾ ಮೊತ್ತ ${formatINR(totalPending)} (${
          activeDebtors.length
        } ಗ್ರಾಹಕರು).`,
        mr: `सर्व ग्राहकांकडून एकूण बाकी रक्कम ${formatINR(totalPending)} आहे (${
          activeDebtors.length
        } ग्राहक).`,
        en: `Total pending credit overall is ${formatINR(totalPending)} across ${
          activeDebtors.length
        } customer${activeDebtors.length === 1 ? '' : 's'}.`,
        kanglish: `Ella customers inda ottu pending balance ${formatINR(totalPending)} ide (${
          activeDebtors.length
        } customers).`,
        minglish: `Sarva customers-kadun ekun pending balance ${formatINR(totalPending)} ahe (${
          activeDebtors.length
        } customers).`,
      }),
      draft: pendingDraft,
      status: 'info',
    };
  }

  if (parsed.intent === 'query_customer_balance' || parsed.intent === 'query_customer_khata') {
    const query = parsed.customerName?.trim() || '';
    if (!query) {
      return {
        replyText: pickLang(lang, {
          kn: 'ಯಾವ ಗ್ರಾಹಕರ ಖಾತಾ ಅಥವಾ ಬಾಕಿಯನ್ನು ನೋಡಬೇಕು?',
          mr: 'कोणत्या ग्राहकाचे खाते किंवा बाकी पहायची आहे?',
          en: 'Which customer’s khata or balance would you like to check?',
          kanglish: 'Yaava customer khata athava balance nodbeku?',
          minglish: 'Konya customer-che khata kinva baki baghaychi ahe?',
        }),
        draft: pendingDraft,
        status: 'info',
      };
    }
    const matches = findMatchingCustomers(query, store.customers);
    if (matches.length === 0) {
      return {
        replyText: pickLang(lang, {
          kn: `"${query}" ಹೆಸರಿನ ಗ್ರಾಹಕರು ನಿಮ್ಮ ಖಾತಾ ದಾಖಲೆಗಳಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.`,
          mr: `"${query}" या नावाचा ग्राहक तुमच्या खाते नोंदींमध्ये सापडला नाही.`,
          en: `I could not find a saved customer named "${query}" in your khata records.`,
          kanglish: `"${query}" hesarina customer nimma khata records-alli siglilla.`,
          minglish: `"${query}" navacha customer tumchya khata records madhe sapadla nahi.`,
        }),
        draft: pendingDraft,
        status: 'info',
      };
    }
    if (matches.length > 1) {
      const list = matches.map((m) => `${m.name}: ${formatINR(m.balance)}`).join(' · ');
      return {
        replyText: pickLang(lang, {
          kn: `"${query}" ಹೆಸರಿನ ${matches.length} ಗ್ರಾಹಕರು ಇದ್ದಾರೆ: ${list}. ದಯವಿಟ್ಟು ಒಬ್ಬರನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.`,
          mr: `"${query}" नावाचे ${matches.length} ग्राहक आहेत: ${list}. कृपया एक निवडा.`,
          en: `Found ${matches.length} customers matching "${query}": ${list}.`,
          kanglish: `"${query}" hesarina ${matches.length} customers iddare: ${list}. Obbaranna select madi.`,
          minglish: `"${query}" navache ${matches.length} customers ahet: ${list}. Ekala select kara.`,
        }),
        draft: pendingDraft,
        disambiguationOptions: matches,
        status: 'info',
      };
    }
    const cust = matches[0];
    const knName = toKannadaDisplayName(cust.name);
    const mrName = toMarathiDisplayName(cust.name);
    const custTxns = store.transactions.filter((t) => t.customerId === cust.id);
    if (parsed.intent === 'query_customer_balance') {
      return {
        replyText: pickLang(lang, {
          kn: `${knName} ಅವರ ಪ್ರಸ್ತುತ ಬಾಕಿ ${formatINR(cust.balance)} ಇದೆ (${custTxns.length} ವಹಿವಾಟುಗಳು ದಾಖಲಾಗಿವೆ).`,
          mr: `${mrName} यांची सध्याची बाकी ${formatINR(cust.balance)} आहे (${custTxns.length} नोंदी).`,
          en: `${cust.name} owes ${formatINR(cust.balance)} (${custTxns.length} recorded ledger entr${
            custTxns.length === 1 ? 'y' : 'ies'
          }).`,
          kanglish: `${cust.name} avara current outstanding balance ${formatINR(
            cust.balance
          )} ide (${custTxns.length} recorded entries).`,
          minglish: `${cust.name}-chi sadhyachi outstanding baki ${formatINR(
            cust.balance
          )} ahe (${custTxns.length} recorded entries).`,
        }),
        draft: pendingDraft,
        relatedCustomerId: cust.id,
        status: 'info',
      };
    }
    const recent = custTxns
      .slice(0, 3)
      .map((t) =>
        t.type === 'sale'
          ? `Sale ${formatINR(t.totalAmount)} (Paid ${formatINR(t.amountPaid)})`
          : `Payment ${formatINR(t.amountPaid)}`
      )
      .join(' · ');
    return {
      replyText: pickLang(lang, {
        kn: `${knName} ಅವರ ಪ್ರಸ್ತುತ ಖಾತಾ ಬಾಕಿ ${formatINR(cust.balance)}.${
          recent ? ` ಇತ್ತೀಚಿನ ವಹಿವಾಟುಗಳು: ${recent}.` : ' ಇನ್ನೂ ಯಾವುದೇ ವಹಿವಾಟು ದಾಖಲಾಗಿಲ್ಲ.'
        }`,
        mr: `${mrName} यांची सध्याची खाते बाकी ${formatINR(cust.balance)} आहे.${
          recent ? ` अलीकडील व्यवहार: ${recent}.` : ' अद्याप कोणतीही नोंद नाही.'
        }`,
        en: `${cust.name}'s current khata balance is ${formatINR(cust.balance)}.${
          recent ? ` Recent entries: ${recent}.` : ' No transactions recorded yet.'
        }`,
        kanglish: `${cust.name} avara current khata balance ${formatINR(cust.balance)} ide.${
          recent ? ` Recent entries: ${recent}.` : ' Innu yaavude entries illa.'
        }`,
        minglish: `${cust.name}-chi sadhyachi khata baki ${formatINR(cust.balance)} ahe.${
          recent ? ` Recent entries: ${recent}.` : ' Ajun kontihi entry nahi.'
        }`,
      }),
      draft: pendingDraft,
      relatedCustomerId: cust.id,
      action: { type: 'open_customer_khata', customerId: cust.id },
      status: 'info',
    };
  }

  if (parsed.intent === 'query_product_stock') {
    const prod = findMatchingProduct(parsed.productName, store.products);
    if (!prod) {
      return {
        replyText: pickLang(lang, {
          kn: `"${parsed.productName || 'ಆ ವಸ್ತು'}" ನಿಮ್ಮ ಸ್ಟಾಕ್ ಪಟ್ಟಿಯಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.`,
          mr: `"${parsed.productName || 'ती वस्तू'}" तुमच्या स्टॉक यादीत सापडली नाही.`,
          en: `I couldn't find "${parsed.productName || 'that product'}" in your inventory.`,
          kanglish: `"${parsed.productName || 'Aa item'}" stock list-alli siglilla.`,
          minglish: `"${parsed.productName || 'To item'}" stock list madhe sapadla nahi.`,
        }),
        draft: pendingDraft,
        status: 'info',
      };
    }
    return {
      replyText: pickLang(lang, {
        kn: `${prod.name}: ಮಾರಾಟ ಬೆಲೆ ${formatINR(prod.sellingPrice)}/${prod.unit}, ಲಭ್ಯವಿರುವ ಸ್ಟಾಕ್: ${prod.stock} ${prod.unit}.`,
        mr: `${prod.name}: विक्री किंमत ${formatINR(prod.sellingPrice)}/${prod.unit}, उपलब्ध स्टॉक: ${prod.stock} ${prod.unit}.`,
        en: `${prod.name}: Selling price ${formatINR(prod.sellingPrice)}/${prod.unit}, Available stock: ${prod.stock} ${prod.unit}.`,
        kanglish: `${prod.name}: Selling rate ${formatINR(prod.sellingPrice)}/${prod.unit}, available stock: ${prod.stock} ${prod.unit}.`,
        minglish: `${prod.name}: Selling rate ${formatINR(prod.sellingPrice)}/${prod.unit}, available stock: ${prod.stock} ${prod.unit}.`,
      }),
      draft: pendingDraft,
      status: 'info',
    };
  }

  // Handle Follow-up answers & Corrections to an existing pending draft
  if (parsed.intent === 'provide_followup' && pendingDraft) {
    const updated: TransactionDraft = {
      ...pendingDraft,
      language: lang,
      items: pendingDraft.items ? pendingDraft.items.map((it) => ({ ...it })) : undefined,
    };

    if (updated.kind === 'customer') {
      if (pendingDraft.stage === 'needs_customer_name' && parsed.customerName) updated.customerName = parsed.customerName.trim();
      if (parsed.phoneNumber !== undefined && parsed.phoneNumber !== null) {
        updated.customerPhone = parsed.phoneNumber;
      }
      return resolveDraftStageAndReply(updated, store.customers, store.products);
    }

    if (parsed.customerName) {
      const sameExisting =
        updated.customerName &&
        normalizeForNameComparison(parsed.customerName) ===
          normalizeForNameComparison(updated.customerName);
      if (!sameExisting) {
        updated.customerQuery = parsed.customerName;
        updated.customerId = undefined;
        updated.customerName = undefined;
        updated.isWalkIn = false;
        if (updated.createAccountRequested && pendingDraft.stage === 'needs_customer_name' && findMatchingCustomers(parsed.customerName, store.customers).length === 0) {
          updated.customerName = parsed.customerName;
        }
      }
    }

    if (parsed.expectedPaymentNote) {
      updated.expectedPaymentNote = parsed.expectedPaymentNote;
    }

    const fItem = parsed.items?.[0];
    const fQty =
      typeof parsed.quantity === 'number' && parsed.quantity > 0
        ? parsed.quantity
        : typeof fItem?.quantity === 'number' && fItem.quantity > 0
        ? fItem.quantity
        : undefined;
    const fUnit = parsed.unit || fItem?.unit;
    const fUnitPrice =
      typeof parsed.unitPrice === 'number' && parsed.unitPrice > 0
        ? parsed.unitPrice
        : typeof fItem?.unitPrice === 'number' && fItem.unitPrice > 0
        ? fItem.unitPrice
        : undefined;
    const fTotal =
      typeof parsed.explicitTotal === 'number' && parsed.explicitTotal > 0
        ? parsed.explicitTotal
        : typeof fItem?.totalPrice === 'number' && fItem.totalPrice > 0
        ? fItem.totalPrice
        : undefined;

    if (updated.kind === 'expense' && (fTotal || parsed.expenseAmount)) {
      updated.expenseAmount = fTotal || parsed.expenseAmount || updated.expenseAmount;
    } else if (updated.kind === 'payment' && (typeof parsed.amountPaid === 'number' || fTotal)) {
      updated.amountPaid =
        typeof parsed.amountPaid === 'number' ? parsed.amountPaid : fTotal || updated.amountPaid;
    } else if (updated.kind === 'sale') {
      const itemsList = updated.items && updated.items.length > 0 ? updated.items : [];
      if (
        itemsList.length === 0 &&
        ((parsed.items && parsed.items.length > 0) || parsed.productName || fTotal || fQty)
      ) {
        updated.items = buildInitialDraftItems(parsed);
      } else {
        let targetIdx = updated.activeItemIndex ?? -1;

        // Support mid-draft item corrections by matching productName across existing items
        const namedProd = parsed.productName || fItem?.productName;
        if (namedProd && itemsList.length > 0) {
          const foundIdx = itemsList.findIndex(
            (it) =>
              it.productName.toLowerCase().includes(namedProd.toLowerCase()) ||
              namedProd.toLowerCase().includes(it.productName.toLowerCase()) ||
              it.productQuery.toLowerCase() === namedProd.toLowerCase()
          );
          if (foundIdx !== -1) {
            targetIdx = foundIdx;
          }
        }
        if (targetIdx < 0 && updated.stage === 'needs_amount_or_quantity') {
          targetIdx = 0;
        }

        const targetItem = targetIdx >= 0 ? itemsList[targetIdx] : undefined;
        if (targetItem) {
          if (fQty) {
            targetItem.quantity = fQty;
            if (fUnit) targetItem.unit = fUnit;
          }
          if (fUnitPrice) {
            targetItem.unitPrice = fUnitPrice;
            targetItem.explicitTotal = undefined;
            targetItem.ambiguousPrice = undefined;
          }
          if (fTotal) {
            targetItem.explicitTotal = fTotal;
            targetItem.unitPrice = undefined;
            targetItem.ambiguousPrice = undefined;
          }
          if (typeof parsed.numericValue === 'number' && parsed.numericValue > 0) {
            if (targetItem.unitPrice && !targetItem.quantity) {
              targetItem.quantity = parsed.numericValue;
            } else if (!fUnitPrice && !fTotal) {
              targetItem.explicitTotal = parsed.numericValue;
              targetItem.ambiguousPrice = undefined;
            }
          }
        }
      }
    }

    if (parsed.paymentStatus && parsed.paymentStatus !== 'unspecified') {
      updated.paymentStatus = parsed.paymentStatus;
      if (parsed.paymentStatus === 'paid' && parsed.amountPaid == null) {
        updated.amountPaid = undefined;
      }
    }
    if (typeof parsed.amountPaid === 'number') {
      updated.amountPaid = parsed.amountPaid;
      if (!parsed.paymentStatus || parsed.paymentStatus === 'unspecified') {
        updated.paymentStatus = parsed.amountPaid === 0 ? 'credit' : 'partial';
      }
    }
    if (parsed.paymentMode) {
      updated.paymentMode = parsed.paymentMode;
    }
    if (
      updated.createAccountRequested &&
      updated.stage === 'needs_phone_number' &&
      parsed.phoneNumber !== undefined &&
      parsed.phoneNumber !== null
    ) {
      updated.customerPhone = parsed.phoneNumber;
    }
    return resolveDraftStageAndReply(updated, store.customers, store.products);
  }

  // New Expense Draft
  if (parsed.intent === 'expense') {
    const newDraft: TransactionDraft = {
      draftId: makeDraftId(),
      kind: 'expense',
      stage: 'needs_amount_or_quantity',
      language: lang,
      rawInput: rawText,
      previousBalance: 0,
      paymentStatus: 'paid',
      paymentMode: parsed.paymentMode || 'cash',
      expenseTitle: parsed.expenseTitle || `${parsed.expenseCategory || 'Shop'} Expense`,
      expenseCategory: (parsed.expenseCategory as ExpenseCategory) || 'Other',
      expenseAmount: typeof parsed.expenseAmount === 'number' ? parsed.expenseAmount : undefined,
    };
    return resolveDraftStageAndReply(newDraft, store.customers, store.products);
  }

  // New Payment Collection Draft
  if (parsed.intent === 'payment') {
    const newDraft: TransactionDraft = {
      draftId: makeDraftId(),
      kind: 'payment',
      stage: 'needs_customer_name',
      language: lang,
      rawInput: rawText,
      customerQuery: parsed.customerName || undefined,
      previousBalance: 0,
      includeBalanceSummary: parsed.includeBalanceSummary,
      paymentStatus: 'paid',
      amountPaid: typeof parsed.amountPaid === 'number' ? parsed.amountPaid : undefined,
      paymentMode: parsed.paymentMode || 'cash',
    };
    return resolveDraftStageAndReply(newDraft, store.customers, store.products);
  }

  // New Sale Draft (Single or Multi-Item)
  if (parsed.intent === 'sale') {
    const inferredStatus =
      parsed.paymentStatus && parsed.paymentStatus !== 'unspecified'
        ? parsed.paymentStatus
        : typeof parsed.amountPaid === 'number'
        ? parsed.amountPaid === 0
          ? 'credit'
          : 'partial'
        : 'unspecified';

    const items = buildInitialDraftItems(parsed);
    const first = items[0];

    // Preserve customer just created in prior turn if pendingDraft had no items yet
    const inheritPendingCustomer = Boolean(
      pendingDraft &&
        pendingDraft.kind === 'sale' &&
        (!pendingDraft.items || pendingDraft.items.length === 0) &&
        pendingDraft.customerName &&
        (!parsed.customerName ||
          normalizeForNameComparison(parsed.customerName) ===
            normalizeForNameComparison(pendingDraft.customerName))
    );

    const newDraft: TransactionDraft = {
      draftId: inheritPendingCustomer && pendingDraft ? pendingDraft.draftId : makeDraftId(),
      kind: 'sale',
      stage: 'needs_amount_or_quantity',
      language: lang,
      rawInput: rawText,
      customerId: inheritPendingCustomer && pendingDraft ? pendingDraft.customerId : undefined,
      customerName: inheritPendingCustomer && pendingDraft ? pendingDraft.customerName : undefined,
      customerQuery:
        parsed.customerName ||
        (inheritPendingCustomer && pendingDraft ? pendingDraft.customerName : undefined),
      createAccountRequested:
        parsed.createAccountRequested ||
        (inheritPendingCustomer && pendingDraft ? pendingDraft.createAccountRequested : undefined),
      previousBalance:
        inheritPendingCustomer && pendingDraft ? pendingDraft.previousBalance : 0,
      includeBalanceSummary: parsed.includeBalanceSummary,
      productQuery: first?.productQuery,
      productName: first?.productName,
      quantity: first?.quantity,
      unit: first?.unit,
      unitPrice: first?.unitPrice,
      explicitTotal: first?.explicitTotal,
      items,
      paymentStatus: inferredStatus,
      amountPaid: typeof parsed.amountPaid === 'number' ? parsed.amountPaid : undefined,
      paymentMode: parsed.paymentMode || 'cash',
      expectedPaymentNote: parsed.expectedPaymentNote || undefined,
    };
    return resolveDraftStageAndReply(newDraft, store.customers, store.products);
  }

  return {
    replyText: pickLang(lang, {
      kn: 'ಕ್ಷಮಿಸಿ, ಈ ವಾಕ್ಯದ ಅರ್ಥ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಗ್ರಾಹಕರ ಹೆಸರು, ವಸ್ತು, ಮೊತ್ತ ಮತ್ತು ಪಾವತಿ ವಿವರವನ್ನು ಸ್ಪಷ್ಟವಾಗಿ ಹೇಳಿ (ಉದಾ: "ರಾಹುಲ್ 500 ರೂಪಾಯಿ ಅಕ್ಕಿ ಮತ್ತು 1000 ರೂಪಾಯಿಯ 2 ಎಣ್ಣೆ ಪ್ಯಾಕೆಟ್ ತೆಗೆದುಕೊಂಡಿದ್ದಾನೆ").',
      mr: 'माफ करा, हे वाक्य स्पष्ट समजले नाही. कृपया ग्राहकाचे नाव, वस्तू, रक्कम आणि पेमेंट तपशील सांगा (उदा. "राहुलने ५०० रुपयांचे तांदूळ आणि १००० रुपयांचे २ तेलाचे पॅकेट घेतले").',
      en: 'I could not understand that instruction. Try saying something like "Rahul bought rice worth 500 and two oil packets worth 1000", "Rahul paid 300", "How much does Rahul owe me?", or "Record rent expense 5000".',
      kanglish:
        'Sorry, aa sentence sarig artha aaglilla. Customer hesaru, items, rate mattu pay amount heli (e.g. "Rahul 500 rupees akki togdana, 200 pay madana").',
      minglish:
        'Sorry, he vakya nit samajle nahi. Customer name, items, rate ani pay amount sanga (e.g. "Rahul-ne 500 rupaye tandul ghetle, 200 dile").',
    }),
    draft: pendingDraft,
    status: 'error',
  };
}
