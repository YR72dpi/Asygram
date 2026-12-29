/**
 * @jest-environment node
 */
import { webcrypto } from "node:crypto";
import {
    messageToPayload,
    payloadToMessage,
    payloadForTranslate,
    MessagePayload
} from "../../../lib/Crypto/PayloadManager";
import { AesLib } from "@/lib/Crypto/AesLib";
import { RsaLib, KeyPair } from "../../../lib/Crypto/RsaLib";
import { sha256 } from "@/lib/Crypto/sha256";

// Integration test: NO mocks. Real RSA keys generated on the fly,
// real AES-GCM, real sha256.

jest.setTimeout(30000); // generating 2048-bit RSA keys can be slow (pi5 runner)

let aliceKeys: KeyPair;
let otherKeys: KeyPair;

// PayloadManager calls atob() on the keys: they are stored as base64 (of the PEM)
const toUserData = (keys: KeyPair, username = "alice") => ({ username, publicKey: btoa(keys.publicKey) }) as any;
const toPrivateKey = (keys: KeyPair) => ({ privateKey: btoa(keys.privateKey) }) as any;

beforeAll(async () => {
    // RsaLib uses window.crypto, AesLib uses crypto: expose both in the node environment
    if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = globalThis;

    aliceKeys = await RsaLib.generateRSAKeyPair();
    otherKeys = await RsaLib.generateRSAKeyPair();
});

afterAll(() => { delete (globalThis as any).window; });

describe("PayloadManager (integration, real encryption)", () => {
    it("recovers the original message after encryption then decryption", async () => {

        const sentence = `
          Lorem ipsum dolor sit amet, consectetur adipiscing elit,
          sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.
        `
        const sentenceSha256 = await sha256(sentence)

        const payload = await messageToPayload(toUserData(aliceKeys), sentence);
        const result = await payloadToMessage(payload, toPrivateKey(aliceKeys));

        const resultMessageSha256 = await sha256(result.message)


        expect(sentenceSha256).toBe(payload.messageHash)
        expect(payload.messageHash).toBe(resultMessageSha256)
        expect(resultMessageSha256).toBe(sentenceSha256)

        expect(result.message).toBe(sentence);
        expect(result.from).toBe("alice");
        expect(result.dateTime).toBe((new Date(payload.dateTime)).toISOString());
    });

    it("handles special characters, accents and emojis", async () => {
        const message = "éàü ñ 日本語 👋🔐 \n multi-line";
        const payload = await messageToPayload(toUserData(aliceKeys), message);
        const result = await payloadToMessage(payload, toPrivateKey(aliceKeys));

        expect(result.message).toBe(message);
    });

    it("handles a long message (60k symbols)", async () => {
        const message = "lorem ipsum ".repeat(5000);
        const payload = await messageToPayload(toUserData(aliceKeys), message);
        const result = await payloadToMessage(payload, toPrivateKey(aliceKeys));

        expect(result.message).toBe(message);
    });

    it("works after JSON serialization (as over the network)", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "over the network");
        const received = JSON.parse(JSON.stringify(payload)) as MessagePayload;

        const result = await payloadToMessage(received, toPrivateKey(aliceKeys));
        expect(result.message).toBe("over the network");
    });

    it("does not contain the plaintext message in the payload", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "secret-message-123");
        expect(JSON.stringify(payload)).not.toContain("secret-message-123");
    });

    it("produces a different ciphertext on each send (random AES key and iv)", async () => {
        const userData = toUserData(aliceKeys);
        const p1 = await messageToPayload(userData, "same message");
        const p2 = await messageToPayload(userData, "same message");

        expect(p1.messageCryptedAES).not.toBe(p2.messageCryptedAES);
        expect(p1.aesInitialValue).not.toBe(p2.aesInitialValue);
        expect(p1.aesKeyCryptedRSA).not.toBe(p2.aesKeyCryptedRSA);
        // the message hash, however, is identical
        expect(p1.messageHash).toBe(p2.messageHash);
    });

    it("fails with another user's private key", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "for alice only");
        await expect(payloadToMessage(payload, toPrivateKey(otherKeys))).rejects.toThrow();
    });

    it("fails if the encrypted message is tampered with (AES-GCM integrity)", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "intact message");
        const first = payload.messageCryptedAES[0];
        const tampered: MessagePayload = {
            ...payload,
            messageCryptedAES: (first === "A" ? "B" : "A") + payload.messageCryptedAES.slice(1),
        };

        await expect(payloadToMessage(tampered, toPrivateKey(aliceKeys))).rejects.toThrow();
    });

    it("fails if the payload hash is tampered with", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "intact message");
        const tampered: MessagePayload = { ...payload, messageHash: "0".repeat(64) };

        await expect(payloadToMessage(tampered, toPrivateKey(aliceKeys))).rejects.toThrow(
            "sha256 from payload and calculated from decrypted message not equals"
        );
    });

    it("encrypts translation request and decrypts server response", async () => {
        const language = "fr";
        const sentence = "Hello, how are you?";
        const translatedSentence = "Bonjour, comment allez-vous?";

        const [AESKey, payload] = await payloadForTranslate(
            language,
            sentence,
            aliceKeys.publicKey
        );

        // Simulate server-side decryption
        const decryptedAESKey = await RsaLib.cryptedToText(
            payload.aesKeyCryptedRSA,
            aliceKeys.privateKey
        );

        expect(decryptedAESKey).toBe(AESKey);

        const decryptedRequest = await AesLib.cryptedToText(
            payload.dataForTranslate,
            payload.iv,
            decryptedAESKey
        );

        expect(JSON.parse(decryptedRequest)).toEqual({
            language,
            sentence
        });

        // Simulate server-side encryption of the translated response
        const encryptedResponse = await AesLib.textToCrypted(
            translatedSentence,
            AESKey
        );

        // Simulate client-side response decryption
        const translated = await AesLib.cryptedToText(
            encryptedResponse.encryptedData,
            encryptedResponse.iv,
            AESKey
        );

        expect(translated).toBe(translatedSentence);
    });
});