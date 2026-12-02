import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const STATUS_STYLE_MAP: Record<string, string> = {
  APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  RELEASED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  POSTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  MATCHED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  COMPLETED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  FULLY_RECEIVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  AWARDED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CONVERTED: 'bg-sky-50 text-sky-800 border-sky-200',
  INVOICED: 'bg-sky-50 text-sky-800 border-sky-200',
  COUNTED: 'bg-sky-50 text-sky-800 border-sky-200',
  QUOTED: 'bg-sky-50 text-sky-800 border-sky-200',
  SUBMITTED: 'bg-sky-50 text-sky-800 border-sky-200',
  OPEN: 'bg-slate-100 text-slate-700 border-slate-200',
  CREATED: 'bg-slate-100 text-slate-700 border-slate-200',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING_RELEASE: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  PARTIALLY_RECEIVED: 'bg-amber-50 text-amber-800 border-amber-200',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-800 border-amber-200',
  PARTIAL: 'bg-amber-50 text-amber-800 border-amber-200',
  PRICE_VARIANCE: 'bg-amber-50 text-amber-800 border-amber-200',
  BLOCKED: 'bg-red-50 text-red-800 border-red-200',
  REJECTED: 'bg-red-50 text-red-800 border-red-200',
  CANCELLED: 'bg-red-50 text-red-800 border-red-200',
  REVERSED: 'bg-red-50 text-red-800 border-red-200',
  QTY_VARIANCE: 'bg-red-50 text-red-800 border-red-200',
  NO_GR: 'bg-red-50 text-red-800 border-red-200',
};

export function StatusTag({ status }: { status: string }) {
  const key = status.toUpperCase();
  const classes = STATUS_STYLE_MAP[key] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-block px-2 py-0.5 text-[11px] font-medium tracking-tight border rounded ${classes} whitespace-nowrap`}>
      {key.replace(/_/g, ' ')}
    </span>
  );
}

export function FeedbackBanner({
  message,
  type,
  onDismiss,
}: {
  message: string | null;
  type: 'error' | 'success' | 'info';
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const styles =
    type === 'error'
      ? 'bg-red-50 border-red-200 text-red-900'
      : type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : 'bg-sky-50 border-sky-200 text-sky-900';

  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-2.5 border rounded-md text-sm ${styles}`} role="status">
      <div className="flex items-center gap-2.5">
        <Icon className="w-4 h-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded hover:bg-black/5 transition-colors"
          aria-label="Dismiss message"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
