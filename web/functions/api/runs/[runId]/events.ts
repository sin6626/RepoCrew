import { type Env, forward } from "../../../_lib/bridge";

export const onRequestGet: PagesFunction<Env, "runId"> = ({ env, request, params }) => {
	const after = new URL(request.url).searchParams.get("after") ?? "-1";
	const path = `/bridge/runs/${encodeURIComponent(String(params.runId))}/events?after=${encodeURIComponent(after)}`;
	return forward(env, request, path);
};
