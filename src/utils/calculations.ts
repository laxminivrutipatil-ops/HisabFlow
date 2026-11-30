import type { Customer, Expense, PaymentMode, Product, SaleLineItem, StoreData, Transaction } from '../types/hisab.ts';

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

export function calculateSaleFigures(params: {
  quantity?: number;
  unitPrice?: number;
  explicitTotal?: number;
  amountReceived: number;
  previousBalance: number;
}): {
  totalAmount: number;
  amountPaid: number;
  pendingAmount: number;
  newBalance: number;
  paymentMode: PaymentMode;
} {
  let totalAmount = 0;
  if (
    typeof params.quantity === 'number' &&
    params.quantity > 0 &&
    typeof params.unitPrice === 'number' &&
    params.unitPrice > 0
  ) {
    totalAmount = roundCurrency(params.quantity * params.unitPrice);
  } else if (typeof params.explicitTotal === 'number' && params.explicitTotal > 0) {
    totalAmount = roundCurrency(params.explicitTotal);
  }

  const clampedPaid = Math.max(0, Math.min(totalAmount, roundCurrency(params.amountReceived)));
  const pendingAmount = roundCurrency(totalAmount - clampedPaid);
  const newBalance = roundCurrency(params.previousBalance + pendingAmount);

  let paymentMode: PaymentMode = 'credit';
  if (pendingAmount === 0 && totalAmount > 0) {
    paymentMode = 'cash';
  } else if (clampedPaid > 0 && pendingAmount > 0) {
    paymentMode = 'partial';
  }

  return {
    totalAmount,
    amountPaid: clampedPaid,
    pendingAmount,
    newBalance,
    paymentMode,
  };
}

export function resolveLineItemTotal(params: {
  quantity?: number;
  unitPrice?: number;
  explicitTotal?: number;
}): number {
  if (typeof params.explicitTotal === 'number' && params.explicitTotal > 0) {
    return roundCurrency(params.explicitTotal);
  }
  if (
    typeof params.quantity === 'number' &&
    params.quantity > 0 &&
    typeof params.unitPrice === 'number' &&
    params.unitPrice > 0
  ) {
    return roundCurrency(params.quantity * params.unitPrice);
  }
  return 0;
}

export function calculateMultiItemSaleFigures(params: {
  items: SaleLineItem[];
  amountReceived: number;
  previousBalance: number;
}): {
  items: SaleLineItem[];
  totalAmount: number;
  amountPaid: number;
  pendingAmount: number;
  newBalance: number;
  paymentMode: PaymentMode;
} {
  const normalizedItems: SaleLineItem[] = params.items.map((item) => {
    const computedTotal =
      typeof item.totalPrice === 'number' && item.totalPrice > 0
        ? roundCurrency(item.totalPrice)
        : resolveLineItemTotal({ quantity: item.quantity, unitPrice: item.unitPrice });
    return {
      ...item,
      totalPrice: computedTotal,
    };
  });

  const totalAmount = roundCurrency(
    normalizedItems.reduce((sum, item) => sum + Math.max(0, item.totalPrice), 0)
  );
  const clampedPaid = Math.max(0, Math.min(totalAmount, roundCurrency(params.amountReceived)));
  const pendingAmount = roundCurrency(totalAmount - clampedPaid);
  const newBalance = roundCurrency(params.previousBalance + pendingAmount);

  let paymentMode: PaymentMode = 'credit';
  if (pendingAmount === 0 && totalAmount > 0) {
    paymentMode = 'cash';
  } else if (clampedPaid > 0 && pendingAmount > 0) {
    paymentMode = 'partial';
  }

  return {
    items: normalizedItems,
    totalAmount,
    amountPaid: clampedPaid,
    pendingAmount,
    newBalance,
    paymentMode,
  };
}

export function calculatePaymentCollectionFigures(params: {
  amountReceived: number;
  previousBalance: number;
  paymentMode?: 'cash' | 'upi';
}): {
  amountPaid: number;
  creditDelta: number;
  newBalance: number;
  paymentMode: PaymentMode;
} {
  const amountPaid = Math.max(0, roundCurrency(params.amountReceived));
  const newBalance = roundCurrency(params.previousBalance - amountPaid);
  return {
    amountPaid,
    creditDelta: -amountPaid,
    newBalance,
    paymentMode: params.paymentMode || 'cash',
  };
}

export function isSameDay(isoDate: string, referenceDate: Date = new Date()): boolean {
  const d = new Date(isoDate);
  return (
    d.getFullYear() === referenceDate.getFullYear() &&
    d.getMonth() === referenceDate.getMonth() &&
    d.getDate() === referenceDate.getDate()
  );
}

export function isSameMonth(isoDate: string, referenceDate: Date = new Date()): boolean {
  const d = new Date(isoDate);
  return (
    d.getFullYear() === referenceDate.getFullYear() &&
    d.getMonth() === referenceDate.getMonth()
  );
}

