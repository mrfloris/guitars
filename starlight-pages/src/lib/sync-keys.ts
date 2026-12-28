import type { Keys } from './sync-crypto.ts';

// IndexedDB can persist non-extractable CryptoKeys without serializing them
// into the notebook, a backup, or the user's clipboard.
function access(slot: string, operation: 'get' | 'put' | 'delete', keys?: Keys): Promise<Keys | undefined> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open('guitars-device-keys', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('keys');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			try {
				const tx = db.transaction('keys', operation === 'get' ? 'readonly' : 'readwrite');
				const store = tx.objectStore('keys');
				const result = operation === 'put' ? store.put(keys, slot) :
					operation === 'delete' ? store.delete(slot) : store.get(slot);
				tx.oncomplete = () => resolve(operation === 'get' ? result.result : undefined);
				tx.onabort = () => reject(tx.error);
			} catch (error) { reject(error); }
			finally { db.close(); }
		};
	});
}
export async function readKeys(slot: string) {
	const keys = await access(slot, 'get');
	if (!keys?.encryption || !keys.routing) throw new Error('Missing device keys.');
	return keys;
}
export async function saveKeys(slot: string, keys: Keys) {
	await access(slot, 'put', keys);
	await readKeys(slot);
}
export async function discardKeys(slot: string) {
	try { await access(slot, 'delete'); }
	catch { /* The disconnected notebook no longer references this slot. */ }
}
