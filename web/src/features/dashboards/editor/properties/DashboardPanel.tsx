// Dashboard panel: Build mode with nothing selected (spec §5.6 "Dashboard"): name, default switch, the layout
// shortcuts (auto-arrange, columns, spacing, default time range), the counts and the way into Design mode.
// Name and default flag are metadata (PATCH, not undo steps); everything else is part of the document.
import { useEffect, useMemo, useState } from 'react';
import { ImagePlus, LayoutTemplate, Palette, Star } from 'lucide-react';
import { Button, Select, Slider, toast } from '@/components/ui';
import { getLatest } from '@/lib/live';
import type { Range } from '@/lib/series';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import { setDefaultDashboard } from '../../summary';
import { toDashboardError } from '../../client';
import { useSources } from '../../data/sources';
import { rangeLabel } from '../../data/range';
import { countsAsUnavailable, resolveAvailability } from '../../widgets/availability';
import { getWidgetType } from '../../widgets/registry';
import { effectiveLayout } from '../../layout/derive';
import { allWidgets, countWidgets } from '../../model/traverse';
import { DESKTOP_COLS, MOBILE_COLS, RANGES, TABLET_COLS } from '../../model/defaults';
import { LIMITS, type DashboardDoc, type Device } from '../../model/types';
import { registryLookup } from '../store';
import { Note, SegField, SwitchField, TextField } from './controls';
import { Figure, PanelBody, PanelHeader, Row, Section } from './parts';
import { deviceName, mergedSettings, panelMemory, variantOf } from './shared';

const COLS: Record<Device, readonly number[]> = { desktop: DESKTOP_COLS, tablet: TABLET_COLS, mobile: MOBILE_COLS };

function useUnavailableCount(doc: DashboardDoc): number | null {
  const { sources } = useSources();
  return useMemo(() => {
    if (!sources) return null;
    let n = 0;
    for (const w of allWidgets(doc)) {
      const def = getWidgetType(w.type);
      if (!def) continue;
      const a = resolveAvailability(def, { sources, latest: getLatest, settings: mergedSettings(def, w), variant: variantOf(def, w) });
      if (countsAsUnavailable(a)) n++;
    }
    return n;
  }, [doc, sources]);
}

export function DashboardPanel({ doc }: { doc: DashboardDoc }) {
  const meta = useEditor((s) => s.meta);
  const device = useEditor((s) => s.device);
  const st = useEditor.getState;
  const memKey = 'dashboard';

  const widgets = countWidgets(doc);
  const groups = doc.sections.reduce((n, s) => n + s.items.filter((i) => i.kind === 'group').length, 0);
  const hidden = useMemo(() => Object.values(effectiveLayout(doc, device, registryLookup)).filter((e) => e.hidden).length, [doc, device]);
  const unavailable = useUnavailableCount(doc);

  const design = (patch: Partial<DashboardDoc['design']>, key: string, name: string) => st().updateDesign(patch, { coalesceKey: `design:${key}`, name });

  return (
    <>
      <PanelHeader icon={<LayoutTemplate />} title={meta?.name ?? t('Dashboard')} sub={`${t('Dashboard')} · ${tn(widgets, '{n} widget', '{n} widgets')} · ${tn(doc.sections.length, '{n} section', '{n} sections')}`} />
      <PanelBody memoryKey={memKey}>
        <Section memoryKey={memKey} title={t('Dashboard')}>
          <NameRow />
          <DefaultRow />
        </Section>
        <Section memoryKey={memKey} title={t('Layout')}>
          <Row label={t('Auto-arrange')} help={doc.autoArrange ? t('Widgets float up and close gaps.') : t('Free placement: empty cells stay empty, nothing overlaps.')}>
            {(lid) => <SwitchField labelledBy={lid} checked={doc.autoArrange} onChange={(v) => st().apply(v ? t('Turn on auto-arrange') : t('Turn off auto-arrange'), (d) => (d.autoArrange === v ? d : { ...d, autoArrange: v }))} />}
          </Row>
          <Row label={t('Columns')} help={t('{device}: widths are scaled with the columns, nothing is removed.', { device: deviceName(device) })}>
            {(lid) => (
              <SegField
                labelledBy={lid}
                value={String(doc.cols[device])}
                options={COLS[device].map((c) => ({ value: String(c), label: String(c) }))}
                onChange={(v) => st().setColumns(device, Number(v))}
              />
            )}
          </Row>
          <Row label={t('Widget spacing')}>
            {(lid) => <Slider labelledBy={lid} label={t('Widget spacing')} className="w-full" min={0} max={32} step={4} unit="px" value={doc.design.gap} onChange={(v) => design({ gap: v }, 'gap', t('Change widget spacing'))} />}
          </Row>
          <Row label={t('Outer spacing')}>
            {(lid) => <Slider labelledBy={lid} label={t('Outer spacing')} className="w-full" min={0} max={48} step={4} unit="px" value={doc.design.outer} onChange={(v) => design({ outer: v }, 'outer', t('Change outer spacing'))} />}
          </Row>
          <Row label={t('Time range')} help={t('Widgets set to “Dashboard” use this range.')}>
            {(lid) => (
              <Select
                labelledBy={lid}
                label={t('Default time range')}
                className="w-full"
                value={doc.range}
                options={RANGES.map((r) => ({ value: r, label: rangeLabel(r) }))}
                onChange={(r: Range) => st().apply(t('Set time range to {range}', { range: rangeLabel(r) }), (d) => (d.range === r ? d : { ...d, range: r }))}
              />
            )}
          </Row>
        </Section>
        <Section memoryKey={memKey} title={t('Contents')}>
          <div className="grid grid-cols-2 gap-1.5">
            <Figure label={t('Widgets')} value={`${widgets} / ${LIMITS.widgetsPerDashboard}`} tone={widgets >= LIMITS.widgetsNotice ? 'warn' : undefined} />
            <Figure label={t('Sections')} value={`${doc.sections.length} / ${LIMITS.sectionsPerDashboard}`} />
            <Figure label={t('Groups')} value={groups} />
            <Figure label={t('Hidden')} value={<span title={t('Hidden on {device}', { device: deviceName(device) })}>{hidden}</span>} />
          </div>
          <div className="flex items-center gap-2 text-2xs text-fg-3">
            {unavailable === null ? (
              <span>{t('Checking sources …')}</span>
            ) : unavailable > 0 ? (
              <span className="hatch inline-flex h-[1.125rem] items-center rounded-[var(--cc-radius-xs)] px-1.5 text-fg-2">{tn(unavailable, '{n} unavailable source', '{n} unavailable sources')}</span>
            ) : (
              <span>{t('All sources available')}</span>
            )}
          </div>
          {widgets >= LIMITS.widgetsNotice && <Note tone="warn">{t('Many live widgets can slow down older devices.')}</Note>}
        </Section>
        <Section memoryKey={memKey} title={t('Design')} collapsible={false}>
          <p className="text-2xs text-fg-3">{t('Colours, typography, spacing, background and presentation settings live in Design mode.')}</p>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" icon={<Palette className="size-3.5" />} onClick={() => st().setMode('design')}>
              {t('Open Design mode')}
            </Button>
            <Button
              size="sm"
              icon={<ImagePlus className="size-3.5" />}
              onClick={() => {
                // Design mode opens on the tab remembered in the panel memory (DesignPanel reads it when it mounts)
                panelMemory('design').tab = 'background';
                st().setMode('design');
              }}
            >
              {t('Background image')}
            </Button>
          </div>
        </Section>
      </PanelBody>
    </>
  );
}

