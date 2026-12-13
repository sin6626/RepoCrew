import { type Env, forward } from "../../_lib/bridge";

export const onRequestPost: PagesFunction<Env> = ({ env, request }) => forward(env, request, "/bridge/runs");
