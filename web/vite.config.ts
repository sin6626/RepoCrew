import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const PAGES_DEV = "http://127.0.0.1:8788";

// Merry Shipmas visitor analytics (PRD V1-09, W1): production builds only, and only when a project slug is set.
// Vite escapes attribute values, so a slug cannot break out of data-project.
function shipmasAnalytics(slug: string | undefined): Plugin {
	return {
		name: "repocrew-shipmas-u-js",
		apply: "build",
		transformIndexHtml() {
			if (!slug) return [];
			return [{ tag: "script", attrs: { defer: true, src: "https://app.merryshipmas.com/u.js", "data-project": slug }, injectTo: "head" }];
		},
	};
}

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), "VITE_");
	return {
		plugins: [react(), tailwindcss(), shipmasAnalytics(env.VITE_MS_PROJECT_SLUG?.trim())],
		server: {
			proxy: { "/api": PAGES_DEV, "/badge": PAGES_DEV },
		},
	};
});
