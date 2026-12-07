import {
  CLOSE_REASONS,
  INTEREST_RADIUS,
  LOOT_INTEREST_RADIUS,
  PLAYER_COLORS,
  RARITY_DEFINITIONS,
  RARITY_ORDER,
  WEAPON_DEFINITIONS,
  abilityName,
  isActiveAbilityId,
  validateName,
  type ErrorMessage,
  type EventsMessage,
  type LobbyState,
  type ChatMessage,
  type MatchEndMessage,
  type MatchStartMessage,
  type ServerInfoResponse,
  type SnapshotMessage,
  type WelcomeMessage,
} from "@brr/shared";
import { audio } from "./audio";
import type { GameSession } from "./game";
import type { ClientEvent, ConnectionStatus, GameClient } from "./net";

type Screen = "menu" | "lobby" | "game";
type ToastKind = "info" | "error" | "success";

interface Elements {
  menuScreen: HTMLElement;
  lobbyScreen: HTMLElement;
  gameScreen: HTMLElement;
  gameCanvas: HTMLElement;
  gameSeed: HTMLElement;
  gameAlive: HTMLElement;
  gameZone: HTMLElement;
  gamePing: HTMLElement;
  gameHpText: HTMLElement;
  gameHpBar: HTMLElement;
  gameShieldText: HTMLElement;
  gameShieldBar: HTMLElement;
  gameSlot1: HTMLElement;
  gameSlot2: HTMLElement;
  gameSlot1Name: HTMLElement;
  gameSlot1Ammo: HTMLElement;
  gameSlot1Progress: HTMLElement;
  gameSlot2Name: HTMLElement;
  gameSlot2Ammo: HTMLElement;
  gameSlot2Progress: HTMLElement;
  gameMeleeName: HTMLElement;
  gameConsumableName: HTMLElement;
  gameConsumableCount: HTMLElement;
  gameConsumableProgress: HTMLElement;
  gameAbilityName: HTMLElement;
  gameAbilityMeta: HTMLElement;
  gameAbilityProgress: HTMLElement;
  gamePassiveAbilities: HTMLElement;
  gamePrompt: HTMLElement;
  gameScoreboard: HTMLElement;
  gameScoreBody: HTMLElement;
  gameResults: HTMLElement;
  gameResultsTitle: HTMLElement;
  gameResultsCountdown: HTMLElement;
  gameResultsList: HTMLElement;
  lobbyChatLog: HTMLElement;
  lobbyChatForm: HTMLFormElement;
  lobbyChatInput: HTMLInputElement;
  gameChatLog: HTMLElement;
  gameChatForm: HTMLFormElement;
  gameChatInput: HTMLInputElement;
  gameKillfeed: HTMLElement;
  gameCountdown: HTMLElement;
  gameHint: HTMLElement;
  gameLeave: HTMLButtonElement;
  serverPill: HTMLElement;
  serverPillText: HTMLElement;
  latencyPill: HTMLElement;
  serverSummary: HTMLElement;
  joinForm: HTMLFormElement;
  nameInput: HTMLInputElement;
  passwordField: HTMLElement;
  passwordInput: HTMLInputElement;
  joinError: HTMLElement;
  joinButton: HTMLButtonElement;
  joinButtonLabel: HTMLElement;
  refreshServer: HTMLButtonElement;
  lobbyTitle: HTMLElement;
  lobbyLede: HTMLElement;
  rosterTitle: HTMLElement;
  playerList: HTMLUListElement;
  startButton: HTMLButtonElement;
  startHint: HTMLElement;
  botControl: HTMLElement;
  botMinus: HTMLButtonElement;
  botPlus: HTMLButtonElement;
  botCountInput: HTMLInputElement;
  botHint: HTMLElement;
  copyInvite: HTMLButtonElement;
  leaveButton: HTMLButtonElement;
  renameForm: HTMLFormElement;
  renameInput: HTMLInputElement;
  renameError: HTMLElement;
  serverName: HTMLElement;
  statPlayers: HTMLElement;
  statLatency: HTMLElement;
  inviteUrl: HTMLElement;
  overlay: HTMLElement;
  overlaySpinner: HTMLElement;
  overlayTitle: HTMLElement;
  overlayDetail: HTMLElement;
  overlayAction: HTMLButtonElement;
  toasts: HTMLElement;
  volumeInput: HTMLInputElement;
  muteButton: HTMLButtonElement;
  motionButton: HTMLButtonElement;
  fpsButton: HTMLButtonElement;
  shakeButton: HTMLButtonElement;
}

