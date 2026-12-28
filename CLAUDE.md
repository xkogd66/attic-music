

# Project guidance

## gather context before acting  

Never look for evidence in the code unless explicitely told to do so.do not assume anything. don't brute force running commands. ask questions.

before working on any feature, read `docs/DESIGN.md` first (feature → file index, state, data flows — written from the code and kept current), then `README.md` and `docs/ARCHITECTURE.md` —
they document every feature and the files that implement it. find code and architecture from the docs or by asking questions, not from analysing the code (unless explicitely told to) and not from git history; never ask to run git to locate a feature's files.

never compile or build anything to test or verify changes — not npm run build/dev/preview, not `go build`/`go vet`, not `docker build`, not any other compiler/linter invocation, including via a container (e.g. the artist-images `docker run golang:... go build` command in `docs/DESIGN.md` §14 is for the user to run, not Claude). This applies to every language and every part of this repo. The user will build and test it themselves.

kubectl commands are allowed against the homelab cluster (kubeconfig at
`~/.kube/config-homelab` — set `KUBECONFIG=~/.kube/config-homelab` or pass
`--kubeconfig`). Read-only commands (get, describe, logs, top) can run freely.
State-changing ones (delete, cordon/drain, rollout restart, apply, scale)
still need the user's go-ahead first, same as any other destructive/shared-
state action — this permission is about being able to investigate and act
inside the cluster, not a blanket license to skip confirmation on anything
destructive.

## rules for the other parts of the repo

Design and deployment facts live in `docs/DESIGN.md` (§1, §13, §14), not here.

- `mcp-server/` and `chat-server/` are not part of the Vite app; never run their builds either.
- never commit `mcp-server/gonic.env` or a filled-in `k8s/chat-server-secret.yaml`. **This is a public repo.**
- editing only `k8s/chat-server.yaml` does not deploy it (CI skips the job); say so and leave the `kubectl apply` to the user.
- the artist-images `docker run golang:... go mod tidy && go build` command (DESIGN.md §14) is for the user to run, not Claude.
- do not look for the Cloudflare tunnel routing in the repo or the cluster; it is only in the Zero Trust dashboard.
