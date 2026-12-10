import { useEffect, useRef } from "react";

const Recognition = () => (typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null);
export const captionsSupported = () => Boolean(Recognition());

// While anyone in the meeting has captions on, my browser turns my own speech into text and sends
// it; the server passes it only to the people who turned captions on.
export default function useMeetingCaptions({ socket, callId, active, muted, lang = "en-IN" }) {
    const recognitionRef = useRef(null);
    const lastSentRef = useRef(0);

    useEffect(() => {
        const SpeechRecognition = Recognition();
        if (!socket || !callId || !active || muted || !SpeechRecognition) return undefined;

        let stopped = false;
        let restartTimer = null;
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = lang;
        recognitionRef.current = recognition;

        recognition.onresult = event => {
            for (let index = event.resultIndex; index < event.results.length; index += 1) {
                const result = event.results[index];
                const text = String(result[0]?.transcript || "").trim();
                if (!text) continue;
                const now = Date.now();
                // Interim text is sent a few times a second so it feels live without flooding.
                if (!result.isFinal && now - lastSentRef.current < 350) continue;
                lastSentRef.current = now;
                socket.emit("meeting:caption", { callId, text, final: Boolean(result.isFinal) });
            }
        };
        recognition.onerror = event => {
            if (event?.error === "not-allowed" || event?.error === "service-not-allowed") stopped = true;
        };
        // Chrome stops listening after a pause; start again while captions are wanted.
        recognition.onend = () => {
            if (stopped) return;
            restartTimer = window.setTimeout(() => {
                try { recognition.start(); } catch (_) { void 0; }
            }, 300);
        };
        try {
            recognition.start();
        } catch (_) {
            void 0;
        }

        return () => {
            stopped = true;
            window.clearTimeout(restartTimer);
            recognition.onresult = null;
            recognition.onend = null;
            try { recognition.abort(); } catch (_) { void 0; }
            recognitionRef.current = null;
        };
    }, [socket, callId, active, muted, lang]);
}
