// Import review (spec §12.2): inline panel at the top of the management screen, never a modal.
// Left: file facts · middle: issue list (severity icon with its own shape, location in the file in mono, one sentence
// that says what is wrong and what will happen; at most 6 rows, then "Show all <n>") · right: Import / Cancel.
// The panel's left edge follows the highest severity.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileJson, Info, LoaderCircle, OctagonAlert, TriangleAlert } from 'lucide-react';
import { Button, Pill } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useTopic } from '@/lib/live';
import { DEVICE_NAMES } from '../render/device';
import { highestSeverity, type IssueSeverity, type ValidationIssue } from '../model/validate';
import type { DashboardPrefs } from '../model/types';
import { formatKiB } from './export';
import { candidateFacts, type ImportCandidate } from './import';
import { customDevices, sectionsLabel, themeName, widgetsLabel } from './format';

const VISIBLE = 6;
const ORDER: Record<IssueSeverity, number> = { error: 0, warning: 1, adjusted: 2 };

function SeverityIcon({ s }: { s: IssueSeverity }) {
  if (s === 'error') return <OctagonAlert className="cd-m-iss-icon text-crit-fg" aria-label={t('Error')} />;
  if (s === 'warning') return <TriangleAlert className="cd-m-iss-icon text-warn-fg" aria-label={t('Warning')} />;
  return <Info className="cd-m-iss-icon text-info-fg" aria-label={t('Adjusted')} />;
}

/** "doc.sections[2].items[0].type" → "sections[2].items[0].type"; the file itself → "file". */
function displayPath(p: string): string {
  const s = p.replace(/^doc\.?/, '');
  return s || t('file');
}

function issueText(i: ValidationIssue): string {
  return t(i.message, i.args);
}

/** Subscribes to one live topic while the review is open and reports when its first payload is there. */
function TopicWatch({ topic, onLoaded }: { topic: string; onLoaded: () => void }) {
  const loaded = useTopic<unknown>(topic).ts !== null;
  useEffect(() => {
    if (loaded) onLoaded();
  }, [loaded, onLoaded]);
  return null;
}

/**
 * Keeps the payloads the instance checks need (interfaces, containers, disks, sensors …) subscribed while a review is
 * open; `onLoaded` re-runs the checks when a topic delivers its first payload (§12.2 warnings, `refreshLiveChecks`).
 */
export function ImportLiveTopics({ topics, onLoaded }: { topics: string[]; onLoaded: () => void }) {
  return (
    <>
      {topics.map((topic) => (
        <TopicWatch key={topic} topic={topic} onLoaded={onLoaded} />
      ))}
    </>
  );
}

export interface ImportReviewProps {
  candidate: ImportCandidate;
  prefs: DashboardPrefs | null;
  busy: boolean;
  onImport: () => void;
  onCancel: () => void;
}

export function ImportReview({ candidate: c, prefs, busy, onImport, onCancel }: ImportReviewProps) {
  const [all, setAll] = useState(false);
  const titleId = useId();
  const importRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const sorted = useMemo(() => [...c.issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]), [c.issues]);
  const sev = highestSeverity(c.issues);
  const blocked = !c.doc || sev === 'error';
  const counts = { error: 0, warning: 0, adjusted: 0 };
  for (const i of c.issues) counts[i.severity]++;
  const facts = candidateFacts(c);
  const shown = all ? sorted : sorted.slice(0, VISIBLE);

  // a new review takes focus (its primary action, or Cancel when the file cannot be used)
  useEffect(() => {
    setAll(false);
    const el = blocked ? cancelRef.current : importRef.current;
    el?.focus({ preventScroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.key]);

  const devices = c.doc ? [DEVICE_NAMES.desktop, ...customDevices(c.doc).map((d) => DEVICE_NAMES[d])].map((n) => t(n)).join(', ') : null;

  return (
    <section className="cd-m-imp" data-sev={sev} aria-labelledby={titleId} role="region">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={titleId} className="label-micro flex-1">
            {t('Import review')}
          </h2>
          {counts.error > 0 && <Pill tone="crit">{tn(counts.error, '{n} error', '{n} errors')}</Pill>}
          {counts.warning > 0 && <Pill tone="warn">{tn(counts.warning, '{n} warning', '{n} warnings')}</Pill>}
          {counts.adjusted > 0 && <Pill tone="info">{tn(counts.adjusted, '{n} adjusted', '{n} adjusted')}</Pill>}
          {!c.issues.length && <Pill tone="ok">{t('No issues')}</Pill>}
        </div>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="cd-m-imp-file" aria-hidden>
            <FileJson className="size-[1.125rem]" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-medium text-fg-1">{c.name ?? c.fileName}</div>
            <div className="num truncate text-2xs text-fg-3">
              {c.fileName} · {formatKiB(c.bytes)}
              {c.version !== null ? ` · ${t('format v{v}', { v: c.version })}` : ''}
            </div>
          </div>
        </div>
        {c.doc && (
          <div className="text-xs text-fg-3">
            {widgetsLabel(facts.widgets)} · {sectionsLabel(facts.sections)} · {t('theme {name}', { name: themeName(c.doc, prefs) })}
            {devices ? ` · ${t('layouts {list}', { list: devices })}` : ''}
          </div>
        )}
      </div>

      <div className="min-w-0">
        {sorted.length > 0 ? (
          <ul className="cd-m-iss" aria-label={t('Issues')}>
            {shown.map((i, n) => (
              <li key={`${i.path}:${n}`}>
                <SeverityIcon s={i.severity} />
                <span className="cd-m-iss-path" title={displayPath(i.path)}>
                  {displayPath(i.path)}
                </span>
                <span className="cd-m-iss-text">{issueText(i)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-2">{t('The file was read without changes. Nothing will differ on this server.')}</p>
        )}
        {sorted.length > VISIBLE && (
          <button type="button" className="cc-link mt-1.5 text-xs" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? t('Show fewer') : t('Show all {n}', { n: sorted.length })}
          </button>
        )}
        <p className="mt-2 text-2xs text-fg-3">{t('Imported files are read as data only. Scripts, HTML and external addresses in a file are never executed or loaded.')}</p>
      </div>

      <div className="cd-m-imp-actions">
        <Button ref={importRef} variant="primary" onClick={onImport} disabled={blocked || busy} aria-busy={busy || undefined} icon={busy ? <LoaderCircle className="cd-m-spin size-3.5" aria-hidden /> : undefined}>
          {blocked ? t('Cannot import') : t('Import as new dashboard')}
        </Button>
        <Button ref={cancelRef} variant="tertiary" onClick={onCancel} disabled={busy}>
          {t('Cancel')}
        </Button>
      </div>
    </section>
  );
}