const TEMPLATE = `
<div class="shell">
  <header class="topbar">
    <div class="brand" aria-label="Battle Rogueyale">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-text"><strong>BATTLE ROGUEYALE</strong><span>ARENA // SELF-HOSTED</span></span>
    </div>
    <div class="topbar-right">
      <span class="pill" id="server-pill" data-status="connecting">
        <span class="dot" aria-hidden="true"></span>
        <span id="server-pill-text">Checking server</span>
      </span>
      <span class="pill hidden" id="latency-pill" title="Round-trip latency">-- ms</span>
      <details class="settings-menu">
        <summary class="pill" aria-label="Settings">Settings</summary>
        <div class="settings-pop">
          <label class="settings-row">
            <span>Volume</span>
            <input id="settings-volume" type="range" min="0" max="1" step="0.05" />
          </label>
          <button class="link-button" id="settings-mute" type="button">Sound on</button>
          <button class="link-button" id="settings-motion" type="button">Motion full</button>
          <button class="link-button" id="settings-fps" type="button">FPS overlay off</button>
          <button class="link-button" id="settings-shake" type="button">Screen shake on</button>
        </div>
      </details>
    </div>
  </header>

  <main class="stage">
    <section class="screen menu-screen" id="menu-screen">
      <div class="hero">
        <p class="eyebrow">Self-hosted survival arena</p>
        <h1>Last<br /><span>One</span> Standing</h1>
        <p class="lede">
          Drop into a shrinking arena with friends. Scavenge roguelike loot, stack
          abilities, survive the zone, and be the last player alive.
        </p>
        <div class="feature-row">
          <div class="feature">
            <span>01</span>
            <strong>Loot &amp; build</strong>
            <p>Randomized weapons, passives, and active abilities every run.</p>
          </div>
          <div class="feature">
            <span>02</span>
            <strong>PvP + PvE</strong>
            <p>Read the room, break the NPC camps, and outplay the final circle.</p>
          </div>
          <div class="feature">
            <span>03</span>
            <strong>Self-hosted</strong>
            <p>One process, one port, no accounts. Share a link and play.</p>
          </div>
        </div>
      </div>

      <aside class="panel join-panel" aria-labelledby="join-title">
        <div class="panel-head">
          <p class="panel-kicker">Survive the arena</p>
          <h2 id="join-title">Enter the arena</h2>
        </div>
        <div class="server-summary" id="server-summary" role="status">Contacting server...</div>
        <form id="join-form" novalidate>
          <label class="field" for="name-input">
            <span>Display name</span>
            <input
              id="name-input"
              name="name"
              type="text"
              minlength="2"
              maxlength="16"
              autocomplete="nickname"
              spellcheck="false"
              placeholder="e.g. Nova"
              required
            />
          </label>
          <label class="field hidden" id="password-field" for="password-input">
            <span>Server password</span>
            <input
              id="password-input"
              name="password"
              type="password"
              maxlength="128"
              autocomplete="off"
              spellcheck="false"
              placeholder="Server password"
            />
          </label>
          <p class="form-error" id="join-error" role="alert"></p>
          <button class="button button-primary" id="join-button" type="submit">
            <span id="join-button-label">Enter arena</span>
            <span class="button-arrow" aria-hidden="true">&rarr;</span>
          </button>
        </form>
        <div class="join-foot">
          <span>No account. No install.</span>
          <button class="link-button" id="refresh-server" type="button">Refresh server</button>
        </div>
      </aside>
    </section>

    <section class="screen lobby-screen hidden" id="lobby-screen" aria-labelledby="lobby-title">
      <div class="lobby-head">
        <div>
          <p class="eyebrow">Ready room</p>
          <h1 id="lobby-title">Waiting room</h1>
          <p class="lede" id="lobby-lede">Waiting for players.</p>
        </div>
        <div class="lobby-actions">
          <button class="button button-ghost button-small" id="copy-invite" type="button">
            Copy invite
          </button>
          <button class="button button-ghost button-small button-danger" id="leave-button" type="button">
            Leave
          </button>
        </div>
      </div>

      <div class="lobby-grid">
        <section class="panel roster-panel" aria-labelledby="roster-title">
          <div class="panel-head">
            <p class="panel-kicker">Roster</p>
            <h2 id="roster-title">Players</h2>
          </div>
          <ul class="player-list" id="player-list" aria-live="polite"></ul>
          <div class="host-controls">
            <div class="bot-control" id="bot-control">
              <div class="bot-control-row">
                <span class="bot-control-label">Bots</span>
                <div class="bot-stepper">
                  <button
                    class="button button-ghost button-small bot-step"
                    id="bot-minus"
                    type="button"
                    aria-label="Remove one bot"
                    disabled
                  >
                    &minus;
                  </button>
                  <input
                    class="bot-count-input"
                    id="bot-count"
                    type="number"
                    min="0"
                    max="15"
                    step="1"
                    value="0"
                    inputmode="numeric"
                    aria-label="Number of bots"
                    disabled
                  />
                  <button
                    class="button button-ghost button-small bot-step"
                    id="bot-plus"
                    type="button"
                    aria-label="Add one bot"
                    disabled
                  >
                    +
                  </button>
                </div>
              </div>
              <p class="hint" id="bot-hint">Host sets bots in the lobby.</p>
            </div>
            <button
              class="button button-primary"
              id="start-button"
              type="button"
              aria-describedby="start-hint"
              disabled
            >
              Start match
            </button>
            <p class="hint" id="start-hint">Match start is ready when the host is.</p>
          </div>
        </section>

        <div class="lobby-side">
          <section class="panel identity-panel" aria-labelledby="identity-title">
            <p class="panel-kicker">Identity</p>
            <h2 id="identity-title">Your callsign</h2>
            <form class="inline-form" id="rename-form" novalidate>
              <label class="sr-only" for="rename-input">New display name</label>
              <input
                id="rename-input"
                type="text"
                minlength="2"
                maxlength="16"
                autocomplete="nickname"
                spellcheck="false"
                placeholder="New name"
              />
              <button class="button button-ghost button-small" type="submit">Rename</button>
            </form>
            <p class="form-error" id="rename-error" role="alert"></p>
          </section>

          <section class="panel chat-panel" aria-labelledby="lobby-chat-title">
            <p class="panel-kicker">Comms</p>
            <h2 id="lobby-chat-title">Lobby chat</h2>
            <div class="chat-log" id="lobby-chat-log" aria-live="polite"></div>
            <form class="chat-form" id="lobby-chat-form">
              <input id="lobby-chat-input" maxlength="120" placeholder="Say something..." autocomplete="off" />
              <button class="button button-ghost button-small" type="submit">Send</button>
            </form>
          </section>

          <section class="panel server-panel" aria-labelledby="server-name">
            <p class="panel-kicker">Server</p>
            <h2 id="server-name">Rogueyale Server</h2>
            <dl class="stat-list">
              <div><dt>Players</dt><dd id="stat-players">--</dd></div>
              <div><dt>Latency</dt><dd id="stat-latency">--</dd></div>
            </dl>
            <div class="invite-box">
              <span>Invite link</span>
              <code id="invite-url">...</code>
            </div>
          </section>

          <section class="panel tips-panel">
            <p>
              Break crates for loot, stack abilities from NPC drops, and keep moving
              when the zone closes in. Melee is always ready with F.
            </p>
          </section>
        </div>
      </div>
    </section>

    <section class="screen game-screen hidden" id="game-screen" aria-label="Match arena">
      <div class="game-canvas" id="game-canvas"></div>
      <div class="game-hud">
        <div class="game-hud-top">
          <span class="pill" id="game-seed">seed --</span>
          <span class="pill" id="game-alive">-- alive</span>
          <span class="pill" id="game-zone">zone --</span>
          <span class="pill" id="game-ping">-- ms</span>
          <button class="button button-ghost button-small button-danger" id="game-leave" type="button">
            Leave match
          </button>
        </div>
        <div class="game-loadout">
          <div class="game-vitals">
            <div class="vital vital-health">
              <div class="vital-head"><span>Health</span><strong id="game-hp-text">100</strong></div>
              <div class="vital-track"><span id="game-hp-bar"></span></div>
            </div>
            <div class="vital vital-shield">
              <div class="vital-head"><span>Shield</span><strong id="game-shield-text">0</strong></div>
              <div class="vital-track"><span id="game-shield-bar"></span></div>
            </div>
          </div>
          <div class="game-slots">
            <div class="game-slot" id="game-slot-1" data-slot="1">
              <span class="slot-key">1</span>
              <span class="slot-name" id="game-slot-1-name">Pistol</span>
              <span class="slot-meta" id="game-slot-1-ammo">12 / 24</span>
              <span class="slot-progress"><span id="game-slot-1-progress"></span></span>
            </div>
            <div class="game-slot" id="game-slot-2" data-slot="2">
              <span class="slot-key">2</span>
              <span class="slot-name" id="game-slot-2-name">Empty</span>
              <span class="slot-meta" id="game-slot-2-ammo">find a weapon</span>
              <span class="slot-progress"><span id="game-slot-2-progress"></span></span>
            </div>
            <div class="game-slot game-slot-melee" id="game-slot-melee">
              <span class="slot-key">F</span>
              <span class="slot-name" id="game-melee-name">Common Melee</span>
              <span class="slot-meta">quick swing</span>
            </div>
            <div class="game-slot game-slot-consumable" id="game-slot-consumable">
              <span class="slot-key">3</span>
              <span class="slot-name" id="game-consumable-name">Bandage</span>
              <span class="slot-meta" id="game-consumable-count">x1</span>
              <span class="slot-progress"><span id="game-consumable-progress"></span></span>
            </div>
            <div class="game-slot game-slot-ability" id="game-slot-ability">
              <span class="slot-key">Q</span>
              <span class="slot-name" id="game-ability-name">No ability</span>
              <span class="slot-meta" id="game-ability-meta">--</span>
              <span class="slot-progress"><span id="game-ability-progress"></span></span>
            </div>
          </div>
          <div class="game-passives" id="game-passive-abilities">No passives yet</div>
        </div>
        <div class="game-prompt hidden" id="game-prompt"></div>
        <div class="game-killfeed" id="game-killfeed" aria-live="polite"></div>
        <div class="game-chat">
          <div class="chat-log" id="game-chat-log" aria-live="polite"></div>
          <form class="chat-form" id="game-chat-form">
            <input id="game-chat-input" maxlength="120" placeholder="Match chat — Enter to send" autocomplete="off" />
          </form>
        </div>
        <div class="scoreboard hidden" id="game-scoreboard">
          <h2>Scoreboard</h2>
          <table>
            <thead><tr><th>Name</th><th>Kills</th><th>NPC</th><th>Damage</th><th>Status</th></tr></thead>
            <tbody id="game-score-body"></tbody>
          </table>
        </div>
        <div class="results hidden" id="game-results" role="dialog" aria-labelledby="game-results-title">
          <p class="panel-kicker">Match complete</p>
          <h2 id="game-results-title">Results</h2>
          <p id="game-results-countdown" class="results-countdown"></p>
          <table>
            <thead><tr><th>#</th><th>Name</th><th>Kills</th><th>NPC</th><th>Damage</th><th>Survival</th></tr></thead>
            <tbody id="game-results-list"></tbody>
          </table>
        </div>
        <div class="game-countdown" id="game-countdown"></div>
        <p class="game-hint" id="game-hint">WASD move · LMB fire · R reload · 1/2 or wheel swap · F melee · E/right-click interact · Q ability · 3 consumable · Tab scores · Enter chat</p>
      </div>
    </section>
  </main>

  <footer class="footer">
    <span>Battle Rogueyale // Self-hosted arena</span>
    <span>Drop in. Gear up. Last one standing.</span>
  </footer>
</div>

<div
  class="connection-overlay hidden"
  id="connection-overlay"
  role="dialog"
  aria-modal="true"
  aria-labelledby="overlay-title"
>
  <div class="connection-card">
    <div class="spinner" id="overlay-spinner" aria-hidden="true"></div>
    <h2 id="overlay-title">Connecting</h2>
    <p id="overlay-detail">Opening the lobby...</p>
    <button class="button button-ghost button-small hidden" id="overlay-action" type="button">
      Back to menu
    </button>
  </div>
</div>

<div class="toasts" id="toasts" aria-live="polite" aria-atomic="false"></div>
`;

function byId<T extends HTMLElement>(root: ParentNode, id: string): T {
  const element = root.querySelector<T>(`#${id}`);
  if (!element) throw new Error(`Missing element #${id}`);
  return element;
}

function isServerInfoResponse(value: unknown): value is ServerInfoResponse {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;

  return (
    typeof data.name === "string" &&
    typeof data.version === "string" &&
    typeof data.build === "string" &&
    typeof data.protocol === "number" &&
    typeof data.serverTime === "number" &&
    typeof data.maxPlayers === "number" &&
    typeof data.minPlayers === "number" &&
    typeof data.passwordRequired === "boolean" &&
    typeof data.players === "number" &&
    typeof data.matchState === "string" &&
    typeof data.tickRate === "number" &&
    typeof data.snapshotRate === "number" &&
    typeof data.worldSize === "number"
  );
}

