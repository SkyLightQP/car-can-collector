/**
 * 페이로드 포맷 (헤더 없음, 메타데이터는 HTTP 헤더로 대체):
 *   [프레임 x N, 각 13B]
 *     ts_offset  uint16  2B  (배치 첫 프레임 ts 기준 ms 오프셋)
 *     can_id     uint16  2B
 *     dlc        uint8   1B
 *     data       uint8   8B  (미사용 바이트 0x00 패딩)
 *
 *   HTTP 헤더:
 *     X-Device-ID   : 기기 식별자
 *     X-Batch-Count : 프레임 수
 *     X-Base-Ts     : 배치 시작 ts (ms, millis() 기준)
 *     X-Api-Key     : 인증 토큰
 */

#include "CollectorUploader.h"
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <string.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Not found secrets.h"
#endif

#define WIFI_CHECK_INTERVAL_MS   5000

#define HTTP_TIMEOUT_MS  6000

#define COLLECTOR_QUEUE_SIZE  1024
#define FLUSH_INTERVAL_MS  10000  // 10초마다 플러시
#define FLUSH_MIN_FRAMES    500   // 500프레임 이상이면 즉시 플러시

#define PAYLOAD_FRAME_SIZE  13    // ts_offset(2) + can_id(2) + dlc(1) + data(8)

#define UPLOAD_TASK_STACK     10240
#define UPLOAD_TASK_PRIORITY  1
#define UPLOAD_TASK_CORE      1
#define UPLOAD_POLL_MS        100

#define PAUSE_REQUESTED_BIT  BIT0
#define PAUSED_BIT           BIT1
#define RESUME_BIT           BIT2

static const uint16_t TARGET_IDS[] = {
    0x043,   // 에어컨
    0x044,   // 실내외온도
    0x07F,   // 램프 단선 상태
    0x500,   // 안전벨트
    0x50C,   // 연료 잔량 및 드라이브 모드
    0x593,   // 타이어 공기압 및 TPMS
    0x5B0,   // 주행거리
    0x316,   // EMS11      RPM, 차속, 토크
    0x329,   // EMS12      엔진(냉각수) 온도
    0x383,   // FATC11     외기 온도
    0x2B0,   // SAS11      조향각
    0x220,   // ESP12      횡/종 가속도, 요레이트
    0x386,   // WHL_SPD11  4륜 휠속도
    0x153,   // TCS11      ABS/TCS/ESP 상태
    0x4F1,   // CLU11      클러스터 차속
    0x545,   // EMS14      배터리 전압, MIL
    0x381,   // MDPS11     전동 조향 토크/각도
};
static const int TARGET_COUNT = sizeof(TARGET_IDS) / sizeof(TARGET_IDS[0]);

static bool filter_is_target(uint16_t id) {
    for (int i = 0; i < TARGET_COUNT; i++)
        if (TARGET_IDS[i] == id) return true;
    return false;
}

#define SLOW_INTERVAL_MS  60000  // 60초

static const uint16_t SLOW_IDS[] = {
    0x383,   // FATC11  외기 온도     (수분 단위로 변화)
    0x545,   // EMS14   배터리 전압   (수십 초 단위)
    0x593,   // TPMS11  타이어 공기압 (거의 안 변함)
    0x5B0,   // CLU12   주행거리      (느리게 증가)
    0x07F,   // CGW5    램프 단선     (이벤트성)
    0x500,   // ACU14   안전벨트      (이벤트성)
};
static const int     SLOW_IDS_COUNT = sizeof(SLOW_IDS) / sizeof(SLOW_IDS[0]);
static uint32_t      s_slow_last_ms[sizeof(SLOW_IDS) / sizeof(SLOW_IDS[0])] = {0};

static bool slow_should_drop(uint16_t can_id, uint32_t now) {
    for (int i = 0; i < SLOW_IDS_COUNT; i++) {
        if (SLOW_IDS[i] == can_id) {
            if (now - s_slow_last_ms[i] < SLOW_INTERVAL_MS) return true;
            s_slow_last_ms[i] = now;
            return false;
        }
    }
    return false;
}

