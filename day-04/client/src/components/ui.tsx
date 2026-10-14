import { useEffect, useRef, type ReactNode } from 'react';

type ButtonVariant = 'primary' | 'gold' | 'ghost' | 'secondary';

export function GButton({
  children,
  onClick,
  variant = 'primary',
  disabled,
  type = 'button',
  className = '',
  title,
  'aria-label': ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  title?: string;
  'aria-label'?: string;
}) {
  const styles: Record<ButtonVariant, string> = {
    primary:
      'bg-[#C92C1B] text-white hover:bg-[#A92315] shadow-[0_6px_18px_rgba(201,44,27,0.4)]',
    gold: 'text-[#0B2026] font-bold hover:brightness-105 shadow-[0_6px_22px_rgba(232,184,90,0.4)]',
    secondary:
      'bg-[#176B53] text-white hover:bg-[#10513F] shadow-[0_6px_18px_rgba(23,107,83,0.35)]',
    ghost: 'bg-white/5 text-[#FFF8EB] hover:bg-white/10 border border-white/15',
  };
  const goldBg = variant === 'gold' ? { background: 'linear-gradient(135deg,#FFD27F,#E8B85A)' } : undefined;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      style={goldBg}
      className={`focusable inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-semibold transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Pill({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'gold' | 'green' | 'coral';
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: 'bg-white/8 text-[#D8E4E4] border-white/15',
    gold: 'text-[#FFE3A2] border-[rgba(232,184,90,0.5)] bg-[rgba(232,184,90,0.12)]',
    green: 'text-[#8fe3c0] border-[rgba(47,174,122,0.5)] bg-[rgba(47,174,122,0.14)]',
    coral: 'text-[#ffb3a8] border-[rgba(255,114,95,0.5)] bg-[rgba(255,114,95,0.14)]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  children,
  labelledBy,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  labelledBy?: string;
  size?: 'md' | 'lg';
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  const maxW = size === 'lg' ? 'max-w-3xl' : 'max-w-xl';
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        className="absolute inset-0 bg-[#030c10]/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={ref}
        className={`glass-strong anim-pop relative z-10 w-full ${maxW} max-h-[90vh] overflow-hidden`}
      >
        {children}
      </div>
    </div>
  );
}
