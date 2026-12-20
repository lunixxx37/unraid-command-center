// Tabs "Data" and "Visualization" (spec §5.6.5, §5.6.6, §7): generated from the widget type's SettingDef list.
// Rows are grouped by their section heading in declaration order and follow `when` (a setting that only applies
// to a variant appears when that variant is chosen). Multi-selection: only settings every selected widget has
// (same key and control) appear; differing values read "Mixed" and a change applies to all.
// Every change is live; continuous input coalesces into one undo step.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MultiSelect, Select, Slider, Stepper, ThresholdPair, ColorField, IconPicker, type SelectOption } from '@/components/ui';
import { getLatest } from '@/lib/live';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import * as ops from '../ops';
import { deepEqual } from '../history';
import { rangeLabel } from '../../data/range';
import type { Range } from '@/lib/series';
import type { Design, ItemId, WidgetItem } from '../../model/types';
import type { Option, OptionsContext, SettingDef, WidgetType } from '../../widgets/types';
import { LinkButton, SegField, SwitchField, TextField, segRow, type SegLayout } from './controls';
import { Row, Section } from './parts';
import { concreteColor, isMixed, panelContrast, rolesOf, shared, themeSwatches, useRecentColors, type Mixed } from './shared';

/** One selected widget with its resolved type, merged settings and variant. */
export interface WidgetTarget {
  id: ItemId;
  item: WidgetItem;
  def: WidgetType;
  settings: Record<string, unknown>;
  variant: string;
}

type Tab = 'data' | 'viz';

/** Settings of a tab that apply to every target (multi-selection: same key and control kind). */
export function settingsFor(targets: readonly WidgetTarget[], tab: Tab): SettingDef[] {
  if (!targets.length) return [];
  const first = targets[0].def.settings.filter((s) => s.tab === tab);
  return first.filter((s) =>
    targets.every((tg) => {
      const own = tg.def.settings.find((x) => x.key === s.key);
      if (!own || own.tab !== tab || own.control.kind !== s.control.kind) return false;
      return !own.when || own.when(tg.settings, tg.variant);
    }),
  );
}

/** The Visualization tab has the variant choice when every target is of one type with several variants. */
export function hasVariantChoice(targets: readonly WidgetTarget[]): boolean {
  if (!targets.length) return false;
  const type = targets[0].def.type;
  return targets.every((x) => x.def.type === type) && targets[0].def.variants.length > 1;
}

/** Group settings by their section heading, in declaration order. */
function bySection(list: readonly SettingDef[]): [string, SettingDef[]][] {
  const out = new Map<string, SettingDef[]>();
  for (const s of list) {
    const k = s.section || 'Settings';
    const arr = out.get(k);
    if (arr) arr.push(s);
    else out.set(k, [s]);
  }
  return [...out.entries()];
}

/** A dynamic option list depends on live payloads: re-render every few seconds while such a setting is shown. */
function useTick(active: boolean, ms = 4000): void {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const h = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(h);
  }, [active, ms]);
}

function toSelectOptions(list: readonly Option[]): SelectOption[] {
  return list.map((o) => {
    const Icon = o.icon;
    const missing = o.hint === 'missing';
    return {
      value: o.value,
      label: t(o.label),
      hint: missing ? undefined : o.hint ? t(o.hint) : undefined,
      icon: Icon ? <Icon aria-hidden /> : undefined,
      disabled: o.disabled,
      tone: missing ? 'warn' : undefined,
    };
  });
}

function resolveOptions(control: { options: Option[] | ((ctx: OptionsContext) => Option[]) }, settings: Record<string, unknown>): Option[] {
  if (typeof control.options !== 'function') return control.options;
  try {
    return control.options({ latest: getLatest, settings });
  } catch {
    return [];
  }
}

