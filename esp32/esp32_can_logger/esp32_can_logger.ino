#include <Arduino.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <driver/twai.h>
#include <atomic>
#include <string.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "CanFrame.h"
#include "CollectorUploader.h"
#include "RaceChronoBle.h"

#define WIFI_AP_NAME            "ESP32-CAN-LOGGER"

// BOOT 버튼(GPIO0) 3초 누르면 저장된 WiFi 설정 초기화 후 AP 모드 재진입
#define WIFI_RESET_PIN          0
#define WIFI_RESET_HOLD_MS      3000
#define WIFI_SAVED_CONNECT_TIMEOUT_MS  15000

#define CAN_TX_PIN   GPIO_NUM_4
#define CAN_RX_PIN   GPIO_NUM_5
#define CAN_IDLE_SLEEP_MS  30000
#define CAN_RX_QUEUE_LEN   256

#define CAN_TASK_STACK       6144
#define CAN_TASK_PRIORITY    5
#define CAN_TASK_CORE        1
#define CAN_RECEIVE_WAIT_MS  100
#define CAN_PARK_TIMEOUT_MS  1000

#define COLLECTOR_PAUSE_TIMEOUT_MS  10000

#define LOOP_INTERVAL_MS  100
#define STAT_INTERVAL_MS  10000

static const uint16_t STAT_TRACKED_IDS[] = { 0x316, 0x2B0, 0x220, 0x386, 0x4F1 };
static const int      STAT_TRACKED_COUNT = sizeof(STAT_TRACKED_IDS) / sizeof(STAT_TRACKED_IDS[0]);

typedef struct {
    uint32_t       can_rx;
    uint32_t       tracked_rx[STAT_TRACKED_COUNT];
    uint32_t       rx_missed;
    uint32_t       rx_overrun;
    CollectorStats collector;
    RaceChronoStats race_chrono;
} StatSnapshot;

static WiFiManager       g_wm;
static CollectorUploader g_collector;
static RaceChronoBle     g_race_chrono;

static TaskHandle_t      g_can_task   = nullptr;
static SemaphoreHandle_t g_can_parked = nullptr;
static std::atomic<bool> g_can_park_requested{false};

static std::atomic<uint32_t> g_last_can_ms{0};
static std::atomic<uint32_t> g_can_rx_total{0};
static std::atomic<uint32_t> g_tracked_rx_total[STAT_TRACKED_COUNT];

static StatSnapshot g_stat_previous;
static uint32_t     g_last_stat_ms = 0;

void stat_count_can_rx(const twai_message_t& msg) {
    g_can_rx_total++;
    if (msg.rtr || msg.extd) return;
    for (int i = 0; i < STAT_TRACKED_COUNT; i++) {
        if (STAT_TRACKED_IDS[i] == msg.identifier) g_tracked_rx_total[i]++;
    }
}

uint32_t stat_counter_delta(uint32_t current, uint32_t previous) {
    return current >= previous ? current - previous : current;
}

StatSnapshot stat_take_snapshot() {
    StatSnapshot snapshot = {};
    snapshot.can_rx = g_can_rx_total.load();
    for (int i = 0; i < STAT_TRACKED_COUNT; i++) snapshot.tracked_rx[i] = g_tracked_rx_total[i].load();

    twai_status_info_t twai_status;
    if (twai_get_status_info(&twai_status) == ESP_OK) {
        snapshot.rx_missed  = twai_status.rx_missed_count;
        snapshot.rx_overrun = twai_status.rx_overrun_count;
    }

    snapshot.collector   = g_collector.stats();
    snapshot.race_chrono = g_race_chrono.takeStats();
    return snapshot;
}

