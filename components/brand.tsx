import Link from 'next/link';
import { cn } from '@/lib/utils';
import { siteConfig } from '@/lib/config';

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('brand-mark size-8', className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <circle cx="12.5" cy="17" r="6" fill="none" strokeWidth="2.2" className="stroke-primary-foreground" />
      <circle cx="19.5" cy="15" r="6" fill="none" strokeWidth="2.2" className="stroke-primary-foreground" />
    </svg>
  );
}

export function Brand({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn('brand-link flex items-center gap-2.5', className)} aria-label={`${siteConfig.name}, accueil`}>
      <BrandMark />
      <span className="font-display text-xl font-semibold tracking-tight">{siteConfig.name}</span>
    </Link>
  );
}
