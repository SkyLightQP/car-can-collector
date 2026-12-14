#pragma once

#include <stdint.h>

typedef struct {
    uint32_t ts_ms;
    uint16_t can_id;
    uint8_t  dlc;
    uint8_t  data[8];
} CanFrame;
