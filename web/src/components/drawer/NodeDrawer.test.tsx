import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { buildGraph } from "../../lib/graph";
import { fileUrl } from "../../lib/links";
import { flask } from "../../lib/testFixtures";
import { numberFindings } from "../revisions/numbering";
import { NodeDrawerBody } from "./NodeDrawer";

const analysis = flask("en");
const graph = buildGraph({ map: analysis.map, audit: analysis.audit, excerpts: analysis.excerpts });
const revisions = numberFindings(analysis.audit!);

test("Detail drawer renders a KEY FILES strip right below the summary, before Upstream, Downstream and Auditor's notes", () => {
	const node = graph.nodes.find((candidate) => candidate.data.node.files.length >= 2)?.data.node ?? graph.nodes[0].data.node;
	const chosen = node.files[1]?.path ?? node.files[0].path;
	const html = renderToStaticMarkup(
		<NodeDrawerBody
			current={node}
			graph={graph}
			analysis={analysis}
			revisions={revisions}
			ask={null}
			lang="en"
			selectedFile={chosen}
			onSelectFile={() => {}}
			onSelectNode={() => {}}
		/>,
	);

	const stripAt = html.indexOf('data-key-files-strip=""');
	const upstreamAt = html.indexOf(">Upstream<");
	const downstreamAt = html.indexOf(">Downstream<");
	const filesAt = html.indexOf(">Files<");

	expect(stripAt).toBeGreaterThan(0);
	expect(stripAt).toBeLessThan(upstreamAt);
	expect(upstreamAt).toBeLessThan(downstreamAt);
	expect(downstreamAt).toBeLessThan(filesAt);

	// Every key file appears in the top strip with a pinned-commit GitHub link and in the full Files code viewer.
	for (const file of node.files) {
		expect(html).toContain(file.path);
		expect(html).toContain(`href="${fileUrl(analysis.repo, file)}"`);
		expect(html).toContain('rel="noopener noreferrer"');
	}

	// The selected file is marked active in both the top chip strip and the Files viewer.
	expect(html).toContain(`aria-pressed="true" title="${chosen}"`);
	expect(html).toContain(`data-file-path="${chosen}" data-active="true"`);
});