void stat_print_window() {
    StatSnapshot current = stat_take_snapshot();
    const StatSnapshot& previous = g_stat_previous;

    Serial.printf("[STAT] can=%lu missed=%lu overrun=%lu ids=",
                  stat_counter_delta(current.can_rx, previous.can_rx),
                  stat_counter_delta(current.rx_missed, previous.rx_missed),
                  stat_counter_delta(current.rx_overrun, previous.rx_overrun));
    for (int i = 0; i < STAT_TRACKED_COUNT; i++) {
        Serial.printf("%s%03X:%lu", i == 0 ? "" : ",", STAT_TRACKED_IDS[i],
                      stat_counter_delta(current.tracked_rx[i], previous.tracked_rx[i]));
    }
    Serial.printf(" ble=%d allowed=%u notify_ok=%lu notify_fail=%lu notify_max_gap_ms=%lu",
                  current.race_chrono.connected ? 1 : 0,
                  current.race_chrono.allowed_ids,
                  stat_counter_delta(current.race_chrono.notify_ok, previous.race_chrono.notify_ok),
                  stat_counter_delta(current.race_chrono.notify_fail, previous.race_chrono.notify_fail),
                  current.race_chrono.max_notify_gap_ms);
    Serial.printf(" http_ok=%lu http_fail=%lu post_ms=%lu queued=%lu dropped=%lu heap=%lu min_heap=%lu can_stack_free=%u\n",
                  stat_counter_delta(current.collector.http_ok, previous.collector.http_ok),
                  stat_counter_delta(current.collector.http_fail, previous.collector.http_fail),
                  current.collector.last_post_ms,
                  current.collector.queued_frames,
                  stat_counter_delta(current.collector.dropped_frames, previous.collector.dropped_frames),
                  ESP.getFreeHeap(), ESP.getMinFreeHeap(),
                  g_can_task ? (unsigned)uxTaskGetStackHighWaterMark(g_can_task) : 0u);

    g_stat_previous = current;
}

CanFrame to_can_frame(const twai_message_t& msg, uint32_t now) {
    CanFrame frame;
    frame.ts_ms  = now;
    frame.can_id = (uint16_t)msg.identifier;
    frame.dlc    = msg.data_length_code > 8 ? 8 : msg.data_length_code;
    memset(frame.data, 0x00, 8);
    memcpy(frame.data, msg.data, frame.dlc);
    return frame;
}

bool park_can_task() {
    xSemaphoreTake(g_can_parked, 0);
    g_can_park_requested.store(true);
    return xSemaphoreTake(g_can_parked, pdMS_TO_TICKS(CAN_PARK_TIMEOUT_MS)) == pdTRUE;
}

void unpark_can_task() {
    g_can_park_requested.store(false);
    xTaskNotifyGive(g_can_task);
}

void can_receive_task(void*) {
    for (;;) {
        if (g_can_park_requested.load()) {
            xSemaphoreGive(g_can_parked);
            ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
            continue;
        }

        twai_message_t msg;
        esp_err_t err = twai_receive(&msg, pdMS_TO_TICKS(CAN_RECEIVE_WAIT_MS));
        if (err == ESP_ERR_TIMEOUT) continue;
        if (err != ESP_OK) {
            vTaskDelay(pdMS_TO_TICKS(CAN_RECEIVE_WAIT_MS));
            continue;
        }

        uint32_t now = millis();
        g_last_can_ms.store(now);
        stat_count_can_rx(msg);
        if (msg.rtr || msg.extd) continue;

        CanFrame frame = to_can_frame(msg, now);
        g_race_chrono.forward(frame);
        g_collector.offer(frame);
    }
}

bool can_active_within_idle_window() {
    uint32_t last_can_ms = g_last_can_ms.load();
    return millis() - last_can_ms < CAN_IDLE_SLEEP_MS;
}

void sleep_until_can_activity() {
    Serial.printf("[SLEEP] No CAN for %ds, entering light sleep\n", CAN_IDLE_SLEEP_MS / 1000);

    g_collector.pauseForSleep(COLLECTOR_PAUSE_TIMEOUT_MS);
    if (can_active_within_idle_window()) {
        Serial.println("[SLEEP] CAN came back while pausing, staying awake");
        g_collector.resumeAfterWake();
        return;
    }

    if (!park_can_task()) {
        Serial.println("[SLEEP] CAN task did not park in time, staying awake");
        unpark_can_task();
        g_collector.resumeAfterWake();
        return;
    }
    if (can_active_within_idle_window()) {
        Serial.println("[SLEEP] CAN came back while parking, staying awake");
        unpark_can_task();
        g_collector.resumeAfterWake();
        return;
    }

    g_race_chrono.end();
    WiFi.mode(WIFI_OFF);

    esp_err_t err = twai_stop();
    if (err != ESP_OK) Serial.printf("[CAN] twai_stop failed: %s\n", esp_err_to_name(err));

    Serial.flush();
    gpio_wakeup_enable(CAN_RX_PIN, GPIO_INTR_LOW_LEVEL);
    esp_sleep_enable_gpio_wakeup();
    err = esp_light_sleep_start();
    if (err != ESP_OK) Serial.printf("[SLEEP] light sleep failed: %s\n", esp_err_to_name(err));

    gpio_wakeup_disable(CAN_RX_PIN);
    err = twai_start();
    if (err != ESP_OK) Serial.printf("[CAN] twai_start failed: %s\n", esp_err_to_name(err));
    unpark_can_task();

    g_race_chrono.begin();
    WiFi.begin();
    g_collector.resumeAfterWake();

    uint32_t now = millis();
    g_last_can_ms.store(now);
    g_last_stat_ms = now;
    Serial.println("[SLEEP] Woke up");
}

