// German translations of the management fixes: "Recently deleted" (restore soft-deleted dashboards for 7 days) and
// the import review's checks against this server (missing interfaces, containers, disks, sensors …, §12.2).
export const cdFixManage: Record<string, string> = {
  // recently deleted
  'Recently deleted': 'Zuletzt gelöscht',
  'Deleted dashboards can be restored for 7 days.': 'Gelöschte Dashboards lassen sich 7 Tage lang wiederherstellen.',
  'deleted {time}': 'gelöscht {time}',
  'removed within a day': 'wird innerhalb eines Tages entfernt',
  'removed in {n} day': 'wird in {n} Tag entfernt',
  'removed in {n} days': 'wird in {n} Tagen entfernt',
  'Restore': 'Wiederherstellen',
  'Restore ‘{name}’': '‚{name}‘ wiederherstellen',
  'Restored ‘{name}’': '‚{name}‘ wiederhergestellt',
  'It can be restored under ‘Recently deleted’ for 7 days.': 'Es lässt sich 7 Tage lang unter ‚Zuletzt gelöscht‘ wiederherstellen.',
  // import review: instances that do not exist on this server
  '{kind} "{value}" does not exist on this server. ‘{name}’ shows ‘Not found’ until another one is chosen.': '{kind} „{value}“ existiert auf diesem Server nicht. ‚{name}‘ zeigt ‚Nicht gefunden‘, bis eine andere Auswahl getroffen wird.',
  '{kind} "{value}" does not exist on this server. ‘{name}’ leaves it out.': '{kind} „{value}“ existiert auf diesem Server nicht. ‚{name}‘ lässt die Auswahl weg.',
  'Network interface': 'Netzwerk-Interface',
  'Container': 'Container',
  'Disk': 'Platte',
  'Sensor': 'Sensor',
  'Service check': 'Dienstprüfung',
  'Ping target': 'Ping-Ziel',
  'Pool': 'Pool',
  'Disk, pool or share': 'Platte, Pool oder Freigabe',
  'GPU': 'GPU',
  'GPU engine': 'GPU-Engine',
};