static CanFrame s_pop_buf[COLLECTOR_QUEUE_SIZE];
static uint8_t  s_payload[COLLECTOR_QUEUE_SIZE * PAYLOAD_FRAME_SIZE];

static WiFiClientSecure s_tls;
static HTTPClient       s_http;

void CollectorUploader::begin() {
    queue_  = xQueueCreate(COLLECTOR_QUEUE_SIZE, sizeof(CanFrame));
    events_ = xEventGroupCreate();
    s_tls.setInsecure();
    s_tls.setHandshakeTimeout(HTTP_TIMEOUT_MS / 1000);
    s_http.setReuse(true);
}

void CollectorUploader::startUploadTask() {
    uint32_t now = millis();
    wifi_ok_       = WiFi.status() == WL_CONNECTED;
    last_flush_ms_ = now;
    last_wifi_ms_  = now;
    xTaskCreatePinnedToCore(uploadTaskEntry, "collector", UPLOAD_TASK_STACK, this,
                            UPLOAD_TASK_PRIORITY, nullptr, UPLOAD_TASK_CORE);
}

void CollectorUploader::offer(const CanFrame& frame) {
    if (!filter_is_target(frame.can_id)) return;
    if (slow_should_drop(frame.can_id, frame.ts_ms)) return;
    if (xQueueSend(queue_, &frame, 0) == pdTRUE) return;

    CanFrame oldest;
    if (xQueueReceive(queue_, &oldest, 0) == pdTRUE) dropped_frames_++;
    xQueueSend(queue_, &frame, 0);
}

void CollectorUploader::pauseForSleep(uint32_t timeout_ms) {
    xEventGroupClearBits(events_, PAUSED_BIT | RESUME_BIT);
    xEventGroupSetBits(events_, PAUSE_REQUESTED_BIT);
    EventBits_t bits = xEventGroupWaitBits(events_, PAUSED_BIT, pdFALSE, pdTRUE, pdMS_TO_TICKS(timeout_ms));
    if ((bits & PAUSED_BIT) == 0) Serial.println("[SLEEP] Collector did not pause in time, continuing");
}

void CollectorUploader::resumeAfterWake() {
    xEventGroupSetBits(events_, RESUME_BIT);
}

CollectorStats CollectorUploader::stats() const {
    CollectorStats snapshot;
    snapshot.http_ok        = http_ok_.load();
    snapshot.http_fail      = http_fail_.load();
    snapshot.last_post_ms   = last_post_ms_.load();
    snapshot.dropped_frames = dropped_frames_.load();
    snapshot.queued_frames  = uxQueueMessagesWaiting(queue_);
    return snapshot;
}

void CollectorUploader::uploadTaskEntry(void* uploader) {
    static_cast<CollectorUploader*>(uploader)->uploadLoop();
}

void CollectorUploader::uploadLoop() {
    for (;;) {
        if (xEventGroupGetBits(events_) & PAUSE_REQUESTED_BIT) {
            waitUntilResumed();
            continue;
        }

        uint32_t now = millis();
        checkWifi(now);
        if (isFlushDue(now)) {
            last_flush_ms_ = now;
            if (wifi_ok_) flush();
        }
        vTaskDelay(pdMS_TO_TICKS(UPLOAD_POLL_MS));
    }
}

void CollectorUploader::waitUntilResumed() {
    UBaseType_t queued = uxQueueMessagesWaiting(queue_);
    if (WiFi.status() == WL_CONNECTED) {
        flush();
    } else if (queued > 0) {
        Serial.printf("[SLEEP] WiFi not ready, dropping %d frames\n", queued);
        xQueueReset(queue_);
    }

    xEventGroupSetBits(events_, PAUSED_BIT);
    xEventGroupWaitBits(events_, RESUME_BIT, pdTRUE, pdTRUE, portMAX_DELAY);
    xEventGroupClearBits(events_, PAUSE_REQUESTED_BIT | PAUSED_BIT);

    uint32_t now = millis();
    wifi_ok_       = false;
    last_flush_ms_ = now;
    last_wifi_ms_  = now;
}

