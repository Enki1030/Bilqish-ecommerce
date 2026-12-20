import { useEffect, useState } from 'react';
import { OwnerDialog } from './OwnerDialog';

type Notice = { title: string; message: string; confirmLabel?: string; settle: (accepted: boolean) => void };

export function useOwnerFeedback() {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => () => { notice?.settle(false); }, [notice]);

  function request(message: string, title: string, confirmLabel?: string) {
    return new Promise<boolean>(settle => setNotice({ title, message, confirmLabel, settle }));
  }

  function finish(accepted: boolean) {
    notice?.settle(accepted);
    setNotice(null);
  }

  return {
    alert: (message: string, title = 'Periksa isian') => request(message, title),
    confirm: (message: string, title: string, confirmLabel: string) => request(message, title, confirmLabel),
    dialog: notice && <OwnerDialog title={notice.title} onClose={() => finish(false)}>
      <p className="owner-notice-message">{notice.message}</p>
      <footer className="owner-dialog-actions">
        {notice.confirmLabel ? <button type="button" className="owner-control" onClick={() => finish(false)}>Batal</button> : <span />}
        <button type="button" className="owner-control owner-control-primary" onClick={() => finish(true)}>{notice.confirmLabel ?? 'Mengerti'}</button>
      </footer>
    </OwnerDialog>,
  };
}
