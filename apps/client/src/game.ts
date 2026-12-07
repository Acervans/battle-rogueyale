import Phaser from "phaser";

import { audio } from "./audio";
import {
  CRATE_MAX_HP,
  CRATE_RADIUS,
  INPUT_BUTTON_FIRE,
  NPC_DEFINITIONS,
  VISION_RADIUS,
  abilityName,
  isActiveAbilityId,
  PLAYER_COLORS,
  PLAYER_RADIUS,
  RARITY_DEFINITIONS,
  WEAPON_DEFINITIONS,
  segmentCircleHit,
  segmentRectHit,
  type CollisionWorld,
  type EventsMessage,
  type GameEvent,
  type InputAction,
  type InputMessage,
  type MapDescriptor,
  type LootView,
  type MatchStartMessage,
  type MovementBody,
  type NpcView,
  type SelfState,
  type SnapshotMessage,
  generateMap,
  verifyMapHash,
  stepPlayerMovement,
} from "@brr/shared";

interface ArenaConfig {
  map: MapDescriptor;
  players: MatchStartMessage["players"];
  playerId: number;
  activeAt: number;
  screenShake: boolean;
  showFps: boolean;
  sendInput: (input: InputMessage) => void;
  sendSpectate: (targetId: number) => void;
}

interface PlayerVisual {
  container: Phaser.GameObjects.Container;
  aimLine: Phaser.GameObjects.Rectangle;
}

interface RemotePlayer extends PlayerVisual {
  targetX: number;
  targetY: number;
  targetA: number;
  alive: boolean;
  queue: Array<{ x: number; y: number; a: number; at: number }>;
}

interface CrateVisual {
  container: Phaser.GameObjects.Container;
  hpBack: Phaser.GameObjects.Rectangle;
  hpBar: Phaser.GameObjects.Rectangle;
}

export interface GameSessionOptions {
  parent: HTMLElement;
  match: MatchStartMessage;
  playerId: number;
  sendInput: (input: InputMessage) => boolean;
  sendSpectate?: (targetId: number) => void;
  screenShake?: boolean;
  showFps?: boolean;
  onError?: (message: string) => void;
}

const INPUT_INTERVAL_MS = 1_000 / 30;
const REMOTE_LERP = 14;
const REMOTE_BUFFER_MS = 100;

