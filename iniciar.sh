#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Instala Node.js 20+: https://nodejs.org"; exit 1; }
[ -f .env ] || { echo "Falta .env (copia .env.example a .env y rellénalo)"; exit 1; }
[ -d node_modules ] || npm install
echo "PACE en http://localhost:8080  ·  diagnóstico: http://localhost:8080/api/health"
npm run dev
