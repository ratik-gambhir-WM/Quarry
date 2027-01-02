export function granolaError(cause: unknown) {
  const status = typeof cause === "object" && cause !== null && "status" in cause ? cause.status : undefined;
  const message = cause instanceof Error ? cause.message : typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string" ? cause.message : "Granola could not be reached.";
  const next = status === 400 ? "Check your personal API key and try again." : status === 409 ? "Connect Granola or replace your key in Settings."
    : status === 403 ? "Access was denied. Check your Granola and deal permissions."
    : status === 404 ? "Choose another note with the requested summary or transcript."
    : status === 503 ? "Try again when Granola is available."
    : "Try again. If an import was accepted, retrying the same note will not create a duplicate.";
  return { message: `${message} ${next}`, needsConnection: status === 409, status };
}
