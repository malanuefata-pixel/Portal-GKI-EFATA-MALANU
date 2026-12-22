#!/usr/bin/env bash
set -euo pipefail

# Skrip instalasi & update satu perintah untuk CasaOS (Ubuntu Server)
# Portal Jemaat GKI Efata Malanu

PORT_HOST="${PORT_HOST:-8090}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "=================================================="
echo "  GKI Efata Malanu — Deployment CasaOS (Docker)"
echo "=================================================="

if ! command -v docker >/dev/null 2>&1; then
  echo "[ERROR] Docker belum terpasang di server ini."
  echo "Pastikan CasaOS & Docker sudah aktif, lalu ulangi perintah ini."
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD="docker-compose"
else
  echo "[ERROR] Docker Compose belum tersedia."
  exit 1
fi

if [ ! -f ".env" ]; then
  if [ -f ".env.example" ]; then
    cp .env.example .env
    echo "[INFO] File .env baru dibuat dari .env.example."
    echo "       Anda bisa mengisi GOOGLE_APPS_SCRIPT_URL, GEMINI_API_KEY, atau"
    echo "       ANDROID_SHA256_CERT_FINGERPRINT kapan saja lalu jalankan ulang:"
    echo "       $COMPOSE_CMD restart"
  else
    touch .env
  fi
else
  echo "[INFO] File .env sudah ada (tidak ditimpa)."
fi

echo "[STEP] Membangun & menjalankan container gki-efata-portal..."
$COMPOSE_CMD up -d --build

echo "[STEP] Menunggu server siap di port ${PORT_HOST}..."
READY=0
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT_HOST}/api/health" >/tmp/efata_health.json 2>/dev/null; then
    READY=1
    break
  fi
  sleep 2
done

if [ "$READY" -eq 1 ]; then
  echo ""
  echo "[BERHASIL] Portal GKI Efata Malanu sudah berjalan!"
  echo "Status health: $(cat /tmp/efata_health.json)"
  rm -f /tmp/efata_health.json
  LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  echo "Akses lokal  : http://${LOCAL_IP:-<IP-SERVER>}:${PORT_HOST}"
  echo "Akses publik : https://efatamalanu.my.id (via Cloudflare Tunnel -> :${PORT_HOST})"
  echo ""
  echo "Pengingat Hotspot MikroTik:"
  echo " - Kunci IP server di IP -> DHCP Server -> Leases -> Make Static"
  echo " - Tambahkan IP/MAC server ke IP -> Hotspot -> IP Bindings (Type: bypassed)"
else
  echo ""
  echo "[PERINGATAN] Healthcheck belum merespons dalam 40 detik."
  echo "Cek log container dengan perintah:"
  echo "  $COMPOSE_CMD logs -f gki-efata-portal"
  exit 1
fi
