import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Mic,
  Package,
  TrendingUp,
  Users,
  Wallet,
  Receipt,
} from 'lucide-react';
import { StoreData } from '../types/hisab.ts';
import { computeReportsSummary, formatINR } from '../utils/calculations.ts';

interface DashboardViewProps {
  store: StoreData;
  onOpenVoiceAssistant: () => void;
  onOpenCustomerKhata: (customerId: string) => void;
  onNavigateSection: (section: 'customers' | 'products' | 'transactions' | 'expenses' | 'reports') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  store,
  onOpenVoiceAssistant,
  onOpenCustomerKhata,
  onNavigateSection,
}) => {
  const summary = useMemo(
    () => computeReportsSummary(
      store.transactions,
      store.customers,
      store.expenses,
      store.products,
      'daily'
    ),
    [store]
  );

  const pendingCustomers = useMemo(
    () => [...store.customers]
      .filter((customer) => customer.balance > 0)
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 4),
    [store.customers]
  );

  const lowStock = useMemo(
    () => store.products
      .filter((product) => product.stock <= product.lowStockThreshold)
      .slice(0, 4),
    [store.products]
  );

  const recentTransactions = useMemo(
    () => store.transactions.slice(0, 5),
    [store.transactions]
  );

  const stats = [
    {
      label: "Today's sales",
      value: formatINR(summary.totalSales),
      note: `${summary.salesCount} bills recorded`,
      icon: TrendingUp,
      tone: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Money collected',
      value: formatINR(summary.totalPaymentsReceived),
      note: 'Cash received today',
      icon: Wallet,
      tone: 'text-sky-700 bg-sky-50',
    },
    {
      label: 'Pending khata',
      value: formatINR(summary.outstandingBalances),
      note: `${store.customers.filter((c) => c.balance > 0).length} customers have dues`,
      icon: Users,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      label: "Today's expenses",
      value: formatINR(summary.totalExpenses),
      note: 'Expenses recorded today',
      icon: Receipt,
      tone: 'text-rose-700 bg-rose-50',
    },
  ];

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#123d32] via-[#185342] to-[#276b52] px-5 py-6 sm:px-7 sm:py-7 text-white shadow-sm">
        <div className="pointer-events-none absolute -right-8 -top-16 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-2 -top-10 h-48 w-48 rounded-full border border-white/10" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-100/80">Your shop at a glance</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{store.shopName}</h2>
            <p className="mt-2 text-sm text-emerald-50/85">
              {store.shopType} <span className="mx-1.5 text-emerald-200/60">·</span>
              Keep sales, khata and stock in one simple place.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenVoiceAssistant}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-emerald-900 shadow-sm transition hover:bg-emerald-50 focus:outline-none focus:ring-2 focus:ring-white/70 cursor-pointer"
          >
            <Mic className="h-4 w-4" />
            Record with voice
          </button>
        </div>
      </section>

      <section aria-label="Today's business summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <article key={stat.label} className="rounded-xl border border-white/80 bg-white/90 p-4 shadow-sm backdrop-blur-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono-num">{stat.value}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{stat.note}</p>
                </div>
                <span className={`rounded-xl p-2.5 ${stat.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <article className="overflow-hidden rounded-xl border border-white/80 bg-white/90 shadow-sm backdrop-blur-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Recent activity</h3>
              <p className="mt-0.5 text-xs text-slate-500">Your latest sales and khata payments</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('transactions')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              View ledger <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <Receipt className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-700">No activity yet</p>
              <p className="mt-1 text-xs text-slate-500">Your recorded sales and payments will appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentTransactions.map((txn) => (
                <div key={txn.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{txn.customerName || 'Walk-in customer'}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {txn.type === 'payment'
                        ? 'Khata payment'
                        : txn.items?.length
                          ? txn.items.map((item) => item.productName).join(', ')
                          : txn.productName || 'Sale'}
                      <span className="mx-1.5">·</span>
                      {new Date(txn.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold text-slate-900 font-mono-num">{formatINR(txn.type === 'payment' ? txn.amountPaid : txn.totalAmount)}</p>
                    <p className={`mt-0.5 text-[11px] font-medium ${txn.type === 'payment' ? 'text-sky-700' : 'text-emerald-700'}`}>
                      {txn.type === 'payment' ? 'Payment received' : 'Sale'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <div className="space-y-5">
          <article className="rounded-xl border border-white/80 bg-white/90 p-5 shadow-sm backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-amber-50 p-2 text-amber-700"><Users className="h-4 w-4" /></span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Customers to follow up</h3>
                  <p className="text-[11px] text-slate-500">Highest pending balances</p>
                </div>
              </div>
              <button type="button" onClick={() => onNavigateSection('customers')} className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer">All</button>
            </div>
            {pendingCustomers.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No pending khata balances. All clear!</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {pendingCustomers.map((customer) => (
                  <button key={customer.id} type="button" onClick={() => onOpenCustomerKhata(customer.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-amber-50/60 cursor-pointer rounded-md px-1">
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-slate-800">{customer.name}</span>
                      <span className="block text-[11px] text-slate-500">{customer.phone || 'View khata'}</span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-amber-700 font-mono-num">{formatINR(customer.balance)}</span>
                  </button>
                ))}
              </div>
            )}
          </article>

          <article className="rounded-xl border border-white/80 bg-white/90 p-5 shadow-sm backdrop-blur-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-rose-50 p-2 text-rose-700"><Package className="h-4 w-4" /></span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Stock reminders</h3>
                  <p className="text-[11px] text-slate-500">Products running low</p>
                </div>
              </div>
              <button type="button" onClick={() => onNavigateSection('products')} className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer">Manage</button>
            </div>
            {lowStock.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No low-stock reminders right now.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {lowStock.map((product) => (
                  <div key={product.id} className="flex items-center justify-between gap-3 rounded-lg bg-rose-50/70 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-slate-700">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                      <span className="truncate">{product.name}</span>
                    </span>
                    <span className="shrink-0 text-xs font-bold text-rose-700">{product.stock} {product.unit} left</span>
                  </div>
                ))}
              </div>
            )}
          </article>
        </div>
      </section>
    </div>
  );
};