/** Dashboard name: edited in place, committed on Enter or blur (a PATCH; the server keeps names unique). */
function NameRow() {
  const meta = useEditor((s) => s.meta);
  const name = meta?.name ?? '';
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDraft(name);
    setError(null);
  }, [name]);
  const commit = async (v: string) => {
    const next = v.trim();
    if (next === name) {
      setError(null);
      return;
    }
    if (!next) {
      setError(t('Enter a name.'));
      return;
    }
    setBusy(true);
    try {
      await useEditor.getState().rename(next);
      setError(null);
    } catch (e) {
      const err = toDashboardError(e);
      setError(err.body.error === 'name_taken' ? t('A dashboard named ‘{name}’ already exists.', { name: next }) : (err.body.message ?? t('The name could not be changed.')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row label={t('Name')} help={error ? <span className="text-crit-fg">{error}</span> : undefined}>
      {(lid) => (
        <TextField
          labelledBy={lid}
          value={draft}
          maxLength={LIMITS.nameChars}
          invalid={!!error}
          disabled={busy || !meta}
          onChange={(v) => {
            setDraft(v);
            if (error) setError(null);
          }}
          onCommit={(v) => void commit(v)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && draft !== name) {
              e.preventDefault();
              e.stopPropagation();
              setDraft(name);
              setError(null);
            }
          }}
        />
      )}
    </Row>
  );
}

/** Default switch. Exactly one dashboard is the default, so it can only be switched on here. */
function DefaultRow() {
  const meta = useEditor((s) => s.meta);
  const [busy, setBusy] = useState(false);
  const isDefault = !!meta?.isDefault;
  return (
    <Row label={t('Default')} help={isDefault ? t('Opens with Custom Dashboard. Set another dashboard as default to change this.') : t('Make this the dashboard that opens with Custom Dashboard.')}>
      {(lid) => (
        <span className="inline-flex items-center gap-2">
          {isDefault && <Star className="size-3.5 fill-current text-accent" aria-hidden />}
          <SwitchField
            labelledBy={lid}
            checked={isDefault}
            disabled={busy || isDefault || !meta}
            onChange={async (v) => {
              if (!v || !meta) return;
              setBusy(true);
              try {
                const m = await setDefaultDashboard(meta.id);
                if (useEditor.getState().id === m.id) useEditor.setState({ meta: m });
                toast({ tone: 'ok', title: t('‘{name}’ is now the default', { name: m.name }) });
              } catch (e) {
                toast({ tone: 'crit', title: t('The default could not be changed.'), detail: toDashboardError(e).body.message });
              } finally {
                setBusy(false);
              }
            }}
          />
        </span>
      )}
    </Row>
  );
}

