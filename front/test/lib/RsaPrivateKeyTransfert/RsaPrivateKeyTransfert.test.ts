/**
 * @jest-environment node
 */
import { webcrypto } from "node:crypto";
// TODO: adjust this path to where RSAKeyTransmission.ts really lives
import { RSAKeyTransmission, QRCodeData } from "../../../lib/RsaPrivateKeyTransfert/TransfertEncryptionManager";
import { RsaLib } from "../../../lib/Crypto/RsaLib";

// No mocks for the encryption part: real AES-GCM and the real password key derivation.

jest.setTimeout(30000); // key derivation + RSA key generation can be slow (pi5 runner)

let privateKeyPem: string;

beforeAll(async () => {
    // The libs use crypto / window.crypto: expose both in the node environment
    if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = globalThis;

    privateKeyPem = (await RsaLib.generateRSAKeyPair()).privateKey;
});

afterAll(() => { delete (globalThis as any).window; });

describe("RSAKeyTransmission", () => {

    describe("randomString", () => {
        const ALLOWED_LETTERS = "abcdfghjkmnpqrstuvwxyz"; // a-z without o, i, l, e
        const ALLOWED_NUMBERS = "2456789";                // 0-9 without 0, 1, 3

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("uses a default length of 4 for letters and numbers", () => {
            const result = RSAKeyTransmission.randomString();

            expect(result.choosenLetters).toHaveLength(4);
            expect(result.choosenNumbers).toHaveLength(4);
        });

        it("respects a custom length", () => {
            const result = RSAKeyTransmission.randomString(10);

            expect(result.choosenLetters).toHaveLength(10);
            expect(result.choosenNumbers).toHaveLength(10);
        });

        it("builds keyToUseToCrypt and keyToShow from letters and numbers", () => {
            const result = RSAKeyTransmission.randomString(6);

            expect(result.keyToUseToCrypt).toBe(result.choosenLetters + result.choosenNumbers);
            expect(result.keyToShow).toBe(result.choosenLetters + "-" + result.choosenNumbers);
        });

        it("never uses ambiguous characters (o, i, l, e, 0, 1, 3)", () => {
            for (let i = 0; i < 200; i++) {
                const { choosenLetters, choosenNumbers } = RSAKeyTransmission.randomString(8);

                for (const char of choosenLetters) expect(ALLOWED_LETTERS).toContain(char);
                for (const char of choosenNumbers) expect(ALLOWED_NUMBERS).toContain(char);
            }
        });

        it("picks the first allowed characters when Math.random returns 0", () => {
            jest.spyOn(Math, "random").mockReturnValue(0);

            const result = RSAKeyTransmission.randomString(3);

            expect(result.choosenLetters).toBe("aaa");
            expect(result.choosenNumbers).toBe("222");
        });

        it("picks the last allowed characters when Math.random is just below 1", () => {
            jest.spyOn(Math, "random").mockReturnValue(0.999999);

            const result = RSAKeyTransmission.randomString(3);

            expect(result.choosenLetters).toBe("zzz");
            expect(result.choosenNumbers).toBe("999");
        });

        it("returns empty parts when length is 0", () => {
            const result = RSAKeyTransmission.randomString(0);

            expect(result.choosenLetters).toBe("");
            expect(result.choosenNumbers).toBe("");
            expect(result.keyToUseToCrypt).toBe("");
            expect(result.keyToShow).toBe("-");
        });
    });

    describe("encryptPrivateKeyWithPassword / decryptPrivateKeyWithPassword", () => {
        it("recovers the original private key with the right password", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "correct horse");
            const decrypted = await RSAKeyTransmission.decryptPrivateKeyWithPassword(qrData, "correct horse");

            expect(decrypted).toBe(privateKeyPem);
        });

        it("returns well-formed QR data", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");

            expect(qrData.version).toBe("1.0");
            expect(qrData.encryptedPrivateKey).toEqual(expect.any(String));
            expect(qrData.iv).toEqual(expect.any(String));
            expect(qrData.salt).toEqual(expect.any(String));
            expect(qrData.encryptedPrivateKey.length).toBeGreaterThan(0);
            expect(qrData.iv.length).toBeGreaterThan(0);
            expect(qrData.salt.length).toBeGreaterThan(0);
        });

        it("does not leak the private key in the QR data", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");
            const serialized = JSON.stringify(qrData);

            expect(serialized).not.toContain("PRIVATE KEY");
            expect(serialized).not.toContain(privateKeyPem.split("\n")[1]);
        });

        it("produces different output on each call (random salt and iv)", async () => {
            const a = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");
            const b = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");

            expect(a.salt).not.toBe(b.salt);
            expect(a.iv).not.toBe(b.iv);
            expect(a.encryptedPrivateKey).not.toBe(b.encryptedPrivateKey);
        });

        it("fails with the wrong password", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "right");

            await expect(RSAKeyTransmission.decryptPrivateKeyWithPassword(qrData, "wrong")).rejects.toThrow();
        });

        it("fails if the encrypted key is tampered with (AES-GCM integrity)", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");
            const first = qrData.encryptedPrivateKey[0];
            const tampered: QRCodeData = {
                ...qrData,
                encryptedPrivateKey: (first === "A" ? "B" : "A") + qrData.encryptedPrivateKey.slice(1),
            };

            await expect(RSAKeyTransmission.decryptPrivateKeyWithPassword(tampered, "pwd")).rejects.toThrow();
        });

        it("fails if the salt is modified (different derived key)", async () => {
            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "pwd");
            const first = qrData.salt[0];
            const tampered: QRCodeData = {
                ...qrData,
                salt: (first === "A" ? "B" : "A") + qrData.salt.slice(1),
            };

            await expect(RSAKeyTransmission.decryptPrivateKeyWithPassword(tampered, "pwd")).rejects.toThrow();
        });

        it("rejects an empty private key", async () => {
            await expect(RSAKeyTransmission.encryptPrivateKeyWithPassword("", "pwd")).rejects.toThrow();
        });

        it("works with the password generated by randomString (real use case)", async () => {
            const { keyToUseToCrypt } = RSAKeyTransmission.randomString();

            const qrData = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, keyToUseToCrypt);
            const decrypted = await RSAKeyTransmission.decryptPrivateKeyWithPassword(qrData, keyToUseToCrypt);

            expect(decrypted).toBe(privateKeyPem);
        });
    });

    describe("encodePayload / decodePayload", () => {
        const qrData: QRCodeData = {
            encryptedPrivateKey: "encrypted",
            iv: "iv",
            salt: "salt",
            version: "1.0",
        };

        it("encodes the QR data as JSON", () => {
            const encoded = RSAKeyTransmission.encodePayload(qrData);

            expect(typeof encoded).toBe("string");
            expect(JSON.parse(encoded)).toEqual(qrData);
        });

        it("decodes what was encoded (round trip)", () => {
            const decoded = RSAKeyTransmission.decodePayload(RSAKeyTransmission.encodePayload(qrData));

            expect(decoded).toEqual(qrData);
        });

        it("throws on an invalid string", () => {
            expect(() => RSAKeyTransmission.decodePayload("not json")).toThrow();
        });

        it("supports the full flow: encrypt, encode, decode, decrypt", async () => {
            const qr = await RSAKeyTransmission.encryptPrivateKeyWithPassword(privateKeyPem, "full flow");
            const qrString = RSAKeyTransmission.encodePayload(qr);

            const received = RSAKeyTransmission.decodePayload(qrString);
            const decrypted = await RSAKeyTransmission.decryptPrivateKeyWithPassword(received, "full flow");

            expect(decrypted).toBe(privateKeyPem);
        });
    });
});