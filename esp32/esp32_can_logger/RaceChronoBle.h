#pragma once

#include <Arduino.h>
#include <atomic>
#include <NimBLEDevice.h>
#include "CanFrame.h"

#define CAN_STANDARD_ID_COUNT  2048
#define RACECHRONO_MAX_PIDS    128

typedef struct {
    bool     connected;
    uint16_t allowed_ids;
    uint32_t notify_ok;
    uint32_t notify_fail;
    uint32_t max_notify_gap_ms;
} RaceChronoStats;

class RaceChronoBle : public NimBLEServerCallbacks, public NimBLECharacteristicCallbacks {
public:
    void begin();
    void end();
    void forward(const CanFrame& frame);
    RaceChronoStats takeStats();

private:
    void onConnect(NimBLEServer* server, NimBLEConnInfo& conn_info) override;
    void onDisconnect(NimBLEServer* server, NimBLEConnInfo& conn_info, int reason) override;
    void onWrite(NimBLECharacteristic* characteristic, NimBLEConnInfo& conn_info) override;

    bool claimNotifySlot(uint16_t can_id, uint32_t now);
    void recordNotify(bool sent, uint32_t now);
    void denyAll();
    void allowAll(uint16_t interval_ms);
    bool allowOne(uint16_t can_id, uint16_t interval_ms);

    struct PidFilter {
        uint16_t can_id;
        uint16_t interval_ms;
        uint32_t last_notified_ms;
    };

    PidFilter* findFilter(uint16_t can_id);
    PidFilter* addFilter(uint16_t can_id, uint16_t interval_ms);

    PidFilter    filters_[RACECHRONO_MAX_PIDS] = {};
    uint16_t     filter_count_          = 0;
    bool         allow_all_             = false;
    uint16_t     allow_all_interval_ms_ = 0;
    portMUX_TYPE filter_lock_           = portMUX_INITIALIZER_UNLOCKED;

    NimBLEServer*         server_   = nullptr;
    NimBLECharacteristic* can_main_ = nullptr;
    std::atomic<bool>     connected_{false};

    std::atomic<uint32_t> notify_ok_{0};
    std::atomic<uint32_t> notify_fail_{0};
    std::atomic<uint32_t> max_notify_gap_ms_{0};
    std::atomic<bool>     gap_reset_requested_{true};
    uint32_t              last_notify_ms_ = 0;
};
