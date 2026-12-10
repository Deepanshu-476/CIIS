import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import ClosedCaptionIcon from "@mui/icons-material/ClosedCaption";
import ClosedCaptionOffIcon from "@mui/icons-material/ClosedCaptionOff";
import AddReactionOutlinedIcon from "@mui/icons-material/AddReactionOutlined";
import PresentToAllIcon from "@mui/icons-material/PresentToAll";
import CancelPresentationIcon from "@mui/icons-material/CancelPresentation";
import BackHandOutlinedIcon from "@mui/icons-material/BackHandOutlined";
import BackHandIcon from "@mui/icons-material/BackHand";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import CallEndIcon from "@mui/icons-material/CallEnd";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import PeopleAltOutlinedIcon from "@mui/icons-material/PeopleAltOutlined";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import InterestsOutlinedIcon from "@mui/icons-material/InterestsOutlined";
import LockPersonOutlinedIcon from "@mui/icons-material/LockPersonOutlined";
import PushPinOutlinedIcon from "@mui/icons-material/PushPinOutlined";
import PushPinIcon from "@mui/icons-material/PushPin";
import CloseIcon from "@mui/icons-material/Close";
import SendIcon from "@mui/icons-material/Send";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";
import PictureInPictureAltIcon from "@mui/icons-material/PictureInPictureAlt";
import PersonAddAltOutlinedIcon from "@mui/icons-material/PersonAddAltOutlined";
import PersonRemoveOutlinedIcon from "@mui/icons-material/PersonRemoveOutlined";
import GraphicEqIcon from "@mui/icons-material/GraphicEq";
import DrawOutlinedIcon from "@mui/icons-material/DrawOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import MeetingRoomOutlinedIcon from "@mui/icons-material/MeetingRoomOutlined";
import DoneIcon from "@mui/icons-material/Done";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import QuestionAnswerOutlinedIcon from "@mui/icons-material/QuestionAnswerOutlined";
import ThumbUpAltOutlinedIcon from "@mui/icons-material/ThumbUpAltOutlined";
import ThumbUpAltIcon from "@mui/icons-material/ThumbUpAlt";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import SearchIcon from "@mui/icons-material/Search";
import KeyboardOutlinedIcon from "@mui/icons-material/KeyboardOutlined";
import MeetingSettingsPanel from "./MeetingSettingsPanel";
import MeetingPollsPanel from "./MeetingPollsPanel";
import MeetingBreakoutPanel from "./MeetingBreakoutPanel";
import MeetingWhiteboard from "./MeetingWhiteboard";
import AddIcon from "@mui/icons-material/Add";
import SentimentSatisfiedAltOutlinedIcon from "@mui/icons-material/SentimentSatisfiedAltOutlined";
import { AnimatedEmoji, EmojiPicker, EmojiSprite, renderEmojiText, withTone } from "./NotoEmoji";
import "./MeetingRoom.css";

