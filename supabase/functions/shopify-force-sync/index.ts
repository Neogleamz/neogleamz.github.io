import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { crypto } from "https://deno.land/std@0.168.0/crypto/mod.ts";
import { encode as base64Encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";

// --- CORS ALLOWLIST (BEGIN) ---
// Byte-identical copy in shopify-webhook/index.ts and shopify-force-sync/index.ts:
// tests/edge-function-security.test.js compares the two blocks and evaluates this one, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: any` annotations.
// An allowed origin is echoed exactly; any other or missing origin gets NO allow-origin header
// (never a wildcard). Server-to-server callers (Shopify, the force-sync proxy call, scripts) send no
// Origin header, so CORS does not apply to them.
const CORS_ALLOWED_ORIGINS: string[] = [
    'https://neogleamz.github.io',
    'http://127.0.0.1:5500',
    'http://localhost:5500'
];

function buildCorsHeaders(originHeader: any) {
    const headers: any = {
        'Vary': 'Origin',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
    };
    if (typeof originHeader === 'string' && CORS_ALLOWED_ORIGINS.indexOf(originHeader) !== -1) {
        headers['Access-Control-Allow-Origin'] = originHeader;
    }
    return headers;
}
// --- CORS ALLOWLIST (END) ---

// --- ERROR REPLY (BEGIN) ---
// Byte-identical copy in shopify-webhook/index.ts and shopify-force-sync/index.ts:
// tests/edge-function-security.test.js compares the two blocks and evaluates this one, so keep it
// self-contained: no imports, no outer variables (the platform crypto is reached as globalThis.crypto),
// and only `: string` / `: any` annotations.
// Every reply is JSON with the per-request CORS headers. A server fault answers with one fixed sentence
// plus a short reference code; the full detail is logged server-side under the same code and is never
// returned to the caller.
const SERVER_FAULT_MESSAGE = 'The request could not be completed. Please try again, or report this reference code.';

function replyHeaders(corsHeaders: any) {
    return { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
}

function buildErrorRef() {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    return 'REF-' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function serverFaultBody(ref: string) {
    return { error: `${SERVER_FAULT_MESSAGE} (ref ${ref})`, ref };
}
// --- ERROR REPLY (END) ---

// --- FORCE SYNC INPUT (BEGIN) ---
// tests/edge-function-security.test.js extracts and evaluates this exact block, so keep it
// self-contained: no imports, no outer variables, and only `: string` / `: any` annotations.
const ORDER_NUMBER_MAX_LENGTH = 40;
const ORDER_NUMBER_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * The order number as clean text ("#1001", " 1001 " and 1001 all become "1001"), or null when it is
 * missing, not text or a positive whole number, longer than 40 characters, or has any other character.
 * The value is converted to text before any string method is used on it.
 */
function normalizeOrderNumber(value: any) {
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value) || value <= 0) return null;
    } else if (typeof value !== 'string') {
        return null;
    }
    const text = String(value).trim().replace(/^#/, '').trim();
    if (text === '' || text.length > ORDER_NUMBER_MAX_LENGTH) return null;
    return ORDER_NUMBER_PATTERN.test(text) ? text : null;
}

/** A follow-on catalog page is fetched only from https on the configured shop's admin API path. */
function isShopifyAdminPageUrl(candidate: any, shopDomain: string) {
    if (typeof candidate !== 'string' || candidate === '' || typeof shopDomain !== 'string') return false;
    try {
        const url = new URL(candidate);
        return url.protocol === 'https:'
            && url.username === ''
            && url.password === ''
            && url.host === shopDomain.toLowerCase()
            && url.pathname.indexOf('/admin/api/') === 0;
    } catch {
        return false;
    }
}
// --- FORCE SYNC INPUT (END) ---

async function generateHmac(bodyStr: string, secret: string) {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(bodyStr));
    return base64Encode(new Uint8Array(signature));
}

