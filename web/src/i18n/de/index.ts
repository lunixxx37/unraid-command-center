// German dictionary, merged from per-area files (each area owns its file).
import { common } from './common';
import { shell } from './shell';
import { components } from './components';
import { lib } from './lib';
import { overview } from './overview';
import { hardware } from './hardware';
import { vms } from './vms';
import { storage } from './storage';
import { network } from './network';
import { traffic } from './traffic';
import { geo } from './geo';
import { docker } from './docker';
import { logs } from './logs';
import { security } from './security';
import { alerts } from './alerts';
import { services } from './services';
import { settings } from './settings';

// Custom Dashboard: one dictionary file per module (cd-*.ts), picked up automatically.
const cdFiles = import.meta.glob<Record<string, Record<string, string>>>('./cd-*.ts', { eager: true });
const cd: Record<string, string> = Object.assign({}, ...Object.values(cdFiles).flatMap((m) => Object.values(m)));

export const de: Record<string, string> = {
  // cd first: existing area dictionaries win on shared keys
  ...cd,
  ...common,
  ...shell,
  ...components,
  ...lib,
  ...overview,
  ...hardware,
  ...vms,
  ...storage,
  ...network,
  ...traffic,
  ...geo,
  ...docker,
  ...logs,
  ...security,
  ...alerts,
  ...services,
  ...settings,
};
