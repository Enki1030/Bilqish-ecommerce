import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function OwnerDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="owner-dialog" aria-labelledby={titleId} onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="owner-dialog-panel">
        <header><h2 id={titleId}>{title}</h2><button type="button" className="owner-control owner-icon-control" aria-label="Tutup" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
        {children}
      </div>
    </dialog>
  );
}
