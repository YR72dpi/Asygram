export type neededUserDataForPayload = {
    id: string;
    username: string;
    publicKey: string;
}

export type ChatPayload = {
    message: string
    date: string,
    from: string
}

export type ReceiverDataForChat = neededUserDataForPayload & {
    uniqid: string;
    notificationPayload: string[]
}

export type SenderDataForChat = neededUserDataForPayload

export type ChatProps = {
    senderDataForChat: SenderDataForChat
    receiverDataForChat: ReceiverDataForChat;
    setContactData: (newContactData: ReceiverDataForChat | null) => void
};

export type RecoverRegisteredMessage = {
    message: string
    messagesRegistered: string[]
    server_time: string
}

export class ChatLib {
    
    static dateTimeFormat = (dateTimeIso: string): string => {
            const date = new Date(dateTimeIso);
    
            const day = date.getDate().toString().padStart(2, '0');
            const month = (date.getMonth() + 1).toString().padStart(2, '0');
            const year = date.getFullYear();
    
            let hours = date.getHours();
            const minutes = date.getMinutes().toString().padStart(2, '0');
    
            // Convertir en format 12h avec am/pm
            const ampm = hours >= 12 ? 'pm' : 'am';
            hours = hours % 12;
            hours = hours ? hours : 12; // 0 → 12
    
            const formatted = `${day}/${month}/${year} ${hours}:${minutes}${ampm}`;
    
            return formatted
        }

    static getRoomName(u1: SenderDataForChat, u2: SenderDataForChat): string {
        const key1 = BigInt("0x" + Array.from(Uint8Array.from(atob(u1.publicKey), c => c.charCodeAt(0))).map(b => b.toString(16).padStart(2, "0")).join(""));
        const key2 = BigInt("0x" + Array.from(Uint8Array.from(atob(u2.publicKey), c => c.charCodeAt(0)).reverse()).map(b => b.toString(16).padStart(2, "0")).join(""));
        const multiple = (key1 * key2).toString(36);
        let roomId = multiple.slice(0, 254)
        return roomId
    }
}