import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../i18n';
import type { Status } from '../lib/api';

const STATUS_STYLE: Record<Status, string> = {
  PENDING: 'bg-warn-soft text-warn',
  ACTIVE: 'bg-ok-soft text-ok',
  SUSPENDED: 'bg-danger-soft text-danger',
  INACTIVE: 'bg-idle-soft text-ink-3',
};

export function StatusPill({ status }: { status: Status }) {
  const { t } = useT();
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${STATUS_STYLE[status]}`}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {t(`status.${status}`)}
    </span>
  );
}

/** <dialog> nativo: foco preso, Esc fecha, acessível sem biblioteca. */
export function Dialog(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  side?: boolean;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  const shape = props.side
    ? `ml-auto mr-0 h-dvh max-h-dvh w-full ${props.wide ? 'max-w-2xl' : 'max-w-md'} rounded-none sm:rounded-l-2xl`
    : `m-auto w-[calc(100%-24px)] ${props.wide ? 'max-w-2xl' : 'max-w-md'} rounded-2xl max-h-[calc(100dvh-24px)]`;

  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      className={`${shape} bg-surface p-0 text-ink shadow-[0_24px_60px_-12px_oklch(0.2_0.05_265/0.35)]`}
      aria-labelledby="dlg-title"
    >
      {props.open && (
        <div className="flex max-h-[inherit] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id="dlg-title" className="text-[16px] font-semibold tracking-[-0.01em]">{props.title}</h2>
              {props.description && <p className="mt-0.5 text-[13px] text-ink-2">{props.description}</p>}
            </div>
            <button className="btn btn-sm -mr-2 text-ink-3 hover:text-ink" onClick={props.onClose} aria-label={t('common.close')}>
              <X size={18} />
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-5">{props.children}</div>
          {props.footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3.5">{props.footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function Field(props: { label: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string; optional?: boolean }) {
  const { t } = useT();
  // Dica e erro ficam fora do <label> para não poluir o nome acessível do campo.
  return (
    <div className={`field ${props.className ?? ''}`}>
      <label className="field">
        <span className="label">
          {props.label}
          {props.optional && <span className="font-normal text-ink-3"> {t('form.optional')}</span>}
        </span>
        {props.children}
      </label>
      {props.error ? (
        <span className="text-[12.5px] text-danger" role="alert">{props.error}</span>
      ) : (
        props.hint && <span className="text-[12.5px] text-ink-3" aria-live="polite">{props.hint}</span>
      )}
    </div>
  );
}

export function Toasts({ items }: { items: { id: number; text: string; tone: 'ok' | 'error' }[] }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-xl px-4 py-2.5 text-[13.5px] font-medium shadow-[0_8px_24px_-6px_oklch(0.2_0.05_265/0.3)] ${
            t.tone === 'ok' ? 'bg-navy text-white' : 'bg-danger text-white'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
