import { ReactNode } from 'react';
import { LucideIcon } from 'lucide-react';

interface PageHeaderProps {
  kicker?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  footer?: ReactNode;
}

export function PageHeader({ kicker, title, description, actions, footer }: PageHeaderProps) {
  return (
    <section className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5 sm:p-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          {kicker && (
            <p className="text-xs font-medium text-[#2879C5] dark:text-sky-400 tracking-tight">
              {kicker}
            </p>
          )}
          <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-[#12365B] dark:text-white text-balance">
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {footer && <div className="mt-5 pt-5 border-t border-slate-200/80 dark:border-slate-800">{footer}</div>}
    </section>
  );
}

interface KpiCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  caption?: string;
  icon: LucideIcon;
  tone?: 'primary' | 'accent' | 'warning' | 'success' | 'danger';
  onClick?: () => void;
}

export function KpiCard({
  label,
  value,
  subValue,
  caption,
  icon: Icon,
  tone = 'primary',
  onClick,
}: KpiCardProps) {
  const iconTone =
    tone === 'accent'
      ? 'text-[#2879C5] dark:text-sky-400 bg-[#2879C5]/10 dark:bg-sky-500/10'
      : tone === 'warning'
        ? 'text-[#D97706] dark:text-amber-400 bg-amber-500/10'
        : tone === 'success'
          ? 'text-[#16A34A] dark:text-emerald-400 bg-emerald-500/10'
          : tone === 'danger'
            ? 'text-[#DC2626] dark:text-red-400 bg-red-500/10'
            : 'text-[#12365B] dark:text-sky-300 bg-[#12365B]/8 dark:bg-sky-500/10';

  const content = (
    <div className="flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-snug">
          {label}
        </span>
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconTone}`}>
          <Icon className="w-4 h-4" />
        </span>
      </div>
      <div className="mt-3">
        <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {value}
          {subValue && (
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400"> {subValue}</span>
          )}
        </div>
        {caption && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{caption}</p>
        )}
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full text-left bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 hover:border-[#2879C5] dark:hover:border-sky-500 rounded-xl p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2879C5]"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl p-5">
      {content}
    </div>
  );
}

interface SectionCardProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className = '',
  noPadding = false,
}: SectionCardProps) {
  return (
    <section
      className={`bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 rounded-xl flex flex-col ${className}`}
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className={noPadding ? 'flex-1' : 'p-5 sm:p-6 flex-1'}>{children}</div>
    </section>
  );
}

interface StatusTextProps {
  status: string;
}

export function StatusText({ status }: StatusTextProps) {
  const upper = status.toUpperCase();
  const colorClass =
    upper === 'APPROVED' ||
    upper === 'COMPLETED' ||
    upper === 'ACTIVE' ||
    upper === 'PASS' ||
    upper === 'PASSED' ||
    upper === 'VERIFIED' ||
    upper === 'CONNECTED' ||
    upper === 'CLEAN' ||
    upper === 'FINALIZED' ||
    upper === 'PAID' ||
    upper === 'DISBURSED' ||
    upper === 'PRESENT' ||
    upper === 'POSTED' ||
    upper === 'OPEN' ||
    upper === 'MATCHED' ||
    upper === 'CONFIRMED' ||
    upper === 'WON' ||
    upper === 'RECONCILED' ||
    upper === 'QUALIFIED' ||
    upper === 'CONVERTED'
      ? 'text-[#16A34A] dark:text-emerald-400'
      : upper === 'CONFIGURED' ||
          upper === 'IMPLEMENTED' ||
          upper === 'CALCULATED' ||
          upper === 'HR_REVIEWED' ||
          upper === 'FINANCE_REVIEWED' ||
          upper === 'HOLIDAY' ||
          upper === 'BUSINESS_TRIP' ||
          upper === 'ON_LEAVE' ||
          upper === 'ISSUED' ||
          upper === 'RECORDED' ||
          upper === 'RESERVED' ||
          upper === 'COMMITTED' ||
          upper === 'APPROVED_STAGING' ||
          upper === 'APPROVED_BASELINE'
        ? 'text-[#2879C5] dark:text-sky-400'
        : upper === 'REJECTED' ||
            upper === 'RETURNED' ||
            upper === 'FAIL' ||
            upper === 'FAILED' ||
            upper === 'CANCELLED' ||
            upper === 'BLOCKED' ||
            upper === 'QUARANTINED' ||
            upper === 'INFECTED' ||
            upper === 'SCAN_FAILED' ||
            upper === 'ABSENT' ||
            upper === 'OFFLINE' ||
            upper === 'MISMATCH' ||
            upper === 'OVERDUE' ||
            upper === 'LOCKED' ||
            upper === 'LOST' ||
            upper === 'REVERSED'
          ? 'text-[#DC2626] dark:text-red-400'
          : upper === 'PARTIAL' ||
              upper === 'PARTIALLY_PAID' ||
              upper === 'PARTIAL_REJECT' ||
              upper === 'SUBMITTED' ||
              upper === 'UNDER_REVIEW' ||
              upper === 'PENDING' ||
              upper === 'PENDING_APPROVAL' ||
              upper === 'CLOSED' ||
              upper === 'SCANNING' ||
              upper === 'UPLOADING' ||
              upper === 'LATE' ||
              upper === 'EARLY_LEAVE' ||
              upper === 'MISSING_CHECKOUT'
            ? 'text-[#D97706] dark:text-amber-400'
            : 'text-slate-600 dark:text-slate-400';

  return <span className={`font-mono text-xs font-semibold ${colorClass}`}>{status}</span>;
}
