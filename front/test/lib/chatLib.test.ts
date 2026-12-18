/**
 * @jest-environment node
 */

import { ChatLib, SenderDataForChat } from '../../lib/ChatLib'
import { webcrypto } from "node:crypto";
import { RsaLib, KeyPair } from "../../lib/Crypto/RsaLib";

jest.setTimeout(30000); // generating 2048-bit RSA keys can be slow (pi5 runner)

let snowdenKeys: KeyPair;
let mitnickKeys: KeyPair;
let u1: SenderDataForChat;
let u2: SenderDataForChat;

beforeAll(async () => {
    // RsaLib uses window.crypto, AesLib uses crypto: expose both in the node environment
    if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = globalThis;

    snowdenKeys = await RsaLib.generateRSAKeyPair();
    mitnickKeys = await RsaLib.generateRSAKeyPair();

    u1 = {
        id: String(Math.floor(Math.random() * (10000 - 1 + 1)) + 1),
        username: "Snowden",
        publicKey: btoa(snowdenKeys.publicKey)
    }

    u2 = {
        id: String(Math.floor(Math.random() * (10000 - 1 + 1)) + 1),
        username: "Mitnick",
        publicKey: btoa(mitnickKeys.publicKey),
    }
});

afterAll(() => { delete (globalThis as any).window; });

describe("Generate right room id", () => {
    
    it("generates the same room name regardless of the user order", () => {
        const roomNameAB = ChatLib.getRoomName(u1, u2)
        const roomNameBA = ChatLib.getRoomName(u2, u1)

        expect(roomNameAB).toBe(roomNameBA)
        expect(roomNameAB.length).toBe(255)
    });

});