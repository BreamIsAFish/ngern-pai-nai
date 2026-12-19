import type { ReactNode } from 'react'
import Icon from './Icon'

interface Props {
  title: string
  label?: string
  children: ReactNode
  footer?: ReactNode
  onClose(): void
  headerAction?: ReactNode
  level?: 1 | 2
}

/** A bottom sheet that scrolls on its own and keeps its footer above the safe area. */
export default function Sheet({ title, label, children, footer, onClose, headerAction, level = 1 }: Props) {
  return <div className={`sheet-layer level-${level}`} role="dialog" aria-modal="true" aria-label={label ?? title}>
    <button aria-label="Close" className="sheet-scrim" onClick={onClose} tabIndex={-1} type="button" />
    <section className="sheet">
      <header className="sheet-header">
        <button aria-label="Close" className="sheet-close" onClick={onClose} type="button"><Icon name="close" size={20} /></button>
        <h2>{title}</h2>
        <span className="sheet-header-action">{headerAction}</span>
      </header>
      <div className="sheet-body">{children}</div>
      {footer && <footer className="sheet-footer">{footer}</footer>}
    </section>
  </div>
}

interface ConfirmProps { title: string; message: string; confirmLabel: string; busy?: boolean; danger?: boolean; onConfirm(): void; onCancel(): void }

/** In-app confirmation; the iOS web view does not show window.confirm. */
export function ConfirmDialog({ title, message, confirmLabel, busy, danger, onConfirm, onCancel }: ConfirmProps) {
  return <div className="confirm-layer" role="alertdialog" aria-modal="true" aria-label={title}>
    <button aria-label="Cancel" className="sheet-scrim" onClick={onCancel} tabIndex={-1} type="button" />
    <section className="confirm-card">
      <h3>{title}</h3>
      <p>{message}</p>
      <div className="confirm-actions">
        <button className="ghost-action" onClick={onCancel} type="button">Cancel</button>
        <button className={danger ? 'danger-action' : 'primary-action'} disabled={busy} onClick={onConfirm} type="button">{confirmLabel}</button>
      </div>
    </section>
  </div>
}
