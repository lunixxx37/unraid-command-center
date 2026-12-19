// Device switcher (spec §5.2, §9): Segmented Desktop · Tablet · Mobile. Tablet and Mobile carry the tag AUTO
// while derived from Desktop, a 6 px accent dot while customised, an info tag "New" while a widget added on
// Desktop waits on that device (§9.3), and a warn diamond instead when the device has layout problems (§9.4).
// The problems are listed by the "Layout checks" button next to the switcher, each with "Show" and, where the
// fix is unambiguous, "Fix".

import { useKeepFocusOnRemount } from './KeyedSegmented';
import { useRef, useState } from 'react';
import { Monitor, Smartphone, Tablet, TriangleAlert } from 'lucide-react';
import { Popover, Segmented, Button } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import { isAutoLayout } from '../../layout/derive';
import { DEVICES, type DashboardDoc, type Device } from '../../model/types';
import { useLayoutChecks, showLayoutIssue, fixLayoutIssue, layoutIssueText, layoutFixLabel, type LayoutIssue } from '../canvas/checks';
import { ToolbarIconButton } from './ToolbarButton';

const ICON: Record<Device, typeof Monitor> = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
export const DEVICE_LABEL: Record<Device, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
export const DEVICE_KEYS: Record<Device, string> = { desktop: 'Shift D', tablet: 'Shift T', mobile: 'Shift M' };

function hasNewMarks(doc: DashboardDoc, device: Device): boolean {
  const l = device === 'desktop' ? null : doc.layouts[device];
  return !!l && Object.values(l).some((e) => e.isNew);
}

type DeviceState = 'auto' | 'custom' | 'new' | 'problems' | 'source';

function deviceState(doc: DashboardDoc, device: Device, issues: LayoutIssue[]): DeviceState {
  if (issues.length) return 'problems';
  if (device === 'desktop') return 'source';
  if (isAutoLayout(doc, device)) return 'auto';
  return hasNewMarks(doc, device) ? 'new' : 'custom';
}

function DeviceTag({ state }: { state: DeviceState }) {
  switch (state) {
    case 'auto':
      return <span className="rounded-[0.1875rem] border border-line-2 px-[0.1875rem] text-[0.625rem] uppercase leading-[0.8125rem] tracking-[0.06em] text-fg-3">{t('Auto')}</span>;
    case 'custom':
      return <span className="size-1.5 flex-none rounded-full bg-accent" aria-hidden />;
    case 'new':
      return <span className="rounded-[0.1875rem] bg-info-bg px-1 text-[0.625rem] leading-[0.8125rem] text-info-fg">{t('New')}</span>;
    case 'problems':
      return <span className="size-[0.4375rem] flex-none rotate-45 rounded-[1px] bg-warn" aria-hidden />;
    default:
      return null;
  }
}

function stateTip(state: DeviceState, device: Device): string {
  switch (state) {
    case 'auto':
      return t('Derived from Desktop');
    case 'custom':
      return t('Custom layout');
    case 'new':
      return t('New on {device}', { device: t(DEVICE_LABEL[device]) });
    case 'problems':
      return t('Layout problems on {device}', { device: t(DEVICE_LABEL[device]) });
    default:
      return t('The source layout: Tablet and Mobile follow it while they are Auto');
  }
}