export function isWithinLastDays(
  isoDate: string,
  days: number,
  referenceDate: Date = new Date()
): boolean {
  const d = new Date(isoDate);
  const start = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - (days - 1),
    0,
    0,
    0,
    0
  );
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    23,
    59,
    59,
    999
  );
  return d.getTime() >= start.getTime() && d.getTime() <= end.getTime();
}

export function computeReportsSummary(
  transactions: Transaction[],
  customers: Customer[],
  expenses: Expense[],
  products: Product[],
  period: 'daily' | 'weekly' | 'monthly',
  referenceDate: Date = new Date()
) {
  const inPeriod = (iso: string) =>
    period === 'daily'
      ? isSameDay(iso, referenceDate)
      : period === 'weekly'
      ? isWithinLastDays(iso, 7, referenceDate)
      : isSameMonth(iso, referenceDate);

  const periodTxns = transactions.filter((t) => inPeriod(t.createdAt));
  const periodExpenses = expenses.filter((e) => inPeriod(e.createdAt));

  const salesTxns = periodTxns.filter((t) => t.type === 'sale');
  const paymentTxns = periodTxns.filter((t) => t.type === 'payment');

  const totalSales = roundCurrency(salesTxns.reduce((sum, t) => sum + t.totalAmount, 0));
  const paymentsAtSale = roundCurrency(salesTxns.reduce((sum, t) => sum + t.amountPaid, 0));
  const khataCollections = roundCurrency(paymentTxns.reduce((sum, t) => sum + t.amountPaid, 0));
  const totalPaymentsReceived = roundCurrency(paymentsAtSale + khataCollections);
  const creditGiven = roundCurrency(salesTxns.reduce((sum, t) => sum + Math.max(0, t.creditAdded), 0));
  const totalExpenses = roundCurrency(periodExpenses.reduce((sum, e) => sum + e.amount, 0));

  const outstandingBalances = roundCurrency(
    customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0)
  );

  // Careful gross profit check: only compute if EVERY sale txn in period links to a product with costPrice and valid quantity
  let canComputeExactGrossProfit = salesTxns.length > 0;
  let totalCostOfGoods = 0;

  for (const txn of salesTxns) {
    if (txn.items && txn.items.length > 0) {
      for (const item of txn.items) {
        if (!item.productId || !item.quantity || item.quantity <= 0) {
          canComputeExactGrossProfit = false;
          break;
        }
        const prod = products.find((p) => p.id === item.productId);
        if (!prod || typeof prod.costPrice !== 'number' || prod.costPrice <= 0) {
          canComputeExactGrossProfit = false;
          break;
        }
        totalCostOfGoods += prod.costPrice * item.quantity;
      }
      if (!canComputeExactGrossProfit) break;
    } else {
      if (!txn.productId || !txn.quantity || txn.quantity <= 0) {
        canComputeExactGrossProfit = false;
        break;
      }
      const prod = products.find((p) => p.id === txn.productId);
      if (!prod || typeof prod.costPrice !== 'number' || prod.costPrice <= 0) {
        canComputeExactGrossProfit = false;
        break;
      }
      totalCostOfGoods += prod.costPrice * txn.quantity;
    }
  }

  const estimatedGrossProfit = canComputeExactGrossProfit
    ? roundCurrency(totalSales - totalCostOfGoods)
    : null;

  return {
    totalSales,
    paymentsAtSale,
    khataCollections,
    totalPaymentsReceived,
    creditGiven,
    outstandingBalances,
    totalExpenses,
    salesCount: salesTxns.length,
    paymentCollectionCount: paymentTxns.length,
    expenseCount: periodExpenses.length,
    canComputeExactGrossProfit,
    estimatedGrossProfit,
    netProfitAfterExpenses:
      estimatedGrossProfit !== null ? roundCurrency(estimatedGrossProfit - totalExpenses) : null,
  };
}

