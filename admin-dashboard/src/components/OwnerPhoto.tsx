import { useRef, useState } from 'react';
import { UploadCloud, type LucideIcon } from 'lucide-react';

export type PhotoProgress = { title: string; detail: string; done?: number; total?: number };

export function PhotoDrop({ title, detail, multiple, busy, onFiles, icon: Icon = UploadCloud }:
  { title: string; detail?: string; multiple?: boolean; busy?: boolean; onFiles: (files: File[]) => void; icon?: LucideIcon }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div className="owner-photo-drop" data-dragging={dragging} aria-busy={busy}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); if (!busy) setDragging(true); } }}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false); }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        if (!busy && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
      }}>
      <button type="button" disabled={busy} className="owner-photo-picker" onClick={() => input.current?.click()}>
        <Icon size={23} aria-hidden="true" />
        <span>{title}</span>{detail && <small>{detail}</small>}
      </button>
      <input ref={input} type="file" accept="image/*" multiple={multiple} aria-label={title} hidden
        onChange={event => { if (!busy && event.target.files?.length) onFiles(Array.from(event.target.files)); event.target.value = ''; }} />
    </div>
  );
}

export function PhotoProgressCard({ progress }: { progress: PhotoProgress }) {
  return (
    <div className="owner-photo-progress" role="status">
      <strong>{progress.title}</strong>
      <p>{progress.detail}</p>
      <progress aria-label={progress.title} max={progress.total ?? 1} value={progress.done} />
    </div>
  );
}