export function SettingsTab({ targets, tab, memoryKey, design, dashboardId }: { targets: WidgetTarget[]; tab: Tab; memoryKey: string; design: Design; dashboardId: string | null }) {
  const docRange = useEditor((s) => s.doc?.range ?? '24h');
  const list = useMemo(() => settingsFor(targets, tab), [targets, tab]);
  const sections = useMemo(() => bySection(list), [list]);
  const dynamic = list.some((s) => (s.control.kind === 'select' || s.control.kind === 'multi') && typeof s.control.options === 'function');
  useTick(dynamic);
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const ids = targets.map((x) => x.id);
  const variantChoice = tab === 'viz' && hasVariantChoice(targets);

  const write = (key: string, value: unknown) => {
    const st = useEditor.getState();
    const coalesceKey = `settings:${ids.join(',')}:${key}`;
    if (targets.length === 1) {
      const def = targets[0].def.settings.find((s) => s.key === key);
      const v = def && deepEqual(value, def.default) ? undefined : value;
      st.updateSettings(targets[0].id, { [key]: v }, { coalesceKey });
      return;
    }
    st.apply(
      tn(targets.length, 'Change settings of {n} widget', 'Change settings of {n} widgets'),
      (doc) => {
        let next = doc;
        for (const tg of targets) {
          const def = tg.def.settings.find((s) => s.key === key);
          const v = def && deepEqual(value, def.default) ? undefined : value;
          next = ops.updateSettings(next, tg.id, { [key]: v });
        }
        return next;
      },
      { coalesceKey },
    );
  };

  const setVariant = (v: string) => {
    const st = useEditor.getState();
    const first = targets[0].def.variants[0]?.value;
    const stored = v === first ? undefined : v;
    if (targets.length === 1) st.updateWidget(targets[0].id, { variant: stored }, { name: t('Change variant of ‘{name}’', { name: targets[0].item.title || t(targets[0].def.name) }) });
    else st.apply(tn(targets.length, 'Change variant of {n} widget', 'Change variant of {n} widgets'), (doc) => targets.reduce((d, tg) => ops.updateItem(d, tg.id, { variant: stored }), doc));
  };

  if (!list.length && !variantChoice) {
    return <div className="px-4 py-6 text-xs text-fg-3">{tab === 'data' ? t('This widget has no data settings.') : t('This widget has no visualization settings.')}</div>;
  }

  const def0 = targets[0].def;
  const variantValue = shared(targets.map((x) => x.variant));
  const variantOptions = toSelectOptions(def0.variants);
  // up to 4 variants as segments sized so every label stays readable, else (or when they cannot fit) a Select
  const variantSeg = variantOptions.length <= 4 ? segRow(variantOptions.map((o) => o.label)) : null;

  return (
    <>
      {variantChoice && (
        <Section memoryKey={memoryKey} title={t('Display')}>
          <Row label={t('Variant')} stacked={!!variantSeg?.stacked} modified={targets.some((x) => x.item.variant !== undefined && x.item.variant !== def0.variants[0]?.value)} onReset={() => setVariant(def0.variants[0]?.value ?? '')}>
            {(lid) =>
              variantSeg && variantSeg.layout !== 'select' ? (
                <SegField labelledBy={lid} value={isMixed(variantValue) ? null : variantValue} options={variantOptions.map((o) => ({ value: o.value, label: o.label }))} onChange={setVariant} wrap={variantSeg.layout === 'wrap'} />
              ) : (
                <Select labelledBy={lid} label={t('Variant')} className="w-full" value={isMixed(variantValue) ? null : variantValue} placeholder={t('Mixed')} options={variantOptions} onChange={setVariant} />
              )
            }
          </Row>
        </Section>
      )}
      {sections.map(([title, defs]) => (
        <Section key={title} memoryKey={memoryKey} title={t(title)}>
          {defs.map((sd) => {
            const values = targets.map((x) => x.settings[sd.key]);
            const value = shared(values);
            const modified = targets.some((x) => x.item.settings[sd.key] !== undefined && !deepEqual(x.item.settings[sd.key], sd.default));
            return (
              <SettingRow
                key={sd.key}
                sd={sd}
                value={value}
                modified={modified}
                onChange={(v) => write(sd.key, v)}
                onReset={() => write(sd.key, sd.default)}
                design={design}
                settings={targets[0].settings}
                docRange={docRange}
                recent={recent}
                onRecent={pushRecent}
              />
            );
          })}
        </Section>
      ))}
    </>
  );
}

