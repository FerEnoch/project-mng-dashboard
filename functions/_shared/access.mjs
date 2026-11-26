// Shared helpers for the access API: origin checks, token handling, cookies,
// session lookup and the team membership queries.

import { mailConfigured, sendLoginLink, sendInvitationLink } from './mail.mjs';

export const SESSION_COOKIE = '__Host-board_session';
export const LOGIN_TTL_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_BODY_BYTES = 2048;

export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders
    }
  });
}

// Emails are normalized in JavaScript on purpose: SQLite lower() is ASCII-only.
export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed.normalize('NFC').toLowerCase();
}

// The request origin must match the configured APP_ORIGIN exactly, and a
// browser-supplied Origin header must agree. Host headers are never trusted.
export function isSameOrigin(request, env) {
  const configured = typeof env.APP_ORIGIN === 'string' ? env.APP_ORIGIN : '';
  if (!configured) return false;
  let expected;
  let actual;
  try {
    expected = new URL(configured).origin;
    actual = new URL(request.url).origin;
  } catch {
    return false;
  }
  if (actual !== expected) return false;
  const header = request.headers.get('origin');
  return !header || header === expected;
}

export async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, reason: 'too-large' };
  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (raw.length > maxBytes) return { ok: false, reason: 'too-large' };
  if (raw.trim() === '') return { ok: true, body: {} };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'invalid' };
    return { ok: true, body: parsed };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

export function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const ISSUE_CHALLENGE = `
  INSERT INTO login_challenges (id, user_id, token_hash, issued_at, expires_at, consumed_at, last_issued_at)
  SELECT ?, u.id, ?, ?, ?, NULL, ?
  FROM users u
  WHERE u.email_normalized = ?
    AND u.active = 1
    AND (? OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
           OR EXISTS (SELECT 1 FROM pending_team_invites i WHERE i.email_normalized = u.email_normalized))
    AND NOT EXISTS (SELECT 1 FROM login_challenges c WHERE c.user_id = u.id AND c.last_issued_at > ?)
  ON CONFLICT(user_id) DO UPDATE SET
    id = excluded.id,
    token_hash = excluded.token_hash,
    issued_at = excluded.issued_at,
    expires_at = excluded.expires_at,
    consumed_at = NULL,
    last_issued_at = excluded.last_issued_at
  WHERE login_challenges.last_issued_at <= ?
`;

// All links share the same expiry, recipient cooldown and atomic redemption.
// Provisioning an email never grants a session or membership; the recipient
// has to prove control of the address by redeeming the link. An optional
// `context` ({nombre, mensaje, equipoNombre, invitaPor}) switches the delivery
// to the invitation email; without it the plain login email goes out unchanged.
export async function issueLoginLink(env, { email, bootstrap = false, waitUntil, context }) {
  if (!mailConfigured(env)) return;
  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + LOGIN_TTL_MS).toISOString();
  const cutoff = new Date(now - RESEND_COOLDOWN_MS).toISOString();
  const token = randomToken();
  const challengeId = randomToken(16);
  const [, result] = await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO users (id, email_normalized, display_name, created_at)
      SELECT ?, ?, ?, ?
      WHERE ? OR EXISTS (SELECT 1 FROM pending_team_invites WHERE email_normalized = ?)
      ON CONFLICT(email_normalized) DO NOTHING
    `).bind(randomToken(16), email, email.split('@')[0].slice(0, 100), issuedAt, Number(bootstrap), email),
    env.DB.prepare(ISSUE_CHALLENGE)
      .bind(challengeId, await hashToken(token), issuedAt, expiresAt, issuedAt, email, Number(bootstrap), cutoff, cutoff)
  ]);
  if (result.meta.changes !== 1) return;

  const link = `${appOrigin(env)}/acceso#token=${token}`;
  const delivery = context
    ? sendInvitationLink(env, { to: email, link, idempotencyKey: challengeId, ...context }).catch(() => undefined)
    : sendLoginLink(env, { to: email, link, idempotencyKey: challengeId }).catch(() => undefined);
  if (typeof waitUntil === 'function') waitUntil(delivery);
  else await delivery;
}

export function isTokenFormat(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value);
}

export function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name) continue;
    cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
  }
  return cookies;
}

export function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAgeSeconds}; Secure; HttpOnly; SameSite=Strict`;
}

export function clearedSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}

export function appOrigin(env) {
  return String(env.APP_ORIGIN || '').replace(/\/+$/, '');
}

export async function readSession(request, env) {
  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  const row = await env.DB
    .prepare(
      `SELECT s.id AS session_id, s.user_id, u.display_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.active = 1`
    )
    .bind(await hashToken(token), new Date().toISOString())
    .first();
  return row ?? null;
}

export async function listTeams(env, session) {
  const result = await env.DB
    .prepare(
      `SELECT t.id AS id, t.name AS name, m.role AS role
       FROM memberships m
       JOIN teams t ON t.id = m.team_id
       WHERE m.user_id = ?
       ORDER BY t.name COLLATE NOCASE`
    )
    .bind(session.user_id)
    .all();
  return result.results;
}

export async function findTeam(env, session, teamId) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(teamId || ''))) return null;
  const row = await env.DB
    .prepare(
      `SELECT t.id AS id, t.name AS name, m.role AS role
       FROM teams t
       JOIN memberships m ON m.team_id = t.id
       WHERE t.id = ? AND m.user_id = ?`
    )
    .bind(String(teamId), session.user_id)
    .first();
  return row ?? null;
}
