import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as AlertPrimitive from '@radix-ui/react-alert-dialog';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Slot } from '@radix-ui/react-slot';
import { Check, ChevronDown, LoaderCircle, X } from 'lucide-react';
import { cn } from '../lib/utils';

type ButtonProps = React.ComponentProps<'button'> & { asChild?: boolean; size?: 'default' | 'sm' | 'lg' | 'icon'; variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' };
export function Button({ asChild, variant = 'default', size: _size, className, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  const variants = {
    default: 'bg-primary text-primary-foreground hover:bg-primary/90',
    secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
    outline: 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
    ghost: 'hover:bg-accent hover:text-accent-foreground',
    destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
  };
  return <Component className={cn('inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap px-4 py-2 text-sm sm:h-9 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0', variants[variant], className)} {...props} />;
}
export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input className={cn('h-11 w-full border border-input bg-background px-3 py-1 text-base shadow-sm sm:h-9 sm:text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)} {...props} />;
}
export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea className={cn('min-h-20 w-full border border-input bg-background px-3 py-2 text-base shadow-sm sm:text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)} {...props} />;
}
export function Label({ className, ...props }: React.ComponentProps<'label'>) { return <label className={cn('text-sm font-medium', className)} {...props} />; }
export function Spinner({ className, ...props }: React.ComponentProps<typeof LoaderCircle>) { return <LoaderCircle aria-label="Loading" className={cn('size-4 animate-spin', className)} {...props} />; }

export const Dialog = DialogPrimitive.Root;
export function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal><DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" /><DialogPrimitive.Content className={cn('fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border border-border bg-background p-6 shadow-dialog outline-none', className)} {...props}>{children}<DialogPrimitive.Close className="absolute top-4 right-4 rounded opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /><span className="sr-only">Close</span></DialogPrimitive.Close></DialogPrimitive.Content></DialogPrimitive.Portal>;
}
export function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('flex flex-col gap-1.5 text-center sm:text-left', className)} {...props} />; }
export function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />; }
export function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) { return <DialogPrimitive.Title className={cn('text-lg leading-none font-semibold', className)} {...props} />; }
export function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) { return <DialogPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />; }

export const AlertDialog = AlertPrimitive.Root;
export const AlertDialogTrigger = AlertPrimitive.Trigger;
export function AlertDialogContent({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Content>) {
  return <AlertPrimitive.Portal><AlertPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" /><AlertPrimitive.Content className={cn('fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border border-border bg-background p-6 shadow-dialog outline-none', className)} {...props} /></AlertPrimitive.Portal>;
}
export const AlertDialogHeader = DialogHeader;
export const AlertDialogFooter = DialogFooter;
export function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Title>) { return <AlertPrimitive.Title className={cn('text-lg font-semibold', className)} {...props} />; }
export function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Description>) { return <AlertPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />; }
export function AlertDialogCancel({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Cancel>) { return <AlertPrimitive.Cancel className={cn('inline-flex h-9 items-center justify-center border border-input bg-background px-4 text-sm font-medium hover:bg-accent', className)} {...props} />; }
export function AlertDialogAction({ className, ...props }: React.ComponentProps<typeof AlertPrimitive.Action>) { return <AlertPrimitive.Action className={cn('inline-flex h-9 items-center justify-center bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90', className)} {...props} />; }

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export function SelectTrigger({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Trigger>) { return <SelectPrimitive.Trigger className={cn('flex h-9 items-center justify-between border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} {...props}>{children}<SelectPrimitive.Icon><ChevronDown className="size-4 opacity-50" /></SelectPrimitive.Icon></SelectPrimitive.Trigger>; }
export function SelectContent({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Content>) { return <SelectPrimitive.Portal><SelectPrimitive.Content className={cn('relative z-[60] min-w-32 overflow-hidden border border-border bg-popover text-popover-foreground shadow-lg', className)} {...props}><SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport></SelectPrimitive.Content></SelectPrimitive.Portal>; }
export function SelectItem({ className, children, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) { return <SelectPrimitive.Item className={cn('relative flex cursor-default items-center py-1.5 pr-2 pl-8 text-sm outline-none focus:bg-accent data-[disabled]:opacity-50', className)} {...props}><span className="absolute left-2"><SelectPrimitive.ItemIndicator><Check className="size-4" /></SelectPrimitive.ItemIndicator></span><SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText></SelectPrimitive.Item>; }

export function Card({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('border border-border bg-card text-card-foreground shadow-card', className)} {...props} />; }
export function CardHeader({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('p-6', className)} {...props} />; }
export function CardTitle({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('text-lg font-semibold', className)} {...props} />; }
export function CardContent({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('px-6 pb-6', className)} {...props} />; }
export function Empty({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center', className)} {...props} />; }
export function EmptyHeader({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('flex max-w-sm flex-col items-center gap-2', className)} {...props} />; }
export function EmptyMedia({ className, variant: _variant, ...props }: React.ComponentProps<'div'> & { variant?: 'icon' }) { return <div className={cn('mb-2 flex size-12 items-center justify-center bg-muted', className)} {...props} />; }
export function EmptyTitle({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('text-lg font-semibold', className)} {...props} />; }
export function EmptyDescription({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('text-sm text-muted-foreground', className)} {...props} />; }
export function EmptyContent({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('flex gap-2', className)} {...props} />; }

export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('animate-pulse rounded bg-muted', className)} {...props} />; }
export function Checkbox({ checked, onCheckedChange, ...props }: Omit<React.ComponentProps<'input'>, 'type' | 'onChange'> & { onCheckedChange?: (checked: boolean) => void }) {
  return <input type="checkbox" checked={checked} onChange={(e) => onCheckedChange?.(e.target.checked)} className="size-5 accent-primary" {...props} />;
}
export function Switch(props: Omit<React.ComponentProps<'input'>, 'type' | 'onChange'> & { onCheckedChange?: (checked: boolean) => void }) { return <Checkbox role="switch" {...props} />; }
export const Drawer = DialogPrimitive.Root;
export function DrawerContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal><DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" /><DialogPrimitive.Content className={cn('fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-2xl border bg-background shadow-dialog outline-none', className)} {...props}>{children}</DialogPrimitive.Content></DialogPrimitive.Portal>;
}
export function DrawerHeader({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('p-5', className)} {...props} />; }
export function DrawerFooter({ className, ...props }: React.ComponentProps<'div'>) { return <div className={cn('p-5', className)} {...props} />; }
export const DrawerTitle = DialogPrimitive.Title;
