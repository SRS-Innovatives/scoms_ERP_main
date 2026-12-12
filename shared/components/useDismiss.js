import { useEffect } from 'react';

/**
 * Closes a pop-up menu on a click / tap anywhere outside it, or on Esc — so it never has to be
 * closed by clicking its own button again. `ref` wraps both the button and the menu.
 *   const ref = useRef(null);
 *   useDismiss(ref, open, () => setOpen(false));
 *   <div ref={ref}> <button …/> {open && <menu/>} </div>
 */
export function useDismiss(ref, open, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, onClose]);
}

export default useDismiss;
