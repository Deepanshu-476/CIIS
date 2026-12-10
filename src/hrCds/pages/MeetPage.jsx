// CIIS Meet: the page behind a meeting link (/ciisUser/meet/:code).
// Lobby (camera/mic check) -> join, or ask the host to let you in -> the call overlay takes over.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Calendar,
  Check,
  Clock,
  Link2,
  Loader2,
  Mic,
  MicOff,
  ShieldAlert,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import axios from "../../utils/axiosConfig";
import { accountStorage } from "../../utils/authSession";
import API_URL from "../../config";
import { useCall } from "../../context/CallContext";
import { useSocket } from "../../context/SocketContext";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import "../Css/MeetPage.css";

const PROBLEM_TEXT = {
  not_found: { title: "Meeting not found", text: "This meeting link is not valid. Check the link and try again." },
  other_company: { title: "You can't join this meeting", text: "This meeting belongs to another company. Only people from that company can join." },
  cancelled: { title: "Meeting cancelled", text: "The host cancelled this meeting." },
  removed: { title: "You were removed", text: "The host removed you from this meeting." },
  locked: { title: "Meeting locked", text: "The host has locked this meeting. Nobody new can join right now." },
  error: { title: "Something went wrong", text: "We couldn't open this meeting. Please try again." },
};

const formatWhen = (meeting) => {
  const start = meeting?.occurrenceStart ? new Date(meeting.occurrenceStart) : null;
  if (!start || Number.isNaN(start.getTime())) return "";
  const end = meeting.occurrenceEnd ? new Date(meeting.occurrenceEnd) : null;
  const day = start.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const from = start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const to = end ? end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return `${day} · ${from}${to ? ` – ${to}` : ""}`;
};

