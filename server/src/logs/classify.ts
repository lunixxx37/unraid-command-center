// Automatic categorisation and severity detection.
export const SEV = { DEBUG: 0, INFO: 1, WARNING: 2, ERROR: 3, CRITICAL: 4 } as const;
export const SEV_NAMES = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'];
export const CATEGORIES = ['system', 'kernel', 'docker', 'network', 'auth', 'ssh', 'firewall', 'application', 'unraid', 'hardware'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Classified { category: Category; severity: number; tags?: string[] }

const HW = /\b(ata\d+|nvme\d|mce|machine check|EDAC|thermal|temperature|over-?temp|smart|I\/O error|medium error|sector|hwmon|ACPI|PCIe Bus Error|AER|DMAR|i915|drm|usb \d|xhci)/i;
const NET = /\b(eth\d|bond\d|br\d|br-[0-9a-f]+|docker0|veth|vnet\d|shim-|link (is )?(up|down)|carrier|dhcp|entered (forwarding|disabled|blocking) state|promiscuous|NETDEV|r8125|macvlan|ipvlan)/i;
const FW = /\b(iptables|nftables|UFW|DROP|REJECT|IN=\S* OUT=)/;

function severityFromText(msg: string, base: number = SEV.INFO): number {
  if (/\b(kernel panic|panic|fatal|emerg|BUG:|Oops|Out of memory|oom-kill|Killed process|hung_task|blocked for more than|soft lockup|hard lockup|critical)\b/i.test(msg)) return SEV.CRITICAL;
  if (/\b(error|err\b|errno|exception|fail(ed|ure)?|traceback|segfault|corrupt|unable to|cannot|can't|I\/O error|timed out|timeout)\b/i.test(msg)) return Math.max(base, SEV.ERROR);
  if (/\b(warn(ing)?|deprecated|retry(ing)?|refused|denied|invalid|unsuccessful|degraded)\b/i.test(msg)) return Math.max(base, SEV.WARNING);
  if (/\b(debug|trace|verbose)\b/i.test(msg)) return SEV.DEBUG;
  return base;
}

/** Structured level markers in application logs (level=error, [ERR], WRN, " E ", JSON "level":"warn"). */
export function severityFromAppLine(line: string): number {
  const m =
    /(?:level|lvl|severity)["']?\s*[=:]\s*["']?(\w+)/i.exec(line) ??
    /\[(TRACE|DEBUG|DBG|INFO|INF|NOTICE|WARN|WARNING|WRN|ERROR|ERR|ERRO|CRIT|CRITICAL|FATAL|FTL|PANIC)\]/i.exec(line) ??
    /^\S*\s*(?:\S+\s+){0,3}(TRACE|DEBUG|DBG|INFO|INF|NOTICE|WARN|WARNING|WRN|ERROR|ERR|ERRO|CRIT|CRITICAL|FATAL|FTL)\b/.exec(line);
  if (m) {
    const l = m[1].toUpperCase();
    if (['TRACE', 'DEBUG', 'DBG'].includes(l)) return SEV.DEBUG;
    if (['INFO', 'INF', 'NOTICE'].includes(l)) return SEV.INFO;
    if (['WARN', 'WARNING', 'WRN'].includes(l)) return SEV.WARNING;
    if (['ERROR', 'ERR', 'ERRO'].includes(l)) return SEV.ERROR;
    if (['CRIT', 'CRITICAL', 'FATAL', 'FTL', 'PANIC'].includes(l)) return SEV.CRITICAL;
  }
  return severityFromText(line);
}

export function classifySyslog(app: string, msg: string): Classified {
  const a = app.toLowerCase();
  if (FW.test(msg) && /IN=/.test(msg)) return { category: 'firewall', severity: SEV.WARNING };
  if (a.startsWith('sshd') || a === 'sshd-session') {
    if (/Failed (password|publickey)|Invalid user|authentication failure|maximum authentication attempts|Connection closed by authenticating user|Disconnected from invalid user|banner exchange|not allowed because/i.test(msg))
      return { category: 'auth', severity: SEV.WARNING, tags: ['ssh', 'login-failed'] };
    if (/Accepted (password|publickey|keyboard)/i.test(msg)) return { category: 'auth', severity: SEV.INFO, tags: ['ssh', 'login-ok'] };
    if (/Accepted key|Postponed publickey|Connection from|Received disconnect|Disconnected from user|session (opened|closed)|Starting session|User child is on pid/i.test(msg)) return { category: 'ssh', severity: SEV.DEBUG };
    return { category: 'ssh', severity: severityFromText(msg) };
  }
  if (/pam_unix\(sshd/.test(msg)) return { category: 'ssh', severity: /authentication failure/.test(msg) ? SEV.WARNING : SEV.DEBUG };
  if (/unsuccessful login|login failed|authentication failed|invalid credentials/i.test(msg)) return { category: 'auth', severity: SEV.WARNING, tags: ['webgui', 'login-failed'] };
  if (/successful login/i.test(msg)) return { category: 'auth', severity: SEV.INFO, tags: ['webgui', 'login-ok'] };
  if (a === 'kernel') {
    if (/Out of memory|oom-kill|Killed process|invoked oom-killer/i.test(msg)) return { category: 'kernel', severity: SEV.CRITICAL, tags: ['oom'] };
    if (HW.test(msg)) return { category: 'hardware', severity: severityFromText(msg) };
    if (NET.test(msg)) return { category: 'network', severity: /entered (forwarding|disabled|blocking) state|renamed from|entered promiscuous|left promiscuous|link becomes ready/.test(msg) ? SEV.DEBUG : severityFromText(msg) };
    if (/elogind|Removed session|New session/.test(msg)) return { category: 'system', severity: SEV.DEBUG };
    return { category: 'kernel', severity: severityFromText(msg) };
  }
  if (/^(dockerd|containerd|docker|runc)/.test(a)) return { category: 'docker', severity: severityFromText(msg) };
  if (/^(emhttpd?|webgui|monitor|monitor_nchan|unraid|mover|parity|flash_backup|root|rc\.|unassigned|fix\.common|ca\.|dynamix|nchan|appdata|plugin|unbalanced|shfs|md|mdcmd|notify)/.test(a) || /^rc\./.test(a))
    return { category: 'unraid', severity: severityFromText(msg) };
  if (/^(smartd|smartctl|sensors|apcupsd|nut)/.test(a)) return { category: 'hardware', severity: severityFromText(msg) };
  if (/^(dhcpcd|avahi|nmbd|smbd|samba|wsdd|wsdd2|ntpd|chronyd|rpc|nfs|ntp|dnsmasq|ip|ifup|netatalk)/.test(a)) return { category: 'network', severity: severityFromText(msg) };
  if (/^(libvirtd|qemu|virtlogd|libvirt)/.test(a)) return { category: 'system', severity: severityFromText(msg), tags: ['vm'] };
  if (/^(nginx|php|php-fpm|ttyd|unraid-api)/.test(a)) return { category: 'application', severity: severityFromText(msg) };
  if (/^(crond|cron|rsyslogd|elogind|init|acpid|udevd|logrotate|sudo|su|login|agetty)/.test(a)) {
    if ((a === 'sudo' || a === 'su' || a === 'login') && /fail|incorrect|denied/i.test(msg)) return { category: 'auth', severity: SEV.WARNING, tags: ['login-failed'] };
    return { category: 'system', severity: severityFromText(msg) };
  }
  if (HW.test(msg)) return { category: 'hardware', severity: severityFromText(msg) };
  return { category: 'system', severity: severityFromText(msg) };
}
