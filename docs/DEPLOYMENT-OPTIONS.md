# Nomos — Deployment options: pros and cons

**Scope:** Nomos is a plain-Node (no build step) Express + Socket.io app. It is **stateful**: committees, backups and media are written to a local disk directory (`NOMOS_DATA_DIR`). It runs as a **single process** — a second copy on the same data refuses to start ("zaten çalışıyor"), so horizontal scaling / multiple replicas are not an option. It needs a persistent WebSocket (Socket.io) connection for delegates.

Existing deployment paths in this repo (see `deploy/` and `docs/YAYIN.md`):
- `deploy/compose.yaml` — Docker Compose + Caddy (HTTPS + reverse proxy), app on `127.0.0.1:3000`, data volume `/data`
- `deploy/fly.toml` — Fly.io backup path, single 1 GB machine, volume `nomos_data`
- `deploy/nomos-map.service` — systemd + Node.js + `deploy/Caddyfile.node`, no Docker
- `cloudflared` tunnel support — already used for the temporary `trycloudflare.com` address from the starter script

This note compares those plus other realistic ways to deploy Nomos, with a focus on what actually fits its constraints (stateful disk, sockets, single process, Node 22, Turkish/English MUN crisis committees).

---

## 1. Cloudflare Tunnel (already in place)

The starter script (`Nomos Başlat.sh` / `.bat` / `.command`) can run `cloudflared` and print a `https://....trycloudflare.com` address. This is the zero-config way to make a local Nomos reachable on the internet without opening ports or buying a domain.

| Pros | Cons |
|------|------|
| **No public IP, no domain, no open ports.** Delegates reach the map over HTTPS via a Cloudflare URL. | **Temporary address:** every restart gives a new `trycloudflare.com` URL. Delegates must re-save the link. |
| **Zero infrastructure cost.** Runs from your laptop or any machine with `cloudflared`. | **Not 7/24:** if the host machine sleeps or the terminal closes, the map is down. |
| **No server management.** No VPS, no Docker, no systemd. | **No persistent domain.** Can't use your own domain name without a paid Cloudflare tunnel + DNS setup. |
| **Good for demos / one-off crises.** Perfect for "I need a map for this weekend's conference." | **No production SLA.** Bandwidth and uptime depend on your home/office internet and Cloudflare's free tunnel. |
| **Already implemented.** `cloudflared` integration exists; the starter script handles it. | **Behind a tunnel, all visitors share one source IP** unless `TRUST_PROXY` is set correctly — rate limits (login attempts, sockets per IP) apply to the whole tunnel as one client. |
| | **Not suitable for a standing committee map** that delegates bookmark and return to between sessions. |

**Verdict:** Keep it for demos and ad-hoc use. Not a production deployment for a recurring MUN program.

---

## 1.5 Using Cloudflare Tunnel and Docker together

These two are **complementary, not mutually exclusive**:

- **Cloudflare Tunnel** (starter script + `cloudflared`): zero-config, temporary `trycloudflare.com` URL, no domain, no open ports. Ideal for demos, one-off crises, and "I need a link right now."
- **Docker Compose + Caddy** (production): permanent domain, automatic Let's Encrypt HTTPS, persistent data volume, 7/24 uptime. Ideal for a standing committee map delegates bookmark.

