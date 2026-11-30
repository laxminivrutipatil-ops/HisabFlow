import React, { useMemo, useState } from 'react';
import { StoreData } from '../types/hisab.ts';
import { computeReportsSummary, formatINR } from '../utils/calculations.ts';

interface ReportsViewProps {
  store: StoreData;
  onOpenCustomerKhata: (customerId: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ store, onOpenCustomerKhata }) => {
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');

  const summary = useMemo(
    () =>
      computeReportsSummary(
        store.transactions,
        store.customers,
        store.expenses,
        store.products,
        period
      ),
    [store, period]
  );

  const topDebtors = useMemo(
    () =>
      [...store.customers]
        .filter((c) => c.balance > 0)
        .sort((a, b) => b.balance - a.balance),
    [store.customers]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs font-medium text-slate-500">
          {period === 'daily'
            ? `Summary for Today (${new Date().toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })})`
            : `Summary for ${new Date().toLocaleDateString('en-IN', {
                month: 'long',
                year: 'numeric',
              })}`}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setPeriod('daily')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              period === 'daily'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daily (Today)
          </button>
          <button
            type="button"
            onClick={() => setPeriod('monthly')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              period === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly
          </button>
        </div>
      </div>

      {/* Key Financial Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Sales</div>
          <div className="mt-1.5 text-3xl font-semibold text-slate-900 font-mono-num">
            {formatINR(summary.totalSales)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {summary.salesCount} sale bill{summary.salesCount === 1 ? '' : 's'} · Excludes old khata
            collections
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Payments Received</div>
          <div className="mt-1.5 text-3xl font-semibold text-emerald-700 font-mono-num">
            {formatINR(summary.totalPaymentsReceived)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            At sale: {formatINR(summary.paymentsAtSale)} · Khata collections:{' '}
            {formatINR(summary.khataCollections)} ({summary.paymentCollectionCount})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Credit Given in Period</div>
          <div className="mt-1.5 text-3xl font-semibold text-amber-700 font-mono-num">
            {formatINR(summary.creditGiven)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Unpaid portion of {period === 'daily' ? "today's" : "this month's"} sales added to
            khata
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Total Outstanding Customer Balances
          </div>
          <div className="mt-1.5 text-3xl font-semibold text-amber-700 font-mono-num">
            {formatINR(summary.outstandingBalances)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            All-time pending credit across {topDebtors.length} customer
            {topDebtors.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Recorded Expenses</div>
          <div className="mt-1.5 text-3xl font-semibold text-red-700 font-mono-num">
            {formatINR(summary.totalExpenses)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {summary.expenseCount} expense{summary.expenseCount === 1 ? '' : 's'} recorded in this
            period
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Gross Profit Accuracy Check</div>
          {summary.canComputeExactGrossProfit && summary.estimatedGrossProfit !== null ? (
            <>
              <div className="mt-1.5 text-3xl font-semibold text-emerald-700 font-mono-num">
                {formatINR(summary.estimatedGrossProfit)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                Gross margin across sales with recorded product cost prices (before expenses).
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-lg font-semibold text-slate-700">Not Claimed</div>
              <div className="mt-2 text-xs text-slate-500 leading-relaxed">
                Exact profit is only calculated when every sale in the period has a linked product
                quantity and cost price.
              </div>
            </>
          )}
        </div>
      </div>

      {/* Outstanding Balances Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Outstanding Khata by Customer</h3>
          <span className="text-xs text-slate-500">Sorted highest balance first</span>
        </div>
        {topDebtors.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            All customer accounts are currently settled (₹0 pending).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Customer</th>
                  <th className="py-2.5 px-4 font-medium">Phone</th>
                  <th className="py-2.5 px-4 font-medium text-right">Pending Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topDebtors.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenCustomerKhata(c.id)}
                        className="font-semibold text-slate-900 hover:text-emerald-700 cursor-pointer text-left"
                      >
                        {c.name}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 font-mono-num">
                      {c.phone || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-amber-700">
                      {formatINR(c.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
