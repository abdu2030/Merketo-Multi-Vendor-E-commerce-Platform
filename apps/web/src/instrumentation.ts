import type { Instrumentation } from "next";
import { reportProblem } from "@/lib/report-problem";

/** Next.js calls this when this server can't make a page. */
export const onRequestError: Instrumentation.onRequestError = (error, _request, { routePath }) => reportProblem(error, routePath);
