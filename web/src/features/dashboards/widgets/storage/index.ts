// Storage widgets (spec §7.5), in catalogue order. Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { stoArray } from './array';
import { stoIo } from './io';
import { stoOverview } from './overview';
import { stoSmart } from './smart';
import { stoTemps } from './temps';
import { stoUsage } from './usage';

export const STORAGE_WIDGETS: WidgetType[] = [stoOverview, stoUsage, stoTemps, stoIo, stoSmart, stoArray];
