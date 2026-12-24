#!/usr/bin/env bash
# Vercel's "Ignored Build Step": exit 0 skips the build, exit 1 builds.
# Skips when nothing the website is built from changed since the last successful deployment.
# It compares with that deployment, not with the previous commit, so a change that failed
# to deploy earlier is never left behind. When in doubt, it builds.

previous="$VERCEL_GIT_PREVIOUS_SHA"

# The first deployment, or a redeploy of the same commit (for example after a new variable)
if [ -z "$previous" ] || [ "$previous" = "$VERCEL_GIT_COMMIT_SHA" ]; then
  exit 1
fi

# Vercel clones only the last 10 commits. If the previous one is missing, git fails and we build.
if git diff --quiet "$previous" HEAD -- . \
  ':(exclude)modal-deployment' ':(exclude)docs' ':(exclude).github' ':(exclude,glob)**/*.md'; then
  echo "Nothing the website uses has changed: skipping the build"
  exit 0
fi
exit 1