void wait_for_wifi_reset_button() {
    pinMode(WIFI_RESET_PIN, INPUT_PULLUP);
    Serial.printf("[WiFi] WiFi 초기화하려면 BOOT 버튼 %d초 누르세요...\n",
                  WIFI_RESET_HOLD_MS / 1000);

    uint32_t t = millis();
    while (millis() - t < WIFI_RESET_HOLD_MS) {
        if (digitalRead(WIFI_RESET_PIN) == LOW) {
            Serial.println("[WiFi] 설정 초기화 -> AP 모드 재진입");
            g_wm.resetSettings();
            return;
        }
        delay(50);
    }
}

void start_can() {
    twai_general_config_t g_config =
        TWAI_GENERAL_CONFIG_DEFAULT(CAN_TX_PIN, CAN_RX_PIN, TWAI_MODE_NORMAL);
    g_config.rx_queue_len = CAN_RX_QUEUE_LEN;
    twai_timing_config_t  t_config = TWAI_TIMING_CONFIG_500KBITS();
    twai_filter_config_t  f_config = TWAI_FILTER_CONFIG_ACCEPT_ALL();

    ESP_ERROR_CHECK(twai_driver_install(&g_config, &t_config, &f_config));
    ESP_ERROR_CHECK(twai_start());
    Serial.printf("[CAN] TWAI started @ 500kbps, rx_queue=%d\n", CAN_RX_QUEUE_LEN);

    g_last_can_ms.store(millis());
    g_can_parked = xSemaphoreCreateBinary();
    xTaskCreatePinnedToCore(can_receive_task, "can_rx", CAN_TASK_STACK, nullptr,
                            CAN_TASK_PRIORITY, &g_can_task, CAN_TASK_CORE);
}

void connect_wifi() {
    WiFi.begin();
    if (WiFi.waitForConnectResult(WIFI_SAVED_CONNECT_TIMEOUT_MS) == WL_CONNECTED) {
        Serial.printf("[WiFi] Connected IP=%s\n", WiFi.localIP().toString().c_str());
        return;
    }

    g_wm.setConnectTimeout(15);
    g_wm.setConfigPortalTimeout(120);
    if (g_wm.autoConnect(WIFI_AP_NAME)) {
        Serial.printf("[WiFi] Connected IP=%s\n", WiFi.localIP().toString().c_str());
    } else {
        Serial.println("[WiFi] 연결 실패, 업로드 태스크에서 재연결 시도");
    }
}

void setup() {
    WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);

    Serial.begin(115200);
    Serial.println("[BOOT] CAN Collector starting...");

    g_collector.begin();
    wait_for_wifi_reset_button();
    g_race_chrono.begin();
    start_can();
    connect_wifi();
    g_collector.startUploadTask();

    g_stat_previous = stat_take_snapshot();
    g_last_stat_ms  = millis();
    Serial.println("[BOOT] Ready.");
}

void loop() {
    uint32_t last_can_ms = g_last_can_ms.load();
    uint32_t now = millis();

    if (now - g_last_stat_ms >= STAT_INTERVAL_MS) {
        stat_print_window();
        g_last_stat_ms = now;
    }

    if (now - last_can_ms >= CAN_IDLE_SLEEP_MS) sleep_until_can_activity();

    delay(LOOP_INTERVAL_MS);
}
