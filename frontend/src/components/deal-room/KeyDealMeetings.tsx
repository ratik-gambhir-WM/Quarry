import type { DealTimelineItem } from "../../data/workspace";
import { Button } from "../ui/stealth/button";

export function KeyDealMeetings({ events }: { events: DealTimelineItem[] }) {
  const meetings = events.filter((event) => event.category === "Key Meeting / Call");

  return (
    <section className="py-10" aria-labelledby="key-deal-meetings-title">
      <header className="mb-7">
        <h2 className="type-h2 text-text-main" id="key-deal-meetings-title">
          Key deal meetings
        </h2>
        <p className="mt-2 text-sm text-muted">
          Meeting details and transcripts, together.
        </p>
      </header>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-text-main">Granola is not connected</p>
          <p className="mt-1 text-sm leading-6 text-muted" id="granola-connection-note">
            Connect Granola to bring meeting transcripts into this deal. Integration coming soon.
          </p>
        </div>
        <Button type="button" variant="secondary" className="self-start sm:self-auto" aria-describedby="granola-connection-note">
          Connect Granola
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-left text-sm">
          <caption className="sr-only">Key deal meetings and transcript availability</caption>
          <thead>
            <tr className="border-b border-outline-variant text-muted">
              <th className="pb-3 pr-6 font-medium" scope="col">Meeting name</th>
              <th className="pb-3 pr-6 font-medium" scope="col">Date</th>
              <th className="pb-3 font-medium" scope="col">Transcript</th>
            </tr>
          </thead>
          <tbody>
            {meetings.map((meeting) => (
              <tr className="border-b border-outline-variant" key={meeting.id}>
                <th className="py-5 pr-6 font-medium text-text-main" scope="row">{meeting.title}</th>
                <td className="whitespace-nowrap py-5 pr-6 tabular-nums text-muted">
                  <time dateTime={meeting.date}>{meeting.timestamp}</time>
                </td>
                <td className="py-5 text-muted">Connect Granola to access</td>
              </tr>
            ))}
            {meetings.length === 0 && (
              <tr>
                <td className="py-10 text-center text-sm leading-6 text-muted" colSpan={3}>
                  No key meetings yet. Log an activity as a Key Meeting / Call to add one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
