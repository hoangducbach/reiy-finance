import { Skeleton } from '@/components/ui/skeleton';

/** Static stand-in with the deck's shape, so nothing shifts when the client island arrives. */
export function DeckFallback() {
  return (
    <div aria-busy="true" className="min-h-dvh bg-background">
      <div className="mx-auto h-16 w-full max-w-[1440px] px-5 md:px-8" />
      <div className="mx-auto w-full max-w-[1440px] px-5 md:px-8 lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)_17rem] lg:gap-10 xl:grid-cols-[14rem_minmax(0,1fr)_19rem] xl:gap-16">
        <div className="hidden flex-col gap-3 py-10 lg:flex">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
        <div className="flex flex-col gap-6 py-10">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-12 w-full max-w-xl" />
          <Skeleton className="h-5 w-full max-w-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
        <div className="hidden py-10 lg:block">
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    </div>
  );
}
