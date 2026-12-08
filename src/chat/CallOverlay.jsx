import { accountStorage } from '../utils/authSession';
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
    Maximize2,
    Mic,
    MicOff,
    Minimize2,
    MonitorUp,
    Phone,
    PhoneOff,
    ScreenShareOff,
    UserMinus,
    UserPlus,
    Users,
    Video,
    VideoOff,
    X,
} from "lucide-react";
import API_URL, { API_URL_IMG } from "../config";
import { resolveAvatarUrl } from "./messageUtils";
import { findPresenter, isPresenterTile, presenterLabel } from "./callStage";
import { getCompanyUsers } from "../services/chatService";
import "../Pages/Chat/chat.css";

const getFallbackIceServers = () => {
    return [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
        { urls: "stun:turn.ciisnetwork.in:3478" },
    ];
};
const hasTurnServer = (iceServers) => (
    Array.isArray(iceServers) && iceServers.some(server => {
        const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
        return urls.some(url => /^turns?:/i.test(String(url || ""))) && server?.username && server?.credential;
    })
);
// getUserMedia only exists on https:// (localhost counts as secure). On plain http the browser
// hides navigator.mediaDevices, so answering a call used to fail with no usable reason.
const isSecureMediaContext = () => (
    typeof window === "undefined" || window.isSecureContext || window.location?.hostname === "localhost"
);
const describeMediaError = (mediaError, callType) => {
    if (!isSecureMediaContext()) {
        return "Calls need a secure (https) page. Open the site on https:// and try again.";
    }
    const name = mediaError?.name || "";
    const needsCamera = callType === "video";
    if (name === "NotAllowedError" || name === "SecurityError") {
        return needsCamera
            ? "Microphone/camera permission is blocked. Allow it from the browser address bar, then answer again."
            : "Microphone permission is blocked. Allow it from the browser address bar, then answer again.";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
        return needsCamera
            ? "No microphone/camera found on this device."
            : "No microphone found on this device.";
    }
    if (name === "NotReadableError" || name === "AbortError") {
        return "Microphone/camera is busy in another app. Close it and answer again.";
    }
    return mediaError?.message
        ? `Could not access microphone/camera: ${mediaError.message}`
        : "Could not access microphone/camera.";
};
// Call tracing is for local development only; production builds never log it.
const isCallDebugEnabled = () => import.meta.env.DEV;

const logCall = (...args) => {
    if (!isCallDebugEnabled()) return;
    console.info("[CIIS WebRTC]", ...args);
};

const formatCallDuration = (totalSeconds = 0) => {
    const safeSeconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    const two = value => value.toString().padStart(2, "0");
    return hours > 0
        ? `${two(hours)}:${two(minutes)}:${two(seconds)}`
        : `${two(minutes)}:${two(seconds)}`;
};

const playMediaElement = (element, label) => {
    if (!element) return;
    const tryPlay = (attempt = 0) => {
        element.play?.().catch(error => {
            logCall(`${label} autoplay failed`, { attempt, error: error?.message || error });
            if (attempt < 3) {
                window.setTimeout(() => tryPlay(attempt + 1), 350 * (attempt + 1));
            }
        });
    };
    tryPlay();
};

const summarizeCandidate = (candidate) => {
    const raw = candidate?.candidate || "";
    const type = raw.match(/\btyp\s+(\w+)/)?.[1] || "";
    const protocol = raw.match(/\b(udp|tcp)\b/i)?.[1] || "";
    return {
        type,
        protocol: protocol.toLowerCase(),
        addressFamily: raw.includes(" raddr ") ? "server-reflexive/relay" : "host-or-masked",
    };
};
    
const getUserId = (user) => {
    if (!user) return ""; 
    if (typeof user !== "object") return user.toString();

    const rawId = user._id || user.id || user.userId || user.user?._id || user.user?.id;
    if (!rawId) return "";

    if (typeof rawId === "object") {
        return getUserId(rawId);
    }

    return rawId.toString();
};

const getAvatarSrc = (avatar) => resolveAvatarUrl(avatar);
 
const getGroupName = (group) => (
    group?.name || group?.groupName || group?.group_name || group?.title || "Group call"
);

const uniqueIds = (ids) => [...new Set(ids.map(id => id?.toString()).filter(Boolean))];

const getCallParticipantIds = (target, currentUserId) => {
    if (!target) return [];

    if (Array.isArray(target.participantIds)) {
        return uniqueIds(target.participantIds).filter(id => id !== currentUserId);
    }

    const memberSource = target.members || target.users || target.attendees || target.memberIds || target.membersIds;
    if (Array.isArray(memberSource)) {
        return uniqueIds(memberSource.map(member => (
            typeof member === "object" ? getUserId(member) : member
        ))).filter(id => id !== currentUserId);
    }

    const directUserId = getUserId(target);
    return directUserId && directUserId !== currentUserId ? [directUserId] : [];
};

const getKnownParticipantUser = (target, userId) => {
    const memberSource = target?.members || target?.users || target?.attendees || [];
    if (!Array.isArray(memberSource)) return null;
    return memberSource.find(member => typeof member === "object" && getUserId(member) === userId) || null;
};

const getStoredUser = () => {
    try {
        return JSON.parse(accountStorage.getItem("user") || accountStorage.getItem("superAdmin")) || {};
    } catch {
        return {};
    }
};

const getCurrentUserPublicInfo = (user = {}) => {
    const fallback = getStoredUser();
    const resolvedUser = (user && (user._id || user.id || user.name)) ? user : fallback;
    const name = resolvedUser.name || resolvedUser.fullName ||
        (resolvedUser.firstName ? `${resolvedUser.firstName} ${resolvedUser.lastName || ''}`.trim() : "") ||
        resolvedUser.email || "User";
    const avatar = resolvedUser.avatar || resolvedUser.profileImage || resolvedUser.image || "";
    const id = getUserId(resolvedUser) || getUserId(fallback);

    return {
        _id: id,
        id,
        name,
        email: resolvedUser.email,
        avatar,
        profileImage: avatar,
        image: avatar,
    };
};

const notifyIncomingCall = (incomingCall) => {
    const callerName = incomingCall.peerUser?.name || "User";
    const title = incomingCall.type === "video" ? "Incoming video call" : "Incoming voice call";
    const body = incomingCall.isGroupCall
        ? `${callerName} invited you to ${incomingCall.title || "a group call"}`
        : `${callerName} is calling`;

    window.electronAPI?.showIncomingCall?.({         
        title,
        body,     
        callerName,
        callType: incomingCall.type,
    });

    if (!("Notification" in window)) return;

    if (Notification.permission === "granted") {
        new Notification(title, {
            body,
            icon: "/logoo.png",
            tag: `ciis-call-${incomingCall.callId}`,
            requireInteraction: true,
        });
        return;
    }

    if (Notification.permission === "default") {
        Notification.requestPermission().then((permission) => {
            if (permission === "granted") {
                new Notification(title, {
                    body,
                    icon: "/logoo.png",
                    tag: `ciis-call-${incomingCall.callId}`,
                    requireInteraction: true,
                });
            }
        });
    }
};

const useAudioActivity = (stream, enabled = true) => {
    const [isSpeaking, setIsSpeaking] = useState(false);

    useEffect(() => {
        if (!stream || !enabled) {
            setIsSpeaking(false);
            return;
        }

        const audioTracks = stream.getAudioTracks();
        if (!audioTracks.length || !audioTracks[0].enabled) {
            setIsSpeaking(false);
            return;
        }

        let audioCtx = null;
        let analyser = null;
        let source = null;
        let animFrameId = null;
        let isCancelled = false;

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            audioCtx = new AudioCtx();
            if (audioCtx.state === "suspended") {
                audioCtx.resume().catch(() => {});
            }
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.4;
            source = audioCtx.createMediaStreamSource(stream);
            source.connect(analyser);

            const bufferLength = analyser.frequencyBinCount;
            const dataArray = new Uint8Array(bufferLength);
            let lastSpeakTime = 0;

            const checkVolume = () => {
                if (isCancelled) return;
                analyser.getByteFrequencyData(dataArray);
                let sum = 0;
                for (let i = 0; i < bufferLength; i++) {
                    sum += dataArray[i];
                }
                const avg = sum / bufferLength;
                const now = Date.now();
                if (avg > 14) {
                    lastSpeakTime = now;
                    setIsSpeaking(true);
                } else if (now - lastSpeakTime > 400) {
                    setIsSpeaking(false);
                }
                animFrameId = requestAnimationFrame(checkVolume);
            };
            checkVolume();
        } catch {
            // Audio context failed gracefully (e.g., autoplay restriction)
        }

        return () => {
            isCancelled = true;
            if (animFrameId) cancelAnimationFrame(animFrameId);
            if (source) {
                try { source.disconnect(); } catch (_) {}
            }
            if (analyser) {
                try { analyser.disconnect(); } catch (_) {}
            }
            if (audioCtx && audioCtx.state !== "closed") {
                try { audioCtx.close(); } catch (_) {}
            }
            setIsSpeaking(false);
        };
    }, [stream, enabled]);

    return isSpeaking;
};

const RemoteVideoTile = ({ participant, muted, cameraOff, isPresenter = false }) => {
    const videoRef = useRef(null);
    const audioRef = useRef(null);
    const [trackMuted, setTrackMuted] = useState(true);
    const isMuted = muted ?? trackMuted;
    const isSpeaking = useAudioActivity(participant.stream, !isMuted);

    useEffect(() => {
        if (videoRef.current && participant.stream) {
            videoRef.current.srcObject = participant.stream;
        }

        if (audioRef.current && participant.stream) {
            audioRef.current.srcObject = participant.stream;
            playMediaElement(audioRef.current, "Remote audio");
        }

        const audioTrack = participant.stream?.getAudioTracks()?.[0];
        if (!audioTrack) {
            setTrackMuted(true);
            return;
        }

        const updateMuteStatus = () => {
            setTrackMuted(!audioTrack.enabled || audioTrack.muted || audioTrack.readyState === "ended");
        };

        updateMuteStatus();
        audioTrack.addEventListener("mute", updateMuteStatus);
        audioTrack.addEventListener("unmute", updateMuteStatus);
        audioTrack.addEventListener("ended", updateMuteStatus);

        return () => {
            audioTrack.removeEventListener("mute", updateMuteStatus);
            audioTrack.removeEventListener("unmute", updateMuteStatus);
            audioTrack.removeEventListener("ended", updateMuteStatus);
        };
    }, [participant.stream]);   
  
    const avatarSrc = getAvatarSrc(participant.user?.avatar || participant.user?.profileImage || participant.user?.image);
    const participantName = participant.user?.name || "Participant";

    return (
        <div className={`call-remote-tile ${isSpeaking ? "is-speaking" : ""} ${isPresenter ? "is-presenter" : ""}`}>
            <audio ref={audioRef} autoPlay playsInline />
            {participant.stream && <video ref={videoRef} autoPlay playsInline className="call-remote-video" style={{ display: cameraOff && !isPresenter ? 'none' : undefined }} />}
            {(!participant.stream || (cameraOff && !isPresenter)) && (
                <div className={`call-avatar-large ${isSpeaking ? "speaking-pulse" : ""}`}>
                    {avatarSrc ? (
                        <img
                            src={avatarSrc}
                            alt={participantName}
                            onError={(e) => {
                                e.currentTarget.style.display = "none";
                                if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
                            }}
                        />
                    ) : null}
                    <span style={{ display: avatarSrc ? "none" : "inline" }}>
                        {participantName.charAt(0).toUpperCase() || "U"}
                    </span>
                </div>
            )}
            <div className="call-participant-pill">
                <span className={`call-pill-mic ${isMuted ? "muted" : "unmuted"}`} title={isMuted ? "Muted" : "Microphone active"}>
                    {isMuted ? <MicOff size={12} /> : <Mic size={12} />}
                </span>
                <span className="call-pill-name">{participantName}</span>
            </div>
        </div>
    );
};

