import type { DealTimelineItem, WorkspaceDeal } from "../../data/workspace";
import { GranolaDealPanel } from "../granola/GranolaDealPanel";

export function KeyDealMeetings({ events, deal }: { events: DealTimelineItem[]; deal: WorkspaceDeal }) {
  const meetings = events.filter((event) => event.category === "Key Meeting / Call");

  return (
    <section className="py-10" aria-labelledby="key-deal-meetings-title">
      <header className="mb-7">
        <h2 className="type-h2 text-text-main" id="key-deal-meetings-title">
          Key deal meetings
        </h2>
        <p className="mt-2 text-sm text-muted">
          Meeting names and dates from your activity calendar.
        </p>
      </header>

      <GranolaDealPanel deal={deal} />

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-left text-sm">
          <caption className="sr-only">Key deal meetings</caption>
          <thead>
            <tr className="border-b border-outline-variant text-muted">
              <th className="pb-3 pr-6 font-medium" scope="col">Meeting name</th>
              <th className="pb-3 pr-6 font-medium" scope="col">Date</th>
            </tr>
          </thead>
          <tbody>
            {meetings.map((meeting) => (
              <tr className="border-b border-outline-variant" key={meeting.id}>
                <th className="py-5 pr-6 font-medium text-text-main" scope="row">{meeting.title}</th>
                <td className="whitespace-nowrap py-5 pr-6 tabular-nums text-muted">
                  <time dateTime={meeting.date}>{meeting.timestamp}</time>
                </td>
              </tr>
            ))}
            {meetings.length === 0 && (
              <tr>
                <td className="py-10 text-center text-sm leading-6 text-muted" colSpan={2}>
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
