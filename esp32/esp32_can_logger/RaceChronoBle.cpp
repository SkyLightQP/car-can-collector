#include "RaceChronoBle.h"
#include <esp_timer.h>
#include <string.h>

#define RACECHRONO_DEVICE_NAME      "ESP32-CAN-LOGGER"
#define RACECHRONO_SERVICE_UUID     (uint16_t)0x1FF8
#define RACECHRONO_CAN_MAIN_UUID    (uint16_t)0x0001
#define RACECHRONO_CAN_FILTER_UUID  (uint16_t)0x0002

#define FILTER_CMD_DENY_ALL   0
#define FILTER_CMD_ALLOW_ALL  1
#define FILTER_CMD_ALLOW_ONE  2

#define BLE_CONN_INTERVAL_MIN  (7500 / 1250)
#define BLE_CONN_INTERVAL_MAX  (15000 / 1250)
#define BLE_CONN_TIMEOUT       (2000 / 10)

#define BLE_STACK_TIMEOUT_MS  5000

static esp_timer_handle_t s_ble_stack_watchdog = nullptr;

static void restart_after_ble_stack_hang(void*) {
    Serial.printf("[BLE] Stack did not respond within %dms, restarting\n", BLE_STACK_TIMEOUT_MS);
    Serial.flush();
    esp_restart();
}

static void arm_ble_stack_watchdog() {
    if (s_ble_stack_watchdog == nullptr) {
        esp_timer_create_args_t args = {};
        args.callback = restart_after_ble_stack_hang;
        args.name     = "ble_stack_watchdog";
        esp_timer_create(&args, &s_ble_stack_watchdog);
    }
    esp_timer_start_once(s_ble_stack_watchdog, (uint64_t)BLE_STACK_TIMEOUT_MS * 1000);
}

static void disarm_ble_stack_watchdog() {
    esp_timer_stop(s_ble_stack_watchdog);
}

