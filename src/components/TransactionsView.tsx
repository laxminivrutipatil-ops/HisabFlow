import React, { useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { StoreData, Transaction } from '../types/hisab.ts';
import { calculateSaleFigures, formatINR } from '../utils/calculations.ts';
import { saveTransaction } from '../services/api.ts';

interface TransactionsViewProps {
  store: StoreData;
  onStoreUpdate: (nextStore: StoreData) => void;
  onOpenCustomerKhata: (customerId: string) => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  store,
  onStoreUpdate,
  onOpenCustomerKhata,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sale' | 'payment'>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'month' | 'custom'>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [explicitTotal, setExplicitTotal] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi'>('cash');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saleAttemptKeyRef = useRef<string | null>(null);

  const filteredTxns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const monthKey = todayKey.slice(0, 7);

    return store.transactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;

      if (customerFilter !== 'all') {
        if (customerFilter === 'walkin') {
          if (t.customerId || t.customerName.toLowerCase() !== 'walk-in customer') return false;
        } else if (t.customerId !== customerFilter) {
          return false;
        }
      }

      if (dateFilter !== 'all') {
        const dt = new Date(t.createdAt);
        const txnKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
          dt.getDate()
        ).padStart(2, '0')}`;
        if (dateFilter === 'today' && txnKey !== todayKey) return false;
        if (dateFilter === 'month' && !txnKey.startsWith(monthKey)) return false;
        if (dateFilter === 'custom' && customDate && txnKey !== customDate) return false;
      }

      if (!q) return true;
      return (
        t.customerName.toLowerCase().includes(q) ||
        (t.productName && t.productName.toLowerCase().includes(q)) ||
        (t.rawInput && t.rawInput.toLowerCase().includes(q))
      );
    });
  }, [store.transactions, search, typeFilter, customerFilter, dateFilter, customDate]);

  const selectedProduct = store.products.find((p) => p.id === productId);
  const selectedCustomer = store.customers.find((c) => c.id === customerId);

  const computedTotal = useMemo(() => {
    if (explicitTotal.trim() !== '') {
      const n = Number(explicitTotal);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    if (selectedProduct && Number(quantity) > 0) {
      return selectedProduct.sellingPrice * Number(quantity);
    }
    return 0;
  }, [explicitTotal, selectedProduct, quantity]);

  const previewCalc = useMemo(() => {
    return calculateSaleFigures({
      explicitTotal: computedTotal,
      amountReceived: Number(amountPaid) || 0,
      previousBalance: selectedCustomer ? selectedCustomer.balance : 0,
    });
  }, [computedTotal, amountPaid, selectedCustomer]);

  const handleManualSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (computedTotal <= 0) {
      setError('Select a product & quantity or enter a valid total amount.');
      return;
    }
    if (previewCalc.pendingAmount > 0 && !selectedCustomer && !walkInName.trim()) {
      setError('Please select or enter a customer name for khata credit.');
      return;
    }
    if (!saleAttemptKeyRef.current) {
      saleAttemptKeyRef.current = `manual-sale-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await saveTransaction({
        idempotencyKey: saleAttemptKeyRef.current,
        type: 'sale',
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name || walkInName.trim() || 'Walk-in Customer',
        isWalkIn: !selectedCustomer && !walkInName.trim(),
        productId: selectedProduct?.id,
        productName: selectedProduct?.name,
        quantity: selectedProduct ? Number(quantity) || 1 : undefined,
        unit: selectedProduct?.unit,
        unitPrice: selectedProduct?.sellingPrice,
        explicitTotal: computedTotal,
        totalAmount: computedTotal,
        amountPaid: Number(amountPaid) || 0,
        paymentMode,
        source: 'manual',
      });
      onStoreUpdate(res.store);
      saleAttemptKeyRef.current = null;
      setShowManualModal(false);
      setExplicitTotal('');
      setAmountPaid('');
      setWalkInName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs font-medium text-slate-500">
          Immutable transaction ledger · {store.transactions.length} recorded entries
        </div>
        <button
          type="button"
          onClick={() => {
            saleAttemptKeyRef.current = null;
            setError(null);
            setShowManualModal(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Manual Sale</span>
        </button>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by customer, item, or voice note..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-emerald-700"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              aria-label="Filter by customer"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">All Customers</option>
              <option value="walkin">Walk-in Customer</option>
              {store.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | 'month' | 'custom')}
              aria-label="Filter by date"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="month">This Month</option>
              <option value="custom">Specific Date</option>
            </select>

            {dateFilter === 'custom' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
              />
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'sale', 'payment'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    typeFilter === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'all' ? 'All Entries' : t === 'sale' ? 'Sales Only' : 'Khata Payments'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredTxns.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No transactions match your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Date & Time</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Details</th>
                  <th className="py-3 px-4 font-medium text-right">Bill Total</th>
                  <th className="py-3 px-4 font-medium text-right">Paid</th>
                  <th className="py-3 px-4 font-medium text-right">Khata Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTxns.map((txn) => (
                  <tr
                    key={txn.id}
                    onClick={() => setSelectedTxn(txn)}
                    className="hover:bg-slate-50/70 cursor-pointer"
                  >
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap font-mono-num">
                      {new Date(txn.createdAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4">
                      {txn.customerId ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCustomerKhata(txn.customerId!);
                          }}
                          className="font-semibold text-slate-900 hover:text-emerald-700 cursor-pointer text-left"
                        >
                          {txn.customerName}
                        </button>
                      ) : (
                        <span className="font-medium text-slate-700">{txn.customerName}</span>
                      )}
                      <div className="text-xs text-slate-500">
                        {txn.source === 'voice' ? 'Voice' : 'Manual'} · {txn.paymentMode.toUpperCase()}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">
                        {txn.type === 'payment'
                          ? 'Old Khata Payment Collection'
                          : txn.items && txn.items.length > 1
                          ? txn.items
                              .map(
                                (it) =>
                                  `${it.productName}${it.quantity ? ` × ${it.quantity}${it.unit ? ` ${it.unit}` : ''}` : ''} (${formatINR(it.totalPrice)})`
                              )
                              .join(', ')
                          : txn.productName
                          ? txn.quantity
                            ? `${txn.quantity} ${txn.unit || ''} ${txn.productName}`
                            : txn.productName
                          : 'Sale'}
                      </div>
                      {txn.rawInput && (
                        <div className="text-xs text-slate-500 truncate max-w-xs">
                          “{txn.rawInput}”
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                      {txn.type === 'sale' ? formatINR(txn.totalAmount) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-medium text-emerald-700">
                      {formatINR(txn.amountPaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">
                      {txn.creditAdded > 0 ? (
                        <span className="text-amber-700">+{formatINR(txn.creditAdded)}</span>
                      ) : txn.creditAdded < 0 ? (
                        <span className="text-emerald-700">{formatINR(txn.creditAdded)}</span>
                      ) : (
                        <span className="text-slate-400">₹0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-semibold text-slate-900">Record Manual Sale</h3>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualSale} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Existing Customer (optional for cash walk-in)
                </label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">Walk-in / New Customer</option>
                  {store.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Bal: {formatINR(c.balance)})
                    </option>
                  ))}
                </select>
              </div>

              {!customerId && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Or New Customer Name
                  </label>
                  <input
                    type="text"
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder="Leave blank for Walk-in Customer"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product</label>
                  <select
                    value={productId}
                    onChange={(e) => setProductId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">Custom Amount</option>
                    {store.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatINR(p.sellingPrice)}/{p.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Total Bill (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={explicitTotal !== '' ? explicitTotal : computedTotal || ''}
                    onChange={(e) => setExplicitTotal(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount Paid (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(e.target.value)}
                    placeholder="0 for full khata"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'upi')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                </select>
              </div>

              {computedTotal > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total</span>
                    <span className="font-mono-num font-semibold">
                      {formatINR(previewCalc.totalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Paid Now</span>
                    <span className="font-mono-num text-emerald-700 font-semibold">
                      {formatINR(previewCalc.amountPaid)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Pending Added to Khata</span>
                    <span className="font-mono-num text-amber-700 font-semibold">
                      {formatINR(previewCalc.pendingAmount)}
                    </span>
                  </div>
                </div>
              )}

              {error && <p className="text-xs text-red-700">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Sale'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transaction Details Modal */}
      {selectedTxn && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {selectedTxn.type === 'payment' ? 'Khata Payment Details' : 'Sale Transaction Details'}
                </h3>
                <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                  {new Date(selectedTxn.createdAt).toLocaleString('en-IN')} · {selectedTxn.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTxn(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close transaction details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer</span>
                <span className="font-semibold text-slate-900">{selectedTxn.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Source & Mode</span>
                <span className="text-slate-800">
                  {selectedTxn.source === 'voice' ? 'Voice Assistant' : 'Manual'} ·{' '}
                  {selectedTxn.paymentMode.toUpperCase()}
                </span>
              </div>

              {selectedTxn.type === 'sale' && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">Itemized Breakdown</div>
                  {selectedTxn.items && selectedTxn.items.length > 0 ? (
                    selectedTxn.items.map((it, idx) => (
                      <div key={`${it.productName}-${idx}`} className="flex justify-between text-xs text-slate-800">
                        <span>
                          {it.productName}
                          {it.quantity ? ` (${it.quantity} ${it.unit || ''})` : ''}
                          {it.unitPrice ? ` × ${formatINR(it.unitPrice)}` : ''}
                        </span>
                        <span className="font-mono-num font-medium">{formatINR(it.totalPrice)}</span>
                      </div>
                    ))
                  ) : (
                    <div className="flex justify-between text-xs text-slate-800">
                      <span>
                        {selectedTxn.productName || 'Sale'}
                        {selectedTxn.quantity
                          ? ` (${selectedTxn.quantity} ${selectedTxn.unit || ''})`
                          : ''}
                      </span>
                      <span className="font-mono-num font-medium">
                        {formatINR(selectedTxn.totalAmount)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                {selectedTxn.type === 'sale' && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Bill Total</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {formatINR(selectedTxn.totalAmount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Amount Paid</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatINR(selectedTxn.amountPaid)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Khata Change</span>
                  <span className="font-mono-num font-semibold text-amber-700">
                    {selectedTxn.creditAdded > 0
                      ? `+${formatINR(selectedTxn.creditAdded)}`
                      : formatINR(selectedTxn.creditAdded)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer Balance</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatINR(selectedTxn.previousBalance)} → {formatINR(selectedTxn.newBalance)}
                  </span>
                </div>
              </div>

              {selectedTxn.rawInput && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-500 mb-1">Original Transcript / Input</div>
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-700">
                    “{selectedTxn.rawInput}”
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {selectedTxn.customerId && (
                <button
                  type="button"
                  onClick={() => {
                    const cid = selectedTxn.customerId!;
                    setSelectedTxn(null);
                    onOpenCustomerKhata(cid);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Open Customer Khata
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedTxn(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
