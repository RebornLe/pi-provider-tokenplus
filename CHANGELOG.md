# Changelog

## [1.0.1] - 2026-12-25

### Fixed

- Model catalog now merges TokenPlus model plaza metadata for reasoning support, image input fallback, and `max_output_tokens` when `/v1/models` omits them

## [1.0.0] - 2026-12-23

### Added

- TokenPlus provider (`tokenplus`) with API Key login via `/login tokenplus`
- Dynamic model catalog from `GET https://api.tokenplus.cn/v1/models` with pagination
- OpenAI Chat Completions compatibility via Pi `openai-completions` API
- `/tp-models-refresh` command for manual catalog refresh