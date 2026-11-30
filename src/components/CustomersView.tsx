import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Edit2, Eye, Plus, Search, UserPlus, Wallet, X, Trash2 } from 'lucide-react';
import { Customer, StoreData } from '../types/hisab.ts';
import { formatINR } from '../utils/calculations.ts';
import { createCustomer, deleteCustomer, saveTransaction, updateCustomer } from '../services/api.ts';

interface CustomersViewProps {
  store: StoreData;
  selectedCustomerId: string | null;
  onSelectCustomer: (id: string | null) => void;
  onStoreUpdate: (nextStore: StoreData) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  store,
  selectedCustomerId,
  onSelectCustomer,
  onStoreUpdate,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'settled'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [openingBalInput, setOpeningBalInput] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Payment against khata
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi'>('cash');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [customerDemoPreview, setCustomerDemoPreview] = useState(false);
  const paymentAttemptKeyRef = useRef<string | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.customers.filter((c) => {
      const matchesSearch =
        !q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (filter === 'pending') return c.balance > 0;
      if (filter === 'settled') return c.balance <= 0;
      return true;
    });
  }, [store.customers, search, filter]);

  const totalOutstanding = useMemo(
    () => store.customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0),
    [store.customers]
  );

  const activeCustomer = useMemo(
    () => store.customers.find((c) => c.id === selectedCustomerId) || null,
    [store.customers, selectedCustomerId]
  );

  const activeCustomerTxns = useMemo(() => {
    if (!activeCustomer) return [];
    return store.transactions.filter((t) => t.customerId === activeCustomer.id);
  }, [store.transactions, activeCustomer]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setNameInput('');
    setPhoneInput('');
    setNotesInput('');
    setOpeningBalInput('0');
    setFormError(null);
    setShowAddForm(true);
  };

  const openEditModal = (cust: Customer) => {
    setEditingCustomer(cust);
    setNameInput(cust.name);
    setPhoneInput(cust.phone);
    setNotesInput(cust.notes || '');
    setOpeningBalInput(String(cust.balance));
    setFormError(null);
    setShowAddForm(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingCustomer) {
        const res = await updateCustomer(editingCustomer.id, {
          name: nameInput.trim(),
          phone: phoneInput.trim(),
          notes: notesInput.trim(),
        });
        onStoreUpdate(res.store);
      } else {
        const res = await createCustomer({
          name: nameInput.trim(),
          phone: phoneInput.trim(),
          notes: notesInput.trim(),
          balance: Number(openingBalInput) || 0,
        });
        onStoreUpdate(res.store);
      }
      setShowAddForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCustomer = async (customer: Customer) => {
    const confirmed = window.confirm(`Delete ${customer.name}'s customer account? Historical transactions will remain in the ledger, but this customer will be removed from active khata accounts.`);
    if (!confirmed) return;
    try {
      const result = await deleteCustomer(customer.id);
      onStoreUpdate(result.store);
      if (selectedCustomerId === customer.id) onSelectCustomer(null);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not delete customer.');
    }
  };

  const handleRecordKhataPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || isRecordingPayment) return;
    const amt = Number(paymentAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPaymentError('Enter a valid payment amount greater than zero.');
      return;
    }
    if (!paymentAttemptKeyRef.current) {
      paymentAttemptKeyRef.current = `khata-pay-${activeCustomer.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }
    setIsRecordingPayment(true);
    setPaymentError(null);
    try {
      const res = await saveTransaction({
        idempotencyKey: paymentAttemptKeyRef.current,
        type: 'payment',
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        amountPaid: amt,
        paymentMode,
        notes: paymentNote.trim() || undefined,
        source: 'manual',
      });
      onStoreUpdate(res.store);
      paymentAttemptKeyRef.current = null;
      setPaymentAmount('');
      setPaymentNote('');
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setIsRecordingPayment(false);
    }
  };

  // Detailed Customer Khata View
  if (activeCustomer) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setCustomerDemoPreview(false);
              onSelectCustomer(null);
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to All Customers</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCustomerDemoPreview((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                customerDemoPreview
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {customerDemoPreview ? 'Exit Customer View Demo' : 'Preview Customer View (Demo)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => openEditModal(activeCustomer)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Edit Customer</span>
            </button>
          </div>
        </div>

        {customerDemoPreview && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
            <span className="font-semibold">Prototype Customer Portal Demonstration:</span> This
            read-only statement shows only {activeCustomer.name}'s khata. Multi-user customer login
            and account separation are not enabled in this single-shopkeeper browser prototype.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Summary + Payment Card */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Customer Khata Account</div>
              <h2 className="mt-1 text-xl font-semibold text-slate-900">{activeCustomer.name}</h2>
              <div className="mt-1 text-xs text-slate-500">
                {activeCustomer.phone || 'No phone saved'}
                {activeCustomer.notes ? ` · ${activeCustomer.notes}` : ''}
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100">
                <div className="text-xs text-slate-500">Current Pending Balance</div>
                <div
                  className={`mt-1 text-3xl font-semibold font-mono-num ${
                    activeCustomer.balance > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatINR(activeCustomer.balance)}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {activeCustomer.balance > 0
                    ? 'Pending udhari to collect'
                    : activeCustomer.balance < 0
                    ? 'Advance credit with shop'
                    : 'Account settled'}
                </div>
              </div>
            </div>

            {!customerDemoPreview && (
              <form
                onSubmit={handleRecordKhataPayment}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-semibold text-slate-900">Record Khata Payment</h3>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Amount Received (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={paymentAmount}
                    onChange={(e) => {
                      paymentAttemptKeyRef.current = null;
                      setPaymentAmount(e.target.value);
                    }}
                    placeholder={
                      activeCustomer.balance > 0 ? String(activeCustomer.balance) : 'e.g. 200'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num focus:outline-none focus:border-emerald-700"
                  />
                </div>

                {activeCustomer.balance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      paymentAttemptKeyRef.current = null;
                      setPaymentAmount(String(activeCustomer.balance));
                    }}
                    className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    Fill full pending balance ({formatINR(activeCustomer.balance)})
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Mode</label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'upi')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Note</label>
                    <input
                      type="text"
                      value={paymentNote}
                      onChange={(e) => setPaymentNote(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {paymentError && <p className="text-xs text-red-700">{paymentError}</p>}

                <button
                  type="submit"
                  disabled={isRecordingPayment}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isRecordingPayment ? 'Saving...' : 'Save Payment'}
                </button>
              </form>
            )}
          </div>

          {/* Ledger Table */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Khata Ledger History</h3>
              <span className="text-xs text-slate-500">
                {activeCustomerTxns.length} entr{activeCustomerTxns.length === 1 ? 'y' : 'ies'}
              </span>
            </div>

            {activeCustomerTxns.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No transactions recorded for {activeCustomer.name} yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Date & Time</th>
                      <th className="py-2.5 px-4 font-medium">Entry</th>
                      <th className="py-2.5 px-4 font-medium text-right">Bill Total</th>
                      <th className="py-2.5 px-4 font-medium text-right">Paid</th>
                      <th className="py-2.5 px-4 font-medium text-right">Khata Change</th>
                      <th className="py-2.5 px-4 font-medium text-right">Balance After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeCustomerTxns.map((txn) => (
                      <tr key={txn.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap font-mono-num">
                          {new Date(txn.createdAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {txn.type === 'payment'
                              ? 'Khata Payment Received'
                              : txn.items && txn.items.length > 1
                              ? txn.items
                                  .map(
                                    (it) =>
                                      `${it.productName}${it.quantity ? ` × ${it.quantity}${it.unit ? ` ${it.unit}` : ''}` : ''} (${formatINR(it.totalPrice)})`
                                  )
                                  .join(', ')
                              : txn.productName
                              ? txn.quantity
                                ? `${txn.quantity} ${
                                    txn.unit === 'pkt'
                                      ? txn.quantity === 1
                                        ? 'packet'
                                        : 'packets'
                                      : txn.unit || ''
                                  } ${txn.productName}${
                                    txn.unitPrice ? ` (${formatINR(txn.unitPrice)} each)` : ''
                                  }`.replace(/\s+/g, ' ')
                                : txn.productName
                              : 'Sale'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {txn.paymentMode.toUpperCase()} · {txn.source === 'voice' ? 'Voice' : 'Manual'}
                            {txn.notes ? ` · ${txn.notes}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                          {txn.type === 'sale' ? formatINR(txn.totalAmount) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-emerald-700 font-medium">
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
                        <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                          {formatINR(txn.newBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Main Customer Directory
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-slate-500">
            {store.customers.length} customers · Total Pending Credit:{' '}
            <span className="font-mono-num font-semibold text-amber-700">
              {formatINR(totalOutstanding)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Customer</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer by name or phone..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-emerald-700"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(['all', 'pending', 'settled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'all' ? 'All Customers' : tab === 'pending' ? 'Pending Credit' : 'Settled'}
            </button>
          ))}
        </div>
      </div>

      {/* Customer Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-500">No customers match your filter.</p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Customer</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Phone</th>
                  <th className="py-3 px-4 font-medium text-right">Pending Khata</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((cust) => (
                  <tr key={cust.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onSelectCustomer(cust.id)}
                        className="font-semibold text-slate-900 hover:text-emerald-700 text-left cursor-pointer"
                      >
                        {cust.name}
                      </button>
                      {cust.notes && <div className="text-xs text-slate-500">{cust.notes}</div>}
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-mono-num text-xs">
                      {cust.phone || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">
                      <span className={cust.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        {formatINR(cust.balance)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectCustomer(cust.id)}
                          className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                        >
                          Open Khata
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(cust)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          aria-label={`Edit ${cust.name}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustomer(cust)}
                          className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                          aria-label={`Delete ${cust.name}`}
                          title="Delete customer account"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Customer Modal */}
      {showAddForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-semibold text-slate-900">
                {editingCustomer ? 'Edit Customer' : 'Add Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="e.g. 9845012345"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num focus:outline-none focus:border-emerald-700"
                />
              </div>
              {!editingCustomer && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Opening Pending Khata (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingBalInput}
                    onChange={(e) => setOpeningBalInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num focus:outline-none focus:border-emerald-700"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Optional shopkeeper note"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              {formError && <p className="text-xs text-red-700">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
