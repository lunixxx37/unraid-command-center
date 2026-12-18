import type { ReactNode } from 'react';
import { usePrefs } from '@/lib/prefs';

/** Page header, 56 px (§5.4): title and subtitle on the left; filters, time range and actions on the right. Hidden in kiosk mode. */
export function PageHeader({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  const kiosk = usePrefs((s) => s.kiosk);
  if (kiosk) return null;
  return (
    <div className="flex min-h-[var(--cc-pagehead-h)] flex-wrap items-center gap-x-4 gap-y-2 pb-3 pt-1">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-fg-1">{title}</h1>
        {sub && <p className="text-sm text-fg-3">{sub}</p>}
      </div>
      {children && <div className="-mx-1 ml-auto flex max-w-full items-center gap-2 overflow-x-auto px-1 py-0.5 max-sm:ml-0 max-sm:w-full">{children}</div>}
    </div>
  );
}
