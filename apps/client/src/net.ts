import {
  CLOSE_CODES,
  PROTOCOL_VERSION,
  type ChatMessage,
  type ErrorMessage,
  type EventsMessage,
  type InputMessage,
  type LobbyState,
  type MatchEndMessage,
  type MatchStartMessage,
  type PongMessage,
  type ServerMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from "@brr/shared";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "open"
  | "reconnecting"
  | "closed";

export type ClientEvent =
  | { type: "status"; status: ConnectionStatus }
  | { type: "welcome"; message: WelcomeMessage }
  | { type: "lobby"; message: LobbyState }
  | { type: "match_start"; message: MatchStartMessage }
  | { type: "snapshot"; message: SnapshotMessage }
  | { type: "events"; message: EventsMessage }
  | { type: "chat"; message: ChatMessage }
  | { type: "match_end"; message: MatchEndMessage }
  | { type: "match_returned" }
  | { type: "error"; message: ErrorMessage }
  | { type: "close"; code: number; reason: string; willRetry: boolean }
  | { type: "latency"; rttMs: number };

const SESSION_KEY = "brr.sessionToken";
const SESSION_NAME_KEY = "brr.sessionName";
const PING_INTERVAL_MS = 2_000;
const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000];

const NO_RETRY_CODES = new Set<number>([
  1000,
  1001,
  4000,
  4001,
  4002,
  4003,
  4004,
  4005,
  4006,
  4007,
  4008,
  4009,
]);

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export class GameClient {
  private readonly storage: Storage | null;
  private socket: WebSocket | null = null;
  private listener: ((event: ClientEvent) => void) | null = null;
  private name = "";
  private password: string | undefined;
  private sessionToken: string | null;
  private sessionName: string | null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private manualClose = false;
  private fatal = false;
  private pingId = 1;
  private readonly pingSentAt = new Map<number, number>();
  private readonly artificialLatencyMs: number;

  status: ConnectionStatus = "idle";
  playerId: number | null = null;
  lobby: LobbyState | null = null;
  match: MatchStartMessage | null = null;
  latestSnapshot: SnapshotMessage | null = null;
  latencyMs: number | null = null;

  constructor(storage: Storage | null = safeSessionStorage()) {
    this.storage = storage;
    this.sessionToken = storage?.getItem(SESSION_KEY) ?? null;
    this.sessionName = storage?.getItem(SESSION_NAME_KEY) ?? null;

    const lag = Number(new URLSearchParams(window.location.search).get("lag"));
    this.artificialLatencyMs =
      Number.isFinite(lag) && lag > 0 ? Math.min(1_000, Math.round(lag)) : 0;
  }

  onEvent(listener: (event: ClientEvent) => void): void {
    this.listener = listener;
  }

  connect(name: string, password?: string): void {
    this.closeCurrentSocket();
    this.clearReconnectTimer();

    if (
      this.sessionToken &&
      this.sessionName &&
      this.sessionName.toLocaleLowerCase("en-US") !== name.toLocaleLowerCase("en-US")
    ) {
      this.clearSession();
    }

    this.name = name;
    this.password = password && password.length > 0 ? password : undefined;
    this.playerId = null;
    this.lobby = null;
    this.match = null;
    this.latestSnapshot = null;
    this.latencyMs = null;
    this.reconnectAttempt = 0;
    this.manualClose = false;
    this.fatal = false;

    this.openSocket();
  }

  disconnect(): void {
    this.manualClose = true;
    this.fatal = false;
    this.stopPing();
    this.clearReconnectTimer();
    this.closeCurrentSocket();
    this.clearSession();
    this.playerId = null;
    this.lobby = null;
    this.match = null;
    this.latestSnapshot = null;
    this.latencyMs = null;
    this.setStatus("idle");
  }

  setName(name: string): boolean {
    this.name = name;
    this.sessionName = name;
    this.storage?.setItem(SESSION_NAME_KEY, name);
    return this.send({ type: "set_name", name });
  }

  startMatch(): boolean {
    return this.send({ type: "start_match" });
  }

  setBots(count: number): boolean {
    return this.send({ type: "set_bots", count });
  }

  sendInput(input: InputMessage): boolean {
    return this.send(input);
  }

  spectate(targetId: number | null): boolean {
    return this.send({ type: "spectate", targetId });
  }

  chat(text: string): boolean {
    return this.send({ type: "chat", text });
  }

  private openSocket(): void {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/ws`;

    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.handleClose(1006, "Unable to open a WebSocket.", false);
      return;
    }

    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.setStatus("open");
      this.send({
        type: "hello",
        protocol: PROTOCOL_VERSION,
        build: __BUILD_ID__,
        name: this.name,
        ...(this.password ? { password: this.password } : {}),
        ...(this.sessionToken ? { sessionToken: this.sessionToken } : {}),
      });
      this.startPing();
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.handleMessage(event.data);
    };

    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.handleClose(event.code, event.reason, false);
    };

    socket.onerror = () => {
      // A close event follows.
    };
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== "string") return;

    if (this.artificialLatencyMs > 0) {
      window.setTimeout(() => this.handleMessageNow(data), this.artificialLatencyMs);
      return;
    }

    this.handleMessageNow(data);
  }

  private handleMessageNow(data: unknown): void {
    if (typeof data !== "string") return;

    let message: ServerMessage;
    try {
      message = JSON.parse(data) as ServerMessage;
    } catch {
      return;
    }

    switch (message.type) {
      case "welcome":
        this.sessionToken = message.sessionToken;
        this.sessionName = this.name;
        this.storage?.setItem(SESSION_KEY, message.sessionToken);
        this.storage?.setItem(SESSION_NAME_KEY, this.name);
        this.playerId = message.playerId;
        this.lobby = message.lobby;
        this.reconnectAttempt = 0;
        this.fatal = false;
        if (message.match === null) {
          this.match = null;
          this.latestSnapshot = null;
        }
        this.emit({ type: "welcome", message });
        this.emit({ type: "lobby", message: message.lobby });
        break;

      case "lobby_state": {
        const hadMatch = this.match !== null;
        this.lobby = message;
        if (message.matchState === "lobby" && hadMatch) {
          this.match = null;
          this.latestSnapshot = null;
          this.emit({ type: "match_returned" });
        }
        this.emit({ type: "lobby", message });
        break;
      }

      case "match_start":
        this.match = message;
        this.latestSnapshot = null;
        this.emit({ type: "match_start", message });
        break;

      case "snapshot":
        this.latestSnapshot = message;
        this.emit({ type: "snapshot", message });
        break;

      case "events":
        this.emit({ type: "events", message });
        break;

      case "chat":
        this.emit({ type: "chat", message });
        break;

      case "match_end":
        this.emit({ type: "match_end", message });
        break;

      case "error":
        if (message.fatal) {
          this.fatal = true;
          this.clearSession();
        }
        this.emit({ type: "error", message });
        break;

      case "pong":
        this.handlePong(message);
        break;

      default:
        break;
    }
  }

  private handlePong(message: PongMessage): void {
    const sentAt = this.pingSentAt.get(message.id);
    if (sentAt === undefined) return;

    this.pingSentAt.delete(message.id);
    this.latencyMs = Math.max(0, performance.now() - sentAt);
    this.emit({ type: "latency", rttMs: this.latencyMs });
  }

  private startPing(): void {
    this.stopPing();
    this.sendPing();
    this.pingTimer = window.setInterval(() => this.sendPing(), PING_INTERVAL_MS);
  }

  private sendPing(): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;

    const id = this.pingId;
    this.pingId += 1;
    const clientTime = performance.now();
    this.pingSentAt.set(id, clientTime);
    this.send({ type: "ping", id, clientTime });

    if (this.pingSentAt.size > 10) {
      const oldest = this.pingSentAt.keys().next().value;
      if (oldest !== undefined) this.pingSentAt.delete(oldest);
    }
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.pingSentAt.clear();
  }

  private handleClose(code: number, reason: string, fromError: boolean): void {
    this.stopPing();
    this.socket = null;

    const willRetry =
      !this.manualClose &&
      !this.fatal &&
      !fromError &&
      this.playerId !== null &&
      !NO_RETRY_CODES.has(code) &&
      this.reconnectAttempt < RECONNECT_DELAYS_MS.length;

    if (willRetry) {
      const delay = RECONNECT_DELAYS_MS[this.reconnectAttempt] ?? 16_000;
      this.reconnectAttempt += 1;
      this.setStatus("reconnecting");
      this.emit({ type: "close", code, reason, willRetry: true });
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.openSocket();
      }, delay);
      return;
    }

    this.setStatus("closed");
    this.emit({ type: "close", code, reason, willRetry: false });
  }

  private closeCurrentSocket(): void {
    this.stopPing();
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;

    socket.onclose = null;
    socket.onerror = null;
    socket.onmessage = null;
    socket.onopen = null;

    try {
      socket.close(CLOSE_CODES.NORMAL, "leaving");
    } catch {
      // Already closed.
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearSession(): void {
    this.sessionToken = null;
    this.sessionName = null;
    this.storage?.removeItem(SESSION_KEY);
    this.storage?.removeItem(SESSION_NAME_KEY);
  }

  private send(message: object): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;

    const payload = JSON.stringify(message);
    try {
      if (this.artificialLatencyMs > 0) {
        window.setTimeout(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(payload);
        }, this.artificialLatencyMs);
      } else {
        socket.send(payload);
      }
      return true;
    } catch {
      return false;
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit({ type: "status", status });
  }

  private emit(event: ClientEvent): void {
    this.listener?.(event);
  }
}
