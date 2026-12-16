# Car Can Collector

<br/>
<div align="center">
<img src="./docs/logo.png" width="128" alt="logo">
    
<b>A vehicle driving data collector built on the CAN bus</b>
</div>


## Hardware

### Parts

| Part |
| --- |
| ESP32 development board |
| SN65HVD230 CAN transceiver module |
| OBD2 connector (male) or OBD2 splitter cable |
| 12V to 5V step-down module |

### Wiring

- CAN bus speed: 500kbps

| ESP32 | SN65HVD230 (CAN transceiver) | OBD2 pin |
| --- | --- | --- |
| GPIO4 | CTX (TX) | |
| GPIO5 | CRX (RX) | |
| 3V3 | VCC | |
| GND | GND | 5 (signal ground) |
| | CANH | 6 |
| | CANL | 14 |

### Firmware settings

- Copy `esp32/esp32_can_logger/secrets.example.h` to `esp32/esp32_can_logger/secrets.h` and fill in the values.

| Value | Description |
| --- | --- |
| `SERVER_URL` | Collector API URL, in the form `https://<server address>/can-collector/collect` |
| `DEVICE_ID` | Device identifier. Sent to the server in the `X-Device-ID` header |
| `API_TOKEN` | A key created under Dashboard Settings > API Keys |

### Building and uploading the firmware

- Requirements: the `esp32:esp32` board core 3.3.8, and the `WiFiManager` and `NimBLE-Arduino` 2.6.0 libraries
- With NimBLE, the firmware does not fit in the default app partition (1.2MB). **Set the partition scheme to `Minimal SPIFFS` for both compiling and uploading.**
  - Arduino IDE: **Tools > Partition Scheme > Minimal SPIFFS (1.9MB APP with OTA/128KB SPIFFS)**

### How data is sent

- Only selected CAN IDs are sent. Slowly changing signals such as temperature, battery voltage, TPMS, and odometer are sent once every 60 seconds.
- Frames are sent in one batch every 10 seconds, or as soon as 500 or more frames are queued.
- After 30 seconds without CAN traffic, the device sends any remaining data and enters light sleep. It wakes up when CAN traffic returns.

## Server

### Environment variables

Copy `.env.example` to `.env` and fill in the values.

| Variable | Description |
| --- | --- |
| `NODE_ENV` | When set to `development`, SQL logs are printed and tRPC error responses include stack traces |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection settings |
| `BETTER_AUTH_SECRET` | Signing key for login tokens. A random string of at least 32 characters. The server does not start without it |
| `BETTER_AUTH_URL` | Required. The public URL of the server (e.g. `https://collector.example.com`). Production must use https. If it is neither https nor `localhost`/a loopback IP, the server (including ESP32 collection) does not start |
| `TRUSTED_ORIGINS` | Origins allowed to request login. Separate multiple values with commas. List the dashboard URL (e.g. `https://dash.example.com`) and the mobile app origin `car-can-dashboard://` |
| `DASHBOARD_URL` | Required. The dashboard URL that hosts the MCP OAuth login and consent pages (`/oauth/login`, `/oauth/consent`) (e.g. `https://dash.example.com`). The server (including ESP32 collection) does not start without it. Its origin must match the dashboard's `DASHBOARD_ORIGIN` and must also be listed in `TRUSTED_ORIGINS` |
| `MCP_ALLOWED_CLIENT_HOSTS` | Optional. Hosts of MCP client metadata documents (CIMD) allowed to connect to `/mcp` over OAuth. Comma-separated. Defaults to `claude.ai,chatgpt.com` |
| `PORT` | Optional. Server port. Defaults to 3000 |

### Getting started

```bash
pnpm install
pnpm run migration:run   # create tables
pnpm run build:types     # generate tRPC types
pnpm run start:dev       # development mode (watches for file changes)
```


```bash
pnpm run build
pnpm run build:types     # generate tRPC types
pnpm run start:prod
```

### Docker

```bash
docker build -t car-can-collector .
docker run -d --env-file .env -p 3000:3000 car-can-collector
```

- The image does not run migrations. Run `pnpm run migration:run` before starting the container.

### Creating a login account

The dashboard API (`/trpc`) requires login. There is no sign-up feature, so accounts are inserted directly into the DB.

**1. Generate a password hash.** Passwords must be stored as a hash, not plain text, or login fails. Run this in the project folder.

```bash
node -e "import('better-auth/crypto').then(m => m.hashPassword('your password')).then(console.log)"
```

It prints a long string in the form `abc123...:def456...`.

**2. Run the SQL below against the DB.** Replace the name, email, and hash.

```sql
WITH new_user AS (
  INSERT INTO auth_user (id, name, email, email_verified)
  VALUES (gen_random_uuid()::text, 'Name', 'me@example.com', TRUE)
  RETURNING id
)
INSERT INTO auth_account (id, account_id, provider_id, user_id, password)
SELECT gen_random_uuid()::text, id, 'credential', id, 'hash from step 1' FROM new_user;
```

- Enter the email in **lowercase**. Login lowercases the entered email before looking it up, so an email stored with uppercase letters cannot log in.
- To change a password, generate a new hash with step 1 and update `auth_account.password`.
- Deleting an account from `auth_user` also deletes its login sessions, which logs it out immediately.
