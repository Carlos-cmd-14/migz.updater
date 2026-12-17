const allowedOrigins = new Set([
  "https://carlos-cmd-14.github.io",
  "http://localhost:8000",
]);
const encoder = new TextEncoder();

function jsonResponse(body: unknown, status: number, headers: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...Object.fromEntries(new Headers(headers)),
      "Content-Type": "application/json",
    },
  });
}

function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

async function sameSecret(actual: string, expected: string) {
  const [actualHash, expectedHash] = await Promise.all([
    sha256(actual),
    sha256(expected),
  ]);
  let difference = 0;
  for (let index = 0; index < actualHash.length; index += 1) {
    difference |= actualHash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  }
  return difference === 0;
}

function getClientAddress(request: Request) {
  return request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
}

async function supabaseRequest(path: string, init: RequestInit = {}) {
  const projectUrl = requiredEnv("SUPABASE_URL");
  const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(`${projectUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...Object.fromEntries(new Headers(init.headers)),
    },
  });

  const responseText = await response.text();
  if (!response.ok) {
    console.error("Supabase request failed", response.status, responseText);
    throw new Error("The journal database request failed.");
  }

  return responseText ? JSON.parse(responseText) : null;
}

function isJournalRole(role: unknown): role is "owner" | "geia" {
  return role === "owner" || role === "geia";
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (origin && !allowedOrigins.has(origin)) {
    return jsonResponse({ error: "This site is not allowed to use the journal." }, 403, {});
  }

  const corsHeaders: HeadersInit = {
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };

  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Only POST requests are supported." }, 405, corsHeaders);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "The request body must be valid JSON." }, 400, corsHeaders);
  }

  const action = payload.action;
  const passphrase = payload.passphrase;
  if (action !== "list" && action !== "save") {
    return jsonResponse({ error: "That journal action is not supported." }, 400, corsHeaders);
  }
  if (typeof passphrase !== "string" || passphrase.length === 0 || passphrase.length > 1024) {
    return jsonResponse({ error: "Enter the journal password." }, 400, corsHeaders);
  }

  const configuredPassphrase = Deno.env.get("JOURNAL_PASSPHRASE");
  if (!configuredPassphrase) {
    return jsonResponse({ error: "The journal password has not been set up yet." }, 503, corsHeaders);
  }
  if (configuredPassphrase.length < 16) {
    return jsonResponse({ error: "Set a journal password that is at least 16 characters long." }, 503, corsHeaders);
  }

  try {
    const matches = await sameSecret(passphrase, configuredPassphrase);
    const clientHash = await sha256(await getClientAddress(request));
    const rateLimitRows = await supabaseRequest("rpc/record_journal_passphrase_attempt", {
      method: "POST",
      body: JSON.stringify({
        p_client_hash: clientHash,
        p_success: matches,
      }),
    });
    const rateLimit = Array.isArray(rateLimitRows) ? rateLimitRows[0] : null;
    if (!rateLimit) {
      throw new Error("The journal password rate limit could not be checked.");
    }
    if (rateLimit.blocked) {
      return jsonResponse(
        { error: "Too many tries. Wait 15 minutes before trying again." },
        429,
        corsHeaders,
      );
    }
    if (!matches) {
      return jsonResponse({ error: "That password didn't work." }, 401, corsHeaders);
    }

    const role = payload.authorRole;
    if (!isJournalRole(role)) {
      return jsonResponse({ error: "Choose a valid journal name." }, 400, corsHeaders);
    }

    if (action === "list") {
      const params = new URLSearchParams({
        select: "id,author_role,entry_date,body,created_at",
        author_role: `eq.${role}`,
        order: "entry_date.desc,created_at.desc",
      });
      const entries = await supabaseRequest(`daily_entries?${params}`);
      return jsonResponse({ entries }, 200, corsHeaders);
    }

    const entryDate = payload.entryDate;
    const body = typeof payload.body === "string" ? payload.body.trim() : "";
    const date = typeof entryDate === "string"
      ? new Date(`${entryDate}T00:00:00Z`)
      : null;
    if (
      typeof entryDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entryDate) ||
      !date ||
      Number.isNaN(date.valueOf()) ||
      date.toISOString().slice(0, 10) !== entryDate
    ) {
      return jsonResponse({ error: "Choose a valid date for the note." }, 400, corsHeaders);
    }
    if (body.length === 0 || body.length > 2000) {
      return jsonResponse({ error: "Write a note between 1 and 2000 characters." }, 400, corsHeaders);
    }

    const owners = await supabaseRequest(
      "journal_members?select=user_id&journal_role=eq.owner",
    );
    if (!Array.isArray(owners) || owners.length !== 1) {
      throw new Error("The journal owner is not configured.");
    }

    const savedEntries = await supabaseRequest("daily_entries", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        author_id: owners[0].user_id,
        author_role: role,
        entry_date: entryDate,
        body,
      }),
    });
    return jsonResponse({ entry: savedEntries[0] }, 201, corsHeaders);
  } catch (error) {
    console.error("Journal request failed", error);
    return jsonResponse({ error: "I couldn't open or save the journal right now." }, 500, corsHeaders);
  }
});