interface SettingRowProps {
  sd: SettingDef;
  value: Mixed<unknown>;
  modified: boolean;
  onChange: (v: unknown) => void;
  onReset: () => void;
  design: Design;
  settings: Record<string, unknown>;
  docRange: Range;
  recent: string[];
  onRecent: (c: string) => void;
}

function SettingRow(p: SettingRowProps) {
  const { sd } = p;
  const c = sd.control;
  const seg = c.kind === 'segmented' && c.options.length <= 4 ? segRow(c.options.map((o) => t(o.label))) : null;
  const stacked = c.kind === 'markdown' || c.kind === 'threshold' || (c.kind === 'text' && !!c.multiline) || c.kind === 'multi' || !!seg?.stacked;
  return (
    <Row label={t(sd.label)} modified={p.modified} onReset={p.onReset} help={sd.help ? t(sd.help) : undefined} stacked={stacked}>
      {(lid) => <SettingControl {...p} labelId={lid} segLayout={seg?.layout ?? 'select'} />}
    </Row>
  );
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function SettingControl({ sd, value, onChange, design, settings, docRange, recent, onRecent, labelId, segLayout }: SettingRowProps & { labelId: string; segLayout: SegLayout }): ReactNode {
  const c = sd.control;
  const mixed = isMixed(value);
  const label = t(sd.label);
  switch (c.kind) {
    case 'segmented':
    case 'select': {
      const opts = toSelectOptions(c.kind === 'segmented' ? c.options : resolveOptions(c, settings));
      const v = mixed ? null : typeof value === 'string' ? value : value === undefined || value === null ? null : String(value);
      // a stored value the list no longer offers stays visible as "<value> · missing"
      if (v !== null && !opts.some((o) => o.value === v)) opts.push({ value: v, label: t('{name} · missing', { name: v }), tone: 'warn' });
      if (c.kind === 'segmented' && opts.length <= 4 && segLayout !== 'select') {
        return <SegField labelledBy={labelId} value={v} options={opts.map((o) => ({ value: o.value, label: o.label, disabled: o.disabled }))} onChange={onChange} wrap={segLayout === 'wrap'} />;
      }
      return <Select labelledBy={labelId} label={label} className="w-full" value={v} placeholder={mixed ? t('Mixed') : t('None')} options={opts} onChange={onChange} />;
    }
    case 'multi': {
      const opts = toSelectOptions(resolveOptions(c, settings));
      const arr = !mixed && Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
      for (const v of arr) if (!opts.some((o) => o.value === v)) opts.push({ value: v, label: t('{name} · missing', { name: v }), tone: 'warn' });
      const mv = !mixed && arr.length === 0 && c.auto ? 'auto' : arr;
      return (
        <MultiSelect
          labelledBy={labelId}
          label={label}
          className="w-full"
          value={mv}
          auto={c.auto}
          max={c.max}
          placeholder={mixed ? t('Mixed') : t('None')}
          options={opts}
          onChange={(v) => onChange(v === 'auto' ? [] : v)}
        />
      );
    }
    case 'toggle':
      return <SwitchField labelledBy={labelId} checked={mixed ? null : value === true} onChange={onChange} />;
    case 'slider':
      return (
        <Slider
          labelledBy={labelId}
          label={label}
          className="w-full"
          mixed={mixed}
          value={mixed ? c.min : num(value, num(sd.default, c.min))}
          min={c.min}
          max={c.max}
          step={c.step}
          unit={c.unit}
          ticks={typeof sd.default === 'number' ? [sd.default] : undefined}
          onChange={onChange}
          onCommit={onChange}
        />
      );
    case 'stepper':
      return <Stepper labelledBy={labelId} label={label} value={mixed ? null : num(value, num(sd.default, 0))} placeholder={mixed ? t('Mixed') : '–'} min={c.min} max={c.max} step={c.step ?? 1} unit={c.unit} buttons width="7rem" onChange={onChange} />;
    case 'text':
      return <TextField labelledBy={labelId} value={mixed ? '' : typeof value === 'string' ? value : ''} placeholder={mixed ? t('Mixed') : undefined} maxLength={c.maxLength} multiline={c.multiline} onChange={onChange} />;
    case 'markdown':
      return (
        <div className="flex flex-col gap-1">
          <TextField labelledBy={labelId} value={mixed ? '' : typeof value === 'string' ? value : ''} placeholder={mixed ? t('Mixed') : t('Write Markdown …')} maxLength={c.maxLength} multiline rows={8} mono onChange={onChange} />
          <span className="text-2xs text-fg-3">{t('Headings, **bold**, *italic*, lists and links (http, https, mailto). HTML is shown as text.')}</span>
        </div>
      );
    case 'color': {
      const stored = mixed ? null : typeof value === 'string' ? value : null;
      return (
        <ColorField
          label={label}
          className="w-full"
          value={stored}
          mixed={mixed}
          onChange={(v) => onChange(v ?? sd.default)}
          swatches={themeSwatches(design, rolesOf(sd.default, stored))}
          themeColor={concreteColor(sd.default, design) ?? undefined}
          contrast={panelContrast(design, 'marks')}
          recent={recent}
          onRecent={onRecent}
        />
      );
    }
    case 'threshold':
      return <ThresholdControl sd={sd} value={value} onChange={onChange} label={label} />;
    case 'icon':
      return <IconPicker label={label} className="w-full" mixed={mixed} value={mixed ? null : typeof value === 'string' && value ? value : null} onChange={(v) => onChange(v ?? '')} />;
    case 'range': {
      const opts: SelectOption[] = [
        { value: 'dashboard', label: t('Dashboard'), hint: rangeLabel(docRange) },
        ...c.ranges.map((r) => ({ value: r, label: rangeLabel(r) })),
      ];
      const v = mixed ? null : typeof value === 'string' ? value : 'dashboard';
      return <Select labelledBy={labelId} label={label} className="w-full" value={v} placeholder={t('Mixed')} options={opts} onChange={onChange} />;
    }
  }
}

interface Pair {
  warn: number;
  crit: number;
}

function readPair(v: unknown): { warn: number | null; crit: number | null } | null {
  if (v === null || v === undefined || typeof v !== 'object') return null;
  const o = v as { warn?: unknown; crit?: unknown };
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return { warn: n(o.warn), crit: n(o.crit) };
}

/**
 * Threshold pair (§5.6.2). A stored null means "from the alert rule": the row says so and offers to set own
 * values; own values can be returned to the rule with "Use alert rule".
 */
function ThresholdControl({ sd, value, onChange, label }: { sd: SettingDef; value: Mixed<unknown>; onChange: (v: unknown) => void; label: string }) {
  const c = sd.control.kind === 'threshold' ? sd.control : { min: undefined, max: undefined, unit: undefined };
  const min = c.min ?? 0;
  const max = c.max ?? 100;
  const step = max - min > 20 ? 1 : 0.1;
  if (isMixed(value)) {
    return (
      <div className="flex items-center justify-between gap-2 text-2xs text-fg-3">
        <span>{t('Mixed')}</span>
        <LinkButton onClick={() => onChange(sd.default ?? null)}>{t('Use the same values')}</LinkButton>
      </div>
    );
  }
  const pair = readPair(value);
  const ruleDefault = sd.default === null || sd.default === undefined;
  if (!pair) {
    return (
      <div className="flex items-center justify-between gap-2 text-2xs text-fg-3">
        <span>{ruleDefault ? t('Follows the alert rule') : t('No thresholds')}</span>
        <LinkButton onClick={() => onChange({ warn: Math.round(min + (max - min) * 0.8), crit: Math.round(min + (max - min) * 0.9) })}>{t('Set own values')}</LinkButton>
      </div>
    );
  }
  const shown: Pair = { warn: pair.warn ?? Math.round(min + (max - min) * 0.8), crit: pair.crit ?? Math.round(min + (max - min) * 0.9) };
  return (
    <div className="flex flex-col gap-1.5">
      <ThresholdPair label={label} value={shown} onChange={(v) => onChange(v)} min={min} max={max} step={step} unit={c.unit} />
      {ruleDefault && (
        <div className="flex justify-end">
          <LinkButton onClick={() => onChange(null)}>{t('Use alert rule')}</LinkButton>
        </div>
      )}
    </div>
  );
}

