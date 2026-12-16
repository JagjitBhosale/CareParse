import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { ComponentProps } from 'react'
const styles = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 disabled:opacity-50',
  {
    variants: {
      variant: { default: 'primary', outline: 'outline-btn', ghost: 'ghost', danger: 'danger' },
      size: { default: 'normal', sm: 'small', icon: 'icon' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)
export function Button({
  className,
  variant,
  size,
  asChild,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof styles> & { asChild?: boolean }) {
  const Tag = asChild ? Slot : 'button'
  return (
    <Tag data-slot="button" className={twMerge(styles({ variant, size }), className)} {...props} />
  )
}
