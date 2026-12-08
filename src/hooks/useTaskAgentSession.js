import { useCallback, useEffect, useRef, useState } from 'react';
import axiosInstance, { clearAllCaches } from '../utils/axiosConfig';
import socketService from '../services/socket';
import { getSidebarConfigParams } from '../utils/sidebarConfigStore';
import { accountStorage } from '../utils/authSession';
import { transliterateDevanagariToHinglish } from '../utils/devanagariToHinglish';
import useSpeech from './useSpeech';
import { markTaskIdAsCreated, broadcastTaskCreated, broadcastTaskUpdated, invalidateTaskManagementCache } from './useTaskRealtime';
import { AI_ENDPOINTS } from '../constants/aiEndpoints';
import {
    candidateId,
    mapTaskAgentError,
    isRefusalOrEditIntent,
    hasFieldChangeIntent,
    isConfirmationIntent,
    isFillerOnlyTranscript,
    canAcceptConfirm,
    resolveConfirmPayload,
    shouldAutoListenAfterTurn,
    createTtsWatchdog,
    validateAttachmentFile,
    buildTaskFormDataEntries,
    isPrivilegedRoleUser,
    generateCsvTemplate,
    downloadCsvFile,
    getRoleAwareGreeting,
    getRoleAwareGreetingHindi,
    filterWelcomeButtonsByPermissions,
    detectMessageLanguage,
    isChitChatOrGreeting,
    isOutOfScopeQuery,
    WELCOME_MENU_BUTTONS,
    WELCOME_GREETING_TEXT,
    WELCOME_GREETING_HINDI,
    cleanForSpeech,
    resolveSpokenText,
    determineTurnSpeechAndMicAction,
    formatSpokenForTTS,
    buildParseRequestBody,
    MAX_FILES,
    MAX_FILE_SIZE_BYTES,
    ALLOWED_EXTS,
    applyBulkTaskEdit,
    isBulkTaskAddIntent,
    addNewTaskToBulk,
    isBulkTaskDeleteIntent,
    removeTaskFromBulk,
} from './taskAgentPureLogic';

const axios = axiosInstance;

const EXPLICIT_CREATE_PHRASE_RX = /^(?:(?:haan|ha|yes|हाँ|हां|ji)\s+)?(?:(?:create|add|save|daal)\s*(?:it|this|now|task|k(?:ar|r)\s*do|k(?:ar|r)do|karo)?(?:\s+isko)?|task\s+(?:create|add)\s+k(?:ar|r)\s*do|submit(?:\s+task)?|confirm(?:\s+and\s+create)?|b(?:an|n)a\s*do(?:\s+isko)?|b(?:an|n)ado|banao|k(?:ar|r)\s*do(?:\s+isko)?|k(?:ar|r)do|टास्क\s*बना\s*दो|क्रिएट\s*कर\s*दो)[\s!.,?।]*$/iu;
const ACK_OR_PAUSE_ONLY_RX = /^(?:(?:ok(?:ay|ey|e)?|kk?|yes|yep|yeah|haan(?:\s+ji)?|hanji|ji|acha|achha|theek\s*(?:hai|h)?|thik\s*(?:hai|h)?|sahi\s*(?:hai|h)?|alright|all\s*right|fine|sure|hmm+|hm+)\s*[,.]?\s*)?(?:wait(?:\s+a\s+(?:sec(?:ond)?|min(?:ute)?|moment|bit))?|hold\s+on|just\s+a\s+(?:sec(?:ond)?|min(?:ute)?|moment)|(?:one|1|ek)\s+(?:sec(?:ond)?|min(?:ute)?)|ruko(?:\s+(?:zara|thoda))?|thoda\s+ruko|zara\s+ruko|wait\s+karo)?[\s!.,?।]*$/iu;

const isExplicitCreatePhrase = (text) => Boolean(text && EXPLICIT_CREATE_PHRASE_RX.test(String(text).trim()));
const isAckOrPauseOnly = (text) => Boolean(text && String(text).trim() && ACK_OR_PAUSE_ONLY_RX.test(String(text).trim()) && !isExplicitCreatePhrase(text));

let currentSessionUser = null;

const getUser = () => {
    if (currentSessionUser && (currentSessionUser._id || currentSessionUser.id || currentSessionUser.name)) {
        return currentSessionUser?.user || currentSessionUser;
    }
    try {
        const sessionRaw = accountStorage ? (accountStorage.getItem('user') || accountStorage.getItem('currentUser') || accountStorage.getItem('superAdmin')) : null;
        if (sessionRaw) {
            const parsed = JSON.parse(sessionRaw);
            const resolved = parsed?.user || parsed;
            if (resolved && (resolved._id || resolved.id || resolved.name)) return resolved;
        }
        const localRaw = typeof localStorage !== 'undefined' ? (localStorage.getItem('user') || localStorage.getItem('currentUser') || localStorage.getItem('superAdmin')) : null;
        if (localRaw) {
            const parsed = JSON.parse(localRaw);
            return parsed?.user || parsed || {};
        }
        return {};
    } catch {
        return {};
    }
};

const getSidebarConfig = () => {
    try {
        const raw = (accountStorage && accountStorage.getItem('sidebarConfig')) ||
            (typeof localStorage !== 'undefined' ? localStorage.getItem('sidebarConfig') : null) ||
            '{}';
        return JSON.parse(raw);
    } catch {
        return {};
    }
};

const getCompanyDetails = () => {
    try {
        const raw = (accountStorage && accountStorage.getItem('companyDetails')) ||
            (accountStorage && accountStorage.getItem('company')) ||
            (typeof localStorage !== 'undefined' ? (localStorage.getItem('companyDetails') || localStorage.getItem('company')) : null) ||
            '{}';
        return JSON.parse(raw);
    } catch {
        return {};
    }
};

const getStoredPagePermissions = () => {
    try {
        const perms = [];
        const user = getUser();
        const userData = user?.user || user;
        const currentUserId = String(userData?._id || userData?.id || '');

        for (let i = 0; i < sessionStorage.length; i++) {
            const k = sessionStorage.key(i);
            if (k && k.startsWith('ciis-page-permission-catalog:')) {
                const item = JSON.parse(sessionStorage.getItem(k) || '{}');
                const val = item?.value;
                if (val) {
                    const accessList = Array.isArray(val.accessPages) ? val.accessPages : [];
                    accessList.forEach(p => {
                        const hasDirectAccess = p && (
                            p.hasAccess === true ||
                            (currentUserId && (
                                (Array.isArray(p.viewUsers) && p.viewUsers.map(u => String(u?._id || u?.id || u)).includes(currentUserId)) ||
                                (Array.isArray(p.editUsers) && p.editUsers.map(u => String(u?._id || u?.id || u)).includes(currentUserId)) ||
                                (Array.isArray(p.userAccessScopes) && p.userAccessScopes.some(s => String(s?.user?._id || s?.user?.id || s?.user) === currentUserId))
                            ))
                        );
                        if (hasDirectAccess) {
                            if (p.path) perms.push(p.path);
                            if (p.key || p.pageKey) perms.push(p.key || p.pageKey);
                            if (p.name) perms.push(p.name);
                        }
                    });
                    if (Array.isArray(val.pages)) {
                        val.pages.forEach(p => {
                            const hasDirectAccess = p && (
                                p.hasAccess === true ||
                                (currentUserId && (
                                    (Array.isArray(p.viewUsers) && p.viewUsers.map(u => String(u?._id || u?.id || u)).includes(currentUserId)) ||
                                    (Array.isArray(p.editUsers) && p.editUsers.map(u => String(u?._id || u?.id || u)).includes(currentUserId))
                                ))
                            );
                            if (hasDirectAccess) {
                                if (p.path) perms.push(p.path);
                                if (p.key || p.pageKey) perms.push(p.key || p.pageKey);
                                if (p.name) perms.push(p.name);
                            }
                        });
                    }
                }
            }
        }
        if (Array.isArray(userData?.allowedPages)) perms.push(...userData.allowedPages);
        if (Array.isArray(userData?.permissions)) perms.push(...userData.permissions);
        if (Array.isArray(userData?.pagePermissions)) perms.push(...userData.pagePermissions);
        return perms;
    } catch {
        return [];
    }
};

/**
 * useTaskAgentSession
 * 
 * Shared session hook extracted directly from AIChatDrawer.jsx.
 * Preserves exact original state order, turn mechanics, slot-filling refs,
 * assignee disambiguation, attachment handling, and realtime task creation.
 */
