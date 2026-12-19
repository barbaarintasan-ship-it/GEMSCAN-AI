# Repository Hygiene — Untracked File Review

**Reviewed 2026-09-29 on `perf/boot-freeze`. No files deleted. Follow-up (2026-12-19): the `.gitignore` rules below were applied — see “Applied”.**

Every file below was inspected for content and scanned for secrets before a recommendation was made.

## Secret-scan summary
**No hardcoded secrets found in any reviewed file.**
- `marketing/generate_narration_audio.ps1` reads the Azure key from `$env:AZURE_SPEECH_KEY` (comment placeholder `<your key>` only).
- `gemscan-payment` plugin: `stripe_pk`, `stripe_sk`, `stripe_webhook_secret` all default to `''` and are admin-entered via WordPress options. The `stripe_link_*` values are **public** `buy.stripe.com` payment-link URLs (safe to share, not secrets). `readme.txt` mentions `pk_live_…`/`sk_live_…` only as setup instructions.

## Recommendations

| Path | Size | Nature | Recommendation | Reason | Commit risk |
|------|------|--------|----------------|--------|-------------|
| `docs/audits/geological-intelligence-gap-audit.html` | 36 KB | Engineering audit doc (HTML+prose) | **Track** | Genuine deliverable; `docs/` is tracked; text, no secrets. | None |
| `docs/MIGRATION_REPLAY_DRIFT_REPAIR_PROPOSAL.md` (new, this task) | — | Proposal doc | **Track** | Phase-3 deliverable. | None |
| `docs/REPO_HYGIENE_UNTRACKED_FILES.md` (this file) | — | Report | **Track** | Phase-4 deliverable. | None |
| `marketing/generate_narration_audio.ps1` | 1.4 KB | Build script | **Track** | Reproducible source; key via env var. | None |
| `marketing/narration_azure_tts.ssml` | 5.7 KB | SSML source text | **Track** | Small text source for the narration. | None |
| `marketing/luulscan_commercial.zip` | 30 KB | Small archive | **Investigate** | Confirm whether it's source or generated output; if generated, archive externally rather than track. | Low |
| `marketing/narration_muuse.mp3` | 4.9 MB | Generated audio | **Archive (do not track)** | Generated binary; belongs in asset storage, not Git. | Repo bloat |
| `marketing/screen_recordings/**` | **~1.5 GB+** (incl. 487 MB, 283 MB, and a 229 MB zip) | Video binaries | **Ignore — do NOT commit** | Enormous binaries would permanently bloat the repo (Git keeps every version forever). Store in cloud/asset storage or Git LFS. | **Severe repo bloat — must not enter Git** |
| `gemscan-payment-plugin/gemscan-payment-v1.10.0.zip` | 43 KB | Plugin release artifact | **Track or attach to Releases** | No secrets. Precedent: `v1.9.6.zip` is already tracked. Prefer GitHub Releases for binaries, but tracking is consistent with the existing pattern. | Low |
| `gemscan-payment-plugin/gemscan-payment-v1.10.1.zip` | 45 KB | Plugin release artifact | **Track or attach to Releases** | Same as above; latest version. | Low |

## Notes
- `.gitignore`'s `/*.zip` rule is **root-only** (leading slash); it does not cover the payment/marketing subdir zips, which is why they show as untracked.
- The unpacked plugin source (`gemscan-payment-plugin/gemscan-payment/…`) is already partly tracked — the source of truth. Zips are redundant release copies.
- **Applied `.gitignore` additions** (ignoring deletes nothing; the local files stay where they are):
  ```
  gemscan-payment-plugin/*.zip
  marketing/screen_recordings/
  marketing/*.mp3
  marketing/*.mp4
  ```
  The payment-plugin zips are ignored rather than tracked (`v1.9.6.zip` stays tracked; attach new zips to GitHub Releases). A first draft used only `marketing/*.mp4`, which does not reach the videos in `marketing/screen_recordings/**` — the directory rule fixes that.
- `marketing/luulscan_commercial.zip` (investigated): 10 Markdown files — storyboard, narration, Veo prompts, timeline, pricing, fact-check. Source text, 30 KB, so tracked.
- Original suggestion, kept for the record:
  ```
  marketing/screen_recordings/
  marketing/*.mp3
  ```
  These are scoped to reviewed generated media only — not a broad rule. Do not add before the owner confirms none of these videos are the sole copy.
- None of these files were staged in the Phase-1 commits (verified: only the 7 reviewed source/test files were committed).
