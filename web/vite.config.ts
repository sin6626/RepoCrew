import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const PAGES_DEV = "http://127.0.0.1:8788";

export default defineConfig({
	plugins: [react(), tailwindcss()],
	server: {
		proxy: { "/api": PAGES_DEV, "/badge": PAGES_DEV },
	},
});
