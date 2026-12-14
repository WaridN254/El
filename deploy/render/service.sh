#!/usr/bin/env bash
set -euo pipefail

action="${1:?build or start is required}"
app="${2:?app is required}"
package="@open-mtlms/$app"

case "$app" in
  console|admin|web)
    export NEXT_PUBLIC_API_BASE_URL="${ELEARN_API_ORIGIN:?Missing API URL}/api/v1"
    if [[ "$app" == admin ]]; then
      export API_PROXY_TARGET="$NEXT_PUBLIC_API_BASE_URL"
      export NEXT_PUBLIC_LEARNER_API_BASE_URL="${ELEARN_LEARNER_API_ORIGIN:?Missing learner API URL}/api/v1"
    elif [[ "$app" == web ]]; then
      export API_INTERNAL_BASE_URL="$NEXT_PUBLIC_API_BASE_URL"
    fi
    ;;
  console-api|admin-api|learner-api) ;;
  *) echo "Unknown Elearn app: $app" >&2; exit 1 ;;
esac

case "$action" in
  build)
    corepack enable pnpm
    pnpm --filter . --filter "$package..." install --frozen-lockfile --prod=false
    pnpm --filter "$package..." run build
    ;;
  start)
    case "$app" in
      *-api)
        corepack pnpm db:migrate
        if [[ "$app" == console-api ]]; then
          corepack pnpm exec tsx deploy/render/bootstrap.ts
        elif [[ "$app" == admin-api && -n "${STOREFRONT_ALIAS_TENANT:-}" ]]; then
          corepack pnpm exec tsx deploy/render/storefront-alias.ts
        fi
        if [[ "$app" == admin-api && -n "${EXISTING_SCHOOL_TRIAL_SLUG:-}" ]]; then
          corepack pnpm exec tsx deploy/render/start-existing-trial.ts
        fi
        cd "apps/$app"
        exec node dist/index.js
        ;;
      *)
        app_dir="apps/$app"
        standalone="$app_dir/.next/standalone/$app_dir"
        cp -R "$app_dir/.next/static" "$standalone/.next/"
        if [[ -d "$app_dir/public" ]]; then
          cp -R "$app_dir/public" "$standalone/"
        fi
        cd "$standalone"
        export HOSTNAME=0.0.0.0
        exec node server.js
        ;;
    esac
    ;;
  *) echo "Unknown Render action: $action" >&2; exit 1 ;;
esac