function describeClose(code: number, reason: string): string {
  if (code === 1006) {
    return "Could not reach the server. Check that it is running and try again.";
  }
  if (code === 4002) {
    return "Authentication failed. Check the server password.";
  }
  if (code === 4004) {
    return "This lobby was opened in another tab or window.";
  }
  if (code === 4005) {
    return "The server is shutting down.";
  }

  const known = CLOSE_REASONS[code];
  const trimmed = reason.trim();
  if (trimmed.length > 0 && trimmed !== known) return trimmed;
  return known ?? "The connection closed.";
}

function formatMatchState(state: LobbyState["matchState"]): string {
  switch (state) {
    case "lobby":
      return "Waiting room";
    case "countdown":
      return "Match starting";
    case "active":
      return "Match in progress";
    case "results":
      return "Match results";
  }
}

function createBadge(label: string, className?: string): HTMLElement {
  const badge = document.createElement("span");
  badge.className = className ? `badge ${className}` : "badge";
  badge.textContent = label;
  return badge;
}

export class LobbyUI {
  private readonly root: HTMLElement;
  private readonly client: GameClient;
  private readonly refs: Elements;
  private screen: Screen = "menu";
  private serverInfo: ServerInfoResponse | null = null;
  private serverInfoError: string | null = null;
  private serverInfoLoading = false;
  private serverRequestId = 0;
  private welcome: WelcomeMessage | null = null;
  private lobby: LobbyState | null = null;
  private latencyMs: number | null = null;
  private gameSession: GameSession | null = null;
  private latestSnapshot: SnapshotMessage | null = null;
  private resultsTimer: number | null = null;
  private reducedMotion = false;
  private showFps = false;
  private screenShake = true;
  private gameMatch: MatchStartMessage | null = null;
  private gameCountdownTimer: number | null = null;
  private gameActiveAt = 0;
  private gameRequestId = 0;
  private joining = false;
  private leaving = false;
  private overlayAction: (() => void) | null = null;

  constructor(root: HTMLElement, client: GameClient) {
    this.root = root;
    this.client = client;
    this.root.innerHTML = TEMPLATE;

    this.refs = {
      menuScreen: byId(root, "menu-screen"),
      lobbyScreen: byId(root, "lobby-screen"),
      gameScreen: byId(root, "game-screen"),
      gameCanvas: byId(root, "game-canvas"),
      gameSeed: byId(root, "game-seed"),
      gameAlive: byId(root, "game-alive"),
      gameZone: byId(root, "game-zone"),
      gamePing: byId(root, "game-ping"),
      gameHpText: byId(root, "game-hp-text"),
      gameHpBar: byId(root, "game-hp-bar"),
      gameShieldText: byId(root, "game-shield-text"),
      gameShieldBar: byId(root, "game-shield-bar"),
      gameSlot1: byId(root, "game-slot-1"),
      gameSlot2: byId(root, "game-slot-2"),
      gameSlot1Name: byId(root, "game-slot-1-name"),
      gameSlot1Ammo: byId(root, "game-slot-1-ammo"),
      gameSlot1Progress: byId(root, "game-slot-1-progress"),
      gameSlot2Name: byId(root, "game-slot-2-name"),
      gameSlot2Ammo: byId(root, "game-slot-2-ammo"),
      gameSlot2Progress: byId(root, "game-slot-2-progress"),
      gameMeleeName: byId(root, "game-melee-name"),
      gameConsumableName: byId(root, "game-consumable-name"),
      gameConsumableCount: byId(root, "game-consumable-count"),
      gameConsumableProgress: byId(root, "game-consumable-progress"),
      gameAbilityName: byId(root, "game-ability-name"),
      gameAbilityMeta: byId(root, "game-ability-meta"),
      gameAbilityProgress: byId(root, "game-ability-progress"),
      gamePassiveAbilities: byId(root, "game-passive-abilities"),
      gamePrompt: byId(root, "game-prompt"),
      gameScoreboard: byId(root, "game-scoreboard"),
      gameScoreBody: byId(root, "game-score-body"),
      gameResults: byId(root, "game-results"),
      gameResultsTitle: byId(root, "game-results-title"),
      gameResultsCountdown: byId(root, "game-results-countdown"),
      gameResultsList: byId(root, "game-results-list"),
      lobbyChatLog: byId(root, "lobby-chat-log"),
      lobbyChatForm: byId(root, "lobby-chat-form"),
      lobbyChatInput: byId(root, "lobby-chat-input"),
      gameChatLog: byId(root, "game-chat-log"),
      gameChatForm: byId(root, "game-chat-form"),
      gameChatInput: byId(root, "game-chat-input"),
      gameKillfeed: byId(root, "game-killfeed"),
      gameCountdown: byId(root, "game-countdown"),
      gameHint: byId(root, "game-hint"),
      gameLeave: byId(root, "game-leave"),
      serverPill: byId(root, "server-pill"),
      serverPillText: byId(root, "server-pill-text"),
      latencyPill: byId(root, "latency-pill"),
      serverSummary: byId(root, "server-summary"),
      joinForm: byId(root, "join-form"),
      nameInput: byId(root, "name-input"),
      passwordField: byId(root, "password-field"),
      passwordInput: byId(root, "password-input"),
      joinError: byId(root, "join-error"),
      joinButton: byId(root, "join-button"),
      joinButtonLabel: byId(root, "join-button-label"),
      refreshServer: byId(root, "refresh-server"),
      lobbyTitle: byId(root, "lobby-title"),
      lobbyLede: byId(root, "lobby-lede"),
      rosterTitle: byId(root, "roster-title"),
      playerList: byId(root, "player-list"),
      startButton: byId(root, "start-button"),
      startHint: byId(root, "start-hint"),
      botControl: byId(root, "bot-control"),
      botMinus: byId(root, "bot-minus"),
      botPlus: byId(root, "bot-plus"),
      botCountInput: byId(root, "bot-count"),
      botHint: byId(root, "bot-hint"),
      copyInvite: byId(root, "copy-invite"),
      leaveButton: byId(root, "leave-button"),
      renameForm: byId(root, "rename-form"),
      renameInput: byId(root, "rename-input"),
      renameError: byId(root, "rename-error"),
      serverName: byId(root, "server-name"),
      statPlayers: byId(root, "stat-players"),
      statLatency: byId(root, "stat-latency"),
      inviteUrl: byId(root, "invite-url"),
      overlay: byId(root, "connection-overlay"),
      overlaySpinner: byId(root, "overlay-spinner"),
      overlayTitle: byId(root, "overlay-title"),
      overlayDetail: byId(root, "overlay-detail"),
      overlayAction: byId(root, "overlay-action"),
      toasts: byId(root, "toasts"),
      volumeInput: byId(root, "settings-volume"),
      muteButton: byId(root, "settings-mute"),
      motionButton: byId(root, "settings-motion"),
      fpsButton: byId(root, "settings-fps"),
      shakeButton: byId(root, "settings-shake"),
    };

    this.restoreName();
    this.restoreSettings();
    this.updateInviteUrl();

    this.bindEvents();
    this.client.onEvent((event) => this.handleClientEvent(event));
    this.renderServerInfo();
    this.renderLobby();
    this.renderLatency();

    void this.loadServerInfo();
  }