void RaceChronoBle::begin() {
    denyAll();

    arm_ble_stack_watchdog();
    bool initialized = NimBLEDevice::init(RACECHRONO_DEVICE_NAME);
    disarm_ble_stack_watchdog();
    if (!initialized) {
        Serial.println("[BLE] Init failed, restarting");
        Serial.flush();
        esp_restart();
    }

    server_ = NimBLEDevice::createServer();
    server_->setCallbacks(this, false);
    server_->advertiseOnDisconnect(true);

    NimBLEService* service = server_->createService(NimBLEUUID(RACECHRONO_SERVICE_UUID));
    can_main_ = service->createCharacteristic(RACECHRONO_CAN_MAIN_UUID,
                                              NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
    NimBLECharacteristic* can_filter = service->createCharacteristic(RACECHRONO_CAN_FILTER_UUID,
                                                                     NIMBLE_PROPERTY::WRITE);
    can_filter->setCallbacks(this);

    NimBLEAdvertising* advertising = NimBLEDevice::getAdvertising();
    advertising->setName(RACECHRONO_DEVICE_NAME);
    advertising->addServiceUUID(service->getUUID());
    advertising->start();
    Serial.println("[BLE] RaceChrono DIY BLE advertising");
}

void RaceChronoBle::end() {
    arm_ble_stack_watchdog();
    bool deinitialized = NimBLEDevice::deinit(true);
    disarm_ble_stack_watchdog();
    if (!deinitialized) {
        Serial.println("[BLE] Deinit failed, restarting");
        Serial.flush();
        esp_restart();
    }

    connected_ = false;
    denyAll();
    server_   = nullptr;
    can_main_ = nullptr;
    Serial.println("[BLE] Stopped");
}

void RaceChronoBle::forward(const CanFrame& frame) {
    if (!connected_.load()) return;
    if (frame.dlc == 0 || frame.can_id >= CAN_STANDARD_ID_COUNT) return;
    if (!claimNotifySlot(frame.can_id, frame.ts_ms)) return;

    uint8_t packet[4 + 8];
    packet[0] = frame.can_id & 0xFF;
    packet[1] = (frame.can_id >> 8) & 0xFF;
    packet[2] = 0;
    packet[3] = 0;
    memcpy(packet + 4, frame.data, frame.dlc);

    recordNotify(can_main_->notify(packet, 4 + frame.dlc), frame.ts_ms);
}

RaceChronoStats RaceChronoBle::takeStats() {
    RaceChronoStats stats;
    stats.connected = connected_.load();
    portENTER_CRITICAL(&filter_lock_);
    stats.allowed_ids = allow_all_ ? CAN_STANDARD_ID_COUNT : filter_count_;
    portEXIT_CRITICAL(&filter_lock_);
    stats.notify_ok         = notify_ok_.load();
    stats.notify_fail       = notify_fail_.load();
    stats.max_notify_gap_ms = max_notify_gap_ms_.exchange(0);
    return stats;
}

void RaceChronoBle::onConnect(NimBLEServer* server, NimBLEConnInfo& conn_info) {
    denyAll();
    gap_reset_requested_ = true;
    connected_ = true;
    server->updateConnParams(conn_info.getConnHandle(), BLE_CONN_INTERVAL_MIN, BLE_CONN_INTERVAL_MAX,
                             0, BLE_CONN_TIMEOUT);
    Serial.printf("[BLE] Connected %s\n", conn_info.getAddress().toString().c_str());
}

void RaceChronoBle::onDisconnect(NimBLEServer* server, NimBLEConnInfo& conn_info, int reason) {
    connected_ = false;
    denyAll();
    Serial.printf("[BLE] Disconnected reason=%d, advertising again\n", reason);
}

void RaceChronoBle::onWrite(NimBLECharacteristic* characteristic, NimBLEConnInfo& conn_info) {
    NimBLEAttValue value = characteristic->getValue();
    const uint8_t* data = value.data();
    uint16_t length = value.length();

    if (length == 1 && data[0] == FILTER_CMD_DENY_ALL) {
        denyAll();
        Serial.println("[BLE] Filter deny all");
        return;
    }

    if (length == 3 && data[0] == FILTER_CMD_ALLOW_ALL) {
        uint16_t interval_ms = (data[1] << 8) | data[2];
        allowAll(interval_ms);
        Serial.printf("[BLE] Filter allow all interval=%u\n", interval_ms);
        return;
    }

    if (length == 7 && data[0] == FILTER_CMD_ALLOW_ONE) {
        uint16_t interval_ms = (data[1] << 8) | data[2];
        uint32_t pid = ((uint32_t)data[3] << 24) | ((uint32_t)data[4] << 16) | ((uint32_t)data[5] << 8) | data[6];
        if (pid >= CAN_STANDARD_ID_COUNT) {
            Serial.printf("[BLE] Filter ignored extended pid=0x%lX\n", pid);
            return;
        }
        if (!allowOne((uint16_t)pid, interval_ms)) {
            Serial.printf("[BLE] Filter full, ignored pid=0x%03lX\n", pid);
            return;
        }
        Serial.printf("[BLE] Filter allow pid=0x%03lX interval=%u\n", pid, interval_ms);
        return;
    }

    Serial.printf("[BLE] Filter unknown command length=%u\n", length);
}

bool RaceChronoBle::claimNotifySlot(uint16_t can_id, uint32_t now) {
    bool due = false;

    portENTER_CRITICAL(&filter_lock_);
    PidFilter* filter = findFilter(can_id);
    if (filter == nullptr && allow_all_) filter = addFilter(can_id, allow_all_interval_ms_);
    if (filter != nullptr) {
        uint32_t elapsed = now - filter->last_notified_ms;
        if (elapsed >= filter->interval_ms) {
            due = true;
            bool fell_behind = elapsed > (uint32_t)filter->interval_ms * 6 / 5;
            filter->last_notified_ms = fell_behind ? now : filter->last_notified_ms + filter->interval_ms;
        }
    }
    portEXIT_CRITICAL(&filter_lock_);

    return due;
}

RaceChronoBle::PidFilter* RaceChronoBle::findFilter(uint16_t can_id) {
    for (uint16_t i = 0; i < filter_count_; i++) {
        if (filters_[i].can_id == can_id) return &filters_[i];
    }
    return nullptr;
}

RaceChronoBle::PidFilter* RaceChronoBle::addFilter(uint16_t can_id, uint16_t interval_ms) {
    if (filter_count_ >= RACECHRONO_MAX_PIDS) return nullptr;
    PidFilter* filter = &filters_[filter_count_++];
    *filter = { can_id, interval_ms, 0 };
    return filter;
}

void RaceChronoBle::recordNotify(bool sent, uint32_t now) {
    if (!sent) {
        notify_fail_++;
        return;
    }
    notify_ok_++;

    if (gap_reset_requested_.exchange(false)) {
        last_notify_ms_ = now;
        return;
    }
    uint32_t gap = now - last_notify_ms_;
    last_notify_ms_ = now;
    if (gap > max_notify_gap_ms_.load()) max_notify_gap_ms_.store(gap);
}

void RaceChronoBle::denyAll() {
    portENTER_CRITICAL(&filter_lock_);
    filter_count_ = 0;
    allow_all_    = false;
    portEXIT_CRITICAL(&filter_lock_);
}

void RaceChronoBle::allowAll(uint16_t interval_ms) {
    portENTER_CRITICAL(&filter_lock_);
    filter_count_          = 0;
    allow_all_             = true;
    allow_all_interval_ms_ = interval_ms;
    portEXIT_CRITICAL(&filter_lock_);
}

bool RaceChronoBle::allowOne(uint16_t can_id, uint16_t interval_ms) {
    portENTER_CRITICAL(&filter_lock_);
    PidFilter* filter = findFilter(can_id);
    if (filter != nullptr) {
        *filter = { can_id, interval_ms, 0 };
    } else {
        filter = addFilter(can_id, interval_ms);
    }
    portEXIT_CRITICAL(&filter_lock_);
    return filter != nullptr;
}