const MeetPage = () => {
  const { code: rawCode } = useParams();
  const code = String(rawCode || "").trim().toLowerCase();
  const navigate = useNavigate();
  const { joinMeeting } = useCall();
  const socketContext = useSocket();
  const socket = socketContext?.socket;

  const [meeting, setMeeting] = useState(null);
  const [stage, setStage] = useState("loading"); // loading | problem | lobby | joining | waiting | denied | in-call | left | ended
  const [problem, setProblem] = useState("error");
  const [message, setMessage] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [devices, setDevices] = useState({ audio: [], video: [] });
  const [audioDeviceId, setAudioDeviceId] = useState("");
  const [videoDeviceId, setVideoDeviceId] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [copied, setCopied] = useState(false);
  const [endedBy, setEndedBy] = useState("");
  const previewRef = useRef(null);
  const previewStreamRef = useRef(null);
  const waitingCallIdRef = useRef("");
  const stageRef = useRef(stage);
  stageRef.current = stage;

  const loadMeeting = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/meetings/join/${encodeURIComponent(code)}`);
      setMeeting(res.data?.meeting || null);
      setStage(current => (current === "loading" ? "lobby" : current));
    } catch (error) {
      setProblem(error?.response?.data?.reason || (error?.response?.status === 404 ? "not_found" : "error"));
      setStage("problem");
    }
  }, [code]);

  useEffect(() => {
    loadMeeting();
  }, [loadMeeting]);

  // Refresh "who is in the meeting" while waiting in the lobby.
  useEffect(() => {
    if (!["lobby", "left"].includes(stage)) return undefined;
    const timer = window.setInterval(loadMeeting, 15000);
    return () => window.clearInterval(timer);
  }, [stage, loadMeeting]);

  // ---- Camera / microphone preview -----------------------------------------------------------
  const stopPreview = useCallback(() => {
    previewStreamRef.current?.getTracks().forEach(track => track.stop());
    previewStreamRef.current = null;
    if (previewRef.current) previewRef.current.srcObject = null;
  }, []);

  const startPreview = useCallback(async () => {
    stopPreview();
    if (!navigator.mediaDevices?.getUserMedia) {
      setPreviewError("This browser can't use the camera or microphone.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
        video: videoDeviceId ? { deviceId: { exact: videoDeviceId } } : true,
      });
      previewStreamRef.current = stream;
      stream.getAudioTracks().forEach(track => { track.enabled = micOn; });
      stream.getVideoTracks().forEach(track => { track.enabled = camOn; });
      if (previewRef.current) previewRef.current.srcObject = stream;
      setPreviewError("");
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        audio: list.filter(device => device.kind === "audioinput"),
        video: list.filter(device => device.kind === "videoinput"),
      });
    } catch (error) {
      setPreviewError(
        error?.name === "NotAllowedError"
          ? "Camera and microphone are blocked. Allow them in the browser's address bar, then try again."
          : "We couldn't start your camera. You can still join with the microphone."
      );
    }
    // micOn/camOn are applied separately; restarting on every toggle would flash the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioDeviceId, videoDeviceId, stopPreview]);

  useEffect(() => {
    if (stage !== "lobby") return undefined;
    startPreview();
    return undefined;
  }, [stage, startPreview]);

  useEffect(() => () => stopPreview(), [stopPreview]);

  useEffect(() => {
    previewStreamRef.current?.getAudioTracks().forEach(track => { track.enabled = micOn; });
  }, [micOn]);
  useEffect(() => {
    previewStreamRef.current?.getVideoTracks().forEach(track => { track.enabled = camOn; });
  }, [camOn]);

  // ---- Joining -------------------------------------------------------------------------------
  const join = useCallback(async () => {
    setMessage("");
    setStage("joining");
    stopPreview();
    const res = await joinMeeting({
      code,
      title: meeting?.title,
      muted: !micOn,
      cameraOff: !camOn,
      audioDeviceId,
      videoDeviceId,
    });
    if (res?.success) {
      setStage("in-call");
      return;
    }
    if (res?.reason === "waiting") {
      waitingCallIdRef.current = res.callId || "";
      setStage("waiting");
      setMessage(res.removed
        ? "The host removed you earlier. We've asked them to let you back in."
        : res.hostHere ? "" : "The host hasn't joined yet. You'll get in as soon as they let you in.");
      return;
    }
    if (PROBLEM_TEXT[res?.reason] && res.reason !== "error") {
      setProblem(res.reason);
      setStage("problem");
      return;
    }
    setMessage(res?.message || "Could not join the meeting. Please try again.");
    setStage("lobby");
  }, [joinMeeting, code, meeting?.title, micOn, camOn, audioDeviceId, videoDeviceId, stopPreview]);

  // The host answers a request to join.
  useEffect(() => {
    if (!socket) return undefined;
    const handleAdmission = data => {
      if (stageRef.current !== "waiting") return;
      if (waitingCallIdRef.current && data?.callId !== waitingCallIdRef.current) return;
      if (data?.allow) {
        join();
      } else {
        setStage("denied");
        setMessage(data?.ended ? "The meeting has ended." : `${data?.byName || "The host"} didn't let you in.`);
      }
    };
    socket.on("meeting:admission", handleAdmission);
    return () => socket.off("meeting:admission", handleAdmission);
  }, [socket, join]);

  const cancelWaiting = () => {
    if (waitingCallIdRef.current) socket?.emit("meeting:cancel-wait", { callId: waitingCallIdRef.current });
    waitingCallIdRef.current = "";
    setStage("lobby");
  };

  // The call overlay tells us when we left or the host ended the meeting.
  useEffect(() => {
    const onClosed = event => {
      if (event.detail?.code && event.detail.code !== code) return;
      setStage(current => (current === "in-call" ? "left" : current));
      loadMeeting();
    };
    const onEnded = event => {
      setEndedBy(event.detail?.byName || "The host");
      setStage("ended");
    };
    window.addEventListener("ciis:meeting-call-closed", onClosed);
    window.addEventListener("ciis:meeting-ended", onEnded);
    return () => {
      window.removeEventListener("ciis:meeting-call-closed", onClosed);
      window.removeEventListener("ciis:meeting-ended", onEnded);
    };
  }, [code, loadMeeting]);

  const copyLink = async () => {
    const link = `${window.location.origin}/ciisUser/meet/${code}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch (_) {
      window.prompt("Copy the meeting link", link);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // ---- Screens -------------------------------------------------------------------------------
  if (stage === "loading") {
    return (
      <div className="meetp-page">
        <div className="meetp-center"><Loader2 className="meetp-spin" size={28} /> Opening meeting...</div>
      </div>
    );
  }

  if (stage === "problem") {
    const info = PROBLEM_TEXT[problem] || PROBLEM_TEXT.error;
    return (
      <div className="meetp-page">
        <div className="meetp-card meetp-message">
          <span className="meetp-message-icon"><ShieldAlert size={28} /></span>
          <h1>{info.title}</h1>
          <p>{info.text}</p>
          <button type="button" className="meetp-btn primary" onClick={() => navigate("/ciisUser/employee-meeting")}>Go to my meetings</button>
        </div>
      </div>
    );
  }

  const live = meeting?.live || {};
  const askToJoin = meeting && !meeting.isInvited && meeting.settings?.waitingRoom !== false;

  if (["waiting", "denied", "left", "ended", "in-call"].includes(stage)) {
    const screens = {
      waiting: {
        title: "Asking to be let in...",
        text: message || "You'll join the meeting as soon as the host lets you in.",
        actions: <button type="button" className="meetp-btn" onClick={cancelWaiting}>Cancel</button>,
        spinner: true,
      },
      denied: {
        title: "You can't join this meeting",
        text: message,
        actions: <button type="button" className="meetp-btn" onClick={() => setStage("lobby")}>Back</button>,
      },
      left: {
        title: "You left the meeting",
        text: live.participantsCount ? `${live.participantsCount} still in the meeting.` : "",
        actions: (
          <>
            <button type="button" className="meetp-btn primary" onClick={join}>Rejoin</button>
            <button type="button" className="meetp-btn" onClick={() => navigate("/ciisUser/employee-meeting")}>My meetings</button>
          </>
        ),
      },
      ended: {
        title: "The meeting has ended",
        text: `${endedBy || "The host"} ended the meeting for everyone.`,
        actions: <button type="button" className="meetp-btn primary" onClick={() => navigate("/ciisUser/employee-meeting")}>My meetings</button>,
      },
      "in-call": {
        title: "You're in the meeting",
        text: "The meeting is open on top of this page. Minimize it to use the portal while you stay in.",
        actions: null,
      },
    };
    const screen = screens[stage];
    return (
      <div className="meetp-page">
        <div className="meetp-card meetp-message">
          {screen.spinner && <Loader2 className="meetp-spin" size={28} />}
          <h1>{screen.title}</h1>
          {meeting?.title && <div className="meetp-message-meeting">{meeting.title}</div>}
          {screen.text && <p>{screen.text}</p>}
          {screen.actions && <div className="meetp-actions">{screen.actions}</div>}
        </div>
      </div>
    );
  }

  // Lobby
  let myName = "You";
  try {
    myName = JSON.parse(accountStorage.getItem("user") || "{}")?.name || "You";
  } catch (_) {
    myName = "You";
  }
  return (
    <div className="meetp-page">
      <div className="meetp-lobby">
        <div className="meetp-preview-wrap">
          <div className={`meetp-preview ${camOn && !previewError ? "" : "is-off"}`}>
            <video ref={previewRef} autoPlay muted playsInline />
            <span className="meetp-preview-name">{myName}</span>
            {(!camOn || previewError) && (
              <div className="meetp-preview-off">
                {previewError ? <span className="meetp-preview-error">{previewError}</span> : <span>Camera is off</span>}
              </div>
            )}
            <div className="meetp-preview-controls">
              <button
                type="button"
                className={micOn ? "meetp-round" : "meetp-round off"}
                onClick={() => setMicOn(value => !value)}
                title={micOn ? "Turn off microphone" : "Turn on microphone"}
                aria-pressed={!micOn}
              >
                {micOn ? <MicIcon /> : <MicOffIcon />}
              </button>
              <button
                type="button"
                className={camOn ? "meetp-round" : "meetp-round off"}
                onClick={() => setCamOn(value => !value)}
                title={camOn ? "Turn off camera" : "Turn on camera"}
                aria-pressed={!camOn}
              >
                {camOn ? <VideocamIcon /> : <VideocamOffIcon />}
              </button>
            </div>
          </div>
          {(devices.audio.length > 1 || devices.video.length > 1) && (
            <div className="meetp-devices">
              {devices.audio.length > 1 && (
                <label>
                  <Mic size={14} />
                  <select value={audioDeviceId} onChange={event => setAudioDeviceId(event.target.value)} aria-label="Microphone">
                    <option value="">Default microphone</option>
                    {devices.audio.map(device => (
                      <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>
                    ))}
                  </select>
                </label>
              )}
              {devices.video.length > 1 && (
                <label>
                  <Video size={14} />
                  <select value={videoDeviceId} onChange={event => setVideoDeviceId(event.target.value)} aria-label="Camera">
                    <option value="">Default camera</option>
                    {devices.video.map(device => (
                      <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="meetp-join">
          <h1>{askToJoin ? "Ask to join?" : "Ready to join?"}</h1>
          <div className="meetp-title">{meeting?.title || "Meeting"}</div>
          {formatWhen(meeting) && (
            <div className="meetp-meta"><Calendar size={15} /> {formatWhen(meeting)}</div>
          )}
          {meeting?.host?.name && (
            <div className="meetp-meta"><Clock size={15} /> Host: {meeting.isHost ? "You" : meeting.host.name}</div>
          )}
          {meeting?.description && <p className="meetp-desc">{meeting.description}</p>}
          <div className="meetp-live">
            <Users size={15} />
            {live.participantsCount
              ? <span><strong>{live.names?.join(", ")}</strong>{live.participantsCount > (live.names?.length || 0) ? ` and ${live.participantsCount - live.names.length} more` : ""} {live.participantsCount === 1 ? "is" : "are"} in the meeting</span>
              : <span>No one else is here yet</span>}
          </div>
          {message && <div className="meetp-alert">{message}</div>}
          <div className="meetp-actions">
            <button type="button" className="meetp-btn primary big" onClick={join} disabled={stage === "joining"}>
              {stage === "joining" ? <><Loader2 className="meetp-spin" size={16} /> Joining...</> : askToJoin ? "Ask to join" : "Join now"}
            </button>
            <button type="button" className="meetp-btn" onClick={copyLink}>
              {copied ? <><Check size={15} /> Copied</> : <><Link2 size={15} /> Copy link</>}
            </button>
          </div>
          {askToJoin && <p className="meetp-note">You were not invited to this meeting, so the host has to let you in.</p>}
          {meeting?.isInvited && !meeting?.isHost && (
            <p className="meetp-note">Your meeting task is marked done when you leave after attending.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default MeetPage;
