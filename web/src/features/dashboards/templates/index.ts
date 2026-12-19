// Dashboard templates (spec §3.3, §3.5). The JSON files use the export format of §12 with placeholder ids;
// buildFromTemplate() copies a template with new ids. Template names are proper names and stay English; section
// titles are translated once at creation and are user data afterwards (§5.6.3). Widget titles are unset.

import { t } from '@/i18n';
import { remapIds } from '../model/remap';
import { countWidgets } from '../model/traverse';
import type { DashboardDoc, DashboardExport, PresetId } from '../model/types';
import blank from './blank.json';
import dockerOverview from './docker-overview.json';
import hardwareMonitoring from './hardware-monitoring.json';
import mainOverview from './main-overview.json';
import minimal from './minimal.json';
import networkMonitoring from './network-monitoring.json';
import noc from './noc.json';
import security from './security.json';

export type TemplateId = 'blank' | 'main-overview' | 'network-monitoring' | 'hardware-monitoring' | 'security' | 'docker-overview' | 'minimal' | 'noc';

export interface TemplateDef {
  id: TemplateId;
  /** proper name, English in every locale (Blank: use templateDisplayName for the translated label) */
  name: string;
  preset: PresetId;
  widgets: number;
  /** the template document with placeholder ids (read-only; for blueprints). Use buildFromTemplate to create. */
  doc: DashboardDoc;
}

// The JSON imports are typed structurally by TypeScript; tests validate every file with normalizeDoc.
const FILES: Record<TemplateId, DashboardExport> = {
  blank: blank as unknown as DashboardExport,
  'main-overview': mainOverview as unknown as DashboardExport,
  'network-monitoring': networkMonitoring as unknown as DashboardExport,
  'hardware-monitoring': hardwareMonitoring as unknown as DashboardExport,
  security: security as unknown as DashboardExport,
  'docker-overview': dockerOverview as unknown as DashboardExport,
  minimal: minimal as unknown as DashboardExport,
  noc: noc as unknown as DashboardExport,
};

/** Display order of the template row: Blank first (§3.3). */
export const TEMPLATE_IDS: readonly TemplateId[] = ['blank', 'main-overview', 'network-monitoring', 'hardware-monitoring', 'security', 'docker-overview', 'minimal', 'noc'];

export const TEMPLATES: readonly TemplateDef[] = TEMPLATE_IDS.map((id) => {
  const f = FILES[id];
  return { id, name: f.name, preset: f.doc.design.preset, widgets: countWidgets(f.doc), doc: f.doc };
});

export function isTemplateId(id: unknown): id is TemplateId {
  return typeof id === 'string' && (TEMPLATE_IDS as readonly string[]).includes(id);
}

export function getTemplate(id: string): TemplateDef | undefined {
  return TEMPLATES.find((tp) => tp.id === id);
}

/** Label on the template card: the proper name; Blank is translated ("Blank dashboard"). */
export function templateDisplayName(id: TemplateId): string {
  return id === 'blank' ? t('Blank dashboard') : FILES[id].name;
}

/** Name of a dashboard created from the template (made unique by the server): Blank yields "New dashboard". */
export function templateCreatedName(id: TemplateId): string {
  return id === 'blank' ? t('New dashboard') : FILES[id].name;
}

/** A fresh document from a template: deep copy, new ids, section titles translated once. Throws for unknown ids. */
export function buildFromTemplate(id: TemplateId): DashboardDoc {
  const f = FILES[id];
  if (!f) throw new Error(`Unknown dashboard template: ${String(id)}`);
  const { doc } = remapIds(f.doc);
  for (const s of doc.sections) if (typeof s.title === 'string' && s.title) s.title = t(s.title);
  return doc;
}
