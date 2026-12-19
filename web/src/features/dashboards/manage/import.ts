// Import (spec §12.2). The file is read and checked in the browser (MODEL parseExportFile with the widget registry),
// shown in the inline Import review, then created through the server (which checks it again). Data only: nothing in
// a file is executed, rendered as HTML or loaded from an external address; every id is replaced (parseExportFile).
// An embedded background image is uploaded as a same-origin asset BEFORE the dashboard is created.
import { getLatest } from '@/lib/live';
import { t } from '@/i18n';
import { dashboardsClient } from '../client';
import { rangeLabel, resolveRange } from '../data/range';
import type { SourceInfo } from '../data/sources';
import { allWidgets, countWidgets } from '../model/traverse';
import type { DashboardDoc, DashboardMeta, WidgetItem } from '../model/types';
import { parseExportFile, type NormalizeContext, type ValidationIssue } from '../model/validate';
import { createDashboard } from '../summary';
import { base64Bytes, imageHeaderSize, imageSizeAccepted } from '../model/imageSize';
import { decodeImageFile, processImage, type DecodedImage } from '../editor/properties/design/image';
import { countsAsUnavailable, resolveAvailability } from '../widgets/availability';
import type { AvailabilityInput, Option, OptionsContext, SettingDef, WidgetType } from '../widgets/types';
import { getWidgetType, isKnownWidgetType, widgetTypeDefaults } from '../widgets/registry';

export interface ImportCandidate {
  /** stable key of this review (a new file replaces the panel) */
  key: string;
  fileName: string;
  bytes: number;
  version: number | null;
  name: string | null;
  /** normalised document with new ids; null when the file cannot be used */
  doc: DashboardDoc | null;
  image: { dataUrl: string } | null;
  issues: ValidationIssue[];
  /** id the dashboard is created with (a link to the exported dashboard itself already points to it) */
  id?: string;
}

const keyOfRangeSetting = (type: string): string | null => getWidgetType(type)?.settings.find((s) => s.control.kind === 'range')?.key ?? null;

type Latest = <T = unknown>(topic: string) => T | undefined;

/** Messages of the checks against this server's live state; `refreshLiveChecks` replaces exactly these issues. */
export const LIVE_MSG = {
  unavailable: '‘{name}’ has no data source on this server and will show as unavailable.',
  missingOne: '{kind} "{value}" does not exist on this server. ‘{name}’ shows ‘Not found’ until another one is chosen.',
  missingMany: '{kind} "{value}" does not exist on this server. ‘{name}’ leaves it out.',
} as const;
const LIVE_MESSAGES = new Set<string>(Object.values(LIVE_MSG));

/** What a setting refers to (by setting key), for the message; other keys use the setting's own label. */
const SUBJECT: Record<string, string> = {
  iface: 'Network interface',
  ifaces: 'Network interface',
  container: 'Container',
  containers: 'Container',
  disk: 'Disk',
  disks: 'Disk',
  sensors: 'Sensor',
  service: 'Service check',
  ping: 'Ping target',
  target: 'Ping target',
  pools: 'Pool',
  selection: 'Disk, pool or share',
  gpu: 'GPU',
  engines: 'GPU engine',
};

type DynamicSetting = SettingDef & { control: { kind: 'select' | 'multi'; options: (ctx: OptionsContext) => Option[] } };
const isDynamic = (s: SettingDef): s is DynamicSetting => (s.control.kind === 'select' || s.control.kind === 'multi') && typeof s.control.options === 'function';

/**
 * Options of a dynamic setting computed from the live payloads. `ready` is false when the options do not depend on
 * a live topic (e.g. log categories) or when one of the topics has not delivered yet: then nothing can be said
 * about missing instances.
 */
function liveOptions(setting: DynamicSetting, settings: Record<string, unknown>, latest: Latest): { values: Set<string>; topics: string[]; ready: boolean } {
  const topics: string[] = [];
  let loaded = true;
  const rec = <T,>(topic: string): T | undefined => {
    topics.push(topic);
    const v = latest<T>(topic);
    if (v === undefined) loaded = false;
    return v;
  };
  let opts: Option[] = [];
  try {
    opts = setting.control.options({ latest: rec as OptionsContext['latest'], settings });
  } catch {
    loaded = false;
  }
  return { values: new Set(opts.filter((o) => !o.disabled).map((o) => o.value)), topics, ready: loaded && topics.length > 0 };
}

function chosenValues(setting: DynamicSetting, v: unknown): string[] {
  if (setting.control.kind === 'select') return typeof v === 'string' && v ? [v] : [];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [];
}

