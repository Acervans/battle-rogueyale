# Release notes: v0.1.0

- **Release date:** 2026-12-06
- **Protocol:** 1
- **Status:** feature-complete; validated except for the physical-device and Git-tag items below.

Battle Royale Roguelike is a self-hosted, top-down 16-player battle royale with procedural maps, weapons and powerups, five abilities, NPC camps, a five-phase shrinking zone, spectator mode, results, and rematch.

## Validation summary

| Check | Result |
| --- | --- |
| Typecheck / build | Pass |
| Unit + integration tests | 87 Vitest tests pass |
| Browser E2E | Chromium 159, Firefox 159, WebKit 27.2 pass |
| Layouts | 960×540, 1920×1080, 2560×1440 pass |
| Tab background/foreground | Pass in all three engines |
| 10-minute soak | 16 clients, 15.0 active snapshots/client/s, 0 tick overruns |
| Tick timing | p95 0.48 ms, max 1.93 ms |
| Server memory | 91.7 MB cold, 129.7 MB peak, 111.8 MB after 10 minutes |
| Downstream | 46.7 KB/s per client averaged; ~54 KB/s active; 0.73 MB/s total |
| Client heap | 17.4 MiB Chromium after combat |
| Initial payload | 0.35 MiB gzip |
| Full server | Live probe rejected the 17th connection with `SERVER_FULL` |
| LAN | Password-protected Node and Firefox sessions over the host LAN URL pass |
| Tunnel | Cloudflare HTTPS/WSS browser match passes; 23 ms ping in test |
| Short-match cleanup | 10 accelerated matches pass with bounded heap |
| Docker | Final image builds; non-root healthcheck healthy; 2-client match ran at 14.9 snapshots/client/s |

Commands used:

```bash
npm ci
npm run typecheck
npm test
npm run build
PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 npm run e2e:browsers
node scripts/load-test.mjs --clients 16 --seconds 600 --seed 7
docker build -t battle-royale-roguelike:v0.1.0 .
docker run --rm -p 8080:8080 -e BRR_PASSWORD=smoke-pass battle-royale-roguelike:v0.1.0
```

The release machine was CachyOS with Node 26.14 and Docker 29.10. WebKit required local ICU74/libxml2 shims and `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.

## Release checklist

- [x] All M0–M5 implementation work complete.
- [x] Shared/client/server versions are `0.1.0`; protocol is 1.
- [x] Typecheck, unit/integration tests, and production build pass.
- [x] Chromium, Firefox, and WebKit E2E pass, including resize and tab resume.
- [x] 16-client, 10-minute soak with NPCs, full zone, and automatic rematches.
- [x] Tick, memory, bandwidth, payload, and client-heap budgets measured.
- [x] LAN URL and Cloudflare Tunnel joins exercise the full match flow.
- [x] Password and full-server handling verified live.
- [x] Container builds, runs as non-root, and passes `/healthz`.
- [ ] Physical second-device LAN/tunnel pass. This host had no second device; the LAN URL and Cloudflare edge paths were verified from separate browser/Node processes on the host.
- [ ] Git tag `v0.1.0`. The project directory is not a Git repository; initialize and commit version control before tagging.

## Known limitations

- Physical two-machine validation was not possible in this environment.
- WebKit automation on CachyOS needs local compatibility shims; supported distributions use Playwright's dependency installer.
- The completed 10-minute log undercounted automatic rematches because of a harness counter bug found afterward. The counter is fixed, and a separate 10-match accelerated lifecycle test covers repeated match cleanup.
- v1 still omits mobile/touch layouts, teams, and the full passive ability catalog; these are post-v1 backlog items.
