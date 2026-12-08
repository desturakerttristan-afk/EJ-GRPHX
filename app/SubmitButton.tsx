'use client';

import { useFormStatus } from 'react-dom';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type SubmitButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'children'> & {
  children: ReactNode;
  pendingText?: string;
};

export default function SubmitButton({ children, pendingText = 'Saving…', className = 'btn', ...props }: SubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button
      {...props}
      className={`${className}${pending ? ' is-pending' : ''}`}
      type="submit"
      disabled={pending || props.disabled}
      aria-busy={pending}
    >
      {pending && <span className="submit-spinner" aria-hidden="true" />}
      {pending ? pendingText : children}
    </button>
  );
}
