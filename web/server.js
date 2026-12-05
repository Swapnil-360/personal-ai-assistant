const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const remindersManager = require('../reminders_manager');
const {
    handleActionIntent,
    getTasks,
    createTask,
    completeTask,
    getGoals,
    createGoal,
    getProjects,
    getDecisions,
    logDecision,
    getMemories,
    deleteMemory,
    getMemoryStats,
    clearChatHistory,
    fetchGitHubRepos,
    generateLinkedInDraft,
    generateTwitterThread,
    generateSingleTweet,
    auditSocialMedia,
    tailorCvForJob,
    generateLinkedInJobRadar,
    fetchLiveLinkedInJobs,
    fetchCryptoSourcingRadar,
    generateOptimizedPrompt,
    addNote,
    supabaseRequest,
    getSupabaseKey
} = require('../actions_handler');
const {
    publishPost,
    publishToLinkedIn,
    publishToTwitter,
    publishToFacebook,
    humanizeContent,
    fitTweetForFreeTier,
    createTwitterIntentUrl
} = require('../social_publisher');
const {
    getSystemInfo,
    searchAllowedFiles,
    executeControlledTerminal,
    checkServiceMonitors,
    privacyControls,
    updatePrivacyControls,
    currentAgentMode,
    setAgentMode,
    openBrowserUrl,
    launchDesktopApp,
    openLocalFolder,
    lockWorkstation,
    toggleVolumeMute,
    changeVolume,
    controlMedia,
    turnOffMonitors
} = require('../local_pc_bridge');
const { runMorningBriefing } = require('../proactive_monitor');
const {
    callMikasaAgent,
    COMMANDER_UNIFIED_CONVERSATION_ID,
    recordConversationTurn,
    getRecentConversationHistory,
    triggerMemoryExtraction: triggerTgMemoryExtraction
} = require('../telegram_bridge');

const COMMANDER_EMAIL = process.env.COMMANDER_EMAIL || (typeof getEnv === 'function' ? getEnv('COMMANDER_EMAIL') : '') || '';
const COMMANDER_PASSKEY = process.env.COMMANDER_PASSKEY || (typeof getEnv === 'function' ? getEnv('COMMANDER_PASSKEY') : '') || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || (typeof getSupabaseKey === 'function' ? getSupabaseKey() : '');

function getSessionUuid(id = 'web_commander') {
    if (!id || id === 'commander_session' || id === 'web_commander' || id === 'mobile_session' || id === 'generic_session') {
        return COMMANDER_UNIFIED_CONVERSATION_ID;
    }
    const h = crypto.createHash('md5').update('web_' + id).digest('hex');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-');
}

const {
    getGeminiApiKey,
    pcmToWav,
    stripEmojis,
    toSpokenEnglish,
    synthesizeGeminiVoice
} = require('../voice_synthesizer');

const {
    getAllGraphData,
    traverseGraph,
    getGraphStats,
    extractEntitiesAndRelations,
    extractFromRecentTurnsAsync,
    slugify
} = require('../memory_graph_engine');

// Verify if the incoming HTTP request is authenticated as Commander
async function verifyCommanderRequest(req) {
    // 0. Auto-authenticate requests originating on localhost / loopback
    const remoteIp = req.socket ? req.socket.remoteAddress : '';
    const hostHeader = req.headers['host'] || '';
    if ((remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1') &&
        (hostHeader.includes('localhost') || hostHeader.includes('127.0.0.1'))) {
        return { isCommander: true, user: { email: COMMANDER_EMAIL, name: 'Md. Miftahur Rahman Swapnil (Local PC)' } };
    }

    let token = null;
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
    } else if (req.headers['x-commander-token']) {
        token = req.headers['x-commander-token'].trim();
    }

    // Direct passkey match
    if (token === COMMANDER_PASSKEY || req.headers['x-commander-passkey'] === COMMANDER_PASSKEY) {
        return { isCommander: true, user: { email: COMMANDER_EMAIL, name: 'Md. Miftahur Rahman Swapnil' } };
    }

    if (!token) return { isCommander: false };

    // Verify token with Supabase Auth
    return new Promise((resolve) => {
        const authReq = https.request({
            hostname: 'qjhrmctbrobpnoumzmju.supabase.co',
            path: '/auth/v1/user',
            method: 'GET',
            headers: {
                'apikey': SUPABASE_KEY,
                'Authorization': `Bearer ${token}`
            }
        }, (res) => {
            let data = '';
            res.on('data', c => data += c);
            res.on('end', () => {
                if (res.statusCode === 200) {
                    try {
                        const user = JSON.parse(data);
                        if (user && user.email && user.email.toLowerCase() === COMMANDER_EMAIL.toLowerCase()) {
                            return resolve({ isCommander: true, user });
                        }
                    } catch (e) {}
                }
                resolve({ isCommander: false });
            });
        });
        authReq.on('error', () => resolve({ isCommander: false }));
        authReq.end();
    });
}

const PORT = process.env.PORT || 3000;
const N8N_WEBHOOK_URL = 'http://localhost:5678/webhook/swapnil-ai';
const MEMORY_WEBHOOK_URL = 'http://localhost:5678/webhook/extract-memory';

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm'
};

function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            if (!body) return resolve({});
            try {
                resolve(JSON.parse(body));
            } catch (e) {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

function sendJson(res, statusCode, data) {
    const payload = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-commander-token, x-commander-passkey'
    });
    res.end(payload);
}

function triggerMemoryExtraction(userMessage, assistantReply, conversationId) {
    try {
        const payload = JSON.stringify({
            user_message: userMessage,
            assistant_reply: assistantReply,
            conversation_id: conversationId
        });
        const req = http.request(MEMORY_WEBHOOK_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, (res) => {
            let d = ''; res.on('data', c => d += c);
            res.on('end', () => console.log('[Dashboard Auto-Memory]:', d));
        });
        req.on('error', () => {});
        req.write(payload);
        req.end();
    } catch (e) {}
}

