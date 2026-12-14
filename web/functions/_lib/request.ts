/**
 * Every POST body must be declared JSON. A cross-site page can only send text/plain, form or multipart bodies without a
 * CORS preflight, and this site answers no preflight, so another site cannot spend a visitor's rate limits.
 */
export function acceptsBody(method: string, contentType: string | null): boolean {
	return method !== "POST" || /^application\/json\s*(;|$)/i.test((contentType ?? "").trim());
}
