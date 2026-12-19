// Export JSON (spec §12.1): downloads the SAVED version immediately (no dialog) as
// ucc-dashboard-<name-slug>-<yyyy-mm-dd>.json, with a background image embedded as a data URL fetched from the
// same-origin asset route. Toast "Exported ‘<name>’ · <size>"; with an unsaved draft it adds "The draft is not
// included." No values, history, credentials or user information are part of the file.
import { toast } from '@/components/ui';
import { useAuth } from '@/lib/api';
import { intlLocale, t } from '@/i18n';
import { dashboardsClient, errorMessage } from '../client';
import { buildExport, exportFileName } from '../model/validate';
import type { DashboardDoc, DashboardMeta } from '../model/types';

/** "18.4 KiB" (1 KiB = 1,024 bytes, §1 markers). */
export function formatKiB(bytes: number): string {
  const kib = bytes / 1024;
  const n = kib < 100 ? Math.round(kib * 10) / 10 : Math.round(kib);
  return t('{n} KiB', { n: n.toLocaleString(intlLocale(), { maximumFractionDigits: 1 }) });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });
}

/** Fetch a stored background image and return it as a data URL (null when it cannot be read). */
export async function fetchAssetDataUrl(hash: string): Promise<string | null> {
  try {
    const r = await fetch(dashboardsClient.assetUrl(hash), { credentials: 'same-origin' });
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!/^image\/(jpeg|png|webp)$/.test(blob.type)) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

function download(fileName: string, text: string): number {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoke after the browser has taken the download
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return blob.size;
}

/**
 * Export a dashboard. `saved` may be passed when the caller already holds the saved document (list, view cache);
 * otherwise it is fetched. Returns true on success. Shows its own toasts.
 */
export async function exportDashboard(meta: Pick<DashboardMeta, 'id' | 'name' | 'hasDraft'>, saved?: DashboardDoc | null): Promise<boolean> {
  try {
    let doc = saved ?? null;
    let hasDraft = meta.hasDraft;
    let name = meta.name;
    if (!doc) {
      const r = await dashboardsClient.get(meta.id);
      doc = r.saved;
      hasDraft = r.meta.hasDraft;
      name = r.meta.name;
    }
    let imageDataUrl: string | null = null;
    if (doc.design.background.kind === 'image') imageDataUrl = await fetchAssetDataUrl(doc.design.background.asset);
    // an image that cannot be read is not exported; the file then falls back to the solid background on import
    const out = buildExport(name, doc, { appVersion: useAuth.getState().version ?? 'unknown', imageDataUrl, sourceId: meta.id });
    const size = download(exportFileName(name), JSON.stringify(out, null, 2));
    const notes: string[] = [];
    if (hasDraft) notes.push(t('The draft is not included.'));
    if (doc.design.background.kind === 'image' && !imageDataUrl) notes.push(t('The background image could not be read and is not included.'));
    toast({ tone: 'ok', title: t('Exported ‘{name}’ · {size}', { name, size: formatKiB(size) }), detail: notes.join(' ') || undefined });
    return true;
  } catch (e) {
    toast({ tone: 'crit', title: t('Could not export ‘{name}’', { name: meta.name }), detail: errorMessage(e) });
    return false;
  }
}