class ArenaScene extends Phaser.Scene {
  private config: ArenaConfig | null = null;
  private collisionWorld: CollisionWorld | null = null;
  private created = false;
  private snapshot: SnapshotMessage | null = null;
  private local: MovementBody | null = null;
  private localVisual: PlayerVisual | null = null;
  private localAim = 0;
  private readonly remotes = new Map<number, RemotePlayer>();
  private readonly npcVisuals = new Map<
    number,
    { container: Phaser.GameObjects.Container; hpBar: Phaser.GameObjects.Rectangle }
  >();
  private keys: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    upArrow: Phaser.Input.Keyboard.Key;
    downArrow: Phaser.Input.Keyboard.Key;
    leftArrow: Phaser.Input.Keyboard.Key;
    rightArrow: Phaser.Input.Keyboard.Key;
    reload: Phaser.Input.Keyboard.Key;
    interact: Phaser.Input.Keyboard.Key;
    ability: Phaser.Input.Keyboard.Key;
    swap1: Phaser.Input.Keyboard.Key;
    swap2: Phaser.Input.Keyboard.Key;
    melee: Phaser.Input.Keyboard.Key;
    consumable: Phaser.Input.Keyboard.Key;
  } | null = null;
  private inputAccumulator = 0;
  private seq = 0;
  private clientTick = 0;
  private pendingActions: InputAction[] = [];
  private readonly lootVisuals = new Map<number, Phaser.GameObjects.Container>();
  private readonly crateVisuals = new Map<number, CrateVisual>();
  private readonly crateSnapshotIds = new Set<number>();
  private zoneGraphics: Phaser.GameObjects.Graphics | null = null;
  private visionRing: Phaser.GameObjects.Graphics | null = null;
  private localUseRing: Phaser.GameObjects.Graphics | null = null;
  private localUseText: Phaser.GameObjects.Text | null = null;
  private lastWheelSwapAt = 0;
  private minimapStatic: Phaser.GameObjects.Graphics | null = null;
  private minimapDynamic: Phaser.GameObjects.Graphics | null = null;
  private debugText: Phaser.GameObjects.Text | null = null;
  private readonly resetKeys = (): void => {
    this.input.keyboard?.resetKeys();
  };

  constructor() {
    super({ key: "arena" });
  }

  configure(config: ArenaConfig): void {
    this.config = config;
    this.collisionWorld = {
      worldSize: config.map.worldSize,
      obstacles: config.map.obstacles,
      crates: config.map.crates,
    };
  }

  create(): void {
    const config = this.config;
    if (!config) return;

    const { map } = config;
    this.cameras.main.setBackgroundColor(0x070a12);
    this.cameras.main.setBounds(0, 0, map.worldSize, map.worldSize);
    this.cameras.main.centerOn(map.worldSize / 2, map.worldSize / 2);
    this.cameras.main.roundPixels = true;

    this.drawMap(map);
    this.zoneGraphics = this.add.graphics().setDepth(5);
    this.visionRing = this.add.graphics().setDepth(4);
    this.createCrateVisuals(map);
    this.createMinimap(map);

    window.addEventListener("blur", this.resetKeys);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener("blur", this.resetKeys);
    });

    const keyboard = this.input.keyboard;
    if (keyboard) {
      this.keys = keyboard.addKeys({
        up: Phaser.Input.Keyboard.KeyCodes.W,
        down: Phaser.Input.Keyboard.KeyCodes.S,
        left: Phaser.Input.Keyboard.KeyCodes.A,
        right: Phaser.Input.Keyboard.KeyCodes.D,
        upArrow: Phaser.Input.Keyboard.KeyCodes.UP,
        downArrow: Phaser.Input.Keyboard.KeyCodes.DOWN,
        leftArrow: Phaser.Input.Keyboard.KeyCodes.LEFT,
        rightArrow: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        reload: Phaser.Input.Keyboard.KeyCodes.R,
        interact: Phaser.Input.Keyboard.KeyCodes.E,
        ability: Phaser.Input.Keyboard.KeyCodes.Q,
        swap1: Phaser.Input.Keyboard.KeyCodes.ONE,
        swap2: Phaser.Input.Keyboard.KeyCodes.TWO,
        melee: Phaser.Input.Keyboard.KeyCodes.F,
        consumable: Phaser.Input.Keyboard.KeyCodes.THREE,
      }) as typeof this.keys;
    }

    this.input.mouse?.disableContextMenu();
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      const self = this.snapshot?.self;
      if (!self) return;
      if (pointer.rightButtonDown() && self.alive) {
        this.queueAction("interact");
        return;
      }
      if (self.alive || self.spectating === null) return;
      const world = pointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
      let bestId: number | null = null;
      let bestDistance = PLAYER_RADIUS * 2.6;
      for (const [id, remote] of this.remotes) {
        const distance = Math.hypot(remote.container.x - world.x, remote.container.y - world.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestId = id;
        }
      }
      if (bestId !== null) this.config?.sendSpectate(bestId);
    });
    this.input.on(
      "wheel",
      (
        _pointer: Phaser.Input.Pointer,
        _objects: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number,
      ) => {
        const self = this.snapshot?.self;
        if (!self?.alive || deltaY === 0) return;
        const now = performance.now();
        if (now - this.lastWheelSwapAt < 120) return;
        const otherSlot = self.slot === 1 ? 2 : 1;
        if (!self.weapons[otherSlot - 1]) return;
        this.lastWheelSwapAt = now;
        this.queueAction(otherSlot === 1 ? "swap1" : "swap2");
      },
    );
    if (config.showFps || new URLSearchParams(window.location.search).has("debug")) {
      this.debugText = this.add
        .text(12, 12, "", {
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          color: "#8fb4d9",
          backgroundColor: "#05070dcc",
          padding: { x: 6, y: 4 },
        })
        .setScrollFactor(0)
        .setDepth(2000);
    }

    this.created = true;
    if (this.snapshot) this.applySnapshot(this.snapshot);
  }

  applySnapshot(snapshot: SnapshotMessage): void {
    this.snapshot = snapshot;
    if (!this.created) return;

    this.applyLocal(snapshot.self);
    this.applyRemotes(snapshot);
    this.applyNpcs(snapshot.npcs);
    this.applyLoot(snapshot.loot);
    this.crateSnapshotIds.clear();
    for (const crate of snapshot.crates) this.crateSnapshotIds.add(crate.id);
    this.updateCrateHealth(snapshot);
    this.drawZone(snapshot);
  }

  override update(_time: number, delta: number): void {
    if (!this.created || !this.config || !this.collisionWorld) return;

    const dt = Math.min(50, delta) / 1_000;
    const active = performance.now() >= this.config.activeAt;

    if (active) this.queueActions();

    if (active && this.local && this.snapshot?.self.alive) {
      const input = this.readMovement();
      this.localAim = this.readAim();
      stepPlayerMovement(this.local, input, dt, this.collisionWorld);
      this.inputAccumulator += delta;

      if (this.inputAccumulator >= INPUT_INTERVAL_MS) {
        this.inputAccumulator %= INPUT_INTERVAL_MS;
        this.seq += 1;
        this.clientTick += 1;
        const buttons = this.input.activePointer.leftButtonDown() ? INPUT_BUTTON_FIRE : 0;
        this.config.sendInput({
          type: "input",
          seq: this.seq,
          clientTick: this.clientTick,
          moveX: input.moveX,
          moveY: input.moveY,
          aim: this.localAim,
          buttons,
          actions: this.pendingActions.splice(0),
        });
      }
    } else if (!active) {
      this.pendingActions.length = 0;
    }

    if (this.localVisual && this.local) {
      this.localVisual.container.setPosition(this.local.x, this.local.y);
      this.localVisual.aimLine.rotation = this.localAim;
    }

    this.updateVision();
    this.updateLocalUse();

    const now = performance.now();
    const lerp = 1 - Math.exp(-REMOTE_LERP * dt);
    for (const remote of this.remotes.values()) {
      while (remote.queue.length > 0 && (remote.queue[0]?.at ?? Infinity) <= now) {
        const next = remote.queue.shift();
        if (next) {
          remote.targetX = next.x;
          remote.targetY = next.y;
          remote.targetA = next.a;
        }
      }

      remote.container.x += (remote.targetX - remote.container.x) * lerp;
      remote.container.y += (remote.targetY - remote.container.y) * lerp;
      remote.aimLine.rotation = Phaser.Math.Angle.RotateTo(
        remote.aimLine.rotation,
        remote.targetA,
        10 * dt,
      );
      const alpha = this.visionAlpha(remote.container.x, remote.container.y) *
        (remote.alive ? 1 : 0.3);
      remote.container.setAlpha(alpha);
      remote.container.setVisible(alpha > 0.01);
    }

    for (const visual of this.npcVisuals.values()) {
      const alpha = this.visionAlpha(visual.container.x, visual.container.y);
      visual.container.setAlpha(alpha);
      visual.container.setVisible(alpha > 0.01);
    }

    for (const container of this.lootVisuals.values()) {
      const alpha = this.visionAlpha(container.x, container.y);
      container.setAlpha(alpha);
      container.setVisible(alpha > 0.01);
    }

    for (const [id, visual] of this.crateVisuals) {
      const alpha = this.crateSnapshotIds.has(id)
        ? this.visionAlpha(visual.container.x, visual.container.y)
        : 0;
      visual.container.setAlpha(alpha);
      visual.container.setVisible(alpha > 0.01);
    }

    this.updateMinimap();

    if (this.debugText) {
      this.debugText.setText(
        [
          `fps ${Math.round(this.game.loop.actualFps)}`,
          `local ${this.local ? `${Math.round(this.local.x)},${Math.round(this.local.y)}` : "--"}`,
          `remotes ${this.remotes.size}`,
          `tick ${this.snapshot?.tick ?? 0}`,
        ].join("\n"),
      );
    }
  }

  handleEvents(message: EventsMessage): void {
    if (!this.created) return;
    for (const event of message.events) this.showEvent(event);
  }

  private showEvent(event: GameEvent): void {
    switch (event.k) {
      case "shot":
        this.showShot(event);
        break;
      case "hit":
        this.showHit(event);
        break;
      case "kill":
        if (this.config?.screenShake) this.cameras.main.shake(100, 0.003);
        break;
      case "npc_kill": {
        const visual = this.npcVisuals.get(event.npc);
        if (visual) this.showBurst(visual.container.x, visual.container.y, 0xff8787);
        break;
      }
      case "ability":
        this.showAbility(event);
        break;
      case "crate_break": {
        this.showBurst(event.x, event.y, 0xffd166);
        const visual = this.crateVisuals.get(event.id);
        visual?.container.destroy();
        this.crateVisuals.delete(event.id);
        if (this.collisionWorld?.crates) {
          this.collisionWorld = {
            ...this.collisionWorld,
            crates: this.collisionWorld.crates.filter((crate) => crate.id !== event.id),
          };
        }
        break;
      }
      default:
        break;
    }
  }

  private showShot(event: Extract<GameEvent, { k: "shot" }>): void {
    const definition = WEAPON_DEFINITIONS[event.w];
    const maxLength = Math.min(definition.range, 900);
    const length = definition.melee
      ? maxLength
      : this.tracerLength(event.x, event.y, event.a, maxLength);
    const color = definition.melee ? 0xffd166 : 0xfff0b3;

    const tracer = this.add
      .rectangle(event.x, event.y, length, definition.melee ? 4 : 2, color, 0.55)
      .setOrigin(0, 0.5)
      .setRotation(event.a)
      .setDepth(15);
    this.tweens.add({
      targets: tracer,
      alpha: 0,
      duration: definition.melee ? 140 : 90,
      onComplete: () => tracer.destroy(),
    });

    const flash = this.add
      .circle(event.x, event.y, definition.melee ? 10 : 6, color, 0.9)
      .setDepth(16);
    this.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.8,
      duration: 100,
      onComplete: () => flash.destroy(),
    });
  }

  private tracerLength(x: number, y: number, angle: number, maxLength: number): number {
    if (!this.collisionWorld || maxLength <= 0) return maxLength;
    const bx = x + Math.cos(angle) * maxLength;
    const by = y + Math.sin(angle) * maxLength;
    let best = 1;

    for (const obstacle of this.collisionWorld.obstacles) {
      const hit =
        obstacle.kind === "rect"
          ? segmentRectHit(x, y, bx, by, obstacle.x, obstacle.y, obstacle.w, obstacle.h)
          : segmentCircleHit(x, y, bx, by, obstacle.x, obstacle.y, obstacle.r);
      if (hit && hit.t < best) best = hit.t;
    }

    for (const crate of this.collisionWorld.crates ?? []) {
      const hit = segmentCircleHit(x, y, bx, by, crate.x, crate.y, CRATE_RADIUS);
      if (hit && hit.t < best) best = hit.t;
    }

    return maxLength * Math.max(0, best);
  }

  private showHit(event: Extract<GameEvent, { k: "hit" }>): void {
    const color = event.t === this.config?.playerId ? "#ff6b6b" : "#ffd166";
    const text = this.add
      .text(event.x, event.y - 22, `${Math.round(event.dmg)}`, {
        fontFamily: "ui-monospace, monospace",
        fontSize: "14px",
        color,
        stroke: "#05070d",
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(30);
    this.tweens.add({
      targets: text,
      y: text.y - 22,
      alpha: 0,
      duration: 520,
      onComplete: () => text.destroy(),
    });

    if (event.t === this.config?.playerId) {
      this.cameras.main.flash(90, 120, 20, 20);
    }
  }

  private showAbility(event: Extract<GameEvent, { k: "ability" }>): void {
    if (event.id === "shockwave") {
      const ring = this.add
        .circle(event.x, event.y, 16, 0x62f3ff, 0.08)
        .setStrokeStyle(4, 0x62f3ff, 0.8)
        .setDepth(19);
      this.tweens.add({
        targets: ring,
        scale: 14,
        alpha: 0,
        duration: 420,
        onComplete: () => ring.destroy(),
      });
      return;
    }

    const target =
      event.p === this.config?.playerId ? this.localVisual : this.remotes.get(event.p);
    const x = target?.container.x ?? event.x;
    const y = target?.container.y ?? event.y;
    if (event.id === "shield") {
      const bubble = this.add
        .circle(x, y, PLAYER_RADIUS + 10, 0x6ee7ff, 0.12)
        .setStrokeStyle(3, 0x6ee7ff, 0.85)
        .setDepth(21);
      this.tweens.add({
        targets: bubble,
        alpha: 0,
        scale: 1.35,
        duration: 520,
        onComplete: () => bubble.destroy(),
      });
      return;
    }
    if (event.id === "heal") {
      const aura = this.add
        .circle(x, y, PLAYER_RADIUS + 4, 0x69db7c, 0.25)
        .setDepth(19);
      this.tweens.add({
        targets: aura,
        y: y - 18,
        alpha: 0,
        duration: 640,
        onComplete: () => aura.destroy(),
      });
      return;
    }
    this.showBurst(event.x, event.y, 0x62f3ff);
  }

  private showBurst(x: number, y: number, color: number): void {
    const circle = this.add.circle(x, y, 10, color, 0.7).setDepth(18);
    this.tweens.add({
      targets: circle,
      alpha: 0,
      scale: 3,
      duration: 220,
      onComplete: () => circle.destroy(),
    });
  }

  private queueAction(action: InputAction): void {
    if (this.pendingActions.includes(action)) return;
    if (this.pendingActions.length < 4) this.pendingActions.push(action);
  }

  private queueActions(): void {
    const keys = this.keys;
    if (!keys) return;

    const queue = (action: InputAction, key: Phaser.Input.Keyboard.Key): void => {
      if (Phaser.Input.Keyboard.JustDown(key)) this.queueAction(action);
    };

    if (Phaser.Input.Keyboard.JustDown(keys.reload)) audio.play("reload");
    queue("reload", keys.reload);
    queue("interact", keys.interact);
    queue("ability", keys.ability);
    queue("swap1", keys.swap1);
    queue("swap2", keys.swap2);
    queue("melee", keys.melee);
    queue("consumable", keys.consumable);
  }

  private visionAlpha(x: number, y: number): number {
    if (!this.local || !this.snapshot?.self.alive) return 1;
    const distance = Math.hypot(x - this.local.x, y - this.local.y);
    const fadeStart = VISION_RADIUS * 0.78;
    if (distance <= fadeStart) return 1;
    return Math.max(0, Math.min(1, 1 - (distance - fadeStart) / (VISION_RADIUS - fadeStart)));
  }

  private updateVision(): void {
    const graphics = this.visionRing;
    if (!graphics) return;
    graphics.clear();
    if (!this.local || !this.snapshot?.self.alive) return;
    graphics.lineStyle(1, 0x6ee7ff, 0.09);
    graphics.strokeCircle(this.local.x, this.local.y, VISION_RADIUS);
    graphics.lineStyle(1, 0x6ee7ff, 0.035);
    graphics.strokeCircle(this.local.x, this.local.y, VISION_RADIUS - 18);
  }

  private updateLocalUse(): void {
    const use = this.snapshot?.self.use;
    if (!use || !this.local || !this.snapshot?.self.alive) {
      this.localUseRing?.clear();
      this.localUseText?.setVisible(false);
      return;
    }

    const now = Date.now();
    const duration = Math.max(1, use.endsAt - use.startedAt);
    const progress = Math.max(0, Math.min(1, (now - use.startedAt) / duration));
    const color = use.effect === "heal" ? 0x69db7c : 0x6ea8ff;

    if (!this.localUseRing) this.localUseRing = this.add.graphics().setDepth(22);
    const ring = this.localUseRing;
    ring.clear();
    ring.lineStyle(4, 0x05070d, 0.65);
    ring.strokeCircle(this.local.x, this.local.y, PLAYER_RADIUS + 11);
    ring.lineStyle(4, color, 0.95);
    ring.beginPath();
    ring.arc(
      this.local.x,
      this.local.y,
      PLAYER_RADIUS + 11,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * progress,
    );
    ring.strokePath();

    if (!this.localUseText) {
      this.localUseText = this.add
        .text(0, 0, "", {
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          color: "#f4f8ff",
          stroke: "#05070d",
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(23);
    }
    this.localUseText
      .setPosition(this.local.x, this.local.y - PLAYER_RADIUS - 30)
      .setText(`${use.id.replaceAll("_", " ")} ${Math.round(progress * 100)}%`)
      .setVisible(true);
  }

  private applyLocal(self: SelfState): void {
    if (!this.config) return;

    if (!this.local || !self.alive) {
      this.local = { x: self.x, y: self.y, vx: self.vx, vy: self.vy };
    } else {
      const dx = self.x - this.local.x;
      const dy = self.y - this.local.y;
      const error = Math.hypot(dx, dy);

      if (error > 48) {
        this.local.x = self.x;
        this.local.y = self.y;
        this.local.vx = self.vx;
        this.local.vy = self.vy;
      } else {
        this.local.x += dx * 0.22;
        this.local.y += dy * 0.22;
      }
    }

    if (!this.localVisual) {
      const me = this.config.players.find((player) => player.id === this.config?.playerId);
      const color = PLAYER_COLORS[(me?.colorIndex ?? 0) % PLAYER_COLORS.length] ?? "#6ee7ff";
      this.localVisual = this.createPlayerVisual(me?.name ?? "You", color);
      this.localVisual.container.setDepth(20);
      this.cameras.main.startFollow(this.localVisual.container, true, 0.14, 0.14);
      this.localVisual.container.setPosition(self.x, self.y);
    }

    this.localVisual.container.setVisible(self.alive);
    this.localVisual.container.setAlpha(self.alive ? 1 : 0.35);
  }

  private applyRemotes(snapshot: SnapshotMessage): void {
    const seen = new Set<number>();
    const now = performance.now();

    for (const player of snapshot.players) {
      seen.add(player.id);
      let remote = this.remotes.get(player.id);
      if (!remote) {
        const color = PLAYER_COLORS[player.ci % PLAYER_COLORS.length] ?? "#8b9dff";
        const visual = this.createPlayerVisual(player.name, color);
        remote = {
          ...visual,
          targetX: player.x,
          targetY: player.y,
          targetA: player.a,
          alive: player.alive,
          queue: [],
        };
        remote.container.setPosition(player.x, player.y);
        remote.aimLine.rotation = player.a;
        this.remotes.set(player.id, remote);
      }

      remote.alive = player.alive;
      remote.queue.push({ x: player.x, y: player.y, a: player.a, at: now + REMOTE_BUFFER_MS });
      if (remote.queue.length > 4) remote.queue.shift();
    }

    for (const [id, remote] of this.remotes) {
      if (seen.has(id)) continue;
      remote.container.destroy();
      this.remotes.delete(id);
    }
  }

  private createPlayerVisual(name: string, color: string): PlayerVisual {
    const container = this.add.container(0, 0).setDepth(10);
    const halo = this.add
      .circle(0, 0, PLAYER_RADIUS + 6, 0x000000, 0)
      .setStrokeStyle(2, Phaser.Display.Color.HexStringToColor(color).color, 0.35);
    const aimLine = this.add
      .rectangle(0, 0, PLAYER_RADIUS + 20, 3, 0xffffff, 0.82)
      .setOrigin(0, 0.5);
    const body = this.add
      .circle(0, 0, PLAYER_RADIUS, Phaser.Display.Color.HexStringToColor(color).color, 1)
      .setStrokeStyle(2, 0xffffff, 0.82);
    const label = this.add
      .text(0, -PLAYER_RADIUS - 20, name, {
        fontFamily: "ui-monospace, monospace",
        fontSize: "12px",
        color: "#e8f0ff",
        stroke: "#05070d",
        strokeThickness: 4,
      })
      .setOrigin(0.5, 0.5);

    container.add([halo, aimLine, body, label]);
    return { container, aimLine };
  }

  private drawZone(snapshot: SnapshotMessage): void {
    const graphics = this.zoneGraphics;
    if (!graphics) return;
    const zone = snapshot.zone;
    graphics.clear();
    if (!zone.active) return;

    graphics.lineStyle(3, 0xff6b6b, 0.55);
    graphics.strokeCircle(zone.cx, zone.cy, zone.r);
    graphics.fillStyle(0xff6b6b, 0.02);
    graphics.fillCircle(zone.cx, zone.cy, zone.r);

    if (zone.phase < 5 && zone.nr < zone.r) {
      graphics.lineStyle(2, 0xffd166, 0.42);
      graphics.strokeCircle(zone.ncx, zone.ncy, zone.nr);
      graphics.lineStyle(1, 0xffd166, 0.16);
      graphics.lineBetween(zone.cx, zone.cy, zone.ncx, zone.ncy);
    }
  }

  private applyNpcs(npcs: NpcView[]): void {
    const seen = new Set<number>();
    for (const npc of npcs) {
      seen.add(npc.id);
      const definition = NPC_DEFINITIONS[npc.k];
      let visual = this.npcVisuals.get(npc.id);
      if (!visual) {
        const container = this.add.container(npc.x, npc.y).setDepth(9);
        const color = Phaser.Display.Color.HexStringToColor(definition.color).color;
        let body: Phaser.GameObjects.Shape;
        if (definition.shape === "triangle") {
          body = this.add.triangle(0, 0, 0, 20, 11, -14, 22, 20, color, 1);
        } else if (definition.shape === "diamond") {
          body = this.add.rectangle(0, 0, 22, 22, color, 1).setRotation(Math.PI / 4);
        } else {
          body = this.add.circle(0, 0, definition.radius, color, 1);
        }
        body.setStrokeStyle(2, 0x05070d, 0.8);
        const label = this.add
          .text(0, -definition.radius - 16, definition.name, {
            fontFamily: "ui-monospace, monospace",
            fontSize: "10px",
            color: "#ffe3d0",
            stroke: "#05070d",
            strokeThickness: 3,
          })
          .setOrigin(0.5);
        const hpBar = this.add
          .rectangle(0, -definition.radius - 7, 30, 3, 0xff6b6b, 0.9)
          .setOrigin(0, 0.5)
          .setX(-15);
        container.add([body, label, hpBar]);
        visual = { container, hpBar };
        this.npcVisuals.set(npc.id, visual);
      }
      visual.container.setPosition(npc.x, npc.y);
      visual.container.rotation = 0;
      const ratio = Math.max(0, Math.min(1, npc.hp / Math.max(1, npc.mhp)));
      visual.hpBar.width = 30 * ratio;
      visual.hpBar.setVisible(ratio < 1);
      const body = visual.container.list[0] as Phaser.GameObjects.Shape | undefined;
      body?.setRotation(npc.a);
    }

    for (const [id, visual] of this.npcVisuals) {
      if (seen.has(id)) continue;
      visual.container.destroy();
      this.npcVisuals.delete(id);
    }
  }

  private createCrateVisuals(map: MapDescriptor): void {
    for (const crate of map.crates) {
      const container = this.add.container(crate.x, crate.y).setDepth(6);
      const box = this.add
        .rectangle(0, 0, CRATE_RADIUS * 2, CRATE_RADIUS * 2, 0xc9973d, 0.95)
        .setStrokeStyle(2, 0xffd166, 0.7);
      const mark = this.add
        .text(0, 0, "?", {
          fontFamily: "ui-monospace, monospace",
          fontSize: "14px",
          color: "#2a1b05",
          fontStyle: "bold",
        })
        .setOrigin(0.5);
      const hpBack = this.add
        .rectangle(0, CRATE_RADIUS + 7, 40, 5, 0x05070d, 0.8)
        .setOrigin(0.5)
        .setVisible(false);
      const hpBar = this.add
        .rectangle(-19, CRATE_RADIUS + 7, 38, 3, 0xffd166, 0.95)
        .setOrigin(0, 0.5)
        .setVisible(false);
      container.add([box, mark, hpBack, hpBar]);
      this.crateVisuals.set(crate.id, { container, hpBack, hpBar });
    }
  }

  private updateCrateHealth(snapshot: SnapshotMessage): void {
    for (const crate of snapshot.crates) {
      const visual = this.crateVisuals.get(crate.id);
      if (!visual) continue;
      const ratio = Math.max(0, Math.min(1, crate.hp / CRATE_MAX_HP));
      const damaged = ratio < 1 && ratio > 0;
      visual.hpBack.setVisible(damaged);
      visual.hpBar.setVisible(damaged);
      visual.hpBar.setSize(38 * ratio, 3);
      visual.hpBar.fillColor =
        ratio > 0.6 ? 0xffd166 : ratio > 0.3 ? 0xffa94d : 0xff6b6b;
    }
  }

  private lootColor(loot: LootView): number {
    if (loot.r) {
      return Phaser.Display.Color.HexStringToColor(RARITY_DEFINITIONS[loot.r].color).color;
    }
    switch (loot.k) {
      case "ammo":
        return 0xffd166;
      case "armor":
        return 0x6ea8ff;
      case "consumable":
        return 0x74e08a;
      case "powerup":
        return isActiveAbilityId(loot.item) ? 0x62f3ff : 0xffb84d;
      default:
        return 0xe8f0ff;
    }
  }

  private lootSymbol(loot: LootView): string {
    if (loot.r) {
      switch (RARITY_DEFINITIONS[loot.r].shape) {
        case "square":
          return "■";
        case "diamond":
          return "◆";
        case "triangle":
          return "▲";
        case "star":
          return "★";
        default:
          return "●";
      }
    }
    switch (loot.k) {
      case "ammo":
        return "▾";
      case "armor":
        return "▣";
      case "consumable":
        return "✚";
      case "powerup":
        return "★";
      default:
        return "●";
    }
  }

  private lootLabel(loot: LootView): string {
    const count = loot.n !== null && loot.n > 1 ? ` x${loot.n}` : "";
    switch (loot.k) {
      case "weapon": {
        const weapon = WEAPON_DEFINITIONS[loot.item as keyof typeof WEAPON_DEFINITIONS];
        const rarity = loot.r ? RARITY_DEFINITIONS[loot.r] : null;
        return `${rarity ? `${rarity.name} ` : ""}${weapon?.name ?? loot.item}`;
      }
      case "ammo":
        return `${loot.item} ammo${count}`;
      case "armor":
        return `Armor plate${count}`;
      case "powerup": {
        const level = loot.lvl ? ` L${loot.lvl}` : "";
        return `${isActiveAbilityId(loot.item) ? "Active" : "Passive"}: ${abilityName(loot.item)}${level}`;
      }
      default:
        return `${loot.item.replaceAll("_", " ")}${count}`;
    }
  }

  private applyLoot(loot: LootView[]): void {
    const seen = new Set<number>();
    for (const item of loot) {
      seen.add(item.id);
      const color = this.lootColor(item);
      let container = this.lootVisuals.get(item.id);
      if (!container) {
        container = this.add.container(item.x, item.y).setDepth(8);
        const beam = this.add
          .rectangle(0, -14, 3, 34, color, 0.32)
          .setOrigin(0.5, 1);
        const base = this.add.circle(0, 0, 8, 0x05070d, 0.72).setStrokeStyle(2, color, 0.9);
        const icon = this.add
          .text(0, -1, this.lootSymbol(item), {
            fontFamily: "ui-monospace, monospace",
            fontSize: "10px",
            color: "#f4f8ff",
          })
          .setOrigin(0.5);
        const label = this.add
          .text(0, 16, this.lootLabel(item), {
            fontFamily: "ui-monospace, monospace",
            fontSize: "9px",
            color: "#d8e6fb",
            backgroundColor: "#05070dbb",
            padding: { x: 3, y: 1 },
          })
          .setOrigin(0.5, 0);
        container.add([beam, base, icon, label]);
        container.setData("label", label);
        this.lootVisuals.set(item.id, container);
      }
      container.setPosition(item.x, item.y);
      const label = container.getData("label") as Phaser.GameObjects.Text | undefined;
      label?.setText(this.lootLabel(item));
    }

    for (const [id, container] of this.lootVisuals) {
      if (seen.has(id)) continue;
      container.destroy();
      this.lootVisuals.delete(id);
    }
  }

  private readMovement(): { moveX: number; moveY: number } {
    const keys = this.keys;
    if (!keys) return { moveX: 0, moveY: 0 };

    const left = keys.left.isDown || keys.leftArrow.isDown;
    const right = keys.right.isDown || keys.rightArrow.isDown;
    const up = keys.up.isDown || keys.upArrow.isDown;
    const down = keys.down.isDown || keys.downArrow.isDown;

    return {
      moveX: (right ? 1 : 0) - (left ? 1 : 0),
      moveY: (down ? 1 : 0) - (up ? 1 : 0),
    };
  }

  private readAim(): number {
    if (!this.local) return 0;
    const pointer = this.input.activePointer.positionToCamera(
      this.cameras.main,
    ) as Phaser.Math.Vector2;
    return Math.atan2(pointer.y - this.local.y, pointer.x - this.local.x);
  }

  private createMinimap(map: MapDescriptor): void {
    this.minimapStatic = this.add.graphics().setDepth(1000).setScrollFactor(0);
    this.minimapDynamic = this.add.graphics().setDepth(1001).setScrollFactor(0);
    this.drawMinimapStatic(map);
    this.layoutMinimap();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layoutMinimap, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layoutMinimap, this);
    });
  }

  private minimapRect(): { x: number; y: number; size: number } {
    const camera = this.cameras.main;
    if (camera.width < 680) {
      const size = 96;
      return {
        x: camera.width - size - 12,
        y: camera.height - size - 320,
        size,
      };
    }
    const size = Math.min(150, Math.max(110, Math.min(camera.width, camera.height) * 0.18));
    return {
      x: camera.width - size - 18,
      y: camera.height - size - 18,
      size,
    };
  }

  private layoutMinimap(): void {
    if (!this.minimapStatic || !this.minimapDynamic) return;
    this.drawMinimapStatic(this.config?.map ?? null);
  }

  private drawMinimapStatic(map: MapDescriptor | null): void {
    const graphics = this.minimapStatic;
    if (!graphics || !map) return;

    const { x, y, size } = this.minimapRect();
    const scale = size / map.worldSize;
    graphics.clear();
    graphics.fillStyle(0x05070d, 0.82);
    graphics.fillRoundedRect(x, y, size, size, 8);
    graphics.lineStyle(1, 0x6ee7ff, 0.4);
    graphics.strokeRoundedRect(x, y, size, size, 8);

    for (const poi of map.pois) {
      graphics.fillStyle(0x2b5a75, 0.7);
      graphics.fillRect(
        x + (poi.x - poi.w / 2) * scale,
        y + (poi.y - poi.h / 2) * scale,
        Math.max(2, poi.w * scale),
        Math.max(2, poi.h * scale),
      );
    }

    graphics.lineStyle(1, 0x6ee7ff, 0.2);
    graphics.strokeCircle(x + size / 2, y + size / 2, (size / 2) * 0.98);
  }

  private updateMinimap(): void {
    const graphics = this.minimapDynamic;
    const map = this.config?.map;
    if (!graphics || !map) return;

    const { x, y, size } = this.minimapRect();
    const scale = size / map.worldSize;
    graphics.clear();

    if (this.local) {
      graphics.fillStyle(0xa9e34b, 1);
      graphics.fillCircle(x + this.local.x * scale, y + this.local.y * scale, 3.5);
      graphics.lineStyle(1, 0x05070d, 1);
      graphics.strokeCircle(x + this.local.x * scale, y + this.local.y * scale, 4.5);
    }

    for (const remote of this.remotes.values()) {
      if (
        this.local &&
        Math.hypot(remote.container.x - this.local.x, remote.container.y - this.local.y) >
          VISION_RADIUS
      ) {
        continue;
      }
      graphics.fillStyle(0xff6b6b, 0.9);
      graphics.fillCircle(
        x + remote.container.x * scale,
        y + remote.container.y * scale,
        2.5,
      );
    }

    for (const visual of this.npcVisuals.values()) {
      if (
        this.local &&
        Math.hypot(visual.container.x - this.local.x, visual.container.y - this.local.y) >
          VISION_RADIUS
      ) {
        continue;
      }
      graphics.fillStyle(0xffa94d, 0.9);
      graphics.fillCircle(
        x + visual.container.x * scale,
        y + visual.container.y * scale,
        2,
      );
    }

    const zone = this.snapshot?.zone;
    if (zone?.active) {
      graphics.lineStyle(1, 0xff6b6b, 0.85);
      graphics.strokeCircle(x + zone.cx * scale, y + zone.cy * scale, Math.max(1, zone.r * scale));
      if (zone.phase < 5 && zone.nr < zone.r) {
        graphics.lineStyle(1, 0xffd166, 0.62);
        graphics.strokeCircle(
          x + zone.ncx * scale,
          y + zone.ncy * scale,
          Math.max(1, zone.nr * scale),
        );
      }
    }
  }

  private drawMap(map: MapDescriptor): void {
    const graphics = this.add.graphics().setDepth(0);
    const size = map.worldSize;

    graphics.fillStyle(0x080d18, 1);
    graphics.fillRect(0, 0, size, size);

    graphics.lineStyle(1, 0x14213a, 0.75);
    for (let x = 0; x <= size; x += 64) {
      graphics.lineBetween(x, 0, x, size);
    }
    for (let y = 0; y <= size; y += 64) {
      graphics.lineBetween(0, y, size, y);
    }

    for (const poi of map.pois) {
      graphics.fillStyle(0x12304a, 0.22);
      graphics.fillRoundedRect(poi.x - poi.w / 2, poi.y - poi.h / 2, poi.w, poi.h, 14);
      graphics.lineStyle(2, 0x2b5a75, 0.55);
      graphics.strokeRoundedRect(poi.x - poi.w / 2, poi.y - poi.h / 2, poi.w, poi.h, 14);

      this.add
        .text(poi.x, poi.y - poi.h / 2 - 14, poi.kind.replace("_", " ").toUpperCase(), {
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          color: "#4f7f9b",
        })
        .setOrigin(0.5, 0.5)
        .setDepth(1);
    }

    for (const obstacle of map.obstacles) {
      if (obstacle.kind === "rect") {
        graphics.fillStyle(0x18243a, 1);
        graphics.fillRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h);
        graphics.lineStyle(2, 0x2b3d5c, 0.9);
        graphics.strokeRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h);
      } else {
        graphics.fillStyle(0x18243a, 1);
        graphics.fillCircle(obstacle.x, obstacle.y, obstacle.r);
        graphics.lineStyle(2, 0x2b3d5c, 0.9);
        graphics.strokeCircle(obstacle.x, obstacle.y, obstacle.r);
      }
    }

    graphics.lineStyle(4, 0x6ee7ff, 0.5);
    graphics.strokeRect(0, 0, size, size);

    this.add
      .text(map.worldSize / 2, map.worldSize / 2 + 120, "ARENA // FINAL", {
        fontFamily: "ui-monospace, monospace",
        fontSize: "42px",
        color: "#1b2d45",
      })
      .setOrigin(0.5)
      .setDepth(1);
  }
}

