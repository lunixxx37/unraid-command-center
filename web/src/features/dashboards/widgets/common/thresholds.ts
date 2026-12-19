// Effective thresholds of a widget: the stored setting, else the alert rule's values (no invented limits),
// else a fallback given by the widget (e.g. RAM 85 % / 92 %).
import { useMemo } from 'react';
import { useRuleThresholds } from '@/pages/overview/kit';
import { levelTone } from '@/components/ui/meters';
import { readThresholds } from './settings';

export interface Thresholds {
  warn?: number;
  crit?: number;
}

/**
 * @param settings widget settings
 * @param key setting key of the threshold pair (default 'thresholds')
 * @param ruleMetric alert rule metric id whose warn/crit are the default (e.g. 'cpu.total'); omit for none
 * @param fallback used when neither the setting nor a rule defines a value
 */
export function useThresholds(settings: Record<string, unknown>, key = 'thresholds', ruleMetric?: string, fallback?: Thresholds): Thresholds {
  const rule = useRuleThresholds(ruleMetric ?? '');
  const stored = settings[key];
  return useMemo(() => {
    const own = readThresholds(stored);
    if (own && (own.warn !== undefined || own.crit !== undefined)) return own;
    if (ruleMetric && (rule.warn !== undefined || rule.crit !== undefined)) return rule;
    return fallback ?? {};
    // fallback is a literal at call sites; compare by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, ruleMetric, rule, fallback?.warn, fallback?.crit]);
}

/** Tone of a value against thresholds (undefined = normal). */
export function thresholdTone(v: number | null | undefined, th: Thresholds): 'warn' | 'crit' | undefined {
  return levelTone(v, th.warn, th.crit);
}
