export function PageLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="bg-muted h-7 w-48 animate-pulse rounded" />
      <div className="bg-muted h-40 w-full animate-pulse rounded-xl" />
    </div>
  );
}
