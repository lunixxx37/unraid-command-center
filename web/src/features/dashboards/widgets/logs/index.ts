// Logs & Events widgets (spec §7.9), in catalogue order.
import type { WidgetType } from '../types';
import { criticalErrors } from './CriticalErrors';
import { eventTimeline } from './EventTimeline';
import { logStream } from './LogStream';
import { recentEvents } from './RecentEvents';
import { warningOverview } from './WarningOverview';

export const LOG_WIDGETS: WidgetType[] = [logStream, recentEvents, criticalErrors, warningOverview, eventTimeline];