export const MEET_REACTIONS = ["💖", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎"];

const AVATAR_COLORS = ["#e8710a", "#1e8e3e", "#d93025", "#9334e6", "#12b5cb", "#e52592", "#f9ab00", "#1a73e8", "#5f6368"];
const colorFor = (name = "") => {
    let hash = 0;
    for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};
const initialOf = (name = "") => (String(name).trim().charAt(0) || "U").toUpperCase();
const clock = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Audio level of a stream, for the blue "speaking" ring like Meet.
const useSpeaking = (stream, enabled) => {
    const [speaking, setSpeaking] = useState(false);
    useEffect(() => {
        const track = stream?.getAudioTracks?.()[0];
        if (!enabled || !track) {
            setSpeaking(false);
            return undefined;
        }
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return undefined;
        let ctx;
        let frame;
        let cancelled = false;
        try {
            ctx = new AudioCtx();
            ctx.resume?.().catch(() => {});
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let lastLoud = 0;
            const tick = () => {
                if (cancelled) return;
                analyser.getByteFrequencyData(data);
                const average = data.reduce((sum, value) => sum + value, 0) / data.length;
                const now = Date.now();
                if (average > 16) lastLoud = now;
                setSpeaking(prev => {
                    const next = now - lastLoud < 450;
                    return prev === next ? prev : next;
                });
                frame = window.setTimeout(tick, 120);
            };
            tick();
        } catch (_) {
            void 0;
        }
        return () => {
            cancelled = true;
            window.clearTimeout(frame);
            ctx?.close?.().catch(() => {});
        };
    }, [stream, enabled, stream?.getAudioTracks?.()[0]?.id]);
    return speaking;
};

const MediaVideo = ({ stream, mirror, className, videoRef, fit = "cover" }) => {
    const ref = useRef(null);
    useEffect(() => {
        const element = ref.current;
        if (element && stream && element.srcObject !== stream) element.srcObject = stream;
    }, [stream]);
    return (
        <video
            ref={element => {
                ref.current = element;
                if (videoRef) videoRef.current = element;
                if (element && stream && !element.srcObject) element.srcObject = stream;
            }}
            autoPlay
            playsInline
            muted
            className={className}
            style={{ transform: mirror ? "scaleX(-1)" : undefined, objectFit: fit }}
        />
    );
};

const RemoteAudio = ({ stream }) => {
    const ref = useRef(null);
    useEffect(() => {
        if (ref.current && stream && ref.current.srcObject !== stream) {
            ref.current.srcObject = stream;
            ref.current.play?.().catch(() => {});
        }
    }, [stream]);
    return <audio ref={ref} autoPlay playsInline />;
};

const Avatar = ({ name, avatar, size = 96 }) => (
    <div className="mr-avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: avatar ? "#3c4043" : colorFor(name) }}>
        {avatar ? <img src={avatar} alt="" onError={event => { event.currentTarget.style.display = "none"; }} /> : initialOf(name)}
    </div>
);

// One video tile, Google Meet style.
const Tile = ({ person, style, pinned, onPin, small = false, fit = "cover", onSpeaking, hostActions, reaction }) => {
    const { stream, name, avatar, isLocal, muted, cameraOff, handUp, presenting, videoRef, mirror, isPresentation } = person;
    const hasVideo = Boolean(stream?.getVideoTracks?.().some(track => track.readyState === "live")) && !cameraOff;
    const speaking = useSpeaking(stream, !muted);
    useEffect(() => {
        if (speaking && onSpeaking && !isLocal) onSpeaking(person.userId);
    }, [speaking]);
    return (
        <div className={`mr-tile${speaking ? " speaking" : ""}${pinned ? " is-pinned" : ""}${small ? " small" : ""}${isLocal ? " is-local" : ""}`} style={style}>
            {hasVideo || presenting ? (
                <MediaVideo
                    stream={stream}
                    mirror={mirror}
                    videoRef={videoRef}
                    fit={presenting ? "contain" : fit}
                    className={isLocal ? "mr-video call-local-video" : "mr-video"}
                />
            ) : (
                <>
                    {isLocal && <MediaVideo stream={stream} videoRef={videoRef} className="mr-video-hidden call-local-video" />}
                    <Avatar name={name} avatar={avatar} size={small ? 44 : 88} />
                </>
            )}
            <div className="mr-tile-top">
                {handUp && <span className="mr-chip-hand" title="Hand raised"><BackHandIcon fontSize="inherit" /></span>}
                {reaction && (
                    <span key={reaction.id} className="mr-tile-reaction" aria-label={`Reacted ${reaction.emoji}`}>
                        <AnimatedEmoji emoji={reaction.emoji} size={small ? 20 : 28} />
                    </span>
                )}
            </div>
            {!isPresentation && (
                <span className={`mr-tile-mic${muted ? " off" : speaking ? " on" : ""}`} aria-label={muted ? "Muted" : "Mic on"}>
                    {muted ? <MicOffIcon fontSize="inherit" /> : speaking ? <GraphicEqIcon fontSize="inherit" /> : null}
                </span>
            )}
            <span className="mr-tile-name">
                {isPresentation ? <><PresentToAllIcon fontSize="inherit" className="mr-present-icon" /> {name} (Presentation)</> : <>{isLocal ? "You" : name}{presenting ? " (presenting)" : ""}</>}
            </span>
            {(onPin || hostActions) && (
                <div className="mr-tile-hover">
                    <div className="mr-tile-actions">
                        {onPin && (
                            <button
                                type="button"
                                className={pinned ? "meet-pin-btn active" : "meet-pin-btn"}
                                onClick={onPin}
                                title={pinned ? "Unpin" : `Pin ${name}`}
                                aria-label={pinned ? "Unpin" : `Pin ${name}`}
                            >
                                {pinned ? <PushPinIcon /> : <PushPinOutlinedIcon />}
                            </button>
                        )}
                        {hostActions && !muted && (
                            <button type="button" className="meet-pin-btn" onClick={hostActions.onMute} title={`Mute ${name}`} aria-label={`Mute ${name}`}>
                                <MicOffIcon />
                            </button>
                        )}
                        {hostActions && (
                            <button type="button" className="meet-pin-btn" onClick={hostActions.onRemove} title={`Remove ${name}`} aria-label={`Remove ${name}`}>
                                <PersonRemoveOutlinedIcon />
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

// Picks the tile size that fills the stage best for this many people, like an auto meeting layout:
// tiles stretch to use the space (between 4:3 and 16:9 on computers, down to 3:4 on phones) and
// are re-measured whenever people join or leave, a panel opens, or the window changes size.
const useGridSize = (stageRef, count, deps = []) => {
    const [size, setSize] = useState({ width: 320, height: 180, narrow: false });
    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return undefined;
        let frame = 0;
        const measure = () => {
            const width = stage.clientWidth;
            const height = stage.clientHeight;
            if (!width || !height) return;
            const narrow = width < 640;
            const maxAspect = 16 / 9;
            const minAspect = narrow ? 3 / 4 : 4 / 3;
            const gap = 8;
            const total = Math.max(1, count);
            let best = { width: 0, height: 0, area: 0 };
            for (let cols = 1; cols <= total; cols += 1) {
                const rows = Math.ceil(total / cols);
                const cellWidth = (width - gap * (cols - 1)) / cols;
                const cellHeight = (height - gap * (rows - 1)) / rows;
                if (cellWidth <= 0 || cellHeight <= 0) continue;
                let tileWidth = cellWidth;
                let tileHeight = cellHeight;
                const aspect = cellWidth / cellHeight;
                if (aspect > maxAspect) tileWidth = cellHeight * maxAspect;
                else if (aspect < minAspect) tileHeight = cellWidth / minAspect;
                const area = tileWidth * tileHeight;
                if (area > best.area) best = { width: tileWidth, height: tileHeight, area };
            }
            const next = { width: Math.floor(best.width), height: Math.floor(best.height), narrow };
            setSize(prev => (prev.width === next.width && prev.height === next.height && prev.narrow === next.narrow ? prev : next));
        };
        const schedule = () => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(measure);
        };
        measure();
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
        observer?.observe(stage);
        window.addEventListener("resize", schedule);
        window.addEventListener("orientationchange", schedule);
        return () => {
            window.cancelAnimationFrame(frame);
            observer?.disconnect();
            window.removeEventListener("resize", schedule);
            window.removeEventListener("orientationchange", schedule);
        };
    }, [count, ...deps]);
    return size;
};

// What the presenter sees instead of a mirror of their own screen.
const PresentingCard = ({ stream, onStop }) => (
    <div className="mr-presenting-card">
        {stream && <MediaVideo stream={stream} fit="contain" className="mr-presenting-preview" />}
        <div className="mr-presenting-overlay">
            <PresentToAllIcon className="mr-presenting-big-icon" />
            <strong>You're presenting to everyone</strong>
            <button type="button" className="mr-stop-presenting" onClick={onStop}>Stop presenting</button>
        </div>
    </div>
);

const IconButton = ({ title, onClick, active = false, danger = false, off = false, badge = 0, children, className = "", ...rest }) => (
    <button
        type="button"
        title={title}
        aria-label={title}
        onClick={onClick}
        className={`mr-btn${active ? " active" : ""}${off ? " off" : ""}${danger ? " danger" : ""} ${className}`}
        {...rest}
    >
        {children}
        {badge > 0 && <span className="mr-badge">{badge > 9 ? "9+" : badge}</span>}
    </button>
);

// Chat text with clickable web links.
const linkify = text => String(text || "").split(/(https?:\/\/[^\s]+)/g).map((part, index) => (
    /^https?:\/\//.test(part)
        ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
        : <React.Fragment key={index}>{renderEmojiText(part)}</React.Fragment>
));

const LAYOUTS = [
    { id: "auto", label: "Auto (dynamic)" },
    { id: "tiled", label: "Tiled (legacy)" },
    { id: "spotlight", label: "Spotlight" },
    { id: "sidebar", label: "Sidebar" },
];
const SHORTCUTS = [
    ["Ctrl + D", "Turn mic on or off"],
    ["Ctrl + E", "Turn camera on or off"],
    ["Ctrl + Alt + H", "Raise or lower hand"],
    ["Ctrl + Alt + C", "Open or close chat"],
    ["Ctrl + Alt + P", "Open or close people"],
    ["Ctrl + Alt + R", "Open reactions"],
];
const readLayout = () => {
    try {
        return JSON.parse(window.localStorage.getItem("ciis-meet-layout") || "null") || {};
    } catch (_) {
        return {};
    }
};

const PanelShell = ({ title, onClose, children, footer }) => (
    <div className="mr-panel-inner">
        <div className="mr-panel-head">
            <h3>{title}</h3>
            <button type="button" className="mr-round" onClick={onClose} aria-label={`Close ${title}`} title="Close"><CloseIcon /></button>
        </div>
        <div className="mr-panel-body">{children}</div>
        {footer}
    </div>
);

export default function MeetingRoom({ m }) {
    const rootRef = useRef(null);
    const stageRef = useRef(null);
    const [now, setNow] = useState(clock);
    const [showReactions, setShowReactions] = useState(false);
    const [showMore, setShowMore] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const savedLayout = useMemo(readLayout, []);
    const [layout, setLayout] = useState(savedLayout.layout || "auto");
    const [maxTiles, setMaxTiles] = useState(savedLayout.maxTiles || 9);
    const [hideSelf, setHideSelf] = useState(Boolean(savedLayout.hideSelf));
    const [speakerId, setSpeakerId] = useState("");
    const [showLeave, setShowLeave] = useState(false);
    const [peopleSearch, setPeopleSearch] = useState("");
    const [qaText, setQaText] = useState("");
    const [mutedHint, setMutedHint] = useState(false);
    const [askTakeover, setAskTakeover] = useState(false);
    const [skinTone, setSkinTone] = useState(() => {
        try { return Number(window.localStorage.getItem("ciis-meet-tone")) || 0; } catch (_) { return 0; }
    });
    const [showTones, setShowTones] = useState(false);
    const [reactionPicker, setReactionPicker] = useState(false);
    const [chatPicker, setChatPicker] = useState(false);
    const chooseTone = tone => {
        setSkinTone(tone);
        setShowTones(false);
        try { window.localStorage.setItem("ciis-meet-tone", String(tone)); } catch (_) { void 0; }
    };
    // Latest reaction per person, shown as a small badge on their tile for a moment.
    const reactionByUser = useMemo(() => {
        const map = {};
        m.reactions.forEach(item => { if (item.userId) map[String(item.userId)] = item; });
        return map;
    }, [m.reactions]);

    useEffect(() => {
        try {
            window.localStorage.setItem("ciis-meet-layout", JSON.stringify({ layout, maxTiles, hideSelf }));
        } catch (_) {
            void 0;
        }
    }, [layout, maxTiles, hideSelf]);

    // "Your mic is off" hint when I talk while muted (a muted copy of my mic is still listened to).
    const mutedProbe = useMemo(() => {
        const track = m.isMuted ? m.localStream?.getAudioTracks?.()[0] : null;
        if (!track || track.readyState !== "live") return null;
        const copy = track.clone();
        copy.enabled = true;
        return new MediaStream([copy]);
    }, [m.isMuted, m.localStream]);
    useEffect(() => () => mutedProbe?.getTracks().forEach(track => track.stop()), [mutedProbe]);
    const talkingWhileMuted = useSpeaking(mutedProbe, Boolean(mutedProbe));
    useEffect(() => {
        if (!talkingWhileMuted) return undefined;
        setMutedHint(true);
        const timer = window.setTimeout(() => setMutedHint(false), 4000);
        return () => window.clearTimeout(timer);
    }, [talkingWhileMuted]);
    useEffect(() => {
        if (!m.isMuted) setMutedHint(false);
    }, [m.isMuted]);

    useEffect(() => {
        const timer = window.setInterval(() => setNow(clock()), 15000);
        const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener("fullscreenchange", onFullscreen);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("fullscreenchange", onFullscreen);
        };
    }, []);

    const self = {
        key: "self",
        isLocal: true,
        stream: m.localStream,
        name: m.localUser.name,
        avatar: m.localUser.avatar,
        muted: m.isMuted,
        cameraOff: m.isCameraOff,
        handUp: m.myHandUp,
        videoRef: m.localVideoRef,
        mirror: !m.isScreenSharing,
    };
    const others = m.participants.map(participant => {
        const id = String(participant.userId);
        return {
            key: id,
            userId: id,
            stream: participant.stream,
            name: participant.user?.name || "Participant",
            avatar: participant.avatar,
            muted: Boolean(m.mutedById.get(id)),
            cameraOff: Boolean(m.cameraOffById.get(id)),
            handUp: m.handsUp.includes(id),
            presenting: m.presenterId === id && !participant.screenStream,
            screenStream: participant.screenStream || null,
        };
    });
    // A presenter's screen is its own tile, next to their camera (like a meeting app's "Presentation").
    const presentation = (() => {
        const owner = others.find(person => person.userId === String(m.presenterId) && person.screenStream);
        return owner ? {
            key: `${owner.userId}-screen`,
            userId: owner.userId,
            stream: owner.screenStream,
            name: owner.name,
            presenting: true,
            isPresentation: true,
            muted: true,
            cameraOff: false,
        } : null;
    })();

    const presenterPerson = presentation || others.find(person => person.presenting) || null;
    const pinnedPerson = others.find(person => person.userId === String(m.pinnedUserId)) || null;
    const speakerPerson = others.find(person => person.userId === speakerId) || others[0] || null;
    let featured = presenterPerson || pinnedPerson || null;
    if (!featured && (layout === "spotlight" || layout === "sidebar")) featured = speakerPerson;
    const showStrip = Boolean(featured) && layout !== "spotlight";
    const pinToggle = person => () => m.setPinnedUserId(current => (String(current) === person.userId ? "" : person.userId));
    const sharingNow = m.isScreenSharing && Boolean(m.myScreenStream) && !pinnedPerson;
    const selfFloating = !featured && !sharingNow && !hideSelf && layout === "auto" && others.length === 1;
    let gridPeople = featured || sharingNow ? [] : (layout === "auto" && others.length === 1 ? others : [...others, ...(hideSelf ? [] : [self])]);
    const tileLimit = layout === "tiled" ? maxTiles : 9;
    let hiddenCount = 0;
    if (gridPeople.length > tileLimit) {
        // Whoever is talking always gets a visible tile (moved in from the hidden ones).
        const speaking = gridPeople.find(person => person.userId && person.userId === speakerId);
        if (speaking && gridPeople.indexOf(speaking) >= tileLimit - 1) {
            gridPeople = [speaking, ...gridPeople.filter(person => person !== speaking)];
        }
        hiddenCount = gridPeople.length - (tileLimit - 1);
        gridPeople = gridPeople.slice(0, tileLimit - 1);
    }
    const myPresenting = m.isScreenSharing && Boolean(m.myScreenStream) && !pinnedPerson;
    const showFeatured = Boolean(featured) || myPresenting;
    const stripPeople = (showStrip || myPresenting) ? [...others.filter(person => person !== featured), ...(hideSelf ? [] : [self])] : [];
    const grid = useGridSize(stageRef, Math.max(1, gridPeople.length + (hiddenCount ? 1 : 0)), [m.panel, Boolean(featured), m.boardOpen, layout, sharingNow]);
    // Remove sits next to Pin and Mute, so ask first: one stray click used to kick someone out.
    const confirmRemove = (userId, name) => {
        if (window.confirm(`Remove ${name || "this person"} from the meeting?\n\nThey can ask to join again, and you can let them back in.`)) {
            m.removeParticipant(userId);
        }
    };
    const hostActionsFor = person => (m.isHost && !person.isLocal && person.userId !== String(m.hostUserId)
        ? { onMute: () => m.muteParticipant(person.userId), onRemove: () => confirmRemove(person.userId, person.user?.name) }
        : null);

    const micBlocked = !m.isHost && m.permissions.mic === false;
    const videoBlocked = !m.isHost && m.permissions.video === false;
    const screenBlocked = !m.isHost && m.permissions.screen === false;
    const chatBlocked = !m.isHost && m.permissions.chat === false;
    const reactionsBlocked = !m.isHost && m.permissions.reactions === false;

    const openPictureInPicture = async () => {
        setShowMore(false);
        const videos = [...(rootRef.current?.querySelectorAll("video.mr-video") || [])];
        const target = rootRef.current?.querySelector(".mr-featured video.mr-video")
            || videos.find(video => !video.classList.contains("call-local-video") && video.videoWidth)
            || videos[0];
        try {
            if (document.pictureInPictureElement) await document.exitPictureInPicture();
            else if (target?.requestPictureInPicture) await target.requestPictureInPicture();
        } catch (_) {
            void 0;
        }
    };

    // Keyboard shortcuts, the same keys as popular meeting apps.
    useEffect(() => {
        const onKey = event => {
            if (!(event.ctrlKey || event.metaKey)) return;
            const key = event.key.toLowerCase();
            const typing = /input|textarea|select/i.test(event.target?.tagName || "");
            if (!event.altKey && key === "d") { event.preventDefault(); if (!(micBlocked && m.isMuted)) m.toggleMute(); }
            else if (!event.altKey && key === "e" && !typing) { event.preventDefault(); if (!(videoBlocked && m.isCameraOff)) m.toggleCamera(); }
            else if (event.altKey && key === "h") { event.preventDefault(); m.toggleHand(); }
            else if (event.altKey && key === "c") { event.preventDefault(); m.openPanel("chat"); }
            else if (event.altKey && key === "p") { event.preventDefault(); m.openPanel("people"); }
            else if (event.altKey && key === "r") { event.preventDefault(); setShowReactions(open => !open); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    const toggleFullscreen = () => {
        setShowMore(false);
        if (!document.fullscreenElement) rootRef.current?.requestFullscreen?.().catch(() => {});
        else document.exitFullscreen?.().catch(() => {});
    };

    const panelButton = (name, title, Icon, badge = 0, extraTitle) => (
        <IconButton
            title={extraTitle || title}
            className="mr-side-btn"
            active={m.panel === name}
            badge={badge}
            onClick={() => m.openPanel(name)}
            aria-expanded={m.panel === name}
        >
            <Icon />
        </IconButton>
    );

    const hostPeople = m.joinedPeople;
    const waiting = m.waiting || [];
    const firstWaiting = m.isHost && waiting.length && m.panel !== "people" ? waiting[0] : null;

    const renderPanel = () => {
        switch (m.panel) {
            case "info":
                return (
                    <PanelShell title="Meeting details" onClose={() => m.openPanel("info")}>
                        <div className="mr-info">
                            <h4>Joining info</h4>
                            <div className="mr-info-link">{m.meetingLink}</div>
                            <button type="button" className="mr-text-btn" onClick={m.copyLink}>
                                {m.linkCopied ? <DoneIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                                {m.linkCopied ? "Copied" : "Copy joining info"}
                            </button>
                            <h4>Meeting</h4>
                            <p>{m.title}</p>
                            <p className="mr-muted">Code: {m.meetingCode}</p>
                            <p className="mr-muted mr-credit">Reaction emoji: Google Noto Emoji (CC BY 4.0 / Apache 2.0)</p>
                        </div>
                    </PanelShell>
                );
            case "people":
                return (
                    <PanelShell title="People" onClose={() => m.openPanel("people")}>
                        <button type="button" className="mr-pill-btn" onClick={m.copyLink}>
                            {m.linkCopied ? <DoneIcon fontSize="small" /> : <PersonAddAltOutlinedIcon fontSize="small" />}
                            {m.linkCopied ? "Link copied" : "Copy link to invite"}
                        </button>
                        {m.isHost && waiting.length > 0 && (
                            <div className="mr-section">
                                <div className="mr-section-title">Waiting to join ({waiting.length})</div>
                                {waiting.map(person => (
                                    <div key={person.userId} className="mr-person meet-waiting-row">
                                        <Avatar name={person.user?.name} size={32} />
                                        <span className="mr-person-name">{person.user?.name || "Someone"}</span>
                                        <button type="button" className="mr-text-btn" onClick={() => m.admit(person.userId, false)}>Deny</button>
                                        <button type="button" className="mr-text-btn strong" onClick={() => m.admit(person.userId, true)}>Admit</button>
                                    </div>
                                ))}
                            </div>
                        )}
                        <label className="mr-search">
                            <SearchIcon fontSize="small" />
                            <input value={peopleSearch} onChange={event => setPeopleSearch(event.target.value)} placeholder="Search for people" aria-label="Search for people" />
                        </label>
                        {m.handsUp.length > 0 && (
                            <div className="mr-section">
                                <div className="mr-section-title">Raised hands ({m.handsUp.length})</div>
                                {m.handsUp.map((id, index) => (
                                    <div key={id} className="mr-person">
                                        <span className="mr-hand-order">{index + 1}</span>
                                        <span className="mr-person-name">{m.nameOf(id)}</span>
                                        <BackHandIcon className="mr-hand-icon" fontSize="small" />
                                        {(m.isHost || id === String(m.currentUserId)) && (
                                            <button type="button" className="mr-text-btn" onClick={() => (id === String(m.currentUserId) ? m.toggleHand() : m.lowerHand(id))}>Lower</button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                        <div className="mr-section">
                            <div className="mr-section-title">In the meeting ({hostPeople.length + 1})</div>
                            <div className="mr-person">
                                <Avatar name={m.localUser.name} avatar={m.localUser.avatar} size={32} />
                                <span className="mr-person-name">{m.localUser.name} (You){m.isMainHost ? <small>Meeting host</small> : m.isHost ? <small>Co-host</small> : null}</span>
                                {m.myHandUp && <BackHandIcon className="mr-hand-icon" fontSize="small" />}
                                {m.isMuted ? <MicOffIcon fontSize="small" className="mr-dim" /> : <MicIcon fontSize="small" className="mr-dim" />}
                            </div>
                            {hostPeople.filter(person => !peopleSearch.trim() || String(person.user?.name || "").toLowerCase().includes(peopleSearch.trim().toLowerCase())).map(person => {
                                const id = String(person.userId);
                                const isCohost = m.cohosts.includes(id);
                                const isMainHost = id === String(m.hostUserId);
                                const muted = Boolean(m.mutedById.get(id));
                                return (
                                    <div key={id} className="mr-person">
                                        <Avatar name={person.user?.name} size={32} />
                                        <span className="mr-person-name">
                                            {person.user?.name || "Participant"}
                                            {isMainHost ? <small>Meeting host</small> : isCohost ? <small>Co-host</small> : null}
                                        </span>
                                        {m.handsUp.includes(id) && <BackHandIcon className="mr-hand-icon" fontSize="small" />}
                                        {m.isHost && !muted && (
                                            <button type="button" className="mr-round small" title={`Mute ${person.user?.name || ""}`} onClick={() => m.muteParticipant(id)}>
                                                <MicIcon fontSize="small" />
                                            </button>
                                        )}
                                        {muted && <MicOffIcon fontSize="small" className="mr-dim" />}
                                        {m.isMainHost && !isMainHost && (
                                            <button type="button" className="mr-text-btn" onClick={() => m.setCohost(id, !isCohost)}>
                                                {isCohost ? "Remove co-host" : "Make co-host"}
                                            </button>
                                        )}
                                        {m.isHost && !isMainHost && (
                                            <button type="button" className="mr-round small" title={`Remove ${person.user?.name || ""}`} onClick={() => confirmRemove(id, person.user?.name)}>
                                                <PersonRemoveOutlinedIcon fontSize="small" />
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </PanelShell>
                );
            case "chat":
                return (
                    <PanelShell
                        title="In-call messages"
                        onClose={() => m.openPanel("chat")}
                        footer={(
                            <form className="mr-chat-form meet-chat-form" onSubmit={m.sendChat}>
                                <input
                                    value={m.chatText}
                                    onChange={event => m.setChatText(event.target.value)}
                                    disabled={chatBlocked}
                                    placeholder={chatBlocked ? "The host has turned off chat" : "Send a message"}
                                    maxLength={2000}
                                    aria-label="Message"
                                />
                                <button type="button" className="mr-chat-emoji-btn" disabled={chatBlocked} onClick={() => setChatPicker(open => !open)} aria-label="Insert emoji" title="Emoji">
                                    <SentimentSatisfiedAltOutlinedIcon fontSize="small" />
                                </button>
                                <button type="submit" disabled={!m.chatText.trim()} aria-label="Send" title="Send"><SendIcon fontSize="small" /></button>
                                {chatPicker && (
                                    <div className="mr-chat-picker-pop">
                                        <EmojiPicker
                                            tone={skinTone}
                                            onToneChange={chooseTone}
                                            onPick={emoji => m.setChatText(`${m.chatText}${emoji}`)}
                                            onClose={() => setChatPicker(false)}
                                        />
                                    </div>
                                )}
                            </form>
                        )}
                    >
                        <div className="mr-chat-note">Messages can only be seen by people in the call{m.myBreakoutRoom ? ` (${m.myBreakoutRoom.name})` : ""} and are saved with the meeting.</div>
                        <div className="mr-chat-list meet-chat-list">
                            {m.chat.map(message => {
                                const mine = String(message.user) === String(m.currentUserId);
                                return (
                                    <div key={message._id} className={mine ? "mr-msg meet-chat-msg mine" : "mr-msg meet-chat-msg"}>
                                        <div className="mr-msg-meta">
                                            <strong>{mine ? "You" : message.name || "Someone"}</strong>
                                            <span>{new Date(message.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                                        </div>
                                        <div className="mr-msg-text">{linkify(message.text)}</div>
                                    </div>
                                );
                            })}
                            <div ref={m.chatEndRef} />
                        </div>
                    </PanelShell>
                );
            case "activities":
                return (
                    <PanelShell title="Activities" onClose={() => m.openPanel("activities")}>
                        <button type="button" className="mr-activity" onClick={() => { m.openPanel("activities"); m.setBoardOpen(!m.boardOpen); }} disabled={m.boardOpen && !m.isHost}>
                            <span className="mr-activity-icon" style={{ background: "#e6f4ea", color: "#137333" }}><DrawOutlinedIcon /></span>
                            <span><strong>{m.boardOpen ? "Close whiteboard" : "Whiteboard"}</strong><small>Draw and write together on a shared board</small></span>
                        </button>
                        <button type="button" className="mr-activity" onClick={() => m.openPanel("polls")}>
                            <span className="mr-activity-icon" style={{ background: "#e8f0fe", color: "#1967d2" }}><PollOutlinedIcon /></span>
                            <span><strong>Polls{m.pollsUnread ? ` (${m.pollsUnread} new)` : ""}</strong><small>{m.isHost ? "Ask the room a question" : "Vote on the host's questions"}</small></span>
                        </button>
                        <button type="button" className="mr-activity" onClick={() => m.openPanel("qa")}>
                            <span className="mr-activity-icon" style={{ background: "#fef7e0", color: "#b06000" }}><QuestionAnswerOutlinedIcon /></span>
                            <span><strong>Q&amp;A{m.qaUnread ? ` (${m.qaUnread} new)` : ""}</strong><small>Ask the host questions, vote for the ones you want answered</small></span>
                        </button>
                        {m.isHost && (
                            <button type="button" className="mr-activity" onClick={() => m.openPanel("breakout")}>
                                <span className="mr-activity-icon" style={{ background: "#fce8e6", color: "#c5221f" }}><MeetingRoomOutlinedIcon /></span>
                                <span><strong>Breakout rooms</strong><small>Split people into smaller groups</small></span>
                            </button>
                        )}
                    </PanelShell>
                );
            case "host": {
                const toggle = (key, label, hint) => (
                    <label className="mr-switch-row" key={key}>
                        <span>{label}<small>{hint}</small></span>
                        <input
                            type="checkbox"
                            className="mr-switch"
                            checked={m.permissions[key] !== false}
                            onChange={event => m.setPermissions({ [key]: event.target.checked })}
                            aria-label={label}
                        />
                    </label>
                );
                return (
                    <PanelShell title="Host controls" onClose={() => m.openPanel("host")}>
                        <div className="mr-section-title">Let everyone</div>
                        {toggle("screen", "Share their screen", "Present their screen or a tab")}
                        {toggle("chat", "Send chat messages", "Write in the meeting chat")}
                        {toggle("reactions", "Send reactions", "Send emoji reactions")}
                        {toggle("mic", "Turn on their microphone", "Off mutes everyone and keeps them muted")}
                        {toggle("video", "Turn on their video", "Off turns everyone's camera off")}
                        <div className="mr-section-title">Meeting access</div>
                        <label className="mr-switch-row">
                            <span>Waiting room<small>People who were not invited ask to join and you let them in</small></span>
                            <input type="checkbox" className="mr-switch" checked={m.waitingRoom} onChange={event => m.setPermissions({}, { waitingRoom: event.target.checked })} aria-label="Waiting room" />
                        </label>
                        <label className="mr-switch-row">
                            <span>Lock the meeting<small>Nobody new can ask to join</small></span>
                            <input type="checkbox" className="mr-switch" checked={Boolean(m.locked)} onChange={m.toggleLock} aria-label="Lock the meeting" />
                        </label>
                        <button type="button" className="mr-list-btn" onClick={m.muteAll}>
                            <MicOffIcon fontSize="small" /> Mute everyone
                        </button>
                        <button type="button" className="mr-list-btn" onClick={() => m.openPanel("people")}>
                            <PeopleAltOutlinedIcon fontSize="small" /> Manage people{waiting.length ? ` · ${waiting.length} waiting` : ""}
                        </button>
                        <button type="button" className="mr-end-all meet-end-all" onClick={m.endForAll}>
                            <CallEndIcon fontSize="small" /> End meeting for everyone
                        </button>
                    </PanelShell>
                );
            }
            case "layout":
                return (
                    <PanelShell title="Adjust view" onClose={() => m.openPanel("layout")}>
                        <div className="mr-section-title">Layout</div>
                        {LAYOUTS.map(item => (
                            <label key={item.id} className="mr-radio-row">
                                <input type="radio" name="mr-layout" checked={layout === item.id} onChange={() => setLayout(item.id)} />
                                <span>{item.label}</span>
                                <span className={`mr-layout-icon ${item.id}`} aria-hidden="true"><i /><i /><i /><i /></span>
                            </label>
                        ))}
                        <div className="mr-section-title">Tiles</div>
                        <label className="mr-range-row">
                            <span>Maximum tiles to show (Tiled layout): <strong>{maxTiles}</strong></span>
                            <input type="range" min={2} max={49} value={maxTiles} onChange={event => setMaxTiles(Number(event.target.value))} aria-label="Maximum tiles" />
                        </label>
                        <label className="mr-switch-row">
                            <span>Hide self view<small>Others still see you</small></span>
                            <input type="checkbox" className="mr-switch" checked={hideSelf} onChange={event => setHideSelf(event.target.checked)} aria-label="Hide self view" />
                        </label>
                    </PanelShell>
                );
            case "qa": {
                const ordered = [...m.questions].sort((a, b) => (a.answered - b.answered) || (b.votes - a.votes) || (a.at - b.at));
                return (
                    <PanelShell
                        title="Q&A"
                        onClose={() => m.openPanel("qa")}
                        footer={(
                            <form
                                className="mr-chat-form mr-qa-form"
                                onSubmit={async event => {
                                    event.preventDefault();
                                    const text = qaText.trim();
                                    if (!text) return;
                                    setQaText("");
                                    await m.askQuestion(text);
                                }}
                            >
                                <input value={qaText} onChange={event => setQaText(event.target.value)} placeholder="Ask a question" maxLength={500} aria-label="Ask a question" />
                                <button type="submit" disabled={!qaText.trim()} aria-label="Post question" title="Post"><SendIcon fontSize="small" /></button>
                            </form>
                        )}
                    >
                        {ordered.length === 0 && <div className="mr-chat-note">No questions yet. Ask one below; everyone can vote for the questions they want answered.</div>}
                        {ordered.map(item => (
                            <div key={item.id} className={`mr-qa${item.answered ? " answered" : ""}${item.hidden ? " hidden" : ""}`}>
                                <div className="mr-msg-meta">
                                    <strong>{String(item.user) === String(m.currentUserId) ? "You" : item.name}</strong>
                                    <span>{new Date(item.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                                    {item.answered && <span className="mr-qa-tag">Answered</span>}
                                    {item.hidden && <span className="mr-qa-tag grey">Hidden</span>}
                                </div>
                                <div className="mr-msg-text">{linkify(item.text)}</div>
                                <div className="mr-qa-actions">
                                    <button type="button" className={item.myVote ? "mr-qa-vote active" : "mr-qa-vote"} onClick={() => m.voteQuestion(item.id)} title="Vote for this question">
                                        {item.myVote ? <ThumbUpAltIcon fontSize="small" /> : <ThumbUpAltOutlinedIcon fontSize="small" />} {item.votes}
                                    </button>
                                    {m.isHost && (
                                        <button type="button" className="mr-round small" title={item.answered ? "Mark as not answered" : "Mark as answered"} onClick={() => m.updateQuestion(item.id, { answered: !item.answered })}>
                                            <CheckCircleOutlineIcon fontSize="small" />
                                        </button>
                                    )}
                                    {m.isHost && (
                                        <button type="button" className="mr-round small" title={item.hidden ? "Show to everyone" : "Hide from everyone"} onClick={() => m.updateQuestion(item.id, { hidden: !item.hidden })}>
                                            <VisibilityOffOutlinedIcon fontSize="small" />
                                        </button>
                                    )}
                                    {(m.isHost || String(item.user) === String(m.currentUserId)) && (
                                        <button type="button" className="mr-round small" title="Delete" onClick={() => m.updateQuestion(item.id, { remove: true })}>
                                            <DeleteOutlineIcon fontSize="small" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </PanelShell>
                );
            }
            case "shortcuts":
                return (
                    <PanelShell title="Keyboard shortcuts" onClose={() => m.openPanel("shortcuts")}>
                        {SHORTCUTS.map(([keys, label]) => (
                            <div key={keys} className="mr-shortcut"><span>{label}</span><kbd>{keys}</kbd></div>
                        ))}
                    </PanelShell>
                );
            case "settings":
                return <MeetingSettingsPanel {...m.settingsProps} onClose={() => m.openPanel("settings")} />;
            case "polls":
                return (
                    <MeetingPollsPanel
                        polls={m.polls}
                        isHost={m.isHost}
                        onCreate={m.createPoll}
                        onVote={m.votePoll}
                        onEnd={m.endPoll}
                        onClose={() => m.openPanel("polls")}
                    />
                );
            case "breakout":
                return m.isHost ? (
                    <MeetingBreakoutPanel
                        breakout={m.breakout}
                        people={m.breakoutPeople}
                        myUserId={String(m.currentUserId)}
                        onStart={m.startBreakout}
                        onMove={m.moveToBreakout}
                        onEnd={m.endBreakout}
                        onClose={() => m.openPanel("breakout")}
                    />
                ) : null;
            default:
                return null;
        }
    };

    const panelContent = m.panel ? renderPanel() : null;
    const tileStyle = { width: grid.width, height: grid.height };
    const handNames = m.handsUp.map(m.nameOf);

    return (
        <div className="call-overlay meet-room" ref={rootRef}>
            <div className={panelContent ? "mr-main with-panel" : "mr-main"}>
                <div className="mr-stage" ref={stageRef}>
                    {showFeatured ? (
                        <div className="mr-featured-layout">
                            <div className="mr-featured">
                                {myPresenting && !(featured && featured !== presenterPerson) ? (
                                    <PresentingCard stream={m.myScreenStream} onStop={m.toggleScreenShare} />
                                ) : (
                                    <Tile
                                        person={featured}
                                        pinned={featured === pinnedPerson}
                                        onPin={!featured.presenting ? pinToggle(featured) : null}
                                        hostActions={featured.isPresentation ? null : hostActionsFor(featured)}
                                        onSpeaking={setSpeakerId}
                                        fit="contain"
                                        style={{ width: "100%", height: "100%" }}
                                    />
                                )}
                            </div>
                            {stripPeople.length > 0 && (
                                <div className="mr-strip">
                                    {stripPeople.map(person => (
                                        <Tile key={person.key} person={person} small onPin={person.isLocal ? null : pinToggle(person)} onSpeaking={setSpeakerId} reaction={reactionByUser[person.isLocal ? String(m.currentUserId) : person.userId]} />
                                    ))}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="mr-grid call-video-grid" role="region" aria-label="Call participants">
                            {gridPeople.map(person => (
                                <Tile
                                    key={person.key}
                                    person={person}
                                    style={tileStyle}
                                    onPin={!person.isLocal && others.length > 1 ? pinToggle(person) : null}
                                    hostActions={hostActionsFor(person)}
                                    onSpeaking={setSpeakerId}
                                    reaction={reactionByUser[person.isLocal ? String(m.currentUserId) : person.userId]}
                                />
                            ))}
                            {hiddenCount > 0 && (
                                <button type="button" className="mr-tile mr-more-tile" style={tileStyle} onClick={() => m.openPanel("people")}>
                                    <span>+{hiddenCount}</span>
                                    <small>others</small>
                                </button>
                            )}
                        </div>
                    )}
                    <div hidden>
                        {others.map(person => <RemoteAudio key={person.key} stream={person.stream} />)}
                        {others.filter(person => person.screenStream?.getAudioTracks().length).map(person => (
                            <RemoteAudio key={`${person.key}-screen-audio`} stream={person.screenStream} />
                        ))}
                    </div>
                    {selfFloating && (
                        <div className="mr-self-float">
                            <Tile person={self} small style={{ width: "100%", height: "100%" }} reaction={reactionByUser[String(m.currentUserId)]} />
                        </div>
                    )}
                    {others.length === 0 && !featured && (
                        <div className="mr-alone">{m.myBreakoutRoom ? `You're in ${m.myBreakoutRoom.name}` : "You're the only one here"}</div>
                    )}

                    {m.breakout?.active && (
                        <div className="mr-breakout-banner" role="status">
                            <MeetingRoomOutlinedIcon fontSize="small" />
                            <span>{m.myBreakoutRoom ? `You are in ${m.myBreakoutRoom.name}` : "Breakout rooms are open · you are in the main room"}</span>
                        </div>
                    )}
                    {handNames.length > 0 && (
                        <div className="mr-hands" role="status">
                            <BackHandIcon fontSize="small" />
                            <span>{handNames.length === 1 ? handNames[0] : `${handNames[0]} and ${handNames.length - 1} other${handNames.length > 2 ? "s" : ""}`}</span>
                            {m.isHost && (
                                <button type="button" onClick={m.lowerAllHands}>Lower all</button>
                            )}
                        </div>
                    )}
                    {m.boardOpen && (
                        <MeetingWhiteboard
                            socket={m.socket}
                            callId={m.callId}
                            currentUserId={m.currentUserId}
                            isHost={m.isHost}
                            initialStrokes={m.boardStrokes}
                            onClose={() => m.setBoardOpen(false)}
                        />
                    )}
                    <div className="mr-reactions" aria-hidden="true">
                        {m.reactions.map(item => (
                            <span key={item.id} className="mr-reaction" style={{ left: `${item.left / 3}%` }}>
                                <AnimatedEmoji emoji={item.emoji} size={44} />
                                <small>{item.name}</small>
                            </span>
                        ))}
                    </div>
                    {m.captionsOn && m.captionLines.length > 0 && (
                        <div className="mr-captions" aria-live="polite">
                            {m.captionLines.map(line => (
                                <div key={line.userId} className="mr-caption">
                                    <Avatar name={line.name} size={28} />
                                    <div>
                                        <strong>{String(line.userId) === String(m.currentUserId) ? "You" : line.name}</strong>
                                        <span>{line.text}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                {panelContent && <aside className="mr-panel">{panelContent}</aside>}
            </div>

            {askTakeover && (
                <div className="mr-dialog-backdrop" onClick={() => setAskTakeover(false)}>
                    <div className="mr-dialog" role="dialog" aria-label="Take over presenting" onClick={event => event.stopPropagation()}>
                        <h3>{m.presenterName || "Someone"} is presenting</h3>
                        <p>Do you want to present instead? Their presentation will stop for everyone.</p>
                        <div className="mr-dialog-actions">
                            <button type="button" className="mr-text-btn" onClick={() => setAskTakeover(false)}>Cancel</button>
                            <button type="button" className="mr-text-btn strong" onClick={() => { setAskTakeover(false); m.toggleScreenShare(); }}>Share now</button>
                        </div>
                    </div>
                </div>
            )}

            {firstWaiting && (
                <div className="mr-ask-card" role="alertdialog" aria-label="Someone wants to join">
                    <Avatar name={firstWaiting.user?.name} size={36} />
                    <div className="mr-ask-text">
                        <strong>{firstWaiting.user?.name || "Someone"}</strong> wants to join this call
                        {waiting.length > 1 && <small>and {waiting.length - 1} more waiting</small>}
                    </div>
                    <div className="mr-ask-actions meet-waiting-row">
                        <button type="button" className="mr-text-btn" onClick={() => m.openPanel("people")}>View all</button>
                        <button type="button" className="mr-text-btn" onClick={() => m.admit(firstWaiting.userId, false)}>Deny</button>
                        <button type="button" className="mr-text-btn strong" onClick={() => m.admit(firstWaiting.userId, true)}>Admit</button>
                    </div>
                </div>
            )}

            {mutedHint && m.isMuted && (
                <div className="mr-muted-hint" role="status">
                    <MicOffIcon fontSize="small" />
                    <span>Are you talking? Your mic is off.</span>
                    {!micBlocked && <button type="button" onClick={() => { setMutedHint(false); m.toggleMute(); }}>Unmute</button>}
                </div>
            )}

            {m.toasts.length > 0 && m.panel !== "chat" && (
                <div className="mr-chat-toasts">
                    {m.toasts.map(toast => (
                        <button key={toast.id} type="button" className="mr-chat-toast" onClick={() => m.openPanel("chat")}>
                            <Avatar name={toast.name} size={28} />
                            <span><strong>{toast.name}</strong>{renderEmojiText(toast.text, 18)}</span>
                        </button>
                    ))}
                </div>
            )}

            {(m.notices.length > 0 || m.error) && (
                <div className="mr-snacks" role="status" aria-live="polite">
                    {m.notices.map(notice => <div key={notice.id} className="mr-snack">{notice.text}</div>)}
                    {m.error && <div className="mr-snack error">{m.error}</div>}
                </div>
            )}

            {showReactions && !reactionsBlocked && (
                <div className="mr-reaction-bar" role="menu">
                    {showTones ? (
                        [0, 1, 2, 3, 4, 5].map(tone => (
                            <button key={tone} type="button" className={tone === skinTone ? "active" : ""} onClick={() => chooseTone(tone)} aria-label={`Skin tone ${tone || "default"}`} title="Choose skin tone">
                                <EmojiSprite emoji={withTone("👍", tone)} size={30} />
                            </button>
                        ))
                    ) : (
                        <>
                            {MEET_REACTIONS.map(emoji => {
                                const toned = withTone(emoji, skinTone);
                                return (
                                    <button key={emoji} type="button" onClick={() => m.sendReaction(toned)} aria-label={`React ${emoji}`} title={`React ${emoji}`}>
                                        <AnimatedEmoji emoji={toned} size={30} />
                                    </button>
                                );
                            })}
                            <span className="mr-reaction-sep" />
                            <button type="button" className="mr-tone-btn" onClick={() => setShowTones(true)} aria-label="Choose skin tone" title="Choose skin tone">
                                <EmojiSprite emoji={withTone("👋", skinTone)} size={26} />
                            </button>
                            <button type="button" className={reactionPicker ? "mr-more-emoji active" : "mr-more-emoji"} onClick={() => setReactionPicker(open => !open)} aria-label="More emoji" title="More emoji">
                                <AddIcon />
                            </button>
                        </>
                    )}
                </div>
            )}
            {showReactions && !reactionsBlocked && reactionPicker && (
                <div className="mr-picker-pop">
                    <EmojiPicker
                        title="Send a reaction"
                        tone={skinTone}
                        onToneChange={chooseTone}
                        onPick={emoji => m.sendReaction(emoji)}
                        onClose={() => setReactionPicker(false)}
                    />
                </div>
            )}

            <div className="mr-bar">
                <div className="mr-bar-left">
                    <span>{now}</span>
                    <span className="mr-sep">|</span>
                    <span className="mr-bar-title" title={m.title}>{m.title}</span>
                </div>
                <div className="mr-bar-center">
                    <IconButton
                        title={micBlocked && m.isMuted ? "The host has turned off microphones" : m.isMuted ? "Unmute" : "Mute"}
                        off={m.isMuted}
                        onClick={m.toggleMute}
                        disabled={micBlocked && m.isMuted}
                    >
                        {m.isMuted ? <MicOffIcon /> : <MicIcon />}
                    </IconButton>
                    <IconButton
                        title={videoBlocked && m.isCameraOff ? "The host has turned off cameras" : m.isCameraOff ? "Camera on" : "Camera off"}
                        off={m.isCameraOff}
                        onClick={m.toggleCamera}
                        disabled={videoBlocked && m.isCameraOff}
                    >
                        {m.isCameraOff ? <VideocamOffIcon /> : <VideocamIcon />}
                    </IconButton>
                    <IconButton title={m.captionsOn ? "Turn off captions" : "Turn on captions"} active={m.captionsOn} onClick={m.toggleCaptions} className="mr-hide-sm">
                        {m.captionsOn ? <ClosedCaptionIcon /> : <ClosedCaptionOffIcon />}
                    </IconButton>
                    <IconButton title={reactionsBlocked ? "The host has turned off reactions" : "Send a reaction"} active={showReactions} disabled={reactionsBlocked} onClick={() => { setShowReactions(open => !open); setShowTones(false); setReactionPicker(false); setShowMore(false); }}>
                        <AddReactionOutlinedIcon />
                    </IconButton>
                    <IconButton title={screenBlocked ? "The host has turned off screen sharing" : m.isScreenSharing ? "Stop presenting" : "Present now"} active={m.isScreenSharing} disabled={screenBlocked && !m.isScreenSharing} onClick={() => (!m.isScreenSharing && m.presenterId ? setAskTakeover(true) : m.toggleScreenShare())} className="mr-hide-sm">
                        {m.isScreenSharing ? <CancelPresentationIcon /> : <PresentToAllIcon />}
                    </IconButton>
                    <IconButton title={m.myHandUp ? "Lower hand" : "Raise hand"} active={m.myHandUp} onClick={m.toggleHand}>
                        {m.myHandUp ? <BackHandIcon /> : <BackHandOutlinedIcon />}
                    </IconButton>
                    <div className="mr-more-wrap">
                        <IconButton title="More options" active={showMore} badge={m.pollsUnread + m.qaUnread} onClick={() => { setShowMore(open => !open); setShowReactions(false); setShowLeave(false); }} aria-expanded={showMore}>
                            <MoreVertIcon />
                        </IconButton>
                        {showMore && (
                            <div className="mr-menu" role="menu">
                                <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.toggleCaptions(); }}>
                                    {m.captionsOn ? <ClosedCaptionIcon fontSize="small" /> : <ClosedCaptionOffIcon fontSize="small" />} {m.captionsOn ? "Turn off captions" : "Turn on captions"}
                                </button>
                                <button type="button" role="menuitem" className="mr-show-sm" disabled={screenBlocked && !m.isScreenSharing} onClick={() => { setShowMore(false); if (!m.isScreenSharing && m.presenterId) setAskTakeover(true); else m.toggleScreenShare(); }}>
                                    <PresentToAllIcon fontSize="small" /> {m.isScreenSharing ? "Stop presenting" : "Present now"}
                                </button>
                                <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.openPanel("activities"); }}>
                                    <InterestsOutlinedIcon fontSize="small" /> Activities
                                </button>
                                <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.openPanel("chat"); }}>
                                    <ChatOutlinedIcon fontSize="small" /> Chat{m.chatUnread ? ` (${m.chatUnread})` : ""}
                                </button>
                                <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.openPanel("people"); }}>
                                    <PeopleAltOutlinedIcon fontSize="small" /> People{m.isHost && waiting.length ? ` (${waiting.length} waiting)` : ""}
                                </button>
                                {m.isHost && (
                                    <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.openPanel("host"); }}>
                                        <LockPersonOutlinedIcon fontSize="small" /> Host controls
                                    </button>
                                )}
                                <button type="button" role="menuitem" className="mr-show-sm" onClick={() => { setShowMore(false); m.openPanel("info"); }}>
                                    <InfoOutlinedIcon fontSize="small" /> Meeting details
                                </button>
                                <button type="button" role="menuitem" onClick={() => { setShowMore(false); m.openPanel("layout"); }}>
                                    <DashboardOutlinedIcon fontSize="small" /> Change layout
                                </button>
                                <button type="button" role="menuitem" onClick={openPictureInPicture}>
                                    <PictureInPictureAltIcon fontSize="small" /> Open picture-in-picture
                                </button>
                                <button type="button" role="menuitem" onClick={() => { setShowMore(false); m.openPanel("settings"); }}>
                                    <SettingsOutlinedIcon fontSize="small" /> Settings
                                </button>
                                <button type="button" role="menuitem" onClick={() => { setShowMore(false); m.openPanel("shortcuts"); }}>
                                    <KeyboardOutlinedIcon fontSize="small" /> Keyboard shortcuts
                                </button>
                                <button type="button" role="menuitem" onClick={toggleFullscreen}>
                                    {fullscreen ? <FullscreenExitIcon fontSize="small" /> : <FullscreenIcon fontSize="small" />} {fullscreen ? "Exit full screen" : "Full screen"}
                                </button>
                                <button type="button" role="menuitem" onClick={() => { setShowMore(false); m.minimize(); }}>
                                    <CloseIcon fontSize="small" /> Minimize and use the portal
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="mr-more-wrap">
                        <IconButton title="Leave meeting" danger onClick={() => (m.isHost ? setShowLeave(open => !open) : m.leave())} className="mr-hangup">
                            <CallEndIcon />
                        </IconButton>
                        {showLeave && (
                            <div className="mr-menu mr-leave-menu" role="menu">
                                <button type="button" role="menuitem" onClick={() => { setShowLeave(false); m.leave(); }}>
                                    <CallEndIcon fontSize="small" /> Just leave the call
                                </button>
                                <button type="button" role="menuitem" className="danger" onClick={() => { setShowLeave(false); m.endForAll(); }}>
                                    <CallEndIcon fontSize="small" /> End the call for everyone
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                <div className="mr-bar-right">
                    {panelButton("info", "Meeting details", InfoOutlinedIcon)}
                    {panelButton("people", "People", PeopleAltOutlinedIcon, m.isHost ? waiting.length : 0, `People (${hostPeople.length + 1})`)}
                    {panelButton("chat", "Meeting chat", ChatOutlinedIcon, m.chatUnread)}
                    {panelButton("activities", "Activities", InterestsOutlinedIcon, m.pollsUnread + m.qaUnread)}
                    {m.isHost && panelButton("host", "Host controls", LockPersonOutlinedIcon, waiting.length)}
                </div>
            </div>
        </div>
    );
}
