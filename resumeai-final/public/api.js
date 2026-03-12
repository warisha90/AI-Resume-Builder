// public/api.js — ResumeAI Frontend API Client
// Security: Access token stored in JS memory only. Refresh token in httpOnly cookie only.
// ZERO localStorage. ZERO sessionStorage. Safe to deploy.

// ─── Change this to your deployed backend URL in production ───────
const API_BASE = window.location.origin + '/api';
// Example for separate backend: const API_BASE = 'https://resumeai-api.railway.app/api';

// ─── In-memory only — cleared on tab close ────────────────────────
let _accessToken     = null;
let _currentUser     = null;
let _resumeDataStore = null;

// ─── Global namespace ─────────────────────────────────────────────
window.ResumeAI = {
  get session()        { return _currentUser; },
  setResumeData(data)  { _resumeDataStore = data; },
  getResumeData()      { return _resumeDataStore; },
};

// ═══════════════════════════════════════════════════════════════════
//  CORE FETCH
// ═══════════════════════════════════════════════════════════════════
async function _request(endpoint, options = {}) {
  const url     = `${API_BASE}${endpoint}`;
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (_accessToken) headers['Authorization'] = `Bearer ${_accessToken}`;

  try {
    const res  = await fetch(url, { ...options, headers, credentials: 'include' });
    const data = await res.json();

    // Auto-refresh on expired token
    if (res.status === 401 && data.code === 'INVALID_TOKEN' && !options._retry) {
      const ok = await _doRefresh();
      if (ok) return _request(endpoint, { ...options, _retry: true });
      _accessToken = null; _currentUser = null;
      if (typeof updateAuthUI === 'function') updateAuthUI();
      return { success: false, error: 'Session expired. Please log in again.', code: 'SESSION_EXPIRED' };
    }
    return data;
  } catch (err) {
    return { success: false, error: 'Network error. Check your connection.', code: 'NETWORK_ERROR' };
  }
}

// ─── Refresh access token using httpOnly cookie ───────────────────
async function _doRefresh() {
  try {
    const res  = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    const data = await res.json();
    if (data.success && data.accessToken) {
      _accessToken  = data.accessToken;
      _currentUser  = data.user || _currentUser;
      return true;
    }
    return false;
  } catch { return false; }
}

// ═══════════════════════════════════════════════════════════════════
//  AUTH
// ═══════════════════════════════════════════════════════════════════
async function apiLogin(email, password) {
  const data = await _request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  if (data.success && data.accessToken) { _accessToken = data.accessToken; _currentUser = data.user; }
  return data;
}

async function apiSignup(name, email, password) {
  const data = await _request('/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password }) });
  if (data.success && data.accessToken) { _accessToken = data.accessToken; _currentUser = data.user; }
  return data;
}

async function apiLogout() {
  const data = await _request('/auth/logout', { method: 'POST' });
  _accessToken = null; _currentUser = null; _resumeDataStore = null;
  return data;
}

async function apiGetMe() { return _request('/auth/me'); }

// ═══════════════════════════════════════════════════════════════════
//  REVIEWS
// ═══════════════════════════════════════════════════════════════════
async function apiGetReviews()                              { return _request('/reviews'); }
async function apiSubmitReview({ rating, name, role, tpl, text }) {
  return _request('/reviews', { method: 'POST', body: JSON.stringify({ rating, name, role, tpl, text }) });
}
async function apiDeleteReview(id)                         { return _request(`/reviews/${id}`, { method: 'DELETE' }); }

// ═══════════════════════════════════════════════════════════════════
//  RESUMES
// ═══════════════════════════════════════════════════════════════════
async function apiGetResumes()    { return _request('/resumes'); }
async function apiGetResume(id)   { return _request(`/resumes/${id}`); }

// Latest resume — returns { success, data, resumeId, savedAt }
async function apiGetLatestResume() { return _request('/resumes/user/latest'); }

async function apiSaveResume(resumeData) {
  const fname = resumeData?.fname || 'My';
  const lname = resumeData?.lname || 'Resume';
  const title = `${fname} ${lname}${resumeData?.ptitle ? ' — ' + resumeData.ptitle : ''}`;
  return _request('/resumes', {
    method: 'POST',
    body: JSON.stringify({ title, template: resumeData?.template || 'modern', resume_data: resumeData }),
  });
}

async function apiUpdateResume(id, updates) {
  return _request(`/resumes/${id}`, { method: 'PUT', body: JSON.stringify(updates) });
}

async function apiDeleteResume(id) { return _request(`/resumes/${id}`, { method: 'DELETE' }); }

async function apiGetResumeCount() {
  const data = await _request('/resumes/stats/count');
  return data.success ? (data.count || 0) : 0;
}

async function apiIncrementResumeCount() {
  return _request('/resumes/stats/increment', { method: 'POST' });
}

// ═══════════════════════════════════════════════════════════════════
//  AUTO SESSION RESTORE on every page load
//  Uses the httpOnly cookie — no localStorage needed
// ═══════════════════════════════════════════════════════════════════
window.addEventListener('DOMContentLoaded', async () => {
  await _doRefresh(); // silently restores session from cookie
  if (typeof updateAuthUI === 'function') updateAuthUI();
});
