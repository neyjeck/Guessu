---
tags:
  - deploy
  - docker
  - azure
  - caddy
  - guessu
---

# Guessu Production Deployment Runbook (Azure Ubuntu 24.04)

Step-by-step guide for deploying **Guessu** on an **Azure Ubuntu 24.04 LTS VM** (`Standard_B1s` / `Standard_B1ms`) using **Docker Compose + Caddy** (automatic Let's Encrypt HTTPS & WSS) under a single domain.

## Prerequisites

- **DNS:** Create an `A` record pointing `<DOMAIN>` (e.g., `guessu.example.com`) to your Azure VM's static Public IP.
- **Azure NSG (Firewall):** Allow inbound TCP `22` (SSH), TCP `80` (HTTP/ACME), TCP `443` (HTTPS), and UDP `443` (HTTP/3). Do **not** open `3000`, `5432`, or `6379` — Postgres, Redis, and NestJS stay strictly inside the internal `guessu-net` Docker bridge network.

---

## 1. Add a 2 GB Swap File

`Standard_B1s` (1 GB RAM) and `Standard_B1ms` (2 GB RAM) VMs need swap space to build the Vite and NestJS Docker images without hitting OOM:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
sudo sysctl vm.swappiness=10
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.d/99-swap.conf
free -h
```

---

## 2. Install Docker Engine & Docker Compose Plugin (Ubuntu 24.04)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg

sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

sudo usermod -aG docker "$USER"
newgrp docker

docker --version
docker compose version
```

---

## 3. Generate Secrets & Configure `.env.prod`

Clone the repository and create `.env.prod` from the template:

```bash
git clone <YOUR_REPO_URL> ~/Guessu
cd ~/Guessu
cp .env.prod.example .env.prod
chmod 600 .env.prod
```

Generate cryptographically strong secrets (run once per secret):

```bash
# Run 5 times to generate distinct secrets for:
# POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, OTP_HASH_SECRET
for name in POSTGRES_PASSWORD REDIS_PASSWORD JWT_ACCESS_SECRET JWT_REFRESH_SECRET OTP_HASH_SECRET; do
  echo "${name}=$(openssl rand -hex 32)"
done
```

Edit `.env.prod` (`nano .env.prod`) and verify:
- `DOMAIN` is set to your bare domain (e.g., `guessu.example.com`, no `https://`).
- `CORS_ORIGIN` and `FRONTEND_URL` are set to `https://<DOMAIN>`.
- `DATABASE_URL` uses the exact same `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` pointing to host `postgres:5432`.
- `REDIS_URL` uses the exact same `REDIS_PASSWORD` pointing to `redis://:<REDIS_PASSWORD>@redis:6379`.
- `GOOGLE_CALLBACK_URL=https://<DOMAIN>/api/auth/google/callback`, plus valid `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, SMTP credentials, and `GROQ_API_KEY` (plus optional `GEMINI_API_KEY`).

---

## 4. Launch Production Stack

Build and start all 5 containers (`postgres`, `redis`, `backend`, `frontend`, `caddy`):

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Verify containers and HTTPS healthcheck:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml ps
docker compose --env-file .env.prod -f docker-compose.prod.yml logs -f caddy backend
curl -fsS "https://<DOMAIN>/api/health"
```

Caddy automatically obtains and renews Let's Encrypt TLS certificates for `https://<DOMAIN>` and proxies `/api/*`, `/socket.io/*`, and `/uploads/*` to `backend:3000`, while serving the Vite SPA from `frontend:80`. On startup, `backend` automatically runs `npx prisma migrate deploy` before launching `dist/main.js`.

---

## 5. Migrate Local PostgreSQL Catalog (30,000+ Anime) Without Re-Scraping

### A. Dump from your local machine

```bash
docker exec anime_guesser_postgres \
  pg_dump -U postgres -d anime_guesser -Fc -Z 6 > guessu.dump
```

Upload the compressed dump to the Azure VM:

```bash
scp guessu.dump <VM_USER>@<VM_PUBLIC_IP>:~/Guessu/guessu.dump
```

### B. Restore into production PostgreSQL on the Azure VM

```bash
cd ~/Guessu
set -a && source .env.prod && set +a

# Stop backend briefly so no connections hold locks during restore
docker compose --env-file .env.prod -f docker-compose.prod.yml stop backend

# Ensure pg_trgm is enabled and restore schema + data cleanly
docker exec -i guessu_postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;"
docker exec -i guessu_postgres pg_restore \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --clean --if-exists --no-owner --no-privileges < guessu.dump

# Restart backend (runs `prisma migrate deploy` to verify all migrations are applied)
docker compose --env-file .env.prod -f docker-compose.prod.yml start backend

# Verify anime row count and remove the temporary dump file
docker exec guessu_postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c 'SELECT COUNT(*) FROM "Anime";'
rm -f ~/Guessu/guessu.dump
```

---

## 6. Google OAuth Redirect URI & Redeploying Updates

### Update Google Cloud Console OAuth 2.0 Credentials

In **Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client ID**:
1. Add **Authorized JavaScript origin:** `https://<DOMAIN>`
2. Add **Authorized redirect URI:** `https://<DOMAIN>/api/auth/google/callback`
3. Save changes (propagation usually takes 1–5 minutes).

### Redeploy Future Updates

```bash
cd ~/Guessu
git pull origin main
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
docker image prune -f
```

> **Note:** `backend` automatically applies any newly committed Prisma migrations on container startup via `npx prisma migrate deploy`. Persistent volumes (`postgres_data`, `redis_data`, `caddy_data`, `caddy_config`, `backend_uploads`) are preserved across rebuilds.
