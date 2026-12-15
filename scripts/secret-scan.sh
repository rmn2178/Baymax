#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${REPO_ROOT}"

echo "==> Scanning tracked files for potential secrets..."

# High-confidence secret patterns (private keys, AWS keys, GitHub PATs, Google API keys, Slack tokens)
PATTERN='(-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82}|AIza[0-9A-Za-z\-_]{35}|xox[baprs]-[0-9A-Za-z\-]{10,})'

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  MATCHES="$(git grep -nEI "${PATTERN}" -- . ':!*.example' ':!scripts/secret-scan.sh' || true)"
else
  MATCHES="$(grep -rnEI --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=build --exclude="*.example" --exclude="secret-scan.sh" "${PATTERN}" . || true)"
fi

if [[ -n "${MATCHES}" ]]; then
  echo "ERROR: Potential secret(s) detected:"
  echo "${MATCHES}"
  exit 1
fi

if [[ -f "${REPO_ROOT}/mobile-app/oauth.config.json" ]]; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1 && git ls-files --error-unmatch "mobile-app/oauth.config.json" >/dev/null 2>&1; then
    echo "ERROR: mobile-app/oauth.config.json is tracked by git! It must remain gitignored."
    exit 1
  fi
fi

echo "Secret scan passed: no exposed credentials found."
