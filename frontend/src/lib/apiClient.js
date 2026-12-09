/**
 * The single place the frontend imports `fetch`. Pages and hooks
 * receive the singleton instance and call typed methods on it; tests
 * substitute a fake.
 *
 * Session cookies — not Bearer tokens. All API calls use
 * `credentials: 'include'`.
 *
 * @typedef {import('../../../shared/types.js').ScanResult} ScanResult
 * @typedef {import('../../../shared/types.js').Problem} Problem
 */

const GOOGLE_LOGIN_UNAVAILABLE = 'Google sign-in is not available until Phase 3'

export class ApiClient {
  /**
   * @param {object} [opts]
   * @param {string} [opts.baseUrl]
   * @param {typeof fetch} [opts.fetchImpl]
   */
  constructor({ baseUrl = '', fetchImpl } = {}) {
    this.baseUrl = baseUrl
    // `window.fetch` must be invoked with `window` as its receiver, otherwise
    // browsers throw "Illegal invocation". Binding here keeps callers free to
    // do `this.fetchImpl(...)` without worrying about the receiver.
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis)
  }

  /**
   * @param {string} path
   * @param {RequestInit} [init]
   */
  async _request(path, init = {}) {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      credentials: 'include',
      ...init,
      headers: {
        ...(init.headers || {}),
      },
    })

    if (!res.ok) {
      let message = `HTTP ${res.status}: ${res.statusText}`
      let code
      let storageRef
      let installUrl
      try {
        const body = await res.json()
        if (body?.error) {
          message = body.error
        }
        if (body?.code) {
          code = body.code
        }
        if (body?.storageRef) {
          storageRef = body.storageRef
        }
        if (body?.installUrl) {
          installUrl = body.installUrl
        }
      } catch {
        // Non-JSON error bodies fall back to status text.
      }
      const err = new Error(message)
      err.status = res.status
      if (code) err.code = code
      if (storageRef) err.storageRef = storageRef
      if (installUrl) err.installUrl = installUrl
      throw err
    }

    return res.json()
  }

  /** Full-page redirect to GitHub OAuth. */
  githubLogin() {
    if (typeof globalThis.location === 'undefined') {
      return
    }
    globalThis.location.href = `${this.baseUrl}/api/auth/github`
  }

  /** Phase 3 stub — Google sign-in is not wired in Phase 2. */
  googleLogin() {
    throw new Error(GOOGLE_LOGIN_UNAVAILABLE)
  }

  /** @returns {Promise<{ authenticated: boolean, user: object | null }>} */
  getAuthStatus() {
    return this._request('/api/auth/status')
  }

  /** @returns {Promise<object>} */
  getUser() {
    return this._request('/api/auth/user')
  }

  /** @returns {Promise<{ success: boolean }>} */
  logout() {
    return this._request('/api/auth/logout', { method: 'POST' })
  }

  /**
   * @param {'github' | 'google'} provider
   * @returns {Promise<{ provider: string, storages: object[] }>}
   */
  listStorages(provider) {
    return this._request(
      `/api/auth/storages?provider=${encodeURIComponent(provider)}`,
    )
  }

  /**
   * Discover existing Vizably account stores (manifest-based).
   * @param {'github' | 'google'} provider
   * @returns {Promise<{
   *   provider: string,
   *   stores: Array<{ storageRef: object, validation: object }>,
   *   source: string | null,
   * }>}
   */
  discoverStorages(provider) {
    return this._request(
      `/api/auth/storage/discover?provider=${encodeURIComponent(provider)}`,
    )
  }

  /**
   * Create a private empty GitHub repository for storage onboarding.
   * Omit `name` to use the next default (`viz_scans`, then `viz_scans-2`, …).
   * @param {string} [name] repository name (not owner/name)
   * @returns {Promise<{
   *   provider: string,
   *   storageRef: object,
   *   needsInstall: boolean,
   *   installUrl: string | null,
   * }>}
   */
  createStorage(name) {
    return this._request('/api/auth/storage/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        name ? { provider: 'github', name } : { provider: 'github' },
      ),
    })
  }

  /**
   * @param {'github' | 'google'} provider
   * @param {object} storageRef
   * @returns {Promise<object>}
   */
  validateStorage(provider, storageRef) {
    return this._request('/api/auth/storage/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, storageRef }),
    })
  }

  /**
   * @param {'github' | 'google'} provider
   * @param {object} storageRef
   * @param {'load' | 'init'} action
   * @returns {Promise<object>}
   */
  setupStorage(provider, storageRef, action) {
    return this._request('/api/auth/storage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, storageRef, action }),
    })
  }

  /**
   * Kick off a scan against `url`.
   * @param {string} url
   * @returns {Promise<ScanResult & { account?: { scanCount: number, scans: object[] } }>}
   */
  runScan(url) {
    return this._request('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
  }

  /**
   * Get already-computed scan results for `url`.
   * @param {string} url
   * @returns {Promise<ScanResult>}
   */
  getScanResults(url) {
    return this._request(`/api/scan-results?url=${encodeURIComponent(url)}`)
  }

  /**
   * List the saved scans held in the user's attached storage.
   *
   * The list is not carried on the session — it grows with every scan and
   * the session has to fit in a cookie — so it is fetched on demand.
   * @returns {Promise<{ scanCount: number, scans: object[] }>}
   */
  listScans() {
    return this._request('/api/scans')
  }

  /**
   * Load a saved historical report by scan id from attached storage.
   * @param {string} scanId
   * @returns {Promise<{ id: string, url: string, scannedAt: string | null, result: ScanResult }>}
   */
  getSavedScan(scanId) {
    return this._request(`/api/scans/${encodeURIComponent(scanId)}`)
  }

  /**
   * Delete one saved scan from attached storage.
   * @param {string} scanId
   * @returns {Promise<{ scanCount: number, scans: object[] }>}
   */
  deleteScan(scanId) {
    return this._request(`/api/scans/${encodeURIComponent(scanId)}`, {
      method: 'DELETE',
    })
  }

  /**
   * Delete the given saved scans in one storage write (keeps the account store).
   * Pass the ids the user actually saw so scans saved elsewhere since are kept.
   * @param {string[]} ids
   * @returns {Promise<{ deletedCount: number, scanCount: number, scans: object[] }>}
   */
  deleteScans(ids) {
    return this._request('/api/scans', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
  }

  /**
   * Look up a single problem by id.
   * @param {string} id
   * @returns {Promise<Problem>}
   */
  getProblem(id) {
    return this._request(`/api/problems/${encodeURIComponent(id)}`)
  }
}

// Default singleton — pages and hooks should import this rather than
// constructing their own instance.
export const apiClient = new ApiClient({ baseUrl: '' })