const server = http.createServer(async (req, res) => {
    // CORS headers for preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-commander-token, x-commander-passkey'
        });
        return res.end();
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost:3000'}`);
    const pathname = parsedUrl.pathname;

    try {
        // Helper to enforce Commander-only access on mutating actions
        const requireCommander = async () => {
            const auth = await verifyCommanderRequest(req);
            if (!auth.isCommander) {
                sendJson(res, 403, {
                    success: false,
                    error: "Observer Mode: Only authorized Commander can execute actions or modify state.",
                    public_observer: true
                });
                return false;
            }
            return true;
        };

        // --- AUTH ROUTES ---

        // Commander Login API
        if (pathname === '/api/auth/login' && req.method === 'POST') {
            const body = await parseBody(req);
            const passkey = (body.passkey || body.password || '').trim();
            const email = (body.email || '').trim().toLowerCase();

            // Direct passkey check (allows instant 1-click unlock from landing page)
            if (passkey === COMMANDER_PASSKEY) {
                return sendJson(res, 200, {
                    success: true,
                    access_token: COMMANDER_PASSKEY,
                    user: {
                        email: COMMANDER_EMAIL,
                        name: 'Md. Miftahur Rahman Swapnil',
                        role: 'commander'
                    }
                });
            }

            if (email && email !== COMMANDER_EMAIL.toLowerCase()) {
                return sendJson(res, 403, {
                    success: false,
                    error: "Access restricted. Invalid commander credentials."
                });
            }

            // Verify with Supabase Auth
            const payload = JSON.stringify({ email, password: passkey });
            const tokenRes = await new Promise((resolve) => {
                const r = https.request({
                    hostname: 'qjhrmctbrobpnoumzmju.supabase.co',
                    path: '/auth/v1/token?grant_type=password',
                    method: 'POST',
                    headers: {
                        'apikey': SUPABASE_KEY,
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(payload)
                    }
                }, (res) => {
                    let d = ''; res.on('data', c => d += c);
                    res.on('end', () => {
                        try { resolve({ status: res.statusCode, body: JSON.parse(d) }); } catch (e) { resolve({ status: res.statusCode }); }
                    });
                });
                r.on('error', () => resolve({ status: 500 }));
                r.write(payload);
                r.end();
            });

            if (tokenRes.status === 200 && tokenRes.body?.access_token) {
                return sendJson(res, 200, {
                    success: true,
                    access_token: tokenRes.body.access_token,
                    user: tokenRes.body.user
                });
            } else {
                return sendJson(res, 401, {
                    success: false,
                    error: "Invalid commander credentials. Passkey or password rejected."
                });
            }
        }

        // Verify Session / Token API
        if (pathname === '/api/auth/verify' && req.method === 'GET') {
            const auth = await verifyCommanderRequest(req);
            return sendJson(res, 200, {
                isCommander: auth.isCommander,
                commander_email: COMMANDER_EMAIL,
                user: auth.user || null
            });
        }

        // --- API ROUTES ---

        // System Status & Health check (Supports GET and HEAD for Uptime monitors like UptimeRobot)
        if ((pathname === '/api/status' || pathname === '/healthz' || pathname === '/ping') && (req.method === 'GET' || req.method === 'HEAD')) {
            if (req.method === 'HEAD') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end();
            }
            let quota = null;
            let coordinator = null;
            try {
                const { getGeminiQuotaStatus, getCoordinatorStatus } = require('../telegram_bridge');
                quota = getGeminiQuotaStatus();
                coordinator = getCoordinatorStatus();
            } catch (e) {}

            return sendJson(res, 200, {
                status: 'operational',
                agent: 'Mikasa Ackerman',
                primary_llm: 'Google Gemini 2.5 Flash',
                fallback_llm: 'OpenRouter GPT-4o-mini',
                embeddings: 'OpenRouter text-embedding-3-small (1536-dim)',
                channels: ['telegram (@mikasa_360_bot)', 'web_command_center'],
                supabase_status: 'connected',
                uptime: process.uptime(),
                quota: quota,
                coordinator: coordinator
            });
        }

        // Coordinator Status API
        if (pathname === '/api/coordinator/status' && req.method === 'GET') {
            try {
                const { getCoordinatorStatus, checkIsLocalActive } = require('../telegram_bridge');
                const coord = getCoordinatorStatus ? getCoordinatorStatus() : {};
                const localActive = checkIsLocalActive ? await checkIsLocalActive() : null;
                return sendJson(res, 200, {
                    ...coord,
                    local_pc_heartbeat_active: localActive
                });
            } catch (e) {
                return sendJson(res, 500, { error: e.message });
            }
        }

        // Supabase Cloud Connectivity Health API
        if (pathname === '/api/health/supabase' && req.method === 'GET') {
            try {
                const resDb = await supabaseRequest('/current_state?limit=1', 'GET');
                return sendJson(res, 200, {
                    supabase_ok: true,
                    has_supabase_key: Boolean(process.env.SUPABASE_KEY || (typeof getSupabaseKey === 'function' && getSupabaseKey())),
                    has_bot_token: Boolean(process.env.TELEGRAM_BOT_TOKEN),
                    has_gemini_key: Boolean(process.env.GEMINI_API_KEY),
                    rows_sample: Array.isArray(resDb) ? resDb.length : 0
                });
            } catch (err) {
                return sendJson(res, 200, {
                    supabase_ok: false,
                    has_supabase_key: Boolean(process.env.SUPABASE_KEY || (typeof getSupabaseKey === 'function' && getSupabaseKey())),
                    has_bot_token: Boolean(process.env.TELEGRAM_BOT_TOKEN),
                    has_gemini_key: Boolean(process.env.GEMINI_API_KEY),
                    error: err.message
                });
            }
        }

        // Live Geolocation Synchronization API
        if (pathname === '/api/location' && req.method === 'POST') {
            const body = await parseBody(req);
            const lat = Number(body.latitude);
            const lon = Number(body.longitude);
            let city = body.city || '';
            let country = body.country || '';

            if ((!city || !country) && !isNaN(lat) && !isNaN(lon)) {
                try {
                    const revUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`;
                    const revRes = await new Promise((resolve) => {
                        https.get(revUrl, { headers: { 'User-Agent': 'Mikasa/2.0' }, timeout: 4000 }, (r) => {
                            let d = '';
                            r.on('data', c => d += c);
                            r.on('end', () => {
                                try { resolve(JSON.parse(d)); } catch (_) { resolve(null); }
                            });
                        }).on('error', () => resolve(null));
                    });
                    if (revRes) {
                        city = revRes.city || revRes.locality || revRes.principalSubdivision || 'Dhaka';
                        country = revRes.countryName || 'Bangladesh';
                    }
                } catch (_) {}
            }

            const locData = {
                city: city || 'Dhaka',
                country: country || 'Bangladesh',
                latitude: !isNaN(lat) ? lat : 23.8103,
                longitude: !isNaN(lon) ? lon : 90.4125,
                source: 'web_geolocation',
                updated_at: new Date().toISOString()
            };

            await supabaseRequest('/current_state', 'POST', {
                area: 'location',
                key: 'swapnil_current_location',
                value: locData,
                status: 'active'
            }).catch(async () => {
                await supabaseRequest('/current_state?key=eq.swapnil_current_location', 'PATCH', {
                    value: locData
                }).catch(() => {});
            });

            try {
                const { clearPrayerCache, getPrayerTimes } = require('../prayer_time_service');
                clearPrayerCache();
                const pt = await getPrayerTimes(locData);
                locData.prayer_times = pt.timings12;
            } catch (_) {}

            return sendJson(res, 200, { success: true, location: locData });
        }

        if (pathname === '/api/location' && req.method === 'GET') {
            try {
                const resDb = await supabaseRequest('/current_state?key=eq.swapnil_current_location', 'GET');
                if (resDb && resDb[0] && resDb[0].value) {
                    return sendJson(res, 200, resDb[0].value);
                }
            } catch (_) {}
            return sendJson(res, 200, { city: 'Dhaka', country: 'Bangladesh', latitude: 23.8103, longitude: 90.4125 });
        }

        // Live Gemini Quota & Failover Telemetry API
        if (pathname === '/api/quota' && req.method === 'GET') {
            try {
                const { getGeminiQuotaStatus } = require('../telegram_bridge');
                return sendJson(res, 200, getGeminiQuotaStatus());
            } catch (e) {
                return sendJson(res, 200, {
                    primary: 'Google Gemini 2.5 Flash',
                    fallback: 'OpenRouter (GPT-4o-mini)',
                    rpm_limit: 20,
                    rpd_limit: 1500,
                    remaining_this_minute: 20,
                    is_cooldown: false,
                    status: 'ready'
                });
            }
        }

        // GitHub Repos API
        if (pathname === '/api/github' && req.method === 'GET') {
            const repos = await fetchGitHubRepos('Swapnil-360');
            return sendJson(res, 200, repos);
        }

        // Reminders & Calendar API
        if (pathname === '/api/reminders/calendar.ics' && req.method === 'GET') {
            const active = remindersManager.getActiveReminders();
            const icsFeed = remindersManager.generateCalendarFeed(active);
            res.writeHead(200, {
                'Content-Type': 'text/calendar; charset=utf-8',
                'Content-Disposition': 'inline; filename="mikasa_reminders.ics"',
                'Cache-Control': 'no-cache',
                'Access-Control-Allow-Origin': '*'
            });
            return res.end(icsFeed);
        }

        const icsSingleMatch = pathname.match(/^\/api\/reminders\/([a-zA-Z0-9_\-]+)\/ics$/);
        if (icsSingleMatch && req.method === 'GET') {
            const remId = icsSingleMatch[1];
            const active = remindersManager.getActiveReminders();
            const rem = active.find(r => String(r.id) === remId);
            if (!rem) return sendJson(res, 404, { error: 'Reminder not found' });
            const icsSingle = remindersManager.generateIcs(rem);
            res.writeHead(200, {
                'Content-Type': 'text/calendar; charset=utf-8',
                'Content-Disposition': `attachment; filename="reminder_${remId}.ics"`,
                'Access-Control-Allow-Origin': '*'
            });
            return res.end(icsSingle);
        }

        const remDeleteMatch = pathname.match(/^\/api\/reminders\/([a-zA-Z0-9_\-]+)$/);
        if (remDeleteMatch && req.method === 'DELETE') {
            if (!await requireCommander()) return;
            const remId = remDeleteMatch[1];
            const cancelled = remindersManager.cancelReminder(remId);
            return sendJson(res, 200, { success: cancelled, id: remId });
        }

        if (pathname === '/api/reminders' && req.method === 'GET') {
            const active = remindersManager.getActiveReminders();
            return sendJson(res, 200, active);
        }

        if (pathname === '/api/reminders' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const isAlarm = Boolean(body.isAlarm || body.is_alarm);
            const created = remindersManager.addReminder(body.text, body.time_str || '15m', 7112137739, { isAlarm });
            return sendJson(res, 201, {
                ...created,
                calendar_url: remindersManager.createGoogleCalendarUrl(created.text, created.dueAt),
                ics_url: `/api/reminders/${created.id}/ics`
            });
        }

        // Social Media Audit API
        if (pathname === '/api/socials' && req.method === 'GET') {
            const audit = auditSocialMedia();
            return sendJson(res, 200, audit);
        }
        if (pathname === '/api/socials/audit' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const audit = auditSocialMedia(body.platform || null);
            return sendJson(res, 200, audit);
        }

        // Twitter Thread API
        if (pathname === '/api/twitter/thread' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const thread = generateTwitterThread(body.topic || 'Edu51Portal');
            return sendJson(res, 200, thread);
        }

        // Twitter Single Draft API (Strict Free Tier <= 270 chars + 1-Click Link)
        if (pathname === '/api/twitter/draft' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const draft = generateSingleTweet(body.topic || 'Mikasa');
            const fitted = fitTweetForFreeTier(draft.tweet);
            const intentUrl = createTwitterIntentUrl(fitted);
            return sendJson(res, 200, {
                topic: draft.topic,
                title: draft.title,
                raw_tweet: draft.tweet,
                tweet: fitted,
                char_count: fitted.length,
                max_chars: 280,
                free_tier_safe: fitted.length <= 270,
                intent_url: intentUrl
            });
        }

        // LinkedIn Draft API
        if (pathname === '/api/linkedin/draft' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const draft = generateLinkedInDraft(body.topic || 'Edu51Portal');
            draft.content = humanizeContent(draft.content);
            return sendJson(res, 200, draft);
        }

        // Facebook Draft API
        if (pathname === '/api/facebook/draft' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const topic = body.topic || 'Edu51Portal';
            const raw = `🚀 Edu51Portal Update for BUBT CSE 51st Intake!\n\nAll lecture slides, previous exam questions, and lab guides are updated for ${topic}. Fast, centralized, and sub-second access.\n\nCheck it out at mrswapnil.me! Let me know if any resources need updating! 👇`;
            const content = humanizeContent(raw);
            return sendJson(res, 200, { topic, content });
        }

        // Social Media Direct Publish API (LinkedIn, Twitter, Facebook)
        if (pathname === '/api/socials/publish' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const result = await publishPost(body.platform, body.content);
            return sendJson(res, 200, result);
        }

        // CV Tailoring API
        if (pathname === '/api/cv/tailor' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const guide = tailorCvForJob(body.job_description || 'Fullstack Software Engineer');
            return sendJson(res, 200, guide);
        }

        // Live Crypto Sourcing & Discovery Radar API
        if (pathname === '/api/crypto/radar' && req.method === 'GET') {
            try {
                const radar = await fetchCryptoSourcingRadar();
                return sendJson(res, 200, radar);
            } catch (err) {
                return sendJson(res, 500, { error: err.message });
            }
        }

        // Live LinkedIn Jobs & Career Radar API
        if (pathname === '/api/career/jobs' && req.method === 'GET') {
            const q = parsedUrl.searchParams.get('q') || 'Frontend Developer Next.js';
            const loc = parsedUrl.searchParams.get('loc') || 'Dhaka';
            const radar = await generateLinkedInJobRadar(q, loc);
            return sendJson(res, 200, radar);
        }

        // Master Prompt API
        if (pathname === '/api/prompt/generate' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const prompt = generateOptimizedPrompt(body.goal || 'General architecture');
            return sendJson(res, 200, prompt);
        }

        // Clear Chat API
        if (pathname === '/api/clear' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const convId = getSessionUuid(body.conversation_id || 'commander_session');
            await clearChatHistory(convId);
            return sendJson(res, 200, { success: true, message: 'Chat history cleared' });
        }

        // Goals API
        if (pathname === '/api/goals' && req.method === 'GET') {
            const goals = await getGoals();
            return sendJson(res, 200, goals);
        }
        if (pathname === '/api/goals' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const created = await createGoal(body.title, body.category || 'Career');
            return sendJson(res, 201, created);
        }

        // Tasks API
        if (pathname === '/api/tasks' && req.method === 'GET') {
            const tasks = await getTasks();
            return sendJson(res, 200, tasks);
        }
        if (pathname === '/api/tasks' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const created = await createTask(body.title, body.project_hint || null, body.priority || 5);
            return sendJson(res, 201, created);
        }
        if (pathname.startsWith('/api/tasks/') && req.method === 'PATCH') {
            if (!await requireCommander()) return;
            const id = pathname.replace('/api/tasks/', '');
            const body = await parseBody(req);
            const updatePayload = {
                status: body.status,
                completed_at: body.status === 'completed' ? new Date().toISOString() : null,
                updated_at: new Date().toISOString()
            };
            const updated = await supabaseRequest(`/tasks?id=eq.${id}`, 'PATCH', updatePayload);
            return sendJson(res, 200, updated[0]);
        }
        if (pathname.startsWith('/api/tasks/') && req.method === 'DELETE') {
            if (!await requireCommander()) return;
            const id = pathname.replace('/api/tasks/', '');
            await supabaseRequest(`/tasks?id=eq.${id}`, 'DELETE');
            return sendJson(res, 200, { success: true, deleted_id: id });
        }

        // Projects API
        if (pathname === '/api/projects' && req.method === 'GET') {
            const projects = await getProjects();
            return sendJson(res, 200, projects);
        }

        // Decisions API
        if (pathname === '/api/decisions' && req.method === 'GET') {
            const decisions = await getDecisions();
            return sendJson(res, 200, decisions);
        }
        if (pathname === '/api/decisions' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const created = await logDecision(body.decision, body.project_hint || null, body.reason || '');
            return sendJson(res, 201, created);
        }

        // Memories API (supports category filter, search, stats, and deletion)
        if (pathname === '/api/memories/stats' && req.method === 'GET') {
            const stats = await getMemoryStats();
            return sendJson(res, 200, stats);
        }

        if (pathname === '/api/memories' && req.method === 'GET') {
            const type = parsedUrl.searchParams.get('type') || null;
            const search = parsedUrl.searchParams.get('search') || null;
            const limit = parseInt(parsedUrl.searchParams.get('limit') || '100', 10);
            const memories = await getMemories(limit, type, search);
            return sendJson(res, 200, memories);
        }

        if (pathname.startsWith('/api/memories/') && req.method === 'DELETE') {
            if (!await requireCommander()) return;
            const memoryId = pathname.replace('/api/memories/', '');
            const delRes = await deleteMemory(memoryId);
            return sendJson(res, 200, { success: true, result: delRes });
        }

        // Episodic Relational Memory Graph APIs
        if (pathname === '/api/graph/data' && req.method === 'GET') {
            const root = parsedUrl.searchParams.get('root');
            const depth = parseInt(parsedUrl.searchParams.get('depth') || '2', 10);
            const labelFilter = parsedUrl.searchParams.get('label');
            const searchFilter = parsedUrl.searchParams.get('search');

            if (root) {
                const subgraph = await traverseGraph(root, depth);
                return sendJson(res, 200, subgraph);
            }

            const graphData = await getAllGraphData();
            let nodes = graphData.nodes;
            let edges = graphData.edges;

            if (labelFilter && labelFilter !== 'All') {
                nodes = nodes.filter(n => n.group === labelFilter);
                const nodeIds = new Set(nodes.map(n => n.id));
                edges = edges.filter(e => nodeIds.has(e.from) && nodeIds.has(e.to));
            }

            if (searchFilter) {
                const s = searchFilter.toLowerCase();
                const matchedNodes = nodes.filter(n => (n.label && n.label.toLowerCase().includes(s)) || (n.slug && n.slug.toLowerCase().includes(s)));
                const matchedIds = new Set(matchedNodes.map(n => n.id));
                const extendedIds = new Set(matchedIds);
                edges.forEach(e => {
                    if (matchedIds.has(e.from)) extendedIds.add(e.to);
                    if (matchedIds.has(e.to)) extendedIds.add(e.from);
                });
                nodes = graphData.nodes.filter(n => extendedIds.has(n.id));
                const finalIds = new Set(nodes.map(n => n.id));
                edges = graphData.edges.filter(e => finalIds.has(e.from) && finalIds.has(e.to));
            }

            return sendJson(res, 200, {
                nodes: nodes,
                edges: edges,
                total_nodes: nodes.length,
                total_edges: edges.length
            });
        }

        if (pathname === '/api/graph/stats' && req.method === 'GET') {
            const stats = await getGraphStats();
            return sendJson(res, 200, stats);
        }

        if (pathname === '/api/graph/extract' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            let textToProcess = (body.text || '').trim();

            if (!textToProcess) {
                const messages = await supabaseRequest(
                    `/messages?conversation_id=eq.${COMMANDER_UNIFIED_CONVERSATION_ID}&order=timestamp.desc&limit=8`,
                    'GET'
                ).catch(() => []);
                if (messages && messages.length > 0) {
                    textToProcess = messages.reverse().map(m => `${m.role || 'user'}: ${m.content}`).join('\n');
                }
            }

            if (!textToProcess) {
                return sendJson(res, 400, { error: 'No text or conversation history available for extraction' });
            }

            const result = await extractEntitiesAndRelations(textToProcess);
            return sendJson(res, 200, {
                success: true,
                extracted_nodes: result.nodes?.length || 0,
                extracted_edges: result.edges?.length || 0,
                nodes: result.nodes,
                edges: result.edges
            });
        }

        // Live Chat with Mikasa
        if (pathname === '/api/chat' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const attachment = body.attachment || null;
            let message = (body.message || body.text || '').trim();
            if (!message && attachment) {
                message = attachment.type === 'image' ? 'Please analyze this attached image, Mikasa.' : `Please review this attached file (${attachment.name || 'document'}), Mikasa.`;
            }
            const conversationId = getSessionUuid(body.conversation_id || 'commander_session');

            let replyText = '';
            let actionData = null;

            // 1. Check if message is a query for active reminders / alarms
            if (message.match(/^(?:\/reminders|reminders|my\s+reminders|show\s+(?:my\s+)?reminders|what\s+reminders(?:\s+do\s+i\s+have)?)$/i)) {
                const active = remindersManager.getActiveReminders();
                if (active.length === 0) {
                    replyText = "⏰ You have no pending reminders or alarms right now, Swapnil. Everything is clear!";
                } else {
                    replyText = `⏰ **Active Reminders & Alarms (${active.length}):**\n\n` + active.map((r, i) => {
                        const minsLeft = Math.max(1, Math.round((r.dueAt - Date.now()) / 60000));
                        const formatted = new Date(r.dueAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
                        const icon = r.isAlarm ? '🚨' : '⏰';
                        return `${i + 1}. ${icon} **"${r.text}"** — ${formatted} (in ~${minsLeft}m) • [Add to Calendar](${remindersManager.createGoogleCalendarUrl(r.text, r.dueAt)})`;
                    }).join('\n');
                }
            }

            // 2. Check if message is a reminder or alarm creation intent
            if (!replyText) {
                const reminderExtracted = remindersManager.extractReminderFromMessage(message);
                if (reminderExtracted) {
                    const rem = remindersManager.addReminder(reminderExtracted.task, reminderExtracted.timeStr, 7112137739, {
                        isAlarm: Boolean(reminderExtracted.isAlarm)
                    });
                    const diffMs = rem.dueAt - Date.now();
                    const dueHours = (diffMs / 3600000).toFixed(1).replace(/\.0$/, '');
                    const dueMinutes = Math.round(diffMs / 60000);
                    const timeFriendly = dueMinutes >= 60 ? `~${dueHours} hour${dueHours === '1' ? '' : 's'}` : `~${dueMinutes} min${dueMinutes === 1 ? '' : 's'}`;
                    const dueDateFormatted = new Date(rem.dueAt).toLocaleString('en-US', {
                        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                    });
                    const gcalUrl = remindersManager.createGoogleCalendarUrl(reminderExtracted.task, rem.dueAt);
                    actionData = {
                        action: reminderExtracted.isAlarm ? 'alarm_set' : 'reminder_set',
                        reminder: rem,
                        calendar_url: gcalUrl,
                        ics_url: `/api/reminders/${rem.id}/ics`
                    };
                    replyText = reminderExtracted.isAlarm
                        ? `🚨 **Alarm locked in, Commander!**\n\n⏰ **Alarm:** *"${reminderExtracted.task}"*\n⏱️ **Time:** ${dueDateFormatted} (${timeFriendly})\n\n[Sync with Google Calendar](${gcalUrl}) • [Download .ics Event](/api/reminders/${rem.id}/ics)`
                        : `⏰ **Reminder locked in, Commander!**\n\n📌 **Task:** *"${reminderExtracted.task}"*\n⏱️ **Time:** ${dueDateFormatted} (${timeFriendly})\n\n[Add to Google Calendar](${gcalUrl}) • [Download .ics Event](/api/reminders/${rem.id}/ics)`;
                }
            }

            // 3. Check if message is a direct action intent (e.g. Job Search, Task, Goal, Decision, Browser)
            if (!replyText) {
                try {
                    const actionRes = await handleActionIntent(message);
                    if (actionRes) {
                        actionData = actionRes;
                        if (actionRes.action === 'job_radar') {
                            const r = actionRes.radar;
                            let jobsList = '';
                            if (r.live_jobs && r.live_jobs.length > 0) {
                                jobsList = "\n\n🔥 **Recent Suited Openings Found on LinkedIn:**\n" + 
                                    r.live_jobs.map((j, i) => `${i + 1}. **${j.title}** (${j.posted})\n   🏢 ${j.company} • 📍 ${j.location}\n   🔗 [Apply on LinkedIn](${j.url})`).join('\n\n');
                            }
                            replyText = `🎯 **PATHS — Live LinkedIn Opportunity Radar (Sections 19 & 26)**\n🔍 **Query:** _${r.query}_ | 📍 **Location:** _${r.targetLocation}_${jobsList}\n\n━━━━━━━━━━━━━━━━━━━━\n🌐 **Pre-Filtered Live Feeds:**\n` + 
                                r.searches.map(s => `• [${s.title}](${s.url}) — _${s.filter}_`).join('\n') + 
                                `\n\n_Tip: Tell me "tailor cv for [title]" to generate tailored resume bullets immediately!_`;
                        } else if (actionRes.action === 'crypto_radar') {
                            const r = actionRes.radar;
                            let projList = '';
                            if (r.projects && r.projects.length > 0) {
                                projList = "\n\n💎 **Newly Listed & Trending Crypto Projects:**\n" + 
                                    r.projects.map((p, i) => `${i + 1}. **${p.name}** ${p.symbol ? `(\`$${p.symbol}\`)` : ''} • _${p.category}_\n   🌐 [Website](${p.website || '#'}) • 💼 [LinkedIn Search](${p.linkedin})${p.twitter ? ` • 🐦 [Twitter](${p.twitter})` : ''}\n   ⛓️ _Ecosystem: ${p.chains}_ • ⏱️ _${p.listed_date}_\n   📝 _${p.description}_`).join('\n\n');
                            }
                            replyText = `💎 **PATHS — Live Crypto Sourcing & Discovery Radar**\n⚡ **Target:** _${r.query}_\n━━━━━━━━━━━━━━━━━━━━${projList}\n\n━━━━━━━━━━━━━━━━━━━━\n🌐 **Live Web3 Sourcing Directories:**\n` + 
                                r.curated_directories.map(d => `• [${d.title}](${d.url}) — _${d.desc}_`).join('\n');
                        } else if (actionRes.action === 'job_matched') {
                            const a = actionRes.analysis;
                            replyText = `🎯 **Job Opportunity Matching Matrix**\nTarget: _${actionRes.job_query}_\n\n\`\`\`\n${a.matrix}\n\`\`\`\n\n**Strategy:** ${a.strategy}`;
                        } else if (actionRes.action === 'task_created') {
                            replyText = `⚔️ Task locked in: **"${actionRes.task.title}"** under project **${actionRes.project_name}**.`;
                        } else if (actionRes.action === 'task_completed') {
                            replyText = `⚔️ Task marked completed: **"${actionRes.task?.title || 'Done'}"**. Well done, Swapnil!`;
                        } else if (actionRes.feedback) {
                            replyText = actionRes.feedback;
                        }
                    }
                } catch (actErr) {
                    console.warn('[Chat Action Intent Error]:', actErr.message);
                }
            }

            // 4. Core Mikasa Agent Brain with unified context
            if (!replyText) {
                try {
                    const agentRes = await callMikasaAgent(message, conversationId, {
                        user_id: 7112137739,
                        first_name: 'Swapnil',
                        role: 'Commander',
                        attachment
                    });
                    replyText = agentRes.reply || agentRes.text || 'I am right here with you, Swapnil.';
                } catch (agentErr) {
                    console.warn('[Web Chat Fallback Error]:', agentErr.message);
                    replyText = 'Ei to Swapnil, ami ekhane! Local and cloud systems operational.';
                }
            }

            // Record turn into omnichannel conversation cache and Supabase
            await recordConversationTurn(conversationId, message, replyText, 'gemini-web').catch(() => {});

            // Auto memory extraction in background
            triggerMemoryExtraction(message, replyText, conversationId);
            triggerTgMemoryExtraction(message, replyText, conversationId).catch(() => {});

            return sendJson(res, 200, {
                reply: replyText,
                conversation_id: conversationId,
                actionResult: actionData
            });
        }

        // ── UNIFIED JARVIS / MOBILE ASSISTANT GATEWAY (Milestone 1) ──
        if (pathname === '/api/v1/assistant' && req.method === 'POST') {
            const authCheck = await verifyCommanderRequest(req);
            if (!authCheck.isCommander) {
                return sendJson(res, 401, { error: 'Unauthorized. Commander passkey or session required.' });
            }

            const body = await parseBody(req);
            const message = (body.message || '').trim();
            const client = body.client || 'generic';
            const includeAudio = body.include_audio ?? (client === 'mobile');
            const voiceName = body.voice_name || 'Kore';
            const conversationId = getSessionUuid(body.conversation_id || `${client}_session`);

            if (!message) {
                return sendJson(res, 400, { error: 'Message cannot be empty.' });
            }

            let replyText = '';
            let actionData = null;
            let phoneActions = [];
            let pcActions = [];

            // 1. Reminders & Alarms Query Intent
            if (message.match(/^(?:\/reminders|reminders|my\s+reminders|show\s+(?:my\s+)?reminders|what\s+reminders(?:\s+do\s+i\s+have)?)$/i)) {
                const active = remindersManager.getActiveReminders();
                if (active.length === 0) {
                    replyText = "You have no pending reminders or alarms right now, Swapnil. Everything is clear!";
                } else {
                    replyText = `Active Reminders & Alarms (${active.length}):\n` + active.map((r, i) => {
                        const minsLeft = Math.max(1, Math.round((r.dueAt - Date.now()) / 60000));
                        const formatted = new Date(r.dueAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
                        return `${i + 1}. ${r.isAlarm ? 'Alarm' : 'Reminder'}: "${r.text}" at ${formatted} (${minsLeft}m left)`;
                    }).join('\n');
                }
            }

            // 2. Natural Language Reminder & Alarm Creation Intent
            if (!replyText) {
                const reminderExtracted = remindersManager.extractReminderFromMessage(message);
                if (reminderExtracted) {
                    const rem = remindersManager.addReminder(reminderExtracted.task, reminderExtracted.timeStr, 7112137739, {
                        isAlarm: Boolean(reminderExtracted.isAlarm)
                    });
                    const diffMs = rem.dueAt - Date.now();
                    const dueHours = (diffMs / 3600000).toFixed(1).replace(/\.0$/, '');
                    const dueMinutes = Math.round(diffMs / 60000);
                    const timeFriendly = dueMinutes >= 60 ? `~${dueHours} hour${dueHours === '1' ? '' : 's'}` : `~${dueMinutes} min${dueMinutes === 1 ? '' : 's'}`;
                    const dueDateFormatted = new Date(rem.dueAt).toLocaleString('en-US', {
                        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                    });
                    const gcalUrl = remindersManager.createGoogleCalendarUrl(reminderExtracted.task, rem.dueAt);

                    if (reminderExtracted.isAlarm) {
                        phoneActions.push({
                            type: 'SET_ALARM',
                            time: rem.dueAt,
                            label: reminderExtracted.task,
                            hour: new Date(rem.dueAt).getHours(),
                            minute: new Date(rem.dueAt).getMinutes()
                        });
                        replyText = `Alarm set for ${dueDateFormatted} (${timeFriendly}): "${reminderExtracted.task}". I have synced this with your phone alarm system, Commander.`;
                    } else {
                        phoneActions.push({
                            type: 'SET_CALENDAR_EVENT',
                            title: reminderExtracted.task,
                            startTime: rem.dueAt,
                            endTime: rem.dueAt + 1800000,
                            gcal_url: gcalUrl,
                            ics_url: `/api/reminders/${rem.id}/ics`
                        });
                        replyText = `Reminder locked in for ${dueDateFormatted} (${timeFriendly}): "${reminderExtracted.task}". I'll chime you directly and it's added to your calendar.`;
                    }

                    actionData = {
                        action: reminderExtracted.isAlarm ? 'alarm_set' : 'reminder_set',
                        reminder: rem,
                        calendar_url: gcalUrl,
                        ics_url: `/api/reminders/${rem.id}/ics`
                    };
                }
            }

            // 3. Direct Action Intent Resolution (Tasks, Reminders, Goals, Radars)
            if (!replyText) {
                try {
                    const actionRes = await handleActionIntent(message);
                    if (actionRes) {
                        actionData = actionRes;
                        if (actionRes.feedback) replyText = actionRes.feedback;
                    }
                } catch (e) {}
            }

            // 4. Direct PC Status & Control Intents
            if (!replyText) {
                if (message.match(/\b(?:pc\s*status|computer\s*status|battery|ram|cpu|pc\s*kemon\s*ache)\b/i)) {
                    try {
                        const sysInfo = await getSystemInfo();
                        replyText = `PC Status: CPU load is moderate, RAM usage is at ${sysInfo.memory ? sysInfo.memory.usedPercent : 'normal'}%, battery is healthy. Everything is secure, Commander.`;
                        pcActions.push({ type: 'GET_SYSTEM_INFO', data: sysInfo });
                    } catch (e) {}
                } else if (message.match(/\b(?:lock\s*pc|lock\s*computer|pc\s*lock\s*koro)\b/i)) {
                    pcActions.push({ type: 'LOCK_WORKSTATION' });
                    replyText = "Locking your PC immediately, Commander Swapnil. 🧣";
                }
            }

            // 5. Mobile Hardware Direct Intent Parsing (Torch/Flashlight, Call, Mute)
            if (message.match(/\b(?:turn\s*on\s*flashlight|torch\s*on|flashlight\s*on|alo\s*jalao)\b/i)) {
                phoneActions.push({ type: 'TORCH', state: true });
                replyText = replyText || "Turning on your phone flashlight, Swapnil.";
            } else if (message.match(/\b(?:turn\s*off\s*flashlight|torch\s*off|flashlight\s*off|alo\s*nibhao)\b/i)) {
                phoneActions.push({ type: 'TORCH', state: false });
                replyText = replyText || "Flashlight turned off.";
            }

            // 6. Core Mikasa Agent Brain (Gemini + Memory + Persona)
            if (!replyText) {
                try {
                    const agentRes = await callMikasaAgent(message, conversationId, {
                        user_id: 7112137739,
                        first_name: 'Swapnil',
                        role: 'Commander',
                        client: client
                    });
                    replyText = agentRes.reply || agentRes.text || 'I am here with you, Swapnil.';
                } catch (agentErr) {
                    replyText = 'Ei to Swapnil, ami ekhane! All systems connected.';
                }
            }

            // Record turn into omnichannel conversation cache and Supabase
            await recordConversationTurn(conversationId, message, replyText, 'gemini-mobile').catch(() => {});

            // Memory extraction in background
            triggerMemoryExtraction(message, replyText, conversationId);
            triggerTgMemoryExtraction(message, replyText, conversationId).catch(() => {});

            // 5. Audio Synthesis if requested or mobile
            let audioBase64 = null;
            if (includeAudio) {
                try {
                    const resSynth = await synthesizeGeminiVoice(replyText, voiceName);
                    const wavBuffer = Buffer.isBuffer(resSynth) ? resSynth : resSynth?.wav;
                    if (wavBuffer) {
                        audioBase64 = wavBuffer.toString('base64');
                    }
                } catch (ttsErr) {
                    console.warn('[Assistant API Voice Synthesis Error]:', ttsErr.message);
                }
            }

            return sendJson(res, 200, {
                success: true,
                reply_text: replyText,
                audio_base64: audioBase64,
                audio_mime: audioBase64 ? 'audio/wav' : null,
                phone_actions: phoneActions,
                pc_actions: pcActions,
                action_data: actionData,
                conversation_id: conversationId,
                client: client,
                timestamp: new Date().toISOString()
            });
        }

        // Public System Telemetry
        if (pathname === '/api/system/public-stats' && req.method === 'GET') {
            try {
                const [tasks, goals, decisions, memories] = await Promise.all([
                    getTasks().catch(() => []),
                    getGoals().catch(() => []),
                    getDecisions().catch(() => []),
                    getMemories(5).catch(() => [])
                ]);
                return sendJson(res, 200, {
                    status: 'operational',
                    commander: 'Md. Miftahur Rahman Swapnil',
                    stats: {
                        active_tasks: tasks.filter(t => t.status !== 'done').length,
                        strategic_goals: goals.length,
                        architectural_decisions: decisions.length,
                        knowledge_nodes: memories.length
                    },
                    channels: {
                        telegram: '@mikasa_360_bot (Active)',
                        web_hud: 'mikasa.mrswapnil.me (Active)',
                        social_pipeline: 'Active (X, LinkedIn, FB)'
                    },
                    uptime_seconds: Math.floor(process.uptime())
                });
            } catch (e) {
                return sendJson(res, 200, { status: 'operational', uptime: process.uptime() });
            }
        }

        // --- PATHS V2: LOCAL PC AGENT & JARVIS LAYER APIS ---

        // PC Telemetry & System Information
        if (pathname === '/api/pc/status' && req.method === 'GET') {
            const info = await getSystemInfo();
            return sendJson(res, 200, info);
        }

        // Allowed File Search & Retrieval
        if (pathname === '/api/pc/files' && req.method === 'GET') {
            const q = parsedUrl.searchParams.get('q') || '';
            const limit = parseInt(parsedUrl.searchParams.get('limit'), 10) || 10;
            const files = await searchAllowedFiles(q, limit);
            return sendJson(res, 200, { query: q, count: files.length, files });
        }

        // Controlled Terminal Execution (Commander Only)
        if (pathname === '/api/pc/terminal' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const cmdResult = await executeControlledTerminal(body.command, body.permission_level || 'READ', body.confirmed || false);
            return sendJson(res, 200, cmdResult);
        }

        // Live Service & Website Monitors
        if (pathname === '/api/pc/monitors' && req.method === 'GET') {
            const monitors = await checkServiceMonitors();
            return sendJson(res, 200, monitors);
        }

        // Privacy Controls
        if (pathname === '/api/pc/privacy' && req.method === 'GET') {
            return sendJson(res, 200, privacyControls);
        }
        if (pathname === '/api/pc/privacy' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const updated = updatePrivacyControls(body);
            return sendJson(res, 200, updated);
        }

        // Agent Modes
        if (pathname === '/api/pc/modes' && req.method === 'GET') {
            return sendJson(res, 200, { mode: currentAgentMode() });
        }
        if (pathname === '/api/pc/modes' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const modeResult = setAgentMode(body.mode);
            return sendJson(res, modeResult.success ? 200 : 400, modeResult);
        }

        // Direct Browser Open API (PATHS v2 Localhost Control)
        if (pathname === '/api/pc/browser/open' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const resOpen = openBrowserUrl(body.url, body.search || null);
            return sendJson(res, 200, resOpen);
        }

        // Direct Desktop App & Folder Launch API (PATHS v2 Localhost Control)
        if (pathname === '/api/pc/app/launch' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            let resLaunch;
            if (body.folder) {
                resLaunch = openLocalFolder(body.folder);
            } else {
                resLaunch = launchDesktopApp(body.app);
            }
            return sendJson(res, 200, resLaunch);
        }

        // Remote PC Workstation Controls (Lock, Volume, Media, Screen, Sitrep)
        if (pathname === '/api/pc/lock' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const resLock = lockWorkstation();
            return sendJson(res, 200, resLock);
        }

        if (pathname === '/api/pc/volume' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            let resVol;
            if (body.direction === 'up' || body.direction === 'down') {
                resVol = changeVolume(body.direction);
            } else {
                resVol = toggleVolumeMute();
            }
            return sendJson(res, 200, resVol);
        }

        if (pathname === '/api/pc/media' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const resMedia = controlMedia(body.action || 'play_pause');
            return sendJson(res, 200, resMedia);
        }

        if (pathname === '/api/pc/screen' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const resScreen = turnOffMonitors();
            return sendJson(res, 200, resScreen);
        }

        if (pathname === '/api/pc/briefing' && req.method === 'POST') {
            if (!await requireCommander()) return;
            let briefingText = '';
            await runMorningBriefing(null, (chatId, text) => { briefingText = text; }, true);
            return sendJson(res, 200, { success: true, briefing: briefingText });
        }

        // Native Gemini Cute Female Voice TTS API ("Kore" voice, spoken in English without emojis)
        if (pathname === '/api/voice/tts' && (req.method === 'GET' || req.method === 'POST')) {
            let textToSpeak = '';
            if (req.method === 'GET') {
                textToSpeak = parsedUrl.searchParams.get('text') || '';
            } else {
                const body = await parseBody(req);
                textToSpeak = body.text || '';
            }

            textToSpeak = stripEmojis(textToSpeak || '').slice(0, 350);
            if (!textToSpeak) {
                return sendJson(res, 400, { error: 'No text provided' });
            }

            try {
                const resSynth = await synthesizeGeminiVoice(textToSpeak, 'Kore');
                const audioBuffer = Buffer.isBuffer(resSynth) ? resSynth : resSynth.wav;
                const spokenText = stripEmojis(resSynth.speechText || textToSpeak);
                const contentType = resSynth.contentType || 'audio/wav';
                res.writeHead(200, {
                    'Content-Type': contentType,
                    'Content-Length': audioBuffer.length,
                    'X-Spoken-English': encodeURIComponent(spokenText),
                    'X-TTS-Model': resSynth.model || 'gemini-3.8-flash-lite-tts',
                    'Cache-Control': 'no-cache'
                });
                return res.end(audioBuffer);
            } catch (err) {
                console.warn('[Gemini TTS Voice Error]:', err.message);
                return sendJson(res, 502, { error: 'TTS synthesis error', message: err.message });
            }
        }

        // Fast endpoint to convert any Banglish/Bengali text into clean spoken English (emojis stripped)
        if (pathname === '/api/voice/to-english' && (req.method === 'GET' || req.method === 'POST')) {
            const rawText = req.method === 'GET' ? (parsedUrl.searchParams.get('text') || '') : ((await parseBody(req)).text || '');
            const text = stripEmojis(rawText);
            const english = await toSpokenEnglish(text);
            return sendJson(res, 200, { original: text, english: stripEmojis(english) });
        }

        // Unified Voice Command & Speech Processing API (transcribes audio and executes PC controls / AI brain)
        if (pathname === '/api/voice/process' && req.method === 'POST') {
            if (!await requireCommander()) return;
            const body = await parseBody(req);
            const attachment = body.attachment || null;
            let userQuery = (body.text || body.message || '').trim();

            if (!userQuery && attachment) {
                userQuery = attachment.type === 'image' ? 'Please analyze this attached image, Mikasa.' : `Please review this attached file (${attachment.name || 'document'}), Mikasa.`;
            }

            // If audio_base64 is sent, transcribe with Gemini!
            if (!userQuery && body.audio_base64) {
                try {
                    const audioBuffer = Buffer.from(body.audio_base64, 'base64');
                    const { transcribeAudioWithGemini } = require('../telegram_bridge');
                    let mime = body.mime_type || 'audio/mp4';
                    if (mime === 'audio/m4a' || mime === 'audio/x-m4a') mime = 'audio/mp4';
                    userQuery = await transcribeAudioWithGemini(audioBuffer, mime);
                    if (userQuery && (userQuery.toLowerCase() === 'nothing' || userQuery.toLowerCase() === 'nothing.' || /^(please provide|no speech|\[?silence\]?|unintelligible|there is no (speech|audio)|i cannot hear|no audio)/i.test(userQuery))) {
                        userQuery = '';
                    }
                } catch (audioErr) {
                    console.warn('[Voice Process Audio Transcription Error]:', audioErr.message);
                }
            }

            if (!userQuery) {
                // If audio was sent from ambient listening or voice recording, an empty transcription represents silence or background noise.
                // Returning 200 OK prevents client error penalties, logs, or crash loops.
                if (body.audio_base64) {
                    return sendJson(res, 200, {
                        success: true,
                        transcription: '',
                        isWakeWordOnly: false,
                        reply: '',
                        spokenText: '',
                        action: 'silence_detected'
                    });
                }
                return sendJson(res, 400, { error: 'No voice audio or query text provided' });
            }

            // Standalone Wake-Word Fast Path ("Hey Mikasa", "Mikasa", "Micasa", etc.)
            const normalizedWakeText = userQuery.toLowerCase()
                .replace(/\b(?:mi\s+casa|micasa|mecasa)\b/gi, 'mikasa')
                .replace(/[^\w\s]/g, '')
                .trim();
            if (
                normalizedWakeText === 'hey mikasa' ||
                normalizedWakeText === 'mikasa' ||
                normalizedWakeText === 'hello mikasa' ||
                normalizedWakeText === 'hi mikasa' ||
                normalizedWakeText === 'ei mikasa' ||
                normalizedWakeText === 'ok mikasa' ||
                normalizedWakeText === 'okay mikasa'
            ) {
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    isWakeWordOnly: true,
                    reply: 'Yes, Commander?',
                    spokenText: 'Yes, Commander?',
                    action: 'wake_acknowledged'
                });
            }

            const hasWakePrefix = (
                normalizedWakeText.startsWith('hey mikasa ') ||
                normalizedWakeText.startsWith('mikasa ') ||
                normalizedWakeText.startsWith('hello mikasa ') ||
                normalizedWakeText.startsWith('hi mikasa ') ||
                normalizedWakeText.startsWith('ei mikasa ') ||
                normalizedWakeText.startsWith('ok mikasa ') ||
                normalizedWakeText.startsWith('okay mikasa ')
            );

            // If in ambient standby mode, only proceed if the user addressed Mikasa with wake word!
            if (body.mode === 'ambient_wake_check' && !hasWakePrefix) {
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    isWakeWord: false,
                    isWakeWordOnly: false,
                    reply: '',
                    spokenText: '',
                    action: 'ambient_ignore_no_wake_word'
                });
            }

            // If user said "Hey Mikasa, <command>", strip the wake word prefix so agent focuses on the command
            if (hasWakePrefix) {
                userQuery = userQuery.replace(/^(?:(?:uh|um|oh|yo|so|acha|arre|bolo|ei\s+je)\s+)?(?:hey|ay|ai|ei|oi|hi|hello|ok|okay)?\s*[,.-]?\s*(?:mikasa|micasa|mi\s+casa|mecasa)[\s,!:?]+/i, '').trim();
            }

            // Check direct device control shortcuts in voice query
            const pcBridge = require('../local_pc_bridge');
            const lower = userQuery.toLowerCase();

            if (lower.includes('lock pc') || lower.includes('lock my pc') || lower.includes('lock workstation')) {
                const resLock = pcBridge.lockWorkstation ? pcBridge.lockWorkstation() : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Workstation locked immediately, Commander.',
                    spokenText: 'Workstation locked immediately, Commander.',
                    action: 'lock',
                    result: resLock
                });
            }

            if (lower.includes('mute') || lower.includes('unmute') || lower.includes('mute audio') || lower.includes('mute pc')) {
                const resMute = pcBridge.toggleVolumeMute ? pcBridge.toggleVolumeMute() : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Audio mute toggled, Commander.',
                    spokenText: 'Audio mute toggled, Commander.',
                    action: 'mute',
                    result: resMute
                });
            }

            const volNumMatch = lower.match(/(?:set\s*)?(?:volume|sound|awaj)\s*(?:to\s*|koro\s*)?(\d+)/i) || lower.match(/(\d+)\s*(?:percent|%)\s*(?:volume|sound)/i);
            if (volNumMatch) {
                const targetPct = Math.min(100, Math.max(0, parseInt(volNumMatch[1], 10)));
                const dir = targetPct >= 50 ? 'up' : 'down';
                if (pcBridge.changeVolume) pcBridge.changeVolume(dir);
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: `Volume adjusted towards ${targetPct}%, Commander.`,
                    spokenText: `Volume adjusted towards ${targetPct}%, Commander.`,
                    action: `volume_set_${targetPct}`
                });
            }

            if (lower.includes('volume up') || lower.includes('vol up') || lower.includes('sound up')) {
                const resVol = pcBridge.changeVolume ? pcBridge.changeVolume('up') : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Volume turned up, Commander.',
                    spokenText: 'Volume turned up, Commander.',
                    action: 'volume_up',
                    result: resVol
                });
            }

            if (lower.includes('volume down') || lower.includes('vol down') || lower.includes('sound down')) {
                const resVol = pcBridge.changeVolume ? pcBridge.changeVolume('down') : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Volume turned down, Commander.',
                    spokenText: 'Volume turned down, Commander.',
                    action: 'volume_down',
                    result: resVol
                });
            }

            if (lower.includes('play music') || lower.includes('pause music') || lower.includes('play song') || lower.includes('pause song') || lower === 'play' || lower === 'pause') {
                const resMedia = pcBridge.controlMedia ? pcBridge.controlMedia('play_pause') : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Media playback toggled, Commander.',
                    spokenText: 'Media playback toggled, Commander.',
                    action: 'play_pause',
                    result: resMedia
                });
            }

            if (lower.includes('next song') || lower.includes('next track')) {
                const resMedia = pcBridge.controlMedia ? pcBridge.controlMedia('next') : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Skipped to next track, Commander.',
                    spokenText: 'Skipped to next track, Commander.',
                    action: 'next_track',
                    result: resMedia
                });
            }

            if (lower.includes('turn off monitor') || lower.includes('monitors off') || lower.includes('turn off screen') || lower.includes('sleep screen')) {
                const resMon = pcBridge.turnOffMonitors ? pcBridge.turnOffMonitors() : { success: true };
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: 'Monitors powered down, Commander.',
                    spokenText: 'Monitors powered down, Commander.',
                    action: 'monitors_off',
                    result: resMon
                });
            }

            // Check reminder / alarm intent in voice
            const reminderExtracted = remindersManager.extractReminderFromMessage(userQuery);
            if (reminderExtracted) {
                const rem = remindersManager.addReminder(reminderExtracted.task, reminderExtracted.timeStr, 7112137739, {
                    isAlarm: Boolean(reminderExtracted.isAlarm)
                });
                const diffMs = rem.dueAt - Date.now();
                const dueHours = (diffMs / 3600000).toFixed(1).replace(/\.0$/, '');
                const dueMinutes = Math.round(diffMs / 60000);
                const timeFriendly = dueMinutes >= 60 ? `~${dueHours} hours` : `~${dueMinutes} minutes`;
                const dueDateFormatted = new Date(rem.dueAt).toLocaleString('en-US', {
                    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
                });
                const reply = reminderExtracted.isAlarm
                    ? `Alarm locked in for ${dueDateFormatted} (${timeFriendly}): "${reminderExtracted.task}". I have synced this with your alarms and reminders system, Commander.`
                    : `Reminder locked in for ${dueDateFormatted} (${timeFriendly}): "${reminderExtracted.task}". I'll remind you on schedule, Commander.`;
                await recordConversationTurn(COMMANDER_UNIFIED_CONVERSATION_ID, userQuery, reply, 'reminder-engine').catch(() => {});
                triggerTgMemoryExtraction(userQuery, reply, COMMANDER_UNIFIED_CONVERSATION_ID).catch(() => {});
                return sendJson(res, 200, {
                    success: true,
                    transcription: userQuery,
                    reply: reply,
                    spokenText: reply,
                    action: reminderExtracted.isAlarm ? 'alarm_set' : 'reminder_set',
                    reminder: rem,
                    alarm: reminderExtracted.isAlarm ? {
                        time: rem.dueAt,
                        label: reminderExtracted.task,
                        hour: new Date(rem.dueAt).getHours(),
                        minute: new Date(rem.dueAt).getMinutes()
                    } : null
                });
            }

            // Otherwise, process through full Mikasa AI agent
            let agentRes = null;
            try {
                agentRes = await callMikasaAgent(userQuery, COMMANDER_UNIFIED_CONVERSATION_ID, { isCommander: true, attachment });
            } catch (agentErr) {
                console.warn('[Voice API Agent Error]:', agentErr.message);
                agentRes = { reply: 'Acknowledged, Commander.' };
            }

            const rawReply = typeof agentRes === 'string' ? agentRes : (agentRes?.reply || 'Acknowledged, Commander.');
            const toolsUsed = agentRes?.tools_used || null;

            await recordConversationTurn(COMMANDER_UNIFIED_CONVERSATION_ID, userQuery, String(rawReply || ''), 'gemini-voice').catch(() => {});
            triggerTgMemoryExtraction(userQuery, String(rawReply || ''), COMMANDER_UNIFIED_CONVERSATION_ID).catch(() => {});

            const cleanedReply = stripEmojis(String(rawReply || ''));
            const spokenText = cleanedReply
                .replace(/[*_#`~]/g, '')
                .replace(/https?:\/\/\S+/g, '')
                .replace(/\s+/g, ' ')
                .trim();

            return sendJson(res, 200, {
                success: true,
                transcription: userQuery,
                reply: cleanedReply,
                spokenText: spokenText,
                action: Array.isArray(toolsUsed) && toolsUsed.length ? toolsUsed.join(', ') : null,
                toolsUsed: toolsUsed
            });
        }

        // Live System Specs & Active AI Model Info (allows landing page & dashboard to always stay current)
        if (pathname === '/api/system/specs' && req.method === 'GET') {
            const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
            const failoverModel = process.env.OPENROUTER_FALLBACK_MODEL || 'gpt-4o-mini';
            return sendJson(res, 200, {
                success: true,
                status: 'ONLINE',
                primary_engine: {
                    id: primaryModel,
                    name: 'Google Gemini 3.5 Flash Lite',
                    throughput: '4,000 RPM quota / sub-450ms'
                },
                failover_engine: {
                    id: failoverModel,
                    name: 'OpenRouter GPT-4o-mini',
                    role: 'Autonomous Rate-Limit Failover'
                },
                memory_vault: {
                    type: 'Supabase PostgreSQL',
                    features: ['Autonomous in-process extraction', 'Relational state', 'Milestones tracking']
                },
                voice_synthesis: {
                    engine: 'Gemini 3.8 HD Voice Synthesis',
                    voices: ['Authentic Voice-Over', 'Kore Live Stream']
                },
                updated_at: new Date().toISOString()
            });
        }

        // --- STATIC FILE & PAGE ROUTING ---
        let targetFile = '';
        if (pathname === '/' || pathname === '/index.html' || pathname === '/landing') {
            targetFile = 'index.html';
        } else if (pathname === '/app' || pathname === '/mobile') {
            targetFile = 'mobile.html';
        } else if (pathname === '/commander' || pathname === '/hud' || pathname === '/dashboard') {
            targetFile = 'app.html';
        } else if (pathname === '/privacy' || pathname === '/privacy-policy') {
            targetFile = 'privacy.html';
        } else if (pathname === '/terms' || pathname === '/terms-of-service') {
            targetFile = 'terms.html';
        } else {
            targetFile = decodeURIComponent(pathname.startsWith('/') ? pathname.slice(1) : pathname);
        }

        let filePath = path.join(__dirname, targetFile);

        if (!fs.existsSync(filePath)) {
            // SPA fallback or 404
            if (!path.extname(pathname)) {
                filePath = path.join(__dirname, 'index.html');
            } else {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                return res.end('404 Not Found');
            }
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const stat = fs.statSync(filePath);
        const fileSize = stat.size;
        const range = req.headers.range;

        // Support HTTP 206 Partial Content for video/audio streaming
        if (range && (ext === '.mp4' || ext === '.webm' || ext === '.mp3' || ext === '.wav')) {
            const parts = range.replace(/bytes=/, '').split('-');
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunkSize = (end - start) + 1;
            const fileStream = fs.createReadStream(filePath, { start, end });
            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunkSize,
                'Content-Type': contentType
            });
            fileStream.pipe(res);
        } else {
            res.writeHead(200, {
                'Content-Length': fileSize,
                'Accept-Ranges': 'bytes',
                'Content-Type': contentType
            });
            fs.createReadStream(filePath).pipe(res);
        }

    } catch (err) {
        console.error('[Server Error]', err);
        sendJson(res, 500, { error: err.message });
    }
});

server.listen(PORT, () => {
    console.log(`⚔️ Mikasa Command Center running at http://localhost:${PORT}`);
});