serve(async (req) => {
    const corsHeaders = buildCorsHeaders(req.headers.get('origin'));
    if (req.method === 'OPTIONS') {
        if (!corsHeaders['Access-Control-Allow-Origin']) {
            return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: replyHeaders(corsHeaders) });
        }
        return new Response(null, { status: 204, headers: replyHeaders(corsHeaders) });
    }
    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: replyHeaders(corsHeaders)
        });
    }

    try {
        // Order of checks: bearer token, user, admin role, then the request body, then the Shopify
        // configuration, then the work. The Supabase settings are needed to look the user up, so they are
        // checked first; a missing setting is a server fault answered with the fixed sentence (the detail
        // is logged only).
        const authHeader = req.headers.get('authorization') || '';
        const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!jwt) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Missing bearer token' }), {
                status: 401,
                headers: replyHeaders(corsHeaders)
            });
        }
        const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || Deno.env.get('VITE_SUPABASE_URL');
        const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
            throw new Error("Missing Supabase credentials in Edge Function environment.");
        }

        // Admin JWT authorization gate — prevent non-admin app users from invoking Shopify sync
        const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
        const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
        if (userErr || !userData?.user) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Invalid session token' }), {
                status: 401,
                headers: replyHeaders(corsHeaders)
            });
        }
        const { data: profile, error: profErr } = await supabaseAdmin
            .from('user_profiles')
            .select('role')
            .eq('user_id', userData.user.id)
            .single();
        if (profErr || profile?.role !== 'admin') {
            return new Response(JSON.stringify({ error: 'Forbidden: Admin role required' }), {
                status: 403,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Request body: a JSON object asking for either the catalog sync (exactly true) or one order.
        let body: any = null;
        try {
            body = await req.json();
        } catch {
            return new Response(JSON.stringify({ error: 'Bad request: body must be a JSON object' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
            return new Response(JSON.stringify({ error: 'Bad request: body must be a JSON object' }), {
                status: 400,
                headers: replyHeaders(corsHeaders)
            });
        }
        const syncCatalog = body.sync_catalog === true;
        let cleanOrderId = '';
        if (!syncCatalog) {
            if (body.order_id === undefined || body.order_id === null || body.order_id === '') {
                return new Response(JSON.stringify({ error: 'Bad request: missing order number' }), {
                    status: 400,
                    headers: replyHeaders(corsHeaders)
                });
            }
            // FORCE SYNC INPUT block: converted to text first, then trimmed, length and character checked.
            const normalizedOrderId = normalizeOrderNumber(body.order_id);
            if (normalizedOrderId === null) {
                return new Response(JSON.stringify({ error: 'Bad request: invalid order number' }), {
                    status: 400,
                    headers: replyHeaders(corsHeaders)
                });
            }
            cleanOrderId = normalizedOrderId;
        }

        const SHOPIFY_CLIENT_ID = Deno.env.get('SHOPIFY_CLIENT_ID');
        const SHOPIFY_CLIENT_SECRET = Deno.env.get('SHOPIFY_CLIENT_SECRET');
        const SHOPIFY_WEBHOOK_SECRET = Deno.env.get('SHOPIFY_WEBHOOK_SECRET');
        const SHOPIFY_DOMAIN = Deno.env.get('SHOPIFY_DOMAIN') || 'neogleamz.myshopify.com';

        if (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
            throw new Error("Missing Shopify credentials in Edge Function environment.");
        }
        if (!syncCatalog && !SHOPIFY_WEBHOOK_SECRET) {
            throw new Error("Missing SHOPIFY_WEBHOOK_SECRET in Edge Function environment.");
        }

        // Authenticate with Shopify
        console.log(`[SHOPIFY SYNC] Authenticating with Shopify...`);
        const authRes = await fetch(`https://${SHOPIFY_DOMAIN}/admin/oauth/access_token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_id: SHOPIFY_CLIENT_ID,
                client_secret: SHOPIFY_CLIENT_SECRET,
                grant_type: 'client_credentials'
            })
        });
        if (!authRes.ok) {
            throw new Error(`Shopify token request failed: HTTP ${authRes.status}`);
        }
        const authData = await authRes.json();
        if (!authData.access_token) {
            throw new Error("Failed to generate Shopify access token.");
        }

        const token = authData.access_token;

        if (syncCatalog) {
            // Pull all variants/products from Shopify catalog and upsert into storefront_aliases
            if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
                throw new Error("Missing Supabase credentials in Edge Function environment.");
            }
            const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
            
            // Fetch all existing storefront_aliases to preserve manual/previously defined mappings
            const { data: existingAliases } = await supabase
                .from('storefront_aliases')
                .select('product_sku, recipe_item_uuid, is_primary');
            
            const existingMap = new Map();
            if (existingAliases) {
                existingAliases.forEach((row: any) => {
                    existingMap.set(row.product_sku, {
                        recipe_item_uuid: row.recipe_item_uuid,
                        is_primary: !!row.is_primary
                    });
                });
            }

            let importedCount = 0;
            let matchedCount = 0;
            let nextPageUrl = `https://${SHOPIFY_DOMAIN}/admin/api/2024-01/products.json?limit=250`;
            let pageCount = 0;

            while (nextPageUrl && pageCount < 10) {
                console.log(`[SHOPIFY CATALOG SYNC] Fetching: ${nextPageUrl}`);
                const productsRes = await fetch(nextPageUrl, {
                    headers: { 'X-Shopify-Access-Token': token }
                });
                if (!productsRes.ok) {
                    throw new Error(`Failed to fetch products from Shopify: ${productsRes.statusText}`);
                }
                const productsData = await productsRes.json();
                const products = productsData.products || [];
                
                const upsertRows: any[] = [];
                
                for (const product of products) {
                    for (const variant of (product.variants || [])) {
                        const sku = (variant.sku || "").trim();
                        const barcode = String(variant.barcode || "").trim();
                        
                        if (sku) {
                            const variantTitle = (variant.title && variant.title !== "Default Title") ? ` - ${variant.title}` : "";
                            const fullTitle = `${product.title}${variantTitle}`.trim();
                            
                            const existingSkuEntry = existingMap.get(sku);
                            const existingTitleEntry = fullTitle ? existingMap.get(fullTitle) : null;
                            let existingRecipe = (existingSkuEntry && existingSkuEntry.recipe_item_uuid)
                                || (existingTitleEntry && existingTitleEntry.recipe_item_uuid)
                                || null;
                            const existingPrimary = (existingSkuEntry && existingSkuEntry.is_primary)
                                || (existingTitleEntry && existingTitleEntry.is_primary)
                                || false;

                            const targetSku = sku;
                            upsertRows.push({
                                product_sku: fullTitle || targetSku,
                                recipe_item_uuid: existingRecipe,
                                barcode_value: barcode || null,
                                is_shopify_synced: true,
                                platform: 'Shopify Webhook', // Match standard webhook platform value
                                is_primary: existingPrimary, // Preserve primary state
                                shopify_sku: sku
                            });
                            
                            importedCount++;
                            if (existingRecipe) matchedCount++;
                        }
                    }
                }
                
                if (upsertRows.length > 0) {
                    const { error: upsertErr } = await supabase
                        .from('storefront_aliases')
                        .upsert(upsertRows, { onConflict: 'shopify_sku' });
                    if (upsertErr) throw upsertErr;
                }
                
                // Pagination Link Header parsing: a follow-on page is fetched (with the shop access token)
                // only when its link points at the configured shop's admin API host.
                const linkHeader = productsRes.headers.get('Link');
                nextPageUrl = "";
                if (linkHeader) {
                    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
                    if (nextMatch && nextMatch[1]) {
                        if (isShopifyAdminPageUrl(nextMatch[1], SHOPIFY_DOMAIN)) {
                            nextPageUrl = nextMatch[1];
                        } else {
                            console.warn('[SHOPIFY CATALOG SYNC] Next-page link is not on the shop admin API host; pagination stopped.');
                        }
                    }
                }
                pageCount++;
            }

            return new Response(JSON.stringify({
                success: true,
                message: `Successfully synced Shopify catalog.`,
                importedCount,
                matchedCount
            }), {
                status: 200,
                headers: replyHeaders(corsHeaders)
            });
        }

        // Default: sync specific order (cleanOrderId was checked above, before any outbound request).
        // Repeated here so the type checker knows the secret is set (the early check already refused a missing one).
        if (!SHOPIFY_WEBHOOK_SECRET) {
            throw new Error("Missing SHOPIFY_WEBHOOK_SECRET in Edge Function environment.");
        }

        console.log(`[FORCE SYNC] Fetching ID for order: #${cleanOrderId}`);
        const listRes = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders.json?status=any&name=${encodeURIComponent(cleanOrderId)}`, {
            headers: { 'X-Shopify-Access-Token': token }
        });
        if (!listRes.ok) {
            throw new Error(`Shopify order search failed: HTTP ${listRes.status}`);
        }
        const listData = await listRes.json();

        if (!listData || !Array.isArray(listData.orders) || listData.orders.length === 0) {
            return new Response(JSON.stringify({ error: `Order #${cleanOrderId} not found in Shopify.` }), { status: 404, headers: replyHeaders(corsHeaders) });
        }

        const internalOrderId = listData.orders[0].id;

        console.log(`[FORCE SYNC] Fetching payload for internal ID: ${internalOrderId}`);
        const orderRes = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders/${internalOrderId}.json`, {
            headers: { 'X-Shopify-Access-Token': token }
        });
        if (!orderRes.ok) {
            throw new Error(`Shopify order read failed: HTTP ${orderRes.status}`);
        }
        const orderData = await orderRes.json();
        if (!orderData || typeof orderData.order !== 'object' || orderData.order === null) {
            throw new Error('Shopify order read returned no order object.');
        }
        const rawPayload = JSON.stringify(orderData.order);

        console.log(`[FORCE SYNC] Generating HMAC signature...`);
        const hmac = await generateHmac(rawPayload, SHOPIFY_WEBHOOK_SECRET);

        console.log(`[FORCE SYNC] Proxying payload to native shopify-webhook Edge Function...`);
        const webhookUrl = `${SUPABASE_URL}/functions/v1/shopify-webhook`;
        
        const deterministicEventId = `force-sync-${internalOrderId}-${orderData.order?.updated_at || Date.now()}`;
        const proxyRes = await fetch(webhookUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-shopify-topic': 'orders/updated',
                'x-shopify-webhook-id': deterministicEventId,
                'x-shopify-hmac-sha256': hmac
            },
            body: rawPayload
        });

        const proxyText = await proxyRes.text();
        
        if (!proxyRes.ok) {
            throw new Error(`Webhook engine rejected payload: HTTP ${proxyRes.status} - ${proxyText}`);
        }

        // The webhook reply is logged only; the caller gets a fixed success message.
        console.log(`[FORCE SYNC] Success: ${proxyText}`);
        return new Response(JSON.stringify({ success: true, message: `Successfully synced order #${cleanOrderId}` }), {
            status: 200,
            headers: replyHeaders(corsHeaders)
        });

    } catch (err: any) {
        const ref = buildErrorRef();
        console.error(`[FORCE SYNC ERROR] ${ref}`, err);
        return new Response(JSON.stringify(serverFaultBody(ref)), { status: 500, headers: replyHeaders(corsHeaders) });
    }
});