export function DeviceSwitcher({ iconOnly }: { iconOnly?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const issues = useLayoutChecks().byDevice;
  useKeepFocusOnRemount(iconOnly ? 'icons' : 'labels', t('Device layout'));
  if (!doc) return null;
  const options = DEVICES.map((d) => {
    const Icon = ICON[d];
    const st = deviceState(doc, d, issues[d]);
    const name = t(DEVICE_LABEL[d]);
    const srState = st === 'source' ? '' : `, ${stateTip(st, d)}`;
    return {
      value: d,
      title: `${name} · ${stateTip(st, d)} · ${DEVICE_KEYS[d]}`,
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Icon className="size-3.5" aria-hidden />
          <span className={iconOnly ? 'sr-only' : ''}>{name}</span>
          <DeviceTag state={st} />
          {srState && <span className="sr-only">{srState}</span>}
        </span>
      ),
    };
  });
  // keyed by the label form: Segmented measures its thumb only when the value changes, so a collapse of the
  // labels (narrow toolbar) remounts it to measure again
  // (useKeepFocusOnRemount keeps keyboard focus on the pressed option across that remount, A11Y-14)
  return <Segmented<Device> key={iconOnly ? 'icons' : 'labels'} value={device} options={options} onChange={(d) => useEditor.getState().setDevice(d)} label={t('Device layout')} />;
}

/** Warn diamond button with the problem list (shown only while a device has layout problems). */
export function LayoutChecksButton() {
  const { byDevice: issues, total } = useLayoutChecks();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (!total) return null;
  return (
    <>
      <ToolbarIconButton ref={ref} label={tn(total, '{n} layout problem', '{n} layout problems')} haspopup="dialog" expanded={open} onClick={() => setOpen((o) => !o)} className="!w-auto gap-1 px-1.5 !text-warn-fg">
        <span className="size-2 rotate-45 rounded-[1px] bg-warn" aria-hidden />
        <span className="num text-2xs">{total}</span>
      </ToolbarIconButton>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} placement="bottom" width="22rem" role="dialog" label={t('Layout checks')}>
        <div className="flex items-center gap-2 border-b border-line-1 px-3 py-2.5">
          <TriangleAlert className="size-3.5 text-warn-fg" aria-hidden />
          <span className="text-sm font-medium text-fg-1">{t('Layout checks')}</span>
          <span className="num ml-auto text-2xs text-fg-3">{total}</span>
        </div>
        <div className="max-h-[22rem] overflow-y-auto py-1">
          {DEVICES.filter((d) => issues[d].length).map((d) => (
            <section key={d} aria-label={t(DEVICE_LABEL[d])} className="px-1 py-1">
              <h3 className="label-micro px-2 pb-1 pt-1.5">{t(DEVICE_LABEL[d])}</h3>
              <ul className="flex flex-col">
                {issues[d].map((issue, i) => (
                  <IssueRow key={`${issue.kind}-${issue.itemId ?? i}`} issue={issue} onDone={() => setOpen(false)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Popover>
    </>
  );
}

/** Apply a fix; "Open Layout" switches to Design (the fold guide lives in Design › Layout). */
function applyFix(issue: LayoutIssue): void {
  if (fixLayoutIssue(issue) !== 'open-layout') return;
  const ed = useEditor.getState();
  ed.setMode('design');
  ed.select([]);
  if (!ed.propertiesOpen) ed.toggle('propertiesOpen');
}

function IssueRow({ issue, onDone }: { issue: LayoutIssue; onDone: () => void }) {
  const fix = layoutFixLabel(issue);
  return (
    <li className="flex items-start gap-2 rounded-[var(--cc-radius-sm)] px-2 py-1.5 hover:bg-surface-2">
      <span className="mt-1.5 size-[0.4375rem] flex-none rotate-45 rounded-[1px] bg-warn" aria-hidden />
      <span className="min-w-0 flex-1 text-xs leading-5 text-fg-2">{layoutIssueText(issue)}</span>
      <span className="flex flex-none gap-1">
        {issue.itemId && (
          <Button
            size="sm"
            variant="tertiary"
            onClick={() => {
              onDone();
              if (useEditor.getState().mode !== 'build') useEditor.getState().setMode('build');
              showLayoutIssue(issue);
            }}
          >
            {t('Show')}
          </Button>
        )}
        {fix && (
          <Button
            size="sm"
            onClick={() => {
              onDone();
              applyFix(issue);
            }}
          >
            {fix}
          </Button>
        )}
      </span>
    </li>
  );
}
