import { messageToPayload, payloadToMessage, MessagePayload } from "../../../lib/Crypto/PayloadManager";
import { AesLib } from "../../../lib/Crypto/AesLib";
import { RsaLib } from "../../../lib/Crypto/RsaLib";
import { sha256 } from "../../../lib/Crypto/sha256";

// On mocke les libs de crypto : on teste uniquement la logique de PayloadManager
jest.mock("../../../lib/Crypto/AesLib", () => ({
    AesLib: {
        generateAESKey: jest.fn(),
        textToCrypted: jest.fn(),
        cryptedToText: jest.fn(),
    },
}));
jest.mock("../../../lib/Crypto/RsaLib", () => ({
    RsaLib: {
        textToCrypted: jest.fn(),
        cryptedToText: jest.fn(),
    },
}));
jest.mock("../../../lib/Crypto/sha256", () => ({ sha256: jest.fn() }));

const mAes = AesLib as jest.Mocked<typeof AesLib>;
const mRsa = RsaLib as jest.Mocked<typeof RsaLib>;
const mSha = sha256 as jest.MockedFunction<typeof sha256>;

const PUBLIC_KEY_PEM = "-----PUBLIC KEY-----";
const PRIVATE_KEY_PEM = "-----PRIVATE KEY-----";

// Les clés sont stockées en base64 (le code fait atob dessus)
const userData = {
    username: "alice",
    publicKey: btoa(PUBLIC_KEY_PEM),
} as any;

const privateKey = { privateKey: btoa(PRIVATE_KEY_PEM) } as any;