const VoiceCallCard = ({ user, stream, muted, isLocal = false }) => {
    const [trackMuted, setTrackMuted] = useState(true);
    const isMuted = muted ?? trackMuted;

    useEffect(() => {
        if (isLocal) return;
        const audioTrack = stream?.getAudioTracks()?.[0];
        if (!audioTrack) {
            setTrackMuted(true);
            return;
        }
        const updateMuteStatus = () => {
            setTrackMuted(!audioTrack.enabled || audioTrack.muted || audioTrack.readyState === "ended");
        };
        updateMuteStatus();
        audioTrack.addEventListener("mute", updateMuteStatus);
        audioTrack.addEventListener("unmute", updateMuteStatus);
        audioTrack.addEventListener("ended", updateMuteStatus);
        return () => {
            audioTrack.removeEventListener("mute", updateMuteStatus);
            audioTrack.removeEventListener("unmute", updateMuteStatus);
            audioTrack.removeEventListener("ended", updateMuteStatus);
        };
    }, [stream, isLocal]);

    const isSpeaking = useAudioActivity(stream, !isMuted);
    const avatarSrc = getAvatarSrc(user?.avatar || user?.profileImage || user?.image);
    const rawName = user?.name || user?.fullName || (isLocal ? "You" : "Participant");
    const displayName = isLocal ? `${rawName} (You)` : rawName;

    return (
        <div className={`call-voice-card ${isSpeaking ? "is-speaking" : ""}`}>
            <div className={`call-avatar-large ${isSpeaking ? "speaking-pulse" : ""}`}>
                {avatarSrc ? (
                    <img
                        src={avatarSrc}
                        alt={displayName}
                        onError={(e) => {
                            e.currentTarget.style.display = "none";
                            if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
                        }}
                    />
                ) : null}
                <span style={{ display: avatarSrc ? "none" : "inline" }}>
                    {(rawName || "U").charAt(0).toUpperCase()}
                </span>
            </div>
            <div className="call-participant-pill prominent">
                <span className={`call-pill-mic ${isMuted ? "muted" : "unmuted"}`} title={isMuted ? "Muted" : "Microphone active"}>
                    {isMuted ? <MicOff size={13} /> : <Mic size={13} />}
                </span>
                <span className="call-pill-name">{displayName}</span>
            </div>
        </div>
    );
};

const RemoteAudioTrack = ({ participant }) => {
    const audioRef = useRef(null);

    useEffect(() => {
        if (!audioRef.current || !participant.stream) return;

        audioRef.current.srcObject = participant.stream;
        playMediaElement(audioRef.current, "Remote voice audio");
    }, [participant.stream]);

    return <audio ref={audioRef} autoPlay playsInline />;
};

const ROSTER_STATUS = {
    joined: { label: "In call", tone: "ok" },
    invited: { label: "Ringing…", tone: "ringing" },
    missed: { label: "No answer", tone: "warn" },
    rejected: { label: "Declined", tone: "warn" },
    ended: { label: "Left", tone: "muted" },
    removed: { label: "Removed", tone: "bad" },
};

