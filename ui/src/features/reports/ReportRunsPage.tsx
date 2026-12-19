import { useParams } from "@tanstack/react-router";
import { ReportRunList } from "./ReportRunList";
import "../alerting/alerting.css";
import "./reports.css";

/**
 * The runs of one report (board Redesign089, frame 7): when, what started it, the result in words
 * with what happened and what to do. Nothing of the files themselves is kept.
 */
export function ReportRunsPage() {
  const { reportId } = useParams({ from: "/_app/reports/$reportId/runs" });
  return <ReportRunList reportId={reportId} />;
}
