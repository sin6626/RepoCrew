import { type Env, forward } from "../../_lib/bridge";

// PRD V2-01: answers come back as `message` events on GET /api/runs/:runId/events, like any other run.
export const onRequestPost: PagesFunction<Env> = ({ env, request }) => forward(env, request, "/bridge/ask");