export default function useTaskAgentSession({
    open = false,
    onClose,
    startWithMic = false,
    variant = 'side', // 'side' | 'voice'
    user: propUser = null,
} = {}) {
    if (propUser && (propUser._id || propUser.id || propUser.name)) {
        currentSessionUser = propUser;
    }
    useEffect(() => {
        if (propUser && (propUser._id || propUser.id || propUser.name)) {
            currentSessionUser = propUser;
        }
    }, [propUser]);

    const [messages, setMessages] = useState([]);
    const messagesRef = useRef([]);
    messagesRef.current = messages;
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [creating, setCreating] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(null);
    const [result, setResult] = useState(null);
    // Voice mode must be explicitly enabled from the assistant header. Keeping
    // this false by default prevents background microphone capture on open.
    const [autoSpeak, setAutoSpeak] = useState(false);
    const autoSpeakRef = useRef(autoSpeak);
    useEffect(() => {
        autoSpeakRef.current = autoSpeak;
    }, [autoSpeak]);
    const [autoSendVoice, setAutoSendVoice] = useState(false);
    const [autoSendCountdown, setAutoSendCountdown] = useState(null);
    const [readyCountdown, setReadyCountdown] = useState(null);
    const [files, setFiles] = useState([]);
    const [voiceNoteBlob, setVoiceNoteBlob] = useState(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const [fileError, setFileError] = useState(null);
    const [highlightPaperclip, setHighlightPaperclip] = useState(false);
    const [liveTranscriptText, setLiveTranscriptText] = useState('');
    const [enHindiHint, setEnHindiHint] = useState(null);
    const [isAiDisabled, setIsAiDisabled] = useState(false);
    const [aiBlockCode, setAiBlockCode] = useState(null);
    const [tokenUsage, setTokenUsage] = useState(null);
    const refreshEntitlementRef = useRef(() => {});

    const draftRef = useRef(null);
    const resultRef = useRef(null);
    const sessionLangRef = useRef('en');
    const currentSessionIdRef = useRef(null);
    const lastCreatedTaskRef = useRef(null);
    const pendingSpreadsheetRef = useRef(null);
    const pendingBulkNewTaskRef = useRef(null);
    const bulkPreviewRef = useRef(null);
    const activeEntityContextRef = useRef({
        lastActiveType: null,
        lastProjectId: null,
        lastProjectName: null,
        lastClientId: null,
        lastClientName: null
    });
    const getLocalSessionsKey = useCallback(() => {
        const user = getUser();
        const uId = String(user?._id || user?.id || '').trim();
        const compId = String(user?.company?._id || user?.company || user?.companyId || 'platform').trim();
        return uId ? `ciis_ai_chat_sessions:${compId}:${uId}` : 'ciis_ai_chat_sessions';
    }, []);
    const readLocalChatSessions = useCallback(() => {
        try {
            if (typeof window === 'undefined') return [];
            const scopedKey = getLocalSessionsKey();
            const scopedRaw = window.localStorage.getItem(scopedKey);
            if (scopedRaw) {
                const parsed = JSON.parse(scopedRaw);
                return Array.isArray(parsed) ? parsed : [];
            }
            if (scopedKey !== 'ciis_ai_chat_sessions') {
                const legacyRaw = window.localStorage.getItem('ciis_ai_chat_sessions');
                if (legacyRaw) {
                    const parsed = JSON.parse(legacyRaw);
                    return Array.isArray(parsed) ? parsed : [];
                }
            }
            return [];
        } catch {
            return [];
        }
    }, [getLocalSessionsKey]);
    const writeLocalChatSessions = useCallback((list) => {
        try {
            if (typeof window === 'undefined') return;
            window.localStorage.setItem(getLocalSessionsKey(), JSON.stringify(list));
        } catch { }
    }, [getLocalSessionsKey]);
    const [chatSessions, setChatSessions] = useState(() => readLocalChatSessions());
    const syncTimersRef = useRef(new Map());
    const syncedSignatureRef = useRef(new Map());
    const deletedSessionIdsRef = useRef(new Set());
    const idRef = useRef(0);
    const listRef = useRef(null);
    const inputRef = useRef(null);
    const fileInputRef = useRef(null);
    const sendRef = useRef(null);
    const autoSendIntervalRef = useRef(null);
    const countdownTargetRef = useRef(null);
    const readyCountdownIntervalRef = useRef(null);
    const confirmHandlerRef = useRef(null);
    const isCreatingRef = useRef(false);
    const inputSourceRef = useRef('typed'); // 'voice' | 'typed'
    // Session-level mic mode state: 'voice' once spoken or tapped, 'typed' when keyboard text sent or muted
    const micModeRef = useRef(variant === 'voice' || startWithMic ? 'voice' : 'typed');
    const spokenMessageIdsRef = useRef(new Set());
    const isTypingRef = useRef(false);
    const [micSkipReason, setMicSkipReason] = useState(null);
    const micSkipReasonRef = useRef(null);
    const pendingStartRef = useRef(false);
    const isEditingRef = useRef(false);
    const isEditingBulkRef = useRef(false);

    const cancelAutoSend = useCallback(() => {
        if (autoSendIntervalRef.current) {
            clearInterval(autoSendIntervalRef.current);
            autoSendIntervalRef.current = null;
        }
        setAutoSendCountdown(null);
    }, []);

    const cancelReadyCountdown = useCallback(() => {
        if (readyCountdownIntervalRef.current) {
            clearInterval(readyCountdownIntervalRef.current);
            readyCountdownIntervalRef.current = null;
        }
        setReadyCountdown(null);
    }, []);

    const pushMsg = useCallback((role, text, extra = {}) => {
        idRef.current += 1;
        const newId = idRef.current;
        const normalizedExtra = {
            ...extra,
            timestamp: extra.timestamp || Date.now(),
        };
        if (role === 'assistant' && !normalizedExtra.execution) {
            normalizedExtra.execution = {
                executionSource: 'code',
                llmUsed: false,
                llmCalls: 0,
                totalTokens: 0,
                phases: [normalizedExtra.isError ? 'local_guard' : 'local_code'],
            };
        }
        setMessages((m) => {
            const next = [...m, { id: newId, role, text, ...normalizedExtra }];
            messagesRef.current = next;
            return next;
        });
        return newId;
    }, []);

    const handleFinalTranscriptRef = useRef(null);

    const {
        engine,
        setEngine,
        lang,
        setLang,
        sttSupported,
        ttsSupported,
        listening,
        listeningRef,
        isTranscribing,
        isSpeaking,
        isSpeakingRef,
        isPaused,
        setIsPaused,
        interim,
        audioLevel,
        durationSeconds,
        error: speechError,
        setError: setSpeechError,
        notice: speechNotice,
        setNotice,
        start,
        stop,
        speak: rawSpeak,
        cancelSpeech,
        recordingVoiceNote,
        startVoiceNoteRecording,
        stopVoiceNoteRecording,
        sttUploadCount,
        resetSttUploadCount,
        vadStats,
        userMuted,
        userMutedRef,
        setUserMuted,
        clearUserMute,
        micPermission,
        micPermissionRef,
        setMicPermission,
        lastTranscriptDiag,
        updateTranscriptDiag,
        voiceInfo,
        allVoices,
        speakDiag,
        setSpeakDiag,
    } = useSpeech({
        defaultEngine: 'whisper',
        defaultLang: 'auto', // Default to Auto so both English and Hinglish work automatically; users can still toggle HI or EN.
        enableChunking: false,
        maxSttUploads: 12,
        onFinalTranscript: (text) => handleFinalTranscriptRef.current?.(text),
        onInactivityPrompt: () => {
            if (autoSpeak) {
                rawSpeak('मैं सुन रहा हूँ, बोलिये', 'Main sun raha hoon, boliye', () => {
                    (ensureListeningRef.current || ensureListening)();
                });
            }
        },
        onInactivityPause: () => {
            // Orb transitions to PAUSED state
        },
    });

    // Formats any spoken speech phonetically (e.g. "CIIS AI" -> "C I I S A I") so TTS never mispronounces it
    const speak = useCallback((speechText, fallbackText, onEnd) => {
        const fmtSpeech = formatSpokenForTTS(speechText);
        const fmtFallback = formatSpokenForTTS(fallbackText);
        rawSpeak(fmtSpeech, fmtFallback, onEnd);
    }, [rawSpeak]);

    // Auto-dismiss mic error notices after 5 seconds
    useEffect(() => {
        if (speechError) {
            const t = setTimeout(() => setSpeechError?.(null), 5000);
            return () => clearTimeout(t);
        }
    }, [speechError, setSpeechError]);

    const resetFlow = useCallback(() => {
        draftRef.current = null;
        resultRef.current = null;
        bulkPreviewRef.current = null;
        isCreatingRef.current = false;
        isEditingBulkRef.current = false;
        pendingSpreadsheetRef.current = null;
        pendingBulkNewTaskRef.current = null;
        setCreating(false);
        setLoading(false);
        setResult(null);
        setFiles([]);
        setVoiceNoteBlob(null);
        setUploadProgress(null);
        setFileError(null);
        setHighlightPaperclip(false);
        setLiveTranscriptText('');
        setEnHindiHint(null);
        cancelAutoSend();
        cancelReadyCountdown();
    }, [cancelAutoSend, cancelReadyCountdown]);

    const sessionSignature = (session) => `${Number(session?.timestamp || 0)}:${Array.isArray(session?.messages) ? session.messages.length : 0}:${session?.status || session?.result?.status || ''}`;

    const mergeSessionLists = useCallback((localList = [], remoteList = []) => {
        const byId = new Map();
        const addSession = (session) => {
            if (!session?.id || !Array.isArray(session.messages) || deletedSessionIdsRef.current.has(session.id)) return;
            const prev = byId.get(session.id);
            if (!prev) {
                byId.set(session.id, session);
                return;
            }
            const prevTs = Number(prev.timestamp || 0);
            const nextTs = Number(session.timestamp || 0);
            const prevLen = prev.messages.length;
            const nextLen = session.messages.length;
            if (nextTs > prevTs || (nextTs === prevTs && nextLen >= prevLen)) {
                byId.set(session.id, session);
            }
        };
        (localList || []).forEach(addSession);
        (remoteList || []).forEach(addSession);
        return [...byId.values()]
            .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
            .slice(0, 30);
    }, []);

    const pushSessionToBackend = useCallback(async (sessionData) => {
        try {
            if (!sessionData?.id || !Array.isArray(sessionData.messages)) return;
            if (!sessionData.messages.some(m => m.role === 'user')) return;
            if (deletedSessionIdsRef.current.has(sessionData.id)) return;
            const sig = sessionSignature(sessionData);
            if (syncedSignatureRef.current.get(sessionData.id) === sig) return;
            const res = await axios.put(
                `${AI_ENDPOINTS.TASK_AGENT_SESSIONS}/${encodeURIComponent(sessionData.id)}`,
                sessionData,
                { noCache: true, _skipErrorNotify: true }
            );
            if (res?.data?.success) {
                syncedSignatureRef.current.set(sessionData.id, sig);
                if (res?.data?.tokenUsage) {
                    setTokenUsage(res.data.tokenUsage);
                }
            }
        } catch { }
    }, []);

    const scheduleSessionSync = useCallback((sessionData) => {
        if (!sessionData?.id) return;
        const timers = syncTimersRef.current;
        const existingTimer = timers.get(sessionData.id);
        if (existingTimer) clearTimeout(existingTimer);
        timers.set(sessionData.id, setTimeout(() => {
            timers.delete(sessionData.id);
            void pushSessionToBackend(sessionData);
        }, 600));
    }, [pushSessionToBackend]);

    const refreshChatSessions = useCallback(async () => {
        try {
            const user = getUser();
            if (!user?._id && !user?.id) return;
            const res = await axios.get(AI_ENDPOINTS.TASK_AGENT_SESSIONS, {
                noCache: true,
                _skipRequestCache: true,
                _skipErrorNotify: true,
            });
            const remoteSessions = Array.isArray(res?.data?.sessions) ? res.data.sessions : [];
            if (res?.data?.tokenUsage) {
                setTokenUsage(res.data.tokenUsage);
            }
            const remoteMap = new Map(remoteSessions.map(s => [s.id, s]));
            remoteSessions.forEach(s => {
                if (s?.id) syncedSignatureRef.current.set(s.id, sessionSignature(s));
            });
            const localNow = readLocalChatSessions();
            const merged = mergeSessionLists(localNow, remoteSessions);
            setChatSessions(merged);
            writeLocalChatSessions(merged);

            // Push any local-only or newer local sessions to the backend so mobile gets them too.
            for (const localSession of localNow) {
                if (!localSession?.id || deletedSessionIdsRef.current.has(localSession.id)) continue;
                const remoteMatch = remoteMap.get(localSession.id);
                if (!remoteMatch || Number(localSession.timestamp || 0) > Number(remoteMatch.timestamp || 0)) {
                    void pushSessionToBackend(localSession);
                }
            }
        } catch { }
    }, [mergeSessionLists, pushSessionToBackend, readLocalChatSessions, writeLocalChatSessions]);

    useEffect(() => {
        if (open) {
            void refreshChatSessions();
        }
    }, [open, refreshChatSessions]);

    useEffect(() => () => {
        syncTimersRef.current.forEach(timer => clearTimeout(timer));
        syncTimersRef.current.clear();
    }, []);

    const persistSession = useCallback((latestMsgs, latestDraft, latestResult) => {
        try {
            if (typeof window === 'undefined') return;
            const msgsList = Array.isArray(latestMsgs) ? latestMsgs : [];
            const userMsg = msgsList.find(m => m.role === 'user');
            if (!userMsg) return;

            let sId = currentSessionIdRef.current;
            if (!sId) {
                sId = 'session_' + Date.now();
                currentSessionIdRef.current = sId;
            }
            deletedSessionIdsRef.current.delete(sId);

            const title = String(userMsg.text || 'Conversation').slice(0, 60);
            const lastMsg = msgsList[msgsList.length - 1];
            const existingSession = readLocalChatSessions().find(s => s.id === sId);
            const existingLastMsg = existingSession?.messages?.[existingSession.messages.length - 1];
            const unchangedContent = Boolean(
                existingSession &&
                existingSession.messages.length === msgsList.length &&
                existingLastMsg?.id === lastMsg?.id &&
                existingLastMsg?.text === lastMsg?.text &&
                (existingSession.status || existingSession.result?.status || 'open') === (latestResult?.status || 'open')
            );
            const sessionData = {
                id: sId,
                title,
                timestamp: unchangedContent ? Number(existingSession.timestamp || Date.now()) : Date.now(),
                messages: msgsList,
                draft: latestDraft,
                result: latestResult,
                payload: latestResult?.payload || null,
                status: latestResult?.status || 'open',
                language: sessionLangRef.current || 'en',
                entityContext: activeEntityContextRef.current || null,
                lastCreatedTask: lastCreatedTaskRef.current,
            };

            setChatSessions(prev => {
                const filtered = prev.filter(s => s.id !== sId);
                const next = [sessionData, ...filtered].slice(0, 30);
                writeLocalChatSessions(next);
                return next;
            });
            if (!unchangedContent) {
                scheduleSessionSync(sessionData);
            }
        } catch { }
    }, [readLocalChatSessions, scheduleSessionSync, writeLocalChatSessions]);

    // Ensure all conversations (including CSV bulk operations, edits & chip clicks) are persistently saved to History
    useEffect(() => {
        if (!messages || messages.length === 0) return;
        persistSession(messages, draftRef.current, resultRef.current);
    }, [messages, persistSession]);

    const startNewChat = useCallback(() => {
        resetFlow();
        currentSessionIdRef.current = null;
        lastCreatedTaskRef.current = null;
        sessionLangRef.current = 'en';
        const user = getUser();
        const isPrivileged = isPrivilegedRoleUser(user);
        const isAccessDisabled = !isPrivileged && user?.aiConfig && user?.aiConfig?.enabled === false;
        if (isAccessDisabled) {
            const disabledMsg = "You don't have access to use CIIS AI. Please contact your company administrator.";
            setMessages([{ role: 'assistant', text: disabledMsg, id: 'msg_' + Date.now(), isError: true }]);
            setResult({
                status: 'blocked',
                field: 'blocked',
                reply: disabledMsg,
                speech: disabledMsg,
                speakText: disabledMsg,
                chips: [],
                draft: null,
            });
            setIsAiDisabled(true);
            return;
        }
        const sidebarConfig = getSidebarConfig();
        const welcomeText = getRoleAwareGreeting(user, new Date(), 'en');
        const allowed = filterWelcomeButtonsByPermissions(user, { sidebarConfig, pagePermissions: getStoredPagePermissions(), companyDetails: getCompanyDetails(), language: 'en' });
        setMessages([{
            role: 'assistant',
            text: welcomeText,
            id: 'msg_' + Date.now(),
            timestamp: Date.now(),
            execution: { executionSource: 'code', llmUsed: false, llmCalls: 0, totalTokens: 0, phases: ['local_code'] },
        }]);
        setResult({
            status: 'open',
            field: 'welcome',
            reply: welcomeText,
            speech: welcomeText,
            speakText: welcomeText,
            chips: allowed,
            draft: null,
        });
        void refreshEntitlementRef.current?.();
    }, [resetFlow]);

    const loadChatSession = useCallback((session) => {
        if (!session) return;
        currentSessionIdRef.current = session.id;
        lastCreatedTaskRef.current = session.lastCreatedTask || null;
        if (session.language) sessionLangRef.current = session.language;
        if (session.entityContext) activeEntityContextRef.current = session.entityContext;
        if (Array.isArray(session.messages)) {
            setMessages(session.messages);
        }
        draftRef.current = session.draft || null;
        const resolvedResult = session.result || (session.payload || session.status ? {
            status: session.status || 'open',
            draft: session.draft || null,
            payload: session.payload || null,
        } : null);
        resultRef.current = resolvedResult;
        setResult(resolvedResult);
        void refreshEntitlementRef.current?.();
    }, []);

    const deleteChatSession = useCallback((sessionId) => {
        if (!sessionId) return;
        deletedSessionIdsRef.current.add(sessionId);
        const existingTimer = syncTimersRef.current.get(sessionId);
        if (existingTimer) {
            clearTimeout(existingTimer);
            syncTimersRef.current.delete(sessionId);
        }
        syncedSignatureRef.current.delete(sessionId);
        setChatSessions(prev => {
            const next = prev.filter(s => s.id !== sessionId);
            writeLocalChatSessions(next);
            return next;
        });
        axios.delete(`${AI_ENDPOINTS.TASK_AGENT_SESSIONS}/${encodeURIComponent(sessionId)}`, {
            _skipErrorNotify: true,
        }).catch(() => {});
        if (currentSessionIdRef.current === sessionId) {
            startNewChat();
        }
    }, [startNewChat, writeLocalChatSessions]);

    // Unified mic restart function after every agent message ends
    const ensureListening = useCallback((attempt = 0) => {
        // 1. Speaker toggle
        if (!autoSpeak) {
            setMicSkipReason('speaker off');
            micSkipReasonRef.current = 'speaker off';
            return;
        }

        // 2. Awaiting an answer check
        const currentStatus = resultRef.current?.status || result?.status;
        const isSessionFinished = isCreatingRef.current || currentStatus === 'created' || currentStatus === 'cancelled';
        if (isSessionFinished) {
            setMicSkipReason('session complete');
            micSkipReasonRef.current = 'session complete';
            return;
        }

        // At greeting/start, status is null/undefined or messages <= 1 (agent just greeted)
        const isAwaiting = !currentStatus || ['needs_input', 'needs_disambiguation', 'ready', 'open', 'idle'].includes(currentStatus);
        if (!isAwaiting) {
            setMicSkipReason('not awaiting answer');
            micSkipReasonRef.current = 'not awaiting answer';
            return;
        }

        // 3. User muted in current window
        if (userMutedRef.current || userMuted) {
            setMicSkipReason('muted');
            micSkipReasonRef.current = 'muted';
            return;
        }

        // 4. Typing in composer
        const isTypingNow = Boolean(isTypingRef.current || inputRef.current?.value?.trim()?.length > 0);
        if (isTypingNow) {
            setMicSkipReason('typing');
            micSkipReasonRef.current = 'typing';
            return;
        }

        // 5. Already listening
        if (listeningRef ? listeningRef.current : listening) {
            setMicSkipReason('already listening');
            micSkipReasonRef.current = 'already listening';
            return;
        }

        // 6. Permission check: block ONLY when permission is explicitly 'denied'!
        if (micPermissionRef?.current === 'denied' || micPermission === 'denied' || speechError === 'not-allowed') {
            setMicSkipReason('permission');
            micSkipReasonRef.current = 'permission';
            return;
        }

        // 7. Agent speaking check: only delay if active utterance is actually queued, otherwise cancel speech & start
        const isActivelySpeaking = Boolean(
            (isSpeakingRef ? isSpeakingRef.current : isSpeaking) &&
            typeof window !== 'undefined' &&
            window.speechSynthesis?.speaking &&
            window.__ciisCurrentUtterance
        );
        if (isActivelySpeaking) {
            setTimeout(() => ensureListening(attempt + 1), 300);
            return;
        }

        // Force-clear stale speaking flags before starting mic
        cancelSpeech();
        if (typeof window !== 'undefined') {
            window.__ciisVoiceSpeaking = false;
            window.__ciisCurrentUtterance = null;
        }

        pendingStartRef.current = true;
        try {
            const startProm = start({ force: true });
            if (startProm && typeof startProm.catch === 'function') {
                startProm.then(() => {
                    pendingStartRef.current = false;
                }).catch((err) => {
                    pendingStartRef.current = false;
                    if (attempt < 2) {
                        setTimeout(() => ensureListening(attempt + 1), 300);
                    } else {
                        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
                            setMicPermission?.('denied');
                            if (micPermissionRef) micPermissionRef.current = 'denied';
                        }
                        const r = (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') ? 'permission' : 'start failed';
                        setMicSkipReason(r);
                        micSkipReasonRef.current = r;
                    }
                });
            } else {
                pendingStartRef.current = false;
            }
            setMicSkipReason(null);
            micSkipReasonRef.current = null;
        } catch (err) {
            pendingStartRef.current = false;
            if (attempt < 2) {
                setTimeout(() => ensureListening(attempt + 1), 300);
            } else {
                setMicSkipReason('start failed');
                micSkipReasonRef.current = 'start failed';
            }
        }
    }, [autoSpeak, result?.status, userMuted, listening, speechError, cancelSpeech, start, isSpeaking]);

    const ensureListeningRef = useRef(null);
    ensureListeningRef.current = ensureListening;

    // Send Turn to Backend Task Agent
    const sendTurn = useCallback(
        async ({ text = '', action, pick, draftPatch, display, source }) => {
            if (isAiDisabled) return;
            const currentUserNow = getUser();
            if (!isPrivilegedRoleUser(currentUserNow) && currentUserNow?.aiConfig && currentUserNow?.aiConfig?.enabled === false) {
                const disabledMsg = "You don't have access to use CIIS AI. Please contact your company administrator.";
                pushMsg('assistant', disabledMsg, { isError: true });
                setResult({
                    status: 'blocked',
                    field: 'blocked',
                    reply: disabledMsg,
                    speech: disabledMsg,
                    speakText: disabledMsg,
                    chips: [],
                    draft: null,
                });
                setIsAiDisabled(true);
                return;
            }
            cancelAutoSend();
            cancelReadyCountdown();
            // Sending a message (typed, chip, voice) clears mute from the previous window (Requirement 1)
            clearUserMute();
            isTypingRef.current = false;

            const turnSource = source || inputSourceRef.current || 'typed';
            inputSourceRef.current = 'typed';

            const normalizedText = transliterateDevanagariToHinglish(String(text || ''));
            const shownRaw = display !== undefined ? transliterateDevanagariToHinglish(String(display)) : normalizedText;
            const shown = shownRaw;
            if (!normalizedText.trim() && !action && !pick) return;
            if (shown) {
                pushMsg('user', shown);
                setLiveTranscriptText(shown);
            }

            if (text && /(?:remove|delete|clear|hatao|hata\s*do)\s*(?:attachment|file|photo|image)|(?:attachment|file|photo|image)\s*(?:hatao|hata\s*do|remove|delete|clear)/i.test(text)) {
                setFiles([]);
            }

            setInput('');
            if (inputRef.current) {
                inputRef.current.value = '';
            }
            setLoading(true);
            cancelSpeech();
            stop('turn-send');

            // Handle Bulk Tasks Review mode (Edit / Create / Cancel / Clarify)
            const currentBulkPreview = bulkPreviewRef.current || resultRef.current?.bulkPreview || result?.bulkPreview;
            if (currentBulkPreview && text && !action && !pick) {
                const lowerText = text.toLowerCase().trim();
                const userLang = detectMessageLanguage(text, sessionLangRef.current || 'en');
                sessionLangRef.current = userLang;
                const isEn = userLang === 'en';

                // 1. Cancel bulk tasks
                if (/^(?:cancel|rehne\s*do|chhod\s*do|nahi|nahin|band\s*karo|stop)\b/i.test(lowerText) && !lowerText.includes('edit') && !isBulkTaskDeleteIntent(text)) {
                    setLoading(false);
                    handleCancel();
                    return;
                }

                // 2. Create / Confirm bulk tasks
                if (isConfirmationIntent(lowerText) || /^(?:create|bana\s*do|haan\s*bana\s*do|yes|confirm|proceed|theek\s*hai|ok|kar\s*do)\b/i.test(lowerText)) {
                    setLoading(false);
                    handleChip({
                        action: {
                            type: 'bulk_create_confirm',
                            tasks: currentBulkPreview.validTasks,
                            taskType: currentBulkPreview.taskType,
                            lang: userLang,
                        }
                    });
                    return;
                }

                // 3. User says edit without specifics
                if (isRefusalOrEditIntent(lowerText) && !hasFieldChangeIntent(lowerText) && !/(?:title|date|due|prio|priority|time|desc|assign|row|task\s*#?\d+)/i.test(lowerText)) {
                    setLoading(false);
                    handleChip({ action: { type: 'edit_bulk_tasks', lang: userLang } });
                    return;
                }

                // 3b. Handle missing field response for pending bulk new task (e.g. description or assignee)
                if (pendingBulkNewTaskRef.current) {
                    setLoading(false);
                    const pending = pendingBulkNewTaskRef.current;
                    if (pending.missingField === 'assignee') {
                        const rawAssignee = text.trim()
                            .replace(/^(?:assignee|assign\s*to|kisko|naam|name)\s*(?:is|ko|ka|:|=)?\s*/i, '')
                            .replace(/\s+(?:ko|ka|to)$/i, '')
                            .trim();
                        const updatedPartial = {
                            ...pending.partialTask,
                            assignee: { name: rawAssignee },
                        };
                        if (!updatedPartial.description) {
                            pendingBulkNewTaskRef.current = {
                                partialTask: updatedPartial,
                                missingField: 'description',
                                title: pending.title,
                            };
                            const promptDesc = isEn
                                ? `Got it, assigned to **"${rawAssignee}"**. Now please provide the **description** for "${pending.title}" (Description is mandatory):`
                                : `Theek hai, **"${rawAssignee}"** ko assign kar diya gaya hai. Ab kripya "${pending.title}" ka **description** (vivran) batayein (description zaroori hai):`;
                            const msgId = pushMsg('assistant', promptDesc);
                            const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                            if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                                spokenMessageIdsRef.current.add(msgId);
                                cancelSpeech();
                                speak(cleanForSpeech(promptDesc), cleanForSpeech(promptDesc));
                            }
                            inputRef.current?.focus();
                            return;
                        } else {
                            const newTask = updatedPartial;
                            pendingBulkNewTaskRef.current = null;
                            const updatedValidTasks = [...(currentBulkPreview.validTasks || []), newTask];
                            const confirmAddMsg = isEn
                                ? `Task **"${newTask.title}"** has been added successfully!`
                                : `Naya task **"${newTask.title}"** successfully add ho gaya hai!`;
                            const fullReply = isEn
                                ? `${confirmAddMsg}\n\nI have updated the review card below (${updatedValidTasks.length} tasks total). Please check:`
                                : `${confirmAddMsg}\n\nMaine task review card update kar diya hai (Total ${updatedValidTasks.length} tasks). Niche check karein:`;
                            const speechReply = isEn
                                ? `${confirmAddMsg} I have updated the task review card.`
                                : `${confirmAddMsg} Maine task review card update kar diya hai.`;
                            const updatedBulkPreview = {
                                ...currentBulkPreview,
                                totalRows: updatedValidTasks.length,
                                validTasks: updatedValidTasks,
                                validCount: updatedValidTasks.length,
                            };
                            const msgId = pushMsg('assistant', fullReply, { bulkPreview: updatedBulkPreview });
                            const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                            if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                                spokenMessageIdsRef.current.add(msgId);
                                cancelSpeech();
                                speak(cleanForSpeech(speechReply), cleanForSpeech(fullReply));
                            }
                            bulkPreviewRef.current = updatedBulkPreview;
                            const nextRes = {
                                status: 'bulk_preview',
                                field: 'bulk_preview',
                                reply: fullReply,
                                speech: speechReply,
                                speakText: fullReply,
                                chips: [],
                                draft: {
                                    intent: currentBulkPreview.taskType === 'assigned' ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                                    bulkData: { ...currentBulkPreview, validTasks: updatedValidTasks },
                                },
                                bulkPreview: updatedBulkPreview,
                            };
                            resultRef.current = nextRes;
                            setResult(nextRes);
                            return;
                        }
                    } else if (pending.missingField === 'description') {
                        const rawDesc = text.trim()
                            .replace(/^(?:description|desc|vivran|detail)\s*(?:is|ko|ka|:|=)?\s*/i, '')
                            .trim();
                        const newTask = {
                            ...pending.partialTask,
                            description: rawDesc,
                        };
                        pendingBulkNewTaskRef.current = null;
                        const updatedValidTasks = [...(currentBulkPreview.validTasks || []), newTask];
                        const confirmAddMsg = isEn
                            ? `Task **"${newTask.title}"** has been added successfully!`
                            : `Naya task **"${newTask.title}"** successfully add ho gaya hai!`;
                        const fullReply = isEn
                            ? `${confirmAddMsg}\n\nI have updated the review card below (${updatedValidTasks.length} tasks total). Please check:`
                            : `${confirmAddMsg}\n\nMaine task review card update kar diya hai (Total ${updatedValidTasks.length} tasks). Niche check karein:`;
                        const speechReply = isEn
                            ? `${confirmAddMsg} I have updated the task review card.`
                            : `${confirmAddMsg} Maine task review card update kar diya hai.`;
                        const updatedBulkPreview = {
                            ...currentBulkPreview,
                            totalRows: updatedValidTasks.length,
                            validTasks: updatedValidTasks,
                            validCount: updatedValidTasks.length,
                        };
                        const msgId = pushMsg('assistant', fullReply, { bulkPreview: updatedBulkPreview });
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(speechReply), cleanForSpeech(fullReply));
                        }
                        bulkPreviewRef.current = updatedBulkPreview;
                        const nextRes = {
                            status: 'bulk_preview',
                            field: 'bulk_preview',
                            reply: fullReply,
                            speech: speechReply,
                            speakText: fullReply,
                            chips: [],
                            draft: {
                                intent: currentBulkPreview.taskType === 'assigned' ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                                bulkData: { ...currentBulkPreview, validTasks: updatedValidTasks },
                            },
                            bulkPreview: updatedBulkPreview,
                        };
                        resultRef.current = nextRes;
                        setResult(nextRes);
                        return;
                    }
                }

                // 4. Try removing a task from bulk review
                if (isBulkTaskDeleteIntent(text)) {
                    setLoading(false);
                    isEditingBulkRef.current = false;
                    const delRes = removeTaskFromBulk(currentBulkPreview.validTasks, text);
                    if (delRes.success) {
                        if (delRes.isEmpty) {
                            handleCancel();
                            return;
                        }

                        const updatedValidTasks = delRes.tasks;
                        const confirmDelMsg = isEn
                            ? `Task **${delRes.targetLabel}** has been removed successfully!`
                            : `Task **${delRes.targetLabel}** successfully remove kar diya gaya hai!`;

                        const fullReply = isEn
                            ? `${confirmDelMsg}\n\nI have updated the review card below (${updatedValidTasks.length} task(s) remaining). Please check:`
                            : `${confirmDelMsg}\n\nMaine task review card update kar diya hai (Ab kul ${updatedValidTasks.length} task bache hain). Niche check karein:`;
                        const speechReply = isEn
                            ? `${confirmDelMsg} ${updatedValidTasks.length} task(s) remaining.`
                            : `${confirmDelMsg} Ab kul ${updatedValidTasks.length} task bache hain.`;

                        const updatedBulkPreview = {
                            ...currentBulkPreview,
                            totalRows: updatedValidTasks.length,
                            validTasks: updatedValidTasks,
                            validCount: updatedValidTasks.length,
                        };

                        const msgId = pushMsg('assistant', fullReply, { bulkPreview: updatedBulkPreview });
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(speechReply), cleanForSpeech(fullReply));
                        }

                        const updatedChips = [
                            {
                                label: `✓ Create Tasks (${updatedValidTasks.length} tasks)`,
                                action: { type: 'bulk_create_confirm', tasks: updatedValidTasks, taskType: currentBulkPreview.taskType, lang: userLang }
                            },
                            {
                                label: '✏️ Edit',
                                action: { type: 'edit_bulk_tasks', lang: userLang }
                            },
                            {
                                label: '❌ Cancel',
                                action: { type: 'cancel_bulk_tasks', lang: userLang }
                            }
                        ];

                        bulkPreviewRef.current = updatedBulkPreview;
                        const nextRes = {
                            status: 'bulk_preview',
                            field: 'bulk_preview',
                            reply: fullReply,
                            speech: speechReply,
                            speakText: fullReply,
                            chips: updatedChips,
                            draft: {
                                intent: currentBulkPreview.taskType === 'assigned' ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                                bulkData: { ...currentBulkPreview, validTasks: updatedValidTasks },
                            },
                            bulkPreview: updatedBulkPreview,
                        };
                        resultRef.current = nextRes;
                        setResult(nextRes);
                        return;
                    } else {
                        const failMsg = isEn
                            ? delRes.message || 'Could not determine which task or row to remove. Please specify like: "Row 2 delete kardo" or "Task 3 remove karo".'
                            : delRes.message || 'Kaunsa task ya row remove karna hai samajh nahi aaya. Kripya batayein, jaise: "Row 2 delete kardo" ya "Task 3 remove karo".';
                        const msgId = pushMsg('assistant', failMsg, { bulkPreview: currentBulkPreview });
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(failMsg), cleanForSpeech(failMsg));
                        }
                        inputRef.current?.focus();
                        return;
                    }
                }

                // 5. Try adding a new task to bulk review
                if (isBulkTaskAddIntent(text)) {
                    setLoading(false);
                    isEditingBulkRef.current = false;
                    const addRes = addNewTaskToBulk(currentBulkPreview.validTasks, text, currentBulkPreview.taskType);
                    if (addRes.success) {
                        const updatedValidTasks = addRes.tasks;
                        const newTask = addRes.newTask;
                        const confirmAddMsg = isEn
                            ? `Task **"${newTask.title}"** has been added successfully!`
                            : `Naya task **"${newTask.title}"** successfully add ho gaya hai!`;

                        const fullReply = isEn
                            ? `${confirmAddMsg}\n\nI have updated the review card below (${updatedValidTasks.length} tasks total). Please check:`
                            : `${confirmAddMsg}\n\nMaine task review card update kar diya hai (Total ${updatedValidTasks.length} tasks). Niche check karein:`;
                        const speechReply = isEn
                            ? `${confirmAddMsg} I have updated the task review card.`
                            : `${confirmAddMsg} Maine task review card update kar diya hai.`;

                        const updatedBulkPreview = {
                            ...currentBulkPreview,
                            totalRows: updatedValidTasks.length,
                            validTasks: updatedValidTasks,
                            validCount: updatedValidTasks.length,
                        };

                        const msgId = pushMsg('assistant', fullReply, { bulkPreview: updatedBulkPreview });
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(speechReply), cleanForSpeech(fullReply));
                        }

                        bulkPreviewRef.current = updatedBulkPreview;
                        const nextRes = {
                            status: 'bulk_preview',
                            field: 'bulk_preview',
                            reply: fullReply,
                            speech: speechReply,
                            speakText: fullReply,
                            chips: [],
                            draft: {
                                intent: currentBulkPreview.taskType === 'assigned' ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                                bulkData: { ...currentBulkPreview, validTasks: updatedValidTasks },
                            },
                            bulkPreview: updatedBulkPreview,
                        };
                        resultRef.current = nextRes;
                        setResult(nextRes);
                        return;
                    } else if (addRes.missingField === 'description') {
                        pendingBulkNewTaskRef.current = {
                            partialTask: addRes.partialTask,
                            missingField: 'description',
                            title: addRes.title,
                        };
                        const askMsg = isEn
                            ? `I have noted the new task **"${addRes.title}"**. Please provide its **description** (description is mandatory).`
                            : `Maine naya task **"${addRes.title}"** note kar liya hai. Kripya iska **description** (vivran) batayein (description zaroori hai).`;
                        const speechMsg = isEn
                            ? `Please provide a description for ${addRes.title}. Description is mandatory.`
                            : `कृपया ${addRes.title} का डिस्क्रिप्शन बताएं। डिस्क्रिप्शन जरूरी है।`;
                        const msgId = pushMsg('assistant', askMsg);
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(speechMsg), cleanForSpeech(askMsg));
                        }
                        inputRef.current?.focus();
                        return;
                    } else if (addRes.missingField === 'assignee') {
                        pendingBulkNewTaskRef.current = {
                            partialTask: addRes.partialTask,
                            missingField: 'assignee',
                            title: addRes.title,
                        };
                        const askMsg = isEn
                            ? `I have noted the new task **"${addRes.title}"**. Please specify who this task should be **assigned to**.`
                            : `Maine naya task **"${addRes.title}"** note kar liya hai. Kripya batayein yeh task **kise assign** karna hai?`;
                        const speechMsg = isEn
                            ? `Who should be assigned to ${addRes.title}?`
                            : `यह टास्क किसे असाइन करना है?`;
                        const msgId = pushMsg('assistant', askMsg);
                        const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                        if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                            spokenMessageIdsRef.current.add(msgId);
                            cancelSpeech();
                            speak(cleanForSpeech(speechMsg), cleanForSpeech(askMsg));
                        }
                        inputRef.current?.focus();
                        return;
                    }
                }

                // 5. Try applying bulk task edit to validTasks
                const editRes = applyBulkTaskEdit(currentBulkPreview.validTasks, text);
                if (editRes.success || editRes.modified) {
                    setLoading(false);
                    isEditingBulkRef.current = false;
                    const updatedValidTasks = editRes.tasks || editRes.updatedTasks;
                    const targetRow = editRes.targetRow || 1;
                    const updatedTask = updatedValidTasks[targetRow - 1] || updatedValidTasks[0];
                    const assigneeDisplayName = typeof updatedTask.assignee === 'object'
                        ? (updatedTask.assignee?.name || updatedTask.assignee?.email || updatedTask.assignee?.id)
                        : String(updatedTask.assignee || '');

                    let confirmEditMsg = isEn
                        ? `Row ${targetRow} successfully updated!`
                        : `Row ${targetRow} successfully update ho gayi hai!`;

                    const fieldsList = Array.isArray(editRes.updatedFields) ? editRes.updatedFields.join(', ') : '';
                    if (fieldsList) {
                        confirmEditMsg = isEn
                            ? `Row ${targetRow} updated: ${fieldsList}`
                            : `Row ${targetRow} update ho gayi hai: ${fieldsList}`;
                    }

                    const fullReply = isEn
                        ? `${confirmEditMsg}\n\nI have updated the review card below. Please check:`
                        : `${confirmEditMsg}\n\nMaine task review card update kar diya hai. Niche check karein:`;
                    const speechReply = isEn
                        ? `${confirmEditMsg} I have updated the task review card.`
                        : `${confirmEditMsg} Maine task review card update kar diya hai.`;

                    const updatedBulkPreview = {
                        ...currentBulkPreview,
                        validTasks: updatedValidTasks,
                        validCount: updatedValidTasks.length,
                    };

                    const msgId = pushMsg('assistant', fullReply, { bulkPreview: updatedBulkPreview });
                    const canSpeakTurn = Boolean(autoSpeakRef.current && (listeningRef.current || turnSource === 'voice') && !userMutedRef.current);
                    if (canSpeakTurn && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                        spokenMessageIdsRef.current.add(msgId);
                        cancelSpeech();
                        speak(cleanForSpeech(speechReply), cleanForSpeech(fullReply));
                    }

                    const updatedChips = [
                        {
                            label: isEn ? `✓ Create Tasks (${updatedValidTasks.length} tasks)` : `✓ Create Tasks (${updatedValidTasks.length} tasks)`,
                            action: { type: 'bulk_create_confirm', tasks: updatedValidTasks, taskType: currentBulkPreview.taskType, lang: userLang }
                        },
                        {
                            label: '✏️ Edit',
                            action: { type: 'edit_bulk_tasks', lang: userLang }
                        },
                        {
                            label: '❌ Cancel',
                            action: { type: 'cancel_bulk_tasks', lang: userLang }
                        }
                    ];

                    bulkPreviewRef.current = updatedBulkPreview;
                    const nextBulkResult = {
                        status: 'bulk_preview',
                        field: 'bulk_preview',
                        reply: fullReply,
                        speech: speechReply,
                        speakText: fullReply,
                        chips: updatedChips,
                        draft: {
                            intent: currentBulkPreview.taskType === 'assigned' ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                            bulkData: { ...currentBulkPreview, validTasks: updatedValidTasks },
                        },
                        bulkPreview: updatedBulkPreview,
                    };
                    resultRef.current = nextBulkResult;
                    setResult(nextBulkResult);
                    return;
                } else if (isEditingBulkRef.current) {
                    setLoading(false);
                    const clarifyMsg = isEn
                        ? 'I could not determine which row or field to update. Please specify like:\n• "Row 2 due date tomorrow"\n• "Task 1 title ABC"\n• "Row 3 high priority"\nOr add a task: "Add one more task, title XYZ..."'
                        : 'Main samajh nahi paayi ki kaunsi row ya field badalni hai. Kripya aise batayein:\n• "Row 2 ki due date kal kardo"\n• "Task 1 ka title ABC kardo"\n• "Row 3 ko high priority kardo"\nYa naya task jodein: "Ek aur task add karo, title XYZ..."';
                    pushMsg('assistant', clarifyMsg);
                    return;
                }
            }

            if (pendingSpreadsheetRef.current && text && !action && !pick) {
                const lowerText = text.toLowerCase().trim();
                if (/personal|self|apne\s*liye|mere\s*liye|apna/i.test(lowerText)) {
                    setLoading(false);
                    uploadAndParseSpreadsheet(pendingSpreadsheetRef.current, 'self');
                    return;
                }
                if (/assign|team|dusro|doosro|kisi\s*aur|dusre/i.test(lowerText)) {
                    setLoading(false);
                    uploadAndParseSpreadsheet(pendingSpreadsheetRef.current, 'assigned');
                    return;
                }
                if (/cancel|rehne\s*do|hata\s*do|chhod\s*do/i.test(lowerText)) {
                    setLoading(false);
                    pendingSpreadsheetRef.current = null;
                    pushMsg('assistant', 'Spreadsheet import cancel kar diya gaya hai.');
                    setResult(null);
                    return;
                }
            }

            // When ready to create, check if message is a field change, confirmation, or refusal
            const isEditing = isEditingRef.current || Boolean(resultRef.current?.draft?.awaitingEdit || draftRef.current?.awaitingEdit);
            const isReady = !isEditing && (readyCountdown !== null || resultRef.current?.status === 'ready' || result?.status === 'ready');
            if (isEditing) {
                if (isExplicitCreatePhrase(text)) {
                    isEditingRef.current = false;
                    setLoading(false);
                    if (!isCreatingRef.current) {
                        const currentDraft = resultRef.current?.draft || draftRef.current || result?.draft;
                        confirmHandlerRef.current?.(resolveConfirmPayload(null, resultRef.current?.payload || result?.payload, currentDraft));
                    }
                    return;
                }
                if (isAckOrPauseOnly(text)) {
                    isEditingRef.current = true;
                    setLoading(false);
                    const isEn = sessionLangRef.current === 'en';
                    const replyMsg = isEn
                        ? "Yes, please tell me what changes you want to make (e.g. title, priority, due date/time), or say 'Create task' / 'Create it' when ready."
                        : "Haan ji! Batayein kya changes karne hain (jaise title, priority, due date/time), ya task create karne ke liye 'Create task' / 'Create it' bolein.";
                    pushMsg('assistant', replyMsg);
                    return;
                }
                isEditingRef.current = false;
                // In edit mode with an actual edit instruction: fall through to backend parse to update draft!
            } else if (isReady && text && !action && !pick) {
                if (hasFieldChangeIntent(text)) {
                    // Field modification requested (e.g. "due time change karo 7 baaj kar 10 min ka karo")
                    // Fall through to backend parse so the draft is updated!
                } else if (isRefusalOrEditIntent(text)) {
                    isEditingRef.current = true;
                    setLoading(false);
                    const isEn = sessionLangRef.current === 'en';
                    const replyMsg = isEn ? 'Please tell me what changes you want to make, and I will update them.' : 'Ji batayein kya changes karne hain? Main kar dungi.';
                    const speechMsg = isEn ? 'Please tell me what changes you want to make.' : 'जी बताएं क्या बदलाव करने हैं? मैं कर दूंगी।';
                    const msgId = pushMsg('assistant', replyMsg);
                    const isTypingNow = Boolean(isTypingRef.current || inputRef.current?.value?.trim()?.length > 0);
                    const { shouldSpeak, micAction } = determineTurnSpeechAndMicAction({
                        inputSource: turnSource,
                        autoSpeak,
                        ttsSupported,
                        shouldListen: true,
                        isTyping: isTypingNow,
                    });
                    if (shouldSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                        spokenMessageIdsRef.current.add(msgId);
                        cancelSpeech();
                        const watchdog = createTtsWatchdog(() => {
                            cancelSpeech();
                            (ensureListeningRef.current || ensureListening)();
                        }, replyMsg.length);
                        speak(speechMsg, replyMsg, () => {
                            watchdog.cancel();
                            (ensureListeningRef.current || ensureListening)();
                        });
                    } else {
                        (ensureListeningRef.current || ensureListening)();
                    }
                    return;
                } else if (isAckOrPauseOnly(text) && !isExplicitCreatePhrase(text)) {
                    cancelReadyCountdown();
                    setLoading(false);
                    const isEn = sessionLangRef.current === 'en';
                    const replyMsg = isEn
                        ? "Yes, please click Create or say 'Create task' / 'Create it' to create, or tell me what you'd like to change."
                        : "Haan ji! Task create karne ke liye Create dabayein ya 'Create task' / 'Create it' bolein, ya batayein kya change karna hai.";
                    pushMsg('assistant', replyMsg);
                    return;
                } else if (isConfirmationIntent(text)) {
                    setLoading(false);
                    if (!isCreatingRef.current) {
                        const currentDraft = resultRef.current?.draft || draftRef.current || result?.draft;
                        confirmHandlerRef.current?.(resolveConfirmPayload(null, resultRef.current?.payload || result?.payload, currentDraft));
                    }
                    return;
                }
                // If user typed any modification or instruction, fall through to backend parse to update draft!
            }

            const baseDraft = draftRef.current;
            const draft = draftPatch ? { ...(baseDraft || {}), ...draftPatch } : baseDraft;

            const TURN_TIMEOUT_MS = 25000;
            const abortController = new AbortController();
            const timeoutId = setTimeout(() => {
                abortController.abort();
            }, TURN_TIMEOUT_MS);

            try {
                const currentUser = getUser();
                const currentSidebarConfig = getSidebarConfig();
                const allowedButtons = filterWelcomeButtonsByPermissions(currentUser, { sidebarConfig: currentSidebarConfig, pagePermissions: getStoredPagePermissions(), companyDetails: getCompanyDetails() });
                const allowedIntents = allowedButtons.map(b => b.action?.intent).filter(Boolean);

                const currentLanguage = sessionLangRef.current || 'en';
                const detectedLanguage = text ? detectMessageLanguage(text, currentLanguage) : currentLanguage;
                sessionLangRef.current = detectedLanguage;

                const enrichedDraft = {
                    ...(draft || {}),
                    ...(activeEntityContextRef.current?.lastActiveType ? activeEntityContextRef.current : {})
                };
                const history = (messagesRef.current || messages || []).slice(-10).map(m => ({
                    role: m.role === 'assistant' || m.sender === 'assistant' ? 'assistant' : 'user',
                    content: m.text || m.content || ''
                }));

                const requestPayload = buildParseRequestBody({
                    text,
                    action,
                    pick,
                    draft: enrichedDraft,
                    language: detectedLanguage,
                    allowedIntents,
                    history,
                    lastCreatedTask: lastCreatedTaskRef.current,
                });
                const { data } = await axiosInstance.post(
                    AI_ENDPOINTS.TASK_AGENT_PARSE,
                    requestPayload,
                    {
                        signal: abortController.signal,
                        timeout: TURN_TIMEOUT_MS,
                    }
                );

                const pendingToolName = String(enrichedDraft?.pendingToolCall?.name || '').toLowerCase();
                const agentCreatedTaskId = data?.status === 'created' && data?.taskUpdated
                    ? (data?.createdTask?._id || data?.createdTask?.id || data?.updatedTask?._id || data?.updatedTask?.id || data?.updatedTaskId)
                    : null;
                if (agentCreatedTaskId && pendingToolName.includes('task')) {
                    const taskType = pendingToolName.includes('client')
                        ? 'client_task'
                        : (pendingToolName.includes('project') ? 'project_task' : 'task');
                    lastCreatedTaskRef.current = {
                        id: String(agentCreatedTaskId),
                        taskType,
                        title: String(data?.createdTask?.title || data?.createdTask?.name || data?.updatedTask?.title || data?.updatedTask?.name || enrichedDraft?.title || '').slice(0, 200),
                    };
                }

                if (data?.draft?.lastClientId) {
                    activeEntityContextRef.current = {
                        lastActiveType: 'client',
                        lastClientId: data.draft.lastClientId,
                        lastClientName: data.draft.lastClientName,
                        lastProjectId: null,
                        lastProjectName: null
                    };
                } else if (data?.draft?.lastProjectId) {
                    activeEntityContextRef.current = {
                        lastActiveType: 'project',
                        lastProjectId: data.draft.lastProjectId,
                        lastProjectName: data.draft.lastProjectName,
                        lastClientId: null,
                        lastClientName: null
                    };
                }

                draftRef.current = Object.prototype.hasOwnProperty.call(data || {}, 'draft')
                    ? (data.draft || null)
                    : (draft || null);
                resultRef.current = data;
                setResult(data);
                if (data?.tokenUsage) {
                    setTokenUsage(data.tokenUsage);
                }

                if (data.taskUpdated) {
                    broadcastTaskUpdated(data.updatedTask || { _id: data.updatedTaskId });
                }

                let assistantMsgId = null;
                if (data.reply) {
                    const executionMeta = data.meta ? {
                        executionSource: data.meta.executionSource || (data.meta.llmUsed ? 'llm' : 'code'),
                        llmUsed: Boolean(data.meta.llmUsed),
                        llmCalls: Number(data.meta.llmCalls || 0),
                        totalTokens: Number(data.meta.totalTokens || 0),
                        ...(data.meta.model ? { model: data.meta.model } : {}),
                        ...(Array.isArray(data.meta.phases) ? { phases: data.meta.phases } : {}),
                    } : null;
                    const extra = {
                        ...((data.status === 'ready' && data.preview) ? { preview: data.preview, payload: data.payload } : {}),
                        ...(executionMeta ? { execution: executionMeta } : {}),
                    };
                    assistantMsgId = pushMsg('assistant', transliterateDevanagariToHinglish(data.reply), extra);
                }

                if (data.language) {
                    sessionLangRef.current = data.language;
                }

                setMessages(prev => {
                    persistSession(prev, data.draft, data);
                    return prev;
                });

                if (data.field === 'attachments') {
                    setHighlightPaperclip(true);
                } else {
                    setHighlightPaperclip(false);
                }

                const spokenText = resolveSpokenText(data, data.reply);
                const isEnglishTurn = (data.language === 'en') || (sessionLangRef.current === 'en') || (!/[\u0900-\u097F]/.test(data.reply || '') && !/\b(?:aap|ap|mera|meri|mere|mujhe|hamara|hum|kya|kaun|kon|kaunsi|kab|kahan|kaise|kese|kyun|kisko|kisse|kitne|kitna|hai|hain|ho|hoon|hun|tha|thi|kar|karo|karna|kariye|banao|banayein|batao|batayein|dikhao|dikhayein|rakho|hoga|hogi|dena|dijiye|chahiye|raha|rahi|rahe|aur|ya|ke|ki|ka|ko|mein|main|liye|saath|bhi|nahi|nhi|mat|badhiya|shukriya|theek|thik|dhanyawad|kaam|kardo|karwao)\b/i.test(data.reply || '') && /[a-zA-Z]{3,}/.test(data.reply || ''));
                const spokenSpeech = isEnglishTurn
                    ? cleanForSpeech(data.speech || data.speakText || spokenText)
                    : (data.speakTextHi
                        ? cleanForSpeech(data.speakTextHi)
                        : (data.speechDevanagari
                            ? cleanForSpeech(data.speechDevanagari)
                            : ((data.speech && !data.reply) ? cleanForSpeech(data.speech) : spokenText)));

                const isTypingNow = Boolean(isTypingRef.current || inputRef.current?.value?.trim()?.length > 0);

                const shouldListen = shouldAutoListenAfterTurn({
                    status: data.status,
                    field: data.field,
                    userMuted: false, // cleared on turn send; userMuted only pauses the current listening window
                    isCreated: false,
                    isTyping: isTypingNow,
                });

                if (data.status === 'ready') {
                    cancelReadyCountdown();
                }

                const { shouldSpeak, micAction } = determineTurnSpeechAndMicAction({
                    inputSource: turnSource,
                    autoSpeak,
                    ttsSupported,
                    shouldListen,
                    isTyping: isTypingNow,
                });

                if (shouldSpeak && assistantMsgId && !spokenMessageIdsRef.current.has(assistantMsgId)) {
                    spokenMessageIdsRef.current.add(assistantMsgId);

                    speak(spokenSpeech, spokenText, () => {
                        (ensureListeningRef.current || ensureListening)();
                    });
                } else {
                    (ensureListeningRef.current || ensureListening)();
                }

                if (data.status === 'cancelled') {
                    if (autoSpeak) {
                        cancelSpeech();
                        speak('टास्क कैंसिल कर दिया गया है', 'Task cancel kar diya gaya hai');
                    }
                    stop('cancelled');
                }
            } catch (err) {
                // Every single failure path produces a visible error message bubble
                const msg = mapTaskAgentError(err);
                const errCode = err?.response?.data?.code;
                const isPlanBlocked = errCode === 'AI_SUBSCRIPTION_REQUIRED';
                const isAccessDisabled = isPlanBlocked ||
                    errCode === 'AI_ACCESS_DISABLED_BY_ADMIN' ||
                    (err?.response?.status === 403 && (/don't have access to use CIIS AI/i.test(msg) || /admin ne aapka AI Assistant access disable/i.test(msg)));

                if (isAccessDisabled) {
                    setIsAiDisabled(true);
                    setAiBlockCode(isPlanBlocked ? 'AI_SUBSCRIPTION_REQUIRED' : 'AI_ACCESS_DISABLED_BY_ADMIN');
                    userMutedRef.current = true;
                    setUserMuted(true);
                    cancelSpeech();
                    stop('cancelled');
                    if (isPlanBlocked) {
                        setMessages([]);
                    }
                    setResult({
                        status: 'blocked',
                        field: 'blocked',
                        reply: isPlanBlocked ? '' : msg,
                        speech: isPlanBlocked ? '' : msg,
                        speakText: isPlanBlocked ? '' : msg,
                        chips: [],
                        draft: null,
                    });
                    try {
                        const stored = getUser();
                        if (stored && typeof stored === 'object') {
                            stored.aiConfig = { ...(stored.aiConfig || {}), enabled: false };
                            if (accountStorage) {
                                try { accountStorage.setItem('user', JSON.stringify(stored)); } catch { }
                            }
                            try { localStorage.setItem('user', JSON.stringify(stored)); } catch { }
                        }
                    } catch { }
                }

                const errId = pushMsg('assistant', msg, { isError: true });
                const cleanError = cleanForSpeech(msg);

                const { shouldSpeak } = determineTurnSpeechAndMicAction({
                    inputSource: turnSource,
                    autoSpeak,
                    ttsSupported,
                    shouldListen: false,
                });

                if (shouldSpeak && errId && !spokenMessageIdsRef.current.has(errId)) {
                    spokenMessageIdsRef.current.add(errId);
                    cancelSpeech();
                    speak('कुछ गड़बड़ हो गई', cleanError);
                }
                if (turnSource === 'voice' && !userMutedRef.current && !isAccessDisabled) {
                    setTimeout(() => start(), 500);
                }
            } finally {
                clearTimeout(timeoutId);
                setLoading(false);
            }
        },
        [variant, autoSpeak, speak, cancelSpeech, pushMsg, cancelAutoSend, cancelReadyCountdown, start, stop, result?.status, ttsSupported, userMuted]
    );

    sendRef.current = sendTurn;

    // Handle incoming transcript (full or segment-cut)
    const handleFinalTranscript = useCallback(
        (text, speechDur = 0) => {
            const clean = String(text || '').trim();
            if (!clean) {
                updateTranscriptDiag?.({ text: '', dropped: true, reason: 'too short', durationMs: speechDur });
                return;
            }

            // Exact prompt match guard
            const isGreetingPrompt = clean.toLowerCase().includes('main ciis ai assistant hoon') ||
                clean.toLowerCase().includes('task create karne ke liye mujhe ye jaankari');
            if (isGreetingPrompt) {
                updateTranscriptDiag?.({ text: clean, dropped: true, reason: 'exact prompt match', durationMs: speechDur });
                setTimeout(() => {
                    if (!userMutedRef.current) {
                        start({ force: true });
                    }
                }, 300);
                return;
            }

            micModeRef.current = 'voice';
            inputSourceRef.current = 'voice';
            setSpeechError?.(null);
            setNotice(null);
            setLiveTranscriptText(clean);

            // Check if user spoke Hindi/Hinglish while mic mode was set to English
            if (lang && lang.toLowerCase().startsWith('en')) {
                if (/\b(?:karo|karna|kar\s*do|bana\s*do|hai|hoon|baje|kal|subah|aaj|shaam|mera|meri|naam|baaki|baki|theek|nahi|chahiye|aur|kisko|kiska)\b/i.test(clean)) {
                    setEnHindiHint('Hindi bol rahe hain? HI ya Auto mode chunein');
                } else {
                    setEnHindiHint(null);
                }
            } else {
                setEnHindiHint(null);
            }

            if (variant === 'voice' || autoSpeak) {
                const lower = clean.toLowerCase();

                // If currently in ready state (and NOT actively editing):
                const isEditingVoice = isEditingRef.current || Boolean(resultRef.current?.draft?.awaitingEdit || draftRef.current?.awaitingEdit);
                const isReady = !isEditingVoice && (readyCountdown !== null || resultRef.current?.status === 'ready' || result?.status === 'ready');
                if (isReady) {
                    // Dev-only logging for turns in confirming/ready state
                    if (import.meta.env?.DEV) {
                        let intentDecision = 'none';
                        if (hasFieldChangeIntent(clean)) intentDecision = 'field_change';
                        else if (isRefusalOrEditIntent(clean)) intentDecision = 'refusal_or_edit';
                        else if (isAckOrPauseOnly(clean)) intentDecision = 'ack_or_pause';
                        else if (isConfirmationIntent(clean)) intentDecision = 'confirm';
                        else intentDecision = 'unmatched';

                        console.log('[Dev Voice Turn - Confirming State]', {
                            rawSTTTranscript: text,
                            normalizedText: clean,
                            currentState: resultRef.current?.status || result?.status || (readyCountdown !== null ? 'ready' : 'unknown'),
                            intentDecision,
                        });
                    }

                    if (hasFieldChangeIntent(clean)) {
                        cancelReadyCountdown();
                        inputSourceRef.current = 'voice';
                        sendRef.current?.({ text: clean, source: 'voice' });
                        return;
                    }

                    if (isRefusalOrEditIntent(clean)) {
                        isEditingRef.current = true;
                        cancelReadyCountdown();
                        pushMsg('user', clean);
                        const replyMsg = 'Ji batayein kya changes karne hain? Main kar dungi.';
                        const speechMsg = 'जी बताएं क्या बदलाव करने हैं? मैं कर दूंगी।';
                        pushMsg('assistant', replyMsg);
                        if (autoSpeak) {
                            speak(speechMsg, replyMsg, () => {
                                setTimeout(() => start(), 300);
                            });
                        } else {
                            setTimeout(() => start(), 300);
                        }
                        return;
                    }

                    if (isAckOrPauseOnly(clean)) {
                        cancelReadyCountdown();
                        pushMsg('user', clean);
                        const isEn = sessionLangRef.current === 'en';
                        const replyMsg = isEn
                            ? "Yes, please click Create or say 'Create task' / 'Create it' to create, or tell me what to change."
                            : "Haan ji! Create dabayein ya 'Create task' / 'Create it' bolein, ya batayein kya change karna hai.";
                        pushMsg('assistant', replyMsg);
                        if (autoSpeak) {
                            speak(replyMsg, replyMsg, () => {
                                setTimeout(() => start(), 300);
                            });
                        } else {
                            setTimeout(() => start(), 300);
                        }
                        return;
                    }

                    if (isConfirmationIntent(clean)) {
                        cancelReadyCountdown();
                        pushMsg('user', clean);
                        confirmHandlerRef.current?.(resultRef.current?.payload || result?.payload);
                        return;
                    }

                    // In confirming state, drop non-confirmation filler/acknowledgement words (e.g. "thank you" must NOT count as yes)
                    if (isFillerOnlyTranscript(clean)) {
                        if (import.meta.env?.DEV) {
                            console.info('[useTaskAgentSession] Ignored non-confirmation filler in confirming state:', clean);
                        }
                        updateTranscriptDiag?.({ text: clean, dropped: true, reason: 'filler', durationMs: speechDur });
                        (ensureListeningRef.current || ensureListening)();
                        return;
                    }
                }

                // If in idle state (no question pending, no draft being collected), drop filler-only transcripts
                const isQuestionPending = Boolean(resultRef.current?.field || result?.field || isReady);
                if (!isQuestionPending && isFillerOnlyTranscript(clean)) {
                    if (import.meta.env?.DEV) {
                        console.info('[useTaskAgentSession] Dropped filler-only transcript in idle state:', clean);
                    }
                    updateTranscriptDiag?.({ text: clean, dropped: true, reason: 'filler', durationMs: speechDur });
                    (ensureListeningRef.current || ensureListening)();
                    return;
                }

                if (/\b(?:band\s*karo|close|exit|खत्म\s*करो)\b/i.test(lower)) {
                    stop('user-exit');
                    cancelSpeech();
                    onClose?.();
                    return;
                }

                // Check attachments voice response
                if (result?.field === 'attachments') {
                    if (/\b(?:haan|ha|yes|karni\s*hai|photo|file|हाँ|हां)\b/i.test(lower)) {
                        pushMsg('user', clean);
                        stop('attachment-pick');
                        setIsPaused(true);
                        try {
                            fileInputRef.current?.click();
                        } catch {
                            /* ignore */
                        }
                        pushMsg('assistant', 'Paperclip button dabakar file chunein, ya "nahi" bolein.');
                        if (autoSpeak) speak('पेपरक्लिप बटन दबाकर फाइल चुनें', 'Paperclip button dabakar file chunein');
                        return;
                    }
                }

                // Auto-send immediately in voice mode without manual button press
                inputSourceRef.current = 'voice';
                sendRef.current?.({ text: clean, source: 'voice' });
                return;
            }

            // In Side mode: drop filler in idle state
            const isQuestionPendingSide = Boolean(resultRef.current?.field || result?.field || readyCountdown !== null || resultRef.current?.status === 'ready' || result?.status === 'ready');
            if (!isQuestionPendingSide && isFillerOnlyTranscript(clean)) {
                if (import.meta.env?.DEV) {
                    console.info('[useTaskAgentSession] Dropped filler-only transcript in idle state:', clean);
                }
                updateTranscriptDiag?.({ text: clean, dropped: true, reason: 'filler', durationMs: speechDur });
                return;
            }

            // In Side mode: manual input or countdown
            setInput(clean);
            const isEditingSide = isEditingRef.current || Boolean(resultRef.current?.draft?.awaitingEdit || draftRef.current?.awaitingEdit);
            const isReadySide = !isEditingSide && (readyCountdown !== null || resultRef.current?.status === 'ready' || result?.status === 'ready');
            if ((isReadySide && !isAckOrPauseOnly(clean) && isConfirmationIntent(clean)) || (isEditingSide && isExplicitCreatePhrase(clean))) {
                isEditingRef.current = false;
                cancelAutoSend();
                cancelReadyCountdown();
                pushMsg('user', clean);
                setInput('');
                confirmHandlerRef.current?.(resultRef.current?.payload || result?.payload);
                return;
            }
            if (autoSendVoice && clean.length > 1) {
                cancelAutoSend();
                let remaining = 1.5;
                setAutoSendCountdown(remaining);
                countdownTargetRef.current = clean;

                autoSendIntervalRef.current = setInterval(() => {
                    remaining = Math.max(0, +(remaining - 0.1).toFixed(1));
                    setAutoSendCountdown(remaining);

                    if (remaining <= 0) {
                        clearInterval(autoSendIntervalRef.current);
                        autoSendIntervalRef.current = null;
                        setAutoSendCountdown(null);
                        sendRef.current?.({ text: countdownTargetRef.current });
                    }
                }, 100);
            }
        },
        [variant, lang, readyCountdown, cancelReadyCountdown, autoSpeak, speak, start, stop, cancelSpeech, onClose, result?.field, result?.status, autoSendVoice, cancelAutoSend, pushMsg, setIsPaused, setNotice, setSpeechError]
    );

    handleFinalTranscriptRef.current = handleFinalTranscript;

    // File addition handler with strict validation
    const uploadAndParseSpreadsheet = useCallback((file, taskType = 'auto') => {
        pendingSpreadsheetRef.current = null;
        pendingBulkNewTaskRef.current = null;
        isEditingBulkRef.current = false;
        pushMsg('user', `📎 Uploaded task spreadsheet: ${file.name}`);
        setLoading(true);

        const formData = new FormData();
        formData.append('file', file);
        formData.append('taskType', taskType);

        axiosInstance.post(AI_ENDPOINTS.PARSE_CSV, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 45000,
        }).then(res => {
            setLoading(false);
            if (res?.data?.tokenUsage) {
                setTokenUsage(res.data.tokenUsage);
            }
            const data = res?.data?.data;
            if (!data) return;

            const { totalRows, validTasks, invalidTasks } = data;
            const resolvedTaskType = data.taskType || (taskType !== 'auto' ? taskType : 'self');
            const isAssigned = resolvedTaskType === 'assigned';
            const typeLabel = isAssigned ? '👥 Assigned Tasks (Team)' : '📄 Personal Tasks';
            sessionLangRef.current = 'en';

            let replyText = '';
            let replySpeech = '';
            const chips = [];

            if (invalidTasks.length === 0) {
                replyText = `I have analyzed your spreadsheet. Total **${totalRows} task${totalRows > 1 ? 's' : ''}** detected:\n\n• Task Type: **${typeLabel}**\n• Status: All details are valid!\n\nPlease review the preview card below. Would you like me to create these tasks, or make any edits?`;
                replySpeech = `Total ${totalRows} task${totalRows > 1 ? 's' : ''} detected. Task type is ${isAssigned ? 'Assigned to Team' : 'Personal Tasks'}. Would you like me to create these tasks, or make any edits?`;

                chips.push({
                    label: `✓ Create Tasks (${validTasks.length} tasks)`,
                    action: { type: 'bulk_create_confirm', tasks: validTasks, taskType: resolvedTaskType, lang: 'en' }
                });
                chips.push({ label: '✏️ Edit', action: { type: 'edit_bulk_tasks', lang: 'en' } });
                chips.push({ label: '❌ Cancel', action: { type: 'cancel_bulk_tasks', lang: 'en' } });
            } else {
                const issuesList = invalidTasks.map(inv => {
                    const missingLabels = inv.missingFields.map(m => m.label || m.field).join(', ');
                    return `• Row ${inv.rowNum}: ${missingLabels} is missing`;
                }).slice(0, 5).join('\n');

                replyText = `I have analyzed your spreadsheet. Out of **${totalRows} tasks**, **${validTasks.length} task${validTasks.length > 1 ? 's are' : ' is'} valid**, but **${invalidTasks.length} task${invalidTasks.length > 1 ? 's have' : ' has'}** missing details:\n\n• Task Type: **${typeLabel}**\n${issuesList}${invalidTasks.length > 5 ? `\n• ...and ${invalidTasks.length - 5} more rows` : ''}\n\nYou can create the valid tasks, edit them, or cancel.`;
                replySpeech = `Out of ${totalRows} tasks, ${validTasks.length} are valid, and ${invalidTasks.length} have missing details. Would you like to create the valid tasks or make edits?`;

                if (validTasks.length > 0) {
                    chips.push({
                        label: `✓ Create Tasks (${validTasks.length} tasks)`,
                        action: { type: 'bulk_create_confirm', tasks: validTasks, taskType: resolvedTaskType, lang: 'en' }
                    });
                }
                chips.push({ label: '✏️ Edit', action: { type: 'edit_bulk_tasks', lang: 'en' } });
                chips.push({ label: '❌ Cancel', action: { type: 'cancel_bulk_tasks', lang: 'en' } });
                chips.push({ label: '📥 Download Sample Template', action: { type: 'download_template', templateType: resolvedTaskType } });
            }

            const bulkPreviewObj = {
                totalRows,
                validCount: validTasks.length,
                invalidCount: invalidTasks.length,
                validTasks,
                invalidTasks,
                taskType: resolvedTaskType,
            };

            const msgId = pushMsg('assistant', replyText, { bulkPreview: bulkPreviewObj });
            // Issue 1 Fix: NEVER speak if mic is OFF or speaker is muted!
            const canSpeak = Boolean(autoSpeakRef.current && listeningRef.current && !userMutedRef.current);
            if (canSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                spokenMessageIdsRef.current.add(msgId);
                cancelSpeech();
                speak(cleanForSpeech(replySpeech), cleanForSpeech(replyText));
            }

            bulkPreviewRef.current = bulkPreviewObj;
            const nextUploadResult = {
                status: 'bulk_preview',
                field: 'bulk_preview',
                reply: replyText,
                speech: replySpeech,
                speakText: replyText,
                chips,
                draft: {
                    intent: isAssigned ? 'bulk_assigned_task_csv' : 'bulk_self_task_csv',
                    bulkData: data,
                },
                bulkPreview: bulkPreviewObj,
            };
            resultRef.current = nextUploadResult;
            setResult(nextUploadResult);
        }).catch(err => {
            setLoading(false);
            const errMsg = err.response?.data?.message || err.message || 'Spreadsheet parse karne mein error aayi';
            pushMsg('assistant', `Spreadsheet Error: ${errMsg}. Kripya format check karke dobara upload karein.`, { isError: true });
        });
    }, [pushMsg, setLoading, setResult, autoSpeak, speak, cancelSpeech]);

    const uploadAndParseSpreadsheetRef = useRef(null);
    uploadAndParseSpreadsheetRef.current = uploadAndParseSpreadsheet;

    const handleAddFiles = useCallback(
        (newFilesList) => {
            setFileError(null);

            const csvFile = Array.from(newFilesList || []).find(f => {
                const ext = (f.name ? '.' + f.name.split('.').pop() : '').toLowerCase();
                return ext === '.csv' || ext === '.xlsx' || ext === '.xls';
            });

            if (csvFile) {
                const currentIntent = resultRef.current?.draft?.intent || result?.draft?.intent;
                const initialType = (currentIntent === 'bulk_assigned_task_csv' || currentIntent === 'task_assigned_user')
                    ? 'assigned'
                    : (currentIntent === 'bulk_self_task_csv' || currentIntent === 'self_task')
                        ? 'self'
                        : 'auto';
                uploadAndParseSpreadsheetRef.current?.(csvFile, initialType);
                return;
            }

            const valid = [];
            const isClientFlow = resultRef.current?.draft?.intent === 'create_client' || result?.draft?.intent === 'create_client';
            const clientAllowedExts = ['.png', '.jpg', '.jpeg', '.webp'];
            const clientMaxSizeBytes = 2 * 1024 * 1024;
            const maxFilesLimit = isClientFlow ? 1 : (resultRef.current?.payload?.maxFiles || result?.payload?.maxFiles || (resultRef.current?.draft?.intent === 'task_project' || result?.draft?.intent === 'task_project' ? 1 : MAX_FILES));
            for (const file of newFilesList) {
                if (isClientFlow) {
                    const ext = (file.name ? '.' + file.name.split('.').pop() : '').toLowerCase();
                    if (!clientAllowedExts.includes(ext)) {
                        setFileError('Logo file type invalid hai. Sirf PNG, JPG, JPEG ya WEBP files allowed hain.');
                        continue;
                    }
                    if (file.size > clientMaxSizeBytes) {
                        setFileError('Logo file size is too large. Maximum size is 2MB.');
                        continue;
                    }
                }
                const validation = validateAttachmentFile(file, files.length + valid.length, maxFilesLimit);
                if (!validation.valid) {
                    setFileError(validation.error);
                    continue;
                }
                valid.push(file);
            }

            setFiles((prev) => {
                const combined = [...prev, ...valid];
                if (combined.length > maxFilesLimit) {
                    setFileError(`Sirf maximum ${maxFilesLimit} file${maxFilesLimit === 1 ? '' : 's'} attach kar sakte hain.`);
                    const limited = combined.slice(0, maxFilesLimit);
                    sendRef.current?.({
                        action: isClientFlow ? { type: 'set', field: 'companyLogoName', value: limited[0]?.name } : { type: 'attachments', count: limited.length },
                        display: isClientFlow ? `📎 Logo: ${limited[0]?.name} attached` : `📎 ${limited.length} file(s) attached`,
                    });
                    return limited;
                }
                if (valid.length > 0) {
                    sendRef.current?.({
                        action: isClientFlow ? { type: 'set', field: 'companyLogoName', value: combined[0]?.name } : { type: 'attachments', count: combined.length },
                        display: isClientFlow ? `📎 Logo: ${combined[0]?.name} attached` : `📎 ${combined.length} file(s) attached`,
                    });
                }
                return combined;
            });

            if (variant === 'voice' || autoSpeak) {
                setTimeout(() => start(), 400);
            }
        },
        [files.length, variant, start, result?.payload?.maxFiles, result?.draft?.intent]
    );

    const handleRemoveFile = useCallback((index) => {
        setFiles((prev) => {
            const next = prev.filter((_, i) => i !== index);
            sendRef.current?.({
                action: { type: 'attachments', count: next.length },
                display: next.length > 0 ? `📎 ${next.length} file(s) attached` : 'Attachments hata diye',
            });
            return next;
        });
    }, []);

    // Voice note recording
    const toggleVoiceNote = async () => {
        cancelAutoSend();
        if (recordingVoiceNote) {
            const blob = await stopVoiceNoteRecording();
            if (blob) {
                setVoiceNoteBlob(blob);
                pushMsg('user', '🎙️ Voice note attach kiya');
                if (variant === 'voice' || autoSpeak) {
                    setTimeout(() => start(), 400);
                }
            }
        } else {
            try {
                await startVoiceNoteRecording();
            } catch {
                setFileError('Voice note record karne ke liye mic allow karein.');
            }
        }
    };

    // Confirm & create task: SINGLE-FLIGHT LOCK prevents duplicate creation
    // Confirm & create task: SINGLE-FLIGHT LOCK prevents duplicate creation
    const handleConfirm = useCallback(async (overridePayload) => {
        // Enforce single-flight create lock
        if (isCreatingRef.current) {
            console.warn('[useTaskAgentSession] Duplicate confirm ignored (creation in flight)');
            return;
        }

        const currentStatus = resultRef.current?.status || result?.status;
        if (!canAcceptConfirm(currentStatus, isCreatingRef.current)) {
            console.warn('[useTaskAgentSession] Confirm ignored: state is not ready/confirming');
            return;
        }

        isCreatingRef.current = true;
        cancelReadyCountdown();
        stop('task-confirmed');
        cancelSpeech();

        // Extract valid payload: dynamically compile from latest server draft at click time
        const currentDraft = resultRef.current?.draft || draftRef.current || result?.draft;
        const payload = resolveConfirmPayload(overridePayload, resultRef.current?.payload || result?.payload, currentDraft);

        if ((!payload || !payload.endpoint) && currentDraft?.pendingToolCall?.name) {
            isCreatingRef.current = false;
            sendTurn({ action: { type: 'confirm' } });
            return;
        }

        if (!payload || !payload.endpoint) {
            console.warn('[useTaskAgentSession] handleConfirm: No task payload/endpoint available to create', {
                resultRef: resultRef.current,
                result,
                overridePayload,
                currentDraft,
            });
            isCreatingRef.current = false;
            pushMsg('assistant', 'Task payload taiyar nahi hai. Kripya details check karein.', { isError: true });
            return;
        }

        const syncPostCreateState = (nextRes) => {
            draftRef.current = nextRes.draft || null;
            resultRef.current = nextRes;
            setResult(nextRes);
            setMessages(prev => {
                persistSession(prev, nextRes.draft || null, nextRes);
                return prev;
            });
        };
        setCreating(true);
        setUploadProgress(0);

        try {
            const isCreatingClient = payload.endpoint === '/clientsservice' || currentDraft?.intent === 'create_client';
            let uploadedLogoUrl = null;
            if (isCreatingClient && files.length > 0) {
                const logoForm = new FormData();
                logoForm.append('logo', files[0]);
                try {
                    const logoRes = await axiosInstance.post('/company/upload-logo', logoForm, {
                        headers: { 'Content-Type': 'multipart/form-data' },
                        timeout: 30000,
                    });
                    if (logoRes?.data?.success && logoRes?.data?.logoUrl) {
                        uploadedLogoUrl = logoRes.data.logoUrl;
                    } else {
                        throw new Error(logoRes?.data?.message || 'Logo upload failed');
                    }
                } catch (logoErr) {
                    console.error('[useTaskAgentSession] Logo upload error:', logoErr);
                    const errMsg = logoErr.response?.data?.message || logoErr.message || 'Logo upload fail ho gaya';
                    pushMsg('assistant', `Logo upload error: ${errMsg}. Client create nahi ho saka.`, { isError: true });
                    setCreating(false);
                    isCreatingRef.current = false;
                    return;
                }
            }

            const isMultipart = !isCreatingClient && payload.multipart !== false && (files.length > 0 || Boolean(voiceNoteBlob) || payload.multipart === true);
            let requestData;
            const requestHeaders = {};

            if (isMultipart) {
                const entries = buildTaskFormDataEntries({ payload, files, voiceNoteBlob });
                const formData = new FormData();
                entries.forEach(([key, val, filename]) => {
                    if (filename) {
                        formData.append(key, val, filename);
                    } else {
                        formData.append(key, val);
                    }
                });
                requestData = formData;
            } else {
                requestData = { ...(payload.body || payload.fields || {}) };
                if (uploadedLogoUrl) {
                    requestData.companyLogo = uploadedLogoUrl;
                }
                requestHeaders['Content-Type'] = 'application/json';
            }

            let targetEndpoint = payload.endpoint;
            if (targetEndpoint.startsWith('/api/')) {
                targetEndpoint = targetEndpoint.slice(4);
            }

            const response = await axiosInstance.request({
                url: targetEndpoint,
                method: payload.method || 'POST',
                data: requestData,
                headers: requestHeaders,
                timeout: 30000,
                onUploadProgress: (progressEvent) => {
                    if (progressEvent.total) {
                        const pct = Math.round((progressEvent.loaded * 100) / progressEvent.total);
                        setUploadProgress(pct);
                    }
                },
            });

            const statusOk = response?.status === 200 || response?.status === 201;
            if (!statusOk) {
                const errMsg = response?.data?.message || response?.data?.error || 'Request failed';
                const err = new Error(errMsg);
                err.response = response;
                throw err;
            }

            if (isCreatingClient) {
                const createdClient = response?.data?.data?.client || response?.data?.client || response?.data?.data || null;
                const newClientId = createdClient?._id || response?.data?.client?._id || response?.data?.data?._id || createdClient?.id;
                if (!newClientId) {
                    const errMsg = response?.data?.message || response?.data?.error || 'Client creation failed (no ID returned)';
                    const err = new Error(errMsg);
                    err.response = response;
                    throw err;
                }
                const newClientName = createdClient?.client || payload.fields?.client || currentDraft?.client || 'Client';

                clearAllCaches();

                if (typeof window !== 'undefined') {
                    const detail = { client: createdClient || { _id: newClientId, ...payload.fields } };
                    window.dispatchEvent(new CustomEvent('client:created', { detail }));
                }

                const hasServices = Array.isArray(payload.fields?.services) && payload.fields.services.length > 0;
                let clientSuccessText = `Client '${newClientName}' successfully ban gaya ✅`;
                if (!hasServices) {
                    clientSuccessText += '\n\nIs client ke liye abhi koi service nahi hai, isliye client task tab tak nahi ban payega.';
                }
                pushMsg('assistant', clientSuccessText);
                if (autoSpeak) {
                    cancelSpeech();
                    const spokenMsg = hasServices
                        ? `Client '${newClientName}' successfully ban gaya`
                        : `Client '${newClientName}' ban gaya. Is client ke liye abhi koi service nahi hai, isliye client task tab tak nahi ban payega.`;
                    speak(hasServices ? 'क्लाइंट सफलतापूर्वक बन गया' : 'क्लाइंट बन गया। इसके लिए कोई सर्विस नहीं है।', spokenMsg);
                }

                const clientChips = [
                    ...(hasServices ? [{
                        label: 'Is Client Ke Liye Task Banayein',
                        action: {
                            type: 'set_intent',
                            intent: 'create_client_task',
                            client: newClientName,
                            clientId: String(newClientId),
                            clientServices: payload.fields?.services || createdClient?.services || []
                        }
                    }] : []),
                    { label: 'Naya Client Banayein', action: { type: 'set_intent', intent: 'create_client' } },
                    { label: 'Main Menu', action: { type: 'reset' } },
                ];
                syncPostCreateState({
                    status: 'needs_input',
                    field: 'post_client_creation',
                    reply: clientSuccessText,
                    speech: hasServices ? 'क्लाइंट सफलतापूर्वक बन गया।' : 'क्लाइंट बन गया। इसके लिए कोई सर्विस नहीं है।',
                    speakText: clientSuccessText,
                    chips: clientChips,
                    draft: {
                        intent: 'create_client_task',
                        client: newClientName,
                        clientId: String(newClientId),
                        clientServices: payload.fields?.services || createdClient?.services || []
                    }
                });
                stop('created');
                return;
            }

            const isCreatingClientPlan = payload.endpoint === '/api/client-plans' || payload.endpoint === '/client-plans' || currentDraft?.intent === 'create_client_plan';
            if (isCreatingClientPlan) {
                const createdPlan = response?.data?.data || response?.data?.plan || response?.data || null;
                const newPlanId = createdPlan?._id || createdPlan?.id || 'plan_' + Date.now();
                const planName = createdPlan?.name || payload.fields?.name || currentDraft?.name || 'Client Plan';

                clearAllCaches();
                if (typeof window !== 'undefined') {
                    const detail = { plan: createdPlan || { _id: newPlanId, ...payload.fields } };
                    window.dispatchEvent(new CustomEvent('clientPlan:created', { detail }));
                }

                const planSuccessText = `Client Plan "${planName}" successfully create aur save ho gaya hai! ✅\n\nAb yeh plan "Add Client" me bhi available hai.`;
                pushMsg('assistant', planSuccessText);
                if (autoSpeak) {
                    cancelSpeech();
                    speak('क्लाइंट प्लान सफलतापूर्वक बन गया और सेव हो गया है।', `Client Plan "${planName}" successfully create aur save ho gaya hai!`);
                }

                const planChips = [
                    { label: 'Naya Client Banayein', action: { type: 'set_intent', intent: 'create_client' } },
                    { label: 'Aur Ek Plan Banayein', action: { type: 'set_intent', intent: 'create_client_plan' } },
                    { label: 'Main Menu', action: { type: 'reset' } },
                ];
                syncPostCreateState({
                    status: 'needs_input',
                    field: 'post_plan_creation',
                    reply: planSuccessText,
                    speech: 'क्लाइंट प्लान सफलतापूर्वक बन गया और सेव हो गया है।',
                    speakText: `Client Plan "${planName}" successfully create aur save ho gaya hai!`,
                    chips: planChips,
                    draft: { intent: 'create_client' }
                });
                stop('created');
                return;
            }

            const isCreatingClientTask = payload.endpoint?.includes('/tasks/client-tasks') || currentDraft?.intent === 'create_client_task';
            if (isCreatingClientTask) {
                const createdTask = response?.data?.data || response?.data?.task || response?.data || null;
                const clientTaskId = createdTask?._id || createdTask?.id || response?.data?._id || response?.data?.id;
                if (clientTaskId) {
                    lastCreatedTaskRef.current = {
                        id: String(clientTaskId),
                        taskType: 'client_task',
                        title: String(createdTask?.name || payload.fields?.name || currentDraft?.title || '').slice(0, 200),
                    };
                }
                const taskTitle = createdTask?.name || payload.fields?.name || currentDraft?.title || 'Client Task';
                const serviceName = currentDraft?.service || 'service';
                const clientName = currentDraft?.client || 'Client';

                clearAllCaches();
                if (typeof window !== 'undefined') {
                    const detail = { task: createdTask, clientId: currentDraft?.clientId, service: serviceName };
                    window.dispatchEvent(new CustomEvent('clientTask:created', { detail }));
                }

                const taskSuccessText = `"${taskTitle}" task "${clientName}" ki "${serviceName}" service mein successfully add ho gaya! ✅`;
                pushMsg('assistant', taskSuccessText);
                if (autoSpeak) {
                    cancelSpeech();
                    speak('क्लाइंट सर्विस टास्क सफलतापूर्वक बन गया है।', taskSuccessText);
                }

                const postChips = [
                    {
                        label: `${serviceName} mein aur task add karein`,
                        action: {
                            type: 'set_client_task_service',
                            service: serviceName,
                        }
                    },
                    {
                        label: 'Kisi aur service mein',
                        action: {
                            type: 'set_intent',
                            intent: 'create_client_task',
                            client: clientName,
                            clientId: currentDraft?.clientId,
                            clientServices: currentDraft?.clientServices || []
                        }
                    },
                    { label: 'Main Menu', action: { type: 'reset' } },
                ];

                syncPostCreateState({
                    status: 'needs_input',
                    field: 'post_client_task_creation',
                    reply: taskSuccessText,
                    speech: 'क्लाइंट सर्विस टास्क सफलतापूर्वक बन गया है।',
                    speakText: taskSuccessText,
                    chips: postChips,
                    draft: {
                        lastClientId: currentDraft?.clientId,
                        lastClientName: clientName,
                        client: clientName,
                        clientId: currentDraft?.clientId,
                        clientServices: currentDraft?.clientServices || [],
                        service: serviceName
                    }
                });
                stop('created');
                return;
            }

            const isCreatingProject = payload.endpoint === '/projects' || currentDraft?.intent === 'create_project';
            if (isCreatingProject) {
                const createdProject = response?.data?.project || response?.data?.newProject || response?.data?.data || null;
                const newProjId = createdProject?._id || response?.data?.project?._id || response?.data?._id || createdProject?.id || response?.data?.id;
                if (!newProjId) {
                    const errMsg = response?.data?.message || response?.data?.error || 'Project creation failed (no ID returned)';
                    const err = new Error(errMsg);
                    err.response = response;
                    throw err;
                }
                const newProjName = createdProject?.projectName || createdProject?.name || payload.fields?.projectName || 'Project';

                clearAllCaches();
                invalidateTaskManagementCache();

                if (typeof window !== 'undefined') {
                    const detail = { project: createdProject || { _id: newProjId, ...payload.fields } };
                    window.dispatchEvent(new CustomEvent('project:created', { detail }));
                    window.dispatchEvent(new CustomEvent('ciis:project-created', { detail }));
                }

                const successReply = `Project '${newProjName}' ban gaya ✅\n\nIs project mein koi task banana hai?`;
                pushMsg('assistant', successReply);
                if (autoSpeak) {
                    cancelSpeech();
                    speak('प्रोजेक्ट बन गया। क्या इसमें कोई टास्क बनाना है?', `Project '${newProjName}' ban gaya. Is project mein koi task banana hai?`, () => {
                        (ensureListeningRef.current || ensureListening)();
                    });
                } else {
                    (ensureListeningRef.current || ensureListening)();
                }

                // Chained task prompt: project._id is now known from create response
                syncPostCreateState({
                    status: 'needs_input',
                    field: 'chain_task_decision',
                    reply: successReply,
                    speech: 'प्रोजेक्ट बन गया। क्या इसमें कोई टास्क बनाना है?',
                    speakText: `Project '${newProjName}' ban gaya. Is project mein koi task banana hai?`,
                    chips: [
                        {
                            label: 'Haan',
                            action: {
                                type: 'chain_task',
                                projectId: String(newProjId),
                                projectName: newProjName,
                                members: createdProject?.users || [],
                            },
                        },
                        {
                            label: 'Nahi',
                            action: { type: 'finish_chain' },
                        },
                    ],
                    draft: {
                        intent: 'task_project',
                        taskFor: 'project',
                        projectId: String(newProjId),
                        projectName: newProjName,
                    },
                });
                return;
            }

            const createdTask = response?.data?.task || response?.data?.newTask || response?.data?.data || null;
            const newTaskId = createdTask?._id || createdTask?.id || response?.data?._id || response?.data?.id;
            if (!newTaskId) {
                const errMsg = response?.data?.message || response?.data?.error || 'Task creation failed (no ID returned)';
                const err = new Error(errMsg);
                err.response = response;
                throw err;
            }

            markTaskIdAsCreated(newTaskId);

            clearAllCaches();
            invalidateTaskManagementCache();

            const isProject = Boolean(payload.endpoint?.includes('/projects/') || payload.fields?.projectId || currentDraft.projectId);
            lastCreatedTaskRef.current = {
                id: String(newTaskId),
                taskType: isProject ? 'project_task' : 'task',
                title: String(createdTask?.title || payload.fields?.title || currentDraft?.title || '').slice(0, 200),
            };
            const source = isProject ? 'project' : (payload.endpoint?.includes('others') ? 'assigned' : 'self');

            broadcastTaskCreated(createdTask || { _id: newTaskId, ...payload.fields }, {
                source,
                projectId: payload.fields?.projectId || currentDraft.projectId,
            });

            if (typeof window !== 'undefined') {
                const detail = {
                    task: createdTask || { _id: newTaskId, ...payload.fields },
                    source,
                    projectId: payload.fields?.projectId || currentDraft.projectId,
                };
                window.dispatchEvent(new CustomEvent('task:created', { detail }));
                window.dispatchEvent(new CustomEvent('ciis:task-created', { detail }));
                if (isProject) {
                    window.dispatchEvent(new CustomEvent('project:task-created', { detail }));
                }
            }

            const taskTitle = createdTask?.title || payload.fields?.title || 'Task';
            const taskSuccessText = `Task '${taskTitle}' ban gaya ✅`;
            pushMsg('assistant', taskSuccessText);
            if (autoSpeak) {
                cancelSpeech();
                speak('टास्क बन गया', `Task '${taskTitle}' ban gaya`);
            }
            // Mic stays off after task creation
            stop('created');
            resetFlow();
        } catch (err) {
            // Lock remains held through error handling; unlocked only in finally
            let msg;
            const isTimeout = err?.code === 'ECONNABORTED' ||
                err?.name === 'TimeoutError' ||
                String(err?.message || '').toLowerCase().includes('timeout');

            if (isTimeout) {
                msg = 'Server ne jawab nahi diya. Task ban gaya ho sakta hai, project ke Tasks mein check karein.';
            } else {
                const serverMsg = err?.response?.data?.message || err?.response?.data?.error;
                msg = (serverMsg && typeof serverMsg === 'string' && serverMsg.trim())
                    ? serverMsg.trim()
                    : mapTaskAgentError(err);
            }
            const errId = pushMsg('assistant', msg, { isError: true });
            if (autoSpeak && errId && !spokenMessageIdsRef.current.has(errId)) {
                spokenMessageIdsRef.current.add(errId);
                cancelSpeech();
                speak('टास्क नहीं बन पाया', cleanForSpeech(msg));
            }
            if (variant === 'voice' && !userMuted) {
                setTimeout(() => start(), 500);
            }
        } finally {
            setCreating(false);
            setUploadProgress(null);
            isCreatingRef.current = false;
        }
    }, [result, files, voiceNoteBlob, autoSpeak, speak, pushMsg, resetFlow, cancelReadyCountdown, stop, cancelSpeech, variant, start, userMuted]);

    confirmHandlerRef.current = handleConfirm;

    const handleCancel = useCallback(() => {
        cancelReadyCountdown();
        stop('button-click');
        clearUserMute();
        isEditingBulkRef.current = false;
        pendingSpreadsheetRef.current = null;
        pendingBulkNewTaskRef.current = null;

        const isBulk = Boolean(bulkPreviewRef.current || resultRef.current?.bulkPreview || result?.bulkPreview || resultRef.current?.status === 'bulk_preview' || result?.status === 'bulk_preview');
        const activeDraft = resultRef.current?.draft || draftRef.current || result?.draft;
        const activeIntent = activeDraft?.intent;
        const isEn = sessionLangRef.current === 'en';
        let cancelText = isEn ? 'Alright, task creation has been cancelled.' : 'Theek hai, task cancel kar diya.';
        let cancelSpoken = isEn ? 'Task creation cancelled.' : 'टास्क कैंसिल कर दिया गया';

        if (isBulk || activeIntent === 'bulk_assigned_task_csv' || activeIntent === 'bulk_self_task_csv') {
            cancelText = isEn
                ? 'Spreadsheet import has been cancelled. What else can I help you with?'
                : 'Spreadsheet import cancel kar diya gaya hai. Main aapki aur kya madad kar sakti hoon?';
            cancelSpoken = isEn
                ? 'Spreadsheet import has been cancelled.'
                : 'Spreadsheet import cancel kar diya gaya hai.';
        } else if (activeIntent === 'create_client') {
            cancelText = isEn ? 'Alright, adding client has been cancelled.' : 'Theek hai, client add karna cancel kar diya.';
            cancelSpoken = isEn ? 'Adding client cancelled.' : 'क्लाइंट जोड़ना कैंसिल कर दिया गया';
        } else if (activeIntent === 'create_client_plan') {
            cancelText = isEn ? 'Alright, client plan creation has been cancelled.' : 'Theek hai, client plan banana cancel kar diya.';
            cancelSpoken = isEn ? 'Client plan creation cancelled.' : 'क्लाइंट प्लान बनाना कैंसिल कर दिया गया';
        } else if (activeIntent === 'create_project') {
            cancelText = isEn ? 'Alright, project creation has been cancelled.' : 'Theek hai, project banana cancel kar diya.';
            cancelSpoken = isEn ? 'Project creation cancelled.' : 'प्रोजेक्ट बनाना कैंसिल कर दिया गया';
        }

        pushMsg('user', '❌ Cancel');
        resetFlow();
        sessionLangRef.current = 'en';
        currentSessionIdRef.current = null;
        lastCreatedTaskRef.current = null;

        const currentUser = getUser();
        const currentSidebarConfig = getSidebarConfig();
        const allowedButtons = filterWelcomeButtonsByPermissions(currentUser, {
            sidebarConfig: currentSidebarConfig,
            pagePermissions: getStoredPagePermissions(),
            companyDetails: getCompanyDetails(),
            language: isEn ? 'en' : 'hinglish'
        });

        bulkPreviewRef.current = null;
        const nextCancelResult = {
            status: 'open',
            field: 'welcome',
            reply: cancelText,
            speech: cancelSpoken,
            speakText: cancelText,
            chips: allowedButtons,
            draft: null,
            bulkPreview: null,
        };
        resultRef.current = nextCancelResult;
        setResult(nextCancelResult);

        const msgId = pushMsg('assistant', cancelText);
        const canSpeak = Boolean(autoSpeakRef.current && listeningRef.current && !userMutedRef.current);
        if (canSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
            spokenMessageIdsRef.current.add(msgId);
            cancelSpeech();
            speak(cleanForSpeech(cancelSpoken), cleanForSpeech(cancelText));
        }
    }, [result, resetFlow, pushMsg, cancelReadyCountdown, autoSpeak, speak, stop, cancelSpeech]);

    const handleEdit = useCallback(() => {
        isEditingRef.current = true;
        cancelReadyCountdown();
        stop('button-click');
        const isEn = sessionLangRef.current === 'en';
        pushMsg('user', isEn ? 'Edit' : 'Edit');
        const replyMsg = isEn ? 'Please tell me what changes you want to make, and I will update them.' : 'Ji batayein kya changes karne hain? Main kar dungi.';
        const speechMsg = isEn ? 'Please tell me what changes you want to make.' : 'जी बताएं क्या बदलाव करने हैं? मैं कर दूंगी।';
        const msgId = pushMsg('assistant', replyMsg);
        if (autoSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
            spokenMessageIdsRef.current.add(msgId);
            cancelSpeech();
            speak(speechMsg, replyMsg);
        } else {
            inputRef.current?.focus();
        }
    }, [pushMsg, cancelReadyCountdown, autoSpeak, speak, cancelSpeech]);

    const handleChip = (chip) => {
        if (isAiDisabled) return;
        cancelAutoSend();
        cancelReadyCountdown();
        stop('chip-click');
        clearUserMute();
        inputSourceRef.current = 'chip';
        const turnSource = 'chip';
        if (chip.action?.type === 'download_template') {
            const tType = chip.action.templateType || 'self';
            const filename = tType === 'assigned' ? 'sample_assigned_tasks.csv' : 'sample_personal_tasks.csv';
            downloadCsvFile(filename, generateCsvTemplate(tType));
            pushMsg('assistant', `📥 Sample template '${filename}' download ho gaya hai! Isme apne tasks fill karke paperclip 📎 se upload karein.`);
            return;
        }
        if (chip.action?.type === 'download_report' || chip.action?.type === 'download_file') {
            const relUrl = chip.action.url;
            const filename = chip.action.filename || 'report.xlsx';
            (async () => {
                try {
                    const cleanUrl = String(relUrl || '').replace(/^\/?api\/?/, '/');
                    const response = await axiosInstance.get(cleanUrl, {
                        responseType: 'blob'
                    });
                    const blob = new Blob([response.data]);
                    const blobUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = blobUrl;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(blobUrl);
                    pushMsg('assistant', `📥 '${filename}' safaltapoorvak download ho gayi hai!`);
                } catch (err) {
                    console.error('[useTaskAgentSession] download report error:', err);
                    pushMsg('assistant', 'File download karne mein dikkat aayi. Kripya dobara koshish karein.', { isError: true });
                }
            })();
            return;
        }
        if (chip.action?.type === 'process_pending_spreadsheet') {
            const taskType = chip.action.taskType || 'self';
            const targetFile = pendingSpreadsheetRef.current;
            if (!targetFile) {
                pushMsg('assistant', 'Koi pending spreadsheet nahi mili. Kripya dobara file attach karein.', { isError: true });
                return;
            }
            uploadAndParseSpreadsheet(targetFile, taskType);
            return;
        }
        if (chip.action?.type === 'cancel_pending_spreadsheet') {
            pendingSpreadsheetRef.current = null;
            pushMsg('assistant', 'Spreadsheet import cancel kar diya gaya hai.');
            setResult(null);
            return;
        }
        if (chip.action?.type === 'edit_bulk_tasks') {
            isEditingBulkRef.current = true;
            cancelSpeech();
            stop('chip-click');
            const isEn = (chip.action?.lang || sessionLangRef.current) === 'en';
            pushMsg('user', '✏️ Edit');
            const replyMsg = isEn
                ? 'Please tell me what changes you want to make. For example: "Task 2 due date tomorrow" or "Task 1 title XYZ".'
                : 'Ji batayein kya change karna hai? Jaise: "Task 2 ki due date kal kardo" ya "Task 1 ka title XYZ kardo".';
            const speechMsg = isEn
                ? 'Please tell me what changes you want to make.'
                : 'जी बताएं क्या बदलाव करने हैं? जैसे रो २ की ड्यू डेट कल कर दो।';
            const msgId = pushMsg('assistant', replyMsg);
            const canSpeak = Boolean(autoSpeakRef.current && listeningRef.current && !userMutedRef.current);
            if (canSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                spokenMessageIdsRef.current.add(msgId);
                speak(cleanForSpeech(speechMsg), cleanForSpeech(replyMsg));
            }
            inputRef.current?.focus();
            return;
        }
        if (chip.action?.type === 'cancel_bulk_tasks' || chip.action?.type === 'cancel' || chip.label === 'Cancel' || chip.label === '❌ Cancel') {
            handleCancel();
            return;
        }
        if (chip.action?.type === 'bulk_create_confirm') {
            const { tasks, taskType } = chip.action;
            const isEn = (chip.action?.lang || sessionLangRef.current) === 'en';
            if (!Array.isArray(tasks) || tasks.length === 0) {
                pushMsg('assistant', isEn ? 'No valid tasks found to create.' : 'Koi valid tasks nahi mile create karne ke liye.', { isError: true });
                return;
            }
            setCreating(true);
            setLoading(true);
            pushMsg('user', `✓ Create Tasks (${tasks.length} tasks)`);

            axiosInstance.post(AI_ENDPOINTS.BULK_CREATE, { tasks, taskType }).then(res => {
                setCreating(false);
                setLoading(false);
                if (res?.data?.tokenUsage) {
                    setTokenUsage(res.data.tokenUsage);
                }
                const count = res.data?.count || tasks.length;
                const successMsg = isEn
                    ? `🎉 Great! All **${count} tasks** have been successfully created!`
                    : `🎉 Badhiya! Sabhi **${count} tasks** successfully create ho gaye hain!`;
                const successSpeech = isEn
                    ? `All ${count} tasks have been successfully created!`
                    : `Sabhi ${count} tasks successfully create ho gaye hain!`;
                pushMsg('assistant', successMsg);

                const canSpeak = Boolean(autoSpeakRef.current && listeningRef.current && !userMutedRef.current);
                if (canSpeak) {
                    cancelSpeech();
                    speak(cleanForSpeech(successSpeech), cleanForSpeech(successMsg));
                }

                clearAllCaches();
                const currentUser = getUser();
                const currentSidebarConfig = getSidebarConfig();
                const allowed = filterWelcomeButtonsByPermissions(currentUser, { sidebarConfig: currentSidebarConfig, pagePermissions: getStoredPagePermissions(), companyDetails: getCompanyDetails(), language: isEn ? 'en' : 'hinglish' });
                setResult({
                    status: 'open',
                    field: 'welcome',
                    reply: successMsg,
                    speech: successSpeech,
                    speakText: successMsg,
                    chips: allowed,
                    draft: null,
                });
            }).catch(err => {
                setCreating(false);
                setLoading(false);
                const errMsg = err.response?.data?.message || err.message || (isEn ? 'Error creating bulk tasks' : 'Tasks create karne mein error aayi');
                pushMsg('assistant', `Error creating bulk tasks: ${errMsg}`, { isError: true });
            });
            return;
        }
        if (chip.action?.type === 'confirm') {
            handleConfirm(resultRef.current?.payload || result?.payload);
            return;
        }
        if (chip.action?.type === 'edit') {
            handleEdit();
            return;
        }
        if (chip.action?.type === 'reset') {
            resetFlow();
            sessionLangRef.current = 'en';
            currentSessionIdRef.current = null;
            lastCreatedTaskRef.current = null;
            const currentUser = getUser();
            const currentSidebarConfig = getSidebarConfig();
            const allowed = filterWelcomeButtonsByPermissions(currentUser, { sidebarConfig: currentSidebarConfig, pagePermissions: getStoredPagePermissions(), companyDetails: getCompanyDetails(), language: 'en' });
            const welcomeText = getRoleAwareGreeting(currentUser, new Date(), 'en');
            const msgId = pushMsg('assistant', welcomeText);
            if (autoSpeak && msgId && !spokenMessageIdsRef.current.has(msgId)) {
                spokenMessageIdsRef.current.add(msgId);
                cancelSpeech();
                speak(welcomeText, welcomeText);
            }
            setResult({
                status: 'open',
                field: 'welcome',
                reply: welcomeText,
                speech: welcomeText,
                speakText: welcomeText,
                chips: allowed,
                draft: null,
            });
            return;
        }
        if (chip.action?.type === 'finish_chain') {
            setResult(null);
            return;
        }
        if (chip.action?.type === 'pickProject' || chip.action?.pickProject) {
            const projectId = chip.action?.projectId || chip.action?.pickProject?.projectId || chip.value;
            sendTurn({
                action: chip.action,
                pick: { projectId },
                display: chip.label,
                source: turnSource,
            });
            return;
        }
        if (chip.action) {
            sendTurn({ action: chip.action, text: chip.label, display: chip.label, source: turnSource });
        } else if (chip.type === 'due') {
            sendTurn({
                action: { type: 'set', field: 'dueDateTime', value: chip.value },
                display: chip.label,
                source: turnSource,
            });
        } else if (result?.field === 'attachments' && chip.label.toLowerCase().includes('attach')) {
            fileInputRef.current?.click();
        } else {
            sendTurn({ text: chip.value || chip.label, display: chip.label, source: turnSource });
        }
    };

    const handlePick = (c) => {
        cancelAutoSend();
        cancelReadyCountdown();
        stop('chip-click');
        clearUserMute();
        inputSourceRef.current = 'chip';
        const turnSource = 'chip';
        if (c?.action) {
            sendTurn({
                action: c.action,
                pick: c.action.type === 'pickProject' || c.action.pickProject
                    ? { projectId: c.action.projectId || c.action.pickProject?.projectId }
                    : undefined,
                display: c.label || c.name || c.projectName,
                source: turnSource,
            });
            return;
        }
        if (resultRef.current?.field === 'project' || result?.field === 'project') {
            const pid = candidateId(c);
            sendTurn({
                action: { type: 'pickProject', projectId: pid },
                pick: { projectId: pid },
                display: c.projectName || c.name || c.label,
                source: turnSource,
            });
            return;
        }
        sendTurn({
            action: { type: 'set', field: 'assignee', value: candidateId(c) },
            pick: { assigneeId: candidateId(c) },
            display: c.name || c.label,
            source: turnSource,
        });
    };

    const onSubmit = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        cancelAutoSend();
        cancelReadyCountdown();
        if (loading) return;

        // Typing wins over voice: stop recording immediately and discard audio
        if (listening || isTranscribing) {
            stop('typed-send');
        }

        clearUserMute();
        isTypingRef.current = false;
        if (inputRef.current) {
            inputRef.current.value = '';
            inputRef.current.style.height = 'auto';
        }

        const trimmed = (input || '').trim();
        if (!trimmed) return;

        micModeRef.current = 'typed';
        inputSourceRef.current = 'typed';

        const isEditing = isEditingRef.current || Boolean(resultRef.current?.draft?.awaitingEdit || draftRef.current?.awaitingEdit);
        const isReady = !isEditing && (resultRef.current?.status === 'ready' || result?.status === 'ready');
        if (isEditing) {
            if (isExplicitCreatePhrase(trimmed)) {
                isEditingRef.current = false;
                pushMsg('user', trimmed);
                setInput('');
                handleConfirm(resultRef.current?.payload || result?.payload);
                return;
            }
            sendTurn({ text: input, source: 'typed', draftPatch: { awaitingEdit: true } });
            return;
        }
        if (isReady && !isAckOrPauseOnly(trimmed) && isConfirmationIntent(trimmed)) {
            pushMsg('user', trimmed);
            setInput('');
            handleConfirm(resultRef.current?.payload || result?.payload);
            return;
        }

        sendTurn({ text: input, source: 'typed' });
    };

    // Greeting on open (visible in messages list)
    useEffect(() => {
        if (!open) return;
        const user = getUser();
        const isPrivileged = isPrivilegedRoleUser(user);
        const isAccessDisabled = !isPrivileged && user?.aiConfig && user?.aiConfig?.enabled === false;

        if (isAccessDisabled) {
            const disabledMsg = "You don't have access to use CIIS AI. Please contact your company administrator.";
            setMessages([{ role: 'assistant', text: disabledMsg, id: 'msg_' + Date.now(), isError: true }]);
            setResult({
                status: 'blocked',
                field: 'blocked',
                reply: disabledMsg,
                speech: disabledMsg,
                speakText: disabledMsg,
                chips: [],
                draft: null,
            });
            setIsAiDisabled(true);
            return;
        }

        // Check AI plan entitlement & access immediately on open (always bypass GET cache)
        let cancelled = false;
        const fetchEntitlementUsage = () => {
            axiosInstance.get(AI_ENDPOINTS.TASK_AGENT_ENTITLEMENT, {
                noCache: true,
                _skipRequestCache: true,
                _skipErrorNotify: true,
            }).then(res => {
                if (cancelled) return;
                if (res?.data && res.data.hasAiAccess === false) {
                    const code = res.data.code || 'AI_SUBSCRIPTION_REQUIRED';
                    setIsAiDisabled(true);
                    setAiBlockCode(code);
                    userMutedRef.current = true;
                    setUserMuted(true);
                    cancelSpeech();
                    stop('cancelled');
                    if (code === 'AI_SUBSCRIPTION_REQUIRED') {
                        setMessages([]);
                        setResult({
                            status: 'blocked',
                            field: 'blocked',
                            reply: '',
                            speech: '',
                            speakText: '',
                            chips: [],
                            draft: null,
                        });
                    } else {
                        const disabledMsg = res.data.message || "You don't have access to use CIIS AI. Please contact your company administrator.";
                        setMessages([{ role: 'assistant', text: disabledMsg, id: 'msg_' + Date.now(), isError: true }]);
                        setResult({
                            status: 'blocked',
                            field: 'blocked',
                            reply: disabledMsg,
                            speech: disabledMsg,
                            speakText: disabledMsg,
                            chips: [],
                            draft: null,
                        });
                    }
                    return;
                }
                setIsAiDisabled(false);
                setAiBlockCode(null);
                if (res?.data?.tokenUsage) {
                    setTokenUsage(res.data.tokenUsage);
                }
            }).catch(() => { });
        };

        refreshEntitlementRef.current = fetchEntitlementUsage;
        fetchEntitlementUsage();

        // Fresh profile verification in background on drawer open
        const userId = user?._id || user?.id;
        if (userId && !isPrivileged && user?.companyRole !== 'client') {
            axiosInstance.get(`/users/profile/${userId}`).then(res => {
                const latest = res.data?.user || res.data?.data || res.data;
                if (latest?.aiConfig) {
                    const updatedUser = { ...user, aiConfig: latest.aiConfig };
                    if (accountStorage) {
                        try { accountStorage.setItem('user', JSON.stringify(updatedUser)); } catch { }
                    }
                    try { localStorage.setItem('user', JSON.stringify(updatedUser)); } catch { }
                    if (latest.aiConfig.enabled === false) {
                        const disabledMsg = "You don't have access to use CIIS AI. Please contact your company administrator.";
                        setMessages([{ role: 'assistant', text: disabledMsg, id: 'msg_' + Date.now(), isError: true }]);
                        setResult({
                            status: 'blocked',
                            field: 'blocked',
                            reply: disabledMsg,
                            speech: disabledMsg,
                            speakText: disabledMsg,
                            chips: [],
                            draft: null,
                        });
                        setIsAiDisabled(true);
                        cancelSpeech();
                        stop('cancelled');
                    }
                }
            }).catch(() => { });
        }

        if (messages.length === 0 && !isAiDisabled) {
            const sidebarConfig = getSidebarConfig();
            const allowed = filterWelcomeButtonsByPermissions(user, { sidebarConfig, pagePermissions: getStoredPagePermissions(), companyDetails: getCompanyDetails(), language: 'en' });
            const greetingText = getRoleAwareGreeting(user, new Date(), 'en');
            const greetingId = pushMsg('assistant', greetingText);

            setResult({
                status: 'open',
                field: 'welcome',
                reply: greetingText,
                speech: greetingText,
                speakText: greetingText,
                chips: allowed,
                draft: null,
            });

            // Dynamically ensure fresh sidebar permissions if local storage copy was missing or incomplete
            if (!Array.isArray(sidebarConfig?.menuItems) || sidebarConfig.menuItems.length === 0) {
                const comp = getCompanyDetails();
                const sidebarParams = getSidebarConfigParams(user, comp);
                if (sidebarParams) {
                    axiosInstance.get('/sidebar/config', {
                        params: sidebarParams
                    }).then(res => {
                        if (res?.data?.data?.menuItems) {
                            if (accountStorage) {
                                try { accountStorage.setItem('sidebarConfig', JSON.stringify(res.data.data)); } catch { }
                            }
                            try {
                                localStorage.setItem('sidebarConfig', JSON.stringify(res.data.data));
                            } catch { }
                            const refreshedAllowed = filterWelcomeButtonsByPermissions(user, {
                                sidebarConfig: res.data.data,
                                pagePermissions: getStoredPagePermissions(),
                                companyDetails: getCompanyDetails(),
                                language: 'en'
                            });
                            setResult(prev => (!prev?.draft?.intent ? { ...prev, chips: refreshedAllowed } : prev));
                        }
                    }).catch(() => { });
                }
            }

            if (autoSpeak && ttsSupported && greetingId && !spokenMessageIdsRef.current.has(greetingId)) {
                spokenMessageIdsRef.current.add(greetingId);
                cancelSpeech();
                const watchdog = createTtsWatchdog(() => {
                    cancelSpeech();
                    (ensureListeningRef.current || ensureListening)();
                }, greetingText.length);
                speak(greetingText, greetingText, () => {
                    watchdog.cancel();
                    (ensureListeningRef.current || ensureListening)();
                });
            }
        }
        return () => { cancelled = true; };
    }, [open, messages.length, isAiDisabled, pushMsg, variant, startWithMic, sttSupported, listening, start, autoSpeak, ttsSupported, userMuted, speak, cancelSpeech]);

    // Sync AI token usage and chat sessions live across Web & Mobile on focus, tab visibility, or socket events
    useEffect(() => {
        if (!open) return undefined;
        let disposed = false;
        const syncLiveState = () => {
            if (disposed) return;
            void refreshEntitlementRef.current?.();
            void refreshChatSessions();
        };
        const handleVisibilityChange = () => {
            if (typeof document !== 'undefined' && !document.hidden) {
                syncLiveState();
            }
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('focus', syncLiveState);
        }
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        let boundSocket = null;
        let socketRetryTimer = null;
        const handleUsageUpdated = (payload) => {
            if (!disposed && payload?.tokenUsage) {
                setTokenUsage(payload.tokenUsage);
            }
        };
        const handleSessionsUpdated = () => {
            if (!disposed) {
                void refreshChatSessions();
            }
        };
        const handleSocketConnect = () => {
            syncLiveState();
        };
        const attachSocketListeners = () => {
            if (disposed) return true;
            const s = socketService?.socket;
            if (!s) return false;
            boundSocket = s;
            s.on('ai:usage-updated', handleUsageUpdated);
            s.on('ai:sessions-updated', handleSessionsUpdated);
            s.on('connect', handleSocketConnect);
            return true;
        };
        if (!attachSocketListeners()) {
            socketRetryTimer = setInterval(() => {
                if (attachSocketListeners()) {
                    clearInterval(socketRetryTimer);
                    socketRetryTimer = null;
                }
            }, 500);
        }

        return () => {
            disposed = true;
            if (typeof window !== 'undefined') {
                window.removeEventListener('focus', syncLiveState);
            }
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
            if (socketRetryTimer) {
                clearInterval(socketRetryTimer);
                socketRetryTimer = null;
            }
            if (boundSocket) {
                boundSocket.off('ai:usage-updated', handleUsageUpdated);
                boundSocket.off('ai:sessions-updated', handleSessionsUpdated);
                boundSocket.off('connect', handleSocketConnect);
            }
        };
    }, [open, refreshChatSessions]);

    // When re-opening drawer that was previously closed: resume listening if in voice mode and not muted
    const prevOpenRef = useRef(open);
    useEffect(() => {
        const wasClosed = !prevOpenRef.current && open;
        prevOpenRef.current = open;
        if (wasClosed && messages.length > 0 && autoSpeak && sttSupported && !userMutedRef.current) {
            const t = setTimeout(() => {
                micModeRef.current = 'voice';
                start({ force: true })?.catch?.(() => { });
            }, 300);
            return () => clearTimeout(t);
        }
    }, [open, messages.length, autoSpeak, sttSupported, userMuted, start]);

    // Live display of interim text in browser engine mode or live speech
    useEffect(() => {
        if (listening && interim) {
            setLiveTranscriptText(interim);
            if (engine === 'browser') {
                setInput(interim);
            }
        }
    }, [listening, interim, engine]);

    // On drawer close: cancel speech, stop listening, release mic stream
    useEffect(() => {
        if (!open) {
            cancelSpeech();
            stop('drawer-closed');
            cancelAutoSend();
            cancelReadyCountdown();
            setIsPaused(false);
            setLiveTranscriptText('');
            setEnHindiHint(null);
        }
    }, [open, cancelSpeech, stop, cancelAutoSend, cancelReadyCountdown, setIsPaused]);

    // Lifecycle guards: Tab visibility change & page unload (stop mic and speech)
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.hidden) {
                cancelSpeech();
                stop('tab-hidden');
            }
        };

        const handleUnloadOrLogout = () => {
            cancelSpeech();
            stop('unload');
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('beforeunload', handleUnloadOrLogout);
        window.addEventListener('ciis-auth-changed', handleUnloadOrLogout);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('beforeunload', handleUnloadOrLogout);
            window.removeEventListener('ciis-auth-changed', handleUnloadOrLogout);
            cancelSpeech();
            stop('unmount');
        };
    }, [cancelSpeech, stop]);

    // Auto scroll list to bottom
    useEffect(() => {
        const el = listRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [messages, result, loading]);

    // Focus trap & Esc to close
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') {
                cancelSpeech();
                stop('escape');
                onClose?.();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose, cancelSpeech, stop]);

    // Fall back to typed mode on permission denial: focus input
    useEffect(() => {
        if (speechError === 'not-allowed') {
            inputRef.current?.focus();
        }
    }, [speechError]);

    // Drag-and-drop handlers
    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleAddFiles(Array.from(e.dataTransfer.files));
        }
    };

    const status = result?.status;
    const currentUser = getUser();
    const currentSidebarConfig = getSidebarConfig();
    const currentLang = sessionLangRef.current || 'en';
    const allowedWelcomeButtons = filterWelcomeButtonsByPermissions(currentUser, {
        sidebarConfig: currentSidebarConfig,
        pagePermissions: getStoredPagePermissions(),
        companyDetails: getCompanyDetails(),
        language: currentLang
    });
    const chips = Array.isArray(result?.chips) && result?.chips.length > 0
        ? result.chips
        : ((!result?.draft || !result?.draft?.intent) ? allowedWelcomeButtons : []);
    const candidates = status === 'needs_disambiguation' ? result?.candidates || [] : [];
    const currentDraft = result?.draft || draftRef.current || {};

    const micErrorText =
        speechError === 'not-allowed'
            ? 'Mic permission nahi mili. Aap type karke task bana sakte hain.'
            : speechError === 'no-speech'
                ? 'Kuch sunai nahi diya, dobara try karein.'
                : speechError && speechError !== 'aborted'
                    ? 'Mic mein problem aayi: ' + speechError
                    : null;

    const isChromeOrEdge =
        typeof navigator !== 'undefined' &&
        /chrome|edg/i.test(navigator.userAgent) &&
        !/firefox|opr|brave/i.test(navigator.userAgent);

    const browserHint =
        engine === 'browser' && !isChromeOrEdge
            ? 'Browser voice input Chrome aur Edge mein best chalta hai. Whisper engine choose karein agar text miss ho raha ho.'
            : null;

    // Determine central mic orb state: strictly synchronized with listening and speaking
    let orbState = 'paused';
    if (isTranscribing || loading || creating) {
        orbState = 'thinking';
    } else if (isSpeaking) {
        orbState = 'speaking';
    } else if (listening) {
        orbState = 'listening';
    } else {
        orbState = 'paused';
    }

    const handleOrbClick = () => {
        cancelReadyCountdown();
        setSpeechError?.(null);
        setNotice(null);
        if (listening) {
            stop('manual');
            setIsPaused(true);
        } else if (isSpeaking) {
            cancelSpeech();
            clearUserMute();
            start({ force: true });
        } else {
            setIsPaused(false);
            setNotice(null);
            clearUserMute();
            start({ force: true });
        }
    };

    // Cycle language: hi-IN -> en-IN -> auto -> hi-IN
    const cycleLanguage = () => {
        setSpeechError?.(null);
        setNotice(null);
        setLang((curr) => {
            if (curr === 'hi-IN' || curr === 'hi') return 'en-IN';
            if (curr === 'en-IN' || curr === 'en') return 'auto';
            return 'hi-IN';
        });
    };

    const formatDueChip = (iso) => {
        if (!iso) return null;
        try {
            const d = new Date(iso);
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ', ' + d.toLocaleDateString([], { month: 'short', day: 'numeric' });
        } catch {
            return String(iso);
        }
    };

    return {
        // States
        messages,
        setMessages,
        input,
        setInput,
        loading,
        creating,
        uploadProgress,
        result,
        autoSpeak,
        setAutoSpeak,
        autoSendVoice,
        setAutoSendVoice,
        autoSendCountdown,
        readyCountdown,
        files,
        setFiles,
        voiceNoteBlob,
        setVoiceNoteBlob,
        isDragOver,
        fileError,
        setFileError,
        highlightPaperclip,
        liveTranscriptText,
        setLiveTranscriptText,
        enHindiHint,
        setEnHindiHint,
        // Refs
        draftRef,
        resultRef,
        listRef,
        inputRef,
        fileInputRef,
        sendRef,
        confirmHandlerRef,
        isCreatingRef,
        // Speech hook values
        engine,
        setEngine,
        lang,
        setLang,
        sttSupported,
        ttsSupported,
        listening,
        listeningRef,
        isTranscribing,
        isSpeaking,
        isSpeakingRef,
        micSkipReason,
        micPermission,
        lastTranscriptDiag,
        ensureListening,
        pendingStartRef,
        isPaused,
        setIsPaused,
        userMuted,
        setUserMuted,
        clearUserMute,
        isTypingRef,
        interim,
        audioLevel,
        durationSeconds,
        speechError,
        setSpeechError,
        speechNotice,
        setNotice,
        start,
        stop,
        speak,
        cancelSpeech,
        recordingVoiceNote,
        sttUploadCount,
        resetSttUploadCount,
        vadStats,
        // Handlers
        sendTurn,
        handleFinalTranscript,
        handleAddFiles,
        handleRemoveFile,
        toggleVoiceNote,
        handleConfirm,
        handleCancel,
        handleEdit,
        handleChip,
        handlePick,
        onSubmit,
        handleOrbClick,
        cycleLanguage,
        resetFlow,
        cancelAutoSend,
        cancelReadyCountdown,
        pushMsg,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        // Derived values
        status,
        chips,
        candidates,
        currentDraft,
        micErrorText,
        browserHint,
        orbState,
        formatDueChip,
        voiceInfo,
        isAiDisabled,
        aiBlockCode,
        tokenUsage,
        // Chat History & Sessions
        chatSessions,
        loadChatSession,
        deleteChatSession,
        startNewChat,
        refreshChatSessions,
    };
}
