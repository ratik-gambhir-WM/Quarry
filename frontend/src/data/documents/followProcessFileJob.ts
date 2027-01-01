import type { ProcessFileJobEvent, QuarryApi } from "../../contracts/quarryApi";

/** Follow an admitted job; reconnecting never submits the document again. */
export function followProcessFileJob(
  api: Pick<QuarryApi, "subscribeToProcessFileJob">,
  jobId: string,
  handlers: {
    isCurrent: () => boolean;
    onEvent: (event: ProcessFileJobEvent) => void;
    onReconnect: () => void;
  },
) {
  let stopped = false;
  let connection = 0;
  let retryDelay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe = () => {};
  const disconnect = () => {
    connection++;
    const stop = unsubscribe;
    unsubscribe = () => {};
    stop();
  };
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    disconnect();
  };
  function connect() {
    if (stopped || !handlers.isCurrent()) return;
    const attempt = ++connection;
    const current = () => !stopped && handlers.isCurrent() && connection === attempt;
    const reconnect = () => {
      if (!current()) return;
      disconnect();
      handlers.onReconnect();
      if (stopped || !handlers.isCurrent()) return;
      timer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 10000);
    };
    try {
      const cleanup = api.subscribeToProcessFileJob(jobId, {
        onConnectionError: reconnect,
        onEvent(event) {
          if (!current()) return;
          retryDelay = 1000;
          if (["completed", "skipped", "failed"].includes(event.status)) stop();
          handlers.onEvent(event);
        },
      });
      // A synchronous terminal replay or disconnect may precede cleanup's return.
      if (current()) unsubscribe = cleanup;
      else cleanup();
    } catch {
      reconnect();
    }
  }
  connect();
  return stop;
}
