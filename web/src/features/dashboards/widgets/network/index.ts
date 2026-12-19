// Network widgets (spec §7.6), in catalogue order. Collected by widgets/registry.ts.
import type { WidgetType } from '../types';
import { netConns } from './conns';
import { netDistribution } from './distribution';
import { netErrors } from './errors';
import { netHistory } from './history';
import { netIfaces } from './ifaces';
import { netDown, netUp } from './speed';
import { netThroughput } from './throughput';

export const NETWORK_WIDGETS: WidgetType[] = [netDown, netUp, netThroughput, netHistory, netConns, netIfaces, netErrors, netDistribution];
