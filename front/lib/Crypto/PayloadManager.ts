import { ChatPayload, neededUserDataForPayload } from "../ChatLib";
import { PrivateKey } from "../SwDatabase";
import { AesLib } from "./AesLib";
import { RsaLib } from "./RsaLib";
import { sha256 } from "./sha256";

export type MessagePayload = {
    fromUsername: string,
    dateTime: string,
    messageHash: string,

    messageCryptedAES: string,
    aesInitialValue: string,
    aesKeyCryptedRSA: string
}

type dataForTranslate = {
    language: string
    sentence: string
}

type payloadForTranslate = {
    dataForTranslate: string
    iv: string
    aesKeyCryptedRSA: string
}

export const messageToPayload = async (
    userData: neededUserDataForPayload,
    messageToSend: string
): Promise<MessagePayload> => {

    const messageHash = await sha256(messageToSend)
    const AESKey = await AesLib.generateAESKey()
    const aesCryptedMessage = await AesLib.textToCrypted(messageToSend, AESKey)
    const AESKeyCryptedWithRSA = await RsaLib.textToCrypted(AESKey, atob(userData.publicKey))

    const payload: MessagePayload = {
        fromUsername: userData.username,
        messageHash: messageHash,
        dateTime: (new Date()).toISOString(),
        messageCryptedAES: aesCryptedMessage.encryptedData,
        aesInitialValue: aesCryptedMessage.iv,
        aesKeyCryptedRSA: AESKeyCryptedWithRSA
    }

    return payload
}

export const payloadToMessage = async (
    cryptedPayload: MessagePayload,
    privateKey: PrivateKey
): Promise<ChatPayload> => {

    const messageHash = cryptedPayload.messageHash
    const decryptedAESKey = await RsaLib.cryptedToText(cryptedPayload.aesKeyCryptedRSA, atob(privateKey.privateKey))
    const decryptedMessageAES = await AesLib.cryptedToText(cryptedPayload.messageCryptedAES, cryptedPayload.aesInitialValue, decryptedAESKey)
    const decryptedMessageHash = await sha256(decryptedMessageAES)

    if (messageHash !== decryptedMessageHash) throw new Error("sha256 from payload and calculated from decrypted message not equals")

    const payload: ChatPayload = {
        message: decryptedMessageAES,
        from: cryptedPayload.fromUsername,
        dateTime: (new Date(cryptedPayload.dateTime)).toISOString(),
    }

    return payload
}

export const payloadForTranslate = async (
    language: string, 
    sentence: string, 
    publicKey: string
): Promise<[string, payloadForTranslate]> => {
    const dataForTranslate: dataForTranslate = {
        language: language,
        sentence: sentence
    }
    const dataForTranslateJSON = JSON.stringify(dataForTranslate)

    const AESKey = await AesLib.generateAESKey()
    const aesCryptedMessage = await AesLib.textToCrypted(dataForTranslateJSON, AESKey)
    const AESKeyCryptedWithRSA = await RsaLib.textToCrypted(AESKey, publicKey)


    return [AESKey, {
        "dataForTranslate": aesCryptedMessage.encryptedData,
        "iv": aesCryptedMessage.iv,
        "aesKeyCryptedRSA": AESKeyCryptedWithRSA
    }]
}