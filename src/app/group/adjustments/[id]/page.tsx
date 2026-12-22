import { EventDetail } from "../../../event-detail.tsx";

export default async function AdjustmentPage({ params }: { params: Promise<{ id: string }> }) {
  return <EventDetail id={(await params).id} />;
}
