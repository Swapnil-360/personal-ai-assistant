// scripts/seed_pockit_knowledge.js
// Idempotently seeds canonical POCKIT (Pocket Kit) project knowledge into Supabase
// (projects, memories, and episodic memory_nodes / memory_edges)

const { supabaseRequest } = require('../actions_handler');
const { upsertNode, upsertEdge } = require('../memory_graph_engine');

async function main() {
    console.log('====================================================');
    console.log('📱 SEEDING POCKIT (POCKET KIT) CANONICAL KNOWLEDGE');
    console.log('====================================================');

    // 1. Upsert into `projects` table
    const projectPayload = {
        name: 'POCKIT (Pocket Kit)',
        slug: 'pockit',
        status: 'active',
        description:
            'POCKIT (Pocket Kit) — "Spend smarter. Live easier." (v2.1.2 via Expo EAS OTA on top of v2.1.0 Android APK; runtimeVersion: 2.1.0). Bilingual (EN/বাংলা) student expense tracker & hybrid ML financial risk app for university students in Bangladesh, built by Md. Miftahur Rahman Swapnil (@Swapnil-360) with BUBT CSE (Intake 51/2) teammates Md. Asif Ali and Md. Jahidul Kamal Islam (production Android app + CSE 465 ML project). Direct APK: https://pockit-backend-eppq.onrender.com/download | Repo: https://github.com/Swapnil-360/pockit-student-finance | Not on Google Play Store; supports Continue as Guest.'
    };

    try {
        const existing = await supabaseRequest('/projects?slug=eq.pockit&select=id,slug', 'GET');
        if (Array.isArray(existing) && existing.length > 0) {
            await supabaseRequest('/projects?slug=eq.pockit', 'PATCH', projectPayload);
            console.log('✅ Updated existing POCKIT entry in `projects` table.');
        } else {
            await supabaseRequest('/projects', 'POST', {
                ...projectPayload,
                created_at: new Date().toISOString()
            });
            console.log('✅ Inserted POCKIT entry into `projects` table.');
        }
    } catch (e) {
        console.warn('⚠️ Projects table upsert warning:', e.message);
    }

    // 2. Idempotently seed canonical POCKIT memories
    const pockitMemories = [
        {
            content:
                'POCKIT (Pocket Kit) — "Spend smarter. Live easier." (v2.1.2 via Expo EAS OTA on v2.1.0 APK, runtimeVersion 2.1.0). Built by Md. Miftahur Rahman Swapnil (@Swapnil-360) with BUBT CSE (Intake 51/2) teammates Md. Asif Ali and Md. Jahidul Kamal Islam as a production Android app and CSE 465 ML semester project for university students in Bangladesh. Primary APK download: https://pockit-backend-eppq.onrender.com/download | GitHub: https://github.com/Swapnil-360/pockit-student-finance | Releases: https://github.com/Swapnil-360/pockit-student-finance/releases/latest | Docs: https://pockit-backend-eppq.onrender.com/docs | Admin: https://pockit.mrswapnil.me | Privacy: https://pockit-backend-eppq.onrender.com/privacy. Never claim POCKIT is on Google Play Store; always mention Continue as Guest for zero-signup testing.',
            memory_type: 'fact',
            importance: 10
        },
        {
            content:
                'POCKIT Architecture & ML Specs: mobile-app/ uses Expo (React Native 0.88 + TypeScript), EN/বাংলা bilingual UI, Light/Dark themes, PIN/Biometric lock, Offline Write Queue, Guest Mode. backend/ uses Python FastAPI (55+ REST endpoints), Supabase PostgreSQL (+ SQLite local mirror), scrypt + HMAC Bearer auth, Google OAuth, financial_risk_model.pkl (24-feature GradientBoostingClassifier on n=200 Bangladeshi student survey responses: 0.9034 OOF ROC-AUC, 0.9473 PR-AUC, 90.2% At-Risk Recall at t=0.40, blended with daily pacing weights Days 1-7: 50/50, Days 8-20: 30/70, Days 21+: 10/90), and gemini_advisor.py with deterministic rule fallback. admin-panel/ uses React + Vite + Tailwind + Recharts on Vercel (pockit.mrswapnil.me).',
            memory_type: 'fact',
            importance: 9
        },
        {
            content:
                'POCKIT Key Features: Three-Bucket Budget Math (deterministic, zero LLM math: separates Bucket 1 Rent/Mess/Academic Reserve and Bucket 2 Protected Savings -> Safe Daily Spending Limit = Spendable Pool / Days Left), Counterfactuals & Interactive What-If Risk Simulator (e.g. trim ৳50/day in Food drops Risk from 62.5% to ~39.5%), 1-Tap Quick Expense Presets (Tea ৳25, Rickshaw ৳30, Meal ৳65, Print ৳20, Net ৳49), 6s Undo Toast, payment tags (Cash, bKash, Nagad, Rocket, Bank), bKash/Nagad SMS Auto-Parser, Mess Meal & Refund Calculator, Dream Goal Vault, 30-day Streak Pro Challenge, "Ask AI Before I Buy", and Refer-a-Friend.',
            memory_type: 'fact',
            importance: 9
        }
    ];

    try {
        const existingMem = await supabaseRequest(
            "/memories?status=eq.active&content=ilike.*POCKIT*&select=id,content",
            'GET'
        );
        const existingContents = new Set(
            Array.isArray(existingMem) ? existingMem.map((m) => m.content) : []
        );

        let insertedCount = 0;
        for (const mem of pockitMemories) {
            if (existingContents.has(mem.content)) {
                console.log('  ⏭️  Memory already present, skipping duplicate.');
                continue;
            }
            await supabaseRequest('/memories', 'POST', {
                ...mem,
                status: 'active',
                created_at: new Date().toISOString()
            });
            insertedCount++;
        }
        console.log(`✅ Seeded ${insertedCount} new POCKIT memories into \`memories\` table.`);
    } catch (e) {
        console.warn('⚠️ Memories table seed warning:', e.message);
    }

    // 3. Upsert Episodic Memory Graph Nodes & Edges
    try {
        const nodes = [
            {
                name: 'POCKIT (Pocket Kit)',
                label: 'Project',
                slug: 'pockit',
                properties: {
                    tagline: 'Spend smarter. Live easier.',
                    aliases: ['Pockit Student Expense Tracker', 'Pockit by Swapnil', 'Pocket Kit Apps'],
                    latest_version: 'v2.1.2 (Expo EAS OTA on v2.1.0 APK; runtimeVersion: 2.1.0)',
                    target_audience: 'University students in Bangladesh (halls, mess-hostels, rented flats, day-scholars)',
                    distribution: 'Direct APK + GitHub Releases + Expo EAS OTA (NOT on Google Play Store)',
                    guest_mode: 'Continue as Guest (zero signup required)',
                    download_url: 'https://pockit-backend-eppq.onrender.com/download',
                    releases_url: 'https://github.com/Swapnil-360/pockit-student-finance/releases/latest',
                    repo_url: 'https://github.com/Swapnil-360/pockit-student-finance',
                    website_url: 'https://pockit-backend-eppq.onrender.com/',
                    api_docs_url: 'https://pockit-backend-eppq.onrender.com/docs',
                    admin_url: 'https://pockit.mrswapnil.me',
                    privacy_url: 'https://pockit-backend-eppq.onrender.com/privacy',
                    ml_metrics: '24-feature GradientBoostingClassifier, n=200 survey, 0.9034 OOF ROC-AUC, 0.9473 PR-AUC, 90.2% At-Risk Recall at t=0.40'
                }
            },
            {
                name: 'Md. Asif Ali',
                label: 'Person',
                slug: 'md_asif_ali',
                properties: {
                    affiliation: 'BUBT CSE (Intake 51/2)',
                    role: 'Teammate on POCKIT (Pocket Kit) & CurricuRAG / Smart Classroom'
                }
            },
            {
                name: 'Md. Jahidul Kamal Islam',
                label: 'Person',
                slug: 'md_jahidul_kamal_islam',
                properties: {
                    affiliation: 'BUBT CSE (Intake 51/2)',
                    role: 'Teammate on POCKIT (Pocket Kit) & CurricuRAG / Smart Classroom'
                }
            },
            {
                name: 'Expo React Native',
                label: 'Technology',
                slug: 'expo_react_native',
                properties: {
                    version: 'React Native 0.88 + TypeScript',
                    usage: 'POCKIT mobile-app/ (EN/বাংলা, Guest Mode, Offline Write Queue, PIN/Biometric)'
                }
            },
            {
                name: 'FastAPI',
                label: 'Technology',
                slug: 'fastapi',
                properties: {
                    usage: 'POCKIT backend/ (Python FastAPI, 55+ REST endpoints, GradientBoostingClassifier, gemini_advisor.py)'
                }
            }
        ];

        for (const node of nodes) {
            const saved = await upsertNode(node);
            console.log(`  ✓ Graph Node [${saved.label}]: ${saved.name} (${saved.slug})`);
        }

        const edges = [
            {
                source_slug: 'swapnil',
                target_slug: 'pockit',
                relation: 'CREATED',
                weight: 1.0,
                context: 'Creator of POCKIT (Pocket Kit) alongside BUBT CSE Intake 51/2 teammates'
            },
            {
                source_slug: 'md_asif_ali',
                target_slug: 'pockit',
                relation: 'COLLABORATES_WITH',
                weight: 0.9,
                context: 'BUBT CSE Intake 51/2 teammate who built POCKIT with Swapnil'
            },
            {
                source_slug: 'md_jahidul_kamal_islam',
                target_slug: 'pockit',
                relation: 'COLLABORATES_WITH',
                weight: 0.9,
                context: 'BUBT CSE Intake 51/2 teammate who built POCKIT with Swapnil'
            },
            {
                source_slug: 'pockit',
                target_slug: 'expo_react_native',
                relation: 'USES',
                weight: 1.0,
                context: 'Mobile app built with Expo (React Native 0.88 + TypeScript)'
            },
            {
                source_slug: 'pockit',
                target_slug: 'fastapi',
                relation: 'USES',
                weight: 1.0,
                context: 'Backend & ML engine built with Python FastAPI (55+ REST endpoints)'
            },
            {
                source_slug: 'pockit',
                target_slug: 'supabase',
                relation: 'USES',
                weight: 1.0,
                context: 'Primary PostgreSQL database for POCKIT (+ SQLite local mirror)'
            }
        ];

        for (const edge of edges) {
            const saved = await upsertEdge(edge);
            console.log(`  ✓ Graph Edge: ${saved.source_slug} -[${saved.relation}]-> ${saved.target_slug}`);
        }
    } catch (e) {
        console.warn('⚠️ Memory Graph seed warning:', e.message);
    }

    console.log('🎉 POCKIT knowledge seeding complete.');
}

main().catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
});
