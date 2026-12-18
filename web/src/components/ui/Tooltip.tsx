// Lightweight tooltip (portal, 300 ms delay; on touch a tap shows it).
import { cloneElement, isValidElement, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Tip({ content, children, delay = 300, placement = 'top' }: { content: ReactNode; children: ReactElement; delay?: number; placement?: 'top' | 'bottom' | 'right' }) {
  const [pos, setPos] = useState<{ x: number; y: number; place: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (!content || !isValidElement(children)) return children;
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    let place = placement;
    if (place === 'top' && r.top < 60) place = 'bottom';
    const x = place === 'right' ? r.right + 8 : r.left + r.width / 2;
    const y = place === 'top' ? r.top - 8 : place === 'bottom' ? r.bottom + 8 : r.top + r.height / 2;
    setPos({ x, y, place });
  };
  const props: any = children.props;
  const child = cloneElement(children as ReactElement<any>, {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseEnter?.(e);
      const el = e.currentTarget;
      timer.current = setTimeout(() => show(el), delay);
    },
    onMouseLeave: (e: React.MouseEvent) => {
      props.onMouseLeave?.(e);
      if (timer.current) clearTimeout(timer.current);
      setPos(null);
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      props.onFocus?.(e);
      show(e.currentTarget);
    },
    onBlur: (e: React.FocusEvent) => {
      props.onBlur?.(e);
      setPos(null);
    },
  });
  return (
    <>
      {child}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            className="cc-popover cc-tooltip"
            style={{
              left: pos.x,
              top: pos.y,
              transform: pos.place === 'top' ? 'translate(-50%, -100%)' : pos.place === 'bottom' ? 'translate(-50%, 0)' : 'translate(0, -50%)',
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
