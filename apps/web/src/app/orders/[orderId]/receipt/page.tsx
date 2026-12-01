'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, readSession } from '@/lib/api-client';
import { ArrowLeft, Printer, RefreshCw } from 'lucide-react';

type ReceiptOrder = {
  id: string; outlet_id: string; outlet_name: string; merchant_name: string;
  merchant_gstin: string | null; merchant_state_code: string | null;
  order_number: number; order_type: string; status: string; table_label: string | null;
  customer_name: string | null; customer_phone: string | null;
  subtotal: string; tax_total: string; discount_total: string; grand_total: string;
  currency: string; notes: string | null; created_at: string;
};
type ReceiptItem = {
  id: string; product_name: string; sku: string | null; quantity: string;
  unit_price: string; line_total: string; list_unit_price: string | null;
  discount_amount: string; hsn_sac_code: string | null; taxable_value: string;
  tax_type: string; gst_rate: string; cess_rate: string; cgst_amount: string;
  sgst_amount: string; igst_amount: string; cess_amount: string; total_tax: string;
  notes: string | null;
};
type Payment = { id: string; method: string; status: string; amount: string; reference: string | null; recorded_at: string };
type TaxLine = { component: string; rate: string; taxable_value: string; tax_amount: string };
type ReceiptData = { order: ReceiptOrder; items: ReceiptItem[]; payments: Payment[]; taxLines: TaxLine[] };

const money = (value: string | number, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(value || 0));
const dateTime = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const label = (value: string) => value.replaceAll('_', ' ').replace(/\\b\\w/g, x => x.toUpperCase());

