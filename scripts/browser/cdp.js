// A minimal Chrome DevTools Protocol client over Node's built-in WebSocket.
// One socket to the browser endpoint; page sessions are multiplexed on it ("flat" mode).

/**
 * @typedef {(params: any, sessionId: string | undefined) => void} CdpListener
 */

export class CdpConnection {
  /** @param {WebSocket} socket an open socket */
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    /** @type {Map<number, { resolve: Function, reject: Function, method: string }>} */
    this.pending = new Map();
    /** @type {Map<string, Set<CdpListener>>} */
    this.listeners = new Map();
    /** @type {string | null} why the connection is closed, once it is */
    this.closedReason = null;
    socket.addEventListener('message', (event) => this.onMessage(String(event.data)));
    socket.addEventListener('close', () => this.fail('the connection to Chrome closed'));
    socket.addEventListener('error', () => this.fail('the connection to Chrome failed'));
  }

  /**
   * Open a connection to a DevTools WebSocket endpoint.
   * @param {string} url ws://127.0.0.1:<port>/devtools/browser/<id>
   * @returns {Promise<CdpConnection>}
   */
  static connect(url) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => resolve(new CdpConnection(socket)), { once: true });
      socket.addEventListener(
        'error',
        (event) => reject(new Error(`could not connect to Chrome at ${url}: ${event.message ?? 'socket error'}`)),
        { once: true },
      );
    });
  }

  /**
   * Send one protocol command and wait for its result.
   * @param {string} method e.g. "Page.navigate"
   * @param {object} [params]
   * @param {string} [sessionId] target session; omit for browser-level commands
   * @returns {Promise<any>}
   */
  send(method, params = {}, sessionId) {
    if (this.closedReason) return Promise.reject(new Error(`${method}: ${this.closedReason}`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  /**
   * Listen for a protocol event.
   * @param {string} event e.g. "Page.loadEventFired"
   * @param {CdpListener} listener
   * @returns {() => void} call to stop listening
   */
  on(event, listener) {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  }

  /**
   * Close the socket; every pending and future command rejects with `reason`.
   * @param {string} [reason]
   */
  close(reason = 'the browser was closed') {
    this.fail(reason);
    try {
      this.socket.close();
    } catch {
      // already closed
    }
  }

  fail(reason) {
    if (this.closedReason) return;
    this.closedReason = reason;
    for (const { reject, method } of this.pending.values()) reject(new Error(`${method}: ${reason}`));
    this.pending.clear();
  }

  onMessage(data) {
    const message = JSON.parse(data);
    if (message.id !== undefined) {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result);
      return;
    }
    const set = this.listeners.get(message.method);
    if (!set) return;
    for (const listener of [...set]) listener(message.params, message.sessionId);
  }
}