describe("PayloadManager", () => {
    beforeEach(() => {
        jest.resetAllMocks();
    });

    describe("messageToPayload", () => {
        beforeEach(() => {
            mSha.mockResolvedValue("hash-of-message");
            mAes.generateAESKey.mockResolvedValue("aes-key" as any);
            mAes.textToCrypted.mockResolvedValue({ encryptedData: "aes-encrypted", iv: "aes-iv" } as any);
            mRsa.textToCrypted.mockResolvedValue("rsa-encrypted-aes-key" as any);
        });

        it("construit le payload avec les bonnes valeurs", async () => {
            const payload = await messageToPayload(userData, "hello");

            expect(payload).toEqual({
                fromUsername: "alice",
                messageHash: "hash-of-message",
                dateTime: expect.any(Date),
                messageCryptedAES: "aes-encrypted",
                aesInitialValue: "aes-iv",
                aesKeyCryptedRSA: "rsa-encrypted-aes-key",
            });
        });

        it("hash le message en clair", async () => {
            await messageToPayload(userData, "hello");
            expect(mSha).toHaveBeenCalledWith("hello");
        });

        it("chiffre le message en AES avec la clé générée", async () => {
            await messageToPayload(userData, "hello");
            expect(mAes.textToCrypted).toHaveBeenCalledWith("hello", "aes-key");
        });

        it("chiffre la clé AES en RSA avec la clé publique décodée (base64)", async () => {
            await messageToPayload(userData, "hello");
            expect(mRsa.textToCrypted).toHaveBeenCalledWith("aes-key", PUBLIC_KEY_PEM);
        });

        it("ne met jamais le message ni la clé AES en clair dans le payload", async () => {
            const payload = await messageToPayload(userData, "hello");
            const serialized = JSON.stringify(payload);
            expect(serialized).not.toContain("hello");
            expect(serialized).not.toContain('"aes-key"');
        });

        it("utilise la date courante", async () => {
            jest.useFakeTimers().setSystemTime(new Date("2026-01-01T12:00:00Z"));
            try {
                const payload = await messageToPayload(userData, "hello");
                expect(payload.dateTime.toISOString()).toBe("2026-01-01T12:00:00.000Z");
            } finally {
                jest.useRealTimers();
            }
        });

        it("propage l'erreur si le chiffrement RSA échoue", async () => {
            mRsa.textToCrypted.mockRejectedValue(new Error("rsa failure"));
            await expect(messageToPayload(userData, "hello")).rejects.toThrow("rsa failure");
        });

        it("propage l'erreur si le chiffrement AES échoue", async () => {
            mAes.textToCrypted.mockRejectedValue(new Error("aes failure"));
            await expect(messageToPayload(userData, "hello")).rejects.toThrow("aes failure");
        });
    });

    describe("payloadToMessage", () => {
        const cryptedPayload: MessagePayload = {
            fromUsername: "bob",
            dateTime: new Date("2026-03-04T05:06:07.000Z"),
            messageHash: "hash-of-message",
            messageCryptedAES: "aes-encrypted",
            aesInitialValue: "aes-iv",
            aesKeyCryptedRSA: "rsa-encrypted-aes-key",
        };

        beforeEach(() => {
            mRsa.cryptedToText.mockResolvedValue("aes-key" as any);
            mAes.cryptedToText.mockResolvedValue("hello" as any);
            mSha.mockResolvedValue("hash-of-message");
        });

        it("retourne le ChatPayload déchiffré", async () => {
            const result = await payloadToMessage(cryptedPayload, privateKey);

            expect(result).toEqual({
                message: "hello",
                from: "bob",
                date: "2026-03-04T05:06:07.000Z",
            });
        });

        it("déchiffre la clé AES avec la clé privée décodée (base64)", async () => {
            await payloadToMessage(cryptedPayload, privateKey);
            expect(mRsa.cryptedToText).toHaveBeenCalledWith("rsa-encrypted-aes-key", PRIVATE_KEY_PEM);
        });

        it("déchiffre le message AES avec les bons paramètres (données, iv, clé)", async () => {
            await payloadToMessage(cryptedPayload, privateKey);
            expect(mAes.cryptedToText).toHaveBeenCalledWith("aes-encrypted", "aes-iv", "aes-key");
        });

        it("recalcule le hash sur le message déchiffré", async () => {
            await payloadToMessage(cryptedPayload, privateKey);
            expect(mSha).toHaveBeenCalledWith("hello");
        });

        it("lève une erreur si le hash ne correspond pas (message altéré)", async () => {
            mSha.mockResolvedValue("another-hash");
            await expect(payloadToMessage(cryptedPayload, privateKey)).rejects.toThrow(
                "sha256 from payload and calculated from decrypted message not equals"
            );
        });

        it("accepte dateTime sérialisée en string (payload reçu en JSON)", async () => {
            const jsonPayload = JSON.parse(JSON.stringify(cryptedPayload)) as MessagePayload;
            const result = await payloadToMessage(jsonPayload, privateKey);
            expect(result.date).toBe("2026-03-04T05:06:07.000Z");
        });

        it("propage l'erreur si le déchiffrement RSA échoue", async () => {
            mRsa.cryptedToText.mockRejectedValue(new Error("bad private key"));
            await expect(payloadToMessage(cryptedPayload, privateKey)).rejects.toThrow("bad private key");
            expect(mAes.cryptedToText).not.toHaveBeenCalled();
        });
    });

    describe("aller-retour messageToPayload -> payloadToMessage", () => {
        it("retrouve le message d'origine", async () => {
            // Fakes réversibles simulant un vrai chiffrement
            mSha.mockImplementation(async (s: string) => `sha(${s})`);
            mAes.generateAESKey.mockResolvedValue("k" as any);
            mAes.textToCrypted.mockImplementation(async (text: string, key: any) => ({
                encryptedData: `aes[${key}](${text})`,
                iv: "iv",
            }) as any);
            mAes.cryptedToText.mockImplementation(async (data: string, _iv: string, key: any) => {
                const prefix = `aes[${key}](`;
                if (!data.startsWith(prefix)) throw new Error("bad key");
                return data.slice(prefix.length, -1) as any;
            });
            mRsa.textToCrypted.mockImplementation(async (text: any, pub: string) => `rsa[${pub}](${text})` as any);
            mRsa.cryptedToText.mockImplementation(async (data: string) => {
                // Dans cette fake, la "clé privée" correspond à la "clé publique"
                const match = data.match(/^rsa\[.*\]\((.*)\)$/);
                if (!match) throw new Error("bad rsa");
                return match[1] as any;
            });

            const payload = await messageToPayload(userData, "salut 👋 éàü");
            const result = await payloadToMessage(payload, privateKey);

            expect(result.message).toBe("salut 👋 éàü");
            expect(result.from).toBe("alice");
            expect(result.date).toBe(payload.dateTime.toISOString());
        });
    });
});