export default function OrderReceiptPage() {
  const params = useParams<{ orderId: string }>();
  const orderId = params.orderId;
  const [data, setData] = useState<ReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!orderId) return;
    setError('');
    try { setData(await api.get<ReceiptData>(`/orders/${encodeURIComponent(orderId)}`)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load order receipt'); }
    finally { setLoading(false); }
  }, [orderId]);
  useEffect(() => {
    if (!readSession()) { setError('Please sign in to view this receipt.'); setLoading(false); return; }
    void load();
  }, [load]);

  const paid = data?.payments.filter(p => p.status === 'recorded').reduce((sum, p) => sum + Number(p.amount), 0) ?? 0;
  const total = Number(data?.order.grand_total ?? 0);
  const balance = Math.max(0, total - paid);

  return <main className="receipt-page">
    <div className="receipt-toolbar no-print">
      <Link href="/" className="receipt-back"><ArrowLeft size={16}/> Back to POS</Link>
      <div className="receipt-toolbar-actions">
        <button onClick={() => void load()} className="receipt-tool"><RefreshCw size={15}/> Refresh</button>
        <button onClick={() => window.print()} disabled={!data} className="receipt-print"><Printer size={15}/> Print receipt</button>
      </div>
    </div>
    {loading ? <p className="receipt-message">Loading receipt…</p> : error ? <div className="receipt-error" role="alert">{error} <Link href="/login">Sign in</Link></div> : data ? <article className="receipt-paper">
      <header className="receipt-brand">
        <div className="receipt-mark">N</div>
        <div><div className="receipt-merchant">{data.order.merchant_name || 'NextDine Merchant'}</div><div className="receipt-outlet">{data.order.outlet_name}</div></div>
      </header>
      <div className="receipt-title-block">
        <h1>ORDER RECEIPT</h1>
        <div className="receipt-order-number">Order #{data.order.order_number}</div>
        <div className="receipt-status">{label(data.order.status)} · {label(data.order.order_type)}</div>
      </div>
      <section className="receipt-meta">
        <div><span>Date & time</span><b>{dateTime(data.order.created_at)}</b></div>
        {data.order.table_label && <div><span>Table / token</span><b>{data.order.table_label}</b></div>}
        {data.order.customer_name && <div><span>Customer</span><b>{data.order.customer_name}</b></div>}
        {data.order.customer_phone && <div><span>Phone</span><b>{data.order.customer_phone}</b></div>}
        {data.order.merchant_gstin && <div><span>Merchant GSTIN</span><b>{data.order.merchant_gstin}</b></div>}
      </section>
      <table className="receipt-items">
        <thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th className="align-right">Amount</th></tr></thead>
        <tbody>{data.items.map(item => <tr key={item.id}>
          <td><b>{item.product_name}</b>{item.sku && <small>SKU: {item.sku}</small>}{item.notes && <small>{item.notes}</small>}{Number(item.discount_amount) > 0 && <small>Discount: −{money(item.discount_amount, data.order.currency)}</small>}</td>
          <td>{Number(item.quantity)}</td>
          <td>{money(item.unit_price, data.order.currency)}</td>
          <td className="align-right">{money(item.line_total, data.order.currency)}</td>
        </tr>)}</tbody>
      </table>
      <section className="receipt-totals">
        <div><span>Subtotal</span><b>{money(data.order.subtotal, data.order.currency)}</b></div>
        {Number(data.order.discount_total) > 0 && <div><span>Discount</span><b>−{money(data.order.discount_total, data.order.currency)}</b></div>}
        <div><span>Tax</span><b>{money(data.order.tax_total, data.order.currency)}</b></div>
        <div className="receipt-grand"><span>Order total</span><b>{money(total, data.order.currency)}</b></div>
      </section>
      {data.taxLines.length > 0 && <section className="receipt-tax">
        <h2>Tax summary</h2>
        <table><thead><tr><th>Component</th><th>Rate</th><th className="align-right">Tax</th></tr></thead>
          <tbody>{data.taxLines.map((line, i) => <tr key={i}><td>{label(line.component)}</td><td>{Number(line.rate)}%</td><td className="align-right">{money(line.tax_amount, data.order.currency)}</td></tr>)}</tbody>
        </table>
      </section>}
      <section className="receipt-payments">
        <h2>Payment details</h2>
        {data.payments.length ? data.payments.map(p => <div key={p.id}><span>{label(p.method)} · {label(p.status)}</span><b>{money(p.amount, data.order.currency)}</b></div>) : <p>No payment recorded.</p>}
        <div><span>Paid</span><b>{money(paid, data.order.currency)}</b></div>
        <div className="receipt-balance"><span>Balance due</span><b>{money(balance, data.order.currency)}</b></div>
      </section>
      {data.order.notes && <p className="receipt-note">Order note: {data.order.notes}</p>}
      <footer className="receipt-footer"><b>Thank you for visiting!</b><span>Powered by NextDine</span><small>This is an order/payment receipt, not a statutory GST tax invoice.</small></footer>
    </article> : null}
    <style jsx global>{`
      .receipt-page{min-height:100vh;background:#f2f5f1;color:#1d2922;padding:22px;font-family:Arial,sans-serif}
      .receipt-toolbar{max-width:820px;margin:0 auto 18px;display:flex;justify-content:space-between;align-items:center;gap:12px}
      .receipt-toolbar-actions{display:flex;gap:8px}.receipt-back,.receipt-tool,.receipt-print{display:inline-flex;align-items:center;gap:7px;border:1px solid #dfe7df;border-radius:9px;background:#fff;color:#355d40;padding:10px 13px;font-size:12px;text-decoration:none;font-weight:700;cursor:pointer}
      .receipt-print{background:#1f5139;color:#fff;border-color:#1f5139}.receipt-paper{max-width:720px;margin:0 auto;background:#fff;padding:42px 48px;border:1px solid #e3e9e2;box-shadow:0 8px 32px #1f392010}
      .receipt-brand{display:flex;align-items:center;gap:12px;padding-bottom:22px;border-bottom:2px solid #1f5139}.receipt-mark{width:42px;height:42px;border-radius:12px;background:#1f5139;color:#fff;display:grid;place-items:center;font-size:22px;font-weight:800}.receipt-merchant{font-size:18px;font-weight:800}.receipt-outlet{font-size:12px;color:#738078;margin-top:4px}
      .receipt-title-block{text-align:center;padding:22px 0 18px;border-bottom:1px dashed #dfe5df}.receipt-title-block h1{font-size:18px;letter-spacing:2px;margin:0 0 8px}.receipt-order-number{font-size:14px;font-weight:800}.receipt-status{font-size:11px;color:#718077;margin-top:5px}
      .receipt-meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:18px 0;border-bottom:1px dashed #dfe5df}.receipt-meta div{display:flex;flex-direction:column;gap:4px}.receipt-meta span,.receipt-totals span,.receipt-payments span{font-size:11px;color:#78847c}.receipt-meta b{font-size:12px}
      .receipt-items{width:100%;border-collapse:collapse;margin-top:18px;font-size:12px}.receipt-items th{text-align:left;color:#718077;font-size:10px;text-transform:uppercase;letter-spacing:.5px;padding:9px 5px;border-bottom:1px solid #dfe5df}.receipt-items td{padding:12px 5px;border-bottom:1px solid #eef1ed;vertical-align:top}.receipt-items td:first-child{width:48%}.receipt-items small{display:block;color:#879188;font-size:10px;margin-top:4px}.align-right{text-align:right!important}
      .receipt-totals{width: min(100%,330px);margin:18px 0 18px auto}.receipt-totals div,.receipt-payments div{display:flex;justify-content:space-between;gap:12px;padding:6px 0;font-size:12px}.receipt-totals b,.receipt-payments b{font-size:12px}.receipt-grand{border-top:1px solid #dfe5df;margin-top:5px;padding-top:12px!important}.receipt-grand span,.receipt-grand b{font-size:15px!important;font-weight:800}
      .receipt-tax,.receipt-payments{border-top:1px dashed #dfe5df;padding-top:15px;margin-top:16px}.receipt-tax h2,.receipt-payments h2{font-size:12px;margin:0 0 9px}.receipt-tax table{width:100%;border-collapse:collapse;font-size:11px}.receipt-tax th,.receipt-tax td{text-align:left;padding:6px;border-bottom:1px solid #eef1ed}.receipt-tax th{color:#78847c;font-size:10px}.receipt-balance{border-top:1px solid #dfe5df;margin-top:6px;padding-top:10px!important;font-weight:800}.receipt-note{font-size:11px;color:#78847c;margin-top:18px}.receipt-footer{border-top:2px solid #1f5139;margin-top:24px;padding-top:16px;text-align:center;display:flex;flex-direction:column;gap:6px}.receipt-footer b{font-size:14px}.receipt-footer span{font-size:10px;color:#78847c}.receipt-footer small{font-size:9px;color:#8a938c;margin-top:8px}.receipt-message,.receipt-error{max-width:720px;margin:40px auto;background:#fff;padding:20px;border-radius:12px}.receipt-error{color:#9c352e}
      @media(max-width:600px){.receipt-page{padding:10px}.receipt-paper{padding:24px 18px}.receipt-meta{grid-template-columns:1fr 1fr}.receipt-toolbar{align-items:stretch}.receipt-toolbar-actions{justify-content:flex-end}.receipt-back,.receipt-tool,.receipt-print{padding:9px;font-size:10px}}
      @media print{@page{size:A4;margin:12mm}.receipt-page{padding:0;background:#fff;min-height:0}.no-print{display:none!important}.receipt-paper{max-width:none;margin:0;padding:0;border:0;box-shadow:none}.receipt-footer{break-inside:avoid}.receipt-items tr,.receipt-tax tr{break-inside:avoid}}
    `}</style>
  </main>;
}