void CollectorUploader::checkWifi(uint32_t now) {
    if (now - last_wifi_ms_ <= WIFI_CHECK_INTERVAL_MS) return;
    last_wifi_ms_ = now;

    if (WiFi.status() == WL_CONNECTED) {
        wifi_ok_ = true;
        return;
    }
    wifi_ok_ = false;
    Serial.println("[WiFi] Reconnecting...");
    WiFi.reconnect();
}

bool CollectorUploader::isFlushDue(uint32_t now) const {
    UBaseType_t queued = uxQueueMessagesWaiting(queue_);
    if (queued == 0) return false;
    return (now - last_flush_ms_) >= FLUSH_INTERVAL_MS || queued >= FLUSH_MIN_FRAMES;
}

void CollectorUploader::flush() {
    uint16_t n = 0;
    while (n < COLLECTOR_QUEUE_SIZE && xQueueReceive(queue_, &s_pop_buf[n], 0) == pdTRUE) n++;
    if (n == 0) return;

    uint32_t base_ts = s_pop_buf[0].ts_ms;
    int      offset  = 0;

    for (uint16_t i = 0; i < n; i++) {
        CanFrame *f = &s_pop_buf[i];

        uint32_t diff   = f->ts_ms - base_ts;
        uint16_t ts_off = (diff > 0xFFFF) ? 0xFFFF : (uint16_t)diff;
        s_payload[offset++] = ts_off & 0xFF;
        s_payload[offset++] = (ts_off >> 8) & 0xFF;

        s_payload[offset++] = f->can_id & 0xFF;
        s_payload[offset++] = (f->can_id >> 8) & 0xFF;

        s_payload[offset++] = f->dlc;

        memcpy(s_payload + offset, f->data, 8);
        offset += 8;
    }

    bool reused_connection = s_tls.connected();
    int code = post(n, offset, base_ts);
    bool stale_connection = reused_connection
        && code <= HTTPC_ERROR_SEND_HEADER_FAILED
        && code >= HTTPC_ERROR_CONNECTION_LOST;
    if (!stale_connection) return;

    Serial.printf("[HTTP] reused connection failed code=%d, retrying on a new connection\n", code);
    post(n, offset, base_ts);
}

int CollectorUploader::post(uint16_t frame_count, int payload_length, uint32_t base_ts) {
    s_http.begin(s_tls, SERVER_URL);
    s_http.addHeader("Content-Type",   "application/octet-stream");
    s_http.addHeader("Content-Length", String(payload_length));
    s_http.addHeader("X-Device-ID",    DEVICE_ID);
    s_http.addHeader("X-Batch-Count",  String(frame_count));
    s_http.addHeader("X-Base-Ts",      String(base_ts));
    s_http.addHeader("X-Api-Key",      API_TOKEN);
    s_http.setTimeout(HTTP_TIMEOUT_MS);

    uint32_t post_started_ms = millis();
    int code = s_http.POST(s_payload, payload_length);
    uint32_t post_ms = millis() - post_started_ms;
    s_http.end();

    recordPostResult(code, frame_count, payload_length, post_ms);
    return code;
}

void CollectorUploader::recordPostResult(int code, uint16_t frame_count, int payload_length, uint32_t post_ms) {
    last_post_ms_ = post_ms;

    if (code == 401 || code == 403) {
        http_fail_++;
        Serial.printf("[HTTP] AUTH ERR code=%d ms=%lu - API_TOKEN 확인 필요\n", code, post_ms);
    } else if (code == 200 || code == 201 || code == 204) {
        http_ok_++;
        Serial.printf("[HTTP] OK  frames=%d bytes=%d code=%d ms=%lu (ok=%lu fail=%lu)\n",
                      frame_count, payload_length, code, post_ms, http_ok_.load(), http_fail_.load());
    } else {
        http_fail_++;
        Serial.printf("[HTTP] ERR frames=%d code=%d ms=%lu (ok=%lu fail=%lu)\n",
                      frame_count, code, post_ms, http_ok_.load(), http_fail_.load());
    }
}
