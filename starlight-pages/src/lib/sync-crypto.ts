import type { Side } from './sync-state.ts';

const utf8 = new TextEncoder();
const curve = { name: 'ECDH', namedCurve: 'P-256' };
const protocol = 'guitars-sync-v1';
export type Keys = { encryption: CryptoKey; routing: CryptoKey };

function encode(bytes: ArrayBuffer) {
	return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
export async function identity() {
	const keys = await crypto.subtle.generateKey(curve, false, ['deriveBits']);
	const id = encode(await crypto.subtle.exportKey('raw', keys.publicKey));
	return { id, privateKey: keys.privateKey };
}

// Ephemeral ECDH keys exist only during setup. Bind both public identities
// to the derived material, with separate purposes for display, routing and data.
export async function agree(local: Awaited<ReturnType<typeof identity>>, other: string) {
	if (local.id === other || !/^[A-Za-z0-9_-]{87}$/.test(other)) throw new Error('Invalid device.');
	const raw = Uint8Array.from(atob(other.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0));
	if (encode(raw.buffer) !== other) throw new Error('Non-canonical identity.');
	const publicKey = await crypto.subtle.importKey('raw', raw, curve, false, []);
	const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, local.privateKey, 256);
	const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey', 'deriveBits']);
	new Uint8Array(shared).fill(0);
	const side: Side = local.id < other ? 0 : 1;
	const salt = await crypto.subtle.digest('SHA-256', utf8.encode([local.id, other].sort().join('/')));
	const params = (purpose: string) => ({
		name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(protocol + '/' + purpose),
	});
	const encryption = await crypto.subtle.deriveKey(params('data'), material, { name: 'AES-GCM', length: 256 },
		false, ['encrypt', 'decrypt']);
	const routing = await crypto.subtle.deriveKey(params('routing'), material, { name: 'HMAC', hash: 'SHA-256', length: 256 },
		false, ['sign']);
	const verification = await crypto.subtle.deriveBits(params('verify'), material, 64);
	const display = Array.from(new Uint8Array(verification), n => n.toString(16).padStart(2, '0')).join('');
	return { side, keys: { encryption, routing }, fingerprint: display.match(/.{4}/g)!.join(' ').toUpperCase() };
}

export function channel(keys: Keys, side: Side, purpose: 'online' | 'file') {
	const params = (iv: Uint8Array<ArrayBuffer>, sender: Side) => ({
		name: 'AES-GCM', iv, additionalData: utf8.encode(protocol + '/' + purpose + '/' + sender),
	});
	return {
		async address(sender: Side) {
			return encode(await crypto.subtle.sign('HMAC', keys.routing, utf8.encode(protocol + '/' + sender)));
		},
		async seal(message: unknown) {
			const iv = crypto.getRandomValues(new Uint8Array(12));
			const body = await crypto.subtle.encrypt(params(iv, side), keys.encryption, utf8.encode(JSON.stringify(message)));
			const packet = new Uint8Array(iv.length + body.byteLength);
			packet.set(iv);
			packet.set(new Uint8Array(body), iv.length);
			return packet.buffer;
		},
		async open(packet: ArrayBuffer): Promise<unknown> {
			if (!(packet instanceof ArrayBuffer) || packet.byteLength < 28 || packet.byteLength > 20 * 1024 * 1024)
				throw new Error('Invalid sync message.');
			const bytes = new Uint8Array(packet);
			const paramsForSender = params(bytes.subarray(0, 12), side === 0 ? 1 : 0);
			const plain = await crypto.subtle.decrypt(paramsForSender, keys.encryption, bytes.subarray(12));
			return JSON.parse(new TextDecoder().decode(plain));
		},
	};
}
