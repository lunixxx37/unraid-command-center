// Next run of a cron entry (5 fields, lists, ranges, steps), including the Unraid guard "[[ $(date +%e) -le 7 ]]".

function field(spec: string, min: number, max: number): Set<number> | null {
  if (spec === '*') return null;
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const m = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part.trim());
    if (!m) return new Set();
    const a = m[1] === '*' ? min : Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : m[1] === '*' || m[3] ? max : a;
    const step = m[3] ? Number(m[3]) : 1;
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return out;
}

export function nextCron(expr: string, command = '', from = Date.now()): number | null {
  const p = expr.trim().split(/\s+/);
  if (p.length < 5) return null;
  const [mi, ho, dm, mo, dw] = [field(p[0], 0, 59), field(p[1], 0, 23), field(p[2], 1, 31), field(p[3], 1, 12), field(p[4], 0, 7)];
  const guard = /\$\(date \+%e\)\s*-le\s*(\d+)/.exec(command);
  const dayMax = guard ? Number(guard[1]) : null;
  const dowOk = (d: number) => !dw || dw.has(d) || (d === 0 && dw.has(7));
  const start = new Date(from);
  for (let i = 0; i < 400; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    if (mo && !mo.has(day.getMonth() + 1)) continue;
    const domHit = !dm || dm.has(day.getDate());
    const dowHit = dowOk(day.getDay());
    const dayHit = dm && dw ? domHit || dowHit : domHit && dowHit;
    if (!dayHit) continue;
    if (dayMax !== null && day.getDate() > dayMax) continue;
    const hours = ho ? [...ho].sort((a, b) => a - b) : Array.from({ length: 24 }, (_, k) => k);
    const mins = mi ? [...mi].sort((a, b) => a - b) : Array.from({ length: 60 }, (_, k) => k);
    for (const h of hours)
      for (const m of mins) {
        const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
        if (t > from) return t;
      }
  }
  return null;
}
