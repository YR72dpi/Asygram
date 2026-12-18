/**
 * @jest-environment node
 */
import { webcrypto } from "node:crypto";
import { messageToPayload, payloadToMessage, MessagePayload } from "../../../lib/Crypto/PayloadManager";
import { RsaLib, KeyPair } from "../../../lib/Crypto/RsaLib";
import { sha256 } from "@/lib/Crypto/sha256";

// Test d'intégration : AUCUN mock. Vraies clés RSA générées à la volée,
// vrai AES-GCM, vrai sha256.

jest.setTimeout(30000); // la génération de clés RSA 2048 peut être lente (runner pi5)

let aliceKeys: KeyPair;
let otherKeys: KeyPair;

// PayloadManager fait atob() sur les clés : elles sont stockées en base64 (du PEM)
const toUserData = (keys: KeyPair, username = "alice") => ({ username, publicKey: btoa(keys.publicKey) }) as any;
const toPrivateKey = (keys: KeyPair) => ({ privateKey: btoa(keys.privateKey) }) as any;

beforeAll(async () => {
    // RsaLib utilise window.crypto, AesLib utilise crypto : on expose les deux en environnement node
    if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = globalThis;
    
    aliceKeys = await RsaLib.generateRSAKeyPair();
    otherKeys = await RsaLib.generateRSAKeyPair();
});

afterAll(() => { delete (globalThis as any).window; });

describe("PayloadManager (intégration, vrais chiffrements)", () => {
    it("retrouve le message d'origine après chiffrement puis déchiffrement", async () => {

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
        expect(result.date).toBe(payload.dateTime.toISOString());
    });

    it("gère les caractères spéciaux, accents et emojis", async () => {
        const message = "éàü ñ 日本語 👋🔐 \n multi-ligne";
        const payload = await messageToPayload(toUserData(aliceKeys), message);
        const result = await payloadToMessage(payload, toPrivateKey(aliceKeys));

        expect(result.message).toBe(message);
    });

    it("gère un long message", async () => {
        const message = "lorem ipsum ".repeat(5000);
        const payload = await messageToPayload(toUserData(aliceKeys), message);
        const result = await payloadToMessage(payload, toPrivateKey(aliceKeys));

        expect(result.message).toBe(message);
    });

    it("fonctionne après sérialisation JSON (comme à travers le réseau)", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "via le réseau");
        const received = JSON.parse(JSON.stringify(payload)) as MessagePayload;

        const result = await payloadToMessage(received, toPrivateKey(aliceKeys));
        expect(result.message).toBe("via le réseau");
    });

    it("ne contient pas le message en clair dans le payload", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "message-secret-123");
        expect(JSON.stringify(payload)).not.toContain("message-secret-123");
    });

    it("produit un chiffré différent à chaque envoi (clé AES et iv aléatoires)", async () => {
        const userData = toUserData(aliceKeys);
        const p1 = await messageToPayload(userData, "même message");
        const p2 = await messageToPayload(userData, "même message");

        expect(p1.messageCryptedAES).not.toBe(p2.messageCryptedAES);
        expect(p1.aesInitialValue).not.toBe(p2.aesInitialValue);
        expect(p1.aesKeyCryptedRSA).not.toBe(p2.aesKeyCryptedRSA);
        // le hash du message, lui, est identique
        expect(p1.messageHash).toBe(p2.messageHash);
    });

    it("échoue avec la clé privée d'un autre utilisateur", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "pour alice seulement");
        await expect(payloadToMessage(payload, toPrivateKey(otherKeys))).rejects.toThrow();
    });

    it("échoue si le message chiffré est modifié (intégrité AES-GCM)", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "message intact");
        const first = payload.messageCryptedAES[0];
        const tampered: MessagePayload = {
            ...payload,
            messageCryptedAES: (first === "A" ? "B" : "A") + payload.messageCryptedAES.slice(1),
        };

        await expect(payloadToMessage(tampered, toPrivateKey(aliceKeys))).rejects.toThrow();
    });

    it("échoue si le hash du payload est modifié", async () => {
        const payload = await messageToPayload(toUserData(aliceKeys), "message intact");
        const tampered: MessagePayload = { ...payload, messageHash: "0".repeat(64) };

        await expect(payloadToMessage(tampered, toPrivateKey(aliceKeys))).rejects.toThrow(
            "sha256 from payload and calculated from decrypted message not equals"
        );
    });
});