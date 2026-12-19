// Custom Dashboards – server module entry (spec docs/design/custom-dashboard.md, contract
// web/src/features/dashboards/api-types.ts). Tables are created by SCHEMA in db/db.ts.
import { errMsg } from '../util/misc.js';
import { purge } from './store.js';

export { registerDashboardRoutes, type AuditFn } from './routes.js';
export { LIMITS } from './limits.js';

/** Called from the hourly maintain() routine: purges soft-deleted dashboards and unreferenced assets. */
export function pruneDashboards(now = Date.now()) {
  try {
    const r = purge(now);
    if (r.dashboards || r.assets) console.log(`[cc] Dashboards: purged ${r.dashboards} deleted dashboard(s), ${r.assets} unused image(s)`);
  } catch (e) {
    console.error('[cc] Dashboard maintenance failed', errMsg(e));
  }
}
