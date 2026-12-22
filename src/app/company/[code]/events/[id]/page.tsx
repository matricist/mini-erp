import { company } from "../../../../data.ts";
import { EventDetail } from "../../../../event-detail.tsx";

export default async function EventPage({ params }: { params: Promise<{ code: string; id: string }> }) {
  return <EventDetail id={(await params).id} entityId={(await company(params)).id} />;
}
