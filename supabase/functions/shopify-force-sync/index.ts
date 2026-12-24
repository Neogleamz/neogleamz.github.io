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
            return new Response('Forbidden', { status: 403, headers: corsHeaders });
        }
        return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }

    try {
        const body = await req.json().catch(() => ({}));
        const { order_id, sync_catalog } = body;

        const SHOPIFY_CLIENT_ID = Deno.env.get('SHOPIFY_CLIENT_ID');
        const SHOPIFY_CLIENT_SECRET = Deno.env.get('SHOPIFY_CLIENT_SECRET');
        const SHOPIFY_WEBHOOK_SECRET = Deno.env.get('SHOPIFY_WEBHOOK_SECRET');
        const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || Deno.env.get('VITE_SUPABASE_URL');
        const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        const SHOPIFY_DOMAIN = Deno.env.get('SHOPIFY_DOMAIN') || 'neogleamz.myshopify.com';

        if (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
            throw new Error("Missing Shopify credentials in Edge Function environment.");
        }
        if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
            throw new Error("Missing Supabase credentials in Edge Function environment.");
        }

        // Admin JWT authorization gate — prevent non-admin app users from invoking Shopify sync
        const authHeader = req.headers.get('authorization') || '';
        const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!jwt) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Missing bearer token' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }
        const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
        const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
        if (userErr || !userData?.user) {
            return new Response(JSON.stringify({ error: 'Unauthorized: Invalid session token' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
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
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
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
        
        const authData = await authRes.json();
        if (!authData.access_token) {
            throw new Error("Failed to generate Shopify access token.");
        }

        const token = authData.access_token;

        if (sync_catalog) {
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
                
                // Pagination Link Header parsing
                const linkHeader = productsRes.headers.get('Link');
                nextPageUrl = "";
                if (linkHeader) {
                    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
                    if (nextMatch && nextMatch[1]) {
                        nextPageUrl = nextMatch[1];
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
                headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
            });
        }

        // Default: sync specific order
        if (!order_id) throw new Error("Missing order_id or sync_catalog parameter.");
        if (!SHOPIFY_WEBHOOK_SECRET) {
            throw new Error("Missing SHOPIFY_WEBHOOK_SECRET in Edge Function environment.");
        }

        console.log(`[FORCE SYNC] Fetching ID for order: #${order_id.replace('#', '')}`);
        const cleanOrderId = order_id.toString().replace('#', '').trim();
        const listRes = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders.json?status=any&name=${encodeURIComponent(cleanOrderId)}`, {
            headers: { 'X-Shopify-Access-Token': token }
        });
        const listData = await listRes.json();
        
        if (!listData.orders || listData.orders.length === 0) {
            return new Response(JSON.stringify({ error: `Order #${cleanOrderId} not found in Shopify.` }), { status: 404, headers: corsHeaders });
        }

        const internalOrderId = listData.orders[0].id;
        
        console.log(`[FORCE SYNC] Fetching payload for internal ID: ${internalOrderId}`);
        const orderRes = await fetch(`https://${SHOPIFY_DOMAIN}/admin/api/2024-01/orders/${internalOrderId}.json`, {
            headers: { 'X-Shopify-Access-Token': token }
        });
        const orderData = await orderRes.json();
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

        console.log(`[FORCE SYNC] Success: ${proxyText}`);
        return new Response(JSON.stringify({ success: true, message: `Successfully synced order #${cleanOrderId}`, details: proxyText }), { 
            status: 200, 
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
        });

    } catch (err: any) {
        console.error("[FORCE SYNC ERROR]", err);
        return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
    }
});
