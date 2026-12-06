import Phaser from "phaser";

const GRID_SIZE = 64;
const ORB_COLORS = [0x3dd6d0, 0x6c8cff, 0xff6b6b, 0xffd43b, 0xa9e34b];

class ArenaBackdrop extends Phaser.Scene {
  private grid!: Phaser.GameObjects.Graphics;
  private reducedMotion = false;

  constructor() {
    super("arena-backdrop");
  }

  create(): void {
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.grid = this.add.graphics();
    this.drawGrid();
    this.createGlow();
    this.createMotes();

    this.scale.on("resize", this.drawGrid, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off("resize", this.drawGrid, this);
    });
  }

  private drawGrid(): void {
    const width = this.scale.width || window.innerWidth;
    const height = this.scale.height || window.innerHeight;
    const graphics = this.grid;
    graphics.clear();

    graphics.lineStyle(1, 0x243553, 0.34);
    for (let x = 0; x <= width; x += GRID_SIZE) {
      graphics.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += GRID_SIZE) {
      graphics.lineBetween(0, y, width, y);
    }

    graphics.lineStyle(1, 0x3b5a8a, 0.18);
    for (let x = 0; x <= width; x += GRID_SIZE * 4) {
      graphics.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += GRID_SIZE * 4) {
      graphics.lineBetween(0, y, width, y);
    }

    graphics.lineStyle(1, 0x6ee7ff, 0.06);
    for (let x = 0; x <= width; x += GRID_SIZE * 8) {
      graphics.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += GRID_SIZE * 8) {
      graphics.lineBetween(0, y, width, y);
    }
  }

  private createGlow(): void {
    const width = this.scale.width || window.innerWidth;
    const height = this.scale.height || window.innerHeight;

    const glows = [
      { x: width * 0.18, y: height * 0.28, radius: 240, color: 0x3dd6d0, alpha: 0.04 },
      { x: width * 0.82, y: height * 0.68, radius: 300, color: 0x6c8cff, alpha: 0.045 },
      { x: width * 0.55, y: height * 0.12, radius: 180, color: 0xff6b6b, alpha: 0.025 },
    ];

    for (const glow of glows) {
      const circle = this.add
        .circle(glow.x, glow.y, glow.radius, glow.color, glow.alpha)
        .setBlendMode(Phaser.BlendModes.ADD);

      if (!this.reducedMotion) {
        this.tweens.add({
          targets: circle,
          scale: { from: 0.92, to: 1.12 },
          alpha: { from: glow.alpha * 0.7, to: glow.alpha * 1.4 },
          duration: Phaser.Math.Between(6_000, 10_000),
          yoyo: true,
          repeat: -1,
          ease: "Sine.inOut",
        });
      }
    }
  }

  private createMotes(): void {
    const width = this.scale.width || window.innerWidth;
    const height = this.scale.height || window.innerHeight;

    for (let index = 0; index < 22; index += 1) {
      const x = Phaser.Math.Between(0, width);
      const y = Phaser.Math.Between(0, height);
      const radius = Phaser.Math.Between(1, 4);
      const color = ORB_COLORS[index % ORB_COLORS.length] ?? ORB_COLORS[0];
      const mote = this.add
        .circle(x, y, radius, color, 0.35)
        .setBlendMode(Phaser.BlendModes.ADD);

      if (this.reducedMotion) continue;

      this.tweens.add({
        targets: mote,
        x: x + Phaser.Math.Between(-90, 90),
        y: y + Phaser.Math.Between(-70, 70),
        duration: Phaser.Math.Between(9_000, 18_000),
        yoyo: true,
        repeat: -1,
        ease: "Sine.inOut",
        delay: Phaser.Math.Between(0, 2_500),
      });

      this.tweens.add({
        targets: mote,
        alpha: { from: 0.08, to: 0.55 },
        duration: Phaser.Math.Between(1_800, 4_500),
        yoyo: true,
        repeat: -1,
        ease: "Sine.inOut",
        delay: Phaser.Math.Between(0, 1_500),
      });
    }
  }
}

export function startBackground(parent: HTMLElement): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    transparent: true,
    banner: false,
    disableContextMenu: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: parent.clientWidth || window.innerWidth,
      height: parent.clientHeight || window.innerHeight,
    },
    render: {
      antialias: true,
      pixelArt: false,
      roundPixels: false,
    },
    fps: {
      target: 60,
      forceSetTimeOut: false,
    },
    audio: {
      noAudio: true,
    },
    scene: [ArenaBackdrop],
  });
}
