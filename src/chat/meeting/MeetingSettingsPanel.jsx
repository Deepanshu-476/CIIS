import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { VISUAL_EFFECTS } from "./backgroundBlur";

const labelOf = (device, index, kind) => device.label || `${kind} ${index + 1}`;

// Camera, microphone, speaker, noise reduction, background blur and caption language.
export default function MeetingSettingsPanel({
    onClose,
    audioDeviceId,
    videoDeviceId,
    speakerDeviceId,
    onChangeMic,
    onChangeCamera,
    onChangeSpeaker,
    noiseReduction,
    onToggleNoise,
    effect = "none",
    blurBusy,
    blurSupported,
    onChangeEffect,
    captionLang,
    onCaptionLang,
    captionsSupported,
}) {
    const [devices, setDevices] = useState({ audio: [], video: [], speakers: [] });

    useEffect(() => {
        let alive = true;
        const load = async () => {
            try {
                const list = await navigator.mediaDevices?.enumerateDevices?.();
                if (!alive || !list) return;
                setDevices({
                    audio: list.filter(device => device.kind === "audioinput"),
                    video: list.filter(device => device.kind === "videoinput"),
                    speakers: list.filter(device => device.kind === "audiooutput"),
                });
            } catch (_) {
                void 0;
            }
        };
        load();
        navigator.mediaDevices?.addEventListener?.("devicechange", load);
        return () => {
            alive = false;
            navigator.mediaDevices?.removeEventListener?.("devicechange", load);
        };
    }, []);

    const canPickSpeaker = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype && devices.speakers.length > 0;

    return (
        <div className="meet-side-panel" role="dialog" aria-label="Settings">
            <div className="meet-side-header">
                <strong>Settings</strong>
                <button type="button" onClick={onClose} aria-label="Close settings"><X size={16} /></button>
            </div>
            <div className="meet-host-body meet-settings-body">
                <section>
                    <h4>Audio</h4>
                    <label className="meet-field">
                        <span>Microphone</span>
                        <select value={audioDeviceId || ""} onChange={event => onChangeMic(event.target.value)}>
                            {!audioDeviceId && <option value="">Default microphone</option>}
                            {devices.audio.map((device, index) => (
                                <option key={device.deviceId || index} value={device.deviceId}>{labelOf(device, index, "Microphone")}</option>
                            ))}
                        </select>
                    </label>
                    {canPickSpeaker && (
                        <label className="meet-field">
                            <span>Speaker</span>
                            <select value={speakerDeviceId || ""} onChange={event => onChangeSpeaker(event.target.value)}>
                                <option value="">Default speaker</option>
                                {devices.speakers.filter(device => device.deviceId && device.deviceId !== "default").map((device, index) => (
                                    <option key={device.deviceId} value={device.deviceId}>{labelOf(device, index, "Speaker")}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    <label className="meet-toggle">
                        <input type="checkbox" checked={noiseReduction} onChange={event => onToggleNoise(event.target.checked)} />
                        <span>Noise reduction<small>Cuts fans, typing and street noise from your mic</small></span>
                    </label>
                </section>
                <section>
                    <h4>Video</h4>
                    <label className="meet-field">
                        <span>Camera</span>
                        <select value={videoDeviceId || ""} onChange={event => onChangeCamera(event.target.value)}>
                            {!videoDeviceId && <option value="">Default camera</option>}
                            {devices.video.map((device, index) => (
                                <option key={device.deviceId || index} value={device.deviceId}>{labelOf(device, index, "Camera")}</option>
                            ))}
                        </select>
                    </label>
                    <div className="meet-effects-title">
                        Backgrounds and effects{blurBusy ? " · applying..." : ""}
                        {!blurSupported && <small>Not supported in this browser</small>}
                    </div>
                    <div className="meet-effects" role="radiogroup" aria-label="Backgrounds and effects">
                        {VISUAL_EFFECTS.map(item => (
                            <button
                                key={item.id}
                                type="button"
                                role="radio"
                                aria-checked={effect === item.id}
                                className={effect === item.id ? "meet-effect active" : "meet-effect"}
                                disabled={!blurSupported || blurBusy}
                                onClick={() => onChangeEffect(item.id)}
                                title={item.label}
                                style={item.image ? { backgroundImage: `url(${item.image})` } : undefined}
                            >
                                {!item.image && <span className={`meet-effect-icon ${item.id}`} />}
                                <small>{item.label}</small>
                            </button>
                        ))}
                    </div>
                </section>
                <section>
                    <h4>Captions</h4>
                    <label className="meet-field">
                        <span>Language I speak</span>
                        <select value={captionLang} onChange={event => onCaptionLang(event.target.value)}>
                            <option value="en-IN">English (India)</option>
                            <option value="hi-IN">Hindi</option>
                            <option value="en-US">English (US)</option>
                        </select>
                    </label>
                    {!captionsSupported && (
                        <div className="meet-empty">Your browser cannot turn your speech into captions. Use Chrome or Edge on a computer. You can still read other people's captions.</div>
                    )}
                </section>
            </div>
        </div>
    );
}
