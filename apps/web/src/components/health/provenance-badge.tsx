'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { ProvenanceSheet, type ProvenanceMetadata } from './provenance-sheet';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ProvenanceBadgeProps {
  source?: string | null;
  metadata?: ProvenanceMetadata | null;
  className?: string;
}

export function ProvenanceBadge({ source, metadata, className }: ProvenanceBadgeProps) {
  const [isOpen, setIsOpen] = React.useState(false);

  if (!source && !metadata?.sourceName) return null;

  const displaySource = source || metadata?.sourceName || 'Unknown';
  const hasDetails = Boolean(metadata);

  return (
    <>
      <button
        type="button"
        onClick={() => hasDetails && setIsOpen(true)}
        disabled={!hasDetails}
        aria-label={`Data source: ${displaySource}${hasDetails ? '. Click to view provenance details.' : ''}`}
        className={cn(
          'inline-flex items-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-full',
          hasDetails ? 'cursor-pointer hover:opacity-80' : 'cursor-default',
          className,
        )}
      >
        <Badge variant="secondary" className="gap-1 text-[11px] font-normal py-0 px-2">
          <span>{displaySource}</span>
          {hasDetails && <Info className="h-3 w-3 text-slate-400" aria-hidden="true" />}
        </Badge>
      </button>

      {hasDetails && <ProvenanceSheet open={isOpen} onOpenChange={setIsOpen} metadata={metadata} />}
    </>
  );
}
