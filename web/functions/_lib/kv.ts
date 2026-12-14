// The Functions read KV through this one function type, so their lookups are unit-tested without Workers.
export type KvRead = (key: string) => Promise<string | null>;

/** The JSON a key holds, or null when the key (or the pointer that names it) is missing. Throws when KV itself fails. */
export async function readJson<T>(read: KvRead, key: string | null): Promise<T | null> {
	const text = key ? await read(key) : null;
	return text ? (JSON.parse(text) as T) : null;
}