You can run **both on the same host**: use Docker Compose + Caddy for the production map, and keep the starter script / `cloudflared` handy for ad-hoc tunnels when you need a quick public link without touching the production setup. You can also put the Docker deployment behind a Cloudflare Tunnel (Cloudflare Tunnel as ingress instead of exposing Caddy's ports directly) if you want Cloudflare's DDoS protection in front of your VPS.

Either way, `NOMOS_NO_TUNNEL=1` disables the tunnel in the starter script (local network only), and `TRUST_PROXY=1` must be set when Nomos sits behind Cloudflare Tunnel or Caddy so visitor IPs are read correctly (otherwise rate limits apply to the whole tunnel as one client).

---

## 2. Docker Compose + VPS + Caddy (the repo's recommended path)

`deploy/compose.yaml`: app container + Caddy container on a rented VPS (Hetzner, DigitalOcean, etc.), Caddy terminates HTTPS on ports 80/443, app listens only on `127.0.0.1:3000` inside the compose network. Data lives in a named Docker volume (`nomos-data`).

| Pros | Cons |
|------|------|
| **Permanent domain + HTTPS.** Caddy obtains and renews Let's Encrypt certificates automatically. | **You manage the OS.** Security updates, firewall, fail2ban, Docker maintenance are your job (mitigated by `unattended-upgrades` in the guide). |
| **Stateful and persistent.** Docker volume survives container restarts and image rebuilds. | **Single machine.** If the VPS host has a hardware failure, the map is down until you restore from backup elsewhere. |
| **Simple, documented path.** `docker compose up -d --build`; updates are `docker compose up -d --build` with a new package. | **Docker volume is local.** The volume lives on the VPS disk; you still need off-site backups (the guide covers `tools/yedekle.sh` + rclone to B2/Storage Box). |
| **Cheap and predictable.** ~€6–12/month for a 2 GB–4 GB VPS. | **Monthly cost.** Unlike a tunnel from your laptop, this is a recurring bill. |
| **Good operational isolation.** App runs as non-root `node`, Caddy handles TLS, 3000 is not exposed to the internet. | **Slightly more moving parts** than the systemd path (Docker daemon + Compose + Caddy). |

**Verdict:** Best fit for most MUN committees wanting a standing, bookmarkable map. This is the repo's "recommended path" for a reason.

---

## 3. Docker image deploy on a VPS (audax / pugnax style)

If by "audax / pugnax" you mean specific container hosts or your own Docker-enabled VPS providers: this is functionally the same as option 2, just a different place to run the Docker image. The image is built from `Dockerfile` (`node:24-bookworm-slim`, `npm ci --omit=dev`, non-root `node`, volume `/data`, health check on `/api/health`).

| Pros | Cons |
|------|------|
| **Reproducible image.** Same container runs on any Docker host (your laptop, audax, pugnax, a VPS, a CI runner). | **Still need a host.** You must rent/manage the machine where Docker runs. |
| **Portable.** Move Nomos from audax to pugnax (or vice versa) by rebuilding the image and re-attaching the data volume. | **Data volume gravity.** The volume is tied to the host; moving it means stopping, snapshotting/rsyncing `/data`, and reattaching. |
| **Health checks + restarts.** Docker's `restart: unless-stopped` and `HEALTHCHECK` keep it alive. | **No built-in HTTPS.** You still need Caddy/nginx/Traefik in front unless the provider terminates TLS for you. |
| **Easy rollbacks.** Keep old images; `docker compose up -d` with a previous image reverts quickly. | **Single process.** Docker can scale the `app` service, but Nomos refuses a second copy on the same data — replicas must be `1`. |

**Verdict:** Choose the host by price/location/support; the Nomos deployment is identical to option 2 wherever Docker runs. If audax/pugnax offer managed Docker with backups, that reduces your ops load; if they're bare VPS, you're back to option 2's cons.

---

## 4. systemd + Node.js + Caddy (Docker-free, on a VPS)

`deploy/nomos-map.service`: Nomos runs directly as a systemd service under a dedicated `nomos` user, listening on `127.0.0.1:3000`; Caddy (installed via apt) does HTTPS and reverse-proxying. Data at `/var/lib/nomos-map`.

| Pros | Cons |
|------|------|
| **No Docker daemon.** Simpler process model, less RAM overhead, fewer moving parts to debug. | **More manual setup.** You install Node 22 (NodeSource), create the system user, write the env file, manage systemd units by hand. |
| **Native OS integration.** `journalctl -u nomos-map`, standard log rotation, standard service start/stop. | **Updates are manual.** `npm ci` + `systemctl restart` instead of `docker compose up -d --build`. |
| **Works on minimal VPS.** Good on small boxes where Docker is overkill or unwanted. | **Sandboxing is lighter.** `ProtectSystem=strict` / `NoNewPrivileges` help, but a container boundary is stronger isolation. |
| **Same env vars and behavior** as the Docker image (same `NODE_ENV=production` setup-key requirement). | **Backup paths differ.** `/var/lib/nomos-map` instead of a Docker volume; the restore procedure changes (chown `zorby:zorby` etc.). |

**Verdict:** Strong alternative if you don't want Docker on the server. Operationally almost identical to option 2; pick based on whether you prefer `docker compose` or `systemctl`.

---

## 5. Fly.io (the repo's backup path)

`deploy/fly.toml`: single 1 GB shared-CPU machine in Frankfurt, volume `nomos_data` (3 GB), `fly deploy` builds the Docker image remotely.

| Pros | Cons |
|------|------|
| **No server to manage.** Fly handles the host, updates, and the VM lifecycle. | **Disk is machine-bound.** The volume attaches to one machine and is not replicated; if the machine/host is lost, you need the off-site backup. |
| **`fly deploy` is simple.** One command builds and ships the image. | **Monthly cost** (~$7–8 for 1 GB) and you still need a domain (`fly certs add`) plus off-site backups. |
| **Built-in HTTPS** on `.fly.dev`; add your own domain with a DNS record. | **Single region.** One machine in one region; delegates far from that region have higher latency. |
| **No Docker on your machine.** `flyctl` builds remotely. | **Fly has had pricing changes** (noted in `docs/YAYIN.md`); verify current pricing before committing. |

**Verdict:** Good if you want "deploy and forget" without administering a VPS, but the single-machine disk constraint matches Nomos's single-process constraint well. Treat as a solid secondary option.

---

## 6. PaaS-on-VPS (Coolify, CapRover, Dokku, CloudPanel)

Self-hosted platform layers you install on a VPS; they give you a Heroku-like dashboard, Git deploys, automatic SSL, and managed databases.

| Pros | Cons |
|------|------|
| **Easier day-2 ops.** Web UI for deploys, env vars, backups, logs. | **Another layer to maintain.** The platform itself needs updates and can break. |
| **One-click HTTPS and reverse proxy.** | **Extra RAM/CPU overhead** on an already small VPS (Nomos needs 2 GB; Coolify/Dokku consume some of that). |
| **Supports Docker and persistent volumes.** | **Over-engineering for Nomos.** Nomos is one process, one data dir; you don't need buildpacks, build pipelines, or add-on marketplaces. |

**Verdict:** Not worth it for Nomos unless you're already running such a platform for other apps. Docker Compose or systemd is simpler and cheaper.

---

## 7. Fully managed PaaS (Railway, Render, Heroku, Fly-like services)

You push code; they run it, give you HTTPS, and handle the host.

| Pros | Cons |
|------|------|
| **Minimal ops.** `git push` deploys; SSL is automatic. | **Stateful disk is the dealbreaker.** These platforms expect stateless apps with ephemeral filesystems. Nomos writes committees and backups to `NOMOS_DATA_DIR`; on Render's free tier the disk resets on deploy/sleep, and paid persistent disks are expensive or single-region. |
| | **Sleeping free tiers kill the map.** Render free services spin down after 15 minutes; delegates lose socket connections mid-crisis. |
| | **Socket.io + WebSockets** need proper WebSocket support and sticky sessions (not an issue on one replica, but some PaaSes buffer or time out long-lived sockets). |
| | **Cost at scale** is higher than a $6 VPS. |

**Verdict:** Poor fit for Nomos in production. Only acceptable for a throwaway demo where data loss is acceptable.

---

## 8. Serverless / edge (Vercel, Netlify Functions, AWS Lambda, Cloudflare Workers)

| Pros | Cons |
|------|------|
| **No server to think about; scales to zero.** | **Fundamentally incompatible.** Nomos is a long-running Node process with in-memory committees, Socket.io WebSockets, and local disk writes. Serverless functions are short-lived, stateless, and have no writable persistent filesystem. |
| | **No WebSocket support** in the way Socket.io needs (HTTP long-polling fallback is possible but awful for a real-time crisis map). |

**Verdict:** Do not use. Nomos is not serverless-shaped.

---

## 9. Kubernetes (GKE, EKS, AKS, or self-managed)

| Pros | Cons |
|------|------|
| **Self-healing, rolling updates, secret management.** | **Massive overkill.** Nomos is one process on one machine with one data volume. K8s adds cost, complexity, and a control plane you must run or pay for. |
| | **PersistentVolume + ReadWriteOnce** matches Nomos's single-replica constraint, but you're using a tank to swat a fly. |

**Verdict:** Do not use unless Nomos is one tiny service in a much larger K8s estate you already operate.

---

## 10. Home server / Raspberry Pi / old laptop

Run Nomos on hardware you already own, either via the starter script + Cloudflare Tunnel, or Docker Compose behind your router.

| Pros | Cons |
|------|------|
| **No monthly hosting cost.** | **Home internet.** Residential ISPs often block port 80/443, have dynamic IPs, and lower upload speeds — delegates on other networks may struggle. |
| **Full control of data.** Nothing leaves your hardware. | **Uptime is yours.** Power outage, router reboot, or laptop sleep = map down. No SLA. |
| **Good for school-club or single-conference use.** | **Security exposure.** Opening ports on a home router (or even using a tunnel) puts the setup key and socket auth in front of your home network. |
| | **Hardware maintenance.** Disk failure, SD card wear (Pi), backups are entirely your responsibility. |

**Verdict:** Fine for a one-off event or a club with limited budget; not for a standing inter-school map.

---

## Comparison summary

| Option | Permanent domain | HTTPS | Persistent data | Ops load | Cost | Best for |
|--------|------------------|-------|-----------------|----------|------|----------|
| Cloudflare Tunnel | No (temp URL) | Yes | On host disk | Near-zero | Free | Demos, one-off events |
| Docker Compose + VPS + Caddy | Yes (your domain) | Yes (Caddy) | Docker volume | Medium | ~€6–12/mo | Standing committee map (recommended) |
| Docker on audax/pugnax VPS | Yes | Depends on host | Docker volume | Medium | Host-dependent | Same as above, different host |
| systemd + Node + Caddy | Yes | Yes (Caddy) | `/var/lib/nomos-map` | Medium | ~€6–12/mo | No-Docker servers |
| Fly.io | Yes (`.fly.dev` + custom) | Yes | Fly volume | Low-Medium | ~$7–8/mo | "Don't manage a server" |
| PaaS-on-VPS (Coolify etc.) | Yes | Yes | Volume | Medium-High | VPS + platform overhead | Only if you already run the platform |
| Managed PaaS (Railway/Render/Heroku) | Yes | Yes | Ephemeral / costly disk | Low | Medium-High | Not recommended (stateful) |
| Serverless (Vercel/Lambda) | Yes | Yes | No writable disk | Low | Low | Not compatible |
| Kubernetes | Yes | Yes | PV (ReadWriteOnce) | High | High | Overkill |
| Home server + tunnel | No or dynamic | Yes (tunnel) | Your disk | Medium | Hardware only | One-off / club use |

---

## Recommendation by situation

1. **I need a map for this weekend only.** → Cloudflare Tunnel from your laptop. Zero cost, zero setup.
2. **Our MUN club needs a standing map delegates bookmark and return to.** → Docker Compose + VPS + Caddy (option 2), with off-site backups (rclone to B2/Hetzner Storage Box) and the provider's weekly machine backup.
3. **I don't want to administer a Linux server at all.** → Fly.io (option 5), single machine, off-site project-file backups.
4. **I already have a VPS and don't want Docker.** → systemd + Node.js + Caddy (option 4).
5. **I have access to audax/pugnax container hosting.** → Treat as option 3; build the `Dockerfile` image and run it exactly like option 2 (Caddy in front, volume `/data`, single replica).
6. **Anything serverless, PaaS-with-ephemeral-disk, or Kubernetes.** → Avoid; Nomos's stateful, single-process, socket-heavy design doesn't fit.

---

## Hard constraints to respect whichever option you pick

- **One replica only.** Never run two `app` containers / processes against the same `NOMOS_DATA_DIR`. Nomos refuses the second copy.
- **Persistent disk required.** Committees, backups, and media live on disk. Choose a host with a real persistent volume, not an ephemeral filesystem.
- **Off-site backup essential.** The VPS/machine backup alone isn't enough — schedule `tools/yedekle.sh` to rclone/B2 or download project files regularly.
- **WebSockets must pass through.** Whatever reverse proxy (Caddy, nginx, Fly, cloudflared) must allow Socket.io WebSocket connections without buffering or aggressive timeouts.
- **Setup key protection.** `NOMOS_SETUP_KEY` guards committee creation. Never distribute it to delegates; delegates only need the map URL and participation code.

If you tell me which host you're leaning toward (your own VPS, audax, pugnax, Fly, or something else), I can give you the exact `docker compose`/`systemd`/`fly` commands and env file for that target.
