import { type Env, forward } from "../../_lib/bridge";

// PRD V3-01: both repositories' progress and the DuelResult come back on GET /api/runs/:runId/events, like any other run.
export const onRequestPost: PagesFunction<Env> = ({ env, request }) => forward(env, request, "/bridge/duel");