const CallOverlay = forwardRef(({ socket, currentUser, onCallEvent }, ref) => {
    const [call, setCall] = useState(null);
    const [error, setError] = useState("");
    const [isMuted, setIsMuted] = useState(false);
    const isMutedRef = useRef(false);
    const [isCameraOff, setIsCameraOff] = useState(false);
    const [isMinimized, setIsMinimized] = useState(false);
    const [isScreenSharing, setIsScreenSharing] = useState(false);
    // Who is sharing a screen right now; their tile becomes the stage for everyone else.
    const [screenShareUserId, setScreenShareUserId] = useState(null);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [connectionStatus, setConnectionStatus] = useState("");
    const [floatingPosition, setFloatingPosition] = useState({ x: 24, y: 90 });
    const [remoteParticipants, setRemoteParticipants] = useState([]);
    const [localStream, setLocalStream] = useState(null);
    const [showAddPeople, setShowAddPeople] = useState(false);
    // Group calls this user left (or missed/declined) that are still going on: offered to join again.
    const [rejoinableCalls, setRejoinableCalls] = useState([]);
    // Group call roster from the server: who is in, ringing, missed, left or removed (and by whom).
    const [callRoster, setCallRoster] = useState([]);
    const [showRoster, setShowRoster] = useState(false);
    const [callNotices, setCallNotices] = useState([]);
    const [availableUsers, setAvailableUsers] = useState([]);
    const [selectedInviteIds, setSelectedInviteIds] = useState([]);
    const [isInvitingPeople, setIsInvitingPeople] = useState(false);
    const [pendingTaskPrompt, setPendingTaskPrompt] = useState(null);
    const [remarkPrompts, setRemarkPrompts] = useState([]);
    const [remarkText, setRemarkText] = useState("");
    const [remarkSubmitting, setRemarkSubmitting] = useState(false);
    const [remarkError, setRemarkError] = useState("");
    const [remarkNotice, setRemarkNotice] = useState("");
    const localVideoRef = useRef(null);
    const peerConnectionsRef = useRef(new Map());
    const localStreamRef = useRef(null);
    const cameraVideoTrackRef = useRef(null);
    const screenTrackRef = useRef(null);
    const candidateQueuesRef = useRef(new Map());
    const activeCallRef = useRef(null);
    const audioContextRef = useRef(null);
    const ringtoneTimerRef = useRef(null);
    const callTimeoutRef = useRef(null);
    const statsTimerRef = useRef(null);
    const durationTimerRef = useRef(null);
    const connectedAtRef = useRef(null);
    const endedCallIdsRef = useRef(new Set());
    const reconnectTimersRef = useRef(new Map());
    const floatingDragRef = useRef(null);
    const pendingInviteIdsRef = useRef([]);
    const iceServersRef = useRef(getFallbackIceServers());
    const iceServersLoadedAtRef = useRef(0);
    const turnAvailableRef = useRef(false);
    const iceRestartAttemptsRef = useRef(new Map());
    const currentUserId = getUserId(currentUser) || getUserId(getStoredUser());

    const loadIceServers = async () => {
        const cacheAge = Date.now() - iceServersLoadedAtRef.current;
        if (iceServersLoadedAtRef.current && cacheAge < 5 * 60 * 1000) {
            return iceServersRef.current;
        }

        try {
            const token = accountStorage.getItem("token");
            const response = await fetch(`${API_URL}/chat/turn-credentials`, {
                credentials: "omit",
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });

            if (!response.ok) {
                throw new Error(`TURN credentials request failed (${response.status})`);
            }

            const iceServers = await response.json();
            if (!Array.isArray(iceServers) || iceServers.length === 0) {
                throw new Error("TURN credentials response is empty");
            }

            iceServersRef.current = iceServers;
            iceServersLoadedAtRef.current = Date.now();
            turnAvailableRef.current = hasTurnServer(iceServers);
            logCall("Loaded ICE servers", iceServers.map(server => ({
                urls: Array.isArray(server.urls) ? server.urls : [server.urls],
                hasUsername: Boolean(server.username),
            })));
            return iceServers;
        } catch (turnError) {
            logCall("Using STUN-only fallback; self-hosted TURN credentials unavailable", turnError.message || turnError);
            iceServersRef.current = getFallbackIceServers();
            turnAvailableRef.current = false;
            return iceServersRef.current;
        }
    };

    // STUN alone cannot punch through symmetric NAT / mobile data, so a call that drops without a
    // TURN relay must say why instead of looping on "Reconnecting...".
    const connectionFailureMessage = () => (
        turnAvailableRef.current
            ? "Call connection lost. Please check your internet and try again."
            : "Call relay (TURN) server is unavailable, so calls across different networks cannot connect. Please contact the administrator."
    );

    const stopRingtone = () => {
        if (ringtoneTimerRef.current) {
            clearInterval(ringtoneTimerRef.current);
            ringtoneTimerRef.current = null;
        }

        const audioCtx = audioContextRef.current;
        if (audioCtx && audioCtx.state !== "closed") {
            try {
                audioCtx.suspend();
            } catch (error) {
                console.warn("Failed to suspend ringtone audio context", error);
            }
        }
    };

    const stopStatsLogging = () => {
        if (statsTimerRef.current) {
            window.clearInterval(statsTimerRef.current);
            statsTimerRef.current = null;
        }
    };

    const stopDurationTimer = () => {
        if (durationTimerRef.current) {
            window.clearInterval(durationTimerRef.current);
            durationTimerRef.current = null;
        }
    };

    const startDurationTimer = (startedAt = new Date().toISOString()) => {
        if (!connectedAtRef.current) {
            connectedAtRef.current = startedAt;
        }
        if (durationTimerRef.current) return;

        const tick = () => {
            const startedAtTime = new Date(connectedAtRef.current).getTime();
            if (!Number.isNaN(startedAtTime)) {
                setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAtTime) / 1000)));
            }
        };

        tick();
        durationTimerRef.current = window.setInterval(tick, 1000);
    };

    const stopScreenShare = async ({ restoreCamera = true } = {}) => {
        const screenTrack = screenTrackRef.current;
        const sharedCallId = activeCallRef.current?.callId;
        if (sharedCallId) socket?.emit("call:screen-share", { callId: sharedCallId, sharing: false });
        if (!screenTrack) {
            setIsScreenSharing(false);
            return;
        }

        screenTrack.onended = null;
        try {
            screenTrack.stop();
        } catch {
            void 0;
        }
        screenTrackRef.current = null;

        const restoreTrack = restoreCamera ? cameraVideoTrackRef.current : null;
        await Promise.all([...peerConnectionsRef.current.values()].map(async peerConnection => {
            const videoSender = peerConnection.getSenders().find(sender => sender.track?.kind === "video");
            if (videoSender && restoreTrack) {
                await videoSender.replaceTrack(restoreTrack);
            } else if (videoSender && !restoreTrack) {
                await videoSender.replaceTrack(null);
            }
        }));

        setIsScreenSharing(false);
        if (restoreTrack) {
            restoreTrack.enabled = !isCameraOff;
            if (localVideoRef.current && localStreamRef.current) {
                localVideoRef.current.srcObject = localStreamRef.current;
            }
        }
    };

    const clearReconnectTimers = () => {
        reconnectTimersRef.current.forEach(timer => window.clearTimeout(timer));
        reconnectTimersRef.current.clear();
    };

    const startStatsLogging = () => {
        if (!isCallDebugEnabled() || statsTimerRef.current) return;

        statsTimerRef.current = window.setInterval(async () => {
            for (const [peerUserId, peerConnection] of peerConnectionsRef.current.entries()) {
                try {
                    const stats = await peerConnection.getStats();
                    const summary = {
                        peerUserId,
                        inbound: [],
                        outbound: [],
                        selectedPair: null,
                    };

                    stats.forEach(report => {
                        if (report.type === "inbound-rtp" && !report.isRemote) {
                            summary.inbound.push({
                                kind: report.kind || report.mediaType,
                                bytesReceived: report.bytesReceived,
                                packetsReceived: report.packetsReceived,
                                packetsLost: report.packetsLost,
                                jitter: report.jitter,
                            });
                        }
                        if (report.type === "outbound-rtp" && !report.isRemote) {
                            summary.outbound.push({
                                kind: report.kind || report.mediaType,
                                bytesSent: report.bytesSent,
                                packetsSent: report.packetsSent,
                            });
                        }
                        if (report.type === "candidate-pair" && report.selected) {
                            summary.selectedPair = {
                                state: report.state,
                                nominated: report.nominated,
                                bytesSent: report.bytesSent,
                                bytesReceived: report.bytesReceived,
                                currentRoundTripTime: report.currentRoundTripTime,
                            };
                        }
                    });

                    logCall("Stats snapshot", summary);
                } catch (error) {
                    logCall("Stats snapshot failed", { peerUserId, error: error.message || error });
                }
            }
        }, 5000);
    };

    // Browsers keep an AudioContext created without a user gesture suspended, so an incoming call
    // on a page nobody had clicked yet rang silently. Create/resume it on the first interaction.
    const getRingtoneContext = () => {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        if (!audioContextRef.current || audioContextRef.current.state === "closed") {
            audioContextRef.current = new AudioContextClass();
        }
        return audioContextRef.current;
    };

    useEffect(() => {
        const unlock = () => {
            const audioCtx = getRingtoneContext();
            if (!audioCtx) return;
            if (audioCtx.state === "suspended") {
                // Keep it suspended again unless a ringtone is playing.
                audioCtx.resume().then(() => {
                    if (!ringtoneTimerRef.current) audioCtx.suspend().catch(() => {});
                }).catch(() => {});
            }
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
        };
        window.addEventListener("pointerdown", unlock);
        window.addEventListener("keydown", unlock);
        return () => {
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
        };
    }, []);

    const startRingtone = () => {
        stopRingtone();
        const audioCtx = getRingtoneContext();
        if (!audioCtx) return;

        // Phone-style double ring: two short 440+480Hz bursts, then a pause.
        const playBurst = startAt => {
            const gain = audioCtx.createGain();
            gain.gain.setValueAtTime(0.0001, startAt);
            gain.gain.exponentialRampToValueAtTime(0.35, startAt + 0.02);
            gain.gain.setValueAtTime(0.35, startAt + 0.38);
            gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.4);
            gain.connect(audioCtx.destination);
            [440, 480].forEach(frequency => {
                const oscillator = audioCtx.createOscillator();
                oscillator.type = "sine";
                oscillator.frequency.value = frequency;
                oscillator.connect(gain);
                oscillator.start(startAt);
                oscillator.stop(startAt + 0.4);
                oscillator.onended = () => oscillator.disconnect();
            });
            window.setTimeout(() => gain.disconnect(), 600 + (startAt - audioCtx.currentTime) * 1000);
        };
        const ring = () => {
            const now = audioCtx.currentTime;
            playBurst(now);
            playBurst(now + 0.6);
        };

        if (audioCtx.state === "suspended") {
            audioCtx.resume().catch(() => {});
        }

        ring();
        ringtoneTimerRef.current = window.setInterval(ring, 2400);
    };

    const attachLocalStream = (stream) => {
        stream.getAudioTracks().forEach(track => { track.enabled = !isMutedRef.current; });
        localStreamRef.current = stream;
        setLocalStream(stream);
        if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
        }
    };

    useEffect(() => {
        if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
        }
    }, [call?.status, call?.type, isMinimized, localStream, remoteParticipants, isScreenSharing]);

    const upsertRemoteParticipant = (userId, patch) => {
        setRemoteParticipants(prev => {
            const existing = prev.find(participant => participant.userId === userId);
            if (existing) {
                return prev.map(participant => (
                    participant.userId === userId
                        ? { ...participant, ...patch, user: patch.user || participant.user }
                        : participant
                ));
            }

            return [...prev, {
                userId,
                user: patch.user || { _id: userId, name: "Participant" },
                stream: patch.stream || null,
            }];
        });
    };

    const stopStreams = () => {
        if (screenTrackRef.current) {
            screenTrackRef.current.onended = null;
            try {
                screenTrackRef.current.stop();
            } catch {
                void 0;
            }
            screenTrackRef.current = null;
        }
        localStreamRef.current?.getTracks().forEach(track => track.stop());
        localStreamRef.current = null;
        setLocalStream(null);
        cameraVideoTrackRef.current = null;
        setRemoteParticipants([]);
        setScreenShareUserId(null);
    };

    const resetPeers = () => {
        peerConnectionsRef.current.forEach(peerConnection => peerConnection.close());
        peerConnectionsRef.current.clear();
        candidateQueuesRef.current.clear();
        iceRestartAttemptsRef.current.clear();
    };

    const resetCall = () => {
        stopRingtone();
        window.clearTimeout(callTimeoutRef.current);
        callTimeoutRef.current = null;
        stopStatsLogging();
        stopDurationTimer();
        clearReconnectTimers();
        resetPeers();
        stopStreams();
        activeCallRef.current = null;
        setCall(null);
        setError("");
        isMutedRef.current = false;
        setIsMuted(false);
        setIsCameraOff(false);
        setIsScreenSharing(false);
        setIsMinimized(false);
        setShowAddPeople(false);
        setCallRoster([]);
        setShowRoster(false);
        setCallNotices([]);
        setSelectedInviteIds([]);
        setIsInvitingPeople(false);
        pendingInviteIdsRef.current = [];
        setElapsedSeconds(0);
        setConnectionStatus("");
        connectedAtRef.current = null;
    };

    const emitCallEvent = (callEvent, overrides = {}) => {
        if (!callEvent?.callId) return;

        onCallEvent?.({
            callId: callEvent.callId,
            type: callEvent.type,
            direction: callEvent.isCaller ? "outgoing" : "incoming",
            status: callEvent.status,
            title: callEvent.title || callEvent.peerUser?.name || "User",
            peerUser: callEvent.peerUser,
            peerUserId: callEvent.peerUserId,
            participantIds: callEvent.participantIds,
            participantCount: callEvent.participantIds?.length || 1,
            isGroupCall: callEvent.isGroupCall,
            ...overrides,
        });
    };

    const getConnectedDurationSeconds = () => {
        const startedAtTime = connectedAtRef.current ? new Date(connectedAtRef.current).getTime() : NaN;
        if (Number.isNaN(startedAtTime)) return 0;
        return Math.max(0, Math.floor((Date.now() - startedAtTime) / 1000));
    };

    const activateCall = (nextCall, overrides = {}) => {
        const connectedAt = overrides.connectedAt || connectedAtRef.current || new Date().toISOString();
        const activeNextCall = {
            ...nextCall,
            status: "active",
            connectedAt,
        };
        activeCallRef.current = activeNextCall;
        setCall(activeNextCall);
        setConnectionStatus("Connected");
        stopRingtone();
        startStatsLogging();
        startDurationTimer(connectedAt);
        emitCallEvent(activeNextCall, {
            status: "answered",
            connectedAt,
            durationSeconds: getConnectedDurationSeconds(),
            ...overrides,
        });
        return activeNextCall;
    };

    const completeCall = (status = "ended", extra = {}) => {
        const activeCall = activeCallRef.current;
        if (!activeCall?.callId) return;
        if (endedCallIdsRef.current.has(activeCall.callId)) return;
        endedCallIdsRef.current.add(activeCall.callId);

        const endedAt = new Date().toISOString();
        const durationSeconds = ["ended", "completed"].includes(status)
            ? getConnectedDurationSeconds()
            : 0;

        emitCallEvent(activeCall, {
            status,
            endedAt,
            connectedAt: connectedAtRef.current || activeCall.connectedAt,
            durationSeconds,
            durationLabel: formatCallDuration(durationSeconds),
            ...extra,
        });
    };

    const emitToPeer = (peerUserId, eventName, payload = {}) => {
        const activeCall = activeCallRef.current;
        if (!socket || !activeCall?.callId || !peerUserId) return;

        socket.emit(eventName, {
            ...payload,
            callId: activeCall.callId,
            toUserId: peerUserId,
            callType: activeCall.type,
        });
    };

    // Is the call on screen still a real call? A ringing or connecting call is alive by definition;
    // a connected call is alive only while at least one peer connection is not failed/closed.
    const isActiveCallAlive = () => {
        const activeCall = activeCallRef.current;
        if (!activeCall) return false;
        if (endedCallIdsRef.current.has(activeCall.callId)) return false;
        if (["incoming", "outgoing", "connecting"].includes(activeCall.status)) return true;
        const connections = [...peerConnectionsRef.current.values()];
        if (connections.length) {
            return connections.some(connection => !["failed", "closed"].includes(connection.connectionState));
        }
        // Just answered: the caller's offer has not arrived yet, so there is no peer connection to
        // judge by. Give that handshake a window before calling the call dead.
        const connectedAtTime = connectedAtRef.current ? new Date(connectedAtRef.current).getTime() : NaN;
        return !Number.isNaN(connectedAtTime) && Date.now() - connectedAtTime < 20000;
    };

    // Only the side that made the offer renegotiates; the other side gets the fresh offer and
    // answers it, so both ends do not try to restart at the same time.
    const restartIceForPeer = async (peerUserId) => {
        const peerConnection = peerConnectionsRef.current.get(peerUserId);
        if (!peerConnection || peerConnection.connectionState === "closed") return;
        if (peerConnection.localDescription?.type !== "offer") return;
        if (peerConnection.signalingState !== "stable") return;

        const attempts = iceRestartAttemptsRef.current.get(peerUserId) || 0;
        if (attempts >= 2) return;
        iceRestartAttemptsRef.current.set(peerUserId, attempts + 1);

        try {
            logCall("ICE restart", { peerUserId, attempt: attempts + 1 });
            setConnectionStatus("Reconnecting...");
            const offer = await peerConnection.createOffer({ iceRestart: true });
            await peerConnection.setLocalDescription(offer);
            emitToPeer(peerUserId, "call:offer", { offer });
        } catch (restartError) {
            logCall("ICE restart failed", { peerUserId, error: restartError?.message || restartError });
        }
    };

    // A peer that never came back: in a group call only that person drops out, in a one-to-one call
    // the whole call is closed so no stale call is left behind.
    const handleDeadPeer = (peerUserId) => {
        const activeCall = activeCallRef.current;
        if (!activeCall) return;

        const livePeerIds = [...peerConnectionsRef.current.entries()]
            .filter(([id, connection]) => id !== peerUserId && !["failed", "closed"].includes(connection.connectionState))
            .map(([id]) => id);

        if (activeCall.isGroupCall && livePeerIds.length) {
            dropCallParticipants([peerUserId]);
            return;
        }

        socket?.emit("call:end", { callId: activeCall.callId });
        completeCall(activeCall.status === "active" ? "ended" : "cancelled");
        resetCall();
        setError(connectionFailureMessage());
    };

    const createPeerConnection = (peerUserId, peerUser = null) => {
        if (peerConnectionsRef.current.has(peerUserId)) {
            return peerConnectionsRef.current.get(peerUserId);
        }

        const peerConnection = new RTCPeerConnection({ iceServers: iceServersRef.current });
        logCall("PeerConnection created", { peerUserId, iceServerCount: iceServersRef.current.length });

        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                logCall("Local ICE candidate", { peerUserId, ...summarizeCandidate(event.candidate) });
                emitToPeer(peerUserId, "call:ice-candidate", { candidate: event.candidate });
            } else {
                logCall("ICE gathering complete", { peerUserId });
            }
        };

        peerConnection.onicegatheringstatechange = () => {
            logCall("iceGatheringState", { peerUserId, state: peerConnection.iceGatheringState });
        };

        peerConnection.oniceconnectionstatechange = () => {
            logCall("iceConnectionState", { peerUserId, state: peerConnection.iceConnectionState });
            if (peerConnection.iceConnectionState === "disconnected") {
                setConnectionStatus("Reconnecting...");
            }
            // A failed ICE path can often be rebuilt with fresh candidates (a network switch from
            // Wi-Fi to mobile data is the usual cause) instead of killing the call outright.
            if (peerConnection.iceConnectionState === "failed") {
                restartIceForPeer(peerUserId);
            }
        };

        peerConnection.onsignalingstatechange = () => {
            logCall("signalingState", { peerUserId, state: peerConnection.signalingState });
        };

        peerConnection.ontrack = (event) => {
            logCall("Remote track received", {
                peerUserId,
                kind: event.track?.kind,
                readyState: event.track?.readyState,
                streamCount: event.streams?.length || 0,
            });
            const [stream] = event.streams;
            if (stream) {
                upsertRemoteParticipant(peerUserId, {
                    user: peerUser || getKnownParticipantUser(activeCallRef.current?.peerUser, peerUserId),
                    stream,
                });
            }
        };

        peerConnection.onconnectionstatechange = () => {
            logCall("connectionState", { peerUserId, state: peerConnection.connectionState });
            if (["connected", "completed"].includes(peerConnection.connectionState)) {
                setConnectionStatus("Connected");
                iceRestartAttemptsRef.current.delete(peerUserId);
                if (reconnectTimersRef.current.has(peerUserId)) {
                    window.clearTimeout(reconnectTimersRef.current.get(peerUserId));
                    reconnectTimersRef.current.delete(peerUserId);
                }
            }
            if (["disconnected", "failed"].includes(peerConnection.connectionState)) {
                setConnectionStatus("Reconnecting...");
                if (peerConnection.connectionState === "failed") restartIceForPeer(peerUserId);
                if (!reconnectTimersRef.current.has(peerUserId)) {
                    const timer = window.setTimeout(() => {
                        reconnectTimersRef.current.delete(peerUserId);
                        const latestConnection = peerConnectionsRef.current.get(peerUserId);
                        if (!latestConnection || !["failed", "disconnected", "closed"].includes(latestConnection.connectionState)) return;
                        setRemoteParticipants(prev => prev.filter(participant => participant.userId !== peerUserId));
                        setConnectionStatus("Connection interrupted");
                        // A dead peer used to leave activeCallRef set forever: the overlay stayed on
                        // screen and every later incoming call was silently rejected as "busy".
                        handleDeadPeer(peerUserId);
                    }, 20000);
                    reconnectTimersRef.current.set(peerUserId, timer);
                }
            }
            if (peerConnection.connectionState === "closed") {
                setRemoteParticipants(prev => prev.filter(participant => participant.userId !== peerUserId));
            }
        };

        localStreamRef.current?.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStreamRef.current);
        });
        if (screenTrackRef.current) {
            peerConnection.addTrack(screenTrackRef.current, new MediaStream([screenTrackRef.current]));
        }

        peerConnectionsRef.current.set(peerUserId, peerConnection);
        upsertRemoteParticipant(peerUserId, {
            user: peerUser || getKnownParticipantUser(activeCallRef.current?.peerUser, peerUserId),
        });
        return peerConnection;
    };

    const removePeer = (peerUserId) => {
        const id = String(peerUserId);
        const timer = reconnectTimersRef.current.get(id);
        if (timer) {
            clearTimeout(timer);
            reconnectTimersRef.current.delete(id);
        }
        const pc = peerConnectionsRef.current.get(id);
        if (pc) {
            try {
                pc.ontrack = null;
                pc.onicecandidate = null;
                pc.onconnectionstatechange = null;
                pc.close();
            } catch (_) {}
            peerConnectionsRef.current.delete(id);
        }
        if (reconnectTimersRef.current.has(id)) {
            window.clearTimeout(reconnectTimersRef.current.get(id));
            reconnectTimersRef.current.delete(id);
        }
        candidateQueuesRef.current.delete(id);
        iceRestartAttemptsRef.current.delete(id);
        setRemoteParticipants(prev => prev.filter(participant => String(participant.userId) !== id));
    };

    // Drop people who left, declined or could not be added, so they can be invited again.
    const dropCallParticipants = (userIds) => {
        const activeCall = activeCallRef.current;
        if (!activeCall || !userIds.length) return;
        const normalizedIds = userIds.map(id => String(id));
        normalizedIds.forEach(removePeer);

        // Immediate removal from remote participants grid
        setRemoteParticipants(prev => prev.filter(p => !normalizedIds.includes(String(p.userId))));

        const nextCall = {
            ...activeCall,
            participantIds: (activeCall.participantIds || []).filter(id => !normalizedIds.includes(String(id))),
        };
        activeCallRef.current = nextCall;
        setCall(nextCall);

        // If it's a 1-to-1 call and the other peer left, end call cleanly
        if (!activeCall.isGroupCall && (normalizedIds.includes(String(activeCall.peerUserId)) || peerConnectionsRef.current.size === 0)) {
            completeCall("ended");
            resetCall();
        }
    };

    const getMediaStream = async (callType) => {
        try {
            if (!isSecureMediaContext()) {
                const insecureError = new Error("Insecure context");
                insecureError.name = "SecurityError";
                throw insecureError;
            }
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error("Media devices are not supported in this browser.");
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: callType === "video",
            });
            cameraVideoTrackRef.current = stream.getVideoTracks()[0] || null;
            attachLocalStream(stream);
            return stream;
        } catch (mediaError) {
            // The caller decides whether to keep this on screen: resetCall() clears it, so an
            // accept failure re-shows the reason after the reset (see acceptCall).
            const reason = describeMediaError(mediaError, callType);
            mediaError.userMessage = reason;
            setError(reason);
            throw mediaError;
        }
    };

    const flushCandidateQueue = async (peerUserId) => {
        const peerConnection = peerConnectionsRef.current.get(peerUserId);
        if (!peerConnection?.remoteDescription) return;

        const queuedCandidates = candidateQueuesRef.current.get(peerUserId) || [];
        candidateQueuesRef.current.set(peerUserId, []);

        await Promise.all(queuedCandidates.map(candidate => (
            peerConnection.addIceCandidate(new RTCIceCandidate(candidate)).catch(error => {
                logCall("Queued ICE candidate rejected", { peerUserId, error: error.message || error });
            })
        )));
    };

    const checkCallAvailability = (participantIds) => new Promise((resolve) => {
        if (!socket?.connected) {
            resolve({ success: false, reason: "Socket is not connected. Please refresh and try the call again." });
            return;
        }

        let settled = false;
        const finish = (response) => {
            if (settled) return;
            settled = true;
            resolve(response || { success: false, reason: "Users are not available for the call." });
        };

        socket.emit("call:check-availability", { participantIds }, finish);
        window.setTimeout(() => {
            finish({ success: true, warning: "Call availability check timeout; continuing with invite." });
        }, 3000);
    });

    const loadAvailableUsers = async () => {
        try {
            const response = await getCompanyUsers();
            setAvailableUsers(Array.isArray(response.data?.users) ? response.data.users : []);
        } catch (fetchError) {
            logCall("Unable to load call invite users", fetchError);
            setError("Unable to load users for invite.");
        }
    };

    const openAddPeople = async () => {
        setShowAddPeople(true);
        setSelectedInviteIds([]);
        if (!availableUsers.length) {
            await loadAvailableUsers();
        }
    };

    const inviteSelectedPeople = async () => {
        const activeCall = activeCallRef.current;
        const inviteIds = uniqueIds(selectedInviteIds)
            .filter(userId => userId !== currentUserId)
            .filter(userId => !(activeCall?.participantIds || []).includes(userId));

        if (!activeCall?.callId || inviteIds.length === 0) {
            setShowAddPeople(false);
            return;
        }

        setIsInvitingPeople(true);
        try {
            const availability = await checkCallAvailability(inviteIds);
            const targetIds = availability.availableIds?.length ? availability.availableIds : inviteIds;
            if (!availability.success || targetIds.length === 0) {
                setError(availability.reason || "Selected users are offline.");
                return;
            }

            const nextCall = {
                ...activeCall,
                isGroupCall: true,
                participantIds: uniqueIds([...(activeCall.participantIds || []), ...targetIds]),
            };
            activeCallRef.current = nextCall;
            setCall(nextCall);

            targetIds.forEach(userId => {
                const user = availableUsers.find(candidate => getUserId(candidate) === userId);
                upsertRemoteParticipant(userId, { user: user || { _id: userId, name: "Participant" } });
            });

            pendingInviteIdsRef.current = targetIds;
            socket.emit("call:add-participants", {
                callId: activeCall.callId,
                participantIds: targetIds,
                callType: activeCall.type,
                title: activeCall.title,
                isGroupCall: true,
                callerUser: getCurrentUserPublicInfo(currentUser),
            });

            setError(availability.unavailableIds?.length
                ? "Some selected users are offline; inviting available users."
                : "");
            setShowAddPeople(false);
            setSelectedInviteIds([]);
        } finally {
            setIsInvitingPeople(false);
        }
    };

    const removeCallParticipant = (userId) => {
        const activeCall = activeCallRef.current;
        if (!activeCall?.callId || !userId) return;
        socket?.emit("call:remove-participant", { callId: activeCall.callId, userId });
    };

    const muteCallParticipant = (userId) => {
        const callId = activeCallRef.current?.callId;
        if (!callId || !userId || !socket?.connected) return;
        socket.timeout(5000).emit("call:mute-participant", { callId, userId }, (error, result) => {
            if (activeCallRef.current?.callId !== callId) return;
            if (error || !result?.success) setError(result?.reason || "Unable to mute participant. Please try again.");
        });
    };

    // Ring someone again who missed, declined, left or was removed.
    const reinviteCallParticipant = (userId) => {
        const activeCall = activeCallRef.current;
        if (!activeCall?.callId || !userId) return;
        socket?.emit("call:add-participants", {
            callId: activeCall.callId,
            participantIds: [userId],
            callType: activeCall.type,
            title: activeCall.title,
            isGroupCall: true,
            callerUser: getCurrentUserPublicInfo(currentUser),
        });
    };

    const startCall = async (callType, user, options = {}) => {
        if (!socket || !user) {
            setError("Unable to start the call.");
            return;
        }

        if (!socket.connected) {
            setError("Socket is not connected. Please refresh and try the call again.");
            return;
        }

        const myUser = (currentUser && (getUserId(currentUser) || currentUser.name)) ? currentUser : getStoredUser();
        const myId = getUserId(myUser) || currentUserId;
        const participantIds = getCallParticipantIds(user, myId);
        if (participantIds.length === 0) {
            setError("No participant found for the call.");
            return;
        }

        const availability = await checkCallAvailability(participantIds);
        if (!availability.success) {
            setError(availability.reason || "Users are offline.");
            return;
        }

        const isGroupCall = Boolean(user.isGroup || (Array.isArray(user.members) && user.members.length > 2) || participantIds.length > 1);
        const callTitle = isGroupCall ? getGroupName(user) : (user.name || user.fullName || "User");

        if (typeof options.createTask !== "boolean") {
            setPendingTaskPrompt({
                callType,
                user,
                title: callTitle,
                isGroupCall,
            });
            return;
        }

        const createTask = Boolean(options.createTask);
        const nextCall = {
            callId: `${myId || "user"}-${Date.now()}`,
            type: callType,
            status: "outgoing",
            peerUser: user,
            peerUserId: participantIds[0],
            participantIds,
            isCaller: true,
            isGroupCall,
            createTask,
            title: callTitle,
        };

        activeCallRef.current = nextCall;
        setCall(nextCall);
        emitCallEvent(nextCall, {
            status: "ringing",
            startedAt: new Date().toISOString(),
        });
        setRemoteParticipants(participantIds.map(userId => ({
            userId,
            user: getKnownParticipantUser(user, userId) || (participantIds.length === 1 ? user : { _id: userId, name: "Participant" }),
            stream: null,
        })));
        setError("");

        try {
            await loadIceServers();
            await getMediaStream(callType);
            startRingtone();
            const convId = (user?.conversation?._id || user?.conversationId || (user?.isGroup ? (user?._id || user?.id) : "") || "").toString();
            socket.emit("call:invite", {
                callId: nextCall.callId,
                participantIds,
                toUserId: participantIds[0],
                callType,
                isGroupCall,
                createTask,
                conversationId: convId,
                groupTitle: isGroupCall ? getGroupName(user) : "",
                title: isGroupCall ? getGroupName(user) : "",
                callerUser: getCurrentUserPublicInfo(myUser),
            });
            callTimeoutRef.current = window.setTimeout(() => {
                if (activeCallRef.current?.callId === nextCall.callId && activeCallRef.current?.status === "outgoing") {
                    socket.emit("call:end", { callId: nextCall.callId });
                    emitCallEvent(nextCall, { status: "missed" });
                    resetCall();
                    setError("The call was not answered.");
                }
            }, 45000);
        } catch (mediaError) {
            logCall("startCall media error", mediaError);
            emitCallEvent(nextCall, { status: "failed" });
            resetCall();
        }
    };

    const rejoinCall = async (callInfo = {}) => {
        const callId = callInfo.callId?.toString();
        if (!callId || !callInfo.isGroupCall) return;

        const callType = callInfo.callType === "video" ? "video" : "audio";
        const isGroupCall = Boolean(callInfo.isGroupCall);
        const myUser = currentUser || getStoredUser();

        const nextCall = {
            callId,
            type: callType,
            status: "active",
            peerUser: callInfo.peerUser || null,
            peerUserId: callInfo.peerUserId || "",
            participantIds: [],
            isCaller: false,
            isGroupCall,
            conversationId: callInfo.conversationId || "",
            title: callInfo.title || (isGroupCall ? "Group call" : "Call"),
        };

        activeCallRef.current = nextCall;
        setCall(nextCall);
        setConnectionStatus("Joining call...");
        setIsMinimized(false);
        setError("");

        try {
            await loadIceServers();
            await getMediaStream(callType);
            stopRingtone();
            socket?.emit("call:rejoin", { callId }, async (res) => {
                if (!res?.success) {
                    setError(res?.message || "Could not rejoin call");
                    resetCall();
                    return;
                }
                logCall("Successfully rejoined call", res);
                if (Array.isArray(res.participants)) {
                    res.participants.forEach(p => {
                        if (p.userId && String(p.userId) !== String(currentUserId)) {
                            upsertRemoteParticipant(String(p.userId), { user: p.user });
                        }
                    });
                }
            });
        } catch (mediaError) {
            logCall("rejoinCall media error", mediaError);
            setError("Could not access microphone/camera to rejoin");
            resetCall();
        }
    };

    useImperativeHandle(ref, () => ({
        startCall,
        rejoinCall,
        getActiveCall: () => activeCallRef.current,
    }));

    const acceptCall = async () => {
        const activeCall = activeCallRef.current;
        if (!activeCall) return;

        try {
            await loadIceServers();
            await getMediaStream(activeCall.type);
            const acceptedCall = { ...activeCall, status: "connecting" };
            activeCallRef.current = acceptedCall;
            setCall(acceptedCall);
            emitCallEvent(acceptedCall, { status: "answered" });
            stopRingtone();
            window.clearTimeout(callTimeoutRef.current);
            callTimeoutRef.current = null;
            socket.emit("call:accept", {
                callId: activeCall.callId,
                callType: activeCall.type,
            });
        } catch (mediaError) {
            logCall("acceptCall media error", mediaError);
            socket.emit("call:reject", {
                callId: activeCall.callId,
            });
            completeCall("declined");
            resetCall();
            // resetCall() wipes the error, so the reason is put back afterwards; without this the
            // call just vanished and the person had no idea the mic was blocked.
            setError(mediaError?.userMessage || describeMediaError(mediaError, activeCall.type));
        }
    };

    const rejectCall = () => {
        const activeCall = activeCallRef.current;
        socket?.emit("call:reject", { callId: activeCall?.callId });
        if (activeCall) {
            completeCall(activeCall.isCaller ? "cancelled" : "declined");
        }
        resetCall();
    };

    const endCall = () => {
        const activeCall = activeCallRef.current;
        if (activeCall) {
            socket?.emit("call:end", { callId: activeCall.callId });
            completeCall(activeCall.status === "active" ? "ended" : "cancelled");
        }
        resetCall();
    };

    const publishMuteState = () => {
        const callId = activeCallRef.current?.callId;
        if (callId && socket?.connected) socket.emit("call:mic-state", { callId, muted: isMutedRef.current });
    };

    const toggleMute = () => {
        const nextMuted = !isMutedRef.current;
        isMutedRef.current = nextMuted;
        localStreamRef.current?.getAudioTracks().forEach(track => {
            track.enabled = !nextMuted;
        });
        setIsMuted(nextMuted);
        publishMuteState();
    };

    const toggleCamera = async () => {
        if (!cameraVideoTrackRef.current && localStreamRef.current) {
            try {
                const callId = activeCallRef.current?.callId;
                const cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
                const track = cameraStream.getVideoTracks()[0];
                if (!track || activeCallRef.current?.callId !== callId || !localStreamRef.current) {
                    cameraStream.getTracks().forEach(item => item.stop());
                    return;
                }
                cameraVideoTrackRef.current = track;
                localStreamRef.current.addTrack(track);
                for (const connection of peerConnectionsRef.current.values()) {
                    connection.addTrack(track, localStreamRef.current);
                }
                setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
                setIsCameraOff(false);
                await renegotiatePeers();
            } catch (mediaError) {
                setError(describeMediaError(mediaError, "video"));
            }
            return;
        }
        const nextCameraOff = !isCameraOff;
        localStreamRef.current?.getVideoTracks().forEach(track => {
            track.enabled = !nextCameraOff;
        });
        setIsCameraOff(nextCameraOff);
    };

    const renegotiatePeers = async () => {
        await Promise.all([...peerConnectionsRef.current.keys()].map(peerUserId => (
            createOfferForPeer(peerUserId).catch(error => {
                logCall("Renegotiation failed", { peerUserId, error: error.message || error });
            })
        )));
    };

    const startScreenShare = async () => {
        if (isScreenSharing) {
            await stopScreenShare();
            await renegotiatePeers();
            return;
        }

        if (!navigator.mediaDevices?.getDisplayMedia) {
            setError("Screen sharing is not supported in this browser.");
            return;
        }

        try {
            const displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
            });
            const [screenTrack] = displayStream.getVideoTracks();
            if (!screenTrack) throw new Error("No screen video track selected");

            screenTrackRef.current = screenTrack;
            screenTrack.onended = async () => {
                await stopScreenShare();
                await renegotiatePeers();
            };

            await Promise.all([...peerConnectionsRef.current.values()].map(async peerConnection => {
                const videoSender = peerConnection.getSenders().find(sender => sender.track?.kind === "video");
                if (videoSender) {
                    await videoSender.replaceTrack(screenTrack);
                } else {
                    peerConnection.addTrack(screenTrack, displayStream);
                }
            }));

            if (localVideoRef.current) {
                localVideoRef.current.srcObject = displayStream;
            }
            setIsScreenSharing(true);
            // Without this the others only see the screen squeezed into my small camera tile.
            const sharedCallId = activeCallRef.current?.callId;
            if (sharedCallId) socket?.emit("call:screen-share", { callId: sharedCallId, sharing: true });
            await renegotiatePeers();
        } catch (shareError) {
            logCall("Screen share failed", shareError);
            if (shareError?.name !== "NotAllowedError") {
                setError("Unable to start screen sharing.");
            }
        }
    };

    const toggleFullscreen = () => {
        const panel = document.querySelector(".call-overlay .call-panel");
        if (!document.fullscreenElement) {
            panel?.requestFullscreen?.().catch(error => logCall("Fullscreen request failed", error));
        } else {
            document.exitFullscreen?.().catch(error => logCall("Exit fullscreen failed", error));
        }
    };

    const createOfferForPeer = async (peerUserId, peerUser = null) => {
        const activeCall = activeCallRef.current;
        if (!activeCall || peerUserId === currentUserId) return;

        const peerConnection = createPeerConnection(peerUserId, peerUser);
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        emitToPeer(peerUserId, "call:offer", { offer });
    };

    useEffect(() => {
        if (!socket) return undefined;

        const handleIncoming = (data) => {
            if (activeCallRef.current?.callId === data.callId) return;
            if (activeCallRef.current && isActiveCallAlive()) {
                socket.emit("call:reject", {
                    callId: data.callId,
                });
                return;
            }
            // The old call is dead (every peer connection failed or closed, or it never connected):
            // clear it out instead of rejecting this call as "busy" forever.
            if (activeCallRef.current) {
                logCall("Dropping a dead call before ringing the new one", activeCallRef.current.callId);
                resetCall();
            }

            const myUser = (currentUser && (getUserId(currentUser) || currentUser.name)) ? currentUser : getStoredUser();
            const myId = currentUserId || getUserId(currentUser) || getUserId(myUser) || "";
            const callerUser = data.fromUser || data.callerUser || { _id: data.fromUserId, name: "User" };

            const rawParticipantIds = uniqueIds(data.participantIds || [data.fromUserId]);
            const otherIds = rawParticipantIds.filter(id => id && id !== myId && id !== data.fromUserId);
            const isGroupCall = Boolean(
                data.isGroupCall !== undefined
                    ? data.isGroupCall
                    : otherIds.length > 0
            );

            const displayTitle = isGroupCall
                ? (data.groupTitle || data.title || "Group call")
                : (callerUser?.name || "User");

            const incomingCall = {
                callId: data.callId,
                type: data.callType === "video" ? "video" : "audio",
                status: "incoming",
                peerUser: callerUser,
                peerUserId: data.fromUserId,
                participantIds: isGroupCall ? rawParticipantIds.filter(id => id !== myId) : [data.fromUserId],
                isCaller: false,
                isGroupCall,
                title: displayTitle,
            };

            activeCallRef.current = incomingCall;
            setCall(incomingCall);
            emitCallEvent(incomingCall, {
                status: "missed",
                startedAt: new Date().toISOString(),
            });
            setRemoteParticipants([{
                userId: data.fromUserId,
                user: callerUser,
                stream: null,
            }]);
            setError("");
            notifyIncomingCall(incomingCall);
            startRingtone();
        };

        const handleRinging = (data) => {
            const activeCall = activeCallRef.current;
            if (!activeCall || activeCall.callId !== data.callId) return;
            const pendingIds = pendingInviteIdsRef.current;
            pendingInviteIdsRef.current = [];
            if (pendingIds.length) {
                const ringingIds = uniqueIds(data.toUserIds || []);
                const inCallIds = uniqueIds(data.alreadyInCallIds || []);
                const stillRingingIds = uniqueIds(data.alreadyRingingIds || []);
                // People already in the call or still being rung stay on screen.
                const notAddedIds = pendingIds.filter(id => !ringingIds.includes(id) && !inCallIds.includes(id) && !stillRingingIds.includes(id));
                dropCallParticipants(notAddedIds);
                if (!ringingIds.length) {
                    setError(inCallIds.length && !stillRingingIds.length && !notAddedIds.length
                        ? "Selected users are already in this call."
                        : stillRingingIds.length && !notAddedIds.length
                            ? "Selected users are already being called. Please wait for them to answer."
                            : "Selected users could not be added right now. Please try again.");
                    return;
                }
            }
            setError(data.unavailableIds?.length ? "Some participants are offline; ringing the remaining participants." : "");
        };

        const handleUnavailable = (data) => {
            const activeCall = activeCallRef.current;
            if (activeCall && data.callId && activeCall.callId !== data.callId) return;
            // A failed "add people" must not end a call that is already connected.
            if (activeCall?.status === "active" && pendingInviteIdsRef.current.length) {
                dropCallParticipants(pendingInviteIdsRef.current);
                pendingInviteIdsRef.current = [];
                setError(data.reason || "Selected users are unavailable.");
                return;
            }
            const wasAnswering = Boolean(activeCall && !activeCall.isCaller && ["incoming", "connecting"].includes(activeCall.status));
            resetCall();
            setError(wasAnswering
                ? "This call has already ended on the caller's side."
                : (data.reason || "Users are not available for the call."));
        };

        const handleJoined = (data) => {
            const activeCall = activeCallRef.current;
            if (!activeCall || activeCall.callId !== data.callId) return;

            const connectedAt = data.answeredAt ? new Date(data.answeredAt).toISOString() : undefined;
            const activeNextCall = activateCall(activeCall, connectedAt ? { connectedAt } : {});
            applyScreenShareUserId(data.screenShareUserId);
            publishMuteState();

            (data.participants || []).forEach(participant => {
                upsertRemoteParticipant(participant.userId, { user: participant.user });
            });
        };

        const handleParticipantJoined = async (data) => {
            try {
                const activeCall = activeCallRef.current;
                if (!activeCall || activeCall.callId !== data.callId || !data.fromUserId || data.fromUserId === currentUserId) return;

                const connectedAt = data.answeredAt ? new Date(data.answeredAt).toISOString() : undefined;
                // Someone added mid-call turns a one-to-one call into a group call for everyone.
                const activeNextCall = activateCall({
                    ...activeCall,
                    isGroupCall: activeCall.isGroupCall || !(activeCall.participantIds || []).includes(data.fromUserId),
                    participantIds: uniqueIds([...activeCall.participantIds, data.fromUserId]),
                }, connectedAt ? { connectedAt } : {});
                window.clearTimeout(callTimeoutRef.current);
                callTimeoutRef.current = null;
                publishMuteState();
                upsertRemoteParticipant(data.fromUserId, { user: data.fromUser });
                await createOfferForPeer(data.fromUserId, data.fromUser);
            } catch (error) {
                logCall("call:participant-joined failed", error);
                setError("Unable to connect the participant.");
            }
        };

        const handleOffer = async (data) => {
            try {
                const activeCall = activeCallRef.current;
                if (!activeCall || activeCall.callId !== data.callId || !data.fromUserId) return;

                const peerConnection = createPeerConnection(data.fromUserId, data.fromUser);
                if (peerConnection.signalingState === "have-local-offer") {
                    try { await peerConnection.setLocalDescription({ type: "rollback" }); } catch (_) {}
                }
                await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
                await flushCandidateQueue(data.fromUserId);

                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);

                // A re-offer (ICE restart or renegotiation) must not re-announce the call as newly
                // answered: that wrote a second entry into the call log and reset the timer.
                if (activeCall.status !== "active") {
                    activateCall({
                        ...activeCall,
                        participantIds: uniqueIds([...activeCall.participantIds, data.fromUserId]),
                    });
                }

                emitToPeer(data.fromUserId, "call:answer", { answer });
            } catch (error) {
                logCall("call:offer failed", error);
                setError("Unable to connect the call.");
            }
        };

        const handleAnswer = async (data) => {
            try {
                const activeCall = activeCallRef.current;
                const peerConnection = peerConnectionsRef.current.get(data.fromUserId);
                if (!activeCall || activeCall.callId !== data.callId || !peerConnection) return;

                await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
                await flushCandidateQueue(data.fromUserId);

                // An answer to an ICE-restart offer keeps the existing call; only a first answer
                // turns a ringing call into an active one.
                if (activeCall.status !== "active") activateCall(activeCall);
            } catch (error) {
                logCall("call:answer failed", error);
                setError("Unable to connect the call.");
            }
        };

        const handleIceCandidate = async (data) => {
            const activeCall = activeCallRef.current;
            const peerUserId = data.fromUserId;
            const peerConnection = peerConnectionsRef.current.get(peerUserId);
            if (!activeCall || activeCall.callId !== data.callId || !data.candidate || !peerUserId) return;

            if (!peerConnection?.remoteDescription) {
                const queue = candidateQueuesRef.current.get(peerUserId) || [];
                candidateQueuesRef.current.set(peerUserId, [...queue, data.candidate]);
                logCall("Remote ICE candidate queued", { peerUserId, ...summarizeCandidate(data.candidate) });
                return;
            }

            logCall("Remote ICE candidate add", { peerUserId, ...summarizeCandidate(data.candidate) });
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(error => {
                logCall("Failed to add ICE candidate", error);
            });
        };

        const handleCallClosed = (data) => {
            const activeCall = activeCallRef.current;
            if (!activeCall || activeCall.callId !== data.callId) return;

            // In a call with others still connected (e.g. a person added to a 1:1 call
            // declined or left), only that person drops out.
            const hasOtherPeers = [...peerConnectionsRef.current.keys()].some(id => id !== data.fromUserId);
            if (data.fromUserId && activeCall.status !== "incoming" && (activeCall.isGroupCall || hasOtherPeers)) {
                dropCallParticipants([data.fromUserId]);
                return;
            }

            completeCall(data.status || "ended");
            resetCall();
        };

        const handleCallRejected = (data) => {
            handleCallClosed({ ...data, status: activeCallRef.current?.isCaller ? "declined" : "cancelled" });
        };

        const handleCallMissed = (data) => {
            handleCallClosed({ ...data, status: "missed" });
        };

        const applyScreenShareUserId = (value) => {
            const sharerId = value ? String(value) : "";
            // My own share is already on my screen; only someone else's becomes the stage here.
            setScreenShareUserId(sharerId && sharerId !== String(currentUserId) ? sharerId : null);
        };

        const handleRoster = (data) => {
            if (!data?.callId || activeCallRef.current?.callId !== data.callId) return;
            setCallRoster(Array.isArray(data.participants) ? data.participants : []);
            applyScreenShareUserId(data.screenShareUserId);
        };

        const handleScreenShare = (data) => {
            if (!data?.callId || activeCallRef.current?.callId !== data.callId) return;
            applyScreenShareUserId(data.screenShareUserId);
        };

        const handleNotice = (data) => {
            if (!data?.callId || activeCallRef.current?.callId !== data.callId || !data.text) return;
            const id = `${data.at || Date.now()}-${Math.random()}`;
            // "Aman muted Vansh" reads as "You muted Vansh" for Aman.
            const text = data.type === "participant-muted" && data.byUserId && String(data.byUserId) === String(currentUserId)
                ? data.text.replace(/^.+? muted /, "You muted ")
                : data.text;
            setCallNotices(prev => [...prev.slice(-2), { id, text, type: data.type }]);
            window.setTimeout(() => setCallNotices(prev => prev.filter(item => item.id !== id)), 5000);
        };

        const handleRemoved = (data) => {
            const activeCall = activeCallRef.current;
            if (!activeCall || activeCall.callId !== data?.callId) return;
            completeCall("removed");
            resetCall();
            setError(data.reason || "You were removed from the call");
        };

        const handleMuteRequested = (data) => {
            if (!data?.callId || activeCallRef.current?.callId !== data.callId) return;
            isMutedRef.current = true;
            localStreamRef.current?.getAudioTracks().forEach(track => { track.enabled = false; });
            setIsMuted(true);
            publishMuteState();
            const id = `muted-${Date.now()}`;
            setCallNotices(prev => [...prev.slice(-2), { id, text: `${data.byName || "Someone"} muted your microphone. You can unmute yourself.`, type: "muted" }]);
            window.setTimeout(() => setCallNotices(prev => prev.filter(item => item.id !== id)), 5000);
        };

        const handleAnsweredElsewhere = (data) => {
            const activeCall = activeCallRef.current;
            if (activeCall && (!data?.callId || activeCall.callId === data.callId)) {
                logCall("Call answered on another device", data);
                stopRingtone();
                completeCall("answered-elsewhere");
                resetCall();
            }
        };

        const handleConnect = () => {
            socket.emit("chat:get-online-users");
            const activeCall = activeCallRef.current;
            if (!activeCall?.callId) return;
            // A call whose peers all died while the socket was down must not survive the reconnect,
            // otherwise the next incoming call is rejected as "busy" and never rings.
            if (!isActiveCallAlive()) {
                logCall("Clearing a dead call on reconnect", activeCall.callId);
                completeCall("ended");
                resetCall();
                return;
            }
            socket.emit("call:rebind", { callId: activeCall.callId, muted: isMutedRef.current });
            socket.emit("call:camera-state", { callId: activeCall.callId, cameraOff: !localStreamRef.current?.getVideoTracks().some(track => track.enabled && track.readyState === 'live') });
        };

        const handleTaskRemarkPrompt = (data) => {
            if (!data?.taskId) return;
            setRemarkPrompts(prev => {
                const next = [...prev.filter(item => String(item.taskId) !== String(data.taskId)), data];
                if (prev.length === 0) {
                    setRemarkText("");
                    setRemarkError("");
                }
                return next;
            });
        };

        socket.on("connect", handleConnect);
        socket.on("call:answered-elsewhere", handleAnsweredElsewhere);
        socket.on("call:incoming", handleIncoming);
        socket.on("call:ringing", handleRinging);
        socket.on("call:unavailable", handleUnavailable);
        socket.on("call:joined", handleJoined);
        socket.on("call:participant-joined", handleParticipantJoined);
        socket.on("call:offer", handleOffer);
        socket.on("call:answer", handleAnswer);
        socket.on("call:ice-candidate", handleIceCandidate);
        socket.on("call:rejected", handleCallRejected);
        const handleParticipantLeft = (data) => {
            const userId = String(data?.userId || data?.fromUserId || "");
            if (!userId) return;
            dropCallParticipants([userId]);
        };

        socket.on("call:participant-left", handleParticipantLeft);
        socket.on("call:ended", handleCallClosed);
        socket.on("call:missed", handleCallMissed);
        socket.on("call:roster", handleRoster);
        socket.on("call:screen-share", handleScreenShare);
        socket.on("call:notice", handleNotice);
        socket.on("call:removed", handleRemoved);
        socket.on("call:mute-requested", handleMuteRequested);
        socket.on("call:task-remark-prompt", handleTaskRemarkPrompt);

        return () => {
            socket.off("connect", handleConnect);
            socket.off("call:answered-elsewhere", handleAnsweredElsewhere);
            socket.off("call:incoming", handleIncoming);
            socket.off("call:ringing", handleRinging);
            socket.off("call:unavailable", handleUnavailable);
            socket.off("call:joined", handleJoined);
            socket.off("call:participant-joined", handleParticipantJoined);
            socket.off("call:offer", handleOffer);
            socket.off("call:answer", handleAnswer);
            socket.off("call:ice-candidate", handleIceCandidate);
            socket.off("call:rejected", handleCallRejected);
            socket.off("call:participant-left", handleParticipantLeft);
            socket.off("call:ended", handleCallClosed);
            socket.off("call:missed", handleCallMissed);
            socket.off("call:roster", handleRoster);
            socket.off("call:screen-share", handleScreenShare);
            socket.off("call:notice", handleNotice);
            socket.off("call:removed", handleRemoved);
            socket.off("call:mute-requested", handleMuteRequested);
            socket.off("call:task-remark-prompt", handleTaskRemarkPrompt);
        };
    }, [socket, currentUserId, currentUser, onCallEvent]);

    useEffect(() => {
        if (!socket || !currentUserId) return;

        const query = new URLSearchParams(window.location.search);
        const callType = query.get("callType");
        const callTarget = query.get("callTarget");
        const callTargetName = query.get("callTargetName");

        const acceptCallId = query.get("acceptCallId");
        const acceptCallType = query.get("acceptCallType");
        const callerId = query.get("callerId");
        const callerName = query.get("callerName");

        if (callType && callTarget) {
            const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
            window.history.replaceState({ path: cleanUrl }, "", cleanUrl);

            const userObj = {
                _id: callTarget,
                name: callTargetName || "User",
            };
            startCall(callType === "video" ? "video" : "audio", userObj);
        } else if (acceptCallId && acceptCallType && callerId) {
            const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
            window.history.replaceState({ path: cleanUrl }, "", cleanUrl);

            const incomingCall = {
                callId: acceptCallId,
                type: acceptCallType === "video" ? "video" : "audio",
                status: "incoming",
                peerUser: { _id: callerId, name: callerName || "User" },
                peerUserId: callerId,
                participantIds: [callerId],
                isCaller: false,
                isGroupCall: false,
                title: callerName || "User",
            };
            activeCallRef.current = incomingCall;
            setCall(incomingCall);
            emitCallEvent(incomingCall, {
                status: "missed",
                startedAt: new Date().toISOString(),
            });
            setRemoteParticipants([{
                userId: callerId,
                user: { _id: callerId, name: callerName || "User" },
                stream: null,
            }]);
            setError("");

            setTimeout(() => {
                acceptCall();
            }, 600);
        }
    }, [socket, currentUserId]);

    useEffect(() => {
        if (!error) return;
        // Permission/setup messages need reading time; ordinary status messages stay short.
        const isActionable = /permission|https|microphone|camera|relay|TURN/i.test(error);
        const timer = setTimeout(() => {
            setError("");
        }, isActionable ? 12000 : 5000);
        return () => clearTimeout(timer);
    }, [error]);

    useEffect(() => () => {
        stopRingtone();
        resetCall();
    }, []);

    useEffect(() => {
        if (!socket) return undefined;
        const upsert = info => {
            if (!info?.callId || !info.isGroupCall) return;
            setRejoinableCalls(prev => [info, ...prev.filter(item => String(item.callId) !== String(info.callId))]);
        };
        const drop = data => setRejoinableCalls(prev => prev.filter(item => String(item.callId) !== String(data?.callId)));
        const refresh = () => socket.emit("call:get-ongoing", {}, res => {
            setRejoinableCalls(Array.isArray(res?.calls) ? res.calls.filter(info => info?.isGroupCall) : []);
        });
        const onStatus = data => {
            if (data?.active === false) drop(data);
            else if (data?.callId) setRejoinableCalls(prev => prev.map(item => (
                String(item.callId) === String(data.callId) ? { ...item, participantsCount: data.participantsCount ?? item.participantsCount } : item
            )));
        };
        socket.on("call:rejoin-available", upsert);
        socket.on("call:rejoin-closed", drop);
        socket.on("call:ongoing-status", onStatus);
        socket.on("connect", refresh);
        if (socket.connected) refresh();
        return () => {
            socket.off("call:rejoin-available", upsert);
            socket.off("call:rejoin-closed", drop);
            socket.off("call:ongoing-status", onStatus);
            socket.off("connect", refresh);
        };
    }, [socket]);

    useEffect(() => {
        if (!remarkNotice) return;
        const timer = setTimeout(() => setRemarkNotice(""), 4000);
        return () => clearTimeout(timer);
    }, [remarkNotice]);

    const dismissRemarkPrompt = () => {
        setRemarkPrompts(prev => prev.slice(1));
        setRemarkText("");
        setRemarkError("");
    };

    const submitCallRemark = async (event) => {
        event?.preventDefault?.();
        const activePrompt = remarkPrompts[0];
        const trimmed = remarkText.trim();
        if (!activePrompt?.taskId || !trimmed || remarkSubmitting) {
            if (!trimmed) setRemarkError("Please enter a remark before saving.");
            return;
        }
        setRemarkSubmitting(true);
        setRemarkError("");
        try {
            const token = accountStorage.getItem("token");
            const response = await fetch(`${API_URL}/tasks/self/${activePrompt.taskId}/remarks`, {
                method: "POST",
                credentials: "omit",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ text: trimmed }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || data?.success === false) {
                throw new Error(data?.error || data?.message || "Failed to save remark.");
            }
            dismissRemarkPrompt();
            setRemarkNotice("Remark saved to your personal call task.");
        } catch (err) {
            setRemarkError(err?.message || "Unable to save remark. Please try again.");
        } finally {
            setRemarkSubmitting(false);
        }
    };

    const activeRemarkPrompt = remarkPrompts[0] || null;

    const renderTaskPromptModal = () => {
        if (!pendingTaskPrompt) return null;
        const isVideo = pendingTaskPrompt.callType === "video";
        return (
            <div className="call-task-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="call-task-prompt-title">
                <div className="call-task-modal">
                    <div className="call-task-modal-header">
                        <span className="call-task-modal-icon">
                            {isVideo ? <Video size={20} /> : <Phone size={20} />}
                        </span>
                        <div>
                            <h3 id="call-task-prompt-title">Create task for this call?</h3>
                            <p>{isVideo ? "Video Call" : "Voice Call"} with {pendingTaskPrompt.title}</p>
                        </div>
                        <button
                            type="button"
                            className="call-task-modal-close"
                            onClick={() => setPendingTaskPrompt(null)}
                            aria-label="Cancel call"
                            title="Cancel"
                        >
                            <X size={18} />
                        </button>
                    </div>
                    <p className="call-task-modal-body">
                        If enabled, a personal task will be created for both you and the recipient once answered, and the call duration will be logged in Active Time (In Progress).
                    </p>
                    <div className="call-task-modal-actions">
                        <button
                            type="button"
                            className="call-task-btn secondary"
                            onClick={() => {
                                const promptData = pendingTaskPrompt;
                                setPendingTaskPrompt(null);
                                startCall(promptData.callType, promptData.user, { createTask: false });
                            }}
                        >
                            Call Without Task
                        </button>
                        <button
                            type="button"
                            className="call-task-btn primary"
                            onClick={() => {
                                const promptData = pendingTaskPrompt;
                                setPendingTaskPrompt(null);
                                startCall(promptData.callType, promptData.user, { createTask: true });
                            }}
                        >
                            Create Task &amp; Call
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    const renderRemarkPromptModal = () => {
        if (!activeRemarkPrompt) return null;
        const isVideo = activeRemarkPrompt.callType === "video";
        const activeTimeLabel = activeRemarkPrompt.durationLabel || formatCallDuration(activeRemarkPrompt.durationSeconds || 0);
        return (
            <div className="call-task-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="call-remark-modal-title">
                <form className="call-task-modal" onSubmit={submitCallRemark}>
                    <div className="call-task-modal-header">
                        <span className="call-task-modal-icon success">
                            {isVideo ? <Video size={20} /> : <Phone size={20} />}
                        </span>
                        <div>
                            <h3 id="call-remark-modal-title">Call Ended — Add Remark</h3>
                            <p>{isVideo ? "Video Call" : "Voice Call"} with {activeRemarkPrompt.peerName}</p>
                        </div>
                        <button
                            type="button"
                            className="call-task-modal-close"
                            onClick={dismissRemarkPrompt}
                            aria-label="Skip remark"
                            title="Skip"
                        >
                            <X size={18} />
                        </button>
                    </div>
                    <div className="call-task-meta-pills">
                        <span className="call-task-pill">Task: {activeRemarkPrompt.taskTitle}</span>
                        <span className="call-task-pill time">Active Time: {activeTimeLabel}</span>
                    </div>
                    <textarea
                        className="call-task-remark-input"
                        rows={3}
                        value={remarkText}
                        onChange={(e) => {
                            setRemarkText(e.target.value);
                            if (remarkError) setRemarkError("");
                        }}
                        placeholder="Write a remark about what was discussed in this call..."
                        autoFocus
                    />
                    {remarkError && <div className="call-task-remark-error">{remarkError}</div>}
                    <div className="call-task-modal-actions">
                        <button
                            type="button"
                            className="call-task-btn secondary"
                            onClick={dismissRemarkPrompt}
                            disabled={remarkSubmitting}
                        >
                            Skip
                        </button>
                        <button
                            type="submit"
                            className="call-task-btn primary"
                            disabled={remarkSubmitting || !remarkText.trim()}
                        >
                            {remarkSubmitting ? "Saving..." : "Save Remark"}
                        </button>
                    </div>
                </form>
            </div>
        );
    };

    // Hooks must run on every render, so this stays above the early return below
    // (calling it only during a call crashed React with "Rendered more hooks").
    const localIsSpeaking = useAudioActivity(localStream, Boolean(call) && !isMuted);
    useEffect(() => {
        if (!call?.callId || call.status !== 'active' || !socket?.connected) return;
        const cameraOff = isCameraOff || !localStream?.getVideoTracks().some(track => track.enabled && track.readyState === 'live');
        socket.emit('call:camera-state', { callId: call.callId, cameraOff });
    }, [call?.callId, call?.status, isCameraOff, localStream, socket]);

    if (!call) {
        const offer = rejoinableCalls[0];
        const rejoinBar = offer ? (
            <div className="call-rejoin-bar" role="status" aria-live="polite">
                <span className="call-rejoin-icon">{offer.callType === "video" ? <Video size={16} /> : <Phone size={16} />}</span>
                <span className="call-rejoin-text">
                    {offer.participantNames?.length
                        ? <>Call with <strong>{offer.participantNames.join(", ")}</strong> is still going on</>
                        : <><strong>{offer.title || "Group call"}</strong> is still going on</>}
                    {offer.participantsCount ? ` · ${offer.participantsCount} in call` : ""}
                </span>
                <button
                    type="button"
                    className="call-rejoin-join"
                    onClick={() => {
                        setRejoinableCalls(prev => prev.filter(item => item.callId !== offer.callId));
                        rejoinCall(offer);
                    }}
                >
                    Join
                </button>
                <button
                    type="button"
                    className="call-rejoin-dismiss"
                    onClick={() => setRejoinableCalls(prev => prev.filter(item => item.callId !== offer.callId))}
                    aria-label="Dismiss"
                    title="Dismiss"
                >
                    <X size={15} />
                </button>
            </div>
        ) : null;
        return (
            <>
                {rejoinBar}
                {renderTaskPromptModal()}
                {renderRemarkPromptModal()}
                {remarkNotice && (
                    <div className="call-toast call-toast-success" role="status" aria-live="polite">
                        <span className="call-toast-msg">{remarkNotice}</span>
                        <button
                            type="button"
                            className="call-toast-dismiss-btn"
                            onClick={() => setRemarkNotice("")}
                            aria-label="Dismiss message"
                            title="Dismiss"
                        >
                            <X size={15} />
                        </button>
                    </div>
                )}
                {error && (
                    <div className="call-toast" role="status" aria-live="polite">
                        <span className="call-toast-msg">{error}</span>
                        <button
                            type="button"
                            className="call-toast-dismiss-btn"
                            onClick={() => setError("")}
                            aria-label="Dismiss call message"
                            title="Dismiss"
                        >
                            <X size={15} />
                        </button>
                    </div>
                )}
            </>
        );
    }

    const rosterOthers = callRoster.filter(person => person.userId && person.userId !== currentUserId);
    const rosterJoinedCount = rosterOthers.filter(person => person.status === "joined").length;
    const totalJoinedCount = rosterJoinedCount + 1;
    const totalParticipantsCount = callRoster.length > 0
        ? (callRoster.some(p => p.userId === currentUserId) ? callRoster.length : callRoster.length + 1)
        : (rosterOthers.length + 1);
    const sortedRosterOthers = [...rosterOthers].sort((a, b) => {
        const order = { joined: 1, invited: 2, missed: 3, ended: 4, rejected: 5, removed: 6 };
        return (order[a.status] || 99) - (order[b.status] || 99);
    });
    const avatarSrc = getAvatarSrc(call.peerUser?.avatar || call.peerUser?.profileImage || call.peerUser?.image);
    const isVideoCall = call.type === "video";
    const connectedCount = remoteParticipants.filter(participant => participant.stream).length;
    const statusLabel = call.status === "incoming"
        ? `Incoming ${call.isGroupCall ? "group " : ""}${isVideoCall ? "video" : "voice"} call`
        : call.status === "outgoing"
        ? "Ringing..."
        : call.status === "connecting"
        ? "Connecting..."
        : call.isGroupCall
        ? `${connectedCount} participant${connectedCount === 1 ? "" : "s"} connected`
        : "Connected";
    const displayStatus = connectionStatus || statusLabel;
    const callDuration = call.status === "active" ? formatCallDuration(elapsedSeconds) : "00:00";
    const showsVideoStage = isVideoCall || isScreenSharing || Boolean(localStream?.getVideoTracks().length) || remoteParticipants.some(participant => participant.stream?.getVideoTracks().length);
    // Someone else's shared screen becomes the stage; the cameras shrink into a strip below it.
    const presenter = showsVideoStage ? findPresenter(remoteParticipants, screenShareUserId) : null;
    const localUserInfo = getCurrentUserPublicInfo(currentUser);
    const localUserName = localUserInfo.name || "You";
    const localAvatarSrc = getAvatarSrc(localUserInfo.avatar);
    const invitedIds = new Set([currentUserId, ...(call.participantIds || [])]);
    const inviteCandidates = availableUsers.filter(user => {
        const userId = getUserId(user);
        return userId && !invitedIds.has(userId);
    });

    const startFloatingDrag = (event) => {
        if (!isMinimized) return;
        const pointer = event.touches?.[0] || event;
        floatingDragRef.current = {
            startX: pointer.clientX,
            startY: pointer.clientY,
            originX: floatingPosition.x,
            originY: floatingPosition.y,
        };

        const move = moveEvent => {
            const nextPointer = moveEvent.touches?.[0] || moveEvent;
            const drag = floatingDragRef.current;
            if (!drag) return;
            setFloatingPosition({
                x: Math.max(8, Math.min(window.innerWidth - 260, drag.originX + nextPointer.clientX - drag.startX)),
                y: Math.max(8, Math.min(window.innerHeight - 120, drag.originY + nextPointer.clientY - drag.startY)),
            });
        };
        const end = () => {
            floatingDragRef.current = null;
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", end);
            window.removeEventListener("touchmove", move);
            window.removeEventListener("touchend", end);
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", end);
        window.addEventListener("touchmove", move, { passive: true });
        window.addEventListener("touchend", end);
    };

    if (isMinimized) {
        // Keep remote audio mounted while minimized, otherwise the voice drops.
        return (
            <>
            {remoteParticipants.map(participant => (
                <RemoteAudioTrack key={participant.userId} participant={participant} />
            ))}
            <button
                type="button"
                className="call-floating-window"
                style={{ left: floatingPosition.x, top: floatingPosition.y }}
                onMouseDown={startFloatingDrag}
                onTouchStart={startFloatingDrag}
                onClick={() => {
                    if (!floatingDragRef.current) setIsMinimized(false);
                }}
                title="Restore call"
            >
                <span className="call-floating-avatar">
                    {avatarSrc ? <img src={avatarSrc} alt="" /> : (call.title || call.peerUser?.name || "U").charAt(0).toUpperCase()}
                </span>
                <span>
                    <strong>{call.title || call.peerUser?.name || "Call"}</strong>
                    <small>{displayStatus} · {callDuration}</small>
                </span>
                <Maximize2 size={16} />
            </button>
            </>
        );
    }

    const mutedByUserId = new Map(callRoster.map(person => [String(person.userId), person.muted]));
    const selfRosterEntry = callRoster.find(person => String(person.userId) === String(currentUserId));
    const selfMutedByName = selfRosterEntry?.muted && selfRosterEntry.mutedBy && String(selfRosterEntry.mutedBy) !== String(currentUserId)
        ? selfRosterEntry.mutedByName
        : "";
    const cameraOffByUserId = new Map(callRoster.map(person => [String(person.userId), person.cameraOff]));

    return (
        <div className={showsVideoStage ? "call-overlay video-call" : "call-overlay voice-call"}>
            <div className="call-panel">
                <div className="call-topbar">
                    <span>{callDuration}</span>
                    <div>
                        {rosterOthers.length > 0 && (
                            <button
                                type="button"
                                className={showRoster ? "call-icon-btn call-roster-toggle active" : "call-icon-btn call-roster-toggle"}
                                onClick={() => setShowRoster(prev => !prev)}
                                title="People in this call"
                                aria-expanded={showRoster}
                            >
                                <Users size={17} />
                                <span className="call-roster-count">{totalJoinedCount}</span>
                            </button>
                        )}
                        <button type="button" className="call-icon-btn" onClick={() => setIsMinimized(true)} title="Minimize call">
                            <Minimize2 size={17} />
                        </button>
                    </div>
                </div>
                {callNotices.length > 0 && (
                    <div className="call-notices" role="status" aria-live="polite">
                        {callNotices.map(notice => (
                            <div key={notice.id} className={`call-notice notice-${notice.type || "info"}`}>{notice.text}</div>
                        ))}
                    </div>
                )}
                {showRoster && rosterOthers.length > 0 && (
                    <div className="call-roster-panel">
                        <div className="call-roster-header">
                            <strong>People ({totalJoinedCount} in call{totalParticipantsCount > totalJoinedCount ? ` · ${totalParticipantsCount} total` : ""})</strong>
                            <button type="button" className="call-roster-close" onClick={() => setShowRoster(false)} aria-label="Close"><X size={15} /></button>
                        </div>
                        <div className="call-roster-list">
                            <div className="call-roster-row">
                                <span className="call-roster-avatar">
                                    {localAvatarSrc ? (
                                        <img src={localAvatarSrc} alt="" style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} />
                                    ) : (
                                        (localUserName || "You").charAt(0).toUpperCase()
                                    )}
                                </span>
                                <span className="call-roster-info">
                                    <strong>{localUserName} (You)</strong>
                                    <small>
                                        <span className="call-roster-status tone-ok">In call</span>
                                        {isMuted ? ` · ${selfMutedByName ? `Muted by ${selfMutedByName}` : "Muted"}` : ""}
                                    </small>
                                </span>
                            </div>
                            {sortedRosterOthers.map(person => {
                                const status = ROSTER_STATUS[person.status] || { label: person.status, tone: "muted" };
                                const name = person.user?.name || "Participant";
                                const personAvatar = getAvatarSrc(person.user?.avatar || person.user?.profileImage || person.user?.image);
                                const isActive = person.status === "joined" || person.status === "invited";
                                const mutedDetail = person.status === "joined" && person.muted === true
                                    ? (person.mutedBy && String(person.mutedBy) === String(currentUserId)
                                        ? "Muted by you"
                                        : person.mutedByName ? `Muted by ${person.mutedByName}` : "Muted")
                                    : "";
                                const detail = person.status === "removed" && person.removedByName
                                    ? `Removed by ${person.removedByName}`
                                    : mutedDetail ? mutedDetail
                                    : person.addedByName && person.addedBy !== currentUserId
                                        ? `Added by ${person.addedByName}`
                                        : person.addedBy === currentUserId ? "Added by you" : "";
                                return (
                                    <div key={person.userId} className="call-roster-row">
                                        <span className="call-roster-avatar">
                                            {personAvatar ? (
                                                <img src={personAvatar} alt="" style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} />
                                            ) : (
                                                name.charAt(0).toUpperCase()
                                            )}
                                        </span>
                                        <span className="call-roster-info">
                                            <strong>{name}</strong>
                                            <small>
                                                <span className={`call-roster-status tone-${status.tone}`}>{status.label}</span>
                                                {detail ? ` · ${detail}` : ""}
                                            </small>
                                        </span>
                                        {person.status === "joined" && (
                                            <button type="button" className="call-roster-action mute" onClick={() => muteCallParticipant(person.userId)} disabled={person.muted} title={person.muted ? "Microphone muted" : `Mute ${name}`}>
                                                <MicOff size={15} /> {person.muted ? "Muted" : "Mute"}
                                            </button>
                                        )}
                                        {isActive ? (
                                            <button type="button" className="call-roster-action remove" onClick={() => removeCallParticipant(person.userId)} title={person.status === "invited" ? "Stop ringing" : "End this person's call"}>
                                                <UserMinus size={15} /> {person.status === "invited" ? "Cancel" : "Remove"}
                                            </button>
                                        ) : (
                                            <button type="button" className="call-roster-action add" onClick={() => reinviteCallParticipant(person.userId)} title="Call again">
                                                <UserPlus size={15} /> Add again
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
                <div className={[
                    "call-remote-stage",
                    call.isGroupCall ? "group-stage" : "",
                    presenter ? "has-presenter" : "",
                ].filter(Boolean).join(" ")}>
                    {presenter && (
                        <div className="call-presenting-pill" role="status">
                            <MonitorUp size={13} />
                            <span>{presenterLabel(presenter)}</span>
                        </div>
                    )}
                    {showsVideoStage ? (
                        remoteParticipants.length > 0 ? (
                            <div className="call-video-grid" tabIndex={0} role="region" aria-label="Call participants">
                                {remoteParticipants.map(participant => (
                                    <RemoteVideoTile
                                        key={participant.userId}
                                        participant={participant}
                                        muted={mutedByUserId.get(String(participant.userId))}
                                        cameraOff={cameraOffByUserId.get(String(participant.userId))}
                                        isPresenter={isPresenterTile(participant, presenter)}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="call-waiting-text">Waiting for participants...</div>
                        )
) : (
                        <div className="call-voice-stage-grid">
                            {remoteParticipants.length > 0 ? (
                                remoteParticipants.map(participant => (
                                    <React.Fragment key={participant.userId}>
                                        <RemoteAudioTrack participant={participant} />
                                        <VoiceCallCard
                                            user={participant.user || getKnownParticipantUser(call.peerUser, participant.userId) || { name: "Participant" }}
                                            stream={participant.stream}
                                            muted={mutedByUserId.get(String(participant.userId))}
                                            isLocal={false}
                                        />
                                    </React.Fragment>
                                ))
                            ) : (
                                <VoiceCallCard
                                    user={call.peerUser || { name: call.title || "User" }}
                                    stream={null}
                                    muted={mutedByUserId.get(getUserId(call.peerUser))}
                                    isLocal={false}
                                />
                            )}
                            {call.isGroupCall && (
                                <VoiceCallCard
                                    user={localUserInfo}
                                    stream={localStream}
                                    muted={isMuted}
                                    isLocal={true}
                                />
                            )}
                        </div>
                    )}

                    {showsVideoStage && (
                        <div className={`call-local-tile ${isCameraOff ? "is-camera-off" : ""} ${localIsSpeaking ? "is-speaking" : ""}`}>
                            <video
                                ref={localVideoRef}
                                autoPlay
                                muted
                                playsInline
                                className="call-local-video"
                            />
                            {isCameraOff && (
                                <div className="call-local-avatar-fallback">
                                    {localAvatarSrc ? (
                                        <img src={localAvatarSrc} alt={localUserName} />
                                    ) : (
                                        <span>{localUserName.charAt(0).toUpperCase()}</span>
                                    )}
                                </div>
                            )}
                            <div className="call-participant-pill">
                                <span className={`call-pill-mic ${isMuted ? "muted" : "unmuted"}`} title={isMuted ? "You are muted" : "Your mic is on"}>
                                    {isMuted ? <MicOff size={11} /> : <Mic size={11} />}
                                </span>
                                <span className="call-pill-name">{localUserName} (You)</span>
                            </div>
                        </div>
                    )}
                </div>

                <div className="call-info">
                    <strong>{call.title || call.peerUser?.name || "User"}</strong>
                    <span>{displayStatus}{call.status === "active" ? ` · ${callDuration}` : ""}</span>
                    {error && <small>{error}</small>}
                </div>

                {call.status === "incoming" ? (
                    <div className="call-actions">
                        <button type="button" className="call-btn decline" onClick={rejectCall} title="Reject call">
                            <PhoneOff size={22} />
                        </button>
                        <button type="button" className="call-btn accept" onClick={acceptCall} title="Accept call">
                            <Phone size={22} />
                        </button>
                    </div>
                ) : (
                    <div className="call-actions">
                        <button type="button" className={isMuted ? "call-btn active" : "call-btn"} onClick={toggleMute} title={isMuted ? "Unmute" : "Mute"}>
                            {isMuted ? <MicOff size={21} /> : <Mic size={21} />}
                        </button>
                        {(isVideoCall || call.status === "active") && (
                            <button type="button" className={isCameraOff ? "call-btn active" : "call-btn"} onClick={toggleCamera} title={isCameraOff || !localStream?.getVideoTracks().length ? "Camera on" : "Camera off"}>
                                {isCameraOff || !localStream?.getVideoTracks().length ? <VideoOff size={21} /> : <Video size={21} />}
                            </button>
                        )}
                        {showsVideoStage && (
                            <button type="button" className={isScreenSharing ? "call-btn active" : "call-btn"} onClick={startScreenShare} title={isScreenSharing ? "Stop sharing" : "Share screen"}>
                                {isScreenSharing ? <ScreenShareOff size={21} /> : <MonitorUp size={21} />}
                            </button>
                        )}
                        <button type="button" className="call-btn" onClick={openAddPeople} title="Add people">
                            <UserPlus size={21} />
                        </button>
                        <button type="button" className="call-btn" onClick={toggleFullscreen} title="Fullscreen">
                            <Maximize2 size={21} />
                        </button>
                        <button type="button" className="call-btn decline" onClick={endCall} title="End call">
                            <PhoneOff size={22} />
                        </button>
                    </div>
                )}
                {showAddPeople && (
                    <div className="call-add-people-panel">
                        <div className="call-add-people-header">
                            <strong>Add people</strong>
                            <button type="button" onClick={() => setShowAddPeople(false)} title="Close">
                                <X size={18} />
                            </button>
                        </div>
                        <div className="call-add-people-list">
                            {inviteCandidates.length ? inviteCandidates.map(user => {
                                const userId = getUserId(user);
                                const name = user.name || user.fullName || user.email || "User";
                                const avatar = getAvatarSrc(user.avatar || user.profileImage || user.image);
                                const checked = selectedInviteIds.includes(userId);
                                return (
                                    <label key={userId} className="call-add-person">
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => setSelectedInviteIds(prev => (
                                                checked ? prev.filter(id => id !== userId) : [...prev, userId]
                                            ))}
                                        />
                                        <span className="call-add-person-avatar">
                                            {avatar ? <img src={avatar} alt="" /> : name.charAt(0).toUpperCase()}
                                        </span>
                                        <span>{name}</span>
                                    </label>
                                );
                            }) : (
                                <div className="call-add-empty">No more users available</div>
                            )}
                        </div>
                        <button
                            type="button"
                            className="call-add-confirm"
                            onClick={inviteSelectedPeople}
                            disabled={!selectedInviteIds.length || isInvitingPeople}
                        >
                            {isInvitingPeople ? "Inviting..." : "Add to call"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
});

CallOverlay.displayName = "CallOverlay";

export default CallOverlay;