export class GameSession {
  private readonly options: GameSessionOptions;
  private game: Phaser.Game | null = null;
  private scene: ArenaScene | null = null;
  private latestSnapshot: SnapshotMessage | null = null;
  private started = false;

  constructor(options: GameSessionOptions) {
    this.options = options;
  }

  start(): boolean {
    if (this.started) return true;

    const map = generateMap(this.options.match.seed);
    if (!verifyMapHash(this.options.match.seed, this.options.match.mapHash)) {
      this.options.onError?.("Map hash mismatch. Refresh to rejoin the arena.");
      return false;
    }

    const scene = new ArenaScene();
    scene.configure({
      map,
      players: this.options.match.players,
      playerId: this.options.playerId,
      activeAt:
        performance.now() +
        Math.max(0, this.options.match.startsAt - this.options.match.serverTime),
      screenShake: this.options.screenShake ?? true,
      showFps: this.options.showFps ?? false,
      sendInput: (input) => {
        this.options.sendInput(input);
      },
      sendSpectate: (targetId) => {
        this.options.sendSpectate?.(targetId);
      },
    });

    const parent = this.options.parent;
    const width = parent.clientWidth || window.innerWidth;
    const height = parent.clientHeight || window.innerHeight;

    this.scene = scene;
    this.game = new Phaser.Game({
      type: Phaser.CANVAS,
      parent,
      width,
      height,
      backgroundColor: "#070a12",
      banner: false,
      scene,
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      render: {
        antialias: true,
        powerPreference: "high-performance",
      },
    });

    this.started = true;
    if (this.options.showFps || new URLSearchParams(window.location.search).has("debug")) {
      (window as Window & { __brrDebug?: unknown }).__brrDebug = {
        game: this.game,
        scene,
      };
    }
    if (this.latestSnapshot) scene.applySnapshot(this.latestSnapshot);
    return true;
  }

  handleSnapshot(snapshot: SnapshotMessage): void {
    this.latestSnapshot = snapshot;
    this.scene?.applySnapshot(snapshot);
  }

  handleEvents(message: EventsMessage): void {
    this.scene?.handleEvents(message);
  }

  destroy(): void {
    this.game?.destroy(true);
    this.game = null;
    this.scene = null;
    this.latestSnapshot = null;
    this.started = false;
  }
}
