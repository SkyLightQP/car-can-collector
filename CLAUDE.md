# CLAUDE.md

## Project overview

NestJS backend that ingests raw CAN bus frames from an ESP32 device installed in a car, decodes
Hyundai/Kia CAN signals (per `hyundai_kia_generic.dbc`), and persists both the raw frames and the
decoded/aggregated records to TimescaleDB (Postgres). The frontend that consumes this API is
**car-can-dashboard**, a separate repository.

## Commands

```bash
# install deps (pnpm is required, see pnpm-lock.yaml / packageManager)
pnpm install

# run
pnpm run start          # once
pnpm run start:dev      # watch mode
pnpm run start:prod     # run compiled dist/main.js

# build
pnpm run build          # nest build -> dist/
pnpm run build:types    # tRPC AppRouter types -> types/dist (for car-can-dashboard, committed)
pnpm run sync:types     # build:types, then copy types/dist to ../car-can-dashboard/app/types/collector

# lint / format
pnpm run lint           # eslint --fix over src,apps,libs,test
pnpm run format         # prettier --write src/** test/**

# tests
pnpm run test                                   # unit tests (*.spec.ts under src/)
pnpm run test -- can-decode.service.spec         # run a single test file (jest pattern match)
pnpm run test -- -t "name of test"               # run tests matching a name
pnpm run test:watch
pnpm run test:cov
pnpm run test:e2e       # uses test/jest-e2e.json

# TypeORM migrations (against src/infrastructure/database/data-source.ts)
pnpm run migration:run
pnpm run migration:revert
pnpm run migration:show
```

Jest config lives inline in `package.json`: `rootDir` is `src`, tests must match `*.spec.ts`, and
path aliases `@app/*` / `@infrastructure/*` are mapped for `ts-jest`.

### ESP32 firmware (`esp32/esp32_can_logger/`)

The sketch needs the `esp32:esp32` core 3.3.8 and the WiFiManager and NimBLE-Arduino 2.6.0 libraries. NimBLE does
not fit the default 1.2MB app partition, so always build with `PartitionScheme=min_spiffs`. In the Arduino IDE, select
**Tools > Partition Scheme > Minimal SPIFFS**. The first upload after a partition change must go over USB.

```bash
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs esp32/esp32_can_logger
arduino-cli upload -p <COM port> --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs esp32/esp32_can_logger
```

The firmware runs three tasks on core 1. `can_receive_task` (priority 5) receives every frame and passes it to
`RaceChronoBle::forward()` first, then to `CollectorUploader::offer()`. `CollectorUploader` runs the HTTPS upload task
(priority 1). `loop()` prints a `[STAT]` line every 10 seconds and enters light sleep after 30 seconds without CAN
traffic, with Wi-Fi and BLE both off. `RaceChronoBle` implements the RaceChrono DIY BLE API (service `0x1FF8`).

## Architecture

### Data flow

```
ESP32 (raw CAN frames, binary batch over HTTP)
  -> POST /can-collector/collect  (ApiKeyGuard: X-Api-Key header)
  -> CanCollectorService.collect()
       - parses the binary body into CanRaw frames
       - CanDecodeService.decode() turns frames into CanRecord aggregates
       - both CanRaw[] and CanRecord[] are persisted in parallel
```

### Wire format

The full signal-by-signal DBC reference is in `.llm/can_decoding_guide.md`. The body is a flat array
of 13-byte frames with **no batch header**. Batch metadata travels in HTTP headers instead:

- `X-Device-ID`: device identifier
- `X-Base-Ts`: batch base timestamp (ms); each frame's `ts_offset` is added to this
- Body: `application/octet-stream`, raw-parsed via `body-parser` configured in `main.ts`

Each 13-byte frame is `ts_offset(u16 LE) + can_id(u16 LE) + dlc(u8) + data(8 bytes)`.

### Layering (`src/`)

- `app/controller`: ESP32 HTTP surface. `CollectController` validates payload shape/headers and
  delegates to the service layer, guarded by `ApiKeyGuard`.
- `app/trpc`: tRPC API for car-can-dashboard, mounted at `/trpc` in `main.ts`.
- `app/mcp`: read-only MCP tools for AI agents, mounted at `/mcp` in `main.ts`.
- `app/service`: business logic, framework-agnostic aside from DI decorators.
  - `CanCollectorService`: parses the binary batch into `CanRaw` domain objects and orchestrates
    saving raw + decoded data.
  - `CanDecodeService`: the CAN decoding engine (see below).
- `app/domain`: plain domain objects grouped by domain (`can/`, `trip/`, `maintenance/`, `api-key/`,
  `time/`), constructed only via static `from()` factories, immutable (private fields via `#`).
- `infrastructure/auth`: BetterAuth (dashboard login and the MCP OAuth server).
- `infrastructure/database`: TypeORM entities, TypeORM config (`database.config.ts` for the app,
  standalone `data-source.ts` for the CLI/migrations), and migrations.
- `infrastructure/repository`: repositories that translate between domain objects and TypeORM
  entities (`fromDomain()` / `toDomain()` on each entity), using `orIgnore()` upserts since CAN
  frames/records can legitimately duplicate on the composite PK (`time`, `device_id`, [`can_id`]).

Path aliases: `@app/*` -> `src/app/*`, `@infrastructure/*` -> `src/infrastructure/*` (defined in
`tsconfig.json`, mirrored in the Jest `moduleNameMapper`).

### CAN decoding model (`CanDecodeService`)

This is the part most likely to need careful reasoning about correctness:

- CAN signals arrive at different rates (e.g. RPM/speed every batch, odometer/TPMS only every ~60s).
  `CanDecodeService` therefore keeps an **in-memory per-device state** (`Map<deviceId, DeviceState>`)
  that is updated incrementally as frames of different CAN IDs come in, rather than decoding each
  frame independently.
- On `onModuleInit`, it restores this in-memory state from the latest persisted `CanRecord` per
  device (`CanRecordRepository.findLatestPerDevice`), so a process restart doesn't zero out slow
  signals like odometer or drive mode.
- `decode(frames)` groups incoming frames by device, sorts by timestamp, applies each frame to that
  device's state via `applyFrame` (one CAN ID per case), and only emits a `CanRecord` if at least one
  *relevant* (mapped) CAN ID was seen in the batch. The record's timestamp is the latest frame
  timestamp in that batch.
- Signal extraction is little-endian bit-level: `extractLE(data, startBit, length)` pulls bits across
  byte boundaries, `toSigned` applies two's-complement for signed signals, and physical value =
  `raw * factor + offset`. Any new CAN ID/signal must follow this same decode pattern. The mapping
  from CAN ID to fields is in `applyFrame`, and the authoritative signal definitions (startBit,
  length, signed, factor, offset per CAN ID) are documented in `.llm/can_decoding_guide.md`.
- `engineOn` is a derived flag (`engineRpm > 0`). There is no direct ignition signal in the captured
  CAN IDs.
- TPMS pressure bytes use `0xFF` as "sensor not received", decoded to `null` rather than `255`.

### Database

- Postgres with the TimescaleDB extension; `can_raw` and `can_record` are both hypertables
  (partitioned by `time`, see the `migrations/` for `create_hypertable` calls).
- `can_raw` PK is `(time, device_id, can_id)`; `can_record` PK is `(time, device_id)`.
- `synchronize` is always `false`. Schema changes go through TypeORM migrations only.
- `data-source.ts` (used by the `migration:*` CLI scripts) loads `.env` directly via `dotenv` and is
  intentionally separate from `database.module.ts` (used by the running app via `ConfigService`).