export function createInitialSeedData(): StoreData {
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3600 * 1000).toISOString();

  const customers: Customer[] = [
    {
      id: 'cust-rahul',
      name: 'Rahul',
      phone: '9845011223',
      notes: 'Regular grocery customer',
      balance: 450,
      createdAt: daysAgo(18),
      updatedAt: daysAgo(2),
    },
    {
      id: 'cust-priya',
      name: 'Priya',
      phone: '9880122334',
      notes: 'Monthly staples account',
      balance: 0,
      createdAt: daysAgo(15),
      updatedAt: hoursAgo(5),
    },
    {
      id: 'cust-suresh-g',
      name: 'Suresh Gowda',
      phone: '9741033445',
      notes: 'Bakery & milk daily',
      balance: 320,
      createdAt: daysAgo(12),
      updatedAt: daysAgo(1),
    },
    {
      id: 'cust-suresh-n',
      name: 'Suresh Nair',
      phone: '9900244556',
      notes: 'Tea stall owner',
      balance: 780,
      createdAt: daysAgo(10),
      updatedAt: daysAgo(1),
    },
    {
      id: 'cust-lakshmi',
      name: 'Lakshmi Devi',
      phone: '9448055667',
      notes: 'Pays weekly on Sundays',
      balance: 240,
      createdAt: daysAgo(8),
      updatedAt: daysAgo(3),
    },
  ];

  const products: Product[] = [
    {
      id: 'prod-rice',
      name: 'Sona Masoori Rice',
      kannadaName: 'ಅಕ್ಕಿ (Akki)',
      category: 'Grains & Staples',
      unit: 'kg',
      sellingPrice: 60,
      costPrice: 52,
      stock: 85,
      lowStockThreshold: 15,
      updatedAt: daysAgo(3),
    },
    {
      id: 'prod-sugar',
      name: 'Sugar',
      kannadaName: 'ಸಕ್ಕರೆ (Sakkare)',
      category: 'Grains & Staples',
      unit: 'kg',
      sellingPrice: 45,
      costPrice: 39,
      stock: 42,
      lowStockThreshold: 10,
      updatedAt: daysAgo(4),
    },
    {
      id: 'prod-toor-dal',
      name: 'Toor Dal',
      kannadaName: 'ತೊಗರಿ ಬೇಳೆ (Togari Bele)',
      category: 'Pulses',
      unit: 'kg',
      sellingPrice: 150,
      costPrice: 132,
      stock: 28,
      lowStockThreshold: 8,
      updatedAt: daysAgo(2),
    },
    {
      id: 'prod-oil',
      name: 'Sunflower Oil',
      kannadaName: 'ಅಡುಗೆ ಎಣ್ಣೆ (Enne)',
      category: 'Cooking Essentials',
      unit: 'L',
      sellingPrice: 145,
      costPrice: 130,
      stock: 24,
      lowStockThreshold: 6,
      updatedAt: daysAgo(1),
    },
    {
      id: 'prod-milk',
      name: 'Nandini Milk',
      kannadaName: 'ಹಾಲು (Haalu)',
      category: 'Dairy',
      unit: 'pkt',
      sellingPrice: 24,
      costPrice: 22,
      stock: 36,
      lowStockThreshold: 10,
      updatedAt: hoursAgo(6),
    },
    {
      id: 'prod-bread',
      name: 'Milk Bread',
      kannadaName: 'ಬ್ರೆಡ್ (Bread)',
      category: 'Bakery',
      unit: 'pkt',
      sellingPrice: 40,
      stock: 12,
      lowStockThreshold: 5,
      updatedAt: hoursAgo(5),
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'txn-seed-1',
      idempotencyKey: 'seed-txn-1',
      type: 'sale',
      customerId: 'cust-priya',
      customerName: 'Priya',
      productId: 'prod-oil',
      productName: 'Sunflower Oil',
      quantity: 2,
      unit: 'L',
      unitPrice: 145,
      totalAmount: 290,
      amountPaid: 290,
      creditAdded: 0,
      previousBalance: 0,
      newBalance: 0,
      paymentMode: 'upi',
      source: 'manual',
      notes: 'Sample morning sale',
      createdAt: hoursAgo(4),
    },
    {
      id: 'txn-seed-2',
      idempotencyKey: 'seed-txn-2',
      type: 'sale',
      customerId: 'cust-rahul',
      customerName: 'Rahul',
      productId: 'prod-toor-dal',
      productName: 'Toor Dal',
      quantity: 3,
      unit: 'kg',
      unitPrice: 150,
      totalAmount: 450,
      amountPaid: 0,
      creditAdded: 450,
      previousBalance: 0,
      newBalance: 450,
      paymentMode: 'credit',
      source: 'manual',
      notes: 'Sample previous khata entry',
      createdAt: daysAgo(2),
    },
    {
      id: 'txn-seed-3',
      idempotencyKey: 'seed-txn-3',
      type: 'payment',
      customerId: 'cust-suresh-g',
      customerName: 'Suresh Gowda',
      totalAmount: 0,
      amountPaid: 200,
      creditAdded: -200,
      previousBalance: 520,
      newBalance: 320,
      paymentMode: 'cash',
      source: 'manual',
      notes: 'Sample old khata collection',
      createdAt: hoursAgo(2),
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp-seed-1',
      idempotencyKey: 'seed-exp-1',
      title: 'Morning Milk & Bread Delivery Tempo',
      category: 'Transport',
      amount: 150,
      paymentMode: 'cash',
      source: 'manual',
      notes: 'Sample daily transport',
      createdAt: hoursAgo(5),
    },
    {
      id: 'exp-seed-2',
      idempotencyKey: 'seed-exp-2',
      title: 'BESCOM Shop Electricity Bill',
      category: 'Electricity',
      amount: 1240,
      paymentMode: 'upi',
      source: 'manual',
      notes: 'Sample monthly utility bill',
      createdAt: daysAgo(4),
    },
  ];

  return {
    shopName: 'Sri Lakshmi Kirana & General Store',
    shopType: 'Kirana & General Provision Store',
    customers,
    products,
    transactions,
    expenses,
    processedKeys: ['seed-txn-1', 'seed-txn-2', 'seed-txn-3', 'seed-exp-1', 'seed-exp-2'],
  };
}