/** Settings merged with the type defaults, the effective variant and the shown name of a widget. */
function widgetContext(w: WidgetItem, def: WidgetType) {
  const defaults: Record<string, unknown> = {};
  for (const s of def.settings) defaults[s.key] = s.default;
  const settings = { ...defaults, ...(w.settings ?? {}) };
  const variant = w.variant ?? def.variants[0]?.value ?? '';
  const name = typeof w.title === 'string' && w.title.trim() ? w.title.trim() : t(def.name);
  return { settings, variant, name };
}

/** Dynamic settings of a widget that apply to its current settings and variant. */
function dynamicSettings(def: WidgetType, settings: Record<string, unknown>, variant: string): DynamicSetting[] {
  return def.settings.filter(isDynamic).filter((s) => !s.when || s.when(settings, variant));
}

/**
 * Per-widget checks against this server (§12.2), used as MODEL's `extraChecks` hook while the file is normalised:
 * - a widget without a data source here ("‘GPU Fan Speed’ has no data source on this server …");
 * - an interface, container, disk, sensor, service check, ping target, pool or GPU named in the settings that the
 *   current live payloads do not list. A check whose payload has not arrived yet is skipped (no false warning);
 *   `refreshLiveChecks` repeats it once the payloads are there.
 * `path` is the widget's location (e.g. `sections[1].items[3]`); issues point at the setting.
 */
export function liveWidgetChecks(w: WidgetItem, path: string, env: { sources: SourceInfo[] | undefined; latest?: Latest }): ValidationIssue[] {
  const def = getWidgetType(w.type);
  if (!def) return [];
  const latest = env.latest ?? (getLatest as Latest);
  const out: ValidationIssue[] = [];
  const { settings, variant, name } = widgetContext(w, def);
  if (env.sources) {
    const a = resolveAvailability(def, { sources: env.sources, latest: latest as AvailabilityInput['latest'], settings, variant });
    if (countsAsUnavailable(a)) {
      out.push({ severity: 'warning', path: `${path}.type`, message: LIVE_MSG.unavailable, args: { name } });
      return out; // no source: its instances cannot be checked either
    }
  }
  for (const s of dynamicSettings(def, settings, variant)) {
    const chosen = chosenValues(s, settings[s.key]);
    if (!chosen.length) continue;
    const opts = liveOptions(s, settings, latest);
    if (!opts.ready) continue;
    const kind = t(SUBJECT[s.key] ?? s.label);
    for (const value of chosen) {
      if (opts.values.has(value)) continue;
      out.push({ severity: 'warning', path: `${path}.settings.${s.key}`, message: s.control.kind === 'select' ? LIVE_MSG.missingOne : LIVE_MSG.missingMany, args: { kind, value, name } });
    }
  }
  return out;
}

/** Live topics whose payloads the instance checks of a document need (subscribed while the review is open). */
export function liveTopics(doc: DashboardDoc): string[] {
  const topics = new Set<string>();
  const none: Latest = () => undefined;
  for (const w of allWidgets(doc)) {
    const def = getWidgetType(w.type);
    if (!def) continue;
    const { settings, variant } = widgetContext(w, def);
    for (const s of dynamicSettings(def, settings, variant)) {
      if (!chosenValues(s, settings[s.key]).length) continue;
      for (const topic of liveOptions(s, settings, none).topics) topics.add(topic);
    }
  }
  return [...topics].sort();
}

/** Widgets that cannot show the dashboard range (needs the document's range, so it runs after normalising). */
export function rangeChecks(doc: DashboardDoc): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  walkWidgets(doc, (w, path) => {
    const def = getWidgetType(w.type);
    if (!def?.ranges?.length) return;
    const key = keyOfRangeSetting(w.type);
    const r = resolveRange(def.ranges, doc.range, key ? w.settings?.[key] : undefined);
    if (r.cause === 'nearest') {
      const { name } = widgetContext(w, def);
      out.push({ severity: 'warning', path: `${path}.settings${key ? `.${key}` : ''}`, message: '‘{name}’ cannot show {range}. It will show {shown}.', args: { name, range: rangeLabel(doc.range), shown: rangeLabel(r.range) } });
    }
  });
  return out;
}

/** Every widget with its location in the normalised document (doc.sections[i].items[j](.members[k])). */
function walkWidgets(doc: DashboardDoc, fn: (w: WidgetItem, path: string) => void) {
  doc.sections.forEach((s, si) =>
    s.items.forEach((it, ii) => {
      const p = `doc.sections[${si}].items[${ii}]`;
      if (it.kind === 'widget') fn(it, p);
      else it.members.forEach((m, mi) => fn(m, `${p}.members[${mi}]`));
    }),
  );
}

/**
 * Warnings `normalizeDoc` cannot produce on its own (§12.2), for a normalised document: missing data sources,
 * missing instances (live payloads) and unsupported ranges.
 */
export function serverChecks(doc: DashboardDoc, sources: SourceInfo[] | undefined, latest: Latest = getLatest as Latest): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  walkWidgets(doc, (w, path) => out.push(...liveWidgetChecks(w, path, { sources, latest })));
  out.push(...rangeChecks(doc));
  return out;
}

