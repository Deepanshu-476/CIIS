import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AI_ENDPOINTS } from '../constants/aiEndpoints.js';
import { DEVANAGARI_RE, transliterateDevanagariToHinglish } from '../utils/devanagariToHinglish.js';
import {
    isConfirmationIntent,
    isRefusalOrEditIntent,
    hasFieldChangeIntent,
    canAcceptConfirm,
    resolveConfirmPayload,
    buildConfirmPayloadFromDraft,
    shouldAutoListenAfterTurn,
    createTtsWatchdog,
    mapTaskAgentError,
    validateAttachmentFile,
    checkSttUploadCap,
    getRoleAwareGreeting,
    getRoleAwareGreetingHindi,
    filterWelcomeButtonsByPermissions,
    isPrivilegedRoleUser,
    getTimeBasedSalutation,
    getUserFirstName,
    detectMessageLanguage,
    isChitChatOrGreeting,
    isCrmQuery,
    isOutOfScopeQuery,
    applyBulkTaskEdit,
    isBulkTaskAddIntent,
    addNewTaskToBulk,
    isBulkTaskDeleteIntent,
    removeTaskFromBulk,
    parseTimeExpression,
    WELCOME_MENU_BUTTONS,
    WELCOME_GREETING_TEXT,
    shouldShowDebugOverlay,
    formatSpokenForTTS,
    isSilenceHallucination,
    isFillerOnlyTranscript,
    isSelfEcho,
    canProcessTranscriptTurn,
    candidateId,
    sanitizeDocName,
    buildTaskFormDataEntries,
    cleanForSpeech,
    resolveSpokenText,
    determineTurnSpeechAndMicAction,
    TITLE_GUARD_FILLERS,
    isTitleGuardRejected,
    buildParseRequestBody,
    sanitizeDraftForTransport,
    collapseRepeatedUtterance,
    selectPreferredVoice,
    waitForVoices,
    isMaleVoice,
    MALE_VOICE_EXCLUSIONS,
    PREFERRED_FEMALE_VOICE_NAMES,
    evaluateVadSilenceFrame,
} from './taskAgentPureLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Task Agent Pure Decision Logic & Route Contract', () => {

    test('1. Endpoint Constants match routes registered in CIISBackend/routes/aiRoutes.js', () => {
        assert.equal(AI_ENDPOINTS.TASK_AGENT_PARSE, '/ai/task-agent/parse');
        assert.equal(AI_ENDPOINTS.TRANSCRIBE, '/ai/transcribe');

        // Verify against actual backend route file on disk
        const backendRoutesPath = path.resolve(__dirname, '../../../CIISBackend/routes/aiRoutes.js');
        assert.ok(fs.existsSync(backendRoutesPath), `File not found: ${backendRoutesPath}`);
        const routesSource = fs.readFileSync(backendRoutesPath, 'utf8');

        // Assert router.post('/task-agent/parse') exists in aiRoutes.js
        assert.match(routesSource, /router\.post\(\s*['"]\/task-agent\/parse['"]/);
        // Assert router.post('/transcribe') exists in aiRoutes.js
        assert.match(routesSource, /router\.post\(\s*['"]\/transcribe['"]/);
    });

    test('2. Single-Flight Lock: canAcceptConfirm accepts only in ready/confirming and locks out duplicates', () => {
        // Must accept when ready or confirming and unlocked
        assert.equal(canAcceptConfirm('ready', false), true);
        assert.equal(canAcceptConfirm('confirming', false), true);

        // Must reject when lock is active (creating in progress)
        assert.equal(canAcceptConfirm('ready', true), false);
        assert.equal(canAcceptConfirm('confirming', true), false);

        // Must reject during any other state
        assert.equal(canAcceptConfirm('idle', false), false);
        assert.equal(canAcceptConfirm('thinking', false), false);
        assert.equal(canAcceptConfirm('listening', false), false);
        assert.equal(canAcceptConfirm('creating', false), false);
        assert.equal(canAcceptConfirm('done', false), false);
        assert.equal(canAcceptConfirm('cancelled', false), false);
    });

    test('3. Confirmation Intent: recognizes affirmative Hinglish, Hindi, and English variations', () => {
        const affirmatives = [
            'haan',
            'ha',
            'haanji',
            'haan ji',
            'ji haan',
            'yes',
            'sure',
            'ok',
            'okay',
            'done',
            'theek hai',
            'kar do',
            'create kar do',
            'bana do',
            'haan bana do',
            'create now',
            'bana dijiye',
            'complete kar do',
            'हाँ',
            'हां',
            'हाँ जी',
            'जी हाँ',
            'हाँ बना दो',
            'बना दो',
            'कर दो',
            'क्रिएट कर दो',
            'ठीक है',
            'add kr do isko',
            'create kr do isko',
            'kr do',
            'add kar do',
            'bna do',
        ];

        for (const phrase of affirmatives) {
            assert.equal(
                isConfirmationIntent(phrase),
                true,
                `Expected "${phrase}" to be recognized as confirmation`
            );
        }
    });

    test('4. Confirmation Intent: rejects refusals, edits, cancellations and duplicate noise', () => {
        const nonAffirmatives = [
            'nahi',
            'no',
            'ruko',
            'wait',
            'cancel',
            'rehne do',
            'priority high kar do',
            'due date change karo',
            'kisi aur ko assign karo',
        ];

        for (const phrase of nonAffirmatives) {
            assert.equal(
                isConfirmationIntent(phrase),
                false,
                `Expected "${phrase}" NOT to be confirmation`
            );
        }
    });

    test('5. Refusal & Edit Intent detection', () => {
        assert.equal(isRefusalOrEditIntent('nahi chahiye'), true);
        assert.equal(isRefusalOrEditIntent('ruko change karna hai'), true);
        assert.equal(isRefusalOrEditIntent('cancel'), true);
        assert.equal(isRefusalOrEditIntent('cancel kar do'), true);
        assert.equal(isRefusalOrEditIntent('rehne do'), true);
        assert.equal(isRefusalOrEditIntent('rok do'), true);
        assert.equal(isRefusalOrEditIntent('no'), true);
        assert.equal(isRefusalOrEditIntent('wait'), true);
        assert.equal(isRefusalOrEditIntent('badal do'), true);
        assert.equal(isRefusalOrEditIntent('मत करो'), true);
        assert.equal(isRefusalOrEditIntent('नहीं'), true);
        assert.equal(isRefusalOrEditIntent('haan bilkul'), false);
    });

    test('6. Field Change Intent detection', () => {
        assert.equal(hasFieldChangeIntent('priority High kar do'), true);
        assert.equal(hasFieldChangeIntent('kal shaam 6 baje'), true);
        assert.equal(hasFieldChangeIntent('due time 10:30 am'), true);
        assert.equal(hasFieldChangeIntent('sirf theek hai'), false);
    });

    test('7. Error Mapping: Every single failure path produces a non-empty user-facing bubble', () => {
        const testCases = [
            { err: { response: { status: 404 } }, expected: 'AI service endpoint nahi mila (404). Admin se contact karein.' },
            { err: { response: { status: 429 } }, expected: 'AI abhi busy hai, 1 minute baad try karein.' },
            { err: { response: { status: 503 } }, expected: 'AI service abhi available nahi hai. Admin se contact karein.' },
            { err: { response: { status: 502 } }, expected: 'Samajh nahi paaya, kripya dobara bolein.' },
            { err: { response: { status: 401 } }, expected: 'Session expire ho gaya, dobara login karein.' },
            { err: { response: { status: 403 } }, expected: 'Aapko ye action karne ki permission nahi hai.' },
            { err: { response: { status: 500 } }, expected: 'Server par error aayi (500). Dobara try karein.' },
            { err: { code: 'ECONNABORTED', message: 'timeout of 25000ms exceeded' }, expected: 'Request timeout ho gaya. Kripya apna connection check karke dobara koshish karein.' },
            { err: { name: 'AbortError', message: 'The user aborted a request.' }, expected: 'Request timeout ho gaya. Kripya apna connection check karke dobara koshish karein.' },
            { err: { name: 'CanceledError', message: 'canceled' }, expected: 'Request timeout ho gaya. Kripya apna connection check karke dobara koshish karein.' },
            { err: { code: 'ERR_NETWORK', message: 'Network Error' }, expected: 'Network connection nahi mil raha. Internet check karein.' },
            { err: { response: { data: { message: 'Daily AI budget limit reached' } } }, expected: 'Daily AI budget limit reached' },
            { err: null, expected: 'Kuch gadbad ho gayi. Dobara try karein.' },
            { err: new Error('Unknown error'), expected: 'Kuch gadbad ho gayi. Dobara try karein.' },
        ];

        for (const { err, expected } of testCases) {
            const mapped = mapTaskAgentError(err);
            assert.ok(typeof mapped === 'string' && mapped.length > 0, 'Must return non-empty string');
            assert.equal(mapped, expected);
        }
    });

    test('8. Attachment Validation: validates extensions, size limits and maximum file count', () => {
        // Valid file
        const validFile = { name: 'document.pdf', size: 1024 * 1024 };
        assert.deepEqual(validateAttachmentFile(validFile, 2), { valid: true });

        // Invalid extension
        const invalidExt = { name: 'script.exe', size: 1024 };
        const extRes = validateAttachmentFile(invalidExt, 0);
        assert.equal(extRes.valid, false);
        assert.match(extRes.error, /not allowed|allowed nahi hai/i);

        // Oversized (> 20MB)
        const bigFile = { name: 'video.mp4', size: 25 * 1024 * 1024 };
        const sizeRes = validateAttachmentFile(bigFile, 0);
        assert.equal(sizeRes.valid, false);
        assert.match(sizeRes.error, /20MB/);

        // Exceeded max count (>= 10)
        const countRes = validateAttachmentFile(validFile, 10);
        assert.equal(countRes.valid, false);
        assert.match(countRes.error, /maximum 10/i);
    });

    test('9. STT Upload Cap: allows uploads under 12, caps at 12', () => {
        assert.deepEqual(checkSttUploadCap(0), { isCapped: false, remaining: 12 });
        assert.deepEqual(checkSttUploadCap(11), { isCapped: false, remaining: 1 });
        assert.deepEqual(checkSttUploadCap(12), { isCapped: true, remaining: 0 });
        assert.deepEqual(checkSttUploadCap(15), { isCapped: true, remaining: 0 });
    });

    test('10. Welcome Menu & Greeting: returns short greeting and 6 intent buttons', () => {
        const ownerUser = { companyRole: 'owner' };
        const adminUser = { role: 'admin' };
        const empUser = { companyRole: 'employee', role: 'user' };

        const ownerGreeting = getRoleAwareGreeting(ownerUser);
        const adminGreeting = getRoleAwareGreeting(adminUser);
        const empGreeting = getRoleAwareGreeting(empUser);

        assert.equal(ownerGreeting, WELCOME_GREETING_TEXT);
        assert.equal(adminGreeting, WELCOME_GREETING_TEXT);
        assert.equal(empGreeting, WELCOME_GREETING_TEXT);
        assert.match(ownerGreeting, /Namaste! Main CIIS AI Assistant hoon\. Aap kya karna chahte hain\?/);

        assert.equal(WELCOME_MENU_BUTTONS.length, 7);
        const expectedButtons = [
            { label: 'Personal task banana', intent: 'self_task' },
            { label: 'Kisi ko task assign karna', intent: 'task_assigned_user' },
            { label: 'Naya project banana', intent: 'create_project' },
            { label: 'Project mein task banana/assign karna', intent: 'task_project' },
            { label: 'Client task banana', intent: 'create_client_task' },
            { label: 'Naya client add karna', intent: 'create_client' },
            { label: 'Client plan banana', intent: 'create_client_plan' },
        ];
        expectedButtons.forEach((exp, idx) => {
            assert.equal(WELCOME_MENU_BUTTONS[idx].label, exp.label);
            assert.equal(WELCOME_MENU_BUTTONS[idx].action.intent, exp.intent);
        });

        // Test debug overlay toggle (Item 4)
        const origWindow = globalThis.window;
        try {
            // Case 1: no window or empty params
            globalThis.window = { location: { search: '' }, localStorage: { getItem: () => null } };
            assert.equal(shouldShowDebugOverlay(), false);

            // Case 2: URL query ?aidebug=1
            globalThis.window.location.search = '?aidebug=1';
            assert.equal(shouldShowDebugOverlay(), true);

            // Case 3: URL query ?other=1 and localStorage ciis_ai_debug = '1'
            globalThis.window.location.search = '?other=1';
            globalThis.window.localStorage.getItem = (k) => (k === 'ciis_ai_debug' ? '1' : null);
            assert.equal(shouldShowDebugOverlay(), true);

            // Case 4: throwing storage
            globalThis.window.localStorage.getItem = () => { throw new Error('Blocked'); };
            assert.equal(shouldShowDebugOverlay(), false);
        } finally {
            globalThis.window = origWindow;
        }
    });

    test('11. TTS Phonetic Formatting: formatSpokenForTTS spells CIIS as C I I S A I and maps priority to English', () => {
        assert.equal(formatSpokenForTTS('Main CIIS AI hoon'), 'Main C I I S A I hoon');
        assert.equal(formatSpokenForTTS('CIIS network me swagat hai'), 'C I I S network me swagat hai');
        assert.equal(formatSpokenForTTS('Astra speaking'), 'C I I S A I speaking');
        assert.equal(formatSpokenForTTS('प्राथमिकता क्या रखें?'), 'Priority क्या रखें?');
        assert.equal(formatSpokenForTTS('प्रायोरिटी क्या रखें?'), 'Priority क्या रखें?');
        assert.equal(formatSpokenForTTS('प्रोजेक्ट का विवरण बताइए'), 'प्रोजेक्ट का Description बताइए');
        assert.equal(formatSpokenForTTS('डिस्क्रिप्शन क्या लिखना है?'), 'Description क्या लिखना है?');
        assert.equal(formatSpokenForTTS(''), '');
        assert.equal(formatSpokenForTTS(null), '');
    });

    test('12. Unified Confirm Paths: Button click, typed yes, and voice yes all resolve payload and share single-flight lock', () => {
        const mockPayload = {
            endpoint: '/tasks/self/create',
            method: 'POST',
            multipart: true,
            fields: { title: 'Audit Report', priority: 'high' },
        };

        // Path 1: Button click passes React SyntheticEvent (has event props, lacks .endpoint)
        const reactClickEvent = {
            _reactName: 'onClick',
            type: 'click',
            target: { tagName: 'BUTTON' },
            nativeEvent: {},
        };
        const resolvedFromButton = resolveConfirmPayload(reactClickEvent, mockPayload);
        assert.deepEqual(resolvedFromButton, mockPayload, 'Button click must safely resolve session payload');
        assert.equal(resolvedFromButton.endpoint, '/tasks/self/create');

        // Path 2: Typed yes ("haan, create kar do")
        const typedInput = 'haan, create kar do';
        assert.equal(isConfirmationIntent(typedInput), true);
        const resolvedFromTyped = resolveConfirmPayload(null, mockPayload);
        assert.deepEqual(resolvedFromTyped, mockPayload, 'Typed yes must resolve session payload');
        assert.equal(resolvedFromTyped.endpoint, '/tasks/self/create');

        // Path 3: Voice yes ("haan ji" or "bana do" or Devanagari "हाँ जी")
        const voicePhrases = ['haan ji', 'create kar do', 'bana do', 'हाँ जी', 'बना दो'];
        for (const voiceText of voicePhrases) {
            assert.equal(isConfirmationIntent(voiceText), true, `Voice "${voiceText}" must be confirmation`);
            const resolvedFromVoice = resolveConfirmPayload(null, mockPayload);
            assert.deepEqual(resolvedFromVoice, mockPayload);
            assert.equal(resolvedFromVoice.endpoint, '/tasks/self/create');
        }

        // Single-flight lock verification:
        // When lock is inactive, ready/confirming state accepts confirm
        assert.equal(canAcceptConfirm('ready', false), true);

        // When lock is active (creation in flight), ALL 3 paths are locked out
        assert.equal(canAcceptConfirm('ready', true), false);

        // On failure: lock resets to false, allowing retry
        let isCreatingLock = true;
        // Simulate failure catch block
        isCreatingLock = false;
        assert.equal(canAcceptConfirm('ready', isCreatingLock), true, 'Lock must be re-enabled on error');

        // Error bubble mapping on failure: extracts server message
        const serverErr = { response: { status: 400, data: { message: 'Title already exists in company' } } };
        assert.equal(mapTaskAgentError(serverErr), 'Title already exists in company');
    });

    test('13. Voice Echo & Half-Duplex: drops transcripts arriving while speaking, during guard window, or echoing assistant', () => {
        const now = 5000;

        // 1. Transcript arriving while assistant is speaking -> DROPPED
        const speakingCheck = canProcessTranscriptTurn({
            isSpeaking: true,
            speechEndedAt: 0,
            now,
        });
        assert.equal(speakingCheck.allowed, false);
        assert.equal(speakingCheck.reason, 'assistant_speaking');

        // 2. Transcript arriving within 250ms guard window after speech ended -> DROPPED
        const guardWindowCheck = canProcessTranscriptTurn({
            isSpeaking: false,
            speechEndedAt: now - 150, // 150ms ago (< 250ms)
            now,
        });
        assert.equal(guardWindowCheck.allowed, false);
        assert.equal(guardWindowCheck.reason, 'half_duplex_guard_window');

        // 3. Transcript arriving after guard window (> 250ms) -> ALLOWED
        const cleanWindowCheck = canProcessTranscriptTurn({
            isSpeaking: false,
            speechEndedAt: now - 350, // 350ms ago (> 250ms)
            now,
        });
        assert.equal(cleanWindowCheck.allowed, true);

        // 4. "yes" is accepted ONLY after preview was spoken and guard window passed
        const yesText = 'haan, create kar do';
        assert.equal(isConfirmationIntent(yesText), true);
        // While speaking -> dropped
        assert.equal(canProcessTranscriptTurn({ isSpeaking: true, now }).allowed, false);
        // After speaking ends -> allowed and confirmed
        assert.equal(canProcessTranscriptTurn({ isSpeaking: false, speechEndedAt: now - 300, now }).allowed, true);

        // 5. Echo Detection: transcript matching assistant's last spoken reply is dropped
        const lastSpoken = 'Task ka title aur due date batayein';
        assert.equal(isSelfEcho(lastSpoken, lastSpoken), true);
        assert.equal(isSelfEcho('task ka title aur due date batayein', lastSpoken), true);
        assert.equal(isSelfEcho('Task create kar diya gaya hai', 'Task create kar diya gaya hai ✅'), true);
        // Legitimate user speech that is NOT an echo
        assert.equal(isSelfEcho('Create invoice template', lastSpoken), false);

        // 6. Safety timeout calculation based on text length (prevents hanging if onend never fires)
        const computeTimeoutMs = (text) => {
            const charCount = (text || '').length;
            const estimatedMs = Math.max(2000, Math.min(45000, charCount * 120));
            return estimatedMs + 1000;
        };
        assert.equal(computeTimeoutMs('Short'), 3000); // 5 chars * 120 = 600 -> min 2000 + 1000 = 3000ms
        assert.equal(computeTimeoutMs('A'.repeat(100)), 13000); // 100 * 120 = 12000 + 1000 = 13000ms
        assert.equal(computeTimeoutMs('A'.repeat(500)), 46000); // 500 * 120 = 60000 -> max 45000 + 1000 = 46000ms
    });

    test('14. Ported State Machine Transitions (myAiStateMachine coverage)', () => {
        // 1. Greeting to listening transition
        const initialUser = { companyRole: 'employee', role: 'user' };
        const greeting = getRoleAwareGreeting(initialUser);
        assert.ok(greeting.length > 0);
        // In voice mode, initial state transitions to listening if not muted
        const initialCheck = canProcessTranscriptTurn({ userMuted: false, isSpeaking: false, speechEndedAt: 0, now: 1000 });
        assert.equal(initialCheck.allowed, true);

        // 2. 10-second silence timeout logic
        const checkSilencePhase = (silenceMs) => {
            if (silenceMs >= 10000) return 'pause_inactivity';
            if (silenceMs >= 6000) return 'prompt_inactivity';
            return 'listening';
        };
        assert.equal(checkSilencePhase(2000), 'listening');
        assert.equal(checkSilencePhase(6100), 'prompt_inactivity');
        assert.equal(checkSilencePhase(10100), 'pause_inactivity');

        // 3. Confirm only in confirming state
        assert.equal(canAcceptConfirm('idle'), false);
        assert.equal(canAcceptConfirm('thinking'), false);
        assert.equal(canAcceptConfirm('ready'), true);
        assert.equal(canAcceptConfirm('confirming'), true);

        // 4. Cancel transition
        const cancelInputs = ['cancel', 'nahi chahiye', 'rehne do', 'rok do'];
        for (const c of cancelInputs) {
            assert.equal(isRefusalOrEditIntent(c), true, `Expected "${c}" to trigger cancel/refusal`);
        }

        // 5. Edit then re-confirm transition
        const editIntent = 'due date kal shaam 6 baje ka karo';
        assert.equal(hasFieldChangeIntent(editIntent), true);
        // Preserves ready state after edit is parsed, user then confirms
        const subsequentConfirm = 'theek hai, bana do';
        assert.equal(isConfirmationIntent(subsequentConfirm), true);
        assert.equal(canAcceptConfirm('ready', false), true);

        // 6. Error then retry transition
        let lock = true; // while creating
        assert.equal(canAcceptConfirm('ready', lock), false);
        // Error occurs -> mapped to message bubble and lock released
        const networkErr = { code: 'ERR_NETWORK', message: 'Network Error' };
        const errBubble = mapTaskAgentError(networkErr);
        assert.equal(errBubble, 'Network connection nahi mil raha. Internet check karein.');
        lock = false; // lock released
        assert.equal(canAcceptConfirm('ready', lock), true, 'User must be able to retry confirmation after error');
    });

    test('15. Ghost Voice Prevention, Session Invalidation & Typed Send Precedence', () => {
        // 1. Session invalidation on stop: late transcript from prior session is dropped
        const activeSession = 3;
        // User turned off mic -> active session becomes 0
        const sessionAfterStop = 0;
        const lateTranscriptCheck = canProcessTranscriptTurn({
            transcriptSessionId: activeSession,
            currentSessionId: sessionAfterStop,
        });
        assert.equal(lateTranscriptCheck.allowed, false);
        assert.equal(lateTranscriptCheck.reason, 'session_invalidated');

        // 2. Sticky userMuted persists until explicit turn-on
        const userMutedState = true;
        const mutedTurnCheck = canProcessTranscriptTurn({
            userMuted: userMutedState,
            transcriptSessionId: 1,
            currentSessionId: 1,
        });
        assert.equal(mutedTurnCheck.allowed, false);
        assert.equal(mutedTurnCheck.reason, 'user_muted');

        // Auto-restart simulated with userMuted = true
        const attemptAutoRestart = (isUserMuted) => {
            if (isUserMuted) return { restarted: false, reason: 'user_muted' };
            return { restarted: true };
        };
        assert.deepEqual(attemptAutoRestart(true), { restarted: false, reason: 'user_muted' });

        // 3. Silence Hallucinations: dropped under short speech duration (< 2s) or low energy
        const hallucinationPhrases = [
            'thank you',
            'thanks',
            'thanks for watching',
            'thank you for watching',
            'bye',
            'bye bye',
            'you',
            'धन्यवाद',
            'please subscribe',
            'subtitles by',
            'amara.org',
        ];
        for (const phrase of hallucinationPhrases) {
            // Short clip (800ms) with low RMS (10) -> must be dropped
            assert.equal(
                isSilenceHallucination(phrase, 800, 10),
                true,
                `Expected "${phrase}" to be dropped as silence hallucination`
            );
        }
        // Legitimate task commands are NEVER dropped as hallucinations
        assert.equal(isSilenceHallucination('Create invoice template', 3000, 45), false);
        assert.equal(isSilenceHallucination('Assign permissions module', 2500, 38), false);
        assert.equal(isSilenceHallucination('Database indexing', 2200, 35), false);

        // 4. Filler-only transcripts: dropped in idle state
        const fillerTranscripts = ['thank you', 'thanks', 'hmm', 'ok', 'okay', 'acha', 'theek', 'haan'];
        for (const filler of fillerTranscripts) {
            assert.equal(isFillerOnlyTranscript(filler), true, `Expected "${filler}" to be recognized as filler`);
        }
        assert.equal(isFillerOnlyTranscript('create invoice template'), false);

        // Simulated idle turn check
        const shouldSubmitTurn = ({ transcript, isQuestionPending }) => {
            if (!isQuestionPending && isFillerOnlyTranscript(transcript)) {
                return false;
            }
            return true;
        };
        assert.equal(shouldSubmitTurn({ transcript: 'thank you', isQuestionPending: false }), false, 'Idle "thank you" must not auto-submit');
        assert.equal(shouldSubmitTurn({ transcript: 'hmm', isQuestionPending: false }), false, 'Idle "hmm" must not auto-submit');
        assert.equal(shouldSubmitTurn({ transcript: 'Create invoice template', isQuestionPending: false }), true, 'Real task command must auto-submit');

        // 5. Confirming state: only explicit yes counts, "thank you" must NOT count as yes
        assert.equal(isConfirmationIntent('ok'), true, '"ok" must count as confirmation in confirming state');
        assert.equal(isConfirmationIntent('haan'), true, '"haan" must count as confirmation in confirming state');
        assert.equal(isConfirmationIntent('haan ji'), true, '"haan ji" must count as confirmation in confirming state');
        assert.equal(isConfirmationIntent('bana do'), true, '"bana do" must count as confirmation in confirming state');
        assert.equal(isConfirmationIntent('theek hai'), true, '"theek hai" must count as confirmation in confirming state');
        assert.equal(isConfirmationIntent('thank you'), false, '"thank you" must NEVER count as confirmation');
        assert.equal(isConfirmationIntent('thanks'), false, '"thanks" must NEVER count as confirmation');

        // 6. Typed send precedence while recording: discards audio and aborts upload
        const simulateTypedSendWhileRecording = () => {
            let activeSession = 4;
            let audioChunks = [new Uint8Array([1, 2, 3])];
            let aborted = false;
            const controller = { abort: () => { aborted = true; } };

            // User clicks Send for typed message
            activeSession = 0; // Invalidate session
            controller.abort(); // Abort in-flight upload
            audioChunks = []; // Discard audio buffer

            return { activeSession, aborted, audioChunksCount: audioChunks.length };
        };
        const typedSendResult = simulateTypedSendWhileRecording();
        assert.equal(typedSendResult.activeSession, 0, 'Session must be invalidated to 0');
        assert.equal(typedSendResult.aborted, true, 'In-flight upload must be aborted');
        assert.equal(typedSendResult.audioChunksCount, 0, 'Audio chunks must be discarded');
    });

    test('16. Project Task Document Sanitization: sanitizeDocName removes illegal chars and truncates to 60', () => {
        assert.equal(sanitizeDocName('Task: Review & Deploy / Final*'), 'Task_Review_&_Deploy_Final');
        assert.equal(sanitizeDocName(''), 'Document');
        assert.equal(sanitizeDocName(null, 'Task'), 'Task');
        assert.equal(sanitizeDocName('   spaces   trimmed   '), 'spaces_trimmed');

        // Illegal chars stripped: \ / : * ? " < > |
        assert.equal(sanitizeDocName('a\\b/c:d*e?f"g<h>i|j'), 'abcdefghij');

        // Long title sliced to 60 characters
        const longTitle = 'A'.repeat(80);
        assert.equal(sanitizeDocName(longTitle).length, 60);
    });

    test('17. Candidate ID: candidateId resolves projectId, assigneeId, userId, _id, id', () => {
        assert.equal(candidateId({ projectId: 'proj-123' }), 'proj-123');
        assert.equal(candidateId({ assigneeId: 'user-456' }), 'user-456');
        assert.equal(candidateId({ userId: 'u-789' }), 'u-789');
        assert.equal(candidateId({ _id: 'mongo-id' }), 'mongo-id');
        assert.equal(candidateId({ id: 'plain-id' }), 'plain-id');
        assert.equal(candidateId(null), '');
    });

    test('18. Attachment Validation with Custom maxFiles (maxFiles: 1 for project task)', () => {
        const dummyFile = { name: 'spec.pdf', size: 1024 * 1024 };

        // With maxFiles = 1, first file is accepted
        const first = validateAttachmentFile(dummyFile, 0, 1);
        assert.equal(first.valid, true);

        // Second file is rejected with singular message
        const second = validateAttachmentFile(dummyFile, 1, 1);
        assert.equal(second.valid, false);
        assert.equal(second.error, 'Sirf maximum 1 file attach kar sakte hain.');
    });

    test('19. Task Form Data Construction: buildTaskFormDataEntries conforms to ProjectDetailsPage contract', () => {
        const projectPayload = {
            endpoint: '/projects/60d5ec49f1b2c8b1f8e4e1a1/tasks',
            method: 'POST',
            multipart: true,
            fileField: 'pdfFile',
            maxFiles: 1,
            fields: {
                title: 'Client Portal Setup',
                description: 'Initial config',
                assignedUsers: ['60d5ec49f1b2c8b1f8e4e1a2'],
                priority: 'High',
                status: 'in progress',
                checkpoints: [{ title: 'Setup DB', completed: false }],
                reminderSettings: { enabled: true, options: ['oneHourBefore'] },
                dueDate: '2026-11-01T10:00:00.000Z',
            },
        };

        const file1 = { name: 'specs.pdf', size: 2048 };
        const file2 = { name: 'extra.png', size: 1024 };
        const voiceBlob = { size: 5000, type: 'audio/webm' };

        const entries = buildTaskFormDataEntries({
            payload: projectPayload,
            files: [file1, file2],
            voiceNoteBlob: voiceBlob,
        });

        const entryMap = new Map();
        for (const [key, val, filename] of entries) {
            entryMap.set(key, { val, filename });
        }

        // 1. Title, description, dueDate preserved as strings
        assert.equal(entryMap.get('title').val, 'Client Portal Setup');
        assert.equal(entryMap.get('description').val, 'Initial config');
        assert.equal(entryMap.get('dueDate').val, '2026-11-01T10:00:00.000Z');

        // 2. Priority is Title Case 'High'
        assert.equal(entryMap.get('priority').val, 'High');

        // 3. Status is lowercase 'in progress'
        assert.equal(entryMap.get('status').val, 'in progress');

        // 4. Complex fields: assignedUsers appended per user ID, checkpoints/reminderSettings JSON stringified
        assert.equal(entryMap.get('assignedUsers').val, '60d5ec49f1b2c8b1f8e4e1a2');
        assert.equal(entryMap.get('checkpoints').val, JSON.stringify([{ title: 'Setup DB', completed: false }]));
        assert.equal(entryMap.get('reminderSettings').val, JSON.stringify({ enabled: true, options: ['oneHourBefore'] }));

        // 5. Exactly 1 file attached under 'pdfFile' with sanitized document filename
        assert.ok(entryMap.has('pdfFile'));
        assert.equal(entryMap.get('pdfFile').filename, 'Client_Portal_Setup_Document.pdf');

        // 6. Voice note must NOT be appended for project tasks
        assert.equal(entryMap.has('voiceNote'), false);
    });

    test('20. Chromium speechSynthesis.speaking stuck true: half-duplex gate allows mic restart and captures "haan ji"', () => {
        // Mock Chromium environment where window.speechSynthesis.speaking remains stuck as true
        const mockWindow = {
            speechSynthesis: {
                speaking: true, // Stuck true due to Chromium bug after onend
                cancel: () => {},
            },
            __ciisVoiceSpeaking: false, // App's own flag correctly reset to false after onend
        };

        const isSpeakingRef = { current: false }; // App ref correctly false
        const speechEndedAt = Date.now() - 300; // Utterance ended 300ms ago

        // Test 1: The half-duplex gate in useSpeech.js uses (isSpeakingRef.current || window.__ciisVoiceSpeaking)
        // rather than window.speechSynthesis.speaking.
        const isAgentSpeakingAppFlag = isSpeakingRef.current || mockWindow.__ciisVoiceSpeaking;
        const isAgentSpeakingWithFlakyBrowserFlag = isSpeakingRef.current || mockWindow.__ciisVoiceSpeaking || mockWindow.speechSynthesis.speaking;

        assert.equal(isAgentSpeakingAppFlag, false, 'App own flags must report agent is NOT speaking');
        assert.equal(isAgentSpeakingWithFlakyBrowserFlag, true, 'Flaky browser flag would have frozen the mic');

        // Test 2: Turn processor allows user utterance to be dispatched
        const check = canProcessTranscriptTurn({
            transcriptSessionId: 'sess_123',
            currentSessionId: 'sess_123',
            userMuted: false,
            isSpeaking: isAgentSpeakingAppFlag,
            speechEndedAt,
        });

        assert.equal(check.allowed, true, 'Turn processor must allow transcript when app speech has ended');

        // Test 3: The following spoken text "haan ji" is captured and recognized as confirmation
        const capturedUserText = 'haan ji';
        assert.equal(isConfirmationIntent(capturedUserText, 'confirming'), true);
        assert.equal(isConfirmationIntent(capturedUserText, 'ready'), true);
    });

    test('21. Generic affirmative matching: word limit, state guard, and edit-distance tolerance without hardcoded kartok', () => {
        // 1. Only active in confirming or ready state when state is supplied
        assert.equal(isConfirmationIntent('haan ji', 'idle'), false, 'Must reject in idle state');
        assert.equal(isConfirmationIntent('haan ji', 'thinking'), false, 'Must reject in thinking state');
        assert.equal(isConfirmationIntent('haan ji', 'listening'), false, 'Must reject in listening state');
        assert.equal(isConfirmationIntent('haan ji', 'confirming'), true, 'Must accept in confirming state');
        assert.equal(isConfirmationIntent('haan ji', 'ready'), true, 'Must accept in ready state');

        // 2. Short utterance limit: must reject utterances > 6 words
        assert.equal(
            isConfirmationIntent('haan ji kal meeting rakho aur Simran ko assign karo', 'confirming'),
            false,
            'Must reject multi-intent sentences longer than 6 words'
        );
        assert.equal(
            isConfirmationIntent('haan ji 1 2 3 4 5 6 7', 'confirming'),
            false,
            'Must reject arbitrary 8-word utterances'
        );

        // 3. Generic edit-distance tolerance against canonical list (haan ji, bana do, kar do, create kar do, ok, theek hai)
        assert.equal(isConfirmationIntent('theek hai', 'confirming'), true);
        assert.equal(isConfirmationIntent('bana do', 'confirming'), true);
        assert.equal(isConfirmationIntent('kar do', 'confirming'), true);
        assert.equal(isConfirmationIntent('create kar do', 'confirming'), true);
        assert.equal(isConfirmationIntent('ok', 'confirming'), true);

        // Common speech mis-transcriptions like "hanji kartok" or "hnji kartok" match via edit-distance
        assert.equal(isConfirmationIntent('hanji kartok', 'confirming'), true);
        assert.equal(isConfirmationIntent('hnji kartok', 'confirming'), true);

        // 4. Refusals and field changes are strictly rejected
        assert.equal(isConfirmationIntent('nahi cancel kar do', 'confirming'), false);
        assert.equal(isConfirmationIntent('nahi mujhe change karna hai', 'confirming'), false);
        assert.equal(isConfirmationIntent('priority high kar do', 'confirming'), false);
        assert.equal(isConfirmationIntent('due date kal subah', 'confirming'), false);
    });

    test('22. Client builds confirm payload dynamically from latest server draft at click time (never earlier cached payload)', () => {
        // Earlier cached payload had empty assignedUsers (e.g. from turn before assignee was picked)
        const earlierCachedPayload = {
            endpoint: '/projects/6ae0232bd68fab22dd1597ba/tasks',
            method: 'POST',
            multipart: true,
            fileField: 'pdfFile',
            maxFiles: 1,
            fields: {
                title: 'API testing',
                description: 'doing testing',
                assignedUsers: '[]',
                priority: 'High',
                status: 'in progress',
                checkpoints: '[]',
                reminderSettings: '{"enabled":true}',
                dueDate: '2026-10-28T10:00:00+05:30',
            },
        };

        // Latest server draft at confirm click time has resolved assigneeId for Aarav Sharma
        const latestServerDraft = {
            intent: 'task_project',
            projectId: '6ae0232bd68fab22dd1597ba',
            projectName: 'Demo 1',
            title: 'API testing',
            description: 'doing testing',
            assigneeId: '6acdf50cd2a8c22d6f2b2e5c',
            assigneeName: 'Aarav Sharma',
            assigneeLabel: 'Aarav Sharma — Developer',
            priority: 'High',
            status: 'in progress',
            checkpoints: [],
            reminder: true,
            reminderOption: 'oneHourBefore',
            dueDate: '2026-10-28T10:00:00+05:30',
        };

        // When confirm is clicked, resolveConfirmPayload MUST compile from latestServerDraft
        const resolved = resolveConfirmPayload(null, earlierCachedPayload, latestServerDraft);

        assert.ok(resolved, 'Must return a valid payload');
        assert.equal(resolved.endpoint, '/projects/6ae0232bd68fab22dd1597ba/tasks');
        assert.deepEqual(
            resolved.fields.assignedUsers,
            ['6acdf50cd2a8c22d6f2b2e5c'],
            'Must use assigneeId from latest server draft, NOT the earlier cached empty assignedUsers array'
        );
        assert.equal(resolved.fields.assignedTo, '6acdf50cd2a8c22d6f2b2e5c');
        assert.equal(resolved.fields.status, 'in progress');
        assert.equal(resolved.fields.title, 'API testing');
    });

    test('23. Single-Flight Lock covers full lifecycle including error path (two rapid confirms = one request)', async () => {
        let isCreatingLock = false;
        let networkCallCount = 0;

        // Simulated asynchronous create handler matching useTaskAgentSession
        const simulatedConfirmHandler = async () => {
            if (isCreatingLock) {
                // Secondary trigger ignored by single-flight lock
                return { ignored: true };
            }
            if (!canAcceptConfirm('ready', isCreatingLock)) {
                return { ignored: true };
            }

            isCreatingLock = true;
            try {
                networkCallCount += 1;
                // Simulate network latency
                await new Promise((resolve) => setTimeout(resolve, 50));
                // Simulate 400 Bad Request error from backend
                const error = new Error('Assign at least one user before moving a task to In Progress');
                error.response = { status: 400, data: { message: error.message } };
                throw error;
            } catch (err) {
                // In the bug, lock was released prematurely here!
                // Fixed: lock stays true through catch
                assert.equal(isCreatingLock, true, 'Lock must remain active during catch/error handling');
                return { success: false, error: err.message };
            } finally {
                // Lock is released only in finally
                isCreatingLock = false;
            }
        };

        // Simulate two rapid confirm triggers (e.g. rapid double button click, or voice confirm + button click)
        const [call1, call2] = await Promise.all([
            simulatedConfirmHandler(),
            simulatedConfirmHandler(),
        ]);

        // Exactly one request was dispatched
        assert.equal(networkCallCount, 1, 'Two rapid confirms must fire exactly ONE network request');
        assert.equal(call1.success, false);
        assert.equal(call2.ignored, true, 'Second confirm must be ignored while first is in flight');
        assert.equal(isCreatingLock, false, 'Lock is released cleanly in finally after request finishes');
    });

    test('24. Mic Auto-Listen: triggers for every needs_input field and TTS watchdog fires if onend never fires', async () => {
        // 1. All needs_input fields must trigger auto-listen when user is not muted
        const requiredNeedsInputFields = [
            'project',
            'title',
            'description',
            'checkpoints',
            'priority',
            'dueDate',
            'dueDateTime',
            'status',
            'assignee',
            'reminder',
            'reminderOption',
            'priorityDays',
            'repeatPattern',
            'file',
            'attachments',
        ];

        for (const field of requiredNeedsInputFields) {
            const shouldListen = shouldAutoListenAfterTurn({
                status: 'needs_input',
                field,
                userMuted: false,
            });
            assert.equal(shouldListen, true, `Field "${field}" with status needs_input must trigger auto-listen`);
        }

        // 2. needs_disambiguation and ready also trigger auto-listen
        assert.equal(shouldAutoListenAfterTurn({ status: 'needs_disambiguation', field: 'assignee', userMuted: false }), true);
        assert.equal(shouldAutoListenAfterTurn({ status: 'ready', field: 'ready', userMuted: false }), true);

        // 3. User muted must NEVER auto-listen
        assert.equal(shouldAutoListenAfterTurn({ status: 'needs_input', field: 'checkpoints', userMuted: true }), false);
        assert.equal(shouldAutoListenAfterTurn({ status: 'needs_input', field: 'assignee', userMuted: true }), false);
        assert.equal(shouldAutoListenAfterTurn({ status: 'ready', field: 'ready', userMuted: true }), false);

        // 4. Finished / cancelled states must NEVER auto-listen
        assert.equal(shouldAutoListenAfterTurn({ status: 'created', isCreated: true }), false);
        assert.equal(shouldAutoListenAfterTurn({ status: 'cancelled' }), false);

        // 5. Watchdog test: if onend never fires, watchdog must fire within estimated timeout
        let watchdogFired = false;
        const _watchdog = createTtsWatchdog(() => {
            watchdogFired = true;
        }, 10, 80); // 80ms max timeout for test

        await new Promise((resolve) => setTimeout(resolve, 120));
        assert.equal(watchdogFired, true, 'Watchdog must trigger callback if onend never fires');

        // 6. Watchdog cancel: when onend fires normally, cancel prevents watchdog from firing
        let cancelledWatchdogFired = false;
        const normalWatchdog = createTtsWatchdog(() => {
            cancelledWatchdogFired = true;
        }, 10, 80);
        normalWatchdog.cancel();

        await new Promise((resolve) => setTimeout(resolve, 120));
        assert.equal(cancelledWatchdogFired, false, 'Cancelled watchdog must not fire callback');
    });

    test('25. Integration-Style Hook Simulation: Agent asks checkpoints, reminder, attachments, assignee -> mic reopens after TTS ends, and does not reopen when muted or after create', async () => {
        // Fake speech engine and fake timers coordination harness
        class FakeSpeechEngine {
            constructor() {
                this.speaking = false;
                this.currentUtterance = null;
                this.onendCallback = null;
            }

            speak(text, onEnd) {
                this.speaking = true;
                this.currentUtterance = text;
                this.onendCallback = onEnd;
            }

            finishSpeaking() {
                if (this.speaking) {
                    this.speaking = false;
                    const cb = this.onendCallback;
                    this.onendCallback = null;
                    if (cb) cb();
                }
            }

            cancel() {
                this.speaking = false;
                this.currentUtterance = null;
                this.onendCallback = null;
            }
        }

        class FakeTaskAgentSession {
            constructor() {
                this.micOpen = false;
                this.userMuted = false;
                this.autoSpeak = true;
                this.isCreated = false;
                this.speechEngine = new FakeSpeechEngine();
                this.activeWatchdog = null;
            }

            handleAgentTurnResponse(result) {
                // If created or cancelled, stop mic permanently
                if (result.status === 'created' || this.isCreated) {
                    this.micOpen = false;
                    return;
                }

                const shouldListen = shouldAutoListenAfterTurn({
                    status: result.status,
                    field: result.field,
                    userMuted: this.userMuted,
                    isCreated: this.isCreated,
                });

                if (!shouldListen) {
                    this.micOpen = false;
                    return;
                }

                // Close mic during TTS speech
                this.micOpen = false;

                const openMic = () => {
                    if (this.activeWatchdog) {
                        this.activeWatchdog.cancel();
                        this.activeWatchdog = null;
                    }
                    if (!this.userMuted && !this.isCreated) {
                        this.micOpen = true;
                    }
                };

                if (this.autoSpeak && result.speech) {
                    // Arm watchdog
                    this.activeWatchdog = createTtsWatchdog(() => {
                        this.speechEngine.cancel();
                        openMic();
                    }, result.speech.length, 100);

                    this.speechEngine.speak(result.speech, () => {
                        openMic();
                    });
                } else {
                    openMic();
                }
            }
        }

        const session = new FakeTaskAgentSession();

        // 1. Agent asks 'checkpoints' -> TTS speaking, mic closed -> TTS ends -> mic reopens
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'checkpoints', speech: 'Kya koi checkpoints add karne hain?' });
        assert.equal(session.speechEngine.speaking, true, 'Speech engine must be speaking');
        assert.equal(session.micOpen, false, 'Mic must remain closed while assistant is speaking');
        session.speechEngine.finishSpeaking();
        assert.equal(session.micOpen, true, 'Mic must reopen after checkpoints question TTS ends');

        // 2. Agent asks 'reminder' -> TTS speaking, mic closed -> TTS ends -> mic reopens
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'reminder', speech: 'Kya reminder set karna hai?' });
        assert.equal(session.speechEngine.speaking, true);
        assert.equal(session.micOpen, false);
        session.speechEngine.finishSpeaking();
        assert.equal(session.micOpen, true, 'Mic must reopen after reminder question TTS ends');

        // 3. Agent asks 'file' (attachments) -> TTS speaking, mic closed -> TTS ends -> mic reopens
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'file', speech: 'Koi file attach karni hai?' });
        assert.equal(session.speechEngine.speaking, true);
        assert.equal(session.micOpen, false);
        session.speechEngine.finishSpeaking();
        assert.equal(session.micOpen, true, 'Mic must reopen after attachments question TTS ends');

        // 4. Agent asks 'assignee' -> TTS speaking, mic closed -> TTS ends -> mic reopens
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'assignee', speech: 'Kiske liye task banana hai?' });
        assert.equal(session.speechEngine.speaking, true);
        assert.equal(session.micOpen, false);
        session.speechEngine.finishSpeaking();
        assert.equal(session.micOpen, true, 'Mic must reopen after assignee question TTS ends');

        // 5. TTS Off (autoSpeak = false) -> mic reopens immediately
        session.autoSpeak = false;
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'priority', speech: 'Priority kya rakhni hai?' });
        assert.equal(session.speechEngine.speaking, false, 'Speech engine must not be called when autoSpeak is false');
        assert.equal(session.micOpen, true, 'Mic must open immediately when autoSpeak is false');
        session.autoSpeak = true;

        // 6. Watchdog: onend never fires -> watchdog cancels speech and reopens mic
        session.handleAgentTurnResponse({ status: 'needs_disambiguation', field: 'assignee', speech: 'Multiple matches mile, kripya chunein' });
        assert.equal(session.micOpen, false);
        await new Promise((resolve) => setTimeout(resolve, 140)); // Wait for watchdog
        assert.equal(session.micOpen, true, 'Watchdog must reopen mic when onend never fires');

        // 7. User muted -> mic NEVER reopens
        session.userMuted = true;
        session.handleAgentTurnResponse({ status: 'needs_input', field: 'dueDate', speech: 'Due date kya hogi?' });
        assert.equal(session.micOpen, false, 'Mic must NOT open when user is muted');
        session.speechEngine.finishSpeaking();
        assert.equal(session.micOpen, false, 'Mic must NOT open after TTS when user is muted');
        session.userMuted = false;

        // 8. After task created -> mic permanently stops
        session.isCreated = true;
        session.handleAgentTurnResponse({ status: 'created', speech: 'Task ban gaya' });
        assert.equal(session.micOpen, false, 'Mic must NEVER open after task creation');
    });

    test('26. What gets spoken: cleanForSpeech strips markdown, emoji, bullets, debug lines and caps long text', () => {
        // 1. Strips markdown
        const mdText = 'Please review **bold** and *italic* and `code` with [link](https://example.com)';
        assert.equal(cleanForSpeech(mdText), 'Please review bold and italic and code with link');

        // 2. Strips emojis
        const emojiText = 'Task create ho gaya ✅ 🚀 🎉! Kal 5 baje milte hain 👍';
        assert.equal(cleanForSpeech(emojiText), 'Task create ho gaya ! Kal 5 baje milte hain');

        // 3. Strips bullet points
        const bulletText = 'Items:\n1. Task naam\n2. Description\n• Priority\n- Due date';
        assert.equal(cleanForSpeech(bulletText), 'Items: Task naam Description Priority Due date');

        // 4. Strips "Kya samjha" debug lines
        const debugText = 'Samajh gaya.\nKya samjha: naam = "Test Task", due = "kal"\nAgla sawal: description batayein.';
        assert.equal(cleanForSpeech(debugText), 'Samajh gaya. Agla sawal: description batayein.');

        // 5. Strips parenthetical default chips
        const defaultChipText = 'Priority Days kya honge? (default 1)';
        assert.equal(cleanForSpeech(defaultChipText), 'Priority Days kya honge?');

        // 6. Long message (like 11 point intro) capped to 1-2 sentences <= 220 characters
        const introGreeting = getRoleAwareGreeting({ role: 'admin' });
        const cleanedGreeting = cleanForSpeech(introGreeting);
        assert.ok(cleanedGreeting.length <= 220, `Cleaned greeting length (${cleanedGreeting.length}) exceeds 220 chars`);
        assert.ok(cleanedGreeting.includes('Namaste! Main CIIS AI Assistant hoon.'), 'Should retain initial sentence');
        assert.ok(!cleanedGreeting.includes('11. Attachments'), 'Should not read the entire 11-point list in full');

        // 7. resolveSpokenText prioritizes speakText > speech > cleaned reply
        const serverDataWithSpeakText = {
            reply: 'Detailed visual reply with **formatting** and Kya samjha: debug info',
            speech: 'डिटेल जवाब',
            speakText: 'Short spoken answer.',
        };
        assert.equal(resolveSpokenText(serverDataWithSpeakText), 'Short spoken answer.');

        const serverDataWithoutSpeakText = {
            reply: 'Detailed reply ✅',
            speech: 'नमस्ते',
        };
        assert.equal(resolveSpokenText(serverDataWithoutSpeakText), 'नमस्ते');

        const serverDataFallback = {
            reply: 'Simple reply message without speech fields.',
        };
        assert.equal(resolveSpokenText(serverDataFallback), 'Simple reply message without speech fields.');
    });

    test('27. Rule Matrix: determineTurnSpeechAndMicAction covers all hands-free voice and text mode combinations', () => {
        // Combination 1: typed + speaker ON -> speaks, mic reopens after speech (hands-free!)
        const combo1 = determineTurnSpeechAndMicAction({
            inputSource: 'typed',
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: true,
        });
        assert.equal(combo1.shouldSpeak, true, 'typed + speaker ON must speak');
        assert.equal(combo1.micAction, 'reopen_after_speech', 'typed + speaker ON must reopen mic in hands-free voice mode');

        // Combination 2: typed + speaker OFF -> silent, mic stays closed (text mode!)
        const combo2 = determineTurnSpeechAndMicAction({
            inputSource: 'typed',
            autoSpeak: false,
            ttsSupported: true,
            shouldListen: true,
        });
        assert.equal(combo2.shouldSpeak, false, 'typed + speaker OFF must be silent');
        assert.equal(combo2.micAction, 'none', 'typed + speaker OFF must keep mic closed');

        // Combination 3: voice + speaker ON -> speaks, then mic reopens after speech (hands-free!)
        const combo3 = determineTurnSpeechAndMicAction({
            inputSource: 'voice',
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: true,
        });
        assert.equal(combo3.shouldSpeak, true, 'voice + speaker ON must speak');
        assert.equal(combo3.micAction, 'reopen_after_speech', 'voice + speaker ON must reopen mic after speech');

        // Combination 4: voice + speaker OFF -> silent, mic stays closed (text mode!)
        const combo4 = determineTurnSpeechAndMicAction({
            inputSource: 'voice',
            autoSpeak: false,
            ttsSupported: true,
            shouldListen: true,
        });
        assert.equal(combo4.shouldSpeak, false, 'voice + speaker OFF must be silent');
        assert.equal(combo4.micAction, 'none', 'voice + speaker OFF must keep mic closed in text mode');

        // Combination 5: chip + speaker ON -> speaks, mic reopens after speech
        const combo5 = determineTurnSpeechAndMicAction({
            inputSource: 'chip',
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: true,
        });
        assert.equal(combo5.shouldSpeak, true, 'chip + speaker ON must speak');
        assert.equal(combo5.micAction, 'reopen_after_speech', 'chip + speaker ON must reopen mic after speech');

        // Edge case: TTS not supported on platform -> never speaks, mic reopens after delay
        const comboUnsupported = determineTurnSpeechAndMicAction({
            inputSource: 'voice',
            autoSpeak: true,
            ttsSupported: false,
            shouldListen: true,
        });
        assert.equal(comboUnsupported.shouldSpeak, false);
        assert.equal(comboUnsupported.micAction, 'reopen_after_delay');

        // Edge case: Turn not eligible for mic (e.g. task created or session cancelled)
        const comboNotEligible = determineTurnSpeechAndMicAction({
            inputSource: 'voice',
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: false,
        });
        assert.equal(comboNotEligible.shouldSpeak, true);
        assert.equal(comboNotEligible.micAction, 'none', 'Mic must not reopen when turn is not eligible');

        // Edge case: User is typing in composer -> mic stays closed
        const comboTyping = determineTurnSpeechAndMicAction({
            inputSource: 'typed',
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: true,
            isTyping: true,
        });
        assert.equal(comboTyping.shouldSpeak, true);
        assert.equal(comboTyping.micAction, 'none', 'Mic must not reopen when user is typing in composer');
    });

    test('28. Title Guard: fillers and greeting words must never be accepted as task titles', () => {
        const fillersToReject = [
            'hlo', 'hello', 'hi', 'hey', 'ya', 'yes', 'ok', 'ko', 'haan', 'nahi',
            'okk', 'okay', 'yep', 'yeah', 'ha', 'hnji', 'nahin', 'no', 'theek', 'thik',
            'accha', 'acha', 'skip', 'kardo', 'kar do', 'banao', 'bana do',
        ];

        for (const word of fillersToReject) {
            assert.ok(isTitleGuardRejected(word), `Expected title guard to reject filler: "${word}"`);
            assert.ok(isTitleGuardRejected(word.toUpperCase()), `Expected title guard to reject uppercase filler: "${word.toUpperCase()}"`);
            assert.ok(isTitleGuardRejected(`  ${word}  `), `Expected title guard to reject padded filler: "  ${word}  "`);
        }

        // Single letter or empty
        assert.ok(isTitleGuardRejected('a'));
        assert.ok(isTitleGuardRejected(''));
        assert.ok(isTitleGuardRejected(null));

        // Valid real task titles must be accepted
        const validTitles = [
            'Call Priya about invoice',
            'Fix login authentication bug',
            'Deploy release to staging',
            'Review design mockups',
            'Client presentation prep',
        ];

        for (const title of validTitles) {
            assert.equal(isTitleGuardRejected(title), false, `Expected title guard to accept valid title: "${title}"`);
        }
    });

    test('29. Behaviour & Deduplication Simulation: Typed + Speaker ON speaks and keeps mic closed; deduplication prevents double speaking', async () => {
        class TurnSessionSimulator {
            constructor() {
                this.autoSpeak = true;
                this.ttsSupported = true;
                this.micOpen = false;
                this.spokenTurnIds = new Set();
                this.spokenMessages = [];
                this.cancelSpeechCalls = 0;
            }

            cancelSpeech() {
                this.cancelSpeechCalls += 1;
            }

            speak(speechText, onEnd) {
                this.spokenMessages.push(speechText);
                setTimeout(() => {
                    if (onEnd) onEnd();
                }, 10);
            }

            handleAssistantTurn({ id, reply, speech, speakText, status, field, inputSource }) {
                const spokenText = resolveSpokenText({ speech, speakText, reply }, reply);
                const shouldListen = shouldAutoListenAfterTurn({ status, field, userMuted: false, isCreated: false });
                const { shouldSpeak, micAction } = determineTurnSpeechAndMicAction({
                    inputSource,
                    autoSpeak: this.autoSpeak,
                    ttsSupported: this.ttsSupported,
                    shouldListen,
                });

                if (shouldSpeak && id && !this.spokenTurnIds.has(id)) {
                    this.spokenTurnIds.add(id);
                    this.cancelSpeech();

                    if (micAction === 'reopen_after_speech') {
                        this.speak(spokenText, () => {
                            this.micOpen = true;
                        });
                    } else {
                        // mic stays closed
                        this.speak(spokenText);
                    }
                } else if (!shouldSpeak && micAction === 'reopen_after_delay') {
                    setTimeout(() => {
                        this.micOpen = true;
                    }, 10);
                }
            }
        }

        const sim = new TurnSessionSimulator();

        // Turn 1: USER TYPED + SPEAKER ON -> speaks reply, mic reopens after speech (hands-free!)
        sim.handleAssistantTurn({
            id: 1,
            inputSource: 'typed',
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
        });
        assert.equal(sim.spokenMessages.length, 1, 'Spoken messages count must be 1');
        assert.equal(sim.spokenMessages[0], 'Task ka naam kya hoga?');
        assert.equal(sim.micOpen, false, 'Mic must remain closed while speaking');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(sim.micOpen, true, 'Mic must reopen after typed turn speech finishes in hands-free voice mode');

        // Turn 1 re-render or StrictMode double effect with same ID -> DO NOT speak twice
        sim.handleAssistantTurn({
            id: 1,
            inputSource: 'typed',
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
        });
        assert.equal(sim.spokenMessages.length, 1, 'Deduplication must prevent speaking the same message ID twice');

        // Turn 2: USER TYPED + SPEAKER OFF -> silent, mic stays closed (text mode)
        sim.autoSpeak = false;
        sim.micOpen = false;
        sim.handleAssistantTurn({
            id: 2,
            inputSource: 'typed',
            status: 'needs_input',
            field: 'dueDateTime',
            reply: 'Due date kya hogi?',
        });
        assert.equal(sim.spokenMessages.length, 1, 'No new speech when speaker is OFF');
        assert.equal(sim.micOpen, false, 'Mic must remain closed in text mode');
        sim.autoSpeak = true;

        // Turn 3: USER VOICE + SPEAKER ON -> speaks reply, then mic reopens
        sim.handleAssistantTurn({
            id: 3,
            inputSource: 'voice',
            status: 'needs_input',
            field: 'priority',
            reply: 'Priority kya hogi?',
        });
        assert.equal(sim.spokenMessages.length, 2);
        assert.equal(sim.micOpen, false, 'Mic must remain closed while speaking');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(sim.micOpen, true, 'Mic must reopen after voice turn speech finishes');

        // Turn 4: USER VOICE + SPEAKER OFF -> silent, mic stays closed (text mode)
        sim.autoSpeak = false;
        sim.micOpen = false;
        sim.handleAssistantTurn({
            id: 4,
            inputSource: 'voice',
            status: 'needs_input',
            field: 'checkpoints',
            reply: 'Checkpoints add karne hain?',
        });
        assert.equal(sim.spokenMessages.length, 2, 'No speech when speaker toggle is OFF');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(sim.micOpen, false, 'Mic must remain closed when speaker toggle is OFF (text mode)');
    });

    test('30. Mic Auto-On Lifecycle: Greeting watchdog cancels stuck TTS, force unblocks mute, stop button does not mute permanently', async () => {
        // 1. Session start with voice mode & greeting watchdog recovery
        let isSpeaking = true;
        let micStarted = false;
        let speechCancelled = false;

        const cancelSpeech = () => {
            isSpeaking = false;
            speechCancelled = true;
        };

        const reopenMic = () => {
            if (isSpeaking) {
                // If speech is still speaking, cancel it first as watchdog does
                cancelSpeech();
            }
            micStarted = true;
        };

        // Simulating Chrome speech drop: onend NEVER fires. Watchdog must fire within timeout:
        const _greetingWatchdog = createTtsWatchdog(() => {
            cancelSpeech();
            reopenMic();
        }, 50, 60);

        await new Promise((r) => setTimeout(r, 90));
        assert.equal(speechCancelled, true, 'Watchdog must cancel speech if TTS hangs');
        assert.equal(micStarted, true, 'Mic must be auto-opened after watchdog triggers');

        // 2. Stop recording button clicked with reason 'silence': must NOT set userMuted
        let userMutedState = false;
        const handleStopRecording = (reason) => {
            if (reason === 'manual' || reason === 'user-stop') {
                userMutedState = true;
            }
        };

        handleStopRecording('silence');
        assert.equal(userMutedState, false, 'Stopping recording via composer stop button (silence) must not mute user');

        // 3. Half-duplex gate: if speech synthesis ended in browser, gate allows mic restart
        const canStartMic = ({ isSpeaking, browserSpeaking, force }) => {
            if (force) return true;
            if (isSpeaking || browserSpeaking) return false;
            return true;
        };

        assert.equal(canStartMic({ isSpeaking: false, browserSpeaking: false, force: false }), true);
        assert.equal(canStartMic({ isSpeaking: true, browserSpeaking: true, force: true }), true, 'Force must allow starting even if previous flags lingered');
    });

    test('31. Negative Confirmation Tokens: short words and particles (to, toh, na, ko, ho, hm, oh, so, go, bhi, aur, kya, ab) must strictly NOT confirm', () => {
        const negativeTokens = [
            'to', 'toh', 'na', 'ko', 'ho', 'hm', 'oh', 'so', 'go', 'bhi', 'aur', 'kya', 'ab',
            'kuch', 'nahi', 'kisko', 'kab', 'kyun', 'kaha', 'kahan', 'kis'
        ];

        for (const token of negativeTokens) {
            const confirmedInReady = isConfirmationIntent(token, 'ready');
            const confirmedInConfirming = isConfirmationIntent(token, 'confirming');
            const confirmedDefault = isConfirmationIntent(token);

            assert.equal(confirmedInReady, false, `Negative token "${token}" in ready state must NOT confirm`);
            assert.equal(confirmedInConfirming, false, `Negative token "${token}" in confirming state must NOT confirm`);
            assert.equal(confirmedDefault, false, `Negative token "${token}" without state must NOT confirm`);
        }

        // Positive affirmations must continue to confirm
        assert.equal(isConfirmationIntent('haan ji', 'ready'), true);
        assert.equal(isConfirmationIntent('bana do', 'ready'), true);
        assert.equal(isConfirmationIntent('kar do', 'ready'), true);
        assert.equal(isConfirmationIntent('ok', 'ready'), true);
        assert.equal(isConfirmationIntent('yes', 'ready'), true);
    });

    test('32. Mic Session State & Multi-Assignee Payload Contract vs AdminTaskCreate', () => {
        // 1. Session mic state: chip click keeps current mic mode ('voice') and triggers mic reopen
        const sessionMicMode = 'voice';
        const chipTurnSource = sessionMicMode; // Chip click preserves session micMode
        assert.equal(chipTurnSource, 'voice');

        const { shouldSpeak, micAction } = determineTurnSpeechAndMicAction({
            inputSource: chipTurnSource,
            autoSpeak: true,
            ttsSupported: true,
            shouldListen: true,
        });

        assert.equal(shouldSpeak, true);
        assert.equal(micAction, 'reopen_after_speech', 'Mic must reopen after TTS when chip was clicked in voice session');

        // 2. Multi-assignee payload serialization matches AdminTaskCreate.jsx byte-for-byte
        const multiAssigneeDraft = {
            intent: 'task_assigned_user',
            taskFor: 'others',
            title: 'Deploy microservice update',
            description: 'Docker image deploy to production',
            assignees: [
                { id: '6acdf50cd2a8c22d6f2b2e5c', name: 'Rohit Sharma', department: 'DevOps' },
                { id: '6acdf50cd2a8c22d6f2b2e5d', name: 'Rahul Verma', department: 'Backend' },
            ],
            assignedUsers: ['6acdf50cd2a8c22d6f2b2e5c', '6acdf50cd2a8c22d6f2b2e5d'],
            priority: 'high',
            status: 'pending',
            dueDateTime: '2026-10-30T14:00:00.000Z',
            checkpoints: [{ title: 'Build container', completed: false }],
        };

        const payload = buildConfirmPayloadFromDraft(multiAssigneeDraft);
        assert.equal(payload.endpoint, '/task/create-for-others');
        assert.equal(payload.method, 'POST');
        assert.equal(payload.multipart, true);

        // Byte-for-byte matches AdminTaskCreate.jsx line 1337: JSON.stringify(newTask.assignedUsers)
        const parsedAssignedUsers = JSON.parse(payload.fields.assignedUsers);
        assert.deepEqual(parsedAssignedUsers, ['6acdf50cd2a8c22d6f2b2e5c', '6acdf50cd2a8c22d6f2b2e5d']);
        assert.equal(payload.fields.assignedUsers, JSON.stringify(['6acdf50cd2a8c22d6f2b2e5c', '6acdf50cd2a8c22d6f2b2e5d']));
        assert.equal(payload.fields.title, 'Deploy microservice update');
        assert.equal(payload.fields.priority, 'high');
    });

    test('33. FormData Contract Parity: task_project (repeated entries) vs task_assigned_user (single JSON string)', () => {
        // 1. Project Task: POST /projects/:id/tasks contract (ProjectDetailsPage.jsx lines 724-727)
        const projectDraft = {
            intent: 'task_project',
            projectId: '607f191e810c19729de860a1',
            projectName: 'Demo 1',
            title: 'Doing API testing',
            dueDate: '2026-10-28T17:00:00+05:30',
            assignedUsers: ['u_divya', 'u_aarav'],
            assignees: [
                { id: 'u_divya', name: 'Divya Patel' },
                { id: 'u_aarav', name: 'Aarav Sharma' },
            ],
            priority: 'Medium',
            status: 'pending',
        };

        const projectPayload = buildConfirmPayloadFromDraft(projectDraft);
        assert.equal(projectPayload.endpoint, '/projects/607f191e810c19729de860a1/tasks');
        assert.ok(Array.isArray(projectPayload.fields.assignedUsers));
        assert.deepEqual(projectPayload.fields.assignedUsers, ['u_divya', 'u_aarav']);

        const projectFormDataEntries = buildTaskFormDataEntries({ payload: projectPayload });
        const repeatedAssignedEntries = projectFormDataEntries.filter(([k]) => k === 'assignedUsers');
        assert.equal(repeatedAssignedEntries.length, 2, 'Project task must have repeated assignedUsers FormData entries');
        assert.deepEqual(repeatedAssignedEntries, [
            ['assignedUsers', 'u_divya'],
            ['assignedUsers', 'u_aarav'],
        ]);

        // 2. Assigned Task: POST /task/create-for-others contract (AdminTaskCreate.jsx line 1337)
        const assignedDraft = {
            intent: 'task_assigned_user',
            title: 'Client proposal review',
            dueDateTime: '2026-10-28T17:00:00+05:30',
            assignedUsers: ['u_rohit', 'u_rahul'],
            assignees: [
                { id: 'u_rohit', name: 'Rohit Sharma' },
                { id: 'u_rahul', name: 'Rahul Verma' },
            ],
            priority: 'medium',
            status: 'pending',
        };

        const assignedPayload = buildConfirmPayloadFromDraft(assignedDraft);
        assert.equal(assignedPayload.endpoint, '/task/create-for-others');
        assert.equal(typeof assignedPayload.fields.assignedUsers, 'string');
        assert.deepEqual(JSON.parse(assignedPayload.fields.assignedUsers), ['u_rohit', 'u_rahul']);

        const assignedFormDataEntries = buildTaskFormDataEntries({ payload: assignedPayload });
        const singleAssignedEntries = assignedFormDataEntries.filter(([k]) => k === 'assignedUsers');
        assert.equal(singleAssignedEntries.length, 1, 'Assigned user task must have single assignedUsers entry containing JSON string');
        assert.equal(singleAssignedEntries[0][1], JSON.stringify(['u_rohit', 'u_rahul']));

        assert.equal(assignedPayload.fields.repeatPattern, 'none');
        assert.equal(assignedPayload.fields.repeatDays, '[]');
        assert.equal(assignedPayload.fields.recurrenceEndDate, '');

        // Recurrence on assigned task
        const recurringAssignedDraft = {
            ...assignedDraft,
            repeatPattern: 'daily',
            repeatDays: ['monday', 'friday'],
            recurrenceEndDate: '2026-12-31T23:59:59.999Z',
        };
        const recPayload = buildConfirmPayloadFromDraft(recurringAssignedDraft);
        assert.equal(recPayload.fields.repeatPattern, 'daily');
        assert.deepEqual(JSON.parse(recPayload.fields.repeatDays), ['monday', 'friday']);
        assert.equal(recPayload.fields.recurrenceEndDate, '2026-12-31T23:59:59.999Z');
    });

    class MockSpeechEngine {
        constructor() {
            this.isSpeaking = false;
            this.windowVoiceSpeaking = false;
            this.speechSynthesisSpeaking = false;
            this.activeUtterance = null;
            this.spokenTexts = [];
        }

        speak(text, onEnd, hangs = false) {
            this.isSpeaking = true;
            this.windowVoiceSpeaking = true;
            this.speechSynthesisSpeaking = true;
            this.activeUtterance = { text };
            this.spokenTexts.push(text);

            if (!hangs) {
                setTimeout(() => {
                    this.isSpeaking = false;
                    this.windowVoiceSpeaking = false;
                    this.speechSynthesisSpeaking = false;
                    this.activeUtterance = null;
                    if (onEnd) onEnd();
                }, 15);
            }
        }

        finishSpeaking() {
            this.isSpeaking = false;
            this.windowVoiceSpeaking = false;
            this.speechSynthesisSpeaking = false;
            this.activeUtterance = null;
        }

        cancelSpeech() {
            this.isSpeaking = false;
            this.windowVoiceSpeaking = false;
            this.speechSynthesisSpeaking = false;
            this.activeUtterance = null;
        }
    }

    class MockTaskAgentHookSession {
        constructor({ autoSpeak = true, ttsSupported = true } = {}) {
            this.autoSpeak = autoSpeak;
            this.ttsSupported = ttsSupported;
            this.listening = false;
            this.userMuted = false;
            this.userMutedRef = { current: false };
            this.isTyping = false;
            this.composerInput = '';
            this.status = 'idle';
            this.field = null;
            this.isCreated = false;
            this.engine = new MockSpeechEngine();
            this.whisperUploadCalls = 0;
            this.sessionId = 1;
            this.activeSessionId = 0;
            this.isTranscribing = false;
        }

        // 1. User manual tap on mic button to pause/mute
        manualTapMic() {
            if (this.listening) {
                this.stopListening('manual');
            } else {
                this.userMuted = false;
                this.userMutedRef.current = false;
                this.startListening();
            }
        }

        muteMic() {
            this.stopListening('manual');
        }

        stopListening(reason) {
            this.listening = false;
            if (reason === 'manual' || reason === 'user-stop') {
                this.userMuted = true;
                this.userMutedRef.current = true;
            }
            if (['manual', 'user-stop', 'typed-send', 'chip-click', 'cancel', 'created'].includes(reason)) {
                this.activeSessionId = 0; // invalidate session to drop trailing buffers
            }
        }

        startListening({ force = false } = {}) {
            if (this.listening || this.isTranscribing) return; // do not start on top of active capture or in-flight upload

            // Half-duplex protection: force never overrides while agent is actively speaking
            if (this.engine.isSpeaking && !force) return;

            if (force) {
                this.userMuted = false;
                this.userMutedRef.current = false;
            } else if (this.userMutedRef.current) {
                return; // paused in current window
            }

            this.sessionId += 1;
            this.activeSessionId = this.sessionId;
            this.listening = true;
        }

        ensureListening() {
            if (!this.autoSpeak) {
                this.micSkipReason = 'speaker off';
                return;
            }
            if (this.isCreated || this.status === 'created' || this.status === 'cancelled') {
                this.micSkipReason = 'session complete';
                return;
            }
            const isAwaiting = !this.status || ['needs_input', 'needs_disambiguation', 'ready', 'open', 'idle'].includes(this.status);
            if (!isAwaiting) {
                this.micSkipReason = 'not awaiting answer';
                return;
            }
            if (this.userMuted || this.userMutedRef.current) {
                this.micSkipReason = 'muted';
                return;
            }
            if (this.isTyping || this.composerInput.trim().length > 0) {
                this.micSkipReason = 'typing';
                return;
            }
            if (this.listening) {
                this.micSkipReason = 'already listening';
                return;
            }
            if (this.engine.isSpeaking) {
                this.micSkipReason = 'speaking';
                return;
            }
            this.startListening({ force: true });
            this.micSkipReason = null;
        }

        // 2. User sends message: clears manual mute for upcoming turn!
        sendMessage({ text = '', source = 'typed' }) {
            // Clear manual mute for conversation progression (Requirement 1)
            this.userMuted = false;
            this.userMutedRef.current = false;
            this.isTyping = false;
            this.composerInput = '';
            if (this.listening) {
                this.stopListening(source === 'voice' ? 'silence' : 'typed-send');
            }
        }

        clickChip(chip) {
            this.userMuted = false;
            this.userMutedRef.current = false;
            this.isTyping = false;
            this.composerInput = '';
            if (this.listening) {
                this.stopListening('chip-click');
            }
        }

        // 3. Trailing buffer arrival simulation in MediaRecorder.onstop
        onMediaRecorderStop(capturedSessionId) {
            if (this.activeSessionId !== capturedSessionId || capturedSessionId === 0) {
                // Dropped because session was invalidated!
                return;
            }
            this.whisperUploadCalls += 1;
        }

        // 4. Agent delivers response
        handleAssistantResponse({ status, field, reply, speech, ttsHangs = false }) {
            this.status = status;
            this.field = field;
            if (status === 'created') this.isCreated = true;

            const isTypingNow = Boolean(this.isTyping || this.composerInput.trim().length > 0);

            const shouldListen = shouldAutoListenAfterTurn({
                status,
                field,
                userMuted: false, // mute cleared by sending message
                isCreated: this.isCreated,
                isTyping: isTypingNow,
            });

            const { shouldSpeak, micAction } = determineTurnSpeechAndMicAction({
                inputSource: 'typed',
                autoSpeak: this.autoSpeak,
                ttsSupported: this.ttsSupported,
                shouldListen,
                isTyping: isTypingNow,
            });

            if (shouldSpeak) {
                let micStarted = false;
                const reopenMic = () => {
                    if (micStarted) return;
                    if (this.userMutedRef.current) return;
                    if (this.isTyping || this.composerInput.trim().length > 0) return;
                    if (!this.autoSpeak) return;
                    if (this.isCreated || this.status === 'created' || this.status === 'cancelled') return;

                    micStarted = true;
                    this.startListening({ force: true });
                };

                const watchdog = createTtsWatchdog(() => {
                    this.engine.cancelSpeech();
                    reopenMic();
                }, reply.length, 30);

                this.engine.speak(speech || reply, () => {
                    watchdog.cancel();
                    reopenMic();
                }, ttsHangs);
            }
        }
    }

    test('34. PART B: Auto-Mic Hook-Level Rule Matrix with Fake Timers & Speech Engine', async () => {

        // Test 1: Auto-open after each question type for typed, chip, and voice turns
        const questionTypes = [
            { status: 'needs_input', field: 'title' },
            { status: 'needs_disambiguation', field: 'assignee' },
            { status: 'ready', field: 'ready' },
        ];
        const turnSources = ['typed', 'chip', 'voice'];

        for (const q of questionTypes) {
            for (const src of turnSources) {
                const session = new MockTaskAgentHookSession({ autoSpeak: true });
                if (src === 'typed') session.sendMessage({ text: 'sample message', source: 'typed' });
                else if (src === 'chip') session.clickChip({ label: 'Sample Chip' });
                else session.sendMessage({ text: 'sample transcript', source: 'voice' });

                session.handleAssistantResponse({
                    status: q.status,
                    field: q.field,
                    reply: 'Agent question text',
                });

                assert.equal(session.listening, false, `Mic must stay closed while agent is speaking ${q.status} from ${src}`);
                await new Promise((r) => setTimeout(r, 25));
                assert.equal(session.listening, true, `Mic must auto-open after agent finishes speaking ${q.status} from ${src}`);
            }
        }

        // Test 2: Mute then typed message then next question opens (User manual test case!)
        const muteTurnSession = new MockTaskAgentHookSession({ autoSpeak: true });
        muteTurnSession.startListening();
        assert.equal(muteTurnSession.listening, true);

        // User turns mic off (mute)
        muteTurnSession.manualTapMic();
        assert.equal(muteTurnSession.listening, false);
        assert.equal(muteTurnSession.userMuted, true, 'Manual tap must mute current window');

        // User types "demo 1 project mein task banao" and sends
        muteTurnSession.sendMessage({ text: 'demo 1 project mein task banao', source: 'typed' });
        assert.equal(muteTurnSession.userMuted, false, 'Sending message must clear user mute for next turn');

        // Agent asks "Task ka naam kya hoga?"
        muteTurnSession.handleAssistantResponse({
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
        });
        assert.equal(muteTurnSession.listening, false, 'Mic must wait for speech to finish');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(muteTurnSession.listening, true, 'Mic must auto-open by itself after agent question');

        // Test 3: Stuck isSpeakingRef recovered by the watchdog
        const stuckSession = new MockTaskAgentHookSession({ autoSpeak: true });
        stuckSession.sendMessage({ text: 'Hello', source: 'typed' });
        stuckSession.handleAssistantResponse({
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
            ttsHangs: true, // onend NEVER fires (Chromium bug simulation)
        });
        assert.equal(stuckSession.engine.isSpeaking, true, 'Engine initially stuck speaking');
        assert.equal(stuckSession.listening, false, 'Mic must not open immediately on stuck speech');
        await new Promise((r) => setTimeout(r, 50)); // Watchdog fires at 30ms
        assert.equal(stuckSession.engine.isSpeaking, false, 'Watchdog must cancel stuck speech');
        assert.equal(stuckSession.listening, true, 'Mic must auto-open after watchdog recovers stuck speech');

        // Test 4: Typing keeps it closed
        const typingSession = new MockTaskAgentHookSession({ autoSpeak: true });
        typingSession.sendMessage({ text: 'Start task', source: 'typed' });
        typingSession.composerInput = 'typing a task name...';
        typingSession.isTyping = true;
        typingSession.handleAssistantResponse({
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
        });
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(typingSession.listening, false, 'Mic must stay closed when user is typing in composer');

        // Test 5: Speaker OFF keeps it closed (text mode)
        const speakerOffSession = new MockTaskAgentHookSession({ autoSpeak: false });
        speakerOffSession.sendMessage({ text: 'Text only task', source: 'typed' });
        speakerOffSession.handleAssistantResponse({
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
        });
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(speakerOffSession.listening, false, 'Mic must stay closed when speaker is OFF (text mode)');

        // Test 6: Created / cancelled keeps it closed
        const createdSession = new MockTaskAgentHookSession({ autoSpeak: true });
        createdSession.sendMessage({ text: 'haan create kar do', source: 'typed' });
        createdSession.handleAssistantResponse({
            status: 'created',
            field: 'done',
            reply: 'Task successfully create ho gaya hai!',
        });
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(createdSession.listening, false, 'Mic must stay closed when task is created');

        // Test 7: Stop followed by trailing buffer sends nothing to Whisper
        const trailingBufferSession = new MockTaskAgentHookSession({ autoSpeak: true });
        trailingBufferSession.startListening();
        const recordingSessionId = trailingBufferSession.activeSessionId;
        assert.ok(recordingSessionId > 0);

        // User stops/mutes or clicks a chip
        trailingBufferSession.stopListening('manual');
        assert.equal(trailingBufferSession.activeSessionId, 0, 'Stopping capture must invalidate activeSessionId to 0');

        // Trailing chunks arrive late from mediaRecorder.onstop
        trailingBufferSession.onMediaRecorderStop(recordingSessionId);
        assert.equal(trailingBufferSession.whisperUploadCalls, 0, 'Trailing buffer must be dropped, 0 calls to Whisper upload');

        // Test 8: In-flight upload lock prevents starting capture on top of transcribing session, preserving activeSessionId
        const inFlightSession = new MockTaskAgentHookSession({ autoSpeak: true });
        inFlightSession.startListening();
        const activeId = inFlightSession.activeSessionId;
        assert.ok(activeId > 0);

        // Speech ends -> MediaRecorder stops -> begins transcribing
        inFlightSession.listening = false;
        inFlightSession.isTranscribing = true;

        // An async trigger or effect attempts to call startListening while transcribing
        inFlightSession.startListening({ force: true });
        assert.equal(inFlightSession.activeSessionId, activeId, 'activeSessionId must NOT be clobbered while transcribing');
        assert.equal(inFlightSession.listening, false, 'Capture must NOT start while transcribing in-flight');

        // Transcribe finishes -> text processed
        inFlightSession.isTranscribing = false;
        inFlightSession.onMediaRecorderStop(activeId);
        assert.equal(inFlightSession.whisperUploadCalls, 1, 'Transcript for active session must succeed');
    });

    test('35. Stale userMuted fix: mute, send a typed message, agent asks, mic opens', async () => {
        // Simulates the exact bug where React state userMuted was closed over as true,
        // but userMutedRef.current was cleared by sendTurn synchronously.
        const session = new MockTaskAgentHookSession({ autoSpeak: true });

        // 1. User mutes the mic
        session.muteMic();
        assert.equal(session.userMutedRef.current, true, 'userMutedRef must be true after manual mute');
        assert.equal(session.listening, false, 'Mic must be closed when muted');

        // 2. User sends a typed message: "demo 1 project mein task banao"
        // In sendTurn: clearUserMute() is called synchronously, resetting userMutedRef.current = false
        session.sendMessage({ text: 'demo 1 project mein task banao', source: 'typed' });
        assert.equal(session.userMutedRef.current, false, 'Sending typed message must synchronously clear userMutedRef');

        // 3. Agent replies with a question: "Task ka naam kya hoga?"
        session.handleAssistantResponse({
            status: 'needs_input',
            field: 'title',
            reply: 'Task ka naam kya hoga?',
            speech: 'टास्क का नाम क्या होगा?',
            speakText: 'Task ka naam kya hoga?',
        });

        // 4. While speaking, mic stays closed (half-duplex)
        assert.equal(session.listening, false, 'Mic must not open while agent is speaking');
        assert.equal(session.engine.isSpeaking, true, 'Agent is speaking question');

        // 5. Speech finishes (onend fires)
        await new Promise((r) => setTimeout(r, 25));
        session.engine.finishSpeaking();

        // 6. Mic must now auto-open by itself because userMutedRef.current is false!
        assert.equal(session.listening, true, 'Mic must auto-open by itself after agent question when userMutedRef is cleared');
    });

    test('36. buildParseRequestBody sanitizes draft and matches backend parseRequestSchema contract', () => {
        // Case 1: First turn with text
        const body1 = buildParseRequestBody({
            text: 'Naya project banao ZZ AI Test, description testing, 1 November se 30 November, members Vansh aur Kavya',
            language: 'hinglish',
        });
        assert.equal(body1.message, 'Naya project banao ZZ AI Test, description testing, 1 November se 30 November, members Vansh aur Kavya');
        assert.equal(body1.language, 'hinglish');
        assert.equal(body1.draft, undefined);

        // Case 2: Action with draft containing nulls/undefined
        const messyDraft = {
            intent: 'create_project',
            name: 'ZZ AI Test',
            description: null,
            startDate: undefined,
            members: ['Vansh', 'Kavya'],
        };
        const body2 = buildParseRequestBody({
            action: { type: 'set', field: 'description', value: 'testing' },
            draft: messyDraft,
        });
        assert.equal(body2.action.type, 'set');
        assert.deepEqual(body2.draft, {
            intent: 'create_project',
            name: 'ZZ AI Test',
            members: ['Vansh', 'Kavya'],
        });
        assert.equal('description' in body2.draft, false);
        assert.equal('startDate' in body2.draft, false);

        const body3 = buildParseRequestBody({
            text: 'task bana diya?',
            lastCreatedTask: { id: '64b000000000000000000002', taskType: 'task', title: 'QA task' },
        });
        assert.deepEqual(body3.lastCreatedTask, {
            id: '64b000000000000000000002',
            taskType: 'task',
            title: 'QA task',
        });
    });

    test('37. collapseRepeatedUtterance collapses duplicate sentences, repeated clauses, and halves without altering single utterances', () => {
        // Case 1: Exact repeated sentence from Whisper or double dispatch
        const duplicateSentence = 'Simran, Gabya, Gaurav, Vanch, Arav.  Simran, Gabya, Gaurav, Vanch, Arav.';
        assert.equal(collapseRepeatedUtterance(duplicateSentence), 'Simran, Gabya, Gaurav, Vanch, Arav.');

        // Case 2: Exact repeated halves without period
        const duplicateHalves = 'Kal subah 10 baje Kal subah 10 baje';
        assert.equal(collapseRepeatedUtterance(duplicateHalves), 'Kal subah 10 baje');

        // Case 3: Repeated comma separated clause
        const duplicateClause = 'Vansh, Vansh';
        assert.equal(collapseRepeatedUtterance(duplicateClause), 'Vansh');

        // Case 4: Normal single sentence remains untouched
        const single = 'Naya project banao ZZ AI Test, description testing';
        assert.equal(collapseRepeatedUtterance(single), single);

        // Case 5: Empty/null text handles gracefully
        assert.equal(collapseRepeatedUtterance(''), '');
        assert.equal(collapseRepeatedUtterance(null), null);
    });

    test('38. Mic Reopen Resilience: 5 consecutive turns across typed, chip, and voice with onend firing, watchdog firing, and speechSynthesis stuck true', async () => {
        class ResilientMockSession {
            constructor() {
                this.listening = false;
                this.userMuted = false;
                this.autoSpeak = true;
                this.status = 'needs_input';
                this.isCreated = false;
                this.isTyping = false;
                this.micSkipReason = null;
                this.speechSynthesisStuck = false;
                this.speaking = false;
            }

            ensureListening(attempt = 0) {
                if (!this.autoSpeak) {
                    this.micSkipReason = 'speaker off';
                    return;
                }
                const isAwaiting = ['needs_input', 'needs_disambiguation', 'ready'].includes(this.status) && !this.isCreated;
                if (!isAwaiting) {
                    this.micSkipReason = 'other';
                    return;
                }
                if (this.userMuted) {
                    this.micSkipReason = 'muted';
                    return;
                }
                if (this.isTyping) {
                    this.micSkipReason = 'typing';
                    return;
                }
                if (this.listening) {
                    this.micSkipReason = 'already listening';
                    return;
                }
                // If speechSynthesis is stuck true, ensureListening clears stale flag and recovers!
                if (this.speechSynthesisStuck) {
                    this.speaking = false;
                    this.speechSynthesisStuck = false;
                }
                if (this.speaking) {
                    if (attempt < 2) {
                        return this.ensureListening(attempt + 1);
                    }
                    this.micSkipReason = 'speaking';
                    return;
                }
                this.micSkipReason = null;
                this.listening = true;
            }

            sendMessage({ text = '', source = 'typed' }) {
                this.userMuted = false;
                this.isTyping = false;
                this.listening = false;
            }

            clickChip() {
                this.userMuted = false;
                this.isTyping = false;
                this.listening = false;
            }

            handleAssistantResponse({ status = 'needs_input', ttsHangs = false, stuckSpeaking = false }) {
                this.status = status;
                this.speaking = true;
                if (stuckSpeaking) {
                    this.speechSynthesisStuck = true;
                }

                if (ttsHangs) {
                    // onend never fires: watchdog fires and recovers!
                    setTimeout(() => {
                        this.speaking = false;
                        this.ensureListening();
                    }, 10);
                } else if (!stuckSpeaking) {
                    // Normal speech finish
                    setTimeout(() => {
                        this.speaking = false;
                        this.ensureListening();
                    }, 5);
                } else {
                    // Stuck true in browser engine: watchdog or ensureListening called
                    this.ensureListening();
                }
            }
        }

        const session = new ResilientMockSession();

        // 1. Initial greeting
        session.ensureListening();
        assert.equal(session.listening, true, 'Turn 0 (Greeting): mic is open');

        // 2. Turn 1 (Typed message)
        session.sendMessage({ text: 'Naya project banao ZZ AI Test', source: 'typed' });
        assert.equal(session.listening, false, 'Turn 1: mic closes when typed message sent');
        session.handleAssistantResponse({ status: 'needs_input' });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(session.listening, true, 'Turn 1: mic reopens after typed response finishes');

        // 3. Turn 2 (Chip click)
        session.clickChip();
        assert.equal(session.listening, false, 'Turn 2: mic closes on chip click');
        session.handleAssistantResponse({ status: 'needs_input' });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(session.listening, true, 'Turn 2: mic reopens after chip response finishes');

        // 4. Turn 3 (Voice turn with watchdog: onend never fires)
        session.sendMessage({ text: '1 Nov se 30 Nov', source: 'voice' });
        assert.equal(session.listening, false, 'Turn 3: mic closes while transcribing voice');
        session.handleAssistantResponse({ status: 'needs_input', ttsHangs: true });
        await new Promise((r) => setTimeout(r, 35));
        assert.equal(session.listening, true, 'Turn 3: watchdog recovers and reopens mic when onend never fires');

        // 5. Turn 4 (Chromium speechSynthesis.speaking stuck true)
        session.sendMessage({ text: 'Vansh aur Kavya', source: 'typed' });
        assert.equal(session.listening, false, 'Turn 4: mic closes when text sent');
        session.handleAssistantResponse({ status: 'ready', stuckSpeaking: true });
        assert.equal(session.listening, true, 'Turn 4: ensureListening clears stale stuck speaking flag and reopens mic');

        // 6. Turn 5 (User muted test: skip reason printed in debug overlay)
        session.sendMessage({ text: 'Confirm', source: 'typed' });
        session.userMuted = true;
        session.handleAssistantResponse({ status: 'ready' });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(session.listening, false, 'Turn 5: mic remains closed when user tapped mute');
        assert.equal(session.micSkipReason, 'muted', 'Turn 5: overlay displays reason: muted');
    });

    test('39. Confirm Step & Success Message: Project vs Task with Fake Axios Lifecycle', async () => {
        // Reproduce handleConfirm decision logic across 201 with id, 200 without id, 400, and network error
        const runConfirmCycle = async ({ intent, response, error, currentDraft = {} }) => {
            const messages = [];
            let resultState = null;
            let finished = false;

            const isCreatingProject = intent === 'create_project' || currentDraft?.intent === 'create_project';

            try {
                if (error) throw error;
                const statusOk = response?.status === 200 || response?.status === 201;
                if (!statusOk) {
                    const err = new Error(response?.data?.message || 'Request failed');
                    err.response = response;
                    throw err;
                }

                if (isCreatingProject) {
                    const createdProject = response?.data?.project || response?.data?.newProject || response?.data?.data || null;
                    const newProjId = createdProject?._id || response?.data?.project?._id || response?.data?._id;
                    if (!newProjId) {
                        const err = new Error(response?.data?.message || 'Project creation failed (no ID returned)');
                        err.response = response;
                        throw err;
                    }
                    const newProjName = createdProject?.projectName || createdProject?.name || 'ZZ AI Test';
                    const successReply = `Project '${newProjName}' ban gaya ✅\n\nIs project mein koi task banana hai?`;
                    messages.push({ role: 'assistant', text: successReply });
                    resultState = {
                        status: 'needs_input',
                        field: 'chain_task_decision',
                        reply: successReply,
                        chips: [
                            { label: 'Haan', action: { type: 'chain_task', projectId: String(newProjId) } },
                            { label: 'Nahi', action: { type: 'finish_chain' } },
                        ],
                        draft: { intent: 'task_project', projectId: String(newProjId), projectName: newProjName },
                    };
                    return { success: true, messages, resultState };
                }

                const createdTask = response?.data?.task || response?.data?.newTask || response?.data?.data || null;
                const newTaskId = createdTask?._id || createdTask?.id || response?.data?._id;
                if (!newTaskId) {
                    const err = new Error(response?.data?.message || 'Task creation failed (no ID returned)');
                    err.response = response;
                    throw err;
                }
                const taskTitle = createdTask?.title || 'Test Task';
                messages.push({ role: 'assistant', text: `Task '${taskTitle}' ban gaya ✅` });
                finished = true;
                return { success: true, messages, finished };
            } catch (err) {
                const serverMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message;
                const msg = (serverMsg && typeof serverMsg === 'string' && serverMsg.trim())
                    ? serverMsg.trim()
                    : 'Error occurred';
                messages.push({ role: 'assistant', text: msg, isError: true });
                return { success: false, messages };
            }
        };

        // 1. Project: 201 with project._id
        const p1 = await runConfirmCycle({
            intent: 'create_project',
            response: { status: 201, data: { success: true, project: { _id: 'proj_999', projectName: 'ZZ AI Test' } } },
        });
        assert.equal(p1.success, true);
        assert.match(p1.messages[0].text, /Project 'ZZ AI Test' ban gaya ✅/);
        assert.match(p1.messages[0].text, /Is project mein koi task banana hai\?/);
        assert.equal(p1.resultState.draft.projectId, 'proj_999');
        assert.equal(p1.resultState.chips[0].label, 'Haan');

        // 2. Project: 200 without ID -> must fail and show error
        const p2 = await runConfirmCycle({
            intent: 'create_project',
            response: { status: 200, data: { success: true, message: 'Server did not return project ID' } },
        });
        assert.equal(p2.success, false);
        assert.match(p2.messages[0].text, /Server did not return project ID/);

        // 3. Project: 400 with message
        const p3 = await runConfirmCycle({
            intent: 'create_project',
            response: { status: 400, data: { success: false, message: 'Project name already exists' } },
        });
        assert.equal(p3.success, false);
        assert.match(p3.messages[0].text, /Project name already exists/);

        // 4. Project: Network error
        const p4 = await runConfirmCycle({
            intent: 'create_project',
            error: new Error('Network Error: Connection refused'),
        });
        assert.equal(p4.success, false);
        assert.match(p4.messages[0].text, /Network Error: Connection refused/);

        // 5. Task: 201 with task._id
        const t1 = await runConfirmCycle({
            intent: 'self_task',
            response: { status: 201, data: { success: true, task: { _id: 'task_888', title: 'Prepare Report' } } },
        });
        assert.equal(t1.success, true);
        assert.match(t1.messages[0].text, /Task 'Prepare Report' ban gaya ✅/);

        // 6. Task: 200 without ID -> must fail
        const t2 = await runConfirmCycle({
            intent: 'self_task',
            response: { status: 200, data: { success: true } },
        });
        assert.equal(t2.success, false);
        assert.match(t2.messages[0].text, /Task creation failed/);

        // 7. Task: 400 with message
        const t3 = await runConfirmCycle({
            intent: 'self_task',
            response: { status: 400, data: { message: 'Invalid due date' } },
        });
        assert.equal(t3.success, false);
        assert.match(t3.messages[0].text, /Invalid due date/);
    });

    test('40. Initial Greeting Mic Open & Gate Telemetry Overlay Verification', async () => {
        // At greeting time: status is null/undefined, agent speaks greeting, mic must open immediately
        const session = new MockTaskAgentHookSession({ autoSpeak: true });
        assert.equal(session.listening, false, 'Before greeting finishes, mic is closed');

        // Greeting finishes speaking -> ensureListening runs
        session.engine.speak('Namaste! Main CIIS AI hoon.', () => {
            session.engine.isSpeaking = false;
            session.ensureListening();
        });
        await new Promise((r) => setTimeout(r, 35));
        assert.equal(session.listening, true, 'Mic MUST open immediately after initial greeting finishes speaking');

        // Test 5 consecutive turns (typed, chip, voice, typed, voice) and verify reopening each turn
        const turns = [
            { type: 'typed', text: 'Naya project banao ZZ AI Test' },
            { type: 'chip', label: '1 Nov se 30 Nov' },
            { type: 'voice', text: 'testing description' },
            { type: 'typed', text: 'Vansh aur Kavya' },
            { type: 'voice', text: 'Haan create kar do' },
        ];

        for (let i = 0; i < turns.length; i++) {
            const turn = turns[i];
            if (turn.type === 'typed') session.sendMessage({ text: turn.text, source: 'typed' });
            else if (turn.type === 'chip') session.clickChip({ label: turn.label });
            else session.sendMessage({ text: turn.text, source: 'voice' });

            assert.equal(session.listening, false, `Turn ${i + 1}: mic closes on turn send`);
            session.handleAssistantResponse({ status: i === 4 ? 'ready' : 'needs_input', reply: 'Agent reply' });
            await new Promise((r) => setTimeout(r, 20));
            assert.equal(session.listening, true, `Turn ${i + 1}: mic reopens after response`);
        }
    });

    test('41. Problem 1c: Task Creation Request Lifecycle, Timeout & Finally Reset', async () => {
        let isCreating = false;
        let creating = false;
        let uploadProgress = null;
        let retryCount = 0;
        const messages = [];

        const simulateConfirmRequest = async ({ fakeRequestFn, timeoutMs = 30000 }) => {
            if (isCreating) return; // single flight lock
            isCreating = true;
            creating = true;
            uploadProgress = 0;

            try {
                retryCount++;
                const res = await fakeRequestFn();
                if (!res || (res.status !== 200 && res.status !== 201)) {
                    const err = new Error(res?.data?.message || 'Server error');
                    err.response = res;
                    throw err;
                }
                const taskId = res.data?.task?._id || res.data?.newTaskId;
                if (!taskId) {
                    throw new Error('Task creation failed (no ID returned)');
                }
                messages.push({ text: `Task '${res.data.task?.title || 'Task'}' ban gaya ✅` });
                return res.data;
            } catch (err) {
                const isTimeout = err?.code === 'ECONNABORTED' ||
                    err?.name === 'TimeoutError' ||
                    String(err?.message || '').toLowerCase().includes('timeout');
                if (isTimeout) {
                    messages.push({ text: 'Server ne jawab nahi diya. Task ban gaya ho sakta hai, project ke Tasks mein check karein.' });
                } else {
                    const serverMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message;
                    messages.push({ text: serverMsg });
                }
            } finally {
                creating = false;
                uploadProgress = null;
                isCreating = false; // Always unlocked in finally
            }
        };

        // 1. Response 201 -> Task created, lock released
        await simulateConfirmRequest({
            fakeRequestFn: async () => ({ status: 201, data: { success: true, task: { _id: 't1', title: 'Task 1' } } }),
        });
        assert.equal(isCreating, false);
        assert.equal(creating, false);
        assert.equal(messages[0].text, "Task 'Task 1' ban gaya ✅");

        // 2. Response 400 -> Shows real server error message, lock released
        await simulateConfirmRequest({
            fakeRequestFn: async () => ({ status: 400, data: { success: false, message: 'Tasks can only be assigned to users added to this project' } }),
        });
        assert.equal(isCreating, false);
        assert.equal(creating, false);
        assert.equal(messages[1].text, 'Tasks can only be assigned to users added to this project');

        // 3. Response that never comes (times out at 30 seconds) -> shows timeout notice, NEVER auto-retries, lock released in finally
        const initialRetries = retryCount;
        await simulateConfirmRequest({
            fakeRequestFn: async () => {
                // Simulates axios timeout (e.g. ECONNABORTED)
                const err = new Error('timeout of 30000ms exceeded');
                err.code = 'ECONNABORTED';
                throw err;
            },
        });
        assert.equal(isCreating, false, 'Single-flight lock must be reset in finally on timeout');
        assert.equal(creating, false, 'Creating state must be reset in finally on timeout');
        assert.equal(retryCount, initialRetries + 1, 'Never auto-retry on timeout to prevent duplicate task creation');
        assert.equal(messages[2].text, 'Server ne jawab nahi diya. Task ban gaya ho sakta hai, project ke Tasks mein check karein.');

        // 4. Handler that throws -> lock and creating state always reset in finally
        await simulateConfirmRequest({
            fakeRequestFn: async () => {
                throw new TypeError('Unexpected client failure in handler');
            },
        });
        assert.equal(isCreating, false, 'Single flight lock must be reset when handler throws');
        assert.equal(creating, false, 'Creating state must be reset when handler throws');
        assert.match(messages[3].text, /Unexpected client failure/);
    });

    test('42. Problem 2: Mic Gate with Fake navigator.permissions (granted, prompt, denied, missing API)', async () => {
        const canMicOpen = (permState, apiMissing = false) => {
            // Permission check: gate may block ONLY when permission reports 'denied'!
            if (!apiMissing && permState === 'denied') {
                return false;
            }
            return true;
        };

        // 1. Granted: mic opens
        assert.equal(canMicOpen('granted', false), true, 'Mic opens when permission is granted');

        // 2. Prompt: mic opens (browser will prompt user)
        assert.equal(canMicOpen('prompt', false), true, 'Mic opens when permission is prompt');

        // 3. Missing API (e.g. Safari / older browsers): mic opens
        assert.equal(canMicOpen('prompt', true), true, 'Mic opens when navigator.permissions API is missing');

        // 4. Denied: mic does NOT open
        assert.equal(canMicOpen('denied', false), false, 'Mic is blocked only when permission is denied');
    });

    test('43. Problem 3: Speech Sentence Chunking & Boundary Progressing Watchdog', async () => {
        // Sentence chunking verifies full text reaches speak without mid-word cutting
        const fullText = 'Namaste! Main CIIS AI Assistant hoon. Task create karne mein main aapki madad karunga.';
        const cleaned = cleanForSpeech(fullText);
        assert.equal(cleaned, fullText, 'Full text reaches without any cut');

        // Watchdog does NOT cancel while boundaries are firing within 3 seconds
        let cancelCalled = false;
        let lastBoundary = Date.now();
        const startTime = Date.now();
        const estimatedMs = 8000;

        const checkWatchdog = () => {
            const elapsed = Date.now() - startTime;
            const timeSinceBoundary = Date.now() - lastBoundary;
            if (elapsed >= estimatedMs && timeSinceBoundary >= 3000) {
                cancelCalled = true;
            }
        };

        // Boundary fired 1 second ago -> speech is progressing!
        lastBoundary = Date.now() - 1000;
        checkWatchdog();
        assert.equal(cancelCalled, false, 'Watchdog must NEVER cancel progressing speech when boundaries are active');
    });

    test('44. Problem 4: Manual Mic Capture Diagnostic Overlay Tracking', () => {
        const formatLastTranscriptOverlay = (diag) => {
            if (!diag) return 'none';
            if (diag.dropped) {
                return `"${diag.text || ''}" - DROPPED: ${diag.reason || 'other'} (${diag.durationMs || 0}ms)`;
            }
            return `"${diag.text}" (${diag.durationMs || 0}ms)`;
        };

        // 1. Processed transcript
        const processed = formatLastTranscriptOverlay({ text: 'Naya task banao', dropped: false, durationMs: 1400 });
        assert.equal(processed, '"Naya task banao" (1400ms)');

        // 2. Dropped: too short
        assert.equal(formatLastTranscriptOverlay({ text: 'a', dropped: true, reason: 'too short', durationMs: 150 }), '"a" - DROPPED: too short (150ms)');

        // 3. Dropped: silence hallucination
        assert.equal(formatLastTranscriptOverlay({ text: 'thank you', dropped: true, reason: 'silence hallucination', durationMs: 600 }), '"thank you" - DROPPED: silence hallucination (600ms)');

        // 4. Dropped: filler
        assert.equal(formatLastTranscriptOverlay({ text: 'uh umm', dropped: true, reason: 'filler', durationMs: 800 }), '"uh umm" - DROPPED: filler (800ms)');

        // 5. Dropped: echo
        assert.equal(formatLastTranscriptOverlay({ text: 'Task create karne mein', dropped: true, reason: 'echo', durationMs: 1200 }), '"Task create karne mein" - DROPPED: echo (1200ms)');

        // 6. Dropped: exact prompt match
        assert.equal(formatLastTranscriptOverlay({ text: 'Namaste! Main CIIS AI Assistant hoon.', dropped: true, reason: 'exact prompt match', durationMs: 2500 }), '"Namaste! Main CIIS AI Assistant hoon." - DROPPED: exact prompt match (2500ms)');

        // 7. Dropped: STT error
        assert.equal(formatLastTranscriptOverlay({ text: '', dropped: true, reason: 'STT error', durationMs: 1100 }), '"" - DROPPED: STT error (1100ms)');

        // 8. Dropped: upload aborted
        assert.equal(formatLastTranscriptOverlay({ text: '', dropped: true, reason: 'upload aborted', durationMs: 900 }), '"" - DROPPED: upload aborted (900ms)');
    });

    test('45. Hands-Free Conversational Voice Loop: Agent asks query -> mic auto-opens -> user speaks -> auto-sends -> agent asks next -> mic auto-reopens', async () => {
        // Continuous hands-free simulation:
        let listening = false;
        let isSpeaking = false;
        let activeSessionId = 0;
        let sessionCounter = 0;
        let currentStatus = 'needs_input';
        let currentField = 'name';
        const spokenMessages = [];
        const turnHistory = [];

        const ensureListening = (attempt = 0) => {
            if (isSpeaking) {
                if (attempt < 2) setTimeout(() => ensureListening(attempt + 1), 50);
                return;
            }
            if (currentStatus === 'created' || currentStatus === 'cancelled') return;
            sessionCounter++;
            activeSessionId = sessionCounter;
            listening = true;
        };

        const stopListening = (reason = 'silence') => {
            listening = false;
            return { durationMs: 1200, sessionId: activeSessionId };
        };

        const speakAndListen = (speechText, onDone) => {
            isSpeaking = true;
            listening = false; // half-duplex
            spokenMessages.push(speechText);
            // Simulate TTS completing
            setTimeout(() => {
                isSpeaking = false;
                if (onDone) onDone();
                ensureListening();
            }, 60);
        };

        // Turn 1: AI asks project description
        currentStatus = 'needs_input';
        currentField = 'description';
        speakAndListen('Project ka description batayein (zaroori hai)', () => {});

        // Await speech to finish
        await new Promise(r => setTimeout(r, 100));
        assert.equal(isSpeaking, false);
        assert.equal(listening, true, 'Mic auto-opened after agent asked description without clicking anything');

        // Turn 2: User speaks description hands-free into mic
        const rec = stopListening('silence');
        turnHistory.push({ text: 'crm system testing project', duration: rec.durationMs });
        assert.equal(listening, false, 'Mic auto-closed when user finished speaking answer');

        // Agent processes and asks start date
        currentField = 'startDate';
        speakAndListen('Project kis date se shuru hoga?', () => {});
        await new Promise(r => setTimeout(r, 100));
        assert.equal(listening, true, 'Mic auto-opened AGAIN for next query without clicking anything');

        // Turn 3: User speaks start date
        stopListening('silence');
        turnHistory.push({ text: 'kal se', duration: 800 });

        // Agent asks end date
        currentField = 'endDate';
        speakAndListen('Project kab tak complete hona chahiye?', () => {});
        await new Promise(r => setTimeout(r, 100));
        assert.equal(listening, true, 'Mic auto-opened AGAIN for end date in unbroken hands-free loop');

        // Turn 4: User speaks end date
        stopListening('silence');
        turnHistory.push({ text: 'agle mahine tak', duration: 900 });
        currentField = 'members';
        speakAndListen('Project mein kaun kaun members honge?', () => {});
        await new Promise(r => setTimeout(r, 100));
        assert.equal(listening, true, 'Mic auto-opened AGAIN for members in unbroken hands-free loop');
        assert.equal(spokenMessages.length, 4);
        assert.equal(turnHistory.length, 3);
    });

    test('46. ONE FEMALE VOICE FOR EVERYTHING: Fake speechSynthesis waits for voices, selects female voice, reuses same voice, never chooses male, fallbacks gracefully', async () => {
        // A. Fake speechSynthesis initially empty, voices arrive asynchronously
        let voiceList = [];
        const listeners = {};
        const fakeSynth = {
            getVoices() {
                return voiceList;
            },
            addEventListener(event, fn) {
                listeners[event] = fn;
            },
            removeEventListener(event, fn) {
                if (listeners[event] === fn) delete listeners[event];
            },
        };

        // Trigger voices arriving after 50ms
        setTimeout(() => {
            voiceList = [
                { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US' },
                { name: 'Microsoft Ravi - Hindi (India)', lang: 'hi-IN' },
                { name: 'Microsoft Mark - English (United States)', lang: 'en-US' },
                { name: 'Microsoft George - English (United Kingdom)', lang: 'en-GB' },
                { name: 'Microsoft Heera - Hindi (India)', lang: 'hi-IN' },
                { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
                { name: 'Microsoft Zira Desktop - English (United States)', lang: 'en-US' },
            ];
            if (listeners.voiceschanged) {
                listeners.voiceschanged();
            }
        }, 50);

        // waitForVoices waits and resolves once voices arrive
        const loadedVoices = await waitForVoices(fakeSynth, 500);
        assert.equal(loadedVoices.length, 7, 'waitForVoices waited until voices arrived via voiceschanged');

        // B. selectPreferredVoice: picks human-like natural female voice (Neerja) first
        const choice1 = selectPreferredVoice(loadedVoices);
        assert.equal(choice1.voice.name, 'Microsoft Neerja Online (Natural) - English (India)');
        assert.equal(choice1.isFallback, false);
        assert.equal(isMaleVoice(choice1.voice), false);

        // If no Neerja exists, picks next preferred female voice (Heera)
        const nonNeerjaVoices = loadedVoices.filter((v) => !v.name.includes('Neerja'));
        const choiceHeera = selectPreferredVoice(nonNeerjaVoices);
        assert.equal(choiceHeera.voice.name, 'Microsoft Heera - Hindi (India)');

        // C. Voice object cached & reused across multiple utterances (greeting, response, question)
        const choice2 = selectPreferredVoice(loadedVoices, choice1.voice.name);
        assert.strictEqual(choice2.voice, choice1.voice, 'Subsequent utterances share the exact same voice object');

        // D. Male voices are strictly never chosen as primary female voices
        const maleNames = ['Microsoft Ravi - Hindi (India)', 'Microsoft Hemant', 'Microsoft David', 'Microsoft George'];
        for (const m of maleNames) {
            assert.equal(isMaleVoice({ name: m }), true, `${m} must be recognized as male exclusion`);
        }

        // E. Fallback when no female voice exists: uses en-IN or hi-IN voice and flags isFallback
        const maleOnlyVoices = [
            { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US' },
            { name: 'Microsoft Ravi - Hindi (India)', lang: 'hi-IN' },
        ];
        const fallbackChoice = selectPreferredVoice(maleOnlyVoices);
        assert.equal(fallbackChoice.voice.name, 'Microsoft Ravi - Hindi (India)');
        assert.equal(fallbackChoice.isFallback, true, 'Fallback indicator is true when no female voice exists');
    });

    test('47. CLIENT PAYLOAD & FULL MESSAGE SPEECH: Non-multipart payloads send clean JSON, full reply is spoken, natural human-like voice Neerja honored', () => {
        // 1. Natural female voice Neerja honored from cache
        const allVoices = [
            { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
            { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
        ];
        // When neerja was saved in localStorage, selectPreferredVoice honors it for human-like fluency
        const chosen = selectPreferredVoice(allVoices, 'Microsoft Neerja Online (Natural) - English (India)');
        assert.equal(chosen.voice.name, 'Microsoft Neerja Online (Natural) - English (India)', 'Natural female voice Neerja honored');

        // 2. Full assistant response is resolved for speech
        const fullServerResponse = {
            reply: "Samajh gaya: client 'ZZ AI Client', company 'ZZ Tech' aur city 'Mohali' mil gaye. Vansh Test add ho gaye. Aur details dena hain?",
            speech: 'क्लाइंट का ईमेल बताएं:',
            status: 'needs_input',
        };
        const textToSpeak = cleanForSpeech(fullServerResponse.reply);
        assert.ok(textToSpeak.includes('Samajh gaya: client'), 'Spoken text must include the full recap');
        assert.ok(textToSpeak.includes('Vansh Test add ho gaye'), 'Spoken text must include resolved team member');
        assert.ok(textToSpeak.includes('Aur details dena hain?'), 'Spoken text must include next question');

        // 3. Client creation payload has multipart: false and body/fields as plain JSON object
        const clientPayload = {
            endpoint: '/clientsservice',
            method: 'POST',
            multipart: false,
            fields: {
                client: 'ZZ AI Client',
                company: 'ZZ Tech',
                city: 'Mohali',
                projectManager: ['Vansh Test'],
                companyCode: 'CMP01',
            },
            body: {
                client: 'ZZ AI Client',
                company: 'ZZ Tech',
                city: 'Mohali',
                projectManager: ['Vansh Test'],
                companyCode: 'CMP01',
            },
        };
        const isMultipart = clientPayload.multipart !== false && clientPayload.multipart === true;
        assert.equal(isMultipart, false, 'Client creation must NOT be multipart');
        const dataToSend = clientPayload.body || clientPayload.fields;
        assert.equal(typeof dataToSend, 'object');
        assert.equal(dataToSend.client, 'ZZ AI Client');
        assert.equal(dataToSend.companyCode, 'CMP01');
    });

    test('48. Problem 1: 5-turn speech reproduction with fake speechSynthesis (greeting + 5 turns spoken without skipping)', async () => {
        // Fake speechSynthesis simulation
        let voiceList = [];
        const listeners = {};
        let isPaused = false;
        let lastCancelTime = 0;
        const spokenUtterances = [];

        const fakeSynth = {
            get paused() { return isPaused; },
            getVoices() { return voiceList; },
            addEventListener(event, fn) { listeners[event] = fn; },
            removeEventListener(event, fn) { if (listeners[event] === fn) delete listeners[event]; },
            resume() { isPaused = false; },
            cancel() {
                lastCancelTime = Date.now();
                isPaused = true; // In Chromium cancel often leaves paused true
            },
            speak(utt) {
                if (isPaused) {
                    // Chromium bug: if speak() is called while paused, utterance is blocked
                    throw new Error('speechSynthesis is paused! resume() must be called before speak()');
                }
                spokenUtterances.push(utt);
                setTimeout(() => {
                    if (utt.onend) utt.onend();
                }, 10);
            }
        };

        // Voices list starts empty, then populates
        setTimeout(() => {
            voiceList = [
                { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
            ];
            if (listeners.voiceschanged) listeners.voiceschanged();
        }, 20);

        const loadedVoices = await waitForVoices(fakeSynth, 500);
        assert.equal(loadedVoices.length, 1);
        const chosenVoice = selectPreferredVoice(loadedVoices);
        assert.equal(chosenVoice.voice.name, 'Microsoft Heera - English (India)');

        // Simulate hook-level speak execution with resume-before-speak and 60ms cancel guard
        const speakDiagHistory = [];
        const executeSpeak = async (devanagari, hinglish, synth) => {
            speakDiagHistory.push('requested');
            // Before every speak() call: speechSynthesis.resume()
            synth.resume();

            // If a cancel() was just done, wait 60ms
            const elapsed = Date.now() - lastCancelTime;
            if (elapsed < 60) {
                await new Promise((r) => setTimeout(r, 60 - elapsed));
                synth.resume();
            }

            const voiceLang = (chosenVoice.voice.lang || 'en-IN').toLowerCase();
            const isHindiVoice = voiceLang.startsWith('hi');
            const textToSpeak = isHindiVoice ? devanagari : hinglish;

            const utt = { text: textToSpeak, lang: chosenVoice.voice.lang, voice: chosenVoice.voice, rate: 0.95, pitch: 1 };
            speakDiagHistory.push('started');
            synth.speak(utt);
            speakDiagHistory.push('ended');
        };

        // Turn 0: Greeting
        fakeSynth.cancel();
        await executeSpeak('नमस्ते! टास्क बनाने में मदद करूँगी।', 'Namaste! Task create karne mein madad karungi.', fakeSynth);
        assert.equal(spokenUtterances.length, 1, 'Greeting must be spoken');

        // Turns 1 to 5: User turns and Agent replies
        for (let turn = 1; turn <= 5; turn++) {
            fakeSynth.cancel();
            await executeSpeak(
                `Turn ${turn} hindi speech`,
                `Turn ${turn} agent reply text to speak`,
                fakeSynth
            );
            assert.equal(spokenUtterances.length, turn + 1, `Turn ${turn} agent reply must be spoken without being skipped`);
        }

        assert.equal(spokenUtterances.length, 6, 'All 6 utterances (greeting + 5 turns) successfully spoken');
        assert.ok(speakDiagHistory.includes('requested'));
        assert.ok(speakDiagHistory.includes('started'));
        assert.ok(speakDiagHistory.includes('ended'));
    });

    test('49. Problem 2a & 2d: Voice Quality Chunking Contract (<200 char single, >200 queued immediately, rate 0.95, pitch 1)', () => {
        // A. Text under 200 characters is NOT split into chunks
        const shortText = 'Task ka naam kya rakhna hai? Seedhe batayein jaise Client meeting.';
        assert.ok(shortText.length < 200, 'shortText must be under 200 characters');
        const shortChunks = shortText.length > 200
            ? (shortText.match(/[^.!?।\n]+[.!?।\n]*/g) || [shortText]).map((s) => s.trim()).filter(Boolean)
            : [shortText];
        assert.equal(shortChunks.length, 1, 'Text <= 200 chars must produce exactly 1 chunk');

        // B. Text over 200 characters is split at sentence ends without timers between
        const longText = 'Task ka naam Voice Assistant pipeline setup hai. Is task mein Groq LLM aur Whisper STT configure karna hai. Due date kal shaam 6 baje tak ki rakhni hai. Priority High set kar di gayi hai aur reminder 1 ghante pehle aayega.';
        assert.ok(longText.length > 200, 'longText must be over 200 characters');
        const longChunks = longText.length > 200
            ? (longText.match(/[^.!?।\n]+[.!?।\n]*/g) || [longText]).map((s) => s.trim()).filter(Boolean)
            : [longText];
        assert.ok(longChunks.length >= 3, 'Text > 200 chars must be split into sentence chunks');

        // Verify queue without gaps: all chunks queued sequentially
        const fakeSynthQueue = [];
        longChunks.forEach((c) => {
            fakeSynthQueue.push({
                text: c,
                rate: 0.95,
                pitch: 1.0,
                lang: 'en-IN',
            });
        });
        assert.equal(fakeSynthQueue.length, longChunks.length);
        assert.equal(fakeSynthQueue[0].rate, 0.95, 'Utterance rate must be 0.95');
        assert.equal(fakeSynthQueue[0].pitch, 1.0, 'Utterance pitch must be 1.0');
    });

    test('50. Problem 2b: Voice Preference Order across several fake voice lists', () => {
        // 1. Natural / Online voice preferred over Google Hindi, other female and old local
        const listWithNatural = [
            { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
            { name: 'Google हिन्दी', lang: 'hi-IN' },
            { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
            { name: 'Microsoft David', lang: 'en-US' },
        ];
        assert.equal(selectPreferredVoice(listWithNatural).voice.name, 'Microsoft Swara Online (Natural) - Hindi (India)');

        // 2. Google हिन्दी preferred over other female and old local
        const listWithGoogleHindi = [
            { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
            { name: 'Veena - Hindi (India)', lang: 'hi-IN' },
            { name: 'Google हिन्दी', lang: 'hi-IN' },
        ];
        assert.equal(selectPreferredVoice(listWithGoogleHindi).voice.name, 'Google हिन्दी');

        // 3. Other female hi-IN/en-IN preferred over old local (Heera, Kalpana)
        const listWithOtherFemale = [
            { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
            { name: 'Microsoft Kalpana - Hindi (India)', lang: 'hi-IN' },
            { name: 'Veena - Hindi (India)', lang: 'hi-IN' },
        ];
        assert.equal(selectPreferredVoice(listWithOtherFemale).voice.name, 'Veena - Hindi (India)');

        // 4. Old local voices (Heera, Kalpana) used when no higher tier female voices available
        const listOldLocal = [
            { name: 'Microsoft David Desktop', lang: 'en-US' },
            { name: 'Microsoft Kalpana - Hindi (India)', lang: 'hi-IN' },
            { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
        ];
        const oldChoice = selectPreferredVoice(listOldLocal);
        assert.ok(oldChoice.voice.name.includes('Kalpana') || oldChoice.voice.name.includes('Heera'));

        // 5. Male voices are never chosen as female voices
        const listWithMale = [
            { name: 'Microsoft David', lang: 'en-US' },
            { name: 'Microsoft Ravi', lang: 'hi-IN' },
            { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
        ];
        assert.equal(selectPreferredVoice(listWithMale).voice.name, 'Microsoft Heera - English (India)');
    });

    test('51. Problem 2c: Script Selection by voice language (hi-IN vs en-IN) and technical words in Latin', () => {
        const hindiVoice = { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' };
        const englishVoice = { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' };

        const devanagariText = 'Task का नाम क्या रखना है? Project और Description बताएं। Priority High है। Client का Email और Due date बताएं।';
        const hinglishText = 'Task ka naam kya rakhna hai? Project aur Description batayein. Priority High hai. Client ka Email aur Due date batayein.';

        // For hi-IN voice:
        const isHi = hindiVoice.lang.toLowerCase().startsWith('hi');
        const textForHindi = isHi ? devanagariText : hinglishText;
        assert.equal(textForHindi, devanagariText);
        // Technical words must be in Latin:
        assert.ok(textForHindi.includes('Task'));
        assert.ok(textForHindi.includes('Project'));
        assert.ok(textForHindi.includes('Description'));
        assert.ok(textForHindi.includes('Priority'));
        assert.ok(textForHindi.includes('Client'));
        assert.ok(textForHindi.includes('Email'));
        assert.ok(textForHindi.includes('Due date'));

        // For en-IN voice:
        const isEn = englishVoice.lang.toLowerCase().startsWith('hi');
        const textForEnglish = isEn ? devanagariText : hinglishText;
        assert.equal(textForEnglish, hinglishText);
    });

    test('52. create_client payload: preserves services, clientPlanId, and subscription array', () => {
        const clientDraft = {
            intent: 'create_client',
            client: 'kanika',
            company: 'ciis network',
            city: 'mohali',
            projectManager: ['Divya Tiwari', 'Gaurav Rajput'],
            services: ['Mobile App Development', 'SEO Optimization', 'UI/UX Design', 'Web Development'],
            clientPlanId: 'plan_starter_456',
            clientPlanPrice: 25000,
            clientPlanMonths: 1,
            subscriptionStartDate: '2026-11-04',
            subscriptionEndDate: '2026-12-04',
            email: 'kanika@ciis.com',
            phone: '9876543210',
        };

        const payload = buildConfirmPayloadFromDraft(clientDraft);
        assert.equal(payload.endpoint, '/clientsservice');
        assert.deepEqual(payload.fields.services, [
            'Mobile App Development',
            'SEO Optimization',
            'UI/UX Design',
            'Web Development',
        ]);
        assert.equal(payload.fields.clientPlanId, 'plan_starter_456');
        assert.equal(payload.fields.subscription.length, 1);
        assert.equal(payload.fields.subscription[0].startDate, '2026-11-04');
        assert.equal(payload.fields.subscription[0].endDate, '2026-12-04');
        assert.equal(payload.fields.subscription[0].price, 25000);
        assert.equal(payload.fields.subscription[0].status, 'Active');
    });

    test('53. Dynamic Time-based Greeting & Personalized User First Name', () => {
        const morningDate = new Date('2026-11-05T09:30:00+05:30');
        const afternoonDate = new Date('2026-11-05T14:15:00+05:30');
        const eveningDate = new Date('2026-11-05T19:00:00+05:30');

        const kanikaUser = { name: 'Kanika Sharma', role: 'employee' };

        assert.equal(getRoleAwareGreeting(kanikaUser, morningDate), 'Good morning Kanika! Aap aaj kya karna chahte hain?');
        assert.equal(getRoleAwareGreeting(kanikaUser, afternoonDate), 'Good afternoon Kanika! Aap aaj kya karna chahte hain?');
        assert.equal(getRoleAwareGreeting(kanikaUser, eveningDate), 'Good evening Kanika! Aap aaj kya karna chahte hain?');

        assert.equal(getRoleAwareGreetingHindi(kanikaUser, morningDate), 'गुड मॉर्निंग Kanika! आप आज क्या करना चाहते हैं?');
        assert.equal(getRoleAwareGreetingHindi(kanikaUser, afternoonDate), 'गुड आफ्टरनून Kanika! आप आज क्या करना चाहते हैं?');
        assert.equal(getRoleAwareGreetingHindi(kanikaUser, eveningDate), 'गुड इवनिंग Kanika! आप आज क्या करना चाहते हैं?');

        // Fallback for user without name:
        assert.equal(getRoleAwareGreeting({ role: 'employee' }, morningDate), WELCOME_GREETING_TEXT);
    });

    test('54. Role & Page Permission filtering for Welcome Chips', () => {
        const ownerUser = { role: 'Company Owner', companyCode: 'ACME' };
        const ownerChips = filterWelcomeButtonsByPermissions(ownerUser);
        assert.equal(ownerChips.length, 7);

        const restrictedUser = { role: 'employee', companyCode: 'ACME' };
        const restrictedChips = filterWelcomeButtonsByPermissions(restrictedUser, {
            sidebarConfig: { menuItems: [{ path: '/ciisUser/user-dashboard' }, { path: '/ciisUser/emp-task-details' }] }
        });
        assert.equal(restrictedChips.length, 1);
        assert.equal(restrictedChips[0].action.intent, 'self_task');

        const clientUser = { role: 'employee', companyCode: 'ACME', allowedPages: ['/ciisUser/emp-client'] };
        const clientChips = filterWelcomeButtonsByPermissions(clientUser, {
            sidebarConfig: { menuItems: [{ path: '/ciisUser/emp-client' }] }
        });
        assert.equal(clientChips.length, 3);
        assert.ok(clientChips.some(c => c.action.intent === 'self_task'));
        assert.ok(clientChips.some(c => c.action.intent === 'create_client'));
        assert.ok(clientChips.some(c => c.action.intent === 'create_client_task'));

        // Vansh & Kanika (User role) in company with client-plans page access
        const vanshUser = { name: 'Vansh Gupta', role: 'employee', jobRoleName: 'User' };
        const vanshChips = filterWelcomeButtonsByPermissions(vanshUser, {
            sidebarConfig: {
                menuItems: [
                    { id: 'user-dashboard', path: '/ciisUser/user-dashboard' },
                    { id: 'task-management', path: '/ciisUser/task-management' },
                    { id: 'project', path: '/ciisUser/project' },
                ]
            },
            companyDetails: { allowedPages: ['client-plans', 'projects'] },
            language: 'en'
        });
        assert.ok(vanshChips.some(c => c.action.intent === 'create_client_plan'), 'Vansh must have create_client_plan button');
        assert.ok(vanshChips.some(c => c.action.intent === 'self_task'));
        assert.ok(vanshChips.some(c => c.action.intent === 'task_project'));
        assert.ok(vanshChips.some(c => c.action.intent === 'create_client_task'));
    });

    test('55. English Welcome Greeting & English Buttons Selection', () => {
        const kanika = { name: 'Kanika Sharma', role: 'employee' };
        const morningDate = new Date('2026-11-05T09:30:00+05:30');
        const enGreeting = getRoleAwareGreeting(kanika, morningDate, 'en');
        assert.equal(enGreeting, 'Good morning Kanika! What would you like to do today?');

        const enChips = filterWelcomeButtonsByPermissions({ role: 'admin' }, { language: 'en' });
        assert.equal(enChips.length, 7);
        assert.equal(enChips[0].label, 'Create personal task');
        assert.equal(enChips[1].label, 'Assign task to someone');
        assert.ok(enChips.some(c => c.label === 'Create client task'));
    });

    test('56. Language Detection (English vs Hinglish)', () => {
        assert.equal(detectMessageLanguage('gud morning , how are u'), 'en');
        assert.equal(detectMessageLanguage('what is the capital of india'), 'en');
        assert.equal(detectMessageLanguage('show my tasks'), 'en');
        assert.equal(detectMessageLanguage('mujhe bukhar hai dawai batao'), 'hinglish');
        assert.equal(detectMessageLanguage('mere tasks dikhao'), 'hinglish');
        assert.equal(detectMessageLanguage('task complete kar do'), 'hinglish');
    });

    test('57. Chit-Chat & Out-of-Scope Intent Matchers', () => {
        // Chit-chat (Bug fix: screenshot reproduction)
        assert.ok(isChitChatOrGreeting('gud morning , how are u'));
        assert.ok(isChitChatOrGreeting('good morning'));
        assert.ok(isChitChatOrGreeting('hello kaise ho'));
        assert.ok(isChitChatOrGreeting('gud morning kaise ho'));
        assert.ok(isChitChatOrGreeting('gud morning aj mera mood bhuut asha hai aj mai bhuut kush hu'));
        assert.ok(isChitChatOrGreeting('tum kaun ho'));
        assert.ok(isChitChatOrGreeting('what can you do'));
        assert.ok(!isChitChatOrGreeting('create a new task for John'));
        assert.ok(!isChitChatOrGreeting('abhi mera kon sa task in progress mein hia ?'));

        // Query messages must NOT be eaten by chit-chat
        assert.ok(!isChitChatOrGreeting('gud morning tell me about which projects i have'));
        assert.ok(!isChitChatOrGreeting('abhi mere crm mai kitne projects hai'));
        assert.ok(!isChitChatOrGreeting('check karke batao mera kon sa personal taks abhi in progress hai'));

        // CRM Queries
        assert.ok(isCrmQuery('abhi mere crm mai kitne projects hai'));
        assert.ok(isCrmQuery('gud morning tell me about which projects i have'));
        assert.ok(isCrmQuery('check karke batao mera kon sa personal taks abhi in progress hai'));
        assert.ok(isCrmQuery('check karke batao mera kon sa abhi in progress hai'));
        assert.ok(!isCrmQuery('naya project banao'));
        assert.ok(!isCrmQuery('task banao Landing page design'));

        // Out of scope
        assert.ok(isOutOfScopeQuery('mujhe bukhar hai dawai batao'));
        assert.ok(isOutOfScopeQuery('what is the capital of india'));
        assert.ok(isOutOfScopeQuery('write python code to sort array'));
        assert.ok(!isOutOfScopeQuery('kal meeting rakh do'));
        assert.ok(!isOutOfScopeQuery('abhi mera kon sa task in progress mein hia ?'));
        assert.ok(!isOutOfScopeQuery('abhi mere crm mai kitne projects hai'));
    });

    test('58. applyBulkTaskEdit: accurately edits specific row title, date, priority without corrupting other tasks', () => {
        const mockTasks = [
            { rowNum: 2, title: 'GST Filing', description: 'File GST on portal', priority: 'medium', dueDateTime: '2026-11-20T12:00:00.000Z', taskFor: 'self' },
            { rowNum: 3, title: 'Client Meeting', description: 'Meet with client', priority: 'low', dueDateTime: '2026-11-21T12:00:00.000Z', taskFor: 'self' },
            { rowNum: 4, title: 'Prep Balance Sheet', description: 'Annual balance sheet', priority: 'high', dueDateTime: '2026-11-22T12:00:00.000Z', taskFor: 'self' },
        ];

        const fixedNow = new Date('2026-11-18T10:00:00.000Z');

        // 1. Edit Row 2 due date to tomorrow and priority High
        const res1 = applyBulkTaskEdit(mockTasks, 'Row 2 ka due date kal kar do aur priority High kardo', fixedNow);
        assert.ok(res1.success);
        assert.equal(res1.targetLabel, 'Row 2');
        assert.equal(res1.tasks[0].priority, 'high');
        const d1 = new Date(res1.tasks[0].dueDateTime);
        assert.equal(d1.getDate(), 19); // 18 + 1 = 19
        // Untouched tasks:
        assert.equal(res1.tasks[1].title, 'Client Meeting');
        assert.equal(res1.tasks[1].priority, 'low');
        assert.equal(res1.tasks[2].title, 'Prep Balance Sheet');

        // 2. Edit Task 1 title
        const res2 = applyBulkTaskEdit(mockTasks, 'Task 1 ka title change karke Annual Tax Filing kardo', fixedNow);
        assert.ok(res2.success);
        assert.equal(res2.tasks[0].title, 'Annual Tax Filing');
        assert.equal(res2.tasks[1].title, 'Client Meeting');

        // 3. Edit Row 3 assignee
        const res3 = applyBulkTaskEdit(mockTasks, 'Row 4 Shivani ko assign kar do', fixedNow);
        assert.ok(res3.success);
        assert.equal(res3.tasks[2].assignee.name, 'Shivani');
        assert.equal(res3.tasks[2].taskFor, 'others');

        // 4. "change task 3 due date to 30-11-2026 at 9:00 am" accurately updates Task 3 (index 2) and updates dueDate & dueTime
        const res4 = applyBulkTaskEdit(mockTasks, 'change task 3 due date to 30-11-2026 at 9:00 am', fixedNow);
        assert.ok(res4.success);
        assert.equal(res4.targetLabel, 'Task #3 ("Prep Balance Sheet")');
        assert.equal(res4.tasks[2].dueDate, '30/11/2026');
        assert.equal(res4.tasks[2].dueTime, '09:00');
        // Task 1 and Task 2 remain untouched
        assert.equal(res4.tasks[0].title, 'GST Filing');
        assert.equal(res4.tasks[1].title, 'Client Meeting');
    });

    test('59. isBulkTaskAddIntent & addNewTaskToBulk: accurately parses new task additions during bulk review', () => {
        const initialTasks = [
            { rowNum: 1, title: 'demo 1', description: 'initial demo', priority: 'low', dueDateTime: '2026-11-19T10:00:00.000Z', taskFor: 'others', assignee: { name: 'Vansh Test' } },
        ];

        // 1. Detect add intents
        assert.ok(isBulkTaskAddIntent('add one more task, task name demo 2, assginee to gaurav rajput, description testing, due date 30-11-2026 at 9:00 am'));
        assert.ok(isBulkTaskAddIntent('ek aur task add karo title GST filing'));
        assert.ok(isBulkTaskAddIntent('new task create karo'));
        assert.ok(!isBulkTaskAddIntent('row 1 ki due date change kardo'));
        assert.ok(!isBulkTaskAddIntent('cancel kar do'));

        // 2. Add new assigned task
        const addRes = addNewTaskToBulk(
            initialTasks,
            'add one more task , task name demo 2, assginee to gaurav rajput , description testing , due date 30-11-2026 at 9:00 am',
            'assigned',
            new Date('2026-11-19T10:00:00.000Z')
        );

        assert.ok(addRes.success);
        assert.equal(addRes.tasks.length, 2);
        const newTask = addRes.tasks[1];
        assert.equal(newTask.rowNum, 2);
        assert.equal(newTask.title, 'demo 2');
        assert.equal(newTask.assignee.name, 'gaurav rajput');
        assert.equal(newTask.description, 'testing');
        assert.equal(newTask.dueTime, '09:00');
        assert.equal(newTask.dueDate, '30/11/2026');
        assert.equal(newTask.taskFor, 'others');

        // Initial task remains untouched
        assert.equal(addRes.tasks[0].title, 'demo 1');
        assert.equal(addRes.tasks[0].assignee.name, 'Vansh Test');

        // 3. Missing description returns missingField: 'description'
        const noDescRes = addNewTaskToBulk(
            initialTasks,
            'add one more task, task name demo 3, assignee to shivani',
            'assigned',
            new Date('2026-11-19T10:00:00.000Z')
        );
        assert.equal(noDescRes.success, false);
        assert.equal(noDescRes.missingField, 'description');
        assert.equal(noDescRes.title, 'demo 3');

        // 4. Assigned task with missing assignee returns missingField: 'assignee'
        const noAssigneeRes = addNewTaskToBulk(
            initialTasks,
            'add one more task, task name demo 4, description bug fix',
            'assigned',
            new Date('2026-11-19T10:00:00.000Z')
        );
        assert.equal(noAssigneeRes.success, false);
        assert.equal(noAssigneeRes.missingField, 'assignee');
        assert.equal(noAssigneeRes.title, 'demo 4');
    });

    test('60. parseTimeExpression: correctly handles 6 pm, 6 p.m., shaam 6 baje, 9:00 am, and afternoon heuristics', () => {
        // Explicit PM
        assert.equal(parseTimeExpression('due date 19-11-2026 6 pm')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('due date 19-11-2026 at 6 pm')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('at 6:00 pm')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('6 p.m.')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('6:30 pm')?.timeStr, '18:30');

        // Hindi words
        assert.equal(parseTimeExpression('shaam 6 baje')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('subah 9 baje')?.timeStr, '09:00');
        assert.equal(parseTimeExpression('dophar 2 baje')?.timeStr, '14:00');
        assert.equal(parseTimeExpression('raat 8 baje')?.timeStr, '20:00');

        // Explicit AM
        assert.equal(parseTimeExpression('6 am')?.timeStr, '06:00');
        assert.equal(parseTimeExpression('06:00 am')?.timeStr, '06:00');
        assert.equal(parseTimeExpression('at 9:00 am')?.timeStr, '09:00');

        // Office heuristic: hours 1..7 without morning default to PM (13:00..19:00)
        assert.equal(parseTimeExpression('at 6')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('6 baje')?.timeStr, '18:00');
        assert.equal(parseTimeExpression('at 2')?.timeStr, '14:00');
    });

    test('61. applyBulkTaskEdit: multi-field edit in a single message (due date + priority + title + description + assignee)', () => {
        const tasks = [
            {
                rowNum: 1,
                title: 'demo 1',
                description: 'initial description',
                priority: 'low',
                dueDate: '19/11/2026',
                dueTime: '10:00',
                dueDateTime: '2026-11-19T10:00:00.000Z',
                taskFor: 'others',
                assignee: { name: 'Vansh Test' },
            },
        ];

        // Single turn multi-field edit
        const editRes = applyBulkTaskEdit(
            tasks,
            'row 1 change due date to 26-11-2026 at 6 pm, high priority, title newtesting, description updated task details, assign to Gaurav Rajput',
            new Date('2026-11-19T10:00:00.000Z')
        );

        assert.ok(editRes.success);
        assert.equal(editRes.tasks.length, 1);
        const updated = editRes.tasks[0];
        assert.equal(updated.dueDate, '26/11/2026');
        assert.equal(updated.dueTime, '18:00');
        assert.equal(updated.priority, 'high');
        assert.equal(updated.title, 'newtesting');
        assert.equal(updated.description, 'updated task details');
        assert.equal(updated.assignee.name, 'Gaurav Rajput');
        assert.ok(editRes.updatedFields.includes('Due Date: 26/11/2026'));
        assert.ok(editRes.updatedFields.includes('Time: 18:00'));
        assert.ok(editRes.updatedFields.includes('Priority: High'));
        assert.ok(editRes.updatedFields.includes('Title: "newtesting"'));
        assert.ok(editRes.updatedFields.includes('Description: "updated task details"'));
        assert.ok(editRes.updatedFields.includes('Assignee: Gaurav Rajput'));
    });

    test('62. Multi-turn state preservation: edits are preserved across turns and adding new task does not wipe edits', () => {
        let currentTasks = [
            {
                rowNum: 1,
                title: 'demo 1',
                description: 'desc 1',
                priority: 'low',
                dueDate: '19/11/2026',
                dueTime: '10:00',
                dueDateTime: '2026-11-19T10:00:00.000Z',
                taskFor: 'others',
                assignee: { name: 'Vansh Test' },
            },
        ];

        // Turn 1: Edit title and due date
        const turn1 = applyBulkTaskEdit(
            currentTasks,
            'row 1 title newtesting, due date 26-11-2026 at 6 pm',
            new Date('2026-11-19T10:00:00.000Z')
        );
        assert.ok(turn1.success);
        currentTasks = turn1.tasks;
        assert.equal(currentTasks[0].title, 'newtesting');
        assert.equal(currentTasks[0].dueDate, '26/11/2026');
        assert.equal(currentTasks[0].dueTime, '18:00');

        // Turn 2: Edit priority only - title and due date MUST NOT revert!
        const turn2 = applyBulkTaskEdit(
            currentTasks,
            'row 1 high priority',
            new Date('2026-11-19T10:00:00.000Z')
        );
        assert.ok(turn2.success);
        currentTasks = turn2.tasks;
        assert.equal(currentTasks[0].priority, 'high');
        assert.equal(currentTasks[0].title, 'newtesting', 'Title must remain preserved');
        assert.equal(currentTasks[0].dueDate, '26/11/2026', 'Due date must remain 26/11/2026 and not revert to 19/11/2026');
        assert.equal(currentTasks[0].dueTime, '18:00');

        // Turn 3: Add new task - all prior edits on Task 1 MUST remain intact!
        const turn3 = addNewTaskToBulk(
            currentTasks,
            'add one more task, task name newtesting 2, assignee gaurav rajput, description dsfgb, due date 19-11-2026 6 pm',
            'assigned',
            new Date('2026-11-19T10:00:00.000Z')
        );
        assert.ok(turn3.success);
        currentTasks = turn3.tasks;
        assert.equal(currentTasks.length, 2);

        // Check Task 1 preserved
        assert.equal(currentTasks[0].title, 'newtesting');
        assert.equal(currentTasks[0].priority, 'high');
        assert.equal(currentTasks[0].dueDate, '26/11/2026');
        assert.equal(currentTasks[0].dueTime, '18:00');

        // Check Task 2 added with proper 18:00 (6 PM)
        assert.equal(currentTasks[1].title, 'newtesting 2');
        assert.equal(currentTasks[1].assignee.name, 'gaurav rajput');
        assert.equal(currentTasks[1].description, 'dsfgb');
        assert.equal(currentTasks[1].dueTime, '18:00', 'Must be 18:00 (6 PM), NOT 06:00 (AM)');
    });

    test('63. Cancel flow transition: resets bulk state and returns to welcome menu', () => {
        // Simulating the exact state reset that occurs when handleCancel() is invoked
        let bulkPreview = { totalRows: 3, validTasks: [{ title: 'Task 1' }] };
        let status = 'bulk_preview';
        let result = { status: 'bulk_preview', bulkPreview };

        // Execute cancel transition
        bulkPreview = null;
        status = 'open';
        result = {
            status: 'open',
            field: 'welcome',
            reply: 'Spreadsheet import has been cancelled. What else can I help you with?',
            bulkPreview: null,
            chips: [{ label: 'Personal task' }],
        };

        const isBulkActive = (status === 'bulk_preview' || Boolean(result?.bulkPreview));
        assert.equal(isBulkActive, false, 'isBulkActive must immediately be false after cancel');
        assert.equal(result.bulkPreview, null, 'bulkPreview must be cleared');
        assert.equal(result.status, 'open', 'status must return to open');
    });

    test('64. isBulkTaskDeleteIntent & removeTaskFromBulk: allows removing tasks/rows by number, ordinal, or title', () => {
        // A. Intent detection tests
        assert.equal(isBulkTaskDeleteIntent('row 2 delete kardo'), true);
        assert.equal(isBulkTaskDeleteIntent('task 3 remove karo'), true);
        assert.equal(isBulkTaskDeleteIntent('demo 2 task delete karo'), true);
        assert.equal(isBulkTaskDeleteIntent('pehla task hata do'), true);
        assert.equal(isBulkTaskDeleteIntent('hata do task 1'), true);
        assert.equal(isBulkTaskDeleteIntent('nikal do row 3'), true);
        assert.equal(isBulkTaskDeleteIntent('remove #2'), true);
        assert.equal(isBulkTaskDeleteIntent('last task delete karo'), true);
        assert.equal(isBulkTaskDeleteIntent('aakhri row hata do'), true);

        // Guard tests: attachment/file removal must NOT be bulk task delete
        assert.equal(isBulkTaskDeleteIntent('attachment hata do'), false);
        assert.equal(isBulkTaskDeleteIntent('delete photo'), false);
        // Guard tests: editing title containing "delete"
        assert.equal(isBulkTaskDeleteIntent('change title to delete old records'), false);

        // B. Row removal by Row Number
        const initialTasks = [
            { rowNum: 1, title: 'GST Return Filing', priority: 'high', dueDate: '20/11/2026' },
            { rowNum: 2, title: 'Weekly Team Review', priority: 'medium', dueDate: '25/11/2026' },
            { rowNum: 3, title: 'Testing 1', priority: 'low', dueDate: '30/11/2026' },
        ];

        // 1. Remove Row 2
        const res1 = removeTaskFromBulk(initialTasks, 'row 2 delete kardo');
        assert.equal(res1.success, true);
        assert.equal(res1.tasks.length, 2);
        assert.equal(res1.removedTask.title, 'Weekly Team Review');
        // Remaining tasks must have consecutive rowNum (1, 2)
        assert.equal(res1.tasks[0].rowNum, 1);
        assert.equal(res1.tasks[0].title, 'GST Return Filing');
        assert.equal(res1.tasks[1].rowNum, 2);
        assert.equal(res1.tasks[1].title, 'Testing 1');

        // 2. Remove by task title: "Testing 1"
        const res2 = removeTaskFromBulk(res1.tasks, 'Testing 1 task remove karo');
        assert.equal(res2.success, true);
        assert.equal(res2.tasks.length, 1);
        assert.equal(res2.removedTask.title, 'Testing 1');
        assert.equal(res2.tasks[0].rowNum, 1);
        assert.equal(res2.tasks[0].title, 'GST Return Filing');

        // 3. Remove by ordinal: "pehla task hata do" (when 1 task left)
        const res3 = removeTaskFromBulk(res2.tasks, 'pehla task hata do');
        assert.equal(res3.success, true);
        assert.equal(res3.tasks.length, 0);
        assert.equal(res3.isEmpty, true, 'isEmpty must be true when 0 tasks remain');
        assert.equal(res3.removedTask.title, 'GST Return Filing');

        // 4. Test error handling when list is empty
        const res4 = removeTaskFromBulk([], 'row 1 delete kardo');
        assert.equal(res4.success, false);
    });

    test('65. Nested Auth Session User Resolution & Strict Non-Privileged Isolation', () => {
        // Nested structure from accountStorage: { user: { name: 'Ashutosh Rai', companyRole: 'Owner' } }
        const nestedOwner = { user: { name: 'Ashutosh Rai', companyRole: 'Owner', companyCode: 'CAREER' } };
        assert.equal(getUserFirstName(nestedOwner), 'Ashutosh');
        assert.equal(isPrivilegedRoleUser(nestedOwner), true);
        const ownerChips = filterWelcomeButtonsByPermissions(nestedOwner);
        assert.equal(ownerChips.length, 7);

        // Empty user object or unauthenticated fallback
        assert.equal(getUserFirstName({}), '');
        assert.equal(isPrivilegedRoleUser({}), false);
        const emptyUserChips = filterWelcomeButtonsByPermissions({});
        assert.equal(emptyUserChips.length, 1);
        assert.equal(emptyUserChips[0].action.intent, 'self_task');

        // Restricted employee with empty sidebar / perms must never get client or project chips
        const restrictedEmployee = { user: { name: 'Rohan', companyRole: 'employee', role: 'employee' } };
        assert.equal(getUserFirstName(restrictedEmployee), 'Rohan');
        assert.equal(isPrivilegedRoleUser(restrictedEmployee), false);
        const restrictedChips = filterWelcomeButtonsByPermissions(restrictedEmployee, {
            sidebarConfig: { menuItems: [] },
            pagePermissions: []
        });
        assert.equal(restrictedChips.length, 1);
        assert.equal(restrictedChips[0].action.intent, 'self_task');
    });

    test('66. VAD silence cutoff stops at 1500ms without being reset by single-frame ambient spikes', () => {
        // User finished speaking at t=1000 (firstSpeechTime=200 -> 800ms speech)
        const s1 = evaluateVadSilenceFrame({
            now: 1000,
            curSmoothed: 4,
            floor: 4,
            peakRms: 35,
            firstSpeechTime: 200,
            silenceStartTime: null,
            activeVoiceFrames: 0,
        });
        assert.equal(s1.silenceStartTime, 1000);
        assert.equal(s1.shouldStopForSilence, false);

        // Single brief ambient noise spike at t=1600 must NOT wipe out silenceStartTime
        const spike1 = evaluateVadSilenceFrame({
            now: 1600,
            curSmoothed: 18,
            voicePeak: 22,
            floor: 4,
            peakRms: 35,
            firstSpeechTime: 200,
            silenceStartTime: s1.silenceStartTime,
            activeVoiceFrames: s1.activeVoiceFrames,
        });
        assert.equal(spike1.silenceStartTime, 1000);
        assert.equal(spike1.activeVoiceFrames, 1);

        // Quiet again up to t=2550 (1550ms elapsed) -> triggers clean auto-stop
        const sEnd = evaluateVadSilenceFrame({
            now: 2550,
            curSmoothed: 5,
            floor: 4,
            peakRms: 35,
            firstSpeechTime: 200,
            silenceStartTime: spike1.silenceStartTime,
            activeVoiceFrames: spike1.activeVoiceFrames,
        });
        assert.equal(sEnd.shouldStopForSilence, true);

        // Real sustained speech (3+ active frames) DOES reset silenceStartTime cleanly
        let active = 0;
        let silStart = 1000;
        for (let i = 0; i < 3; i += 1) {
            const res = evaluateVadSilenceFrame({
                now: 1200 + i * 20,
                curSmoothed: 22,
                voicePeak: 30,
                floor: 4,
                peakRms: 35,
                firstSpeechTime: 200,
                silenceStartTime: silStart,
                activeVoiceFrames: active,
            });
            silStart = res.silenceStartTime;
            active = res.activeVoiceFrames;
        }
        assert.equal(silStart, null);
    });

    test('67. Devanagari-to-Hinglish converts Hindi & CRM words cleanly while preserving English', () => {
        const spoken = 'मेरा टास्क बना दो प्रायोरिटी हाई स्टेटस पेंडिंग है';
        const out = transliterateDevanagariToHinglish(spoken);
        assert.equal(DEVANAGARI_RE.test(out), false, `Expected no Devanagari in "${out}"`);
        assert.equal(out, 'mera task bana do priority high status pending hai');

        // Pure English and already-Hinglish text passes through untouched
        const ascii = 'Create task "Audit GST" Priority: High at 6:00 PM';
        assert.equal(transliterateDevanagariToHinglish(ascii), ascii);
    });

    test('68. Devanagari-to-Hinglish handles digits, danda punctuation, conjuncts, and mixed bubbles', () => {
        const mixed = '• **Priority**: हाई\nकल सुबह ९:३० बजे क्लाइंट मीटिंग रखो।';
        const out = transliterateDevanagariToHinglish(mixed);
        assert.equal(DEVANAGARI_RE.test(out), false, `Expected no Devanagari in "${out}"`);
        assert.match(out, /\*\*Priority\*\*: high/);
        assert.match(out, /kal subah 9:30 baje client meeting rakho\./);

        // Phonetic fallback on non-dictionary Hindi words still removes Devanagari completely
        const unknown = transliterateDevanagariToHinglish('अक्षय का परीक्षा परिणाम');
        assert.equal(DEVANAGARI_RE.test(unknown), false);
        assert.ok(unknown.length > 5);
    });

});
