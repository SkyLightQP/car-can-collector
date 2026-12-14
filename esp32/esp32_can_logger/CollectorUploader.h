#pragma once

#include <Arduino.h>
#include <atomic>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/event_groups.h>
#include "CanFrame.h"

typedef struct {
    uint32_t http_ok;
    uint32_t http_fail;
    uint32_t last_post_ms;
    uint32_t dropped_frames;
    uint32_t queued_frames;
} CollectorStats;

class CollectorUploader {
public:
    void begin();
    void startUploadTask();
    void offer(const CanFrame& frame);
    void pauseForSleep(uint32_t timeout_ms);
    void resumeAfterWake();
    CollectorStats stats() const;

private:
    static void uploadTaskEntry(void* uploader);
    void uploadLoop();
    void waitUntilResumed();
    void checkWifi(uint32_t now);
    bool isFlushDue(uint32_t now) const;
    void flush();
    int  post(uint16_t frame_count, int payload_length, uint32_t base_ts);
    void recordPostResult(int code, uint16_t frame_count, int payload_length, uint32_t post_ms);

    QueueHandle_t      queue_  = nullptr;
    EventGroupHandle_t events_ = nullptr;
    bool               wifi_ok_       = false;
    uint32_t           last_flush_ms_ = 0;
    uint32_t           last_wifi_ms_  = 0;

    std::atomic<uint32_t> http_ok_{0};
    std::atomic<uint32_t> http_fail_{0};
    std::atomic<uint32_t> last_post_ms_{0};
    std::atomic<uint32_t> dropped_frames_{0};
};
