import React from "react";
import { X } from "lucide-react";

export function OperationDialog({
  title,
  onClose,
  children,
  busy = false,
  error,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  busy?: boolean;
  error?: string;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  const modal = React.useRef<HTMLDialogElement>(null);
  const close = React.useRef(onClose);
  close.current = onClose;
  const blocked = React.useRef(busy);
  blocked.current = busy;
  const titleId = React.useId();
  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = modal.current;
    dialog?.showModal();
    (
      root.current?.querySelector<HTMLElement>("input,select,textarea") ||
      root.current?.querySelector<HTMLElement>("button")
    )?.focus();
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={modal}
      className="op-overlay"
      aria-labelledby={titleId}
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        if (!blocked.current) close.current();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={root}
        className="op-panel op-dialog"
      >
        <header className="op-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button
            className="op-button"
            type="button"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        {error && (
          <p role="alert" className="op-feedback">
            {error}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
