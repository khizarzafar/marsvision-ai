"use client";

import { useEffect, useRef } from "react";
import Icon from "./Icon";

/**
 * Accessible pop-up built on the browser's own <dialog> element. showModal() gives us, for
 * free: focus moves into the dialog, Tab stays inside it, Esc closes it, and the page
 * behind can't be clicked.
 */
export default function Modal({ open, title, onClose, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="modal neu" aria-labelledby="modal-title" onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="row-between" style={{ marginBottom: "1rem" }}>
        <h2 id="modal-title" style={{ margin: 0, fontSize: "1.3rem" }}>{title}</h2>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
      </div>
      {open && children}
    </dialog>
  );
}
