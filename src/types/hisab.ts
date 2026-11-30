export type PaymentMode = 'cash' | 'upi' | 'credit' | 'partial';
export type LangMode = 'kn' | 'mr' | 'en' | 'kanglish' | 'minglish';

export type ExpenseCategory =
  | 'Rent'
  | 'Electricity'
  | 'Transport'
  | 'Staff'
  | 'Supplies'
  | 'Other';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  notes?: string;
  balance: number; // Positive = customer owes shopkeeper (khata/udhari)
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  kannadaName?: string;
  marathiName?: string;
  category: string;
  unit: string; // kg, L, pkt, pcs, bottle, box
  sellingPrice: number;
  costPrice?: number;
  stock: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface SaleLineItem {
  productId?: string;
  productName: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  totalPrice: number;
}

export interface Transaction {
  id: string;
  idempotencyKey: string;
  type: 'sale' | 'payment';
  customerId?: string;
  customerName: string;
  productId?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  items?: SaleLineItem[];
  totalAmount: number; // For 'sale': full bill value. For 'payment': 0 (not a new sale)
  amountPaid: number; // Cash/UPI received
  creditAdded: number; // Positive when khata increases, negative when khata payment reduces balance
  previousBalance: number;
  newBalance: number;
  paymentMode: PaymentMode;
  notes?: string;
  source: 'voice' | 'manual';
  rawInput?: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  idempotencyKey: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paymentMode: 'cash' | 'upi' | 'bank';
  notes?: string;
  source: 'voice' | 'manual';
  createdAt: string;
}

export interface StoreData {
  shopName: string;
  shopType: string;
  customers: Customer[];
  products: Product[];
  transactions: Transaction[];
  expenses: Expense[];
  processedKeys: string[];
}

export type AssistantIntentType =
  | 'general_chat'
  | 'sale'
  | 'payment'
  | 'create_customer'
  | 'query_customer_balance'
  | 'query_customer_khata'
  | 'expense'
  | 'query_today_sales'
  | 'query_total_credit'
  | 'query_product_stock'
  | 'confirm_pending'
  | 'cancel_pending'
  | 'provide_followup'
  | 'unclear';

export interface ConversationTurn {
  role: 'shopkeeper' | 'assistant';
  text: string;
}

export interface ParsedLineItem {
  productName: string;
  quantity?: number | null;
  unit?: string | null;
  unitPrice?: number | null;
  totalPrice?: number | null;
  ambiguousPrice?: number | null;
  priceType?: 'total' | 'per_unit' | 'ambiguous' | 'unspecified';
}

export interface ParsedUtterance {
  intent: AssistantIntentType;
  language: LangMode;
  customerName?: string | null;
  createAccountRequested?: boolean;
  expectedPaymentNote?: string | null;
  chatReply?: string | null;
  productName?: string | null;
  quantity?: number | null;
  unit?: string | null;
  unitPrice?: number | null;
  explicitTotal?: number | null;
  items?: ParsedLineItem[] | null;
  amountPaid?: number | null;
  paymentStatus?: 'paid' | 'partial' | 'credit' | 'unspecified';
  paymentMode?: 'cash' | 'upi';
  expenseTitle?: string | null;
  expenseCategory?: ExpenseCategory | null;
  expenseAmount?: number | null;
  numericValue?: number | null;
  openingBalance?: number | null;
  phoneNumber?: string | null;
  includeBalanceSummary?: boolean;
  reportPeriod?: 'daily' | 'weekly' | 'monthly';
  includeProfit?: boolean;
  reason?: string | null;
}

export type DraftStage =
  | 'needs_customer_disambiguation'
  | 'needs_customer_name'
  | 'needs_phone_number'
  | 'needs_amount_or_quantity'
  | 'needs_payment_info'
  | 'ready_to_confirm';

export interface DraftLineItem {
  productQuery: string;
  productId?: string;
  productName: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  explicitTotal?: number;
  totalPrice?: number;
  ambiguousPrice?: number;
  hasSavedPrice?: boolean;
}

export interface TransactionDraft {
  draftId: string; // Used as idempotencyKey when saving
  kind: 'sale' | 'payment' | 'expense' | 'customer';
  stage: DraftStage;
  language: LangMode;
  rawInput: string;
  // Customer
  customerQuery?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;        // collected during needs_phone_number stage
  openingBalance?: number;
  isWalkIn?: boolean;
  createAccountRequested?: boolean;
  matchingCustomers?: Customer[];
  previousBalance: number;
  includeBalanceSummary?: boolean;
  // Product / Sale (single-item aliases kept synced for single-item or summary compatibility)
  productQuery?: string;
  productId?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  explicitTotal?: number;
  totalAmount?: number;
  // Multi-item list
  items?: DraftLineItem[];
  activeItemIndex?: number;
  // Payment
  paymentStatus: 'paid' | 'partial' | 'credit' | 'unspecified';
  amountPaid?: number;
  creditAdded?: number;
  newBalance?: number;
  paymentMode: PaymentMode;
  expectedPaymentNote?: string;
  // Expense
  expenseTitle?: string;
  expenseCategory?: ExpenseCategory;
  expenseAmount?: number;
}

export interface ChatMessage {
  id: string;
  role: 'shopkeeper' | 'assistant';
  text: string;
  kannadaText?: string;
  timestamp: string;
  draftSnapshot?: TransactionDraft;
  disambiguationOptions?: Customer[];
  quickReplies?: { label: string; value: string }[];
  relatedCustomerId?: string;
  status?: 'saved' | 'cancelled' | 'pending' | 'info' | 'error';
}
