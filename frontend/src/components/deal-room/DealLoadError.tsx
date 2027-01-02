import { Button } from "../ui/button";

export function DealLoadError({
  actionLabel = "Retry",
  message,
  onRetry,
  title,
}: {
  actionLabel?: string;
  message: string;
  onRetry: () => void;
  title: string;
}) {
  return (
    <section className="flex min-h-screen items-center justify-center p-8" role="alert">
      <div className="max-w-lg rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center">
        <h1 className="text-lg font-semibold text-text-main">{title}</h1>
        <p className="mt-2 text-sm text-muted">{message}</p>
        <Button className="mt-4" onClick={onRetry} type="button">
          {actionLabel}
        </Button>
      </div>
    </section>
  );
}
