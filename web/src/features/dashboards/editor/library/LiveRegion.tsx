// Polite live region of the left panel (spec §13 "Announcements"). Several panel components may be mounted at
// once; only the first mounted one renders the region so a message is announced once.

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useAnnouncer } from './panelState';

const useOwners = create<{ owners: symbol[] }>(() => ({ owners: [] }));

export function LiveRegion() {
  const [me] = useState(() => Symbol('live'));
  useEffect(() => {
    useOwners.setState((s) => ({ owners: [...s.owners, me] }));
    return () => useOwners.setState((s) => ({ owners: s.owners.filter((x) => x !== me) }));
  }, [me]);
  const owner = useOwners((s) => s.owners[0] === me);
  const text = useAnnouncer((s) => s.text);
  const n = useAnnouncer((s) => s.n);
  if (!owner) return null;
  // the counter in the key re-creates the node so the same sentence is announced again
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      <span key={n}>{text}</span>
    </div>
  );
}