  private bindEvents(): void {
    this.refs.joinForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleJoin();
    });

    this.refs.refreshServer.addEventListener("click", () => {
      void this.loadServerInfo(true);
    });

    this.refs.copyInvite.addEventListener("click", () => {
      void this.copyInvite();
    });

    this.refs.leaveButton.addEventListener("click", () => {
      this.leaveLobby();
    });

    this.refs.renameForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.handleRename();
    });

    this.refs.startButton.addEventListener("click", () => {
      this.handleStart();
    });

    this.refs.botMinus.addEventListener("click", () => {
      this.handleBotStep(-1);
    });

    this.refs.botPlus.addEventListener("click", () => {
      this.handleBotStep(1);
    });

    this.refs.botCountInput.addEventListener("change", () => {
      this.handleBotCountInput();
    });

    this.refs.gameLeave.addEventListener("click", () => {
      this.leaveLobby();
    });

    this.refs.volumeInput.addEventListener("input", () => {
      audio.setVolume(Number.parseFloat(this.refs.volumeInput.value));
    });
    this.refs.muteButton.addEventListener("click", () => {
      audio.setMuted(!audio.isMuted);
      this.renderSettings();
    });
    this.refs.motionButton.addEventListener("click", () => {
      this.reducedMotion = !this.reducedMotion;
      this.saveSetting("brr.reducedMotion", this.reducedMotion ? "1" : "0");
      this.applySettings();
    });
    this.refs.fpsButton.addEventListener("click", () => {
      this.showFps = !this.showFps;
      this.saveSetting("brr.showFps", this.showFps ? "1" : "0");
      this.renderSettings();
    });
    this.refs.shakeButton.addEventListener("click", () => {
      this.screenShake = !this.screenShake;
      this.saveSetting("brr.screenShake", this.screenShake ? "1" : "0");
      this.renderSettings();
    });

    window.addEventListener("pointerdown", () => audio.unlock(), { once: true });
    document.addEventListener("click", (event) => {
      if ((event.target as HTMLElement | null)?.closest("button")) audio.play("ui");
    });

    this.refs.lobbyChatForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.sendChat(this.refs.lobbyChatInput);
    });

    this.refs.gameChatForm.addEventListener("submit", (event) => {
      event.preventDefault();
      this.sendChat(this.refs.gameChatInput);
    });

    this.refs.overlayAction.addEventListener("click", () => {
      const action = this.overlayAction;
      this.hideOverlay();
      action?.();
    });

    this.refs.nameInput.addEventListener("input", () => {
      this.setJoinError("");
    });

    this.refs.passwordInput.addEventListener("input", () => {
      this.setJoinError("");
    });

    this.refs.renameInput.addEventListener("input", () => {
      this.refs.renameError.textContent = "";
    });

    document.addEventListener("keyup", (event) => {
      if (event.key === "Tab") this.refs.gameScoreboard.classList.add("hidden");
    });

    window.addEventListener("blur", () => {
      this.refs.gameScoreboard.classList.add("hidden");
    });

    window.addEventListener("online", () => {
      void this.loadServerInfo(true);
    });

    window.addEventListener("offline", () => {
      this.showToast("Network connection lost.", "error");
    });

    document.addEventListener("keydown", (event) => {
      if (
        event.key === "Enter" &&
        this.screen === "game" &&
        document.activeElement !== this.refs.gameChatInput
      ) {
        event.preventDefault();
        this.refs.gameChatInput.focus();
      }
      if (
        event.key === "Tab" &&
        this.screen === "game" &&
        this.latestSnapshot !== null
      ) {
        event.preventDefault();
        this.renderScoreboard(this.latestSnapshot);
        this.refs.gameScoreboard.classList.remove("hidden");
      }
      if (
        this.screen === "game" &&
        this.latestSnapshot?.self.spectating !== null &&
        this.latestSnapshot?.self.spectating !== undefined &&
        (event.key.toLowerCase() === "a" || event.key.toLowerCase() === "d")
      ) {
        const living = this.latestSnapshot.players.filter((player) => player.alive);
        if (living.length > 0) {
          event.preventDefault();
          const currentIndex = living.findIndex(
            (player) => player.id === this.latestSnapshot?.self.spectating,
          );
          const direction = event.key.toLowerCase() === "d" ? 1 : -1;
          const next = living[(currentIndex + direction + living.length) % living.length];
          if (next) this.client.spectate(next.id);
        }
      }
      if (
        event.key === "Escape" &&
        !this.refs.overlay.classList.contains("hidden") &&
        !this.refs.overlayAction.classList.contains("hidden")
      ) {
        this.refs.overlayAction.click();
      }
    });
  }

  private restoreSettings(): void {
    try {
      this.reducedMotion = window.localStorage.getItem("brr.reducedMotion") === "1";
      this.showFps = window.localStorage.getItem("brr.showFps") === "1";
      this.screenShake = window.localStorage.getItem("brr.screenShake") !== "0";
    } catch {
      this.reducedMotion = false;
    }
    this.refs.volumeInput.value = String(audio.currentVolume);
    this.applySettings();
  }

  private saveSetting(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {}
  }

  private applySettings(): void {
    document.documentElement.classList.toggle("reduce-motion", this.reducedMotion);
    this.renderSettings();
  }

  private renderSettings(): void {
    this.refs.muteButton.textContent = audio.isMuted ? "Sound muted" : "Sound on";
    this.refs.motionButton.textContent = this.reducedMotion ? "Motion reduced" : "Motion full";
    this.refs.fpsButton.textContent = this.showFps ? "FPS overlay on" : "FPS overlay off";
    this.refs.shakeButton.textContent = this.screenShake ? "Screen shake on" : "Screen shake off";
  }

  private restoreName(): void {
    try {
      const saved = window.sessionStorage.getItem("brr.sessionName");
      if (saved) this.refs.nameInput.value = saved;
    } catch {}
  }

  private updateInviteUrl(): void {
    try {
      const url = new URL(window.location.href);
      url.hash = "";
      url.search = "";
      this.refs.inviteUrl.textContent = url.toString();
    } catch {
      this.refs.inviteUrl.textContent = window.location.href;
    }
  }

  private async loadServerInfo(showFeedback = false): Promise<void> {
    const requestId = this.serverRequestId + 1;
    this.serverRequestId = requestId;
    this.serverInfoLoading = true;
    this.serverInfoError = null;
    this.refs.refreshServer.disabled = true;
    this.renderServerInfo();

    try {
      const response = await fetch("/api/info", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data: unknown = await response.json();
      if (!isServerInfoResponse(data)) throw new Error("Unexpected server response.");
      if (requestId !== this.serverRequestId) return;

      this.serverInfo = data;
      this.serverInfoError = null;

      if (data.passwordRequired) {
        this.showPasswordField();
      } else if (this.refs.passwordInput.value.length === 0) {
        this.refs.passwordField.classList.add("hidden");
      }

      if (showFeedback) {
        this.showToast(`Connected to ${data.name}.`, "success");
      }
    } catch (error) {
      if (requestId !== this.serverRequestId) return;
      this.serverInfo = null;
      this.serverInfoError =
        error instanceof Error ? error.message : "The server did not respond.";
      if (showFeedback) {
        this.showToast("Could not refresh the server.", "error");
      }
    } finally {
      if (requestId === this.serverRequestId) {
        this.serverInfoLoading = false;
        this.refs.refreshServer.disabled = false;
        this.renderServerInfo();
        this.renderLobby();
      }
    }
  }

  private handleJoin(): void {
    if (this.joining) return;

    const validation = validateName(this.refs.nameInput.value);
    if (!validation.ok) {
      this.setJoinError(validation.reason);
      this.refs.nameInput.focus();
      return;
    }

    const password = this.refs.passwordInput.value;
    if (this.serverInfo?.passwordRequired && password.length === 0) {
      this.showPasswordField(true);
      this.setJoinError("This server requires a password.");
      return;
    }

    this.joining = true;
    this.setJoinError("");
    this.setJoinBusy(true);
    this.showOverlay("Joining arena", "Opening a connection to the lobby...", null, true);
    this.client.connect(validation.name, password);
  }

  private handleRename(): void {
    if (!this.lobby || this.client.playerId === null) return;

    const me = this.lobby.players.find((player) => player.id === this.client.playerId);
    if (me && this.refs.renameInput.value.trim() === me.name) {
      this.refs.renameError.textContent = "";
      return;
    }

    const validation = validateName(this.refs.renameInput.value);
    if (!validation.ok) {
      this.refs.renameError.textContent = validation.reason;
      this.refs.renameInput.focus();
      return;
    }

    this.refs.renameError.textContent = "";
    if (!this.client.setName(validation.name)) {
      this.showToast("Not connected to the lobby.", "error");
    }
  }

  private handleStart(): void {
    if (this.refs.startButton.disabled) return;
    if (!this.client.startMatch()) {
      this.showToast("Not connected to the lobby.", "error");
    }
  }

  private handleBotStep(delta: number): void {
    const lobby = this.lobby;
    if (!lobby || lobby.hostId !== this.client.playerId || lobby.matchState !== "lobby") return;
    this.setBotCount(lobby.bots + delta);
  }

  private handleBotCountInput(): void {
    const lobby = this.lobby;
    if (!lobby || lobby.hostId !== this.client.playerId || lobby.matchState !== "lobby") {
      this.renderLobby();
      return;
    }
    const parsed = Math.trunc(Number(this.refs.botCountInput.value));
    this.setBotCount(Number.isFinite(parsed) ? parsed : lobby.bots);
  }

  private setBotCount(count: number): void {
    const lobby = this.lobby;
    if (!lobby) return;
    const clamped = Math.max(0, Math.min(lobby.maxBots, Math.trunc(count)));
    this.refs.botCountInput.value = String(clamped);
    if (clamped === lobby.bots) {
      this.renderLobby();
      return;
    }
    const previous = lobby.bots;
    lobby.bots = clamped;
    if (!this.client.setBots(clamped)) {
      lobby.bots = previous;
      this.showToast("Not connected to the lobby.", "error");
      this.renderLobby();
    }
  }

  private async startGame(match: MatchStartMessage): Promise<void> {
    if (this.client.playerId === null) return;

    this.stopGame();
    const requestId = this.gameRequestId;
    this.gameMatch = match;
    this.gameActiveAt =
      performance.now() + Math.max(0, match.startsAt - match.serverTime);
    this.refs.gameSeed.textContent = `seed ${match.seed}`;
    this.refs.gameSeed.title = match.mapHash;
    this.refs.gameAlive.textContent = `${match.players.length} in match`;
    this.refs.gameHpText.textContent = "100";
    this.refs.gameHpBar.style.width = "100%";
    this.refs.gameShieldText.textContent = "0";
    this.refs.gameShieldBar.style.width = "0%";
    this.refs.gameSlot1Name.textContent = "Common Pistol";
    this.refs.gameSlot1Ammo.textContent = "12 / 24";
    this.refs.gameSlot1Progress.style.width = "0%";
    this.refs.gameSlot2Name.textContent = "Empty";
    this.refs.gameSlot2Ammo.textContent = "find a weapon";
    this.refs.gameSlot2Progress.style.width = "0%";
    this.refs.gameMeleeName.textContent = "Common Melee";
    this.refs.gameConsumableName.textContent = "Bandage";
    this.refs.gameConsumableCount.textContent = "x1";
    this.refs.gameConsumableProgress.style.width = "0%";
    this.refs.gameAbilityName.textContent = "No ability";
    this.refs.gameAbilityMeta.textContent = "--";
    this.refs.gameAbilityProgress.style.width = "0%";
    this.refs.gamePassiveAbilities.textContent = "No passives yet";
    this.refs.gameKillfeed.replaceChildren();
    this.refs.gameCountdown.textContent = "";
    this.refs.gameCountdown.classList.remove("is-live");
    this.refs.gameHint.textContent =
      "WASD / arrows move · LMB fire · R reload · 1/2 or wheel swap · F melee · E interact";
    document.body.classList.add("in-match");
    this.showScreen("game");
    this.startGameCountdown();

    try {
      const { GameSession } = await import("./game");
      if (requestId !== this.gameRequestId || this.client.playerId === null) return;

      const session = new GameSession({
        parent: this.refs.gameCanvas,
        match,
        playerId: this.client.playerId,
        sendInput: (input) => this.client.sendInput(input),
        sendSpectate: (targetId) => this.client.spectate(targetId),
        screenShake: this.screenShake,
        showFps: this.showFps,
        onError: (message) => {
          this.showToast(message, "error");
          this.stopGame();
          if (this.lobby) this.showScreen("lobby");
        },
      });

      if (!session.start()) {
        session.destroy();
        return;
      }

      this.gameSession = session;
      const snapshot = this.client.latestSnapshot;
      if (snapshot) {
        session.handleSnapshot(snapshot);
        this.updateGameHud(snapshot);
      }
    } catch (error) {
      console.error(error);
      this.showToast("The arena renderer failed to load.", "error");
      this.stopGame();
      if (this.lobby) this.showScreen("lobby");
    }
  }

  private startGameCountdown(): void {
    this.clearGameCountdown();
    const tick = (): void => {
      if (!this.gameMatch) {
        this.clearGameCountdown();
        return;
      }

      const remaining = this.gameActiveAt - performance.now();
      if (remaining > 0) {
        this.refs.gameCountdown.textContent = `Dropping in ${(remaining / 1_000).toFixed(1)}s`;
        this.refs.gameCountdown.classList.remove("is-live");
        return;
      }

      this.refs.gameCountdown.textContent = "LIVE";
      this.refs.gameCountdown.classList.add("is-live");
      this.clearGameCountdown();
      window.setTimeout(() => {
        if (this.gameMatch) this.refs.gameCountdown.textContent = "";
      }, 1_200);
    };

    tick();
    this.gameCountdownTimer = window.setInterval(tick, 100);
  }

  private clearGameCountdown(): void {
    if (this.gameCountdownTimer !== null) {
      window.clearInterval(this.gameCountdownTimer);
      this.gameCountdownTimer = null;
    }
  }

  private updateGameHud(snapshot: SnapshotMessage): void {
    this.latestSnapshot = snapshot;
    this.refs.gameAlive.textContent = `${snapshot.match.alive} alive`;

    const hp = Math.max(0, Math.min(100, snapshot.self.hp));
    const shield = Math.max(0, Math.round(snapshot.self.ar + snapshot.self.os));
    this.refs.gameHpText.textContent = `${Math.round(hp)}`;
    this.refs.gameHpBar.style.width = `${hp}%`;
    this.refs.gameShieldText.textContent = `${shield}`;
    this.refs.gameShieldBar.style.width = `${Math.min(100, shield)}%`;

    const zone = snapshot.zone;
    const zoneRemaining = zone.nextAt === null ? 0 : Math.max(0, zone.nextAt - Date.now());
    if (!zone.active) {
      const total = Math.ceil(zoneRemaining / 1_000);
      const minutes = Math.floor(total / 60);
      const seconds = String(total % 60).padStart(2, "0");
      this.refs.gameZone.textContent = `Zone forms in ${minutes}:${seconds}`;
    } else if (zone.mode === "closed") {
      this.refs.gameZone.textContent = "Final circle";
    } else {
      this.refs.gameZone.textContent =
        `P${zone.phase} ${zone.mode} · ${Math.ceil(zoneRemaining / 1_000)}s · ${zone.dps}/s`;
    }
    const outside = zone.active &&
      Math.hypot(snapshot.self.x - zone.cx, snapshot.self.y - zone.cy) > zone.r;
    this.refs.gameScreen.classList.toggle("is-outside", outside && snapshot.self.alive);

    const slots = [
      {
        root: this.refs.gameSlot1,
        name: this.refs.gameSlot1Name,
        ammo: this.refs.gameSlot1Ammo,
        progress: this.refs.gameSlot1Progress,
        weapon: snapshot.self.weapons[0],
        slot: 1,
      },
      {
        root: this.refs.gameSlot2,
        name: this.refs.gameSlot2Name,
        ammo: this.refs.gameSlot2Ammo,
        progress: this.refs.gameSlot2Progress,
        weapon: snapshot.self.weapons[1],
        slot: 2,
      },
    ];
    for (const entry of slots) {
      const active = snapshot.self.alive && snapshot.self.slot === entry.slot;
      entry.root.classList.toggle("is-active", active);
      if (entry.weapon) {
        const definition = WEAPON_DEFINITIONS[entry.weapon.id];
        const rarity = RARITY_DEFINITIONS[entry.weapon.r];
        entry.name.textContent = `${rarity.name} ${definition.name}`;
        entry.name.style.color = rarity.color;
        entry.ammo.textContent =
          entry.weapon.ammo === null
            ? "melee"
            : `${entry.weapon.ammo} / ${entry.weapon.reserve ?? 0}`;
        if (entry.weapon.reloadEnd === null) {
          entry.progress.style.width = "0%";
        } else {
          const total = Math.max(1, definition.reloadMs);
          const remaining = Math.max(0, entry.weapon.reloadEnd - Date.now());
          entry.progress.style.width = `${Math.max(0, 100 - (remaining / total) * 100)}%`;
        }
      } else {
        entry.name.textContent = "Empty";
        entry.name.style.color = "";
        entry.ammo.textContent = "find a weapon";
        entry.progress.style.width = "0%";
      }
    }

    const melee = snapshot.self.melee;
    if (melee) {
      const rarity = RARITY_DEFINITIONS[melee];
      this.refs.gameMeleeName.textContent = `${rarity.name} Melee`;
      this.refs.gameMeleeName.style.color = rarity.color;
    } else {
      this.refs.gameMeleeName.textContent = "Melee";
      this.refs.gameMeleeName.style.color = "";
    }

    const use = snapshot.self.use;
    const usingConsumable = use !== null && snapshot.self.cons !== null && use.id === snapshot.self.cons.id;
    if (usingConsumable && use) {
      const duration = Math.max(1, use.endsAt - use.startedAt);
      const remaining = Math.max(0, use.endsAt - Date.now());
      const progress = Math.max(0, Math.min(100, 100 - (remaining / duration) * 100));
      this.refs.gameConsumableName.textContent = use.id.replaceAll("_", " ");
      this.refs.gameConsumableCount.textContent = `${Math.round(progress)}%`;
      this.refs.gameConsumableProgress.style.width = `${progress}%`;
    } else if (snapshot.self.cons) {
      this.refs.gameConsumableName.textContent = snapshot.self.cons.id.replaceAll("_", " ");
      this.refs.gameConsumableCount.textContent = `x${snapshot.self.cons.count}`;
      this.refs.gameConsumableProgress.style.width = "0%";
    } else {
      this.refs.gameConsumableName.textContent = "Empty";
      this.refs.gameConsumableCount.textContent = "no item";
      this.refs.gameConsumableProgress.style.width = "0%";
    }

    const ability = snapshot.self.ab.active;
    if (ability) {
      const remaining = Math.max(0, ability.cdEnd - Date.now());
      this.refs.gameAbilityName.textContent = `${abilityName(ability.id)} L${ability.lvl}`;
      this.refs.gameAbilityMeta.textContent =
        remaining > 0 ? `${Math.ceil(remaining / 1_000)}s` : "ready";
      this.refs.gameAbilityProgress.style.width = "0%";
      this.refs.gameAbilityProgress.style.opacity = remaining > 0 ? "0" : "1";
      this.refs.gameAbilityProgress.style.background = "var(--lime)";
      this.refs.gameAbilityProgress.style.width = remaining > 0 ? "0%" : "100%";
    } else {
      this.refs.gameAbilityName.textContent = "No ability";
      this.refs.gameAbilityMeta.textContent = "--";
      this.refs.gameAbilityProgress.style.width = "0%";
    }

    this.refs.gamePassiveAbilities.textContent =
      snapshot.self.ab.passives.length > 0
        ? snapshot.self.ab.passives
            .map((passive) => `${abilityName(passive.id)} L${passive.lvl}`)
            .join(" · ")
        : "No passives yet";

    const nearbyLoot = snapshot.loot
      .map((loot) => ({
        loot,
        distance: Math.hypot(loot.x - snapshot.self.x, loot.y - snapshot.self.y),
      }))
      .filter((entry) => entry.distance <= 48)
      .sort((a, b) => a.distance - b.distance)[0]?.loot;

    const meleeLoot =
      nearbyLoot?.k === "weapon" && nearbyLoot.item === "melee" ? nearbyLoot : null;
    const meleeUpgrade =
      meleeLoot !== null &&
      meleeLoot.r !== null &&
      snapshot.self.melee !== null &&
      RARITY_ORDER.indexOf(meleeLoot.r) > RARITY_ORDER.indexOf(snapshot.self.melee);

    if (nearbyLoot && (!meleeLoot || meleeUpgrade)) {
      let prompt: string;
      if (nearbyLoot.k === "powerup") {
        const name = abilityName(nearbyLoot.item);
        const offered = nearbyLoot.lvl === 2 ? "L2" : "L1";
        if (isActiveAbilityId(nearbyLoot.item)) {
          const active = snapshot.self.ab.active;
          if (!active) {
            prompt = `E / RMB  Pick up ${name} ${offered}`;
          } else if (active.id === nearbyLoot.item) {
            prompt = active.lvl >= 2 ? `${name} is already maxed` : `E / RMB  Upgrade ${name} to L2`;
          } else {
            prompt = `E / RMB  Replace ${abilityName(active.id)} L${active.lvl} with ${name} ${offered}`;
          }
        } else {
          const existing = snapshot.self.ab.passives.find((passive) => passive.id === nearbyLoot.item);
          if (existing) {
            prompt = existing.lvl >= 2 ? `${name} is already maxed` : `E / RMB  Upgrade ${name} to L2`;
          } else if (snapshot.self.ab.passives.length < 2) {
            prompt = `E / RMB  Pick up ${name} ${offered}`;
          } else {
            let replaceIndex = 0;
            for (let index = 1; index < snapshot.self.ab.passives.length; index += 1) {
              if ((snapshot.self.ab.passives[index]?.lvl ?? 0) < (snapshot.self.ab.passives[replaceIndex]?.lvl ?? 0)) {
                replaceIndex = index;
              }
            }
            const replaced = snapshot.self.ab.passives[replaceIndex];
            prompt = replaced
              ? `E / RMB  Replace ${abilityName(replaced.id)} L${replaced.lvl} with ${name} ${offered}`
              : `E / RMB  Pick up ${name} ${offered}`;
          }
        }
      } else {
        const label = nearbyLoot.k === "weapon"
          ? `${nearbyLoot.r ? `${RARITY_DEFINITIONS[nearbyLoot.r].name} ` : ""}${WEAPON_DEFINITIONS[nearbyLoot.item as keyof typeof WEAPON_DEFINITIONS]?.name ?? nearbyLoot.item}`
          : `${nearbyLoot.item.replaceAll("_", " ")}${nearbyLoot.n && nearbyLoot.n > 1 ? ` x${nearbyLoot.n}` : ""}`;
        prompt =
          nearbyLoot.k === "ammo" || nearbyLoot.k === "armor"
            ? `${label} — auto pickup`
            : `E / RMB  Pick up ${label}${meleeUpgrade ? " upgrade" : ""}`;
      }
      this.refs.gamePrompt.textContent = prompt;
      this.refs.gamePrompt.classList.remove("hidden");
    } else {
      this.refs.gamePrompt.classList.add("hidden");
    }

    this.refs.gameHint.textContent = snapshot.self.alive
      ? "WASD move · LMB fire · R reload · 1/2 or wheel swap · F melee · E/right-click interact · Q ability · 3 consumable · Tab scores"
      : "Eliminated. Waiting for results...";

    if (!this.refs.gameScoreboard.classList.contains("hidden")) {
      this.renderScoreboard(snapshot);
    }
  }

  private renderScoreboard(snapshot: SnapshotMessage): void {
    const rows = [
      {
        name: this.gameMatch?.players.find((player) => player.id === snapshot.self.id)?.name ??
          "You",
        stats: snapshot.self.stats,
        alive: snapshot.self.alive,
        place: snapshot.self.place,
      },
      ...snapshot.players.map((player) => ({
        name: player.bot ? `${player.name} [BOT]` : player.name,
        stats: player.stats,
        alive: player.alive,
        place: player.place,
      })),
    ].sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.stats.kills !== b.stats.kills) return b.stats.kills - a.stats.kills;
      return b.stats.damage - a.stats.damage;
    });

    this.refs.gameScoreBody.replaceChildren(
      ...rows.map((row) => {
        const tr = document.createElement("tr");
        const values = [
          row.name,
          String(row.stats.kills),
          String(row.stats.npcKills),
          String(Math.round(row.stats.damage)),
          row.alive ? "Alive" : row.place ? `#${row.place}` : "Out",
        ];
        for (const value of values) {
          const td = document.createElement("td");
          td.textContent = value;
          tr.append(td);
        }
        return tr;
      }),
    );
  }

  private sendChat(input: HTMLInputElement): void {
    const text = input.value.trim();
    if (text.length === 0) return;
    if (!this.client.chat(text)) {
      this.showToast("Chat is unavailable while reconnecting.", "error");
      return;
    }
    input.value = "";
  }

  private appendChat(message: ChatMessage): void {
    const log = message.channel === "lobby" ? this.refs.lobbyChatLog : this.refs.gameChatLog;
    const item = document.createElement("div");
    item.className = "chat-item";
    const name = document.createElement("strong");
    name.textContent = `${message.name}: `;
    const text = document.createElement("span");
    text.textContent = message.text;
    item.append(name, text);
    log.append(item);
    while (log.childElementCount > 8) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  }

  private showResults(message: MatchEndMessage): void {
    const winner = message.results.find((result) => result.playerId === message.winnerId);
    this.refs.gameResultsTitle.textContent = message.draw
      ? "Draw — no survivors"
      : winner
        ? `${winner.name} wins`
        : "Match complete";
    this.refs.gameResultsList.replaceChildren(
      ...message.results.map((result) => {
        const tr = document.createElement("tr");
        const values = [
          String(result.placement),
          result.bot ? `${result.name} [BOT]` : result.name,
          String(result.kills),
          String(result.npcKills),
          String(Math.round(result.damage)),
          `${Math.round(result.survivalMs / 1_000)}s`,
        ];
        for (const value of values) {
          const td = document.createElement("td");
          td.textContent = value;
          tr.append(td);
        }
        return tr;
      }),
    );
    this.refs.gameResults.classList.remove("hidden");

    if (this.resultsTimer !== null) window.clearInterval(this.resultsTimer);
    const endsAt = Date.now() + message.resultsMs;
    const tick = (): void => {
      const remaining = Math.max(0, endsAt - Date.now());
      this.refs.gameResultsCountdown.textContent =
        remaining > 0 ? `Returning to lobby in ${Math.ceil(remaining / 1_000)}s` : "Returning to lobby...";
      if (remaining <= 0 && this.resultsTimer !== null) {
        window.clearInterval(this.resultsTimer);
        this.resultsTimer = null;
      }
    };
    tick();
    this.resultsTimer = window.setInterval(tick, 250);
  }

  private handleGameEvents(message: EventsMessage): void {
    this.gameSession?.handleEvents(message);

    for (const event of message.events) {
      if (event.k === "kill") {
        audio.play("kill");
        const killer = event.by === null ? "The zone" : this.playerName(event.by);
        const victim = this.playerName(event.victim);
        this.addKillFeed(`${killer} eliminated ${victim}`);
      } else if (event.k === "npc_kill") {
        audio.play("kill");
        if (event.by !== null) {
          this.addKillFeed(`${this.playerName(event.by)} eliminated ${event.kind}`);
        }
      } else if (event.k === "zone_phase") {
        audio.play("zone");
        this.showToast(`Zone phase ${event.phase} incoming`, "info");
      } else if (event.k === "pickup") {
        if (event.p === this.client.playerId) {
          audio.play("pickup");
          if (event.kind === "powerup") {
            const message =
              event.lvl === 2
                ? `${abilityName(event.item)} upgraded to level 2`
                : `${abilityName(event.item)} acquired`;
            this.showToast(message, "success");
          } else {
            this.showToast(`Picked up ${abilityName(event.item)}`, "success");
          }
        }
      } else if (event.k === "shot") {
        audio.play("shot");
      } else if (event.k === "hit") {
        audio.play("hit");
      } else if (event.k === "ability") {
        audio.play("ability");
      } else if (event.k === "player_left") {
        this.addKillFeed(`${event.name} disconnected`);
      } else if (event.k === "player_resumed") {
        this.addKillFeed(`${event.name} reconnected`);
      }
    }
  }

  private playerName(id: number): string {
    return this.gameMatch?.players.find((player) => player.id === id)?.name ?? `Player ${id}`;
  }

  private addKillFeed(text: string): void {
    const item = document.createElement("div");
    item.className = "killfeed-item";
    item.textContent = text;
    this.refs.gameKillfeed.append(item);
    while (this.refs.gameKillfeed.childElementCount > 5) {
      this.refs.gameKillfeed.firstElementChild?.remove();
    }
    window.setTimeout(() => item.remove(), 5_000);
  }

  private stopGame(): void {
    this.gameRequestId += 1;
    document.body.classList.remove("in-match");
    this.clearGameCountdown();
    this.gameSession?.destroy();
    this.gameSession = null;
    this.gameMatch = null;
    this.latestSnapshot = null;
    this.refs.gamePrompt.classList.add("hidden");
    this.refs.gameScoreboard.classList.add("hidden");
    this.refs.gameResults.classList.add("hidden");
    if (this.resultsTimer !== null) {
      window.clearInterval(this.resultsTimer);
      this.resultsTimer = null;
    }
    this.refs.gameCountdown.textContent = "";
    this.refs.gameCountdown.classList.remove("is-live");
    this.refs.gameKillfeed.replaceChildren();
    this.refs.gameCanvas.replaceChildren();
  }

  private handleClientEvent(event: ClientEvent): void {
    switch (event.type) {
      case "status":
        this.handleStatus(event.status);
        break;
      case "welcome":
        this.handleWelcome(event.message);
        break;
      case "lobby":
        this.lobby = event.message;
        if (event.message.matchState === "lobby" && this.screen === "game") {
          this.stopGame();
          this.showScreen("lobby");
        }
        this.renderLobby();
        break;
      case "match_start":
        void this.startGame(event.message);
        break;
      case "snapshot":
        this.updateGameHud(event.message);
        this.gameSession?.handleSnapshot(event.message);
        break;
      case "events":
        this.handleGameEvents(event.message);
        break;
      case "match_end":
        this.showResults(event.message);
        break;
      case "chat":
        this.appendChat(event.message);
        break;
      case "match_returned":
        this.stopGame();
        if (this.lobby) this.showScreen("lobby");
        this.showToast("The match returned to the lobby.", "info");
        break;
      case "error":
        this.handleServerError(event.message);
        break;
      case "close":
        this.handleClose(event.code, event.reason, event.willRetry);
        break;
      case "latency":
        this.latencyMs = event.rttMs;
        this.renderLatency();
        break;
    }
  }

  private handleStatus(status: ConnectionStatus): void {
    if (status === "open" && this.joining) {
      this.showOverlay(
        "Joining arena",
        "Waiting for the server to seat you...",
        null,
        true,
      );
    }
  }

  private handleWelcome(message: WelcomeMessage): void {
    this.joining = false;
    this.leaving = false;
    this.setJoinBusy(false);
    this.welcome = message;
    this.lobby = message.lobby;
    this.latencyMs = null;
    this.refs.passwordInput.value = "";
    this.hideOverlay();
    this.renderLobby();
    this.renderServerInfo();
    this.renderLatency();

    if (message.match && this.client.playerId !== null) {
      const matchStart: MatchStartMessage = {
        type: "match_start",
        serverTime: message.serverTime,
        startsAt: message.match.startsAt,
        seed: message.match.seed,
        mapHash: message.match.mapHash,
        players: message.match.players,
        config: {
          tickRate: message.match.tickRate,
          snapshotRate: message.match.snapshotRate,
          worldSize: message.match.worldSize,
          interestRadius: INTEREST_RADIUS,
          lootInterestRadius: LOOT_INTEREST_RADIUS,
        },
      };
      void this.startGame(matchStart);
    } else {
      this.showScreen("lobby");
    }

    if (message.resumed) {
      this.showToast("Reconnected to your match.", "success");
    }
  }

  private handleServerError(message: ErrorMessage): void {
    if (message.fatal) {
      this.joining = false;
      this.setJoinBusy(false);
      this.hideOverlay();
      this.resetToMenu();
      this.showScreen("menu");
      this.setJoinError(message.message || "The server rejected the connection.");

      if (message.code === "PASSWORD_REQUIRED" || message.code === "INVALID_PASSWORD") {
        this.showPasswordField(true);
      } else if (message.code === "INVALID_NAME") {
        this.refs.nameInput.focus();
      }
      return;
    }

    this.showToast(message.message || "The server returned an error.", "error");
  }

  private handleClose(code: number, reason: string, willRetry: boolean): void {
    this.joining = false;
    this.setJoinBusy(false);
    this.stopGame();

    if (this.leaving) {
      this.leaving = false;
      return;
    }

    if (willRetry) {
      this.showOverlay(
        "Reconnecting",
        "The lobby is holding your seat. Reconnecting automatically...",
        "Leave lobby",
        true,
      );
      this.overlayAction = () => this.leaveLobby();
      return;
    }

    const detail = describeClose(code, reason);
    const wasInLobby =
      this.screen === "lobby" ||
      this.welcome !== null ||
      this.client.playerId !== null;

    if (wasInLobby) {
      this.resetToMenu();
      this.showOverlay("Connection closed", detail, "Back to menu", false);
      this.overlayAction = () => this.hideOverlay();
      this.showToast(detail, "error");
      return;
    }

    this.hideOverlay();
    this.setJoinError(detail);
  }

  private leaveLobby(): void {
    this.hideOverlay();
    this.resetToMenu();
    this.showToast("Left the lobby.", "info");
  }

  private resetToMenu(): void {
    this.leaving = true;
    this.client.disconnect();
    this.leaving = false;

    this.stopGame();
    this.joining = false;
    this.welcome = null;
    this.lobby = null;
    this.latencyMs = null;
    this.overlayAction = null;
    this.setJoinBusy(false);
    this.setJoinError("");
    this.refs.renameError.textContent = "";
    this.refs.renameInput.value = "";
    this.showScreen("menu");
    this.renderLobby();
    this.renderServerInfo();
    this.renderLatency();
  }

  private showScreen(screen: Screen): void {
    this.screen = screen;
    this.refs.menuScreen.classList.toggle("hidden", screen !== "menu");
    this.refs.lobbyScreen.classList.toggle("hidden", screen !== "lobby");
    this.refs.gameScreen.classList.toggle("hidden", screen !== "game");
    this.renderLatency();
  }

  private renderServerInfo(): void {
    const loading = this.serverInfoLoading;
    const info = this.serverInfo;
    const summary = this.refs.serverSummary;
    summary.classList.remove("is-error", "is-warning");

    if (loading) {
      this.refs.serverPill.dataset.status = "connecting";
      this.refs.serverPillText.textContent = "Checking server";
      summary.textContent = info ? "Refreshing server..." : "Contacting server...";
      summary.title = "";
    } else if (info) {
      const full = info.players >= info.maxPlayers;
      this.refs.serverPill.dataset.status = "open";
      this.refs.serverPillText.textContent = this.lobby ? "In lobby" : "Server online";
      summary.textContent = `${info.name} · ${info.players}/${info.maxPlayers} online${
        info.passwordRequired ? " · password protected" : ""
      }${info.matchState !== "lobby" ? ` · ${formatMatchState(info.matchState).toLowerCase()}` : ""}`;
      if (full) {
        summary.classList.add("is-warning");
        summary.textContent += " · full";
      }
      summary.title = info.name;
    } else if (this.welcome) {
      this.refs.serverPill.dataset.status = "open";
      this.refs.serverPillText.textContent = "In lobby";
      summary.textContent = `${this.welcome.server.name} · connected`;
      summary.title = this.welcome.server.name;
    } else {
      this.refs.serverPill.dataset.status = "closed";
      this.refs.serverPillText.textContent = "Server offline";
      summary.classList.add("is-error");
      summary.textContent = "Server unreachable. Start it, then refresh.";
      summary.title = this.serverInfoError ?? "";
    }

    this.renderStats();
  }

  private renderLobby(): void {
    const lobby = this.lobby;
    if (!lobby) {
      this.refs.playerList.replaceChildren();
      this.refs.rosterTitle.textContent = "Players";
      this.refs.lobbyTitle.textContent = "Waiting room";
      this.refs.lobbyLede.textContent = "Join a server to see the lobby roster.";
      this.refs.startButton.disabled = true;
      this.refs.startHint.textContent = "Join a server to start a match.";
      this.refs.botControl.classList.add("hidden");
      this.renderStats();
      return;
    }

    const me = lobby.players.find((player) => player.id === this.client.playerId);
    const host = lobby.players.find((player) => player.id === lobby.hostId);
    const count = lobby.players.length;
    const effectiveBots = Math.min(lobby.bots, Math.max(0, lobby.maxPlayers - count));
    const totalParticipants = count + effectiveBots;
    const remaining = Math.max(0, lobby.minPlayers - totalParticipants);
    const isHost = lobby.hostId !== null && lobby.hostId === this.client.playerId;

    this.refs.lobbyTitle.textContent = formatMatchState(lobby.matchState);

    if (lobby.matchState === "lobby") {
      const hostText = host ? `Hosted by ${host.name}.` : "No host yet.";
      const waitText =
        remaining > 0
          ? `Waiting for ${remaining} more participant${remaining === 1 ? "" : "s"}.`
          : "Enough participants are ready.";
      const botText =
        effectiveBots > 0
          ? `${count} human${count === 1 ? "" : "s"} + ${effectiveBots} bot${effectiveBots === 1 ? "" : "s"}`
          : `${count}/${lobby.maxPlayers} humans`;
      this.refs.lobbyLede.textContent = `${hostText} ${waitText} ${botText} in the lobby.`;
    } else {
      this.refs.lobbyLede.textContent = `${host ? `Hosted by ${host.name}. ` : ""}${totalParticipants}/${lobby.maxPlayers} participants.`;
    }

    this.refs.rosterTitle.textContent = effectiveBots > 0
      ? `Humans · ${count} + ${effectiveBots} bot${effectiveBots === 1 ? "" : "s"}`
      : `Players · ${count}/${lobby.maxPlayers}`;
    this.renderPlayers(lobby);
    this.renderBotControl(lobby, isHost);

    const canStart = lobby.matchState === "lobby" && isHost && lobby.canStart;
    this.refs.startButton.disabled = !canStart;
    this.refs.startButton.title = canStart
      ? "Generate the arena and start the countdown."
      : "Only the host can start, and at least two participants are required.";

    if (lobby.matchState !== "lobby") {
      this.refs.startHint.textContent = `Match state: ${formatMatchState(lobby.matchState)}.`;
    } else if (!isHost) {
      this.refs.startHint.textContent = host
        ? `Only ${host.name} can start the match.`
        : "Waiting for a host.";
    } else if (remaining > 0) {
      this.refs.startHint.textContent = `Waiting for ${remaining} more participant${
        remaining === 1 ? "" : "s"
      }. Add bots to fill the arena.`;
    } else {
      this.refs.startHint.textContent = "Ready. Launch the countdown when everyone is set.";
    }

    if (me && document.activeElement !== this.refs.renameInput) {
      this.refs.renameInput.value = me.name;
    }

    this.renderServerInfo();
  }

  private renderBotControl(lobby: LobbyState, isHost: boolean): void {
    const editable = lobby.matchState === "lobby" && isHost;
    this.refs.botControl.classList.toggle("hidden", lobby.matchState !== "lobby");
    this.refs.botControl.classList.toggle("is-readonly", !isHost);
    this.refs.botMinus.disabled = !editable || lobby.bots <= 0;
    this.refs.botPlus.disabled = !editable || lobby.bots >= lobby.maxBots;
    this.refs.botCountInput.disabled = !editable;
    this.refs.botCountInput.max = String(lobby.maxBots);
    if (document.activeElement !== this.refs.botCountInput) {
      this.refs.botCountInput.value = String(lobby.bots);
    }
    if (lobby.matchState !== "lobby") {
      this.refs.botHint.textContent = `Bots locked for this match: ${lobby.bots}.`;
    } else if (isHost) {
      this.refs.botHint.textContent = `Bots fill empty slots. ${lobby.bots}/${lobby.maxBots} selected.`;
    } else {
      this.refs.botHint.textContent = `Only the host can change bots. ${lobby.bots} selected.`;
    }
  }

  private renderPlayers(lobby: LobbyState): void {
    const fragment = document.createDocumentFragment();

    if (lobby.players.length === 0) {
      const empty = document.createElement("li");
      empty.className = "hint";
      empty.textContent = "No players in the lobby yet.";
      fragment.append(empty);
    }

    for (const player of lobby.players) {
      const row = document.createElement("li");
      row.className = "player-row";
      if (player.id === this.client.playerId) row.classList.add("is-you");

      const color =
        PLAYER_COLORS[player.colorIndex % PLAYER_COLORS.length] ?? "#6ee7ff";
      const dot = document.createElement("span");
      dot.className = "player-color";
      dot.style.background = color;
      dot.style.color = color;

      const name = document.createElement("span");
      name.className = "player-name";
      name.textContent = player.name;
      name.title = player.name;

      const badges = document.createElement("span");
      badges.className = "player-badges";
      if (player.isHost) badges.append(createBadge("HOST", "badge-host"));
      if (player.id === this.client.playerId) {
        badges.append(createBadge("YOU", "badge-you"));
      }
      if (!player.connected) badges.append(createBadge("AWAY", "badge-muted"));

      row.append(dot, name, badges);
      fragment.append(row);
    }

    this.refs.playerList.replaceChildren(fragment);
  }

  private renderStats(): void {
    const info = this.serverInfo;
    const server = info ?? this.welcome?.server ?? null;
    const lobby = this.lobby;

    this.refs.serverName.textContent = server?.name ?? "Rogueyale Server";
    this.refs.statPlayers.textContent = lobby
      ? `${lobby.players.length}/${lobby.maxPlayers}`
      : info
        ? `${info.players}/${info.maxPlayers}`
        : "--";
    this.refs.statLatency.textContent =
      this.latencyMs === null ? "--" : `${Math.round(this.latencyMs)} ms`;
  }

  private renderLatency(): void {
    const visible = this.screen !== "menu";
    this.refs.latencyPill.classList.toggle("hidden", !visible);

    if (this.latencyMs === null) {
      this.refs.latencyPill.textContent = "-- ms";
      this.refs.latencyPill.dataset.status = "connecting";
    } else {
      const latency = Math.round(this.latencyMs);
      this.refs.latencyPill.textContent = `${latency} ms`;
      this.refs.latencyPill.dataset.status =
        latency < 120 ? "open" : latency < 240 ? "connecting" : "closed";
    }

    this.refs.statLatency.textContent =
      this.latencyMs === null ? "--" : `${Math.round(this.latencyMs)} ms`;
    this.refs.gamePing.textContent =
      this.latencyMs === null ? "-- ms" : `${Math.round(this.latencyMs)} ms`;
  }

  private showPasswordField(focus = false): void {
    this.refs.passwordField.classList.remove("hidden");
    if (focus) this.refs.passwordInput.focus();
  }

  private setJoinError(message: string): void {
    this.refs.joinError.textContent = message;
  }

  private setJoinBusy(busy: boolean): void {
    this.refs.joinButton.disabled = busy;
    this.refs.joinButtonLabel.textContent = busy ? "Connecting..." : "Enter arena";
    this.refs.nameInput.disabled = busy;
    this.refs.passwordInput.disabled = busy;
    this.refs.joinForm.setAttribute("aria-busy", busy ? "true" : "false");
  }

  private showOverlay(
    title: string,
    detail: string,
    actionLabel: string | null,
    spinner: boolean,
  ): void {
    this.refs.overlayTitle.textContent = title;
    this.refs.overlayDetail.textContent = detail;
    this.refs.overlaySpinner.classList.toggle("hidden", !spinner);
    this.overlayAction = null;

    if (actionLabel) {
      this.refs.overlayAction.textContent = actionLabel;
      this.refs.overlayAction.classList.remove("hidden");
    } else {
      this.refs.overlayAction.classList.add("hidden");
    }

    this.refs.overlay.classList.remove("hidden");
    if (actionLabel) this.refs.overlayAction.focus();
  }

  private hideOverlay(): void {
    this.refs.overlay.classList.add("hidden");
    this.refs.overlayAction.classList.add("hidden");
    this.overlayAction = null;
  }

  private showToast(message: string, kind: ToastKind): void {
    const toast = document.createElement("div");
    toast.className = `toast toast-${kind}`;
    toast.textContent = message;
    this.refs.toasts.append(toast);

    while (this.refs.toasts.children.length > 4) {
      this.refs.toasts.firstElementChild?.remove();
    }

    window.setTimeout(
      () => {
        toast.remove();
      },
      kind === "error" ? 6_500 : 4_500,
    );
  }

  private async copyInvite(): Promise<void> {
    const text = this.refs.inviteUrl.textContent?.trim() || window.location.href;

    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable.");
      await navigator.clipboard.writeText(text);
      this.showToast("Invite link copied.", "success");
    } catch {
      window.prompt("Copy this invite link:", text);
    }
  }
}