/**
 * Repeat the live checks of an open review (sources answered, payloads arrived). Returns the same object when
 * nothing changed, so it can be used in a state setter without re-render loops.
 */
export function refreshLiveChecks(c: ImportCandidate, sources: SourceInfo[] | undefined, latest: Latest = getLatest as Latest): ImportCandidate {
  if (!c.doc) return c;
  const doc = c.doc;
  const kept = c.issues.filter((i) => !LIVE_MESSAGES.has(i.message));
  const live: ValidationIssue[] = [];
  walkWidgets(doc, (w, path) => live.push(...liveWidgetChecks(w, path, { sources, latest })));
  const next = [...kept, ...live];
  const sig = (l: ValidationIssue[]) => JSON.stringify(l.map((i) => [i.severity, i.path, i.message, i.args ?? null]));
  return sig(next) === sig(c.issues) ? c : { ...c, issues: next };
}

/** Read and check a chosen or dropped file. Never throws. */
export async function readImportFile(file: File, opts: { existingIds: (id: string) => boolean; sources: SourceInfo[] | undefined }): Promise<ImportCandidate> {
  const base = { key: `${file.name}:${file.size}:${file.lastModified}:${Date.now()}`, fileName: file.name, bytes: file.size };
  const ctx: NormalizeContext = {
    knownType: isKnownWidgetType,
    typeDefaults: widgetTypeDefaults,
    dashboardExists: opts.existingIds,
    // missing sources and instances on this server, with the payloads known right now (refreshed by the review)
    extraChecks: (w, path) => liveWidgetChecks(w, path, { sources: opts.sources }),
  };
  let text = '';
  // the size check comes first and needs no read (parseExportFile repeats it with the same message)
  if (file.size <= 384 * 1024) {
    try {
      text = await file.text();
    } catch {
      return { ...base, version: null, name: null, doc: null, image: null, issues: [{ severity: 'error', path: '', message: 'The file could not be read.' }] };
    }
  }
  const res = parseExportFile(text, file.size, ctx);
  const issues = [...res.issues];
  if (res.doc) issues.push(...rangeChecks(res.doc));
  const fallbackName = file.name.replace(/\.json$/i, '').replace(/^ucc-dashboard-/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '').replace(/[-_]+/g, ' ').trim();
  return { ...base, version: res.version, name: res.name ?? (fallbackName || null), doc: res.doc, image: res.image, issues, id: res.id };
}

/**
 * The embedded image goes through the same path as an editor upload (SEC-1): the declared size was checked by the
 * review (checkImageDataUrl), here it is decoded and re-encoded to at most 3840 px (this also drops metadata), and
 * the real width and height are taken from the result. Without a canvas (very old browsers) the checked original
 * is kept with the size from its header.
 */
export async function prepareImportImage(dataUrl: string): Promise<{ dataUrl: string; width: number; height: number }> {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) throw new Error(t('The background image could not be read.'));
  const bytes = base64Bytes(m[2]);
  const size = imageHeaderSize(bytes, m[1] as 'jpeg' | 'png' | 'webp');
  if (!imageSizeAccepted(size)) throw new Error(t('The background image is larger than 8192 pixels per side.'));
  let img: DecodedImage;
  try {
    img = await decodeImageFile(new Blob([bytes as BlobPart], { type: `image/${m[1]}` }));
  } catch {
    throw new Error(t('The background image could not be read.'));
  }
  try {
    const p = processImage(img, 0);
    return { dataUrl: p.dataUrl, width: p.width, height: p.height };
  } catch {
    return { dataUrl, width: size!.w, height: size!.h };
  } finally {
    img.close();
  }
}

/**
 * Create the dashboard from a reviewed candidate: upload the image as an asset first, then create (cause 'import').
 * Throws the client error on failure.
 */
export async function importCandidate(c: ImportCandidate): Promise<DashboardMeta> {
  if (!c.doc) throw new Error(t('Cannot import'));
  let doc = c.doc;
  if (c.image && doc.design.background.kind === 'image') {
    const img = await prepareImportImage(c.image.dataUrl);
    const asset = await dashboardsClient.uploadAsset({ dataUrl: img.dataUrl });
    doc = { ...doc, design: { ...doc.design, background: { ...doc.design.background, asset: asset.hash, width: img.width, height: img.height } } };
  }
  return createDashboard(c.name || t('Imported dashboard'), doc, 'import', null, c.id);
}

/** Facts for the left column of the review. */
export function candidateFacts(c: ImportCandidate): { widgets: number; sections: number } {
  return c.doc ? { widgets: countWidgets(c.doc), sections: c.doc.sections.length } : { widgets: 0, sections: 0 };
}
