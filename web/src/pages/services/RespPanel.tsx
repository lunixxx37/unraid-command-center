// Panel whose header actions (filter chips, toggles) move into their own row above the content on smartphones,
// so the panel header does not overflow.
import { Panel, type PanelProps } from '@/components/ui';
import { useMedia } from '@/lib/hooks';

export function RespPanel({ actions, children, flush, ...rest }: PanelProps) {
  const narrow = useMedia('(max-width: 639px)');
  if (!narrow || !actions) return <Panel actions={actions} flush={flush} {...rest}>{children}</Panel>;
  return (
    <Panel flush={flush} {...rest}>
      <div className={`flex flex-wrap items-center gap-1.5 ${flush ? 'px-3 pb-1 pt-3' : 'mb-3'}`}>{actions}</div>
      {children}
    </Panel>
  );
}
