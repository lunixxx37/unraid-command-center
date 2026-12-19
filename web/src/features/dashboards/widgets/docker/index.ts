// Docker widgets (spec §7.8), read-only. Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { dkrOverview } from './Overview';
import { dkrRunning } from './Running';
import { dkrCpu, dkrNet, dkrRam } from './ContainerMetrics';
import { dkrStatus } from './Status';

export const DOCKER_WIDGETS: WidgetType[] = [dkrOverview, dkrRunning, dkrCpu, dkrRam, dkrNet, dkrStatus];
