import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { TooltipProvider } from "./components/ui/tooltip";
import { initLang } from "./lib/i18n";
import { initTheme } from "./theme/theme";
import "./index.css";

initLang();
initTheme();

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<MotionConfig reducedMotion="user">
			<TooltipProvider>
				<App />
			</TooltipProvider>
		</MotionConfig>
	</StrictMode>,
);
