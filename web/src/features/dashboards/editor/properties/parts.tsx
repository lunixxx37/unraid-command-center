// Layout parts shared by every panel body (spec §5.6.1): the 56 px header with the icon tile, the scrolling
// body that remembers its position per key, sections that remember their collapsed state, and a row helper
// that wires the label to the control for assistive technology.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PropRow, PropSection } from '@/components/ui';
import { panelMemory } from './shared';

export function PanelHeader({ icon, title, sub, actions, tone = 'accent' }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; tone?: 'accent' | 'neutral' }) {
  return (
    <header className="flex min-h-14 flex-none items-center gap-2.5 border-b border-line-1 px-4 py-2.5">
      <div
        aria-hidden
        className={`flex size-8 flex-none items-center justify-center rounded-[var(--cc-radius-md)] [&>svg]:size-[1.125rem] ${tone === 'accent' ? 'bg-accent-bg text-accent' : 'bg-bg-2 text-fg-2'}`}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[0.8125rem] font-semibold leading-[1.125rem] text-fg-1">{title}</h2>
        {sub && <div className="truncate text-2xs leading-4 text-fg-3">{sub}</div>}
      </div>
      {actions && <div className="flex flex-none items-center gap-0.5">{actions}</div>}
    </header>
  );
}

/** Scrolling body of the panel; the scroll position is kept per `memoryKey` (widget type, design tab …). */
export function PanelBody({ memoryKey, children, id, labelledBy }: { memoryKey: string; children: ReactNode; id?: string; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = panelMemory(memoryKey).scroll;
  }, [memoryKey]);
  return (
    <div
      ref={ref}
      id={id}
      role={labelledBy ? 'tabpanel' : undefined}
      aria-labelledby={labelledBy}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      onScroll={(e) => {
        panelMemory(memoryKey).scroll = e.currentTarget.scrollTop;
      }}
    >
      {children}
    </div>
  );
}

/** PropSection whose collapsed state is remembered per memory key and section title. */
export function Section({ memoryKey, title, children, actions, collapsible = true }: { memoryKey: string; title: string; children: ReactNode; actions?: ReactNode; collapsible?: boolean }) {
  const mem = panelMemory(memoryKey);
  const [collapsed, setCollapsed] = useState(!!mem.collapsed[title]);
  return (
    <PropSection
      title={title}
      collapsible={collapsible}
      collapsed={collapsed}
      actions={actions}
      onCollapsedChange={(c) => {
        mem.collapsed[title] = c;
        setCollapsed(c);
      }}
    >
      {children}
    </PropSection>
  );
}

/**
 * A PropRow whose control receives the id of its label (`aria-labelledby`) through a render function.
 * `modified` shows the reset dot; `onReset` makes it a button.
 */
export function Row({ label, modified, onReset, help, stacked, children }: { label: string; modified?: boolean; onReset?: () => void; help?: ReactNode; stacked?: boolean; children: (labelId: string) => ReactNode }) {
  const id = useId();
  const labelId = `${id}-l`;
  return (
    <PropRow label={label} labelId={labelId} modified={modified} onReset={modified ? onReset : undefined} help={help} stacked={stacked}>
      {children(labelId)}
    </PropRow>
  );
}

/** Instrument-bar figure (§1 identity): uppercase micro label above, mono value below. */
export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: 'warn' }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[var(--cc-radius-sm)] bg-bg-2 px-2.5 py-1.5" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }}>
      <span className="label-micro truncate">{label}</span>
      <span className={`num truncate text-sm ${tone === 'warn' ? 'text-warn-fg' : 'text-fg-1'}`}>{value}</span>
    </div>
  );
}
