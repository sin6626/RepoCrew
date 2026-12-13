import { describe, expect, it } from "vitest";
import { ERROR_CODES, RECOVERY, actionKey } from "./errors";
import { LANGS, t } from "./i18n";
import { errorFixtureCodes } from "./testFixtures";

describe("error recovery (PRD 5.7)", () => {
	it("covers exactly the error codes the backend fixtures know", () => {
		expect([...ERROR_CODES].sort()).toEqual(errorFixtureCodes());
	});

	it("has a message and actions for every code in every language", () => {
		for (const code of ERROR_CODES) {
			const recovery = RECOVERY[code];
			expect(recovery.actions.length).toBeGreaterThan(0);
			for (const lang of LANGS) {
				expect(t(recovery.message, { seconds: 30 }, lang)).not.toMatch(/^errors\.|\{/);
				for (const action of recovery.actions) expect(t(actionKey(action), { seconds: 30 }, lang)).not.toMatch(/^actions\.|\{/);
			}
		}
	});

	it("matches the PRD recovery table", () => {
		expect(RECOVERY.invalid_input.actions).toEqual(["edit_input"]);
		expect(RECOVERY.client_rate_limited).toMatchObject({ actions: ["wait", "use_cached"], countdown: true });
		expect(RECOVERY.github_rate_limited.countdown).toBe(true);
		expect(RECOVERY.backend_unavailable.actions).toContain("pick_preset");
		expect(RECOVERY.agent_timeout.actions).toEqual(["retry"]);
	});
});
