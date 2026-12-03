import type { VariantProps } from 'class-variance-authority';
import { cva } from 'class-variance-authority';

export { default as Badge } from './Badge.vue';

/** Shared shape of the status variants: 22 high, caption text, no border colour. */
const STATUS_BADGE_CLASS =
  'h-5.5 gap-1.5 border-transparent py-0 text-caption font-medium';

export const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-xs font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary/90',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90',
        destructive:
          'border-transparent bg-destructive text-white [a&]:hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60',
        outline:
          'text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground',
        success: `${STATUS_BADGE_CLASS} bg-status-ok-bg text-status-ok-fg`,
        warning: `${STATUS_BADGE_CLASS} bg-status-warn-bg text-status-warn-fg`,
        danger: `${STATUS_BADGE_CLASS} bg-status-danger-bg text-status-danger-fg`,
        neutral: `${STATUS_BADGE_CLASS} bg-status-neutral-bg text-status-neutral-fg`,
        agent: `${STATUS_BADGE_CLASS} bg-agent-subtle text-agent-text`,
      },
      size: {
        default: '',
        sm: 'h-4',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
export type BadgeVariants = VariantProps<typeof badgeVariants>;

type BadgeVariant = NonNullable<BadgeVariants['variant']>;

/** Dot colour per variant; variants without a status colour take the text colour. */
export const badgeDotClasses: Partial<Record<BadgeVariant, string>> = {
  success: 'bg-status-ok',
  warning: 'bg-status-warn',
  danger: 'bg-status-danger',
  neutral: 'bg-status-neutral',
  agent: 'bg-agent',
};

/** Spinner colour per variant; the agent variant is the only one with its own. */
export const badgeSpinnerClasses: Partial<Record<BadgeVariant, string>> = {
  agent: 'text-agent',
};
